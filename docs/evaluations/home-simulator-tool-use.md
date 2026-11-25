# Home Simulator tool-use tuning

- Status: first tuning cycle measured; bounded latest-reading candidate accepted
- Date: 2026-11-25
- Spec: [0098](../../TASKS/0098-home-simulator-harness-tuning-spec.md)
- Execution: [0099](../../TASKS/0099-home-simulator-first-tuning-cycle.md)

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
Accept this candidate for the current workload, with the remaining failures
below; this is not a claim of general reliability or statistical significance.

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
  session and dataset were verified locally; an older launcher handoff did
  not identify the running reader, so evaluation used a separate verified
  handoff without changing the shared bridge.
- Workload: the ten questions and evaluator-only rubrics in the committed
  [manifest](../../scripts/home-simulator/questions-avatar-support.json):
  six sensor journeys, one weather, one agenda, and two missing/empty cases.
  Questions and rubrics stayed fixed across comparisons.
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
  candidates had one each. Eighty total question submissions were authorized
  and used, with no automatic retries.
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

Provider-context counts refer to SDK-converted request records, not independent
provider-wire measurements.

| Question | Baseline passes / 3 | Candidate 1 / 1 | Candidate 2 / 1 | Candidate 3 / 3 |
| --- | ---: | ---: | ---: | ---: |
| Latest bathroom temperature and time | 0 | 0 | 0 | 3 |
| Latest bathroom humidity and time | 0 | 0 | 0 | 3 |
| Front-door state and change time | 0 | 0 | 0 | 3 |
| Living-room presence and time | 0 | 0 | 0 | 3 |
| Bathroom temperature minimum/maximum since midnight | 0 | 0 | 0 | 0 |
| Ambiguous sensor request | 0 | 0 | 0 | 1 |
| Latest outside temperature and time | 0 | 0 | 0 | 0 |
| Remaining Robin agenda with full timing | 2 | 0 | 1 | 2 |
| Unavailable bedroom CO2 measurement | 0 | 0 | 0 | 3 |
| Empty pre-dataset temperature window | 1 | 0 | 1 | 3 |

Baseline pass totals were 1/10, 2/10, and 0/10; candidate 3 totals were 8/10,
6/10, and 7/10. The conservative agenda failure in candidate 3 had all four
times but called the final avatar conversation only an unspecified evening
activity, losing the required event content. Candidate 2 exhausted the model
turn budget on presence; other tasks terminated with an answer. No
infrastructure failure or client timeout occurred in the 80 submissions.

Evidence remains in private, git-ignored run records and the existing audit:

| Variant | Run identifiers | Audit timestamp |
| --- | --- | --- |
| Baseline | `e26c4f43-6ec2-4ed9-b986-ee629ceae7de`, `24f254b0-6a98-4676-b360-c8b884633417`, `8e14dc1e-28fc-4d69-a841-ba1c926d2e56` | `2026-11-25T10-23-09.911Z` |
| Candidate 1 | `1faeabe9-78ec-403e-b76b-cb26b08e2225` | `2026-11-25T10-38-39.108Z` |
| Candidate 2 | `2300bb59-1ef0-45ca-b49f-c1889698ae8e` | `2026-11-25T10-46-58.419Z` |
| Candidate 3 | `60ae3f2b-41a8-43cc-a9ec-38dced068530`, `24881a38-c281-49d7-b571-205142946363`, `7f9b5a90-b4ce-4c88-9b6d-dd9e9d988fa1` | `2026-11-25T11-20-43.089Z` |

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
7. **Deterministic selection materially improves outcomes.** Candidate 3 adds
   an explicit Pi-facing latest option without changing the Home Simulator
   MCP contract. The host scans at most eight 250-event pages under the existing
   timeout, then chooses the greatest observation timestamp per sensor/property
   (sequence breaks ties). Incomplete or invalid scans do not claim a latest
   result. Default history queries keep their existing pagination behavior.
   The accompanying observed-source catalogue lets the model recover from
   guessed filters without treating them as proof that data is absent.
8. **Recovery is not prevention.** Incorrect initial arguments still occurred,
   including unsupported `target_uri`, translated properties, and guessed
   sensor identifiers. The accepted candidate's improvement comes primarily
   from grounded recovery and correct selection, not elimination of every bad
   first call. Its median task duration increased relative to the faster but
   mostly incorrect baseline.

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
- Latest selection is bounded to 2,000 scanned events and the existing tool
  timeout. Larger or slower replays can explicitly fail rather than return an
  unverified latest value. The measurements cover one prepared replay position.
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
template. The Home Simulator MCP contract is unchanged. This change is
unmeasured with Azure; the results above remain those of candidate 3.

## Open items

- Treat weather latest-selection, full-range summaries, and ambiguity handling
  as future small tuning cycles, not hidden additions to this candidate.
- Broaden the question set only through a later discussion; the current set
  remains ten distinct questions.
- All 80 approved submissions are consumed. Obtain renewed explicit approval
  before any further Azure run. Local regression checks require no cloud call.
