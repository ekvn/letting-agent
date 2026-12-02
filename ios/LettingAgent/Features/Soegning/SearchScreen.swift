import LettingCore
import SwiftUI

/// Din søgning: every choice from the setup, as cards with sliders. Changes refresh scores and filter
/// results (after a short pause, so dragging stays smooth) but never give notifications.
struct SearchScreen: View {
    @Environment(AppModel.self) private var model
    @State private var draft = Search()
    @State private var loaded = false
    @State private var showMap = false

    var body: some View {
        NavigationStack {
            ScrollView {
                VStack(alignment: .leading, spacing: 16) {
                    VStack(alignment: .leading, spacing: 10) {
                        Text("Din søgning").font(Fonts.display(32)).foregroundStyle(Theme.ink)
                        HStack(alignment: .top, spacing: 10) {
                            Orb(size: 26)
                            Text(sentence).font(Fonts.body(15)).foregroundStyle(Theme.ink.opacity(0.8))
                        }
                    }
                    areaCard
                    card("Budget", icon: "creditcard") {
                        BudgetControl(maxRent: $draft.maxTotalRent, rents: market.compactMap { $0.totalRent ?? $0.rent })
                    }
                    card("Størrelse", icon: "square.dashed") {
                        SizeControl(minM2: $draft.minM2, maxM2: $draft.maxM2, sizes: market.compactMap(\.listing.m2))
                        RoomsPicker(minRooms: $draft.minRooms)
                    }
                    card("Ønsker", icon: "sparkles", footer: aiFooter) {
                        WishChips(wishes: $draft.wishes)
                    }
                    card("Pendling", icon: "point.topleft.down.to.point.bottomright.curvepath",
                         footer: "Rutetjenesten får boligens adresse og dit sted for at beregne rejsetiden.") {
                        CommuteEditor(commute: $draft.commute)
                    }
                    card("Beskeder", icon: "bell", footer: "Boliger fundet i de stille timer samles i én besked, når de slutter.") {
                        TickSlider(title: "Mindste match", value: Binding(get: { draft.notify.minScore == 0 ? nil : Double(draft.notify.minScore) },
                                                                         set: { draft.notify.minScore = Int($0 ?? 0) }),
                                   range: 0...90, step: 10, tickEvery: 30, noLimit: "Alle der passer", noLimitAtTop: false,
                                   format: { "\(Int($0)) % eller mere" }, tickLabel: { "\(Int($0)) %" })
                        Toggle(isOn: $draft.notify.quietEnabled) { Text("Stille timer").font(Fonts.medium(15)) }.tint(Theme.accent)
                        if draft.notify.quietEnabled {
                            HStack {
                                TimeField(title: "Fra", value: $draft.notify.quietStart)
                                TimeField(title: "Til", value: $draft.notify.quietEnd)
                            }
                        }
                    }
                    NavigationLink { SourcesScreen() } label: {
                        HStack(spacing: 12) {
                            Image(systemName: "building.2").font(.system(size: 18, weight: .semibold)).foregroundStyle(Theme.accent)
                                .frame(width: 40, height: 40).background(Theme.sky, in: Circle())
                            VStack(alignment: .leading, spacing: 2) {
                                Text("Udlejere").font(Fonts.headline(17)).foregroundStyle(Theme.ink)
                                Text("\(model.search.followed.count) fulgt – tilføj din egen side").font(Fonts.body(14)).foregroundStyle(Theme.muted)
                            }
                            Spacer()
                            Image(systemName: "chevron.right").foregroundStyle(Theme.muted)
                        }
                        .card()
                    }
                    .buttonStyle(.plain)
                }
                .padding(20)
            }
            .scrollIndicators(.hidden)
            .safeAreaInset(edge: .bottom) {
                MatchCountBar(count: matching, total: model.snap.records.values.filter { $0.present && $0.listing.open }.count)
                    .padding(.bottom, 8)
            }
            .screenBackground()
            .toolbar(.hidden, for: .navigationBar)
            .fullScreenCover(isPresented: $showMap) { AreaMapPicker(search: $draft) }
        }
        .onAppear {
            if !loaded { draft = model.search; loaded = true }
        }
        .task(id: draft) {
            guard loaded, draft != model.search else { return }
            try? await Task.sleep(for: .milliseconds(450))
            guard !Task.isCancelled else { return }
            let d = draft
            model.setSearch { $0 = d }
        }
    }

    /// Listings on the landlords' pages now, in the chosen areas: what the histograms show.
    private var market: [ListingRecord] {
        let d = draft
        return model.snap.records.values.filter { r in
            r.present && r.listing.open && ((d.zipCodes.isEmpty && d.areas.isEmpty) || Filters.zipMatches(r.listing.zip, d.zipCodes)
                || Filters.areaMatches(city: r.listing.city, address: r.listing.address, d.areas))
        }
    }

    /// How many of them pass the requirements as they are being set (missing values do not count against).
    private var matching: Int {
        let d = draft
        return market.filter { Filters.check($0.listing, facts: $0.facts, search: d, final: false).isEmpty }.count
    }

    private var aiFooter: String {
        switch model.aiState {
        case .available: "Telefonens indbyggede AI vurderer, hvor godt boligerne passer. Intet sendes ud."
        case .unavailable(let why): why
        }
    }

    /// The search in one sentence, written from the choices.
    private var sentence: String {
        var s = "Du leder efter"
        if let r = draft.minRooms { s += " mindst \(Int(r)) vær." } else { s += " en bolig" }
        if let m = draft.minM2 { s += " på mindst \(Int(m)) m²" }
        let areas = Areas.all.filter { Areas.isChosen($0, draft.zipCodes) }.count
        s += areas == 0 ? " i hele Danmark" : " i \(areas) postnumre"
        if let b = draft.maxTotalRent { s += " til højst \(NotificationText.kr(b))" }
        if !draft.wishes.isEmpty { s += ", gerne med " + draft.wishes.filter { $0.weight != .avoid }.prefix(3).map(\.text).joined(separator: ", ") }
        return s.hasSuffix(".") ? s : s + "."
    }

    private var areaCard: some View {
        card("Områder", icon: "map") {
            Button { showMap = true } label: {
                ZStack(alignment: .bottomTrailing) {
                    AreaPreview(search: draft, height: 180)
                    Label("Vælg på kort", systemImage: "hand.draw")
                        .font(Fonts.headline(14)).foregroundStyle(.white)
                        .padding(.horizontal, 14).padding(.vertical, 10)
                        .background(Theme.night, in: Capsule())
                        .padding(10)
                }
            }
            .buttonStyle(.plain)
            .accessibilityLabel("Vælg områder på kort")
            let chosen = Areas.all.filter { Areas.isChosen($0, draft.zipCodes) }
            Text(chosen.isEmpty ? "Hele Danmark. Tryk på kommuner eller postnumre, eller tegn dit område." :
                    ([(draft.municipalities ?? []).joined(separator: ", ")].filter { !$0.isEmpty } +
                     ["\(chosen.count) postnumre"] + (draft.drawnAreas.map { $0.isEmpty ? [] : ["\($0.count) tegnet"] } ?? [])).joined(separator: " – "))
                .font(Fonts.body(14)).foregroundStyle(Theme.muted)
        }
    }

    private func card<C: View>(_ title: String, icon: String, footer: String? = nil, @ViewBuilder _ content: () -> C) -> some View {
        VStack(alignment: .leading, spacing: 16) {
            HStack(spacing: 10) {
                Image(systemName: icon).font(.system(size: 15, weight: .semibold)).foregroundStyle(Theme.accent)
                    .frame(width: 34, height: 34).background(Theme.sky, in: Circle())
                Text(title).font(Fonts.headline(18)).foregroundStyle(Theme.ink)
            }
            content()
            if let footer { Text(footer).font(Fonts.caption(12)).foregroundStyle(Theme.muted) }
        }
        .card(24, padding: 18)
    }
}

struct AIFooter: View {
    @Environment(AppModel.self) private var model
    var body: some View {
        switch model.aiState {
        case .available: Text("Telefonens indbyggede AI vurderer, hvor godt boligerne passer til dine ønsker. Intet sendes ud.")
        case .unavailable(let why): Text(why)
        }
    }
}

struct TimeField: View {
    let title: String
    @Binding var value: String

    var body: some View {
        DatePicker(title, selection: Binding(get: {
            let parts = value.split(separator: ":").compactMap { Int($0) }
            return Calendar.current.date(bySettingHour: parts.first ?? 22, minute: parts.count > 1 ? parts[1] : 0, second: 0, of: Date()) ?? Date()
        }, set: { d in
            let c = Calendar.current.dateComponents([.hour, .minute], from: d)
            value = String(format: "%02d:%02d", c.hour ?? 0, c.minute ?? 0)
        }), displayedComponents: .hourAndMinute)
        .font(Fonts.medium(15))
    }
}

/// The landlords: the catalogue's, the user's own pages, and "Tilføj egen side" (spec Edge Cases, D2).
struct SourcesScreen: View {
    @Environment(AppModel.self) private var model
    @State private var adding = false

    var body: some View {
        ScrollView {
            VStack(alignment: .leading, spacing: 12) {
                Button { adding = true } label: {
                    HStack(spacing: 12) {
                        Image(systemName: "plus").font(.system(size: 17, weight: .bold)).foregroundStyle(.white)
                            .frame(width: 40, height: 40).background(Theme.greenCard, in: Circle())
                        VStack(alignment: .leading, spacing: 2) {
                            Text("Tilføj egen side").font(Fonts.headline(17)).foregroundStyle(Theme.ink)
                            Text("Følg en udlejer, der ikke er i kataloget").font(Fonts.body(13)).foregroundStyle(Theme.muted)
                        }
                        Spacer()
                        Image(systemName: "chevron.right").foregroundStyle(Theme.muted)
                    }
                    .card()
                }
                .buttonStyle(.plain)

                let own = model.snap.userSites ?? []
                if !own.isEmpty {
                    Text("Dine egne sider").font(Fonts.title(20)).padding(.top, 8)
                    ForEach(own) { site in OwnSiteRow(site: site) }
                }

                Text("Fra kataloget").font(Fonts.title(20)).padding(.top, 8)
                Text("Udlejere, som appen er sat op til at læse. Du søger selv hos udlejeren.")
                    .font(Fonts.body(14)).foregroundStyle(Theme.muted)
                ForEach(model.catalogue.sources.filter { !$0.userAdded }) { s in SourceRow(source: s) }
                let gone = model.search.followed.filter { model.catalogue.source($0) == nil }
                ForEach(gone, id: \.self) { id in
                    HStack {
                        VStack(alignment: .leading) {
                            Text(id).font(Fonts.headline(16))
                            Text("Ikke længere understøttet").font(Fonts.body(13)).foregroundStyle(Theme.warn)
                        }
                        Spacer()
                        Button("Fjern") { model.follow(id, false) }.buttonStyle(SoftButtonStyle())
                    }
                    .card()
                }
            }
            .padding(20)
        }
        .screenBackground()
        .navigationTitle("Udlejere")
        .sheet(isPresented: $adding) { AddSiteScreen() }
    }
}

/// A page the user added: its state, and a way to stop following it.
struct OwnSiteRow: View {
    @Environment(AppModel.self) private var model
    let site: UserSite
    @State private var confirm = false

    var body: some View {
        let st = model.snap.sources[site.id]
        let bad = [.broken, .refused, .noResponse].contains(st?.outcome)
        VStack(alignment: .leading, spacing: 8) {
            HStack {
                VStack(alignment: .leading, spacing: 2) {
                    Text(site.name).font(Fonts.headline(17))
                    Text(URL(string: site.url)?.host() ?? site.url).font(Fonts.body(13)).foregroundStyle(Theme.muted)
                }
                Spacer()
                Button("Fjern", role: .destructive) { confirm = true }.buttonStyle(SoftButtonStyle())
            }
            StatusText(text: st?.outcome == .broken ? "Siden kan ikke læses lige nu – tjek adressen, eller fjern siden"
                             : LettingCore.StatusLine.sourceText(st, inCatalogue: true, now: Date()),
                       color: bad ? Theme.warn : st?.outcome == .ok ? Theme.accent : Theme.muted)
            Text(site.strict ? "Kun boliger, der kunne tjekkes mod dine krav" : "Besked om alle nye boliger")
                .font(Fonts.caption(12)).foregroundStyle(Theme.muted)
        }
        .card()
        .confirmationDialog("Stop med at følge \(site.name)?", isPresented: $confirm, titleVisibility: .visible) {
            Button("Fjern siden", role: .destructive) { model.removeSite(site.id) }
        }
    }
}

struct SourceRow: View {
    @Environment(AppModel.self) private var model
    let source: Source

    var body: some View {
        let on = model.search.followed.contains(source.id)
        let st = model.snap.sources[source.id]
        let bad = [.broken, .refused, .noResponse].contains(st?.outcome)
        VStack(alignment: .leading, spacing: 8) {
            Toggle(isOn: Binding(get: { on }, set: { model.follow(source.id, $0) })) {
                VStack(alignment: .leading, spacing: 2) {
                    Text(source.landlord).font(Fonts.headline(17))
                    Text(source.area.da).font(Fonts.body(14)).foregroundStyle(Theme.muted)
                }
            }
            .tint(Theme.accent)
            Text(source.description.da).font(Fonts.body(13)).foregroundStyle(Theme.muted)
            if on {
                HStack(spacing: 6) {
                    Circle().fill(bad ? Theme.warn : st?.outcome == .ok ? Theme.ok : Theme.muted).frame(width: 7, height: 7)
                    Text(LettingCore.StatusLine.sourceText(st, inCatalogue: true, now: Date()))
                        .font(Fonts.caption(12)).foregroundStyle(bad ? Theme.warn : Theme.muted)
                }
                if st?.outcome == .refused {
                    Button("Prøv igen") { model.retrySource(source.id) }.font(Fonts.headline(13))
                }
            }
        }
        .card()
    }
}
