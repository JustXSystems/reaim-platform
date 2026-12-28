import copy

import pytest
from fastapi.testclient import TestClient
from sqlalchemy import select, text
from sqlalchemy.exc import DBAPIError

from app.compliance import PACKS, seed_compliance, store_pack
from app.db import SessionLocal
from app.main import app
from app.models import CompliancePack


@pytest.fixture(autouse=True)
def fresh_compliance():
    db = SessionLocal()
    try:
        db.execute(text("TRUNCATE compliance_rules, compliance_packs RESTART IDENTITY CASCADE"))
        db.commit()
        seed_compliance(db)
    finally:
        db.close()
    yield


def test_rules_round_trip_every_pack() -> None:
    with TestClient(app) as client:
        body = client.get("/compliance/rules").json()
        assert body["jurisdiction"] is None
        assert body["packs"] == PACKS


def test_jurisdiction_returns_its_chain() -> None:
    with TestClient(app) as client:
        body = client.get("/compliance/rules", params={"jurisdiction": "in-ka-bengaluru"}).json()
        assert [pack["id"] for pack in body["packs"]] == ["in", "in-ka", "in-ka-bengaluru"]
        by_city = client.get("/compliance/rules", params={"jurisdiction": "Mysuru"}).json()
        assert by_city["jurisdiction"] == "in-ka"
        assert client.get("/compliance/rules", params={"jurisdiction": "nowhere"}).status_code == 404


def test_published_versions_are_immutable() -> None:
    changed = copy.deepcopy(PACKS[0])
    changed["rules"][0]["title"] = "Changed"
    db = SessionLocal()
    try:
        store_pack(db, changed)
        db.commit()
        with pytest.raises(DBAPIError):
            db.execute(text("UPDATE compliance_rules SET title = 'x'"))
        db.rollback()
        with pytest.raises(DBAPIError):
            db.execute(text("UPDATE compliance_packs SET name = 'x'"))
        db.rollback()
        with pytest.raises(DBAPIError):
            db.execute(text("DELETE FROM compliance_packs"))
        db.rollback()
    finally:
        db.close()
    with TestClient(app) as client:
        assert client.get("/compliance/rules", params={"jurisdiction": "in"}).json()["packs"][0] == PACKS[0]


def test_a_new_version_takes_effect_on_its_date() -> None:
    newer = copy.deepcopy(PACKS[1])
    newer.update(version="2030.1", effectiveFrom="2030-01-01", status="draft")
    db = SessionLocal()
    try:
        store_pack(db, newer, 1)
        db.commit()
        with TestClient(app) as client:
            assert client.get("/compliance/rules", params={"jurisdiction": "in-ka", "on": "2031-01-01"}).json()["packs"][-1]["version"] == PACKS[1]["version"]
            store_pack(db, {**newer, "status": "published"}, 1)
            db.commit()
            assert client.get("/compliance/rules", params={"jurisdiction": "in-ka", "on": "2029-12-31"}).json()["packs"][-1]["version"] == PACKS[1]["version"]
            assert client.get("/compliance/rules", params={"jurisdiction": "in-ka", "on": "2030-01-01"}).json()["packs"][-1]["version"] == "2030.1"
        row = db.scalar(select(CompliancePack).where(CompliancePack.version == "2030.1"))
        row.status = "retired"
        db.commit()
    finally:
        db.close()
