import Foundation

/// A response from a landlord's site, as the engine needs it.
public struct HTTPResult: Sendable {
    public var status: Int
    public var headers: [String: String]
    public var body: Data

    public init(status: Int, headers: [String: String] = [:], body: Data) {
        self.status = status
        self.headers = headers
        self.body = body
    }

    public func header(_ name: String) -> String? {
        headers.first { $0.key.caseInsensitiveCompare(name) == .orderedSame }?.value
    }

    public var text: String {
        String(data: body, encoding: .utf8) ?? String(decoding: body, as: UTF8.self)
    }
}

/// Fetches one URL. The app gives URLSession; tests give fixtures. Time limits are applied by the engine.
public typealias Fetch = @Sendable (URL) async throws -> HTTPResult

/// The user agent for every request (D-17).
public enum Identity {
    public static func userAgent(version: String) -> String {
        "LettingAgent-iOS/\(version) (+https://github.com/ekvn/letting-agent)"
    }
}

/// Time limits for one check (D-7), in seconds.
public enum Budget {
    public static let check: TimeInterval = 25
    public static let reserve: TimeInterval = 5
    public static let perSource: TimeInterval = 12
    public static let list: TimeInterval = 10
    public static let detail: TimeInterval = 5
    public static let catalogue: TimeInterval = 4
    /// At least this much left before the AI runs after the notifications (D-13).
    public static let aiMinimum: TimeInterval = 8
    public static let detailsPerSource = 5
    public static let minimumInterval: TimeInterval = 15 * 60
}

/// A pause a site asked for (worker/src/backoff.ts): 429, or 503 with Retry-After.
public enum Backoff {
    static let minSeconds = 60.0
    static let maxSeconds = 6 * 3600.0
    static let default429 = 15 * 60.0

    /// Seconds from a Retry-After header ("3600" or an HTTP date), or nil.
    public static func retryAfter(_ header: String?, now: Date) -> Double? {
        guard let v = header?.trimmingCharacters(in: .whitespaces), !v.isEmpty else { return nil }
        if v.allSatisfy(\.isNumber) { return Double(v) }
        let f = DateFormatter()
        f.locale = Locale(identifier: "en_US_POSIX")
        f.timeZone = TimeZone(identifier: "GMT")
        f.dateFormat = "EEE, dd MMM yyyy HH:mm:ss zzz"
        guard let at = f.date(from: v) else { return nil }
        return max(0, (at.timeIntervalSince(now)).rounded())
    }

    /// The pause this response asks for, in seconds (clamped), or nil when it does not ask for one.
    public static func pause(for r: HTTPResult, now: Date) -> Double? {
        guard r.status == 429 || r.status == 503 else { return nil }
        let asked = retryAfter(r.header("Retry-After"), now: now)
        guard let seconds = asked ?? (r.status == 429 ? default429 : nil) else { return nil }
        return min(maxSeconds, max(minSeconds, seconds))
    }
}

public struct TimeoutError: Error {}

/// Runs `work` and gives up after `seconds` (a total time, so a slow transfer is stopped too).
public func withTimeout<T: Sendable>(_ seconds: TimeInterval, _ work: @escaping @Sendable () async throws -> T) async throws -> T {
    guard seconds > 0 else { throw TimeoutError() }
    return try await withThrowingTaskGroup(of: T.self) { group in
        group.addTask { try await work() }
        group.addTask {
            try await Task.sleep(nanoseconds: UInt64(seconds * 1_000_000_000))
            throw TimeoutError()
        }
        defer { group.cancelAll() }
        guard let first = try await group.next() else { throw TimeoutError() }
        return first
    }
}

/// One request at a time per host (D-7).
actor HostGate {
    private var busy: Set<String> = []
    private var waiting: [String: [CheckedContinuation<Void, Never>]] = [:]

    func acquire(_ host: String) async {
        if !busy.contains(host) {
            busy.insert(host)
            return
        }
        await withCheckedContinuation { waiting[host, default: []].append($0) }
    }

    func release(_ host: String) {
        if var queue = waiting[host], !queue.isEmpty {
            let next = queue.removeFirst()
            waiting[host] = queue
            next.resume()
        } else {
            busy.remove(host)
        }
    }

    func run<T: Sendable>(_ host: String, _ work: @Sendable () async throws -> T) async throws -> T {
        await acquire(host)
        do {
            let result = try await work()
            release(host)
            return result
        } catch {
            release(host)
            throw error
        }
    }
}
