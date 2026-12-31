"""Groups: versions of the same work (another format, an edit, a variant).

Every version keeps its file, labels and tags. group_id is the id of the
version on the cover, in all of them, the cover included.
"""

from sqlalchemy import or_, select
from sqlalchemy.orm import Session

from database.models import Artwork, NotSimilar


def members(session: Session, group_id: str) -> list[Artwork]:
    """The cover first, then the oldest first."""
    found = session.scalars(select(Artwork).where(Artwork.group_id == group_id)).all()
    return sorted(found, key=lambda a: (a.id != group_id, str(a.added_at or ""), a.id))


def join(session: Session, artworks: list[Artwork], cover: Artwork) -> None:
    """Put them together, with whatever each was already grouped with."""
    groups = {a.group_id for a in artworks if a.group_id}
    everyone = {a.id: a for a in artworks}
    for group_id in groups:
        everyone |= {a.id: a for a in members(session, group_id)}
    for artwork in everyone.values():
        artwork.group_id = cover.id
    session.flush()


def leave_group(session: Session, artwork: Artwork) -> None:
    """Take one out. The rest stay together, unless only one is left."""
    if not artwork.group_id:
        return
    rest = [a for a in members(session, artwork.group_id) if a.id != artwork.id]
    cover = artwork.group_id if artwork.group_id != artwork.id else (rest[0].id if rest else None)
    for other in rest:
        other.group_id = cover if len(rest) > 1 else None
    artwork.group_id = None
    session.flush()


def pairs(ids: list[str]) -> set[tuple[str, str]]:
    ordered = sorted(set(ids))
    return {(a, b) for i, a in enumerate(ordered) for b in ordered[i + 1:]}


def mark_not_similar(session: Session, wanted: set[tuple[str, str]]) -> None:
    ids = list({i for pair in wanted for i in pair})
    known = {(n.first, n.second) for n in session.scalars(
        select(NotSimilar).where(or_(NotSimilar.first.in_(ids), NotSimilar.second.in_(ids))))}
    session.add_all(NotSimilar(first=a, second=b) for a, b in wanted - known)
