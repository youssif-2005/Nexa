"""Serves the built frontend (web/dist) from the API process, so the hosted site is one service on one address."""

from pathlib import Path

from fastapi import FastAPI, Request
from fastapi.responses import FileResponse

from app.core.errors import AppError


def mount_web(app: FastAPI, web_dir: Path) -> None:
    root = web_dir.resolve()
    index = root / "index.html"
    if not index.is_file():
        raise RuntimeError(f"WEB_DIR has no index.html: {root}")

    @app.api_route("/{path:path}", methods=["GET", "HEAD"], include_in_schema=False)
    def web(path: str, request: Request):
        if path == "api" or path.startswith("api/"):
            raise AppError("not_found", 404)
        file = (root / path).resolve()
        if root not in file.parents or not file.is_file():
            if path.startswith("assets/"):  # an old page asking for a file of a past build: never answer with HTML
                raise AppError("not_found", 404)
            file = index  # a page address: the browser app reads it
        # Built assets have a hash in their name; everything else must be checked again on each visit.
        cache = "public, max-age=31536000, immutable" if path.startswith("assets/") else "no-cache"
        headers = {"Cache-Control": cache, "X-Frame-Options": "DENY"}
        packed = file.with_name(file.name + ".gz")  # made by the Dockerfile
        if "gzip" in request.headers.get("accept-encoding", "") and packed.is_file():
            import mimetypes

            kind = mimetypes.guess_type(file.name)[0] or "application/octet-stream"
            return FileResponse(packed, media_type=kind, headers={**headers, "Content-Encoding": "gzip",
                                                                 "Vary": "Accept-Encoding"})  # fmt: skip
        return FileResponse(file, headers=headers)
