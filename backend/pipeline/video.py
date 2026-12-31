"""A still of a video, for its thumbnail.

Needs ffmpeg: the one in the imageio-ffmpeg package (server) or one installed
on the computer. Without it videos work, only with no preview.
"""

import re
import shutil
import subprocess
import threading
from contextlib import contextmanager
from pathlib import Path
from tempfile import TemporaryDirectory

import settings

TIMEOUT_SECONDS = 60
_one_at_a_time = threading.Lock()  # A NAS has little memory.


def ffmpeg() -> str | None:
    try:
        import imageio_ffmpeg

        return imageio_ffmpeg.get_ffmpeg_exe()
    except (ImportError, RuntimeError):
        return shutil.which("ffmpeg")


def _run(exe: str, *options: str) -> str:
    """Returns what ffmpeg says, which goes to stderr."""
    return subprocess.run([exe, "-hide_banner", "-nostdin", *options], capture_output=True,
                          text=True, errors="replace", timeout=TIMEOUT_SECONDS).stderr


def _seconds(info: str) -> float:
    found = re.search(r"Duration: (\d+):(\d+):([\d.]+)", info)
    return int(found[1]) * 3600 + int(found[2]) * 60 + float(found[3]) if found else 0.0


@contextmanager
def still(source: Path):
    """A frame of the video as an image file. Not the first: it is often black."""
    exe = ffmpeg()
    if not exe:
        raise RuntimeError("ffmpeg is not available")
    with TemporaryDirectory(dir=settings.TEMP_DIR) as folder, _one_at_a_time:
        frame = Path(folder) / "frame.jpg"
        for at in (_seconds(_run(exe, "-i", str(source))) * 0.3, 0):
            _run(exe, "-y", "-ss", f"{at:.2f}", "-i", str(source), "-frames:v", "1",
                 "-q:v", "3", str(frame))
            if frame.is_file() and frame.stat().st_size:
                break
        yield frame
