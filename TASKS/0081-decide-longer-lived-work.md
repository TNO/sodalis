# 0081 Decide longer-lived sessions, durable runs, and recurring-work scope

Status: open
Priority: low
Subsystem: assistant
Depends on: none

## Context

Current workflows are foreground, temporary, and bounded. Longer-lived
sessions, restart recovery, durable runs, and recurring work are deferred
questions, not implied by the harness or its developer audit.

On 2026-12-10 the user approved definitions for the narrower in-process
pause/side-session slice in [0118](0118-session-coordination.md) and durable
rule deadlines in [0120](0120-reactive-household-rules.md). Those tasks do
not authorize durable LLM conversations or interrupted-run recovery. The
broader decisions here remain open; the new tasks are not yet implemented.

## Acceptance Criteria

- Decide whether to pursue resumable/persistent sessions, durable run recovery,
  execution budgets over longer work, and/or recurring work; state scope and
  explicit non-goals.
- If any capability is approved, identify its ownership and privacy/consent
  boundaries and create distinct, bounded follow-up tickets before
  implementation.
- Keep the decision in the architecture, using an ADR only for an
  architectural trade-off.
- Do not implement durable runs, session persistence, or recurring execution
  in this task.

## Implementation Notes

This low-priority decision is not a blocker for one-path convergence or any
accepted foreground journey.

## Agent Notes

- 2026-12-10: Linked the user-approved bounded definitions in
  `TASKS/0118-session-coordination.md` and `TASKS/0120-reactive-household-rules.md`.
  This task remains open for broader durable runs and recurring-work scope;
  it is not a prerequisite for those defined slices.
