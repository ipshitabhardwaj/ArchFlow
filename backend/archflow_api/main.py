from fastapi import FastAPI, Request
from fastapi.middleware.cors import CORSMiddleware
from fastapi.responses import JSONResponse
from sqlalchemy import text

from . import API_VERSION
from .config import assert_safe, get_settings
from .db import engine
from .routers import auth, internal, projects, workspaces

MAX_BODY = 10 * 1024 * 1024


def create_app() -> FastAPI:
    cfg = get_settings()
    assert_safe(cfg)
    app = FastAPI(title="ArchFlow API", version=API_VERSION, docs_url=None, redoc_url=None)
    app.add_middleware(CORSMiddleware, allow_origins=[o for o in cfg.cors_origins.split(",") if o],
                       allow_credentials=True, allow_methods=["GET", "POST", "PATCH", "DELETE"],
                       allow_headers=["content-type", "x-requested-with", "authorization"],
                       expose_headers=[])

    @app.middleware("http")
    async def body_limit(request: Request, call_next):
        if request.method in {"POST", "PUT", "PATCH"}:
            length = request.headers.get("content-length")
            if length is None and request.headers.get("transfer-encoding"):
                return JSONResponse({"detail": "Content-Length required"}, status_code=411)
            if length is not None and (not length.isdigit() or int(length) > MAX_BODY):
                return JSONResponse({"detail": "Request body too large"}, status_code=413)
        response = await call_next(request)
        response.headers["X-Content-Type-Options"] = "nosniff"
        response.headers["Cache-Control"] = "no-store"
        return response

    @app.get("/healthz", tags=["health"])
    def healthz():
        return {"status": "ok", "api": API_VERSION}

    @app.get("/readyz", tags=["health"])
    def readyz():
        try:
            with engine().connect() as c:
                rev = c.execute(text("select version_num from alembic_version")).scalar()
        except Exception:
            return JSONResponse({"status": "unavailable"}, status_code=503)
        return {"status": "ready", "migration": rev}

    for r in (auth.router, workspaces.router, projects.router, internal.router):
        app.include_router(r)
    return app


app = create_app()
