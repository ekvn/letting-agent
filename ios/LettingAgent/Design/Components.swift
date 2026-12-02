import LettingCore
import SwiftUI

/// One value on a slider with the value large above it. `nil` = no limit (the slider's far end).
struct LimitSlider: View {
    let title: String
    @Binding var value: Double?
    let range: ClosedRange<Double>
    let step: Double
    /// Shown when the value is nil (slider at its "no limit" end).
    var noLimit = "Ingen grænse"
    /// The end of the slider that means "no limit".
    var noLimitAtTop = true
    let format: (Double) -> String

    var body: some View {
        let shown = value ?? (noLimitAtTop ? range.upperBound : range.lowerBound)
        VStack(alignment: .leading, spacing: 6) {
            HStack(alignment: .firstTextBaseline) {
                Text(title).font(Fonts.medium(15)).foregroundStyle(Theme.muted)
                Spacer()
                Text(value.map(format) ?? noLimit)
                    .font(Fonts.headline(18))
                    .foregroundStyle(Theme.ink)
                    .contentTransition(.numericText())
            }
            Slider(value: Binding(get: { shown }, set: { v in
                let snapped = (v / step).rounded() * step
                let atEnd = noLimitAtTop ? snapped >= range.upperBound : snapped <= range.lowerBound
                value = atEnd ? nil : snapped
            }), in: range, step: step)
            .tint(Theme.accent)
            .accessibilityLabel(title)
            .accessibilityValue(value.map(format) ?? noLimit)
        }
    }
}

/// Two thumbs on one track: "60–120 m²". Either end can mean "no limit".
struct RangeSlider: View {
    let title: String
    @Binding var low: Double?
    @Binding var high: Double?
    let range: ClosedRange<Double>
    let step: Double
    let unit: String
    var showsHeader = true

    @State private var width: CGFloat = 1

    private var lo: Double { low ?? range.lowerBound }
    private var hi: Double { high ?? range.upperBound }

    var body: some View {
        VStack(alignment: .leading, spacing: 10) {
            if showsHeader {
                HStack(alignment: .firstTextBaseline) {
                    Text(title).font(Fonts.medium(15)).foregroundStyle(Theme.muted)
                    Spacer()
                    Text(label).font(Fonts.headline(18)).foregroundStyle(Theme.ink)
                }
            }
            GeometryReader { geo in
                let w = geo.size.width - 28
                ZStack(alignment: .leading) {
                    Capsule().fill(Theme.line).frame(height: 6).padding(.horizontal, 14)
                    Capsule().fill(Theme.accent)
                        .frame(width: max(0, x(hi, w) - x(lo, w)), height: 6)
                        .offset(x: 14 + x(lo, w))
                    thumb.offset(x: x(lo, w))
                        .gesture(DragGesture(minimumDistance: 3, coordinateSpace: .global).onChanged { g in
                            // Measured on the screen, so scrolling the page never moves a thumb.
                            guard abs(g.translation.width) >= abs(g.translation.height) else { return }
                            let v = value(at: g.location.x - geo.frame(in: .global).minX - 14, w)
                            let capped = min(v, hi - step)
                            low = capped <= range.lowerBound ? nil : capped
                        })
                        .accessibilityElement()
                        .accessibilityLabel("\(title), mindst")
                        .accessibilityValue(low.map { "\(Format.num($0)) \(unit)" } ?? "Ingen grænse")
                        .accessibilityAdjustableAction { dir in
                            let v = lo + (dir == .increment ? step : -step)
                            low = v <= range.lowerBound ? nil : min(v, hi - step)
                        }
                    thumb.offset(x: x(hi, w))
                        .gesture(DragGesture(minimumDistance: 3, coordinateSpace: .global).onChanged { g in
                            guard abs(g.translation.width) >= abs(g.translation.height) else { return }
                            let v = value(at: g.location.x - geo.frame(in: .global).minX - 14, w)
                            let capped = max(v, lo + step)
                            high = capped >= range.upperBound ? nil : capped
                        })
                        .accessibilityElement()
                        .accessibilityLabel("\(title), højst")
                        .accessibilityValue(high.map { "\(Format.num($0)) \(unit)" } ?? "Ingen grænse")
                        .accessibilityAdjustableAction { dir in
                            let v = hi + (dir == .increment ? step : -step)
                            high = v >= range.upperBound ? nil : max(v, lo + step)
                        }
                }
                .frame(height: 28)
            }
            .frame(height: 28)
        }
    }

    private var thumb: some View {
        Capsule().fill(.white)
            .frame(width: 38, height: 24)
            .shadow(color: .black.opacity(0.16), radius: 4, y: 2)
            .overlay(Capsule().strokeBorder(Theme.line, lineWidth: 0.5))
            .frame(width: 28)
            .contentShape(Rectangle().size(width: 44, height: 44).offset(x: -8, y: -8))
    }

    private var label: String {
        switch (low, high) {
        case (nil, nil): "Alle"
        case (let l?, nil): "Fra \(Format.num(l)) \(unit)"
        case (nil, let h?): "Op til \(Format.num(h)) \(unit)"
        case (let l?, let h?): "\(Format.num(l))–\(Format.num(h)) \(unit)"
        }
    }

    private func x(_ v: Double, _ w: CGFloat) -> CGFloat {
        CGFloat((v - range.lowerBound) / (range.upperBound - range.lowerBound)) * w
    }

    private func value(at x: CGFloat, _ w: CGFloat) -> Double {
        let f = min(max(Double(x / max(w, 1)), 0), 1)
        let v = range.lowerBound + f * (range.upperBound - range.lowerBound)
        return (v / step).rounded() * step
    }
}

/// Number of rooms as Liquid Glass choices: "Alle 1+ 2+ 3+ 4+ 5+".
struct RoomsPicker: View {
    @Binding var minRooms: Double?

    var body: some View {
        VStack(alignment: .leading, spacing: 8) {
            Text("Værelser").font(Fonts.medium(15)).foregroundStyle(Theme.muted)
            GlassChoices(options: [0, 1, 2, 3, 4, 5], selection: Binding(get: { Int(minRooms ?? 0) }, set: { minRooms = $0 == 0 ? nil : Double($0) }),
                         label: { $0 == 0 ? "Alle" : "\($0)+" })
        }
    }
}

// MARK: - Tab bar

enum AppTab: Int, CaseIterable {
    case home, insights, ai, applications, search

    var title: String {
        switch self {
        case .home: "Boliger"
        case .insights: "Indsigt"
        case .ai: "Spørg AI"
        case .applications: "Ansøgninger"
        case .search: "Søgning"
        }
    }

    var selectedIcon: String {
        switch self {
        case .home: "house.fill"
        case .insights: "chart.bar.fill"
        case .ai: "sparkles"
        case .applications: "tray.full.fill"
        case .search: "slider.horizontal.3"
        }
    }

    var icon: String {
        switch self {
        case .home: "house"
        case .insights: "chart.bar"
        case .ai: "sparkles"
        case .applications: "tray.full"
        case .search: "slider.horizontal.3"
        }
    }
}

/// A floating Liquid Glass capsule. The selected tab is a green pill (the reference's selected menu item, in
/// green); the AI orb sits in the middle.
struct FloatingTabBar: View {
    @Binding var selection: AppTab
    var badge: [AppTab: Int] = [:]
    @Namespace private var pill

    var body: some View {
        HStack(spacing: 0) {
            ForEach(AppTab.allCases, id: \.self) { tab in
                if tab == .ai {
                    Button { selection = .ai } label: {
                        Orb(size: 52, working: false)
                    }
                    .buttonStyle(.plain)
                    .frame(maxWidth: .infinity)
                    .accessibilityLabel("Spørg AI")
                    .accessibilityAddTraits(selection == .ai ? .isSelected : [])
                } else {
                    Button { withAnimation(.snappy(duration: 0.3)) { selection = tab } } label: {
                        Image(systemName: selection == tab ? tab.selectedIcon : tab.icon)
                            .font(.system(size: 19, weight: .semibold))
                            .foregroundStyle(selection == tab ? .white : Theme.ink.opacity(0.75))
                            .frame(width: 52, height: 52)
                            .background {
                                if selection == tab {
                                    Circle().fill(Theme.greenCard).matchedGeometryEffect(id: "pill", in: pill)
                                }
                            }
                            .overlay(alignment: .topTrailing) {
                                if let n = badge[tab], n > 0 {
                                    Text("\(min(n, 99))")
                                        .font(.system(size: 10, weight: .bold))
                                        .foregroundStyle(.white)
                                        .padding(.horizontal, 5).padding(.vertical, 2)
                                        .background(Theme.accent, in: Capsule())
                                        .offset(x: 2, y: -2)
                                }
                            }
                    }
                    .buttonStyle(.plain)
                    .frame(maxWidth: .infinity)
                    .accessibilityLabel(tab.title)
                    .accessibilityAddTraits(selection == tab ? .isSelected : [])
                }
            }
        }
        .padding(.horizontal, 8)
        .frame(height: 68)
        .glassEffect(.regular.interactive(), in: .capsule)
        .padding(.horizontal, 20)
    }
}

// MARK: - Overview cards (the reference's "My balance" / "Savings account")

/// A summary card: icon tile, title and subtitle, a large value with a small pill, and a footer link.
/// `filled` gives the green card; the others are white with a soft grey footer.
struct OverviewCard: View {
    let icon: String
    let title: String
    let subtitle: String
    let value: String
    var pill: String?
    var footer: String?
    var filled = false
    var action: (() -> Void)?

    var body: some View {
        VStack(spacing: 0) {
            VStack(alignment: .leading, spacing: 18) {
                HStack(spacing: 12) {
                    Image(systemName: icon)
                        .font(.system(size: 18, weight: .semibold))
                        .foregroundStyle(filled ? Theme.accent : Theme.ink)
                        .frame(width: 44, height: 44)
                        .background(filled ? Color.white : Theme.well, in: RoundedRectangle(cornerRadius: 12, style: .continuous))
                        .overlay(RoundedRectangle(cornerRadius: 12, style: .continuous).strokeBorder(filled ? .clear : Theme.line))
                    VStack(alignment: .leading, spacing: 2) {
                        Text(title).font(Fonts.headline(17)).foregroundStyle(filled ? .white : Theme.ink)
                        Text(subtitle).font(Fonts.body(13)).foregroundStyle(filled ? Theme.mint : Theme.muted).lineLimit(1)
                    }
                    Spacer(minLength: 0)
                }
                HStack(alignment: .firstTextBaseline, spacing: 10) {
                    Text(value)
                        .font(Fonts.number(34))
                        .foregroundStyle(filled ? .white : Theme.ink)
                        .contentTransition(.numericText())
                        .lineLimit(1)
                        .minimumScaleFactor(0.7)
                    if let pill { Pill(text: pill, onGreen: filled) }
                }
            }
            .padding(18)
            .frame(maxWidth: .infinity, alignment: .leading)
            .background(filled ? AnyShapeStyle(Theme.greenCard) : AnyShapeStyle(Theme.card))
            if let footer {
                Button { action?() } label: {
                    HStack {
                        Text(footer).font(Fonts.medium(15)).foregroundStyle(Theme.ink.opacity(0.8))
                        Spacer()
                        Image(systemName: "arrow.right").font(.system(size: 15, weight: .medium)).foregroundStyle(Theme.ink)
                    }
                    .padding(.horizontal, 18)
                    .frame(height: 50)
                    .background(filled ? Theme.card : Theme.well)
                }
                .buttonStyle(.plain)
                .disabled(action == nil)
            }
        }
        .clipShape(RoundedRectangle(cornerRadius: 22, style: .continuous))
        .overlay(RoundedRectangle(cornerRadius: 22, style: .continuous).strokeBorder(Theme.line.opacity(filled ? 0 : 1)))
        .accessibilityElement(children: .combine)
    }
}

/// "+3.2 % ↑": a small pill next to a number.
struct Pill: View {
    let text: String
    var onGreen = false

    var body: some View {
        Text(text)
            .font(Fonts.caption(12))
            .foregroundStyle(onGreen ? Theme.accent : Theme.skyText)
            .padding(.horizontal, 8).padding(.vertical, 4)
            .background(onGreen ? Color.white : Theme.sky, in: Capsule())
    }
}

/// "• Aktiv": a coloured dot and a word, like the reference's status column.
struct StatusText: View {
    let text: String
    let color: Color

    var body: some View {
        HStack(spacing: 6) {
            Circle().fill(color).frame(width: 7, height: 7)
            Text(text).font(Fonts.medium(13)).foregroundStyle(color)
        }
    }
}

/// Two or three choices with a green pill on the chosen one ("Monthly / Yearly").
struct GreenSegmented<T: Hashable>: View {
    let options: [(T, String)]
    @Binding var selection: T
    @Namespace private var ns

    var body: some View {
        HStack(spacing: 2) {
            ForEach(options, id: \.0) { value, label in
                let on = selection == value
                Button { withAnimation(.snappy(duration: 0.25)) { selection = value } } label: {
                    HStack(spacing: 5) {
                        if on { Circle().fill(.white).frame(width: 5, height: 5) }
                        Text(label)
                    }
                    .font(Fonts.medium(14))
                    .foregroundStyle(on ? .white : Theme.ink)
                    .padding(.horizontal, 14).frame(height: 34)
                    .background {
                        if on { Capsule().fill(Theme.accent).matchedGeometryEffect(id: "seg", in: ns) }
                    }
                }
                .buttonStyle(.plain)
                .accessibilityAddTraits(on ? .isSelected : [])
            }
        }
        .padding(3)
        .background(Theme.well, in: Capsule())
    }
}

/// The green tooltip on a chart (black in the reference; green here).
struct ChartTooltip: View {
    let title: String
    let rows: [(String, String)]

    var body: some View {
        VStack(alignment: .leading, spacing: 4) {
            Text(title).font(Fonts.caption(11)).foregroundStyle(Theme.mint)
            ForEach(rows, id: \.0) { k, v in
                HStack(spacing: 14) {
                    Text(k).font(Fonts.caption(12)).foregroundStyle(Theme.mint)
                    Spacer(minLength: 0)
                    Text(v).font(Fonts.headline(13)).foregroundStyle(.white)
                }
            }
        }
        .padding(.horizontal, 12).padding(.vertical, 9)
        .frame(minWidth: 140)
        .background(Theme.greenCard, in: RoundedRectangle(cornerRadius: 12, style: .continuous))
        .shadow(color: Theme.deep.opacity(0.25), radius: 8, y: 4)
    }
}
