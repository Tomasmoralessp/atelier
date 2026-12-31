"""Video previews, and MP4 copies of the formats a browser cannot play.

Both need ffmpeg: the one in the imageio-ffmpeg package (server) or one
installed on the computer. Without it videos work as before, with no preview.
"""

import logging
import re
import shutil
import subprocess
import threading
from contextlib import contextmanager
from pathlib import Path
from tempfile import TemporaryDirectory
from typing import Literal

import settings

log = logging.getLogger("atelier.video")

NEEDS_COPY = {".avi", ".mkv"}
STILL_SECONDS = 60
Status = Literal["ready", "working", "failed", "unavailable"]

_lock = threading.Lock()
# A NAS has few cores and little memory: one of each at a time.
_copying = threading.Lock()
_taking_still = threading.Lock()
_working: set[str] = set()
_failed: set[str] = set()


def ffmpeg() -> str | None:
    try:
        import imageio_ffmpeg

        return imageio_ffmpeg.get_ffmpeg_exe()
    except (ImportError, RuntimeError):
        return shutil.which("ffmpeg")


def _info(exe: str, source: Path) -> str:
    """What ffmpeg says about a file (it goes to stderr, with an error for no output)."""
    return subprocess.run([exe, "-hide_banner", "-nostdin", "-i", str(source)], capture_output=True,
                          text=True, errors="replace", timeout=STILL_SECONDS).stderr


def _seconds(info: str) -> float:
    found = re.search(r"Duration: (\d+):(\d+):([\d.]+)", info)
    return int(found[1]) * 3600 + int(found[2]) * 60 + float(found[3]) if found else 0.0


@contextmanager
def still(source: Path):
    """A frame of the video as an image file. Not the first: it is often black."""
    exe = ffmpeg()
    if not exe:
        raise RuntimeError("ffmpeg is not available")
    with TemporaryDirectory(dir=settings.TEMP_DIR) as folder, _taking_still:
        frame = Path(folder) / "frame.jpg"
        for at in (_seconds(_info(exe, source)) * 0.3, 0):
            subprocess.run([exe, "-nostdin", "-loglevel", "error", "-y", "-ss", f"{at:.2f}",
                            "-i", str(source), "-frames:v", "1", "-q:v", "3", str(frame)],
                           capture_output=True, timeout=STILL_SECONDS)
            if frame.is_file() and frame.stat().st_size:
                break
        yield frame


def playable_path(artwork_id: str) -> Path:
    return settings.PLAYABLE_DIR / f"{artwork_id}.mp4"


def playable_status(artwork_id: str, source: Path) -> Status:
    """Where the MP4 copy is; starts making it the first time."""
    with _lock:
        if playable_path(artwork_id).is_file():
            return "ready"
        if artwork_id in _working:
            return "working"
        if artwork_id in _failed:
            return "failed"
        exe = ffmpeg()
        if not exe:
            return "unavailable"
        _working.add(artwork_id)
    threading.Thread(target=_convert, args=(exe, artwork_id, source), daemon=True).start()
    return "working"


def _convert(exe: str, artwork_id: str, source: Path) -> None:
    target = playable_path(artwork_id)
    partial = target.with_suffix(".partial")
    try:
        with _copying:
            # H.264 inside another container only needs a new container.
            video = (["-c:v", "copy"] if re.search(r"Video: h264\b.*yuv420p\b", _info(exe, source))
                     else ["-c:v", "libx264", "-preset", "veryfast", "-crf", "22",
                           "-pix_fmt", "yuv420p", "-threads", "2",
                           "-vf", "scale=trunc(iw/2)*2:trunc(ih/2)*2"])
            done = subprocess.run(
                [exe, "-nostdin", "-loglevel", "error", "-y", "-i", str(source),
                 "-map", "0:v:0", "-map", "0:a:0?", *video, "-c:a", "aac",
                 "-movflags", "+faststart", "-f", "mp4", str(partial)],
                capture_output=True, text=True, errors="replace")
        if done.returncode:
            raise RuntimeError(done.stderr[-500:])
        if source.is_file():  # It may have been deleted meanwhile.
            partial.replace(target)
    except Exception as exc:
        log.warning("no playable copy of %s: %s", artwork_id, exc)
        with _lock:
            _failed.add(artwork_id)
    finally:
        partial.unlink(missing_ok=True)
        with _lock:
            _working.discard(artwork_id)
