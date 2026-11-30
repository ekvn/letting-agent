import Foundation

/// Numbers for the Indsigt screen, from the listings this phone has seen. Display only.
public enum Insights {
    public struct Day: Hashable, Sendable {
        public let date: Date
        public let all: Int
        public let matching: Int
    }

    /// New listings per day over the last `days` days (seeded ones left out: they were not new).
    public static func newPerDay(_ records: [ListingRecord], days: Int = 14, now: Date, calendar: Calendar = .current) -> [Day] {
        let today = calendar.startOfDay(for: now)
        return (0..<days).reversed().compactMap { back -> Day? in
            guard let start = calendar.date(byAdding: .day, value: -back, to: today),
                  let end = calendar.date(byAdding: .day, value: 1, to: start) else { return nil }
            let found = records.filter { $0.notifyState != .seeded && $0.firstSeenAt >= start && $0.firstSeenAt < end }
            return Day(date: start, all: found.count, matching: found.filter(\.matches).count)
        }
    }

    public struct AreaPrice: Hashable, Sendable {
        public let zip: String
        public let median: Int
        public let count: Int
    }

    /// Median rent per m² per postcode, the postcodes with most listings first.
    public static func pricePerArea(_ records: [ListingRecord], minCount: Int = 3, limit: Int = 8) -> [AreaPrice] {
        var by: [String: [Double]] = [:]
        for r in records {
            guard let zip = r.listing.zip, let m2 = r.listing.m2, m2 > 0, let rent = r.rent else { continue }
            let ppm = rent / m2
            guard (50...600).contains(ppm) else { continue }
            by[zip, default: []].append(ppm)
        }
        return by.filter { $0.value.count >= minCount }
            .map { AreaPrice(zip: $0.key, median: Int(PriceCheck.median($0.value).rounded()), count: $0.value.count) }
            .sorted { $0.count != $1.count ? $0.count > $1.count : $0.zip < $1.zip }
            .prefix(limit).sorted { $0.median < $1.median }
    }

    public struct Bucket: Hashable, Sendable {
        public let from: Int
        public let count: Int
    }

    /// How many listings at each rent level (total rent when known), in steps of `step` kr.
    public static func rentBuckets(_ records: [ListingRecord], step: Int = 2000) -> [Bucket] {
        var counts: [Int: Int] = [:]
        for r in records {
            guard let rent = r.totalRent ?? r.rent, rent > 0, rent < 60000 else { continue }
            counts[Int(rent) / step * step, default: 0] += 1
        }
        guard let lo = counts.keys.min(), let hi = counts.keys.max() else { return [] }
        return stride(from: lo, through: hi, by: step).map { Bucket(from: $0, count: counts[$0] ?? 0) }
    }

    /// Applications per stage of the board.
    public static func funnel(_ records: [ListingRecord]) -> [(BoardStatus, Int)] {
        BoardStatus.allCases.map { s in (s, records.filter { $0.boardStatus == s }.count) }
    }

    /// Short findings in words, strongest first (shown in the AI card on Indsigt).
    public static func findings(_ records: [ListingRecord], search: Search, now: Date, calendar: Calendar = .current,
                                names: [String: String] = [:]) -> [String] {
        func place(_ zip: String) -> String { names[zip].map { "\(zip) \($0)" } ?? zip }
        var out: [String] = []
        let week = 7 * 86400.0
        let fresh = records.filter { $0.notifyState != .seeded }
        let thisWeek = fresh.filter { now.timeIntervalSince($0.firstSeenAt) < week }
        let lastWeek = fresh.filter { let a = now.timeIntervalSince($0.firstSeenAt); return a >= week && a < 2 * week }
        if !thisWeek.isEmpty {
            let matching = thisWeek.filter(\.matches).count
            var line = "\(thisWeek.count) nye boliger de sidste 7 dage, \(matching) passer til din søgning."
            if lastWeek.count > 0 {
                let diff = Int((Double(thisWeek.count) / Double(lastWeek.count) - 1) * 100)
                if diff >= 15 { line += " Det er \(diff) % flere end ugen før." }
                if diff <= -15 { line += " Det er \(-diff) % færre end ugen før." }
            }
            out.append(line)
        }
        let areas = pricePerArea(records, minCount: 4, limit: 12)
        if let cheap = areas.first, let dear = areas.last, areas.count >= 2, dear.median > cheap.median {
            out.append("Billigst pr. m² er \(place(cheap.zip)) med \(cheap.median) kr./m². Dyrest er \(place(dear.zip)) med \(dear.median) kr./m².")
        }
        if let budget = search.maxTotalRent ?? search.maxRent {
            let priced = records.compactMap { $0.totalRent ?? $0.rent }
            if priced.count >= 5 {
                let within = priced.filter { $0 <= budget }.count
                let pct = Int((Double(within) / Double(priced.count) * 100).rounded())
                out.append("\(pct) % af de boliger, appen har set, ligger inden for dit budget på \(NotificationText.kr(budget))")
            }
        }
        let applied = records.filter { $0.boardStatus != nil }
        if applied.count >= 3 {
            let viewings = applied.filter { $0.boardStatus == .viewing || $0.boardStatus == .offer }.count
            out.append("Du har søgt \(applied.count) boliger og fået \(viewings) fremvisninger eller tilbud.")
        }
        return out
    }
}
