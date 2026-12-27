"""Frames and sound -> one H.264/AAC mp4 that phones, Instagram and Facebook accept.

OpenCV cannot write H.264 or sound by itself. ffmpeg does it when it is installed (servers); on Windows the
encoder that comes with the system does it (encode.ps1), so nothing has to be installed on the owner's machine.
"""

import os
import shutil
import subprocess  # noqa: S404  (fixed programs, our own temporary paths, no shell)
from collections.abc import Iterable
from pathlib import Path

import cv2
import numpy as np

from app.core.errors import AppError

BITRATE = 8_000_000
TIMEOUT_S = 240
# The Windows encoder reads the frames as video range (16 to 235); ffmpeg reads them as they are.
_VIDEO_RANGE = (np.arange(256) * 219 / 255 + 16.5).astype(np.uint8)


def _fail(detail: str) -> AppError:
    return AppError("video_unavailable", 503, {"lastError": detail})


def available() -> bool:
    return bool(shutil.which("ffmpeg")) or os.name == "nt"


def to_mp4(frames: Iterable[np.ndarray], sound: bytes, fps: int, size: tuple[int, int], folder: Path) -> bytes:
    """frames: BGR uint8. Uses `folder` for its working files."""
    ffmpeg = shutil.which("ffmpeg")
    if not ffmpeg and os.name != "nt":
        raise _fail("no_encoder")
    video, audio, result = folder / "frames.avi", folder / "sound.wav", folder / "reel.mp4"
    audio.write_bytes(sound)
    writer = cv2.VideoWriter(str(video), cv2.CAP_OPENCV_MJPEG, cv2.VideoWriter_fourcc(*"MJPG"), fps, size)
    if not writer.isOpened():
        raise _fail("encoder")
    writer.set(cv2.VIDEOWRITER_PROP_QUALITY, 98)
    try:
        for f in frames:
            writer.write(f if ffmpeg else cv2.LUT(f, _VIDEO_RANGE))
    finally:
        writer.release()
    if ffmpeg:
        cmd = [ffmpeg, "-y", "-loglevel", "error", "-i", str(video), "-i", str(audio), "-c:v", "libx264", "-preset",
               "medium", "-crf", "18", "-maxrate", str(BITRATE), "-bufsize", str(BITRATE * 2), "-vf",
               "scale=out_range=tv", "-pix_fmt", "yuv420p", "-c:a", "aac", "-b:a", "192k", "-movflags", "+faststart",
               str(result)]  # fmt: skip
    else:
        script = Path(__file__).with_name("encode.ps1")
        powershell = (
            Path(os.environ.get("SystemRoot", r"C:\Windows")) / "System32/WindowsPowerShell/v1.0/powershell.exe"
        )
        cmd = [str(powershell), "-NoProfile", "-NonInteractive", "-ExecutionPolicy", "Bypass", "-File", str(script),
               str(video), str(audio), str(result), str(size[0]), str(size[1]), str(fps), str(BITRATE)]  # fmt: skip
    try:
        done = subprocess.run(  # noqa: S603
            cmd, capture_output=True, timeout=TIMEOUT_S, creationflags=getattr(subprocess, "CREATE_NO_WINDOW", 0)
        )
    except (OSError, subprocess.TimeoutExpired) as e:
        raise _fail(type(e).__name__) from None
    if done.returncode != 0 or not result.exists() or result.stat().st_size < 10_000:
        raise _fail("encoder")
    return result.read_bytes()
