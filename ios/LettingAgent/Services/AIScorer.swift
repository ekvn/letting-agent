import Foundation
import FoundationModels
import LettingCore

/// The phone's own AI reads a listing and judges the soft wishes (spec D3). It runs after the notification,
/// never before (D-13); an unusable answer leaves the word score.
enum AIScorer {
    enum State: Equatable {
        case available
        case unavailable(String)
    }

    static var state: State {
        switch SystemLanguageModel.default.availability {
        case .available: return .available
        case .unavailable(let reason):
            switch reason {
            case .deviceNotEligible: return .unavailable("Telefonen har ikke indbygget AI, så boliger vurderes ud fra ord i annoncen.")
            case .appleIntelligenceNotEnabled: return .unavailable("Apple Intelligence er slået fra. Slå det til i Indstillinger for en bedre vurdering.")
            case .modelNotReady: return .unavailable("Telefonens AI bliver hentet. Indtil da vurderes boliger ud fra ord i annoncen.")
            @unknown default: return .unavailable("Telefonens AI kan ikke bruges lige nu, så boliger vurderes ud fra ord i annoncen.")
            }
        }
    }

    @Generable
    struct Answer {
        @Guide(description: "0 til 100: hvor godt boligen passer til ønskerne", .range(0...100))
        var score: Int
        @Guide(description: "Højst to sætninger på dansk")
        var reason: String
        @Guide(description: "Konkrete betænkeligheder, fx stueetage eller tidsbegrænset lejekontrakt", .maximumCount(5))
        var redFlags: [String]
        @Guide(description: "Ét svar per ønske i den rækkefølge, de er givet")
        var wishes: [WishAnswer]
    }

    @Generable
    struct WishAnswer {
        @Guide(description: "Ønsket som givet, uden vægt")
        var wish: String
        @Guide(description: "yes, no eller unknown", .anyOf(["yes", "no", "unknown"]))
        var met: String
        @Guide(description: "Højst otte ord")
        var note: String
    }

    /// A score for one listing, or nil (no AI, too slow or an unusable answer).
    static func score(_ r: ListingRecord, wishes: [Wish]) async -> Score? {
        guard state == .available, !wishes.isEmpty else { return nil }
        let session = LanguageModelSession(instructions: AIScore.instructions)
        let prompt = AIScore.prompt(listing: r.listing, facts: r.facts, wishes: wishes)
        do {
            let answer = try await session.respond(to: prompt, generating: Answer.self).content
            let core = AIAnswer(score: answer.score, reason: answer.reason, redFlags: answer.redFlags,
                                wishes: answer.wishes.map { WishResult(wish: $0.wish, met: WishMet(rawValue: $0.met) ?? .unknown, note: $0.note) })
            return AIScore.validate(core, wishes: wishes)
        } catch {
            AppLog.write("AI-vurdering mislykkedes: \(error.localizedDescription)")
            return nil
        }
    }
}
