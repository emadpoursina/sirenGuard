# Specification Quality Checklist: Android Pause Friction Scaling and Relapse Breathing Window

**Purpose**: Validate specification completeness and quality before proceeding to planning
**Created**: 2026-12-20
**Feature**: [spec.md](../spec.md)

## Content Quality

- [x] No implementation details (languages, frameworks, APIs)
- [x] Focused on user value and business needs
- [x] Written for non-technical stakeholders
- [x] All mandatory sections completed

## Requirement Completeness

- [x] No [NEEDS CLARIFICATION] markers remain
- [x] Requirements are testable and unambiguous
- [x] Success criteria are measurable
- [x] Success criteria are technology-agnostic (no implementation details)
- [x] All acceptance scenarios are defined
- [x] Edge cases are identified
- [x] Scope is clearly bounded
- [x] Dependencies and assumptions identified

## Feature Readiness

- [x] All functional requirements have clear acceptance criteria
- [x] User scenarios cover primary flows
- [x] Feature meets measurable outcomes defined in Success Criteria
- [x] No implementation details leak into specification

## Notes

- Validation iteration 1 (2026-12-20): Pass. 5 user stories, 41 acceptance scenarios, 11 edge cases, 18 functional requirements, 7 success criteria. Every functional requirement maps to at least one acceptance scenario (FR-015 additionally maps to the pause-interaction edge case and US5 AC2; FR-014 maps to US3 AC1's "silently waits" and the silent-window clarification), and every "done when" item in the task card maps to a success criterion (pause scaling → SC-001, non-pause gates → SC-002, setting/sync → SC-003/SC-004/SC-006, relapse grace → SC-005, existing tests → SC-007).
- Two implementation-detail mentions are deliberate and outside the requirements: the verbatim task card quoted in the Input section (the operator's own words), and the "Findings from checking the current product" block inside Assumptions, which names source and test files as planning guidance. This follows the precedent of `specs/002-trigger-pause-modes` and `specs/003-harden-reminder-overlay`, which passed the same item with the same structure.
- No `[NEEDS CLARIFICATION]` markers. The worker was instructed not to ask questions (`skip`), so every silent point is recorded as a clarification answer (recommended option) or an assumption in `spec.md` for `/speckit.plan`.
- SKIP choices most worth confirming with the operator before or during planning:
  1. Setting placement: Settings → Reminder on the Mac, as a whole-seconds field (default 5, range 1–30) saved immediately like the caption; entries outside the range are refused.
  2. A silent window: nothing at all shows on the phone while the breathing window runs; the overlay appears only at expiry if the app/page is still active. A visible countdown would be a follow-up.
  3. Snapshot compatibility: a missing field reads as the default 5 seconds; out-of-range or fractional synced values clamp to the nearest whole bound within 1–30; syncs never fail because of the field.
  4. Window anchoring: the window runs from the first relapse observation; continued presence neither restarts nor extends it; leaving cancels it and a return starts a fresh one.
  5. Pause interaction: a running window inherits the existing pending-fire rules — Pauseable discards it, Not-pausable lets it expire — so no new pause semantics are invented.
- Delivery context kept in Assumptions, out of the requirements: the desktop already implements the pause-scaling reference rule (one wait-second per pause-minute, capped at 30, other gates 30), so the phone mirrors an existing rule rather than inventing one; the breathing window slots between the relapse decision and the overlay fire, reusing the same leave events that cancel pending fires today; the Mac's own reminder/re-entry behavior is untouched.
- Ready for `/speckit.plan` (or `/speckit.clarify`, should the operator want to revisit the SKIP choices).
