"""Dates, original names and source folders: recorded on import, used to
sort and filter. Also the clutter categories and requeueing."""

import json
import os
import sqlite3
import subprocess
import sys
from datetime import datetime

import pytest
from PIL import Image

pytestmark = pytest.mark.usefixtures("no_network")

JAN_2022 = datetime(2022, 1, 15, 10, 0).timestamp()
JUN_2024 = datetime(2024, 6, 1, 12, 0).timestamp()


@pytest.fixture
def dated_folder(tmp_path):
    folder = tmp_path / "Pictures"
    (folder / "trip").mkdir(parents=True)
    Image.new("RGB", (32, 32), (10, 10, 200)).save(folder / "old-sky.png")
    Image.new("RGB", (32, 32), (200, 10, 10)).save(folder / "trip" / "new-cat.png")
    os.utime(folder / "old-sky.png", (JAN_2022, JAN_2022))
    os.utime(folder / "trip" / "new-cat.png", (JUN_2024, JUN_2024))

    exif = Image.Exif()
    exif[306] = "2019:03:04 05:06:07"  # DateTime
    Image.new("RGB", (32, 32), (10, 200, 10)).save(folder / "photo.jpg", exif=exif)
    return folder


def import_root(client, folder):
    files = client.post("/import/scan", json={"folder": str(folder)}).json()["files"]
    return client.post("/import/files", json={"paths": files, "root": str(folder)}).json()


def names(client, **params):
    return [a["original_name"] for a in client.get("/artworks/", params=params).json()]


def test_import_records_dates_names_and_folders(start_app, dated_folder):
    client = start_app()
    import_root(client, dated_folder)
    by_name = {a["original_name"]: a for a in client.get("/artworks/").json()}

    assert by_name["photo.jpg"]["taken_at"].startswith("2019-03-04T05:06:07")  # EXIF wins
    assert by_name["old-sky.png"]["taken_at"].startswith("2022-01-15")  # file date
    assert by_name["new-cat.png"]["source_folder"] == "Pictures/trip"
    assert by_name["old-sky.png"]["source_folder"] == "Pictures"
    assert all(a["added_at"] for a in by_name.values())
    assert client.get("/artworks/folders").json() == [
        {"folder": "Pictures", "count": 2}, {"folder": "Pictures/trip", "count": 1},
    ]


def test_sort_and_filter_by_date_folder_and_name(start_app, dated_folder):
    client = start_app()
    import_root(client, dated_folder)

    assert names(client) == ["new-cat.png", "old-sky.png", "photo.jpg"]
    assert names(client, sort="oldest") == ["photo.jpg", "old-sky.png", "new-cat.png"]
    assert names(client, date_from="2021-01-01", date_to="2022-12-31") == ["old-sky.png"]
    assert names(client, source_folder="Pictures/trip") == ["new-cat.png"]
    assert len(names(client, source_folder="Pictures")) == 3  # includes subfolders
    assert names(client, source_folder="Pic") == []  # whole folder names only
    assert names(client, q="SKY") == ["old-sky.png"]
    assert client.get("/artworks/years").json() == [
        {"year": 2024, "count": 1}, {"year": 2022, "count": 1}, {"year": 2019, "count": 1},
    ]


def test_upload_uses_browser_last_modified(start_app, dated_folder):
    client = start_app()
    data = (dated_folder / "old-sky.png").read_bytes()
    client.post(
        "/artworks",
        files=[("files", ("old-sky.png", data, "image/png"))],
        data={"last_modified": str(int(JUN_2024 * 1000))},
    )
    [artwork] = client.get("/artworks/").json()
    assert artwork["taken_at"].startswith("2024-06-01")
    assert artwork["original_name"] == "old-sky.png" and artwork["source_folder"] is None


def test_image_type_filter_works_without_file_type(start_app, dated_folder):
    client = start_app()  # the fake classifier marks every image "painting"
    import_root(client, dated_folder)
    assert len(names(client, image_type="painting")) == 3
    assert names(client, image_type="screenshot") == []


def test_requeue_skips_reviewed(start_app, monkeypatch, dated_folder):
    client = start_app()
    import_root(client, dated_folder)
    first = client.get("/artworks/").json()[0]
    client.patch(f"/artworks/{first['id']}", params={"reviewed": True})

    assert client.post("/queue/requeue").json() == {"requeued": 2}
    queued = {a["id"] for a in client.get("/queue", params={"limit": 10}).json()["items"]}
    assert first["id"] not in queued and len(queued) == 2


def test_old_database_is_migrated(start_app, tmp_path):
    data_dir = tmp_path / "old"
    data_dir.mkdir()
    with sqlite3.connect(data_dir / "atelier.db") as db:  # schema of the first release
        db.executescript("""
            CREATE TABLE artworks (id VARCHAR PRIMARY KEY, file_type VARCHAR, file_path VARCHAR,
                file_extension VARCHAR, image_type VARCHAR, subject VARCHAR,
                art_technique VARCHAR, reviewed BOOLEAN);
            INSERT INTO artworks VALUES ('abc', 'image', 'images/abc.png', 'png',
                'painting', NULL, NULL, 0);
        """)
    client = start_app(data_dir)
    [artwork] = client.get("/artworks/").json()
    assert artwork["classified"] is True and artwork["taken_at"] is None


def test_backfill_from_originals_map(start_app, dated_folder, tmp_path):
    from conftest import BACKEND_DIR

    client = start_app()
    files = client.post("/import/scan", json={"folder": str(dated_folder)}).json()["files"]
    client.post("/import/files", json={"paths": files})  # no root: no folders recorded
    out = tmp_path / "originals.json"
    subprocess.run(
        [sys.executable, "tools/hash_originals.py", str(dated_folder), "ari", str(out),
         "--exclude", "trip"],
        cwd=BACKEND_DIR, check=True, capture_output=True,
    )
    from database.engine import engine

    with engine.begin() as db:
        db.exec_driver_sql("UPDATE artworks SET taken_at = NULL, original_name = NULL,"
                           " source_folder = NULL, added_at = NULL")

    from tools.backfill_metadata import backfill

    counts = backfill(json.loads(out.read_text()))
    by_name = {a["original_name"]: a for a in client.get("/artworks/").json()}
    assert counts["named"] == 2  # trip/ was excluded from the map
    assert by_name["old-sky.png"]["source_folder"] == "ari"
    assert by_name["old-sky.png"]["taken_at"].startswith("2022-01-15")
    assert by_name["photo.jpg"]["taken_at"].startswith("2019-03-04")
    assert all(a["added_at"] for a in by_name.values())
