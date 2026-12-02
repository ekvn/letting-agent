import Charts
import LettingCore
import SwiftUI

/// Indsigt: what the market looks like from the listings this phone has seen, in charts, with the
/// AI's findings on top. Everything is computed on the phone.
struct InsightsScreen: View {
    @Environment(AppModel.self) private var model

    var body: some View {
        // Only available homes: reserved and let ones are on some landlords' pages, but cannot be rented.
        let all = model.snap.records.values.filter { $0.listing.open }
        let s = model.search
        // Only the areas the user searches in; Heimstaden alone lists all of Denmark.
        let records = (s.zipCodes.isEmpty && s.areas.isEmpty) ? all : all.filter {
            Filters.zipMatches($0.listing.zip, s.zipCodes) || Filters.areaMatches(city: $0.listing.city, address: $0.listing.address, s.areas)
        }
        ScrollView {
            VStack(alignment: .leading, spacing: 18) {
                VStack(alignment: .leading, spacing: 4) {
                    Text("Indsigt").font(Fonts.display(32)).foregroundStyle(Theme.ink)
                    Text(s.zipCodes.isEmpty ? "Ud fra \(records.count) boliger, appen har set hos dine udlejere." : "Ud fra \(records.count) boliger i dine områder, som appen har set.").font(Fonts.body(15)).foregroundStyle(Theme.muted)
                }
                findings(records)
                overview(records)
                newPerDay(records)
                pricePerArea(records)
                rentLevels(records)
                funnel(records)
                landlords(records)
            }
            .padding(20)
        }
        .scrollIndicators(.hidden)
        .tabBarSpace()
        .screenBackground()
    }

    // MARK: Cards

    private func findings(_ records: [ListingRecord]) -> some View {
        let names = Dictionary(records.compactMap { r in r.listing.zip.flatMap { z in Areas.area(for: z).map { (z, $0.name) } } }, uniquingKeysWith: { a, _ in a })
        let lines = Insights.findings(records, search: model.search, now: Date(), names: names)
        return VStack(alignment: .leading, spacing: 14) {
            HStack(spacing: 10) {
                Orb(size: 30)
                Text("AI-indsigt").font(Fonts.headline(16)).foregroundStyle(.white)
                Spacer()
                Button { model.askAI("Hvad er billigst pr. m²?") } label: {
                    Text("Spørg").font(Fonts.headline(13)).foregroundStyle(Theme.night)
                        .padding(.horizontal, 12).padding(.vertical, 6).background(Color(hex: 0xE6F6EC), in: Capsule())
                }
            }
            if lines.isEmpty {
                Text("Når appen har set flere boliger, finder den mønstre i priser og nye boliger her.")
                    .font(Fonts.body(15)).foregroundStyle(.white.opacity(0.85))
            }
            ForEach(lines, id: \.self) { line in
                HStack(alignment: .top, spacing: 10) {
                    Circle().fill(Theme.mint).frame(width: 6, height: 6).padding(.top, 8)
                    Text(line).font(Fonts.body(15)).foregroundStyle(.white.opacity(0.92))
                }
            }
        }
        .padding(18)
        .background(Theme.greenCard,
                    in: RoundedRectangle(cornerRadius: 24, style: .continuous))
    }

    /// Two white summary cards, like the reference's savings and investment cards.
    private func overview(_ records: [ListingRecord]) -> some View {
        let ppm = records.compactMap { r -> Double? in
            guard let m2 = r.listing.m2, m2 > 0, let rent = r.rent else { return nil }
            let v = rent / m2
            return (50...600).contains(v) ? v : nil
        }
        let median = ppm.isEmpty ? nil : Int(PriceCheck.median(ppm).rounded())
        let open = model.board.filter { $0.boardStatus != .rejected }.count
        let viewings = model.board.filter { $0.boardStatus == .viewing || $0.boardStatus == .offer }.count
        return VStack(spacing: 14) {
            OverviewCard(icon: "square.dashed", title: "Pris pr. m²", subtitle: "Median i dine områder",
                         value: median.map { "\($0) kr." } ?? "–", pill: ppm.isEmpty ? nil : "\(ppm.count) boliger",
                         footer: "Spørg AI om det billigste") { model.askAI("Hvad er billigst pr. m²?") }
            OverviewCard(icon: "tray.full", title: "Ansøgninger", subtitle: "Søgt, fremvisning og tilbud",
                         value: "\(open)", pill: viewings > 0 ? "\(viewings) fremvisninger" : nil,
                         footer: "Se ansøgninger") { model.tab = .applications }
        }
    }

    private func chartCard<C: View>(_ title: String, _ subtitle: String, @ViewBuilder _ chart: () -> C) -> some View {
        VStack(alignment: .leading, spacing: 12) {
            VStack(alignment: .leading, spacing: 2) {
                Text(title).font(Fonts.headline(17)).foregroundStyle(Theme.ink)
                Text(subtitle).font(Fonts.body(13)).foregroundStyle(Theme.muted)
            }
            chart()
        }
        .card()
    }

    private func newPerDay(_ records: [ListingRecord]) -> some View {
        NewListingsChart(records: records)
    }

    private func pricePerArea(_ records: [ListingRecord]) -> some View {
        let areas = Insights.pricePerArea(records)
        return chartCard("Pris pr. m²", "Median husleje pr. m² efter postnummer") {
            if areas.isEmpty {
                Text("For få boliger med pris og størrelse endnu.").font(Fonts.body(14)).foregroundStyle(Theme.muted)
            } else {
                let top = Double(areas.map(\.median).max() ?? 1)
                VStack(spacing: 12) {
                    ForEach(areas, id: \.zip) { a in
                        BarRow(label: label(a.zip), value: "\(a.median) kr.", fraction: Double(a.median) / top,
                               color: Theme.accent, detail: "\(a.count) boliger")
                    }
                }
            }
        }
    }

    private func label(_ zip: String) -> String {
        guard let a = Areas.area(for: zip) else { return zip }
        return "\(zip) \(a.name)"
    }

    private func rentLevels(_ records: [ListingRecord]) -> some View {
        let buckets = Insights.rentBuckets(records)
        let budget = model.search.maxTotalRent ?? model.search.maxRent
        return chartCard("Husleje", budget.map { "Fordeling af husleje – din grænse er \(Format.kr($0))" } ?? "Fordeling af husleje pr. måned") {
            if buckets.isEmpty {
                Text("Ingen boliger med husleje endnu.").font(Fonts.body(14)).foregroundStyle(Theme.muted)
            } else {
                // Each bar spans exactly its 2.000 kr. interval, with a small gap, so bars never overlap
                // however many intervals there are.
                let step = 2000.0, gap = step * 0.12
                let lo = Double(buckets.first!.from), hi = Double(buckets.last!.from) + step
                Chart {
                    ForEach(buckets, id: \.from) { b in
                        let start = Double(b.from)
                        RectangleMark(xStart: .value("Fra", start + gap), xEnd: .value("Til", start + step - gap),
                                      yStart: .value("Bund", 0), yEnd: .value("Antal", b.count))
                            .foregroundStyle(budget.map { start + step <= $0 } ?? true ? Theme.accent : Theme.accent.opacity(0.18))
                            .cornerRadius(3)
                    }
                    if let budget {
                        RuleMark(x: .value("Budget", budget))
                            .foregroundStyle(Theme.ink)
                            .lineStyle(StrokeStyle(lineWidth: 1.5, dash: [4, 3]))
                    }
                }
                .chartXScale(domain: lo...hi)
                .chartXAxis { AxisMarks(values: .automatic(desiredCount: 5)) { v in
                    AxisValueLabel { if let n = v.as(Double.self) { Text("\(Int(n / 1000))k").foregroundStyle(Theme.muted) } }
                } }
                .chartYAxis { AxisMarks(position: .leading, values: .automatic(desiredCount: 4)) { _ in
                    AxisGridLine().foregroundStyle(Theme.line)
                    AxisValueLabel().foregroundStyle(Theme.muted)
                } }
                .frame(height: 170)
            }
        }
    }

    private func funnel(_ records: [ListingRecord]) -> some View {
        let f = Insights.funnel(records)
        return chartCard("Dine ansøgninger", "Hvor dine ansøgninger står") {
            let top = Double(max(1, f.map(\.1).max() ?? 1))
            VStack(spacing: 12) {
                ForEach(f, id: \.0) { item in
                    BarRow(label: item.0.title, value: "\(item.1)", fraction: Double(item.1) / top,
                           color: item.0 == .rejected ? Theme.muted.opacity(0.45) : Theme.accent, detail: nil)
                }
            }
        }
    }

    private func landlords(_ records: [ListingRecord]) -> some View {
        VStack(alignment: .leading, spacing: 12) {
            Text("Udlejere").font(Fonts.headline(17))
            ForEach(model.search.followed, id: \.self) { id in
                let st = model.snap.sources[id]
                let onPage = model.snap.records.values.filter { $0.listing.sourceId == id && $0.present }
                let available = onPage.filter(\.listing.open).count
                HStack {
                    Circle().fill(st?.outcome == .ok ? Theme.ok : st?.outcome == nil || st?.outcome == .notChecked ? Theme.muted : Theme.warn)
                        .frame(width: 8, height: 8)
                    Text(model.catalogue.source(id)?.landlord ?? id).font(Fonts.medium(15))
                    Spacer()
                    Text(available == onPage.count ? "\(available) ledige" : "\(available) ledige af \(onPage.count)")
                        .font(Fonts.body(14)).foregroundStyle(Theme.muted)
                }
            }
        }
        .card()
    }
}

/// One labelled bar: the label and value above, the bar below (no labels on top of bars).
struct BarRow: View {
    let label: String
    let value: String
    let fraction: Double
    let color: Color
    let detail: String?

    var body: some View {
        VStack(alignment: .leading, spacing: 5) {
            HStack(alignment: .firstTextBaseline) {
                Text(label).font(Fonts.medium(14)).foregroundStyle(Theme.ink).lineLimit(1)
                if let detail { Text(detail).font(Fonts.caption(12)).foregroundStyle(Theme.muted) }
                Spacer()
                Text(value).font(Fonts.headline(14)).foregroundStyle(Theme.ink)
            }
            GeometryReader { g in
                ZStack(alignment: .leading) {
                    Capsule().fill(Theme.well)
                    Capsule().fill(color).frame(width: max(8, g.size.width * min(1, max(0, fraction))))
                }
            }
            .frame(height: 10)
        }
        .accessibilityElement(children: .combine)
    }
}

/// Bar fills from the reference: pale green fading down, and a deep green bar for the highlighted one.
enum Charts {
    static let soft = LinearGradient(colors: [Theme.accent.opacity(0.22), Theme.accent.opacity(0.04)], startPoint: .top, endPoint: .bottom)
    static let strong = LinearGradient(colors: [Theme.accent, Theme.accent.opacity(0.45)], startPoint: .top, endPoint: .bottom)
}

/// New listings per day, like the reference's cash-flow chart: pale bars, the chosen day in deep green with a
/// green tooltip. Tap or drag across the chart to choose a day.
struct NewListingsChart: View {
    let records: [ListingRecord]
    @State private var span = 14
    @State private var selected: Date?

    var body: some View {
        let days = Insights.newPerDay(records, days: span, now: Date())
        let total = days.map(\.all).reduce(0, +)
        let shown = selectedDay(days) ?? days.last(where: { $0.all > 0 })
        VStack(alignment: .leading, spacing: 14) {
            HStack(alignment: .top) {
                VStack(alignment: .leading, spacing: 4) {
                    Text("Nye boliger").font(Fonts.medium(15)).foregroundStyle(Theme.muted)
                    Text("\(total)").font(Fonts.number(34)).foregroundStyle(Theme.ink).contentTransition(.numericText())
                }
                Spacer()
                GreenSegmented(options: [(14, "14 dage"), (30, "30 dage")], selection: $span)
            }
            if total == 0 {
                Text("Boliger, der lå der, da du startede, tæller ikke som nye. Grafen fyldes op, efterhånden som appen finder nye.")
                    .font(Fonts.body(14)).foregroundStyle(Theme.muted)
            } else {
                Chart(days, id: \.date) { d in
                    let on = shown?.date == d.date
                    BarMark(x: .value("Dag", d.date, unit: .day), y: .value("Nye", d.all), width: .ratio(0.72))
                        .foregroundStyle(on ? Charts.strong : Charts.soft)
                        .clipShape(UnevenRoundedRectangle(topLeadingRadius: 6, topTrailingRadius: 6))
                        .annotation(position: .top, alignment: .center, spacing: 6,
                                    overflowResolution: .init(x: .fit(to: .chart), y: .disabled)) {
                            if on {
                                ChartTooltip(title: d.date.formatted(.dateTime.day().month(.wide)),
                                             rows: [("Nye", "\(d.all)"), ("Passer til dig", "\(d.matching)")])
                            }
                        }
                }
                .chartXSelection(value: $selected)
                .chartYScale(domain: 0...(Double(days.map(\.all).max() ?? 1) * 1.9))
                .chartXAxis { AxisMarks(values: .stride(by: .day, count: span == 14 ? 3 : 7)) { _ in
                    AxisValueLabel(format: .dateTime.day().month(.abbreviated)).foregroundStyle(Theme.muted)
                } }
                .chartYAxis { AxisMarks(position: .leading, values: .automatic(desiredCount: 4)) { _ in
                    AxisGridLine().foregroundStyle(Theme.line)
                    AxisValueLabel().foregroundStyle(Theme.muted)
                } }
                .frame(height: 220)
                .accessibilityLabel("Nye boliger pr. dag de sidste \(span) dage, i alt \(total)")
            }
        }
        .card()
    }

    private func selectedDay(_ days: [Insights.Day]) -> Insights.Day? {
        guard let selected else { return nil }
        return days.first { Calendar.current.isDate($0.date, inSameDayAs: selected) }
    }
}
