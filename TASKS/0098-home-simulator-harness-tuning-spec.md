# 0098 Spec: Iterative Home Simulator tool-use tuning

Status: in-progress (revision 2026-12-09)
Type: spec
Triage: ready-for-agent
Priority: high
Subsystem: assistant, evaluation
Depends on: none
Tickets (revision 2026-12-09): [0104](0104-generate-home-simulator-dataset-on-start.md),
[0105](0105-compact-sensor-events-and-power-state.md),
[0106](0106-change-only-and-summary-sensor-history.md),
[0107](0107-checkpointed-eval-for-rewritten-scenario.md),
[0108](0108-corrective-feedback-for-unknown-identifiers.md),
[0109](0109-guide-whole-window-sensor-questions.md),
[0110](0110-clarify-window-series-results.md),
[0111](0111-complete-context-candidates-for-unknown-identifiers.md)

## Problem Statement

During Home Simulator conversations, the companion sometimes fails to retrieve
available measurements or reports that sensors/data are unavailable. Incorrect
tool arguments or discovery queries are suspected, but the current simulator
tool path has no scored conversational baseline that establishes the causes or
their frequency. A valid tool call can still search for the wrong thing or
produce an unsupported conclusion.

Developers need a small, understandable feedback loop to diagnose these
failures and immediately start tuning the harness. Historical Neo4j-tool
evaluations are not evidence about the current Home Simulator tools.

## Solution

Start an iterative tuning cycle against the existing production workflow and
the selected Azure model. Establish a small simulator-grounded baseline, use
the existing audit trail to diagnose a failure category, make one coherent
harness improvement, and compare the results with explicit approval before
every Azure evaluation invocation.

Begin with 10 fixed questions and keep this phase at no more than 15 distinct
questions. Optimize grounded task success rather than valid-call percentages
alone. Keep scoring small, runs bounded, and each cycle reviewable. This spec
can start immediately: it does not depend on completing another task, a broad
evaluation framework, or a separate latency study.

## User Stories

1. As a developer, I want to tune only the tools used during Home Simulator runs, so that obsolete graph-tool behavior does not drive current changes.
2. As a developer, I want a repeatable baseline before changing the harness, so that I can distinguish observed failures from suspected causes.
3. As a developer, I want 10 understandable questions initially, so that I can inspect a full iteration quickly.
4. As a developer, I want to add questions only for concrete coverage gaps and stop at 15, so that this phase stays small.
5. As a developer, I want sensor-heavy coverage across all five Home Simulator tools, so that realistic discovery and retrieval are exercised together.
6. As a developer, I want context and ontology discovery exercised within user questions, so that the benchmark rewards useful investigation rather than prescribed calls.
7. As a developer, I want latest-reading, time-window, and pagination questions, so that incorrect searches over available observations become visible.
8. As a developer, I want weather and agenda questions, so that tuning covers more than sensor retrieval.
9. As a developer, I want ambiguous requests to produce grounded discovery or a focused clarification, so that the companion does not arbitrarily choose a sensor.
10. As a developer, I want genuinely missing and empty-data cases, so that always returning a reading cannot pass the benchmark.
11. As a developer, I want empty search results distinguished from proven absence, so that a bad search does not become a false claim about the home.
12. As a developer, I want expectations grounded in the prepared replay, so that unavailable or historical observations are judged honestly.
13. As a developer, I want production workflow evaluation without voice or desktop overhead, so that I measure the real tool-use harness without unrelated noise.
14. As a developer, I want fresh conversation sessions and identical replay state/time across comparisons, so that carry-over and moving data do not explain improvements.
15. As a developer, I want bridge/data readiness checked before evaluation, so that a broken environment does not masquerade as poor tool use.
16. As a developer, I want mid-run infrastructure failures reported separately, so that operational failures remain visible.
17. As a developer, I want to evaluate only the selected Azure model with fixed configuration, so that model changes do not confound harness comparisons.
18. As a developer, I want explicit approval before every Azure invocation with its data and call envelope disclosed, so that I control what is sent and the scale of each run.
19. As a developer, I want fast exploratory passes and repeated confirmation checkpoints, so that iteration is quick without treating one lucky pass as reliable.
20. As a developer, I want to reuse existing audit records and offline reports, so that failures are diagnosable without another tracing system.
21. As a reviewer, I want a small per-question outcome table with supporting audit references, so that I can understand what improved or regressed.
22. As a reviewer, I want final-answer correctness scored separately from tool-call diagnostics, so that schema-valid but ineffective calls do not count as success.
23. As a developer, I want finite deadlines and fast handling of hanging calls, so that a failed attempt cannot wait indefinitely.
24. As a developer, I want provisional budgets adjustable with recorded evidence, so that initial safety limits do not become untested performance requirements.
25. As a developer, I want one diagnosed failure category addressed per coherent change, so that comparisons explain why behavior changed.
26. As a reviewer, I want regressing or inconclusive candidates rejected, so that apparent aggregate gains do not hide worse answers.
27. As a maintainer, I want local regression checks for changed production behavior, so that tuning preserves existing contracts and safety boundaries.
28. As a maintainer, I want consolidated measured findings separate from progress notes, so that later tuning starts from a clear account of evidence and limitations.

## Implementation Decisions

- **Current tool scope.** Tune `query_sensor_data`, `get_context`,
  `query_ontology`, `query_weather`, and `get_agenda`, plus the harness behavior
  around them. Preserve the underlying data-service contracts and the
  avatar-role-only, read-only boundary governed by ADR 0007 and ADR 0009.
  The Home Simulator supplies generated replay data; the Home Assistant
  simulator is its separate, commandable counterpart in the simulated home.
- **Tool ownership and change approval.** Documented changes to Sodalis-owned
  Pi-facing tools and adapters are preapproved, including bounded host-side
  selection and discovery feedback. Keep Home Simulator's separately owned MCP
  tools unchanged. When an upstream change would be preferable, record its
  motivation, proposed contract/behavior, and acceptance examples as a
  change-request-style note inside Sodalis; do not open upstream issues.
  This standing approval does not authorize cloud runs.
- **Immediate iteration.** Begin with the existing simulator integration and
  audit facilities. Establish a baseline, classify a failure, make one small
  coherent intervention, validate locally, obtain run consent, compare, and
  review before selecting another intervention. Descriptions/schemas, discovery
  guidance, validation feedback, and recovery are eligible changes. Do not
  preselect a prompt-only fix or assume malformed arguments are the root cause.
- **Question set.** Allocate six initial questions to sensor journeys, one to
  weather, one to agenda, and two to genuinely missing/empty data. Exercise all
  five tools across these journeys, including discovery, latest readings, time
  windows, pagination, and ambiguity. Derive concrete questions and short
  expected-outcome rubrics from the prepared replay; a requested reading need
  not exist. Keep the questions fixed for comparisons.
- **Production evaluation.** Submit questions through the existing
  `POST /api/assistant/workflows` interface with real model-led tool selection,
  production guidance, validation, and recovery. Each question uses a fresh
  conversation session. Hold the prepared replay state/time and model settings
  constant across baseline and candidate. The assistant cannot advance or
  modify the replay; preparation remains an operator responsibility.
- **Bounded latest readings.** The approved Pi-facing sensor adapter adds
  explicit `latest: true` selection, preserving default history behavior and
  upstream MCP contracts. Select the greatest observation timestamp per
  matching sensor/property, with sequence as the tie-breaker, only after a
  complete bounded scan. Keep the existing timeout and an eight-page,
  250-events-per-page cap; incompatible sequence pagination or incomplete
  scans produce explicit failure rather than a false latest claim. Compact
  source feedback on an empty filtered lookup describes visible observations,
  their completeness, and whether filters were observed, not physical sensor
  inventory. No additional assistant tool or coordinator capability is exposed.
- **Readiness.** Verify bridge/data reachability before evaluation and stop the
  comparison on preflight failure. Distinguish readiness from whether a
  particular question has observations: genuinely empty cases are valid
  benchmark inputs. Report infrastructure failures during a run explicitly.
- **Azure consent.** Use only the selected Azure model. Before every evaluation
  invocation, inspect the selected providers and applicable configuration,
  including environment overlays. Disclose question count, repetitions,
  deployment/model, simulator data sent, and maximum task/model-call envelope;
  wait for explicit consent. Authorization for this spec is not authorization
  for Azure calls, reruns, sweeps, live tests, or confirmation repetitions.
- **Run size.** Use one pass for exploratory diagnosis and three repetitions per
  question at baseline/candidate confirmation checkpoints. Each Azure invocation
  requires its own approval. These small repeated samples are stability checks,
  not statistical proof.
- **Audit reuse.** Inspect existing development-audit and offline audit-report
  coverage before adding instrumentation. Reuse tool selection/dispatch,
  arguments, relevant results/errors, recovery, final answers, durations, call
  counts, and correlation evidence. Add only narrowly missing fields or a
  compact scoring summary. Use generated simulator data, exclude credentials
  and unrelated conversation history, and preserve existing audit safeguards.
- **Small scoring table.** Record expected outcome, pass/fail, and relevant
  diagnostic labels: tool selection, arguments, wrong discovery, omitted data
  reading, recovery, evidence use, unsupported absence claims, infrastructure
  failures, and budget exhaustion. Include audit references, call counts, and
  duration; report raw counts and per-question changes as well as rates.
  Accept any evidence-backed tool sequence. Use human-reviewable rubrics rather
  than an LLM judge.
- **Budgets.** Start from the existing 8-model-turn, 16-tool-call, 60-second
  task caps and per-tool timeout/repeat controls. They are provisional safety
  limits, not validated performance thresholds. Permit targeted additional
  discovery/recovery within finite deadlines and fail promptly on hanging
  calls. Record evidence-backed limit changes explicitly; do not attribute an
  improvement caused by a larger budget solely to a prompt/tool change.
- **Promotion and stopping.** Promote a candidate only when repeated task
  success improves, no newly observed unsupported claims or regressions appear
  on previously reliable questions, and declared limits are respected. Reject
  or investigate inconclusive/regressing candidates. Stop each cycle for
  evidence review instead of running unattended retry-until-pass optimization.

## Testing Decisions

The primary seam, already confirmed during the design interview, is the public
workflow endpoint against a prepared Home Simulator replay and the real Azure
model. It exercises the highest existing boundary for this feature: externally
observable tool-use outcomes and final answers through the production harness,
without voice or UI. No new evaluation-only production seam is required.

- Judge grounded answers, clarifications, honest limitations, and bounded
  failure behavior against simulator-backed rubrics. Do not assert an exact
  investigative sequence or internal implementation structure.
- Reuse existing workflow behavior tests, fake-bridge Home Simulator tool
  tests, and audit/report checks as prior art for focused local regressions
  when their corresponding production behavior changes. Scripted models and
  fake bridges validate mechanics, not real-model task success.
- Add only a few behavior tests for introduced or fixed production behavior.
  Preserve the read-only capability boundary and unchanged non-simulator
  behavior where shared harness changes affect it.
- Evaluation/benchmark scripts themselves need no tests under ADR 0006.
  Workspace-code changes still require `pnpm test`, `pnpm typecheck`, and
  `pnpm build`; Python changes additionally require `pnpm test:python`.
- Cloud/live checks never run in CI, self-skip without credentials, and require
  explicit per-run consent when executed by the agent. Local/mock checks do
  not require Azure consent and cannot substitute for measured Azure outcomes.

## Out of Scope

- Legacy Neo4j/SQLite tool tuning or treating its historical evaluations as
  the current Home Simulator baseline.
- Actions, memory, voice, desktop UX, or changes to underlying data-service
  contracts, the Home Simulator project, or its read-only/avatar-role boundary.
- Multiple models/providers, large question matrices, more than 15 questions
  in this phase, a general evaluation platform, a new tracing system, or LLM
  judging.
- Automatic paid reruns, unapproved Azure invocations, unattended optimization,
  or unbounded recovery.
- Waiting for other harness roadmap tasks or a separate latency study before
  starting this cycle.

## Further Notes

- This spec extracts the approved 2026-11-25 design from
  [task 0067](0067-companion-harness.md). It is independently ready for iterative
  work, with no task dependencies; runtime readiness and per-run consent still
  apply. The selected Azure deployment must be verified before running, not
  guessed from a template.
- Use the terms in the [glossary](../GLOSSARY.md#simulated-home), and preserve
  [ADR 0007](../docs/adr/0007-companion-harness.md) and
  [ADR 0009](../docs/adr/0009-home-simulator-host-bridge.md).
- Keep session progress in this spec's Agent Notes when work begins. Once
  measurements exist, publish one simulator-tool-specific consolidated report
  following the [evaluation conventions](../docs/evaluations/README.md), index
  it there, and link it here. Keep setup/reproduction commands in the
  development-stack guide. Do not create a speculative results report.
- At publication, no baseline measurements, implementation changes, or Azure
  calls were claimed; later execution is recorded below and in the evaluation.
- Implementation and the first reviewed tuning cycle are tracked together in
  [0099](0099-home-simulator-first-tuning-cycle.md). This is an execution ticket,
  not a prerequisite on another harness roadmap task.
- Measured findings are consolidated in the
  [Home Simulator tool-use evaluation](../docs/evaluations/home-simulator-tool-use.md).
- Related research on model-specific tool conventions, possible benefits and
  drawbacks for the companion, and evidence needed before adding profiles is in
  [Model-aware harness compatibility](../docs/evaluations/model-harness-compatibility.md).
  This investigation does not expand this spec's single-model execution scope
  or authorize additional cloud runs.
- The first cycle is complete: grounded success improved from 3/30 to 21/30,
  final review findings were fixed, and local test, typecheck, and build gates
  passed. The first cycle's 80 authorized question submissions were used.

## Revision 2026-12-09: rewritten `avatar-support` scenario

Settled in a grilling session on 2026-12-09; the original decisions above still
apply unless replaced here.

### Problem

Home Simulator commit `2f84f6c` (2026-11-30) rewrote the `avatar-support`
**scenario** under the same name: one resident (Sam, household `walking-v1`),
three days, and new `stove-power`, `tv-power` (`Power`, watt; every 5 minutes),
`bedroom-presence` and `bathroom-presence` (`Presence`, boolean) sensors.
Sodalis reused any registered **dataset** whose `metadata.plan` matched the
scenario name, so the stale couple dataset kept being replayed and the new
sensors never reached the companion; the new dataset now wins only because its
digest ID happens to sort first. A local probe (no cloud) showed the five tools
retrieve the new sensors once the new dataset is served, but a full day of
5-minute readings needs about ten raw history calls against eight model turns,
watt values carry no on/off meaning, and the benchmark manifest and rubrics
describe the old household.

Goal: when a user asks, the companion retrieves the new sensors' values for
current state ("is the TV on?"), recent history ("since when?") and full-day
history ("when was the stove on today?").

### Decisions

- **Dataset on start.** Every simulator-mode start asks the Home Simulator to
  generate the scenario's dataset and replays the returned ID. The dataset ID
  is a digest of its inputs, so an unchanged scenario returns the same dataset;
  Sodalis keeps no dataset state and drops name-based reuse. Accept about 20 s
  per start; record Home Simulator-side job-directory growth as an upstream
  change-request note.
- **Compact sensor events.** The Pi-facing sensor adapter always projects
  events to sensor, property, target, timestamp, value, unit, event type and
  sequence, so one bounded result holds a few hours of 5-minute readings.
- **Derived power state.** For watt `Power` readings the adapter adds a
  Sodalis-derived `state`: 0 W `off`, more than 0 and under 5 W `standby`,
  5 W or more `on`. Raw values stay; the field is described as Sodalis's
  interpretation. The rule is generic, not per appliance.
- **Change-only and summary history.** Opt-in `changes: true` returns the
  window's first reading, each reading whose state differs from the previous
  one (derived state for power, raw value otherwise) and the window's last
  reading. An opt-in summary returns, per sensor/property, the count, first
  and last readings and, for numeric values, min and max with timestamps.
  Both scan the complete window within the existing eight-page, 250-event cap
  and tool timeout, or fail explicitly rather than answer partially. Current
  state keeps using `latest: true`. Model-turn, tool-call and task budgets are
  unchanged.
- **Checkpointed benchmark.** Questions can be asked during the simulated day,
  but the replay only stops at the scenario's interaction times and cannot
  rewind. The manifest declares a checkpoint per question: morning
  `2025-02-15T08:20:00+00:00` and evening `2025-02-15T20:15:00+00:00`, in one
  fresh replay session. An evaluation invocation submits only the questions
  whose checkpoint equals the bridge's exact clock; the operator advances
  between invocations, and each invocation needs its own Azure consent.
- **Replaced manifest.** Replace the manifest in place with 15 questions
  grounded in the new dataset: four current-state, two recent-history and
  three full-day sensor questions, one front-door, weather, agenda and
  household question each, and two missing/empty cases. Old questions are
  adapted to Sam's data where they still apply. Old results stay historical
  and are not compared with new scores.

### Out of scope (revision)

- Home Simulator MCP changes; needed upstream changes are recorded as a
  change-request note (dataset reuse without new job directories, scenario
  revision in dataset metadata, explicit appliance on/off state).
- Sodalis speaking on its own, for example to warn that the stove was left on.
  Avatar-initiated prompts are deferred by
  [ADR 0010](../docs/adr/0010-button-activation-without-wake-word.md) and
  [0088](0088-avatar-prompt-scheduler.md), and spec
  [0092](0092-home-simulator-mcp-spec.md) excludes triggering them from
  replayed interactions. That future effort needs its own scope and
  privacy/safety review; the derived power state and change-only history are
  reusable groundwork for it.
- Azure runs without per-invocation consent.

## Agent Notes

- 2026-12-09: Under a separate 200-model-call approval, confirmed 0108–0111
  (`dd9e0c2`) with three repetitions per checkpoint: 37/45, using 128
  recorded provider contexts. The 0111 context candidates let every
  household run find Sam (residency 3/3, previously 0/3). Each then claimed
  nobody was home from one room's presence sensor, which is a new unsupported
  claim, so the question still fails. "This morning" stove history still
  fails 0/3. No further Azure run is authorized. See
  [the evaluation](../docs/evaluations/home-simulator-tool-use.md#confirmation-context-candidates-0111).

- 2026-12-09: Investigated the `household-residents` failure against the real
  evening replay without a Home Simulator model call. The `get_context`
  candidate feedback lists only the first 50 of 133 entities; Sam and
  household `walking-v1` are on page 3. The listing supports `offset` paging
  and returns types, but has no type filter. Selected ticket 0111 to page the
  listing and return generic, bounded type-diverse candidates on the rejected
  `entity_uri` path. Empty ontology-result vocabulary feedback is deferred as
  a separate possible intervention; see the
  [research note](../docs/evaluations/ontology-empty-result-vocabulary-feedback.md).
  No Azure call was made.

- 2026-12-09: Ran three-repetition confirmations of the baseline (`c50039a`)
  and the final candidate (`ef7f2fc`: 0108 + 0109 + 0110). The baseline
  scored 33/45 and the candidate 37/45. Whole-window questions are fixed; a
  "this morning" partial-page conclusion and SPARQL class guessing still fail
  in both. The cycle used 388 of 400 approved calls (recorded provider
  contexts), so no further Azure run is authorized. See
  [the confirmation](../docs/evaluations/home-simulator-tool-use.md#confirmation-baseline-versus-final-candidate).

- 2026-12-09: Ran the rewritten scenario's first measured cycle under the
  user's 200-model-call approval, using 79 recorded provider contexts (not
  wire counts) over four invocations. The baseline scored 11/15. Candidate
  0108 (unknown-identifier feedback) scored 13/15, and unsupported absence
  claims fell from 3 to 0. Each was one exploratory pass and is not yet
  promoted. A UTC-read-as-local window error and missing use of
  `summary: true` remain. See
  [the evaluation](../docs/evaluations/home-simulator-tool-use.md#rewritten-scenario-first-cycle-2026-12-09).

- 2026-12-09: Revision tickets 0104–0107 are implemented and merged, and code
  review findings are fixed (change and summary series follow measurement
  order). Every simulator start now generates the scenario's dataset
  (`dataset-63277a1f9c35bd64` for the rewritten scenario). Sensor events are
  compact, and watt Power readings carry a derived state. `changes` and
  `summary` modes cover full-day questions. The 15-question manifest is split
  over the morning (7) and evening (8) checkpoints. Everything was verified
  locally without a model. `pnpm test`, `pnpm typecheck` and `pnpm build`
  pass. No Azure call was made: the measured baseline is next and needs
  explicit consent for each invocation.

- 2026-11-25: With explicit approval for another maximum 100 LLM calls,
  appended two grounded questions combining household context/relationships
  and testing a noon forecast. The original ten question/rubric objects are
  unchanged. The separately confirmed twelve-question invocation allowed at
  most 96 calls and scored 9/12: 8/10 original tasks and 1/2 additions.
  Forecast paging passed; a guessed context URI followed by no recovery
  caused an unsupported claim that household records were unavailable.
  Ontology was not called. The audit recorded 33 SDK-converted provider
  contexts and 21 tool dispatches, not independent wire counts. No production
  code changed, no replay advance was needed, both owned services were stopped,
  and no rerun is authorized. See the
  [expanded evaluation](../docs/evaluations/home-simulator-tool-use.md#follow-up-expanded-context-and-forecast-evaluation).
- 2026-11-25: With a new 100-LLM-call ceiling and explicit approval of the
  disclosed 80-call plan, ran one ten-question event-first discovery ablation.
  Only sensor/ontology discovery descriptions changed; the latest-reading
  index and runtime contracts stayed intact. Grounded success was 8/10, all
  four latest-sensor questions passed, and unsupported absence claims were
  0/10. The audit recorded 24 SDK-converted provider contexts and 14 tool
  dispatches (not wire counts). Weather and full-range summaries still failed.
  `pnpm test`, `pnpm typecheck` and `pnpm build` passed. Both owned services
  were stopped; no rerun or confirmation invocation is authorized. See the
  [measured ablation](../docs/evaluations/home-simulator-tool-use.md#follow-up-event-first-discovery-ablation).
- 2026-11-25: Investigated the latest-index discrepancy offline. Captured
  contexts show changed sensor/ontology discovery descriptions, not a missing
  sensor tool or changed system prompt. Replayed all seven empty ontology
  queries read-only; the supplied template instead returns four correct
  bindings on the same dataset. The current index selects payloads identical
  to candidate 3 from all 1,307 visible events; the public sensor adapter
  retains recovery feedback. All 59 focused bridge/index and sensor-tool
  tests pass. No production code, cloud invocation, replay advance or
  external-checkout write was needed. Conclusions and the proposed
  consent-gated description-only ablation are in the
  [consolidated investigation](../docs/evaluations/home-simulator-tool-use.md#discrepancy-investigation-offline).
- 2026-11-25: With a separate 100-model-call ceiling, ran one exploratory
  ten-question pass of the spec 0100 latest-reading-index candidate against
  the same dataset, replay clock and Azure deployment. It scored 2/10 with
  seven unsupported absence claims, versus candidate 3's 21/30 across three
  passes. The audit recorded no `query_sensor_data` dispatches; seven ontology
  lookups returned `no_data`, and the weather query used an older row. The
  latest-index candidate is not promoted; see the
  [consolidated evaluation](../docs/evaluations/home-simulator-tool-use.md).
  The plan was capped at 80 model calls (19 SDK-converted provider-context
  records and nine tool dispatches were recorded; these are not wire counts).
  One exploratory pass is not a confirmation checkpoint. Obtain fresh,
  per-invocation consent before any further Azure evaluation.
- 2026-11-25: The initial execute preflight used `Z` instead of the bridge's
  exact `+00:00` clock spelling and stopped before creating a run file or
  submitting a question. The measured run used the exact bridge clock; no
  submissions were repeated.
