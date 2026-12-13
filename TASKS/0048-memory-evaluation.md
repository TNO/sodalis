# 0048 Evaluating long-term memory

Status: blocked
Priority: high
Subsystem: assistant
Depends on: 0045, 0046, 0047

## Context

[ADR 0005](../docs/adr/0005-long-term-memory.md) requires component and
end-to-end evaluation in Dutch and English. No public Dutch or companion-domain
memory benchmark exists, so the Dutch data must be generated rather than
written by hand.

## Acceptance Criteria

- Add an evaluation harness in `packages/memory/eval`. It drives the memory
  package's public ingest and answer interfaces, and the model roles are
  configurable.
- Generate a Dutch synthetic set with a seeded, reproducible script:
  - Sample elderly Flemish personas from `nvidia/Nemotron-Personas-Belgium`
    (`nl_BE`, CC-BY-4.0, with attribution) by filtering on age.
  - Build a seeded event graph for each persona as the ground truth. It covers
    family, appointments and dates, changing preferences, corrections, health
    facts, transient states, and distractors.
  - Have an LLM render multi-session Dutch dialogues from the graph.
  - Derive the gate, extraction, reconciliation, and QA labels from the graph,
    not from the LLM.
  - Have an LLM judge verify that each planted fact appears in the dialogue,
    and regenerate any session that fails.
  - The rendering model must differ from the extraction model under test.
- Report the following metrics:
  - component metrics: gate precision and recall, extraction F1, and
    reconciliation-action accuracy
  - end-to-end QA on LongMemEval-S (including the knowledge-update and
    temporal subsets) and LoCoMo
  - a machine-translated Dutch subset of LongMemEval-S of about 100 questions,
    with spot checks
  - latency and token use for each role
- Compare the extraction candidates (Qwen3.8-27B, Qwen3.6-35B-A3B,
  Gemma-4-26B-A4B, gpt-oss-20b, and Azure as a ceiling), the gate candidates,
  and the embedding candidates (Qwen3-Embedding-0.6B at 512 dimensions versus
  granite-embedding-311m-multilingual-r2).
- Optionally, run Hy-Memory as a Python baseline on the same data. It is never
  shipped.
- Write the consolidated analysis in `docs/evaluations/memory.md` following
  its README, and add it to the index.

## Implementation Notes

- Keep downloaded datasets, generated dialogues, and raw metrics in ignored
  folders. Commit only the generator, seeds, and small fixtures.
- Check the LoCoMo data license before redistributing any part of it.
- Follow the cloud-consent rule in AGENTS.md for Azure rendering or
  extraction runs.

## Agent Notes

- 2026-10-16 Copilot: Added the harness in `packages/memory/eval` (`pnpm
  eval`): persona sampling from Nemotron-Personas-Belgium (`nl_BE`, age filter,
  attribution in each case), a seeded event graph with labels derived from the
  graph, template and LLM renderers (judge verification, regeneration, template
  fallback; the rendering model must differ from the extraction model), runners
  for the synthetic set, LongMemEval-S (with `--distractors`), LoCoMo (local
  only), and a translated Dutch LongMemEval subset, component and QA metrics,
  and per-role latency and tokens. Unit tests cover the generator, renderers,
  harness, metrics, loaders, and the cloud-URL guard.
- 2026-10-16 Copilot: First local run (two fixture personas, template
  rendering, qwen3:14b, gemma4 gate and judge, qwen3-embedding 0.6B): 16/18 QA,
  gate and extraction 1.00/1.00, reconciliation 22/22 after three pipeline
  fixes. Remaining: LLM-rendered sets with sampled personas, LongMemEval-S,
  LoCoMo, the Dutch subset, and the model comparison. Analysis: [Long-term
  memory evaluation](../docs/evaluations/memory.md).
- 2026-10-18 Copilot: Completed the six-persona, LLM-rendered Dutch set,
  extraction/gate/embedder comparisons, no-memory baselines, LoCoMo,
  PersonaMem-v2, and a matched 50-question LongMemEval-S subset: 32/50 in
  English and 30/50 in machine-translated Dutch. One Dutch case timed out and
  was retried individually. Azure remains unmeasured because no Azure endpoint
  is configured and a cloud run requires explicit consent. Results and
  reproducible local commands are in
  [Long-term memory](../docs/evaluations/memory.md).
- 2026-10-18 Copilot: Added `SystemOneHttpGate` (`EVAL_GATE_PROVIDER=systemone`)
  and tried vLLM Semantic Router decision models as the gate on CPU.
  Vela-2.0-0.3B and d3-edge were fast but separated worthy turns poorly (AUC
  at most 0.55 and 0.86, against 0.998 for gemma4 e4b); d3-nano did not fit
  the 8 GiB VM. The gemma4 gate stays. See
  [Long-term memory](../docs/evaluations/memory.md).
- 2026-12-13: Added `pnpm --filter @sodalis/memory eval demo`, an isolated
  synthetic service-lifecycle runner with real SQLite and two restarts.
  Ten checks pass with scripted model roles; no provider calls are made.
  Found and fixed forgotten facts returning through linked source transcripts:
  the explicit forget operation now removes its superseded chain and source
  turns plus paired replies atomically, retaining unrelated facts and turns.
  A public service regression test reproduced the defect before the fix.
  This is not live-model, speech, or Pi forget-tool acceptance. The full task
  remains blocked on the approximately 100-question Dutch subset and fresh
  model-quality/ceiling evaluation; no cloud run was authorized or performed.
  Full `pnpm test`, `pnpm typecheck`, `pnpm build` and `pnpm docs:build` passed.
  Updated current server/harness documentation to distinguish conversational
  source deletion from unchanged manual item deletion and Pi's boundary.
  Consolidated findings: [memory evaluation](../docs/evaluations/memory.md#synthetic-demo-lifecycle-2026-12-13).
