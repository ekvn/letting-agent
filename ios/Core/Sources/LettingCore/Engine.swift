import Foundation

/// The commute time for one listing, from the phone's route service (the app's job).
public struct CommuteResult: Sendable, Hashable {
    public var minutes: Int?
    /// Worked out from the postcode, because the address was incomplete.
    public var approximate: Bool
    public init(minutes: Int?, approximate: Bool) { self.minutes = minutes; self.approximate = approximate }
}

public typealias CommuteFunction = @Sendable (Listing, Commute) async -> CommuteResult?

/// What one landlord gave in one check (phase A). Plain data, so merging is a pure function.
public struct SourceFetch: Sendable {
    public var sourceId: String
    public var state: SourceState
    /// Nil when the list could not be read; the known listings are then left as they are.
    public var listings: [Listing]?
    public var details: [String: DetailFacts] = [:]
    public var failedDetails: Set<String> = []
}

/// One check of the followed landlords (spec Primary Flow 4–10, plan "Tjekket og dets tidsgrænser").
public enum Engine {
    public static let pruneAfter: TimeInterval = 30 * 86400
    /// Undecided listings older than this are never notified (e.g. a landlord followed again much later).
    static let decideWithin: TimeInterval = 2 * 86400

    // MARK: Which landlords

    /// The followed landlords due for a check, the one completed longest ago first (D-8, D-11).
    public static func dueSources(_ catalogue: Catalogue, _ snap: StoreSnapshot, now: Date) -> [Source] {
        snap.search.followed.compactMap { catalogue.source($0) }.filter { s in
            let st = snap.sources[s.id] ?? SourceState(id: s.id)
            if let last = st.lastAttemptAt, now.timeIntervalSince(last) < Double(s.intervalMinutes) * 60 { return false }
            if let until = st.pausedUntil, until > now { return false }
            if st.outcome == .refused, !st.retryRequested, catalogue.revision <= (st.refusedRevision ?? Int.max) { return false }
            return true
        }.sorted { a, b in
            let la = snap.sources[a.id]?.lastCompletedAt ?? .distantPast
            let lb = snap.sources[b.id]?.lastCompletedAt ?? .distantPast
            return la < lb
        }
    }

    // MARK: Phase A: fetch (concurrent, one request at a time per host)

    public static func fetchAll(_ sources: [Source], snapshot: StoreSnapshot, catalogue: Catalogue, now: Date, deadline: Date,
                                fetch: @escaping Fetch, clock: @escaping @Sendable () -> Date) async -> [SourceFetch] {
        let gate = HostGate()
        return await withTaskGroup(of: SourceFetch.self) { group in
            for s in sources {
                group.addTask {
                    await fetchSource(s, snapshot: snapshot, catalogue: catalogue, deadline: deadline, gate: gate, fetch: fetch, clock: clock)
                }
            }
            var out: [SourceFetch] = []
            for await r in group { out.append(r) }
            return out
        }
    }

    static func fetchSource(_ s: Source, snapshot: StoreSnapshot, catalogue: Catalogue, deadline: Date, gate: HostGate,
                            fetch: @escaping Fetch, clock: @escaping @Sendable () -> Date) async -> SourceFetch {
        var st = snapshot.sources[s.id] ?? SourceState(id: s.id)
        var result = SourceFetch(sourceId: s.id, state: st)
        let start = clock()
        let sourceEnd = min(start.addingTimeInterval(Budget.perSource), deadline)
        guard sourceEnd.timeIntervalSince(start) >= 1, !Task.isCancelled else {
            st.outcome = .notChecked
            result.state = st
            return result
        }
        st.lastAttemptAt = start
        st.retryRequested = false
        st.outcomeAt = start

        // The list.
        let response: HTTPResult
        do {
            let limit = min(Budget.list, sourceEnd.timeIntervalSince(clock()))
            response = try await gate.run(s.host) { try await withTimeout(limit) { try await fetch(s.list.url) } }
        } catch is CancellationError {
            st.outcome = .notChecked
            st.lastAttemptAt = snapshot.sources[s.id]?.lastAttemptAt
            result.state = st
            return result
        } catch {
            st.outcome = Task.isCancelled ? .notChecked : .noResponse
            result.state = st
            return result
        }
        st.lastBytes = response.body.count
        if let pause = Backoff.pause(for: response, now: clock()) {
            st.outcome = .waiting
            st.pausedUntil = clock().addingTimeInterval(pause)
            result.state = st
            return result
        }
        if response.status == 401 || response.status == 403 {
            st.outcome = .refused
            st.refusedRevision = catalogue.revision
            result.state = st
            return result
        }
        guard (200..<300).contains(response.status), let listings = try? ListReader.listings(response.text, source: s), !listings.isEmpty else {
            // 200 with no listings: "virker ikke lige nu", without marking known listings as gone (D-11).
            st.outcome = .broken
            result.state = st
            return result
        }
        st.outcome = .ok
        st.listCount = listings.count
        result.listings = listings

        // Listing pages, only for listings that pass on the list's facts, at most 5 (D-9, D-10).
        if let rule = s.detail {
            let wanted = detailCandidates(listings, source: s, state: snapshot.sources[s.id], snapshot: snapshot)
            for l in wanted {
                let left = min(Budget.detail, sourceEnd.timeIntervalSince(clock()), deadline.timeIntervalSince(clock()))
                if left < 0.5 || Task.isCancelled { break }
                guard let url = URL(string: l.url) else { result.failedDetails.insert(l.key); continue }
                do {
                    let page = try await gate.run(s.host) { try await withTimeout(left) { try await fetch(url) } }
                    if let pause = Backoff.pause(for: page, now: clock()) {
                        st.outcome = .waiting
                        st.pausedUntil = clock().addingTimeInterval(pause)
                        result.failedDetails.insert(l.key)
                        break
                    }
                    guard (200..<300).contains(page.status) else { result.failedDetails.insert(l.key); continue }
                    result.details[l.key] = try DetailReader.read(page.text, rule: rule)
                } catch {
                    result.failedDetails.insert(l.key)
                }
            }
        }
        st.lastMilliseconds = Int(clock().timeIntervalSince(start) * 1000)
        result.state = st
        return result
    }

    /// Whether this list gives a first check (seed) or a page that was changed (many new at once).
    public static func newKind(listings: [Listing], known: Set<String>, firstCheck: Bool, reopened: Int = 0) -> (newCount: Int, seed: Bool, mass: Bool) {
        let newCount = listings.filter { !known.contains($0.key) }.count
        if firstCheck { return (newCount, true, false) }
        // More than 5 new (or newly available) and at least half the list: the page was changed, not 5 new homes (D-10).
        let changed = newCount + reopened
        let mass = changed > 5 && changed * 2 >= listings.count
        return (newCount, false, mass)
    }

    /// Listings the app already knew as taken (reserved, let) that are available now. Like the cloud agent,
    /// a home that becomes available again is news, and is decided once more.
    static func reopened(_ listings: [Listing], in snap: StoreSnapshot) -> Set<String> {
        Set(listings.filter { l in
            guard l.open, let r = snap.records[l.key], !r.listing.open else { return false }
            return r.notifyState == NotifyState.none || r.notifyState == .seeded
        }.map(\.key))
    }

    static func isFirstCheck(_ sourceId: String, state: SourceState?, snapshot: StoreSnapshot) -> Bool {
        state?.lastCompletedAt == nil && !snapshot.records.values.contains { $0.listing.sourceId == sourceId }
    }

    /// The listings whose own page should be read now: undecided ones first, then new ones.
    static func detailCandidates(_ listings: [Listing], source: Source, state: SourceState?, snapshot: StoreSnapshot) -> [Listing] {
        let known = Set(snapshot.records.keys)
        let kind = newKind(listings: listings, known: known, firstCheck: isFirstCheck(source.id, state: state, snapshot: snapshot))
        let search = snapshot.search
        let back = reopened(listings, in: snapshot)
        let undecided = listings.filter { l in
            guard let r = snapshot.records[l.key] else { return false }
            return (r.notifyState == nil || back.contains(l.key)) && r.detailState != .fetched && r.detailAttempts < 2
        }
        let new = (kind.seed || kind.mass) ? [] : listings.filter { !known.contains($0.key) }
        return (undecided + new).filter { l in
            l.url != source.list.url.absoluteString && Filters.check(l, search: search, final: false).isEmpty
        }.prefix(Budget.detailsPerSource).map { $0 }
    }

    // MARK: Phase B: merge (pure)

    /// Records and landlord states after the fetched lists and pages. Never changes a notification state
    /// that is already set.
    public static func merge(_ fetches: [SourceFetch], into snap: StoreSnapshot, now: Date) -> StoreSnapshot {
        var snap = snap
        for f in fetches {
            let previous = snap.sources[f.sourceId]
            var st = f.state
            if let listings = f.listings {
                let back = reopened(listings, in: snap)
                let kind = newKind(listings: listings, known: Set(snap.records.keys),
                                   firstCheck: isFirstCheck(f.sourceId, state: previous, snapshot: snap), reopened: back.count)
                var seen = Set<String>()
                for l in listings {
                    seen.insert(l.key)
                    if var r = snap.records[l.key] {
                        // Facts the list does not show but the listing page did (zip, m²) are kept.
                        var l = l
                        if l.zip == nil { l.zip = r.listing.zip ?? r.facts?.zip }
                        if l.m2 == nil { l.m2 = r.listing.m2 ?? r.facts?.m2 }
                        r.listing = l
                        r.lastSeenAt = now
                        r.present = true
                        if back.contains(l.key), !kind.mass {
                            // Available again: found now, and decided once more (one notification at most).
                            r.notifyState = nil
                            r.firstSeenAt = now
                            r.mayHaveAppearedSince = previous?.lastCompletedAt
                        }
                        snap.records[l.key] = r
                    } else {
                        var r = ListingRecord(listing: l, now: now)
                        r.mayHaveAppearedSince = previous?.lastCompletedAt
                        if kind.seed { r.notifyState = .seeded } else if kind.mass { r.notifyState = NotifyState.none }
                        snap.records[l.key] = r
                    }
                }
                for (key, var r) in snap.records where r.listing.sourceId == f.sourceId && !seen.contains(key) {
                    if r.present { r.present = false; snap.records[key] = r }
                    if now.timeIntervalSince(r.lastSeenAt) > pruneAfter && !r.starred && r.boardStatus == nil {
                        snap.records[key] = nil
                    }
                }
                st.lastNew = kind.seed || kind.mass ? 0 : kind.newCount + back.count
                st.openCount = listings.filter(\.open).count
                st.lastCompletedAt = st.lastAttemptAt ?? now
            }
            for (key, facts) in f.details {
                guard var r = snap.records[key] else { continue }
                r.facts = facts
                if r.listing.zip == nil { r.listing.zip = facts.zip }
                if r.listing.m2 == nil { r.listing.m2 = facts.m2 }
                r.detailState = .fetched
                r.detailAttempts += 1
                snap.records[key] = r
            }
            for key in f.failedDetails {
                guard var r = snap.records[key], r.detailState != .fetched else { continue }
                r.detailState = .failed
                r.detailAttempts += 1
                snap.records[key] = r
            }
            snap.sources[f.sourceId] = st
        }
        return snap
    }

    // MARK: Phase C/D: decide

    /// Undecided listings that can be decided now, and those that need a commute time for it.
    public static func readyToDecide(_ snap: StoreSnapshot, catalogue: Catalogue, sources: Set<String>) -> [String] {
        snap.records.values.filter { r in
            guard r.notifyState == nil, r.present, sources.contains(r.listing.sourceId) else { return false }
            let s = catalogue.source(r.listing.sourceId)
            let hasPage = s?.detail != nil && r.listing.url != s?.list.url.absoluteString
            if !r.listing.open || !Filters.check(r.listing, facts: r.facts, search: snap.search, final: false).isEmpty { return true }
            return !hasPage || r.detailState == .fetched || r.detailAttempts >= 2
        }.map(\.key)
    }

    /// Sets the notification state once for each listing in `keys` (D-6, D-19) and refreshes its score.
    public static func decide(_ keys: [String], in snap: StoreSnapshot, catalogue: Catalogue, commutes: [String: CommuteResult],
                              now: Date, timeZone: TimeZone) -> StoreSnapshot {
        var snap = snap
        let ref = priceReference(snap)
        let quiet = Quiet.isQuiet(snap.search.notify, at: now, timeZone: timeZone)
        for key in keys {
            guard var r = snap.records[key], r.notifyState == nil else { continue }
            if let c = commutes[key], let place = snap.search.commute {
                r.commuteMinutes = c.minutes
                r.commuteApproximate = c.approximate
                r.commuteKey = place.key
            }
            evaluate(&r, search: snap.search, catalogue: catalogue, reference: ref)
            if !r.matches || now.timeIntervalSince(r.firstSeenAt) > decideWithin {
                r.notifyState = NotifyState.none
            } else if snap.notificationsPaused || snap.foundHome {
                r.notifyState = .suppressed
            } else {
                r.notifyState = quiet ? .held : .pending
            }
            snap.records[key] = r
        }
        return snap
    }

    /// Requirements, commute limit, word score and minimum score for one listing (display and decision).
    public static func evaluate(_ r: inout ListingRecord, search: Search, catalogue: Catalogue?, reference: PriceCheck.Reference) {
        let s = catalogue?.source(r.listing.sourceId)
        let hasPage = s?.detail != nil && r.listing.url != s?.list.url.absoluteString
        // A page that failed twice is judged without rejecting what it would have told (D-9).
        let final = !hasPage ? (s?.strict ?? false) : r.detailState == .fetched
        var reasons = Filters.check(r.listing, facts: r.facts, search: search, final: final)
        if let place = search.commute, let max = place.maxMinutes, r.commuteKey == place.key, let minutes = r.commuteMinutes, minutes > max {
            reasons.append("pendlertid \(minutes) min er over \(max) min")
        }
        let price = PriceCheck.check(reference, zip: r.listing.zip, m2: r.listing.m2, rent: r.rent)
        let text = [r.listing.title, r.listing.address, r.listing.city, r.facts?.description].compactMap { $0 }.joined(separator: " ")
        r.ruleScore = WordScore.score(text: text, wishes: search.wishes, price: price)
        // The word score decides, so a notification never waits for the AI (D-13).
        if reasons.isEmpty, search.notify.minScore > 0, (r.ruleScore?.value ?? 50) < search.notify.minScore {
            reasons.append("score \(r.ruleScore?.value ?? 0) er under \(search.notify.minScore)")
        }
        r.reasons = reasons
        r.matches = reasons.isEmpty
    }

    /// After the user changes the search: scores and filter results refresh; notification states do not (spec).
    public static func reevaluateAll(_ snap: StoreSnapshot, catalogue: Catalogue?) -> StoreSnapshot {
        var snap = snap
        let ref = priceReference(snap)
        for (key, var r) in snap.records {
            evaluate(&r, search: snap.search, catalogue: catalogue, reference: ref)
            snap.records[key] = r
        }
        return snap
    }

    public static func priceReference(_ snap: StoreSnapshot) -> PriceCheck.Reference {
        PriceCheck.reference(snap.records.values.compactMap { r in
            guard let zip = r.listing.zip, let m2 = r.listing.m2, m2 > 0, let rent = r.rent else { return nil }
            return (zip, rent / m2)
        })
    }

    // MARK: All phases

    public struct Outcome: Sendable {
        public var snapshot: StoreSnapshot
        /// Keys whose notification should go out now (pending).
        public var toPost: [String]
        public var checked: [String]
        public var newMatches: Int
    }

    /// A whole check. The caller saves `snapshot` in one transaction before posting `toPost` (D-6).
    public static func check(catalogue: Catalogue, snapshot: StoreSnapshot, trigger: CheckTrigger, start: Date, timeZone: TimeZone,
                             fetch: @escaping Fetch, commute: CommuteFunction?, clock: @escaping @Sendable () -> Date) async -> Outcome {
        let deadline = start.addingTimeInterval(Budget.check - Budget.reserve)
        let due = dueSources(catalogue, snapshot, now: start)
        let fetches = await fetchAll(due, snapshot: snapshot, catalogue: catalogue, now: start, deadline: deadline, fetch: fetch, clock: clock)
        var snap = merge(fetches, into: snapshot, now: start)
        let checked = Set(fetches.filter { $0.listings != nil }.map(\.sourceId))
        let ready = readyToDecide(snap, catalogue: catalogue, sources: checked)

        // Commute times for the listings that pass the requirements, while there is time.
        var commutes: [String: CommuteResult] = [:]
        if let commute, let place = snap.search.commute {
            let ref = priceReference(snap)
            for key in ready {
                guard var r = snap.records[key], r.commuteKey != place.key else { continue }
                evaluate(&r, search: snap.search, catalogue: catalogue, reference: ref)
                guard r.matches else { continue }
                let left = deadline.timeIntervalSince(clock())
                if left < 1 || Task.isCancelled { break }
                let listing = r.listing
                if let c = try? await withTimeout(min(3, left), { await commute(listing, place) }) { commutes[key] = c }
            }
        }
        snap = decide(ready, in: snap, catalogue: catalogue, commutes: commutes, now: clock(), timeZone: timeZone)
        // Filter results and scores for everything shown, also listings seeded or seen without a notification.
        snap = reevaluateAll(snap, catalogue: catalogue)
        let toPost = ready.filter { snap.records[$0]?.notifyState == .pending }
        let newMatches = ready.filter { [.pending, .held, .suppressed].contains(snap.records[$0]?.notifyState) }.count
        snap.lastCheck = CheckSummary(startedAt: start, finishedAt: clock(), trigger: trigger, newMatches: newMatches,
                                      expired: Task.isCancelled)
        return Outcome(snapshot: snap, toPost: toPost, checked: due.map(\.id), newMatches: newMatches)
    }
}
