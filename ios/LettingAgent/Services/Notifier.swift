import Foundation
import LettingCore
import UserNotifications

/// The phone's own local notifications. One per listing, identified `listing:<key>`; one planned summary
/// `quiet-summary:<end date>` after quiet hours (D-6, D-12).
final class Notifier: NSObject, UNUserNotificationCenterDelegate {
    static let shared = Notifier()
    private let center = UNUserNotificationCenter.current()
    /// Set by the app: open the listing a notification was tapped for.
    var onOpenListing: ((String) -> Void)?

    func start() { center.delegate = self }

    func status() async -> UNNotificationSettings { await center.notificationSettings() }

    /// Shows the phone's own question. Only called after the app's explanation and a tap on "Tillad" (spec Primary Flow 2).
    func requestPermission() async -> Bool {
        (try? await center.requestAuthorization(options: [.alert, .sound, .badge])) ?? false
    }

    /// Identifiers the phone shows as delivered or waiting.
    func knownIdentifiers() async -> Set<String> {
        let delivered = await center.deliveredNotifications().map(\.request.identifier)
        let pending = await center.pendingNotificationRequests().map(\.identifier)
        return Set(delivered + pending)
    }

    /// Adds one listing's notification; true once the phone has accepted it.
    func post(_ r: ListingRecord, score: Score?) async -> Bool {
        let text = NotificationText.newListing(r, score: score, timeZone: .current)
        let content = UNMutableNotificationContent()
        content.title = text.title
        content.body = text.body
        content.sound = .default
        content.threadIdentifier = "new-listings"
        content.userInfo = ["key": r.key]
        let request = UNNotificationRequest(identifier: NotificationText.identifier(for: r.key), content: content, trigger: nil)
        do {
            try await center.add(request)
            return true
        } catch {
            AppLog.write("Besked ikke modtaget af telefonen: \(error.localizedDescription)")
            return false
        }
    }

    /// Plans (or replaces) the one summary for the held listings at the end of quiet hours.
    func planSummary(_ held: [ListingRecord], at end: Date, wishesHash: String) async -> Bool {
        await removeSummaries()
        guard let text = NotificationText.quietSummary(held, wishesHash: wishesHash, timeZone: .current) else { return false }
        let content = UNMutableNotificationContent()
        content.title = text.title
        content.body = text.body
        content.sound = .default
        content.threadIdentifier = "new-listings"
        let parts = Calendar.current.dateComponents([.year, .month, .day, .hour, .minute], from: end)
        let request = UNNotificationRequest(identifier: NotificationText.summaryIdentifier(end, timeZone: .current), content: content,
                                            trigger: UNCalendarNotificationTrigger(dateMatching: parts, repeats: false))
        do {
            try await center.add(request)
            return true
        } catch {
            return false
        }
    }

    func removeSummaries() async {
        let ids = await center.pendingNotificationRequests().map(\.identifier).filter { $0.hasPrefix("quiet-summary:") }
        center.removePendingNotificationRequests(withIdentifiers: ids)
    }

    func removeAll() {
        center.removeAllPendingNotificationRequests()
        center.removeAllDeliveredNotifications()
    }

    // MARK: Delegate

    nonisolated func userNotificationCenter(_ center: UNUserNotificationCenter, willPresent notification: UNNotification) async -> UNNotificationPresentationOptions {
        [.banner, .list, .sound]
    }

    nonisolated func userNotificationCenter(_ center: UNUserNotificationCenter, didReceive response: UNNotificationResponse) async {
        guard let key = response.notification.request.content.userInfo["key"] as? String else { return }
        await MainActor.run { self.onOpenListing?(key) }
    }
}
