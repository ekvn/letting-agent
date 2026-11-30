# Implementation Iteration History: Letting Agent som iOS-app til lejeboliger

Team (medium; round cap 2): `han-core:junior-developer` (generalist, always included), `han-core:software-architect` (new codebase structure, catalogue contract, porting parsers), `han-core:on-call-engineer` (short background windows, timeouts, idempotent notifications), `han-core:plan-synthesizer` (final synthesis). Discovery notes: [.discovery-notes.md](.discovery-notes.md).

## R1

- **Specialists engaged:** junior-developer (JD-001–JD-015), software-architect (A1–A5), on-call-engineer (OCE-001–OCE-010, Y1–Y3)
- **New input provided:** feature specification, decision log, team findings, scope boundary, discovery notes
- **Claim ledger (merged):**
  - Order of work: test app as start of the engine, then catalogue, release 1, release readiness — JD proposed order; agreed by A3 and OCE. → D-1
  - Catalogue contract un-pinned — JD-001, A2 (merged); pinned by A2's grammar; location outside `config/catalog/` (JD-001, A1, measured via `gen-sources.mjs`). → D-2, D-3
  - D18 formula ambiguous — JD-002, OCE OQ2 (merged) → escalated. → D-15
  - Device and developer account unknown — JD-003, JD-004 (merged) → escalated. Unverified: provisioning expiry (disposition: not reachable with granted tools). → D-16, Assumption A4, OI-2
  - Notification ordering — OCE-001 vs A3 (conflict: A3 persist-then-post can lose a notification; OCE outbox + reconcile chosen; evidence commit 3af3f1d). → D-6
  - Timeouts and window budget — OCE-002, JD-008 (merged). Unverified: window length (disposition: not reachable with granted tools; spec OI-1 measures). → D-7, Assumption A1
  - Detail timeout must not be final — OCE-003; pre-filter before detail — A3 (merged). → D-9
  - Minimum interval, oldest-first, single flight — OCE-004, JD-008, A3 (merged). → D-8
  - Burst guard re-scaled — OCE-005, A OQ2 (merged). → D-10
  - Retry-After/blocking/empty page — OCE-006, OCE-007, A OQ1 (merged). → D-11
  - Quiet-hours summary — OCE-008. → D-12
  - AI off the notification path — OCE-009, A3 (merged). → D-13
  - Schedule next background task first — OCE-010. → D-14
  - Parsing semantics — A4, JD-009 (merged). Unverified: SwiftSoup speed on 1,37 MB page (disposition: not reachable with granted tools; spec OI-1 measures). → D-5, Assumption A3
  - Fixtures as tests — A5, JD-009 (merged). → D-18
  - Heimstaden from a phone untested — JD-006 (disposition: verification not attempted; logged in spec OI-1). Page size measured 1,371,694 bytes by software-architect. → Risk R2
  - User-Agent — JD-007. → D-17
  - OI-3 vs release 1 — JD-005: resolved by evidence (spec OI-3 says implementation not blocked; plan adds terms reading to release readiness). → D-19
  - Release 1 scope — JD-010: resolved by evidence (spec D8, D17 define it).
  - Release prerequisites — JD-011. → D-19
  - Which landlords the cloud polls — JD-012: resolved by evidence (operator's live sources include all five catalogue landlords per this project's conversation history). Disposition: verified from conversation record, not from the repo.
  - Detail count 5 of 5 — JD-013 (measured). → D-9
  - CLAUDE.md unreadable by reviewer — JD-014: file is git-ignored but present locally; rules quoted in discovery notes. (Synthesis note: at synthesis time no `CLAUDE.md` exists at the repository root; decisions citing project rules rest on the discovery-notes quotation.)
  - Remote catalogue in test — JD-015: test uses bundled catalogue (YAGNI); remote in unit 3. → D-1
  - Catalogue cache lifetime — OCE OQ1, A2 unverified (disposition: not reachable with granted tools) → plan Open Item OI-1; settled in synthesis (see Resolution source). → Assumption A2
  - YAGNI Y1–Y3 (on-call-engineer) and A-side deferrals (software-architect) → plan Deferred (YAGNI).
- **Open Questions raised:** D18 formula (→ D-15); test device and account (→ D-16, OI-2); catalogue cache lifetime (→ plan OI-1, closed in synthesis).
- **Spec-maturity tags:** none spec-level; no T# notes exist. Gate did not trip.
- **Contract pinning:** Y — catalogue JSON (grammar + Capital Bolig worked example, D-3), listing record (field layout, D-6), notification identifiers `listing:<key>` and `quiet-summary:<slutdato>` (D-6, D-12), User-Agent string (D-17), test-log fields (D-15).
- **Resolution source:** D18 formula — user input; device/account — user input; catalogue cache lifetime — synthesis (Step 8 evidence): a public file on the same raw-file host answers `cache-control: max-age=300` (5 min, under the 15-min minimum between checks), measured 2026-11-30 on a different file because the catalogue is not published yet, so unit 3 re-checks the published file; all others — evidence.
- **Decisions produced:** D-1, D-2, D-3, D-4, D-5, D-6, D-7, D-8, D-9, D-10, D-11, D-12, D-13, D-14, D-15, D-16, D-17, D-18, D-19, D-20, D-21
- **Changed in plan:** Outcome, User Stories, Constraints and Boundaries, Implementation Approach, Work Units and Sequencing, Definition of Done, Testing Strategy, On-Call Resilience Posture, Risks and Assumptions, Deferred (YAGNI), Open Items, Specialist Handoffs for Implementation, Sources and Plan Records, Recommendation
- **Next-step recommendation:** go to synthesis (both escalations answered; remaining items resolved by evidence; round cap not reached).

## Synthesis corrections (Step 8)

Applied by the plan-synthesizer; no new round was run.

- Decision log split into Trivial (D-16, D-19, D-20, D-21) and Full decisions; full entries gained Question, Specialist owner, Revisit criterion, Dissent and Dependent decisions. D-6 records software-architect's A3 proposal as dissent under disagree-and-commit.
- Plan inline links added for D-5, D-16 and D-20, which the log listed as referenced but the plan never cited; D-1 and D-15 links moved from the heading-less opening paragraph into Work Units and Sequencing and Definition of Done.
- Implementation Approach: the listing-record rule now says `pending` and `held` can become `posted`, matching On-Call Resilience Posture; `ios/.gitignore` and `ios/Core/Tests/Fixtures/` added to the layout so it matches Testing Strategy and D-2.
- Work Units: unit 4 now depends on unit 2 (the test gate), matching the Recommendation; justification cells prefixed "Specifikationens" so spec D/OI numbers are not read as plan D-N/OI-N.
- YAGNI sweep: `notifiedAt` (a leftover of the rejected A3 ordering) and `aiScoredAt` removed from the record layout and deferred — no reader exists.
- Scope sweep against [scope-boundary.md](scope-boundary.md): nothing cut. Every unit traces to the operator's request (reuse features, rental only, Apple AI, commute, landlord data) or to the specification it descends from; the new workflow file and `ios/` folder leave the current solution untouched. No `Cut for Scope` section.
- Participation gap: the remote catalogue decides what every installed phone fetches, and no security specialist was in the round; recorded as Risk R5 with a handoff to `han-core:adversarial-security-analyst` before unit 3. Cost of the new workflow recorded as Assumption A6.
- Plan OI-1 (catalogue cache lifetime) closed; Assumption A2 marked Verified with the caveat above.
- Checks run after writing: cross-reference check passed (exit 0), contract-pinning check passed (exit 0), design-image completeness passed (0 rows; no visual material). All 21 plan links to the decision log resolve to heading anchors.

## Unaudited evidence classes

- The local `CLAUDE.md` project rules (tests against fixtures, no personal data in the repo, polite fetching), supporting D-2, D-4, D-17 and D-18. Specialists received only the quotation in the discovery notes, because the file is git-ignored and was not present at the repository root at synthesis time.
- The raw-file host's cache header, supporting Assumption A2 and the closing of plan OI-1. No specialist received it, because it was measured during synthesis on a different public file.

## Escalation register

| # | Question | Answer | Where it landed |
| --- | --- | --- | --- |
| 1 | Hvordan skal testappen ind på din iPhone? | "Start med A, men måske ændre jeg det til B. Men den skal jo bygges på samme måde." | D-16; Risks and Assumptions A4, A5; Open Items OI-2 |
| 2 | Hvordan afgør testen præcist, om appen skal bygges? | "A" | D-15 |

## Coverage notes

- No visual material was supplied.
- No specialist could measure iPhone background windows, SwiftSoup speed on device, or Heimstaden's behaviour toward phones; all are routed into the spec OI-1 test and none is presented as blocking. The raw GitHub cache lifetime was measured in synthesis (see R1 Resolution source).
