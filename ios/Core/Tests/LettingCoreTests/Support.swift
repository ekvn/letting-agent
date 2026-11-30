import Foundation
@testable import LettingCore

/// Paths and shared data for the tests. Fixtures are read where they live (tests/fixtures/, D-18).
enum Fixture {
    static let core = URL(fileURLWithPath: #filePath).deletingLastPathComponent().deletingLastPathComponent().deletingLastPathComponent()
    static let repo = core.deletingLastPathComponent().deletingLastPathComponent()
    static let shared = repo.appendingPathComponent("tests/fixtures")
    static let own = core.appendingPathComponent("Tests/Fixtures")
    static let catalogueURL = repo.appendingPathComponent("ios/catalogue/v1/catalogue.json")

    static func text(_ path: String) -> String {
        try! String(contentsOf: shared.appendingPathComponent(path), encoding: .utf8)
    }

    static let catalogue: Catalogue = try! Catalogue.parse(Data(contentsOf: catalogueURL))
    static func source(_ id: String) -> Source { catalogue.source(id)! }
}
