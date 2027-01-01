import json
import uuid
from datetime import datetime, time
from typing import Annotated

from fastapi import APIRouter, Depends, Form, UploadFile, HTTPException, Query
from fastapi.responses import FileResponse

from sqlalchemy import func, select
from sqlalchemy.orm import selectinload
from starlette.background import BackgroundTask

from schemas.artwork import (
    ArtworkResponse,
    ArtworkUpdate,
    ArtworkFilter,
    ArtworkDeleteRequest,
    ArtworkExportRequest,
    ImportSummaryResponse,
    IngestMetadata,
    KnownIdsRequest,
)
from sqlalchemy.orm import Session

import settings
from pipeline.categories import TYPES_WITH_SUBJECT, TYPES_WITH_TECHNIQUE
from pipeline.export import write_zip
from pipeline.hashing import compute_hash
from pipeline.orchestrator import artwork_exists, process_batch, save_artwork
from pipeline.storage import save_upload_to_temp
from pipeline.groups import leave_group
from pipeline.thumbnails import thumb_path
from pipeline.colors import rgb_to_lab, lab_distance
from database.models import Artwork, ArtworkTag, ArtworkColor
from database.engine import get_session

MIN_COLOR_PERCENTAGE = 5.0


router = APIRouter(prefix="/artworks", tags=["artworks"])


@router.get("/extensions", response_model=list[str])
def list_extensions(session=Depends(get_session)):
    query = select(Artwork.file_extension).distinct()
    result = session.execute(query)
    return [row[0] for row in result]


@router.get("/years")
def list_years(session=Depends(get_session)):
    """Years present in the library (newest first) with how many pieces each."""
    year = func.strftime("%Y", func.coalesce(Artwork.taken_at, Artwork.added_at))
    rows = session.execute(
        select(year, func.count()).where(year.is_not(None)).group_by(year).order_by(year.desc())
    )
    return [{"year": int(y), "count": n} for y, n in rows]


FOLDER_DEPTH = 2  # "ari/Downloads"; deeper folders are grouped under it


@router.get("/folders")
def list_folders(session=Depends(get_session)):
    """Top-level source folders with how many pieces each (subfolders included)."""
    counts: dict[str, int] = {}
    query = (
        select(Artwork.source_folder, func.count())
        .where(Artwork.source_folder.is_not(None))
        .group_by(Artwork.source_folder)
    )
    for folder, n in session.execute(query):
        top = "/".join(folder.split("/")[:FOLDER_DEPTH])
        counts[top] = counts.get(top, 0) + n
    return [{"folder": f, "count": n} for f, n in sorted(counts.items())]


@router.get("/", response_model=list[ArtworkResponse])
def list_artworks(
    filters: Annotated[ArtworkFilter, Query()], session=Depends(get_session)
):
    # Load colors and tags in bulk: one query each instead of one per artwork.
    query = select(Artwork).options(
        selectinload(Artwork.colors),
        selectinload(Artwork.tags).selectinload(ArtworkTag.tag),
    )
    if filters.file_type in ("image", "video"):
        query = query.where(Artwork.file_type == filters.file_type)
    if filters.image_type:
        query = query.where(Artwork.image_type == filters.image_type)
    if filters.subject:
        query = query.where(Artwork.subject == filters.subject)
    if filters.art_technique:
        query = query.where(Artwork.art_technique == filters.art_technique)
    if filters.reviewed is not None:
        query = query.where(Artwork.reviewed == filters.reviewed)

    # Artworks without a known date fall back to when they were added.
    effective_date = func.coalesce(Artwork.taken_at, Artwork.added_at)
    if filters.date_from:
        query = query.where(effective_date >= datetime.combine(filters.date_from, time.min))
    if filters.date_to:
        query = query.where(effective_date <= datetime.combine(filters.date_to, time.max))
    if filters.source_folder:
        # A folder includes its subfolders.
        query = query.where(
            (Artwork.source_folder == filters.source_folder)
            | Artwork.source_folder.startswith(filters.source_folder + "/", autoescape=True)
        )
    if filters.q:
        query = query.where(Artwork.original_name.icontains(filters.q.strip()))

    if filters.colors:
        colors_query = select(ArtworkColor).where(
            ArtworkColor.percentage >= MIN_COLOR_PERCENTAGE
        )
        all_candidates = session.execute(colors_query).scalars().all()
        matching_colors = None
        for color in filters.colors:
            color_array = list(map(int, color.split(",")))
            lab_color_array = rgb_to_lab(color_array)

            matching_artwork_ids = set()
            for candidate in all_candidates:
                candidate_lab = [
                    candidate.l_value,
                    candidate.a_value,
                    candidate.b_value,
                ]
                if (
                    lab_distance(candidate_lab, lab_color_array)
                    <= filters.color_threshold
                ):
                    matching_artwork_ids.add(candidate.artwork_id)

            if matching_colors is None:
                matching_colors = matching_artwork_ids
            else:
                matching_colors = matching_colors.intersection(matching_artwork_ids)

        query = query.where(Artwork.id.in_(matching_colors))

    if filters.tag_ids:
        query = query.join(ArtworkTag, Artwork.id == ArtworkTag.artwork_id).where(
            ArtworkTag.tag_id.in_(filters.tag_ids)
        )

    if filters.file_extension:
        query = query.where(Artwork.file_extension == f"{filters.file_extension}")

    if filters.sort == "added":
        query = query.order_by(Artwork.added_at.desc().nulls_last(), Artwork.id)
    elif filters.sort == "oldest":
        query = query.order_by(effective_date.asc().nulls_last(), Artwork.id)
    else:
        query = query.order_by(effective_date.desc().nulls_last(), Artwork.id)

    result = session.execute(query)
    artworks = result.scalars().all()

    if not artworks:
        return []

    return [ArtworkResponse.model_validate(artwork) for artwork in artworks]


@router.get("/{artwork_id}", response_model=ArtworkResponse)
def get_artwork(artwork_id: str, session: Session = Depends(get_session)):
    query = select(Artwork).where(Artwork.id == artwork_id)
    result = session.execute(query)
    artwork = result.scalar_one_or_none()

    if not artwork:
        raise HTTPException(404, detail=f"Artwork with id {artwork_id} was not found.")

    return ArtworkResponse.model_validate(artwork)


@router.post("", response_model=ImportSummaryResponse)
async def post_artworks(
    files: list[UploadFile],
    last_modified: list[float] | None = Form(None),
    session: Session = Depends(get_session),
):
    """last_modified: per file, ms since epoch (the browser's File.lastModified)."""
    temp_paths = [
        await save_upload_to_temp(file=file, temp_dir=settings.TEMP_DIR)
        for file in files
    ]
    names = [file.filename or path.name for file, path in zip(files, temp_paths)]
    try:
        mtimes = [ms / 1000 for ms in last_modified] if last_modified else None
        if mtimes and len(mtimes) != len(temp_paths):
            mtimes = None
        summary = process_batch(temp_paths, session, copy=False, names=names, mtimes=mtimes)
    finally:
        for path in temp_paths:
            path.unlink(missing_ok=True)
    return ImportSummaryResponse.model_validate(summary, from_attributes=True)


@router.post("/export")
def export_artworks(request: ArtworkExportRequest, session: Session = Depends(get_session)):
    """The original files of these artworks as one zip, in the order given."""
    ids = list(dict.fromkeys(request.artwork_ids))
    found = {a.id: a for a in session.scalars(select(Artwork).where(Artwork.id.in_(ids)))}
    settings.TEMP_DIR.mkdir(parents=True, exist_ok=True)
    path = settings.TEMP_DIR / f"export-{uuid.uuid4().hex}.zip"
    try:
        count = write_zip([found[i] for i in ids if i in found], path)
    except Exception:
        path.unlink(missing_ok=True)
        raise
    if not count:
        path.unlink(missing_ok=True)
        raise HTTPException(404, detail="None of these artworks were found")
    return FileResponse(
        path, media_type="application/zip", filename="atelier.zip",
        background=BackgroundTask(path.unlink, missing_ok=True),
    )


@router.post("/known")
def known_artworks(request: KnownIdsRequest, session: Session = Depends(get_session)):
    """Which of these ids are already in the library (lets clients skip work)."""
    query = select(Artwork.id).where(Artwork.id.in_(request.ids))
    return {"known": [row[0] for row in session.execute(query)]}


@router.post("/ingest")
async def ingest_artwork(
    file: UploadFile,
    metadata: str = Form(...),
    session: Session = Depends(get_session),
):
    """Store a file a client has already classified (e.g. the desktop app
    sending to the NAS). The id must match the file's content hash."""
    try:
        meta = IngestMetadata.model_validate(json.loads(metadata))
    except ValueError as e:
        raise HTTPException(422, detail=f"Invalid metadata: {e}")

    temp_path = await save_upload_to_temp(file=file, temp_dir=settings.TEMP_DIR)
    try:
        if compute_hash(temp_path) != meta.id:
            raise HTTPException(400, detail="File content does not match its id")
        if artwork_exists(session, meta.id):
            return {"status": "duplicate"}
        save_artwork(session, meta.model_dump(mode="json"), temp_path, copy=False)
        session.commit()
    finally:
        temp_path.unlink(missing_ok=True)
    return {"status": "imported"}


@router.patch("/{artwork_id}", response_model=ArtworkResponse)
def update_artwork(
    artwork_id: str,
    update: Annotated[ArtworkUpdate, Query()],
    session: Session = Depends(get_session),
):
    artwork_query = select(Artwork).where(Artwork.id == artwork_id)
    artwork_result = session.execute(artwork_query)
    artwork = artwork_result.scalar_one_or_none()

    if not artwork:
        raise HTTPException(
            404, detail=f"ArtWork with id = {artwork_id} was not found."
        )

    if update.tag_ids is not None:
        existing_tags_query = select(ArtworkTag).where(
            ArtworkTag.artwork_id == artwork_id
        )
        existing_tags_result = session.execute(existing_tags_query)
        existing_tags = existing_tags_result.scalars().all()

        for tag in existing_tags:
            session.delete(tag)

        if update.tag_ids:
            for tag_id in update.tag_ids:
                artwork_tag = ArtworkTag(artwork_id=artwork.id, tag_id=tag_id)
                session.add(artwork_tag)

    if artwork.file_type == "video":
        pass

    elif artwork.file_type == "image":
        if update.subject:
            artwork.subject = update.subject

        if update.art_technique:
            artwork.art_technique = update.art_technique

        if update.image_type:
            artwork.image_type = update.image_type
            # A photograph has no technique, a logo has no subject...
            if update.image_type.name not in TYPES_WITH_SUBJECT:
                artwork.subject = None
            if update.image_type.name not in TYPES_WITH_TECHNIQUE:
                artwork.art_technique = None

        for label in update.clear:
            setattr(artwork, label, None)

    if update.reviewed is not None:
        artwork.reviewed = update.reviewed

    session.add(artwork)
    session.commit()

    return ArtworkResponse.model_validate(artwork)


@router.delete("/")
def delete_artworks(
    payload: ArtworkDeleteRequest, session=Depends(get_session)
) -> bool:
    for artwork_id in payload.artwork_ids:
        query = select(Artwork).where(Artwork.id == artwork_id)
        result = session.execute(query)
        artwork = result.scalar_one_or_none()
        if not artwork:
            raise HTTPException(
                404, detail=f"Artwork with id {artwork_id} was not found."
            )
        settings.resolve_media_path(artwork.file_path).unlink(missing_ok=True)
        thumb_path(artwork.id).unlink(missing_ok=True)
        leave_group(session, artwork)
        session.delete(artwork)
    session.commit()
    return True
