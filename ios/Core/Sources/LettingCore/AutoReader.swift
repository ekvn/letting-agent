import Foundation
import SwiftSoup

/// Reads listings from a page nobody wrote rules for ("følg en hvilken som helst side", spec D2/D17).
/// The listings are the links that share a path ("/lejeboliger/…", "/lejebolig/?id=…"); the facts are
/// guessed from the text around each link. What could not be read stays nil, and the app says so.
public enum AutoReader {
    public struct Detection: Sendable {
        public let linkKey: String
        public let listings: [Listing]
        /// How many listings had a rent, a size, rooms and a postcode.
        public var withRent: Int { listings.filter { $0.rent != nil }.count }
        public var withSize: Int { listings.filter { $0.m2 != nil }.count }
        public var withRooms: Int { listings.filter { $0.rooms != nil }.count }
        public var withZip: Int { listings.filter { $0.zip != nil }.count }
    }

    /// The group a link belongs to: its path without the last part ("/lejeboliger/"), or path and
    /// the id parameter ("/lejebolig/?id="). Nil for links off the site or to the page itself.
    static func key(_ href: String, page: URL) -> (key: String, url: URL, id: String)? {
        guard !href.isEmpty, !href.hasPrefix("#"), !href.lowercased().hasPrefix("javascript:"), !href.hasPrefix("mailto:"), !href.hasPrefix("tel:"),
              let url = URL(string: href, relativeTo: page)?.absoluteURL, url.scheme?.hasPrefix("http") == true,
              Source.sameSite(url, page) else { return nil }
        var comps = URLComponents(url: url, resolvingAgainstBaseURL: true)
        comps?.fragment = nil
        let path = url.path()
        if let item = comps?.queryItems?.first(where: { ["id", "sag", "sagsnr", "caseid", "case", "lejemaal", "unit", "rid"].contains($0.name.lowercased()) }),
           let value = item.value, !value.isEmpty {
            return (path + "?" + item.name + "=", comps?.url ?? url, value)
        }
        let parts = path.split(separator: "/").map(String.init)
        guard parts.count >= 2, let last = parts.last else { return nil }
        // A listing's own page has a slug or a number, not a plain word like "kontakt".
        guard last.contains("-") || last.contains(where: \.isNumber) else { return nil }
        let key = "/" + parts.dropLast().joined(separator: "/") + "/"
        if page.path() == path { return nil }
        return (key, comps?.url ?? url, last)
    }

    /// Finds the group of links that are the page's listings, with the listings themselves.
    public static func detect(_ html: String, pageURL: URL) throws -> Detection? {
        let doc = try SwiftSoup.parse(html, pageURL.absoluteString)
        var groups: [String: Set<String>] = [:]
        for a in try doc.select("a[href]").array() {
            guard let k = key(try a.attr("href"), page: pageURL) else { continue }
            groups[k.key, default: []].insert(k.url.absoluteString)
        }
        let candidates = groups.filter { $0.value.count >= 3 }.keys
        var best: Detection?
        var bestScore = 0
        for k in candidates {
            let ls = try listings(doc: doc, pageURL: pageURL, linkKey: k, source: nil)
            // Groups whose cards carry prices and sizes beat menus and paging links.
            let score = ls.count + 4 * ls.filter { $0.rent != nil }.count + 3 * ls.filter { $0.m2 != nil }.count + 2 * ls.filter { $0.rooms != nil }.count
            if score > bestScore {
                bestScore = score
                best = Detection(linkKey: k, listings: ls)
            }
        }
        guard let best, best.listings.count >= 2, best.withRent + best.withSize + best.withRooms > 0 else { return nil }
        return best
    }

    public static func listings(_ html: String, pageURL: URL, linkKey: String, source: Source?) throws -> [Listing] {
        try listings(doc: SwiftSoup.parse(html, pageURL.absoluteString), pageURL: pageURL, linkKey: linkKey, source: source)
    }

    static func listings(doc: Document, pageURL: URL, linkKey: String, source: Source?) throws -> [Listing] {
        let anchors = try doc.select("a[href]").array().compactMap { a -> (Element, URL, String)? in
            guard let k = key(try a.attr("href"), page: pageURL), k.key == linkKey else { return nil }
            return (a, k.url, k.id)
        }
        var seen = Set<String>()
        var out: [Listing] = []
        for (a, url, id) in anchors where !seen.contains(url.absoluteString) {
            seen.insert(url.absoluteString)
            let card = cardElement(for: a, url: url, pageURL: pageURL, linkKey: linkKey)
            out.append(facts(card: card, anchor: a, url: url, id: id, source: source, pageURL: pageURL))
        }
        return out
    }

    /// The largest element around the link that holds no other listing's link: the listing's card.
    static func cardElement(for a: Element, url: URL, pageURL: URL, linkKey: String) -> Element {
        var card = a
        var current = a
        // Page builders nest deeply (Elementor cards are 10+ levels), so climb far enough.
        for _ in 0..<16 {
            guard let parent = current.parent(), parent.tagName() != "body" else { break }
            let others = ((try? parent.select("a[href]").array()) ?? []).compactMap { key((try? $0.attr("href")) ?? "", page: pageURL) }
                .filter { $0.key == linkKey && $0.url.absoluteString != url.absoluteString }
            if !others.isEmpty { break }
            card = parent
            current = parent
        }
        return card
    }

    static let rentRe = try! NSRegularExpression(pattern: "(\\d{1,3}(?:[.\\u00A0 ]\\d{3})+|\\d{4,6})(?:,-|,00)?\\s*(?:kr\\.?|DKK|,-)", options: .caseInsensitive)
    static let rentDashRe = try! NSRegularExpression(pattern: "(\\d{1,3}(?:\\.\\d{3})+),-")
    static let m2Re = try! NSRegularExpression(pattern: "(\\d{2,3}(?:[.,]\\d)?)\\s*(?:m²|m2|kvm|kvadratmeter)", options: .caseInsensitive)
    static let roomsRe = try! NSRegularExpression(pattern: "(\\d{1,2})\\s*-?\\s*(?:vær|værelse|rum\\b|room)", options: .caseInsensitive)
    static let zipRe = try! NSRegularExpression(pattern: "(?<![\\d.])([1-9]\\d{3})\\s+([A-ZÆØÅ][\\p{L}]+(?:\\s(?:[A-ZÆØÅ][\\p{L}]*|[NSØVC]{1,2}))?)")
    static let takenRe = try! NSRegularExpression(pattern: "\\b(udlejet|reserveret|optaget|ikke ledig|solgt|occupied|reserved|rented out|not available|let agreed)\\b", options: .caseInsensitive)
    static let streetRe = try! NSRegularExpression(pattern: "([A-ZÆØÅ][\\p{L}.'\\-]+(?:\\s[\\p{L}.'\\-]+){0,3}\\s\\d{1,3}\\s?[A-Za-z]?(?:,\\s?(?:\\d{1,2}\\.?|st\\.?)\\s?(?:tv|th|mf|\\d{1,3})?\\.?)?)")

    static func facts(card: Element, anchor: Element, url: URL, id: String, source: Source?, pageURL: URL) -> Listing {
        let text = Text.clean(ListReader.nodeText(card))
        func first(_ re: NSRegularExpression) -> String? { Text.firstMatch(re, in: text) }
        var rent: Double?
        for re in [rentDashRe, rentRe] {
            for raw in Text.allMatches(re, in: text) {
                if let v = Text.parseNumber(raw.replacingOccurrences(of: " ", with: "").replacingOccurrences(of: "\u{00A0}", with: "")),
                   (2000...100_000).contains(v) { rent = v; break }
            }
            if rent != nil { break }
        }
        let m2 = first(m2Re).flatMap(Text.parseNumber).flatMap { (10...500).contains($0) ? $0 : nil }
        let rooms = first(roomsRe).flatMap { Double($0) }.flatMap { (1...12).contains($0) ? $0 : nil }
        var zip: String?, city: String?
        let ns = text as NSString
        if let m = zipRe.firstMatch(in: text, range: NSRange(location: 0, length: ns.length)) {
            zip = ns.substring(with: m.range(at: 1))
            city = ns.substring(with: m.range(at: 2))
        }
        let heading = (try? card.select("h1, h2, h3, h4, h5, h6").first()?.text())?.flatMap { $0.isEmpty ? nil : $0 }
        let titleAttr = (try? anchor.attr("title")).flatMap { $0.isEmpty ? nil : $0 }
        let title = heading ?? titleAttr ?? String(text.prefix(80))
        let address = first(streetRe)?.trimmingCharacters(in: CharacterSet(charactersIn: " ,"))
        let image = (try? card.select("img[src]").first()?.absUrl("src")).flatMap { $0.hasPrefix("https://") ? $0 : nil }
        // A card that says the home is taken is not available (it may become so later).
        let taken = Text.matches(takenRe, text)
        return Listing(sourceId: source?.id ?? "auto", landlord: source?.landlord ?? pageURL.host() ?? "", id: id, url: url.absoluteString,
                       title: Text.clean(title), address: address, zip: zip, city: city, m2: m2, rooms: rooms, rent: rent,
                       status: taken ? "taken" : nil, images: image.map { [$0] } ?? [], open: !taken)
    }
}

extension Source {
    /// A site the user added themself. `strict`: only notify about listings whose facts could be checked.
    public static func userSite(id: String, name: String, url: URL, linkKey: String, strict: Bool) -> Source {
        Source(id: id, landlord: name, website: URL(string: "https://\(url.host() ?? "")") ?? url,
               area: Localized(da: "Din egen side", en: "Your own page"),
               description: Localized(da: url.host() ?? url.absoluteString, en: url.host() ?? url.absoluteString),
               minIntervalMinutes: nil, list: .auto(url: url, linkKey: linkKey), detail: nil, strict: strict, userAdded: true)
    }
}

extension Catalogue {
    /// The catalogue with the user's own sites added.
    public func adding(_ extra: [Source]) -> Catalogue {
        Catalogue(schema: schema, revision: revision, published: published, sources: sources + extra.filter { s in !sources.contains { $0.id == s.id } })
    }
}
