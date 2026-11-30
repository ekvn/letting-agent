import Foundation
import Testing
@testable import LettingCore

/// Ported from worker/test/sources.test.ts, adapters.test.ts, detail.test.ts and tests/test_detail.py.
/// The expected values are the same as in the current solution's tests.
@Suite struct ListReadingTests {
    @Test func heimstaden() throws {
        let ls = try ListReader.listings(Fixture.text("heimstaden/list.html"), source: Fixture.source("heimstaden"))
        // The app's catalogue has no include_zip (D-18): the cloud's 61 Copenhagen listings are a subset.
        let copenhagen = ls.filter { (Int($0.zip ?? "") ?? 0) >= 1000 && (Int($0.zip ?? "") ?? 0) <= 2999 }
        #expect(ls.count >= 61)
        #expect(copenhagen.count == 61)
        let first = try #require(copenhagen.first)
        #expect(first.id == "9-323-27")
        #expect(first.url == "https://www.heimstaden.dk/lejebolig/cf-richs-vej-105c-1-108-2000-frederiksberg/")
        #expect(first.address == "C.F. Richs Vej 105C, 1. 108")
        #expect(first.zip == "2000")
        #expect(first.city == "Frederiksberg")
        #expect(first.rent == 8300)
        #expect(first.m2 == 23)
        #expect(first.rooms == 1)
        #expect(first.availableFrom == "2027-02-01")
        #expect(first.open)
        #expect(copenhagen.allSatisfy { $0.rent != nil && $0.m2 != nil && $0.rooms != nil })
    }

    @Test func capitalBolig() throws {
        let ls = try ListReader.listings(Fixture.text("capitalbolig/list.html"), source: Fixture.source("capitalbolig"))
        #expect(ls.count == 13) // 18 cards, of which 5 are parking spaces and garages
        #expect(Set(ls.map(\.id)).count == 13)
        let l = try #require(ls.first { $0.id == "henriettevej-1a-1-tv-2920-charlottenlund" })
        #expect(l.address == "Henriettevej 1a, 1 tv")
        #expect(l.zip == "2920")
        #expect(l.city == "Charlottenlund")
        #expect(l.m2 == 127.7)
        #expect(l.rooms == 3)
        #expect(l.rent == nil)
        #expect(ls.filter { $0.id.contains("p-pladser") || $0.id.contains("garager") }.isEmpty)
    }

    @Test func cityApartment() throws {
        let ls = try ListReader.listings(Fixture.text("cityapartment/list.html"), source: Fixture.source("cityapartment"))
        #expect(ls.count == 7)
        let l = try #require(ls.first { $0.id == "39041" })
        #expect(l.url == "https://cityapartment.dk/cityapartments/osterbrogade-39-2-tv/")
        #expect(l.address == "ØSTERBROGADE 39, 2. TV.")
        #expect(l.zip == "2100")
        #expect(l.rent == 21450)
        #expect(l.m2 == 132)
        #expect(l.rooms == 4)
        #expect(l.availableFrom == "2027-01-15")
        #expect(l.title == "4-room apartment in Østerbro")
        #expect(ls.allSatisfy { !($0.address ?? "").contains("<") })
    }

    @Test func cejRemixDeferred() throws {
        let body = Fixture.text("cej/search_data.remix-deferred.txt")
        let doc = try ListReader.parseRemixDeferred(body)
        #expect(JSON.number(doc["pageSize"]) == 32)
        let ls = try ListReader.listings(body, source: Fixture.source("cej"))
        #expect(ls.count == 28)
        let l = ls[0]
        #expect(l.id == "d7931a7bccfe42db8c176bdec0ba9190")
        #expect(l.url == "https://udlejning.cej.dk/boliger/d7931a7bccfe42db8c176bdec0ba9190")
        #expect(l.title == "Stor 2-værelses lejlighed på skønne Rantzausgade")
        #expect(l.address == "Rantzausgade 60C, 3., th")
        #expect(l.zip == "2200")
        #expect(l.city == "København N")
        #expect(l.m2 == 87)
        #expect(l.rooms == 2)
        #expect(l.rent == 16900)
        #expect(l.availableFrom?.hasPrefix("2027-01-01") == true)
        #expect(l.status == "available")
        #expect(l.statusDetail == nil)
        #expect(l.open)
        #expect(!l.images.isEmpty)
        #expect(ls.contains { $0.statusDetail == "leadsDisabled" && !$0.open })
        #expect(ls.contains { $0.status == "reserved" && !$0.open })
        #expect(ls.filter(\.open).allSatisfy { $0.status == "available" && $0.statusDetail == nil })
    }

    @Test func kereby() throws {
        let ls = try ListReader.listings(Fixture.text("kereby/bolig.html"), source: Fixture.source("kereby"))
        #expect(ls.count == 17)
        let l = ls[0]
        #expect(l.id == "28738")
        #expect(l.url == "https://kereby.dk/bolig/heimdalsgade-10b-st-2200-kobenhavn-n/")
        #expect(l.title == "5 vær. på Nørrebro")
        #expect(l.address == "Heimdalsgade 10B, st.")
        #expect(l.zip == "2200")
        #expect(l.city == "København N")
        #expect(l.m2 == 95)
        #expect(l.rooms == 5)
        #expect(l.rent == 25333)
        #expect(l.open)
        #expect(l.images.count == 6)
        #expect(l.images[0].hasPrefix("https://media.jorato.com/"))
        #expect(ls.filter(\.open).map(\.id) == ["28738", "28682", "28666", "28650", "28262"])
    }

    @Test func childSelectorsTakeFirstMatchAndSkipDeadLinks() throws {
        let html = """
        <div class="card"><a href="#">86 m²</a><a href="/bolig/1">Vej 1</a>
          <p class="h">86 m²</p><p class="h">Zip code 2200</p><p class="h">14000 DKK</p></div>
          <div class="card"><a href="javascript:void(0)">x</a><a href="/bolig/2">Vej 2</a><p class="h">Zip code 2100</p></div>
        """
        let json = """
        {"schema":1,"revision":1,"sources":[{"id":"t","landlord":"T","website":"https://x.dk","list":{"type":"html","url":"https://x.dk/list",
        "item_selector":"div.card","fields":{"id":{"selector":"a","attr":"href","regex":"/bolig/(\\\\d+)"},"url":{"selector":"a","attr":"href"},
        "zip":{"selector":"p.h","text":true,"regex":"Zip code (\\\\d{4})"},"rent":{"selector":"p.h","text":true,"regex":"(\\\\d+) DKK"}}}}]}
        """
        let source = try Catalogue.parse(Data(json.utf8)).sources[0]
        let ls = try ListReader.listings(html, source: source)
        #expect(ls.map(\.id) == ["1", "2"])
        #expect(ls.map(\.url) == ["https://x.dk/bolig/1", "https://x.dk/bolig/2"])
        #expect(ls.map(\.zip) == ["2200", "2100"])
        #expect(ls.map(\.rent) == [14000, nil])
    }

    @Test func helpers() {
        #expect(Text.normalizeDate("15/01/2027") == "2027-01-15")
        #expect(Text.normalizeDate("1-2-2027") == "2027-02-01")
        #expect(Text.normalizeDate("Ledig nu") == "Ledig nu")
        #expect(Text.normalizeDate(nil) == nil)
        #expect(Text.decodeEntities("A &amp; B &#248; &#xE6; &quot;x&quot;") == "A & B ø æ \"x\"")
        #expect(Text.parseNumber("13.350,00") == 13350)
        #expect(Text.parseNumber("20.700") == 20700)
        #expect(Text.parseNumber("1250") == 1250)
        #expect(Text.parseNumber("127.7") == 127.7)
        #expect(Text.parseNumber("Inkl.") == 0)
        #expect(Text.parseNumber("Included") == 0)
        #expect(Text.parseNumber("–") == nil)
        #expect(Text.parseNumber("kr.") == nil)
        #expect(Text.listNumber("8.300 kr.") == 8300)
        #expect(Text.listNumber("127,7") == 127.7)
    }
}

@Suite struct DetailReadingTests {
    func read(_ id: String, _ path: String) throws -> DetailFacts {
        try DetailReader.read(Fixture.text(path), rule: Fixture.source(id).detail!)
    }

    // Expected values come from the Python agent on the same fixtures.
    @Test func capitalBolig() throws {
        let f = try read("capitalbolig", "capitalbolig/listing.html")
        #expect(f.rent == 20700)
        #expect(f.utilities == 1250)
        #expect(f.availableFrom == "2026-12-01")
        #expect((f.description ?? "").count > 100)
        #expect(!(f.description ?? "").contains("Staff Member"))
    }

    @Test func cityApartment() throws {
        let f = try read("cityapartment", "cityapartment/listing.html")
        #expect(f.rent == 21450)
        #expect(f.utilities == 1000)
        #expect(!f.utilitiesDirect)
        #expect(f.availableFrom == "2027-01-15")
        #expect((f.description ?? "").count > 100)
    }

    @Test func heimstaden() throws {
        let f = try read("heimstaden", "heimstaden/listing.html")
        #expect(f.rent == 13350)
        #expect(f.utilities == 650)
        #expect(f.availableFrom == "2026-11-30")
        #expect((f.description ?? "").count > 100)
        #expect(!(f.description ?? "").contains("Staff Member"))
    }

    @Test func cej() throws {
        let f = try read("cej", "cej/residence.html")
        #expect(f.rent == nil)
        #expect(f.utilities == 2030)
        let d = try #require(f.description)
        #expect(d.hasPrefix("OBS! Billederne er ikke fra det præcise lejemål"))
        #expect(!d.contains("<p>"))
        #expect(d.contains("Nuuks Plads"))
    }

    @Test func kereby() throws {
        let f = try read("kereby", "kereby/case.html")
        #expect(f.rent == nil)
        #expect(f.utilities == 1030) // heating 980 + resident representation 50
        #expect(f.availableFrom == "2026-10-31")
        let d = try #require(f.description)
        #expect(d.hasPrefix("Lejligheden på Heimdalsgade 10B"))
        #expect(d.components(separatedBy: "\n\n").count >= 3)
    }

    @Test func heatingAndWaterPaidToTheSupplier() throws {
        let page = "<div><p>About a house 16250 DKK/md.</p><p>Heating</p><p>Water</p><p>not included</p><p>Casenumber 1</p></div>"
        let f = try DetailReader.read(page, rule: Fixture.source("cityapartment").detail!)
        #expect(f.rent == 16250)
        #expect(f.utilities == nil)
        #expect(f.utilitiesDirect)
    }

    @Test func heimstadenAddsHeatingAndWater() throws {
        let page = Fixture.text("heimstaden/listing.html")
        let water = "<label style=\"flex-grow: 1;\">A/C vand (pr. md.)</label>"
        #expect(page.contains(water))
        let split = page.replacingOccurrences(of: water, with: "<label>A/C varme (pr. md.)</label><span>700,00 kr.</span></div><div>\(water)")
        let f = try DetailReader.read(split, rule: Fixture.source("heimstaden").detail!)
        #expect(f.rent == 13350)
        #expect(f.utilities == 1350)
    }

    @Test func embeddedJSONStopsAtObjectEnd() throws {
        let v = try JSON.embedded(in: "a = {\"b\": [1, \"}\"]}; more()", marker: "a = ") as? [String: Any]
        #expect((v?["b"] as? [Any])?.count == 2)
        #expect(throws: ReadError.markerNotFound) { try JSON.embedded(in: "nothing", marker: "x = ") }
    }

    @Test func htmlToText() {
        #expect(DetailReader.htmlToText("<p><strong>A</strong> &amp; B</p><p></p><p>C<br>D</p>") == "A & B\n\nC\nD")
        #expect(DetailReader.htmlToText("  plain  ") == "plain")
    }
}
