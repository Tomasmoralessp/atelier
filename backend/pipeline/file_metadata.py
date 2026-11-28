from datetime import datetime
from pathlib import Path

from PIL import Image

EXIF_IFD = 0x8769
DATE_TIME_ORIGINAL = 36867
DATE_TIME = 306


def exif_date(path: Path) -> datetime | None:
    """When the photo was taken, from EXIF; None if absent or unreadable."""
    try:
        with Image.open(path) as image:
            exif = image.getexif()
            raw = exif.get_ifd(EXIF_IFD).get(DATE_TIME_ORIGINAL) or exif.get(DATE_TIME)
        return datetime.strptime(str(raw).strip("\x00 "), "%Y:%m:%d %H:%M:%S")
    except Exception:
        return None


def file_date(path: Path, file_mtime: float | None = None) -> datetime:
    """Best date for an artwork: EXIF capture date, else the file's mtime
    (when it was saved or downloaded). file_mtime overrides the on-disk one,
    e.g. for uploads, whose temp copy has a fresh mtime."""
    taken = exif_date(path)
    if taken:
        return taken
    return datetime.fromtimestamp(file_mtime if file_mtime is not None else path.stat().st_mtime)
