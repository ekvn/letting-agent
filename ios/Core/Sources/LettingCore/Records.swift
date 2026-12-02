import Foundation

/// A listing's notification state (D-6). Set once while the listing is new; afterwards only `pending`
/// and `held` can become `posted`, so changed settings and new AI scores never give notifications.
public enum NotifyState: String, Codable, Sendable {
    /// Was already there when the user started following the landlord.
    case seeded
    /// Decided to notify; not yet confirmed by the phone.
    case pending
    /// Found in quiet hours; goes out in the summary when they end.
    case held
    case posted
    /// Did not pass the requirements, or came with a page that was changed (many new at once).
    case none
    /// Notifications were paused when it was found.
    case suppressed

    public var mayBecomePosted: Bool { self == .pending || self == .held }
}

public enum DetailState: String, Codable, Sendable { case none, fetched, failed }

public enum BoardStatus: String, Codable, CaseIterable, Sendable {
    case applied, viewing, offer, rejected

    public var title: String {
        switch self {
        case .applied: "Søgt"
        case .viewing: "Fremvisning"
        case .offer: "Tilbud"
        case .rejected: "Afslag"
        }
    }
}

/// One record per listing, shared by fetching, scoring, notifications and the screens (D-6).
public struct ListingRecord: Codable, Hashable, Sendable, Identifiable {
    public var key: String
    public var listing: Listing
    public var facts: DetailFacts?
    public var firstSeenAt: Date
    public var lastSeenAt: Date
    public var present: Bool
    public var detailState: DetailState = .none
    public var detailAttempts = 0
    /// Nil while undecided (waiting for its listing page, D-9).
    public var notifyState: NotifyState?
    public var ruleScore: Score?
    public var aiScore: Score?
    public var wishesHash: String?
    public var commuteMinutes: Int?
    public var commuteApproximate = false
    public var commuteKey: String?
    public var starred = false
    public var hidden = false
    public var boardStatus: BoardStatus?
    public var viewingAt: Date?
    /// The landlord's previous completed check when this listing was found: "kan have ligget der siden …".
    public var mayHaveAppearedSince: Date?
    /// Whether the listing passed the hard requirements, commute and score at the last evaluation.
    public var matches = false
    public var reasons: [String] = []

    public var id: String { key }

    public init(listing: Listing, now: Date) {
        key = listing.key
        self.listing = listing
        firstSeenAt = now
        lastSeenAt = now
        present = true
    }

    /// The score shown: the AI's once it has one for the current wishes, else the word score.
    public func score(wishesHash current: String) -> Score? {
        if let aiScore, wishesHash == current { return aiScore }
        return ruleScore
    }

    public var rent: Double? { facts?.rent ?? listing.rent }
    public var totalRent: Double? {
        guard let rent, let u = facts?.utilities else { return nil }
        return rent + u
    }
    public var availableFrom: String? { facts?.availableFrom ?? listing.availableFrom }
    public var place: String {
        let town = [listing.zip, listing.city].compactMap { $0 }.joined(separator: " ")
        return [listing.address ?? listing.title, town.isEmpty ? nil : town].compactMap { $0 }.joined(separator: ", ")
    }
}

/// What the user sees per landlord (spec Edge Cases).
public enum SourceOutcome: String, Codable, Sendable {
    case ok
    /// Not reached in the last check (background time ran out): never "virker ikke".
    case notChecked
    /// Did not answer within its time.
    case noResponse
    /// Answered, but nothing could be read: "virker ikke lige nu – vi retter det via kataloget".
    case broken
    /// 401/403: "udlejeren afviser automatiske tjek".
    case refused
    /// Asked us to wait (429 / 503 with Retry-After).
    case waiting
}

public struct SourceState: Codable, Hashable, Sendable {
    public var id: String
    public var lastAttemptAt: Date?
    public var lastCompletedAt: Date?
    public var outcome: SourceOutcome = .notChecked
    public var outcomeAt: Date?
    public var pausedUntil: Date?
    /// Catalogue revision when the landlord refused; retried at a higher revision or a tap (D-11).
    public var refusedRevision: Int?
    public var retryRequested = false
    public var lastNew = 0
    public var listCount = 0
    /// How many of the listings on the page are available (not reserved or let). Optional: older stores lack it.
    public var openCount: Int?
    public var lastBytes = 0
    public var lastMilliseconds = 0

    public init(id: String) { self.id = id }
}

/// Everything the app stores, written in one go (one transaction, D-6).
public struct StoreSnapshot: Codable, Sendable {
    public var records: [String: ListingRecord] = [:]
    public var sources: [String: SourceState] = [:]
    public var search = Search()
    public var onboarded = false
    public var notificationsPaused = false
    public var foundHome = false
    public var quietSummaryAt: Date?
    public var lastCheck: CheckSummary?
    /// Sites the user added themself (optional so stores saved before this field still load).
    public var userSites: [UserSite]?

    public init() {}
}

public struct CheckSummary: Codable, Hashable, Sendable {
    public var startedAt: Date
    public var finishedAt: Date
    public var trigger: CheckTrigger
    public var newMatches: Int
    public var expired: Bool
}

public enum CheckTrigger: String, Codable, Sendable { case open, pull, background, setup }

/// A landlord page the user added ("følg en hvilken som helst side").
public struct UserSite: Codable, Hashable, Sendable, Identifiable {
    public var id: String
    public var name: String
    public var url: String
    public var linkKey: String
    /// Only notify about listings whose facts could be checked against the requirements.
    public var strict: Bool
    public var added: Date

    public init(id: String, name: String, url: String, linkKey: String, strict: Bool, added: Date) {
        self.id = id; self.name = name; self.url = url; self.linkKey = linkKey; self.strict = strict; self.added = added
    }

    public var source: Source? {
        URL(string: url).map { Source.userSite(id: id, name: name, url: $0, linkKey: linkKey, strict: strict) }
    }
}
