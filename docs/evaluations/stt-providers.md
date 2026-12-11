# Alternate STT provider evaluation (task 0035)

Status: the original comparison was completed on 2026-10-16. Later,
limited experiments are identified separately below. It includes a live
Azure real-time run on the six private
Dutch clips. Azure has not been run on the MLS subset, and no Parakeet
Redux measurement exists; see [Limitations](#limitations).
Setup and reproduction commands are in
[development-stack.md](../development-stack.md#try-local-whistle-or-parakeet-tdt-in-compose).

## Summary

- **Keep NVIDIA Parakeet TDT 0.6B v3 (sherpa-onnx, CPU) as the default.**
  It is the most accurate engine that stays within real time on a CPU-only
  host. Whisper Medium and the Large models are more accurate, but on CPU
  they are 2–5 times slower than real time.
  - **Six private Dutch clips (laptop CPU):** 8.6% WER at a real-time factor
    (RTF) of 0.12, and every clip finished well within real time. The errors
    that remain are reference typos, numbers written as words, and accepted
    spelling variants.
  - **Six-speaker MLS subset:** 17.2% WER, roughly half of Whistle's.
- **Whisper.cpp has no model that is both accurate and fast enough on a
  CPU-only host.**
  - Small (11.1% WER, RTF 0.69) exceeded real time on one clip.
  - Base is fast but has 30.9% WER.
  - Medium and larger models are slower than real time on every clip.

  Whisper stays available, mainly for languages outside Parakeet's 25
  European ones, or on a Mac with Metal.
- **Cactus Whistle is the fastest but least accurate.** It made 30.2% WER on
  the MLS subset and stays an opt-in profile.
- **Azure AI Speech real-time recognition is an opt-in cloud provider**
  (`STT_PROVIDER=azure`).
  - It streams each utterance to Azure while the user speaks and serves
    Azure's running hypothesis as live captions.
  - At most 30 s of audio per utterance is sent; there is no fallback to or
    from it, and the conversation card discloses cloud processing.
  - **Live run, six private Dutch clips:**
    - 11.1% WER, of which 2 errors are real misrecognitions. Shipping
      Parakeet scored 7.4% with none.
    - The final transcript arrived 0.13–0.27 s after the audio ended,
      against 0.6–2.6 s for Parakeet.
    - No caption update rewrote earlier words.
  - Use it when steady, fast captions matter more than keeping audio local;
    it costs about $1 per audio hour.
- **No Parakeet Redux adapter.** Its weights are CC BY 4.0, but its Photon
  runtime depends on `kestrel-kernels`, which requires a separate written
  agreement. The broader Cactus engine is also not bundled, because of its
  license.
- **Live captions:** Parakeet re-transcription is fast enough for interim
  captions that trail speech by about 0.5 s. Nemotron 3.5 true streaming
  never rewrote earlier words but was less accurate. Shipping Sodalis uses
  Parakeet snapshots; Nemotron remains a follow-up
  ([task 0042](../../TASKS/0042-live-stt-captions.md)).

## Scope and contract

Task 0035 evaluates Cactus, Azure AI Speech, and Moondream Parakeet Redux as
alternate STT implementations against the Sodalis STT contract. The criteria
are:

- Dutch support and accuracy;
- interim (partial) behavior;
- cancellation;
- latency;
- licensing;
- Windows, Linux, and macOS deployment;
- no browser access to an engine or cloud service, and no silent cloud
  fallback.

During the work the comparison was extended to:

- original NVIDIA Parakeet TDT v3, which has been the default since
  2026-10-05;
- Whisper.cpp models from Base to Large-v3 Turbo;
- NVIDIA Nemotron 3.5 ASR streaming, in an isolated experiment only.

**The contract in brief.** The browser talks only to the Sodalis speech API:

1. `POST /api/speech/stt/sessions` with `nl-NL` or `en-US`;
2. audio chunks;
3. optionally `/partial`, for a replaceable interim transcript;
4. `/finish`;
5. `DELETE` to cancel.

Engines are selected only by server-side `STT_PROVIDER`. A streaming engine
receives each audio chunk as it arrives. Session creation then returns
`partialIntervalMs`, `provider`, and `cloud`: the browser polls `/partial`
at that interval, and `/partial` returns the recognizer's latest hypothesis
without new recognition.

## Method

### Corpora

- **MLS Dutch test subset** (`scripts/stt-benchmark.ts`).
  - One 10–18 s clip from each of six test speakers, 215 reference words.
  - Sent through the public Sodalis STT API on loopback only.
  - Lowercased word comparison without Dutch spelling normalisation.
- **Private Dutch recordings.**
  - Six short M4A clips of 3.6–8.4 s with one reference transcript each,
    81 reference words.
  - Scored after case-folding and removing punctuation.
  - The recordings and raw results stay outside the repository.
- **Short probes.** A synthetic "Hoe oud bent u?" in WAV and WebM, 3 s of
  silence, and 44–46 s multi-passage recordings.

### Timing

- **Final transcript.** The whole clip is uploaded first. Only the `/finish`
  request is timed: audio conversion plus recognition, without recording
  time or model loading.
- **RTF** is finish latency divided by audio duration; the overall value is
  weighted by total audio. Below 1.0 means faster than real time.
- **Live captions.** Each clip is replayed as 200 ms chunks at real-time
  pace, with real decoding, against the engine port directly. Two
  strategies were compared:
  - *redecode:* re-transcribe all audio received so far whenever the engine
    is idle;
  - *stream:* push chunks into a streaming Nemotron session.

  Browser capture, encoding, and upload are simulated.
- **Live captions through the Sodalis API (2026-10-16).**
  `scripts/stt-live-captions.ts` measures the shipping path end to end:
  - each clip is converted to WebM/Opus, as Chromium's `MediaRecorder`
    produces it;
  - 200 ms chunks are uploaded at real-time pace to the public STT session
    API;
  - `/partial` is polled at the interval the server advertises (250 ms for
    Azure, 1.5 s for local engines), and then `/finish` is called.

  "Final latency" is measured from the end of the audio. It includes waiting
  for the last caption poll.

### Hardware

- **MLS subset (2026-10-05).** A Mac.
  - Compose Whisper Base ran in a container; Whisper Small and Medium ran
    natively with Metal.
  - Whistle and Parakeet ran as CPU containers in a Podman VM; Parakeet
    needed the 8 GB VM.
  - The exact machine and VM CPU allocation were not recorded.
- **Private clips (2026-10-09 and 2026-10-15).** A laptop with an Intel
  i7-1355U (12 logical CPUs, no GPU), WSL2 Ubuntu, and 7.6 GiB available to
  Docker. CPU only.
  - The main Sodalis Compose stack was running during the 2026-10-15
    measurements.
  - Parakeet and Nemotron used sherpa-onnx 1.13.8 with 4 threads and greedy
    decoding.
  - Those two ran in the benchmark's own sherpa-onnx server, which serves
    Whisper.cpp's `/inference` protocol through the Sodalis Whisper.cpp
    adapter. This is **not** the shipping `parakeet-tdt` service and
    adapter, which use the same model and sherpa-onnx version with 2
    threads. The shipping service was measured only on the MLS subset.
  - Whisper.cpp v1.9.4 used `--no-gpu` and `GGML_NATIVE=OFF`.
  - The harness and recordings are not committed, so these runs cannot be
    reproduced from the repository alone.

- **Live captions through the Sodalis API (2026-10-16).**
  - The same laptop, with no other Sodalis stack running.
  - The speech API and shipping Parakeet service ran as containers from this
    branch.
  - Azure ran on the `soladis-foundry` Speech resource, reached over the
    laptop's internet connection.
  - Each provider was run once.

The two corpora are not comparable with each other: they differ in speakers,
length, recording conditions, and reference quality.

## Results

### MLS Dutch subset (215 words)

| Engine | Word errors | WER | Latency per clip | Notes |
| --- | ---: | ---: | --- | --- |
| Whisper.cpp Base (Compose CPU) | 77 | 35.8% | — | |
| Whisper.cpp Small (native, Metal) | 49 | 22.8% | — | |
| Whisper.cpp Medium (native, Metal) | 25 | 11.6% | — | "Hoe oud bent u?" became "Hoe uit bent u?" |
| Cactus Whistle/Needle (CPU container) | 65 | 30.2% | ~137–252 ms | Misheard the synthetic question; empty for silence |
| Parakeet TDT v3 (CPU container) | 37 | 17.2% | 394–700 ms | WAV question correct; WebM gave "Who oud bent u?"; empty for silence |

### Private Dutch clips, final transcript (81 words, laptop CPU)

| Engine | WER | Overall RTF | Clips at RTF ≤ 1.0 | Per-clip RTF | Model files |
| --- | ---: | ---: | ---: | ---: | ---: |
| Whisper Base | 30.9% | 0.22 | 6 / 6 | 0.16–0.34 | 142 MB |
| Whisper Small | 11.1% | 0.69 | 5 / 6 | 0.54–1.08 | 466 MB |
| Whisper Medium | 6.2% | 2.24 | 0 / 6 | 1.70–3.65 | 1.5 GB |
| Whisper Medium Q5_0 | 7.4% | 2.46 | 0 / 6 | 2.02–3.57 | 515 MB |
| Whisper Large-v3 | 3.7% | 4.78 | 0 / 6 | 3.55–8.25 | 2.9 GB |
| Whisper Large-v3 Turbo | 2.5% | 3.82 | 0 / 6 | 2.71–6.50 | 1.6 GB |
| Whisper Large-v3 Turbo Q5_0 | 2.5% | 3.88 | 0 / 6 | 2.83–6.46 | 548 MB |
| **Parakeet v3 (sherpa-onnx 1.13.8)** | **8.6%** | **0.12** | **6 / 6** | 0.11–0.13 (0.23 cold) | 640 MB |
| Parakeet v3 (sherpa-onnx 1.12.40) | 11.1% | 0.08 | 6 / 6 | ≤ 0.11 (0.14 cold) | 640 MB |
| Nemotron 3.5, 560 ms, whole clip | 13.6% | 0.38 | 6 / 6 | 0.35–0.46 | 651 MB |

Each Whisper model was run once. Parakeet and Nemotron were run three times:
WER was identical across repeats, and overall RTF varied by at most 0.02.
"Cold" is the first request to a freshly started engine.

### Where the private-clip errors come from

| Engine | Errors (WER) | Reference typos | Numbers as words | Accepted variants | Remaining |
| --- | ---: | ---: | ---: | ---: | ---: |
| Whisper Large-v3 Turbo | 2 (2.5%) | 2 | 0 | 0 | 0 |
| Whisper Medium | 5 (6.2%) | 2 | 0 | 3 | 0 |
| Parakeet v3 (1.13.8) | 7 (8.6%) | 2 | 2 | 3 | 0 |
| Whisper Small | 9 (11.1%) | 2 | 0 | 0 | 7 |
| Nemotron 3.5, 560 ms | 11 (13.6%) | 2 | 2 | 2 | 5 |

- **Reference typos:** "herrineren" and "beantworden" in the references are
  charged as errors against engines that spell the words correctly.
- **Numbers as words:** Parakeet and Nemotron write "vijf voor twaalf" where
  the reference has "5 voor 12".
- **Accepted variants:** "me" for "mij", and "wegga" for "weg ga".
- **Nemotron's remaining errors** include German "mein Name" for "mijn naam",
  even with Dutch forced.

### Live captions (private clips, laptop CPU)

The values are means over six clips, with the worst case in brackets; ranges
cover two repeat runs.

| Engine / strategy | First caption | Caption lag | Final latency | Updates rewriting earlier words | Final WER |
| --- | ---: | ---: | ---: | ---: | ---: |
| Whisper Small / redecode | 9.74 s | 5.18 s [5.53] | 8.29 s [9.29] | — (≤ 1 caption per clip) | 11.1% |
| Whisper Base / redecode | 1.61 s | 1.96 s [6.34] | 3.18 s [6.06] | 5 / 20 | 30.9% |
| **Parakeet v3 / redecode** | 1.54–1.59 s | 0.54 s [1.04] | 1.05 s [1.62] | 11–14 / 44 | **8.6%** |
| **Nemotron 3.5, 560 ms / stream** | 2.18–2.31 s | **0.18–0.24 s** [0.93] | **0.44–0.51 s** [0.72] | **0 / 38** | 13.6% |
| Nemotron 3.5, 1120 ms / stream | 2.65 s | 0.26 s [0.38] | 0.30 s [0.46] | 0 / 17 | 17.3% |

- **Caption lag** is processing delay after the audio a caption covers; it
  excludes model lookahead.
- **Final latency** is measured from the end of the clip.

### Live captions through the Sodalis API (private clips, 2026-10-16)

Each provider was run once. Times are means over six clips, with ranges in
brackets.

| Provider | WER | First caption | Final latency | Caption updates | Updates rewriting earlier words |
| --- | ---: | ---: | ---: | ---: | ---: |
| **Azure real-time** (`soladis-foundry`) | 11.1% (9 / 81) | 1.97 s [1.51–2.27] | **0.21 s** [0.13–0.27] | 65 | **0** |
| Parakeet TDT v3 (shipping service) | **7.4%** (6 / 81) | 2.38 s [1.75–3.73] | 1.40 s [0.59–2.60] | 16 | 3 |

The errors break down as follows:

| Provider | Reference typos | Numbers as words | Accepted variants | Remaining |
| --- | ---: | ---: | ---: | ---: |
| Azure real-time | 2 | 0 | 5 | 2 |
| Parakeet TDT v3 | 2 | 2 | 2 | 0 |

- **Azure writes digits** ("5 voor 12"), matching the reference.
- **Azure's accepted variants** are "me" for "mij", "wegga", and
  "hierbinnen" for "hier binnen".
- **Azure's remaining errors** are one misrecognition: "achterneef" became
  "18e neef".
- **This run's Parakeet WER (7.4%) differs from the earlier 8.6%** because
  the input differs: browser-like WebM/Opus instead of the original M4A,
  through the shipping service.

### Contract compatibility and configuration matrix

| Candidate | Dutch accuracy | Interim | Cancellation | Latency | License | Windows / Linux / macOS | Sodalis integration |
| --- | --- | --- | --- | --- | --- | --- | --- |
| **Parakeet TDT v3**, sherpa-onnx, CPU | Most accurate within real time on CPU: MLS 17.2%, private clips 8.6% | Sodalis snapshot interim | Aborts the request; inference already running continues | RTF 0.12 on laptop CPU | Weights CC BY 4.0 (attribution); runtime Apache-2.0; conversion repo terms to check before publishing an image | Compose on all three; tested on Linux/WSL2 and in a macOS Podman VM; needs more than 2 GB of VM memory | **Default.** `STT_PROVIDER=parakeet-tdt`, profile `parakeet-tdt`, or `PARAKEET_TDT_URL` |
| Whisper.cpp | Base 30.9–35.8%; Small 11.1–22.8%; Medium 6.2–11.6% | Sodalis snapshot interim; Small is too slow for live captions on CPU | Session cancellation | CPU: only Base is within real time; Metal makes Medium usable on a Mac | MIT runtime and models | Compose CPU on all three; native Metal on macOS | Opt-in. `whisper-cpp`, profile `whisper` (`WHISPER_MODEL`), or `WHISPER_CPP_URL` |
| Cactus Whistle/Needle | MLS 30.2% | Sodalis snapshot interim | Aborts the request; inference continues | ~137–252 ms per clip | Apache-2.0 model and runtime | Compose CPU | Opt-in. `whistle`, profile `whistle`, or `WHISTLE_URL` |
| Azure AI Speech real-time (Speech SDK) | Private clips 11.1% (2 real errors); MLS not measured | True incremental: Azure's running hypothesis, polled every 250 ms; no rewrites measured | Stops recognition and closes the connection | Final 0.13–0.27 s after speech; first caption ~2 s; at most 30 s of audio per utterance | Commercial cloud service (~$1 per audio hour, S1, West Europe); MIT-licensed SDK; LGPL FFmpeg | Any host with network access; FFmpeg in the API image, or on `PATH` natively | Opt-in. `STT_PROVIDER=azure`, `AZURE_STT_ENDPOINT`, `AZURE_STT_KEY`; no container |
| Nemotron 3.5 ASR streaming | Private clips 13.6% (560 ms); one phrase came out German | True incremental; no rewrites | Not integrated | Lag ~0.2 s; final ~0.5 s | Not reviewed | Linux/WSL2 CPU in an experiment | Not integrated; follow-up |
| Moondream Parakeet Redux / Photon | Dutch claimed; not measured | Photon documents live PCM snapshots; unverified | Unverified | Not measured | Weights CC BY 4.0; `kestrel-kernels` needs a written agreement | CPU, Apple silicon, CUDA per vendor | Not integrated; runtime not installed |
| Cactus engine (other models) | Not measured | Chunked `confirmed` / `pending` API | Unverified | Not measured | Restricts organizations above funding or revenue thresholds | Vendor-dependent | Not bundled |

Every integrated provider runs behind the Sodalis speech API. The browser
never receives engine URLs or keys. A missing or failing provider fails
explicitly and is never replaced by another one.

## Analysis

### Speed and accuracy

- **Whisper trades accuracy against speed on CPU.**
  - Base to Small cut WER by about 20 points but tripled RTF.
  - Medium and the Large models are more accurate, but run 2–5 times slower
    than real time.
- **Parakeet breaks that trade-off.** It is about 5.7 times faster than
  Small and 1.8 times faster than Base, and more accurate than Small. Without
  the reference effects above, its accuracy on the private clips matches
  Medium and Turbo.
- **Both corpora rank Parakeet ahead of Whistle and Whisper Base/Small.**
  Medium on Metal was more accurate on MLS (11.6% vs 17.2%), so a
  well-provisioned Mac can still prefer native Whisper Medium.
- **The sherpa-onnx version changes Parakeet's output and speed.** 1.13.8
  was more accurate but about 50% slower than 1.12.40. The shipping image
  pins 1.13.8; re-measure whenever it changes.
- **Thread count (2–8) barely mattered** for these short clips: fixed
  per-request costs dominate. The shipping service uses 2 threads, the
  benchmark 4.
- **Quantising Whisper shrank the models by about 66% without speeding them
  up.** A native CPU build (`GGML_NATIVE=ON`) changed RTF by −12% to +18%
  with no WER change. Keep the portable default.

### Interim captions and cancellation

- **Current behaviour.** Sodalis re-transcribes the growing snapshot at most
  every 1.5 s. Measured against that, Parakeet keeps up and Whisper Small
  does not.
- **`finish` and an in-flight partial.** The client now aborts its partial
  request and the API starts the final request without waiting. The Parakeet
  service cannot interrupt inference already executing and serializes
  recognition with a lock, so the final inference can still wait behind it.
  The remaining engine-level problem is tracked in task 0042.
- **Rewrites.** About a quarter to a third of Parakeet's caption updates
  rewrite earlier words. Nemotron never did, but it shows its first caption
  later and is less accurate.
- **Cost grows with utterance length.** Re-transcription cost grows with the
  utterance; Nemotron's cost per chunk does not. Longer turns are needed
  before choosing between the two for live captions.
- **Cancellation.** For every local engine, cancellation aborts the Sodalis
  request but cannot interrupt CPU inference that is already running. For
  Azure, cancelling stops recognition and closes the connection.
- **Request length.** The Whistle and Parakeet services reject requests over
  30 s, so such an utterance fails. Azure instead stops sending audio after
  30 s and returns the transcript so far. Whisper.cpp has no such limit in
  Sodalis: a 44 s recording with three distinct passages returned all three.

### Longer synthetic Dutch replay (2026-12-11)

For task 0042, a locally generated 20.52 s Dutch utterance (macOS `say`,
Xander at 180 words/minute) was replayed once clean and once with seeded
pink noise mixed at about 17 dB overall signal-to-noise ratio. This is one
synthetic voice and one passage, **not** a representative corpus or a real
continuous-microphone test. No recordings were sent to a cloud provider.
The host was an Apple M4 Max running macOS 27.2.1; the isolated Parakeet
image `f4fb3b6dddff`, sherpa-onnx 1.13.8, ran in a Podman 6.2.1 VM
allocated 8 GiB alongside the existing local stack.

The local API replay used `scripts/stt-live-captions.ts`, with 200 ms WebM
byte-proportional chunks and 1.5 s polling. The API reports the exact encoded
snapshot length; caption lag is the response time minus the duration FFmpeg
could decode from that prefix. It is an estimate, not word alignment or
microphone-to-screen latency. Values are milliseconds; p90 uses the
nearest-rank method.

| Replay | First caption | Median lag | p90 lag | Final latency | Rewrites / updates |
|---|---:|---:|---:|---:|---:|
| Clean | 1,729 | 427 | 712 | 910 | 3 / 10 |
| Pink noise | 1,639 | 483 | 705 | 916 | 3 / 10 |

These are individual runs, not a noise-robustness comparison. The script's
simple word splitting counts `eruitziet` and `eruit ziet` differently, so
its WER is not used to rank providers here. Private references and number
normalisation remain unresolved.

To isolate contention, three sequential pairs sent the clean WAV directly
to the same local recognizer. An uninterrupted request took 872, 796 and
818 ms; when an earlier request was aborted after 100 ms, the next request
took 1,485, 1,437 and 1,506 ms. Request cancellation did not stop the
running model behind the service lock. These timings are not browser
measurements, but demonstrate that aborting HTTP alone does not satisfy the
no-wait requirement. A preemptible or independently scheduled inference path
needs a resource and safety evaluation before changing the default engine.

The 30B model below is not real-time streaming; existing small-model evidence
also shows a Dutch accuracy tradeoff. Neither establishes that another engine
is needed for real continuous speech. That decision remains open pending
representative long, noisy, continuous-microphone measurements and reference
normalisation.

### Cohere Transcribe 2 Nano, local oMLX probe (2026-12-11)

**Recommendation:** a promising opt-in candidate, not a replacement for the
default without representative microphone, latency and resource tests.
The [8-bit MLX conversion](https://huggingface.co/mlx-community/cohere-transcribe-2.0-nano-8bit)
supports explicitly selecting Dutch and is Apache 2.0. Its
[model card](https://huggingface.co/CohereLabs/cohere-transcribe-2.0-nano)
describes offline transcription; no incremental microphone-audio path was
verified here. Word timestamps refer to recognized speech, not TTS playback.

On the same Apple M4 Max as the replay above, the user's existing oMLX
0.8.5 server identified the installed `cohere-transcribe-2.0-nano-8bit` as
an LLM and returned HTTP 500, `Model type cohere_asr_v2 not supported`.
Its bundled `mlx-audio` was 0.6.5. An isolated loopback-only oMLX 0.8.5
server, using the existing app runtime with `mlx-audio` 0.6.10 at
[`41fef3e`](https://github.com/Neywa-Labs/mlx-audio/commit/41fef3e98702bf59c75f2994a6227afdffefa62d)
and MLX 0.32.5, detected the model as STT and returned HTTP 200. No audio
or inference request was sent to the cloud. The local model's
`config.json` SHA-256 was
`1d19bb6e8606415cc7471971fc8dd9fb06793167c2205a926584f1e98a73bc59`.

With `language=nl`, one request for each synthetic test input produced:

| Input | Result | HTTP request time |
| --- | --- | ---: |
| 20.52 s clean Dutch | Entire passage recognized; `eruitziet` became `eruit ziet` | 0.184 s |
| Same passage, pink noise at approximately 17 dB SNR | Same transcript as clean | 0.169 s |
| Synthetic “Ja” | “Ja.” | 0.117 s |
| Synthetic “Nee” | “Nee.” | 0.026 s |

The first request through the isolated oMLX process took 0.794 s, including
loading the model after an earlier direct MLX-Audio experiment had already
warmed system caches. A direct call through Sodalis's `OmlxSttHttpEngine`
also returned “Ja.” These are single requests on one synthetic voice, not
microphone-to-caption, end-to-end finalization or representative WER
measurements, and do not establish that cancellation preempts inference.
They cannot be directly compared with the earlier CPU/Podman Parakeet runs.
The temporary server was stopped; the existing oMLX installation and
Sodalis configuration were not upgraded or switched.

### Azure

- **Route.** Azure Speech real-time recognition through the official Speech
  SDK, on a Speech (Foundry Tools) resource addressed by endpoint and key.
  - Chosen for live captions.
  - **Fast transcription:** a first final-only adapter was replaced, because
    it had no captions.
  - **Foundry model deployments** (`gpt-4o-transcribe`, Realtime API) were
    not chosen.
- **Audio conversion.** The Node SDK accepts only PCM, so FFmpeg in the
  speech API converts the browser's WebM/Opus per session. A minimal LGPL
  build adds about 2 MB to the API image; Debian's package would have added
  472 MB.
- **Caption delivery.** Polling `/partial` every 250 ms keeps one caption
  path for every provider, at about 0.1–0.2 s of extra delay compared with
  pushing captions.
- **Cost bound.** Recognition starts with the first audio chunk, not when
  the microphone opens, and each utterance is capped at 30 s of audio.
- **Live result (six private clips, one run).**
  - **Latency:** Azure returned the final transcript about 1.2 s sooner than
    shipping Parakeet (0.21 s vs 1.40 s after the audio ended). The gain is
    larger on longer clips, where Parakeet re-transcribes the whole
    snapshot.
  - **Caption stability:** its captions updated four times as often and
    never rewrote earlier words.
  - **Accuracy:** it was less accurate on this corpus (2 real errors vs 0).
  - **Endpoint:** the `https://<resource>.cognitiveservices.azure.com/` form
    works with the Speech SDK; the smoke test completed in 1.1 s.
- **Recommendation.** Keep Parakeet as the default: it is local, free, and
  at least as accurate here. Offer Azure as the opt-in choice where steady,
  near-instant captions matter more and cloud processing is acceptable.

### Addendum: NVIDIA Nemotron-3.5-Transcribe-30B-A4B (desk review, 2026-12-11)

Requested for task 0042. **Documentation review only**: first-party sources
(model card and the SGLang-Omni cookbook the card links to). No weights were
downloaded and no inference or audio transmission was done. Nothing here was
measured by Sodalis. Card:
[model card](https://huggingface.co/nvidia/NVIDIA-Nemotron-3.5-Transcribe-30B-A4B)
(raw text read at revision `c889ab03`, last modified 2026-12-04, per the
[HF API](https://huggingface.co/api/models/nvidia/NVIDIA-Nemotron-3.5-Transcribe-30B-A4B)).

**Not the model compared above.** The Nemotron 3.5 streaming model in the
tables above is a small streaming ASR; the Hugging Face listing shows a
separate [nemotron-3.5-asr-streaming-0.6b](https://huggingface.co/nvidia/nemotron-3.5-asr-streaming-0.6b)
(assumed, not confirmed, to be the one evaluated; this document does not
link it). The 30B model is a different, offline speech-LLM.

| Item | Claim | Source |
|---|---|---|
| Release | 2026-10-28 on build.nvidia.com, GitHub (NeMo Speech), Hugging Face, NGC | [card, Release Date](https://huggingface.co/nvidia/NVIDIA-Nemotron-3.5-Transcribe-30B-A4B#release-date) |
| Size | 34B total, 4.3B active (incl. audio encoder); Mamba-2/Transformer hybrid MoE speech-augmented LLM; BF16, plus FP8 and NVFP4 variants | [card, Model Summary](https://huggingface.co/nvidia/NVIDIA-Nemotron-3.5-Transcribe-30B-A4B#model-summary) |
| Dutch | Listed: ASR, translation, code-switching, quality "Leading" (NVIDIA's label) | [card, language matrix](https://huggingface.co/nvidia/NVIDIA-Nemotron-3.5-Transcribe-30B-A4B#language-support-matrix) |
| Dutch WER (NVIDIA-reported) | FLEURS 3.75, CoVoST2 5.10; multilingual leaderboard Dutch FLEURS 3.94, Common Voice 5.49, MLS 8.45 | [card, Benchmark Results](https://huggingface.co/nvidia/NVIDIA-Nemotron-3.5-Transcribe-30B-A4B#benchmark-results) |
| Streaming | **Offline model.** Card: "Internal audio chunking does not make it a real-time streaming ASR service." Recordings up to 1 h | [card, Prompt Guide](https://huggingface.co/nvidia/NVIDIA-Nemotron-3.5-Transcribe-30B-A4B#prompt-guide) |
| Streaming (serving) | SGLang-Omni `stream=true` emits text deltas over SSE, but the server encodes the whole uploaded file first: "not live PCM streaming"; `/v1/realtime` is outside the integration | [SGLang-Omni cookbook](https://sgl-project.github.io/sglang-omni/cookbook/nemotron_transcribe.html) |
| Deployment | Reference: 1x H100 80 GB with vLLM 0.32.0 and NeMo Speech. Listed GPUs: A100, H100/H200, L40S, B200, GB200/GB300, DGX Spark, Jetson Thor, RTX 5090 (NVFP4), RTX PRO 6000. Linux; Windows via WSL2; GGML also native Windows. No CPU-only path is documented ("optimized to run on NVIDIA GPU-accelerated systems") | [card, Software Integration](https://huggingface.co/nvidia/NVIDIA-Nemotron-3.5-Transcribe-30B-A4B#software-integration) |
| Throughput | English batch RTFx about 410 (MTP2) on one H100, BF16; "not a single-request latency estimate". NIM figure: 30 s clip in 0.13 s on RTX PRO 6000 with NVFP4 + DFlash2, but those optimizations are "not yet part of the open-source release"; the open vLLM path is "expected to be roughly two times slower" | [card, Efficiency](https://huggingface.co/nvidia/NVIDIA-Nemotron-3.5-Transcribe-30B-A4B#efficiency) |
| License | OpenMDW-1.1; card says "ready for commercial or non-commercial use" | [card, License](https://huggingface.co/nvidia/NVIDIA-Nemotron-3.5-Transcribe-30B-A4B#license--terms-of-use), [OpenMDW 1.1](https://openmdw.ai/license/1-1/) |
| Availability | Public, not gated (HF API `gated: false`); also NGC and a hosted NIM / Hugging Face demo space | [HF API](https://huggingface.co/api/models/nvidia/NVIDIA-Nemotron-3.5-Transcribe-30B-A4B), [card](https://huggingface.co/nvidia/NVIDIA-Nemotron-3.5-Transcribe-30B-A4B#release-date) |
| Known failure modes | Substitutions, deletions, repetitions, hallucinated speech, wrong language choice; targeted testing recommended | [card, Technical Limitations](https://huggingface.co/nvidia/NVIDIA-Nemotron-3.5-Transcribe-30B-A4B) |

**Relative to Sodalis, Parakeet and the compared Nemotron streaming model
(analysis, unmeasured):**

- **Live captions: poor fit by design.** It has no incremental-audio
  interface. Repeated snapshots might provide partial captions but their
  latency and revisions are unmeasured; the smaller streaming model showed
  about 0.2 s caption lag and no rewrites in the earlier experiment.
- **Final-transcript accuracy: unverified.** NVIDIA's Dutch
  WERs use FLEURS/CoVoST2/MLS, not our private clips, and its Open ASR
  leaderboard comparison names Parakeet-TDT-0.6B-v3 only on long-form English
  (13.37 vs 10.98 WER), not Dutch. No like-for-like Dutch number against
  Parakeet or Whistle exists. Our MLS subset is a different slice than
  the card's MLS figure. *Comparison unmeasured.*
- **Deployment: does not fit the CPU Compose stack.** The vendor documents
  NVIDIA GPU deployment and a 34B checkpoint (size on disk and VRAM per
  precision not verified). Parakeet and the previously measured small
  streaming model ran on laptop CPU. No 30B inference was exercised here.
- **License: needs review.** OpenMDW-1.1 differs from Parakeet's CC BY 4.0.
  We have not reviewed its terms; this is a gate before any integration
  (see Open items).
- **Privacy/cloud:** self-hostable, so no cloud is required, but the hosted
  demo and NIM were not used.

**Evidence limitations:** vendor-reported benchmarks only; card dated
2026-10 and may change; the card's throughput/latency figures come from
NVIDIA's unreleased optimized NIM stack; no Dutch live/streaming evidence;
card lists "Dutch ... multispeaker ASR" as not supported ("—"). A
spot-check on our private clips would require GPU hardware and an explicit
decision about running the 34B weights, neither done here.

### Licensing and deployment

- **Parakeet:** attribution is required for the CC BY 4.0 weights.
- **Whistle:** fully Apache-2.0, and its Python package enables anonymous
  telemetry by default (disabled in the evaluation).
- **Redux and the Cactus engine** are blocked on license terms, not on
  technical fit.
- **Deployment:** all local engines run as CPU Compose services on Docker or
  Podman. Windows has only been exercised through WSL2.

## Limitations

- **Small corpora.** Six MLS clips and six private clips are not a robust
  accuracy or latency evaluation. Each Whisper configuration on the private
  clips was run only once.
- **Reference errors.** Typos and number formatting in the private
  references make absolute WER unreliable at the level of a few points.
- **Limited long/noisy evidence.** The original clips were 3.6–18 s; the
  later 20.52 s clean/noisy replay uses one synthetic voice and passage.
  Real long, noisy and continuous-microphone utterances remain untested.
- **Simulated live timing.** Live-caption timing excludes real browser
  capture, encoding, upload, and model lookahead.
- **Concurrent load.** The private-clip measurements ran alongside the main
  Sodalis stack.
- **Not reproducible across machines.** The MLS-subset hardware and VM
  allocation were not recorded, so those latencies cannot be compared with
  the laptop.
- **Private-clip runs can't be reproduced from the repo.** The private-clip
  and live-caption runs used an uncommitted local harness. They also used the
  benchmark's own sherpa-onnx server, not the shipping Parakeet service.
- **No hardware acceleration** was tested beyond Whisper Metal on a Mac.
- **Azure has one run on six short clips,** over one network connection;
  latency depends on the connection and the resource region. It has not been
  run on the MLS subset.
- **Parakeet Redux is not measured at all** (no runtime installed).

## Open items

- Cancel a stale in-flight partial when speech ends, and evaluate a Nemotron
  streaming profile for live captions
  ([task 0042](../../TASKS/0042-live-stt-captions.md)).
- Correct the private reference typos and agree on number normalisation
  before treating WER differences of a few points as meaningful.
- Measure longer, noisier, and continuous-microphone speech, including
  pre-roll, sustained-speech rollover, and the 30 s request limit.
- Run Azure and Parakeet through `scripts/stt-live-captions.ts` on the MLS
  subset and on longer, noisier recordings, with repeated runs, before
  relying on the WER difference between them.
- Check the redistribution terms of the Parakeet ONNX conversion before
  publishing an image, and review Nemotron's license before integrating it.
- Re-evaluate Parakeet Redux only if a written `kestrel-kernels` agreement is
  obtained.
- Exercise the Compose stack on native Windows outside WSL2.
