import BackgroundTasks
import LettingCore
import SwiftUI

@main
struct LettingAgentApp: App {
    @State private var model = AppModel()
    @Environment(\.scenePhase) private var phase

    var body: some Scene {
        WindowGroup {
            RootView()
                .environment(model)
                .tint(Theme.accent)
                .task {
                    Notifier.shared.onOpenListing = { key in model.openListing = key }
                    Notifier.shared.start()
                }
                .onOpenURL { url in
                    // lettingagent://add-site?url=https://udlejer.dk/ledige-boliger
                    guard url.host() == "add-site" else { return }
                    let page = URLComponents(url: url, resolvingAgainstBaseURL: false)?.queryItems?.first { $0.name == "url" }?.value
                    model.addSiteAddress = page ?? ""
                }
        }
        .onChange(of: phase) { _, new in
            if new == .active {
                // Always check when the app is opened or brought forward (spec D5).
                Task {
                    await model.refreshPhoneState()
                    await model.check(.open)
                }
            }
            if new == .background { model.scheduleBackground() }
        }
        .backgroundTask(.appRefresh(AppModel.refreshIdentifier)) {
            await model.handleBackgroundRefresh()
        }
    }
}

struct RootView: View {
    @Environment(AppModel.self) private var model

    var body: some View {
        if model.snap.onboarded {
            MainTabs()
        } else {
            OnboardingView()
        }
    }
}

/// Apple's own Liquid Glass tab bar (iOS 26 TabView): four tabs, and "Spørg AI" as the search-role tab,
/// which the system draws as its own round glass button. The bar shrinks while scrolling down, and a small
/// accessory above it shows when the landlords were last checked.
struct MainTabs: View {
    @Environment(AppModel.self) private var model

    var body: some View {
        @Bindable var model = model
        TabView(selection: $model.tab) {
            Tab("Boliger", systemImage: "house", value: AppTab.home) { HomeScreen() }
            Tab("Indsigt", systemImage: "chart.bar", value: AppTab.insights) { InsightsScreen() }
            Tab("Ansøgninger", systemImage: "tray.full", value: AppTab.applications) { ApplicationsScreen() }
                .badge(upcomingViewings)
            Tab("Søgning", systemImage: "slider.horizontal.3", value: AppTab.search) { SearchScreen() }
            Tab("Spørg AI", systemImage: "sparkles", value: AppTab.ai, role: .search) { AssistantScreen() }
        }
        .tint(Theme.accent)
        .tabBarMinimizeBehavior(.onScrollDown)
        .tabViewBottomAccessory { CheckAccessory() }
        .sheet(item: Binding(get: { model.openListing.map(SheetKey.init) }, set: { model.openListing = $0?.id })) { key in
            ListingDetail(key: key.id)
        }
        .sheet(item: Binding(get: { model.addSiteAddress.map(SheetKey.init) }, set: { model.addSiteAddress = $0?.id })) { key in
            AddSiteScreen(address: key.id)
        }
    }

    private var upcomingViewings: Int {
        model.board.filter { ($0.viewingAt ?? .distantPast) > Date() }.count
    }
}

/// The accessory above the tab bar: when the landlords were last checked, and "check now".
struct CheckAccessory: View {
    @Environment(AppModel.self) private var model
    @Environment(\.tabViewBottomAccessoryPlacement) private var placement

    var body: some View {
        let oldest = LettingCore.StatusLine.oldestCheck(model.snap, catalogue: model.catalogue)
        HStack(spacing: 10) {
            Orb(size: 24, working: model.checking)
            if placement != .inline {
                VStack(alignment: .leading, spacing: 0) {
                    Text(model.checking ? "Tjekker udlejerne…" : "Tjekket \(LettingCore.StatusLine.ago(oldest, now: Date()))")
                        .font(Fonts.medium(14))
                    if let r = model.lastResult, !model.checking { Text(r).font(Fonts.caption(12)).foregroundStyle(.secondary) }
                }
            } else {
                Text(model.checking ? "Tjekker…" : LettingCore.StatusLine.ago(oldest, now: Date())).font(Fonts.medium(13))
            }
            Spacer(minLength: 0)
            Button { Task { await model.check(.pull) } } label: { Image(systemName: "arrow.clockwise") }
                .disabled(model.checking)
                .accessibilityLabel("Tjek nu")
        }
        .padding(.horizontal, 16)
        .accessibilityElement(children: .combine)
    }
}

struct SheetKey: Identifiable { let id: String }

extension View {
    /// The native tab bar keeps its own room in the safe area; kept so screens need no change.
    func tabBarSpace() -> some View { self }
}
