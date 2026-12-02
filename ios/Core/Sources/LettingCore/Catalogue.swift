import Foundation
import SwiftSoup

/// The app's own public catalogue of landlords (ios/catalogue/v1/catalogue.json), maintained by hand.
/// Grammar and acceptance rules: docs/features/native-ios-rental-app/feature-implementation-plan.md
/// ("Katalogets kontrakt") and decision D-3. A file is all-or-nothing: one bad source rejects the file.
public struct Catalogue: Sendable {
    public static let schemaVersion = 1
    /// Where the app fetches newer revisions. `v1` is the schema's major version.
    public static let remoteURL = URL(string: "https://raw.githubusercontent.com/ekvn/letting-agent/main/ios/catalogue/v1/catalogue.json")!

    public let schema: Int
    public let revision: Int
    public let published: String
    public let sources: [Source]

    public func source(_ id: String) -> Source? { sources.first { $0.id == id } }

    /// Parses and validates a catalogue file. Throws `CatalogueError` for anything the app cannot use.
    public static func parse(_ data: Data) throws -> Catalogue {
        guard let root = try? JSONSerialization.jsonObject(with: data) as? [String: Any] else { throw CatalogueError.invalid("ikke gyldig JSON") }
        guard let schema = root["schema"] as? Int, !JSON.isBool(root["schema"]) else { throw CatalogueError.invalid("schema mangler") }
        guard schema == schemaVersion else { throw CatalogueError.unknownSchema(schema) }
        guard let revision = root["revision"] as? Int, !JSON.isBool(root["revision"]) else { throw CatalogueError.invalid("revision mangler") }
        guard let raw = root["sources"] as? [[String: Any]] else { throw CatalogueError.invalid("sources mangler") }
        guard raw.count <= Limits.maxSources else { throw CatalogueError.invalid("for mange kilder") }
        var seen = Set<String>()
        var sources: [Source] = []
        for (index, s) in raw.enumerated() {
            let source = try Source.parse(s, index: index)
            guard seen.insert(source.id).inserted else { throw CatalogueError.invalid("kilde-id \(source.id) gentaget") }
            sources.append(source)
        }
        return Catalogue(schema: schema, revision: revision, published: root["published"] as? String ?? "", sources: sources)
    }

    /// Which catalogue the app should use: the newer of a fetched file and the current one, never an older
    /// or broken file (D-3). Returns nil when the candidate should be ignored.
    public static func accept(_ candidate: Data, over current: Catalogue?) -> Catalogue? {
        guard let parsed = try? parse(candidate) else { return nil }
        if let current, parsed.revision <= current.revision { return nil }
        return parsed
    }

    /// Bounds that keep a mistaken or hostile file from steering every phone (R5).
    public enum Limits {
        public static let maxSources = 60
        public static let maxPattern = 400
        public static let maxSelector = 200
        public static let maxFields = 20
    }
}

public enum CatalogueError: Error, Equatable, CustomStringConvertible {
    case invalid(String)
    case unknownSchema(Int)
    case source(String, String)

    public var description: String {
        switch self {
        case .invalid(let why): "Ugyldigt katalog: \(why)"
        case .unknownSchema(let v): "Ukendt katalogskema \(v)"
        case .source(let id, let why): "Kilde \(id): \(why)"
        }
    }
}

public struct Localized: Sendable, Hashable {
    public let da: String
    public let en: String
    public func text(english: Bool) -> String { english && !en.isEmpty ? en : da }
}

public struct Source: Sendable, Identifiable {
    public let id: String
    public let landlord: String
    public let website: URL
    public let area: Localized
    public let description: Localized
    public let minIntervalMinutes: Int?
    public let list: ListRule
    public let detail: DetailRule?
    /// Listings without a page of their own are only notified when their facts could be checked.
    public var strict = false
    /// Added by the user on this phone, not from the catalogue.
    public var userAdded = false

    /// The host requests go to; listing pages must stay on the same site (R5).
    public var host: String { list.url.host() ?? "" }

    /// Minimum minutes between two checks of this landlord from one phone (D-8): never under 15.
    public var intervalMinutes: Int { max(15, minIntervalMinutes ?? 15) }

    static func parse(_ s: [String: Any], index: Int) throws -> Source {
        guard let id = s["id"] as? String, id.range(of: "^[a-z0-9][a-z0-9-]{0,40}$", options: .regularExpression) != nil else {
            throw CatalogueError.source("#\(index)", "id mangler eller er ugyldigt")
        }
        func fail(_ why: String) -> CatalogueError { .source(id, why) }
        guard let landlord = s["landlord"] as? String, !landlord.isEmpty else { throw fail("landlord mangler") }
        guard let website = (s["website"] as? String).flatMap(URL.init(string:)), website.scheme == "https", website.host() != nil else {
            throw fail("website skal være https")
        }
        func localized(_ key: String) -> Localized {
            let d = s[key] as? [String: Any]
            return Localized(da: d?["da"] as? String ?? "", en: d?["en"] as? String ?? "")
        }
        guard let listRaw = s["list"] as? [String: Any] else { throw fail("list mangler") }
        let list = try ListRule.parse(listRaw, fail: fail)
        guard Source.sameSite(list.url, website) else { throw fail("list.url er ikke på udlejerens hjemmeside") }
        let detail = try (s["detail"] as? [String: Any]).map { try DetailRule.parse($0, fail: fail) }
        let interval = s["min_interval_minutes"] as? Int
        return Source(id: id, landlord: landlord, website: website, area: localized("area"), description: localized("description"),
                      minIntervalMinutes: interval, list: list, detail: detail)
    }

    /// The registrable part of a host, roughly: the last two labels ("udlejning.cej.dk" -> "cej.dk").
    static func site(_ host: String) -> String {
        host.lowercased().split(separator: ".").suffix(2).joined(separator: ".")
    }

    public static func sameSite(_ a: URL, _ b: URL) -> Bool {
        guard let ha = a.host(), let hb = b.host() else { return false }
        return site(ha) == site(hb)
    }
}

// MARK: - List rules

public enum ListField: String, CaseIterable, Sendable {
    case id, url, title, address, zip, city, m2, rooms, rent, available_from, status, status_detail, images
}

public struct HTMLRule: Sendable {
    public let selector: String?
    public let attr: String?
    public let text: Bool
    public let regex: NSRegularExpression?
    public let all: Bool
}

public enum ListRule: Sendable {
    case html(url: URL, itemSelector: String, fields: [ListField: HTMLRule], skipWhen: [ListField: NSRegularExpression], openWhen: [ListField: String?])
    case json(url: URL, remixDeferred: Bool, itemsPath: String?, urlTemplate: String?, fields: [ListField: String], openWhen: [ListField: String?])
    /// Any page with links to listings: the links that share `linkKey` are the listings, and the facts are
    /// guessed from the text around each link (AutoReader). Used for sites the user adds themself.
    case auto(url: URL, linkKey: String)

    public var url: URL {
        switch self {
        case .html(let url, _, _, _, _), .json(let url, _, _, _, _, _), .auto(let url, _): url
        }
    }

    public var openWhen: [ListField: String?] {
        switch self {
        case .html(_, _, _, _, let o), .json(_, _, _, _, _, let o): o
        case .auto: [:]
        }
    }

    static func parse(_ l: [String: Any], fail: (String) -> CatalogueError) throws -> ListRule {
        guard let url = (l["url"] as? String).flatMap(URL.init(string:)), url.scheme == "https" else { throw fail("list.url skal være https") }
        if l["type"] as? String == "auto" {
            guard let key = l["link_key"] as? String, key.hasPrefix("/"), key.count <= Catalogue.Limits.maxSelector else { throw fail("link_key mangler") }
            return .auto(url: url, linkKey: key)
        }
        guard let rawFields = l["fields"] as? [String: Any], !rawFields.isEmpty, rawFields.count <= Catalogue.Limits.maxFields else {
            throw fail("list.fields mangler")
        }
        guard rawFields["id"] != nil else { throw fail("list.fields.id mangler") }
        var openWhen: [ListField: String?] = [:]
        for (k, v) in l["open_when"] as? [String: Any] ?? [:] {
            guard let key = ListField(rawValue: k) else { throw fail("ukendt felt \(k) i open_when") }
            if v is NSNull { openWhen[key] = .some(nil) } else if let s = v as? String { openWhen[key] = .some(s) } else { throw fail("open_when.\(k) skal være tekst eller null") }
        }
        switch l["type"] as? String {
        case "html":
            guard let item = l["item_selector"] as? String else { throw fail("item_selector mangler") }
            try validSelector(item, fail: fail)
            var fields: [ListField: HTMLRule] = [:]
            for (k, v) in rawFields {
                guard let key = ListField(rawValue: k) else { continue } // unknown fields are ignored
                guard let r = v as? [String: Any] else { throw fail("felt \(k) skal være et objekt") }
                let selector = r["selector"] as? String
                if let selector { try validSelector(selector, fail: fail) }
                let attr = r["attr"] as? String
                let text = r["text"] as? Bool ?? false
                guard (attr != nil) != text else { throw fail("felt \(k) skal have præcis én af attr og text") }
                let regex = try (r["regex"] as? String).map { try validRegex($0, caseInsensitive: true, fail: fail) }
                fields[key] = HTMLRule(selector: selector, attr: attr, text: text, regex: regex, all: r["all"] as? Bool ?? false)
            }
            var skip: [ListField: NSRegularExpression] = [:]
            for (k, v) in l["skip_when"] as? [String: Any] ?? [:] {
                guard let key = ListField(rawValue: k), let p = v as? String else { throw fail("skip_when.\(k) er ugyldig") }
                skip[key] = try validRegex(p, caseInsensitive: true, fail: fail)
            }
            return .html(url: url, itemSelector: item, fields: fields, skipWhen: skip, openWhen: openWhen)
        case "json":
            let format = l["format"] as? String ?? "json"
            guard format == "json" || format == "remix-deferred" else { throw fail("ukendt format \(format)") }
            var fields: [ListField: String] = [:]
            for (k, v) in rawFields {
                guard let key = ListField(rawValue: k) else { continue }
                guard let p = v as? String, !p.isEmpty else { throw fail("felt \(k) skal være en sti") }
                fields[key] = p
            }
            let template = l["url_template"] as? String
            if let template, !(template.hasPrefix("https://") && template.contains("{id}")) { throw fail("url_template skal være https og have {id}") }
            if let template, let t = URL(string: template.replacingOccurrences(of: "{id}", with: "x")), !Source.sameSite(t, url) {
                throw fail("url_template er ikke på udlejerens hjemmeside")
            }
            return .json(url: url, remixDeferred: format == "remix-deferred", itemsPath: l["items_path"] as? String, urlTemplate: template,
                         fields: fields, openWhen: openWhen)
        default:
            throw fail("ukendt list.type")
        }
    }
}

// MARK: - Detail rules

public enum DetailField: String, CaseIterable, Sendable {
    case description, rent, utilities, available_from
    /// For landlords whose list does not show them (added in catalogue revision 2; older apps ignore them).
    case zip, m2
}

public enum TextRule: @unchecked Sendable {
    case single(NSRegularExpression, number: Bool, date: Bool)
    case sum([NSRegularExpression], zeroIf: NSRegularExpression?, directIf: NSRegularExpression?)
}

public enum EmbeddedRule: Sendable {
    case paths([String])
    case sum(path: String, value: String?)
}

public enum DetailRule: Sendable {
    /// `rawSource`: the patterns run on the page's HTML source (e.g. data in a script) instead of its visible text.
    case textRegex(container: String?, remove: [String], fields: [DetailField: TextRule], rawSource: Bool = false)
    case embeddedJSON(marker: String, root: [String], fields: [DetailField: EmbeddedRule])

    static func parse(_ d: [String: Any], fail: (String) -> CatalogueError) throws -> DetailRule {
        let rawFields = d["fields"] as? [String: Any] ?? [:]
        switch d["type"] as? String {
        case "text_regex":
            let container = d["container"] as? String
            if let container { try validSelector(container, fail: fail) }
            let remove = d["remove"] as? [String] ?? []
            for r in remove { try validSelector(r, fail: fail) }
            var fields: [DetailField: TextRule] = [:]
            for (k, v) in rawFields {
                guard let key = DetailField(rawValue: k) else { continue }
                guard let r = v as? [String: Any] else { throw fail("detail.\(k) skal være et objekt") }
                if let sums = r["sum_regex"] as? [String] {
                    let res = try sums.map { try validRegex($0, caseInsensitive: false, fail: fail) }
                    let zero = try (r["zero_if"] as? String).map { try validRegex($0, caseInsensitive: false, fail: fail) }
                    let direct = try (r["direct_if"] as? String).map { try validRegex($0, caseInsensitive: false, fail: fail) }
                    fields[key] = .sum(res, zeroIf: zero, directIf: direct)
                } else if let p = r["regex"] as? String {
                    fields[key] = .single(try validRegex(p, caseInsensitive: false, fail: fail), number: r["number"] as? Bool ?? false, date: r["date"] as? Bool ?? false)
                } else {
                    throw fail("detail.\(k) mangler regex")
                }
            }
            return .textRegex(container: container, remove: remove, fields: fields, rawSource: d["source"] as? String == "html")
        case "embedded_json":
            guard let marker = d["marker"] as? String, !marker.isEmpty else { throw fail("detail.marker mangler") }
            var fields: [DetailField: EmbeddedRule] = [:]
            for (k, v) in rawFields {
                guard let key = DetailField(rawValue: k) else { continue }
                if let p = v as? String { fields[key] = .paths([p]) }
                else if let ps = v as? [String], !ps.isEmpty { fields[key] = .paths(ps) }
                else if let o = v as? [String: Any], let sum = o["sum"] as? String { fields[key] = .sum(path: sum, value: o["value"] as? String) }
                else { throw fail("detail.\(k) er ugyldig") }
            }
            return .embeddedJSON(marker: marker, root: d["root"] as? [String] ?? [], fields: fields)
        default:
            throw fail("ukendt detail.type")
        }
    }
}

private func validRegex(_ pattern: String, caseInsensitive: Bool, fail: (String) -> CatalogueError) throws -> NSRegularExpression {
    guard pattern.count <= Catalogue.Limits.maxPattern else { throw fail("mønster for langt") }
    do { return try Text.regex(pattern, caseInsensitive: caseInsensitive) } catch { throw fail("mønster kan ikke bruges: \(pattern)") }
}

private func validSelector(_ selector: String, fail: (String) -> CatalogueError) throws {
    guard !selector.isEmpty, selector.count <= Catalogue.Limits.maxSelector else { throw fail("selektor mangler eller er for lang") }
    do { _ = try SwiftSoup.parse("<p></p>").select(selector) } catch { throw fail("selektor kan ikke bruges: \(selector)") }
}
