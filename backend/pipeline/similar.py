"""Find works that look like versions of each other, to propose groups.

The fingerprint says, for a small gray copy, whether each point is lighter
than the next one: other sizes, formats and colors of an image give nearly
the same one. No model needed, so it also runs on a NAS.
"""

from pathlib import Path

import numpy as np
from PIL import Image

SIDE = 16
BITS = SIDE * SIDE * 2
MAX_DIFFERENT = 0.16  # share of points that may differ
MAX_OF_MARKS = 0.4  # the same, counting only points where one of them has something
MAX_SHAPE = 1.12  # how much the proportions may differ
MIN_DETAIL = 6.0  # flatter images (paper, black photos) all look the same


def fingerprint(thumbnail: Path) -> str:
    """"width/height:hex", or "" for an image with too little in it."""
    with Image.open(thumbnail) as image:
        ratio = image.width / image.height
        gray = image.convert("L")
        if np.asarray(gray.resize((SIDE, SIDE), Image.Resampling.BOX), float).std() < MIN_DETAIL:
            return ""
        across = np.asarray(gray.resize((SIDE + 1, SIDE), Image.Resampling.BOX), int)
        down = np.asarray(gray.resize((SIDE, SIDE + 1), Image.Resampling.BOX), int)
    bits = np.concatenate([(across[:, 1:] > across[:, :-1]).ravel(),
                           (down[1:] > down[:-1]).ravel()])
    return f"{ratio:.4f}:{np.packbits(bits).tobytes().hex()}"


def similar_sets(
    looks: dict[str, str], groups: dict[str, str | None], refused: set[tuple[str, str]]
) -> list[list[str]]:
    """Sets of ids that look alike, the biggest first. groups: the group each
    one is in already; a set that is a single group is not proposed again."""
    ids = [i for i, look in looks.items() if look]
    if len(ids) < 2:
        return []
    ratios = np.array([float(looks[i].split(":")[0]) for i in ids])
    codes = np.array([list(bytes.fromhex(looks[i].split(":")[1])) for i in ids], dtype=np.uint8)
    ones = np.unpackbits(np.arange(256, dtype=np.uint8)[:, None], axis=1).sum(axis=1)

    close: list[set[int]] = []
    for i in range(len(ids)):  # A row at a time: little memory.
        different = ones[codes ^ codes[i]].sum(axis=1)
        # Two different logos on plain paper agree on all the paper.
        marks = ones[codes | codes[i]].sum(axis=1)
        shape = np.maximum(ratios / ratios[i], ratios[i] / ratios)
        near = np.flatnonzero((different <= BITS * MAX_DIFFERENT)
                              & (different <= marks * MAX_OF_MARKS) & (shape <= MAX_SHAPE))
        close.append({int(j) for j in near if j != i
                      and (min(ids[i], ids[j]), max(ids[i], ids[j])) not in refused})

    # Around the one with most neighbours, and only its neighbours: chains of
    # "a is like b, b is like c" would end up joining different works.
    left, result = set(range(len(ids))), []
    for i in sorted(left, key=lambda i: -len(close[i])):
        if i not in left:
            continue
        found = [i, *sorted(close[i] & left)]
        if len(found) < 2:
            continue
        left -= set(found)
        names = [ids[j] for j in found]
        if len({groups.get(n) or n for n in names}) > 1:
            result.append(names)
    return result
