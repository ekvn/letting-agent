import Foundation

/// Which catalogue the app uses (D-3, spec D7): the newest valid one of the bundled file, the last
/// working fetched file and a newly fetched file. An invalid or older file changes nothing.
public enum CatalogueChoice {
    public static func choose(bundled: Data, lastWorking: Data?, fetched: Data?) -> (catalogue: Catalogue, saveAsLastWorking: Data?) {
        var current = try? Catalogue.parse(bundled)
        if let lastWorking, let c = Catalogue.accept(lastWorking, over: current) { current = c }
        var save: Data?
        if let fetched, let c = Catalogue.accept(fetched, over: current) {
            current = c
            save = fetched
        }
        // The bundled file is tested before release; if even that fails there is nothing to follow.
        return (current ?? Catalogue(schema: 1, revision: 0, published: "", sources: []), save)
    }
}

/// Notification bookkeeping that must survive an interrupted check (D-6, D-12).
public enum Delivery {
    /// Listings saved as `pending` whose notification the phone shows as delivered or waiting: they were sent.
    /// The rest were never sent and go out now. Returns (mark as posted, post again).
    public static func reconcile(_ snap: StoreSnapshot, known: Set<String>) -> (posted: [String], repost: [String]) {
        var posted: [String] = [], repost: [String] = []
        for r in snap.records.values where r.notifyState == .pending {
            if known.contains(NotificationText.identifier(for: r.key)) { posted.append(r.key) } else { repost.append(r.key) }
        }
        return (posted, repost)
    }

    /// Only `pending` and `held` can become `posted`.
    public static func markPosted(_ keys: [String], in snap: inout StoreSnapshot) {
        for key in keys {
            guard var r = snap.records[key], r.notifyState?.mayBecomePosted == true else { continue }
            r.notifyState = .posted
            snap.records[key] = r
        }
    }

    /// Held listings once the summary's time has passed: the phone has shown the summary.
    public static func releaseHeld(_ snap: inout StoreSnapshot, now: Date) {
        guard let at = snap.quietSummaryAt, at <= now else { return }
        markPosted(snap.records.values.filter { $0.notifyState == .held }.map(\.key), in: &snap)
        snap.quietSummaryAt = nil
    }

    /// "Pause alle beskeder" / "Jeg har fundet en bolig": nothing waiting is sent later (spec Alternate Flows).
    public static func pause(_ snap: inout StoreSnapshot) {
        for (key, var r) in snap.records where r.notifyState == .held || r.notifyState == .pending {
            r.notifyState = .suppressed
            snap.records[key] = r
        }
        snap.quietSummaryAt = nil
    }

    /// Listings waiting for the quiet-hours summary.
    public static func held(_ snap: StoreSnapshot) -> [ListingRecord] {
        snap.records.values.filter { $0.notifyState == .held }
    }
}

/// The status line at the top (spec User Interactions).
public enum StatusLine {
    /// Over this, the oldest check becomes a warning in words.
    public static let warnAfter: TimeInterval = 3 * 3600

    public static func oldestCheck(_ snap: StoreSnapshot, catalogue: Catalogue) -> Date? {
        let followed = snap.search.followed.filter { catalogue.source($0) != nil }
        guard !followed.isEmpty else { return nil }
        let dates = followed.map { snap.sources[$0]?.lastCompletedAt ?? .distantPast }
        let oldest = dates.min()
        return oldest == .distantPast ? nil : oldest
    }

    public static func ago(_ date: Date?, now: Date) -> String {
        guard let date else { return "ikke tjekket endnu" }
        let m = Int(now.timeIntervalSince(date) / 60)
        if m < 1 { return "lige nu" }
        if m < 60 { return "for \(m) min. siden" }
        let h = m / 60
        if h < 24 { return "for \(h) t. siden" }
        return "for \(h / 24) d. siden"
    }

    /// The line for one landlord.
    public static func sourceText(_ st: SourceState?, inCatalogue: Bool, now: Date) -> String {
        guard inCatalogue else { return "Ikke længere understøttet" }
        guard let st else { return "Ikke tjekket" }
        switch st.outcome {
        case .ok: return "Tjekket \(ago(st.lastCompletedAt, now: now))"
        case .notChecked: return "Ikke tjekket · sidst \(ago(st.lastCompletedAt, now: now))"
        case .noResponse: return "Svarer ikke · sidst tjekket \(ago(st.lastCompletedAt, now: now))"
        case .broken: return "Virker ikke lige nu – vi retter det via kataloget; du skal ikke gøre noget"
        case .refused: return "Udlejeren afviser automatiske tjek"
        case .waiting:
            if let until = st.pausedUntil, until > now { return "Udlejeren har bedt os vente til kl. \(clock(until))" }
            return "Udlejeren bad os vente · sidst tjekket \(ago(st.lastCompletedAt, now: now))"
        }
    }

    static func clock(_ d: Date) -> String {
        let f = DateFormatter()
        f.locale = Locale(identifier: "da_DK")
        f.dateFormat = "HH:mm"
        return f.string(from: d)
    }
}
