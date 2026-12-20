from collections.abc import Iterator

from sqlalchemy import create_engine
from sqlalchemy.orm import DeclarativeBase, Session, sessionmaker

from .config import get_settings


class Base(DeclarativeBase):
    pass


_engine = None
_factory = None


def configure(url: str | None = None):
    global _engine, _factory
    _engine = create_engine(url or get_settings().database_url, pool_pre_ping=True, pool_size=10, max_overflow=10)
    _factory = sessionmaker(_engine, expire_on_commit=False)
    return _engine


def engine():
    if _engine is None:
        configure()
    return _engine


def get_db() -> Iterator[Session]:
    if _factory is None:
        configure()
    with _factory() as session:  # type: ignore[misc]
        yield session
