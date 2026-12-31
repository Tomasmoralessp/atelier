import io
import zipfile


def test_export_zip(start_app, mixed_folder, tmp_path):
    client = start_app()
    paths = [str(mixed_folder / "blue.png"), str(mixed_folder / "series" / "red.jpg")]
    client.post("/import/files", json={"paths": paths})
    ids = [a["id"] for a in client.get("/artworks/").json()]

    response = client.post("/artworks/export", json={"artwork_ids": ids + ids + ["missing"]})
    assert response.status_code == 200
    bundle = zipfile.ZipFile(io.BytesIO(response.content))
    assert sorted(bundle.namelist()) == ["blue.png", "red.jpg"]
    assert bundle.read("blue.png") == (mixed_folder / "blue.png").read_bytes()
    assert not list((tmp_path / "library" / "temp").glob("export-*"))

    assert client.post("/artworks/export", json={"artwork_ids": ["missing"]}).status_code == 404
    assert client.post("/artworks/export", json={"artwork_ids": []}).status_code == 422


def test_export_names_are_safe_and_unique(start_app):
    start_app()
    from database.models import Artwork
    from pipeline.export import export_name

    used = set()
    names = [export_name(Artwork(id="a" * 40, original_name=n, file_extension="png"), used)
             for n in ("dibujo.png", "Dibujo.jpg", "../../x.png", None)]
    assert names == ["dibujo.png", "Dibujo-2.png", "x.png", "aaaaaaaaaaaa.png"]
