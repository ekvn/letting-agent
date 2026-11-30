import Foundation

/// Reads a question like "2 vær. med altan under 14.000 på Nørrebro" into limits and words. The
/// assistant uses it to pick listings on every phone, and to offer the limits as a search. The phone's
/// AI, where it exists, writes the answer around the picks; it never decides alone what is shown.
public struct AskQuery: Hashable, Sendable {
    public var maxRent: Double?
    public var minRooms: Double?
    public var minM2: Double?
    public var zips: [String] = []
    /// Wish words found in the question ("altan", "elevator").
    public var words: [String] = []
    /// Sort the answer by price per m² or rent instead of fit.
    public var cheapest = false
    public var newest = false

    public init() {}

    public var isEmpty: Bool { maxRent == nil && minRooms == nil && minM2 == nil && zips.isEmpty && words.isEmpty && !cheapest && !newest }

    /// The limits as words, for the "Brug som søgning" card.
    public var summary: [String] {
        var s: [String] = []
        if let r = minRooms { s.append("mindst \(Filters.fmt(r)) vær.") }
        if let m = minM2 { s.append("mindst \(Filters.fmt(m)) m²") }
        if let r = maxRent { s.append("højst \(NotificationText.kr(r))") }
        if !zips.isEmpty { s.append(zips.joined(separator: ", ")) }
        s += words
        return s
    }
}

public enum Ask {
    static let numberWords = ["et": 1, "en": 1, "to": 2, "tre": 3, "fire": 4, "fem": 5]
    static let knownWords = ["altan", "terrasse", "elevator", "have", "opvaskemaskine", "vaskemaskine", "husdyr", "hund", "kat",
                             "parkering", "herskabelig", "møbleret", "nyistandsat", "badekar", "cykelkælder", "loft", "lys", "stille"]

    /// `places`: lower-cased area names to postcodes ("nørrebro" -> ["2200"]).
    public static func parse(_ text: String, places: [String: [String]] = [:]) -> AskQuery {
        var q = AskQuery()
        let t = text.lowercased(with: Locale(identifier: "da_DK"))
            .replacingOccurrences(of: "²", with: "2")
        func number(_ s: String) -> Double? {
            var v = s.replacingOccurrences(of: ".", with: "").replacingOccurrences(of: " ", with: "")
            var k = 1.0
            if v.hasSuffix("k") { v.removeLast(); k = 1000 }
            return Double(v.replacingOccurrences(of: ",", with: ".")).map { $0 * k }
        }
        func first(_ pattern: String) -> String? {
            guard let re = try? NSRegularExpression(pattern: pattern) else { return nil }
            return Text.firstMatch(re, in: t)
        }
        if let v = first("(?:under|højst|max|maks|op til|mindre end)\\s*(\\d{1,3}(?:[. ]\\d{3})+|\\d+k?\\b)"), let n = number(v) { q.maxRent = n < 1000 ? n * 1000 : n }
        else if let v = first("(\\d{1,2}[. ]?\\d{3}|\\d{1,2}k)\\s*(?:kr|,-)"), let n = number(v) { q.maxRent = n }
        if let v = first("(\\d)\\s*(?:-\\s*)?(?:vær|værelse|rum|room)") { q.minRooms = Double(v) }
        else if let v = first("\\b(et|en|to|tre|fire|fem)\\s*(?:-\\s*)?(?:vær|værelse)"), let n = numberWords[v] { q.minRooms = Double(n) }
        if let v = first("(\\d{2,3})\\s*(?:m2|kvm|kvadratmeter)") { q.minM2 = Double(v) }
        // Four-digit postcodes that are not part of a price.
        if let re = try? NSRegularExpression(pattern: "(?<![\\d.])([1-9]\\d{3})(?![\\d.]|\\s*(?:kr|,-|k\\b))") {
            for z in Text.allMatches(re, in: t) where Double(z) != q.maxRent { q.zips.append(z) }
        }
        for (name, codes) in places where Text.containsWord(t, name) { q.zips += codes }
        q.zips = Array(Set(q.zips)).sorted()
        q.words = knownWords.filter { t.contains($0) }
        q.cheapest = t.contains("billig")
        q.newest = t.contains("ny") && (t.contains("i dag") || t.contains("nyeste") || t.contains("nye"))
        return q
    }

    /// The listings that answer the question, best first. Hidden listings never.
    public static func answer(_ q: AskQuery, records: [ListingRecord], wishesHash: String, limit: Int = 6) -> [ListingRecord] {
        let hits = records.filter { r in
            guard !r.hidden, r.present, r.listing.open else { return false }
            if let max = q.maxRent, let rent = r.totalRent ?? r.rent, rent > max { return false }
            if let rooms = q.minRooms, let have = r.listing.rooms, have < rooms { return false }
            if let m2 = q.minM2, let have = r.listing.m2, have < m2 { return false }
            if !q.zips.isEmpty, !Filters.zipMatches(r.listing.zip, q.zips) { return false }
            if !q.words.isEmpty {
                let text = [r.listing.title, r.listing.address, r.facts?.description].compactMap { $0 }.joined(separator: " ").lowercased()
                if !q.words.allSatisfy({ w in WordScore.terms(w).contains { text.contains($0) } }) { return false }
            }
            return true
        }
        let sorted: [ListingRecord]
        if q.cheapest {
            sorted = hits.sorted { ppm($0) < ppm($1) }
        } else if q.newest {
            sorted = hits.sorted { $0.firstSeenAt > $1.firstSeenAt }
        } else {
            sorted = hits.sorted {
                let a = $0.score(wishesHash: wishesHash)?.value ?? 50, b = $1.score(wishesHash: wishesHash)?.value ?? 50
                return a != b ? a > b : $0.firstSeenAt > $1.firstSeenAt
            }
        }
        return Array(sorted.prefix(limit))
    }

    static func ppm(_ r: ListingRecord) -> Double {
        guard let rent = r.totalRent ?? r.rent, let m2 = r.listing.m2, m2 > 0 else { return .infinity }
        return rent / m2
    }

    /// The answer in words when the phone has no AI.
    public static func plainAnswer(_ q: AskQuery, picks: [ListingRecord], searched: Int) -> String {
        if picks.isEmpty {
            return q.isEmpty
                ? "Skriv fx \"2 vær. med altan under 14.000 på Nørrebro\", så finder jeg de boliger, der passer."
                : "Ingen af de \(searched) boliger, appen kender, passer til det lige nu. Prøv at løsne et krav."
        }
        let what = q.summary.isEmpty ? "" : " med " + q.summary.joined(separator: ", ")
        let order = q.cheapest ? "billigste pr. m² først" : q.newest ? "nyeste først" : "bedste match først"
        return "Jeg fandt \(picks.count) \(picks.count == 1 ? "bolig" : "boliger")\(what) blandt \(searched), appen kender – \(order)."
    }
}
