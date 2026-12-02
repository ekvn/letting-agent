import LettingCore
import SwiftUI

/// "Tilføj egen side": the user pastes the address of a landlord's page of available homes. The app
/// fetches it, shows the listings it recognises and which facts it could read, and follows it on a yes
/// (spec Alternate Flow "Brugeren følger en hvilken som helst side").
struct AddSiteScreen: View {
    @Environment(AppModel.self) private var model
    @Environment(\.dismiss) private var dismiss
    @State var address: String
    @State private var loading = false
    @State private var problem: String?
    @State private var found: AutoReader.Detection?
    @State private var url: URL?
    @State private var name = ""
    @State private var onlyChecked = false

    init(address: String = "") { _address = State(initialValue: address) }

    var body: some View {
        NavigationStack {
            ScrollView {
                VStack(alignment: .leading, spacing: 18) {
                    VStack(alignment: .leading, spacing: 6) {
                        Text("Følg en udlejers side").font(Fonts.display(28)).foregroundStyle(Theme.ink)
                        Text("Indsæt adressen på en udlejers side med ledige boliger. Appen finder annoncerne og holder øje med nye – på samme høflige måde som med udlejerne i kataloget.")
                            .font(Fonts.body(15)).foregroundStyle(Theme.muted)
                    }
                    addressField
                    if loading {
                        HStack(spacing: 10) { Orb(size: 28, working: true); Text("Henter siden og leder efter boliger…").font(Fonts.body(15)) }
                    }
                    if let problem {
                        Label(problem, systemImage: "exclamationmark.triangle.fill")
                            .font(Fonts.body(14)).foregroundStyle(Theme.warn)
                            .card(18, padding: 14)
                    }
                    if let found, let url { preview(found, url) }
                }
                .padding(20)
            }
            .scrollDismissesKeyboard(.interactively)
            .screenBackground()
            .toolbar { ToolbarItem(placement: .cancellationAction) { Button("Annullér") { dismiss() } } }
            .safeAreaInset(edge: .bottom) {
                if let found, let url {
                    Button {
                        model.addSite(name: name.isEmpty ? (url.host() ?? "Min side") : name, url: url, linkKey: found.linkKey, strict: onlyChecked)
                        dismiss()
                    } label: { Label("Følg siden", systemImage: "plus") }
                    .buttonStyle(PillButtonStyle())
                    .padding(.horizontal, 20).padding(.bottom, 8)
                }
            }
        }
        .task { if !address.isEmpty, found == nil { await look() } }
    }

    private var addressField: some View {
        HStack(spacing: 10) {
            Image(systemName: "link").foregroundStyle(Theme.muted)
            TextField("fx udlejer.dk/ledige-boliger", text: $address)
                .font(Fonts.body(16))
                .keyboardType(.URL)
                .textInputAutocapitalization(.never)
                .autocorrectionDisabled()
                .submitLabel(.go)
                .onSubmit { Task { await look() } }
            Button("Hent") { Task { await look() } }
                .font(Fonts.headline(15))
                .disabled(address.trimmingCharacters(in: .whitespaces).isEmpty || loading)
        }
        .padding(.horizontal, 16).frame(height: 54)
        .glassEffect(.regular.interactive(), in: .capsule)
    }

    private func look() async {
        loading = true
        problem = nil
        found = nil
        defer { loading = false }
        switch await model.previewSite(address) {
        case .found(let d, let u):
            found = d
            url = u
            if name.isEmpty { name = (u.host() ?? "").replacingOccurrences(of: "www.", with: "") }
        case .problem(let p):
            problem = p
        }
    }

    @ViewBuilder private func preview(_ d: AutoReader.Detection, _ url: URL) -> some View {
        let n = d.listings.count
        OverviewCard(icon: "building.2", title: "\(n) annoncer fundet", subtitle: url.host() ?? "", value: "\(n)",
                     pill: "boliger nu", filled: true)
        VStack(alignment: .leading, spacing: 12) {
            Text("Det kunne appen læse").font(Fonts.headline(17))
            factRow("Husleje", d.withRent, n)
            factRow("Størrelse (m²)", d.withSize, n)
            factRow("Værelser", d.withRooms, n)
            factRow("Postnummer", d.withZip, n)
            if d.withRent < n || d.withZip < n {
                Text("Hvor en oplysning mangler, kan appen ikke tjekke den mod dine krav. Du vælger selv, om du vil have besked om de boliger alligevel.")
                    .font(Fonts.caption(12)).foregroundStyle(Theme.muted)
            }
        }
        .card()
        VStack(alignment: .leading, spacing: 14) {
            Text("Navn").font(Fonts.headline(17))
            TextField("Navn på udlejeren", text: $name)
                .font(Fonts.body(16))
                .padding(.horizontal, 14).frame(height: 46)
                .background(Theme.well, in: RoundedRectangle(cornerRadius: 14))
            Toggle(isOn: $onlyChecked) {
                VStack(alignment: .leading, spacing: 2) {
                    Text("Kun boliger, der kunne tjekkes").font(Fonts.medium(15))
                    Text(onlyChecked ? "Ingen besked, hvis pris, størrelse eller område ikke kunne læses."
                                     : "Besked om alle nye boliger; står der \"ikke tjekket mod dine krav\", så tjek selv annoncen.")
                        .font(Fonts.caption(12)).foregroundStyle(Theme.muted)
                }
            }
            .tint(Theme.accent)
        }
        .card()
        VStack(alignment: .leading, spacing: 10) {
            Text("Eksempler fra siden").font(Fonts.headline(17))
            ForEach(Array(d.listings.prefix(4).enumerated()), id: \.offset) { _, l in
                VStack(alignment: .leading, spacing: 4) {
                    Text(l.address ?? l.title ?? l.id).font(Fonts.medium(15)).lineLimit(1)
                    Text([l.rent.map { NotificationText.kr($0) }, l.m2.map { "\(Format.num($0)) m²" }, l.rooms.map { "\(Format.num($0)) vær." },
                          [l.zip, l.city].compactMap { $0 }.joined(separator: " ")].compactMap { $0 }.filter { !$0.isEmpty }.joined(separator: ", "))
                        .font(Fonts.caption(12)).foregroundStyle(Theme.muted)
                }
                .padding(.vertical, 4)
            }
            Text("Boliger, der ligger der nu, giver ingen besked. Du søger selv hos udlejeren.")
                .font(Fonts.caption(12)).foregroundStyle(Theme.muted)
        }
        .card()
        .padding(.bottom, 70)
    }

    private func factRow(_ label: String, _ have: Int, _ total: Int) -> some View {
        let all = have == total, none = have == 0
        return HStack {
            Image(systemName: all ? "checkmark.circle.fill" : none ? "xmark.circle" : "circle.lefthalf.filled")
                .foregroundStyle(all ? Theme.accent : none ? Theme.muted : Theme.warn)
            Text(label).font(Fonts.medium(15))
            Spacer()
            Text(all ? "alle" : "\(have) af \(total)").font(Fonts.caption(13)).foregroundStyle(Theme.muted)
        }
        .accessibilityElement(children: .combine)
    }
}
