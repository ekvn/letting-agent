import BackgroundTasks
import Foundation
import LettingCore
import Observation
import UIKit
import UserNotifications

/// The app's state and the check runner. All business rules live in LettingCore; this type only
/// connects them to the network, the store, notifications, background time, maps and the AI.
@MainActor @Observable
final class AppModel {
    private(set) var snap: StoreSnapshot
    /// The publisher's catalogue (bundled or fetched).
    private(set) var baseCatalogue: Catalogue
    /// The catalogue with the user's own sites: what the checks and screens use.
    var catalogue: Catalogue { baseCatalogue.adding((snap.userSites ?? []).compactMap(\.source)) }
    private(set) var checking = false
    /// "2 nye" / "intet nyt" after a check, for the status line.
    private(set) var lastResult: String?
    private(set) var notificationStatus: UNAuthorizationStatus = .notDetermined
    private(set) var notificationsInSummary = false
    private(set) var backgroundRefresh: UIBackgroundRefreshStatus = .available
    private(set) var lowPower = ProcessInfo.processInfo.isLowPowerModeEnabled
    private(set) var aiState: AIScorer.State = AIScorer.state
    var openListing: String?
    var lastHidden: String?
    /// The selected tab, so any screen can send the user to another (e.g. "Spørg AI" from a listing).
    var tab: AppTab = .home
    /// A page to add, from a link like lettingagent://add-site?url=… (e.g. shared from Safari).
    var addSiteAddress: String?
    /// A question to put to Letting AI when its tab opens.
    var pendingQuestion: String?
    let assistant = Assistant()

    func askAI(_ question: String) {
        pendingQuestion = question
        openListing = nil
        tab = .ai
    }

    /// Applies limits read from a question as the user's search ("Brug som søgning").
    func applyQuery(_ q: AskQuery) {
        setSearch { s in
            if let r = q.maxRent { s.maxTotalRent = r }
            if let r = q.minRooms { s.minRooms = r }
            if let m = q.minM2 { s.minM2 = m }
            if !q.zips.isEmpty { s.zipCodes = q.zips }
            for w in q.words where !s.wishes.contains(where: { $0.text.lowercased() == w }) { s.wishes.append(Wish(w)) }
        }
    }

    private let store = Store()
    /// Made-up listings for screenshots; no checks and nothing saved.
    let demo = ProcessInfo.processInfo.arguments.contains("-demo-listings") || ProcessInfo.processInfo.arguments.contains("-demo-onboarding")
    private var running: Task<Void, Never>?
    static let refreshIdentifier = (Bundle.main.bundleIdentifier ?? "io.github.ekvn.lettingagent") + ".refresh"

    init() {
        let snap = store.load()
        let choice = CatalogueChoice.choose(bundled: Store.bundledCatalogue, lastWorking: store.lastWorkingCatalogue(), fetched: nil)
        baseCatalogue = choice.catalogue
        self.snap = snap
        fillZipsFromTownNames()
        self.snap = Engine.reevaluateAll(self.snap, catalogue: catalogue)
        if demo { self.snap = DemoData.snapshot(catalogue: catalogue) }
        if ProcessInfo.processInfo.arguments.contains("-demo-onboarding") { self.snap.onboarded = false }
        #if DEBUG
        // Screenshots and tests: open "Tilføj egen side" with an address (-add-site https://…).
        if let i = ProcessInfo.processInfo.arguments.firstIndex(of: "-add-site"), ProcessInfo.processInfo.arguments.count > i + 1 {
            addSiteAddress = ProcessInfo.processInfo.arguments[i + 1]
        }
        #endif
    }

    var search: Search { snap.search }

    /// One atomic write of everything (D-6); never in demo mode, so made-up listings never replace real data.
    private func persist() {
        guard !demo else { return }
        store.save(snap)
    }
    var version: String { Bundle.main.object(forInfoDictionaryKey: "CFBundleShortVersionString") as? String ?? "1.0" }

    // MARK: Listings for the screens

    var visible: [ListingRecord] {
        snap.records.values.filter { !$0.hidden && $0.matches && $0.notifyState != .seeded }
            .sorted { $0.firstSeenAt > $1.firstSeenAt }
    }

    var alreadyThere: [ListingRecord] {
        snap.records.values.filter { !$0.hidden && $0.matches && $0.notifyState == .seeded }
            .sorted { ($0.score(wishesHash: search.wishesHash)?.value ?? 0) > ($1.score(wishesHash: search.wishesHash)?.value ?? 0) }
    }

    var hiddenListings: [ListingRecord] { snap.records.values.filter(\.hidden).sorted { $0.firstSeenAt > $1.firstSeenAt } }
    var starred: [ListingRecord] { snap.records.values.filter { $0.starred && !$0.hidden }.sorted { $0.firstSeenAt > $1.firstSeenAt } }
    var board: [ListingRecord] { snap.records.values.filter { $0.boardStatus != nil } }

    func record(_ key: String) -> ListingRecord? { snap.records[key] }
    /// No score without wishes: it would only say "Ingen ønsker angivet".
    func score(_ r: ListingRecord) -> Score? { search.wishes.isEmpty ? nil : r.score(wishesHash: search.wishesHash) }
    func price(_ r: ListingRecord) -> PriceCheck.Result? {
        PriceCheck.check(Engine.priceReference(snap), zip: r.listing.zip, m2: r.listing.m2, rent: r.rent)
    }

    // MARK: Changes from the screens

    private func update(_ key: String, _ change: (inout ListingRecord) -> Void) {
        guard var r = snap.records[key] else { return }
        change(&r)
        snap.records[key] = r
        persist()
    }

    func toggleStar(_ key: String) { update(key) { $0.starred.toggle() } }

    func hide(_ key: String) {
        update(key) { $0.hidden = true }
        lastHidden = key
    }

    func unhide(_ key: String) {
        update(key) { $0.hidden = false }
        if lastHidden == key { lastHidden = nil }
    }

    func setBoard(_ key: String, _ status: BoardStatus?) { update(key) { $0.boardStatus = status } }
    func setViewing(_ key: String, _ date: Date?) { update(key) { $0.viewingAt = date } }

    /// A changed search refreshes filter results and scores; it never gives notifications (spec Alternate Flows).
    func setSearch(_ change: (inout Search) -> Void) {
        let oldCommute = snap.search.commute
        change(&snap.search)
        snap = Engine.reevaluateAll(snap, catalogue: catalogue)
        persist()
        if oldCommute != snap.search.commute { Task { await fillCommutes(limit: 25) } }
        if !snap.search.wishes.isEmpty { Task { await scoreWithAI(until: Date().addingTimeInterval(60), limit: 10) } }
    }

    func follow(_ id: String, _ on: Bool) {
        setSearch { s in
            if on, !s.followed.contains(id) { s.followed.append(id) }
            if !on { s.followed.removeAll { $0 == id } }
        }
    }

    func retrySource(_ id: String) {
        snap.sources[id, default: SourceState(id: id)].retryRequested = true
        persist()
        Task { await check(.pull) }
    }

    func completeOnboarding() {
        snap.onboarded = true
        snap = Engine.reevaluateAll(snap, catalogue: catalogue)
        persist()
        Task { await check(.setup) }
    }

    // MARK: The user's own sites

    enum SitePreview {
        case found(AutoReader.Detection, URL)
        case problem(String)
    }

    /// Fetches a page the user pasted and finds its listings, for the preview before following it.
    func previewSite(_ text: String) async -> SitePreview {
        var t = text.trimmingCharacters(in: .whitespacesAndNewlines)
        if !t.lowercased().hasPrefix("http") { t = "https://" + t }
        guard let url = URL(string: t), url.scheme == "https", url.host() != nil else {
            return .problem("Adressen ser ikke ud til at være en hjemmeside. Den skal starte med https://")
        }
        let fetch = Self.makeFetch(version: version)
        guard let page = try? await withTimeout(Budget.list, { try await fetch(url) }) else {
            return .problem("Siden svarede ikke. Tjek adressen, og prøv igen.")
        }
        guard (200..<300).contains(page.status) else {
            return .problem(page.status == 401 || page.status == 403
                            ? "Siden afviser automatiske tjek, så appen kan ikke følge den."
                            : "Siden svarede med fejl \(page.status). Tjek adressen.")
        }
        guard let found = try? AutoReader.detect(page.text, pageURL: url) else {
            return .problem("Appen fandt ingen boligannoncer på siden. Det kan være, at siden henter boligerne, efter den er åbnet, eller at det ikke er en side med ledige boliger. Prøv adressen på udlejerens liste over ledige boliger.")
        }
        return .found(found, url)
    }

    /// Follows a site the user added. Its current listings are "already there" and give no notification.
    func addSite(name: String, url: URL, linkKey: String, strict: Bool) {
        let id = "u-" + String(UUID().uuidString.prefix(8)).lowercased()
        var sites = snap.userSites ?? []
        sites.append(UserSite(id: id, name: name, url: url.absoluteString, linkKey: linkKey, strict: strict, added: Date()))
        snap.userSites = sites
        snap.search.followed.append(id)
        persist()
        Task { await check(.pull) }
    }

    func removeSite(_ id: String) {
        snap.userSites?.removeAll { $0.id == id }
        snap.search.followed.removeAll { $0 == id }
        snap.sources[id] = nil
        persist()
    }

    /// Lists that show a town but no postcode (Taurus): the postcode from the town's name, so area
    /// filters and the map work before the listing's own page is read. Returns whether anything changed.
    @discardableResult
    private func fillZipsFromTownNames() -> Bool {
        var changed = false
        for (key, var r) in snap.records where r.listing.zip == nil {
            guard let city = r.listing.city?.lowercased(),
                  let area = Areas.all.first(where: { $0.name.lowercased() == city }) else { continue }
            r.listing.zip = String(area.low)
            snap.records[key] = r
            changed = true
        }
        return changed
    }

    // MARK: Pause and "found a home"

    func pauseNotifications(_ on: Bool) {
        snap.notificationsPaused = on
        if on { Delivery.pause(&snap) }
        persist()
        Task {
            if on {
                await Notifier.shared.removeSummaries()
                BGTaskScheduler.shared.cancel(taskRequestWithIdentifier: Self.refreshIdentifier)
            } else {
                scheduleBackground()
                await check(.pull)
            }
        }
    }

    func foundHome(_ on: Bool) {
        snap.foundHome = on
        if on { Delivery.pause(&snap) }
        persist()
        Task {
            if on {
                await Notifier.shared.removeSummaries()
                BGTaskScheduler.shared.cancel(taskRequestWithIdentifier: Self.refreshIdentifier)
            } else {
                scheduleBackground()
                await check(.pull)
            }
        }
    }

    var paused: Bool { snap.notificationsPaused || snap.foundHome }

    func deleteAll() {
        Notifier.shared.removeAll()
        if !demo { store.deleteAll() }
        snap = StoreSnapshot()
    }

    // MARK: Phone state

    func refreshPhoneState() async {
        let settings = await Notifier.shared.status()
        notificationStatus = settings.authorizationStatus
        notificationsInSummary = settings.scheduledDeliverySetting == .enabled
        backgroundRefresh = UIApplication.shared.backgroundRefreshStatus
        lowPower = ProcessInfo.processInfo.isLowPowerModeEnabled
        aiState = AIScorer.state
    }

    func askForNotifications() async {
        _ = await Notifier.shared.requestPermission()
        await refreshPhoneState()
    }

    // MARK: The check

    /// One check at a time; an open during a background check joins it (plan, D-7).
    func check(_ trigger: CheckTrigger) async {
        if let running {
            await running.value
            if trigger == .background { return }
        }
        let task = Task { await runCheck(trigger) }
        running = task
        await task.value
        running = nil
    }

    func cancelCheck() { running?.cancel() }

    private func runCheck(_ trigger: CheckTrigger) async {
        guard snap.onboarded, !demo else { return }
        let start = Date()
        checking = true
        lastResult = nil
        defer { checking = false }
        AppLog.write("Tjek startet (\(trigger.rawValue))")

        // Notifications saved as pending but never confirmed: mark or send (D-6).
        await reconcile()
        Delivery.releaseHeld(&snap, now: start)

        // The newest valid catalogue (D-3); a broken or older file changes nothing.
        await updateCatalogue()

        let fetch = Self.makeFetch(version: version)
        let commute: CommuteFunction? = snap.search.commute == nil ? nil : { @Sendable listing, place in await CommuteService.commute(listing, place) }
        let outcome = await Engine.check(catalogue: catalogue, snapshot: snap, trigger: trigger, start: start, timeZone: .current,
                                         fetch: fetch, commute: commute, clock: { Date() })
        // 1. Save every record and landlord state in one transaction.
        snap = outcome.snapshot
        if fillZipsFromTownNames() { snap = Engine.reevaluateAll(snap, catalogue: catalogue) }
        persist()

        // 2. Send, 3. mark as posted once the phone has accepted it.
        var posted: [String] = []
        for key in outcome.toPost {
            guard let r = snap.records[key] else { continue }
            if await Notifier.shared.post(r, score: score(r)) { posted.append(key) }
        }
        if !posted.isEmpty {
            Delivery.markPosted(posted, in: &snap)
            persist()
        }

        // Quiet hours: one planned summary when they end (D-12).
        let held = Delivery.held(snap)
        if !held.isEmpty, let end = Quiet.end(snap.search.notify, after: Date(), timeZone: .current) {
            if await Notifier.shared.planSummary(held, at: end, wishesHash: snap.search.wishesHash) {
                snap.quietSummaryAt = end
                persist()
            }
        }

        let n = outcome.newMatches
        lastResult = outcome.checked.isEmpty ? "tjekket for nylig" : n == 0 ? "intet nyt" : n == 1 ? "1 ny" : "\(n) nye"
        AppLog.write("Tjek færdigt: \(outcome.checked.count) udlejere, \(n) nye, \(posted.count) beskeder, \(Int(Date().timeIntervalSince(start))) s")

        // The AI after the notifications, only with at least 8 s left in the background (D-13).
        let left = start.addingTimeInterval(Budget.check).timeIntervalSinceNow
        if trigger != .background {
            await scoreWithAI(until: Date().addingTimeInterval(60), limit: 10)
            await fillCommutes(limit: 15)
        } else if left >= Budget.aiMinimum {
            await scoreWithAI(until: Date().addingTimeInterval(left - Budget.reserve), limit: 2)
        }
    }

    private func reconcile() async {
        guard snap.records.values.contains(where: { $0.notifyState == .pending }) else { return }
        let known = await Notifier.shared.knownIdentifiers()
        let r = Delivery.reconcile(snap, known: known)
        Delivery.markPosted(r.posted, in: &snap)
        for key in r.repost {
            if let rec = snap.records[key], await Notifier.shared.post(rec, score: score(rec)) { Delivery.markPosted([key], in: &snap) }
        }
        persist()
    }

    private func updateCatalogue() async {
        let fetch = Self.makeFetch(version: version)
        let data = try? await withTimeout(Budget.catalogue) { try await fetch(Catalogue.remoteURL) }
        let fetched = data.flatMap { (200..<300).contains($0.status) ? $0.body : nil }
        let choice = CatalogueChoice.choose(bundled: Store.bundledCatalogue, lastWorking: store.lastWorkingCatalogue(), fetched: fetched)
        if let save = choice.saveAsLastWorking {
            store.saveCatalogue(save)
            AppLog.write("Nyt katalog, revision \(choice.catalogue.revision)")
        }
        baseCatalogue = choice.catalogue
    }

    /// AI scores for matching listings without one for the current wishes; stored once (D-13).
    func scoreWithAI(until end: Date, limit: Int) async {
        guard AIScorer.state == .available, !search.wishes.isEmpty else { return }
        let hash = search.wishesHash
        let todo = snap.records.values.filter { $0.matches && !$0.hidden && ($0.aiScore == nil || $0.wishesHash != hash) }
            .sorted { $0.firstSeenAt > $1.firstSeenAt }.prefix(limit)
        for r in todo {
            if Date() >= end || Task.isCancelled { break }
            guard let s = await AIScorer.score(r, wishes: search.wishes) else { continue }
            update(r.key) { $0.aiScore = s; $0.wishesHash = hash }
        }
    }

    /// Commute times for matching listings shown without one (opening the app).
    func fillCommutes(limit: Int) async {
        guard let place = search.commute else { return }
        let todo = snap.records.values.filter { $0.matches && !$0.hidden && $0.commuteKey != place.key }
            .sorted { $0.firstSeenAt > $1.firstSeenAt }.prefix(limit)
        for r in todo {
            if Task.isCancelled { break }
            guard let c = await CommuteService.commute(r.listing, place) else { continue }
            update(r.key) {
                $0.commuteMinutes = c.minutes
                $0.commuteApproximate = c.approximate
                $0.commuteKey = place.key
            }
        }
        snap = Engine.reevaluateAll(snap, catalogue: catalogue)
        persist()
    }

    nonisolated static func makeFetch(version: String) -> Fetch {
        let config = URLSessionConfiguration.ephemeral
        config.timeoutIntervalForRequest = Budget.list
        config.httpAdditionalHeaders = ["User-Agent": Identity.userAgent(version: version), "Accept-Language": "da,en;q=0.8"]
        config.requestCachePolicy = .reloadIgnoringLocalCacheData
        let session = URLSession(configuration: config)
        return { url in
            let (data, response) = try await session.data(from: url)
            let http = response as? HTTPURLResponse
            var headers: [String: String] = [:]
            for (k, v) in http?.allHeaderFields ?? [:] { headers["\(k)"] = "\(v)" }
            return HTTPResult(status: http?.statusCode ?? 0, headers: headers, body: data)
        }
    }

    // MARK: Background time (D-14)

    /// The next request is always submitted first, earliest in 15 minutes; none while paused.
    func scheduleBackground() {
        guard !paused, snap.onboarded else { return }
        let request = BGAppRefreshTaskRequest(identifier: Self.refreshIdentifier)
        request.earliestBeginDate = Date().addingTimeInterval(Budget.minimumInterval)
        do { try BGTaskScheduler.shared.submit(request) } catch { AppLog.write("Baggrundstjek ikke planlagt: \(error.localizedDescription)") }
    }

    func handleBackgroundRefresh() async {
        scheduleBackground()
        await withTaskCancellationHandler {
            await check(.background)
        } onCancel: {
            Task { @MainActor in self.cancelCheck() }
        }
    }
}
