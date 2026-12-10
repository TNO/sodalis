# 0108 Turn unknown identifiers into corrective feedback

Status: done
Triage: ready-for-agent
Priority: high
Subsystem: assistant
Spec: [0098](0098-home-simulator-harness-tuning-spec.md#revision-2026-12-09-rewritten-avatar-support-scenario)
Depends on: 0107

## Context

The 2026-12-09 baseline on the rewritten scenario scored 11/15. Three
failures share one category: the model guessed an identifier, got an empty or
rejected result and then claimed the data did not exist. Examples: an
invented `sensor_uri` (`urn:infai:ses:smart-home:home:stove`) with
`changes: true` returned `no_data` with complete source feedback that listed
the real `stove-power` sensor; a guessed `get_context` `entity_uri`
(`home:house_01`) returned `invalid_arguments` without candidates. This
ticket is the cycle's single intervention for that category.

## Scope

In the Pi-facing Home Simulator adapter
(`apps/server/src/assistant/harness/homeSimulator.ts`), report an unknown
identifier as a wrong argument with copyable candidates, not as empty data.
The bridge, its latest-reading index and the Home Simulator MCP stay
unchanged.

## Acceptance Criteria

- A filtered `query_sensor_data` lookup (history, `latest`, `changes` or
  `summary`) returns `invalid_arguments` when the complete source feedback
  shows that the requested `sensor_uri` or `property` was never observed up to
  the replay clock. The reason says to copy `sensor_uri` and `property`
  exactly from the listed sources, and that this does not prove the home lacks
  such a device. The bounded source list is included. If the identifiers are
  observed but the window is empty, or the feedback is incomplete, the
  current `no_data` behavior is unchanged.
- When the Home Simulator rejects a `get_context` `entity_uri` as not present,
  the result stays `invalid_arguments` and adds a bounded list of candidate
  entities (URI and label) from the unfiltered context listing, with a reason
  to copy one exactly. Failure to fetch candidates leaves the original error.
- Behavior tests through the public tool interface with the fake bridge
  cover both cases and the unchanged empty-window case.
- Tool descriptions and `apps/server/README.md` are updated.
- `pnpm test`, `pnpm typecheck`, `pnpm build` pass.

## Agent Notes

- 2026-12-09: Done. A filtered sensor lookup (history, `latest`, `changes`,
  `summary`) whose complete source feedback is `not_observed` now returns
  `invalid_arguments` with a copy-exactly reason and the bounded
  `source_feedback`; observed-but-empty windows and incomplete feedback stay
  `no_data`. A `get_context` "not present" refusal gains `candidates`
  (`uri`, `label`) and `candidates_truncated` from the first unfiltered
  listing page; a failed listing keeps the original refusal. Bridge, index
  and MCP unchanged; tool descriptions and `apps/server/README.md` updated.
  No cloud calls; the effect on the benchmark awaits a consented Azure run.
- 2026-12-09: One exploratory Azure pass scored 13/15 against a baseline of
  11/15, and unsupported absence claims fell from 3 to 0. The sensor feedback
  demonstrably triggered recovery. Confirmation repetitions are pending.
