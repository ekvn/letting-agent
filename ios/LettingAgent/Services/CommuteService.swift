import CoreLocation
import Foundation
import LettingCore
import MapKit

/// Commute times from the phone's route service (spec D4, D-21). The route service sees the listing's
/// address and the user's place; nothing else leaves the phone.
nonisolated enum CommuteService {
    struct Place: Sendable {
        let name: String
        let coordinate: CLLocationCoordinate2D
    }

    /// Finds a place from what the user typed ("Rådhuspladsen 1, København").
    static func find(_ text: String) async -> Place? {
        guard let request = MKGeocodingRequest(addressString: text) else { return nil }
        guard let item = try? await request.mapItems.first else { return nil }
        let name = item.name ?? item.address?.shortAddress ?? text
        return Place(name: name, coordinate: item.location.coordinate)
    }

    static func transport(_ mode: TransportMode) -> MKDirectionsTransportType {
        switch mode {
        case .transit: .transit
        case .cycling: .cycling
        case .walking: .walking
        case .driving: .automobile
        }
    }

    /// Minutes between two points with the chosen transport form, or nil when the route service has none.
    static func minutes(from: CLLocationCoordinate2D, to: CLLocationCoordinate2D, mode: TransportMode) async -> Int? {
        let request = MKDirections.Request()
        request.source = MKMapItem(location: CLLocation(latitude: from.latitude, longitude: from.longitude), address: nil)
        request.destination = MKMapItem(location: CLLocation(latitude: to.latitude, longitude: to.longitude), address: nil)
        request.transportType = transport(mode)
        request.departureDate = nextWeekdayMorning()
        guard let eta = try? await MKDirections(request: request).calculateETA() else { return nil }
        return Int((eta.expectedTravelTime / 60).rounded())
    }

    /// Whether the chosen transport form gives travel times here (spec Edge Cases): tried from the place to
    /// Copenhagen Central Station, or to the place's neighbourhood when it is the station.
    static func modeWorks(_ mode: TransportMode, at place: CLLocationCoordinate2D) async -> Bool {
        let station = CLLocationCoordinate2D(latitude: 55.6727, longitude: 12.5646)
        let far = CLLocation(latitude: place.latitude, longitude: place.longitude).distance(from: CLLocation(latitude: station.latitude, longitude: station.longitude)) > 1500
        let other = far ? station : CLLocationCoordinate2D(latitude: 55.6867, longitude: 12.5701)
        return await minutes(from: other, to: place, mode: mode) != nil
    }

    /// The commute for one listing: from its address, else from its postcode, marked approximate.
    static func commute(_ listing: Listing, _ place: Commute) async -> CommuteResult? {
        let to = CLLocationCoordinate2D(latitude: place.latitude, longitude: place.longitude)
        if let address = listing.address, address.range(of: "\\d", options: .regularExpression) != nil,
           let zip = listing.zip ?? Areas.area(for: listing.zip).map({ String($0.low) }) {
            let query = "\(address), \(zip) \(listing.city ?? ""), Danmark"
            if let from = await find(query)?.coordinate, Areas.area(for: zip)?.contains(from) ?? true {
                return CommuteResult(minutes: await minutes(from: from, to: to, mode: place.mode), approximate: false)
            }
        }
        guard let centre = Areas.area(for: listing.zip)?.center else { return CommuteResult(minutes: nil, approximate: true) }
        return CommuteResult(minutes: await minutes(from: centre, to: to, mode: place.mode), approximate: true)
    }

    static func nextWeekdayMorning() -> Date {
        var cal = Calendar(identifier: .gregorian)
        cal.timeZone = TimeZone(identifier: "Europe/Copenhagen") ?? .current
        var day = cal.startOfDay(for: Date())
        repeat { day = cal.date(byAdding: .day, value: 1, to: day)! } while cal.isDateInWeekend(day)
        return cal.date(bySettingHour: 8, minute: 0, second: 0, of: day) ?? Date()
    }
}
