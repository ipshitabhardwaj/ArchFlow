import base64
from datetime import timedelta

import pytest

from archflow_api import timeutil
from tests.conftest import graph_doc, internal, make_project, make_user

b64 = lambda b: base64.b64encode(b).decode()


@pytest.fixture()
def proj(app):
    u = make_user(app)
    make_project(u)
    u.internal = lambda: internal()
    return u


def redeem(u, ticket):
    return u.c.post("/internal/v1/collab/redeem", json={"ticket": ticket}, headers=internal())


def test_internal_api_requires_secret(app, proj, monkeypatch):
    assert proj.c.get(f"/internal/v1/projects/{proj.project}/ydoc").status_code == 403
    assert proj.c.get(f"/internal/v1/projects/{proj.project}/ydoc", headers={"x-internal-secret": "wrong"}).status_code == 403
    # a user's own session token does not unlock it
    assert proj.c.get(f"/internal/v1/projects/{proj.project}/ydoc", headers={"authorization": f"Bearer {proj.token}"}).status_code == 403
    from archflow_api import config

    monkeypatch.setenv("ARCHFLOW_INTERNAL_SECRET", "")
    config.get_settings.cache_clear()
    try:
        assert proj.c.get(f"/internal/v1/projects/{proj.project}/ydoc", headers=internal()).status_code == 503
    finally:
        monkeypatch.undo()
        config.get_settings.cache_clear()


def test_ticket_is_single_use_and_returns_current_role(proj):
    t = proj.post(f"{proj.base}/collab-ticket").json()["ticket"]
    r = redeem(proj, t)
    assert r.status_code == 200 and r.json()["role"] == "owner" and r.json()["project_id"] == proj.project
    assert redeem(proj, t).status_code == 401  # replay
    assert redeem(proj, "x" * 43).status_code == 401  # unknown


def test_ticket_expires(proj):
    t = proj.post(f"{proj.base}/collab-ticket").json()["ticket"]
    timeutil.advance(61)
    assert redeem(proj, t).status_code == 401


def test_ticket_refused_after_revocation_and_logout(app, proj):
    ed = make_user(app, "ed")
    proj.post(f"{proj.base}/members", {"email": ed.email, "role": "editor"})
    ed.base = proj.base
    t = ed.post(f"{proj.base}/collab-ticket").json()["ticket"]
    proj.delete(f"{proj.base}/members/{ed.id}")
    assert redeem(proj, t).status_code == 403
    proj.post(f"{proj.base}/members", {"email": ed.email, "role": "editor"})
    t = ed.post(f"{proj.base}/collab-ticket").json()["ticket"]
    ed.post("/v1/auth/logout")
    assert redeem(proj, t).status_code == 403


def test_check_tracks_role_changes_revocation_and_session_expiry(app, proj):
    ed = make_user(app, "ed")
    proj.post(f"{proj.base}/members", {"email": ed.email, "role": "editor"})
    ed.base = proj.base
    info = redeem(proj, ed.post(f"{proj.base}/collab-ticket").json()["ticket"]).json()
    q = {"session_id": info["session_id"], "project_id": info["project_id"], "user_id": info["user_id"]}
    chk = lambda: proj.c.post("/internal/v1/collab/check", json=q, headers=internal()).json()
    assert chk() == {"active": True, "role": "editor"}
    proj.patch(f"{proj.base}/members/{ed.id}", {"role": "viewer"})
    assert chk() == {"active": True, "role": "viewer"}
    proj.delete(f"{proj.base}/members/{ed.id}")
    assert chk() == {"active": False, "role": None}
    proj.post(f"{proj.base}/members", {"email": ed.email, "role": "editor"})
    assert chk()["active"] is True
    timeutil.advance(12 * 3600 + 1)
    assert chk()["active"] is False


def test_check_rejects_mismatched_user_and_session(app, proj):
    other = make_user(app, "other")
    info = redeem(proj, proj.post(f"{proj.base}/collab-ticket").json()["ticket"]).json()
    q = {"session_id": info["session_id"], "project_id": info["project_id"], "user_id": other.id}
    assert proj.c.post("/internal/v1/collab/check", json=q, headers=internal()).json()["active"] is False


def test_ydoc_append_load_compact_roundtrip(proj):
    base = f"/internal/v1/projects/{proj.project}/ydoc"
    h = internal()
    assert proj.c.get(base, headers=h).json() == {"snapshot": None, "through_seq": 0, "updates": []}
    seqs = [proj.c.post(f"{base}/updates", json={"data": b64(bytes([i]) * 10)}, headers=h).json()["seq"] for i in range(3)]
    assert seqs == sorted(seqs) and len(set(seqs)) == 3
    loaded = proj.c.get(base, headers=h).json()
    assert [u["seq"] for u in loaded["updates"]] == seqs
    r = proj.c.post(f"{base}/compact", json={"data": b64(b"SNAP"), "through_seq": seqs[1]}, headers=h)
    assert r.status_code == 200
    loaded = proj.c.get(base, headers=h).json()
    assert base64.b64decode(loaded["snapshot"]) == b"SNAP" and [u["seq"] for u in loaded["updates"]] == [seqs[2]]
    assert proj.c.post(f"{base}/compact", json={"data": b64(b"OLD"), "through_seq": seqs[0]}, headers=h).status_code == 409


def test_ydoc_rejects_bad_payloads_and_unknown_projects(proj):
    base = f"/internal/v1/projects/{proj.project}/ydoc"
    h = internal()
    assert proj.c.post(f"{base}/updates", json={"data": "***not base64***"}, headers=h).status_code == 422
    assert proj.c.post(f"{base}/updates", json={"data": b64(b"x" * (2 * 1024 * 1024 + 1))}, headers=h).status_code == 413
    ghost = "/internal/v1/projects/00000000-0000-0000-0000-000000000000/ydoc"
    assert proj.c.get(ghost, headers=h).status_code == 404
    proj.delete(proj.base)
    assert proj.c.get(base, headers=h).status_code == 404
