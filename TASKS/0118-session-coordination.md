# 0118 Coordinate foreground and side sessions

Status: done
Priority: medium
Subsystem: assistant
Depends on: 0119

## Context

User-confirmed scope, 2026-12-10: while processing mail, a request to close
the curtains because sunlight is bothering the resident should run in a
separate short-lived session. Preserve the mail session, safely pause it,
complete/report the curtains outcome, then resume mail with fresh household
context. Ending execution is not deletion of its history or result.

The original Pi workflow created one temporary in-memory session. The
implemented coordinator now preserves it across bounded side sessions.
This is a bounded slice of the broader questions in
[0081](0081-decide-longer-lived-work.md), not durable conversation recovery.

## Acceptance Criteria

- Introduce host-owned session identity, purpose, lifecycle, parent/resume
  relationship, and outcome through explicit interfaces. Only one session
  executes and owns avatar speech at a time; no concurrent tool/action
  streams from paused sessions.
- The agent can propose a separate actionable side request through a
  structured host capability. The host validates routing, identity,
  permissions, and existing resource limits. Do not rely on curtain-specific
  keywords; clarify ambiguous topic changes rather than silently rerouting.
- Pause the foreground session at a safe boundary: an in-flight tool/action
  must finish or acknowledge cancellation before the side session executes.
  Keep pending confirmations tied to their originating session, action, and
  authorization; side-session input cannot confirm a suspended action.
- Preserve the main session's working state/history in process and isolate
  side-session history. Retain an attributable completion/failure/cancellation
  result through existing history/audit mechanisms, not a new automatic
  durable Pi transcript archive. Deliver only an explicit handoff result
  back to the main session, not merged raw transcripts.
- A user-directed curtain action still uses the applicable existing action
  capability, confirmation, and authorization policy. Never upgrade the
  separately read-only Home Simulator MCP tools to actuator tools. If that
  action path is unavailable, report it explicitly; do not simulate success.
- End the side session after confirmed completion or an explicit
  failure/cancellation, report its actual outcome, release resources, and
  return focus to the preserved main session. If safe continuation is
  blocked, surface the reason instead of dropping or silently restarting it.
- Build context on every new session and refresh it before main-session
  continuation using [0119](0119-household-session-context.md). Apply 0076's
  shared memory integration when available without duplicate turn recording.
- Accept queued notification-only session requests from
  [0120](0120-reactive-household-rules.md) through the same coordinator.
  They wait while the avatar is busy or a confirmation is pending, and carry
  a host-revalidated trigger identity. They cannot actuate the home or open
  a microphone-listening window automatically.
- Keep existing host cancellation/budgets effective across handoffs; no
  unbounded side-session spawning. Report uncertain interrupted actions and
  do not automatically replay them. LLM/session recovery after a process
  restart is explicitly outside scope.
- Deterministic public-interface tests cover mail/curtains/resume with one
  execution/voice owner, safe in-flight cancellation, isolated confirmation
  ownership, fresh resume context, failed/unavailable actions, retained
  outcomes, duplicate requests, queue release, and cleanup.
- Update current harness/session and avatar delivery documentation and any
  architectural decision changed by implementation. Run `pnpm test`,
  `pnpm typecheck`, and `pnpm build` for workspace code changes.

## Implementation Notes

- Start with `apps/server/src/assistant/harness/companionSession.ts`,
  `workflow.ts`, and `routes.ts`; the current active-run map and temporary
  Pi sessions alone do not provide pause/resume coordination.
- Reuse applicable desktop action and avatar presentation interfaces.
  Keep third-party desktop integration behind `packages/desktop-host` and
  preserve the iframe sandbox boundary.
- 0077 owns broader preservation of confirmed actions through the harness;
  this task must not bypass those requirements or claim to complete 0077.
  Reuse its current action seam and surface any missing capability.
- 0076 and 0119 can be developed independently; 0119 is required before this
  task's fresh-context acceptance. 0120 depends on this coordinator, not
  vice versa. Broader recurring jobs and restart recovery remain in 0081.
- Validate with existing local/mock app actions and synthetic home data.
  Provider calls require explicit consent for each run, even though the
  example data is synthetic.

## Agent Notes

- 2026-12-10: Definition confirmed by the user; implementation not started.
  Pause/resume means in-process preservation, not durable LLM runs.
  Dependencies intentionally place 0119 before this lower-numbered task.
- 2026-12-10: Implemented in `harness/workflow.ts`, `sessionTools.ts`, routes
  and `WorkflowConversation.ts`. A settled parent stays in memory; isolated
  side outcomes are spoken before an identity-checked resume with fresh
  context. Stop waits for side-tool abort acknowledgement. Failed/duplicate
  handoffs, queued resident input, cleanup, SSE lifecycle and speech gating
  have local behavior coverage. Notification queue and final guard are
  host-only seams for 0120. Existing Pi actuator/confirmation support is
  absent (0077), so curtain control remains explicitly unavailable; no
  confirmation authority is transferred or simulated. Required workspace
  test/typecheck/build and documentation build passed with mock providers.
