import LettingCore
import SwiftUI

struct SettingsScreen: View {
    @Environment(AppModel.self) private var model
    @State private var confirmFound = false
    @State private var confirmDelete = false
    @Environment(\.dismiss) private var dismiss

    var body: some View {
        NavigationStack {
            Form {
                Section {
                    HStack(spacing: 14) {
                        Orb(size: 46, working: model.checking)
                        VStack(alignment: .leading, spacing: 2) {
                            Text(model.paused ? "Søgningen er på pause" : "Letting Agent holder øje").font(Fonts.headline(17))
                            Text("\(model.search.followed.count) udlejere, ældste tjek \(LettingCore.StatusLine.ago(LettingCore.StatusLine.oldestCheck(model.snap, catalogue: model.catalogue), now: Date()))")
                                .font(Fonts.body(13)).foregroundStyle(Theme.muted)
                        }
                    }
                    .padding(.vertical, 4)
                }
                Section {
                    Toggle("Pause alle beskeder", isOn: Binding(get: { model.snap.notificationsPaused }, set: { model.pauseNotifications($0) }))
                    if model.snap.foundHome {
                        Button("Genoptag søgningen") { model.foundHome(false) }
                    } else {
                        Button("Jeg har fundet en bolig") { confirmFound = true }
                    }
                } footer: {
                    Text("På pause tjekker appen kun, når du åbner den, og sender ingen beskeder.")
                }

                Section("Beskeder") {
                    LabeledContent("Tilladelse", value: permissionText)
                    if model.notificationStatus == .notDetermined {
                        Button("Tillad beskeder") { Task { await model.askForNotifications() } }
                    } else {
                        Button("Åbn telefonens indstillinger") { openSettings(notifications: true) }
                    }
                    LabeledContent("Baggrundsopdatering", value: model.backgroundRefresh == .available ? "Til" : "Fra")
                }

                Section("Vurdering") {
                    switch model.aiState {
                    case .available: Text("Telefonens indbyggede AI vurderer dine ønsker.")
                    case .unavailable(let why): Text(why)
                    }
                }

                Section {
                    NavigationLink("Udlejere") { SourcesScreen() }
                    NavigationLink("Tjek og log") { CheckLog() }
                    NavigationLink("Om appen og dine data") { AboutData() }
                    LabeledContent("Katalog", value: "revision \(model.catalogue.revision)")
                    LabeledContent("Version", value: model.version)
                }

                Section {
                    Button("Slet alle data", role: .destructive) { confirmDelete = true }
                }
            }
            .navigationTitle("Indstillinger")
            .font(Fonts.body(16))
            .tint(Theme.accent)
            .scrollContentBackground(.hidden)
            .screenBackground()
            .toolbar { ToolbarItem(placement: .confirmationAction) { Button("Færdig") { dismiss() } } }
            .confirmationDialog("Har du fundet en bolig?", isPresented: $confirmFound, titleVisibility: .visible) {
                Button("Ja, sæt søgningen på pause") { model.foundHome(true) }
            } message: {
                Text("Appen holder op med at tjekke og sende beskeder. Din søgning gemmes, og du kan genoptage den med ét tryk.")
            }
            .confirmationDialog("Slet alle data?", isPresented: $confirmDelete, titleVisibility: .visible) {
                Button("Slet alt", role: .destructive) { model.deleteAll() }
            } message: {
                Text("Søgning, boliger, stjerner og tavle slettes fra telefonen. Det kan ikke fortrydes.")
            }
            .sheet(isPresented: Binding(get: { model.snap.foundHome && !applied.isEmpty && showApplied }, set: { showApplied = $0 })) {
                AppliedList(records: applied)
            }
        }
    }

    @State private var showApplied = true
    private var applied: [ListingRecord] { model.board.filter { $0.boardStatus == .applied || $0.boardStatus == .viewing } }

    private var permissionText: String {
        switch model.notificationStatus {
        case .authorized, .provisional, .ephemeral: "Tilladt"
        case .denied: "Slået fra"
        default: "Ikke spurgt endnu"
        }
    }
}

/// After "Jeg har fundet en bolig": the applications still open, so the user can withdraw them (spec Alternate Flows).
struct AppliedList: View {
    @Environment(\.dismiss) private var dismiss
    @Environment(\.openURL) private var openURL
    let records: [ListingRecord]

    var body: some View {
        NavigationStack {
            List {
                Section {
                    ForEach(records) { r in
                        Button {
                            if let u = URL(string: r.listing.url) { openURL(u) }
                        } label: {
                            VStack(alignment: .leading) {
                                Text(r.listing.address ?? r.listing.title ?? r.listing.id)
                                Text(r.listing.landlord).font(.caption).foregroundStyle(.secondary)
                            }
                        }
                    }
                } footer: {
                    Text("Du har stadig søgt disse boliger. Husk at trække ansøgningerne tilbage hos udlejeren.")
                }
            }
            .navigationTitle("Tillykke!")
            .toolbar { Button("Færdig") { dismiss() } }
        }
    }
}

struct AboutData: View {
    var body: some View {
        ScrollView {
            VStack(alignment: .leading, spacing: 14) {
                Text("Hvor dine data ligger").font(.title3.weight(.bold))
                Text("Alt, hvad du indtaster, og alle boliger, appen finder, ligger kun på denne telefon i appens egne filer. Der er ingen konto, og intet sendes til udgiveren af appen.")
                Text("Når appen tjekker, henter den udlejernes offentlige sider med ledige boliger direkte fra telefonen. Udlejerne kan se, at en telefon har spurgt, ligesom når du selv besøger siden.")
                Text("Pendlertid beregnes af telefonens rutetjeneste, som får boligens adresse og dit sted. Telefonens indbyggede AI læser kun annoncens tekst og dine ønsker, og resultatet bliver på telefonen.")
                Text("Sletter du appen, slettes dine data også. Skifter du telefon, sætter du appen op igen; boliger, der allerede ligger hos udlejerne, meldes så ikke som nye.")
                Text("Appen søger aldrig for dig. Du kontakter selv udlejeren fra annoncen.")
                    .fontWeight(.semibold)
            }
            .padding()
        }
        .navigationTitle("Om appen")
    }
}

func triggerText(_ t: CheckTrigger) -> String {
    switch t {
    case .open: "Appen blev åbnet"
    case .pull: "Træk ned"
    case .background: "Baggrundstjek"
    case .setup: "Opsætning"
    }
}

struct CheckLog: View {
    @Environment(AppModel.self) private var model

    var body: some View {
        List {
            if let c = model.snap.lastCheck {
                Section("Seneste tjek") {
                    LabeledContent("Start", value: c.startedAt.formatted(date: .abbreviated, time: .standard))
                    LabeledContent("Varighed", value: "\(Int(c.finishedAt.timeIntervalSince(c.startedAt))) s")
                    LabeledContent("Udløst af", value: triggerText(c.trigger))
                    LabeledContent("Nye boliger, der passer", value: "\(c.newMatches)")
                }
            }
            Section("Udlejere") {
                ForEach(model.search.followed, id: \.self) { id in
                    let st = model.snap.sources[id]
                    VStack(alignment: .leading) {
                        Text(model.catalogue.source(id)?.landlord ?? id).font(.headline)
                        Text(LettingCore.StatusLine.sourceText(st, inCatalogue: model.catalogue.source(id) != nil, now: Date()))
                            .font(.footnote)
                        if let st {
                            Text("\(st.openCount.map { "\($0) ledige af " } ?? "")\(st.listCount) boliger på siden · \(st.lastBytes / 1024) kB · \(st.lastMilliseconds) ms")
                                .font(.caption)
                                .foregroundStyle(.secondary)
                        }
                    }
                }
            }
            Section("Log") {
                ForEach(Array(AppLog.all.reversed().enumerated()), id: \.offset) { _, line in
                    Text(line).font(.caption.monospaced())
                }
            }
        }
        .navigationTitle("Tjek og log")
        .refreshable { await model.check(.pull) }
    }
}
