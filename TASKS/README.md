# Sodalis task index

The individual task files are the source of truth. Phase 1 records the desktop
and avatar foundation; later work is sequenced by explicit dependencies.

## Phase 0 — Desktop foundation

- [x] 0001 Establishing the Aster desktop foundation
- [x] 0002 Removing the unavailable Win32 Pad demo

## Phase 1 — Avatar runtime and asset pipeline

- [x] 0003 Breaking Phase 1 into implementation tasks
- [x] 0004 Auditing avatar integration seams
- [x] 0005 Defining avatar contracts and tests
- [x] 0006 Building the TalkingHead adapter
- [x] 0007 Integrating the Sodalis-owned Three.js scene
- [x] 0008 Implementing avatar behaviors
- [x] 0009 Building the Avatar Lab and gaze targets
- [x] 0010 Defining the avatar profile and GLB validator
- [x] 0011 Adding avatar quality and lifecycle safeguards
- [x] 0012 Completing Phase 1 integration and documentation

## Avatar assets and selection

- [x] 0013 Adding the TalkingHead brunette avatar
- [ ] 0014 Building the native Sodalis avatar asset pipeline
  *(needs 0010, 0012)*
- [ ] 0015 Building in-app avatar selection *(needs 0014)*
- [ ] 0054 Evaluating a MetaHuman avatar export *(needs 0014)*
- [x] 0055 Adding a male thuiszorg-style avatar option
  *(needs 0010, 0012, 0013, 0016; precedes 0014/0015)*
- [ ] [0122 Test faster-than-real-time lip sync on M4 Max](0122-mac-video-avatar.md)
  *(photoreal video portrait research; live playback open)*

## Desktop avatar presentation

Task 0016 uses the current avatar asset and can proceed independently of the
asset pipeline and selector tasks. Task 0018 depends directly on 0016; tasks
0017 and 0019–0021 build on the desktop presentation.

- [x] 0016 Adding the persistent desktop avatar overlay
- [x] 0017 Adding avatar presentation modes *(needs 0016)*
- [x] 0018 Improving the avatar's ambient idle pose *(needs 0016)*
- [x] 0019 Adding semantic UI attention and avoidance *(needs 0017)*
- [x] 0020 Adding the avatar conversation card *(needs 0017)*
- [x] 0021 Adding avatar notification presentation *(needs 0017)*

## Speech and voice runtime

Task 0022 defines provider-neutral contracts and deterministic mocks only;
production providers follow in 0024–0025 after microphone/VAD support in
0023. Tasks 0024 and 0025 can proceed independently once 0023 is done.

- [x] 0022 Defining provider-neutral STT and TTS contracts
- [x] 0023 Adding microphone VAD and barge-in *(needs 0022)*
- [x] 0024 Adding a server STT provider *(needs 0022, 0023)*
- [x] 0025 Adding server TTS and lip sync *(needs 0022, 0023)*

## Conversation and app actions

Task 0026 depends on both server speech paths; structured affect and trusted
app actions follow the orchestrator.

- [x] 0026 Building the conversation orchestrator *(needs 0024, 0025)*
- [x] 0027 Adding structured assistant affect *(needs 0026)*
- [x] 0028 Connecting assistant app actions *(needs 0026, 0027)*

## Flexible services and app integrations

Tasks 0029–0034 establish independent Sodalis APIs, provider selection, the
Home Assistant simulator, the first-party semantic app SDK, and a
cross-platform development Compose stack. The stack uses Docker Compose v2
with Docker or Podman, exposes only a localhost same-origin gateway, and does
not silently fall back to cloud providers.

- [x] 0029 Splitting speech and AI into Sodalis services *(needs 0028)*
- [x] 0030 Selecting STT and TTS providers independently *(needs 0029)*
- [x] 0031 Adding the Sodalis AI provider facade *(needs 0029)*
- [x] 0032 Building the Home Assistant simulator service *(needs 0029)*
- [x] 0033 Creating the semantic app integration SDK *(needs 0028, 0029)*
- [x] 0034 Building the cross-platform development Compose stack *(needs 0029, 0030, 0031, 0032, 0033)*

## Provider and Home Assistant follow-ups

These tasks add provider implementations only after the relevant Sodalis
service contract and Compose profile exist. Home Assistant Core is simulated
first; linking to a real instance and designing access to many houses are
separate, later steps.

Evaluation tasks record progress in their Agent Notes; their final,
consolidated analysis belongs in [`docs/evaluations/`](../docs/evaluations/README.md).

- [x] 0035 Evaluating alternate STT providers *(needs 0030, 0034)*
- [x] 0036 Evaluating alternate TTS providers *(needs 0030, 0034)*
- [x] 0037 Evaluating alternate LLM providers *(needs 0031, 0034)*
- [ ] 0043 Measuring vLLM and constrained utterance output *(needs 0037)*
- [ ] 0044 Letting the model propose confirmed actions *(needs 0037)*
- [ ] 0038 Connecting to a real Home Assistant instance *(needs 0032, 0033, 0034)*

## Companion investigation harness

[ADR 0007](../docs/adr/0007-companion-harness.md) records the Pi integration
decision. The [architecture](../docs/architecture/companion-harness.md) maps
current behavior and deferred designs; the
[evaluation](../docs/evaluations/companion-harness.md) records graph-only
findings and the first manual end-to-end check. The opt-in read-only
implementation is present; the audit and evidence-based retrieval diagnosis
are complete. The sensor journey has deterministic contract coverage and
manual verification of database connectivity and value retrieval; full journey
evidence remains pending. Email has a generic mock-only read API and remains
in progress; real email/calendar access is deferred, and calendar has no
runtime. Task 0084 records future readiness gates without authorizing provider
code or account access.

- [ ] [0067 Building and evaluating the companion harness](0067-companion-harness.md)
  *(needs 0031; umbrella for the current implementation and remaining acceptance)*
- [x] [0068 Inspect a conversation through a persistent developer text audit](0068-persistent-developer-audit.md)
- [x] [0084 Make the developer audit explainable and readable offline](0084-explainable-offline-developer-audit.md) *(needs 0068)*
- [x] [0069 Diagnose and repair harness data retrieval](0069-diagnose-harness-data-retrieval.md) *(needs 0068)*
- [x] [0070 Complete a sensor journey end to end](0070-complete-sensor-journey.md) *(needs 0069; provenance-backed offline snapshot journey and adverse contracts verified; not live/model-quality acceptance)*
- [x] [0071 Decide future read-only email access](0071-decide-read-only-email-access.md)
- [ ] [0072 Complete a mock-only read-only email journey](0072-complete-read-only-email-journey.md) *(needs 0071; generic list/content/unread operations; in progress; real providers deferred)*
- [x] [0073 Decide future read-only calendar access](0073-decide-read-only-calendar-access.md)
- [ ] [0074 Complete a mock-only read-only calendar journey](0074-complete-read-only-calendar-journey.md) *(needs 0073; no calendar runtime yet; real providers deferred)*
- [x] [0075 Decide harness memory, recall, and context ownership](0075-decide-harness-memory-and-context.md) *(cancelled - superseded by the confirmed 0076 definition)*
- [x] [0076 Integrate existing memory into the Pi harness](0076-preserve-memory-in-harness.md) *(shared service, per-request refresh, consent/deletion preserved)*
- [x] [0077 Preserve confirmed desktop actions through the harness](0077-preserve-confirmed-actions-in-harness.md)
- [x] [0078 Verify and complete harness steering/interruption behavior](0078-verify-harness-steering.md) *(deterministic steering, cancellation cleanup and late-speech checks; no instantaneous tool preemption)*
- [ ] [0079 Retire turn mode and support one harness execution path](0079-converge-on-harness-execution-path.md) *(needs 0070, 0076, 0077, 0078; not 0067)*
- [ ] [0080 Decide and wire deterministic graph integration CI coverage](0080-deterministic-graph-ci-coverage.md)
- [ ] [0081 Decide longer-lived sessions, durable runs, and recurring-work scope](0081-decide-longer-lived-work.md) *(low-priority decision)*
- [ ] [0082 Decide resident-visible progress and evidence](0082-decide-resident-progress-and-evidence.md) *(low-priority decision)*
- [ ] [0083 Evaluate harness latency and execution budgets](0083-evaluate-harness-latency.md) *(needs 0070; low priority)*
- [ ] [0084 Gate future real-provider account access](0084-gating-future-real-provider-access.md) *(readiness only; does not authorize implementation or account access)*

## Reactive companion sessions and household context

User-confirmed task definitions dated 2026-12-10; 0076 above is implemented,
and 0119, session coordination in 0118, and reactive rules in 0120 are implemented. 0076 and 0119 are independent. 0119 deliberately precedes
lower-numbered 0118; 0120 then adds rule-triggered notification sessions.
The four-task scope is 0076, 0118, 0119, and 0120, without duplicating 0076's
index entry. Broader durable-run and hands-free tasks remain separate.

- [x] [0118 Coordinate foreground and side sessions](0118-session-coordination.md) *(safe pause, one execution/voice owner, in-process resume)*
- [x] [0119 Build fresh household session context](0119-household-session-context.md) *(full available sourced snapshot, replacement seam, fresh-clock reads; simulator-first)*
- [x] [0120 Add reactive household rules and durable triggers](0120-reactive-household-rules.md) *(persistent deadlines, notification-only, no automatic listening; native opt-in)*
- [ ] [0121 Prepare the recording scenarios](0121-prepare-recording-scenarios.md) *(fridge, visible mock mail, calendar, temperature, integration and rehearsal)*

## Long-term memory and future scale

Memory is a separate local-first AI-service milestone. It distinguishes
transcripts, derived memories, observations, and inferences, and requires
dedicated consent and user controls for health memory. Multi-house connectivity
is intentionally later than the single-instance Home Assistant adapter.

The design is recorded in
[ADR 0005](../docs/adr/0005-long-term-memory.md). Task 0039 is the umbrella;
tasks 0045–0048 deliver version 1 and tasks 0049–0053 are follow-ups.

- [ ] 0039 Building Sodalis long-term memory *(needs 0031, 0034)*
- [x] 0045 Building the memory store and index *(needs 0031, 0034)*
- [x] 0046 Building the memory write path *(needs 0045)*
- [x] 0047 Injecting memory into conversations and adding user controls *(needs 0045, 0046)*
- [ ] 0048 Evaluating long-term memory *(needs 0045, 0046, 0047)*
- [x] 0049 Adding the recall_memory tool *(needs 0047)*
- [x] 0050 Adding System 2 memory consolidation (L5–L7) *(needs 0048)*
- [ ] 0051 Adding a Zvec memory index adapter *(needs 0048)*
- [ ] 0052 Ingesting observations into memory *(needs 0047, 0038)*
- [x] 0053 Forgetting memories on request in conversation *(needs 0047)*
- [ ] 0040 Designing multi-house Home Assistant connectivity *(needs 0038)*

## Speech accuracy and live captions

- [x] 0041 Fixing STT transcription accuracy and silence hallucination *(needs 0023, 0024)*
- [ ] 0042 Improving live STT captions *(needs 0035)*

## Continuous integration and delivery

CI, image publishing, and the test-tier policy are recorded in
[ADR 0006](../docs/adr/0006-ci-cd.md); the analysis is in
[evaluations/ci-quality-and-tests.md](../docs/evaluations/ci-quality-and-tests.md).

- [ ] 0065 Adding CI and published images *(needs 0034)*
- [ ] 0066 Adding a formatter and dead-code checks *(needs 0065)*

## TTS processing and Pocket TTS

Tasks 0056–0058 prepare text and audio delivery for long responses. Pocket
TTS stays an explicitly selected host-local provider; its runtime and model
weights are external and must never be bundled. Word timing and transcript
repair build on the local STT seam before playback captions consume the
result.

- [x] 0056 Cleaning Markdown before speech
- [x] 0057 Normalizing Dutch and English speech text *(needs 0056)*
- [x] 0058 Chunking speech by sentence *(needs 0056)*
- [x] 0059 Adding the local Pocket TTS provider *(needs 0057, 0058)*
- [x] 0060 Preprocessing reference voices *(needs 0059)*
- [x] 0061 Aligning transcript words to audio *(needs 0024)*
- [x] 0062 Repairing transcript tails and onset timing *(needs 0061)*
- [x] 0063 Adding speech captions and playback fallback *(needs 0058, 0061, 0062)*
- [x] 0064 Companion dots and accessibility controls

## Hands-free activation

**Superseded on 2026-11-19 by
[ADR 0010](../docs/adr/0010-button-activation-without-wake-word.md).**
Keep the existing UI hold-to-talk and typing unchanged. Wake-word work is out
of scope, and the entire hands-free rollout is deferred. The future direction
is a physical button; its hardware, transport, listening lifecycle and
microphone placement are undecided. The
[evaluation](../docs/evaluations/interaction-modes.md) preserves the research
and explains the revised direction.

These are historical tasks, not ready-to-run backlog or completed features:

| Task | Disposition |
| --- | --- |
| [0085 Activation controller and listening state](0085-activation-controller-and-listening-state.md) | Deferred; current UI unchanged |
| [0086 Wake word, enrolment and Activation settings](0086-wake-word-enrolment-and-activation-settings.md) | Cancelled; do not implement or ship |
| [0087 External trigger push channel](0087-external-trigger-push-channel.md) | Deferred; physical-button transport remains separate from 0120 rule events |
| [0088 Avatar-initiated prompt scheduler](0088-avatar-prompt-scheduler.md) | Deferred; 0120 separately defines bounded notification-only rules, not hands-free activation |
| [0089 Spoken activation acknowledgment](0089-spoken-activation-acknowledgment.md) | Deferred |
| [0090 Hands-free privacy review](0090-privacy-review-before-hands-free-rollout.md) | Superseded; no human privacy approval claimed |
| [0091 Hands-free activation spec](0091-hands-free-activation-spec.md) | Superseded; original requirements archived |

## Simulated home

- [x] [0092 Spec: Home Simulator through its MCP workflow](0092-home-simulator-mcp-spec.md) *(needs 0032; Neo4j path deferred; slices 0093–0097)*
- [x] [0093 Add Home Simulator flag handling to stack selection](0093-home-simulator-stack-selection.md) *(spec 0092)*
- [x] [0094 Add the Home Simulator host bridge and session script](0094-home-simulator-host-bridge-and-session.md) *(needs 0093)*
- [x] [0095 Add the replay advance script](0095-home-simulator-advance-script.md) *(needs 0094)*
- [x] [0096 Add the Home Simulator assistant tools and simulated now](0096-home-simulator-assistant-tools.md) *(spec 0092; parallel to 0093)*
- [x] [0097 Document the Home Simulator path, add the live test, accept ADR 0009](0097-home-simulator-documentation-and-live-test.md) *(needs 0093–0096)*
- [ ] [0098 Spec: Iterative Home Simulator tool-use tuning](0098-home-simulator-harness-tuning-spec.md) *(first cycle complete; revision 2026-12-09 for the rewritten `avatar-support` scenario: 0104–0107; further Azure runs require per-invocation consent)*
- [x] [0099 Implement the first Home Simulator tuning cycle](0099-home-simulator-first-tuning-cycle.md) *(spec 0098; 3/30 to 21/30 grounded passes; reviewed and validated)*
- [x] [0100 Spec: Incremental latest readings and grounded sensor identifiers](0100-home-simulator-latest-reading-index-spec.md) *(needs 0099; slices 0101–0103; ontology-discovery pass 2/10; event-first ablation 8/10, confirmation pending)*
- [x] [0101 Add the bridge's latest-reading index](0101-bridge-latest-reading-index.md) *(spec 0100)*
- [x] [0102 Serve latest readings and source feedback from the index](0102-assistant-latest-readings-from-index.md) *(needs 0101)*
- [x] [0103 Document the latest-reading index](0103-document-latest-reading-index.md) *(needs 0101, 0102)*
- [x] [0104 Generate the Home Simulator dataset on every start](0104-generate-home-simulator-dataset-on-start.md) *(spec 0098 revision)*
- [x] [0105 Compact sensor events and derive power state](0105-compact-sensor-events-and-power-state.md) *(spec 0098 revision)*
- [x] [0106 Add change-only and summary sensor history](0106-change-only-and-summary-sensor-history.md) *(needs 0105)*
- [x] [0107 Checkpointed benchmark for the rewritten scenario](0107-checkpointed-eval-for-rewritten-scenario.md) *(needs 0104, 0105, 0106)*
- [x] [0108 Turn unknown identifiers into corrective feedback](0108-corrective-feedback-for-unknown-identifiers.md) *(spec 0098 revision; first tuning intervention)*
- [x] [0109 Guide whole-window sensor questions to changes and summary](0109-guide-whole-window-sensor-questions.md) *(needs 0108; second tuning intervention)*
- [x] [0110 Clarify window series results](0110-clarify-window-series-results.md) *(needs 0109; deterministic fixes found by the 0109 run)*
- [x] [0111 Page all context candidates for unknown entity URIs](0111-complete-context-candidates-for-unknown-identifiers.md) *(needs 0110; bounded, type-diverse candidate recovery; ontology feedback deferred)*
- [x] [0112 Spec: Home catalogue and grounded identifiers](0112-home-catalogue-and-grounded-identifiers-spec.md) *(needs 0111; runtime home catalogue, ranked rejections, ontology vocabulary check, prompt reminders; tickets 0113–0117)*
- [x] [0113 Add the home catalogue to the replay addendum](0113-home-catalogue-in-replay-addendum.md) *(spec 0112)*
- [x] [0114 Rank corrective rejections and suggest a single best retry](0114-ranked-corrective-rejections.md) *(spec 0112)*
- [x] [0115 Check query_ontology vocabulary before running a query](0115-ontology-vocabulary-check.md) *(spec 0112)*
- [x] [0116 Add agentic persistence and grounding reminders to the base prompt](0116-agentic-prompt-reminders.md) *(spec 0112)*
- [x] [0117 Measure the 0112 change with the checkpointed benchmark](0117-measure-home-catalogue-benchmark.md) *(needs 0113–0116; needs Azure consent)*
