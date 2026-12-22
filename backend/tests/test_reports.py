"""Reports (step 14): registered reports per block, any markdown document by path, path guards."""
from fastapi.testclient import TestClient

from verilab.data import source as src
from verilab.main import app

client = TestClient(app)


def test_every_registered_report_is_available_and_classified():
    reps = src.reports()
    assert reps and all(r["available"] for r in reps)
    kinds = {r["id"]: r["kind"] for r in reps}
    assert (kinds["overview"], kinds["multiplier-analysis"], kinds["div-seq"], kinds["software-mat"]) == ("overview", "analysis", "design", "software")
    for blk in ("multiplier", "divider", "matrix"):
        mine = [r for r in reps if r.get("block") == blk]
        assert {"overview", "analysis", "design", "software"} <= {r["kind"] for r in mine}


def test_report_and_document_endpoints():
    r = client.get("/api/reports/divider-analysis").json()
    assert r["origin"] == "stored" and r["data"]["base"] == "divider/analysis" and r["data"]["markdown"].startswith("#")
    d = client.get("/api/document", params={"path": "divider/sequential_divider/report/REPORT.md"}).json()["data"]
    assert d["report_id"] == "div-seq" and d["kind"] == "design" and d["doc_title"]
    assert client.get("/api/document", params={"path": "README.md"}).json()["data"]["report_id"] == "overview"


def test_document_guards():
    for path in ("CLAUDE.md", "divider/summary.csv", "nope.md"):
        assert client.get("/api/document", params={"path": path}).status_code == 404, path
    for path in ("../CLAUDE.md", "../../Windows/win.ini"):                 # outside the design project
        r = client.get("/api/document", params={"path": path})
        assert r.status_code == 403 and r.json()["detail"]["code"] == "outside_source", path
    fig = src.figures("matrix")[0]["path"]
    assert client.get("/api/source-file", params={"path": fig}).headers["content-type"].startswith("image/svg")
