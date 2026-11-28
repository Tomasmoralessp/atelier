"""Map content hash -> original path and mtime for a folder tree.
Standard library only, so it runs on the NAS host without the app's
dependencies.

    python3 hash_originals.py /volume1/backups/ariadna ari originals.json \
        --exclude "Fotos Oporto 2026"
"""

import argparse
import hashlib
import json
import os
from pathlib import Path


def compute_hash(path: Path) -> str:  # same as pipeline/hashing.py
    hasher = hashlib.sha256()
    with open(path, "rb") as f:
        for chunk in iter(lambda: f.read(1 << 20), b""):
            hasher.update(chunk)
    return hasher.hexdigest()[:16]


def main() -> None:
    parser = argparse.ArgumentParser()
    parser.add_argument("root")
    parser.add_argument("prefix", help="folder label, e.g. 'ari'")
    parser.add_argument("output")
    parser.add_argument("--exclude", action="append", default=[])
    args = parser.parse_args()

    root = Path(args.root)
    originals: dict[str, dict] = {}
    for dirpath, dirnames, filenames in os.walk(root):
        dirnames[:] = [d for d in dirnames if d not in args.exclude and not d.startswith(".")]
        for name in filenames:
            if name.startswith("."):
                continue
            path = Path(dirpath) / name
            entry = {
                "path": str(Path(args.prefix) / path.relative_to(root)),
                "mtime": path.stat().st_mtime,
            }
            file_id = compute_hash(path)
            # Duplicates: keep the oldest copy, it is the closest to the real date.
            if file_id not in originals or entry["mtime"] < originals[file_id]["mtime"]:
                originals[file_id] = entry
    Path(args.output).write_text(json.dumps(originals))
    print(f"{len(originals)} originals hashed")


if __name__ == "__main__":
    main()
