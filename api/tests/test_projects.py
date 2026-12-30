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
                "density_sqft": 100,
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
        assert fetched.json()["density_sqft"] == 100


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


def studio_layout(kind: str = "desk") -> dict:
    return {
        "W": 30,
        "D": 18,
        "ents": [{"id": "e1", "k": kind, "x": 4, "y": 4, "r": 0}],
        "fin": "signature",
        "notes": [],
    }


def studio_document() -> dict:
    layout = studio_layout()
    return {
        "brief": {"W": 30, "D": 18, "ws": 24, "meet": 3, "cab": 3, "booth": 3, "budget": 16_000_000},
        "look": {"floor": "oak", "acc": "sage", "light": "neutral"},
        "rates": {},
        "opt": {"A": layout, "B": layout, "C": layout},
        "cur": "B",
        "vers": [],
        "chat": [],
        "meta": {"proj": "Studio persist", "by": ""},
    }


def test_save_and_load_studio_document() -> None:
    with TestClient(app) as client:
        created = client.post("/projects", json={"name": "Studio persist", "seats": 24, "finish_level": "premium"})
        project_id = created.json()["id"]
        missing = client.get(f"/projects/{project_id}/studio")
        assert missing.status_code == 404

        saved = client.put(
            f"/projects/{project_id}/studio",
            json={"document": studio_document(), "underlay": None},
        )
        assert saved.status_code == 200
        loaded = client.get(f"/projects/{project_id}/studio")
        assert loaded.status_code == 200
        assert loaded.json()["document"]["brief"]["ws"] == 24
        assert loaded.json()["document"]["opt"]["B"]["ents"][0]["k"] == "desk"


def test_saves_fitout_accessories_and_rejects_unknown_kinds() -> None:
    with TestClient(app) as client:
        project_id = client.post("/projects", json={"name": "Fit-out", "finish_level": "standard"}).json()["id"]
        document = studio_document()
        layout = studio_layout()
        layout["ents"].append({"id": "f1", "k": "monitor", "x": 4, "y": 3.5, "r": 0, "z": 0.75, "on": "e1"})
        document["opt"]["B"] = layout
        assert client.put(f"/projects/{project_id}/studio", json={"document": document, "underlay": None}).status_code == 200
        saved = client.get(f"/projects/{project_id}/studio").json()["document"]["opt"]["B"]["ents"][1]
        assert (saved["k"], saved["z"], saved["on"]) == ("monitor", 0.75, "e1")

        document["opt"]["B"] = studio_layout("spaceship")
        assert client.put(f"/projects/{project_id}/studio", json={"document": document, "underlay": None}).status_code == 422


def test_saves_angled_desks_and_a_large_headcount() -> None:
    with TestClient(app) as client:
        project_id = client.post("/projects", json={"name": "Drawn building", "finish_level": "standard"}).json()["id"]
        document = studio_document()
        document["brief"].update(ws=420, typed=False)
        layout = studio_layout()
        layout["ents"].append({"id": "d2", "k": "desk", "x": 8, "y": 4, "r": 0.97, "len": 1.2})
        document["opt"]["B"] = layout
        assert client.put(f"/projects/{project_id}/studio", json={"document": document, "underlay": None}).status_code == 200
        saved = client.get(f"/projects/{project_id}/studio").json()["document"]
        assert (saved["brief"]["ws"], saved["brief"]["typed"]) == (420, False)
        assert (saved["opt"]["B"]["ents"][1]["r"], saved["opt"]["B"]["ents"][1]["len"]) == (0.97, 1.2)


def test_rejects_studio_document_missing_options() -> None:
    with TestClient(app) as client:
        created = client.post("/projects", json={"name": "Missing options", "finish_level": "standard"})
        project_id = created.json()["id"]
        document = studio_document()
        del document["opt"]["C"]
        response = client.put(f"/projects/{project_id}/studio", json={"document": document, "underlay": None})
        assert response.status_code == 422
        missing = client.get(f"/projects/{project_id}/studio")
        assert missing.status_code == 404


def test_save_commercial_room_kinds() -> None:
    with TestClient(app) as client:
        created = client.post("/projects", json={"name": "Commercial rooms", "finish_level": "standard"})
        project_id = created.json()["id"]
        document = studio_document()
        document["opt"]["B"]["ents"] = [
            {"id": "e1", "k": "focus", "x": 4, "y": 4, "r": 0, "w": 2.4, "d": 2.4, "door": "s", "wall": "glass", "name": "Focus room"},
            {"id": "e2", "k": "board", "x": 12, "y": 4, "r": 0, "w": 7, "d": 4.8, "door": "s", "wall": "glass", "name": "Boardroom"},
            {"id": "e3", "k": "training", "x": 8, "y": 12, "r": 0, "w": 8, "d": 6, "door": "s", "wall": "solid", "name": "Training room"},
            {"id": "e4", "k": "storeroom", "x": 20, "y": 4, "r": 0, "w": 3.2, "d": 3.2, "door": "s", "wall": "solid", "name": "Store"},
            {"id": "e5", "k": "it", "x": 24, "y": 4, "r": 0, "w": 3.6, "d": 3.2, "door": "s", "wall": "solid", "name": "IT room"},
            {"id": "e6", "k": "wc", "x": 24, "y": 10, "r": 0, "w": 3.6, "d": 3.2, "door": "s", "wall": "solid", "name": "Washroom"},
        ]
        saved = client.put(f"/projects/{project_id}/studio", json={"document": document, "underlay": None})
        assert saved.status_code == 200
        loaded = client.get(f"/projects/{project_id}/studio")
        kinds = [item["k"] for item in loaded.json()["document"]["opt"]["B"]["ents"]]
        assert kinds == ["focus", "board", "training", "storeroom", "it", "wc"]


def test_save_support_fitout_kinds() -> None:
    with TestClient(app) as client:
        created = client.post("/projects", json={"name": "Support fit-out", "finish_level": "standard"})
        project_id = created.json()["id"]
        document = studio_document()
        document["opt"]["B"]["ents"] = [
            {"id": "e1", "k": "printer", "x": 4, "y": 4, "r": 0},
            {"id": "e2", "k": "filing", "x": 6, "y": 4, "r": 0},
            {"id": "e3", "k": "lockbank", "x": 8, "y": 4, "r": 0},
            {"id": "e4", "k": "coat", "x": 10, "y": 4, "r": 0},
            {"id": "e5", "k": "rack", "x": 12, "y": 4, "r": 0},
        ]
        saved = client.put(f"/projects/{project_id}/studio", json={"document": document, "underlay": None})
        assert saved.status_code == 200
        loaded = client.get(f"/projects/{project_id}/studio")
        kinds = [item["k"] for item in loaded.json()["document"]["opt"]["B"]["ents"]]
        assert kinds == ["printer", "filing", "lockbank", "coat", "rack"]


def test_save_pantry_fitout_kinds() -> None:
    with TestClient(app) as client:
        created = client.post("/projects", json={"name": "Pantry fit-out", "finish_level": "standard"})
        project_id = created.json()["id"]
        document = studio_document()
        document["opt"]["B"]["ents"] = [
            {"id": "e1", "k": "fridge", "x": 4, "y": 4, "r": 0},
            {"id": "e2", "k": "water", "x": 6, "y": 4, "r": 0},
            {"id": "e3", "k": "island", "x": 8, "y": 4, "r": 0},
            {"id": "e4", "k": "stool", "x": 10, "y": 4, "r": 0},
            {"id": "e5", "k": "dining", "x": 13, "y": 4, "r": 0},
        ]
        saved = client.put(f"/projects/{project_id}/studio", json={"document": document, "underlay": None})
        assert saved.status_code == 200
        loaded = client.get(f"/projects/{project_id}/studio")
        kinds = [item["k"] for item in loaded.json()["document"]["opt"]["B"]["ents"]]
        assert kinds == ["fridge", "water", "island", "stool", "dining"]


def test_save_collaboration_fitout_kinds() -> None:
    with TestClient(app) as client:
        created = client.post("/projects", json={"name": "Collaboration fit-out", "finish_level": "standard"})
        project_id = created.json()["id"]
        document = studio_document()
        document["opt"]["B"]["ents"] = [
            {"id": "e1", "k": "huddle", "x": 4, "y": 4, "r": 0},
            {"id": "e2", "k": "high", "x": 7, "y": 4, "r": 0},
            {"id": "e3", "k": "acoustic", "x": 10, "y": 4, "r": 0},
            {"id": "e4", "k": "wboard", "x": 12, "y": 4, "r": 0},
            {"id": "e5", "k": "display", "x": 14, "y": 4, "r": 0},
        ]
        saved = client.put(f"/projects/{project_id}/studio", json={"document": document, "underlay": None})
        assert saved.status_code == 200
        loaded = client.get(f"/projects/{project_id}/studio")
        kinds = [item["k"] for item in loaded.json()["document"]["opt"]["B"]["ents"]]
        assert kinds == ["huddle", "high", "acoustic", "wboard", "display"]


def test_save_workspace_fitout_kinds() -> None:
    with TestClient(app) as client:
        created = client.post("/projects", json={"name": "Workspace fit-out", "finish_level": "standard"})
        project_id = created.json()["id"]
        document = studio_document()
        document["opt"]["B"]["ents"] = [
            {"id": "e1", "k": "bench", "x": 4, "y": 4, "r": 0},
            {"id": "e2", "k": "task", "x": 6, "y": 4, "r": 0},
            {"id": "e3", "k": "credenza", "x": 8, "y": 4, "r": 0},
            {"id": "e4", "k": "locker", "x": 10, "y": 4, "r": 0},
        ]
        saved = client.put(f"/projects/{project_id}/studio", json={"document": document, "underlay": None})
        assert saved.status_code == 200
        loaded = client.get(f"/projects/{project_id}/studio")
        kinds = [item["k"] for item in loaded.json()["document"]["opt"]["B"]["ents"]]
        assert kinds == ["bench", "task", "credenza", "locker"]


def test_rejects_unknown_studio_entity_kind() -> None:
    with TestClient(app) as client:
        created = client.post("/projects", json={"name": "Unknown kind", "finish_level": "standard"})
        project_id = created.json()["id"]
        document = studio_document()
        document["opt"]["A"]["ents"][0]["k"] = "spaceship"
        response = client.put(f"/projects/{project_id}/studio", json={"document": document, "underlay": None})
        assert response.status_code == 422
        missing = client.get(f"/projects/{project_id}/studio")
        assert missing.status_code == 404

        cleared = client.delete(f"/projects/{project_id}/studio")
        assert cleared.status_code == 204
        missing_again = client.get(f"/projects/{project_id}/studio")
        assert missing_again.status_code == 404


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


def test_rejects_unknown_status() -> None:
    with TestClient(app) as client:
        created = client.post("/projects", json={"name": "Status check", "finish_level": "standard"})
        project_id = created.json()["id"]
        response = client.patch(f"/projects/{project_id}", json={"status": "archived"})
    assert response.status_code == 422
