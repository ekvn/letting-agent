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
                .fontDesign(.rounded)
                .task {
                    Notifier.shared.onOpenListing = { key in model.openListing = key }
                    Notifier.shared.start()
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

/// Five places: Boliger, Indsigt, the AI orb, Ansøgninger and Søgning, in a floating bar.
struct MainTabs: View {
    @Environment(AppModel.self) private var model
    @Environment(\.accessibilityReduceMotion) private var reduceMotion

    var body: some View {
        @Bindable var model = model
        ZStack(alignment: .bottom) {
            Group {
                switch model.tab {
                case .home: HomeScreen()
                case .insights: InsightsScreen()
                case .ai: AssistantScreen()
                case .applications: ApplicationsScreen()
                case .search: SearchScreen()
                }
            }
            .frame(maxWidth: .infinity, maxHeight: .infinity)
            .transition(.opacity)

            if model.tab != .ai {
                FloatingTabBar(selection: $model.tab, badge: [.applications: upcomingViewings])
                    .padding(.bottom, 2)
                    .transition(.move(edge: .bottom).combined(with: .opacity))
            }
        }
        .animation(reduceMotion ? nil : .snappy(duration: 0.25), value: model.tab)
        .screenBackground()
        .sheet(item: Binding(get: { model.openListing.map(SheetKey.init) }, set: { model.openListing = $0?.id })) { key in
            ListingDetail(key: key.id)
        }
    }

    private var upcomingViewings: Int {
        model.board.filter { ($0.viewingAt ?? .distantPast) > Date() }.count
    }
}

struct SheetKey: Identifiable { let id: String }

extension View {
    /// Room for the floating tab bar under scrolling content.
    func tabBarSpace() -> some View {
        safeAreaInset(edge: .bottom) { Color.clear.frame(height: 84) }
    }
}
