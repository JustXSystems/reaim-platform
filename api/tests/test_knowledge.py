import pytest
from fastapi.testclient import TestClient
from sqlalchemy import text

from app.db import SessionLocal
from app.knowledge import DEFAULTS, seed_knowledge
from app.main import app


@pytest.fixture(autouse=True)
def fresh_knowledge():
    db = SessionLocal()
    try:
        db.execute(text("TRUNCATE knowledge_revisions, knowledge_parameters, knowledge_entries, knowledge_domains RESTART IDENTITY CASCADE"))
        db.commit()
    finally:
        db.close()
    yield


def find(body: dict, domain: str, entry: str, key: str) -> dict:
    d = next(item for item in body["domains"] if item["key"] == domain)
    e = next(item for item in d["entries"] if item["key"] == entry)
    return next(item for item in e["parameters"] if item["key"] == key)


def test_knowledge_is_seeded_with_every_domain() -> None:
    with TestClient(app) as client:
        body = client.get("/knowledge").json()
        assert [d["key"] for d in body["domains"]] == [d["key"] for d in DEFAULTS["domains"]]
        assert {"facilities", "allocation", "dimensions", "clearance", "adjacency", "zoning", "design_map"} <= {
            d["key"] for d in body["domains"]
        }
        desk = find(body, "dimensions", "desk", "width")
        assert desk["value"] == 1.4
        assert desk["unit"] == "m"
        assert desk["refined"] is False


def test_refinement_is_saved_and_survives_reseeding() -> None:
    with TestClient(app) as client:
        response = client.patch(
            "/knowledge",
            json={
                "note": "Wider desks after review",
                "changes": [
                    {"domain": "dimensions", "entry": "desk", "key": "width", "value": 1.6},
                    {"domain": "facilities", "entry": "cabin", "key": "kit", "value": ["exec", "credenza"]},
                ],
            },
        )
        assert response.status_code == 200
        body = response.json()
        assert body["revision"] == 1
        assert find(body, "dimensions", "desk", "width")["refined"] is True

        db = SessionLocal()
        try:
            seed_knowledge(db)
        finally:
            db.close()
        again = client.get("/knowledge").json()
        assert find(again, "dimensions", "desk", "width")["value"] == 1.6
        assert find(again, "facilities", "cabin", "kit")["value"] == ["exec", "credenza"]

        revisions = client.get("/knowledge/revisions").json()
        assert revisions[0]["note"] == "Wider desks after review"
        assert len(revisions[0]["changes"]) == 2

        reverted = client.post("/knowledge/revisions/1/revert").json()
        assert find(reverted, "dimensions", "desk", "width")["value"] == 1.4
        assert find(reverted, "dimensions", "desk", "width")["refined"] is False


@pytest.mark.parametrize(
    ("domain", "entry", "key", "value"),
    [
        ("dimensions", "desk", "width", 99),
        ("dimensions", "desk", "width", "wide"),
        ("facilities", "cabin", "max_count", 2.5),
        ("facilities", "cabin", "wall", "brick"),
        ("facilities", "cabin", "enabled", "yes"),
        ("facilities", "cabin", "kit", ["piano"]),
        ("allocation", "meeting_mix", "balanced", []),
        ("design_map", "balanced", "intent", "  "),
    ],
)
def test_invalid_values_are_rejected(domain: str, entry: str, key: str, value: object) -> None:
    with TestClient(app) as client:
        response = client.patch("/knowledge", json={"changes": [{"domain": domain, "entry": entry, "key": key, "value": value}]})
        assert response.status_code == 422
        assert client.get("/knowledge").json()["revision"] == 0


def test_unknown_parameter_is_rejected() -> None:
    with TestClient(app) as client:
        response = client.patch("/knowledge", json={"changes": [{"domain": "zoning", "entry": "nope", "key": "x", "value": 1}]})
        assert response.status_code == 404


def test_reset_restores_a_domain() -> None:
    with TestClient(app) as client:
        client.patch(
            "/knowledge",
            json={
                "changes": [
                    {"domain": "allocation", "entry": "density", "key": "balanced", "value": 11},
                    {"domain": "dimensions", "entry": "desk", "key": "width", "value": 1.5},
                ]
            },
        )
        body = client.post("/knowledge/reset", json={"domain": "allocation"}).json()
        assert find(body, "allocation", "density", "balanced")["value"] == 13
        assert find(body, "dimensions", "desk", "width")["value"] == 1.5
