# 0107 Checkpointed benchmark for the rewritten scenario

Status: done
Triage: ready-for-agent
Priority: high
Subsystem: evaluation, docs
Spec: [0098](0098-home-simulator-harness-tuning-spec.md#revision-2026-12-09-rewritten-avatar-support-scenario)
Depends on: 0104, 0105, 0106

## Scope

Support per-question checkpoints in `pnpm home-simulator:eval` and replace
`scripts/home-simulator/questions-avatar-support.json` with a 15-question
manifest grounded in the dataset that 0104 generates for the rewritten
scenario, as decided in the spec revision. Local only: no Azure invocation
(`--execute`) is part of this ticket.

## Acceptance Criteria

- The manifest declares the morning `2025-02-15T08:20:00+00:00` and evening
  `2025-02-15T20:15:00+00:00` checkpoints and assigns each question to one.
  A plan or execution submits only the questions whose checkpoint equals the
  given exact bridge clock and reports the others as not applicable; a clock
  matching no checkpoint is refused. The plan's envelope reflects only the
  selected questions. Existing safeguards (dataset match, preflight, fresh
  sessions, consent digest) are preserved.
- Fifteen questions with human-reviewable rubrics, verified against the
  generated dataset by reading the replay locally (bridge on loopback, no
  cloud): four current-state, two recent-history and three full-day sensor
  questions, one front-door, weather, agenda and household question each, and
  two missing/empty cases. Old questions are adapted to Sam's data where they
  apply. Rubrics accept the derived power state and any evidence-backed tool
  sequence.
- `docs/development-stack.md` (Home Simulator workflow evaluation) describes
  checkpoints, the operator advance between invocations, and the new
  manifest. `docs/evaluations/home-simulator-tool-use.md` notes that earlier
  results belong to the previous scenario and are not comparable.
- `pnpm test`, `pnpm typecheck`, `pnpm build` pass.

## Agent Notes

- 2026-12-09: The manifest now declares `checkpoints` (`morning`
  `2025-02-15T08:20:00+00:00`, `evening` `2025-02-15T20:15:00+00:00`) and each
  question a `checkpoint`. The eval plans only questions whose checkpoint clock
  equals `--clock` exactly, lists the rest as `notApplicable`, sizes the
  envelope from the selection (7 questions/56 calls morning, 8/64 evening) and
  refuses unmatched clocks (including the `Z` spelling). Dataset/handoff match,
  preflight, fresh sessions and the digest are unchanged. The 15 rubrics were
  verified on `dataset-63277a1f9c35bd64` in a fresh session by calling the
  Sodalis adapters through a loopback bridge (latest, changes, summary,
  context, ontology, weather, agenda); no model or cloud call, no `--execute`.
  No eval-plan test file exists, so per ADR 0006 the plan was checked by hand
  with a mock `.env`. The probe session is left advanced to 20:15Z; a real
  evaluation needs a fresh session.
