import pytest

from agent.message import format_date_da, render


def test_render_fills_placeholders(cej_listing):
    text = render("Hej {udlejer}. {adresse} i {område}, fra {indflytning}.", cej_listing)
    assert text == "Hej CEJ Udlejning. Rantzausgade 60C, 3., th i København N, fra 1. januar 2027."


def test_unknown_placeholder_raises(cej_listing):
    with pytest.raises(ValueError, match="adrese"):
        render("{adrese}", cej_listing)


def test_braces_with_spaces_are_left_alone(cej_listing):
    assert render("{ ikke en pladsholder }", cej_listing) == "{ ikke en pladsholder }"


def test_format_date_da():
    assert format_date_da("2026-12-15") == "15. december 2026"
    assert format_date_da(None) == "efter aftale"
    assert format_date_da("snarest") == "snarest"


def test_example_template_renders(cej_listing):
    from agent.config import CONFIG

    text = render((CONFIG / "message.example.md").read_text(encoding="utf-8"), cej_listing)
    assert "{" not in text


def test_choose_template_by_rules():
    from agent.message import choose, default_text, templates_from

    value = {"templates": [{"name": "standard", "text": "Lang {adresse}"}, {"name": "kort", "text": "Kort"},
                           {"name": "familie", "text": "Fam"}, {"name": "tom", "text": "  "}]}
    rules = [{"template": "kort", "sources": ["kereby"]}, {"template": "familie", "min_rooms": 4, "zip_codes": ["2000-2499"]},
             {"template": "findes-ikke", "sources": ["cej"]}, {"template": "kort"}]
    assert [t["name"] for t in templates_from(value)] == ["standard", "kort", "familie"]
    assert choose(value, rules, {"source": "kereby", "rooms": 2})[0] == "kort"
    assert choose(value, rules, {"source": "cej", "rooms": 4, "zip": "2100"})[0] == "familie"
    assert choose(value, rules, {"source": "cej", "rooms": 4, "zip": "1360"})[0] == "standard"  # zip fails; unknown template skipped
    assert choose(value, rules, {"source": "cej", "rooms": None, "zip": "2100"})[0] == "standard"
    assert choose("Hej", rules, {"source": "kereby"}) == ("standard", "Hej")  # one text: rules have nothing to pick
    assert default_text(value) == "Lang {adresse}"


def test_extra_template_files(tmp_path, monkeypatch):
    from agent import config

    (tmp_path / "messages").mkdir()
    (tmp_path / "messages" / "kort.md").write_text("Kort {adresse}", encoding="utf-8")
    (tmp_path / "messages" / "kort.example.md").write_text("ignoreres", encoding="utf-8")
    monkeypatch.setattr(config, "CONFIG", tmp_path)
    monkeypatch.setenv("MESSAGE_MD", "Standard {adresse}")
    value, example = config.load_message_template()
    assert not example
    assert value == {"templates": [{"name": "standard", "text": "Standard {adresse}"}, {"name": "kort", "text": "Kort {adresse}"}]}
