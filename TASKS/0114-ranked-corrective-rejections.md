# 0114 Rank corrective rejections and suggest a single best retry

Status: ready
Triage: ready-for-agent
Priority: high
Subsystem: assistant
Spec: [0112](0112-home-catalogue-and-grounded-identifiers-spec.md)
Depends on: none

## Scope

Implement spec 0112 Solution part 2 and the "Corrective rejections"
implementation decisions in
`apps/server/src/assistant/harness/homeSimulator.ts`:

- `query_sensor_data` rejection: keep `invalid_arguments` and the bounded
  `source_feedback`, but order the candidates by similarity to the rejected
  `sensor_uri`, `target_uri` and `property`. Reword the reason so it opens with
  "wrong identifier, not missing data" and asks for a retry. Keep the
  open-world caveat.
- `get_context` rejection: put the similarity-ranked matches first, then the
  existing 0111 type-diverse order, within the 0111 bounds.
- Add `suggested` only when exactly one candidate has the top score above a
  minimum threshold. On a tie, omit it and say to ask the resident or query
  each candidate. Never auto-substitute.
- Update the server README's Home Simulator section for the ranked rejections.

## Acceptance Criteria

- These Seam 1 cases from the spec pass: a guessed `sensor_uri` gets its
  similar source as `suggested`, ranked first, with the reworded reason; two
  equally similar sources (two TVs) get no `suggested`; a `get_context`
  rejection ranks similar entities first, keeps 0111's bounds and suggests a
  clear best match.
- Existing 0108/0111 tests still pass (update only the wording they assert).
- `pnpm test`, `pnpm typecheck` and `pnpm build` pass.
