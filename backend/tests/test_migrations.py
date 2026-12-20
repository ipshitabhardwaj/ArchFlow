import os
import tempfile
from pathlib import Path

import pgserver
import pytest
from alembic import command
from alembic.config import Config
from sqlalchemy import create_engine, inspect, text

ROOT = Path(__file__).resolve().parents[1]
TABLES = {"users", "sessions", "workspaces", "workspace_members", "projects", "project_members", "project_versions",
          "experiment_archives", "collab_tickets", "ydoc_snapshots", "ydoc_updates", "audit_events"}


@pytest.fixture()
def fresh():
    server = pgserver.get_server(tempfile.mkdtemp(prefix="archflow-mig-"))
    url = server.get_uri().replace("postgresql://", "postgresql+psycopg://")
    cfg = Config(str(ROOT / "alembic.ini"))
    cfg.set_main_option("script_location", str(ROOT / "migrations"))
    os.environ["ARCHFLOW_DATABASE_URL"] = url
    from archflow_api import config

    config.get_settings.cache_clear()
    yield cfg, create_engine(url)
    server.cleanup()
    config.get_settings.cache_clear()


def test_upgrade_from_empty_creates_schema_and_downgrade_removes_it(fresh):
    cfg, engine = fresh
    command.upgrade(cfg, "head")
    insp = inspect(engine)
    assert TABLES <= set(insp.get_table_names())
    with engine.connect() as c:
        assert c.execute(text("select version_num from alembic_version")).scalar() == "0001"
        triggers = {r[0] for r in c.execute(text("select tgname from pg_trigger where not tgisinternal"))}
    assert {"project_versions_immutable", "experiment_archives_immutable", "project_versions_no_truncate"} <= triggers
    command.downgrade(cfg, "base")
    assert not (TABLES & set(inspect(engine).get_table_names()))
    command.upgrade(cfg, "head")  # re-applies cleanly
    assert TABLES <= set(inspect(engine).get_table_names())


def test_model_metadata_matches_migrated_schema(fresh):
    from alembic.autogenerate import compare_metadata
    from alembic.migration import MigrationContext

    from archflow_api import models  # noqa: F401
    from archflow_api.db import Base

    cfg, engine = fresh
    command.upgrade(cfg, "head")
    with engine.connect() as c:
        diff = compare_metadata(MigrationContext.configure(c), Base.metadata)
    assert diff == []


def test_readyz_reports_migration(migrated):
    from fastapi.testclient import TestClient

    from archflow_api.main import create_app

    c = TestClient(create_app())
    assert c.get("/healthz").json()["status"] == "ok"
    r = c.get("/readyz")
    assert r.status_code == 200 and r.json()["migration"] == "0001"
