from fastapi.testclient import TestClient

from app.main import app


def test_create_and_list_projects() -> None:
    with TestClient(app) as client:
        created = client.post(
            "/projects",
            json={
                "name": "Whitefield studio test",
                "city": "Bengaluru",
                "area_sqft": 1800,
                "seats": 18,
                "finish_level": "compact",
            },
        )
        assert created.status_code == 201
        body = created.json()
        assert body["name"] == "Whitefield studio test"

        listed = client.get("/projects")
        assert listed.status_code == 200
        names = [row["name"] for row in listed.json()]
        assert "Whitefield studio test" in names

        fetched = client.get(f"/projects/{body['id']}")
        assert fetched.status_code == 200
        assert fetched.json()["seats"] == 18
