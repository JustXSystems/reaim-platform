import os

os.environ["DATABASE_URL"] = os.environ.get(
    "TEST_DATABASE_URL",
    "postgresql+psycopg://reaim:devpassword@127.0.0.1:5433/reaim_test",
)

import pytest
from sqlalchemy import text

from app.db import SessionLocal, engine
from app.main import seed_if_empty


@pytest.fixture(scope="session", autouse=True)
def prepare_test_database() -> None:
    seed_if_empty()


@pytest.fixture(autouse=True)
def clean_projects() -> None:
    db = SessionLocal()
    try:
        db.execute(text("TRUNCATE studio_documents, projects RESTART IDENTITY CASCADE"))
        db.commit()
    finally:
        db.close()
    seed_if_empty()
    yield
