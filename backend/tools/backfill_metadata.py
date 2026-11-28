"""Fill taken_at / added_at / original_name / source_folder for artworks
imported before those fields existed.

Originals are matched by content hash (= artwork id) against a JSON map
{id: {"path": "ari/Downloads/cat.png", "mtime": 1700000000.0}} built from
the folders the library was imported from (see tools/hash_originals.py).

    python -m tools.backfill_metadata originals.json
"""

import json
import sys
from datetime import datetime
from pathlib import Path

from sqlalchemy import select

import settings
from database.engine import Session
from database.models import Artwork
from pipeline.file_metadata import exif_date


def backfill(originals: dict[str, dict]) -> dict[str, int]:
    counts = {"dated": 0, "named": 0, "added_at": 0}
    with Session() as session:
        for artwork in session.execute(select(Artwork)).scalars():
            stored = settings.resolve_media_path(artwork.file_path)
            original = originals.get(artwork.id)
            if artwork.added_at is None and stored.exists():
                # The library copy was written when the artwork was added.
                artwork.added_at = datetime.fromtimestamp(stored.stat().st_mtime)
                counts["added_at"] += 1
            if artwork.taken_at is None:
                taken = exif_date(stored) if artwork.file_type == "image" else None
                if taken is None and original:
                    taken = datetime.fromtimestamp(original["mtime"])
                if taken:
                    artwork.taken_at = taken
                    counts["dated"] += 1
            if original and artwork.original_name is None:
                path = Path(original["path"])
                artwork.original_name = path.name
                artwork.source_folder = str(path.parent) if str(path.parent) != "." else None
                counts["named"] += 1
        session.commit()
    return counts


if __name__ == "__main__":
    print(backfill(json.loads(Path(sys.argv[1]).read_text())))
