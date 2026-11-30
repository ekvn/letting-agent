import Foundation
import LettingCore

/// Made-up listings for App Store screenshots only (launch argument `-demo-listings`, debug builds).
/// The landlord is "Udlejer A/B": no landlord names in marketing (D-19).
enum DemoData {
    static func snapshot(catalogue: Catalogue) -> StoreSnapshot {
        #if DEBUG
        var s = StoreSnapshot()
        s.onboarded = true
        s.search.followed = catalogue.sources.map(\.id)
        s.search.zipCodes = ["2200", "2100", "2000", "1800-1999"]
        s.search.maxTotalRent = 17000
        s.search.minM2 = 55
        s.search.wishes = [Wish("altan"), Wish("elevator", weight: .nice), Wish("stueetage", weight: .avoid)]
        s.search.commute = Commute(name: "Rådhuspladsen", latitude: 55.6761, longitude: 12.5683, mode: .cycling, maxMinutes: 25)
        s.search.notify.quietEnabled = false
        let now = Date()
        let rows: [(String, String, String, Double, Double, Double, Double, String, Int, Int, BoardStatus?)] = [
            ("1", "Fiktivvej 12, 3. th", "2200", 74, 3, 13950, 950, "Lys lejlighed med altan mod gården og elevator i opgangen.", 12, 9, nil),
            ("2", "Eksempelgade 4, 2. tv", "2100", 62, 2, 12400, 800, "Nyistandsat lejlighed med fransk altan og plankegulve.", 48, 14, nil),
            ("3", "Prøvealle 7, 4.", "2000", 88, 3, 15200, 1100, "Rummelig lejlighed med elevator og stor altan.", 130, 17, .applied),
            ("4", "Demovej 21, 1.", "1850", 58, 2, 11900, 700, "Hyggelig lejlighed tæt på metroen.", 300, 12, .viewing),
            ("5", "Testgade 3, st.", "2200", 66, 2, 12800, 900, "Lejlighed i stueetagen med adgang til gårdhave.", 900, 10, nil),
        ]
        for (i, row) in rows.enumerated() {
            let l = Listing(sourceId: catalogue.sources.first?.id ?? "demo", landlord: i % 2 == 0 ? "Udlejer A" : "Udlejer B", id: "demo-\(row.0)",
                            url: "https://example.invalid/\(row.0)", title: "\(Int(row.4)) vær. lejlighed", address: row.1, zip: row.2,
                            city: Areas.area(for: row.2)?.name, m2: row.3, rooms: row.4, rent: row.5, availableFrom: "2027-02-01")
            var r = ListingRecord(listing: l, now: now.addingTimeInterval(-Double(row.8) * 60))
            r.facts = DetailFacts(description: row.7, rent: row.5, utilities: row.6)
            r.detailState = .fetched
            r.notifyState = .posted
            r.commuteMinutes = row.9
            r.commuteKey = s.search.commute?.key
            r.boardStatus = row.10
            r.starred = i == 1
            s.records[r.key] = r
        }
        for src in catalogue.sources {
            var st = SourceState(id: src.id)
            st.outcome = .ok
            st.lastCompletedAt = now.addingTimeInterval(-11 * 60)
            st.lastAttemptAt = st.lastCompletedAt
            s.sources[src.id] = st
        }
        return Engine.reevaluateAll(s, catalogue: catalogue)
        #else
        return StoreSnapshot()
        #endif
    }
}
