# Harness latency and execution budgets

Status: partial; mock orchestration measured, live voice latency unmeasured.
Date: 2026-12-13.

## Summary and recommendation

Prepared Pi sessions move session construction out of the foreground request
in this mock workload. They do not remove the real model's inference, Home
Simulator reads, STT, or speech synthesis. Do not present these millisecond
results as a resident's response time or as evidence of provider KV-cache reuse.

Measure the selected recording stack's end-of-speech to first audible answer
before changing workflow budgets or choosing a model.

## Scope

The real `CompanionWorkflows`, `PreparedSession`, Pi session and home-tool
interfaces are exercised with an in-process faux model and synthetic graph and
sensor reader. No `.env` is read and no external request is made.

Two workloads are compared: a direct conversation answer and a three-tool
sensor journey (`find_entities`, `inspect_neighborhood`, `read_external_data`).
Every sample checks the terminal answer, model-turn/tool-call counts, absence
of tool errors and actual reuse of the single constructed prepared session.

## Method and hardware

Node 24.13.0, macOS ARM64, on the development host. No CPU model or memory size
was recorded, so cross-machine comparisons are not justified.

Thirty samples per workload and mode, with one excluded warm-up per condition.
Cold/prepared order alternates. Timing uses `performance.now()`, from workflow
start to terminal text. Preparation is measured separately and excluded from the
prepared foreground timing. Percentiles use nearest rank: p50 is sample 15 and
p95 sample 29 of the sorted 30 observations. The small sample count is suitable
for a local descriptive comparison, not a stable tail-latency SLA.

Reproduction is in the [stack reference](../development-stack.md#measure-mock-harness-latency).

## Results

All 120 measured workflows returned the expected answer.

| Workload | Mode | Answer p50 (ms) | Answer p95 (ms) | Preparation p50 (ms) | Foreground construction p50 (ms) | Model turns / tool calls |
| --- | --- | --- | --- | --- | --- | --- |
| Conversation | Cold | 1.898 | 2.956 | 0 | 1.660 | 1 / 0 |
| Conversation | Prepared | 0.279 | 0.421 | 2.137 | 0 | 1 / 0 |
| Sensor | Cold | 2.618 | 3.585 | 0 | 1.722 | 4 / 3 |
| Sensor | Prepared | 0.917 | 1.496 | 2.011 | 0 | 4 / 3 |

The synthetic context-refresh median rounds to 0.000 ms; it only builds a
short string. It is not a measurement of a Home Simulator context refresh.
The prepared waiting turn is outside the foreground model-turn counts.

## Analysis

The default limits remain 8 model responses, 16 tool calls, 8 steering inputs
and a 60-second workflow timeout. The sensor fixture uses half the model-turn
budget and three tool calls. Preparation costs an extra waiting model turn and
maintains an unowned session, even when the resident never asks a question.
No measured inference cost exists here to justify increasing or reducing the
limits. Millisecond mock execution cannot establish whether the 60-second
timeout is appropriate for the recording model.

## Limitations

No microphone, STT, provider network, model inference, real household-context
loading, memory retrieval, TTS, browser playback or avatar is measured. Cold
means a newly constructed Pi session, not an unloaded model or empty provider
cache. The faux model emits deterministic canned answers; it cannot prove
answer quality or a real inference speedup. Session-construction timing is
part of answer timing, not an independent amount to add to it.

## Open items

- Measure cold/prepared workflows with the selected local recording model and
  real simulator context, retaining the same boundaries and workload.
- Measure end-of-speech, final STT, terminal text, first TTS PCM and first
  playback to characterize actual resident latency.
- Only then assess the existing limits; no new target threshold is approved.
