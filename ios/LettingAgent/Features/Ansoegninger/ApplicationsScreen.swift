import EventKit
import EventKitUI
import LettingCore
import SwiftUI

/// Ansøgninger: where each application stands, the next viewing first, and one tap to move it on.
/// The user marks applications themself; the app never applies (spec Alternate Flows).
struct ApplicationsScreen: View {
    @Environment(AppModel.self) private var model
    @State private var stage: BoardStatus?
    @State private var viewingFor: String?
    @State private var calendarFor: String?

    var body: some View {
        ScrollView {
            VStack(alignment: .leading, spacing: 18) {
                VStack(alignment: .leading, spacing: 4) {
                    Text("Ansøgninger").font(Fonts.display(32)).foregroundStyle(Theme.ink)
                    Text(subtitle).font(Fonts.body(15)).foregroundStyle(Theme.muted)
                }
                pipeline
                if let next = nextViewing { nextCard(next) }
                if model.board.isEmpty {
                    empty
                } else {
                    let items = model.board.filter { stage == nil || $0.boardStatus == stage }
                        .sorted { ($0.viewingAt ?? .distantFuture, $1.firstSeenAt) < ($1.viewingAt ?? .distantFuture, $0.firstSeenAt) }
                    VStack(spacing: 12) {
                        ForEach(items) { r in
                            ApplicationRow(record: r, chooseViewing: { viewingFor = r.key })
                        }
                    }
                }
                suggestions
            }
            .padding(20)
        }
        .scrollIndicators(.hidden)
        .tabBarSpace()
        .screenBackground()
        .sheet(item: Binding(get: { viewingFor.map(SheetKey.init) }, set: { viewingFor = $0?.id })) { key in
            ViewingPicker(key: key.id) { calendarFor = key.id }
                .presentationDetents([.medium, .large])
        }
        .sheet(item: Binding(get: { calendarFor.map(SheetKey.init) }, set: { calendarFor = $0?.id })) { key in
            if let r = model.record(key.id) { CalendarEditor(record: r) }
        }
    }

    private var subtitle: String {
        let open = model.board.filter { $0.boardStatus != .rejected }.count
        return open == 0 ? "Følg de boliger, du har søgt hos udlejeren." : "\(open) i gang"
    }

    private var nextViewing: ListingRecord? {
        model.board.filter { ($0.viewingAt ?? .distantPast) > Date() }.min { $0.viewingAt! < $1.viewingAt! }
    }

    /// Four stages joined by a line; tap one to show only it.
    private var pipeline: some View {
        HStack(spacing: 0) {
            ForEach(Array(BoardStatus.allCases.enumerated()), id: \.offset) { i, s in
                let n = model.board.filter { $0.boardStatus == s }.count
                let selected = stage == s
                Button { withAnimation(.snappy) { stage = selected ? nil : s } } label: {
                    VStack(spacing: 6) {
                        Text("\(n)")
                            .font(Fonts.number(22))
                            .foregroundStyle(selected ? .white : s == .rejected ? Theme.muted : Theme.ink)
                            .frame(width: 52, height: 52)
                            .background(selected ? Theme.night : s == .offer && n > 0 ? Theme.sky : Theme.card, in: Circle())
                        Text(s.title).font(Fonts.caption(12)).foregroundStyle(selected ? Theme.ink : Theme.muted)
                            .lineLimit(1).fixedSize()
                    }
                }
                .buttonStyle(.plain)
                .accessibilityLabel("\(s.title): \(n)")
                .accessibilityAddTraits(selected ? .isSelected : [])
                if i < BoardStatus.allCases.count - 1 {
                    Rectangle().fill(Theme.line).frame(height: 2).frame(maxWidth: .infinity).offset(y: -12)
                }
            }
        }
    }

    private func nextCard(_ r: ListingRecord) -> some View {
        Button { model.openListing = r.key } label: {
            HStack(spacing: 16) {
                VStack(spacing: 0) {
                    Text(r.viewingAt!.formatted(.dateTime.day())).font(Fonts.number(30)).foregroundStyle(.white)
                    Text(r.viewingAt!.formatted(.dateTime.month(.abbreviated))).font(Fonts.medium(13)).foregroundStyle(.white.opacity(0.7))
                }
                .frame(width: 64, height: 72)
                .background(.white.opacity(0.1), in: RoundedRectangle(cornerRadius: 16, style: .continuous))
                VStack(alignment: .leading, spacing: 4) {
                    Text("Næste fremvisning").font(Fonts.caption(12)).foregroundStyle(Color(hex: 0x8FB4FF))
                    Text(r.listing.address ?? r.listing.title ?? "").font(Fonts.headline(17)).foregroundStyle(.white).lineLimit(1)
                    Text("kl. \(r.viewingAt!.formatted(.dateTime.hour().minute())), \(r.listing.landlord)").font(Fonts.body(14)).foregroundStyle(.white.opacity(0.75))
                }
                Spacer(minLength: 0)
                Button { calendarFor = r.key } label: {
                    Image(systemName: "calendar.badge.plus").font(.system(size: 17, weight: .semibold)).foregroundStyle(Theme.night)
                        .frame(width: 44, height: 44).background(Color(hex: 0xD6E3FF), in: Circle())
                }
                .accessibilityLabel("Læg i kalenderen")
            }
            .padding(16)
            .background(LinearGradient(colors: [Color(hex: 0x0E1A2B), Color(hex: 0x15284A)], startPoint: .topLeading, endPoint: .bottomTrailing),
                        in: RoundedRectangle(cornerRadius: 24, style: .continuous))
        }
        .buttonStyle(.plain)
    }

    private var empty: some View {
        VStack(spacing: 14) {
            Image(systemName: "tray").font(.system(size: 40, weight: .light)).foregroundStyle(Theme.accent)
            Text("Ingen ansøgninger endnu").font(Fonts.title(20))
            Text("Når du har søgt en bolig hos udlejeren, så markér den som søgt. Så kan du følge den her fra fremvisning til tilbud.")
                .font(Fonts.body(15)).foregroundStyle(Theme.muted).multilineTextAlignment(.center)
        }
        .frame(maxWidth: .infinity)
        .card(24, padding: 24)
    }

    /// The best matches the user has not applied for yet.
    @ViewBuilder private var suggestions: some View {
        let picks = (model.starred + model.visible + model.alreadyThere).filter { $0.boardStatus == nil }
            .reduce(into: [ListingRecord]()) { acc, r in if !acc.contains(where: { $0.key == r.key }) { acc.append(r) } }
            .prefix(5)
        if !picks.isEmpty {
            VStack(alignment: .leading, spacing: 12) {
                HStack(spacing: 8) {
                    Orb(size: 22)
                    Text("Klar til at søge").font(Fonts.title(20))
                }
                Text("Dine stjernede og bedste match, som du ikke har søgt endnu.").font(Fonts.body(14)).foregroundStyle(Theme.muted)
                ScrollView(.horizontal) {
                    HStack(spacing: 10) {
                        ForEach(Array(picks)) { r in
                            VStack(alignment: .leading, spacing: 8) {
                                PickCard(record: r)
                                Button("Markér som søgt") { withAnimation { model.setBoard(r.key, .applied) } }
                                    .font(Fonts.headline(13)).foregroundStyle(Theme.accent)
                                    .padding(.leading, 6)
                            }
                        }
                    }
                }
                .scrollIndicators(.hidden)
            }
        }
    }
}

/// One application: photo, address, progress through the stages, and the next step as a button.
struct ApplicationRow: View {
    @Environment(AppModel.self) private var model
    let record: ListingRecord
    let chooseViewing: () -> Void

    var body: some View {
        let r = record
        let status = r.boardStatus ?? .applied
        VStack(alignment: .leading, spacing: 12) {
            HStack(spacing: 12) {
                ListingPhoto(record: r, height: 64)
                    .frame(width: 72, height: 64)
                    .clipShape(RoundedRectangle(cornerRadius: 14, style: .continuous))
                VStack(alignment: .leading, spacing: 3) {
                    Text(r.listing.address ?? r.listing.title ?? r.listing.id).font(Fonts.headline(16)).foregroundStyle(Theme.ink).lineLimit(1)
                    Text("\(Format.kr(r.totalRent ?? r.rent)), \(r.listing.landlord)").font(Fonts.body(13)).foregroundStyle(Theme.muted).lineLimit(1)
                    if let v = r.viewingAt {
                        Label(v.formatted(date: .abbreviated, time: .shortened), systemImage: "calendar")
                            .font(Fonts.caption(12)).foregroundStyle(Theme.accent)
                    }
                }
                Spacer(minLength: 0)
                Menu {
                    ForEach(BoardStatus.allCases, id: \.self) { s in
                        if s != r.boardStatus { Button("Flyt til \(s.title)") { withAnimation { model.setBoard(r.key, s) } } }
                    }
                    Button("Vælg tid for fremvisning", systemImage: "calendar") { chooseViewing() }
                    Button("Vis boligen", systemImage: "house") { model.openListing = r.key }
                    Button("Fjern fra ansøgninger", systemImage: "trash", role: .destructive) { model.setBoard(r.key, nil) }
                } label: {
                    Image(systemName: "ellipsis").font(.system(size: 15, weight: .bold)).foregroundStyle(Theme.ink)
                        .frame(width: 40, height: 40).background(Theme.well, in: Circle())
                }
                .accessibilityLabel("Flere valg")
            }
            Progress(status: status)
            if let next = nextStep(status) {
                Button {
                    if next.0 == .viewing { chooseViewing() }
                    withAnimation(.snappy) { model.setBoard(r.key, next.0) }
                } label: {
                    Label(next.1, systemImage: next.2).frame(maxWidth: .infinity)
                }
                .buttonStyle(SoftButtonStyle())
            }
        }
        .card(22, padding: 14)
        .draggable(r.key)
    }

    private func nextStep(_ s: BoardStatus) -> (BoardStatus, String, String)? {
        switch s {
        case .applied: (.viewing, "Jeg har fået en fremvisning", "calendar.badge.plus")
        case .viewing: (.offer, "Jeg har fået tilbudt boligen", "checkmark.seal")
        case .offer, .rejected: nil
        }
    }
}

/// Søgt → Fremvisning → Tilbud as three segments; Afslag shown in words.
struct Progress: View {
    let status: BoardStatus

    var body: some View {
        if status == .rejected {
            Label("Afslag", systemImage: "xmark.circle").font(Fonts.caption(13)).foregroundStyle(Theme.muted)
        } else {
            let reached = status == .applied ? 1 : status == .viewing ? 2 : 3
            VStack(alignment: .leading, spacing: 6) {
                HStack(spacing: 4) {
                    ForEach(1...3, id: \.self) { i in
                        Capsule().fill(i <= reached ? Theme.accent : Theme.line).frame(height: 6)
                    }
                }
                HStack {
                    Text("Søgt"); Spacer(); Text("Fremvisning"); Spacer(); Text("Tilbud")
                }
                .font(Fonts.caption(11)).foregroundStyle(Theme.muted)
            }
            .accessibilityElement(children: .ignore)
            .accessibilityLabel("Status: \(status.title)")
        }
    }
}

/// The user enters the viewing time themself.
struct ViewingPicker: View {
    @Environment(AppModel.self) private var model
    @Environment(\.dismiss) private var dismiss
    let key: String
    let addToCalendar: () -> Void
    @State private var date = Calendar.current.date(byAdding: .day, value: 1, to: Date()) ?? Date()

    var body: some View {
        NavigationStack {
            VStack(spacing: 16) {
                DatePicker("Fremvisning", selection: $date, in: Date()...)
                    .datePickerStyle(.graphical)
                    .tint(Theme.accent)
                Button("Gem og læg i kalenderen") { save(); DispatchQueue.main.asyncAfter(deadline: .now() + 0.4) { addToCalendar() } }
                    .buttonStyle(PillButtonStyle())
                Button("Gem tidspunkt") { save() }.buttonStyle(SoftButtonStyle())
            }
            .padding(20)
            .navigationTitle("Fremvisning")
            .navigationBarTitleDisplayMode(.inline)
            .toolbar { Button("Annullér") { dismiss() } }
        }
        .onAppear { if let v = model.record(key)?.viewingAt { date = v } }
    }

    private func save() {
        model.setViewing(key, date)
        if model.record(key)?.boardStatus == .applied || model.record(key)?.boardStatus == nil { model.setBoard(key, .viewing) }
        dismiss()
    }
}

/// The system's own event editor: the user sees and saves the event; the app gets no access to the calendar.
struct CalendarEditor: UIViewControllerRepresentable {
    let record: ListingRecord

    func makeUIViewController(context: Context) -> EKEventEditViewController {
        let store = EKEventStore()
        let vc = EKEventEditViewController()
        vc.eventStore = store
        let event = EKEvent(eventStore: store)
        event.title = "Fremvisning: \(record.listing.address ?? record.listing.title ?? "bolig")"
        event.location = record.place
        let start = record.viewingAt ?? Date()
        event.startDate = start
        event.endDate = start.addingTimeInterval(30 * 60)
        event.url = URL(string: record.listing.url)
        vc.event = event
        vc.editViewDelegate = context.coordinator
        return vc
    }

    func updateUIViewController(_ vc: EKEventEditViewController, context: Context) {}
    func makeCoordinator() -> Coordinator { Coordinator() }

    final class Coordinator: NSObject, EKEventEditViewDelegate {
        func eventEditViewController(_ controller: EKEventEditViewController, didCompleteWith action: EKEventEditViewAction) {
            controller.dismiss(animated: true)
        }
    }
}
