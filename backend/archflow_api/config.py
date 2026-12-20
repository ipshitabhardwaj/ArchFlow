from functools import lru_cache
from typing import Literal
from pathlib import Path

from pydantic import Field
from pydantic_settings import BaseSettings, SettingsConfigDict


class Settings(BaseSettings):
    model_config = SettingsConfigDict(env_prefix="ARCHFLOW_", env_file=".env", extra="ignore")

    env: Literal["development", "production"] = "development"
    database_url: str = "postgresql+psycopg://archflow:archflow@localhost:5432/archflow"
    # Empty disables the internal API entirely (fail closed).
    internal_secret: str = ""
    secure_cookies: bool = False
    cors_origins: str = "http://127.0.0.1:5173"
    schema_dir: Path = Path(__file__).resolve().parents[2] / "schemas"
    session_ttl_s: int = 12 * 3600
    session_idle_s: int = 2 * 3600
    ticket_ttl_s: int = 60
    max_version_bytes: int = 262144
    max_archive_bytes: int = 8 * 1024 * 1024
    max_ydoc_bytes: int = 2 * 1024 * 1024
    max_workspaces_per_user: int = 10
    max_projects_per_workspace: int = 50
    max_versions_per_project: int = 500
    max_archives_per_project: int = 200
    max_members_per_project: int = 50
    login_attempts_per_minute: int = Field(default=10, ge=1)
    register_per_minute: int = Field(default=5, ge=1)
    ticket_per_minute: int = Field(default=120, ge=1)


PLACEHOLDERS = ("change-me", "changeme", "example", "dev-only", "secret")


class UnsafeConfiguration(RuntimeError):
    pass


def assert_safe(cfg: Settings) -> None:
    """Refuses to start with settings that would silently weaken security. Development defaults only pass in development."""
    origins = [o.strip() for o in cfg.cors_origins.split(",") if o.strip()]
    problems: list[str] = []
    if "*" in origins:
        problems.append("CORS origin '*' cannot be combined with credentials")
    if cfg.env == "production":
        if not cfg.secure_cookies:
            problems.append("ARCHFLOW_SECURE_COOKIES must be true")
        secret = cfg.internal_secret
        if len(secret) < 32 or any(p in secret.lower() for p in PLACEHOLDERS):
            problems.append("ARCHFLOW_INTERNAL_SECRET must be a random value of at least 32 characters")
        if "archflow:archflow@" in cfg.database_url or ":change-me@" in cfg.database_url:
            problems.append("the development or placeholder database password must not be used")
        if any(not o.startswith("https://") for o in origins):
            problems.append("ARCHFLOW_CORS_ORIGINS must be https origins")
    if problems:
        raise UnsafeConfiguration("; ".join(problems))


@lru_cache
def get_settings() -> Settings:
    return Settings()
