# /// script
# requires-python = ">=3.11"
# dependencies = ["mcp>=1.26,<2", "httpx>=0.27", "pillow>=11"]
# ///
"""MCP server (stdio) for an Atelier library: filter, look at, tag, add and export works.

    uv run mcp/atelier_mcp.py

It is a client of Atelier's HTTP API, so it works with the desktop app and
with a server (NAS). The address comes from ATELIER_URL, else from the
desktop app (its settings, or the port it last used), else http://127.0.0.1:8000. It cannot delete works: it shows
them selected in the app, where the user deletes them.
"""

from __future__ import annotations

import io
import json
import os
import re
import sys
import zipfile
from concurrent.futures import ThreadPoolExecutor
from datetime import UTC, datetime
from pathlib import Path
from typing import Literal

import httpx
from mcp.server.fastmcp import FastMCP, Image
from mcp.server.fastmcp.exceptions import ToolError
from mcp.types import ToolAnnotations
from PIL import Image as Pillow
from PIL import ImageDraw, ImageFont, ImageOps

APP_ID = "dev.atelier.app"
UNSAFE = re.compile(r'[\x00-\x1f<>:"/\\|?*]+')
READ = ToolAnnotations(readOnlyHint=True, openWorldHint=False)
WRITE = ToolAnnotations(readOnlyHint=False, destructiveHint=False, openWorldHint=False)

ImageType = Literal["photograph", "painting", "drawing", "illustration", "comic_art",
                    "graphic_design", "logo", "product_design", "screenshot", "document",
                    "meme"]
Subject = Literal["landscape", "person", "animal", "abstract", "object"]
Technique = Literal["watercolor", "oil", "acrylic", "pencil_sketch", "ink", "collage",
                    "vector_art"]

mcp = FastMCP("atelier", instructions=(
    "An art library. The type, subject and technique labels come from an automatic classifier "
    "and may be wrong: look at a work before describing it. To choose among many, use list_works with "
    "compact and then view_works, which shows 30 in one picture; view_work is for a close look at one. "
    "The user can watch "
    "Atelier while talking to you: show them results there. The library mixes the artist's own work "
    "with other people's images kept as references. Each work has a section: own, reference or "
    "unsorted (nobody has said yet, so it may be a reference). Portfolios, CVs and anything shown "
    "as the artist's use only section own. Versions of one work (other formats, edits, variants) "
    "can be grouped: lists show only the cover, with how many versions there are. Use the cover "
    "unless the user wants another version, e.g. the TIFF to print; list_versions shows them."))

# The same two tags as frontend/src/lib/sections.ts.
SECTION_TAGS = {"own": "own work", "reference": "reference"}


def app_folder() -> Path:
    """The desktop app's settings folder."""
    home = Path.home()
    folder = {"darwin": home / "Library" / "Application Support",
              "win32": Path(os.environ.get("APPDATA", home))}.get(
                  sys.platform, Path(os.environ.get("XDG_CONFIG_HOME", home / ".config")))
    return Path(os.environ.get("ATELIER_CONFIG_DIR") or folder / APP_ID)


def app_file(name: str) -> dict:
    """A JSON file the desktop app shares; {} when missing or unreadable."""
    try:
        data = json.loads((app_folder() / name).read_text("utf-8"))
        return data if isinstance(data, dict) else {}
    except (OSError, ValueError):
        return {}


def base_url() -> str:
    if url := os.environ.get("ATELIER_URL"):
        return url.rstrip("/")
    config = app_file("atelier-config.json")
    if config.get("mode") == "remote" and config.get("apiBase"):
        return config["apiBase"].rstrip("/")
    return str(app_file("api.json").get("url") or "http://127.0.0.1:8000").rstrip("/")


def tell_app(view: dict | None = None) -> bool:
    """Make the desktop app refresh and, with a view, show those works."""
    folder = app_folder()
    if not folder.is_dir():
        return False
    now = datetime.now(UTC).isoformat()
    message = {"at": now, "view": {"at": now, **view} if view
               else app_file("from-claude.json").get("view")}
    partial = folder / f"from-claude.{os.getpid()}.partial"
    partial.write_text(json.dumps(message, ensure_ascii=False), "utf-8")
    partial.replace(folder / "from-claude.json")  # The app never reads half a file.
    return True


def show(ids: list[str], title: str, select: bool = False) -> str:
    sent = tell_app({"title": title.strip()[:120] or "Selection", "ids": ids, "select": select})
    if not sent:
        return "Not shown: the Atelier desktop app has never been opened on this computer"
    return f"{len(ids)} works sent to the Atelier desktop app (it shows them if it is open)"


def call(method: str, path: str, **kwargs) -> httpx.Response:
    # Every tool goes through here, so the switch in Atelier's settings stops them all.
    if app_file("atelier-config.json").get("mcpEnabled") is False:
        raise ToolError("Claude (MCP) is off in Atelier's settings. The user can turn it on there.")
    url = base_url()
    try:
        # retries: only for connections that never opened, so nothing is sent twice.
        with httpx.Client(transport=httpx.HTTPTransport(retries=2),
                          timeout=httpx.Timeout(120, connect=8)) as client:
            response = client.request(method, url + path, **kwargs)
    except httpx.HTTPError as exc:
        raise ToolError(f"Atelier does not answer at {url} ({type(exc).__name__}). Is the app or "
                        "the server running, and the VPN on?") from None
    if response.is_error:
        raise ToolError(f"Atelier answered {response.status_code}: {response.text[:300]}")
    return response


def section_of(work: dict) -> str:
    names = {t["name"].lower() for t in work.get("tags", [])}
    # Marked as both: a reference, the safe side.
    return next((s for s in ("reference", "own") if SECTION_TAGS[s] in names), "unsorted")


def brief(work: dict) -> dict:
    versions = {"versions": work["group_size"]} if work.get("group_size", 0) > 1 else {}
    return versions | {
        "id": work["id"], "name": work.get("original_name"), "file": work["file_extension"],
        "section": section_of(work),
        "type": work.get("image_type"), "subject": work.get("subject"),
        "technique": work.get("art_technique"), "date": (work.get("taken_at") or "")[:10] or None,
        "folder": work.get("source_folder"), "tags": [t["name"] for t in work.get("tags", [])
                 if t["name"].lower() not in SECTION_TAGS.values()],
        "colors": ["#{r:02x}{g:02x}{b:02x}".format(**c) for c in work.get("colors", [])[:5]],
    }


def covers(works: list[dict]) -> list[dict]:
    """One work per group: the cover or, if the filters left it out, the first version."""
    shown: dict[str, dict] = {}
    for work in works:
        key = work.get("group_id") or work["id"]
        if key not in shown or work["id"] == key:
            shown[key] = work
    return list(shown.values())


def all_tags() -> dict[str, int]:
    return {t["name"].lower(): t["id"] for t in call("GET", "/tags/").json()}


def get_work(work_id: str) -> dict:
    if not work_id.isalnum():
        raise ToolError(f"Invalid id: {work_id!r}")
    return call("GET", f"/artworks/{work_id}").json()


@mcp.tool(annotations=READ)
def library_info() -> dict:
    """Address of the library, its source folders, years and tags. Good first call."""
    return {"url": base_url(), "folders": call("GET", "/artworks/folders").json(),
            "years": call("GET", "/artworks/years").json(),
            "tags": [t["name"] for t in call("GET", "/tags/").json()]}


@mcp.tool(annotations=READ)
def list_works(name: str = "", image_type: ImageType | None = None, subject: Subject | None = None,
               technique: Technique | None = None,
               section: Literal["own", "unsorted", "reference", "all"] | None = None,
               tag: str = "", folder: str = "",
               date_from: str = "", date_to: str = "", color: str = "",
               color_tolerance: int = 25, show_in_atelier: bool = False, title: str = "",
               file_type: Literal["image", "video"] | None = "image",
               sort: Literal["newest", "oldest", "added"] = "newest",
               limit: int = 40, offset: int = 0, compact: bool = False) -> dict:
    """Filter the library; all filters combine. References are left out unless
    section is reference or all. For a portfolio use section own. name: part of the file name.
    folder includes subfolders. Dates: YYYY-MM-DD. color: hex such as #1e50c8;
    color_tolerance: 10 strict to 50 loose. show_in_atelier: also put ALL the
    matches on the user's screen in Atelier under this title. Use it when they
    ask to find, filter or see works. compact: only id, name, type and folder,
    enough to choose which ones to look at with view_works."""
    params: dict = {"q": name, "image_type": image_type, "subject": subject,
                    "art_technique": technique, "source_folder": folder, "date_from": date_from,
                    "date_to": date_to, "file_type": file_type, "sort": sort}
    params = {k: v for k, v in params.items() if v}
    if tag:
        tag_id = all_tags().get(tag.strip().lower())
        if tag_id is None:
            raise ToolError(f"No tag called {tag!r}")
        params["tag_ids"] = tag_id
    if color:
        if not re.fullmatch(r"#?[0-9a-fA-F]{6}", color):
            raise ToolError("color must look like #1e50c8")
        params["colors"] = ",".join(str(b) for b in bytes.fromhex(color.lstrip("#")))
        params["color_threshold"] = max(1, min(color_tolerance, 100))
    works = call("GET", "/artworks/", params=params).json()
    hidden = 0
    if section is None:
        everything, works = works, [w for w in works if section_of(w) != "reference"]
        hidden = len(covers(everything)) - len(covers(works))
    elif section != "all":
        works = [w for w in works if section_of(w) == section]
    works = covers(works)
    limit, offset = max(1, min(limit, 200)), max(0, offset)
    result = {"total": len(works), "references_left_out": hidden, "offset": offset,
              "works": [{k: v for k, v in brief(w).items()
                         if not compact or k in ("id", "name", "type", "folder", "versions")}
                        for w in works[offset:offset + limit]]}
    if show_in_atelier:
        result["atelier"] = show([w["id"] for w in works], title or name or tag or color)
    return result


def check_known(work_ids: list[str]) -> list[str]:
    ids = list(dict.fromkeys(work_ids))
    if not 1 <= len(ids) <= 2000:
        raise ToolError("Give between 1 and 2000 works")
    known = set(call("POST", "/artworks/known", json={"ids": ids}).json()["known"])
    if missing := [i for i in ids if i not in known]:
        raise ToolError(f"Not in the library: {', '.join(missing[:10])}")
    return ids


@mcp.tool(annotations=READ)
def list_versions(work_id: str) -> list[dict]:
    """All the versions of a work (other formats, edits, variants), the cover first."""
    if not work_id.isalnum():
        raise ToolError(f"Invalid id: {work_id!r}")
    return [brief(w) for w in call("GET", f"/groups/{work_id}").json()]


@mcp.tool(annotations=WRITE)
def group_works(work_ids: list[str], cover_id: str) -> dict:
    """Keep versions of the same work together behind one cover, or change the
    cover of a group. Only when the user asked for it or confirmed your proposal
    (show_works). Nothing is deleted; the user can separate them in Atelier."""
    ids = check_known(work_ids)
    if len(ids) < 2 or cover_id not in ids:
        raise ToolError("Give at least two works, one of them the cover")
    made = call("POST", "/groups", json={"artwork_ids": ids, "cover_id": cover_id}).json()
    tell_app()
    return {"cover": cover_id, "versions": len(made)}


@mcp.tool(annotations=WRITE)
def show_works(work_ids: list[str], title: str) -> str:
    """Put exactly these works, in this order, on the user's screen in Atelier,
    e.g. a selection you made by looking at them."""
    return show(check_known(work_ids), title)


@mcp.tool(annotations=WRITE)
def suggest_deletion(work_ids: list[str], reason: str) -> str:
    """For when the user wants works deleted. Shows them already selected in
    Atelier; the user checks them and presses Delete there. This tool deletes
    nothing: say so, and do not look for another way to delete."""
    return show(check_known(work_ids), f"To delete: {reason}", select=True)


@mcp.tool(annotations=READ)
def view_work(work_id: str, max_side: int = 1024) -> list:
    """See one image (made smaller) with its details."""
    return picture(get_work(work_id), max_side)


SHEET, COLUMNS, CELL, LABEL = 30, 6, 240, 26


@mcp.tool(annotations=READ)
def view_works(work_ids: list[str], offset: int = 0) -> list:
    """See many works at once: one picture with up to 30 numbered thumbnails, and
    which id each number is. Far cheaper than view_work for choosing or comparing.
    Give all the ids and go on with offset."""
    ids, offset = check_known(work_ids), max(0, offset)
    if not (page := ids[offset:offset + SHEET]):
        raise ToolError(f"There are only {len(ids)} works")

    def load(work_id: str) -> tuple[dict, Pillow.Image | None]:
        work = get_work(work_id)
        try:
            data = call("GET", f"/thumbs/{work_id}.jpg").content
            return work, Pillow.open(io.BytesIO(to_jpeg(data, CELL - 8)))
        except (ToolError, OSError, ValueError):
            return work, None

    with ThreadPoolExecutor(4) as pool:
        loaded = list(pool.map(load, page))
    rows = -(-len(page) // COLUMNS)
    sheet = Pillow.new("RGB", (min(len(page), COLUMNS) * CELL, rows * (CELL + LABEL)), "white")
    draw, font, lines = ImageDraw.Draw(sheet), ImageFont.load_default(20), []
    for i, (work, thumb) in enumerate(loaded):
        number, x, y = offset + i + 1, i % COLUMNS * CELL, i // COLUMNS * (CELL + LABEL)
        draw.text((x + 6, y + 1), str(number), "black", font)
        if thumb:
            sheet.paste(thumb, (x + (CELL - thumb.width) // 2, y + LABEL))
        lines.append(f"{number} {work['id']} {work.get('original_name') or ''} "
                     f"[{section_of(work)}]{'' if thumb else ' (no thumbnail)'}")
    out = io.BytesIO()
    sheet.save(out, "JPEG", quality=85)
    if len(ids) > offset + SHEET:
        lines.append(f"More: call again with offset={offset + SHEET} ({len(ids)} in total)")
    return [Image(data=out.getvalue(), format="jpeg"), "\n".join(lines)]


@mcp.tool(annotations=READ)
def get_copied_works(max_side: int = 1024, offset: int = 0) -> list:
    """See the works the user last copied in Atelier (one or several). Use it when
    they say things like "the ones I copied". Shows 10 images at a time."""
    copied = app_file("copied.json")
    ids = [i for i in copied.get("ids", []) if isinstance(i, str)]
    if not ids:
        raise ToolError("Nothing copied yet: select works in Atelier and press Copy")
    offset = max(0, offset)
    result: list = [f"{len(ids)} copied at {copied.get('at')}. Ids: {' '.join(ids)}"]
    for work_id in ids[offset:offset + 10]:
        try:
            result += picture(get_work(work_id), max_side)
        except ToolError as exc:
            result.append(f"{work_id}: {exc}")
    if len(ids) > offset + 10:
        result.append(f"More: call again with offset={offset + 10}")
    return result


def picture(work: dict, max_side: int) -> list:
    if work["file_type"] != "image":
        raise ToolError("Only images can be viewed")
    size = max(128, min(max_side, 1600))
    try:
        data = to_jpeg(call("GET", work["file_url"]).content, size)
    except (OSError, ValueError):  # A format Pillow cannot read here: use Atelier's thumbnail.
        data = call("GET", f"/thumbs/{work['id']}.jpg").content
    return [Image(data=data, format="jpeg"), json.dumps(brief(work), ensure_ascii=False)]


def to_jpeg(data: bytes, max_side: int) -> bytes:
    image = ImageOps.exif_transpose(Pillow.open(io.BytesIO(data)))
    image.thumbnail((max_side, max_side))
    if image.mode in ("RGBA", "LA", "PA") or "transparency" in image.info:
        image = image.convert("RGBA")  # Transparent parts become white, not black.
        image = Pillow.alpha_composite(Pillow.new("RGBA", image.size, "white"), image)
    out = io.BytesIO()
    image.convert("RGB").save(out, "JPEG", quality=90)
    return out.getvalue()


@mcp.tool(annotations=WRITE)
def export_works(work_ids: list[str], name: str = "atelier-export",
                 as_zip: bool = False, for_slides: bool = False, destination: str = "",
                 only_own: bool = True) -> dict:
    """Download works to this computer, as a new folder or a zip, numbered in the
    order given, with a works.json that lists their details. for_slides turns
    images into JPEGs of at most 2400 px, ready for a presentation. destination:
    an existing folder (default ~/Downloads). Never overwrites. only_own: refuses
    works that are not in section own. Turn it off only if the user asked for
    references or unsorted works, never for a portfolio."""
    ids = list(dict.fromkeys(work_ids))
    if not 1 <= len(ids) <= 300:
        raise ToolError("Give between 1 and 300 works")
    parent = Path(destination).expanduser() if destination else Path.home() / "Downloads"
    if not parent.is_dir():
        raise ToolError(f"Folder not found: {parent}")
    works = [get_work(i) for i in ids]  # Check them all before writing anything.
    if only_own and (others := [w["id"] for w in works if section_of(w) != "own"]):
        raise ToolError(f"{len(others)} of {len(works)} are not confirmed as the artist's own work "
                        f"(references or unsorted): {', '.join(others[:20])}. Leave them out, or show "
                        "them in Atelier so the user can sort them.")

    stem = UNSAFE.sub("_", name).strip(" .")[:80] or "atelier-export"
    suffix = ".zip" if as_zip else ""
    target = parent / f"{stem}{suffix}"
    if target.exists():
        target = parent / f"{stem}-{datetime.now():%Y%m%d-%H%M%S-%f}{suffix}"

    manifest, not_converted = [], []
    bundle = zipfile.ZipFile(target, "x", zipfile.ZIP_STORED) if as_zip else None
    if not bundle:
        target.mkdir()
    try:
        def put(filename: str, data: bytes) -> None:
            if bundle:
                bundle.writestr(filename, data)
            else:
                (target / filename).write_bytes(data)

        for number, work in enumerate(works, start=1):
            data, extension = call("GET", work["file_url"]).content, work["file_extension"]
            if for_slides and work["file_type"] == "image":
                try:
                    data, extension = to_jpeg(data, 2400), "jpg"
                except (OSError, ValueError):
                    not_converted.append(work["id"])
            label = UNSAFE.sub("_", Path(work.get("original_name") or "").stem).strip(" .")
            filename = f"{number:03d}-{label[:100] or work['id'][:12]}.{extension}"
            put(filename, data)
            manifest.append({"filename": filename} | brief(work))
        put("works.json", json.dumps(manifest, ensure_ascii=False, indent=2).encode())
    except Exception as exc:
        raise ToolError(f"Stopped after {len(manifest)} of {len(works)} files, "
                        f"in {target}: {exc}") from None
    finally:
        if bundle:
            bundle.close()
    return {"path": str(target), "files": [m["filename"] for m in manifest],
            "not_converted": not_converted}


@mcp.tool(annotations=WRITE)
def tag_works(work_ids: list[str], tag: str) -> dict:
    """Add one tag to works, e.g. "portfolio". Creates the tag if needed and keeps
    the tags they already have."""
    name = tag.strip()
    if not name:
        raise ToolError("The tag is empty")
    if name.lower() in SECTION_TAGS.values():
        raise ToolError("Use set_section for own work and references")
    works = [get_work(i) for i in dict.fromkeys(work_ids)]
    tag_id = all_tags().get(name.lower())
    if tag_id is None:
        tag_id = call("POST", "/tags/", json={"name": name}).json()["id"]
    changed = 0
    for work in works:
        current = [t["id"] for t in work["tags"]]
        if tag_id not in current:
            call("PATCH", f"/artworks/{work['id']}", params={"tag_ids": [*current, tag_id]})
            changed += 1
    tell_app()
    return {"tag": name, "changed": changed, "already_tagged": len(works) - changed}


@mcp.tool(annotations=WRITE)
def set_section(work_ids: list[str], section: Literal["own", "reference"]) -> dict:
    """Move works to the artist's own work or to references (other people's
    images). Only when the user said which ones they are or confirmed your
    proposal: whose work it is cannot be known by looking. To propose, use
    show_works; the user can also move them in Atelier."""
    works = [get_work(i) for i in check_known(work_ids)]
    tag_id = call("POST", "/tags/", json={"name": SECTION_TAGS[section]}).json()["id"]
    moving = [w for w in works if section_of(w) != section]
    for work in moving:
        keep = [t["id"] for t in work["tags"] if t["name"].lower() not in SECTION_TAGS.values()]
        call("PATCH", f"/artworks/{work['id']}", params={"tag_ids": [*keep, tag_id]})
    tell_app()
    return {"section": section, "moved": len(moving), "already_there": len(works) - len(moving)}


@mcp.tool(annotations=WRITE)
def classify_works(work_ids: list[str], image_type: ImageType | None = None,
                   subject: Subject | Literal["none"] | None = None,
                   technique: Technique | Literal["none"] | None = None,
                   reviewed: bool | None = None) -> dict:
    """Correct the labels of images. Look at them first (view_works shows 30 at
    once). Only the labels given change; "none" empties one that does not apply.
    Only photographs, paintings, drawings, illustrations and comics have a
    subject, and the same except photographs have a technique: with another
    type they are emptied. screenshot, document and meme are for clutter that is
    not artwork. reviewed: mark as checked, only if the user confirmed them."""
    labels = {"image_type": image_type, "subject": subject, "art_technique": technique}
    params: dict = {k: v for k, v in labels.items() if v and v != "none"}
    if clear := [k for k, v in labels.items() if v == "none"]:
        params["clear"] = clear
    if reviewed is not None:
        params["reviewed"] = str(reviewed).lower()
    if not params:
        raise ToolError("Give at least one label to change")
    with ThreadPoolExecutor(4) as pool:
        works = list(pool.map(get_work, dict.fromkeys(work_ids)))
        if any(w["file_type"] != "image" for w in works):
            raise ToolError("Only images have labels")
        list(pool.map(lambda w: call("PATCH", f"/artworks/{w['id']}", params=params), works))
    tell_app()
    return {"changed": len(works)}


@mcp.tool(annotations=WRITE)
def add_works(paths: list[str]) -> dict:
    """Upload image or video files from this computer to the library. The originals stay."""
    if not 1 <= len(paths) <= 100:
        raise ToolError("Give between 1 and 100 files")
    total = {"imported": [], "duplicates": [], "skipped": []}
    for raw in paths:
        path = Path(raw).expanduser()
        if not path.is_file():
            total["skipped"].append({"name": raw, "reason": "file not found"})
            continue
        with path.open("rb") as handle:
            result = call("POST", "/artworks", files=[("files", (path.name, handle))],
                          data={"last_modified": str(path.stat().st_mtime * 1000)}).json()
        for key in total:
            total[key] += result.get(key, [])
    tell_app()
    return total


if __name__ == "__main__":
    mcp.run()
