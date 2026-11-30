import LettingCore
import MapKit
import SwiftUI

/// Choose where to live on the map: tap municipalities, tap postcodes, or draw an area with a finger.
/// Whatever is chosen becomes postcodes (the filter), and the shapes are kept for the map.
struct AreaMapPicker: View {
    enum Mode: String, CaseIterable { case municipalities = "Kommuner", postcodes = "Postnumre", draw = "Tegn" }

    @Environment(\.dismiss) private var dismiss
    @Binding var search: Search
    @State private var mode: Mode = .municipalities
    @State private var camera: MapCameraPosition = .automatic
    @State private var region: MKCoordinateRegion?
    @State private var stroke: [CGPoint] = []
    @State private var query = ""
    /// Earlier states, for "Fortryd".
    @State private var history: [Search] = []

    var body: some View {
        MapReader { proxy in
            ZStack {
                Map(position: $camera, interactionModes: mode == .draw ? [] : .all) {
                    if mode == .municipalities {
                        ForEach(Areas.municipalities.filter(visible)) { m in
                            let on = (search.municipalities ?? []).contains(m.name)
                            ForEach(Array(m.polygons.enumerated()), id: \.offset) { _, ring in
                                MapPolygon(coordinates: ring)
                                    .foregroundStyle(on ? Theme.accent.opacity(0.32) : Color.white.opacity(0.01))
                                    .stroke(on ? Theme.accent : Theme.night.opacity(0.45), lineWidth: on ? 2.5 : 1)
                            }
                        }
                    }
                    if mode == .postcodes {
                        ForEach(Areas.all.filter { visible($0.center) }) { a in
                            let on = Areas.isChosen(a, search.zipCodes)
                            ForEach(Array(a.polygons.enumerated()), id: \.offset) { _, ring in
                                MapPolygon(coordinates: ring)
                                    .foregroundStyle(on ? Theme.accent.opacity(0.28) : Color.white.opacity(0.01))
                                    .stroke(on ? Theme.accent : Theme.night.opacity(0.3), lineWidth: on ? 1.6 : 0.6)
                            }
                        }
                    } else {
                        searchBoundaries(search)
                    }
                }
                .mapStyle(.standard(pointsOfInterest: .excludingAll))
                .onMapCameraChange(frequency: .onEnd) { ctx in region = ctx.region }
                .simultaneousGesture(SpatialTapGesture(coordinateSpace: .local).onEnded { value in
                    guard mode != .draw, let c = proxy.convert(value.location, from: .local) else { return }
                    withAnimation(.snappy) { tap(c) }
                })

                if mode == .draw { drawLayer(proxy) }
            }
        }
        .ignoresSafeArea()
        .safeAreaInset(edge: .top) { topBar }
        .safeAreaInset(edge: .bottom) { bottomPanel }
        .onAppear { camera = searchCamera(search) }
    }

    // MARK: Map helpers

    private func visible(_ m: Municipality) -> Bool { visible(m.center, margin: 0.4) }

    private func visible(_ c: CLLocationCoordinate2D, margin: Double = 0.05) -> Bool {
        guard let r = region else { return true }
        return abs(c.latitude - r.center.latitude) < r.span.latitudeDelta / 2 + margin
            && abs(c.longitude - r.center.longitude) < r.span.longitudeDelta / 2 + margin
    }

    private func tap(_ c: CLLocationCoordinate2D) {
        let before = search
        defer { if search != before { history.append(before) } }
        switch mode {
        case .municipalities:
            guard let m = Areas.municipalities.first(where: { $0.contains(c) }) else { return }
            var names = search.municipalities ?? []
            let codes = m.postcodes.map(\.range)
            if names.contains(m.name) {
                names.removeAll { $0 == m.name }
                search.zipCodes.removeAll { codes.contains($0) }
            } else {
                names.append(m.name)
                search.zipCodes = Array(Set(search.zipCodes + codes)).sorted()
            }
            search.municipalities = names
        case .postcodes:
            guard let a = Areas.all.first(where: { $0.contains(c) }) else { return }
            if Areas.isChosen(a, search.zipCodes) {
                search.zipCodes.removeAll { $0 == a.range || $0 == String(a.low) }
            } else {
                search.zipCodes.append(a.range)
            }
        case .draw:
            break
        }
    }

    private func drawLayer(_ proxy: MapProxy) -> some View {
        ZStack {
            Color.white.opacity(0.001)
            Path { p in
                guard let first = stroke.first else { return }
                p.move(to: first)
                for pt in stroke.dropFirst() { p.addLine(to: pt) }
            }
            .stroke(Theme.accent, style: StrokeStyle(lineWidth: 4, lineCap: .round, lineJoin: .round))
        }
        .gesture(DragGesture(minimumDistance: 0)
            .onChanged { g in stroke.append(g.location) }
            .onEnded { _ in finishDrawing(proxy) })
        .accessibilityLabel("Tegn et område med en finger")
    }

    private func finishDrawing(_ proxy: MapProxy) {
        let coords = stroke.compactMap { proxy.convert($0, from: .local) }.map { GeoPoint(lat: $0.latitude, lon: $0.longitude) }
        stroke = []
        guard coords.count >= 8 else { return }
        let shape = Geo.simplify(coords)
        history.append(search)
        withAnimation(.snappy) {
            search.drawnAreas = (search.drawnAreas ?? []) + [shape]
            let inside = Areas.all.filter { Geo.contains(shape, GeoPoint(lat: $0.center.latitude, lon: $0.center.longitude)) }.map(\.range)
            search.zipCodes = Array(Set(search.zipCodes + inside)).sorted()
        }
    }

    // MARK: Chrome

    private var topBar: some View {
        VStack(spacing: 12) {
            HStack {
                CircleButton(icon: "xmark", label: "Luk") { dismiss() }
                Spacer()
                HStack(spacing: 4) {
                    ForEach(Mode.allCases, id: \.self) { m in
                        Button { withAnimation(.snappy) { mode = m } } label: {
                            Label(m.rawValue, systemImage: m == .municipalities ? "map" : m == .postcodes ? "square.grid.3x3" : "scribble")
                                .labelStyle(CompactLabel())
                                .font(Fonts.medium(14))
                                .lineLimit(1)
                                .fixedSize()
                                .foregroundStyle(mode == m ? .white : Theme.ink)
                                .padding(.horizontal, 12).frame(height: 40)
                                .background(mode == m ? Theme.night : .clear, in: Capsule())
                        }
                        .buttonStyle(.plain)
                        .accessibilityAddTraits(mode == m ? .isSelected : [])
                    }
                }
                .padding(3)
                .background(.regularMaterial, in: Capsule())
                Spacer()
            }
            HStack(spacing: 8) {
                Text(hint).font(Fonts.caption(13)).foregroundStyle(Theme.ink)
                    .padding(.horizontal, 12).padding(.vertical, 7).background(.regularMaterial, in: Capsule())
                if let last = history.last {
                    Button {
                        withAnimation(.snappy) { search = last; history.removeLast() }
                    } label: {
                        Label("Fortryd", systemImage: "arrow.uturn.backward")
                            .labelStyle(CompactLabel())
                            .font(Fonts.headline(13)).foregroundStyle(.white)
                            .padding(.horizontal, 12).padding(.vertical, 7).background(Theme.night, in: Capsule())
                    }
                    .buttonStyle(.plain)
                }
            }
        }
        .padding(.horizontal, 16)
    }

    private var hint: String {
        switch mode {
        case .municipalities: "Tryk på en kommune for at vælge den"
        case .postcodes: "Tryk på et postnummer – zoom ind for at se flere"
        case .draw: "Tegn en ring om området med en finger"
        }
    }

    private var bottomPanel: some View {
        let chosen = Areas.all.filter { Areas.isChosen($0, search.zipCodes) }
        let municipalities = search.municipalities ?? []
        let drawn = search.drawnAreas?.count ?? 0
        return VStack(alignment: .leading, spacing: 12) {
            HStack {
                VStack(alignment: .leading, spacing: 2) {
                    Text(chosen.isEmpty ? "Hele Danmark" : "\(chosen.count) postnumre valgt").font(Fonts.headline(17))
                    Text(summary(municipalities, drawn)).font(Fonts.body(13)).foregroundStyle(Theme.muted).lineLimit(2)
                }
                Spacer()
                if !chosen.isEmpty || drawn > 0 {
                    Button("Ryd") {
                        history.append(search)
                        withAnimation { search.zipCodes = []; search.municipalities = nil; search.drawnAreas = nil }
                    }
                    .buttonStyle(SoftButtonStyle())
                }
            }
            if drawn > 0 {
                ScrollView(.horizontal) {
                    HStack(spacing: 8) {
                        ForEach(0..<drawn, id: \.self) { i in
                            Button {
                                history.append(search)
                                withAnimation { search.drawnAreas?.remove(at: i); if search.drawnAreas?.isEmpty == true { search.drawnAreas = nil } }
                            } label: {
                                Label("Tegning \(i + 1)", systemImage: "xmark")
                                    .labelStyle(CompactLabel())
                                    .font(Fonts.medium(13)).foregroundStyle(Theme.ink)
                                    .padding(.horizontal, 12).padding(.vertical, 8)
                                    .background(Theme.well, in: Capsule())
                            }
                            .buttonStyle(.plain)
                            .accessibilityLabel("Fjern tegning \(i + 1)")
                        }
                    }
                }
                .scrollIndicators(.hidden)
            }
            HStack(spacing: 8) {
                Image(systemName: "magnifyingglass").foregroundStyle(Theme.muted)
                TextField("Tilføj efter navn, fx Valby eller 2300", text: $query).font(Fonts.body(15)).autocorrectionDisabled()
            }
            .padding(.horizontal, 14).frame(height: 46)
            .background(Theme.well, in: Capsule())
            if !query.isEmpty {
                let hits = Array((Areas.all.filter { $0.name.localizedCaseInsensitiveContains(query) || $0.range.hasPrefix(query) }.prefix(4)))
                ForEach(hits) { a in
                    Button {
                        history.append(search)
                        if !Areas.isChosen(a, search.zipCodes) { search.zipCodes.append(a.range) }
                        query = ""
                        camera = searchCamera(search)
                    } label: {
                        HStack { Text(a.label).font(Fonts.medium(15)); Spacer(); Image(systemName: "plus.circle.fill").foregroundStyle(Theme.accent) }
                    }
                    .buttonStyle(.plain)
                }
            }
            Button("Færdig") { dismiss() }.buttonStyle(PillButtonStyle())
        }
        .padding(18)
        .background(Theme.card, in: RoundedRectangle(cornerRadius: 28, style: .continuous))
        .padding(.horizontal, 12)
    }

    private func summary(_ m: [String], _ drawn: Int) -> String {
        var parts: [String] = []
        if !m.isEmpty { parts.append(m.count <= 3 ? m.joined(separator: ", ") : "\(m.count) kommuner") }
        if drawn > 0 { parts.append(drawn == 1 ? "1 tegnet område" : "\(drawn) tegnede områder") }
        return parts.isEmpty ? "Vælg kommuner, postnumre eller tegn" : parts.joined(separator: " og ")
    }
}

struct CompactLabel: LabelStyle {
    func makeBody(configuration: Configuration) -> some View {
        HStack(spacing: 5) { configuration.icon.font(.system(size: 13, weight: .semibold)); configuration.title }
    }
}

/// A small, still map of the search's boundaries, for the search screen and onboarding.
struct AreaPreview: View {
    let search: Search
    var height: CGFloat = 170

    var body: some View {
        Map(initialPosition: searchCamera(search), interactionModes: []) {
            searchBoundaries(search)
        }
        .mapStyle(.standard(pointsOfInterest: .excludingAll))
        .id(search.zipCodes.hashValue ^ (search.drawnAreas?.count ?? 0))
        .frame(height: height)
        .clipShape(RoundedRectangle(cornerRadius: 18, style: .continuous))
        .allowsHitTesting(false)
        .accessibilityHidden(true)
    }
}
