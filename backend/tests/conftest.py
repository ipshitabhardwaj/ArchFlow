import json
import os
import tempfile
import uuid
from pathlib import Path

import pytest

FIX = Path(__file__).parent / "fixtures"
SECRET = "test-internal-secret-0123456789abcdef"


@pytest.fixture(scope="session")
def pg():
    import pgserver

    server = pgserver.get_server(tempfile.mkdtemp(prefix="archflow-pg-"))
    yield server.get_uri().replace("postgresql://", "postgresql+psycopg://")
    server.cleanup()


@pytest.fixture(scope="session")
def migrated(pg):
    from alembic import command
    from alembic.config import Config

    os.environ["ARCHFLOW_DATABASE_URL"] = pg
    os.environ["ARCHFLOW_INTERNAL_SECRET"] = SECRET
    os.environ["ARCHFLOW_SCHEMA_DIR"] = str(Path(__file__).resolve().parents[2] / "schemas")
    from archflow_api import config

    config.get_settings.cache_clear()
    cfg = Config(str(Path(__file__).resolve().parents[1] / "alembic.ini"))
    cfg.set_main_option("script_location", str(Path(__file__).resolve().parents[1] / "migrations"))
    command.upgrade(cfg, "head")
    from archflow_api import db

    db.configure(pg)
    return pg


@pytest.fixture()
def app(migrated):
    from archflow_api import timeutil
    from archflow_api.main import create_app
    from archflow_api.security import limiter

    limiter.reset()
    timeutil.reset()
    yield create_app()
    timeutil.reset()


class Api:
    """A browser-like client with its own cookie jar."""

    def __init__(self, app, csrf=True):
        from fastapi.testclient import TestClient

        self.c = TestClient(app, base_url="http://testserver")
        self.csrf = csrf

    def _h(self, extra=None):
        h = {"x-requested-with": "archflow"} if self.csrf else {}
        h.update(extra or {})
        return h

    def get(self, url, **kw):
        return self.c.get(url, headers=self._h(kw.pop("headers", None)), **kw)

    def post(self, url, json=None, **kw):
        return self.c.post(url, json=json, headers=self._h(kw.pop("headers", None)), **kw)

    def patch(self, url, json=None, **kw):
        return self.c.patch(url, json=json, headers=self._h(kw.pop("headers", None)), **kw)

    def delete(self, url, **kw):
        return self.c.delete(url, headers=self._h(kw.pop("headers", None)), **kw)


PASSWORD = "correct horse battery staple"


def make_user(app, label="u"):
    api = Api(app)
    email = f"{label}-{uuid.uuid4().hex[:10]}@example.com"
    r = api.post("/v1/auth/register", {"email": email, "password": PASSWORD, "display_name": label})
    assert r.status_code == 201, r.text
    r = api.post("/v1/auth/login", {"email": email, "password": PASSWORD}, headers={"x-return-token": "1"})
    assert r.status_code == 200, r.text
    api.email, api.token, api.id = email, r.headers["x-session-token"], r.json()["id"]
    api.workspace = api.get("/v1/workspaces").json()[0]["id"]
    return api


def make_project(api, name="Shop"):
    r = api.post(f"/v1/workspaces/{api.workspace}/projects", {"name": name})
    assert r.status_code == 201, r.text
    api.project = r.json()["id"]
    api.base = f"/v1/workspaces/{api.workspace}/projects/{api.project}"
    return api


def graph_doc():
    return json.loads((FIX / "graph.json").read_text())


def manifest_doc():
    return json.loads((FIX / "manifest.json").read_text())


def internal():
    return {"x-internal-secret": SECRET}
