import pytest

from agent.config import load_source
from agent.detail import extract_embedded_json, fetch_detail, html_to_text, parse_detail
from conftest import FIXTURES


def page(path: str) -> str:
    return (FIXTURES / path).read_text(encoding="utf-8")


def test_cej_detail(cej_listing):
    seen = []

    def get(url):
        seen.append(url)
        return page("cej/residence.html")

    detail = fetch_detail(cej_listing, load_source("cej"), get=get)
    assert seen == [cej_listing["url"]]
    assert detail["year_built"] == 1904
    assert detail["energy_label"] == "d"
    assert detail["deposit"] == 50700
    assert detail["utilities"] == 2030
    assert "storage" in detail["amenities"]
    assert detail["description"].startswith("OBS! Billederne er ikke fra det præcise lejemål")
    assert "<p>" not in detail["description"]
    assert "Nuuks Plads" in detail["description"]


def test_kereby_detail(kereby_listing):
    detail = fetch_detail(kereby_listing, load_source("kereby"), get=lambda url: page("kereby/case.html"))
    assert detail["available_from"] == "2026-10-31"
    assert detail["energy_label"] == "B"
    assert detail["deposit"] == 75999
    assert detail["utilities"] == 1030  # heating 980 + resident representation 50
    assert detail["pets_allowed"] is False
    assert detail["description"].startswith("Lejligheden på Heimdalsgade 10B")
    # tenancy, property and area texts are joined
    assert detail["description"].count("\n\n") >= 2
    assert {"key": "Overtagelsesstand", "value": "Nyistandsat"} in detail["terms"]


def test_missing_marker_raises():
    with pytest.raises(ValueError, match="marker not found"):
        parse_detail("<html></html>", {"type": "embedded_json", "marker": "x = ", "fields": {}})


def test_extract_embedded_json_stops_at_object_end():
    assert extract_embedded_json('a = {"b": [1, "}"]}; more()', "a = ") == {"b": [1, "}"]}


def test_html_to_text():
    assert html_to_text("<p><strong>A</strong> &amp; B</p><p></p><p>C<br>D</p>") == "A & B\n\nC\nD"
    assert html_to_text("  plain  ") == "plain"


def test_sum_field_spec():
    page = 'x = {"e": [{"a": {"v": 10}}, {"a": {"v": 5}}, {"a": {}}], "none": []};'
    cfg = {"type": "embedded_json", "marker": "x = ", "fields": {
        "total": {"sum": "e", "value": "a.v"},
        "empty": {"sum": "none", "value": "a.v"},
        "missing": {"sum": "nope", "value": "a.v"},
    }}
    assert parse_detail(page, cfg) == {"total": 15, "empty": 0}


@pytest.mark.parametrize("name,expected", [
    ("heimstaden", {"rent": 13350, "utilities": 650, "available_from": "2026-11-30", "year_built": 2008}),
    ("capitalbolig", {"rent": 20700, "utilities": 1250, "available_from": "2026-12-01", "deposit": 62100,
                      "pets_allowed": "Nej"}),
    ("cityapartment", {"rent": 21450, "utilities": 1000, "available_from": "2027-01-15", "deposit": 64350,
                       "pets": "No pets"}),
])
def test_text_regex_detail(name, expected):
    detail = parse_detail(page(f"{name}/listing.html"), load_source(name)["detail"])
    assert {k: detail.get(k) for k in expected} == expected
    assert len(detail["description"]) > 100
    assert "Staff Member" not in detail["description"]


def test_heimstaden_adds_heating_and_water():
    """Many Heimstaden homes list aconto in two lines (heating and water); both count."""
    one = '<div style="display: flex;">\n\t\t\t\t\t\t\t\t<label style="flex-grow: 1;">A/C vand (pr. md.)</label>'
    two = ('<div style="display: flex;"><label style="flex-grow: 1;">A/C varme (pr. md.)</label><span>700,00 kr.</span></div>\n'
           + one)
    html = page("heimstaden/listing.html")
    assert one in html
    detail = parse_detail(html.replace(one, two), load_source("heimstaden")["detail"])
    assert (detail["rent"], detail["utilities"]) == (13350, 650 + 700)


def test_heating_and_water_paid_to_the_supplier():
    """City Apartment houses: "Heating Water not included" means no aconto and an unknown amount."""
    page_html = "<div><p>About a house 16250 DKK/md.</p><p>Heating</p><p>Water</p><p>not included</p><p>Casenumber 1-194-7-4</p></div>"
    detail = parse_detail(page_html, load_source("cityapartment")["detail"])
    assert detail["rent"] == 16250
    assert "utilities" not in detail and detail["utilities_direct"] is True
    ordinary = parse_detail(page("cityapartment/listing.html"), load_source("cityapartment")["detail"])
    assert ordinary["utilities"] == 1000 and "utilities_direct" not in ordinary


def test_parse_number():
    from agent.detail import parse_number

    assert parse_number("13.350,00") == 13350
    assert parse_number("20.700") == 20700
    assert parse_number("1250") == 1250
    assert parse_number("127.7") == 127.7
    assert parse_number("Inkl") == 0 and parse_number("Included") == 0
    assert parse_number("kr.") is None


def test_sum_regex_zero_if_anchor():
    from agent.detail import parse_text_regex

    cfg = {"fields": {"u": {"sum_regex": [r"A/C \w+ (\d+)"], "zero_if": "Husleje"}}}
    assert parse_text_regex("<body>Husleje 100</body>", cfg) == {"u": 0}
    assert parse_text_regex("<body>Intet</body>", cfg) == {}
    assert parse_text_regex("<body>A/C vand 50 A/C varme 25</body>", cfg) == {"u": 75}


def test_five_digit_postcodes_match_with_or_without_a_space():
    from agent.filters import _zip_matches

    assert _zip_matches("412 64", ["41000-41999"])
    assert _zip_matches("10115", ["10115"])
    assert not _zip_matches("2100", ["41000-41999"])


def test_load_source_falls_back_to_the_catalog(tmp_path, monkeypatch):
    from agent import config

    (tmp_path / "sources").mkdir()
    (tmp_path / "catalog" / "dk").mkdir(parents=True)
    (tmp_path / "catalog" / "dk" / "x.yaml").write_text("name: x\nfrom: catalog\n", encoding="utf-8")
    monkeypatch.setattr(config, "CONFIG", tmp_path)
    assert config.load_source("x")["from"] == "catalog"
    (tmp_path / "sources" / "x.yaml").write_text("name: x\nfrom: own\n", encoding="utf-8")
    assert config.load_source("x")["from"] == "own"
