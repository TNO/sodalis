# 0102 Serve latest readings and source feedback from the index

Status: done
Triage: ready-for-agent
Priority: high
Subsystem: assistant
Spec: [0100](0100-home-simulator-latest-reading-index-spec.md)
Depends on: none (codes against the endpoint contract in spec 0100)

## Scope

In `apps/server/src/assistant/harness/homeSimulator.ts`, read
`GET /observations/latest` through `HomeSimulatorBridge`, answer
`query_sensor_data` `latest=true` and empty-lookup source feedback from one
snapshot, delete the host-side history scan, and update tool descriptions as
in spec 0100's "Interface: assistant `query_sensor_data`" section.

## Acceptance Criteria

- Fake-bridge tool tests cover: latest from snapshot with filters and limit,
  snapshot clock different from the conversation clock → `incomplete` (and
  source feedback without sources), `start`/`after_sequence`/earlier `end`
  with `latest` → `invalid_arguments`, truncation propagated on matches,
  empty filtered lookup feedback from a single snapshot request (complete
  catalogue, `not_observed`), `catching_up` → retryable `incomplete` that an
  identical call retries against the bridge (shared runner skips caching
  `retryable: true`), and unavailable bridge → `unavailable`.
- The `query_ontology` description carries the spec's template; the local
  live test (self-skipping) runs it through the real Home Simulator.
- Tests for the deleted scan are removed or rewritten against the new
  behavior; history behavior is unchanged.
- `pnpm test`, `pnpm typecheck`, `pnpm build` pass.

## Agent Notes

- 2026-11-25: Latest readings and empty-lookup source feedback now read one
  `GET /observations/latest` snapshot (`HomeSimulatorBridge.readLatest`); the
  host-side scan is deleted; the runner skips caching `retryable: true`. The
  ontology template is exported as `SENSOR_IDENTIFIER_QUERY` and checked in
  the self-skipping live test (not run here: it writes into the Home
  Simulator checkout's `output/`). A truncated snapshot without a match yields
  `filter_observation: "unknown"` in feedback.
