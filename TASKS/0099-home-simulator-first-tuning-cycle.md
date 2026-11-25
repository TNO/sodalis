# 0099 Implement the first Home Simulator tuning cycle

Status: done
Triage: ready-for-agent
Priority: high
Subsystem: assistant, evaluation
Spec: [0098](0098-home-simulator-harness-tuning-spec.md)
Depends on: none

## Scope

Execute the small iterative loop in spec 0098 using the existing workflow
endpoint, Home Simulator integration, and developer audit. Start with the
minimum local evaluation support needed for a bounded, inspectable run; use
the prepared replay to define the ten questions and their answer rubrics.
Keep this a single execution ticket rather than a framework-building phase.

## Acceptance Criteria

- Provide a small reproducible way to preflight and submit the ten questions
  to production workflows with fresh sessions, finite deadlines, and a declared
  question/repetition/model-call envelope. Default preparation is local-only;
  Azure execution requires explicit per-invocation approval.
- Preserve the replay state/time and selected Azure configuration for
  comparisons. Reuse existing audit/report tooling and retain a compact
  human-reviewable scoring table with audit references.
- Obtain consent, measure the baseline, and diagnose observed failures before
  changing harness behavior. Make one coherent evidence-backed change if the
  baseline establishes an actionable failure; otherwise report that limitation.
- Validate changed behavior through existing public-interface test seams and
  applicable repository gates. Obtain fresh consent for candidate/confirmation
  runs and review per-question outcomes without silently retrying failures.
- Record consolidated measured findings in the evaluation index and link the
  report from this ticket and spec 0098. Keep progress and approval boundaries
  in Agent Notes.

## Agent Notes

- 2026-11-25: Completed the approved 80 question submissions and human-reviewed
  audit scoring. Consolidated measurements and the internal-only upstream
  capability request are in the
  [Home Simulator tool-use evaluation](../docs/evaluations/home-simulator-tool-use.md).
  Candidate 3 is selected for this cycle. Final review identified a response-size
  edge case; a fresh implementer fixed it with a failing-then-passing regression
  covering both history and latest paths. `pnpm test`, `pnpm typecheck`, and
  `pnpm build` passed after the fix, which was merged into the integration
  branch. Review is complete. No further Azure run is authorized or was needed
  for this local response-bound fix.
- 2026-11-25: Started implementation. No Azure run is authorized. The existing
  production-workflow test seam was explicitly confirmed in the design session;
  evaluation scripts do not need tests under ADR 0006.
- 2026-11-25: Added local plan/execution support for a ten-question manifest,
  private per-submission records, audit correlation and manual scoring. Replay
  and active stack identity still require operator verification. Infrastructure
  readiness is not a measured baseline; the Azure cycle and evidence-backed
  tuning remain pending a separately approved invocation.
- 2026-11-25: The operator reviewed an exploratory ten-question baseline:
  nine failures and one agenda pass. Audit traces showed guessed sensor filters,
  false absence after empty or invalid lookups, an arbitrary sensor choice, and
  an oldest weather row presented as latest. Added simulator-only discovery and
  evidence-interpretation guidance without changing budgets or tool contracts.
  Its effect is unmeasured pending separately approved candidate comparison;
  scripted local models cannot establish real-model compliance.
- 2026-11-25: The operator scored the guidance candidate 0/10 using the full
  agenda timing rubric; it is not
  promoted. A local mock-fetch probe confirmed the addendum reached serialized
  Azure-mode requests, so prompt transport loss was not reproduced. Read-only
  replay inspection found all four observed sensor/target/property combinations
  in the first ten unfiltered events; the full replay needed 27 bridge pages.
  Removed the unsuccessful addendum and moved discovery, exact identity and
  pagination affordances to simulator tool/parameter descriptions. This second
  candidate remains unmeasured pending explicit approval and comparison.
