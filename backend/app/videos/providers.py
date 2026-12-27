"""Video providers. Each turns one prompt (and optional product photos) into one vertical clip.

VIDEO_PROVIDER=standard (the default) moves the business's own pictures in code (motion.py): no network, no cost.
VIDEO_PROVIDER=fake draws a clearly marked sample from the script, for tests.
A real provider is one class here: set `demo = False`, its clip lengths and its price per second, wait for the
clip inside `generate` (it runs on the worker's own video thread, so it may block), and raise AppError with
video_blocked, video_unavailable or video_not_configured when it fails. It must be a paid tier that does not
train on inputs, because owners' product photos are sent to it.
"""

import tempfile
from dataclasses import dataclass
from pathlib import Path
from typing import Protocol

from app.core.config import get_settings
from app.core.errors import AppError


@dataclass(frozen=True)
class VideoJob:
    prompt: str
    seconds: int
    scenes: tuple[str, ...]  # the owner's own words, only for the sample video
    colors: dict[str, str]  # primary, secondary, accent
    refs: tuple[bytes, ...] = ()  # JPEG photos of the real product


@dataclass(frozen=True)
class VideoOut:
    data: bytes
    kind: str  # mp4 | webm
    model: str
    cost_usd: float = 0.0


class VideoProvider(Protocol):
    name: str
    model: str
    demo: bool
    seconds: tuple[int, ...]  # clip lengths the owner can pick
    usd_per_second: float
    max_refs: int
    # True: it takes a motion.MotionJob (texts and pictures, see services/video_plan.py) instead of a VideoJob.
    own_pictures: bool

    def generate(self, job) -> VideoOut: ...


class FakeVideoProvider:
    """A storyboard of the idea in the brand colors, so the whole flow can be tried without a paid model."""

    name = "fake"
    model = "fake-video"
    demo = True
    seconds = (5, 10, 15)
    usd_per_second = 0.0
    max_refs = 1
    own_pictures = False
    size = (540, 960)
    fps = 12

    def generate(self, job: VideoJob) -> VideoOut:
        import cv2
        import numpy as np

        scenes = job.scenes or ("",)
        total = job.seconds * self.fps
        with tempfile.TemporaryDirectory() as tmp:
            path = Path(tmp) / "clip.webm"
            writer = cv2.VideoWriter(str(path), cv2.VideoWriter_fourcc(*"VP80"), self.fps, self.size)
            if not writer.isOpened():
                raise AppError("video_unavailable", 503, {"lastError": "encoder"})
            shown, frame = -1, None
            for i in range(total):
                n = min(i * len(scenes) // total, len(scenes) - 1)
                if n != shown:
                    shown, frame = n, np.array(self._scene(job, n))[:, :, ::-1].copy()
                done = frame.copy()
                cv2.rectangle(done, (0, 0), (int(self.size[0] * (i + 1) / total), 10), (255, 255, 255), -1)
                writer.write(done)
            writer.release()
            return VideoOut(data=path.read_bytes(), kind="webm", model=self.model)

    def _scene(self, job: VideoJob, n: int):
        import io

        from PIL import Image, ImageDraw

        from app.images.overlay import fit_text, font, hex_rgb, readable_on, visual

        w, h = self.size
        bg = hex_rgb(job.colors["primary" if n % 2 == 0 else "accent"])
        img = Image.new("RGB", self.size, bg)
        if job.refs:
            photo = Image.open(io.BytesIO(job.refs[0])).convert("RGB")
            photo.thumbnail((int(w * 0.7), int(h * 0.36)))
            img.paste(photo, ((w - photo.width) // 2, int(h * 0.12)))
        d = ImageDraw.Draw(img)
        color = readable_on(bg)[0]
        layout = fit_text(job.scenes[n] if job.scenes else "", None, w - 80, int(h * 0.36), 7, 44, 22)
        y = int(h * 0.68) - layout.height // 2
        for line in layout.lines:
            d.text((w // 2, y), visual(line), font=font(None, layout.size), fill=color, anchor="ma")
            y += int(layout.size * 1.35)
        d.text((w // 2, h - 60), visual("فيديو تجريبي"), font=font(None, 24), fill=color, anchor="mm")
        return img


class StandardVideoProvider:
    """The normal video: the owner's product, colors, logo and words, with music made in code."""

    name = "standard"
    model = "nexa-motion-1"
    demo = False
    seconds = (5, 10, 15)
    usd_per_second = 0.0
    max_refs = 0
    own_pictures = True

    def generate(self, job) -> VideoOut:
        from app.videos import motion

        return VideoOut(data=motion.render(job), kind="mp4", model=self.model)


_PROVIDERS = {"fake": FakeVideoProvider, "standard": StandardVideoProvider}


def get_video_provider() -> VideoProvider:
    """The configured provider. An unknown one is an error: never a silent fallback to the sample."""
    cls = _PROVIDERS.get(get_settings().video_provider)
    if cls is None:
        raise AppError("video_not_configured", 503, {"lastError": "unknown_provider"})
    return cls()
