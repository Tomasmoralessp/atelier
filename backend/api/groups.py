import time

from fastapi import APIRouter, Depends, HTTPException
from sqlalchemy import select
from sqlalchemy.orm import Session, selectinload

import settings
from database.engine import get_session
from database.models import Artwork, ArtworkTag, NotSimilar
from pipeline.groups import join, leave_group, mark_not_similar, members, pairs
from pipeline.similar import fingerprint, similar_sets
from pipeline.thumbnails import ensure_thumbnail
from schemas.artwork import (
    ArtworkResponse,
    GroupMembersRequest,
    GroupRequest,
    NotSimilarRequest,
)

router = APIRouter(prefix="/groups", tags=["groups"])

# Fingerprints are made while somebody waits, so a request makes only some.
SECONDS_PER_REQUEST = 6
# Formats every browser shows; the others make a poor cover.
GOOD_COVER = {"jpg", "jpeg", "png", "webp"}


def _find(session: Session, ids: list[str]) -> list[Artwork]:
    found = {a.id: a for a in session.scalars(select(Artwork).where(Artwork.id.in_(ids)))}
    if missing := [i for i in ids if i not in found]:
        raise HTTPException(404, detail=f"Not in the library: {', '.join(missing[:5])}")
    return [found[i] for i in dict.fromkeys(ids)]


def _response(artworks) -> list[ArtworkResponse]:
    return [ArtworkResponse.model_validate(a) for a in artworks]


@router.post("", response_model=list[ArtworkResponse])
def create_group(request: GroupRequest, session: Session = Depends(get_session)):
    """Put versions of a work together. Also changes the cover of a group."""
    artworks = _find(session, request.artwork_ids)
    if len(artworks) < 2:
        raise HTTPException(422, detail="A group needs at least two works")
    cover = artworks[0]
    if request.cover_id:
        cover = next((a for a in artworks if a.id == request.cover_id), None)
        if not cover:
            raise HTTPException(422, detail="The cover must be one of the works")
    join(session, artworks, cover)
    session.commit()
    return _response(members(session, cover.id))


@router.post("/separate")
def separate(request: GroupMembersRequest, session: Session = Depends(get_session)):
    """Take works out of their groups. They are not proposed together again."""
    for artwork in _find(session, request.artwork_ids):
        if artwork.group_id:
            others = [a.id for a in members(session, artwork.group_id) if a.id != artwork.id]
            mark_not_similar(session, {(min(artwork.id, o), max(artwork.id, o)) for o in others})
            leave_group(session, artwork)
    session.commit()
    return {"separated": len(request.artwork_ids)}


@router.post("/not-similar")
def not_similar(request: NotSimilarRequest, session: Session = Depends(get_session)):
    """These are different works: do not propose them together again."""
    ids = [a.id for a in _find(session, request.artwork_ids)]
    others = [a.id for a in _find(session, request.others)]
    mark_not_similar(session, {(min(a, b), max(a, b)) for a in ids for b in others if a != b}
                     if others else pairs(ids))
    session.commit()
    return {"ok": True}


@router.get("/suggestions")
def suggestions(session: Session = Depends(get_session)):
    """Works that look alike. pending: images still to be compared; ask again."""
    images = select(Artwork).where(Artwork.file_type == "image")
    waiting = session.scalars(images.where(Artwork.look.is_(None))).all()
    stop, done = time.monotonic() + SECONDS_PER_REQUEST, 0
    for artwork in waiting:
        if time.monotonic() > stop:
            break
        try:
            source = settings.resolve_media_path(artwork.file_path)
            artwork.look = fingerprint(ensure_thumbnail(artwork.id, source))
        except Exception:
            artwork.look = ""  # No thumbnail: nothing to compare.
        done += 1
    session.commit()
    if done < len(waiting):
        return {"pending": len(waiting) - done, "sets": []}

    rows = session.execute(
        select(Artwork.id, Artwork.look, Artwork.group_id).where(Artwork.look != "")
    ).all()
    refused = {(n.first, n.second) for n in session.scalars(select(NotSimilar))}
    sets = similar_sets({r.id: r.look for r in rows}, {r.id: r.group_id for r in rows}, refused)
    ids = [i for found in sets for i in found]
    works: dict[str, Artwork] = {}
    for start in range(0, len(ids), 500):
        works |= {a.id: a for a in session.scalars(
            select(Artwork).where(Artwork.id.in_(ids[start:start + 500])).options(
                selectinload(Artwork.colors),
                selectinload(Artwork.tags).selectinload(ArtworkTag.tag)))}

    def cover_first(artwork: Artwork):
        path = settings.resolve_media_path(artwork.file_path)
        size = path.stat().st_size if path.is_file() else 0
        return (artwork.group_id != artwork.id, artwork.file_extension not in GOOD_COVER, -size)

    return {"pending": 0,
            "sets": [_response(sorted((works[i] for i in found), key=cover_first))
                     for found in sets]}


@router.get("/{artwork_id}", response_model=list[ArtworkResponse])
def group_of(artwork_id: str, session: Session = Depends(get_session)):
    """All the versions of a work, the cover first; only itself if it has none."""
    artwork = _find(session, [artwork_id])[0]
    return _response(members(session, artwork.group_id) if artwork.group_id else [artwork])
