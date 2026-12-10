# 0116 Add agentic persistence and grounding reminders to the base prompt

Status: ready
Triage: ready-for-agent
Priority: high
Subsystem: assistant
Spec: [0112](0112-home-catalogue-and-grounded-identifiers-spec.md)
Depends on: none

## Scope

Implement spec 0112 Solution part 4 and the "Prompt reminders" implementation
decisions in the base companion system prompt (find it from
`apps/server/src/assistant/harness/`):

- Add a persistence reminder, a "never guess identifiers; copy them from
  supplied context or tool results" rule, and replace "Do not repeat
  equivalent failed calls without a reason to expect change" with wording that
  keeps the anti-loop intent and makes a corrected retry the expected answer
  to a rejection.
- Keep the wording domain-neutral, and place it after the general tool
  guidance.

## Acceptance Criteria

- Per ADR 0006 and the spec, this prompt wording gets no new unit test. Update
  existing tests that assert the replaced sentence.
- `pnpm test`, `pnpm typecheck` and `pnpm build` pass.
