# 0110 Clarify window series results

Status: done
Triage: ready-for-agent
Priority: high
Subsystem: assistant
Spec: [0098](0098-home-simulator-harness-tuning-spec.md#revision-2026-12-09-rewritten-avatar-support-scenario)
Depends on: 0109

## Context

The 0108 + 0109 candidate exposed two deterministic gaps in the 0106 window
modes
([evaluation](../docs/evaluations/home-simulator-tool-use.md#second-intervention-whole-window-guidance-0109)):

- A `changes` series lists the window's first reading the same way as real
  transitions. For a window starting at 19:15, the model reported 19:15 as
  the moment the TV came on, when it actually came on at 19:10.
- When the result budget drops whole series, only `truncated: true` remains.
  The stove series was dropped this way, and the model said there was no
  stove data.

## Scope

In the Pi-facing `query_sensor_data` window modes
(`apps/server/src/assistant/harness/homeSimulator.ts`), make the starting
state and omitted series explicit. The bridge, the Home Simulator MCP and
the budgets stay unchanged.

## Acceptance Criteria

- A `changes` series separates the state at the window start (a field such
  as `initial`) from the readings where the state actually changed
  (`changes`), and keeps the last reading. A steady window has an empty
  `changes` list. The field names and description make clear that `initial`
  is not a transition.
- When series are dropped for result size, the result names every omitted
  series (`sensor_uri`, `property`, reading count). Its reason says to
  request them with `sensor_uri` and `property`. Applies to both `changes`
  and `summary`.
- Behavior tests through the public tool interface cover a window that starts
  mid-state (`initial` is not reported as a change), a steady window, and
  omitted series being named.
- The tool description and `apps/server/README.md` are updated.
- `pnpm test`, `pnpm typecheck`, `pnpm build` pass.

## Agent Notes

- 2026-12-09: Done. `changes` series now return `initial` (window-start
  state, not a transition), `changes` (real transitions only; empty when
  steady) and `last`. Series dropped for result size are named in `omitted`
  (`sensor_uri`, `property`, `count`) with `omitted_reason`; smaller later
  series still fill the budget. Tool description and server README updated;
  avatar-support rubrics did not depend on the old shape. Bridge, MCP and
  budgets unchanged.
