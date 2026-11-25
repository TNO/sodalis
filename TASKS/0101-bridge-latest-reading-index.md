# 0101 Add the bridge's latest-reading index

Status: done
Triage: ready-for-agent
Priority: high
Subsystem: home-simulator bridge
Spec: [0100](0100-home-simulator-latest-reading-index-spec.md)
Depends on: none

## Scope

Implement the latest-reading index and `GET /observations/latest` in the host
bridge (`scripts/home-simulator/`) exactly as specified in spec 0100's
"Interface: `GET /observations/latest`" section, including background
warm-up at start and on `/clock`. Extend the fake MCP fixture as needed.

## Acceptance Criteria

- Bridge behavior tests cover: latest-per-source selection by measurement
  timestamp (a delayed reading arriving later but measured earlier does not
  win), incremental catch-up that requests only `after_sequence` > previous
  cursor after the clock advances, 503 on a malformed page, 503
  `catching_up` after 2,500 ms with a later request completing from retained
  progress, 405 for non-GET, and no event beyond the clock.
- Existing `/health`, `/clock` and tool routes are unchanged.
- `pnpm test`, `pnpm typecheck`, `pnpm build` pass.

## Agent Notes
- 2026-11-25: Implemented in `scripts/home-simulator/latest-readings.ts` and wired into
  `bridge.ts`; fixture serves paged `sensorEvents` (`sensorPageSize`, `sensorDelayMs`).
  Bridge tests cover selection, incremental catch-up, rebuild on an earlier clock,
  malformed pages, `catching_up` and 405.
