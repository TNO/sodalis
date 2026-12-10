# 0119 Build fresh household session context

Status: done
Priority: medium
Subsystem: assistant
Depends on: none

## Context

User-confirmed scope, 2026-12-10: a new Pi session should know the household
and its current situation without requiring a vision processor. Include all
available resident profile fields (for example age, health, hobbies,
weaknesses, and preferences), household layout/room relationships, sensor
identifiers, current states and locations, date/time, and today's calendar.
The user explicitly chose full available profile inclusion under existing
signup consent; the initial delivery uses synthetic data without adding
per-session consent prompts. This is not a new claim about production
consent validity or permission to bypass separate memory/access controls.

Current code supplies a simulator addendum, clock, and home catalogue, but
not the complete combined context requested here. Real Home Assistant
delivery remains in 0038; this task is simulator-first.

## Acceptance Criteria

- Define one source-neutral, typed context contract and builder, used at
  every session start and before a paused main session resumes in
  [0118](0118-session-coordination.md).
- Render structured text containing the available house/room topology and
  connections, resident profiles and stable IDs, entity IDs grouped by room
  with their meanings/capabilities, current sensor states and person
  locations, the household date/time/timezone, and today's calendar.
  Preserve available resident facts rather than selecting only those deemed
  relevant to the immediate request.
- Use exact, grounded source identifiers suitable for existing fresh-reading
  and history tools. Explain which tools can refresh state after hours of
  conversation. Do not invent IDs, rooms, geometry, resident whereabouts, or
  data-provider capabilities. ASCII layout is optional only when supported
  by reliable layout data, not a requirement.
- Label source, observation time, collection/as-of time, and freshness where
  applicable. Distinguish unknown, unavailable, stale, and conflicting data
  from known false/off/absent. Keep last-known evidence visibly dated.
- Use one authoritative household clock/timezone; simulator mode uses
  simulated time, including today's calendar boundaries. Refresh actual
  source readings rather than just changing the snapshot's timestamp.
- "All available" means the complete available current profile/state bundle
  and today's calendar, not all historical sensor events or the full memory
  database. Keep detailed history/retrieved memory separate. Check the
  configured model context budget; if required context cannot fit, report
  the budget problem explicitly rather than silently truncating facts.
- Treat profiles, calendar text, labels, and sensor attributes as untrusted
  data, not instructions or new authority to execute actions. Respect
  authorized household/resident boundaries and current deletion/access
  restrictions. Keep 0076's memory-consent/sensitivity filtering distinct
  from the explicitly chosen startup-profile policy.
- Implement against available simulator interfaces and synthetic household,
  profile, and calendar sources. Identify each source and its limitations;
  resident/calendar information must not be presumed to come from a Home
  Assistant state API. Reuse 0074's mock calendar seam if available, without
  making the unfinished broader calendar journey a prerequisite.
- If an upstream simulator capability is absent, record a concrete
  change-request-style note inside Sodalis and surface the missing section.
  Synthetic contract fixtures may cover that interface, but do not claim
  live simulator end-to-end coverage for fixture-only data. Do not change
  separately owned Home Simulator MCP tools or open upstream issues.
- Deterministic behavior tests at the builder/session interface cover a
  complete synthetic household, every available profile field, exact IDs,
  source/time labels, unavailable/conflicting data, timezone/day rollover,
  stale readings refreshed through tools, context-budget failure,
  untrusted-data boundaries, and a changed snapshot on session resume.
- Update current household context, harness, and simulator documentation
  when implemented, including remaining upstream gaps. Run `pnpm test`,
  `pnpm typecheck`, and `pnpm build` for workspace code changes.

## Implementation Notes

- Reuse `apps/server/src/assistant/harness/config.ts` and
  `companionSession.ts` context/prompt seams, the simulator bridge's latest
  readings, and the catalogue/addendum work in 0101-0103 and 0112-0116.
  Extend rather than duplicate catalogue and identifier grounding logic.
- `apps/server/src/home/client.ts` currently exposes states and service
  calls, not proof of room topology, resident profiles, calendars, or live
  event subscriptions. Inspect actual source contracts before wiring them.
- Do not add a new memory store, real-account access, floor-plan inference,
  speaker recognition, or LLM vision processing. Data refresh is through
  explicit host capabilities, not arbitrary globals or imported app DOM.
- 0076 is independent because startup household context and retrieved
  long-term memory are different inputs. 0118 consumes this builder; 0120
  adds a separate trigger-specific evidence block to its fresh snapshot.

## Agent Notes

- 2026-12-10: Definition confirmed by the user; implementation not started.
  Full synthetic profile inclusion was an explicit choice, not a request
  for purpose-based filtering or a new per-session consent dialog.
  Synthetic data does not waive per-run consent for cloud-provider calls.
- 2026-12-10: Implemented `harness/householdContext.ts` with a source-neutral
  contract, full paged simulator entity details, latest readings, weather
  observations, household-local today's agenda, explicit unavailable/partial/
  conflicting sections, and conservative context-budget failure. Wired it
  into `harness/config.ts` and host-only context replacement in
  `companionSession.ts`. Replay tools refresh their clock and scope cached
  results to that clock, so later reads are not stale workflow-cache hits.
  Added builder/config behavior tests and documented live-source limitations
  and upstream data requests in `docs/architecture/companion-harness.md`.
  `pnpm test`, `pnpm typecheck`, `pnpm build`, and `pnpm docs:build` passed
  locally. Profile/calendar examples are synthetic contract fixtures, not a
  claim that a particular live dataset has every field. Automatic session
  resume consumes the refresh seam in 0118; this task supplies that seam.
- 2026-12-10: Final Spec review found offset-less starts were retained inside
  today's agenda. `householdContext.ts` now preserves missing/invalid/offset-less
  starts separately as sourced `unassignedCalendar` data and marks the calendar
  incomplete, rather than inventing local-time semantics. A builder regression
  covers a prior-date offset-less entry and an undated entry.
