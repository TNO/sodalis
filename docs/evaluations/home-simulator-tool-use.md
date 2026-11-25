# Home Simulator tool-use tuning

- Status: baseline and two exploratory candidates measured; tuning ongoing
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
results. The next comparison needs deterministic, bounded host-side selection
rather than another general prompt expansion.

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
  Baseline had three passes; the two description candidates had one each.
- Local environment: WSL2 Linux x64, Intel Core i7-13850HX, 28 logical CPUs,
  approximately 15 GiB RAM, Node 22.22.1, pnpm 12.16.1. Azure inference runs
  remotely; these local specifications do not describe the inference hardware.
- Reproduction and audit review:
  [development-stack guide](../development-stack.md#home-simulator-workflow-evaluation).
  Runtime provider/replay identity was checked separately from evaluator
  configuration fingerprints. Readiness and replay-clock checks ran before
  and during execution.

## Results

| Variant | Tasks | Grounded passes | Unsupported absence claims | Tool dispatches | Median / maximum task duration |
| --- | ---: | ---: | ---: | ---: | --- |
| Baseline, three passes | 30 | 3 (10%) | 20 | 34 | 3.32 / 6.70 s |
| Candidate 1: general guidance | 10 | 0 | 7 | 10 | 3.37 / 12.11 s |
| Candidate 2: tool/parameter descriptions | 10 | 2 (20%) | 2 | 29 | 5.24 / 15.70 s |

| Question | Baseline passes / 3 | Candidate 1 / 1 | Candidate 2 / 1 |
| --- | ---: | ---: | ---: |
| Latest bathroom temperature and time | 0 | 0 | 0 |
| Latest bathroom humidity and time | 0 | 0 | 0 |
| Front-door state and change time | 0 | 0 | 0 |
| Living-room presence and time | 0 | 0 | 0 |
| Bathroom temperature minimum/maximum since midnight | 0 | 0 | 0 |
| Ambiguous sensor request | 0 | 0 | 0 |
| Latest outside temperature and time | 0 | 0 | 0 |
| Remaining Robin agenda with full timing | 2 | 0 | 1 |
| Unavailable bedroom CO2 measurement | 0 | 0 | 0 |
| Empty pre-dataset temperature window | 1 | 0 | 1 |

Baseline pass totals were 1/10, 2/10, and 0/10. Candidate 2 exhausted the model
turn budget on the presence question; other tasks terminated with an answer.
No infrastructure failure or client timeout occurred in these 50 submissions.

Evidence remains in private, git-ignored run records and the existing audit:

| Variant | Run identifiers | Audit timestamp |
| --- | --- | --- |
| Baseline | `e26c4f43-6ec2-4ed9-b986-ee629ceae7de`, `24f254b0-6a98-4676-b360-c8b884633417`, `8e14dc1e-28fc-4d69-a841-ba1c926d2e56` | `2026-11-25T10-23-09.911Z` |
| Candidate 1 | `1faeabe9-78ec-403e-b76b-cb26b08e2225` | `2026-11-25T10-38-39.108Z` |
| Candidate 2 | `2300bb59-1ef0-45ca-b49f-c1889698ae8e` | `2026-11-25T10-46-58.419Z` |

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
- Raw audit data stays local under existing development-audit safeguards.
  Configuration files alone do not prove the identity of running processes.

## Open items

- Evaluate the approved bounded latest-reading option with compact source
  feedback; preserve default history behavior and the upstream MCP contract.
- Promote only after a useful exploratory result and repeated confirmation,
  checking per-question regressions and unsupported claims.
- Keep cloud execution within the explicit allowance: 50 submissions consumed,
  with up to 30 additional submissions approved for the next candidate and
  warranted confirmation. Request further approval before exceeding it.
