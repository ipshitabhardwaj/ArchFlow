"""Starts a throwaway PostgreSQL (pgserver), applies migrations and serves the API.

Used by the multi-client integration tests. Prints one line `READY <json>` when serving.
"""

import json
import os
import sys
import tempfile
import threading
from pathlib import Path

import pgserver
import uvicorn
from alembic import command
from alembic.config import Config

ROOT = Path(__file__).resolve().parents[1]
sys.path.insert(0, str(ROOT))
SECRET = os.environ.get("ARCHFLOW_INTERNAL_SECRET", "integration-secret-0123456789abcdef")


def main() -> None:
    server = pgserver.get_server(tempfile.mkdtemp(prefix="archflow-int-"))
    url = server.get_uri().replace("postgresql://", "postgresql+psycopg://")
    os.environ.update(
        ARCHFLOW_DATABASE_URL=url,
        ARCHFLOW_INTERNAL_SECRET=SECRET,
        ARCHFLOW_SCHEMA_DIR=str(ROOT.parent / "schemas"),
        ARCHFLOW_CORS_ORIGINS="http://127.0.0.1:5173",
        ARCHFLOW_LOGIN_ATTEMPTS_PER_MINUTE=os.environ.get("ARCHFLOW_LOGIN_ATTEMPTS_PER_MINUTE", "1000"),
        ARCHFLOW_REGISTER_PER_MINUTE=os.environ.get("ARCHFLOW_REGISTER_PER_MINUTE", "1000"),
    )
    cfg = Config(str(ROOT / "alembic.ini"))
    cfg.set_main_option("script_location", str(ROOT / "migrations"))
    command.upgrade(cfg, "head")
    from archflow_api.main import create_app

    port = int(os.environ.get("ARCHFLOW_TEST_PORT", "0")) or _free_port()
    config = uvicorn.Config(create_app(), host="127.0.0.1", port=port, log_level="warning")
    api = uvicorn.Server(config)
    threading.Thread(target=lambda: (_wait(api), print("READY " + json.dumps({"api": f"http://127.0.0.1:{port}", "secret": SECRET, "db": url}), flush=True)), daemon=True).start()
    try:
        api.run()
    finally:
        server.cleanup()


def _wait(api: uvicorn.Server) -> None:
    import time

    while not api.started:
        time.sleep(0.05)


def _free_port() -> int:
    import socket

    with socket.socket() as s:
        s.bind(("127.0.0.1", 0))
        return s.getsockname()[1]


if __name__ == "__main__":
    main()
