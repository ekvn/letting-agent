import Foundation
import SwiftSoup

/// One listing as read from a landlord's list page. Ported from worker/src/adapters.ts (normalize).
public struct Listing: Codable, Hashable, Sendable {
    public var sourceId: String
    public var landlord: String
    public var id: String
    public var url: String
    public var title: String?
    public var address: String?
    public var zip: String?
    public var city: String?
    public var m2: Double?
    public var rooms: Double?
    public var rent: Double?
    public var availableFrom: String?
    public var status: String?
    public var statusDetail: String?
    public var images: [String]
    public var open: Bool

    public var key: String { "\(sourceId):\(id)" }

    public init(sourceId: String, landlord: String, id: String, url: String, title: String? = nil, address: String? = nil, zip: String? = nil,
                city: String? = nil, m2: Double? = nil, rooms: Double? = nil, rent: Double? = nil, availableFrom: String? = nil,
                status: String? = nil, statusDetail: String? = nil, images: [String] = [], open: Bool = true) {
        self.sourceId = sourceId; self.landlord = landlord; self.id = id; self.url = url; self.title = title; self.address = address
        self.zip = zip; self.city = city; self.m2 = m2; self.rooms = rooms; self.rent = rent; self.availableFrom = availableFrom
        self.status = status; self.statusDetail = statusDetail; self.images = images; self.open = open
    }
}

/// Facts read from a listing's own page (worker/src/detail.ts + agent/detail.py).
public struct DetailFacts: Codable, Hashable, Sendable {
    public var description: String?
    public var rent: Double?
    public var utilities: Double?
    /// No aconto: heating and water are paid straight to the supplier, so the total is unknown.
    public var utilitiesDirect: Bool = false
    public var availableFrom: String?
    public var zip: String?
    public var m2: Double?

    public init(description: String? = nil, rent: Double? = nil, utilities: Double? = nil, utilitiesDirect: Bool = false, availableFrom: String? = nil,
                zip: String? = nil, m2: Double? = nil) {
        self.description = description; self.rent = rent; self.utilities = utilities; self.utilitiesDirect = utilitiesDirect
        self.availableFrom = availableFrom; self.zip = zip; self.m2 = m2
    }
}

public enum ListReader {
    typealias Raw = [ListField: Any]

    /// Every listing on a list page, normalized, without parking spaces and the like (skip_when).
    public static func listings(_ body: String, source: Source) throws -> [Listing] {
        let raws: [Raw]
        switch source.list {
        case .html(_, let item, let fields, _, _): raws = try htmlItems(body, itemSelector: item, fields: fields)
        case .json(_, let remix, let itemsPath, _, let fields, _): raws = try jsonItems(body, remixDeferred: remix, itemsPath: itemsPath, fields: fields)
        case .auto(let url, let key): return try AutoReader.listings(body, pageURL: url, linkKey: key, source: source)
        }
        var skipWhen: [ListField: NSRegularExpression] = [:]
        if case .html(_, _, _, let skip, _) = source.list { skipWhen = skip }
        return raws.compactMap { normalize($0, source: source) }.filter { !skipped($0, skipWhen) }
    }

    // MARK: JSON

    /// A Remix `text/remix-deferred` body: a JSON object on the first line, then `data:{...}` lines.
    public static func parseRemixDeferred(_ body: String) throws -> [String: Any] {
        let lines = body.split(separator: "\n").map(String.init).filter { !$0.trimmingCharacters(in: .whitespaces).isEmpty }
        guard let first = lines.first else { throw ReadError.emptyBody }
        guard var result = try JSONSerialization.jsonObject(with: Data(first.utf8)) as? [String: Any] else { throw ReadError.emptyBody }
        for line in lines.dropFirst() where line.hasPrefix("data:") {
            if let more = try JSONSerialization.jsonObject(with: Data(line.dropFirst(5).utf8)) as? [String: Any] {
                result.merge(more) { _, new in new }
            }
        }
        return result
    }

    private static func jsonItems(_ body: String, remixDeferred: Bool, itemsPath: String?, fields: [ListField: String]) throws -> [Raw] {
        let doc: Any = remixDeferred ? try parseRemixDeferred(body) : try JSONSerialization.jsonObject(with: Data(body.utf8), options: [.fragmentsAllowed])
        let items: Any? = if let itemsPath { JSON.path(doc, itemsPath) } else { doc }
        guard let array = items as? [Any] else { throw ReadError.notAnArray(itemsPath ?? "") }
        return array.map { item in
            var out: Raw = [:]
            for (key, path) in fields { if let v = JSON.path(item, path) { out[key] = v } }
            return out
        }
    }

    // MARK: HTML

    private static let deadLink = try! NSRegularExpression(pattern: "^(#|javascript:|mailto:|tel:)", options: .caseInsensitive)

    /// Text of an element the way HTMLRewriter delivers it: every text node followed by a space.
    static func nodeText(_ el: Element) -> String {
        var out = ""
        func walk(_ node: Node) {
            for child in node.getChildNodes() {
                if let t = child as? TextNode { out += t.getWholeText() + " " }
                else if let d = child as? DataNode, (child.parent() as? Element)?.tagName() == "noscript" { out += d.getWholeData() + " " }
                else { walk(child) }
            }
        }
        walk(el)
        return out
    }

    private static func htmlItems(_ body: String, itemSelector: String, fields: [ListField: HTMLRule]) throws -> [Raw] {
        let doc = try SwiftSoup.parse(body)
        var items: [Raw] = []
        for card in try doc.select(itemSelector).array() {
            var item: Raw = [:]
            for (key, rule) in fields {
                func pick(_ v: String) -> String? {
                    if v.isEmpty { return nil }
                    guard let re = rule.regex else { return v }
                    return Text.firstMatch(re, in: v)?.trimmingCharacters(in: .whitespacesAndNewlines)
                }
                func usable(_ v: String) -> Bool { !(rule.attr == "href" && Text.matches(deadLink, v)) }
                guard let selector = rule.selector else {
                    // A rule without a selector reads the card itself.
                    if let attr = rule.attr {
                        if card.hasAttr(attr), let v = try? card.attr(attr) { item[key] = pick(Text.clean(v)) as Any? ?? NSNull() }
                    } else if rule.text {
                        item[key] = pick(Text.clean(nodeText(card))) as Any? ?? NSNull()
                    }
                    continue
                }
                var values: [String] = []
                for el in try card.select(selector).array() {
                    if let attr = rule.attr {
                        if el.hasAttr(attr), let v = try? el.attr(attr) { values.append(Text.clean(v)) }
                    } else if rule.text {
                        values.append(Text.clean(nodeText(el)))
                    }
                }
                values = values.filter(usable)
                if rule.all { item[key] = values.compactMap(pick) }
                else { item[key] = values.lazy.compactMap(pick).first as Any? ?? NSNull() }
            }
            items.append(item)
        }
        return items
    }

    // MARK: Normalize

    private static func str(_ v: Any?) -> String? {
        guard let v, !(v is NSNull) else { return nil }
        let s: String
        if let x = v as? String { s = x }
        else if let n = JSON.number(v) { s = n == n.rounded() && abs(n) < 1e15 ? String(Int(n)) : String(n) }
        else if JSON.isBool(v) { s = (v as! NSNumber).boolValue ? "true" : "false" }
        else { s = "\(v)" }
        let t = s.trimmingCharacters(in: .whitespacesAndNewlines)
        return t.isEmpty ? nil : t
    }

    static func isOpen(_ raw: Raw, _ openWhen: [ListField: String?]) -> Bool {
        openWhen.allSatisfy { key, expected in str(raw[key]) == expected }
    }

    private static let addressTail = try! NSRegularExpression(pattern: ",\\s*(\\d{4})\\s+([^,]+)$")

    static func normalize(_ raw: Raw, source: Source) -> Listing? {
        guard let id = str(raw[.id]) else { return nil }
        let base = source.list.url
        var url: String
        if let u = str(raw[.url]), let resolved = URL(string: u, relativeTo: base)?.absoluteURL { url = resolved.absoluteString }
        else if case .json(_, _, _, let template?, _, _) = source.list {
            url = template.replacingOccurrences(of: "{id}", with: id.addingPercentEncoding(withAllowedCharacters: .alphanumerics.union(.init(charactersIn: "-._~"))) ?? id)
        } else { url = base.absoluteString }
        // Listing pages must stay on the landlord's own site (R5).
        if let u = URL(string: url), !Source.sameSite(u, base) { url = base.absoluteString }

        var address = str(raw[.address])
        var zip = str(raw[.zip])
        var city = str(raw[.city])
        // Some sources put "street, 2200 København N" in one string.
        if let a = address {
            let ns = a as NSString
            if let m = addressTail.firstMatch(in: a, range: NSRange(location: 0, length: ns.length)) {
                if zip == nil { zip = ns.substring(with: m.range(at: 1)) }
                if city == nil { city = ns.substring(with: m.range(at: 2)).trimmingCharacters(in: .whitespaces) }
                address = ns.substring(to: m.range.location).trimmingCharacters(in: .whitespaces)
            }
        }

        var images: [String] = []
        if let a = raw[.images] as? [Any] { images = a.compactMap { $0 as? String } }
        else if let s = raw[.images] as? String { images = [s] }
        images = images.compactMap { URL(string: $0, relativeTo: base)?.absoluteURL.absoluteString }.filter { $0.hasPrefix("https://") }

        return Listing(sourceId: source.id, landlord: source.landlord, id: id, url: url, title: str(raw[.title]), address: address, zip: zip,
                       city: city, m2: Text.listNumber(raw[.m2]), rooms: Text.listNumber(raw[.rooms]), rent: Text.listNumber(raw[.rent]),
                       availableFrom: Text.normalizeDate(str(raw[.available_from])), status: str(raw[.status]),
                       statusDetail: str(raw[.status_detail]), images: Array(images.prefix(10)), open: isOpen(raw, source.list.openWhen))
    }

    static func skipped(_ l: Listing, _ skipWhen: [ListField: NSRegularExpression]) -> Bool {
        skipWhen.contains { field, re in
            let v: String? = switch field {
            case .id: l.id
            case .url: l.url
            case .title: l.title
            case .address: l.address
            case .zip: l.zip
            case .city: l.city
            case .status: l.status
            case .status_detail: l.statusDetail
            default: nil
            }
            return v.map { Text.matches(re, $0) } ?? false
        }
    }
}

public enum DetailReader {
    private static let skipTags = ["script", "style", "noscript", "template", "form", "header", "footer", "nav"]

    /// The page's visible text (agent/detail.py page_text): a space at every element boundary,
    /// scripts, navigation and `remove` left out; the container when the page has one, else the whole page.
    public static func pageText(_ html: String, container: String? = nil, remove: [String] = []) throws -> String {
        let doc = try SwiftSoup.parse(html)
        for sel in skipTags + remove { try doc.select(sel).remove() }
        let root: Element = (container.flatMap { try? doc.select($0).first() }) ?? doc
        var parts: [String] = []
        func walk(_ node: Node) {
            for child in node.getChildNodes() {
                if let t = child as? TextNode { parts.append(t.getWholeText()) }
                else if child is Element { parts.append(" "); walk(child); parts.append(" ") }
            }
        }
        walk(root)
        return Text.squash(parts.joined())
    }

    /// Facts from one listing page with the source's detail rule. Unknown values stay nil.
    public static func read(_ page: String, rule: DetailRule) throws -> DetailFacts {
        var facts = DetailFacts()
        switch rule {
        case .textRegex(let container, let remove, let fields, let rawSource):
            let text = rawSource ? page : try pageText(page, container: container, remove: remove)
            for (field, spec) in fields {
                switch spec {
                case .sum(let res, let zeroIf, let directIf):
                    let values = res.flatMap { Text.allMatches($0, in: text) }.compactMap(Text.parseNumber)
                    var value: Double?
                    if !values.isEmpty { value = values.reduce(0, +) }
                    else if let zeroIf, Text.matches(zeroIf, text) { value = 0 }
                    else if field == .utilities, let directIf, Text.matches(directIf, text) { facts.utilitiesDirect = true }
                    if field == .utilities { facts.utilities = value } else if field == .rent { facts.rent = value }
                    else if field == .m2 { facts.m2 = value }
                case .single(let re, let number, let date):
                    guard let raw = Text.firstMatch(re, in: text)?.trimmingCharacters(in: .whitespaces) else { continue }
                    switch field {
                    case .rent: facts.rent = Text.parseNumber(raw)
                    case .utilities: facts.utilities = Text.parseNumber(raw)
                    case .available_from: facts.availableFrom = date ? Text.normalizeDate(raw) : (number ? nil : Text.normalizeDate(raw))
                    case .description: facts.description = raw
                    case .zip: facts.zip = raw.range(of: "^\\d{4}$", options: .regularExpression) != nil ? raw : nil
                    case .m2: facts.m2 = Text.parseNumber(raw)
                    }
                }
            }
        case .embeddedJSON(let marker, let root, let fields):
            var data: Any? = try JSON.embedded(in: page, marker: marker)
            for key in root { data = (data as? [String: Any])?[key] }
            func num(_ v: Any?) -> Double? { JSON.number(v) ?? (v as? String).flatMap(Text.parseNumber) }
            for (field, spec) in fields {
                switch spec {
                case .sum(let path, let value):
                    guard let items = JSON.path(data, path) as? [Any] else { continue }
                    let total = items.compactMap { item in num(value.map { v in JSON.path(item, v) } ?? item) }.reduce(0, +)
                    if field == .utilities { facts.utilities = total } else if field == .rent { facts.rent = total }
                    else if field == .m2 { facts.m2 = total }
                case .paths(let paths):
                    let values = paths.compactMap { JSON.path(data, $0) }.filter { v in
                        if let s = v as? String { return !s.isEmpty }
                        if let a = v as? [Any] { return !a.isEmpty }
                        return true
                    }
                    guard let first = values.first else { continue }
                    switch field {
                    case .rent: facts.rent = num(first)
                    case .utilities: facts.utilities = num(first)
                    case .available_from: facts.availableFrom = Text.normalizeDate((first as? String).map { String($0.prefix(10)) })
                    case .description:
                        facts.description = values.map { htmlToText(($0 as? String) ?? "\($0)") }.joined(separator: "\n\n")
                    case .zip: facts.zip = (first as? String) ?? JSON.number(first).map { String(Int($0)) }
                    case .m2: facts.m2 = num(first)
                    }
                }
            }
        }
        return facts
    }

    /// agent/detail.py html_to_text: block tags become line breaks, entities decoded.
    public static func htmlToText(_ value: String) -> String {
        guard value.contains("<") else { return value.trimmingCharacters(in: .whitespacesAndNewlines) }
        var s = value.replacingOccurrences(of: "<(p|br|div|li|h[1-6]|tr)\\b[^>]*>", with: "\n", options: [.regularExpression, .caseInsensitive])
        s = s.replacingOccurrences(of: "<[^>]*>", with: "", options: .regularExpression)
        s = Text.decodeEntities(s)
        s = s.replacingOccurrences(of: "[ \\t]+", with: " ", options: .regularExpression)
        s = s.replacingOccurrences(of: "\\n\\s*\\n+", with: "\n\n", options: .regularExpression)
        return s.trimmingCharacters(in: .whitespacesAndNewlines)
    }
}
