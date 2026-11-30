import CoreLocation
import LettingCore
import SwiftUI

extension Wish.Weight {
    var title: String {
        switch self {
        case .must: "Skal"
        case .important: "Vigtigt"
        case .nice: "Gerne"
        case .avoid: "Undgå"
        }
    }

    var icon: String {
        switch self {
        case .must: "exclamationmark.circle.fill"
        case .important: "star.fill"
        case .nice: "heart"
        case .avoid: "nosign"
        }
    }
}

/// Wishes as chips: tap a suggestion to add it, tap a chip to change its weight or remove it.
struct WishChips: View {
    @Binding var wishes: [Wish]
    @State private var text = ""

    static let suggestions: [(String, Wish.Weight)] = [
        ("altan", .important), ("elevator", .important), ("opvaskemaskine", .nice), ("vaskemaskine", .nice),
        ("husdyr tilladt", .important), ("stueetage", .avoid), ("herskabelig", .nice), ("have", .nice), ("parkering", .nice),
    ]

    var body: some View {
        VStack(alignment: .leading, spacing: 12) {
            if !wishes.isEmpty {
                WrapLayout(spacing: 8) {
                    ForEach(wishes) { w in
                        Menu {
                            ForEach(Wish.Weight.allCases, id: \.self) { weight in
                                Button(weight.title, systemImage: weight == w.weight ? "checkmark" : weight.icon) { set(w.id, weight) }
                            }
                            Divider()
                            Button("Fjern", systemImage: "trash", role: .destructive) { wishes.removeAll { $0.id == w.id } }
                        } label: {
                            HStack(spacing: 6) {
                                Image(systemName: w.weight.icon).font(.system(size: 11, weight: .bold))
                                Text(w.weight == .avoid ? "Ikke \(w.text)" : w.text)
                                Text(w.weight.title).font(Fonts.caption(11)).opacity(0.7)
                            }
                            .font(Fonts.medium(14))
                            .foregroundStyle(w.weight == .avoid ? Theme.ink : .white)
                            .padding(.horizontal, 12).padding(.vertical, 9)
                            .background(w.weight == .avoid ? Theme.well : w.weight == .must ? Theme.night : Theme.accent, in: Capsule())
                        }
                        .accessibilityLabel("\(w.text), \(w.weight.title). Tryk for at ændre")
                    }
                }
            }
            let left = Self.suggestions.filter { s in !wishes.contains { $0.text.lowercased() == s.0 } }
            if !left.isEmpty {
                WrapLayout(spacing: 8) {
                    ForEach(left, id: \.0) { s in
                        Button { withAnimation(.snappy) { wishes.append(Wish(s.0, weight: s.1)) } } label: {
                            Label(s.1 == .avoid ? "Ikke \(s.0)" : s.0, systemImage: "plus")
                                .font(Fonts.medium(14)).foregroundStyle(Theme.ink)
                                .padding(.horizontal, 12).padding(.vertical, 9)
                                .overlay(Capsule().strokeBorder(Theme.line, lineWidth: 1.2))
                        }
                        .buttonStyle(.plain)
                    }
                }
            }
            HStack(spacing: 8) {
                TextField("Eget ønske, fx tæt på metro", text: $text).font(Fonts.body(15)).onSubmit(add)
                Button(action: add) { Image(systemName: "plus").font(.system(size: 14, weight: .bold)).foregroundStyle(.white)
                    .frame(width: 34, height: 34).background(text.isEmpty ? Theme.muted.opacity(0.4) : Theme.night, in: Circle()) }
                    .disabled(text.isEmpty)
                    .accessibilityLabel("Tilføj ønske")
            }
            .padding(.leading, 14).padding(.trailing, 6).frame(height: 46)
            .background(Theme.well, in: Capsule())
        }
    }

    private func set(_ id: UUID, _ w: Wish.Weight) {
        if let i = wishes.firstIndex(where: { $0.id == id }) { wishes[i].weight = w }
    }

    private func add() {
        let t = text.trimmingCharacters(in: .whitespaces)
        guard !t.isEmpty else { return }
        wishes.append(Wish(t))
        text = ""
    }
}

struct WrapLayout: Layout {
    var spacing: CGFloat = 6

    func sizeThatFits(proposal: ProposedViewSize, subviews: Subviews, cache: inout ()) -> CGSize {
        let width = proposal.width ?? 320
        var x: CGFloat = 0, y: CGFloat = 0, row: CGFloat = 0
        for v in subviews {
            let s = v.sizeThatFits(.unspecified)
            if x + s.width > width, x > 0 { x = 0; y += row + spacing; row = 0 }
            x += s.width + spacing
            row = max(row, s.height)
        }
        return CGSize(width: width, height: y + row)
    }

    func placeSubviews(in bounds: CGRect, proposal: ProposedViewSize, subviews: Subviews, cache: inout ()) {
        var x = bounds.minX, y = bounds.minY, row: CGFloat = 0
        for v in subviews {
            let s = v.sizeThatFits(.unspecified)
            if x + s.width > bounds.maxX, x > bounds.minX { x = bounds.minX; y += row + spacing; row = 0 }
            v.place(at: CGPoint(x: x, y: y), proposal: ProposedViewSize(s))
            x += s.width + spacing
            row = max(row, s.height)
        }
    }
}

extension TransportMode {
    var title: String {
        switch self {
        case .transit: "Offentlig"
        case .cycling: "Cykel"
        case .walking: "Gang"
        case .driving: "Bil"
        }
    }

    var icon: String {
        switch self {
        case .transit: "tram.fill"
        case .cycling: "bicycle"
        case .walking: "figure.walk"
        case .driving: "car.fill"
        }
    }
}

/// One place, one transport form, a limit on a slider (spec D4).
struct CommuteEditor: View {
    @Binding var commute: Commute?
    @State private var query = ""
    @State private var searching = false
    @State private var notFound = false
    @State private var modeProblem: String?
    @State private var checkingMode = false

    var body: some View {
        VStack(alignment: .leading, spacing: 14) {
            if let c = commute {
                HStack(spacing: 12) {
                    Image(systemName: "mappin.circle.fill").font(.system(size: 26)).foregroundStyle(Theme.accent)
                    VStack(alignment: .leading, spacing: 0) {
                        Text("Til").font(Fonts.caption(12)).foregroundStyle(Theme.muted)
                        Text(c.name).font(Fonts.headline(16)).lineLimit(1)
                    }
                    Spacer()
                    Button("Skift") { commute = nil; modeProblem = nil }.buttonStyle(SoftButtonStyle())
                }
                HStack(spacing: 8) {
                    ForEach(TransportMode.allCases, id: \.self) { m in
                        let on = c.mode == m
                        Button {
                            commute?.mode = m
                            Task { await check(m) }
                        } label: {
                            VStack(spacing: 4) {
                                Image(systemName: m.icon).font(.system(size: 18, weight: .semibold))
                                Text(m.title).font(Fonts.caption(11))
                            }
                            .foregroundStyle(on ? .white : Theme.ink)
                            .frame(maxWidth: .infinity, minHeight: 58)
                            .background(on ? Theme.night : Theme.well, in: RoundedRectangle(cornerRadius: 16, style: .continuous))
                        }
                        .buttonStyle(.plain)
                        .accessibilityLabel(m.title)
                        .accessibilityAddTraits(on ? .isSelected : [])
                    }
                }
                if checkingMode { HStack { ProgressView(); Text("Tjekker rejsetider…").font(Fonts.caption(13)) } }
                if let modeProblem { Text(modeProblem).font(Fonts.caption(13)).foregroundStyle(Theme.warn) }
                LimitSlider(title: "Højst rejsetid", value: Binding(get: { c.maxMinutes.map(Double.init) }, set: { commute?.maxMinutes = $0.map { Int($0) } }),
                            range: 5...90, step: 5, format: { "\(Int($0)) min" })
            } else {
                HStack(spacing: 8) {
                    Image(systemName: "mappin.and.ellipse").foregroundStyle(Theme.muted)
                    TextField("Arbejde eller studie, fx Rådhuspladsen 1", text: $query)
                        .font(Fonts.body(15))
                        .textContentType(.fullStreetAddress)
                        .onSubmit { Task { await find() } }
                    if searching { ProgressView() }
                    Button("Find") { Task { await find() } }
                        .font(Fonts.headline(14))
                        .disabled(query.trimmingCharacters(in: .whitespaces).isEmpty || searching)
                }
                .padding(.horizontal, 14).frame(height: 50)
                .background(Theme.well, in: Capsule())
                if notFound { Text("Adressen blev ikke fundet. Prøv med postnummer og by.").font(Fonts.caption(13)).foregroundStyle(Theme.warn) }
            }
        }
    }

    private func find() async {
        searching = true
        notFound = false
        defer { searching = false }
        guard let p = await CommuteService.find(query) else { notFound = true; return }
        commute = Commute(name: p.name, latitude: p.coordinate.latitude, longitude: p.coordinate.longitude, mode: .cycling, maxMinutes: 30)
        await check(.cycling)
    }

    /// Says so when the route service has no times for this form here, instead of switching silently (spec Edge Cases).
    private func check(_ mode: TransportMode) async {
        guard let c = commute else { return }
        checkingMode = true
        defer { checkingMode = false }
        let ok = await CommuteService.modeWorks(mode, at: CLLocationCoordinate2DMake(c.latitude, c.longitude))
        modeProblem = ok ? nil : "\(mode.title) giver ingen rejsetider her lige nu. Vælg gerne en anden transportform – ellers vises \"Pendlertid ukendt\"."
    }
}
