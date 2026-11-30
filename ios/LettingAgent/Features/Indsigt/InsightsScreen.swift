import Charts
import LettingCore
import SwiftUI

/// Indsigt: what the market looks like from the listings this phone has seen, in charts, with the
/// AI's findings on top. Everything is computed on the phone.
struct InsightsScreen: View {
    @Environment(AppModel.self) private var model

    var body: some View {
        let all = Array(model.snap.records.values)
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
                        .padding(.horizontal, 12).padding(.vertical, 6).background(Color(hex: 0xD6E3FF), in: Capsule())
                }
            }
            if lines.isEmpty {
                Text("Når appen har set flere boliger, finder den mønstre i priser og nye boliger her.")
                    .font(Fonts.body(15)).foregroundStyle(.white.opacity(0.85))
            }
            ForEach(lines, id: \.self) { line in
                HStack(alignment: .top, spacing: 10) {
                    Circle().fill(Color(hex: 0x8FB4FF)).frame(width: 6, height: 6).padding(.top, 8)
                    Text(line).font(Fonts.body(15)).foregroundStyle(.white.opacity(0.92))
                }
            }
        }
        .padding(18)
        .background(LinearGradient(colors: [Color(hex: 0x0E1A2B), Color(hex: 0x15284A)], startPoint: .topLeading, endPoint: .bottomTrailing),
                    in: RoundedRectangle(cornerRadius: 24, style: .continuous))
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
        let days = Insights.newPerDay(records, now: Date())
        let total = days.map(\.all).reduce(0, +)
        return chartCard("Nye boliger", total == 0 ? "Ingen nye boliger de sidste 14 dage endnu" : "\(total) de sidste 14 dage") {
            if total == 0 {
                Text("Boliger, der lå der, da du startede, tæller ikke som nye. Grafen fyldes op, efterhånden som appen finder nye.")
                    .font(Fonts.body(14)).foregroundStyle(Theme.muted)
            } else {
            Chart {
                ForEach(days, id: \.date) { d in
                    BarMark(x: .value("Dag", d.date, unit: .day), y: .value("Antal", d.matching))
                        .foregroundStyle(by: .value("Type", "Passer til dig"))
                        .cornerRadius(3)
                    BarMark(x: .value("Dag", d.date, unit: .day), y: .value("Antal", d.all - d.matching))
                        .foregroundStyle(by: .value("Type", "Andre"))
                        .cornerRadius(3)
                }
            }
            .chartForegroundStyleScale(["Passer til dig": Theme.accent, "Andre": Theme.sky])
            .chartXAxis { AxisMarks(values: .stride(by: .day, count: 3)) { _ in AxisValueLabel(format: .dateTime.day().month(.abbreviated)) } }
            .chartLegend(position: .bottom, alignment: .leading)
            .frame(height: 170)
            }
        }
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
                Chart {
                    ForEach(buckets, id: \.from) { b in
                        BarMark(x: .value("Husleje", b.from + 1000), y: .value("Antal", b.count), width: .fixed(16))
                            .foregroundStyle(budget.map { Double(b.from) < $0 } ?? true ? Theme.accent : Theme.sky)
                            .cornerRadius(4)
                    }
                    if let budget {
                        RuleMark(x: .value("Budget", budget))
                            .foregroundStyle(Theme.ink)
                            .lineStyle(StrokeStyle(lineWidth: 1.5, dash: [4, 3]))
                    }
                }
                .chartXAxis { AxisMarks(values: .automatic(desiredCount: 4)) { v in
                    AxisValueLabel { if let n = v.as(Int.self) { Text("\(n / 1000)k") } }
                } }
                .frame(height: 160)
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
                let count = records.filter { $0.listing.sourceId == id && $0.present }.count
                HStack {
                    Circle().fill(st?.outcome == .ok ? Theme.ok : st?.outcome == nil || st?.outcome == .notChecked ? Theme.muted : Theme.warn)
                        .frame(width: 8, height: 8)
                    Text(model.catalogue.source(id)?.landlord ?? id).font(Fonts.medium(15))
                    Spacer()
                    Text("\(count) boliger nu").font(Fonts.body(14)).foregroundStyle(Theme.muted)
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
