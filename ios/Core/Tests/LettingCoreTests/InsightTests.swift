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
