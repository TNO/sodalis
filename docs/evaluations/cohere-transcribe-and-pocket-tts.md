# Cohere Transcribe 2 STT and Pocket TTS (desk evaluation)

Status: research complete as of 2026-12-09. Desk evaluation from upstream
model cards only; **no new Sodalis model benchmark or head-to-head Dutch run**.
Pocket is now the selected default, with a host-local launcher. Setup and reproduction commands belong in
[development-stack.md](../development-stack.md); none are added here.

## Summary and recommendation

- **STT: keep Parakeet TDT 0.6B v3 (sherpa-onnx, CPU) as the default.** Cohere
  Transcribe 2 and 2 Nano are more accurate on Cohere's own published
  benchmarks, including Dutch, but upstream documents only GPU/server
  runtimes and offline (non-streaming) decoding. Nothing shows they stay within
  real time on a CPU-only host, which is Sodalis's baseline
  ([stt-providers.md](stt-providers.md)).
- **Worth a Sodalis benchmark: Cohere Transcribe 2 Nano.** It is Apache-2.0
  (Parakeet weights are CC BY 4.0), covers Dutch and English, and the model
  card lists community GGUF (CrispASR) and MLX builds for local CPU/Apple
  silicon. Run it on the Sodalis Dutch corpora before any adapter work.
- **Cohere Transcribe 2 (2B) is a GPU/server candidate only**, unless a CPU
  or Apple-silicon run proves otherwise.
- **TTS: Pocket TTS is now the default through Sodalis's local host wrapper,
  with caveats.** The official card lists English, French, German, Portuguese,
  Italian and Spanish; **Dutch is not an official language**. The selector
  uses the `pockettts.cpp` wrapper and local model artifacts,
  not Kyutai's official Python runtime/checkpoints. Earlier Sodalis Dutch
  trials used that community runtime and a locally generated Piper reference
  voice ([dutch-tts-hugging-face.md](dutch-tts-hugging-face.md)). The later
  host launcher uses the `alba` preset; its quality has not been evaluated.

## Scope

Compare the two Cohere models with the Parakeet model Sodalis ships
(`nvidia/parakeet-tdt-0.6b-v3`, converted to int8 ONNX for sherpa-onnx; see
[stt-providers.md](stt-providers.md)) on language coverage, streaming and
latency, runtime and platform, licence, and quality evidence. Also record the
official capabilities and restrictions of `kyutai/pocket-tts`. Only upstream
model cards and their linked first-party material were used. The existing
Pocket TTS provider is now the default; this evaluation includes no new
benchmark.

## Method and hardware

Read the Hugging Face model cards on 2026-12-09 and the Hub API metadata for
licence, gating and revision. No audio was run and no hardware was used.
Cohere's numbers are its own runs or leaderboard results (the card says
leaderboard rows are the leaderboards' published results and the rest are
Cohere's own runs). Throughput (RTFx) figures are for server GPUs
(H100/H200), not for the CPU host Sodalis targets.

Card revisions read (Hub API `sha`):

| Model | Revision | Licence (Hub metadata) |
| --- | --- | --- |
| [`CohereLabs/cohere-transcribe-2.0`](https://huggingface.co/CohereLabs/cohere-transcribe-2.0) | `48365bd7…` (2026-12-07) | Apache-2.0, not gated |
| [`CohereLabs/cohere-transcribe-2.0-nano`](https://huggingface.co/CohereLabs/cohere-transcribe-2.0-nano) | `5c711e69…` (2026-12-07) | Apache-2.0, not gated |
| [`nvidia/parakeet-tdt-0.6b-v3`](https://huggingface.co/nvidia/parakeet-tdt-0.6b-v3) | `541d1f99…` (2026-08-05) | CC BY 4.0, not gated |
| [`kyutai/pocket-tts`](https://huggingface.co/kyutai/pocket-tts) | `64d365c7…` (2026-12-03) | CC BY 4.0, gated (`auto`) |

## Results

### STT comparison

| | Parakeet TDT 0.6B v3 | Cohere Transcribe 2 Nano | Cohere Transcribe 2 |
| --- | --- | --- | --- |
| Parameters | 600M | 450M | 2B |
| Architecture | FastConformer-TDT | FastConformer encoder, Transformer decoder | Same family |
| Languages | 25 European, including Dutch and English | 14: en, fr, de, it, es, pt, el, nl, pl, ar, zh, ja, ko, vi | Same 14 |
| Language ID | Automatic | Automatic or explicit; auto is weaker on clips under 4 s | Same |
| Output | Punctuation, capitalization, word and segment timestamps | Verbatim or clean text, word timestamps, forced alignment | Same |
| Streaming | Not stated on the card; Sodalis uses snapshot re-transcription | **No native streaming**; offline model, with VAD-segmented streaming in vLLM | Same |
| Long audio | Up to 24 min with full attention (A100 80GB), 3 h with local attention | Split automatically at quiet points beyond 35 s | Same |
| Documented runtimes | NeMo, NeMo-Speech.cpp (GGUF), Transformers; Sodalis uses a sherpa-onnx int8 conversion | Transformers (Python 3.11+, main branch), vLLM, fast-gpu-asr (NVIDIA); community CrispASR GGUF, mlx-audio, Rust port | Same |
| Licence | CC BY 4.0 (attribution) | Apache-2.0 | Apache-2.0 |

Sources: Parakeet card (languages, long audio, licence, runtimes); Cohere
cards (parameters, languages, usage, ecosystem, limitations). Both Cohere cards
state "No native streaming" under Limitations and that free-form prompts,
custom vocabulary and speaker diarization are not supported.

### Vendor-reported accuracy (not comparable to Sodalis corpora)

All values are from the Cohere 2.0 card's tables; lower is better.

| Metric | Parakeet v3 | Cohere 2 Nano | Cohere 2 |
| --- | --- | --- | --- |
| Open ASR Leaderboard English, 9-set WER | 6.95% | 5.77% | 4.97% |
| FLEURS Dutch WER | 7.49% | 4.80% | 3.48% |
| FLEURS English WER | 4.84% | 3.95% | 2.98% |
| Open ASR RTFx (1×H200, batch) | 14,320 | 20,472 | 8,718 |

Cohere reports a 14-language FLEURS average of 4.51% for Nano and 2.99% for
the 2B model; the card shows `n/a` for Parakeet's average because Parakeet
does not cover Arabic, CJK or Vietnamese. Cohere also reports a 0.00%
(2B) and 0.61% (Nano) non-speech-output rate on HushBench, against 48.71% for
its previous model; Parakeet was not listed on that benchmark.

### Sodalis baseline for Parakeet

Existing Sodalis measurements, hardware and caveats are in
[stt-providers.md](stt-providers.md): 8.6% WER at RTF 0.12 on six private
Dutch clips and 17.2% on the six-clip MLS Dutch subset, on laptop CPU. These
are **not on the same corpora or metric** as the Cohere table above.

### Pocket TTS (official card)

| Topic | Official statement |
| --- | --- |
| Languages | English, French, German, Portuguese, Italian, Spanish; "additional languages may be added". **No Dutch.** Non-English models also have larger 24-layer variants that are higher quality but slower. |
| Size, speed | About 100M parameters; about 200 ms to first audio chunk; about 6× real time on a MacBook Air M4 CPU; uses 2 CPU cores |
| Runtime | CPU; Python 3.10–3.14; PyTorch 2.5+; `pocket-tts serve` runs an HTTP server on port 8000. On Linux, the default pip install pulls CUDA PyTorch (about 3 GB); use the CPU index. |
| Streaming, length | Audio streaming; handles arbitrarily long input |
| Voices | About 25 named voices; voice cloning from a WAV file or exported `.safetensors` embedding. Cloned output reproduces the sample's recording quality. |
| GPU | Not officially supported. `serve` and the Docker image always run on CPU. One T4 measurement showed about 2.6× speed-up on a weak x86 CPU. |
| Not supported | Inserting silence in text to generate pauses |
| Licence | CC BY 4.0 weights; gated on Hugging Face (accept conditions). Voice licences are listed separately in the `kyutai/tts-voices` repository. |
| Prohibited use | Illegal, harmful, deceptive or fraudulent use; voice impersonation or cloning **without explicit and lawful consent**; misinformation or presenting generated audio as genuine recordings; harmful, abusive or privacy-invasive content |

## Analysis

- **The quality claims favour Cohere, but they are vendor-run and
  English/FLEURS-centred.** Cohere's Dutch gain over Parakeet on FLEURS
  (3.48% / 4.80% vs 7.49%) is a large gap, yet FLEURS is read speech. Sodalis
  cares about short, conversational Dutch utterances. The Cohere card itself
  shows auto language detection degrades on clips under 4 s
  (+2.29 pp for Nano on Common Voice clips under 3 s), so Sodalis should pass
  `nl` or `en` explicitly, since session creation already carries a locale.
- **Latency is the main unknown.** The headline RTFx numbers are batch
  throughput on H100/H200 and say nothing about CPU latency for one 3–8 s
  utterance. Cohere gives a small-batch latency only for the 2B model on a
  B200 (0.14 s per 60 s of audio). Sodalis already has Parakeet re-transcription
  fast enough for about 0.5 s live captions; an offline Cohere model would use
  the same snapshot approach and must meet the same bound.
- **Platform fit.** Cohere's official paths target NVIDIA GPUs (vLLM,
  fast-gpu-asr) or Python 3.11+ with a Transformers build from `main`
  ("will be in its next release"). CPU and Apple support listed on the card
  are community ports (CrispASR, mlx-audio), whose accuracy and licensing for
  the converted artifacts were not verified here. A Compose service would need
  a new container, unlike the existing sherpa-onnx Parakeet image.
- **Licence.** Apache-2.0 simplifies redistribution against CC BY 4.0 with
  attribution, but the Parakeet licence is already handled in the published
  image. This is not a deciding factor.
- **Features Sodalis does not need yet.** Word timestamps and forced alignment
  would help [task 0061](../../TASKS/0061-align-transcript-words-to-audio.md)
  (lip-sync alignment). Cohere reports timing evaluation on English, French
  and Dutch only. Parakeet also provides word timestamps.
- **Pocket TTS.** Official support stops short of Dutch, so Sodalis's current
  default Dutch path relies on the community `pockettts.cpp` runtime and
  local voice conditioning; it falls outside upstream's language guarantees.
  Selection is `TTS_PROVIDER=pocket-http` and routes through the
  authenticated host wrapper; the native runtime remains bound to loopback.
  Voice cloning is the sensitive feature: Sodalis should ship no cloned or
  third-party-voice pack without documented consent and should honour the
  prohibited-use terms. Existing Sodalis trials found raw digits garbled and
  need number normalisation first
  ([dutch-tts-hugging-face.md](dutch-tts-hugging-face.md)). The lack of pause
  control also matters for speech with numbers or lists.

## Limitations

- No head-to-head result exists. Cohere's tables are vendor-reported, on public
  benchmarks, with Cohere's own text normalisation. Sodalis's Parakeet numbers
  use a different corpus and metric; they must not be compared directly.
- Cohere's tables report no CPU or Apple-silicon speed, no memory footprint,
  and no ONNX/sherpa-onnx path. The community builds listed on the card
  were not inspected.
- The card's results may change; the leaderboard values quoted are from
  its 2026-12-04 snapshot.
- Hub metadata (licence, gating) was read on 2026-12-09 and may change. The
  Pocket TTS licence for each voice was not reviewed.
- Pocket TTS has no official Dutch checkpoint, and its card has no accuracy
  benchmark; there is no listening or WER result for the default `alba` voice.

## Open items

Record these in this folder when run, using the existing Parakeet harness
(`scripts/stt-benchmark.ts`, `scripts/stt-live-captions.ts`) and the same
corpora as [stt-providers.md](stt-providers.md):

1. **Dutch and English WER**: Parakeet v3 vs Cohere 2 Nano vs Cohere 2 on the
   MLS Dutch subset and the private clips, with explicit `nl`/`en` and
   `clean` vs `verbatim` recorded, plus longer and noisier recordings.
2. **CPU latency and memory**: final-transcript time, RTF, peak memory and
   cold start for 3–8 s and 30 s utterances, on laptop CPU and on Apple
   silicon, for each candidate runtime (CrispASR GGUF, mlx-audio) and the
   exact artifact revision and licence.
3. **Live captions**: whether snapshot re-transcription stays within about
   0.5 s of speech and whether earlier words are rewritten, compared with
   Parakeet.
4. **Short-utterance behaviour**: clips under 4 s, silence and noise
   (hallucination rate), mirroring the existing probes.
5. **Pocket TTS**: decide whether to evaluate official languages only
   (English plus the other five) or Dutch via community or locally
   conditioned models; record voice-licence, consent and gating decisions,
   number normalisation, first-audio latency and Parakeet round-trip WER with
   `scripts/tts-compare.py`.
