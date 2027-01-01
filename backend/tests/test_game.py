from fastapi.testclient import TestClient

from backend.main import app
from backend.models.schemas import STARTING_FEN


client = TestClient(app)


def test_parse_standard_move():
    response = client.post("/api/game/parse-move", json={
        "fen": STARTING_FEN, "text": "炮二平五", "legal_moves": [],
    })
    assert response.status_code == 200
    assert response.json()["move"] == "h2e2"


def test_reject_illegal_standard_move_without_llm():
    response = client.post("/api/game/parse-move", json={
        "fen": STARTING_FEN, "text": "车一平二", "legal_moves": [],
    })
    assert response.status_code == 400
    assert response.json()["detail"] == "该走法不符合当前局面或不明确"
