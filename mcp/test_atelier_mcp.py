"""Runs the MCP server against a real Atelier backend on a temporary library.

    ATELIER_PYTHON=backend/.venv/bin/python \
      uv run --with 'mcp>=1.26,<2' --with httpx --with pillow --with pytest pytest mcp
"""

import io
import json
import os
import socket
import subprocess
import sys
import time
import zipfile
from pathlib import Path

import httpx
import pytest
from mcp.server.fastmcp.exceptions import ToolError
from PIL import Image

sys.path.insert(0, str(Path(__file__).parent))
import atelier_mcp as am  # noqa: E402

BACKEND = Path(__file__).parent.parent / "backend"


@pytest.fixture(scope="module", autouse=True)
def not_the_real_app(tmp_path_factory):
    os.environ["ATELIER_CONFIG_DIR"] = str(tmp_path_factory.mktemp("app"))
    yield
    del os.environ["ATELIER_CONFIG_DIR"]


@pytest.fixture
def config_dir(tmp_path, monkeypatch):
    monkeypatch.setenv("ATELIER_CONFIG_DIR", str(tmp_path))
    return tmp_path


@pytest.fixture(scope="module")
def server(tmp_path_factory):
    with socket.socket() as probe:
        probe.bind(("127.0.0.1", 0))
        port = probe.getsockname()[1]
    # remote mode stores uploads without running the image classifier
    env = dict(os.environ, ATELIER_MODE="remote",
               ATELIER_DATA_DIR=str(tmp_path_factory.mktemp("library")))
    env.pop("ATELIER_SERVER_URL", None)
    process = subprocess.Popen([os.environ.get("ATELIER_PYTHON", sys.executable), "run.py",
                                "--port", str(port)], cwd=BACKEND, env=env)
    url = f"http://127.0.0.1:{port}"
    os.environ["ATELIER_URL"] = url
    try:
        for _ in range(200):
            try:
                httpx.get(url + "/health", timeout=1)
                break
            except httpx.HTTPError:
                assert process.poll() is None, "the backend stopped"
                time.sleep(0.2)
        yield url
    finally:
        process.terminate()
        process.wait(10)
        del os.environ["ATELIER_URL"]


@pytest.fixture(scope="module")
def works(server, tmp_path_factory):
    folder = tmp_path_factory.mktemp("in")
    Image.new("RGB", (3000, 1500), (30, 80, 200)).save(folder / "mar azul.png")
    Image.new("RGBA", (50, 50), (0, 0, 0, 0)).save(folder / "logo.png")
    result = am.add_works([str(folder / "mar azul.png"), str(folder / "logo.png"), "/nope.png"])
    assert sorted(result["imported"]) == ["logo.png", "mar azul.png"]
    assert result["skipped"][0]["reason"] == "file not found"
    return {w["name"]: w["id"] for w in am.list_works()["works"]}


def shown(config_dir):
    return json.loads((config_dir / "from-claude.json").read_text())


def test_show_classify_and_suggest_deletion(works, config_dir):
    sea, logo = works["mar azul.png"], works["logo.png"]
    found = am.list_works(name="azul", show_in_atelier=True, title="Azules")
    assert found["total"] == 1 and "1 works sent" in found["atelier"]
    view = shown(config_dir)["view"]
    assert (view["title"], view["ids"], view["select"]) == ("Azules", [sea], False)

    am.classify_works([sea], image_type="painting", subject="landscape")
    assert am.get_work(sea)["image_type"] == "painting"
    after = shown(config_dir)
    assert after["view"] == view and after["at"] != view["at"]  # refreshes, keeps the view

    am.suggest_deletion([logo, sea], "duplicates")
    view = shown(config_dir)["view"]
    assert view["ids"] == [logo, sea] and view["select"]
    assert am.list_works()["total"] == 2  # nothing deleted
    with pytest.raises(ToolError, match="Not in the library"):
        am.show_works(["nope"], "x")


def test_classify_empties_labels_that_do_not_apply(works):
    sea = works["mar azul.png"]

    def labels():
        work = am.get_work(sea)
        return work["image_type"], work["subject"], work["art_technique"]

    am.classify_works([sea], image_type="painting", subject="landscape", technique="oil")
    am.classify_works([sea], image_type="photograph")
    assert labels() == ("photograph", "landscape", None)
    am.classify_works([sea], image_type="drawing", technique="ink")
    am.classify_works([sea], technique="none")
    assert labels() == ("drawing", "landscape", None)
    am.classify_works([sea], image_type="screenshot")
    assert labels() == ("screenshot", None, None)
    assert am.list_works(image_type="screenshot")["total"] == 1


def test_filter_and_tag(works):
    sea, logo = works["mar azul.png"], works["logo.png"]
    assert [w["id"] for w in am.list_works(name="azul")["works"]] == [sea]
    assert am.tag_works([sea], "Portfolio") == {"tag": "Portfolio", "changed": 1,
                                                "already_tagged": 0}
    am.tag_works([sea], "favorito")
    assert am.tag_works([sea, logo], "portfolio")["changed"] == 1
    assert am.list_works(tag="PORTFOLIO")["total"] == 2
    assert {t["name"] for t in am.get_work(sea)["tags"]} == {"portfolio", "favorito"}
    with pytest.raises(ToolError, match="No tag"):
        am.list_works(tag="nope")


def test_sections(works, tmp_path):
    sea, logo = works["mar azul.png"], works["logo.png"]
    assert {w["section"] for w in am.list_works()["works"]} == {"unsorted"}
    with pytest.raises(ToolError, match="not confirmed"):
        am.export_works([sea], destination=str(tmp_path))
    am.tag_works([sea], "mar")
    assert am.set_section([sea], "own")["moved"] == 1
    assert am.set_section([logo], "reference")["moved"] == 1
    found = am.list_works()
    assert [w["id"] for w in found["works"]] == [sea] and found["references_left_out"] == 1
    assert "mar" in found["works"][0]["tags"] and "own work" not in found["works"][0]["tags"]
    assert [w["id"] for w in am.list_works(section="own")["works"]] == [sea]
    assert [w["id"] for w in am.list_works(section="reference")["works"]] == [logo]
    assert am.list_works(section="all")["total"] == 2
    with pytest.raises(ToolError, match="1 of 2 are not confirmed"):
        am.export_works([sea, logo], destination=str(tmp_path))
    with pytest.raises(ToolError, match="set_section"):
        am.tag_works([logo], "Own Work")
    assert not list(tmp_path.iterdir())
    assert am.set_section([logo, sea], "own") == {"section": "own", "moved": 1, "already_there": 1}
    assert am.list_works(section="reference")["total"] == 0


def test_view(works):
    picture, details = am.view_work(works["mar azul.png"], max_side=300)
    assert Image.open(io.BytesIO(picture.data)).size == (300, 150)
    assert json.loads(details)["name"] == "mar azul.png"


def test_view_many(works, monkeypatch):
    ids = [works["mar azul.png"], works["logo.png"]]
    sheet, text = am.view_works(ids)
    assert Image.open(io.BytesIO(sheet.data)).size == (2 * am.CELL, am.CELL + am.LABEL)
    assert text.splitlines()[0].startswith(f"1 {ids[0]} mar azul.png [")
    assert "no thumbnail" not in text and "More" not in text
    monkeypatch.setattr(am, "SHEET", 1)
    assert "offset=1 (2 in total)" in am.view_works(ids)[1]
    assert am.view_works(ids, offset=1)[1].startswith(f"2 {ids[1]}")
    with pytest.raises(ToolError, match="only 2"):
        am.view_works(ids, offset=2)
    with pytest.raises(ToolError, match="Not in the library"):
        am.view_works(["gone"])


def test_compact_list(works):
    assert set(am.list_works(compact=True, section="all")["works"][0]) == {"id", "name", "type", "folder"}


def test_copied_works(works, config_dir):
    with pytest.raises(ToolError, match="Nothing copied"):
        am.get_copied_works()
    ids = [works["mar azul.png"], works["logo.png"], "gone"]
    (config_dir / "copied.json").write_text(json.dumps({"ids": ids, "at": "now"}))
    result = am.get_copied_works()
    assert [json.loads(result[i])["name"] for i in (2, 4)] == ["mar azul.png", "logo.png"]
    assert "404" in result[5]


def test_address(config_dir, monkeypatch):
    monkeypatch.delenv("ATELIER_URL")
    assert am.base_url() == "http://127.0.0.1:8000"
    (config_dir / "api.json").write_text('{"url": "http://127.0.0.1:5555"}')
    assert am.base_url() == "http://127.0.0.1:5555"
    (config_dir / "atelier-config.json").write_text('{"mode": "remote", "apiBase": "http://nas/"}')
    assert am.base_url() == "http://nas"


def test_switch_in_settings(works, config_dir):
    config = config_dir / "atelier-config.json"
    config.write_text('{"mcpEnabled": false}')
    for tool in (am.library_info, am.list_works, lambda: am.tag_works([works["logo.png"]], "x")):
        with pytest.raises(ToolError, match="off in Atelier"):
            tool()
    config.write_text('{"mcpEnabled": true}')
    assert am.list_works()["total"] == 2


def test_export_folder_for_slides(works, tmp_path):
    ids = [works["mar azul.png"], works["logo.png"]]
    result = am.export_works(ids, "Portfolio", for_slides=True, destination=str(tmp_path))
    out = Path(result["path"])
    assert result["files"] == ["001-mar azul.jpg", "002-logo.jpg"]
    assert Image.open(out / "001-mar azul.jpg").size == (2400, 1200)
    assert Image.open(out / "002-logo.jpg").getpixel((5, 5)) == (255, 255, 255)
    assert [w["id"] for w in json.loads((out / "works.json").read_text())] == ids
    again = am.export_works(ids, "Portfolio", destination=str(tmp_path))
    assert again["path"] != result["path"]


def test_export_zip_and_name_cannot_escape(works, tmp_path):
    result = am.export_works([works["logo.png"]], "../x", as_zip=True, destination=str(tmp_path))
    assert Path(result["path"]).parent == tmp_path
    assert zipfile.ZipFile(result["path"]).namelist() == ["001-logo.png", "works.json"]


def test_clear_error_when_atelier_is_off(monkeypatch):
    monkeypatch.setenv("ATELIER_URL", "http://127.0.0.1:9")
    with pytest.raises(ToolError, match="does not answer"):
        am.library_info()


def test_versions_show_as_one_work(server, tmp_path, config_dir):
    paths = []
    for name, color in (("poster.jpg", "red"), ("poster.bmp", "green"), ("poster-old.png", "blue")):
        Image.new("RGB", (40, 30), color).save(tmp_path / name)
        paths.append(str(tmp_path / name))
    am.add_works(paths)
    ids = {w["name"]: w["id"] for w in am.list_works(name="poster")["works"]}
    assert len(ids) == 3
    cover = ids["poster.jpg"]
    with pytest.raises(ToolError):
        am.group_works([ids["poster.bmp"], ids["poster-old.png"]], cover)
    assert am.group_works(list(ids.values()), cover) == {"cover": cover, "versions": 3}
    found = am.list_works(name="poster", compact=True)
    assert found["total"] == 1
    assert found["works"][0]["id"] == cover and found["works"][0]["versions"] == 3
    # The filter leaves the cover out: another version stands for the group.
    assert am.list_works(name="poster-old")["works"][0]["id"] == ids["poster-old.png"]
    versions = am.list_versions(ids["poster.bmp"])
    assert versions[0]["id"] == cover and {v["file"] for v in versions} == {"jpg", "bmp", "png"}
