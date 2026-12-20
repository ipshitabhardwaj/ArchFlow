from alembic import context
from sqlalchemy import create_engine

from archflow_api import models  # noqa: F401  (register tables)
from archflow_api.config import get_settings
from archflow_api.db import Base

target_metadata = Base.metadata


def url() -> str:
    return context.get_x_argument(as_dictionary=True).get("url") or get_settings().database_url


def run_migrations_online() -> None:
    engine = create_engine(url())
    with engine.connect() as connection:
        context.configure(connection=connection, target_metadata=target_metadata, compare_type=True)
        with context.begin_transaction():
            context.run_migrations()


run_migrations_online()
