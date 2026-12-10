# 0106 Add change-only and summary sensor history

Status: done
Triage: ready-for-agent
Priority: high
Subsystem: assistant
Spec: [0098](0098-home-simulator-harness-tuning-spec.md#revision-2026-12-09-rewritten-avatar-support-scenario)
Depends on: 0105

## Scope

Add opt-in change-only and summary modes to the Pi-facing `query_sensor_data`
adapter, as decided in the spec revision, so full-day questions ("when was
the stove on today?", "what was the coldest temperature today?") fit the
existing budgets. Uses the compact event shape and derived power state from
0105. The bridge and the Home Simulator MCP stay unchanged.

## Acceptance Criteria

- `changes: true` over a window returns, per sensor/property, the window's
  first reading, each reading whose state differs from the previous one
  (derived `state` for power, raw value otherwise) and the window's last
  reading. A window without changes still shows the steady state; an empty
  window stays `no_data`.
- A summary mode returns, per sensor/property, the count, first and last
  readings and, for numeric values, min and max with their timestamps.
- Both scan the complete window via bridge history pages within the existing
  eight-page, 250-event cap and tool timeout. An incomplete scan returns an
  explicit failure, never a partial result presented as complete. They
  cannot combine with `latest: true` or `after_sequence`; invalid
  combinations return `invalid_arguments` with a corrective reason.
- Behavior tests through the public tool interface with the fake bridge
  cover: a full day of 5-minute power readings reduced to its on/off periods,
  a steady window, the scan-cap failure, summary min/max for temperature and
  counts for boolean presence.
- Tool description and `apps/server/README.md` are updated; model-turn,
  tool-call and task budgets are unchanged.
- `pnpm test`, `pnpm typecheck`, `pnpm build` pass.

## Agent Notes

- 2026-12-09: `query_sensor_data` accepts `changes: true` or `summary: true`.
  Both scan the clamped window in up to eight 250-event bridge pages (shared
  tool timeout) and return `series` per sensor/property (`sensor_uri`,
  `target_uri`, `property`, `unit`, `count`) with readings reduced to
  `timestamp`, `value`, `state` and `sequence`: `changes` for first, changed
  and last readings; `summary` for `first`, `last` and numeric `min`/`max`.
  Over 2,000 readings or a bad continuation is `incomplete`; mixing modes or
  using `latest`/`after_sequence` is `invalid_arguments`. A full stove day
  (288 readings) reduces to 12 entries. Budgets and the bridge are unchanged.
- 2026-12-09: Review fix: each series is sorted by parsed `timestamp`, then `sequence`, before deriving changes/summaries, so late-arriving readings keep measurement order (the bridge window still filters by arrival).
