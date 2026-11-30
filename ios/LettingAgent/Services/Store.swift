import Foundation
import LettingCore

/// The user's data: one file in the app's own Application Support folder, written in one atomic step
/// (one transaction, D-6, D-20). Nothing is synced or sent anywhere.
struct Store {
    let folder: URL

    init() {
        let base = FileManager.default.urls(for: .applicationSupportDirectory, in: .userDomainMask)[0]
        folder = base.appendingPathComponent("LettingAgent", isDirectory: true)
        try? FileManager.default.createDirectory(at: folder, withIntermediateDirectories: true)
    }

    private var snapshotURL: URL { folder.appendingPathComponent("store.json") }
    private var catalogueURL: URL { folder.appendingPathComponent("catalogue-last-working.json") }

    func load() -> StoreSnapshot {
        guard let data = try? Data(contentsOf: snapshotURL) else { return StoreSnapshot() }
        return (try? JSONDecoder().decode(StoreSnapshot.self, from: data)) ?? StoreSnapshot()
    }

    /// Atomic: the file is either the old or the new snapshot, never half of one.
    func save(_ snap: StoreSnapshot) {
        do {
            let data = try JSONEncoder().encode(snap)
            try data.write(to: snapshotURL, options: [.atomic, .completeFileProtectionUntilFirstUserAuthentication])
        } catch {
            AppLog.write("Kunne ikke gemme: \(error)")
        }
    }

    func lastWorkingCatalogue() -> Data? { try? Data(contentsOf: catalogueURL) }
    func saveCatalogue(_ data: Data) { try? data.write(to: catalogueURL, options: .atomic) }

    /// Deletes everything the app has stored (Indstillinger › Slet alle data).
    func deleteAll() {
        try? FileManager.default.removeItem(at: snapshotURL)
        try? FileManager.default.removeItem(at: catalogueURL)
    }

    static var bundledCatalogue: Data {
        guard let url = Bundle.main.url(forResource: "catalogue", withExtension: "json"), let data = try? Data(contentsOf: url) else { return Data() }
        return data
    }
}

/// A short local log of checks, shown under Indstillinger › Tjek. Never sent anywhere.
enum AppLog {
    nonisolated(unsafe) private static var lines: [String] = []
    nonisolated private static let lock = NSLock()

    nonisolated static func write(_ line: String) {
        let f = DateFormatter()
        f.dateFormat = "dd/MM HH:mm:ss"
        lock.withLock {
            lines.append("\(f.string(from: Date()))  \(line)")
            if lines.count > 300 { lines.removeFirst(lines.count - 300) }
        }
    }

    nonisolated static var all: [String] { lock.withLock { lines } }
}
