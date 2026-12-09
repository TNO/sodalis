# Model-aware harness compatibility for Sodalis

- Status: research complete; no runtime changes or model runs by this investigation
- Date: 2026-11-25
- Related work: [0098](../../TASKS/0098-home-simulator-harness-tuning-spec.md),
  [0099](../../TASKS/0099-home-simulator-first-tuning-cycle.md),
  [0100](../../TASKS/0100-home-simulator-latest-reading-index-spec.md)

## Summary and recommendation

The general proposal is relevant: the same model can behave differently when
tool descriptions, available operations, provider serialization, result
presentation, or recovery change. However, **Sodalis is a read-only companion,
not a coding agent**. File-edit conventions are not the interface causing our
observed retrieval failures.

Prioritize grounded discovery, explicit recovery, and deterministic selection
and summarization of observations. Keep one canonical set of domain operations.
Consider model-specific presentation or provider compatibility only when a
controlled comparison demonstrates a need. Do not start by adding file tools,
generic fuzzy matching, a second text tool protocol, or a family-wide profile
framework.

| Suggestion | Benefit for this use case | Main drawback | Recommendation |
| --- | --- | --- | --- |
| Argument aliases / JSON repair | Fewer recoverable syntax failures, if observed | Can hide wrong filters or reinterpret data | Diagnose first; narrow compatibility only |
| Fuzzy file edits | None for the current tool set | Adds irrelevant capability; unsafe analogy to identifiers | Do not implement |
| Model-family profiles | Potentially better presentation/transport fit | Configuration drift, hidden routing, larger evaluation matrix | Defer until a measured second-model need |
| Actionable tool feedback | Better discovery and grounded recovery | Tokens and extra round trips; advice may still be ignored | Prioritize a controlled comparison |
| Fixed evaluation suite | Distinguishes real task success from plausible calls | Small-set overfitting and live-run cost | Reuse the current suite first |

This is a research recommendation, not authorization for implementation or
cloud evaluation.

## Scope

Assess the colleague's five suggestions against:

- The embedded Pi workflow and the five Home Simulator tools:
  `query_sensor_data`, `get_context`, `query_ontology`, `query_weather`,
  and `get_agenda`.
- Existing Home Simulator conversational evaluation results.
- Optional mock email and the separate turn path only where they constrain
  recommendations; neither is evidence of current Home Simulator quality.
- Public primary-source evidence about OpenCode, Pi, and provider tool guidance.

No underlying Home Simulator MCP tool changes, coding capabilities, provider
migration, or general harness replacement are proposed.

## Method and hardware

Static inspection of Sodalis's session creation, provider adapter, prompt,
tool schemas and execution, workflow lifecycle, request bounds, and existing
evaluation scripts and reports. Public-source research is separately identified
below. No model was invoked, no stack or replay was started or advanced, and no
credentials or private audit payloads were read for this investigation.

Repository reference:
`8fc1a058eb9cc54239b67454732370576b2634d7`, plus the pre-existing working-tree
changes present during inspection. In particular, sensor/ontology discovery
descriptions were already modified locally after the recorded latest-index
experiment. During this investigation the existing evaluation report was updated
with a separately authorized event-first discovery ablation of those descriptions.
That recorded result is included below; this investigation did not execute it.
HEAD alone does not reproduce the inspected code and reports.

This was a documentation investigation in the Linux development checkout,
not an inference or hardware benchmark. Hardware does not establish any
performance conclusion here.

## Results

### What Sodalis actually runs

| Concern | Current implementation | Consequence for the proposal |
| --- | --- | --- |
| Harness | Pi SDK embedded behind Sodalis's host-controlled workflow, with explicitly supplied resources and tools; no built-in file or shell tools | Switching `edit_file` versus `apply_patch` has no present application |
| Prompt | Explicit companion prompt plus replay-clock guidance; no automatic instruction, extension, skill, or credential discovery | Stock Pi coding-agent prompt behavior is not a description of Sodalis |
| Model transport | `mock`, Azure, or OpenAI-compatible; real paths register Pi's `openai-completions` interface | We do not currently select a native/text tool-call mode or directly support Anthropic's Messages interface |
| Provider compatibility | Azure reasoning/developer-role settings differ from the generic compatible-provider settings | Some adaptation already exists, but it is transport/settings adaptation, not model-family tool variants |
| Session/context | Fresh in-memory session per workflow, bounded resident history, automatic compaction and automatic retry explicitly disabled | The quoted fm-agent claim about compaction at 80% does not apply |
| Tools | Five typed read-only replay tools replacing the legacy graph tools; optional mock email is separately opt-in | Adding coding tools would expand authority without helping the home journey |
| Bounds | Eight model replies including the final answer, 16 tool calls, 60 seconds; per-tool timeouts and equivalent-call reuse/repetition limits | Recovery must fit a spoken interaction; developer-style persistence is not an unqualified benefit |
| Parallelism | Replay tools declare parallel execution | Independent reads may benefit; discovery-dependent reads cannot simply be parallelized |
| Output | Bounded results with status, truncation and continuation metadata; only settled tool-free text is resident-facing | Preserve completeness and freshness evidence rather than optimizing only result size |
| Answer gate | The host checks settled lifecycle/latest-input coverage, not the factual grounding of every sentence | An unsupported but nonempty answer can still be published |

Sources: [session creation](../../apps/server/src/assistant/harness/companionSession.ts),
[provider adaptation](../../apps/server/src/assistant/harness/companionModel.ts),
[configuration](../../apps/server/src/assistant/harness/config.ts),
[prompt](../../apps/server/src/assistant/harness/prompt.ts),
[workflow and limits](../../apps/server/src/assistant/harness/workflow.ts),
[tool runner](../../apps/server/src/assistant/harness/tools.ts),
[simulator tools](../../apps/server/src/assistant/harness/homeSimulator.ts),
[request bounds](../../apps/server/src/assistant/requestBody.ts), and
[ADR 0007](../adr/0007-companion-harness.md).

### Existing measurements are more diagnostic than coding-agent analogies

These are previously recorded results, not experiments performed for this
report:

| Existing variant | Grounded task passes | Unsupported absence claims | Interpretation |
| --- | ---: | ---: | --- |
| Baseline | 3/30 | 20/30 | Guessed identifiers/properties, wrong selection, and unsupported conclusions |
| General guidance | 0/10 | 7/10 | More general instruction was not sufficient |
| Tool/parameter descriptions | 2/10 | 2/10 | Recovery improved without solving task completion |
| Bounded latest selection plus observed-source feedback | 21/30 | 0/30 | A domain-specific host operation and recovery feedback helped together |
| Latest-index follow-up with changed discovery descriptions | 2/10 | 7/10 | No workflow dispatched the sensor tool; seven ontology lookups returned no data |
| Same index, event-first discovery description ablation | 8/10 | 0/10 | Sensor discovery/recovery was exercised; all four explicit latest-sensor tasks passed |
| Same event-first index, expanded workload | 9/12 | 1/12 | The original ten repeated 8/10; the added context task exposed an unsupported absence claim |

Source and limitations:
[Home Simulator tool-use evaluation](home-simulator-tool-use.md).
The ten-question workload used one Azure `gpt-4.1-mini` deployment and one replay.
The single-pass variants are exploratory; no statistical significance or
cross-model ranking follows. The successful candidate bundled several changes,
so its gain cannot be attributed solely to feedback, selection, or wording.

The latest-index follow-up is particularly important. The sensor tool remained
registered, the changed descriptions reached the captured provider context, and
empty ontology results reached the subsequent model request. Nevertheless the
model stopped with unsupported absence claims instead of reading sensors.
Offline replay found the index's selected payloads matched the previously
successful candidate. This supports investigating discovery and recovery, not
blaming the index or malformed JSON. The backend and descriptions changed
together, so the score difference does not isolate a cause.
See the
[offline discrepancy investigation](home-simulator-tool-use.md#discrepancy-investigation-offline).

The separately recorded
[event-first ablation](home-simulator-tool-use.md#follow-up-event-first-discovery-ablation)
then changed only the discovery description bundle, retaining the index,
system instructions, schemas, model, workload, and budgets. It scored 8/10
instead of the preceding 2/10; the assistant used sensor reads and source
feedback instead of ontology queries. Wrong initial identifiers still occurred.
This is direct local evidence that presentation and recovery matter for our
use case, not evidence that familiar coding-tool names are the solution.
The later expanded run repeated 8/10 on the original ten but failed the added
household-context question. Two passes are not the planned three-pass
confirmation checkpoint and cannot isolate each wording change or demonstrate
a model-family interaction.

### Public-source verification

Checked on 2026-11-25 against public implementation and official provider
guidance, not secondary summaries:

| Claim | Finding | Implication |
| --- | --- | --- |
| OpenCode varies tools and prompts by model | Verified in current source: model-ID policy selects patch versus edit/write; optimization plugins select or append model-specific instructions | A real design pattern, not proof it outperforms a shared presentation |
| OpenCode uses many loose edit matchers and returns LSP diagnostics | Version-dependent: the older implementation has the multi-strategy matcher and LSP feedback; current core has simpler normalization/near-match feedback and marks LSP integration TODO | The quoted description mixes historical and current behavior |
| Pi has a minimal uniform harness | The pinned 1.5.0 coding prompt builder is model-independent and depends on selected tools; default coding tools are minimal | This describes upstream defaults, not Sodalis's replacement prompt and domain tools |
| Pi needs JSON repair and better validation feedback added | Partly already implemented in 1.5.0: repair of invalid escapes/control characters, argument coercion, and validation/not-found errors returned as tool results | Inspect remaining failures before adding a duplicate layer |
| Pi has no provider adaptation | Incorrect as a broad statement: compatibility settings already vary provider serialization and feature support | Separate uniform semantic tools from provider transport compatibility |
| Models are trained for particular tools | OpenAI explicitly describes training for particular coding diff/tools; Anthropic describes training on its published tool schemas | Supported as vendor statements, not independently inspectable training evidence or a universal GPT-versus-Claude rule |
| Model-family profiles explain OpenCode/Pi score differences | No controlled OpenCode/Pi ablation establishing that explanation was located in this bounded investigation | Plausible hypothesis, not a demonstrated cause or transferable uplift estimate |
| Descriptions, schemas, errors and output bounds matter | Both providers recommend clear, well-scoped tools and evaluation; Anthropic emphasizes descriptions and actionable, bounded results | Directly relevant to our domain, unlike coding-edit formats |

**Versioned implementation sources:**

- OpenCode `dev` at
  `1b297d1a4958db26b5b4082ff13eef01d20eaaef`:
  [model/tool policy](https://github.com/anomalyco/opencode/blob/1b297d1a4958db26b5b4082ff13eef01d20eaaef/packages/core/src/tool/model-policy.ts#L20-L37),
  [prompt optimization](https://github.com/anomalyco/opencode/blob/1b297d1a4958db26b5b4082ff13eef01d20eaaef/packages/core/src/plugin/optimize.ts#L17-L96),
  [input repair](https://github.com/anomalyco/opencode/blob/1b297d1a4958db26b5b4082ff13eef01d20eaaef/packages/core/src/plugin/tool-input-repair.ts),
  and [current edit tool](https://github.com/anomalyco/opencode/blob/1b297d1a4958db26b5b4082ff13eef01d20eaaef/packages/core/src/tool/plugin/edit.ts).
  Its patch selection is model-ID based, not simply "every GPT model"; GPT-4
  and OSS exclusions matter.
- Older OpenCode at
  `fc7e4cf93e660ad5ddabb0c48ecc99e934ebfe95`:
  [tool registry](https://github.com/anomalyco/opencode/blob/fc7e4cf93e660ad5ddabb0c48ecc99e934ebfe95/packages/opencode/src/tool/registry.ts#L286-L290)
  and [edit matching/LSP handling](https://github.com/anomalyco/opencode/blob/fc7e4cf93e660ad5ddabb0c48ecc99e934ebfe95/packages/opencode/src/tool/edit.ts).
  Do not treat this removed implementation as current core behavior.
- Pi `v1.5.0`, matching Sodalis's exact package dependency versions, at
  `f9a26365568127461c47a07a37dcb42c140a3ac5`:
  [prompt builder](https://github.com/earendil-works/pi/blob/f9a26365568127461c47a07a37dcb42c140a3ac5/packages/coding-agent/src/core/system-prompt.ts#L150-L170),
  [JSON parsing](https://github.com/earendil-works/pi/blob/f9a26365568127461c47a07a37dcb42c140a3ac5/packages/ai/src/utils/json-parse.ts#L33-L148),
  [validation](https://github.com/earendil-works/pi/blob/f9a26365568127461c47a07a37dcb42c140a3ac5/packages/ai/src/utils/validation.ts#L54-L69),
  [tool error handling](https://github.com/earendil-works/pi/blob/f9a26365568127461c47a07a37dcb42c140a3ac5/packages/agent/src/agent-loop.ts#L718-L787),
  [compatibility schema](https://github.com/earendil-works/pi/blob/f9a26365568127461c47a07a37dcb42c140a3ac5/packages/ai/src/providers/compat-schema.ts),
  and [OpenAI-compatible serialization](https://github.com/earendil-works/pi/blob/f9a26365568127461c47a07a37dcb42c140a3ac5/packages/ai/src/api/openai-completions.ts#L1494-L1503).
  The former `badlogic/pi-mono` repository redirects to `earendil-works/pi`;
  comparisons must identify the actual release rather than assume an unrelated
  fork or the behavior of an older blog post.

**Official guidance and evidence strength:**

- OpenAI's
  [Codex prompting guide](https://github.com/openai/openai-cookbook/blob/dfd760b4de0bd175b51ad05b9b5260c36dfea09c/examples/gpt-5/codex_prompting_guide.ipynb)
  recommends its specific patch format and describes the training rationale.
  That is meaningful first-party coding guidance, not evidence that a sensor
  reader should expose a patch tool.
- OpenAI's [function-calling guide](https://developers.openai.com/api/docs/guides/function-calling)
  recommends clear descriptions, enums, avoiding model-supplied values the host
  already knows, combining operations always performed in sequence, and
  evaluating. Its fewer-than-20-functions suggestion is not a target to fill;
  Sodalis's five replay tools do not establish a tool-count problem.
- Anthropic's [tool overview](https://platform.claude.com/docs/en/agents-and-tools/tool-use/overview)
  distinguishes Anthropic-schema tools from arbitrary user-defined tools.
  Its [implementation guidance](https://platform.claude.com/docs/en/agents-and-tools/tool-use/implement-tool-use)
  and [tool-design engineering article](https://www.anthropic.com/engineering/writing-tools-for-agents)
  emphasize detailed descriptions, useful errors, efficient operations and
  bounded outputs. These support testing domain affordances, not assuming
  every Claude deployment needs a tool named `str_replace`.

Vendor-internal coding benchmark figures and the Pi author's small benchmark
demonstration were not independently reproduced and are not used to predict
Sodalis performance. An implementation's existence proves that it adapts, not
that adaptation caused a particular score. Public documentation pages are
mutable; the implementation links above are pinned.

## Analysis

### 1. Argument aliases and broken-JSON repair

**Potential benefit:** a narrowly defined spelling alias can reduce wasted
turns if an actual model repeatedly emits the same wrong key for the same
operation. Better parsing diagnostics can also make a recoverable call
recoverable.

**Fit today: low priority without evidence.** The quoted `file_path` and
`old_string` examples are absent from our tools. The recorded home failures
mostly involved semantically wrong but representable values, poor discovery,
or misuse of empty results. JSON repair cannot identify the correct sensor,
property, room binding, or observation time.

Pi 1.5.0 already repairs some malformed JSON and coerces common typed arguments.
Its partial-JSON parser is for arguments still streaming; a completed call must
parse after its bounded repair or carries an argument error. It also returns
schema-validation errors to the model. This does not mean every malformed
payload is repairable, or that the proposed fence/trailing-comma cases are
already supported. It means a new repair layer needs a demonstrated gap.
See the pinned parsing, validation and loop sources above.

**Risks and conditions:**

- `target_uri` is not an alias for `sensor_uri`: one names the observed target,
  the other the measuring source. Mapping them would hide an actual error.
- Do not lowercase identifiers or translate properties automatically.
  Their exact identity and case are part of the current contract.
- Never silently drop unknown filters: turning a failed filtered request into
  an unfiltered successful read can return an unrelated reading.
- Regex removal of trailing commas or fences is not a reliable general JSON
  parser and can change string data. Keep transport parsing distinct from
  semantic normalization.
- Any future normalization must be bounded, deterministic, collision-aware,
  followed by canonical schema and policy validation, and observable in the
  existing development-only audit. Conflicting canonical/alias values must
  fail explicitly rather than picking one.
- Account for SDK validation before tool execution. Mapping keys only inside
  a tool's implementation may be too late; a compatibility adapter must fit
  that validation seam and canonicalize before equivalent-call accounting.

OpenCode's current repair includes dropping extra keys in some closed schemas.
That implementation choice is not automatically suitable here: removing an
unknown sensor filter could broaden the read. Copying another harness's
forgiveness without preserving domain meaning would be a regression.

Recommendation: first classify actual parse/key failures separately from
wrong-value and evidence-use failures. Add only a demonstrated, semantically
equivalent alias; prefer corrected schemas/descriptions and existing provider
parsing over a new global repair layer.

### 2. Looser edit matching and showing changed lines

**Fit today: not applicable.** Sodalis does not edit files. A robust coding
editor can improve a coding benchmark without improving a home-reading task.

The useful analogue is *grounded entity discovery*: return supported source
identities and disambiguating evidence, then let a validated call select one.
It is not fuzzy substitution of sensor IDs or SPARQL. A unique approximate
match can still be the wrong room, device, property, or point in time.

Do not add edit tools or loosen exact source matching. Preserve the read-only
capability restrictions in [ADR 0007](../adr/0007-companion-harness.md) and
[ADR 0009](../adr/0009-home-simulator-host-bridge.md).

### 3. Per-model-family profiles

**Potential benefit:** provider request formatting, supported schema features,
reasoning options, descriptions, and examples can legitimately vary. A small,
evidence-backed override may help a particular deployed model.

**Drawbacks:** model-name regexes are a poor substitute for capabilities.
An Azure deployment name need not reveal its backing model; an OpenAI-compatible
endpoint does not prove a specific model family. Profiles multiply the
prompt/tool/budget combinations to maintain and can silently become stale.
They also make causal comparisons harder if several dimensions change at once.
The current adapter already supplies some compatibility settings, and registers
fixed context/output metadata; those are configuration assumptions, not
measurements of every deployment.
See [companionModel.ts](../../apps/server/src/assistant/harness/companionModel.ts).

**Design recommendation:** keep semantic operations and host policy canonical.
If two measured deployments genuinely need different presentation, put the
variation at the existing session/model adapter seam. Keep shared safety and
evidence instructions invariant. Prefer explicit deployment/capability
configuration and a recorded effective profile over hidden family inference.
Do not introduce a registry or another module interface before there is a real
second adapter requirement.

Do not bundle larger call budgets with a prompt change: any gain might simply
come from extra work, cost, and resident waiting time. Native versus text tool
calling would be a separate protocol decision, not a cheap new table entry.

**A narrower capability to investigate is strict tool schemas.** OpenAI
recommends strict mode, but Chat Completions does not enable it by default and
Pi does not assume every compatible endpoint supports it. Strict-mode schemas
also require particular shapes, including closed objects and required fields
with nullable representation for optional inputs. Do not just set a flag on
our current optional-field schemas or assume all local providers accept it.
Strictness can prevent shape errors; it cannot reject a plausible but invented
sensor ID merely because the ID is wrong. Host validation remains necessary.
Sources: [OpenAI strict mode](https://developers.openai.com/api/docs/guides/function-calling#strict-mode)
and [Anthropic strict tool use](https://platform.claude.com/docs/en/agents-and-tools/tool-use/strict-tool-use).

### 4. Errors that explain the next safe step

**Fit today: high.** This maps directly to observed failures, but includes empty
and incomplete results, not just syntax errors.

The host already distinguishes invalid arguments, unavailable sources, no data,
and incomplete evidence. Sensor empty-filter feedback returns observed sources;
the latest index can request an identical retry while catching up. Several
other messages remain generic, and an empty ontology query has no equivalent
sensor-discovery feedback. Evidence is not available until the model actually
calls the operation that returns it.
See [simulator tool handling](../../apps/server/src/assistant/harness/homeSimulator.ts).

Useful next changes to evaluate individually:

- Explain *which* argument or operation is invalid and provide the relevant
  bounded next operation or expected shape.
- Explain the scope of negative evidence: no rows for this query is not proof
  that a physical sensor does not exist.
- Offer a grounded alternative discovery operation after empty ontology
  searches, without inventing identities or injecting a prescribed answer.
- Preserve `retryable`, completeness, time window, replay clock, source, and
  continuation metadata through any result adaptation.

Do not make "always retry" the rule. A persistent invalid query needs correction,
an unavailable source needs an honest limitation, ambiguity may need a question,
and cancellation must remain terminal. Extra feedback costs tokens and may
increase latency; test resident-facing success, not merely more recovery calls.

### 5. Evaluation suite

**Fit today: highest priority, but extend the existing loop instead of replacing
it.** We already have a production-workflow evaluator, twelve questions
(including the original ten), evaluator-only rubrics, audit correlation,
finite budgets, and consent-gated cloud execution.
See [evaluation script](../../scripts/home-simulator-eval.ts),
[question manifest](../../scripts/home-simulator/questions-avatar-support.json),
and [spec 0098](../../TASKS/0098-home-simulator-harness-tuning-spec.md).

Coding tasks such as "read, edit, run" are the wrong primary suite. Score
timestamped correct readings, ambiguity handling, complete ranges and agenda
timing, grounded absence, freshness, and honest partial answers. Distinguish:

1. Transport/parse failure.
2. Wrong key or schema failure.
3. Well-typed but wrong identifier, query, or time selection.
4. Failure to use returned evidence or recover.
5. Budget exhaustion or infrastructure failure.

Task success and unsupported-claim counts are primary. Call validity, recovery
rate, calls/tokens, and latency are diagnostic. Do not reward an assistant for
stopping quickly with an incorrect absence claim.

Start within the existing ten-to-fifteen-question scope. Add held-out homes,
wordings, replay positions, or languages only as explicitly scoped follow-up
work; otherwise tuning to this one small manifest risks overfitting. A multi-model
comparison is outside spec 0098's current single-model execution scope.

### Context hygiene, loop control, and semantic workload

These mechanisms matter, but the fm-agent checklist is not our inventory.
Automatic compaction and retries are disabled in our short-lived Pi sessions.
Our host already limits history, tool output, time, turns, repetition, and
steering. The inspected host does not implement a special detector/nudge for
an announcement-only answer; settled nonempty text can be delivered.
That is a possible future measured failure category, not an observed root cause
in the reported sensor runs.

Compaction should not be added just because another harness uses it: a summary
could lose source identity, a timestamp, or an incompleteness warning. First
measure actual context pressure and useful-evidence retention. The eight-turn
workflow makes unnecessary extra model round trips especially expensive.

There is also a concrete operation/budget mismatch to investigate. The fixed
full-window temperature task covers 645 observations; the exposed history page
limit is 50. Exhaustive conventional cursor-following therefore needs at least
13 reads, before discovery and a final answer. If each continuation depends on
the preceding result, that path cannot fit eight model replies. Parallel
independent tools do not remove a cursor dependency. This does not prove every
alternative solution impossible, but motivates a bounded host-side window
summary with explicit completeness rather than merely telling the model to
try harder. Weather latest-selection is another recorded failure suitable for
deterministic domain handling. Neither improvement requires model-specific
file-edit conventions.

Sources: [manifest](../../scripts/home-simulator/questions-avatar-support.json),
[page schema](../../apps/server/src/assistant/harness/homeSimulator.ts),
[workflow limits](../../apps/server/src/assistant/harness/workflow.ts), and
[recorded limitations](home-simulator-tool-use.md#limitations).

## Limitations

- No new live comparison, model-call measurements, causal ablation, or
  cross-family performance result was produced by this investigation. The
  separately recorded local ablation is cited as existing evidence; expected
  benefits beyond those observations are recommendations, not measured uplift.
- Local findings describe the current read-only workflow, not all future
  action/memory capabilities or the colleague's separate fm-agent.
- Historical measurements were taken on one model, dataset, and small workload.
  The prior turn-mode [LLM evaluation](llm-providers.md) concerns utterance JSON
  and action selection; it cannot establish Pi tool-use quality.
- Existing report conclusions were inspected; private raw audit evidence was
  not independently rescored for this investigation.
- Local uncommitted description changes mean HEAD alone does not reproduce the
  inspected presentation. Public-source versions must likewise not be confused
  with every historical OpenCode/Pi release.

## Open items

1. Retain the distinction between vendor guidance, verified source behavior,
   local measured outcomes, and untested cross-model hypotheses.
2. Obtain separately authorized confirmation of the event-first candidate
   before promotion. Its fixed backend, model, replay, tool set and budgets
   improve interpretability, but two passes over the original ten are not the
   planned three-pass checkpoint. Do not attribute the earlier bundled
   backend/prompt change to either in isolation.
3. Classify real failures before adding aliases or a repair layer. Reuse the
   current audit; add telemetry only for a demonstrated visibility gap.
4. Evaluate one focused recovery or deterministic domain operation at a time,
   then repeat confirmation runs and review per-question regressions.
5. Only after a second deployment is intentionally in scope, compare shared
   presentation versus a narrow capability/profile override. Compare each model
   against its own unchanged baseline, not just one model against another.
   To claim a model-specific benefit rather than a generally better interface,
   eventually test both presentations on both models. Keep deployment revision,
   reasoning settings, budgets and task state recorded; do not infer actual
   price from the adapter's placeholder zero-cost metadata.
6. Preserve host-enforced source scope, replay clock, read-only authority,
   cancellation, privacy and future confirmation policies across every variant.

No cloud run is authorized by this report. Any future invocation must first
verify selected providers and environment overlays and obtain explicit consent
for that specific run and its data/call envelope. Local tests can verify parsing,
validation, cancellation, and bounds; only consented real-model evaluation can
establish model-behavior benefit. Reuse the existing
[workflow evaluation procedure](../development-stack.md#home-simulator-workflow-evaluation);
this report introduces no new execution commands.
