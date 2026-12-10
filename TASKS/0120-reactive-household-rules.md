# 0120 Add reactive household rules and durable triggers

Status: done
Priority: medium
Subsystem: assistant
Depends on: 0118, 0119

## Context

User-confirmed scope, 2026-12-10: make the household harness reactive with
explicit locally evaluated rules, cancellable/deferred timers, and fresh
notification-only sessions. An LLM should not continuously interpret raw
events or invent rules. The deterministic host decides when a rule is due;
the session explains the current situation through the existing avatar.

This is a new bounded direction, not implementation of the historical
hands-free designs in 0087/0088. Do not reactivate their microphone windows,
wake-word dependencies, physical-button scope, or assumed admin credentials.
This is convenience support, not an emergency alarm or safety-critical
monitoring system.

## Acceptance Criteria

- Define validated local rule configuration and a source-neutral event/state
  adapter with conditions, freshness limits, delays, cancellation,
  postponement/recheck intervals, explicit weather predicates, quiet hours,
  and configured resident targets where relevant. No new rule-editor UI,
  arbitrary executable rule language, or LLM-created rules in this version.
- Reuse the authoritative household clock/timezone from 0119. Simulator
  mode uses simulated time for every deadline, daily boundary, calendar
  lead time, and test; do not mix wall-clock timers with simulated dates.
- Implement all four configurable synthetic acceptance scenarios:
  - Fridge open for one minute: if nobody is in the kitchen, notify; if
    somebody is present, postpone by the configured interval and recheck.
  - No outing today: at a configured check time, nudge the configured
    resident only with sufficient evidence of no outing and non-rainy
    weather. Missing events alone are not evidence of staying home.
  - Outside door open for five minutes: notify unless the configured
    nice-weather predicate holds and household local time is before 22:00.
    Reevaluate the exception at configured intervals while the door remains
    open; do not permanently discard an opening because it was once exempt.
  - Bingo/calendar departure: notify at event start minus configured travel
    and preparation durations. Calendar edits/cancellations invalidate or
    reschedule the trigger. Route planning and weather prediction are out
    of scope; use available facts and configured durations.
- Closing a door immediately invalidates its pending/queued trigger;
  reopening starts a fresh delay. Kitchen occupancy defers, rather than
  cancels, the fridge trigger. Unknown/stale guards defer with a visible
  diagnostic, never fabricated certainty. Rechecks use configured intervals,
  not busy loops. Quiet-hours/busy deferral is followed by fresh evaluation.
- Use stable household/rule/subject/occurrence identities for deduplication
  and source ordering. Duplicate, delayed, or out-of-order events cannot
  resurrect cancelled triggers or produce duplicate notifications. Handle
  source reconnect/reconciliation and simulator reset explicitly, without
  carrying obsolete deadlines into a different scenario/time generation.
- Persist enabled rules, deadlines, occurrence state, and delivery attempts.
  After a server restart, reconstruct pending work and recheck current
  conditions before delivering overdue reminders. Do not restore an
  interrupted LLM conversation or blindly replay historical events.
- When due and eligible, request a session through
  [0118](0118-session-coordination.md), supplying the full fresh
  [0119](0119-household-session-context.md) snapshot and structured trigger
  evidence: rule/occurrence IDs, relevant entity IDs, opening time/duration,
  guard observations, and deferral history.
- Proactive sessions wait for the existing avatar channel to be free and
  never interrupt a conversation, confirmation, or active speech. Deliver
  to the household channel, addressing the configured resident where
  known; no new room audio routing or speaker identification. Never open
  a listening window automatically.
- Recheck trigger validity before session creation and again immediately
  before avatar delivery, including changes while the LLM generated text.
  Discard superseded output. Notification-only authority is host-enforced:
  sessions may inform/suggest, not operate appliances or pre-confirm actions.
- Deliver at most one automatic attempt per trigger occurrence unless an
  explicit repeat policy is configured. Persist an attempt before handoff;
  if a crash leaves receipt uncertain, record uncertain delivery and a
  diagnostic, not an automatic retry. Do not claim exactly-once audible
  delivery. Deduplicate daily reminders by resident/day and calendar
  reminders by event occurrence, including configured repeats if any.
- Provide observable rule/adapter failures and trigger lifecycle evidence
  through existing diagnostics/audit mechanisms; do not silently succeed
  when an event source, profile, calendar, or delivery capability is absent.
  Reuse 0076 when available without turning warnings into resident facts.
- Simulator-first integration must use supported interfaces. If live event
  delivery is unavailable, a Sodalis-owned reconciliation adapter may use
  available readings, but must label polling/observation gaps and never
  invent precise transition times. Record required upstream capabilities
  as change-request-style notes inside Sodalis; no simulator MCP edits.
- Deterministic public-interface tests with a controllable clock cover all
  four examples, just-before/at-deadline behavior, local date/22:00 and DST
  boundaries, occupied-kitchen postponement, stale/unknown guards, rain,
  calendar changes, close/reopen, busy/quiet-hour release, source reorder/
  reconnect, simulator reset, restart catch-up, uncertain delivery,
  duplicate suppression, and closure during LLM generation.
- Verify notification-only permissions and unchanged confirmations/listening
  behavior. Document exact rule settings and limitations in current guides
  and architecture when implemented. Run `pnpm test`, `pnpm typecheck`,
  and `pnpm build` for workspace code changes.

## Implementation Notes

- Reuse current simulator bridge/latest readings and explicit avatar
  presentation interfaces. Inspect actual event support: states/tools do
  not themselves constitute subscriptions. Real HA subscription deployment
  and account access remain outside this simulator-first task.
- Rule/timer persistence is not memory and must not imply durable Pi
  transcript storage. Keep persistence scoped to lifecycle/evidence data
  needed for reconstruction and diagnostics, under existing access controls.
- 0118 owns execution/voice arbitration; 0119 owns the common snapshot.
  The rule engine owns trigger identity, guard revalidation, timing, and
  cancellation even when no LLM session is running.
- Explicit configuration must cover walk-check time, weather meaning,
  travel/preparation minutes, quiet hours, freshness and deferral intervals.
  The one-/five-minute and 22:00 examples must be executable fixtures, not
  hard-coded universal household policy.
- Local/mock tests require no cloud requests. Any live provider invocation
  still requires explicit user consent for that individual run.

## Agent Notes

- 2026-12-10: Definition confirmed by the user; implementation not started.
  Rules and pending deadlines survive restarts; LLM runs do not. User chose
  no automatic replay when notification handoff is uncertain and no
  autonomous appliance control from proactive sessions.
- 2026-12-10: Implemented `harness/reactiveRules.ts`, `reactiveSource.ts`,
  `reactiveRuntime.ts`, native `reactiveConfig.ts`, notification poll/receipt
  routes and `HouseholdNotifications.ts`/desktop wiring. The four rules use
  explicit JSON settings, household-local replay time, freshness guards and
  bounded deferral history. SQLite preserves timers and unique handoff
  claims; pending work is freshly reconciled after restart, claimed work is
  uncertain/not replayed. Avatar ownership, busy checks, foreground priority
  and pre-handoff revalidation prevent routine interruption and stale
  generated reminders. No automatic microphone or actuation capability is
  added. Local behavior tests cover the four examples, DST/midnight,
  calendar edits/reorder/reset, close/reopen, stale/quiet/busy conditions,
  receipt uncertainty, overlapping-host claim deduplication and warnings not
  becoming learned resident facts. Required test/typecheck/build and docs
  build pass with local/mock providers. Native-only opt-in is documented in
  `apps/server/README.md`; the example's IDs are synthetic and rules disabled.
  Complete outing coverage, room-wide presence and event/reset revisions
  remain explicit upstream data requests, not claimed simulator features.
- 2026-12-10: Final Standards review found notification drafts entered memory
  before presentation and reused a turn identity. `workflow.ts` now excludes
  drafts; `reactiveRuntime.ts` records assistant context only after an owned
  successful speech receipt, using its unique idempotent identity. Tests cover
  draft/interrupted delivery exclusion, receipt ownership/duplicates, distinct
  occurrences and no learned resident facts. Corrected the busy-avatar guide:
  no new run starts while busy/offline, but a prior read-only run may finish
  without handing off speech until fresh availability/eligibility checks pass.
