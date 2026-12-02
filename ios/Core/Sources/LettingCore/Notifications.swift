import Foundation

/// Quiet hours (worker/src/notifyRules.ts isQuiet), in the phone's time zone.
public enum Quiet {
    static func minutes(_ hhmm: String) -> Int? {
        let parts = hhmm.split(separator: ":")
        guard parts.count == 2, let h = Int(parts[0]), let m = Int(parts[1]), (0..<24).contains(h), (0..<60).contains(m) else { return nil }
        return h * 60 + m
    }

    static func calendar(_ tz: TimeZone) -> Calendar {
        var c = Calendar(identifier: .gregorian)
        c.timeZone = tz
        return c
    }

    /// True inside the quiet window (which may run past midnight, e.g. 22:00–07:00).
    public static func isQuiet(_ p: NotifyPrefs, at now: Date, timeZone: TimeZone) -> Bool {
        guard p.quietEnabled, let start = minutes(p.quietStart), let end = minutes(p.quietEnd), start != end else { return false }
        let c = calendar(timeZone).dateComponents([.hour, .minute], from: now)
        let t = (c.hour ?? 0) * 60 + (c.minute ?? 0)
        return start < end ? (t >= start && t < end) : (t >= start || t < end)
    }

    /// When the current (or next) quiet window ends.
    public static func end(_ p: NotifyPrefs, after now: Date, timeZone: TimeZone) -> Date? {
        guard p.quietEnabled, let end = minutes(p.quietEnd) else { return nil }
        let cal = calendar(timeZone)
        var c = cal.dateComponents([.year, .month, .day], from: now)
        c.hour = end / 60
        c.minute = end % 60
        guard let today = cal.date(from: c) else { return nil }
        return today > now ? today : cal.date(byAdding: .day, value: 1, to: today)
    }
}

/// The texts of the phone's notifications. Listing facts only.
public enum NotificationText {
    public static func kr(_ v: Double) -> String {
        let f = NumberFormatter()
        f.locale = Locale(identifier: "da_DK")
        f.numberStyle = .decimal
        f.maximumFractionDigits = 0
        return (f.string(from: NSNumber(value: v)) ?? "\(Int(v))") + " kr."
    }

    static func time(_ d: Date, _ tz: TimeZone) -> String {
        let f = DateFormatter()
        f.locale = Locale(identifier: "da_DK")
        f.timeZone = tz
        f.dateFormat = "HH:mm"
        return f.string(from: d)
    }

    /// "adresse · pris kr · m² · pendlertid · score".
    public static func factsLine(_ r: ListingRecord, score: Score?) -> String {
        var parts: [String] = []
        parts.append(r.listing.address ?? r.listing.title ?? r.listing.id)
        if let rent = r.totalRent ?? r.rent { parts.append(kr(rent)) }
        if let m2 = r.listing.m2 { parts.append("\(Filters.fmt(m2)) m²") }
        if let c = r.commuteMinutes { parts.append("\(r.commuteApproximate ? "ca. " : "")\(c) min") }
        if let s = score { parts.append("score \(s.value)") }
        return parts.joined(separator: " · ")
    }

    /// One new listing: address, price, m², commute, score and when it was found (spec Primary Flow 10).
    public static func newListing(_ r: ListingRecord, score: Score?, timeZone: TimeZone) -> (title: String, body: String) {
        let town = [r.listing.zip, r.listing.city].compactMap { $0 }.joined(separator: " ")
        let title = "Ny bolig" + (town.isEmpty ? "" : " i \(town)")
        var found = "Fundet kl. \(time(r.firstSeenAt, timeZone))"
        // After a long gap, say how long it may have been there (spec User Interactions, D5).
        if let since = r.mayHaveAppearedSince, r.firstSeenAt.timeIntervalSince(since) > 3600 {
            found += " – kan have ligget der siden kl. \(time(since, timeZone))"
        }
        // A listing from the user's own page whose facts could not be read (spec D2).
        let unchecked = r.listing.rent == nil && r.listing.m2 == nil && r.facts == nil ? "\nIkke tjekket mod dine krav" : ""
        return (title, factsLine(r, score: score) + "\n" + found + unchecked)
    }

    /// The summary after quiet hours (plan "Stille timer", D-12).
    public static func quietSummary(_ records: [ListingRecord], wishesHash: String, timeZone: TimeZone) -> (title: String, body: String)? {
        guard !records.isEmpty else { return nil }
        let sorted = records.sorted { ($0.score(wishesHash: wishesHash)?.value ?? 0) > ($1.score(wishesHash: wishesHash)?.value ?? 0) }
        let n = records.count
        let title = n == 1 ? "1 ny bolig i de stille timer" : "\(n) nye boliger i de stille timer"
        var lines = sorted.prefix(3).map { factsLine($0, score: $0.score(wishesHash: wishesHash)) }
        if n > 3 { lines.append("og \(n - 3) mere") }
        let times = records.map(\.firstSeenAt)
        if let a = times.min(), let b = times.max() {
            lines.append("fundet \(time(a, timeZone))–\(time(b, timeZone))")
        }
        return (title, lines.joined(separator: "\n"))
    }

    public static func identifier(for key: String) -> String { "listing:\(key)" }

    public static func summaryIdentifier(_ end: Date, timeZone: TimeZone) -> String {
        let f = DateFormatter()
        f.locale = Locale(identifier: "en_US_POSIX")
        f.timeZone = timeZone
        f.dateFormat = "yyyy-MM-dd"
        return "quiet-summary:\(f.string(from: end))"
    }
}
