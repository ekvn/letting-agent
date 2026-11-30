import LettingCore
import SwiftUI

/// Setup: a welcome, four steps (area and budget, size and wishes, commute, landlords), then the app's
/// own explanation before the phone's notification question (spec Primary Flow 1–2, D11).
struct OnboardingView: View {
    @Environment(AppModel.self) private var model
    @State private var step = 0
    @State private var draft = Search()
    @State private var showMap = false

    var body: some View {
        VStack(spacing: 0) {
            if step > 0 && step < 5 { topBar }
            ScrollView {
                VStack(alignment: .leading, spacing: 18) { content }
                    .padding(20)
                    .frame(maxWidth: .infinity, alignment: .leading)
            }
            .scrollIndicators(.hidden)
            footer
        }
        .screenBackground()
        .fullScreenCover(isPresented: $showMap) { AreaMapPicker(search: $draft) }
        .onAppear {
            draft = model.search
            if draft.followed.isEmpty { draft.followed = model.catalogue.sources.map(\.id) }
        }
    }

    private var topBar: some View {
        HStack(spacing: 14) {
            CircleButton(icon: "chevron.left", label: "Tilbage") { withAnimation { step -= 1 } }
            HStack(spacing: 6) {
                ForEach(1...4, id: \.self) { i in
                    Capsule().fill(i <= step ? Theme.accent : Theme.line).frame(height: 5)
                }
            }
            .accessibilityElement()
            .accessibilityLabel("Trin \(step) af 4")
            Text("\(step) af 4").font(Fonts.caption(13)).foregroundStyle(Theme.muted)
        }
        .padding(.horizontal, 20)
        .padding(.top, 8)
    }

    private func heading(_ title: String, _ text: String) -> some View {
        VStack(alignment: .leading, spacing: 8) {
            Text(title).font(Fonts.display(30)).foregroundStyle(Theme.ink).fixedSize(horizontal: false, vertical: true)
            Text(text).font(Fonts.body(16)).foregroundStyle(Theme.muted)
        }
    }

    @ViewBuilder private var content: some View {
        switch step {
        case 0:
            VStack(alignment: .leading, spacing: 22) {
                Spacer(minLength: 60)
                Orb(size: 120, working: true)
                    .frame(maxWidth: .infinity)
                Text("Lad AI holde øje med lejeboliger for dig")
                    .font(Fonts.display(36)).foregroundStyle(Theme.ink)
                Text("Letting Agent følger udlejernes sider, vurderer hver ny bolig mod dine ønsker og din pendlertid og giver dig besked, når en passer. Du søger selv hos udlejeren.")
                    .font(Fonts.body(17)).foregroundStyle(Theme.muted)
                VStack(alignment: .leading, spacing: 12) {
                    point("lock.shield", "Alt bliver på din telefon – ingen konto")
                    point("sparkles", "Telefonens egen AI vurderer boligerne")
                    point("bell.badge", "Én besked per bolig, der passer")
                }
            }
        case 1:
            heading("Hvor vil du bo?", "Tryk på kommuner, vælg postnumre eller tegn dit område på kortet.")
            Button { showMap = true } label: {
                ZStack(alignment: .bottomTrailing) {
                    AreaPreview(search: draft, height: 220)
                    Label("Vælg på kort", systemImage: "hand.draw")
                        .font(Fonts.headline(15)).foregroundStyle(.white)
                        .padding(.horizontal, 16).padding(.vertical, 11)
                        .background(Theme.night, in: Capsule())
                        .padding(12)
                }
            }
            .buttonStyle(.plain)
            WrapLayout(spacing: 8) {
                quick("Storkøbenhavn") { Areas.all.filter { $0.low >= 1000 && $0.high <= 2999 }.map(\.range) }
                quick("København") { Areas.municipalities.first { $0.name == "København" }?.postcodes.map(\.range) ?? [] }
                quick("Frederiksberg") { Areas.municipalities.first { $0.name == "Frederiksberg" }?.postcodes.map(\.range) ?? [] }
                quick("Aarhus") { Areas.municipalities.first { $0.name == "Aarhus" }?.postcodes.map(\.range) ?? [] }
                quick("Odense") { Areas.municipalities.first { $0.name == "Odense" }?.postcodes.map(\.range) ?? [] }
            }
            VStack(alignment: .leading, spacing: 16) {
                LimitSlider(title: "Husleje i alt inkl. aconto", value: $draft.maxTotalRent, range: 4000...40000, step: 500,
                            format: { NotificationText.kr($0) })
            }
            .card(24, padding: 18)
        case 2:
            heading("Hvad skal boligen have?", "Krav sorterer fra. Ønsker giver boligerne en match-score.")
            VStack(alignment: .leading, spacing: 18) {
                RangeSlider(title: "Areal", low: $draft.minM2, high: $draft.maxM2, range: 20...200, step: 5, unit: "m²")
                RoomsPicker(minRooms: $draft.minRooms)
            }
            .card(24, padding: 18)
            VStack(alignment: .leading, spacing: 12) {
                Text("Ønsker").font(Fonts.headline(17))
                WishChips(wishes: $draft.wishes)
                AIFooter().font(Fonts.caption(12)).foregroundStyle(Theme.muted)
            }
            .card(24, padding: 18)
        case 3:
            heading("Hvor skal du hen?", "Arbejde, studie eller et andet sted. Boliger længere væk end din grænse giver ingen besked.")
            CommuteEditor(commute: $draft.commute).card(24, padding: 18)
            Text("Rutetjenesten får boligens adresse og dit sted.").font(Fonts.caption(12)).foregroundStyle(Theme.muted)
        case 4:
            heading("Hvilke udlejere?", "Appen henter deres offentlige sider med ledige boliger. Den søger aldrig for dig.")
            ForEach(model.catalogue.sources) { s in
                let on = draft.followed.contains(s.id)
                Button {
                    if on { draft.followed.removeAll { $0 == s.id } } else { draft.followed.append(s.id) }
                } label: {
                    HStack(spacing: 14) {
                        Image(systemName: on ? "checkmark.circle.fill" : "circle")
                            .font(.system(size: 24)).foregroundStyle(on ? Theme.accent : Theme.line)
                        VStack(alignment: .leading, spacing: 3) {
                            Text(s.landlord).font(Fonts.headline(17)).foregroundStyle(Theme.ink)
                            Text(s.area.da).font(Fonts.medium(14)).foregroundStyle(Theme.accent)
                            Text(s.description.da).font(Fonts.body(13)).foregroundStyle(Theme.muted)
                        }
                        Spacer(minLength: 0)
                    }
                    .card(22, padding: 16)
                }
                .buttonStyle(.plain)
                .accessibilityAddTraits(on ? .isSelected : [])
            }
        default:
            VStack(alignment: .leading, spacing: 20) {
                Spacer(minLength: 50)
                ZStack {
                    Orb(size: 110)
                    Image(systemName: "bell.badge.fill").font(.system(size: 34)).foregroundStyle(.white)
                }
                .frame(maxWidth: .infinity)
                Text("Få besked, når en bolig passer").font(Fonts.display(32)).foregroundStyle(Theme.ink)
                Text("Én besked per ny bolig, med pris, størrelse, pendlertid og match.")
                    .font(Fonts.body(17)).foregroundStyle(Theme.ink.opacity(0.8))
                Text("Appen tjekker, når telefonen tillader det, og altid når du åbner den. Telefonen bestemmer selv, hvor ofte appen får tid i baggrunden, så åbn den gerne jævnligt.")
                    .font(Fonts.body(15)).foregroundStyle(Theme.muted)
            }
        }
    }

    private func point(_ icon: String, _ text: String) -> some View {
        HStack(spacing: 12) {
            Image(systemName: icon).font(.system(size: 15, weight: .semibold)).foregroundStyle(Theme.accent)
                .frame(width: 34, height: 34).background(Theme.sky, in: Circle())
            Text(text).font(Fonts.medium(15)).foregroundStyle(Theme.ink)
        }
    }

    private func quick(_ title: String, _ codes: @escaping () -> [String]) -> some View {
        let c = codes()
        let on = !c.isEmpty && c.allSatisfy { draft.zipCodes.contains($0) }
        return FilterChip(title: title, selected: on) {
            if on { draft.zipCodes.removeAll { c.contains($0) } } else { draft.zipCodes = Array(Set(draft.zipCodes + c)).sorted() }
        }
    }

    private var footer: some View {
        VStack(spacing: 6) {
            switch step {
            case 0:
                Button("Kom i gang") { withAnimation { step = 1 } }.buttonStyle(PillButtonStyle())
            case 5:
                Button("Tillad beskeder") { finish(ask: true) }.buttonStyle(PillButtonStyle(color: Theme.accent))
                // "Ikke nu" does not use up the phone's one-time question.
                Button("Ikke nu") { finish(ask: false) }.font(Fonts.medium(15)).foregroundStyle(Theme.muted).frame(minHeight: 44)
            default:
                Button(step == 4 ? "Fortsæt" : "Næste") { withAnimation { step += 1 } }
                    .buttonStyle(PillButtonStyle())
                    .disabled(step == 4 && draft.followed.isEmpty)
                if step == 2 || step == 3 {
                    Button("Spring over") {
                        if step == 2 { draft.wishes = [] } else { draft.commute = nil }
                        withAnimation { step += 1 }
                    }
                    .font(Fonts.medium(15)).foregroundStyle(Theme.muted).frame(minHeight: 44)
                }
            }
        }
        .padding(.horizontal, 20)
        .padding(.top, 10)
        .padding(.bottom, 6)
        .background(Theme.paper)
    }

    private func finish(ask: Bool) {
        let d = draft
        model.setSearch { $0 = d }
        Task {
            if ask { await model.askForNotifications() }
            model.completeOnboarding()
            model.scheduleBackground()
        }
    }
}
