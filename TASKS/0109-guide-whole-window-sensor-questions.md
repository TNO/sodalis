# 0109 Guide whole-window sensor questions to changes and summary

Status: done
Triage: ready-for-agent
Priority: high
Subsystem: assistant
Spec: [0098](0098-home-simulator-harness-tuning-spec.md#revision-2026-12-09-rewritten-avatar-support-scenario)
Depends on: 0108

## Context

After 0108, the rewritten scenario scored 13/15 on one exploratory pass
([evaluation](../docs/evaluations/home-simulator-tool-use.md#rewritten-scenario-first-cycle-2026-12-09)).
The remaining failure category is whole-window questions answered from paged
raw history. For "lowest and highest temperature today" the model paged raw
`query_sensor_data` history with `has_more: true` instead of using
`summary: true`. In the baseline it concluded "the TV was never on" from
partial pages. Separately, it read the UTC replay clock as local time and
passed `end` = `08:20+01:00`, which cut a "this morning" window short. This
ticket is the cycle's single intervention for that category.

## Scope

In the Pi-facing `query_sensor_data` adapter
(`apps/server/src/assistant/harness/homeSimulator.ts`), steer whole-window
questions to `changes`/`summary` and make partial raw history explicit. The
bridge and the Home Simulator MCP stay unchanged. Budgets are unchanged.

## Acceptance Criteria

- The tool and parameter descriptions say:
  - Use `summary: true` for min, max, count, first or last over a period, and
    `changes: true` for when something was on, open or changed.
  - Omit `end` for windows that run up to now; it defaults to the replay
    clock.
  - Give argument timestamps with an explicit offset, and copy the replay
    clock's offset rather than assuming local time.
- A raw history result with `has_more: true` carries a short, explicit
  partial-evidence reason. The reason says the page covers only part of the
  window, that it is not evidence that a value never occurred, and to use
  `summary` or `changes` for whole-window questions. Results without
  `has_more` are unchanged.
- Behavior tests through the public tool interface cover the partial reason
  (present with `has_more: true`, absent otherwise).
- `apps/server/README.md` is updated.
- `pnpm test`, `pnpm typecheck`, `pnpm build` pass.

## Agent Notes

- 2026-12-09: Done. `query_sensor_data` descriptions now steer min/max/count/
  first/last to `summary` and on/open/changed to `changes`, say to omit `end`
  for windows up to now, and to copy the replay clock's offset. Raw history
  with `has_more: true` carries `partial_evidence` (tested present/absent
  through the tool). Bridge, MCP and budgets unchanged; no cloud runs.
- 2026-12-09: One exploratory Azure pass of 0108 + 0109 scored 11/15, against
  13/15 for 0108 alone. The temperature range now passes via `summary`, but
  the model ignored `partial_evidence` once, and two regressions expose
  adapter gaps from 0106. Not promoted.
