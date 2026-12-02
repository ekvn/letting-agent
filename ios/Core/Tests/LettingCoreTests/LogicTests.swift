import Foundation
import Testing
@testable import LettingCore

/// Ported from tests/test_filters.py, worker/test/price.test.ts and worker/test/notifyRules.test.ts.
@Suite struct FilterTests {
    let kereby = Listing(sourceId: "kereby", landlord: "Kereby", id: "28738", url: "https://kereby.dk/bolig/x/", title: "5 vær. på Nørrebro",
                         address: "Heimdalsgade 10B, st.", zip: "2200", city: "København N", m2: 95, rooms: 5, rent: 25333)
    let cej = Listing(sourceId: "cej", landlord: "CEJ", id: "d79", url: "https://udlejning.cej.dk/boliger/d79", address: "Rantzausgade 60C, 3., th",
                      zip: "2200", city: "København N", m2: 87, rooms: 2, rent: 16900)
    var search: Search {
        var s = Search()
        s.zipCodes = ["1000-1499", "2200"]
        s.areas = ["Frederiksberg"]
        s.minM2 = 60
        s.minRooms = 2
        s.maxRent = 30000
        return s
    }

    @Test func passesAndAreas() {
        #expect(Filters.check(kereby, search: search, final: true).isEmpty)
        var l = kereby; l.zip = "1307"; l.city = "København K"
        #expect(Filters.check(l, search: search, final: true).isEmpty)
        l.zip = "1500"; l.city = "København V"
        #expect(Filters.check(l, search: search, final: true) == ["område (1500 København V) er ikke på listen"])
        l.zip = "2000"; l.city = "Frederiksberg"
        #expect(Filters.check(l, search: search, final: true).isEmpty)
        var any = search; any.zipCodes = []; any.areas = []
        l.zip = "8000"; l.city = "Aarhus C"
        #expect(Filters.check(l, search: any, final: true).isEmpty)
    }

    @Test func bounds() {
        var s = search; s.minRooms = 3
        #expect(Filters.check(cej, search: s, final: true) == ["værelser 2 er under 3"])
        s.minRooms = 2; s.maxRent = 15000
        #expect(Filters.check(cej, search: s, final: true) == ["husleje 16900 er over 15000"])
        var noM2 = kereby; noM2.m2 = nil
        #expect(Filters.check(noM2, search: search, final: true) == ["m² mangler i annoncen"])
        var closed = kereby; closed.open = false
        #expect(Filters.check(closed, search: search, final: true) == ["annoncen er ikke åben for henvendelser"])
    }

    @Test func missingValueIsDeferredBeforeTheListingPage() {
        var l = kereby; l.rent = nil
        #expect(Filters.check(l, search: search, final: false).isEmpty)
        #expect(Filters.check(l, search: search, final: true) == ["husleje mangler i annoncen"])
    }

    @Test func totalRent() {
        var s = Search(); s.maxTotalRent = 16000
        #expect(Filters.check(cej, search: s, final: false) == ["husleje 16900 er over 16000 (inkl. aconto)"])
        var l = cej; l.rent = 14000
        #expect(Filters.check(l, facts: DetailFacts(utilities: 1500), search: s, final: true).isEmpty)
        l.rent = 15000
        #expect(Filters.check(l, facts: DetailFacts(utilities: 1500), search: s, final: true) == ["samlet husleje 16500 (inkl. aconto) er over 16000"])
        #expect(Filters.check(l, facts: DetailFacts(utilities: 0), search: s, final: true).isEmpty)
        #expect(Filters.check(l, facts: DetailFacts(), search: s, final: true) == ["aconto mangler, så den samlede husleje kan ikke tjekkes"])
        #expect(Filters.check(l, facts: DetailFacts(utilitiesDirect: true), search: s, final: true)
            == ["varme og vand betales direkte til forsyningen, så den samlede husleje kendes ikke"])
    }

    @Test func wholeWordsAndZips() {
        var s = Search(); s.areas = ["København N"]
        var l = kereby
        #expect(Filters.check(l, search: s, final: true).isEmpty)
        l.zip = "2400"; l.city = "København NV"
        #expect(!Filters.check(l, search: s, final: true).isEmpty)
        #expect(Filters.zipMatches("1850", ["1800-2000"]))
        #expect(!Filters.zipMatches("2100", ["1800-2000"]))
        #expect(Filters.zipMatches("412 64", ["41000-41999"]))
        #expect(!Filters.zipMatches(nil, ["1800-2000"]))
    }
}

@Suite struct PriceTests {
    func rows(_ zip: String, _ ppm: Double...) -> [(zip: String, ppm: Double)] { ppm.map { (zip, $0) } }
    var ref: PriceCheck.Reference {
        PriceCheck.reference(rows("2100", 180, 190, 200, 210, 220) + rows("2150", 150, 160) + rows("2200", 170, 180, 190) + rows("2300", 999))
    }

    @Test func comparesWithTheMedian() {
        #expect(ref.zip["2100"] == PriceCheck.Stat(median: 200, count: 5))
        let r = PriceCheck.check(ref, zip: "2100", m2: 100, rent: 17600)
        #expect(r == PriceCheck.Result(ppm: 176, typical: 200, count: 5, pct: -12, level: .under, place: "2100"))
        #expect(PriceCheck.check(ref, zip: "2100", m2: 100, rent: 20600)?.level == .typical)
        #expect(PriceCheck.check(ref, zip: "2100", m2: 100, rent: 23000)?.level == .over)
    }

    @Test func neighboursAndTooFew() {
        let r = PriceCheck.check(ref, zip: "2150", m2: 100, rent: 19000)
        #expect(r?.place == "21xx" && r?.typical == 190 && r?.count == 7 && r?.level == .typical)
        #expect(PriceCheck.check(ref, zip: "2200", m2: 100, rent: 15000) == nil)
        #expect(ref.zip["2300"] == nil)
        #expect(PriceCheck.check(ref, zip: "2100", m2: nil, rent: 17000) == nil)
        #expect(PriceCheck.check(ref, zip: "2100", m2: 2, rent: 17000) == nil)
        #expect(PriceCheck.words(nil) == "For få boliger til et prischeck")
        #expect(PriceCheck.words(PriceCheck.check(ref, zip: "2100", m2: 100, rent: 17600)).contains("sammenlignet med 5 boliger i 2100"))
    }
}

@Suite struct QuietAndTextTests {
    let cph = TimeZone(identifier: "Europe/Copenhagen")!
    func at(_ iso: String) -> Date { ISO8601DateFormatter().date(from: iso)! }

    @Test func quietHours() {
        var p = NotifyPrefs(); p.quietStart = "22:00"; p.quietEnd = "07:00"
        #expect(Quiet.isQuiet(p, at: at("2026-11-23T21:30:00Z"), timeZone: cph))
        #expect(Quiet.isQuiet(p, at: at("2026-11-23T05:59:00Z"), timeZone: cph))
        #expect(!Quiet.isQuiet(p, at: at("2026-11-23T06:00:00Z"), timeZone: cph))
        #expect(!Quiet.isQuiet(p, at: at("2026-11-23T12:00:00Z"), timeZone: cph))
        p.quietEnabled = false
        #expect(!Quiet.isQuiet(p, at: at("2026-11-23T23:00:00Z"), timeZone: cph))
        p.quietEnabled = true; p.quietStart = "08:00"; p.quietEnd = "08:00"
        #expect(!Quiet.isQuiet(p, at: Date(), timeZone: cph))
        var q = NotifyPrefs(); q.quietEnd = "07:00"
        #expect(Quiet.end(q, after: at("2026-11-23T22:30:00Z"), timeZone: cph) == at("2026-11-24T06:00:00Z"))
        #expect(Quiet.end(q, after: at("2026-11-23T05:00:00Z"), timeZone: cph) == at("2026-11-23T06:00:00Z"))
    }

    func record(_ id: String, score: Int, at date: Date) -> ListingRecord {
        var r = ListingRecord(listing: Listing(sourceId: "s", landlord: "S", id: id, url: "https://x.dk/\(id)", address: "Vej \(id)", zip: "2200",
                                               city: "København N", m2: 60, rent: 12000), now: date)
        r.ruleScore = Score(value: score, reason: "", method: .words)
        r.commuteMinutes = 18
        return r
    }

    @Test func notificationTexts() {
        var r = record("1", score: 72, at: at("2026-11-23T13:02:00Z"))
        r.mayHaveAppearedSince = at("2026-11-23T04:50:00Z")
        let n = NotificationText.newListing(r, score: r.ruleScore, timeZone: cph)
        #expect(n.title == "Ny bolig i 2200 København N")
        #expect(n.body.contains("Vej 1 · 12.000 kr. · 60 m² · 18 min · score 72"))
        #expect(n.body.contains("Fundet kl. 14:02 – kan have ligget der siden kl. 05:50"))

        let held = (1...5).map { record("\($0)", score: $0 * 10, at: at("2026-11-23T2\($0):00:00Z".replacingOccurrences(of: "T25", with: "T23"))) }
        let s = NotificationText.quietSummary(held, wishesHash: "", timeZone: cph)!
        #expect(s.title == "5 nye boliger i de stille timer")
        let lines = s.body.split(separator: "\n")
        #expect(lines[0].hasPrefix("Vej 5"))
        #expect(lines.contains("og 2 mere"))
        #expect(lines.last?.hasPrefix("fundet ") == true)
        #expect(NotificationText.summaryIdentifier(at("2026-11-24T06:00:00Z"), timeZone: cph) == "quiet-summary:2026-11-24")
    }
}

@Suite struct ScoreTests {
    @Test func notMentionedIsNeverACross() {
        let wishes = [Wish("altan"), Wish("elevator", weight: .nice), Wish("stueetage", weight: .avoid)]
        let s = WordScore.score(text: "Lys lejlighed med fransk altan på 3. sal", wishes: wishes, price: nil)
        #expect(s.wishes.map(\.met) == [.yes, .unknown, .unknown])
        #expect(s.method == .words)
        #expect(s.value > 50)
        let t = WordScore.score(text: "Lejlighed i stueetagen, stuen th", wishes: wishes, price: nil)
        #expect(t.wishes[2].met == .no)
        #expect(t.value < 50)
        #expect(!t.wishes.contains { $0.met == .no && $0.wish != "stueetage" })
    }

    @Test func invalidAIAnswerIsRejected() {
        let wishes = [Wish("altan")]
        #expect(AIScore.validate(AIAnswer(score: 140, reason: "x", redFlags: [], wishes: []), wishes: wishes) == nil)
        #expect(AIScore.validate(AIAnswer(score: 70, reason: "  ", redFlags: [], wishes: []), wishes: wishes) == nil)
        let ok = AIScore.validate(AIAnswer(score: 70, reason: "Har altan.", redFlags: [""], wishes: [
            WishResult(wish: "Altan", met: .yes, note: "nævner altan"), WishResult(wish: "opfundet", met: .no, note: ""),
        ]), wishes: wishes)
        #expect(ok?.wishes.count == 1 && ok?.wishes[0].met == .yes && ok?.flags.isEmpty == true && ok?.method == .ai)
    }
}

@Suite struct CatalogueTests {
    let bundled = try! Data(contentsOf: Fixture.catalogueURL)

    func edited(_ change: (inout [String: Any]) -> Void) -> Data {
        var root = try! JSONSerialization.jsonObject(with: bundled) as! [String: Any]
        change(&root)
        return try! JSONSerialization.data(withJSONObject: root)
    }

    @Test func theCatalogueIsValid() throws {
        let c = try Catalogue.parse(bundled)
        #expect(c.sources.map(\.id) == ["balder", "capitalbolig", "cej", "cityapartment", "heimstaden", "kereby", "taurus"])
        #expect(c.sources.allSatisfy { $0.detail != nil })
        #expect(c.source("heimstaden")?.intervalMinutes == 30)
    }

    @Test func acceptsOnlyNewerValidFiles() throws {
        let current = try Catalogue.parse(bundled)
        let newer = edited { $0["revision"] = 20 }
        #expect(Catalogue.accept(newer, over: current)?.revision == 20)
        #expect(Catalogue.accept(bundled, over: current) == nil) // same revision
        #expect(Catalogue.accept(Data("{not json".utf8), over: current) == nil)
        #expect(Catalogue.accept(edited { $0["revision"] = 9; $0["schema"] = 2 }, over: current) == nil)
        let badRegex = edited { root in
            root["revision"] = 10
            var sources = root["sources"] as! [[String: Any]]
            var list = sources[0]["list"] as! [String: Any]
            list["skip_when"] = ["id": "(unclosed"]
            sources[0]["list"] = list
            root["sources"] = sources
        }
        #expect(Catalogue.accept(badRegex, over: current) == nil)
        let otherHost = edited { root in
            root["revision"] = 11
            var sources = root["sources"] as! [[String: Any]]
            var list = sources[0]["list"] as! [String: Any]
            list["url"] = "https://evil.example/list"
            sources[0]["list"] = list
            root["sources"] = sources
        }
        #expect(Catalogue.accept(otherHost, over: current) == nil)
        let unknownField = edited { $0["revision"] = 12; $0["future"] = true }
        #expect(Catalogue.accept(unknownField, over: current)?.revision == 12)
    }

    @Test func choiceFallsBack() {
        let newer = edited { $0["revision"] = 20 }
        #expect(CatalogueChoice.choose(bundled: bundled, lastWorking: nil, fetched: nil).catalogue.revision == 3)
        let fetched = CatalogueChoice.choose(bundled: bundled, lastWorking: nil, fetched: newer)
        #expect(fetched.catalogue.revision == 20 && fetched.saveAsLastWorking == newer)
        let broken = CatalogueChoice.choose(bundled: bundled, lastWorking: newer, fetched: Data("x".utf8))
        #expect(broken.catalogue.revision == 20 && broken.saveAsLastWorking == nil)
        let older = CatalogueChoice.choose(bundled: bundled, lastWorking: newer, fetched: bundled)
        #expect(older.catalogue.revision == 20)
    }

    @Test func backoff() {
        let now = Date(timeIntervalSince1970: 1_800_000_000)
        #expect(Backoff.pause(for: HTTPResult(status: 429, body: Data()), now: now) == 900)
        #expect(Backoff.pause(for: HTTPResult(status: 429, headers: ["retry-after": "5"], body: Data()), now: now) == 60)
        #expect(Backoff.pause(for: HTTPResult(status: 503, headers: ["Retry-After": "999999"], body: Data()), now: now) == 21600.0)
        #expect(Backoff.pause(for: HTTPResult(status: 503, body: Data()), now: now) == nil)
        #expect(Backoff.pause(for: HTTPResult(status: 200, body: Data()), now: now) == nil)
        #expect(Identity.userAgent(version: "1.0") == "LettingAgent-iOS/1.0 (+https://github.com/ekvn/letting-agent)")
    }
}
