# 0113 Add the home catalogue to the replay addendum

Status: ready
Triage: ready-for-agent
Priority: high
Subsystem: assistant
Spec: [0112](0112-home-catalogue-and-grounded-identifiers-spec.md)
Depends on: none

## Scope

Implement spec 0112 Solution part 1 and the "Home catalogue" implementation
decisions, in the Pi-facing Home Simulator adapter
(`apps/server/src/assistant/harness/homeSimulator.ts`) and its companion
configuration wiring:

- Replace the replay-addendum producer with one that takes the Home Simulator
  source and returns addendum text containing the catalogue before the replay
  clock sentence. Call it once per workflow next to the existing clock read.
  The workflow and Pi session interfaces do not change.
- Build the catalogue from the paged unfiltered `get_context` listing (reuse the
  0111 bounded context scan) and one latest-reading index snapshot. Group,
  filter, frame, bound and truncate as the spec describes. Use full
  identifiers exactly as the tools accept them.
- On failure or timeout, emit the "home catalogue unavailable" text and keep
  the clock text. Mark a partial listing incomplete.
- Update the `query_sensor_data`, `get_context` and `query_ontology` tool
  descriptions as the spec's "Tool descriptions" bullet says. (0115 adds the
  rejection behaviour that the ontology wording refers to.)
- Update the server README's Home Simulator section for the catalogue.

## Acceptance Criteria

- Seam 1 catalogue cases from the spec's Testing Decisions pass against the
  fake Home Simulator: filtered entities and sensor rows with exact
  identifiers; priority-ordered truncation with omitted counts; failed or
  timed-out listing gives the unavailable text with the clock kept; a partial
  listing is marked incomplete.
- Seam 2 wiring test: with the simulator on, the effective system prompt
  contains the catalogue before the replay clock text, and a build failure
  still starts the workflow.
- `pnpm test`, `pnpm typecheck` and `pnpm build` pass.
