import CoreLocation
import Foundation
import LettingCore

/// Danish postcode areas (Resources/dk-areas.json, a copy of worker/public/geo/dk-areas.json):
/// names for choosing areas, outlines for the map and a centre for approximate commute times.
nonisolated struct PostcodeArea: Identifiable, Hashable, Sendable {
    let range: String
    let name: String
    let low: Int
    let high: Int
    let polygons: [[CLLocationCoordinate2D]]
    let center: CLLocationCoordinate2D

    var id: String { range }
    var label: String { "\(range.replacingOccurrences(of: "-", with: "–")) \(name)" }

    func contains(_ zip: Int) -> Bool { zip >= low && zip <= high }

    static func == (a: PostcodeArea, b: PostcodeArea) -> Bool { a.range == b.range }
    func hash(into h: inout Hasher) { h.combine(range) }

    /// Ray casting on the outer rings.
    func contains(_ p: CLLocationCoordinate2D) -> Bool {
        polygons.contains { ring in
            var inside = false
            var j = ring.count - 1
            for i in 0..<ring.count {
                let a = ring[i], b = ring[j]
                if (a.latitude > p.latitude) != (b.latitude > p.latitude),
                   p.longitude < (b.longitude - a.longitude) * (p.latitude - a.latitude) / (b.latitude - a.latitude) + a.longitude {
                    inside.toggle()
                }
                j = i
            }
            return inside
        }
    }
}

/// A municipality's outline, for choosing areas on the map.
nonisolated struct Municipality: Identifiable, Hashable, Sendable {
    let name: String
    let polygons: [[CLLocationCoordinate2D]]
    let center: CLLocationCoordinate2D
    var id: String { name }
    static func == (a: Municipality, b: Municipality) -> Bool { a.name == b.name }
    func hash(into h: inout Hasher) { h.combine(name) }

    func contains(_ p: CLLocationCoordinate2D) -> Bool {
        polygons.contains { ring in Geo.contains(ring.map { GeoPoint(lat: $0.latitude, lon: $0.longitude) }, GeoPoint(lat: p.latitude, lon: p.longitude)) }
    }

    /// The postcode areas whose centre lies in this municipality.
    var postcodes: [PostcodeArea] { Areas.all.filter { contains($0.center) } }
}

nonisolated enum Areas {
    nonisolated static let all: [PostcodeArea] = load()
    nonisolated static let municipalities: [Municipality] = loadMunicipalities()

    nonisolated private static func rings(_ raw: Any) -> [[CLLocationCoordinate2D]] {
        (raw as? [[[[Double]]]] ?? []).compactMap { poly -> [CLLocationCoordinate2D]? in
            guard let ring = poly.first else { return nil }
            return ring.compactMap { $0.count >= 2 ? CLLocationCoordinate2D(latitude: $0[1], longitude: $0[0]) : nil }
        }
    }

    nonisolated private static func centre(_ polys: [[CLLocationCoordinate2D]]) -> CLLocationCoordinate2D? {
        // The centre of the largest ring, so islands do not pull it out to sea.
        guard let ring = polys.max(by: { $0.count < $1.count }), !ring.isEmpty else { return nil }
        return CLLocationCoordinate2D(latitude: ring.map(\.latitude).reduce(0, +) / Double(ring.count),
                                      longitude: ring.map(\.longitude).reduce(0, +) / Double(ring.count))
    }

    nonisolated private static func loadMunicipalities() -> [Municipality] {
        guard let url = Bundle.main.url(forResource: "dk-areas", withExtension: "json"),
              let data = try? Data(contentsOf: url),
              let root = try? JSONSerialization.jsonObject(with: data) as? [String: Any],
              let rows = root["municipalities"] as? [[Any]] else { return [] }
        return rows.compactMap { row in
            guard row.count >= 2, let name = row[0] as? String else { return nil }
            let polys = rings(row[1])
            guard let c = centre(polys) else { return nil }
            return Municipality(name: name, polygons: polys, center: c)
        }.sorted { $0.name < $1.name }
    }

    /// Whether a postcode area is in the user's chosen postcodes.
    nonisolated static func isChosen(_ a: PostcodeArea, _ zipCodes: [String]) -> Bool {
        zipCodes.contains(a.range) || Filters.zipMatches(String(a.low), zipCodes)
    }

    /// Names the assistant understands: postcode names, municipalities and Copenhagen neighbourhoods.
    nonisolated static let placeIndex: [String: [String]] = {
        var out: [String: [String]] = [:]
        for a in all { out[a.name.lowercased(), default: []].append(a.range) }
        for m in municipalities { out[m.name.lowercased(), default: []] += m.postcodes.map(\.range) }
        let aliases: [String: [String]] = [
            "nørrebro": ["2200"], "østerbro": ["2100"], "vesterbro": ["1500-1799"], "amager": ["2300"], "valby": ["2500"],
            "nordvest": ["2400"], "sydhavn": ["2450"], "christianshavn": ["1400-1499"], "indre by": ["1000-1499"], "nordhavn": ["2150"],
        ]
        for (k, v) in aliases { out[k] = v }
        return out
    }()

    nonisolated private static func load() -> [PostcodeArea] {
        guard let url = Bundle.main.url(forResource: "dk-areas", withExtension: "json"),
              let data = try? Data(contentsOf: url),
              let root = try? JSONSerialization.jsonObject(with: data) as? [String: Any],
              let rows = root["postcodes"] as? [[Any]] else { return [] }
        return rows.compactMap { row in
            guard row.count >= 3, let range = row[0] as? String, let name = row[1] as? String else { return nil }
            let parts = range.split(separator: "-").compactMap { Int($0) }
            guard let low = parts.first else { return nil }
            let high = parts.count > 1 ? parts[1] : low
            // MultiPolygon: [polygon [ring [[lon, lat]]]]; outer rings only.
            let polys = rings(row[2])
            guard let center = centre(polys) else { return nil }
            return PostcodeArea(range: range, name: name, low: low, high: high, polygons: polys, center: center)
        }
    }

    nonisolated static func area(for zip: String?) -> PostcodeArea? {
        guard let z = zip.flatMap({ Int($0.filter(\.isNumber)) }) else { return nil }
        return all.first { $0.contains(z) }
    }

    /// A stable spot near the postcode centre, so listings in one postcode do not sit on top of each other.
    nonisolated static func approximateSpot(zip: String?, key: String) -> CLLocationCoordinate2D? {
        guard let c = area(for: zip)?.center else { return nil }
        var h: UInt64 = 1469598103934665603
        for b in key.utf8 { h = (h ^ UInt64(b)) &* 1099511628211 }
        let dx = Double(h & 0xFFFF) / 65535 - 0.5, dy = Double((h >> 16) & 0xFFFF) / 65535 - 0.5
        return CLLocationCoordinate2D(latitude: c.latitude + dy * 0.008, longitude: c.longitude + dx * 0.014)
    }
}
