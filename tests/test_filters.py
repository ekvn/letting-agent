from agent.filters import check


def test_passes_matching_listing(kereby_listing, search):
    assert check(kereby_listing, search) == []


def test_zip_ranges_and_single_codes(kereby_listing, search):
    assert check({**kereby_listing, "zip": "1307", "city": "København K"}, search) == []
    assert check({**kereby_listing, "zip": "1500", "city": "København V"}, search) == [
        "område (1500 København V) er ikke på listen"
    ]


def test_area_name_matches_city_or_address(kereby_listing, search):
    listing = {**kereby_listing, "zip": "2000", "city": "Frederiksberg"}
    assert check(listing, search) == []
    listing = {**kereby_listing, "zip": "2000", "city": "FREDERIKSBERG C"}
    assert check(listing, search) == []


def test_no_area_rules_means_any_area(kereby_listing, search):
    s = {**search, "zip_codes": [], "areas": []}
    assert check({**kereby_listing, "zip": "8000", "city": "Aarhus C"}, s) == []


def test_bounds(cej_listing, search):
    # CEJ fixture: 2 rooms, 87 m², 16.900 kr.
    assert check(cej_listing, search) == ["værelser 2 er under 3"]
    assert check(cej_listing, {**search, "min_rooms": 2, "max_rent": 15000}) == ["husleje 16900 er over 15000"]
    assert check(cej_listing, {**search, "min_rooms": None, "min_m2": 90, "max_m2": 80}) == [
        "m² 87 er under 90",
        "m² 87 er over 80",
    ]


def test_missing_value_fails(kereby_listing, search):
    assert check({**kereby_listing, "m2": None}, search) == ["m² mangler i annoncen"]


def test_closed_listing_fails(kereby_listing, search):
    assert check({**kereby_listing, "open": False}, search) == ["annoncen er ikke åben for henvendelser"]


def test_bool_is_not_a_number(kereby_listing, search):
    assert check({**kereby_listing, "rooms": True}, search) == ["værelser mangler i annoncen"]


def test_rent_above_total_limit_fails_early(cej_listing):
    s = {"max_total_rent": 16000}
    assert check(cej_listing, s) == ["husleje 16900 er over 16000 (inkl. aconto)"]
    assert check({**cej_listing, "rent": 15000}, s) == []


def test_check_total_includes_utilities(cej_listing):
    from agent.filters import check_total

    s = {"max_total_rent": 16000}
    assert check_total({**cej_listing, "rent": 14000, "utilities": 1500}, s) == []
    assert check_total({**cej_listing, "rent": 15000, "utilities": 1500}, s) == [
        "samlet husleje 16500 (inkl. aconto) er over 16000"
    ]
    assert check_total({**cej_listing, "rent": 15000, "utilities": 0}, s) == []
    assert check_total({**cej_listing, "rent": 15000}, s) == [
        "aconto mangler, så den samlede husleje kan ikke tjekkes"
    ]
    assert check_total({**cej_listing, "rent": 15000}, {}) == []


def test_area_names_match_whole_words_only(kereby_listing):
    s = {"areas": ["København N", "København S"]}
    assert check({**kereby_listing, "zip": "2200", "city": "København N"}, s) == []
    assert check({**kereby_listing, "zip": "2400", "city": "København NV"}, s) == [
        "område (2400 København NV) er ikke på listen"
    ]
    assert check({**kereby_listing, "zip": "2450", "city": "København SV"}, s) == [
        "område (2450 København SV) er ikke på listen"
    ]


def test_missing_value_is_deferred_before_the_listing_page(kereby_listing, search):
    assert check({**kereby_listing, "rent": None}, search, final=False) == []
    assert check({**kereby_listing, "rent": None}, search) == ["husleje mangler i annoncen"]


def test_check_total_says_when_heating_and_water_are_paid_directly():
    from agent.filters import check_total

    search = {"max_total_rent": 16500}
    assert check_total({"rent": 16250, "utilities_direct": True}, search) == [
        "varme og vand betales direkte til forsyningen, så den samlede husleje kendes ikke"]
    assert check_total({"rent": 16250}, search) == ["aconto mangler, så den samlede husleje kan ikke tjekkes"]
    assert check_total({"rent": 16250, "utilities": 0}, search) == []
