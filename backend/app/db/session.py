from __future__ import annotations

from pathlib import Path

from sqlalchemy import Engine, create_engine, event, inspect, text
from sqlalchemy.engine import make_url
from sqlalchemy.orm import Session, sessionmaker
from sqlalchemy.schema import CreateColumn

from app.db.models import Base


class Database:
    def __init__(self, url: str) -> None:
        self.engine = _create_engine(url)
        self.session: sessionmaker[Session] = sessionmaker(self.engine, expire_on_commit=False)

    def create_tables(self) -> None:
        """Create missing tables, then add columns that an older database lacks.

        A new column must be nullable or have a server default, which fills the existing
        rows. Introduce Alembic before changing an existing column.
        """
        Base.metadata.create_all(self.engine)
        existing = inspect(self.engine)
        prepare = self.engine.dialect.identifier_preparer
        dialect = self.engine.dialect
        for table in Base.metadata.sorted_tables:
            present = {column["name"] for column in existing.get_columns(table.name)}
            for column in table.columns:
                if column.name not in present and (column.nullable or column.server_default is not None):
                    definition = CreateColumn(column).compile(dialect=dialect)
                    with self.engine.begin() as connection:
                        connection.execute(
                            text(f"ALTER TABLE {prepare.format_table(table)} ADD COLUMN {definition}")
                        )

    def ping(self) -> None:
        with self.engine.connect() as connection:
            connection.execute(text("SELECT 1"))

    def dispose(self) -> None:
        self.engine.dispose()


def _create_engine(url: str) -> Engine:
    parsed = make_url(url)
    if parsed.get_backend_name() != "sqlite":
        # Hosted Postgres is often behind PgBouncer in transaction mode, where server-side prepared
        # statements break; pre-ping hides connections dropped while a free database slept.
        connect_args = {"prepare_threshold": None, "connect_timeout": 10}
        return create_engine(
            parsed, pool_pre_ping=True, pool_size=10, max_overflow=10, connect_args=connect_args
        )

    if parsed.database and parsed.database != ":memory:":
        Path(parsed.database).parent.mkdir(parents=True, exist_ok=True)
    engine = create_engine(parsed, connect_args={"check_same_thread": False, "timeout": 30})

    @event.listens_for(engine, "connect")
    def set_pragmas(connection, _record) -> None:
        cursor = connection.cursor()
        cursor.execute("PRAGMA journal_mode=WAL")
        cursor.execute("PRAGMA synchronous=NORMAL")
        cursor.execute("PRAGMA foreign_keys=ON")
        cursor.close()

    return engine
