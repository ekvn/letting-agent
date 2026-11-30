// swift-tools-version: 6.2
// LettingCore: all business logic of the Letting Agent iOS app (catalogue, reading pages, filters,
// price check, word score, notification rules, polite fetching). Foundation + SwiftSoup only, so it
// is tested on the Mac with `swift test` against the shared fixtures in ../../tests/fixtures.
import PackageDescription

let package = Package(
    name: "LettingCore",
    defaultLocalization: "da",
    platforms: [.iOS(.v26), .macOS(.v26)],
    products: [.library(name: "LettingCore", targets: ["LettingCore"])],
    dependencies: [
        .package(url: "https://github.com/scinfu/SwiftSoup.git", exact: "2.9.6"),
    ],
    targets: [
        .target(name: "LettingCore", dependencies: ["SwiftSoup"]),
        .testTarget(name: "LettingCoreTests", dependencies: ["LettingCore"]),
    ]
)
