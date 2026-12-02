import Foundation
import Testing
@testable import LettingCore

@Suite struct AskAndInsightTests {
    func record(_ id: String, zip: String, m2: Double, rooms: Double, rent: Double, text: String = "", daysAgo: Double = 0, now: Date) -> ListingRecord {
        var r = ListingRecord(listing: Listing(sourceId: "s", landlord: "S", id: id, url: "https://x.dk/\(id)", title: text, address: "Vej \(id)",
                                               zip: zip, m2: m2, rooms: rooms, rent: rent), now: now.addingTimeInterval(-daysAgo * 86400))
        r.notifyState = .posted
        r.matches = true
        return r
    }

    @Test func parsesQuestions() {
        let q = Ask.parse("Find 2 vær. med altan under 14.000 kr på Nørrebro", places: ["nørrebro": ["2200"]])
        #expect(q.minRooms == 2)
        #expect(q.maxRent == 14000)
        #expect(q.words == ["altan"])
        #expect(q.zips == ["2200"])
        let r = Ask.parse("tre værelser over 70 m2 i 2100, max 18k")
        #expect(r.minRooms == 3 && r.minM2 == 70 && r.maxRent == 18000 && r.zips == ["2100"])
        #expect(Ask.parse("hvad er billigst pr m2").cheapest)
        #expect(Ask.parse("hej").isEmpty)
    }

    @Test func answersWithTheListingsThatFit() {
        let now = Date()
        let rs = [record("1", zip: "2200", m2: 60, rooms: 2, rent: 12000, text: "Lys med altan", now: now),
                  record("2", zip: "2200", m2: 60, rooms: 2, rent: 16000, text: "altan", now: now),
                  record("3", zip: "2100", m2: 60, rooms: 2, rent: 11000, text: "altan", now: now),
                  record("4", zip: "2200", m2: 60, rooms: 1, rent: 9000, text: "altan", now: now)]
        let picks = Ask.answer(Ask.parse("2 vær med altan under 14000 i 2200"), records: rs, wishesHash: "")
        #expect(picks.map(\.listing.id) == ["1"])
        #expect(Ask.plainAnswer(Ask.parse("altan"), picks: picks, searched: 4).hasPrefix("Jeg fandt 1 bolig"))
    }

    @Test func insights() {
        let now = Date()
        let rs = (0..<8).map { record("\($0)", zip: $0 < 4 ? "2200" : "2100", m2: 50, rooms: 2, rent: $0 < 4 ? 9000 : 12000, daysAgo: Double($0), now: now) }
        let days = Insights.newPerDay(rs, days: 14, now: now)
        #expect(days.count == 14 && days.map(\.all).reduce(0, +) == 8)
        let areas = Insights.pricePerArea(rs)
        #expect(areas.map(\.zip) == ["2200", "2100"] && areas[0].median == 180)
        #expect(Insights.rentBuckets(rs).map(\.count).reduce(0, +) == 8)
        var s = Search(); s.maxTotalRent = 10000
        let f = Insights.findings(rs, search: s, now: now)
        #expect(f.contains { $0.contains("Billigst pr. m² er 2200") })
        #expect(f.contains { $0.contains("50 % af de boliger") })
    }

    @Test func drawnShapes() {
        let square = [GeoPoint(lat: 0, lon: 0), GeoPoint(lat: 0, lon: 1), GeoPoint(lat: 1, lon: 1), GeoPoint(lat: 1, lon: 0)]
        #expect(Geo.contains(square, GeoPoint(lat: 0.5, lon: 0.5)))
        #expect(!Geo.contains(square, GeoPoint(lat: 1.5, lon: 0.5)))
        #expect(Geo.simplify((0..<500).map { GeoPoint(lat: Double($0), lon: 0) }).count == 80)
    }

    @Test func oldStoreStillDecodes() throws {
        // A search saved before drawn areas existed must still load (no data loss on update).
        let old = #"{"zipCodes":["2200"],"areas":[],"wishes":[],"followed":["cej"],"notify":{"minScore":0,"quietEnabled":true,"quietStart":"22:00","quietEnd":"07:00"}}"#
        let s = try JSONDecoder().decode(Search.self, from: Data(old.utf8))
        #expect(s.zipCodes == ["2200"] && s.drawnAreas == nil)
    }
}

/// The landlords added in catalogue revision 2, against fixtures saved 2026-12-01 (ios/Core/Tests/Fixtures).
@Suite struct NewLandlordTests {
    static let own = URL(fileURLWithPath: #filePath).deletingLastPathComponent().deletingLastPathComponent().appendingPathComponent("Fixtures")
    func text(_ p: String) -> String { try! String(contentsOf: Self.own.appendingPathComponent(p), encoding: .utf8) }

    @Test func balder() throws {
        let ls = try ListReader.listings(text("balder/list.html"), source: Fixture.source("balder"))
        #expect(ls.count == 46)
        let l = try #require(ls.first { $0.id == "asger-jorns-alle-13-2-th-2300-koebenhavn-s-danmark" })
        #expect(l.url == "https://www.balder.dk/lejeboliger/asger-jorns-alle-13-2-th-2300-koebenhavn-s-danmark")
        #expect(l.zip == "2300")
        #expect(l.city == "København S")
        #expect(l.address == "Asger Jorns Allé 13, 2. th.")
        #expect(l.m2 == 118)
        #expect(l.rooms == 4)
        #expect(l.rent == 18200)
        #expect(ls.allSatisfy { $0.zip != nil && $0.rent != nil && $0.m2 != nil })
        let f = try DetailReader.read(text("balder/listing.html"), rule: Fixture.source("balder").detail!)
        #expect(f.utilities == 1150) // water 450 + heating 700 for this listing, not the similar ones on the page
        #expect(f.availableFrom == "2026-11-01")
    }

    @Test func taurus() throws {
        let ls = try ListReader.listings(text("taurus/list.html"), source: Fixture.source("taurus"))
        #expect(ls.count == 59)
        let l = try #require(ls.first { $0.id == "28953" })
        #expect(l.url == "https://www.taurus.dk/boligudlejning/lejebolig/?id=28953")
        #expect(l.rent == 17137)
        #expect(l.rooms == 3)
        #expect(l.address == "Axel Strøbyes Vej")
        #expect(l.city == "Valby")
        #expect(l.title == "Hyggelig altan i roligt område")
        let f = try DetailReader.read(text("taurus/listing.html"), rule: Fixture.source("taurus").detail!)
        #expect(f.zip == "2500")
        #expect(f.m2 == 84)
        #expect(f.rent == 17137)
        #expect(f.utilities == 950)
        #expect(f.availableFrom == "2027-02-01")
        #expect((f.description ?? "").contains("I det dejlige stille område"))
        #expect(!(f.description ?? "").contains("Staff Member"))
    }

    @Test func aListingPageFillsInPostcodeAndSize() throws {
        // A list without postcodes is not rejected on area before the listing page is read.
        var s = Search(); s.zipCodes = ["2500"]
        let l = Listing(sourceId: "taurus", landlord: "Taurus", id: "1", url: "https://www.taurus.dk/x?id=1", city: "Valby", rent: 9000)
        #expect(Filters.check(l, search: s, final: false).isEmpty)
        var vejle = l; vejle.zip = "7100"
        #expect(!Filters.check(vejle, search: s, final: false).isEmpty)
    }
}

@Suite struct AutoReaderTests {
    func page(_ p: String) -> String { Fixture.text(p) }

    @Test func findsTheListingsOnPagesNobodyWroteRulesFor() throws {
        let balder = try String(contentsOf: NewLandlordTests.own.appendingPathComponent("balder/list.html"), encoding: .utf8)
        let b = try #require(try AutoReader.detect(balder, pageURL: URL(string: "https://www.balder.dk/lejeboliger")!))
        #expect(b.linkKey == "/lejeboliger/")
        #expect(b.listings.count == 46)
        #expect(b.withRent >= 40 && b.withSize >= 40 && b.withZip >= 40)

        let taurus = try String(contentsOf: NewLandlordTests.own.appendingPathComponent("taurus/list.html"), encoding: .utf8)
        let t = try #require(try AutoReader.detect(taurus, pageURL: URL(string: "https://www.taurus.dk/boligudlejning/ledige-lejemal/")!))
        #expect(t.linkKey == "/boligudlejning/lejebolig/?id=")
        #expect(t.listings.count == 59)
        #expect(t.withRent >= 50 && t.withRooms >= 50)
        #expect(t.listings.first { $0.id == "28953" }?.rent == 17137)

        let cap = try #require(try AutoReader.detect(page("capitalbolig/list.html"), pageURL: URL(string: "https://capitalbolig.dk/ledige-lejemaal/")!))
        #expect(cap.listings.count >= 13)
        #expect(cap.withSize >= 10)

        let city = try #require(try AutoReader.detect(page("cityapartment/list.html"), pageURL: URL(string: "https://cityapartment.dk/apartment-rentals-copenhagen/")!))
        #expect(city.listings.count == 7)
        #expect(city.withRent >= 6)
    }

    @Test func aPageWithoutListingsGivesNothing() throws {
        let html = "<html><body><a href='/kontakt'>Kontakt</a><a href='/om-os'>Om os</a><p>Ingen boliger</p></body></html>"
        #expect(try AutoReader.detect(html, pageURL: URL(string: "https://example.dk/")!) == nil)
    }

    @Test func userSitesAreChecked() async throws {
        let url = URL(string: "https://www.taurus.dk/boligudlejning/ledige-lejemal/")!
        let site = Source.userSite(id: "u-taurus", name: "Min side", url: url, linkKey: "/boligudlejning/lejebolig/?id=", strict: false)
        let cat = Fixture.catalogue.adding([site])
        let body = try String(contentsOf: NewLandlordTests.own.appendingPathComponent("taurus/list.html"), encoding: .utf8)
        var snap = StoreSnapshot()
        snap.search.followed = ["u-taurus"]
        let now = Date()
        let out = await Engine.check(catalogue: cat, snapshot: snap, trigger: .open, start: now, timeZone: .current,
                                     fetch: { _ in HTTPResult(status: 200, body: Data(body.utf8)) }, commute: nil, clock: { now })
        #expect(out.snapshot.records.count == 59)
        #expect(out.snapshot.sources["u-taurus"]?.outcome == .ok)
    }
}

/// Only available homes count, and a home that becomes available again is news (like the cloud agent).
@Suite struct AvailabilityTests {
    @Test func takenHomesAreNotAvailable() throws {
        let city = try ListReader.listings(Fixture.text("cityapartment/list.html"), source: Fixture.source("cityapartment"))
        #expect(city.count == 7)
        #expect(city.filter(\.open).count == 6) // one card says "Occupied"
        let kereby = try ListReader.listings(Fixture.text("kereby/bolig.html"), source: Fixture.source("kereby"))
        #expect(kereby.count == 17)
        #expect(kereby.filter(\.open).count == 5) // the rest are reserved or let
        // Kereby's taken homes have no page of their own, so the automatic reader only sees the available ones.
        let auto = try #require(try AutoReader.detect(Fixture.text("kereby/bolig.html"), pageURL: URL(string: "https://kereby.dk/bolig/")!))
        #expect(auto.listings.count == 5)
        // A card that says it is taken is not available.
        let html = """
        <div><a href="/bolig/vej-1"><p>Vej 1, 2200 København N</p><p>60 m² 2 vær. 12.000 kr.</p></a></div>
        <div><a href="/bolig/vej-2"><p>Vej 2, 2200 København N</p><p>Udlejet</p><p>70 m² 3 vær. 14.000 kr.</p></a></div>
        <div><a href="/bolig/vej-3"><p>Vej 3, 2100 København Ø</p><p>55 m² 2 vær. 11.000 kr.</p></a></div>
        """
        let d = try #require(try AutoReader.detect(html, pageURL: URL(string: "https://udlejer.dk/boliger/")!))
        #expect(d.listings.map(\.open) == [true, false, true])
    }

    @Test func aReservedHomeThatBecomesAvailableGivesOneNotification() async throws {
        let site = FakeSite()
        site.cards = [("1", 10000), ("2", 10000)]
        let now = ISO8601DateFormatter().date(from: "2026-12-01T11:00:00Z")!
        var snap = StoreSnapshot()
        snap.search.followed = ["t"]
        snap.search.notify.quietEnabled = false
        let tz = TimeZone(identifier: "Europe/Copenhagen")!
        var out = await Engine.check(catalogue: site.catalogue, snapshot: snap, trigger: .open, start: now, timeZone: tz,
                                     fetch: site.fetch, commute: nil, clock: { now })
        // Pretend listing 2 was reserved when it was first seen.
        snap = out.snapshot
        snap.records["t:2"]?.listing.open = false
        let later = now.addingTimeInterval(16 * 60)
        out = await Engine.check(catalogue: site.catalogue, snapshot: snap, trigger: .open, start: later, timeZone: tz,
                                 fetch: site.fetch, commute: nil, clock: { later })
        #expect(out.toPost == ["t:2"])
        #expect(out.snapshot.records["t:2"]?.firstSeenAt == later)
        #expect(out.snapshot.sources["t"]?.openCount == 2)
        // Seen again: no second notification.
        var posted = out.snapshot
        Delivery.markPosted(out.toPost, in: &posted)
        let again = await Engine.check(catalogue: site.catalogue, snapshot: posted, trigger: .open, start: later.addingTimeInterval(16 * 60),
                                       timeZone: tz, fetch: site.fetch, commute: nil, clock: { later.addingTimeInterval(16 * 60) })
        #expect(again.toPost.isEmpty)
    }

    @Test func oldStoresWithoutOpenCountStillLoad() throws {
        let old = #"{"id":"kereby","outcome":"ok","retryRequested":false,"lastNew":0,"listCount":17,"lastBytes":1,"lastMilliseconds":1}"#
        let st = try JSONDecoder().decode(SourceState.self, from: Data(old.utf8))
        #expect(st.listCount == 17 && st.openCount == nil)
    }
}
