from fastapi.testclient import TestClient

from app.main import app


def test_health_reports_service_name() -> None:
    with TestClient(app) as client:
        response = client.get("/health")
    assert response.status_code == 200
    body = response.json()
    assert body["service"] == "reaim-api"
    assert body["status"] in {"ok", "degraded"}
    assert body["database"] in {"ok", "unavailable"}
