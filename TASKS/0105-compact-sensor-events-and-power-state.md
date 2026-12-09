# 0105 Compact sensor events and derive power state

Status: todo
Triage: ready-for-agent
Priority: high
Subsystem: assistant
Spec: [0098](0098-home-simulator-harness-tuning-spec.md#revision-2026-12-09-rewritten-avatar-support-scenario)
Depends on: none

## Scope

In the Pi-facing Home Simulator sensor adapter
(`apps/server/src/assistant/harness/homeSimulator.ts`), project every
returned sensor event to a compact form and add the Sodalis-derived power
`state`, as decided in the spec revision. Applies to history and
`latest: true` results; the bridge, its latest-reading index and the Home
Simulator MCP stay unchanged.

## Acceptance Criteria

- Sensor events returned to the model contain only sensor, property, target,
  timestamp, value, unit, event type and sequence (field names chosen to
  stay copyable into follow-up calls). Raw delivery fields such as
  `event_id`, `run_id`, `received_at`, `series` and `synthetic` are omitted.
- A watt `Power` reading gains `state`: `off` at 0 W, `standby` above 0 and
  under 5 W, `on` at 5 W or more; the raw value is kept. Other readings get no
  `state`. The tool description explains the field as Sodalis's
  interpretation.
- Behavior tests through the public tool interface with the fake bridge show:
  a two-hour window of 5-minute readings fits one result without truncation;
  the three power states and their boundaries; latest readings use the same
  shape; existing validation, `source_feedback`, paging and truncation
  behavior is preserved.
- `apps/server/README.md` (Home Simulator replay tools) is updated.
- `pnpm test`, `pnpm typecheck`, `pnpm build` pass.

## Agent Notes
