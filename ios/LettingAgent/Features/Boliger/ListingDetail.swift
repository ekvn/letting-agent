import Charts
import LettingCore
import SwiftUI

/// A listing: photos edge to edge, then facts, the AI's rating on a dark card, the price check as a
/// chart, and the way to the landlord. The user applies on the landlord's own page.
struct ListingDetail: View {
    @Environment(AppModel.self) private var model
    @Environment(\.dismiss) private var dismiss
    @Environment(\.openURL) private var openURL
    let key: String
    @State private var photo = 0

    var body: some View {
        if let r = model.record(key) {
            ScrollView {
                VStack(spacing: 0) {
                    gallery(r)
                    VStack(alignment: .leading, spacing: 18) {
                        titleBlock(r)
                        chips(r)
                        aiCard(r)
                        priceCard(r)
                        tiles(r)
                        if let d = r.facts?.description, !d.isEmpty {
                            VStack(alignment: .leading, spacing: 8) {
                                Text("Fra annoncen").font(Fonts.headline(17))
                                Text(d).font(Fonts.body(15)).foregroundStyle(Theme.ink.opacity(0.85)).lineSpacing(3)
                            }
                            .card()
                        }
                        Text("Du søger selv hos udlejeren. Appen søger aldrig for dig.")
                            .font(Fonts.caption(12)).foregroundStyle(Theme.muted)
                            .frame(maxWidth: .infinity)
                    }
                    .padding(20)
                    .background(Theme.paper, in: UnevenRoundedRectangle(topLeadingRadius: 30, topTrailingRadius: 30, style: .continuous))
                    .offset(y: -30)
                    .padding(.bottom, -30)
                }
            }
            .scrollIndicators(.hidden)
            .ignoresSafeArea(edges: .top)
            .screenBackground()
            .safeAreaInset(edge: .bottom) { actionBar(r) }
            .presentationDragIndicator(.hidden)
        } else {
            ContentUnavailableView("Boligen findes ikke længere", systemImage: "house.slash")
        }
    }

    // MARK: Parts

    private func gallery(_ r: ListingRecord) -> some View {
        let count = max(1, r.listing.images.count)
        return ZStack(alignment: .top) {
            TabView(selection: $photo) {
                ForEach(0..<count, id: \.self) { i in
                    ListingPhoto(record: r, height: 360, index: i).tag(i)
                }
            }
            .tabViewStyle(.page(indexDisplayMode: count > 1 ? .automatic : .never))
            .frame(height: 360)
            HStack {
                CircleButton(icon: "chevron.down", label: "Luk") { dismiss() }
                Spacer()
                if let url = URL(string: r.listing.url) {
                    ShareLink(item: url) {
                        Image(systemName: "square.and.arrow.up").font(.system(size: 16, weight: .semibold)).foregroundStyle(Theme.ink)
                            .frame(width: 44, height: 44).background(.regularMaterial, in: Circle())
                    }
                    .accessibilityLabel("Del annoncen")
                }
                CircleButton(icon: r.starred ? "star.fill" : "star", label: r.starred ? "Fjern stjerne" : "Giv stjerne", filled: true) {
                    model.toggleStar(r.key)
                }
            }
            .padding(.horizontal, 20)
            .padding(.top, 60)
        }
    }

    private func titleBlock(_ r: ListingRecord) -> some View {
        VStack(alignment: .leading, spacing: 6) {
            HStack(alignment: .firstTextBaseline) {
                Text(r.listing.address ?? r.listing.title ?? "Bolig")
                    .font(Fonts.title(24)).foregroundStyle(Theme.ink)
                Spacer(minLength: 10)
                Text(Format.kr(r.totalRent ?? r.rent)).font(Fonts.title(22)).foregroundStyle(Theme.ink)
            }
            HStack {
                Label([r.listing.zip, r.listing.city].compactMap { $0 }.joined(separator: " "), systemImage: "mappin")
                    .font(Fonts.body(14)).foregroundStyle(Theme.muted)
                Spacer()
                if let p = model.price(r) {
                    Text(p.level == .typical ? "Typisk pris" : p.level == .under ? "\(-p.pct) % under typisk" : "\(p.pct) % over typisk")
                        .font(Fonts.caption(12))
                        .foregroundStyle(p.level == .over ? Theme.warn : Theme.skyText)
                        .padding(.horizontal, 10).padding(.vertical, 5)
                        .background(p.level == .over ? Theme.warn.opacity(0.14) : Theme.sky, in: Capsule())
                }
            }
            if let t = r.listing.title, let a = r.listing.address, !t.hasPrefix(a) {
                Text(t).font(Fonts.medium(15)).foregroundStyle(Theme.ink.opacity(0.8))
            }
            Text("\(r.listing.landlord), \(Format.found(r.firstSeenAt).lowercased())")
                .font(Fonts.caption(12)).foregroundStyle(Theme.muted)
            if !r.present {
                Label("Ikke længere på udlejerens side (sidst set \(r.lastSeenAt.formatted(date: .abbreviated, time: .shortened)))",
                      systemImage: "exclamationmark.triangle")
                    .font(Fonts.caption(13)).foregroundStyle(Theme.warn)
            }
        }
    }

    private func chips(_ r: ListingRecord) -> some View {
        ScrollView(.horizontal) {
            HStack(spacing: 8) {
                if let m2 = r.listing.m2 { SpecChip(icon: "square.dashed", text: "\(Format.num(m2)) m²") }
                if let rooms = r.listing.rooms { SpecChip(icon: "bed.double", text: "\(Format.num(rooms)) værelser") }
                if let u = r.facts?.utilities { SpecChip(icon: "flame", text: "Aconto \(Format.kr(u))") }
                else if r.facts?.utilitiesDirect == true { SpecChip(icon: "flame", text: "Varme betales direkte") }
                if let a = Format.available(r.availableFrom) { SpecChip(icon: "calendar", text: a) }
            }
        }
        .scrollIndicators(.hidden)
    }

    /// The AI's rating: dark, like the reference's forecast card.
    @ViewBuilder private func aiCard(_ r: ListingRecord) -> some View {
        VStack(alignment: .leading, spacing: 14) {
            HStack {
                Text("AI-vurdering").font(Fonts.headline(16)).foregroundStyle(.white)
                Spacer()
                if let s = model.score(r) {
                Text(s.method == .ai ? "Telefonens AI" : "Ud fra ord i annoncen")
                    .font(Fonts.caption(11)).foregroundStyle(.white.opacity(0.7))
                    .padding(.horizontal, 10).padding(.vertical, 5)
                    .background(.white.opacity(0.1), in: Capsule())
                }
            }
            if let s = model.score(r) {
                HStack(alignment: .bottom, spacing: 16) {
                    VStack(alignment: .leading, spacing: 2) {
                        Text("\(s.value) %").font(Fonts.number(44)).foregroundStyle(Color(hex: 0x8FB4FF))
                        Text(s.label).font(Fonts.medium(14)).foregroundStyle(.white.opacity(0.75))
                    }
                    Spacer()
                    WishBars(wishes: s.wishes)
                }
                Text(s.reason).font(Fonts.body(14)).foregroundStyle(.white.opacity(0.85))
                VStack(alignment: .leading, spacing: 8) {
                    ForEach(s.wishes, id: \.wish) { w in
                        HStack(spacing: 10) {
                            Image(systemName: w.met == .yes ? "checkmark.circle.fill" : w.met == .no ? "xmark.circle.fill" : "questionmark.circle")
                                .foregroundStyle(w.met == .yes ? Color(hex: 0x8FB4FF) : w.met == .no ? Color(hex: 0xFF9A90) : .white.opacity(0.45))
                            Text(w.wish).font(Fonts.medium(14)).foregroundStyle(.white)
                            Spacer()
                            Text(w.met == .unknown ? "ikke nævnt" : w.note).font(Fonts.caption(12)).foregroundStyle(.white.opacity(0.6)).lineLimit(1)
                        }
                        .accessibilityElement(children: .combine)
                    }
                }
                if !s.flags.isEmpty {
                    Label(s.flags.joined(separator: ", "), systemImage: "exclamationmark.triangle.fill")
                        .font(Fonts.caption(13)).foregroundStyle(Color(hex: 0xF5C26E))
                }
            } else {
                Text("Tilføj ønsker – fx altan eller elevator – så vurderer AI'en, hvor godt boligen passer.")
                    .font(Fonts.body(14)).foregroundStyle(.white.opacity(0.85))
                Button("Tilføj ønsker") { dismiss(); model.tab = .search }
                    .font(Fonts.headline(14)).foregroundStyle(Color(hex: 0x8FB4FF))
            }
        }
        .padding(18)
        .background(
            LinearGradient(colors: [Color(hex: 0x0E1A2B), Color(hex: 0x15284A)], startPoint: .topLeading, endPoint: .bottomTrailing),
            in: RoundedRectangle(cornerRadius: 24, style: .continuous))
    }

    /// Rent per m² of every listing the phone has seen in the postcode, this one highlighted.
    @ViewBuilder private func priceCard(_ r: ListingRecord) -> some View {
        let check = model.price(r)
        let prefix = check.map { $0.place.replacingOccurrences(of: "x", with: "") } ?? (r.listing.zip ?? "")
        let peers = model.snap.records.values.compactMap { o -> (String, Double)? in
            guard let z = o.listing.zip, !prefix.isEmpty, z.hasPrefix(prefix), let m2 = o.listing.m2, m2 > 0, let rent = o.rent else { return nil }
            let ppm = rent / m2
            return (50...600).contains(ppm) ? (o.key, ppm) : nil
        }.sorted { $0.1 < $1.1 }
        VStack(alignment: .leading, spacing: 10) {
            Text("Prischeck").font(Fonts.headline(17))
            Text(PriceCheck.words(model.price(r))).font(Fonts.body(14)).foregroundStyle(Theme.muted)
            if peers.count >= 3 {
                Chart {
                    ForEach(Array(peers.enumerated()), id: \.offset) { i, p in
                        BarMark(x: .value("Bolig", String(i)), y: .value("kr./m²", p.1), width: .ratio(0.7))
                            .foregroundStyle(p.0 == r.key ? Theme.accent : Theme.sky)
                            .cornerRadius(4)
                    }
                    if let typical = model.price(r)?.typical {
                        RuleMark(y: .value("Typisk", typical))
                            .foregroundStyle(Theme.ink.opacity(0.5))
                            .lineStyle(StrokeStyle(lineWidth: 1, dash: [4, 3]))
                            .annotation(position: .top, alignment: .leading) {
                                Text("typisk \(typical) kr./m²").font(Fonts.caption(11)).foregroundStyle(Theme.muted)
                            }
                    }
                }
                .chartXAxis(.hidden)
                .chartYAxis { AxisMarks(position: .leading) { _ in AxisGridLine(); AxisValueLabel() } }
                .frame(height: 140)
                .accessibilityLabel("Husleje pr. m² for \(peers.count) boliger i \(check?.place ?? "postnummeret"); denne bolig er fremhævet")
            }
        }
        .card()
    }

    private func tiles(_ r: ListingRecord) -> some View {
        HStack(spacing: 10) {
            tile(icon: model.search.commute?.mode.icon ?? "figure.walk", title: "Pendling",
                 value: model.search.commute == nil ? "Intet sted" : (Format.commute(r, place: model.search.commute) ?? "Beregnes"))
            tile(icon: "calendar", title: "Indflytning", value: Format.available(r.availableFrom) ?? "Ukendt")
            tile(icon: "tray.full", title: "Ansøgning", value: r.boardStatus?.title ?? "Ikke søgt")
        }
        .fixedSize(horizontal: false, vertical: true)
    }

    private func tile(icon: String, title: String, value: String) -> some View {
        VStack(alignment: .leading, spacing: 8) {
            HStack(spacing: 5) {
                Image(systemName: icon).font(.system(size: 12, weight: .semibold))
                Text(title).font(Fonts.caption(12))
            }
            .foregroundStyle(Theme.muted)
            Text(value).font(Fonts.headline(15)).foregroundStyle(Theme.ink).lineLimit(2).minimumScaleFactor(0.8)
            Spacer(minLength: 0)
        }
        .frame(maxHeight: .infinity, alignment: .topLeading)
        .card(18, padding: 12)
        .accessibilityElement(children: .combine)
    }

    private func actionBar(_ r: ListingRecord) -> some View {
        HStack(spacing: 10) {
            if let url = URL(string: r.listing.url) {
                Button { openURL(url) } label: { Label("Åbn annoncen hos udlejeren", systemImage: "safari") }
                    .buttonStyle(PillButtonStyle())
            }
            Menu {
                if r.boardStatus == nil {
                    Button("Markér som søgt", systemImage: "paperplane") { model.setBoard(r.key, .applied) }
                }
                Button("Spørg AI om boligen", systemImage: "sparkles") { model.askAI("Fortæl mig om \(r.listing.address ?? "boligen")") }
                Button("Skjul boligen", systemImage: "eye.slash", role: .destructive) { model.hide(r.key); dismiss() }
            } label: {
                Orb(size: 56)
            }
            .accessibilityLabel("Flere handlinger og AI")
        }
        .padding(.horizontal, 20)
        .padding(.top, 10)
        .background(LinearGradient(colors: [Theme.paper.opacity(0), Theme.paper], startPoint: .top, endPoint: .center).ignoresSafeArea())
    }
}

/// Small vertical bars, one per wish: tall when met, low when not mentioned, empty when against.
struct WishBars: View {
    let wishes: [WishResult]

    var body: some View {
        HStack(alignment: .bottom, spacing: 5) {
            ForEach(Array(wishes.prefix(8).enumerated()), id: \.offset) { _, w in
                RoundedRectangle(cornerRadius: 4)
                    .fill(w.met == .yes ? Color(hex: 0x8FB4FF) : w.met == .no ? Color(hex: 0xFF9A90).opacity(0.8) : .white.opacity(0.18))
                    .frame(width: 12, height: w.met == .yes ? 52 : w.met == .no ? 16 : 28)
            }
        }
        .frame(height: 56, alignment: .bottom)
        .accessibilityHidden(true)
    }
}
