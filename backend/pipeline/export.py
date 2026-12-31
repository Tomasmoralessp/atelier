"""Bundle artworks into one zip, with readable and unique file names."""

import re
import zipfile
from pathlib import Path

import settings
from database.models import Artwork

UNSAFE = re.compile(r'[\x00-\x1f<>:"/\\|?*]+')


def export_name(artwork: Artwork, used: set[str]) -> str:
    """The original file name when known, else the id. Adds "-2", "-3"... on repeats."""
    stem = Path(artwork.original_name or "").stem
    stem = UNSAFE.sub("_", stem).strip(" .")[:120] or artwork.id[:12]
    name, n = f"{stem}.{artwork.file_extension}", 1
    while name.lower() in used:
        n += 1
        name = f"{stem}-{n}.{artwork.file_extension}"
    used.add(name.lower())
    return name


def write_zip(artworks: list[Artwork], destination: Path) -> int:
    """Write the zip and return how many files went in (missing files are left out)."""
    used: set[str] = set()
    count = 0
    # Images and videos are already compressed: storing them is much faster.
    with zipfile.ZipFile(destination, "w", zipfile.ZIP_STORED) as bundle:
        for artwork in artworks:
            source = settings.resolve_media_path(artwork.file_path)
            if source.is_file():
                bundle.write(source, export_name(artwork, used))
                count += 1
    return count
