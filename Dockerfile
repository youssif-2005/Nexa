# The hosted MINTA (docs/DEPLOY.md): one container with the frontend, the API and the job worker.
# The database and the uploaded files live in /data, which must be a persistent volume.

FROM node:24-slim AS web
WORKDIR /src/web
COPY web/package.json web/package-lock.json ./
RUN npm ci
COPY design-system /src/design-system
COPY web ./
RUN npm run build && find dist -type f \( -name '*.js' -o -name '*.css' -o -name '*.svg' -o -name '*.html' \) -exec gzip -9 -k {} +

FROM python:3.12-slim
# ffmpeg makes the reel videos.
RUN apt-get update && apt-get install -y --no-install-recommends ffmpeg && rm -rf /var/lib/apt/lists/*
COPY --from=ghcr.io/astral-sh/uv:0.13 /uv /usr/local/bin/uv
WORKDIR /app/backend
ENV UV_LINK_MODE=copy UV_COMPILE_BYTECODE=1 UV_PYTHON_DOWNLOADS=never
COPY backend/pyproject.toml backend/uv.lock backend/README.md ./
RUN uv sync --frozen --no-dev --no-install-project
COPY backend ./
RUN uv sync --frozen --no-dev
COPY --from=web /src/web/dist /app/web

# No secrets here: they are set on the host. CUTOUT_PROVIDER=basic because the AI cutout models need more memory
# than a small server has.
ENV PATH=/app/backend/.venv/bin:$PATH \
    PYTHONUNBUFFERED=1 \
    ENV=production \
    COOKIE_SECURE=true \
    WEB_DIR=/app/web \
    DATABASE_URL=sqlite:////data/nexa.db \
    STORAGE_DIR=/data/storage \
    OUTBOX_DIR=/data/outbox \
    CUTOUT_PROVIDER=basic \
    PORT=8080
EXPOSE 8080
CMD ["nexa-serve"]
