import LettingCore
import MapKit
import SwiftUI

/// The boundaries of the search on a map: chosen postcodes filled, municipalities outlined, drawn shapes dashed.
@MapContentBuilder
func searchBoundaries(_ search: Search) -> some MapContent {
    let chosen = Areas.all.filter { Areas.isChosen($0, search.zipCodes) }
    ForEach(chosen) { a in
        ForEach(Array(a.polygons.enumerated()), id: \.offset) { _, ring in
            MapPolygon(coordinates: ring)
                .foregroundStyle(Theme.accent.opacity(0.22))
                .stroke(Theme.accent.opacity(0.7), lineWidth: 1.2)
        }
    }
    let municipalities = Areas.municipalities.filter { (search.municipalities ?? []).contains($0.name) }
    ForEach(municipalities) { m in
        ForEach(Array(m.polygons.enumerated()), id: \.offset) { _, ring in
            MapPolyline(coordinates: ring + ring.prefix(1)).stroke(Theme.accent, lineWidth: 2.5)
        }
    }
    ForEach(Array((search.drawnAreas ?? []).enumerated()), id: \.offset) { _, shape in
        let coords = shape.map { CLLocationCoordinate2D(latitude: $0.lat, longitude: $0.lon) }
        MapPolygon(coordinates: coords)
            .foregroundStyle(Theme.night.opacity(0.06))
            .stroke(Theme.night, style: StrokeStyle(lineWidth: 3, lineCap: .round, dash: [9, 6]))
    }
}

/// A camera that shows the chosen areas, else Copenhagen.
func searchCamera(_ search: Search) -> MapCameraPosition {
    var points = Areas.all.filter { Areas.isChosen($0, search.zipCodes) }.map(\.center)
    points += (search.drawnAreas ?? []).flatMap { $0 }.map { CLLocationCoordinate2D(latitude: $0.lat, longitude: $0.lon) }
    guard !points.isEmpty else {
        return .region(MKCoordinateRegion(center: CLLocationCoordinate2D(latitude: 55.68, longitude: 12.56),
                                          span: MKCoordinateSpan(latitudeDelta: 0.2, longitudeDelta: 0.3)))
    }
    let lats = points.map(\.latitude), lons = points.map(\.longitude)
    let center = CLLocationCoordinate2D(latitude: (lats.min()! + lats.max()!) / 2, longitude: (lons.min()! + lons.max()!) / 2)
    let span = MKCoordinateSpan(latitudeDelta: max(0.06, (lats.max()! - lats.min()!) * 1.5),
                                longitudeDelta: max(0.08, (lons.max()! - lons.min()!) * 1.5))
    return .region(MKCoordinateRegion(center: center, span: span))
}

/// Listings and the search's boundaries on a full-screen map. Positions are approximate (postcode).
struct MapScreen: View {
    @Environment(AppModel.self) private var model
    @Environment(\.dismiss) private var dismiss
    let records: [ListingRecord]
    @State private var camera: MapCameraPosition = .automatic
    @State private var selected: String?

    var body: some View {
        ZStack(alignment: .top) {
            Map(position: $camera, selection: $selected) {
                searchBoundaries(model.search)
                ForEach(records) { r in
                    if let spot = Areas.approximateSpot(zip: r.listing.zip, key: r.key) {
                        Annotation(Format.krShort(r.totalRent ?? r.rent), coordinate: spot, anchor: .bottom) {
                            PricePin(record: r, selected: selected == r.key)
                        }
                        .tag(r.key)
                    }
                }
                if let c = model.search.commute {
                    Annotation(c.name, coordinate: CLLocationCoordinate2D(latitude: c.latitude, longitude: c.longitude)) {
                        Image(systemName: "briefcase.fill").font(.system(size: 13, weight: .bold)).foregroundStyle(.white)
                            .frame(width: 30, height: 30).background(Theme.night, in: Circle())
                    }
                }
            }
            .mapStyle(.standard(pointsOfInterest: .excludingAll))
            .mapControls { MapCompass() }
            .ignoresSafeArea()

            HStack {
                CircleButton(icon: "chevron.down", label: "Luk kortet") { dismiss() }
                Spacer()
                Text("\(records.count) boliger").font(Fonts.headline(15)).foregroundStyle(Theme.ink)
                    .padding(.horizontal, 14).frame(height: 44).background(.regularMaterial, in: Capsule())
            }
            .padding(.horizontal, 20)
        }
        .safeAreaInset(edge: .bottom) {
            VStack(spacing: 10) {
                if let key = selected, let r = model.record(key) {
                    Button { model.openListing = key; dismiss() } label: { MiniListing(record: r) }
                        .buttonStyle(.plain)
                }
                Text("Placeringer er omtrentlige (postnummer)").font(Fonts.caption(12)).foregroundStyle(Theme.muted)
                    .padding(.horizontal, 12).padding(.vertical, 6).background(.regularMaterial, in: Capsule())
            }
            .padding(.horizontal, 20)
        }
        .onAppear { camera = searchCamera(model.search) }
    }
}

struct PricePin: View {
    let record: ListingRecord
    let selected: Bool

    var body: some View {
        Text(Format.krShort(record.totalRent ?? record.rent))
            .font(Fonts.caption(12))
            .foregroundStyle(selected ? .white : Theme.ink)
            .padding(.horizontal, 9).padding(.vertical, 6)
            .background(selected ? Theme.night : Theme.card, in: Capsule())
            .overlay(Capsule().strokeBorder(record.starred ? Theme.accent : .clear, lineWidth: 2))
            .shadow(color: .black.opacity(0.15), radius: 4, y: 2)
            .scaleEffect(selected ? 1.12 : 1)
            .opacity(record.notifyState == .seeded ? 0.8 : 1)
    }
}

/// A compact listing row: photo, address, facts, match.
struct MiniListing: View {
    @Environment(AppModel.self) private var model
    let record: ListingRecord

    var body: some View {
        HStack(spacing: 12) {
            ListingPhoto(record: record, height: 72)
                .frame(width: 84, height: 72)
                .clipShape(RoundedRectangle(cornerRadius: 16, style: .continuous))
            VStack(alignment: .leading, spacing: 4) {
                Text(record.listing.address ?? record.listing.title ?? record.listing.id)
                    .font(Fonts.headline(15)).foregroundStyle(Theme.ink).lineLimit(1)
                Text([Format.kr(record.totalRent ?? record.rent), record.listing.m2.map { "\(Format.num($0)) m²" }, record.listing.zip]
                    .compactMap { $0 }.joined(separator: ", "))
                    .font(Fonts.body(13)).foregroundStyle(Theme.muted).lineLimit(1)
                if let s = model.score(record) { MatchBadge(score: s) }
            }
            Spacer(minLength: 0)
            Image(systemName: "chevron.right").foregroundStyle(Theme.muted)
        }
        .padding(10)
        .background(Theme.card, in: RoundedRectangle(cornerRadius: 22, style: .continuous))
        .accessibilityElement(children: .combine)
    }
}
