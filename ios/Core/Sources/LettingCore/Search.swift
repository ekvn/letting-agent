import Foundation

/// The user's search: hard requirements, soft wishes, commute and notification preferences.
public struct Search: Codable, Hashable, Sendable {
    public var zipCodes: [String] = []
    /// Whole words in city + address, e.g. "Frederiksberg".
    public var areas: [String] = []
    public var minM2: Double?
    public var maxM2: Double?
    public var minRooms: Double?
    public var maxRooms: Double?
    public var maxRent: Double?
    /// Rent including aconto (utilities).
    public var maxTotalRent: Double?
    public var wishes: [Wish] = []
    public var commute: Commute?
    public var followed: [String] = []
    public var notify = NotifyPrefs()
    /// Shapes drawn on the map. Shown on the map; the filter uses the postcodes inside them (`zipCodes`).
    public var drawnAreas: [[GeoPoint]]?
    /// Municipalities chosen on the map, for showing their outline. Their postcodes are in `zipCodes`.
    public var municipalities: [String]?

    public init() {}

    /// Changes when the wishes change, so an AI score is only recomputed then (D-13).
    public var wishesHash: String {
        let text = wishes.map { "\($0.weight.rawValue):\($0.text.trimmingCharacters(in: .whitespaces).lowercased())" }.joined(separator: "|")
        var h: UInt64 = 1469598103934665603
        for b in text.utf8 { h = (h ^ UInt64(b)) &* 1099511628211 }
        return String(h, radix: 16)
    }
}

public struct GeoPoint: Codable, Hashable, Sendable {
    public var lat: Double
    public var lon: Double
    public init(lat: Double, lon: Double) { self.lat = lat; self.lon = lon }
}

/// Point in polygon (ray casting), for drawn areas and municipalities.
public enum Geo {
    public static func contains(_ ring: [GeoPoint], _ p: GeoPoint) -> Bool {
        guard ring.count >= 3 else { return false }
        var inside = false
        var j = ring.count - 1
        for i in 0..<ring.count {
            let a = ring[i], b = ring[j]
            if (a.lat > p.lat) != (b.lat > p.lat), p.lon < (b.lon - a.lon) * (p.lat - a.lat) / (b.lat - a.lat) + a.lon { inside.toggle() }
            j = i
        }
        return inside
    }

    /// A hand-drawn line thinned to at most `max` points, so it stays light to store and draw.
    public static func simplify(_ points: [GeoPoint], max: Int = 80) -> [GeoPoint] {
        guard points.count > max else { return points }
        let step = Double(points.count) / Double(max)
        return (0..<max).map { points[Int(Double($0) * step)] }
    }
}

public struct Wish: Codable, Hashable, Sendable, Identifiable {
    public enum Weight: String, Codable, CaseIterable, Sendable { case must, important, nice, avoid }
    public var id = UUID()
    public var text: String
    public var weight: Weight

    public init(_ text: String, weight: Weight = .important) {
        self.text = text
        self.weight = weight
    }
}

public enum TransportMode: String, Codable, CaseIterable, Sendable { case transit, cycling, walking, driving }

public struct Commute: Codable, Hashable, Sendable {
    public var name: String
    public var latitude: Double
    public var longitude: Double
    public var mode: TransportMode
    /// No notification when the commute is longer than this. Nil: show the time, do not filter.
    public var maxMinutes: Int?

    public init(name: String, latitude: Double, longitude: Double, mode: TransportMode, maxMinutes: Int? = nil) {
        self.name = name; self.latitude = latitude; self.longitude = longitude; self.mode = mode; self.maxMinutes = maxMinutes
    }

    /// Place + transport form: a listing keeps its commute time until this changes (spec Coordinations).
    public var key: String { String(format: "%.5f,%.5f,%@", latitude, longitude, mode.rawValue) }
}

public struct NotifyPrefs: Codable, Hashable, Sendable {
    /// Only listings with at least this score give a notification (0 = every listing that passes the requirements).
    public var minScore: Int = 0
    public var quietEnabled = true
    public var quietStart = "22:00"
    public var quietEnd = "07:00"
    public init() {}
}

/// Hard filters (agent/filters.py). No AI involved.
public enum Filters {
    public static func zipMatches(_ zip: String?, _ patterns: [String]) -> Bool {
        let code = (zip ?? "").filter { !$0.isWhitespace }
        guard !code.isEmpty, code.allSatisfy(\.isASCII), let z = Int(code) else { return false }
        return patterns.contains { p in
            let parts = p.trimmingCharacters(in: .whitespaces).split(separator: "-", maxSplits: 1).map { Int($0.trimmingCharacters(in: .whitespaces)) }
            if parts.count == 2, let lo = parts[0], let hi = parts[1] { return lo <= z && z <= hi }
            if parts.count == 1, let one = parts[0] { return one == z }
            return false
        }
    }

    public static func areaMatches(city: String?, address: String?, _ areas: [String]) -> Bool {
        let haystack = "\(city ?? "") \(address ?? "")"
        return areas.contains { Text.containsWord(haystack, $0) }
    }

    /// The reasons a listing fails the hard filters (empty = pass). With `final` false (before the listing
    /// page is read, or when it could not be read twice), a missing value is not a failure (D-9).
    public static func check(_ l: Listing, facts: DetailFacts? = nil, search s: Search, final: Bool) -> [String] {
        var reasons: [String] = []
        if !l.open { reasons.append("annoncen er ikke åben for henvendelser") }
        // Without a postcode yet (it may be on the listing's own page), the area waits for the page.
        if !(s.zipCodes.isEmpty && s.areas.isEmpty), final || l.zip != nil,
           !(zipMatches(l.zip, s.zipCodes) || areaMatches(city: l.city, address: l.address, s.areas)) {
            let where_ = [l.zip, l.city].compactMap { $0 }.joined(separator: " ")
            reasons.append("område (\(where_.isEmpty ? "ukendt" : where_)) er ikke på listen")
        }
        let rent = facts?.rent ?? l.rent
        let bounds: [(Double?, Double?, Double?, String)] = [
            (l.m2, s.minM2, s.maxM2, "m²"), (l.rooms, s.minRooms, s.maxRooms, "værelser"), (rent, nil, s.maxRent, "husleje"),
        ]
        for (value, lo, hi, label) in bounds where lo != nil || hi != nil {
            guard let value else {
                if final { reasons.append("\(label) mangler i annoncen") }
                continue
            }
            if let lo, value < lo { reasons.append("\(label) \(fmt(value)) er under \(fmt(lo))") }
            if let hi, value > hi { reasons.append("\(label) \(fmt(value)) er over \(fmt(hi))") }
        }
        if let maxTotal = s.maxTotalRent {
            if let rent, rent > maxTotal {
                reasons.append("husleje \(fmt(rent)) er over \(fmt(maxTotal)) (inkl. aconto)")
            } else if final {
                reasons += checkTotal(rent: rent, facts: facts, maxTotal: maxTotal)
            }
        }
        return reasons
    }

    /// Rent + aconto against the total limit, after the listing page is read.
    static func checkTotal(rent: Double?, facts: DetailFacts?, maxTotal: Double) -> [String] {
        guard let rent, let utilities = facts?.utilities else {
            if facts?.utilitiesDirect == true { return ["varme og vand betales direkte til forsyningen, så den samlede husleje kendes ikke"] }
            return ["aconto mangler, så den samlede husleje kan ikke tjekkes"]
        }
        let total = rent + utilities
        return total > maxTotal ? ["samlet husleje \(fmt(total)) (inkl. aconto) er over \(fmt(maxTotal))"] : []
    }

    static func fmt(_ v: Double) -> String { v == v.rounded() ? String(Int(v)) : String(v) }
}
