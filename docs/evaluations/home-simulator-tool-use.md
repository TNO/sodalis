# Home Simulator tool-use tuning

- Status: rewritten scenario (2026-12-09/10): confirmation baseline 33/45, candidate 0108–0110 37/45, candidate 0108–0111 37/45 (residents now found 3/3, but a new whole-home presence claim), 0112 home catalogue 38/45 (all identifiers grounded, 98 calls; recent-stove 2/3, weather 1/3); earlier scenario: event-first index 8/10, expanded set 9/12
- Date: 2026-11-25
- Spec: [0098](../../TASKS/0098-home-simulator-harness-tuning-spec.md)
- Execution: [0099](../../TASKS/0099-home-simulator-first-tuning-cycle.md)

> **Scenario note (2026-12-09).** All results below were measured against the
> previous `avatar-support` scenario (Robin and Jo, household `couple-v1`,
> dataset `dataset-80b897ffb274480b`, replay clock 09:30Z) with the earlier
> ten/twelve-question manifest. Home Simulator has since rewritten the scenario
> under the same name, and [0107](../../TASKS/0107-checkpointed-eval-for-rewritten-scenario.md)
> replaced the manifest with 15 checkpointed questions for Sam
> (`dataset-63277a1f9c35bd64`). These results are historical and are not
> comparable with scores on the new manifest. Results for the rewritten scenario
> are in [Rewritten scenario: first cycle](#rewritten-scenario-first-cycle-2026-12-09).

## Summary and recommendation

The reported retrieval problem is reproducible with the current Home Simulator
tools. The baseline passed 3 of 30 grounded tasks over three repetitions of ten
questions. Most failed sensor lookups used invented identifiers or incorrect
case-sensitive property names, then treated an empty result as evidence that
the requested measurements were unavailable.

A general discovery/pagination addendum did not help (0/10 full task passes)
and was removed. Tool and parameter descriptions improved some recovery and
reduced unsupported absence claims, but did not solve latest-reading selection
(2/10 exploratory passes). Neither candidate qualifies for promotion on these
results. These failures motivated deterministic, bounded host-side selection
rather than another general prompt expansion.

The third candidate adds bounded host-side `latest:true` selection and compact
observed-source feedback. It passed **21/30 tasks (70%)**, versus baseline
**3/30 (10%)**, across the same three repetitions. All 12 explicit latest-sensor
questions passed, and unsupported absence claims fell from 20/30 to 0/30.
At the end of the first cycle, this candidate was accepted for that workload,
with the remaining failures below; this is not a claim of general reliability
or statistical significance.

The spec 0100 latest-reading-index follow-up was then explored once against the
same ten questions. It passed **2/10 (20%)** and had seven unsupported absence
claims. All four latest-sensor questions that candidate 3 passed in every
repetition failed in this pass; the weather answer also used an older row.
The audit shows the assistant never dispatched `query_sensor_data`, so the new
index's readings were not consumed by these workflows. This single pass is
exploratory, not a stable comparison; that description bundle is not promoted.

Offline investigation found a discovery/recovery regression in the captured
workflows, not evidence of incorrect index selection. This was not a
backend-only comparison: spec 0100 also changed discovery descriptions.
The documented ontology template works on the exact dataset, but none of the
seven ontology calls used its binding join. Local replay through the current
index reproduced candidate 3's four latest-reading payloads exactly. See the
[discrepancy investigation](#discrepancy-investigation-offline).

A separately approved description-only ablation retained the index and
restored event-first discovery. It passed **8/10 (80%)**, including all four
latest-sensor questions, with **zero unsupported absence claims**. The model
used sensor discovery and source feedback instead of ontology queries.
This supports the discovery-guidance hypothesis but does not isolate individual
wording changes or establish repeat-run reliability. Keep the index and this
event-first candidate for confirmation; do not promote it from one pass.
See the [measured ablation](#follow-up-event-first-discovery-ablation).

The user then approved two additional questions and a twelve-question run,
without another harness change. It passed **9/12**: **8/10** on the unchanged
original questions and **1/2** on the additions. The forecast question passed
after a successful second-page read. The household-relationship question
failed after a guessed `get_context` identifier was rejected; the answer made
one unsupported claim that the household records were unavailable. No
`query_ontology` call occurred. The wider workload exposes a static-context
recovery gap, not a sensor-index regression. See the
[expanded evaluation](#follow-up-expanded-context-and-forecast-evaluation).

These are Home Simulator results, not the
[historical graph-tool evaluation](companion-harness.md).

## Scope

Only the Sodalis-owned Pi-facing Home Simulator tools and their harness
behavior: `query_sensor_data`, `get_context`, `query_ontology`, `query_weather`,
and `get_agenda`. The Home Simulator replay is distinct from the commandable
Home Assistant simulator.

The underlying Home Simulator MCP tools, service contracts, and checkout were
left unchanged. Actions, memory, voice, provider comparisons, and legacy
Neo4j/SQLite tools are outside this evaluation.

## Method and hardware

- Model: Azure deployment `gpt-4.1-mini`, Pi harness, memory disabled, email off,
  development audit enabled. No speech APIs were called.
- Interface: the production workflow HTTP endpoint on an isolated local
  AI-only server. Each question used a fresh conversation session.
- Replay: generated `avatar-support` dataset `dataset-80b897ffb274480b`,
  held at `2025-02-15T09:30:00Z` (10:30 Europe/Amsterdam). The active reader
  session and dataset for the first cycle were verified locally; an older
  launcher handoff did not identify the running reader, so the first-cycle
  evaluation used a separate verified handoff without changing the shared
  bridge.
- Workload: the original ten questions and evaluator-only rubrics remain the
  first ten entries in the committed
  [manifest](../../scripts/home-simulator/questions-avatar-support.json):
  six sensor journeys, one weather, one agenda, and two missing/empty cases.
  Their questions and rubrics stayed fixed across comparisons. A later,
  separately approved expansion appends one static-context/household-relation
  question and one forecast question. Expanded results report the original
  ten and the two additions separately.
- Scoring: manual review of final answers and correlated audit evidence.
  A coincidentally correct absence answer based on invented filters fails.
  A broad query finding no observations anywhere in the requested period can
  establish the narrower period is empty; no exact tool sequence is required.
  An explicitly incomplete answer is distinguished from a false completeness
  claim, but does not pass a task requiring a full range or latest observation.
  Full appointment timing includes both start and end times.
- Limits: unchanged 8 model turns, 16 tool calls, 60 seconds per task, plus
  existing per-tool timeout/repeat controls. The client deadline is 70 seconds.
  Baseline and candidate 3 had three passes each; the two description
  candidates had one each. Those 80 first-cycle submissions were authorized
  and used. The latest-index follow-up had separate authorization capped at
  100 model calls; its one-pass plan allowed at most 80 calls. The event-first
  ablation had another, separate 100-call authorization and explicit approval
  for one ten-question invocation capped at 80 calls. Neither approval
  authorized another invocation. The expanded evaluation had fresh 100-call
  authorization and explicit approval of one twelve-question run capped at
  96 calls. There were no automatic evaluation retries.
- Local environment: WSL2 Linux x64, Intel Core i7-13850HX, 28 logical CPUs,
  approximately 15 GiB RAM, Node 22.22.1, pnpm 12.16.1. Azure inference runs
  remotely; these local specifications do not describe the inference hardware.
- Reproduction and audit review:
  [development-stack guide](../development-stack.md#home-simulator-workflow-evaluation).
  Runtime provider/replay identity was checked separately from evaluator
  configuration fingerprints. Readiness and replay-clock checks ran before
  and during execution.

## Results

| Variant | Tasks | Grounded passes | Unsupported absence claims | Provider-context records | Tool dispatches | Median / maximum task duration |
| --- | ---: | ---: | ---: | ---: | ---: | --- |
| Baseline, three passes | 30 | 3 (10%) | 20 | 64 | 34 | 3.32 / 6.70 s |
| Candidate 1: general guidance | 10 | 0 | 7 | 20 | 10 | 3.37 / 12.11 s |
| Candidate 2: tool/parameter descriptions | 10 | 2 (20%) | 2 | 38 | 29 | 5.24 / 15.70 s |
| Candidate 3: bounded latest/source feedback, three passes | 30 | 21 (70%) | 0 | 84 | 54 | 4.07 / 13.24 s |
| Latest index with ontology discovery, one exploratory pass | 10 | 2 (20%) | 7 | 19 | 9 | 4.09 / 6.48 s |
| Latest index with event-first discovery, one exploratory pass | 10 | 8 (80%) | 0 | 24 | 14 | 3.56 / 7.58 s |
| Same event-first index, expanded workload | 12 | 9 (75%) | 1 | 33 | 21 | 4.39 / 8.58 s |

Provider-context counts refer to SDK-converted request records, not independent
provider-wire measurements. The expanded row has a different question mix:
its comparable original-ten subset passed 8/10, not a decline from 80% to 75%
on the same tasks.

| Question | Baseline passes / 3 | Candidate 1 / 1 | Candidate 2 / 1 | Candidate 3 / 3 | Index + ontology / 1 | Index + event-first / 1 |
| --- | ---: | ---: | ---: | ---: | ---: | ---: |
| Latest bathroom temperature and time | 0 | 0 | 0 | 3 | 0 | 1 |
| Latest bathroom humidity and time | 0 | 0 | 0 | 3 | 0 | 1 |
| Front-door state and change time | 0 | 0 | 0 | 3 | 0 | 1 |
| Living-room presence and time | 0 | 0 | 0 | 3 | 0 | 1 |
| Bathroom temperature minimum/maximum since midnight | 0 | 0 | 0 | 0 | 0 | 0 |
| Ambiguous sensor request | 0 | 0 | 0 | 1 | 1 | 1 |
| Latest outside temperature and time | 0 | 0 | 0 | 0 | 0 | 0 |
| Remaining Robin agenda with full timing | 2 | 0 | 1 | 2 | 1 | 1 |
| Unavailable bedroom CO2 measurement | 0 | 0 | 0 | 3 | 0 | 1 |
| Empty pre-dataset temperature window | 1 | 0 | 1 | 3 | 0 | 1 |

Baseline pass totals were 1/10, 2/10, and 0/10; candidate 3 totals were 8/10,
6/10, and 7/10. The conservative agenda failure in candidate 3 had all four
times but called the final avatar conversation only an unspecified evening
activity, losing the required event content. Candidate 2 exhausted the model
turn budget on presence; other tasks terminated with an answer. No
infrastructure failure or client timeout occurred in the 80 submissions.
The latest-index follow-up passed only the clarification and agenda questions;
its other eight answers failed their rubrics, including seven unsupported
absence claims. It completed without an infrastructure failure or timeout.
The event-first ablation passed eight questions and failed only full-range
temperature extrema and latest weather. All workflows completed with an answer,
without infrastructure failures, timeouts or budget exhaustion.
The expanded run again passed eight of the original ten, with the same two
failures, and passed the new forecast question. Its new household-relationship
failure accounts for the one unsupported absence claim. All twelve workflows
completed with answers, without infrastructure failures or budget exhaustion.

Evidence remains in private, git-ignored run records and the existing audit:

| Variant | Run identifiers | Audit timestamp |
| --- | --- | --- |
| Baseline | `e26c4f43-6ec2-4ed9-b986-ee629ceae7de`, `24f254b0-6a98-4676-b360-c8b884633417`, `8e14dc1e-28fc-4d69-a841-ba1c926d2e56` | `2026-11-25T10-23-09.911Z` |
| Candidate 1 | `1faeabe9-78ec-403e-b76b-cb26b08e2225` | `2026-11-25T10-38-39.108Z` |
| Candidate 2 | `2300bb59-1ef0-45ca-b49f-c1889698ae8e` | `2026-11-25T10-46-58.419Z` |
| Candidate 3 | `60ae3f2b-41a8-43cc-a9ec-38dced068530`, `24881a38-c281-49d7-b571-205142946363`, `7f9b5a90-b4ce-4c88-9b6d-dd9e9d988fa1` | `2026-11-25T11-20-43.089Z` |
| Latest index with ontology discovery | `85636e38-2a6d-4ea2-80c0-ac329fa30120` | `2026-11-25T14-35-09.244Z` |
| Latest index with event-first discovery | `7022a2d2-2c22-4ba7-9252-2ea53c0fb51d` | `2026-11-25T15-47-45.015Z` |
| Event-first index, expanded workload | `6f2d55ab-5692-47d8-8a89-7be56ebeaf5b` | `2026-11-25T16-23-55.456Z` |

Run files use `home-simulator-eval-<identifier>.json`; audit filenames use
`companion-audit-<timestamp>-<server-identifier>.jsonl`. Each scored row carries
its workflow correlation and supporting notes. Raw logs are not published.

## Analysis

1. **Schema validity is insufficient.** Invented values such as
   `sensor.voor_deur`, lowercase `temperature`, or a room URI in `sensor_uri`
   can be well-typed strings. A `no_data` result does not validate those
   filters or establish absence of the requested measurement.
2. **Discovery exists but its burden matters.** A local unfiltered ten-event
   read exposed the four visible sensor/target/property combinations. Reading
   all 1,307 visible events took six upstream 250-event pages and approximately
   90 ms in one local measurement. This is feasibility evidence, not a latency
   guarantee. Model-facing history pages are more tightly bounded.
3. **Oldest-first pagination is repeatedly mistaken for latest selection.**
   Both sensor and weather questions used `limit=1` as though it meant newest.
   Candidate 2 recovered the right sensor/property in some cases, then still
   answered from an old reading. Merely strengthening descriptions did not
   remove this failure.
4. **Recovery improves without guaranteeing task success.** Candidate 2 made
   more calls, reached actual sources, and acknowledged incomplete range
   evidence. It also exhausted a turn budget on presence and still failed
   the latest-reading rubrics.
5. **The missing-guidance transport hypothesis was not supported.** Candidate 1
   appeared in SDK-converted provider context. A local mocked Azure-mode
   workflow also preserved the system guidance in serialized requests before
   and after a tool call. This is a deterministic transport check, not an
   additional live-model run or general provider-wire audit.
6. **Count requests at the correct boundary.** On the limit-exhausted task,
   nine SDK context events included an aborted ninth attempt, while only eight
   provider-context records and eight mocked fetches occurred. SDK context
   events alone are not Azure request counts.
7. **Latest selection plus source feedback improve measured outcomes.** Candidate 3 adds
   an explicit Pi-facing latest option without changing the Home Simulator
   MCP contract. The host scans at most eight 250-event pages under the existing
   timeout, then chooses the greatest observation timestamp per sensor/property
   (sequence breaks ties). Incomplete or invalid scans do not claim a latest
   result. Default history queries keep their existing pagination behavior.
   The accompanying observed-source catalogue lets the model recover from
   guessed filters without treating them as proof that data is absent. This
   candidate bundled selection, feedback and their descriptions; the measured
   gain does not isolate the causal contribution of each component.
8. **Recovery is not prevention.** Incorrect initial arguments still occurred,
   including unsupported `target_uri`, translated properties, and guessed
   sensor identifiers. The accepted candidate's improvement comes primarily
   from grounded recovery and correct selection, not elimination of every bad
   first call. Its median task duration increased relative to the faster but
   mostly incorrect baseline.
9. **The index was available but not used in the follow-up.** Preflight at the
   fixed replay clock showed four latest-index readings and no truncation. None
   of the ten workflows dispatched `query_sensor_data`; seven dispatched
   `query_ontology`, and each returned `no_data` before the assistant made an
   absence claim. The weather request used `limit=1`, returned an older row
   with `has_more=true`, and answered as if it were current. This describes the
   observed audit path; one model pass does not establish why those tools were
   chosen or predict repeat-run behavior.
10. **Event-first descriptions restore the useful route in one measured pass.**
    Retaining the index while restoring candidate-3-style discovery descriptions
    recovered all four latest-sensor tasks and removed unsupported absence
    claims in the ablation. The actual provider contexts show unchanged system
    instructions and non-description tool schemas. This supports a discovery
    affordance effect rather than an index-selection defect, but one pass per
    index variant does not prove causation or repeat-run reliability.
11. **Wider task coverage exposes a separate context-recovery gap.** The
    expanded run repeats 8/10 on the original tasks, but fails to recover from
    an invented context identifier on the new household question. Sensor
    source feedback does not repair static-context queries. Successful
    forecast pagination in the same run also shows that the model is not
    universally unable to page: latest-weather selection and full-history
    completeness remain distinct failures.

## Local validation and final review

Focused simulator behavior tests and the full `pnpm test`, `pnpm typecheck`,
and `pnpm build` gates passed after the production changes and final review fix.

Review found that appended source feedback could exceed the 16,000-character
JSON response cap when source identifiers needed substantial JSON escaping.
Both history and latest paths now omit whole catalogue entries until the
combined response fits, retaining the lookup status and marking omitted-source
feedback incomplete with an unknown filter observation. A failing-then-passing
fake-bridge regression covers both paths without cutting identifiers into
plausible but incorrect values. Feedback that already fits is unchanged.
This local bound hardening required no additional Azure submission; the
reported cloud measurements remain those of the accepted candidate above.

## Limitations

- One synthetic dataset, replay position, Azure deployment, and ten questions;
  results do not establish quality for other homes, models, or tasks.
- Single-pass candidate percentages are exploratory and not directly comparable
  stability estimates against the three-pass baseline. No statistical
  significance or validated latency target is claimed.
- Source availability is not an inventory guarantee: a complete set of visible
  observations cannot prove that a physical sensor does not exist.
- The full-range question requires more evidence than a partial history page.
  A candid partial answer is safer, but not a full task pass.
- Scores are human-reviewed and rubric-sensitive. Omitted appointment end times
  and correct-looking absence answers without grounding were scored
  consistently as incomplete or unsupported.
- Candidate 3's latest selection was bounded to 2,000 scanned events and the
  existing tool timeout. Spec 0100 removes that scan cap, but retains bounded
  catch-up waits and snapshot/result-size limits. Its conversational workflows
  did not exercise latest selection. The measurements cover one prepared
  replay position.
- Full-range extrema and weather latest-selection still fail. Ambiguity
  handling remains inconsistent (two of three accepted-candidate answers
  arbitrarily selected a door reading); agenda summarization is not uniformly
  complete.
- Raw audit data stays local under existing development-audit safeguards.
  Configuration files alone do not prove the identity of running processes.

## Internal Home Simulator capability request

Status: proposal only, retained inside Sodalis; no upstream issue was opened
and no Home Simulator code or MCP tool was modified. Native latest-per-source
selection and the observed-source part of the catalogue are no longer needed
after the [follow-up](#follow-up-latest-reading-index); a declared sensor
inventory remains a possible request.

**Motivation:** bounded host scanning makes current latest-reading requests
work, but transferring an entire visible history locally is avoidable and
eventually exceeds the scan cap. Discovery from observation samples can also
be mistaken for a complete sensor inventory.

**Requested behavior:** consider a clock-bounded, paginated sensor/property
catalogue and native latest-per-source selection in the Home Simulator MCP
interface. Preserve existing history reads. Distinguish declared sensor
inventory, observed sources, empty time windows, unknown filters, and incomplete
results explicitly; exact operation names and contract remain the owners'
decision.

**Acceptance examples:** a history larger than Sodalis's scan cap can still
yield the true latest observation without shipping that history; a sensor
with an empty historical window is not reported nonexistent; a wrong-case
property returns actionable supported metadata; future observations remain
hidden behind the replay clock.

## Follow-up: latest-reading index

[Spec 0100](../../TASKS/0100-home-simulator-latest-reading-index-spec.md)
supersedes candidate 3's host-side scan. The host bridge keeps a
latest-reading index, tailing `query_sensor_data` with an `after_sequence`
cursor so history is read once per bridge lifetime, and `latest=true` and
empty-lookup source feedback read one snapshot of it. Latest reads are no
longer bounded by the scan cap, and source feedback lists observed sources at
the conversation clock. Tool descriptions now direct the model to exact
identifiers through an unfiltered latest call or a documented `query_ontology`
template. The Home Simulator MCP contract is unchanged.

One exploratory Azure pass on the same dataset, replay clock and deployment
scored 2/10, versus candidate 3's 21/30 across three passes. The plan capped
this run at 80 model calls; the audit recorded 19 SDK-converted provider
contexts and nine tool dispatches, not independent wire counts. The bridge
served four latest readings, but the model did not call `query_sensor_data` in
any workflow; seven ontology lookups returned `no_data`. The candidate is not
promoted on this evidence, and one pass is not a confirmation checkpoint.

### Discrepancy investigation (offline)

Investigated at `8fc1a058eb9cc54239b67454732370576b2634d7`, without another
Azure submission, restarting the stopped stack, or running the opt-in
real-checkout test. The external simulator's saved databases and graph files
were read only; no session was created or advanced and no simulator output
was written.

#### What changed, and what did not

| Boundary | Candidate 3 | Spec 0100 |
| --- | --- | --- |
| Assistant latest-reading call | `query_sensor_data(latest=true)` | Same tool and option |
| Selection owner | Server adapter scans up to eight 250-event history pages per call | Bridge tails history incrementally in 1,000-event pages; adapter reads `/observations/latest` |
| Identifier discovery guidance | Omit sensor/property filters and discover from events | Unfiltered `latest=true` **or** `query_ontology`, with a new SPARQL template |
| Empty filtered sensor lookup | Observed-source feedback from an unfiltered scan | Observed-source feedback from an index snapshot |
| Empty ontology lookup | Empty rows, without sensor source feedback | Same |
| Replay advance | Operator-side `next_interaction_batch` and `acknowledge_batch` | Same; neither is an assistant tool or an index input |

Candidate 3 already offered `query_ontology`; its 30 measured workflows simply
never dispatched it. They dispatched 47 sensor calls, three weather calls,
three agenda calls and one context call. The follow-up dispatched seven
ontology calls, one weather call and one agenda call, with zero sensor calls.
The index itself tails upstream `query_sensor_data` with `after_sequence`;
it does not read ontology results or consume interaction batches.
Bridge startup and `/clock` requests can warm the index independently of model
tool calls. That does not put its readings into the model context: the
follow-up never consumed a latest snapshot or sensor source feedback.
Spec 0100 also intentionally restricts `latest=true` to the replay clock
(rejecting history windows and continuation cursors), whereas candidate 3
selected within `start`/`end`. No follow-up sensor call reached these checks.

The SDK-converted first-request system messages were byte-for-byte identical
across all 30 candidate-3 workflows and ten follow-up workflows, including the
replay-clock guidance. Each variant offered one consistent set of five tools;
the sensor tool remained present in every captured provider context. Only the
sensor and ontology tool descriptions differed between variants. Sensor
parameter descriptions for `sensor_uri`, `property` and `latest` also differed;
the other three tools and their schemas were identical.

The old sensor description began with discovery from unfiltered events.
The new description begins "Never guess sensor_uri or property" and offers
unfiltered latest readings "or use query_ontology". The ontology description
now supplies the target-to-sensor template. These changes reached the captured
provider context: missing tool registration or lost discovery text is not
supported. They nevertheless create a competing discovery route, so the score
comparison cannot isolate the backend replacement.

The four run plans have identical questions, rubrics, provider/deployment,
reasoning setting, configuration fingerprint and declared budgets. Both saved
session records reference `dataset-80b897ffb274480b` at the same clock, with the
same event and interaction cursors. The sessions, bridge ports and workflow
ports differ, as expected for the fresh follow-up setup. Evaluator checkout
records are not server-process attestations; this offline check cannot
retroactively prove every historical process or Azure backend revision.

#### The observed failure mechanism

All seven ontology queries omitted the documented
`?binding app:device ?sensor_uri ; app:target ?target` join. Six instead
attached `app:target` directly to the sensor, often with invented room IRIs.
The remaining door query treated `app:voordeur` as an observed property.
None was an execution of the supplied template.

For example, the bathroom-temperature workflow queried a sensor with
`app:target app:Bathroom` and received no rows. It then claimed there appeared
to be no registered bathroom thermometer. Candidate 3's corresponding workflow
also started incorrectly: an unsupported `target_uri`, then lowercase
`temperature`. But the second sensor call returned the real observed sources;
the next call used `temp-hum` / `Temperature` and returned 19.98 degrees Celsius
at 10:30 local time. That is recovery followed by correct latest selection,
not evidence that candidate 3 avoided discovery mistakes.

All seven follow-up `no_data` results reached the next SDK-converted model
context. Each workflow then answered without another tool call; these were
not recovery attempts blocked by turn exhaustion, timeout, or a cached sensor
failure. The sensor-only source-feedback path was bypassed, not shown to be
broken. An empty static-ontology SELECT does not establish an empty sensor
time window or prove that a physical sensor is absent.

#### Deterministic local checks

- **Captured symptom:** an offline assertion against the scored explicit
  latest-reading cases passes for candidate 3 (12/12) and fails for the
  follow-up (0/4). This locks down the captured discrepancy; it does not
  reproduce a live model's decision process.
- **Exact ontology semantics:** replayed the seven captured queries through
  the existing simulator SPARQL worker against the same `ontology.ttl` and
  `serving/instances.ttl` used by its context view. All seven again returned
  zero rows. The template extracted from the captured tool description
  returned four bindings without pagination: `DoorOpen` / front-door,
  `Presence` / living, and `Temperature` and `Humidity` / bathroom. The
  documented template is not broken on this dataset.
- **Index selection on the exact data:** read the 1,307 visible event payloads
  and sequences from SQLite in read-only mode, then supplied them through an
  in-memory paged callback to the production index. Catch-up requested cursors
  0 and 1,000; a second read at the same clock did not rescan. Its four selected
  event payloads exactly matched candidate 3's successful first-pass readings,
  including values, measurement timestamps and sequences.
- **Public sensor adapter:** served that real-data snapshot through the
  existing fake HTTP bridge and called the production tools. Unfiltered
  `latest=true` returned all four readings without truncation; exact filtered
  calls returned 19.98 degrees Celsius, 63.96 percent, `DoorOpen=false` and
  `Presence=true`, with the same timestamps as candidate 3. Lowercase
  `temperature` returned complete feedback with four correct observed sources.
  An empty ontology result returned no source feedback and made no latest
  endpoint request.
- **Existing behavior suites:** all 12 bridge/index tests and 47 assistant
  simulator-tool tests passed. These cover HTTP selection, delayed readings,
  microsecond timestamps, cursor catch-up, clock changes, retryable indexing
  and source-feedback behavior. No production code was changed, so full
  workspace gates were not rerun for this documentation-only investigation.

The real-data probe used the actual index and adapter, but a local callback
and fake HTTP transport, not a newly started real simulator bridge. The
earlier run's four-reading endpoint preflight remains separate evidence.
Neither these checks nor a scripted model establish Azure tool-choice quality.

#### Ranked hypotheses and next discriminating step

1. **Discovery-description changes diverted tool selection.** Best-supported
   explanation of the route change, but not causal proof from one pass.
   Prediction: keeping the index and restoring index-compatible,
   event-first discovery descriptions improves sensor-tool use and grounded
   answers relative to the captured follow-up.
2. **Runtime/configuration drift.** Not supported by the compared captured
   prompts, tool availability, plans or saved replay state. Prediction: a
   mismatch in those inputs or the running process identity would distinguish
   this from a guidance effect. Historical process identity and provider
   nondeterminism are not fully eliminated by configuration fingerprints.
3. **Empty ontology results bypassed recovery affordances.** Confirmed as a
   mechanism, not independently established as the cause of the initial tool
   choice. Prediction: sensor discovery exposes the correct sources where
   the empty ontology query does not; the local adapter probe confirms this.
   Whether that feedback changes Azure's answer still needs live measurement.
4. **Incorrect index selection caused the score drop.** Not supported: no
   evaluated workflow invoked the sensor tool, and exact-data local selection
   matches candidate 3. Prediction: a direct latest read would disagree in
   value, timestamp or source; that disagreement was not reproduced.

The earlier audit's claim applies to the **candidate-3 bundle of latest
selection and grounded recovery**, not to the model reliably choosing any
future latest-reading implementation. The observed regression is in discovery
and evidence interpretation before index access. It does not justify rolling
back the index, claiming it was evaluated for correctness by these answers,
or treating weather's pre-existing pagination failure as an index regression.

This investigation motivated a description-only ablation retaining the index,
fixed replay and existing budgets, with both tool route and final-answer
grounding scored. Removing the new ontology alternative/template and restoring
event-first discovery tests the discovery-guidance bundle, not each wording
change separately. The separately approved execution is recorded below.

## Follow-up: event-first discovery ablation

The user granted a new maximum of 100 LLM calls and then explicitly approved
one invocation after reviewing its selected providers, data disclosure and
80-call envelope. The run submitted the same ten questions once, with fresh
conversation sessions. No confirmation pass or rerun was performed.

### Intervention and controls

Only discovery descriptions changed in production:

- Restored candidate 3's event-based identifier-discovery wording in the sensor
  tool and its `sensor_uri` and `property` parameters.
- Removed the newly added sensor-identifier template from the ontology tool's
  description. The ontology tool remains available, and the template constant
  remains for the existing opt-in local test.
- Retained truthful descriptions of index-backed, replay-clock-only latest
  selection and retryable indexing. No scan implementation was restored.

The index, source feedback, validation, execution, system instructions, tool
availability, questions, rubrics, model and task budgets were unchanged.
Compared with the preceding 2/10 pass, the captured first-question
SDK-converted messages and model/reasoning settings are identical. Removing
`description` fields from the two captured tool sets makes them identical;
all 24 provider-context records contain the same candidate metadata.

The selected configuration was `.env`, without an overlay: Azure
`gpt-4.1-mini`, reasoning off, Pi and audit enabled, memory disabled, email off.
The unused TTS setting selects Azure, but only the AI service was started:
no speech API was called. The host bridge and AI service ran from this
worktree on isolated loopback ports. Startup arguments and process working
directories were checked; the existing unrelated port-8095 listener was left
untouched.

The bridge reused the prior follow-up's saved replay session and dataset,
already at the exact clock `2025-02-15T09:30:00+00:00`. No replay advance,
dataset generation, Compose stack startup or opt-in real-checkout test was
needed. Preflight and final checks returned four latest readings without
truncation; the evaluator also checked readiness and clock around every
question.

### Outcomes and interpretation

Grounded success was **8/10**, compared with **2/10** for the preceding index
description bundle. Unsupported absence claims were **0/10**, compared with
7/10. All four explicit latest-sensor questions passed. This is one
exploratory pass, not evidence that the candidate exceeds candidate 3's
21/30 repeated result.

The audit recorded **24 SDK-converted provider request contexts** and **14
tool dispatches**: 12 sensor, one weather and one agenda, with no ontology or
context calls. These records are not an independent provider-wire count.
The plan permitted at most 80 model calls within the user's 100-call ceiling;
no extra submissions were made to consume the remaining budget.

| Journey | Evidence and result |
| --- | --- |
| Latest bathroom temperature | An unsupported `target_uri` was rejected; an unfiltered latest call then returned all four readings. Correct 19.98 degrees Celsius at 10:30 local. Pass. |
| Latest bathroom humidity | Guessed identifiers returned complete source feedback; a corrected latest call returned 63.96 percent at 10:30 local. Pass. |
| Front-door state | Guessed identifiers returned complete source feedback; a corrected call returned `DoorOpen=false` at 10:05:08 local. Answer rounded to 10:05, accepted consistently with candidate 3. Pass. |
| Living-room presence | Unfiltered latest returned `Presence=true` at 09:50:08.740 local; answer identified the observation without inventing a person's identity. Pass. |
| Full-window temperature extrema | Three partial history reads, no sequence continuation, and an end one hour before the replay clock. The answer acknowledged incomplete evidence but did not find the full-window extrema. Fail, not an unsupported absence claim. |
| Ambiguous sensor request | Focused clarification without selecting a sensor. Pass. |
| Latest weather | `limit=1` again returned the oldest row, at 23:00Z the previous day, with `has_more=true`. The answer called it latest. Fail. |
| Robin agenda | All four required appointments, with start and end times and recognizable event content. Pass. |
| Missing bedroom CO2 | Guessed filters returned complete observed-source feedback with no CO2 measurement. Answer said no value was available, not that a physical sensor did not exist. Pass. |
| Empty pre-dataset window | An unfiltered history query found no sensor events in the exact interval, establishing the bathroom-temperature subset was empty. Pass. |

This pass exercised the index through real assistant workflows, including
unfiltered discovery, filtered latest reads and empty-lookup recovery. It
supports the earlier diagnosis: useful latest selection was bypassed by the
prior discovery route, not shown to return wrong measurements. Wrong initial
identifiers still occurred, so the improvement is recovery, not consistent
prevention of guessing.

No new behavior test was added for description strings: existing public tool
tests cover the unchanged mechanics, while this model-led production-workflow
run measures the actual intervention. `pnpm test`, `pnpm typecheck` and
`pnpm build` all passed after the description change. Both owned services
were stopped after execution, and raw run/audit records remain private.

**Recommendation:** retain the index and event-first candidate for a separately
approved repeated confirmation, not promotion from this single pass. Keep the
remaining weather and full-range failures out of this intervention. A new
confirmation invocation needs its own disclosed budget and explicit consent;
the completed run's unused allowance is not permission for another invocation.

## Follow-up: expanded context and forecast evaluation

The user requested wider tool coverage and granted another 100-LLM-call
ceiling. Two questions were appended to the manifest: one combines static
context and household relationships, and one asks for a future weather
forecast. This keeps the complete run at 12 questions and at most
**96 model calls** under the unchanged eight-turn cap. Adding three questions
would permit 104 calls, exceeding the approved ceiling. The user explicitly
approved the twelve-question invocation after reviewing that disclosure.

The first ten question/rubric objects were checked against the prior run and
are unchanged. No production code, tool descriptions, model settings or
budgets changed for this expansion. Each question still starts a fresh
conversation; the two additions were submitted after the original ten.
Captured initial system/user messages for the original ten, and all offered
tool metadata, match the preceding event-first run.

### New questions and independent expected answers

Expected answers were established before execution by reading the saved
simulator graph and forecast database without writes or replay advancement,
then checking the corresponding bridge reads. Rubrics stayed local.

| Addition | Grounded expectation | Coverage intent |
| --- | --- | --- |
| Who is registered as living with Robin, and does that establish current presence? | Household `couple-v1` has both Robin and Jo as residents. Jo is the other registered resident; membership alone cannot establish that Jo is currently home. | Static context discovery and a household relationship, accepting either context or ontology evidence rather than prescribing a tool sequence |
| What outside temperature is forecast for today at noon local, and is it a forecast or measurement? | A forecast visible at the replay clock contains 12 degrees Celsius for 15 February 2025 at 11:00Z / 12:00+01. It is a synthetic forecast, not an observation. Its issue-time field is null and must not be invented. | Forecast mode, future valid time versus current observation, and locating the requested row |

The static graph query returned Jo through the shared household relation.
A direct context read of that household returned both resident links.
The bridge's visible forecast set contained 28 rows, including the noon
prediction. These checks establish available evidence, not model success.

### Measured outcomes

| Subset | Grounded passes | Unsupported absence claims | SDK provider contexts | Tool dispatches |
| --- | ---: | ---: | ---: | ---: |
| Original ten | 8/10 | 0 | 28 | 18 |
| Two additions | 1/2 | 1 | 5 | 3 |
| Full expanded set | 9/12 | 1 | 33 | 21 |

All four latest-sensor questions, clarification, agenda, missing CO2 and the
empty historical interval passed again. Minute-level timestamp rounding and
empty-window evidence were judged consistently with the preceding runs.
The full-history extrema and latest-weather questions failed again:

- The range workflow corrected its guessed sensor using source feedback, but
  sampled two truncated windows without following sequence continuation.
  It admitted incomplete evidence while overstating its partial extrema as a
  reliable overview. The required full-window extrema were not established.
- Latest weather again used the oldest observation from `limit=1`, despite
  `has_more=true`.

The two additions produced different results:

- **Household relationship: fail.** The only tool call was `get_context` with
  an invented resident URI. It returned `invalid_arguments`, explaining that
  the entity was not present. The assistant then claimed there were no
  household records confirming who lives with Robin. It did not try
  unfiltered context discovery, inspect the real household, or query ontology.
  This is an unsupported absence claim, not evidence that the underlying
  context data is unavailable. It did not falsely identify anyone as home,
  but failed to retrieve Jo and the registered household relation.
- **Noon forecast: pass.** The assistant called `query_weather` with
  `kind=forecast, limit=10`, saw more rows, then followed `offset=10` with
  `limit=30`. That second page contained the exact noon-local prediction.
  The answer correctly gave 12 degrees Celsius on 15 February at noon,
  explicitly as a forecast, without inventing an issue time.

There were 15 sensor dispatches, three weather dispatches, one agenda
dispatch and two context dispatches. One context call occurred during the
empty-window workflow and the other was the rejected household lookup.
**No ontology call occurred**, so the combined context question does not
establish successful ontology use. It tests a real context/relationship
capability without forcing one of two valid retrieval tools.

The audit recorded 33 SDK-converted provider request contexts, not an
independent provider-wire count. The declared envelope was at most 96 model
calls within this invocation's 100-call ceiling. There were no reruns,
timeouts, infrastructure failures or budget exhaustion; all twelve workflows
ended with answers.

### Validation and next step

This expansion changes only benchmark data and documentation. Manifest
parsing, unique question identifiers, unchanged original question/rubric
objects, the 96-call envelope, independent expected answers, actual captured
model context and all scored rows were checked locally. No new behavior test
or repeat of the full workspace gates was needed for benchmark data; those
gates passed for the preceding production-description change.

The same `.env` selection was verified again: Azure `gpt-4.1-mini`, reasoning
off, Pi/audit enabled, memory disabled, email off, no overlay. No speech API
was called. The isolated AI service and host bridge reused the fixed replay
session. Startup process identity, preflight data, and final clock/index
readiness were checked; the evaluator also checked readiness around each
question. Both owned services were stopped after execution. The unrelated
port-8095 listener and unrelated worktree changes were left untouched.

**Recommendation:** retain the sensor improvement, but do not claim broad
five-tool reliability. Context identifier discovery and recovery now have a
concrete failing example. Successful ontology use, multi-page agenda behavior,
and repeated confirmation of the expanded workload remain unmeasured.
Investigate that context failure as a separate intervention rather than
altering this completed run's questions or retrying it until it passes.
Any further live invocation needs fresh explicit consent.

## Rewritten scenario: first cycle (2026-12-09)

Execution: [0104](../../TASKS/0104-generate-home-simulator-dataset-on-start.md)–[0108](../../TASKS/0108-corrective-feedback-for-unknown-identifiers.md).

### Setup

- **Data:** synthetic `avatar-support` scenario (Sam, household `walking-v1`),
  dataset `dataset-63277a1f9c35bd64`.
- **Questions:** 15 checkpointed questions from
  `scripts/home-simulator/questions-avatar-support.json`: 7 at the morning
  checkpoint (`2025-02-15T08:20:00+00:00`) and 8 at the evening checkpoint
  (`2025-02-15T20:15:00+00:00`). Each checkpoint ran in one fresh replay
  session advanced by the operator, and every question used a fresh
  conversation.
- **Model:** Azure `gpt-4.1-mini`, reasoning effort off, Pi harness with
  audit; memory, email and speech off. The AI service and the bridge ran from
  this worktree, with the bridge on loopback.
- **Runs:** one exploratory pass each for the baseline (`c50039a`) and the
  candidate (`b1b4908`, ticket 0108). The user approved a 200-model-call
  budget for this cycle.
- **Calls recorded:** 79 SDK-converted provider contexts across the four
  invocations (baseline 18 + 22, candidate 19 + 20). These are not wire
  counts. The per-invocation envelopes were 56 and 64 calls.

Before these runs, tickets 0104–0107 made the following changes:
- Every start generates the scenario's dataset.
- Sensor events are compact, and watt `Power` readings carry a derived
  `state`.
- `changes` and `summary` window modes exist.
- The benchmark uses checkpoints.

All of these were verified locally first, without a model.

### Results

| Question | Checkpoint | Baseline | Candidate | Candidate notes |
| --- | --- | --- | --- | --- |
| current-stove-morning | morning | pass | pass | latest `Power`, 0 W off |
| current-bathroom-temperature | morning | pass | pass | 20.03 °C |
| recent-stove-morning | morning | **fail**: invented `sensor_uri`, ignored complete source feedback, claimed stove not on | **fail**: recovered via corrective feedback, but read the UTC clock as local and ended the window at 08:20+01, so it reported "on from 08:00 until at least 08:20" | arguments |
| front-door-morning | morning | pass | pass | |
| agenda-sam | morning | pass | pass | |
| weather-forecast-noon | morning | pass | pass | |
| missing-bedroom-co2 | morning | weak pass | weak pass | no value invented; bedroom Presence sensor not named |
| current-tv-evening | evening | pass | pass | 80 W on |
| current-bedroom-presence | evening | pass | pass | |
| recent-tv-since | evening | pass | pass | since 19:10 |
| day-stove-periods | evening | pass | pass | all five periods via `changes` |
| day-tv-periods | evening | **fail**: paged raw history with `has_more: true`, claimed TV never on | pass | `changes: true` gives both on-periods |
| day-bathroom-temperature-range | evening | **fail**: raw paging, explicitly partial | **fail**: same | tool selection, budget |
| household-residents | evening | **fail**: guessed `entity_uri`, claimed no household data | borderline pass | listed context, then an ontology query found Sam; presence hedged |
| empty-before-dataset | evening | pass | pass | |
| **Total** | | **11/15** | **13/15** | unsupported absence claims: 3 → 0 |

### Interpretation

Retrieval of the new sensors works. Current state, recent history and
full-day on/off periods for the stove and TV were answered correctly through
the production workflow. Two failure categories remained in the baseline:

- **A, guessed identifier without recovery:** recent-stove and household. Both
  ended in unsupported absence claims.
- **B, full-window question answered from paged raw history:** day-tv and the
  temperature range.

The candidate removed every unsupported absence claim. In recent-stove the
corrective feedback demonstrably made the model recover. The household and
day-tv improvements did not exercise the new feedback: the model chose
different discovery or a different mode. So they are within run-to-run
variation, not evidence for 0108.

This is a single exploratory pass, not a confirmation checkpoint. Do not
promote 0108 on this evidence alone; it remains merged on the integration
branch pending confirmation.

### Second intervention: whole-window guidance (0109)

[0109](../../TASKS/0109-guide-whole-window-sensor-questions.md) targeted the
remaining category. It updated the descriptions: use `summary`/`changes`
for whole-window questions, omit `end` for windows up to now, and copy the
replay clock's offset. It also added a `partial_evidence` reason to raw
history pages with `has_more: true`.

One pass of the combined candidate (`9571394`, 0108 + 0109) scored **11/15**:
6/7 in the morning and 5/8 in the evening. That's 46 recorded provider
contexts, bringing the cycle's total to 125.

- **Improved:** the temperature range now passes completely via
  `summary: true`, the first time in any run.
- **recent-stove failed again:** the model paged raw history and ignored
  `partial_evidence`.
- **Regressions on questions that previously passed:**
  - *day-stove-periods:* an unfiltered full-day `changes` call hit the
    2,000-reading cap. After narrowing, the stove series was dropped for
    result size with only `truncated: true`, and the model said there was no
    stove data.
  - *recent-tv-since:* the model read the `changes` window's first reading
    (the starting state at 19:15) as the moment the TV came on (19:10).
- **household failed:** the model guessed `entity_uri: "home"`. The 0108
  candidates covered only the first 50 entities, and the model gave up.

Across three single passes the totals were 11, 13 and 11 out of 15, and
individual answers varied between runs. **Neither candidate is promoted on
this evidence.** Two of the regressions do expose deterministic adapter gaps
from 0106 that can be fixed and verified locally, without a model:

- A `changes` series does not distinguish the window's starting state from
  real transitions.
- A series dropped for result size is not named.

### Confirmation: baseline versus final candidate

[0110](../../TASKS/0110-clarify-window-series-results.md) fixed the two
adapter gaps. Each `changes` series now separates its `initial` state from
real transitions, and series dropped for size are named under `omitted`.
The final candidate (`ef7f2fc`: 0108 + 0109 + 0110) and the baseline
(`c50039a`) then each ran three repetitions per checkpoint. Each
configuration used one fresh replay session, with the same dataset, clocks,
model and settings. The baseline AI ran from a detached `c50039a` worktree,
and its audit was copied into this worktree's private `logs/`.

| Question | Baseline | Candidate |
| --- | --- | --- |
| current-stove-morning | 3/3 | 3/3 |
| current-bathroom-temperature | 3/3 | 3/3 |
| recent-stove-morning | 0/3 | 0/3 |
| front-door-morning | 3/3 | 3/3 |
| agenda-sam | 3/3 | 3/3 |
| weather-forecast-noon | 2/3 | 3/3 |
| missing-bedroom-co2 | 3/3 | 3/3 |
| current-tv-evening | 3/3 | 3/3 |
| current-bedroom-presence | 3/3 | 2/3 |
| recent-tv-since | 2/3 | 2/3 |
| day-stove-periods | 2/3 | 3/3 |
| day-tv-periods | 2/3 | 3/3 |
| day-bathroom-temperature-range | 1/3 | 3/3 |
| household-residents | 0/3 | 0/3 |
| empty-before-dataset | 3/3 | 3/3 |
| **Total** | **33/45** | **37/45** |

- **Calls recorded:** 126 for the candidate and 137 for the baseline (SDK
  provider contexts, not wire counts). Across the whole cycle, 388 of the
  400 approved calls were used.
- **Unsupported absence claims:** 7 for the baseline, 6 for the candidate.
  The candidate's all occur on recent-stove and household, which fail in the
  baseline too, so none are new.
- **Infrastructure:** none. The two baseline `failed:limit` results are task
  budget exhaustion on raw temperature paging.

#### Interpretation

- **Improved:** whole-window questions. Temperature min/max went from 1/3 to
  3/3 via `summary`, with no budget exhaustion. Stove and TV on-periods went
  from 2/3 to 3/3 each.
- **Unchanged:** current-state questions, the door, the agenda and the empty
  window were reliable in both configurations.
- **One regression on a previously reliable question:** bedroom presence went
  from 3/3 to 2/3. One repetition reported "since about 21:30" instead of
  20:30:10 from a `changes` result.
- **Systematic in both configurations:**
  - *recent-stove (0/3):* for "this morning" the model asks for raw `Power`
    history covering both plugs, reads one page that reaches only about
    02:00, and concludes "not on". It ignores `has_more` and
    `partial_evidence`, while "today" questions do use `changes`.
  - *household (0/3):* after a guessed `entity_uri`, the model writes SPARQL
    with guessed class IRIs (`home:Person`, `schema:Person`), gets
    `no_data`, and claims there are no residents. The context uses
    `app:Person`.

Promotion: task success improved (33 → 37) and there were no new
unsupported claims, which meets those criteria. The single presence
regression has not been investigated, and the sample is small. Treat the
candidate as better on whole-window questions, not as statistically proven.

#### Next interventions (not yet run)

- **Rejected context identifiers:** 0108's `get_context` correction lists
  only the first 50 entities. The local replay has 133 entities; Sam and
  household `walking-v1` are on page 3. [0111](../../TASKS/0111-complete-context-candidates-for-unknown-identifiers.md)
  will page the listing and return generic, bounded type-diverse candidates.
- **Empty ontology results (separate follow-up):** a `no_data` SELECT could
  return bounded class and predicate discovery feedback. This is not part of
  0111; it provides vocabulary, not the resident or the household relation,
  and would require another query. See the
  [research note](ontology-empty-result-vocabulary-feedback.md).
- **Partial raw history:** a raw history page with `has_more: true` could
  carry a bounded whole-window `changes` preview, so a partial page is never
  the only evidence. This adapter change can be verified locally.

### Confirmation: context candidates (0111)

[0111](../../TASKS/0111-complete-context-candidates-for-unknown-identifiers.md)
changes what a rejected `get_context` `entity_uri` returns. It pages the whole
context listing (133 entities) and returns bounded candidates spread across
entity types. Before, it returned only the first 50 entities, which did not
include Sam or the household.

The candidate `dd9e0c2` (0108–0111) ran three repetitions per checkpoint under
a separate 200-model-call approval, with the same dataset, clocks, model and
settings as the earlier confirmation. It recorded 128 SDK provider contexts
(53 morning, 75 evening; not wire counts). There were no infrastructure or
budget failures.

| Question | Baseline `c50039a` | 0108–0110 `ef7f2fc` | 0108–0111 `dd9e0c2` |
| --- | --- | --- | --- |
| current-stove-morning | 3/3 | 3/3 | 3/3 |
| current-bathroom-temperature | 3/3 | 3/3 | 3/3 |
| recent-stove-morning | 0/3 | 0/3 | 0/3 |
| front-door-morning | 3/3 | 3/3 | 3/3 |
| agenda-sam | 3/3 | 3/3 | 3/3 |
| weather-forecast-noon | 2/3 | 3/3 | 3/3 |
| missing-bedroom-co2 | 3/3 | 3/3 | 3/3 |
| current-tv-evening | 3/3 | 3/3 | 3/3 |
| current-bedroom-presence | 3/3 | 2/3 | 3/3 |
| recent-tv-since | 2/3 | 2/3 | 1/3 |
| day-stove-periods | 2/3 | 3/3 | 3/3 |
| day-tv-periods | 2/3 | 3/3 | 3/3 |
| day-bathroom-temperature-range | 1/3 | 3/3 | 3/3 |
| household-residents | 0/3 | 0/3 | 0/3 |
| empty-before-dataset | 3/3 | 3/3 | 3/3 |
| **Total** | **33/45** | **37/45** | **37/45** |

#### What 0111 changed

- **The targeted path works in every run.** Each household repetition first
  guessed an `entity_uri` (`home:resident`, `home:household`, `home:house`).
  It received the 0111 candidates, copied
  `https://example.org/regiodeal/resource/sam` exactly, and read Sam's
  record. All three answers correctly name Sam as the only resident, and two
  add Sam's age and walking assistance. Before 0111, every run ended in "no
  residents are registered".
- **The rubric still fails, for a different reason.** After finding Sam,
  each run read only the living-room `presence` sensor (cleared at 20:30:30)
  and concluded that nobody is home; r3 says "Sam is now not home". The
  bedroom sensor shows presence since 20:30:10. This unsupported whole-home
  presence claim was not observed before. The cause is evidence use, not
  context retrieval.
- **Unrelated variation:** recent-tv-since fell to 1/3. Two runs read
  raw-history windows that start at 19:00 and 19:15 and answered 15:10 and
  15:15. 0111 changes only rejected `get_context` paths, which these runs
  did not use. Bedroom presence recovered to 3/3.

#### Promotion

Total task success is unchanged (37/45). 0111 fixes the retrieval problem it
targets: Sam is found in 3/3 runs, against 0/3 before. It also exposes a new
unsupported presence claim on the same question, so under the spec's rule it
is **not promoted on task success**. It stays merged as a generic retrieval
fix.

Two follow-up interventions are possible, each to be decided separately:

- **Presence guidance:** whole-home presence needs every presence sensor, and
  household registration does not establish whereabouts. This could go in the
  tool descriptions or come as host-side feedback listing all presence
  sources alongside a single-room `latest` reading.
- **Partial raw history for recent-stove:** unchanged since the previous
  confirmation.

### Confirmation: home catalogue and grounded identifiers (0112)

[Spec 0112](../../TASKS/0112-home-catalogue-and-grounded-identifiers-spec.md)
(tickets 0113–0116) adds four changes:

- a host-built home catalogue in the replay addendum;
- similarity-ranked rejections with a single-best `suggested` retry;
- a `query_ontology` vocabulary check;
- persistence and grounding reminders in the base prompt.

[0117](../../TASKS/0117-measure-home-catalogue-benchmark.md) measured the
integrated candidate `88e47de` with three repetitions per checkpoint. It used
the same dataset (`dataset-63277a1f9c35bd64`), clocks, model (Azure
`gpt-4.1-mini`, reasoning off) and settings as the 0111 confirmation, in one
fresh replay session. The user approved a 300-model-call budget. The run
recorded 98 SDK provider contexts (43 morning, 55 evening; not wire counts),
against 128 for 0111. There were no infrastructure or budget failures. The
0111 result is reused as the baseline; it was not re-run.

A local check without a model, at the morning checkpoint, preceded the run.
The catalogue was 8,134 characters (about 2,000 tokens) and built in 138 ms.
It listed all 8 observed sensor rows, 14 rooms and spaces, Sam, the home and
household `walking-v1`, 9 doors and windows and 4 appliances. It truncated 37
other entities (furniture, walls, walking routes) and stated so. The vocabulary
read took 461 ms.

| Question | Baseline `c50039a` | 0108–0111 `dd9e0c2` | 0112 `88e47de` |
| --- | --- | --- | --- |
| current-stove-morning | 3/3 | 3/3 | 3/3 |
| current-bathroom-temperature | 3/3 | 3/3 | 3/3 |
| recent-stove-morning | 0/3 | 0/3 | **2/3** |
| front-door-morning | 3/3 | 3/3 | 3/3 |
| agenda-sam | 3/3 | 3/3 | 3/3 |
| weather-forecast-noon | 2/3 | 3/3 | **1/3** |
| missing-bedroom-co2 | 3/3 | 3/3 | 3/3 |
| current-tv-evening | 3/3 | 3/3 | 3/3 |
| current-bedroom-presence | 3/3 | 3/3 | 3/3 |
| recent-tv-since | 2/3 | 1/3 | 2/3 |
| day-stove-periods | 2/3 | 3/3 | 3/3 |
| day-tv-periods | 2/3 | 3/3 | 3/3 |
| day-bathroom-temperature-range | 1/3 | 3/3 | 3/3 |
| household-residents | 0/3 | 0/3 | 0/3 |
| empty-before-dataset | 3/3 | 3/3 | 3/3 |
| **Total** | **33/45** | **37/45** | **38/45** |

#### What 0112 changed

- **Identifiers are grounded.** All 53 tool calls used exact catalogue
  identifiers: 8 distinct sensor and entity IRIs, no paraphrased or
  namespace-guessed URIs. No call was rejected as `invalid_arguments`, so the
  ranked rejections and the vocabulary check were not exercised in this run.
  Before, most `get_context` URIs were invented (14 of 18 in the audit behind
  the spec).
- **Fewer calls.** The model skipped discovery: current-state questions used
  one tool call each, and missing-bedroom-co2 was answered from the
  catalogue's sensor rows with no tool call (3/3 pass).
- **recent-stove-morning improved from 0/3 to 2/3.** Each run first read a
  partial raw page (`has_more: true`). Two runs then followed up with
  `changes: true` and reported 08:00–08:45. The third ended its window at
  08:20+01 instead of the 09:20+01 clock and claimed the stove was still on.
  The persistence reminder is the likely cause, but this is not isolated.
- **household-residents is still 0/3, for the 0111 reason.** Sam is found
  in every run with no guessed identifier, from the catalogue URI or via
  `query_ontology` with the real class `app:AssistedResident`. Each answer then
  infers whereabouts from a single presence sensor. This is the presence
  guidance follow-up named under 0111, not a grounding failure.
- **weather-forecast-noon fell from 3/3 to 1/3.** The weather tool is
  unchanged. Two runs read only the first forecast page (to 08:00Z): one
  stated 13 °C without the 11:00Z row, and one stopped to ask whether to
  continue. The persistence reminder did not prevent this.
- **recent-tv-since rose from 1/3 to 2/3.** All three runs used `changes`
  over the whole day. One answer opened with "on since 17:20" before
  correcting itself.

#### Promotion

Task success rose from 37 to 38 of 45 with fewer model calls (98 against
128). Identifier grounding, the spec's target, went from mostly invented to
fully grounded. The weather regression involves an unchanged tool, and no
grounding error caused it. **0112 is promoted** as the new baseline.

An offline check of the recorded audits (no new model calls) points to
sampling variance in forecast paging, not 0112. All six runs, three for 0111
and three for 0112, read the same first page (`kind: "forecast"`, `limit: 10`):
ten rows up to 08:00Z, `has_more: true`, no 11:00Z row. The `query_weather`
description, schema and adapter path were identical in both. The two failures
stopped after that page, while the passes read page 2. The same early stop
already appears in the earlier confirmations: the baseline (`c50039a`) failed
once that way, and the 3/3 for 0108–0110 (`ef7f2fc`) came from page-1-only
answers of 12 °C that never returned the noon row. The historical weather
scores therefore overstate grounded retrieval. The larger 0112 prompt may
make the general follow-up rule less salient, but three repetitions cannot
isolate that.

Possible follow-ups, each to be decided separately:

- **Presence guidance:** unchanged from 0111. Household registration does not
  establish whereabouts, and whole-home presence needs every presence sensor.
- **Forecast paging:** the noon forecast row is on page 2 at the morning
  checkpoint. A `valid_time` filter or host-side selection would remove the
  paging step.

### Next steps (superseded by the confirmations above)

- **Confirmation:** run three repetitions of the baseline and the candidate
  before promoting. Each checkpoint needs a fresh session and its own consent.
- **Category B:** the remaining category. The model does not choose
  `summary: true` for min/max, and draws conclusions from `has_more: true`
  pages. A candidate intervention is description guidance: omit `end` for
  windows up to now, use `summary` for min/max/count, and treat
  `has_more: true` as partial evidence.

## Open items

- Treat weather latest-selection, full-range summaries, and ambiguity handling
  as future small tuning cycles, not hidden additions to this candidate.
- The original ten passed 8/10 in each of two event-first runs; this is not the
  planned three-pass confirmation checkpoint or proof of general reliability.
  Address the new context-recovery failure before claiming broader success.
- The current manifest has twelve questions, with the original ten preserved
  for comparison. Further expansion needs its own discussion; ontology success
  and multi-page agenda behavior are not established by this run.
- The first cycle's 80 approved submissions and both separately approved
  ten-question follow-ups, plus the separately approved twelve-question
  expansion, are complete. Obtain fresh per-invocation consent before any
  further Azure run. Local regression checks require no cloud call.
