import uuid

import pytest
from sqlalchemy import text

from archflow_api import db
from tests.conftest import graph_doc, make_project, make_user


def share(owner, other, role):
    r = owner.post(f"{owner.base}/members", {"email": other.email, "role": role})
    assert r.status_code == 201, r.text


@pytest.fixture()
def team(app):
    owner, editor, viewer, outsider = (make_user(app, n) for n in ("own", "edi", "vie", "out"))
    make_project(owner)
    share(owner, editor, "editor")
    share(owner, viewer, "viewer")
    for u in (editor, viewer, outsider):
        u.base = owner.base
    return owner, editor, viewer, outsider


def test_role_matrix(team):
    owner, editor, viewer, _ = team
    doc = {"document": graph_doc(), "message": "v1"}
    assert viewer.post(f"{owner.base}/versions", doc).status_code == 403
    assert viewer.get(f"{owner.base}/versions").status_code == 200
    assert viewer.post(f"{owner.base}/collab-ticket").status_code == 201
    r = editor.post(f"{owner.base}/versions", doc)
    assert r.status_code == 201
    assert editor.post(f"{owner.base}/members", {"email": viewer.email, "role": "owner"}).status_code == 403
    assert editor.patch(owner.base, {"name": "x"}).status_code == 403
    assert editor.delete(owner.base).status_code == 403
    assert viewer.get(f"{owner.base}/audit").status_code == 403
    assert owner.get(f"{owner.base}/audit").status_code == 200
    assert owner.patch(owner.base, {"name": "Renamed"}).status_code == 200


def test_non_member_cannot_see_project_and_gets_404(team):
    owner, _, _, outsider = team
    for url in ("", "/versions", "/archives", "/members", "/audit"):
        assert outsider.get(owner.base + url).status_code == 404
    assert outsider.post(f"{owner.base}/collab-ticket").status_code == 404
    assert outsider.post(f"{owner.base}/versions", {"document": graph_doc()}).status_code == 404
    listing = outsider.get(f"/v1/workspaces/{owner.workspace}/projects")
    assert listing.status_code == 404  # not even a workspace member


def test_forged_and_cross_workspace_identifiers(team, app):
    owner, _, _, outsider = team
    make_project(outsider, "Theirs")
    # right project id under the wrong workspace id, and the reverse
    assert owner.get(f"/v1/workspaces/{outsider.workspace}/projects/{owner.project}").status_code == 404
    assert outsider.get(f"/v1/workspaces/{owner.workspace}/projects/{outsider.project}").status_code == 404
    assert outsider.get(f"/v1/workspaces/{uuid.uuid4()}/projects/{uuid.uuid4()}").status_code == 404
    # owner of one project cannot reach another project's versions via a forged version id
    v = owner.post(f"{owner.base}/versions", {"document": graph_doc()}).json()["id"]
    assert outsider.get(f"{outsider.base}/versions/{v}").status_code == 404
    arch = {"version_id": v, "title": "t", "kind": "experiment", "engine": "e", "payload": {}}
    assert outsider.post(f"{outsider.base}/archives", arch).status_code == 404


def test_revoked_membership_takes_effect_on_next_request(team):
    owner, editor, viewer, _ = team
    assert editor.get(f"{owner.base}/versions").status_code == 200
    assert owner.delete(f"{owner.base}/members/{editor.id}").status_code == 204
    assert editor.get(f"{owner.base}/versions").status_code == 404
    assert editor.post(f"{owner.base}/versions", {"document": graph_doc()}).status_code == 404
    # a downgrade is also immediate
    assert owner.patch(f"{owner.base}/members/{viewer.id}", {"role": "editor"}).status_code == 200
    assert viewer.post(f"{owner.base}/versions", {"document": graph_doc()}).status_code == 201


def test_last_owner_cannot_be_removed_or_demoted(team):
    owner, editor, _, _ = team
    assert owner.delete(f"{owner.base}/members/{owner.id}").status_code == 409
    assert owner.patch(f"{owner.base}/members/{owner.id}", {"role": "viewer"}).status_code == 409
    assert owner.patch(f"{owner.base}/members/{editor.id}", {"role": "owner"}).status_code == 200
    assert owner.patch(f"{owner.base}/members/{owner.id}", {"role": "viewer"}).status_code == 200


def test_only_workspace_owner_creates_projects(team):
    _, editor, _, _ = team
    r = editor.post(f"/v1/workspaces/{editor.workspace}/projects", {"name": "mine"})
    assert r.status_code == 201  # own workspace
    owner = team[0]
    r = editor.post(f"/v1/workspaces/{owner.workspace}/projects", {"name": "sneaky"})
    assert r.status_code == 403  # guest in the other workspace


def test_denials_are_audited(team):
    owner, _, viewer, outsider = team
    viewer.post(f"{owner.base}/versions", {"document": graph_doc()})
    outsider.get(owner.base)
    with db.engine().connect() as c:
        rows = c.execute(text("select outcome, action from audit_events where action='project.access' and outcome='denied'")).all()
    assert len(rows) >= 2


def test_member_management_validation(team, app):
    owner, editor, _, outsider = team
    assert owner.post(f"{owner.base}/members", {"email": "ghost@example.com", "role": "viewer"}).status_code == 404
    assert owner.post(f"{owner.base}/members", {"email": editor.email, "role": "viewer"}).status_code == 409
    assert owner.post(f"{owner.base}/members", {"email": outsider.email, "role": "superuser"}).status_code == 422
    r = owner.get(f"{owner.base}/members").json()
    assert {m["role"] for m in r} == {"owner", "editor", "viewer"}


def test_deleted_project_is_gone(team):
    owner, editor, _, _ = team
    assert owner.delete(owner.base).status_code == 204
    assert owner.get(owner.base).status_code == 404
    assert editor.get(owner.base).status_code == 404


def test_workspace_and_project_quotas(app, monkeypatch):
    from archflow_api import config

    monkeypatch.setenv("ARCHFLOW_MAX_PROJECTS_PER_WORKSPACE", "2")
    monkeypatch.setenv("ARCHFLOW_MAX_WORKSPACES_PER_USER", "2")
    config.get_settings.cache_clear()
    try:
        u = make_user(app)
        assert u.post(f"/v1/workspaces/{u.workspace}/projects", {"name": "1"}).status_code == 201
        assert u.post(f"/v1/workspaces/{u.workspace}/projects", {"name": "2"}).status_code == 201
        assert u.post(f"/v1/workspaces/{u.workspace}/projects", {"name": "3"}).status_code == 409
        assert u.post("/v1/workspaces", {"name": "second"}).status_code == 201
        assert u.post("/v1/workspaces", {"name": "third"}).status_code == 409
    finally:
        monkeypatch.undo()
        config.get_settings.cache_clear()
