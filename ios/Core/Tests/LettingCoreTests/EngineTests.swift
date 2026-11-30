import Foundation
import Testing
@testable import LettingCore

/// A fake landlord site: a list of cards and listing pages, answers set per test.
final class FakeSite: @unchecked Sendable {
    let lock = NSLock()
    var cards: [(id: String, rent: Int)] = []
    var listStatus = 200
    var listHeaders: [String: String] = [:]
    var detailFails: Set<String> = []
    var listDelay: TimeInterval = 0
    var requests: [String] = []

    var catalogue: Catalogue {
        let json = """
        {"schema":1,"revision":1,"sources":[{"id":"t","landlord":"Test","website":"https://t.dk","list":{"type":"html","url":"https://t.dk/list",
        "item_selector":"div.card","fields":{"id":{"attr":"data-id"},"url":{"selector":"a","attr":"href"},"address":{"selector":".a","text":true},
        "zip":{"attr":"data-zip"},"m2":{"attr":"data-m2"},"rent":{"attr":"data-rent"}}},
        "detail":{"type":"text_regex","fields":{"utilities":{"sum_regex":["Aconto ([\\\\d.,]+) kr"]},"description":{"regex":"Om boligen (.*?) Slut"}}}}]}
        """
        return try! Catalogue.parse(Data(json.utf8))
    }

    var fetch: Fetch {
        { [self] url in
            lock.withLock { requests.append(url.absoluteString) }
            if url.path == "/list" {
                if listDelay > 0 { try await Task.sleep(nanoseconds: UInt64(listDelay * 1e9)) }
                let html = lock.withLock {
                    cards.map { "<div class=\"card\" data-id=\"\($0.id)\" data-zip=\"2200\" data-m2=\"60\" data-rent=\"\($0.rent)\"><a href=\"/b/\($0.id)\">x</a><p class=\"a\">Vej \($0.id)</p></div>" }.joined()
                }
                return HTTPResult(status: listStatus, headers: listHeaders, body: Data(html.utf8))
            }
            let id = url.lastPathComponent
            if lock.withLock({ detailFails.contains(id) }) { return HTTPResult(status: 500, body: Data()) }
            return HTTPResult(status: 200, body: Data("<main><p>Om boligen Lys lejlighed med altan Slut</p><p>Aconto 900 kr</p></main>".utf8))
        }
    }
}

@Suite struct EngineTests {
    let tz = TimeZone(identifier: "Europe/Copenhagen")!
    let noon = ISO8601DateFormatter().date(from: "2026-12-01T11:00:00Z")!

    func snapshot() -> StoreSnapshot {
        var s = StoreSnapshot()
        s.search.followed = ["t"]
        s.search.maxRent = 15000
        s.search.notify.quietEnabled = false
        return s
    }

    func run(_ site: FakeSite, _ snap: StoreSnapshot, at now: Date, commute: CommuteFunction? = nil) async -> Engine.Outcome {
        await Engine.check(catalogue: site.catalogue, snapshot: snap, trigger: .open, start: now, timeZone: tz, fetch: site.fetch,
                           commute: commute, clock: { now })
    }

    @Test func firstCheckSeedsThenANewListingGivesOneNotification() async {
        let site = FakeSite()
        site.cards = [("1", 10000), ("2", 12000)]
        var out = await run(site, snapshot(), at: noon)
        #expect(out.toPost.isEmpty)
        #expect(out.snapshot.records.values.allSatisfy { $0.notifyState == .seeded })
        #expect(out.snapshot.records["t:1"]?.matches == true) // shown under "Var der allerede"
        #expect(out.snapshot.records["t:1"]?.ruleScore != nil)
        #expect(!site.requests.contains { $0.contains("/b/") }) // no listing pages when seeding

        site.cards.append(("3", 11000))
        site.cards.append(("4", 20000)) // too expensive
        out = await run(site, out.snapshot, at: noon.addingTimeInterval(16 * 60))
        #expect(out.toPost == ["t:3"])
        let r = out.snapshot.records["t:3"]!
        #expect(r.notifyState == .pending && r.facts?.utilities == 900 && r.detailState == .fetched)
        #expect(out.snapshot.records["t:4"]?.notifyState == NotifyState.none)
        #expect(r.mayHaveAppearedSince == noon)

        // Posted; then the user changes the search: no notification state changes and nothing new to post.
        var snap = out.snapshot
        Delivery.markPosted(out.toPost, in: &snap)
        snap.search.maxRent = 30000
        snap = Engine.reevaluateAll(snap, catalogue: site.catalogue)
        #expect(snap.records["t:4"]?.matches == true)
        out = await run(site, snap, at: noon.addingTimeInterval(32 * 60))
        #expect(out.toPost.isEmpty)
        #expect(out.snapshot.records["t:4"]?.notifyState == NotifyState.none)
        #expect(out.snapshot.records["t:3"]?.notifyState == .posted)
    }

    @Test func fifteenMinutesBetweenChecksOfOneLandlord() async {
        let site = FakeSite()
        site.cards = [("1", 10000)]
        let out = await run(site, snapshot(), at: noon)
        let before = site.requests.count
        let again = await run(site, out.snapshot, at: noon.addingTimeInterval(14 * 60))
        #expect(site.requests.count == before)
        #expect(again.checked.isEmpty)
    }

    @Test func manyNewAtOnceAreSeenWithoutNotifications() async {
        let site = FakeSite()
        site.cards = [("1", 10000), ("2", 10000)]
        let first = await run(site, snapshot(), at: noon)
        site.cards = (10..<20).map { ("\($0)", 10000) }
        let out = await run(site, first.snapshot, at: noon.addingTimeInterval(16 * 60))
        #expect(out.toPost.isEmpty)
        #expect(out.snapshot.records["t:10"]?.notifyState == NotifyState.none)
        #expect(!site.requests.contains { $0.contains("/b/") })
        // The listings that went away are kept, so they are the same listing if they come back.
        #expect(out.snapshot.records["t:1"]?.present == false)
    }

    @Test func aListingPageThatFailsTwiceIsJudgedWithoutBeingRejected() async {
        let site = FakeSite()
        site.cards = [("1", 10000)]
        var snap = await run(site, snapshot(), at: noon).snapshot
        snap.search.maxTotalRent = 14000
        site.cards.append(("2", 10000))
        site.detailFails = ["2"]
        var out = await run(site, snap, at: noon.addingTimeInterval(16 * 60))
        #expect(out.toPost.isEmpty)
        #expect(out.snapshot.records["t:2"]?.notifyState == nil)
        #expect(out.snapshot.records["t:2"]?.detailAttempts == 1)
        out = await run(site, out.snapshot, at: noon.addingTimeInterval(32 * 60))
        #expect(out.snapshot.records["t:2"]?.detailAttempts == 2)
        #expect(out.toPost == ["t:2"])
    }

    @Test func quietHoursHoldAndPauseSuppresses() async {
        let site = FakeSite()
        site.cards = [("1", 10000)]
        var snap = await run(site, snapshot(), at: noon).snapshot
        snap.search.notify.quietEnabled = true
        snap.search.notify.quietStart = "12:00" // noon UTC is 12:00 in Copenhagen
        snap.search.notify.quietEnd = "13:00"
        site.cards.append(("2", 10000))
        var out = await run(site, snap, at: noon.addingTimeInterval(16 * 60))
        #expect(out.toPost.isEmpty)
        #expect(out.snapshot.records["t:2"]?.notifyState == .held)
        snap = out.snapshot
        snap.quietSummaryAt = noon.addingTimeInterval(3600)
        Delivery.releaseHeld(&snap, now: noon.addingTimeInterval(1800))
        #expect(snap.records["t:2"]?.notifyState == .held)
        var paused = snap
        Delivery.pause(&paused)
        #expect(paused.records["t:2"]?.notifyState == .suppressed && paused.quietSummaryAt == nil)
        Delivery.releaseHeld(&snap, now: noon.addingTimeInterval(3601))
        #expect(snap.records["t:2"]?.notifyState == .posted)

        snap.notificationsPaused = true
        snap.search.notify.quietEnabled = false
        site.cards.append(("3", 10000))
        out = await run(site, snap, at: noon.addingTimeInterval(80 * 60))
        #expect(out.toPost.isEmpty)
        #expect(out.snapshot.records["t:3"]?.notifyState == .suppressed)
    }

    @Test func waitRefuseAndEmptyPages() async {
        let site = FakeSite()
        site.cards = [("1", 10000)]
        let base = await run(site, snapshot(), at: noon).snapshot

        site.listStatus = 429
        site.listHeaders = ["Retry-After": "7200"]
        var out = await run(site, base, at: noon.addingTimeInterval(16 * 60))
        #expect(out.snapshot.sources["t"]?.outcome == .waiting)
        #expect(out.snapshot.sources["t"]?.pausedUntil == noon.addingTimeInterval(16 * 60 + 7200))
        #expect(Engine.dueSources(site.catalogue, out.snapshot, now: noon.addingTimeInterval(60 * 60)).isEmpty)

        site.listStatus = 403
        site.listHeaders = [:]
        out = await run(site, base, at: noon.addingTimeInterval(16 * 60))
        #expect(out.snapshot.sources["t"]?.outcome == .refused)
        #expect(Engine.dueSources(site.catalogue, out.snapshot, now: noon.addingTimeInterval(5 * 3600)).isEmpty)
        var retry = out.snapshot
        retry.sources["t"]?.retryRequested = true
        #expect(Engine.dueSources(site.catalogue, retry, now: noon.addingTimeInterval(5 * 3600)).count == 1)

        site.listStatus = 200
        site.cards = []
        out = await run(site, base, at: noon.addingTimeInterval(16 * 60))
        #expect(out.snapshot.sources["t"]?.outcome == .broken)
        #expect(out.snapshot.records["t:1"]?.present == true) // not marked as gone
    }

    @Test func aSlowLandlordHitsItsLimit() async {
        let site = FakeSite()
        site.cards = [("1", 10000)]
        site.listDelay = 30
        let start = Date()
        let out = await Engine.check(catalogue: site.catalogue, snapshot: snapshot(), trigger: .background, start: start, timeZone: tz,
                                     fetch: site.fetch, commute: nil, clock: { Date() })
        #expect(out.snapshot.sources["t"]?.outcome == .noResponse)
        #expect(Date().timeIntervalSince(start) < 12)
    }

    @Test func commuteOverTheLimitStopsTheNotification() async {
        let site = FakeSite()
        site.cards = [("1", 10000)]
        var snap = await run(site, snapshot(), at: noon).snapshot
        snap.search.commute = Commute(name: "Arbejde", latitude: 55.68, longitude: 12.57, mode: .cycling, maxMinutes: 20)
        site.cards += [("2", 10000), ("3", 10000)]
        let out = await run(site, snap, at: noon.addingTimeInterval(16 * 60)) { listing, _ in
            CommuteResult(minutes: listing.id == "2" ? 35 : nil, approximate: false)
        }
        #expect(out.snapshot.records["t:2"]?.notifyState == NotifyState.none)
        #expect(out.snapshot.records["t:2"]?.reasons.contains("pendlertid 35 min er over 20 min") == true)
        // Unknown commute: notified as if there were no limit.
        #expect(out.toPost == ["t:3"])
    }

    @Test func interruptedAfterEachStepGivesAtMostOneNotification() async {
        let site = FakeSite()
        site.cards = [("1", 10000)]
        let seeded = await run(site, snapshot(), at: noon).snapshot
        site.cards.append(("2", 10000))
        let out = await run(site, seeded, at: noon.addingTimeInterval(16 * 60))
        let saved = out.snapshot // step 1: saved as pending

        // Stopped before sending: the reconcile finds nothing at the phone and sends it.
        var r = Delivery.reconcile(saved, known: [])
        #expect(r.repost == ["t:2"] && r.posted.isEmpty)
        // Stopped after sending, before marking: the phone has it, so it is only marked.
        r = Delivery.reconcile(saved, known: ["listing:t:2"])
        #expect(r.posted == ["t:2"] && r.repost.isEmpty)
        var marked = saved
        Delivery.markPosted(r.posted, in: &marked)
        // A later check never posts it again.
        let later = await run(site, marked, at: noon.addingTimeInterval(32 * 60))
        #expect(later.toPost.isEmpty)
        #expect(Delivery.reconcile(later.snapshot, known: []).repost.isEmpty)
    }
}
