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


def test_update_and_delete_project() -> None:
    with TestClient(app) as client:
        created = client.post(
            "/projects",
            json={"name": "Edit me", "city": "Mysuru", "area_sqft": 2000, "seats": 16, "finish_level": "compact"},
        )
        project_id = created.json()["id"]
        updated = client.patch(
            f"/projects/{project_id}",
            json={"name": "Edited office", "seats": 22, "finish_level": "premium"},
        )
        assert updated.status_code == 200
        body = updated.json()
        assert body["name"] == "Edited office"
        assert body["seats"] == 22
        assert body["finish_level"] == "premium"
        assert body["city"] == "Mysuru"

        deleted = client.delete(f"/projects/{project_id}")
        assert deleted.status_code == 204
        missing = client.get(f"/projects/{project_id}")
        assert missing.status_code == 404


def test_rejects_unknown_finish_level() -> None:
    with TestClient(app) as client:
        response = client.post(
            "/projects",
            json={
                "name": "Invalid finish",
                "city": "Bengaluru",
                "area_sqft": 1800,
                "seats": 18,
                "finish_level": "luxury",
            },
        )
    assert response.status_code == 422
