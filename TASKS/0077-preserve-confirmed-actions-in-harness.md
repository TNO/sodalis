# 0077 Preserve confirmed desktop actions through the harness

Status: done
Priority: medium
Subsystem: assistant
Depends on: none

## Context

The existing turn path supports trusted semantic desktop actions and
confirmation policy; the workflow path does not. Make this capability available
through the eventual harness path by reusing existing policy and execution
boundaries, not by exposing the desktop to the model.

## Acceptance Criteria

- Reuse the trusted action definitions, semantic host capability, authorization
  checks, and exact-action confirmation behavior documented in
  [task 0028](0028-assistant-app-actions.md) and
  [task 0044](0044-propose-confirmed-actions.md).
- Add harness action capability only through explicit host-approved semantic
  interfaces. Preserve the `packages/desktop-host` boundary and do not expose
  Aster's DOM, imported app content, arbitrary globals, or blanket desktop
  access.
- Preserve confirmation for consequential actions, bound to the exact action
  and arguments; the model cannot approve or claim completion on the user's
  behalf.
- Add behavior tests at public interfaces for authorization, confirmation,
  cancellation/result handling, and refusal of unsupported capabilities.
- Update architecture documentation with the implemented capability and
  verification evidence.

## Implementation Notes

This task does not expand the set of action definitions or weaken existing
policy. Existing task 0044 remains separately tracked.

## Agent Notes

- 2026-12-11: Connected Pi to the existing desktop-owned semantic action
  runtime via `harness/desktopActions.ts`, workflow action events and
  owner/request-bound results. `WorkflowConversation.ts` uses the existing
  exact-action GUI/voice confirmation, invalidates pending requests on
  cancellation or newer input, and reports uncertain in-flight effects without
  retry. Current action availability is checked again before confirmation.
  Notification-only workflows have no desktop action authority. No Home
  Simulator tools or action definitions were added; real curtain control
  remains dependent on a registered authorized action.
  Public-boundary tests cover Pi/HTTP handoff, false-success suppression,
  desktop GUI, voice, side ownership, revocation and cancellation.
  `pnpm test`, `pnpm typecheck`, `pnpm build`, and `pnpm docs:build`
  passed using local/mock fixtures; real-model action selection was not tested.
