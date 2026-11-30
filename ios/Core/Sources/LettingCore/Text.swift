import Foundation

/// Small text helpers shared by the list and detail readers. Ported from worker/src/adapters.ts and
/// worker/src/detail.ts so the expected values in the existing tests hold for the app too.
public enum Text {
    /// Compiles an ICU pattern (the catalogue's regexes). `caseInsensitive` for list rules, not for detail rules.
    public static func regex(_ pattern: String, caseInsensitive: Bool = false) throws -> NSRegularExpression {
        try NSRegularExpression(pattern: pattern, options: caseInsensitive ? [.caseInsensitive] : [])
    }

    /// First capture group, else the whole match; nil when there is no match.
    public static func firstMatch(_ re: NSRegularExpression, in text: String) -> String? {
        let ns = text as NSString
        guard let m = re.firstMatch(in: text, range: NSRange(location: 0, length: ns.length)) else { return nil }
        if m.numberOfRanges > 1, m.range(at: 1).location != NSNotFound { return ns.substring(with: m.range(at: 1)) }
        return ns.substring(with: m.range)
    }

    /// Every match's first capture group (or whole match).
    public static func allMatches(_ re: NSRegularExpression, in text: String) -> [String] {
        let ns = text as NSString
        return re.matches(in: text, range: NSRange(location: 0, length: ns.length)).map { m in
            if m.numberOfRanges > 1, m.range(at: 1).location != NSNotFound { return ns.substring(with: m.range(at: 1)) }
            return ns.substring(with: m.range)
        }
    }

    public static func matches(_ re: NSRegularExpression, _ text: String) -> Bool {
        re.firstMatch(in: text, range: NSRange(location: 0, length: (text as NSString).length)) != nil
    }

    private static let whitespace = try! NSRegularExpression(pattern: "\\s+")
    private static let tags = try! NSRegularExpression(pattern: "<[^>]*>")

    /// Collapses every run of whitespace (also no-break spaces) into one space and trims.
    public static func squash(_ s: String) -> String {
        let ns = s as NSString
        return whitespace.stringByReplacingMatches(in: s, range: NSRange(location: 0, length: ns.length), withTemplate: " ")
            .trimmingCharacters(in: .whitespacesAndNewlines)
    }

    /// Text inside <noscript> can arrive as raw markup: drop tags, decode entities, squash.
    public static func clean(_ s: String) -> String {
        let ns = s as NSString
        let noTags = tags.stringByReplacingMatches(in: s, range: NSRange(location: 0, length: ns.length), withTemplate: " ")
        return squash(decodeEntities(noTags))
    }

    private static let named: [String: String] = [
        "amp": "&", "lt": "<", "gt": ">", "quot": "\"", "apos": "'", "nbsp": " ", "aelig": "æ", "oslash": "ø", "aring": "å",
        "AElig": "Æ", "Oslash": "Ø", "Aring": "Å", "eacute": "é", "ndash": "–", "mdash": "—", "sup2": "²",
    ]
    private static let entity = try! NSRegularExpression(pattern: "&(#[xX][0-9a-fA-F]+|#\\d+|[a-zA-Z0-9]+);")

    /// "A &amp; B &#248; &#xE6;" -> "A & B ø æ".
    public static func decodeEntities(_ s: String) -> String {
        guard s.contains("&") else { return s }
        let ns = s as NSString
        var out = ""
        var last = 0
        for m in entity.matches(in: s, range: NSRange(location: 0, length: ns.length)) {
            out += ns.substring(with: NSRange(location: last, length: m.range.location - last))
            let body = ns.substring(with: m.range(at: 1))
            var replacement: String?
            if body.hasPrefix("#") {
                let hex = body.dropFirst().first == "x" || body.dropFirst().first == "X"
                let digits = hex ? String(body.dropFirst(2)) : String(body.dropFirst())
                if let code = UInt32(digits, radix: hex ? 16 : 10), let scalar = Unicode.Scalar(code) { replacement = String(Character(scalar)) }
            } else {
                replacement = named[body] ?? named[body.lowercased()]
            }
            out += replacement ?? ns.substring(with: m.range)
            last = m.range.location + m.range.length
        }
        out += ns.substring(from: last)
        return out
    }

    /// Same as agent/detail.py parse_number: "13.350,00" -> 13350, "20.700" -> 20700, "Inkl." -> 0.
    public static func parseNumber(_ value: String) -> Double? {
        var v = value.trimmingCharacters(in: .whitespacesAndNewlines)
        if v.range(of: "^(inkl\\.?|included|incl\\.?)$", options: [.regularExpression, .caseInsensitive]) != nil { return 0 }
        v = v.filter { $0.isASCII && ($0.isNumber || $0 == "." || $0 == ",") }
        if v.isEmpty { return nil }
        if v.contains(",") {
            v = v.replacingOccurrences(of: ".", with: "").replacingOccurrences(of: ",", with: ".")
        } else if v.range(of: "^\\d{1,3}(\\.\\d{3})+$", options: .regularExpression) != nil {
            v = v.replacingOccurrences(of: ".", with: "")
        }
        return Double(v)
    }

    /// The list reader's number rule (worker toNumber): "8.300 kr." -> 8300, "127,7" -> 127.7.
    public static func listNumber(_ value: Any?) -> Double? {
        if let n = JSON.number(value) { return n.isFinite ? n : nil }
        guard let s = value as? String else { return nil }
        var cleaned = s.filter { $0.isASCII && ($0.isNumber || $0 == "," || $0 == "." || $0 == "-") }
        cleaned = cleaned.replacingOccurrences(of: "\\.(?=\\d{3}(\\D|$))", with: "", options: .regularExpression)
        if let comma = cleaned.firstIndex(of: ",") { cleaned.replaceSubrange(comma...comma, with: ".") }
        // parseFloat reads the longest valid prefix.
        guard let prefix = cleaned.range(of: "^-?\\d+(\\.\\d+)?", options: .regularExpression) else { return nil }
        return Double(cleaned[prefix])
    }

    /// "15/01/2027", "30-11-2026" or "1.2.2027" -> "2027-01-15"; anything else unchanged.
    public static func normalizeDate(_ value: String?) -> String? {
        guard let value, !value.isEmpty else { return nil }
        let t = value.trimmingCharacters(in: .whitespaces)
        let re = try! NSRegularExpression(pattern: "^(\\d{1,2})[/.-](\\d{1,2})[/.-](\\d{4})$")
        let ns = t as NSString
        guard let m = re.firstMatch(in: t, range: NSRange(location: 0, length: ns.length)) else { return value }
        let d = ns.substring(with: m.range(at: 1)), mo = ns.substring(with: m.range(at: 2)), y = ns.substring(with: m.range(at: 3))
        return "\(y)-\(mo.count == 1 ? "0" + mo : mo)-\(d.count == 1 ? "0" + d : d)"
    }

    /// Whole-word match in Danish lower case, so "København N" does not match "København NV".
    public static func containsWord(_ haystack: String, _ word: String) -> Bool {
        let w = word.trimmingCharacters(in: .whitespaces).lowercased(with: Locale(identifier: "da_DK"))
        guard !w.isEmpty else { return false }
        let h = haystack.lowercased(with: Locale(identifier: "da_DK"))
        let pattern = "(?<![\\p{L}\\p{N}_])" + NSRegularExpression.escapedPattern(for: w) + "(?![\\p{L}\\p{N}_])"
        return h.range(of: pattern, options: .regularExpression) != nil
    }
}

/// Helpers for values from JSONSerialization.
public enum JSON {
    /// Reads a dot path ("price.amount") from a JSON value.
    public static func path(_ obj: Any?, _ path: String) -> Any? {
        var cur: Any? = obj
        for key in path.split(separator: ".", omittingEmptySubsequences: false) {
            guard let dict = cur as? [String: Any] else { return nil }
            cur = dict[String(key)]
        }
        if cur is NSNull { return nil }
        return cur
    }

    public static func isBool(_ v: Any?) -> Bool {
        guard let n = v as? NSNumber else { return false }
        return CFGetTypeID(n) == CFBooleanGetTypeID()
    }

    /// A JSON number (not a boolean).
    public static func number(_ v: Any?) -> Double? {
        guard let n = v as? NSNumber, !isBool(v) else { return nil }
        return n.doubleValue
    }

    /// The JSON value that starts right after `marker` (like json.JSONDecoder().raw_decode).
    public static func embedded(in page: String, marker: String) throws -> Any {
        let bytes = Array(page.utf8)
        let m = Array(marker.utf8)
        guard !m.isEmpty, let start = Self.find(m, in: bytes) else { throw ReadError.markerNotFound }
        var i = start + m.count
        while i < bytes.count, bytes[i] == 0x20 || bytes[i] == 0x0A || bytes[i] == 0x09 || bytes[i] == 0x0D { i += 1 }
        guard i < bytes.count, bytes[i] == UInt8(ascii: "{") || bytes[i] == UInt8(ascii: "[") else { throw ReadError.noJSONAfterMarker }
        var depth = 0, inString = false, j = i
        while j < bytes.count {
            let c = bytes[j]
            if inString {
                if c == UInt8(ascii: "\\") { j += 1 } else if c == UInt8(ascii: "\"") { inString = false }
            } else if c == UInt8(ascii: "\"") {
                inString = true
            } else if c == UInt8(ascii: "{") || c == UInt8(ascii: "[") {
                depth += 1
            } else if c == UInt8(ascii: "}") || c == UInt8(ascii: "]") {
                depth -= 1
                if depth == 0 {
                    return try JSONSerialization.jsonObject(with: Data(bytes[i...j]), options: [.fragmentsAllowed])
                }
            }
            j += 1
        }
        throw ReadError.unfinishedJSON
    }

    private static func find(_ needle: [UInt8], in hay: [UInt8]) -> Int? {
        guard needle.count <= hay.count else { return nil }
        let first = needle[0]
        var i = 0
        let last = hay.count - needle.count
        while i <= last {
            if hay[i] == first {
                var k = 1
                while k < needle.count, hay[i + k] == needle[k] { k += 1 }
                if k == needle.count { return i }
            }
            i += 1
        }
        return nil
    }
}

public enum ReadError: Error, Equatable {
    case markerNotFound, noJSONAfterMarker, unfinishedJSON, notAnArray(String), emptyBody, badEncoding, unsupported(String)
}
