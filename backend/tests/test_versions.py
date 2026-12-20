import copy
import json

import pytest
from sqlalchemy import text
from sqlalchemy.exc import DBAPIError

from archflow_api import db
from tests.conftest import graph_doc, make_project, make_user, manifest_doc


@pytest.fixture()
def proj(app):
    u = make_user(app)
    make_project(u)
    return u


def test_versions_are_numbered_validated_and_move_head(proj):
    r1 = proj.post(f"{proj.base}/versions", {"document": graph_doc(), "message": "first", "editor": {"layout": []}})
    assert r1.status_code == 201 and r1.json()["number"] == 1 and r1.json()["kind"] == "distributed-v2"
    r2 = proj.post(f"{proj.base}/versions", {"document": manifest_doc()})
    assert r2.status_code == 201 and r2.json()["number"] == 2 and r2.json()["kind"] == "serial-v1"
    listing = proj.get(f"{proj.base}/versions").json()
    assert [v["number"] for v in listing] == [2, 1] and listing[0]["is_head"] and not listing[1]["is_head"]
    got = proj.get(f"{proj.base}/versions/{r1.json()['id']}").json()
    assert got["document"] == graph_doc() and len(got["content_hash"]) == 64
    assert proj.get(proj.base).json()["head_version_id"] == r2.json()["id"]


def test_invalid_documents_rejected(proj):
    bad = graph_doc()
    bad["nodes"][0]["unexpected"] = 1
    assert proj.post(f"{proj.base}/versions", {"document": bad}).status_code == 422
    bad = graph_doc()
    bad["seed"] = -1
    assert proj.post(f"{proj.base}/versions", {"document": bad}).status_code == 422
    assert proj.post(f"{proj.base}/versions", {"document": {"version": 99}}).status_code == 422
    assert proj.post(f"{proj.base}/versions", {"document": {}}).status_code == 422
    assert proj.post(f"{proj.base}/versions", {"document": graph_doc(), "unknown": 1}).status_code == 422
    assert proj.get(f"{proj.base}/versions").json() == []  # nothing partially stored


def test_non_finite_numbers_rejected(proj):
    body = json.dumps({"document": graph_doc() | {"seed": float("nan")}})
    r = proj.c.post(f"{proj.base}/versions", content=body, headers={"content-type": "application/json", "x-requested-with": "archflow"})
    assert r.status_code in (422, 400)


def test_oversized_document_rejected(proj):
    big = graph_doc()
    big["nodes"][0]["id"] = "A"
    huge = {"document": big, "editor": {"blob": "x" * 40000}}
    assert proj.post(f"{proj.base}/versions", huge).status_code == 413
    raw = "x" * (11 * 1024 * 1024)
    r = proj.post(f"{proj.base}/versions", {"document": big, "message": raw})
    assert r.status_code == 413


def test_versions_and_archives_are_immutable_in_the_database(proj):
    v = proj.post(f"{proj.base}/versions", {"document": graph_doc()}).json()
    a = proj.post(f"{proj.base}/archives", {"version_id": v["id"], "title": "run", "kind": "experiment", "engine": "distributed-v2.1", "seeds": [42], "payload": {"throughput": 1}})
    assert a.status_code == 201
    for stmt in (
        "update project_versions set message='tampered'",
        "delete from project_versions",
        "update experiment_archives set title='tampered'",
        "delete from experiment_archives",
        "truncate project_versions cascade",
    ):
        with db.engine().connect() as c:
            with pytest.raises(DBAPIError) as e:
                c.execute(text(stmt))
            assert "immutable" in str(e.value)
            c.rollback()
    assert proj.get(f"{proj.base}/versions/{v['id']}").json()["message"] == ""


def test_archive_keeps_manifest_identity_and_becomes_superseded(proj):
    v1 = proj.post(f"{proj.base}/versions", {"document": graph_doc()}).json()
    a = proj.post(f"{proj.base}/archives", {"version_id": v1["id"], "title": "baseline", "kind": "sweep", "engine": "distributed-v2.1", "seeds": [42, 43, 44], "payload": {"rows": [1, 2, 3]}}).json()
    assert a["revision_status"] == "current" and a["version_hash"] == v1["content_hash"]
    changed = copy.deepcopy(graph_doc())
    changed["seed"] = 7
    v2 = proj.post(f"{proj.base}/versions", {"document": changed}).json()
    later = proj.get(f"{proj.base}/archives/{a['id']}").json()
    assert later["revision_status"] == "superseded" and later["version_id"] == v1["id"]
    assert later["version_hash"] == v1["content_hash"] != v2["content_hash"]
    assert later["payload"] == {"rows": [1, 2, 3]}
    assert [x["revision_status"] for x in proj.get(f"{proj.base}/archives").json()] == ["superseded"]


def test_archive_validation_and_limits(proj, monkeypatch):
    v = proj.post(f"{proj.base}/versions", {"document": graph_doc()}).json()
    ok = {"version_id": v["id"], "title": "t", "kind": "chaos", "engine": "chaos-v1"}
    assert proj.post(f"{proj.base}/archives", ok | {"payload": {}, "kind": "bogus"}).status_code == 422
    assert proj.post(f"{proj.base}/archives", ok | {"payload": {"x": "y" * (9 * 1024 * 1024)}}).status_code == 413
    assert proj.post(f"{proj.base}/archives", ok | {"payload": {}, "version_id": "00000000-0000-0000-0000-000000000000"}).status_code == 404
    assert proj.get(f"{proj.base}/archives").json() == []


def test_viewer_can_read_but_not_write_archives(app, proj):
    viewer = make_user(app, "v")
    proj.post(f"{proj.base}/members", {"email": viewer.email, "role": "viewer"})
    viewer.base = proj.base
    v = proj.post(f"{proj.base}/versions", {"document": graph_doc()}).json()
    body = {"version_id": v["id"], "title": "t", "kind": "experiment", "engine": "e", "payload": {"a": 1}}
    assert viewer.post(f"{proj.base}/archives", body).status_code == 403
    a = proj.post(f"{proj.base}/archives", body).json()
    assert viewer.get(f"{proj.base}/archives/{a['id']}").json()["payload"] == {"a": 1}


def test_version_quota(app, monkeypatch):
    from archflow_api import config

    monkeypatch.setenv("ARCHFLOW_MAX_VERSIONS_PER_PROJECT", "2")
    config.get_settings.cache_clear()
    try:
        u = make_user(app)
        make_project(u)
        codes = [u.post(f"{u.base}/versions", {"document": graph_doc()}).status_code for _ in range(3)]
        assert codes == [201, 201, 409]
    finally:
        monkeypatch.undo()
        config.get_settings.cache_clear()


def test_archive_provenance_is_never_server_verified(proj):
    doc = graph_doc()
    v = proj.post(f"{proj.base}/versions", {"document": doc}).json()
    body = {"version_id": v["id"], "title": "t", "kind": "experiment", "engine": "distributed-v2.1", "seeds": [1]}
    bound = proj.post(f"{proj.base}/archives", body | {"payload": {"manifest": doc, "result": {"x": 1}, "fingerprint": "0" * 64}}).json()
    assert bound["trust"] == "client-submitted" and bound["manifest_bound"] is True
    # a fabricated result is stored (the database cannot know) but is labelled, and a foreign manifest is not "bound"
    foreign = copy.deepcopy(doc)
    foreign["seed"] = doc["seed"] + 1
    other = proj.post(f"{proj.base}/archives", body | {"payload": {"manifest": foreign, "result": {"x": 999}}}).json()
    assert other["trust"] == "client-submitted" and other["manifest_bound"] is False
    none = proj.post(f"{proj.base}/archives", body | {"payload": {"result": {}}}).json()
    assert none["manifest_bound"] is False
    assert all(a["trust"] == "client-submitted" for a in proj.get(f"{proj.base}/archives").json())
