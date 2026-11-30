import LettingCore
import SwiftUI

/// Letting Agent's look: cool porcelain paper, white cards, night-blue chrome and one signal blue.
/// Avenir Next throughout (geometric, friendly, ships with iOS). The AI orb is the one loud element.
nonisolated enum Theme {
    /// Page background: cool porcelain.
    static let paper = Color(light: 0xEEF1F5, dark: 0x0B111B)
    /// Cards and sheets.
    static let card = Color(light: 0xFFFFFF, dark: 0x151D2A)
    /// A quieter surface inside cards (spec chips, inputs).
    static let well = Color(light: 0xF3F5F9, dark: 0x1C2636)
    /// Night blue: the tab bar, dark AI cards and primary buttons.
    static let night = Color(light: 0x0E1A2B, dark: 0x1E2A3D)
    /// Signal blue: the one accent.
    static let accent = Color(light: 0x2F6BFF, dark: 0x6E9BFF)
    /// Pale sky: match badges and selected chips.
    static let sky = Color(light: 0xD6E3FF, dark: 0x22355C)
    static let skyText = Color(light: 0x1846C4, dark: 0xB9CEFF)
    static let ink = Color(light: 0x0E1A2B, dark: 0xEEF2F8)
    static let muted = Color(light: 0x667085, dark: 0x93A0B4)
    static let line = Color(light: 0xE2E6EE, dark: 0x253043)
    static let ok = Color(light: 0x1D8049, dark: 0x4CC38A)
    static let warn = Color(light: 0x9A5B00, dark: 0xF5C26E)
    static let bad = Color(light: 0xB3261E, dark: 0xFF9A90)

    /// The orb's colours: blue, violet and cyan, like light on water.
    static let orb: [Color] = [Color(hex: 0x2F6BFF), Color(hex: 0x8B5CF6), Color(hex: 0x22D3EE), Color(hex: 0x60A5FA), Color(hex: 0x2F6BFF)]

    static func scoreColor(_ v: Int) -> Color { v >= 70 ? accent : v >= 45 ? Color(light: 0x5B7BD6, dark: 0x8FA9EE) : warn }

    // Back-compat names used by older views.
    static var background: Color { paper }
}

nonisolated extension Color {
    init(hex: UInt32) {
        self.init(red: Double((hex >> 16) & 0xFF) / 255, green: Double((hex >> 8) & 0xFF) / 255, blue: Double(hex & 0xFF) / 255)
    }

    init(light: UInt32, dark: UInt32) {
        self.init(uiColor: UIColor { @Sendable trait in
            let v = trait.userInterfaceStyle == .dark ? dark : light
            return UIColor(red: CGFloat((v >> 16) & 0xFF) / 255, green: CGFloat((v >> 8) & 0xFF) / 255, blue: CGFloat(v & 0xFF) / 255, alpha: 1)
        })
    }
}

/// Avenir Next at Dynamic Type sizes.
enum Fonts {
    static func display(_ size: CGFloat = 32) -> Font { .custom("AvenirNext-DemiBold", size: size, relativeTo: .largeTitle) }
    static func title(_ size: CGFloat = 22) -> Font { .custom("AvenirNext-DemiBold", size: size, relativeTo: .title2) }
    static func headline(_ size: CGFloat = 17) -> Font { .custom("AvenirNext-DemiBold", size: size, relativeTo: .headline) }
    static func body(_ size: CGFloat = 16) -> Font { .custom("AvenirNext-Regular", size: size, relativeTo: .body) }
    static func medium(_ size: CGFloat = 15) -> Font { .custom("AvenirNext-Medium", size: size, relativeTo: .subheadline) }
    static func caption(_ size: CGFloat = 13) -> Font { .custom("AvenirNext-Medium", size: size, relativeTo: .caption) }
    static func number(_ size: CGFloat = 28) -> Font { .custom("AvenirNext-Bold", size: size, relativeTo: .title).monospacedDigit() }
}

enum Format {
    static func kr(_ v: Double?) -> String { v.map(NotificationText.kr) ?? "Husleje ukendt" }
    static func krShort(_ v: Double?) -> String {
        guard let v else { return "–" }
        return v >= 10000 ? String(format: "%.1f t. kr.", v / 1000).replacingOccurrences(of: ".0 t", with: " t").replacingOccurrences(of: ".", with: ",") : NotificationText.kr(v)
    }
    static func num(_ v: Double) -> String { v == v.rounded() ? String(Int(v)) : String(format: "%.1f", v).replacingOccurrences(of: ".", with: ",") }

    static func found(_ d: Date) -> String {
        let cal = Calendar.current
        let t = d.formatted(.dateTime.hour().minute())
        if cal.isDateInToday(d) {
            let m = Int(Date().timeIntervalSince(d) / 60)
            if m < 60 { return "Fundet for \(max(m, 1)) min. siden" }
            return "Fundet i dag kl. \(t)"
        }
        if cal.isDateInYesterday(d) { return "Fundet i går kl. \(t)" }
        return "Fundet \(d.formatted(.dateTime.day().month(.abbreviated))) kl. \(t)"
    }

    static func available(_ s: String?) -> String? {
        guard let s else { return nil }
        if s.lowercased().contains("ledig nu") { return "Ledig nu" }
        let f = DateFormatter()
        f.dateFormat = "yyyy-MM-dd"
        guard let d = f.date(from: String(s.prefix(10))) else { return s }
        let sameYear = Calendar.current.component(.year, from: d) <= Calendar.current.component(.year, from: Date()) + 1
        return d < Date() ? "Ledig nu" : sameYear ? "Fra \(d.formatted(.dateTime.day().month(.abbreviated)))" : "Fra \(d.formatted(.dateTime.month(.abbreviated).year()))"
    }

    static func commute(_ r: ListingRecord, place: Commute?) -> String? {
        guard let place else { return nil }
        guard r.commuteKey == place.key, let m = r.commuteMinutes else {
            return r.commuteKey == place.key ? "Pendlertid ukendt" : nil
        }
        return "\(r.commuteApproximate ? "ca. " : "")\(m) min"
    }

    static func greeting(_ d: Date = Date()) -> String {
        switch Calendar.current.component(.hour, from: d) {
        case 5..<10: "Godmorgen"
        case 10..<17: "God dag"
        case 17..<23: "God aften"
        default: "Godnat"
        }
    }
}

// MARK: - Surfaces

extension View {
    /// A white card. Photo cards use 28, content cards 22, wells 16: the radius follows the hierarchy.
    func card(_ radius: CGFloat = 22, padding: CGFloat = 16) -> some View {
        self.padding(padding)
            .frame(maxWidth: .infinity, alignment: .leading)
            .background(Theme.card, in: RoundedRectangle(cornerRadius: radius, style: .continuous))
    }

    func screenBackground() -> some View {
        self.background(Theme.paper.ignoresSafeArea())
    }
}

/// Back-compat: a plain content card.
struct Panel<Content: View>: View {
    @ViewBuilder var content: Content
    var body: some View { content.card() }
}

/// A small rounded fact: "74 m²", "3 vær.".
struct SpecChip: View {
    let icon: String
    let text: String

    var body: some View {
        HStack(spacing: 5) {
            Image(systemName: icon).font(.system(size: 12, weight: .semibold)).accessibilityHidden(true)
            Text(text).font(Fonts.caption(13))
        }
        .foregroundStyle(Theme.ink)
        .padding(.horizontal, 10)
        .padding(.vertical, 7)
        .background(Theme.well, in: Capsule())
    }
}

/// A filter chip: selected chips are night blue, like the reference's "For you".
struct FilterChip: View {
    let title: String
    var count: Int?
    let selected: Bool
    let action: () -> Void

    var body: some View {
        Button(action: action) {
            HStack(spacing: 6) {
                Text(title)
                if let count, count > 0 {
                    Text("\(count)")
                        .font(Fonts.caption(12))
                        .padding(.horizontal, 6)
                        .padding(.vertical, 1)
                        .background(selected ? Color.white.opacity(0.2) : Theme.sky, in: Capsule())
                }
            }
            .font(Fonts.medium(14))
            .foregroundStyle(selected ? Color.white : Theme.ink)
            .padding(.horizontal, 16)
            .padding(.vertical, 10)
            .background(selected ? Theme.night : Theme.card, in: Capsule())
        }
        .buttonStyle(.plain)
        .accessibilityAddTraits(selected ? .isSelected : [])
    }
}

/// "92 % match" on a pale sky chip.
struct MatchBadge: View {
    let score: Score
    var onPhoto = false

    var body: some View {
        HStack(spacing: 4) {
            Image(systemName: score.method == .ai ? "sparkles" : "text.magnifyingglass").font(.system(size: 10, weight: .bold))
            Text("\(score.value) % match")
        }
        .font(Fonts.caption(12))
        .foregroundStyle(Theme.skyText)
        .padding(.horizontal, 10)
        .padding(.vertical, 6)
        .background(onPhoto ? AnyShapeStyle(Color(hex: 0xD6E3FF)) : AnyShapeStyle(Theme.sky), in: Capsule())
        .accessibilityElement(children: .ignore)
        .accessibilityLabel("\(score.value) procent match, \(score.label)")
    }
}

/// Score as a number and in words, never only colour.
struct ScoreBadge: View {
    let score: Score
    var body: some View { MatchBadge(score: score) }
}

/// A white circle button over photos and headers.
struct CircleButton: View {
    let icon: String
    let label: String
    var filled = false
    let action: () -> Void

    var body: some View {
        Button(action: action) {
            Image(systemName: icon)
                .font(.system(size: 16, weight: .semibold))
                .foregroundStyle(filled ? Color.white : Theme.ink)
                .frame(width: 44, height: 44)
                .background(filled ? AnyShapeStyle(Theme.night) : AnyShapeStyle(.regularMaterial), in: Circle())
        }
        .buttonStyle(.plain)
        .accessibilityLabel(label)
    }
}

/// The primary action: a night-blue pill.
struct PillButtonStyle: ButtonStyle {
    var color: Color = Theme.night

    func makeBody(configuration: Configuration) -> some View {
        configuration.label
            .font(Fonts.headline(16))
            .foregroundStyle(.white)
            .frame(maxWidth: .infinity, minHeight: 56)
            .background(color.opacity(configuration.isPressed ? 0.85 : 1), in: Capsule())
            .scaleEffect(configuration.isPressed ? 0.98 : 1)
    }
}

/// A quiet secondary action.
struct SoftButtonStyle: ButtonStyle {
    func makeBody(configuration: Configuration) -> some View {
        configuration.label
            .font(Fonts.medium(15))
            .foregroundStyle(Theme.ink)
            .padding(.horizontal, 16)
            .frame(minHeight: 44)
            .background(Theme.well.opacity(configuration.isPressed ? 0.6 : 1), in: Capsule())
    }
}

/// A section title with an optional action on the right.
struct SectionTitle: View {
    let title: String
    var action: String?
    var onAction: (() -> Void)?

    var body: some View {
        HStack(alignment: .firstTextBaseline) {
            Text(title).font(Fonts.title(20)).foregroundStyle(Theme.ink)
            Spacer()
            if let action, let onAction {
                Button(action, action: onAction).font(Fonts.medium(14)).foregroundStyle(Theme.muted)
            }
        }
        .accessibilityAddTraits(.isHeader)
    }
}

// MARK: - The AI orb

/// The AI's face: an iridescent sphere. It turns slowly while the AI is working; still otherwise
/// (and always still with Reduce Motion).
struct Orb: View {
    var size: CGFloat = 44
    var working = false
    @Environment(\.accessibilityReduceMotion) private var reduceMotion

    var body: some View {
        TimelineView(.animation(minimumInterval: 1 / 30, paused: !working || reduceMotion)) { t in
            let angle = working && !reduceMotion ? t.date.timeIntervalSinceReferenceDate * 90 : 210
            ZStack {
                Circle().fill(AngularGradient(colors: Theme.orb, center: .center, angle: .degrees(angle)))
                Circle().fill(RadialGradient(colors: [.white.opacity(0.85), .white.opacity(0)], center: UnitPoint(x: 0.32, y: 0.28),
                                             startRadius: 0, endRadius: size * 0.42))
                Circle().strokeBorder(.white.opacity(0.55), lineWidth: max(1, size / 40))
            }
            .frame(width: size, height: size)
            .shadow(color: Theme.orb[0].opacity(0.35), radius: size / 5, y: size / 10)
        }
        .accessibilityHidden(true)
    }
}

// MARK: - Photos

/// A listing's first photo, or a calm placeholder for landlords whose list has none.
struct ListingPhoto: View {
    let record: ListingRecord
    var height: CGFloat = 210
    var index = 0

    var body: some View {
        let url = record.listing.images.indices.contains(index) ? URL(string: record.listing.images[index]) : nil
        ZStack {
            placeholder
            if let url {
                AsyncImage(url: url, transaction: Transaction(animation: .easeOut(duration: 0.25))) { phase in
                    if let image = phase.image { image.resizable().scaledToFill() } else { Color.clear }
                }
            }
        }
        .frame(height: height)
        .frame(maxWidth: .infinity)
        .clipped()
        .accessibilityHidden(true)
    }

    private var placeholder: some View {
        LinearGradient(colors: [Theme.sky, Theme.paper], startPoint: .topLeading, endPoint: .bottomTrailing)
            .overlay {
                Image(systemName: "building.2")
                    .font(.system(size: height / 5, weight: .light))
                    .foregroundStyle(Theme.accent.opacity(0.45))
            }
    }
}
