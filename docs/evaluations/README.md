# Evaluations

This folder holds the **final, consolidated analysis** of every Sodalis
evaluation, such as the alternate STT, TTS, and LLM provider tasks
(`TASKS/0035`–`0037`). Write one document per evaluation here, so readers have
a single place to find conclusions.

## Conventions

- Name the file after the subject, for example `tts-providers.md`, and add
  it to the index below.
- Each document states its status and date, and has these sections:
  - summary and recommendation
  - scope
  - method and hardware
  - results
  - analysis
  - limitations
  - open items
- Keep setup and reproduction commands in
  [`../development-stack.md`](../development-stack.md) and link to them;
  do not duplicate them here.
- Keep per-session progress in the task's Agent Notes. Put conclusions here
  and link this document from the task.
- Generated audio, model weights, and raw metrics stay in the ignored
  `models/` folder; record only the measured results.

## Index

| Evaluation | Task | Status |
| --- | --- | --- |
| [Mac video lip sync and avatar rendering](mac-video-avatar.md) | 0122 | Offline comparisons, steady-lid atlas, speech-to-motion driver, head and blink layer, and a second portrait documented; live playback remains open |
| [Dutch TTS models on Hugging Face for a Mac host](dutch-tts-hugging-face.md) | 0036 | Research complete; Mac quality and latency unmeasured |
| [Mac-native STT and TTS options](macos-speech-options.md) | 0035, 0036 | Research complete; no new benchmarks |
| [Dutch TTS providers](tts-providers.md) | 0036 | Complete |
| [Alternate STT providers](stt-providers.md) | 0035 | Complete; Azure measured on private clips only, Redux not measured |
| [Alternate LLM providers](llm-providers.md) | 0037 | Complete |
| [Long-term memory](memory.md) | 0048, 0049, 0050, 0051 | Historical local model evaluation and 2026-12-13 offline demo lifecycle complete; larger Dutch subset and Azure ceiling remain |
| [CI test tiers and code quality tooling](ci-quality-and-tests.md) | 0065, 0066 | Complete |
| [Companion harness graph retrieval](companion-harness.md) | 0067, 0070 | Provenance-backed offline sensor journey verified; live-model quality/latency unmeasured |
| [Harness latency and execution budgets](harness-latency.md) | 0083 | Mock cold/prepared orchestration measured; live voice latency unmeasured |
| [SparkLive photoreal video avatar](sparklive-photoreal-avatar.md) | — | FlashHead Lite tested on Spark and Mac; live playback and concurrent workload unmeasured |
| [FlashHead acceleration on Apple Silicon](flashhead-mac-acceleration.md) | — | Metal and quantization research; full-size real-time generation unverified |
| [LiveAvatar performance and Sodalis fit](liveavatar-performance.md) | — | Source research complete; Mac and Spark inference unmeasured |
| [audio.cpp in the browser](audio-cpp-browser.md) | — | Source research complete; browser execution and deployment untested |
| [Model-aware harness compatibility](model-harness-compatibility.md) | 0098 (related research) | Research complete; domain recovery prioritized, model-specific uplift unmeasured |
| [Home Simulator tool-use tuning](home-simulator-tool-use.md) | 0098–0100, 0104–0112 | Rewritten scenario: baseline 33/45; candidates 37/45 (0108–0110), 37/45 (0108–0111) and 38/45 (0112 catalogue: identifiers fully grounded, fewer calls; household presence claim and a weather paging dip remain). Earlier scenario: 3/30 to 21/30; event-first 8/10; expanded 9/12 |
| [Ontology feedback after an empty SELECT](ontology-empty-result-vocabulary-feedback.md) | 0098, 0111 (related research) | Research complete; vocabulary-only feedback is conditional and untested with a model; deferred from 0111 |
| [Grounding identifiers in LLM tool use](identifier-grounding-for-tool-use.md) | 0112 (related research) | Research complete; host-built catalogue, ranked rejections and vocabulary check implemented in 0112; measured 38/45 with all identifiers grounded |
| [MetaHuman and Fab licensing](metahuman-fab-licensing.md) | 0054 | Research note; distribution questions open |
| [Personal-assistant memory and embodiment for older adults](personal-assistant-memory-and-embodiment.md) | 0039, 0054 | Research complete; implementation and user validation remain |
| [Pi ecosystem packages for the read-only email and calendar readers](pi-packages-for-account-readers.md) | 0072, 0074 | Research complete; no third-party/provider packages implemented |
| [Security review: read-only email journey](email-journey-security-review.md) | 0072 | Complete; static review, no vulnerabilities found |
| [Hands-free interaction modes for the tablet](interaction-modes.md) | 0085–0091 | Superseded 2026-11-19 by ADR 0010; current UI unchanged, wake word out of scope, future physical button undecided |
