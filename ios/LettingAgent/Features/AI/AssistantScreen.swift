import LettingCore
import SwiftUI

/// "Spørg AI": a conversation about the listings the phone has seen. Answers come with the listings
/// they point to, and limits read from the question can become the user's search with one tap.
struct AssistantScreen: View {
    @Environment(AppModel.self) private var model
    @State private var text = ""
    @FocusState private var focused: Bool

    var body: some View {
        let ai = model.assistant
        VStack(spacing: 0) {
            header
            ScrollViewReader { proxy in
                ScrollView {
                    LazyVStack(alignment: .leading, spacing: 16) {
                        if ai.messages.isEmpty { intro }
                        ForEach(ai.messages) { m in
                            MessageView(message: m).id(m.id)
                        }
                        if ai.thinking {
                            HStack(spacing: 10) {
                                Orb(size: 30, working: true)
                                Text("Kigger boligerne igennem…").font(Fonts.body(14)).foregroundStyle(Theme.muted)
                            }
                            .id("thinking")
                        }
                    }
                    .padding(20)
                }
                .scrollDismissesKeyboard(.interactively)
                .onChange(of: ai.messages.count) {
                    withAnimation { proxy.scrollTo(ai.messages.last?.id, anchor: .top) }
                }
            }
            suggestions
            inputBar
        }
        .screenBackground()
        .task(id: model.pendingQuestion) {
            if let q = model.pendingQuestion {
                model.pendingQuestion = nil
                await ai.ask(q, model: model)
            }
        }
    }

    private var header: some View {
        HStack(spacing: 12) {
            CircleButton(icon: "chevron.left", label: "Tilbage") { model.tab = .home }
            Orb(size: 40, working: model.assistant.thinking)
            VStack(alignment: .leading, spacing: 0) {
                Text("Letting AI").font(Fonts.headline(17)).foregroundStyle(Theme.ink)
                HStack(spacing: 5) {
                    Circle().fill(Theme.ok).frame(width: 6, height: 6)
                    Text("Kender \(model.snap.records.values.filter { $0.present && $0.listing.open }.count) ledige boliger").font(Fonts.caption(12)).foregroundStyle(Theme.muted)
                }
            }
            Spacer()
            Menu {
                Button("Ryd samtalen", systemImage: "trash") { model.assistant.clear() }
            } label: {
                Image(systemName: "ellipsis").font(.system(size: 16, weight: .bold)).foregroundStyle(Theme.ink)
                    .frame(width: 44, height: 44).glassEffect(.regular.interactive(), in: .circle)
            }
            .accessibilityLabel("Flere valg")
        }
        .padding(.horizontal, 20)
        .padding(.vertical, 8)
    }

    private var intro: some View {
        VStack(alignment: .leading, spacing: 14) {
            Orb(size: 72)
                .frame(maxWidth: .infinity)
                .padding(.top, 20)
            Text("Hvad leder du efter?")
                .font(Fonts.display(30)).foregroundStyle(Theme.ink)
                .frame(maxWidth: .infinity)
            Text("Spørg med dine egne ord. Jeg finder blandt de boliger, appen har set hos dine udlejere, og kan gemme det som din søgning.")
                .font(Fonts.body(15)).foregroundStyle(Theme.muted)
                .multilineTextAlignment(.center)
                .frame(maxWidth: .infinity)
            Group {
                switch model.aiState {
                case .available: Label("Svar skrives af telefonens egen AI. Intet sendes ud.", systemImage: "lock.shield")
                case .unavailable: Label("Svar bygges ud fra dine ord, fordi telefonens AI ikke kan bruges her.", systemImage: "text.magnifyingglass")
                }
            }
            .font(Fonts.caption(12)).foregroundStyle(Theme.muted)
            .frame(maxWidth: .infinity)
        }
    }

    private var suggestions: some View {
        ScrollView(.horizontal) {
            HStack(spacing: 8) {
                ForEach(model.assistant.suggestions, id: \.self) { s in
                    Button(s) { send(s) }
                        .font(Fonts.medium(13))
                        .foregroundStyle(Theme.ink)
                        .padding(.horizontal, 14).padding(.vertical, 9)
                        .glassEffect(.regular.interactive(), in: .capsule)
                        .buttonStyle(.plain)
                }
            }
            .padding(.horizontal, 20)
        }
        .scrollIndicators(.hidden)
        .padding(.vertical, 8)
    }

    private var inputBar: some View {
        HStack(spacing: 10) {
            TextField("Spørg om boliger…", text: $text, axis: .vertical)
                .font(Fonts.body(16))
                .lineLimit(1...4)
                .focused($focused)
                .submitLabel(.send)
                .onSubmit { send(text) }
                .padding(.leading, 18)
                .padding(.vertical, 14)
            Button { send(text) } label: {
                Image(systemName: "arrow.up").font(.system(size: 16, weight: .bold)).foregroundStyle(.white)
                    .frame(width: 44, height: 44)
                    .background(text.isEmpty ? Theme.muted.opacity(0.4) : Theme.night, in: Circle())
            }
            .disabled(text.isEmpty || model.assistant.thinking)
            .accessibilityLabel("Send")
            .padding(.trailing, 6)
        }
        .glassEffect(.regular.interactive(), in: .rect(cornerRadius: 28))
        .padding(.horizontal, 16)
        .padding(.bottom, 8)
    }

    private func send(_ t: String) {
        let q = t.trimmingCharacters(in: .whitespacesAndNewlines)
        guard !q.isEmpty else { return }
        text = ""
        Task { await model.assistant.ask(q, model: model) }
    }
}

struct MessageView: View {
    @Environment(AppModel.self) private var model
    let message: ChatMessage
    @State private var applied = false

    var body: some View {
        switch message.role {
        case .user:
            HStack {
                Spacer(minLength: 50)
                Text(message.text)
                    .font(Fonts.medium(15)).foregroundStyle(.white)
                    .padding(.horizontal, 16).padding(.vertical, 12)
                    .background(Theme.night, in: RoundedRectangle(cornerRadius: 22, style: .continuous))
            }
        case .ai:
            HStack(alignment: .top, spacing: 10) {
                Orb(size: 28)
                VStack(alignment: .leading, spacing: 12) {
                    Text(message.text).font(Fonts.body(15)).foregroundStyle(Theme.ink)
                    let picks = message.picks.compactMap { model.record($0) }
                    if !picks.isEmpty {
                        ScrollView(.horizontal) {
                            HStack(spacing: 10) {
                                ForEach(picks) { r in PickCard(record: r) }
                            }
                        }
                        .scrollIndicators(.hidden)
                    }
                    if let q = message.query, !q.summary.isEmpty {
                        VStack(alignment: .leading, spacing: 8) {
                            Label("Brug som din søgning", systemImage: "wand.and.stars").font(Fonts.headline(14))
                            Text(q.summary.joined(separator: ", ")).font(Fonts.body(14))
                            Button(applied ? "Gemt som søgning" : "Gem søgning") {
                                model.applyQuery(q)
                                applied = true
                            }
                            .font(Fonts.headline(14))
                            .foregroundStyle(.white)
                            .padding(.horizontal, 16).padding(.vertical, 9)
                            .background(applied ? Theme.ok : Theme.night, in: Capsule())
                            .disabled(applied)
                        }
                        .foregroundStyle(Theme.skyText)
                        .padding(14)
                        .frame(maxWidth: .infinity, alignment: .leading)
                        .background(Theme.sky, in: RoundedRectangle(cornerRadius: 18, style: .continuous))
                    }
                }
                .padding(14)
                .background(Theme.card, in: RoundedRectangle(cornerRadius: 22, style: .continuous))
            }
        }
    }
}

/// A listing inside an AI answer.
struct PickCard: View {
    @Environment(AppModel.self) private var model
    let record: ListingRecord

    var body: some View {
        Button { model.openListing = record.key } label: {
            VStack(alignment: .leading, spacing: 6) {
                ZStack(alignment: .topLeading) {
                    ListingPhoto(record: record, height: 100)
                        .clipShape(RoundedRectangle(cornerRadius: 14, style: .continuous))
                    if let s = model.score(record) {
                        Text("\(s.value) %").font(Fonts.caption(11)).foregroundStyle(Theme.skyText)
                            .padding(.horizontal, 7).padding(.vertical, 4)
                            .background(Color(hex: 0xE6F6EC), in: Capsule())
                            .padding(6)
                    }
                }
                Text(record.listing.address ?? record.listing.title ?? "").font(Fonts.headline(13)).foregroundStyle(Theme.ink).lineLimit(1)
                Text([Format.kr(record.totalRent ?? record.rent), record.listing.m2.map { "\(Format.num($0)) m²" }].compactMap { $0 }.joined(separator: ", "))
                    .font(Fonts.caption(11)).foregroundStyle(Theme.muted).lineLimit(1)
            }
            .frame(width: 160)
            .padding(6)
            .background(Theme.well, in: RoundedRectangle(cornerRadius: 18, style: .continuous))
        }
        .buttonStyle(.plain)
        .accessibilityElement(children: .combine)
    }
}
