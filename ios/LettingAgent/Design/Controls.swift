import Charts
import LettingCore
import SwiftUI

// Controls for "Din søgning", built on Apple's iOS 26 pieces: the Liquid Glass `Slider` with tick marks,
// Swift Charts, and glass buttons that morph between choices.

/// Apple's new slider with tick marks and a haptic tick per step. `nil` is "no limit" at one end.
struct TickSlider: View {
    let title: String
    @Binding var value: Double?
    let range: ClosedRange<Double>
    let step: Double
    /// A tick (with label) every this much.
    let tickEvery: Double
    var noLimit = "Ingen grænse"
    var noLimitAtTop = true
    let format: (Double) -> String
    var tickLabel: ((Double) -> String)?
    var showsHeader = true

    var body: some View {
        let end = noLimitAtTop ? range.upperBound : range.lowerBound
        // Ticks only at round values (not one per step).
        let first = (range.lowerBound / tickEvery).rounded(.up) * tickEvery
        let ticks = Array(stride(from: first, through: range.upperBound, by: tickEvery))
        VStack(alignment: .leading, spacing: 8) {
            if showsHeader {
                HStack(alignment: .firstTextBaseline) {
                    Text(title).font(Fonts.medium(15)).foregroundStyle(Theme.muted)
                    Spacer()
                    Text(value.map(format) ?? noLimit)
                        .font(Fonts.headline(18)).foregroundStyle(Theme.ink)
                        .contentTransition(.numericText())
                        .animation(.snappy, value: value)
                }
            }
            Slider(value: Binding(get: { value ?? end }, set: { v in
                let snapped = (v / step).rounded() * step
                value = snapped == end ? nil : snapped
            }), in: range) {
                Text(title)
            } ticks: {
                SliderTickContentForEach(ticks, id: \.self) { v in
                    SliderTick(v) { Text(tickLabel?(v) ?? "").font(Fonts.caption(11)).foregroundStyle(Theme.muted) }
                }
            }
            .tint(Theme.accent)
            .accessibilityValue(value.map(format) ?? noLimit)
        }
        .sensoryFeedback(.selection, trigger: value)
    }
}

/// How many listings the phone has seen at each value, binned.
struct Histogram {
    struct Bin: Identifiable { let start: Double; let count: Int; var id: Double { start } }
    let bins: [Bin]
    let step: Double

    init(values: [Double], range: ClosedRange<Double>, step: Double) {
        self.step = step
        var counts: [Double: Int] = [:]
        for v in values {
            let c = min(max(v, range.lowerBound), range.upperBound - step)
            counts[(c / step).rounded(.down) * step, default: 0] += 1
        }
        bins = stride(from: range.lowerBound, to: range.upperBound, by: step).map { Bin(start: $0, count: counts[$0] ?? 0) }
    }
}

/// A histogram of what the market looks like, with the chosen part in deep green; drag on it or on the
/// slider underneath. Like a price filter in a booking app, made from the listings this phone has seen.
struct HistogramChart: View {
    let histogram: Histogram
    let range: ClosedRange<Double>
    let selected: ClosedRange<Double>
    /// Called with the value under the finger when the user drags on the chart.
    let onDrag: (Double) -> Void

    var body: some View {
        Chart(histogram.bins) { bin in
            let mid = bin.start + histogram.step / 2
            let gap = histogram.step * 0.12
            RectangleMark(xStart: .value("Fra", bin.start + gap), xEnd: .value("Til", bin.start + histogram.step - gap),
                          yStart: .value("Bund", 0), yEnd: .value("Antal", bin.count))
                .foregroundStyle(selected.contains(mid) ? Theme.accent : Theme.accent.opacity(0.16))
                .cornerRadius(3)
        }
        .chartXScale(domain: range)
        .chartXAxis(.hidden)
        .chartYAxis(.hidden)
        .chartOverlay { proxy in
            GeometryReader { geo in
                let pick = { (localX: CGFloat) in
                    guard let plot = proxy.plotFrame else { return }
                    if let v: Double = proxy.value(atX: localX - geo[plot].origin.x) { onDrag(min(max(v, range.lowerBound), range.upperBound)) }
                }
                Rectangle().fill(.clear).contentShape(Rectangle())
                    // A tap or a clearly sideways drag sets the value. The drag is measured on the screen
                    // (global), so scrolling the page up or down never counts as a sideways drag.
                    .gesture(SpatialTapGesture().onEnded { pick($0.location.x) })
                    .simultaneousGesture(DragGesture(minimumDistance: 12, coordinateSpace: .global).onChanged { g in
                        let dx = abs(g.translation.width), dy = abs(g.translation.height)
                        guard dx > 12, dx > dy * 2 else { return }
                        pick(g.location.x - geo.frame(in: .global).minX)
                    })
            }
        }
        .frame(height: 76)
        .animation(.snappy(duration: 0.2), value: selected)
        .accessibilityHidden(true)
    }
}

/// Budget: the rents the phone has seen as a histogram, and Apple's ticked slider for the limit.
struct BudgetControl: View {
    @Binding var maxRent: Double?
    let rents: [Double]
    static let range: ClosedRange<Double> = 4000...40000

    var body: some View {
        let r = Self.range
        let histogram = Histogram(values: rents, range: r, step: 1000)
        let limit = maxRent ?? r.upperBound
        let within = rents.filter { $0 <= limit }.count
        VStack(alignment: .leading, spacing: 10) {
            HStack(alignment: .firstTextBaseline) {
                VStack(alignment: .leading, spacing: 2) {
                    Text("Husleje i alt inkl. aconto").font(Fonts.medium(15)).foregroundStyle(Theme.muted)
                    Text(maxRent.map { "Højst \(NotificationText.kr($0))" } ?? "Ingen grænse")
                        .font(Fonts.title(22)).foregroundStyle(Theme.ink)
                        .contentTransition(.numericText()).animation(.snappy, value: maxRent)
                }
                Spacer()
                if !rents.isEmpty { Pill(text: "\(within) af \(rents.count) boliger") }
            }
            if !rents.isEmpty {
                HistogramChart(histogram: histogram, range: r, selected: r.lowerBound...limit) { v in
                    let snapped = (v / 500).rounded() * 500
                    maxRent = snapped >= r.upperBound ? nil : max(r.lowerBound + 500, snapped)
                }
                .padding(.horizontal, 14)
            }
            TickSlider(title: "Budget", value: $maxRent, range: r, step: 500, tickEvery: 5000,
                       format: { NotificationText.kr($0) }, tickLabel: { "\(Int($0 / 1000))k" }, showsHeader: false)
        }
    }
}

/// Size: the sizes the phone has seen as a histogram, and a two-thumb slider for from–to.
struct SizeControl: View {
    @Binding var minM2: Double?
    @Binding var maxM2: Double?
    let sizes: [Double]
    static let range: ClosedRange<Double> = 20...200

    var body: some View {
        let r = Self.range
        let lo = minM2 ?? r.lowerBound, hi = maxM2 ?? r.upperBound
        let within = sizes.filter { $0 >= lo && $0 <= hi }.count
        VStack(alignment: .leading, spacing: 10) {
            HStack(alignment: .firstTextBaseline) {
                VStack(alignment: .leading, spacing: 2) {
                    Text("Areal").font(Fonts.medium(15)).foregroundStyle(Theme.muted)
                    Text(label).font(Fonts.title(22)).foregroundStyle(Theme.ink)
                        .contentTransition(.numericText()).animation(.snappy, value: lo + hi)
                }
                Spacer()
                if !sizes.isEmpty { Pill(text: "\(within) af \(sizes.count) boliger") }
            }
            if !sizes.isEmpty {
                HistogramChart(histogram: Histogram(values: sizes, range: r, step: 5), range: r, selected: lo...hi) { v in
                    let snapped = (v / 5).rounded() * 5
                    // Move the nearer thumb.
                    if abs(snapped - lo) <= abs(snapped - hi) {
                        let n = min(snapped, hi - 5); minM2 = n <= r.lowerBound ? nil : n
                    } else {
                        let n = max(snapped, lo + 5); maxM2 = n >= r.upperBound ? nil : n
                    }
                }
                .padding(.horizontal, 14)
            }
            RangeSlider(title: "Areal", low: $minM2, high: $maxM2, range: r, step: 5, unit: "m²", showsHeader: false)
        }
        .sensoryFeedback(.selection, trigger: lo + hi)
    }

    private var label: String {
        switch (minM2, maxM2) {
        case (nil, nil): "Alle størrelser"
        case (let l?, nil): "Fra \(Format.num(l)) m²"
        case (nil, let h?): "Op til \(Format.num(h)) m²"
        case (let l?, let h?): "\(Format.num(l))–\(Format.num(h)) m²"
        }
    }
}

/// A row of choices as Liquid Glass; the chosen one is green glass and the highlight morphs between them.
struct GlassChoices<T: Hashable>: View {
    let options: [T]
    @Binding var selection: T
    let label: (T) -> String
    var icon: ((T) -> String)?
    @Namespace private var ns

    var body: some View {
        GlassEffectContainer(spacing: 8) {
            HStack(spacing: 8) {
                ForEach(options, id: \.self) { o in
                    let on = o == selection
                    Button { withAnimation(.snappy(duration: 0.3)) { selection = o } } label: {
                        VStack(spacing: 4) {
                            if let icon { Image(systemName: icon(o)).font(.system(size: 17, weight: .semibold)) }
                            Text(label(o)).font(icon == nil ? Fonts.headline(15) : Fonts.caption(11))
                        }
                        .foregroundStyle(on ? .white : Theme.ink)
                        .frame(maxWidth: .infinity, minHeight: icon == nil ? 46 : 58)
                    }
                    .buttonStyle(.plain)
                    .glassEffect(on ? .regular.tint(Theme.accent).interactive() : .regular.interactive(),
                                 in: .rect(cornerRadius: 16))
                    .glassEffectID(on ? "chosen" : "\(o)", in: ns)
                    .accessibilityLabel(label(o))
                    .accessibilityAddTraits(on ? .isSelected : [])
                }
            }
        }
        .sensoryFeedback(.selection, trigger: selection)
    }
}

/// "Passer til 48 boliger lige nu": the search's effect while it is being changed.
struct MatchCountBar: View {
    let count: Int
    let total: Int

    var body: some View {
        HStack(spacing: 12) {
            Orb(size: 30)
            VStack(alignment: .leading, spacing: 0) {
                Text("\(count) boliger passer lige nu")
                    .font(Fonts.headline(16)).foregroundStyle(Theme.ink)
                    .contentTransition(.numericText()).animation(.snappy, value: count)
                Text("af \(total), appen har set hos dine udlejere").font(Fonts.caption(12)).foregroundStyle(Theme.muted)
            }
            Spacer(minLength: 0)
        }
        .padding(.horizontal, 14).padding(.vertical, 10)
        .glassEffect(.regular, in: .capsule)
        .padding(.horizontal, 20)
        .accessibilityElement(children: .combine)
        .accessibilityAddTraits(.updatesFrequently)
    }
}
