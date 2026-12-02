import LettingCore
import SwiftUI

enum HomeFilter: String, CaseIterable {
    case forYou = "Til dig", new = "Nye", starred = "Stjernede", before = "Var der allerede"
}

/// The front page: a greeting, the AI question field, filter chips and large photo cards.
struct HomeScreen: View {
    @Environment(AppModel.self) private var model
    @State private var filter: HomeFilter = .forYou
    @State private var showMap = false
    @State private var showSettings = false
    @State private var showHidden = false

    var body: some View {
        NavigationStack {
            ScrollView {
                VStack(alignment: .leading, spacing: 20) {
                    header
                    hero
                    AskField { model.askAI($0) }
                    Notices()
                    chips
                    listings
                    if !model.hiddenListings.isEmpty {
                        Button("Skjulte boliger (\(model.hiddenListings.count))") { showHidden = true }
                            .font(Fonts.medium(14))
                            .foregroundStyle(Theme.muted)
                            .frame(maxWidth: .infinity)
                    }
                }
                .padding(.horizontal, 20)
                .padding(.top, 8)
            }
            .scrollIndicators(.hidden)
            .refreshable { await model.check(.pull) }
            .tabBarSpace()
            .screenBackground()
            .toolbar(.hidden, for: .navigationBar)
            .safeAreaInset(edge: .bottom) { undoBar }
            .sheet(isPresented: $showSettings) { SettingsScreen() }
            .sheet(isPresented: $showHidden) { HiddenListings() }
            .fullScreenCover(isPresented: $showMap) { MapScreen(records: shown) }
        }
    }

    // MARK: Parts

    private var header: some View {
        HStack(spacing: 12) {
            Orb(size: 40, working: model.checking)
            VStack(alignment: .leading, spacing: 0) {
                Text("Letting Agent").font(Fonts.headline(17)).foregroundStyle(Theme.ink)
                Text("Følger \(model.search.followed.count) udlejere").font(Fonts.caption(12)).foregroundStyle(Theme.muted)
            }
            Spacer()
            CircleButton(icon: "map", label: "Vis på kort") { showMap = true }
            CircleButton(icon: "gearshape", label: "Indstillinger") { showSettings = true }
        }
    }

    /// The page title and the green summary card (the reference's "Overview" and "My balance").
    private var hero: some View {
        let today = model.visible.filter { Date().timeIntervalSince($0.firstSeenAt) < 86400 }.count
        let oldest = LettingCore.StatusLine.oldestCheck(model.snap, catalogue: model.catalogue)
        let status = model.checking ? "Tjekker \(model.search.followed.count) udlejere…" :
            "Tjekket \(LettingCore.StatusLine.ago(oldest, now: Date()))" + (model.lastResult.map { $0 == "tjekket for nylig" ? "" : ", \($0)" } ?? "")
        return VStack(alignment: .leading, spacing: 16) {
            VStack(alignment: .leading, spacing: 4) {
                Text(Format.greeting()).font(Fonts.display(30)).foregroundStyle(Theme.ink)
                Text("Her er dine boliger i dag").font(Fonts.body(15)).foregroundStyle(Theme.muted)
            }
            OverviewCard(icon: "house.fill", title: "Nye boliger til dig", subtitle: status,
                         value: "\(today)", pill: today == 0 ? "intet nyt i dag" : "i dag",
                         footer: "Se boligerne på kortet", filled: true) { showMap = true }
                .accessibilityAddTraits(.updatesFrequently)
        }
    }

    private var chips: some View {
        ScrollView(.horizontal) {
            HStack(spacing: 8) {
                ForEach(HomeFilter.allCases, id: \.self) { f in
                    FilterChip(title: f.rawValue, count: f == .new ? newCount : nil, selected: filter == f) {
                        withAnimation(.snappy) { filter = f }
                    }
                }
            }
            .padding(.horizontal, 20)
        }
        .scrollIndicators(.hidden)
        .padding(.horizontal, -20)
    }

    private var newCount: Int { model.visible.filter { Date().timeIntervalSince($0.firstSeenAt) < 2 * 86400 }.count }

    private var shown: [ListingRecord] {
        let hash = model.search.wishesHash
        switch filter {
        case .forYou:
            let all = model.visible + model.alreadyThere
            return all.sorted {
                let a = $0.score(wishesHash: hash)?.value ?? 50, b = $1.score(wishesHash: hash)?.value ?? 50
                return a != b ? a > b : $0.firstSeenAt > $1.firstSeenAt
            }
        case .new: return model.visible.filter { Date().timeIntervalSince($0.firstSeenAt) < 2 * 86400 }
        case .starred: return model.starred
        case .before: return model.alreadyThere
        }
    }

    @ViewBuilder private var listings: some View {
        let items = shown
        if items.isEmpty {
            EmptyHome(filter: filter)
        } else {
            VStack(alignment: .leading, spacing: 14) {
                SectionTitle(title: filter == .forYou ? "Udvalgt til dig" : filter.rawValue, action: "Kort") { showMap = true }
                if filter == .before {
                    Text("Lå på udlejernes sider, før du begyndte at følge dem. De giver ingen besked.")
                        .font(Fonts.body(14)).foregroundStyle(Theme.muted)
                }
                LazyVStack(spacing: 16) {
                    ForEach(items) { r in HomeCard(record: r) }
                }
            }
        }
    }

    @ViewBuilder private var undoBar: some View {
        if let key = model.lastHidden, let r = model.record(key) {
            HStack {
                Text("Skjult: \(r.listing.address ?? r.listing.title ?? "bolig")").font(Fonts.medium(14)).lineLimit(1)
                Spacer()
                Button("Fortryd") { model.unhide(key) }.font(Fonts.headline(14))
                Button { model.lastHidden = nil } label: { Image(systemName: "xmark") }.accessibilityLabel("Luk")
            }
            .foregroundStyle(.white)
            .padding(14)
            .glassEffect(.regular.tint(Theme.accent), in: .capsule)
            .padding(.horizontal, 20)
        }
    }
}

/// "Følger 5 udlejere – tjekket for 4 min. siden", with the stale warning and its reason (spec).
struct CheckStatus: View {
    @Environment(AppModel.self) private var model

    var body: some View {
        let oldest = LettingCore.StatusLine.oldestCheck(model.snap, catalogue: model.catalogue)
        let stale = oldest.map { Date().timeIntervalSince($0) > LettingCore.StatusLine.warnAfter } ?? false
        let followed = model.search.followed.count
        HStack(spacing: 8) {
            if model.checking {
                ProgressView().controlSize(.mini)
                Text("Tjekker \(followed) udlejere…")
            } else {
                Circle().fill(stale ? Theme.warn : Theme.ok).frame(width: 8, height: 8)
                Text("Tjekket \(LettingCore.StatusLine.ago(oldest, now: Date()))")
                if let r = model.lastResult, r != "tjekket for nylig" { Text(r).foregroundStyle(Theme.muted) }
            }
        }
        .font(Fonts.caption(13))
        .foregroundStyle(Theme.ink)
        .padding(.horizontal, 12)
        .padding(.vertical, 8)
        .background(Theme.card, in: Capsule())
        .accessibilityElement(children: .combine)
        .accessibilityAddTraits(.updatesFrequently)
    }
}

/// The AI question field: the front door to the app.
struct AskField: View {
    var placeholder = "Spørg AI: 2 vær. med altan under 15.000"
    let ask: (String) -> Void
    @State private var text = ""

    var body: some View {
        HStack(spacing: 12) {
            Orb(size: 34)
            TextField(placeholder, text: $text)
                .font(Fonts.body(15))
                .submitLabel(.send)
                .onSubmit(send)
            Button(action: send) {
                Image(systemName: "arrow.up")
                    .font(.system(size: 15, weight: .bold))
                    .foregroundStyle(.white)
                    .frame(width: 36, height: 36)
                    .background(text.isEmpty ? Theme.muted.opacity(0.4) : Theme.night, in: Circle())
            }
            .disabled(text.isEmpty)
            .accessibilityLabel("Spørg")
        }
        .padding(.leading, 10)
        .padding(.trailing, 8)
        .frame(minHeight: 58)
        .background(Theme.card, in: Capsule())
        .overlay(Capsule().strokeBorder(Theme.accent.opacity(0.18), lineWidth: 1))
    }

    private func send() {
        let t = text.trimmingCharacters(in: .whitespaces)
        guard !t.isEmpty else { return }
        text = ""
        ask(t)
    }
}

/// Banners that need the user: notifications off, paused, landlords that cannot be checked, stale checks.
struct Notices: View {
    @Environment(AppModel.self) private var model

    var body: some View {
        VStack(spacing: 10) {
            if model.paused {
                notice(icon: "pause.circle.fill", tint: Theme.warn,
                       title: model.snap.foundHome ? "Du har fundet en bolig" : "Beskeder er på pause",
                       text: "Appen tjekker kun, når du åbner den.", action: "Genoptag") {
                    if model.snap.foundHome { model.foundHome(false) } else { model.pauseNotifications(false) }
                }
            }
            if model.notificationStatus == .denied {
                notice(icon: "bell.slash.fill", tint: Theme.warn, title: "Beskeder er slået fra",
                       text: "Appen tjekker stadig, når du åbner den, men kan ikke give besked.", action: "Slå til") { openSettings(notifications: true) }
            }
            if let reason = staleReason {
                notice(icon: "clock.badge.exclamationmark", tint: Theme.warn, title: "Telefonen har ikke tjekket i et stykke tid",
                       text: reason.0, action: reason.1 ? "Indstillinger" : nil) { openSettings() }
            }
            let failing = model.search.followed.filter { id in
                model.catalogue.source(id) == nil || [.broken, .refused].contains(model.snap.sources[id]?.outcome)
            }
            if !failing.isEmpty {
                NavigationLink { SourcesScreen() } label: {
                    noticeBody(icon: "exclamationmark.circle.fill", tint: Theme.muted,
                               title: "\(failing.count) \(failing.count == 1 ? "udlejer kan" : "udlejere kan") ikke tjekkes lige nu",
                               text: "Se hvorfor", action: nil)
                }
                .buttonStyle(.plain)
            }
        }
    }

    private var staleReason: (String, Bool)? {
        guard let oldest = LettingCore.StatusLine.oldestCheck(model.snap, catalogue: model.catalogue),
              Date().timeIntervalSince(oldest) > LettingCore.StatusLine.warnAfter, !model.checking else { return nil }
        if model.backgroundRefresh != .available { return ("Baggrundsopdatering er slået fra, så appen kun tjekker, når du åbner den.", true) }
        if model.lowPower { return ("Strømsparetilstand giver appen sjældnere tid i baggrunden.", true) }
        if model.notificationsInSummary { return ("Beskeder kommer i en samlet oversigt, så de kan blive forsinket.", true) }
        return ("Åbn appen jævnligt – så tjekker vi med det samme.", false)
    }

    private func notice(icon: String, tint: Color, title: String, text: String, action: String?, perform: @escaping () -> Void) -> some View {
        Button(action: perform) { noticeBody(icon: icon, tint: tint, title: title, text: text, action: action) }
            .buttonStyle(.plain)
            .disabled(action == nil)
    }

    private func noticeBody(icon: String, tint: Color, title: String, text: String, action: String?) -> some View {
        HStack(alignment: .top, spacing: 12) {
            Image(systemName: icon).font(.system(size: 20)).foregroundStyle(tint)
            VStack(alignment: .leading, spacing: 2) {
                Text(title).font(Fonts.headline(15)).foregroundStyle(Theme.ink)
                Text(text).font(Fonts.body(14)).foregroundStyle(Theme.muted)
            }
            Spacer(minLength: 0)
            if let action { Text(action).font(Fonts.headline(14)).foregroundStyle(Theme.accent) }
        }
        .card(20, padding: 14)
    }
}

func openSettings(notifications: Bool = false) {
    let s = notifications ? UIApplication.openNotificationSettingsURLString : UIApplication.openSettingsURLString
    if let url = URL(string: s) { UIApplication.shared.open(url) }
}

struct EmptyHome: View {
    @Environment(AppModel.self) private var model
    let filter: HomeFilter

    var body: some View {
        VStack(spacing: 14) {
            Orb(size: 64, working: model.checking)
            Text(text).font(Fonts.body(16)).foregroundStyle(Theme.muted).multilineTextAlignment(.center)
            if filter == .forYou {
                Button("Justér din søgning") { model.tab = .search }.buttonStyle(SoftButtonStyle())
            }
        }
        .frame(maxWidth: .infinity)
        .padding(.vertical, 40)
    }

    private var text: String {
        switch filter {
        case .forYou: "Ingen boliger passer lige nu – vi tjekker, når telefonen tillader det, og hver gang du åbner appen."
        case .new: "Ingen nye boliger de sidste to dage."
        case .starred: "Giv en bolig en stjerne, så samles de her."
        case .before: "Ingen boliger fra før du startede passer til din søgning."
        }
    }
}

struct HiddenListings: View {
    @Environment(AppModel.self) private var model
    @Environment(\.dismiss) private var dismiss

    var body: some View {
        NavigationStack {
            List {
                ForEach(model.hiddenListings) { r in
                    HStack {
                        VStack(alignment: .leading) {
                            Text(r.listing.address ?? r.listing.title ?? r.listing.id).font(Fonts.medium(15))
                            Text([r.listing.zip, r.listing.city].compactMap { $0 }.joined(separator: " ")).font(Fonts.caption(12)).foregroundStyle(Theme.muted)
                        }
                        Spacer()
                        Button("Vis igen") { model.unhide(r.key) }.font(Fonts.headline(14))
                    }
                }
            }
            .navigationTitle("Skjulte boliger")
            .toolbar { Button("Færdig") { dismiss() } }
        }
    }
}
