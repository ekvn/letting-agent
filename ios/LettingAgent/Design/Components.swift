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

    @State private var width: CGFloat = 1

    private var lo: Double { low ?? range.lowerBound }
    private var hi: Double { high ?? range.upperBound }

    var body: some View {
        VStack(alignment: .leading, spacing: 10) {
            HStack(alignment: .firstTextBaseline) {
                Text(title).font(Fonts.medium(15)).foregroundStyle(Theme.muted)
                Spacer()
                Text(label).font(Fonts.headline(18)).foregroundStyle(Theme.ink)
            }
            GeometryReader { geo in
                let w = geo.size.width - 28
                ZStack(alignment: .leading) {
                    Capsule().fill(Theme.line).frame(height: 6).padding(.horizontal, 14)
                    Capsule().fill(Theme.accent)
                        .frame(width: max(0, x(hi, w) - x(lo, w)), height: 6)
                        .offset(x: 14 + x(lo, w))
                    thumb.offset(x: x(lo, w))
                        .gesture(DragGesture(minimumDistance: 0).onChanged { g in
                            let v = value(at: g.location.x - 14, w)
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
                        .gesture(DragGesture(minimumDistance: 0).onChanged { g in
                            let v = value(at: g.location.x - 14, w)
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
        Circle().fill(.white)
            .frame(width: 28, height: 28)
            .shadow(color: .black.opacity(0.18), radius: 3, y: 1)
            .overlay(Circle().strokeBorder(Theme.accent, lineWidth: 2))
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

/// Number of rooms as a row of choices: "Alle 1+ 2+ 3+ 4+ 5+".
struct RoomsPicker: View {
    @Binding var minRooms: Double?

    var body: some View {
        VStack(alignment: .leading, spacing: 8) {
            Text("Værelser").font(Fonts.medium(15)).foregroundStyle(Theme.muted)
            HStack(spacing: 8) {
                ForEach([nil, 1.0, 2, 3, 4, 5] as [Double?], id: \.self) { n in
                    let selected = minRooms == n
                    Button { minRooms = n } label: {
                        Text(n.map { "\(Int($0))+" } ?? "Alle")
                            .font(Fonts.headline(15))
                            .foregroundStyle(selected ? .white : Theme.ink)
                            .frame(maxWidth: .infinity, minHeight: 44)
                            .background(selected ? Theme.night : Theme.well, in: RoundedRectangle(cornerRadius: 14, style: .continuous))
                    }
                    .buttonStyle(.plain)
                    .accessibilityLabel(n.map { "Mindst \(Int($0)) værelser" } ?? "Alle størrelser")
                    .accessibilityAddTraits(selected ? .isSelected : [])
                }
            }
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

/// A floating night-blue capsule with the AI orb in the middle (the reference's bottom bar, in blue).
struct FloatingTabBar: View {
    @Binding var selection: AppTab
    var badge: [AppTab: Int] = [:]

    var body: some View {
        HStack(spacing: 0) {
            ForEach(AppTab.allCases, id: \.self) { tab in
                if tab == .ai {
                    Button { selection = .ai } label: {
                        Orb(size: 54, working: false)
                            .overlay(Circle().strokeBorder(.white.opacity(selection == .ai ? 0.9 : 0), lineWidth: 2.5).padding(-4))
                    }
                    .buttonStyle(.plain)
                    .frame(maxWidth: .infinity)
                    .accessibilityLabel("Spørg AI")
                    .accessibilityAddTraits(selection == .ai ? .isSelected : [])
                } else {
                    Button { selection = tab } label: {
                        Image(systemName: selection == tab ? tab.selectedIcon : tab.icon)
                            .font(.system(size: 19, weight: .semibold))
                            .foregroundStyle(selection == tab ? Theme.night : .white.opacity(0.75))
                            .frame(width: 50, height: 50)
                            .background(selection == tab ? Color(hex: 0xD6E3FF) : .clear, in: Circle())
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
        .frame(height: 70)
        .background(Color(hex: 0x0E1A2B), in: Capsule())
        .shadow(color: Color(hex: 0x0E1A2B).opacity(0.25), radius: 18, y: 8)
        .padding(.horizontal, 20)
    }
}
