import json
from pathlib import Path

import pytest

FIXTURES = Path(__file__).parent / "fixtures"


@pytest.fixture
def kereby_listing() -> dict:
    return json.loads((FIXTURES / "listings" / "kereby_28738.json").read_text(encoding="utf-8"))


@pytest.fixture
def cej_listing() -> dict:
    return json.loads((FIXTURES / "listings" / "cej_d7931a.json").read_text(encoding="utf-8"))


@pytest.fixture
def search() -> dict:
    return {
        "zip_codes": ["1000-1499", "2100", "2200"],
        "areas": ["Frederiksberg"],
        "min_m2": 70,
        "max_rent": 26000,
        "min_rooms": 3,
        "wishes": "Ældre herskabelig, højt til loft",
        "min_score": 70,
    }
