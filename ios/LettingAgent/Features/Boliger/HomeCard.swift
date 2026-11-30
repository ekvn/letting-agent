import LettingCore
import SwiftUI

/// A listing on the front page: the photo carries the card; facts sit in small chips below.
struct HomeCard: View {
    @Environment(AppModel.self) private var model
    let record: ListingRecord

    var body: some View {
        let r = record
        Button { model.openListing = r.key } label: {
            VStack(alignment: .leading, spacing: 12) {
                ZStack(alignment: .topLeading) {
                    ListingPhoto(record: r, height: 200)
                        .clipShape(RoundedRectangle(cornerRadius: 22, style: .continuous))
                    HStack(alignment: .top) {
                        if let s = model.score(r) { MatchBadge(score: s, onPhoto: true) }
                        if Date().timeIntervalSince(r.firstSeenAt) < 86400, r.notifyState != .seeded {
                            Text("Ny").font(Fonts.caption(12)).foregroundStyle(.white)
                                .padding(.horizontal, 10).padding(.vertical, 6)
                                .background(Theme.accent, in: Capsule())
                        }
                        Spacer()
                        Button { model.toggleStar(r.key) } label: {
                            Image(systemName: r.starred ? "star.fill" : "star")
                                .font(.system(size: 16, weight: .semibold))
                                .foregroundStyle(r.starred ? Theme.accent : Theme.ink)
                                .frame(width: 40, height: 40)
                                .background(.white, in: Circle())
                        }
                        .buttonStyle(.plain)
                        .accessibilityLabel(r.starred ? "Fjern stjerne" : "Giv stjerne")
                    }
                    .padding(12)
                    if !r.present {
                        Text("Ikke længere på udlejerens side")
                            .font(Fonts.caption(12)).foregroundStyle(.white)
                            .padding(.horizontal, 10).padding(.vertical, 6)
                            .background(Theme.night.opacity(0.85), in: Capsule())
                            .padding(12)
                            .frame(maxWidth: .infinity, maxHeight: .infinity, alignment: .bottomLeading)
                    }
                }
                .frame(height: 200)

                VStack(alignment: .leading, spacing: 10) {
                    HStack(alignment: .firstTextBaseline) {
                        Text(r.listing.address ?? r.listing.title ?? r.listing.id)
                            .font(Fonts.headline(18))
                            .foregroundStyle(Theme.ink)
                            .lineLimit(2)
                            .multilineTextAlignment(.leading)
                        Spacer(minLength: 8)
                        VStack(alignment: .trailing, spacing: 0) {
                            Text(Format.kr(r.totalRent ?? r.rent)).font(Fonts.headline(18)).foregroundStyle(Theme.ink)
                            Text(r.totalRent != nil ? "inkl. aconto" : "pr. md.").font(Fonts.caption(11)).foregroundStyle(Theme.muted)
                        }
                    }
                    Label {
                        Text([[r.listing.zip, r.listing.city].compactMap { $0 }.joined(separator: " "), r.listing.landlord]
                            .filter { !$0.isEmpty }.joined(separator: ", "))
                    } icon: { Image(systemName: "mappin") }
                        .font(Fonts.body(14))
                        .foregroundStyle(Theme.muted)
                    ScrollView(.horizontal) {
                        HStack(spacing: 6) {
                            if let m2 = r.listing.m2 { SpecChip(icon: "square.dashed", text: "\(Format.num(m2)) m²") }
                            if let rooms = r.listing.rooms { SpecChip(icon: "bed.double", text: "\(Format.num(rooms)) vær.") }
                            if let c = Format.commute(r, place: model.search.commute) {
                                SpecChip(icon: model.search.commute?.mode.icon ?? "figure.walk", text: c)
                            }
                            if let a = Format.available(r.availableFrom) { SpecChip(icon: "calendar", text: a) }
                        }
                    }
                    .scrollIndicators(.hidden)
                    .allowsHitTesting(false)
                    Text(Format.found(r.firstSeenAt)).font(Fonts.caption(12)).foregroundStyle(Theme.muted)
                }
                .padding(.horizontal, 6)
                .padding(.bottom, 4)
            }
            .padding(8)
            .background(Theme.card, in: RoundedRectangle(cornerRadius: 28, style: .continuous))
        }
        .buttonStyle(.plain)
        .contextMenu {
            Button(r.starred ? "Fjern stjerne" : "Giv stjerne", systemImage: "star") { model.toggleStar(r.key) }
            Button("Skjul", systemImage: "eye.slash") { withAnimation { model.hide(r.key) } }
            if r.boardStatus == nil { Button("Markér som søgt", systemImage: "paperplane") { model.setBoard(r.key, .applied) } }
            Button("Spørg AI om boligen", systemImage: "sparkles") { model.askAI("Fortæl mig om \(r.listing.address ?? "boligen")") }
        }
        .accessibilityElement(children: .combine)
        .accessibilityAction(named: r.starred ? "Fjern stjerne" : "Giv stjerne") { model.toggleStar(r.key) }
        .accessibilityAction(named: "Skjul") { model.hide(r.key) }
    }
}
