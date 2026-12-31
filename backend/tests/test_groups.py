import subprocess

import pytest
from PIL import Image, ImageDraw


def drawing(path, shift=0, tint=(255, 255, 255), size=(300, 200)):
    image = Image.new("RGB", (300, 200), tint)
    draw = ImageDraw.Draw(image)
    draw.ellipse((30 + shift, 30, 130 + shift, 150), fill=(20, 40, 90))
    draw.rectangle((170 + shift, 60, 270, 190 - shift), fill=(150, 60, 30))
    image.resize(size).save(path)


def add(client, *paths):
    files = [("files", (p.name, p.read_bytes())) for p in paths]
    assert len(client.post("/artworks", files=files).json()["imported"]) == len(paths)
    byname = {a["original_name"]: a["id"] for a in client.get("/artworks/").json()}
    return [byname[p.name] for p in paths]


@pytest.fixture
def three(start_app, tmp_path):
    client = start_app()
    paths = [tmp_path / n for n in ("a.jpg", "a.bmp", "a-red.png")]
    drawing(paths[0])
    drawing(paths[1], size=(600, 400))
    drawing(paths[2], tint=(255, 220, 210))
    return client, add(client, *paths)


def versions(client, id):
    return [a["id"] for a in client.get(f"/groups/{id}").json()]


def test_group_change_cover_and_separate(three):
    client, (a, b, c) = three
    client.post("/groups", json={"artwork_ids": [a, b]})
    made = client.post("/groups", json={"artwork_ids": [b, c], "cover_id": c}).json()
    assert {w["id"] for w in made} == {a, b, c}  # a came along with b
    assert made[0]["id"] == c and all(w["group_id"] == c and w["group_size"] == 3 for w in made)
    assert len(client.get("/artworks/").json()) == 3
    client.post("/groups/separate", json={"artwork_ids": [b]})
    assert versions(client, a) == [c, a] and versions(client, b) == [b]
    client.post("/groups/separate", json={"artwork_ids": [a]})
    assert all(w["group_id"] is None and w["group_size"] == 0
               for w in client.get("/artworks/").json())


def test_deleting_the_cover_keeps_the_others_together(three):
    client, (a, b, c) = three
    client.post("/groups", json={"artwork_ids": [a, b, c]})
    client.request("DELETE", "/artworks/", json={"artwork_ids": [a]})
    left = client.get(f"/groups/{b}").json()
    assert {w["id"] for w in left} == {b, c} and left[0]["group_id"] == left[0]["id"]
    client.request("DELETE", "/artworks/", json={"artwork_ids": [b]})
    assert client.get(f"/artworks/{c}").json()["group_id"] is None


def test_wrong_groups_are_refused(three):
    client, (a, b, c) = three
    assert client.post("/groups", json={"artwork_ids": [a, a]}).status_code == 422
    assert client.post("/groups", json={"artwork_ids": [a, b], "cover_id": c}).status_code == 422
    assert client.post("/groups", json={"artwork_ids": [a, "nope"]}).status_code == 404


def test_suggestions(three, tmp_path):
    client, ids = three
    other = tmp_path / "other.png"
    image = Image.new("RGB", (300, 200), "black")
    ImageDraw.Draw(image).polygon([(10, 190), (290, 190), (150, 10)], fill="white")
    image.save(other)
    for name, color in (("paper1.png", "white"), ("paper2.png", "ivory")):
        Image.new("RGB", (300, 200), color).save(tmp_path / name)
    add(client, other, tmp_path / "paper1.png", tmp_path / "paper2.png")
    found = client.get("/groups/suggestions").json()
    assert found["pending"] == 0
    assert [{w["id"] for w in s} for s in found["sets"]] == [set(ids)]
    assert found["sets"][0][0]["file_extension"] != "bmp"
    client.post("/groups", json={"artwork_ids": ids[:2]})
    assert len(client.get("/groups/suggestions").json()["sets"][0]) == 3
    client.post("/groups", json={"artwork_ids": ids})
    assert client.get("/groups/suggestions").json()["sets"] == []
    client.post("/groups/separate", json={"artwork_ids": [ids[2]]})
    assert client.get("/groups/suggestions").json()["sets"] == []  # Not proposed again.


def test_not_similar_is_remembered(three):
    client, ids = three
    client.post("/groups/not-similar", json={"artwork_ids": ids})
    client.post("/groups/not-similar", json={"artwork_ids": ids})
    assert client.get("/groups/suggestions").json()["sets"] == []


def test_video_preview(start_app, tmp_path):
    exe = pytest.importorskip("imageio_ffmpeg").get_ffmpeg_exe()
    movie = tmp_path / "old.avi"
    subprocess.run([exe, "-loglevel", "error", "-f", "lavfi", "-i", "testsrc=s=161x121:d=2",
                    "-c:v", "mjpeg", str(movie)], check=True)
    client = start_app()
    id = add(client, movie)[0]
    thumb = client.get(client.get(f"/artworks/{id}").json()["thumb_url"])
    assert thumb.status_code == 200 and thumb.content[:2] == b"\xff\xd8"


def test_without_ffmpeg_videos_still_work(start_app, tmp_path, monkeypatch):
    client = start_app()
    import pipeline.video

    monkeypatch.setattr(pipeline.video, "ffmpeg", lambda: None)
    movie = tmp_path / "a.mkv"
    movie.write_bytes(b"not a real video")
    id = add(client, movie)[0]
    assert client.get(f"/thumbs/{id}.jpg").status_code == 404
    assert client.get(f"/videos/{id}.mkv").content == b"not a real video"


@pytest.mark.parametrize("mode", ["local", "remote"])
def test_unusual_formats_are_kept(start_app, tmp_path, monkeypatch, mode):
    client = start_app()
    import settings

    monkeypatch.setattr(settings, "MODE", mode)
    raw = tmp_path / "photo.cr3"
    raw.write_bytes(b"a raw photo")
    work = client.get(f"/artworks/{add(client, raw)[0]}").json()
    assert (work["file_type"], work["file_extension"]) == ("image", "cr3")
    assert work["classified"] and work["image_type"] is None  # It never waits in the queue.
    assert client.get(work["file_url"]).content == b"a raw photo"
    assert client.get("/groups/suggestions").json() == {"pending": 0, "sets": []}


def test_one_of_a_set_is_left_out(three):
    client, (a, b, c) = three
    client.post("/groups/not-similar", json={"artwork_ids": [a, b], "others": [c]})
    found = client.get("/groups/suggestions").json()["sets"]
    assert [{w["id"] for w in s} for s in found] == [{a, b}]
