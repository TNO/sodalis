# 0076 Integrate existing memory into the Pi harness

Status: done
Priority: medium
Subsystem: assistant
Depends on: none

## Context

The existing memory system has storage, recall, learning, and user controls,
but these are not yet integrated into the Pi harness. On 2026-12-10 the user
confirmed reusing that system, not redesigning it. This task incorporates the
decision previously requested by
[0075](0075-decide-harness-memory-and-context.md), now superseded.

Pi working context, conversation history, developer audit traces, and durable
memory remain separate. The host owns session lifecycle and context policy;
Pi context retention or compaction must not independently authorize memory
writes. Full household startup profiles belong to
[0119](0119-household-session-context.md), not an unrestricted memory dump.

## Acceptance Criteria

- Pi can retrieve relevant memories and use the existing explicit recall
  capability through the current public memory interfaces, preserving
  provenance, retrieval bounds, sensitivity filtering, and recall semantics.
- Permitted user/assistant turn recording and learning use the existing
  service and lifecycle. Correction and deletion through existing controls
  are respected on subsequent retrieval, including when a session resumes;
  obsolete injected memory is removed/refreshed rather than simply appended.
- Memory access remains scoped to the authorized resident/household and
  existing consent/settings. Disabling memory cannot be overridden by
  starting a Pi session or including a household profile in its prompt.
- Apply the same integration to foreground, user-requested side, and
  rule-triggered sessions when those session types become available in 0118
  and 0120. This task can start with the current foreground harness.
- Recording is idempotent across pause/resume and session handoffs. A spoken
  warning or assistant suggestion is not evidence that its inferred premise
  is true: "take a walk" must not create a fact that someone is inactive.
  Do not enable new sensor-observation ingestion as part of this integration.
- Keep temporary Pi context and audit data out of durable memory except
  through the existing permitted write path. Retain the current compaction
  behavior unless a documented architectural decision changes it; do not
  introduce automatic full Pi transcript archival.
- Memory failures are observable through repository-standard diagnostics;
  do not present a failed recall/write/delete as successful or silently
  substitute invented memory.
- Public-interface behavior tests cover permitted recall/learning, memory
  disabled, health filtering, cross-resident isolation, correction/deletion
  followed by retrieval/resume, duplicate recording, and assistant-generated
  advice not becoming a resident fact. Use deterministic local/mock providers.
- Update the relevant current memory/harness architecture and guides when
  implemented; update the applicable ADR only for changed architectural
  policy or trade-offs. Run `pnpm test`, `pnpm typecheck`, and `pnpm build`
  for workspace code changes.

## Implementation Notes

- Reuse `packages/memory/src/index.ts`, `Memory.ts`, `MemoryService.ts`, and
  `Retriever.ts`; map existing behavior before wiring the harness.
- Integration seams include
  `apps/server/src/assistant/harness/companionSession.ts`, `workflow.ts`, and
  `config.ts`. Do not bypass the service by exposing arbitrary globals or
  memory storage directly to the model.
- Existing memory work is recorded in 0039, 0045-0050. Open observation
  ingestion (0052), index replacement (0051), and conversational forgetting
  (0053) remain separate. Existing deletion controls are included here;
  a new conversational "forget" feature is not.
- 0119 may include all available synthetic resident-profile fields under
  the signup-consent assumption confirmed for that work. This does not
  disable the existing memory service's separate permissions or authorize
  live cloud calls without per-run consent.

## Agent Notes

- 2026-12-10: User confirmed this consolidated definition after a design
  interview. Removed the superseded 0075 prerequisite. Integration is still
  open; no new memory behavior or runtime implementation is claimed.
  Coordinate public session hooks with `TASKS/0118-session-coordination.md`
  and keep profile snapshots separate from retrieved memory in
  `TASKS/0119-household-session-context.md`.
- 2026-12-10: Implemented host-bound memory in `harness/config.ts`,
  `companionSession.ts`, `memory.ts`, and `workflow.ts`, wired by
  `assistant/main.ts`. Provider-only memory blocks and recall results are
  refreshed per model request; accepted input IDs deduplicate recording.
  Separate services are required for separate authorized memory scopes;
  the default deployment retains its single-household service. Public Pi
  tests cover learning, correction/deletion, consent, health filtering,
  isolated host bindings, recall provenance, and advice not becoming facts.
  `pnpm test`, `pnpm typecheck`, and `pnpm build` passed with local/faux
  providers. No live cloud/model-quality claim or conversational-forget
  implementation. Updated harness architecture, ADR 0007's historical
  limitation, server guide, and future-work index.
