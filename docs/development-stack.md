# Local development stack

For the primary macOS/Linux simulated-home setup, start with the
[setup guide](guide/setup.md). This page is the detailed configuration and
troubleshooting reference.

This Compose v2 stack runs the desktop gateway, speech API, and AI API.
Optional local engines and the Home Assistant Core simulator are selected from
one ignored `.env` file. The gateway is the **only** published service, bound
to `127.0.0.1:4176` by default; this is not a production deployment.

## Prerequisites

- Node.js 24 and pnpm 12.16.1 (or Corepack with the repository's pinned pnpm).
- Docker Desktop with Docker Compose v2 on Windows, macOS, or Linux; alternatively
  Docker Engine with the Compose v2 plugin on Linux.
- Podman with a running machine on macOS/Windows, or a running Podman socket on
  Linux, plus the standalone **Docker Compose v2** `docker-compose` executable.
  The launcher uses `docker compose` if available, otherwise `docker-compose`;
  for Podman it discovers the machine/socket and sets `DOCKER_HOST`. Do not use
  `podman-compose`, whose profiles and interpolation are not a compatibility
  target. The Podman Compose v2 route has been exercised on macOS ARM64; check
  socket availability on your own host before launching.

Install dependencies with `pnpm install`, then copy `.env.example` to `.env`
(`cp .env.example .env` on macOS/Linux, or `Copy-Item .env.example .env` in
PowerShell). The example enables Pi and selects the **simulated home**
(`HOME_PROVIDER=simulator`), which also needs the path of a prepared
`home_simulator` checkout: set `HOME_SIMULATOR_ROOT` and follow
[Home Simulator replay data](#home-simulator-replay-data). The `HOME_GRAPH_*`
settings are only used with `HOME_PROVIDER=external-api`; see the
[graph companion setup](#companion-workflow-against-the-test-graph). Never commit
`.env`, downloaded models, or access tokens.

## Choose providers

Edit `.env` before each launch. `LLM_PROVIDER` and `HOME_PROVIDER` **must** be
explicit. The example uses host Ollama with `llama3.2:3b` and the Home
Assistant simulator. `STT_PROVIDER` defaults to `parakeet-tdt` and
`TTS_PROVIDER` to `phonon`, both running in Compose on CPU without a GPU.
Parakeet needs more than a 2 GB Podman VM; see the
[local STT comparison](#try-local-whistle-or-parakeet-tdt-in-compose).

For a single switch, set `SODALIS_PROVIDER_MODE=local` to select Parakeet,
Phonon, and the OpenAI-compatible LLM, or `SODALIS_PROVIDER_MODE=azure` to
select Azure STT, TTS, and LLM. Values are case-insensitive. These presets
override `STT_PROVIDER`, `TTS_PROVIDER`, and `LLM_PROVIDER`, except that local
mode honors an explicit `STT_PROVIDER=omlx`. Leave the mode blank for
independent selections. The local preset ignores Azure settings,
including Azure memory extraction, which switches to OpenAI-compatible
extraction and requires its own local model configuration if memory is enabled.
Azure mode requires all three Azure provider configurations. Switching modes
does not delete credentials or change the Home Simulator requirement.

The local preset is not a network firewall: configured OpenAI-compatible,
Parakeet, oMLX, and memory URLs may still point to remote services. Verify URLs
before use, and obtain consent before sending data to a cloud provider.

| Role | Local selection | External selection |
| --- | --- | --- |
| STT | `whisper-cpp`, `whistle`, `parakeet-tdt` (blank matching URL), or `mock` | Matching provider with `WHISPER_CPP_URL`, `WHISTLE_URL`, or `PARAKEET_TDT_URL`; `omlx` with `OMLX_STT_URL` and `OMLX_STT_MODEL`; `azure` with `AZURE_STT_ENDPOINT` and `AZURE_STT_KEY` (real-time, max 30 s per utterance) |
| TTS | `phonon` (default), `piper` (blank `PIPER_HTTP_URL`), or `mock` | `piper`/`piper-http` with `PIPER_HTTP_URL`; `azure` with `AZURE_TTS_URL`, `AZURE_TTS_KEY`, and `AZURE_TTS_VOICE` |
| LLM | `mock`, or `openai-compatible` with `LLM_MODEL` naming a local `.gguf` and blank `LLM_BASE_URL` (Compose llama.cpp) | `openai-compatible` with `LLM_BASE_URL` and `LLM_MODEL` (the example targets host Ollama); `azure` with `AZURE_LLM_URL`, `AZURE_LLM_KEY`, and `AZURE_LLM_DEPLOYMENT` |
| Home | `simulator` with Core and its dedicated `HOME_ASSISTANT_TOKEN`; also brings up the Home Simulator and needs `HOME_SIMULATOR_ROOT` | `external-api` with `HOME_API_URL` |

External URLs must be reachable **from the containers**, not just the host.
For a host-native service, use `host.docker.internal` with Docker Desktop;
Podman on macOS resolves both `host.docker.internal` and
`host.containers.internal`. Linux Docker Engine may need a configured host
gateway or another reachable address. Never expose an unauthenticated
Ollama endpoint on a public network.
An external Whisper endpoint must speak the Whisper.cpp server protocol.
External Whistle and Parakeet TDT endpoints must speak Sodalis's local
`POST /transcribe` protocol (raw audio, `x-sodalis-language`, JSON `{text}`).
oMLX instead uses multipart `POST /v1/audio/transcriptions`.
External Piper TTS must speak Piper HTTP (`POST /synthesize` with a WAV
response); Azure TTS uses its own HTTPS SSML endpoint and streams raw
22,050 Hz PCM through the speech API. The LLM endpoint
must stream OpenAI-compatible Chat Completions (Azure OpenAI uses its v1 API
with an `api-key` header); and the Home endpoint must
implement Sodalis's `/api/home/*` contract. Azure STT (real-time Speech SDK)
and Azure TTS (SSML) have explicit server-side adapters; other hosted
services are usable **only when their
endpoint implements the selected protocol**, possibly through a separately
managed adapter. No automatic provider discovery or remote fallback is
included.
For a legacy Piper-compatible service that accepts `POST /`, set
`TTS_PROVIDER=piper-http` and end `PIPER_HTTP_URL` with `/`. An explicit
non-root endpoint path is also honored. `HOME_API_URL` must be an origin
without a path or query, since Caddy proxies the existing `/api/home/*` path.
Keep external endpoints private and trusted. Browser code receives neither
provider URLs nor credentials.

### Measure mock harness latency

This isolated evaluation uses the actual Pi workflow and preparation interfaces
with a faux model and synthetic home tools. It reads no provider configuration
and sends no external requests:

```sh
pnpm --filter @sodalis/server exec tsx src/assistant/harness/eval/latency.ts --repetitions 30
```

The JSON includes raw samples, cold/prepared p50/p95 timings and workflow
budgets. Save raw output outside tracked files if needed. It measures workflow
start to terminal text, not end-of-speech to audible playback; model inference
and provider KV-cache behavior are not measured. See the
[analysis and limits](evaluations/harness-latency.md).

### Use Pocket TTS on the Mac host

Pocket TTS runs natively because its Metal backend is unavailable in Docker.
Build and start the separately installed `pockettts.cpp` runtime from
`~/tts-trials/runtime/pockettts.cpp`, using the external Q8 GGUF model under
`~/tts-trials/models/pocket`. Bind its unauthenticated native API to loopback
only (for example, `http://127.0.0.1:8093`) and use the runtime's documented
voice-cloning API. Do not expose that native endpoint to Compose, the LAN, or
the browser.

Start Sodalis' host wrapper in another terminal. It registers the configured
reference WAV, synthesizes a warm-up utterance, and only then reports ready.
It exits with an error if registration or warm-up fails:

```sh
set -a
. ./.env
set +a
HOST=0.0.0.0 PORT=8094 \
  pnpm --filter @sodalis/server start:pocket-tts-host
```

Set `POCKET_TTS_NATIVE_URL` to the loopback native endpoint and
`POCKET_TTS_REFERENCE_WAV` to the external reference file. The selected Dutch
voice is the Piper `nl_NL-mls-medium` reference, speaker 12500, licensed
CC BY 4.0; retain attribution to MLS/LibriVox. The WAV remains under
`~/tts-trials/samples/` and must not be copied into the repository. Follow the
model's separate license and use restrictions; do not redistribute its
weights.

To prepare a reference WAV locally, install FFmpeg with the `adeclick` filter
and run:

```sh
pnpm --filter @sodalis/server preprocess:voice-reference -- \
  /path/to/source-audio /path/to/prepared-reference.wav
```

The pipeline high-passes at 80 Hz, low-passes at 11 kHz, declicks, applies
`loudnorm=I=-20:TP=-2:LRA=7`, and writes mono 24 kHz signed 16-bit PCM WAV.
The output path must be separate from the input; FFmpeg is not allowed to
overwrite an existing output.

For the Compose speech service, set `TTS_PROVIDER=pocket-http`,
`POCKET_TTS_URL=http://host.docker.internal:8094`,
`POCKET_TTS_API_KEY` to a strong random bearer key, and
`POCKET_TTS_VOICE=piper-female-nl-reference`. The same key must be set in the
host wrapper's environment. Only the wrapper is reachable by Compose; the
native runtime remains loopback-only. Because the wrapper must accept
container traffic, bind it to a private host interface reachable from Docker
and allow only the local container/host-gateway path through the host firewall.
Do not publish port 8094 to a public network. Linux Docker Engine may require
an explicitly configured host-gateway address rather than
`host.docker.internal`.

The wrapper exposes authenticated `POST /v1/audio/speech`, `GET /v1/voices`,
and `GET /v1/capabilities` endpoints. Pocket responses use mono 24 kHz PCM16.
Dutch number normalization is applied only to Pocket; Piper and Azure retain
their existing number handling. Provider selection is explicit and startup
fails for missing settings; there is no silent cloud fallback. The runtime's
streaming behavior is not advertised as a capability until the discrepancy
between its documented PCM response and observed Pocket trial behavior is
resolved.

The desktop uses the configured Sodalis speech API for playback and requests
word alignment through `/api/speech/stt/align`. Word highlighting requires a
configured timestamp-capable local STT engine (currently whisper.cpp); if
alignment is unavailable, audio still plays and the caption remains visible
without highlighting. If a second speech API is intentionally configured, set
`VITE_SODALIS_TTS_FALLBACK_API_URL` to its API base (for example,
`http://localhost:3001/api`) in the desktop build environment. It is tried only
after the primary TTS API fails; it is unset by default, and Sodalis never
silently switches to a browser or cloud voice.

### Use Phonon TTS

The default uses Gradium's Dutch `phonon-40m-nl` Q8 checkpoint on CPU,
with Eva (female) by default and Thijs (male) selectable through
`PHONON_TTS_VOICE=Thijs`. Restart the stack to change the voice. The
[checkpoint](https://huggingface.co/gradium/phonon-40m-nl) and its
tokenizer and built-in voice are **CC BY-NC 4.0**, for non-commercial use;
the separately downloaded [voice catalogue](https://huggingface.co/gradium/phonon-voices)
is Apache-2.0 and the runtime is MIT OR Apache-2.0. Catalogue licensing does
not remove the checkpoint's non-commercial restriction. Review the model
terms and attribution requirements before use or distribution.

The account holder must accept the gated model terms on its Hugging Face
page, then provide an authorized read token as `HF_TOKEN` in the ignored
`.env`. The token is passed only to the Phonon service. On `pnpm stack:up`,
Compose pulls the pinned runtime and the service downloads the pinned
checkpoint and catalogue on first use; the `phonon_cache` volume persists
across ordinary restarts. The service is not published to the host or LAN.
Startup waits for both voices; on failure use the container name printed by
the launcher with `docker logs <container-name>` (or `podman logs`) and check
model access, the token, network, and disk space. No model or token is
committed. A fresh download needs network access;
the local inference service does not send speech text to Hugging Face.
The user must accept terms themselves; Sodalis does not do so on their behalf.
The upstream image supports Linux ARM64 and x86-64; the exact Compose
integration has not been benchmarked across platforms.

For the optional `TTS_PROVIDER=piper` profile, download both Piper voice files into these ignored
paths. Only download a multilingual Whisper.cpp model if you explicitly
select `STT_PROVIDER=whisper-cpp`:

```sh
mkdir -p models/piper
curl -fL https://huggingface.co/rhasspy/piper-voices/resolve/main/nl/nl_NL/ronnie/medium/nl_NL-ronnie-medium.onnx \
  -o models/piper/nl_NL-ronnie-medium.onnx
curl -fL https://huggingface.co/rhasspy/piper-voices/resolve/main/nl/nl_NL/ronnie/medium/nl_NL-ronnie-medium.onnx.json \
  -o models/piper/nl_NL-ronnie-medium.onnx.json
```

For the optional Whisper.cpp profile:

```sh
mkdir -p models/whisper
curl -fL https://huggingface.co/ggerganov/whisper.cpp/resolve/main/ggml-small.bin \
  -o models/whisper/ggml-small.bin
```

On Windows, download those URLs with a browser or `Invoke-WebRequest -Uri URL
-OutFile PATH` after creating the matching `models/` folders.
The launcher checks model paths before startup. For a local OpenAI-compatible
LLM, put a compatible `.gguf` model under `models/llm/` and set `LLM_MODEL`
to its filename. Model licenses and memory requirements vary; obtain an
appropriately licensed model yourself. The pinned Whisper.cpp CPU build
(`v1.9.4`) avoids the upstream image's missing ARM64 manifest. Piper HTTP is
version `1.8.0`. The local llama.cpp server image is CPU-capable; GPU
acceleration and hardware-specific builds are optional, not configured here.
CPU latency and RAM needs depend on the selected model, especially the LLM.

### Improve Dutch recognition on a Mac

The optional Whisper profile now defaults to `ggml-small.bin` for better Dutch
recognition. The lighter `ggml-base.bin` misrecognized a short Dutch question
in testing; to use it instead, download it into `models/whisper/` and set its
filename in your ignored `.env` (leave `WHISPER_CPP_URL` empty):

```sh
curl -fL https://huggingface.co/ggerganov/whisper.cpp/resolve/main/ggml-base.bin \
  -o models/whisper/ggml-base.bin
# In .env: WHISPER_MODEL=ggml-base.bin
pnpm stack:up
```

`small` needs more than the default 2 GB Podman Mac VM in our testing
(the isolated container exited 137). Increase the VM memory *before*
selecting it, without resetting the existing machine or its Home Assistant
data. The larger `ggml-medium.bin` (about 1.4 GB of weights) needs still
more memory. Alternatively, run Whisper.cpp natively with Metal, avoiding
CPU-only model inference inside the VM:

```sh
brew install whisper-cpp ffmpeg
curl -fL https://huggingface.co/ggerganov/whisper.cpp/resolve/main/ggml-medium.bin \
  -o models/whisper/ggml-medium.bin
whisper-server -m models/whisper/ggml-medium.bin --host 127.0.0.1 \
  --port 4304 --convert
```

Keep that server running. In another terminal run
`STT_PROVIDER=whisper-cpp WHISPER_CPP_URL=http://127.0.0.1:4304
TTS_PROVIDER=mock pnpm dev:speech`, then use the **Develop one service at a
time** Vite command below to proxy speech to the native port 3001 and
other APIs to Compose. Set `TTS_PROVIDER=piper-http` and a reachable
`PIPER_HTTP_URL` instead of `mock` if native speech playback is needed.
The browser never connects directly to Whisper. For a Compose speech
container to call host-native Whisper, bind Whisper to a **private,
container-reachable host interface** and configure `WHISPER_CPP_URL`
accordingly; a listener bound to `127.0.0.1` is only accessible to host
processes. Do not expose the unauthenticated engine to a public network.

Whisper now supplies replaceable interim transcripts while speech continues:
the speech API re-transcribes a growing audio snapshot at most once per
1.5 seconds, and only the final transcript is submitted to the assistant.
This is **not** incremental model decoding. CPU inference may lag behind
incoming speech. Voice activity waits about 700 ms of silence before ending
an utterance (rather than 240 ms); short questions may still end before
the first interim transcript. There is not yet a speech pre-roll or a
long-utterance rollover. One 46-second probe made by repeating the same
MLS passage three times returned only two copies, while a different
44-second probe with three distinct passages transcribed all three.
Repetition suppression, not a proven 30-second cutoff, is the likely
explanation. Natural uninterrupted speech and open-microphone quality
still need real-device testing.

To reproduce the Dutch comparison against the MLS **test** split, install
`ffmpeg`, start the speech API locally, and run:

```sh
pnpm exec tsx scripts/stt-benchmark.ts /path/to/mls_dutch/mls_dutch \
  http://127.0.0.1:3001
```

This tool picks one 10–18-second clip from each of six test speakers,
converts the audio locally, and uploads it only to a **loopback** Sodalis
speech API. Its word error rate compares lowercase words but does not
normalize historical Dutch spelling; it is a small diagnostic sample,
not a population-level quality estimate. Against the same six clips
(215 reference words), Compose `base` scored 77 errors (35.8% WER),
native `small` 49 (22.8%), and native `medium` 25 (11.6%).
The synthetic short question still became "Hoe uit bent u?" with the
native `medium` HTTP server, so the benchmark does not guarantee that
particular question will be correct. Pure silence sent **directly** to
Whisper can hallucinate text; the microphone's energy gate avoids
submitting silent segments, but noisy rooms need real-microphone testing.

### Try local Whistle or Parakeet TDT in Compose

Set `STT_PROVIDER=whistle` or keep the default `STT_PROVIDER=parakeet-tdt`
in `.env`, leave its matching URL blank, and run `pnpm stack:config` then
`pnpm stack:up`. Parakeet TDT is pulled from GHCR (see
[Published images](#published-images-and-ci)); Whistle builds locally.
Neither changes the TTS or LLM selection. The speech API remains the
only browser-facing STT endpoint. Both builds download model weights;
Parakeet uses a pinned conversion revision, while Whistle currently uses
the default model fetched by the pinned Needle runtime. No recording is
sent to a hosted ASR service. Whistle/Needle
is Apache-2.0 and its model is Apache-2.0. Original NVIDIA Parakeet TDT
v3 weights are CC BY 4.0; its `sherpa-onnx` runtime is Apache-2.0.
Keep the model attribution when distributing an image. The Parakeet
image includes roughly 670 MB of int8 weights; it consumed about 1.85 GB
when idle and a 2 GB Podman machine could not start it (exit 137). An
8 GB machine ran it alongside the existing development containers. Both
services use FFmpeg to decode microphone WebM to 16-kHz mono
audio and limit a single recognition request to 30 seconds. Snapshot
interim transcripts still re-run inference on growing audio; neither
engine has true incremental decoding through this adapter. Cancellation
stops the Sodalis request but cannot interrupt an inference already
running inside these experimental CPU services.

**Parakeet TDT v3 is not Parakeet Redux.** Redux's weights are CC BY 4.0,
but its documented Photon package depends on `kestrel-kernels`, whose
[published license](https://pypi.org/project/kestrel-kernels/0.7.4/)
requires a separate written agreement. Sodalis does not download or
install that runtime. Cactus Whistle uses the separate Apache-2.0
[`cactus-needle`](https://github.com/cactus-compute/needle) runtime,
not the differently licensed `cactus` engine.

The compatibility and configuration matrix for every STT candidate, with
the consolidated measurements and recommendation, is in
[evaluations/stt-providers.md](evaluations/stt-providers.md).

### Use host-native oMLX for STT

Start oMLX separately and make its OpenAI-compatible API reachable from the
speech container. Install the desired model in oMLX, then set, for example:

```dotenv
STT_PROVIDER=omlx
OMLX_STT_URL=http://host.docker.internal:8000/v1
OMLX_STT_MODEL=parakeet-tdt-0.6b-v3
```

`pnpm stack:up` then uses that server without starting the Parakeet container.
The adapter sends each recording to the configured endpoint and supports Dutch
(`nl-NL`) and English (`en-US`). Keep the endpoint private and verify the
address before use: a remote endpoint receives microphone audio. Sodalis does
not start oMLX or download its model. Compatibility was checked with oMLX
and WebM audio; other input formats depend on the oMLX server and model.

### Optional Azure AI Speech STT

`STT_PROVIDER=azure` streams microphone audio to Azure Speech
[real-time speech to text](https://learn.microsoft.com/azure/ai-services/speech-service/how-to-recognize-speech)
on your own Speech (Foundry Tools) resource. Select it only with consent to
send recordings to Azure, and use a resource in an EU region.

Keep the Azure values in a separate, git-ignored overlay file, `.env.azure`,
next to your `.env`. Its values replace the matching `.env` settings only
when you pass it explicitly:

```dotenv
STT_PROVIDER=azure
AZURE_STT_ENDPOINT=https://<resource>.cognitiveservices.azure.com/
AZURE_STT_KEY=<your Speech resource key>
WHISPER_CPP_URL=
WHISPER_MODEL=
WHISTLE_URL=
PARAKEET_TDT_URL=
```

```sh
pnpm stack:config --env .env.azure   # lists profiles; no local STT container
pnpm stack:up --env .env.azure
```

Without `--env .env.azure` the stack uses `.env` alone, normally local
Parakeet. You can also put the same values directly in `.env`.

To run the live smoke test (it sends a one-second synthetic tone):

```sh
set -a; . ./.env.azure; set +a
pnpm --filter @sodalis/server exec vitest run src/speech/AzureRealtimeSttEngine.live.test.ts
```

The test needs `ffmpeg` on `PATH`.

- **Streaming:** per utterance, the speech API opens one Azure recognizer
  when the first audio chunk arrives, converts the browser's WebM/Opus to
  16 kHz mono PCM with FFmpeg, and streams it with the official Speech SDK
  (continuous recognition, fixed `nl-NL` or `en-US`, no language detection).
- **Captions:** `/partial` returns Azure's latest hypothesis immediately,
  and the browser polls it every 250 ms instead of 1.5 s. The final
  transcript is Azure's recognized segments when the utterance ends.
- **30-second cap:** at most **30 seconds of audio per utterance** is sent
  to Azure. Later audio in the same utterance is dropped, and `finish`
  returns the transcript recognized up to that point. This bounds cost if
  voice detection never ends an utterance (for example in a noisy room).
  The local Whistle and Parakeet services instead **fail** an utterance
  over 30 seconds.
- **Disclosure:** session creation reports `provider: "azure"` and
  `cloud: true`; the conversation card then shows "Spraakherkenning door
  Azure (cloud)" while the microphone is listening.
- **Failures:** cancellation stops recognition and closes the connection.
  The speech API also closes a live recognizer if its client sends nothing
  for 30 seconds.
  Endpoint and key are required at startup and use separate `AZURE_STT_*`
  settings from Azure TTS. A missing or failing service never falls back to
  a local engine, and the browser receives none of these settings.
- **Cost:** Azure bills real-time recognition per audio hour (about $1 per
  hour on standard S1 pricing in West Europe, October 2026).

The API image contains a minimal LGPL FFmpeg build (about 2 MB; see
[`services/api/Dockerfile`](../services/api/Dockerfile)). Its source is fetched
from FFmpeg's official GitHub tag archive with bounded retries and timeouts,
then verified against a pinned SHA-256 before extraction. When updating
FFmpeg, update the version and archive checksum together.
When you run `pnpm dev:speech` natively, install
`ffmpeg` and keep it on `PATH`.

Contract tests use fakes. `AzureRealtimeSttEngine.live.test.ts` is skipped
unless `AZURE_STT_ENDPOINT` and `AZURE_STT_KEY` are set in the test
environment.

#### Measure live captions

`scripts/stt-live-captions.ts` replays recordings through the public STT API
the way the browser does:

- each clip is converted to WebM/Opus and sent in 200 ms chunks at real-time
  pace;
- `/partial` is polled at the interval the server advertises.

It reports time to first caption, final latency after the audio ends,
caption updates and rewrites, and WER against the references. Put the clips
and a `references.tsv` (clip ID, whitespace, reference text) in a folder
outside the repository, start a local stack with the provider under test,
and run (requires `ffmpeg` with libopus):

```sh
pnpm exec tsx scripts/stt-live-captions.ts /path/to/clips/references.tsv \
  http://127.0.0.1:4176
```

Only run it against Azure with authorization to send those recordings.

### Evaluate alternative speech synthesis

All results, listening grades, and the provider recommendation are in
[evaluations/tts-providers.md](evaluations/tts-providers.md). This section
covers only configuration and reproduction. Generated audio, weights, and
metrics stay in the ignored `models/` folder.

#### Use Azure AI Speech (opt-in)

Phonon is the default. The optional `azure` TTS
selection calls Azure Speech **only when explicitly selected**. It sends
assistant reply text (not microphone audio) to your own Speech or Foundry
resource. Set these values in your ignored `.env`, then run
`pnpm stack:config` and `pnpm stack:up`:

```dotenv
TTS_PROVIDER=azure
AZURE_TTS_URL=https://<resource>.cognitiveservices.azure.com/
AZURE_TTS_KEY=<your Speech or Foundry resource key>
AZURE_TTS_VOICE=nl-NL-Sander:MAI-Voice-2.1-Flash
```

**`AZURE_TTS_URL`** accepts either of two endpoints:

- the **Foundry resource** endpoint, `https://<resource>.cognitiveservices.azure.com/`
  (Foundry's Keys and Endpoint page). The adapter appends the text-to-speech
  path `/tts/cognitiveservices/v1`.
- a regional endpoint such as
  `https://westeurope.tts.speech.microsoft.com/cognitiveservices/v1`. Use the
  region where your resource lives.

A Foundry **project** endpoint (`https://<resource>.services.ai.azure.com/api/projects/<name>`)
has no speech route and is rejected. The resource key works with both endpoint
forms.

**`AZURE_TTS_VOICE`** is any Azure voice name, including model-suffixed
voices:

- **Native Dutch:** standard voices such as `nl-NL-FennaNeural`, and the
  preview MAI voices such as `nl-NL-Sander:MAI-Voice-2.1-Flash`.
- **Multilingual voices from other locales:** for example the HD voice
  `en-US-Adam:DragonHDLatestNeural`. For these, the adapter marks the reply as
  Dutch with SSML `<lang xml:lang="nl-NL">`.

Keep `PIPER_HTTP_URL` blank.

- **Streaming:** the adapter requests `raw-22050hz-16bit-mono-pcm` and
  relays PCM chunks through the existing Sodalis TTS endpoint.
- **Cancellation** aborts the upstream HTTP response.
- **Required settings:** endpoint, voice, and key must be set at startup. A
  missing or failing service never falls back to Piper.
- **Browser:** receives none of these settings.

**Desktop speech pacing:** the Assistant sidebar at `/setup` has **Speech and
subtitles** controls that send validated `rate` (0.75–1.25) and `sentencePauseMs` (integer,
0–1000) fields on TTS requests. Standard Azure neural voices, including
`nl-NL-ColetteNeural`, use escaped SSML `<prosody rate="…%">` for speed.
Model-suffixed voices conservatively use the browser playback fallback,
as do local engines; this fallback can alter pitch. The API reports the
synthesis speed in `x-sodalis-applied-rate`, so clients do not apply speed
twice. Direct API callers must handle that header and playback fallback
themselves when their engine does not support native rate control.

When sentence pacing is explicitly supplied, even short responses are split
at sentence boundaries before synthesis. The server inserts exactly the
requested additional PCM silence for its boundaries; desktop playback adds
silence only between its separately requested chunks. Natural voice pauses
and synthesis/alignment latency remain additional to that silence. Long
sentences still split at safe clause/word boundaries for bounded requests.
Omitting the new fields preserves the existing chunk-size/pause defaults.
See [Microsoft's prosody documentation](https://learn.microsoft.com/en-us/azure/ai-services/speech-service/speech-synthesis-markup-voice#adjust-prosody).
Colette SSML is covered by mocked tests, not a new live voice evaluation.

The short-sentence option sends a validated boolean `shortSentences` to the
assistant endpoint, adding a fixed server-side instruction without changing
confirmation, uncertainty or safety requirements. It is not a guarantee of
sentence length. Subtitle display preferences stay in browser storage and
are not sent to speech/LLM providers.

Never put a real key in `.env.example` or commit your `.env`.

#### Compare the fifty Dutch avatar utterances

`scripts/tts-sentences.json` is a fixed set of 50 synthetic avatar replies.
For each engine, `scripts/tts-compare.py` writes one WAV per sentence, plus
`metrics.json` with:

- synthesis time and CPU time where measurable;
- audio duration and real-time factor;
- process high-water RSS and, on Apple Silicon, the MLX Metal allocator peak.

A separate warm-up phrase per engine, which includes model loading, is
excluded from the scored timings. `--limit N` pilots the first N sentences;
a later full run skips existing clips. Compare matching clips in
`<out>/index.html`.

Points to keep in mind:

- **One engine at a time.** Do not run engines concurrently when comparing
  throughput.
- **Apple Silicon memory.** RSS is not GPU memory, and RSS and the MLX
  allocator peak must not be added together.

```sh
# Native CPU Piper; other Dutch voices download into models/piper on first use.
uv venv --python 3.11 models/piper-native/.venv
uv pip install --python models/piper-native/.venv/bin/python 'piper-tts==1.8.0'
models/piper-native/.venv/bin/python scripts/tts-compare.py --backend piper
models/piper-native/.venv/bin/python scripts/tts-compare.py --backend piper --voice nl_NL-ronnie-medium

# Use the *existing* tts-mlx Python environment and cached weights, read-only.
# Pin this to your checkout's location; nothing is installed into that project.
TTS_MLX_ROOT="$HOME/dev/tts-mlx"
PYTHONDONTWRITEBYTECODE=1 HF_HUB_OFFLINE=1 \
  "$TTS_MLX_ROOT/.venv/bin/python" scripts/tts-compare.py \
  --backend voxtral --tts-mlx-root "$TTS_MLX_ROOT"
PYTHONDONTWRITEBYTECODE=1 HF_HUB_OFFLINE=1 \
  "$TTS_MLX_ROOT/.venv/bin/python" scripts/tts-compare.py \
  --backend kugelaudio --tts-mlx-root "$TTS_MLX_ROOT"
```

The run directory `piper` holds the former default `nl_BE-nathalie-medium`.
Every other voice gets `piper-<voice>`.

Engine-specific notes:

- **Voxtral** uses the cached 6-bit MLX model and the `nl_female` preset.
- **KugelAudio** uses its `warm` preset and the `nl` language hint.
- **MMS** needs `torch` and `transformers`.
- **Parler** needs `parler_tts==0.2.2`.
- **Chatterbox Multilingual V3** uses its built-in voice with
  `language_id="nl"` on CPU (fixed seed, no cloning). PyPI `chatterbox-tts`
  0.1.7 predates V3, so install the pinned source commit over it. The first
  run downloads about 3 GB of weights:

```sh
python3 -m venv ~/.venvs/tts-chatterbox
~/.venvs/tts-chatterbox/bin/pip install torch==2.6.0 torchaudio==2.6.0 \
  --index-url https://download.pytorch.org/whl/cpu
~/.venvs/tts-chatterbox/bin/pip install chatterbox-tts
~/.venvs/tts-chatterbox/bin/pip install --force-reinstall --no-deps \
  'git+https://github.com/resemble-ai/chatterbox.git@5de7a54aa4e5e2baadb0182dde554908b48b85c2'
~/.venvs/tts-chatterbox/bin/python scripts/tts-compare.py \
  --backend chatterbox --limit 5 --out models/tts-comparison-wsl
```

To add **Fish 1.5**, start the native MPS server described below, note its
Python PID, and run the benchmark against it:

```sh
models/fish-native/.venv/bin/python scripts/tts-compare.py \
  --backend fish --fish-pid <server-python-PID>
```

- `rss_gib` samples that server PID. CPU time and Metal peak are not
  available through its HTTP API.
- The benchmark rewraps Fish's 44.1 kHz PCM, because the streamed WAV
  header reports zero frames.

#### Score intelligibility and listen

With the Parakeet STT profile running locally, in a separate Compose project
so a running stack is not touched:

```sh
COMPOSE_PROJECT_NAME=sodalis-tts-eval SODALIS_SERVICE_PREFIX=sodalis-tts-eval \
  SODALIS_PORT=4186 STT_PROVIDER=parakeet-tdt PARAKEET_TDT_URL=http://parakeet-tdt:8080 \
  TTS_PROVIDER=piper-http PIPER_HTTP_URL=http://piper:5000 LLM_PROVIDER=mock \
  docker compose -f compose.yaml --profile parakeet-tdt up --build -d gateway speech parakeet-tdt
# Transcribe every clip (resumable) into <run>/intelligibility.json.
pnpm exec tsx scripts/tts-intelligibility.ts models/tts-comparison-wsl http://127.0.0.1:4186
# Listening page for runs passing both gates (--review-all includes the others).
python3 scripts/tts-compare.py --out models/tts-comparison-wsl --review
# After exporting review-scores.json from review.html:
python3 scripts/tts-compare.py --out models/tts-comparison-wsl --score review-scores.json
python3 -m unittest scripts/test_tts_compare.py
```

**Gates:** median synthesis ≤ 1.5 s and corpus word error rate ≤ 10%.

**The review page** (`review.html`) covers ten sentences: five fixed
representative ones plus the five with the highest mean word error rate.

- **Fixed sentences.** Once `review.json` exists, later `--review` runs
  reuse its sentences; `--repick-review` chooses them afresh.
- **Azure runs** are always added with all 50 clips.
- **Scoring:** each clip gets a 1–5 score for Dutch pronunciation and for
  naturalness, plus error flags.
- **Ranking:** `--score` ranks gate-passing runs on the shared sentences and
  reports each run's mean over all of its reviewed clips.

Clips are sent only to a local HTTP origin.

#### Check the live Sodalis TTS path

`scripts/tts-live-check.ts <origin> <label>` works with any configured TTS
provider and writes `models/tts-live/<label>.json`. It checks two things:

- **Latency:** it times the short, medium, and longest corpus replies (three
  times each, after an excluded warm-up), from request to first PCM chunk
  and to the end of the stream.
- **Cancellation:** it times one uncancelled 1,007-character reply, then
  cancels one more copy of that reply than the speech API admits at once.
  - By default each cancel comes just after the first audio arrives;
    `--cancel-after-ms <ms>` cancels after a fixed delay instead.
  - A cancellation counts only if it came before half the uncancelled
    reply's duration.
  - Afterwards a new reply must start within 3 s, and a further reply must
    succeed.

Piper HTTP returns audio only after full synthesis, so measure Piper with a
fixed delay:

```sh
COMPOSE_PROJECT_NAME=sodalis-tts-eval SODALIS_SERVICE_PREFIX=sodalis-tts-eval \
  SODALIS_PORT=4186 STT_PROVIDER=mock TTS_PROVIDER=piper-http \
  PIPER_HTTP_URL=http://piper:5000 LLM_PROVIDER=mock \
  docker compose -f compose.yaml --profile piper up --build -d gateway speech piper
pnpm exec tsx scripts/tts-live-check.ts http://127.0.0.1:4186 piper-ronnie --cancel-after-ms 500
COMPOSE_PROJECT_NAME=sodalis-tts-eval LLM_PROVIDER=mock docker compose -f compose.yaml --profile "*" down
```

Against an Azure-backed stack, the live check sends about 4,600 billed
characters.

#### Probe an Azure voice

The evaluation judged Azure voices on one probe sentence each. To check a
voice yourself, put the key in the ignored `.env.azure-eval`. Never put it in
a command line, in `.env.example`, or in chat:

```dotenv
AZURE_TTS_URL=https://<resource>.cognitiveservices.azure.com/
AZURE_TTS_KEY=<your resource key>
AZURE_TTS_VOICE=nl-NL-Sander:MAI-Voice-2.1-Flash
```

```sh
set -a; . ./.env.azure-eval; set +a
# Unbilled: checks key, region, and voice, and whether the voice speaks Dutch.
python3 scripts/tts-compare.py --azure-preflight
# Billed, about 80 characters: the warm-up phrase and sentence 01.
python3 scripts/tts-compare.py --backend azure --limit 1 --out models/tts-comparison-wsl
```

- Each voice gets its own run, `azure-<voice>`, with `:` replaced by `-`.
- On 401/403 the scripts stop with a hint about key and region, and never
  print the key.
- On throttling (429) or transient 5xx errors the benchmark waits for
  `Retry-After` and retries, timing only the successful attempt.
- A full 50-sentence run (omit `--limit`) sends about 2,300 characters per
  voice.

#### Fish Speech 1.5 (non-commercial evaluation only)

Fish Speech 1.5 has a standalone evaluation service, **not** a Sodalis
speech provider.

- Its weights are CC BY-NC-SA 4.0. Review the
  [model card](https://huggingface.co/fishaudio/fish-speech-1.5) before
  downloading.
- Its source `LICENSE` says Apache-2.0, but its package metadata declares
  CC BY-NC-SA 4.0, so treat redistribution terms as unresolved.
- Do not treat the current Fish S2 repository licence as the 1.5 licence.
- A non-commercial licence does not authorize organizational or commercial
  deployment.
- Fish's in-flight cancellation failed, so do not use it for normal
  desktop use.

The pinned revision downloads into the ignored `models/` folder, not a
distributable image:

```sh
mkdir -p models/fish-speech-1.5
for file in config.json special_tokens.json tokenizer.tiktoken model.pth \
  firefly-gan-vq-fsq-8x1024-21hz-generator.pth; do
  curl -fL "https://huggingface.co/fishaudio/fish-speech-1.5/resolve/275a984d33c33659e39eed41ff5bcd6e67517f4c/$file" \
    -o "models/fish-speech-1.5/$file"
done
```

With your usual `.env` in place, start the isolated CPU container manually:

```sh
docker-compose --env-file .env -f compose.yaml --profile fish-speech-eval up --build -d fish-speech
docker-compose --env-file .env -f compose.yaml --profile fish-speech-eval logs -f fish-speech
# After the trial:
docker-compose --env-file .env -f compose.yaml --profile fish-speech-eval stop fish-speech
```

Use `docker compose` instead of `docker-compose` on Docker Desktop.

- **Isolation.** The container is internal to Compose, capped at 2 CPUs and
  4 GB RAM, not published to the host, and not connected to the Sodalis TTS
  endpoint. `pnpm stack:up` replaces the selected stack and stops it.
- **Source and weights.** It builds from pinned upstream v1.5.0 source and
  mounts the weights read-only.
- **Streaming patch.** [`streaming.patch`](../services/fish-speech-1.5/streaming.patch)
  stops the upstream streaming path from appending the complete audio after
  the segments it already sent.

#### Native Apple Silicon Fish 1.5 trial

A native Python process can use Metal/MPS, unlike a Linux container on
macOS. With the weights above, an ARM Python 3.11, and `uv` installed,
prepare the pinned source in this worktree:

```sh
mkdir -p models/fish-native/source
git -C models/fish-native/source init
git -C models/fish-native/source remote add origin https://github.com/fishaudio/fish-speech.git
git -C models/fish-native/source fetch --depth 1 origin 7902e408c85b37193ce3f3c2361ca3c76be0d533
git -C models/fish-native/source checkout --detach FETCH_HEAD
git -C models/fish-native/source apply ../../../services/fish-speech-1.5/streaming.patch
git -C models/fish-native/source apply ../../../services/fish-speech-1.5/native-mps.patch
uv venv --python 3.11 models/fish-native/.venv
uv pip install --python models/fish-native/.venv/bin/python \
  'torch==2.4.1' 'torchaudio==2.4.1' 'transformers==4.45.2' \
  -e 'models/fish-native/source[stable]'
```

The native-only patch does two things:

- it omits PyAudio, which the optional playback client needs and which
  requires PortAudio headers;
- it matches token tensor dtypes for MPS `torch.isin`.

Start the API in another terminal, bound to loopback:

```sh
cd models/fish-native/source
../.venv/bin/python -m tools.api_server --listen 127.0.0.1:18080 \
  --device mps --half --llama-checkpoint-path ../../fish-speech-1.5 \
  --decoder-checkpoint-path ../../fish-speech-1.5/firefly-gan-vq-fsq-8x1024-21hz-generator.pth \
  --decoder-config-name firefly_gan_vq
```

Wait for `mps is available, running on mps` **and** `Application startup
complete`. Then request a short Dutch phrase and measure the time until
actual PCM, not just the streaming WAV header:

```sh
python3 - <<'PY'
import json, time, urllib.request, wave
from pathlib import Path

request = urllib.request.Request(
    "http://127.0.0.1:18080/v1/tts",
    json.dumps({"text": "Hoe oud bent u?", "format": "wav",
                "streaming": True, "max_new_tokens": 256}).encode(),
    {"Content-Type": "application/json"},
)
start = time.monotonic()
with urllib.request.urlopen(request, timeout=120) as response:
    header = response.read(44)
    first_pcm = response.read(2048)
    print("first_pcm_seconds:", round(time.monotonic() - start, 2))
    pcm = first_pcm + response.read()
    print("total_seconds:", round(time.monotonic() - start, 2))
    print("sample_rate:", int.from_bytes(header[24:28], "little"),
          "pcm_bytes:", len(pcm))
out = Path("models/fish-native/dutch-question-playable.wav")
with wave.open(str(out), "wb") as wav:
    wav.setnchannels(1)
    wav.setsampwidth(2)
    wav.setframerate(44100)
    wav.writeframes(pcm)
print("playback_file:", out)
PY
```

The server may keep generating after a client disconnects, so stop its
specific PID after the trial.

Never upload MLS recordings or private microphone samples to a hosted
provider without separate authorization. MLS's dataset licence, CC BY 4.0,
is **not** a speaker's consent to voice cloning.

### Host Ollama (the example LLM)

Install [Ollama](https://ollama.com/download) for your host OS and keep its
server running. Download the model separately; it is not in the repository
or Compose image:

```sh
ollama pull llama3.2:3b
curl -fsS http://127.0.0.1:11434/api/tags
```

The example `.env` sets `LLM_PROVIDER=openai-compatible`,
`LLM_BASE_URL=http://host.docker.internal:11434/v1`, and
`LLM_MODEL=llama3.2:3b`. The **Sodalis AI API still runs in Compose**;
only Ollama runs natively on the Mac, allowing it to use host acceleration
instead of the CPU-limited Podman VM. On Docker Desktop, the same host alias
is available. On other hosts, change the URL to an address reachable from
the AI container and secure that endpoint. `LLM_API_KEY` is only needed if
the selected endpoint requires one. Ollama's local API does not.

If you already created `.env`, a Git pull does not change it: set those
three values in your existing file and run `pnpm stack:up` to switch from
the mock provider. The service does not silently fall back if Ollama is
stopped or the model is missing.

To opt out of the model download, edit your ignored `.env`:

```dotenv
LLM_PROVIDER=mock
```

`pnpm stack:up` then selects the deterministic mock without starting a
local LLM engine or connecting to Ollama; other LLM settings are ignored. For a different local GGUF model,
clear `LLM_BASE_URL` and set `LLM_MODEL` to the file in `models/llm/`;
the stack selects its CPU llama.cpp profile. STT and TTS can also be
selected independently: `STT_PROVIDER=mock` skips Whisper, and
`TTS_PROVIDER=mock` skips Piper; leave the other role unchanged.

### Use an Azure OpenAI LLM (opt-in)

The optional `azure` LLM selection calls Azure OpenAI **only when explicitly
selected**. Each turn sends the conversation text (up to 12 recent
messages), the trusted app context (app ID, name, category), and the
available semantic action list to Azure. Use your own Azure OpenAI or
Foundry resource, with your consent; a **Data Zone EU** deployment is
recommended. The browser still talks only to the Sodalis AI API, and the key
stays in the AI container. Set these in your ignored `.env`, or in the same
git-ignored `.env.azure` overlay as
[Azure STT](#optional-azure-ai-speech-stt) and pass `--env .env.azure`:

```dotenv
LLM_PROVIDER=azure
AZURE_LLM_URL=https://<resource>.openai.azure.com/openai/v1
AZURE_LLM_KEY=<your resource key>
AZURE_LLM_DEPLOYMENT=gpt-5
# Optional: minimal (default), low, medium, or high; off for non-reasoning
# deployments such as gpt-4.1-mini, which reject reasoning_effort
AZURE_LLM_REASONING_EFFORT=
```

Keep `minimal` for conversation: in the
[LLM provider evaluation](evaluations/llm-providers.md), gpt-5 chose actions
as accurately at `minimal` as at higher efforts, with a median complete reply
of 1.8 s instead of 4.8–15.6 s, at a fraction of the cost.

**`AZURE_LLM_URL`** must be the HTTPS v1 resource endpoint. Hosts ending in
`.openai.azure.com`, `.services.ai.azure.com`, or
`.cognitiveservices.azure.com` are accepted; a bare host is completed to
`/openai/v1`. Deployment URLs (`/openai/deployments/...`) and Foundry
**project** endpoints (`/api/projects/...`) are rejected.
**`AZURE_LLM_DEPLOYMENT`** is your deployment name, not the model family.
Sodalis sends no temperature or token limit (GPT-5 rejects them) and does
not retry 429 or 5xx responses. A content-filter block ends the turn with a
"content filter" error.

Local `LLM_*` and `AZURE_LLM_*` settings may coexist: to switch, change only
`LLM_PROVIDER` and run `pnpm stack:up` again. The unselected provider's
settings are blanked for the AI container, so the Azure key never reaches a
local selection. There is no automatic fallback between providers.

### Compare LLM providers

Two opt-in scripts measure LLM providers for the
[LLM provider evaluation](evaluations/llm-providers.md); neither runs in
`pnpm test`. Azure configurations are billed.

`scripts/llm-compare.ts` calls the providers in-process through the same
factory as the AI service, with the fixed Dutch prompt set and action list in
`scripts/llm-prompts.json` (10 chat and 10 action prompts). It reads `.env`
when present and overlays an optional `--env <overlay>` such as `.env.azure`
(the same overlay semantics as `pnpm stack:up --env`). It runs one excluded
warm-up per configuration, and then
`--repetitions` passes (default 3). Configurations: `local` (`LLM_BASE_URL`
and `LLM_MODEL`, with `host.docker.internal` rewritten to `127.0.0.1`, or
`--local-url` and `--local-model`), `azure-minimal`, `azure-low`,
`azure-medium`, `azure-high` (the `AZURE_LLM_*` settings with that reasoning
effort), `azure-off` (the configured Azure deployment without a
`reasoning_effort` request field, for non-reasoning models such as
gpt-4.1-mini), and `mock`. Pass the deployment's prices per million tokens to
estimate cost; reasoning tokens are billed as output.

```sh
# Local baseline only (host Ollama):
pnpm exec tsx scripts/llm-compare.ts --configs local --label local-llama3.2-3b
# Azure at all four reasoning efforts (billed); prices per 1M tokens:
pnpm exec tsx scripts/llm-compare.ts \
  --configs azure-minimal,azure-low,azure-medium,azure-high \
  --input-price <input> --output-price <output> --currency USD --label azure-gpt-5
# gpt-4.1-mini (billed): put its endpoint, key, and deployment in the ignored
# .env.gpt-4.1-mini overlay; azure-off omits reasoning_effort.
pnpm exec tsx scripts/llm-compare.ts \
  --env .env.gpt-4.1-mini --configs azure-off --label azure-gpt-4.1-mini-off
```

The overlay needs `AZURE_LLM_URL`, `AZURE_LLM_KEY`, and
`AZURE_LLM_DEPLOYMENT` set for the intended Azure resource and deployment.
`azure-off` sets `AZURE_LLM_REASONING_EFFORT=off` for this run regardless of
the overlay's value. The comparison makes one excluded warm-up request and
then 20 prompts per repetition (60 requests with the default three
repetitions). Do not run it without consent to send those prompts to Azure.

Each run writes `results.json` (every raw response), `summary.md`, and
`review.md` to `models/llm-eval/<label>/`. Rate each configuration in
`review.md`. After changing the scoring rules or expectations, re-score a
stored run without new (billed) requests:
`pnpm exec tsx scripts/llm-compare.ts --rescore models/llm-eval/<label>`.

`scripts/llm-live-check.ts <origin> <label>` checks the running stack's
selected provider through the gateway: streamed round trips, utterance
validity, and five turns cancelled after their first chunk (one more than the
AI service's capacity of four), followed by a recovery turn. It writes
`models/llm-live/<label>.json`.

```sh
pnpm stack:up
pnpm exec tsx scripts/llm-live-check.ts http://127.0.0.1:4176 azure-gpt-5-minimal
```

### Long-term memory

The local development stack (`SODALIS_PROVIDER_MODE=local`, outside production)
enables memory without requiring general memory consent. It stores conversations
locally and uses host Ollama for embeddings and extraction, including when the
main model runs in oMLX. Pull the models and restart the stack:

```sh
ollama pull qwen3-embedding:0.6b
ollama pull qwen3:14b
pnpm stack:up
curl -fsS http://127.0.0.1:4176/api/memory/status
```

The local default passes every turn to extraction; configure a gate model if
needed. Set `MEMORY_ENABLED=false` to disable memory, or
`MEMORY_REQUIRE_CONSENT=true` to require general consent. Other provider modes
and production retain the opt-in defaults; see
[memory settings and management](../apps/server/README.md#long-term-memory).
The Ollama service and both models must be available; an active status alone
does not guarantee extraction or retrieval is working. Background job failures
are reported in the AI service logs.

Health facts (diagnoses, medication, allergies) also need the `health`
consent. Grant it with `PUT /api/memory/consent` and
`{"kind":"health","granted":true}`, or
for development set `MEMORY_HEALTH_CONSENT=true` in `.env`; that records it
once at startup and never overrides a later withdrawal. Conversation transcripts
may contain health details even without health consent.

The database lives in the `memory_data` volume. `DELETE /api/memory/items/<id>`
forgets one item; removing the volume forgets everything.

### Evaluate long-term memory

For a small offline demo-lifecycle check, run:

```sh
pnpm --filter @sodalis/memory eval demo
```

This uses real file-backed SQLite with scripted extraction/reconciliation and
a mock embedder, without reading model settings or making provider calls. It
checks ingestion, recall after restart, preference correction, conversational
forgetting, preservation of an unrelated Bingo fact and a second restart.
JSON reports each check; a failed check produces a nonzero exit code. The
temporary database is removed after the run. This is not LLM answer-quality
or microphone evidence; see the
[demo-lifecycle analysis](evaluations/memory.md#synthetic-demo-lifecycle-2026-12-13).

`packages/memory/eval` holds the harness for the
[memory evaluation](evaluations/memory.md); it does not run in `pnpm test`
(its unit tests do). Every role is configured with `EVAL_<ROLE>_*` variables,
where the role is `GATE`, `EXTRACT`, `RECONCILE`, `ANSWER`, `JUDGE`,
`RENDER`, `INDUCE`, or `TRANSLATE`, and the suffix is `BASE_URL`, `MODEL`,
`API_KEY`, `API_KEY_HEADER`, `EXTRA_BODY`, `RESPONSE_FORMAT`,
`SEND_TEMPERATURE`, or `TIMEOUT_MS`. `RECONCILE`, `ANSWER`, and `INDUCE`
default to the `EXTRACT` model, and `TRANSLATE` to `ANSWER`; without a gate
model the gate passes every turn, and without a judge answers are graded by
keywords. Embeddings use `EVAL_EMBED_PROVIDER` (`mock` or
`openai-compatible`), `EVAL_EMBED_BASE_URL`, `EVAL_EMBED_MODEL`, and
`EVAL_EMBED_DIMS` (512). The CLI refuses non-local URLs unless
`--allow-cloud` is passed; ask the data owner's consent for each such run.
`EVAL_GATE_PROVIDER=systemone` sends the gate questions in one request to a
System One server (`POST <EVAL_GATE_BASE_URL>/v1/systemone`), such as vLLM
Semantic Router serving a decision model:
`vllm-sr serve -e vllm-sr/d3-edge --platform cpu --container-runtime podman --dtype float32`,
then `EVAL_GATE_BASE_URL=http://localhost:8899 EVAL_GATE_MODEL=vllm-sr/d3-edge`.

```sh
cd packages/memory
export EVAL_EMBED_PROVIDER=openai-compatible \
  EVAL_EMBED_BASE_URL=http://localhost:11434/v1 EVAL_EMBED_MODEL=qwen3-embedding:0.6b \
  EVAL_GATE_BASE_URL=http://localhost:11434/v1 EVAL_GATE_MODEL=gemma4:e4b-mlx \
  EVAL_EXTRACT_BASE_URL=http://localhost:11434/v1 EVAL_EXTRACT_MODEL=qwen3:14b \
  EVAL_JUDGE_BASE_URL=http://localhost:11434/v1 EVAL_JUDGE_MODEL=gemma4:12b-mlx \
  EVAL_GATE_EXTRA_BODY='{"reasoning_effort":"none"}' \
  EVAL_EXTRACT_EXTRA_BODY='{"reasoning_effort":"none"}' \
  EVAL_JUDGE_EXTRA_BODY='{"reasoning_effort":"none"}'
# Synthetic Dutch scenarios: two built-in personas, or sample elderly Flemish
# personas (CC BY 4.0, attribution kept in each case's source field).
pnpm eval generate --fixtures --sessions 4          # or: pnpm eval personas --count 10 && pnpm eval generate
pnpm eval generate --renderer llm [--concurrency 1] # natural turns; needs EVAL_RENDER_* (not the EXTRACT model) and EVAL_JUDGE_*; resumable
pnpm eval run --set synthetic --label local-qwen3-14b [--system2 | --system2-compare] [--min-cluster 2] \
  [--threshold 0.1] [--no-recall] [--no-memory] [--concurrency 2]
# Public benchmarks (downloaded on first use):
pnpm eval run --set longmemeval --per-type 10 --distractors 4   # or --limit 20 --types knowledge-update,temporal-reasoning
pnpm eval run --set personamem --personas 4 --system2-compare
pnpm eval translate --per-type 20 --distractors 2 && pnpm eval run --set longmemeval-nl   # resumable
pnpm eval run --set locomo --limit 2                # CC BY-NC 4.0: local use only, never commit
# Re-grade stored results with the current judge and grading rules:
pnpm eval rejudge --file eval/.data/results/a.json,eval/.data/results/b.json
# Vector index latency (task 0051):
pnpm eval bench-index --items 10000
```

Thinking models (gemma4, qwen3) think by default; pass
`EVAL_<ROLE>_EXTRA_BODY='{"reasoning_effort":"none"}'` for the gate, judge, and
renderer, or a run takes hours. Multiple-choice and "I do not know" answers are
graded without the judge. `--no-memory` answers without ingesting anything, as
a baseline. Ollama's MLX runner can stall under concurrent requests; keep
`--concurrency` at 1 or 2 and do not share the GPU with other runs when
latency matters.

Data and results stay in the ignored `packages/memory/eval/.data/`
(`results/<label>-<time>.json` holds every trace, answer, and the memory
block each answer saw). LongMemEval-S has about 50 sessions per question;
`--distractors N` keeps the evidence sessions plus N others, so runs stay
affordable on local models.

## Start, smoke, and stop

Inspect the selected providers before running the smoke test: it exercises
them and may send data to a configured cloud service.

```sh
pnpm stack:config   # validate selection and Compose configuration
pnpm stack:pull     # refresh published images (Parakeet TDT) for this selection
pnpm stack:up       # build and start only the selected profiles
pnpm stack:smoke    # exercise gateway, UI, AI, STT, TTS, and Home route
pnpm stack:down     # stop this worktree's containers, retain Core's volume
```

Open `http://127.0.0.1:4176` (or the `SODALIS_PORT` you chose). Each `stack:up`
stops this worktree's previously selected profiles before rebuilding the
current selection, so switching to an external endpoint does not leave a
local engine running. It does not delete Home Assistant's named data volume.
In a checkout named `sodalis`, containers and locally built images use
`sodalis-*` names rather than `sodalis-sodalis-*`. The existing Compose
project and Home Assistant data volume keep their names, so restarting an
already configured simulator does not reset onboarding.
Run `pnpm exec tsx scripts/dev-stack.ts ps` to inspect active services. The
gateway's `/healthz` checks gateway liveness only, not provider readiness.

### Exercise speech, AI, and speech output

After Home Assistant onboarding and `HOME_ADMIN_UI=0`, open the desktop at
`http://127.0.0.1:4176/` (not `/aster/index.html`). Wait until the avatar is
ready; avatar and speech settings are at `http://127.0.0.1:4176/setup`.
If assistant configuration discovery fails, its error remains visible while
discovery retries automatically. Click the avatar or focus **Begin een gesprek met Sodalis** to open
the **Praat met Sodalis** card. Type and send a short message first: the
card should show a generated reply and Piper should speak it. This checks
AI -> TTS without requiring microphone access. For STT -> AI -> TTS,
click **Microfoon starten** (or hold **Houd ingedrukt om te spreken**), allow the browser
permission prompt, speak a short Dutch phrase, and pause. The card should
show the transcript, reply, and playback. The browser never requests mic
access just because the desktop loaded; use the top-level localhost URL so
the browser grants microphone access to the Sodalis origin.

`pnpm stack:smoke` checks the gateway, selected UI, streamed AI turn,
synthetic STT transcript, TTS PCM, and Home route. It does **not** test a
physical microphone, Dutch transcription accuracy, browser autoplay, or
the full spoken conversation. If the avatar is not ready, check its status
in the desktop. If a reply is shown without audio, use **Voorlezen** to
isolate TTS and browser playback. To diagnose model errors, check that
Ollama is running and `llama3.2:3b` appears in `ollama list`.

### Develop one service at a time

The Compose gateway publishes only port 4176; API and engine containers
remain private. For desktop hot reload against those running APIs:

```sh
SODALIS_API_GATEWAY_URL=http://127.0.0.1:4176 pnpm dev
```

Open the URL printed by Vite (usually `http://127.0.0.1:5173/`). Do not
set `HOME_ADMIN_UI=1` in the Vite process; complete simulator onboarding
at the Compose gateway first.

To develop one API outside Compose, start it on its usual host port in
another terminal, then override only that Vite proxy while keeping the
other two APIs behind the Compose gateway:

```sh
STT_PROVIDER=mock TTS_PROVIDER=mock pnpm dev:speech
# In a separate terminal:
SODALIS_API_GATEWAY_URL=http://127.0.0.1:4176 \
SODALIS_SPEECH_API_URL=http://127.0.0.1:3001 pnpm dev
```

The speech API serves **both** STT and TTS on port 3001; the two roles
select their engines independently. The mock engines make this example
work without a second Whisper/Piper installation. For real native speech
engines, configure `WHISPER_CPP_URL` and `PIPER_HTTP_URL` (or Piper CLI with
`PIPER_MODEL_PATH`) as described in
[`apps/server/README.md`](../apps/server/README.md).

Likewise, run the AI API natively and override only its Vite proxy:

```sh
LLM_PROVIDER=openai-compatible LLM_BASE_URL=http://127.0.0.1:11434/v1 \
LLM_MODEL=llama3.2:3b pnpm dev:ai
# In a separate terminal:
SODALIS_API_GATEWAY_URL=http://127.0.0.1:4176 \
SODALIS_AI_API_URL=http://127.0.0.1:3002 pnpm dev
```

The same pattern supports
`SODALIS_HOME_API_URL=http://127.0.0.1:3003` with `pnpm dev:home` when a
separate Home Assistant Core endpoint and token are reachable from the host;
Compose's Core container has no host port by design.

### Home Simulator replay data

The **simulated home** has two parts: the **Home Assistant simulator** (Core,
commanded through the Home API) and the **Home Simulator**, the separately
owned `home_simulator` project that replays a generated dataset of sensor
readings, household context, weather and agenda. `HOME_PROVIDER=simulator`
selects both; there is no second switch (ADR 0009). The companion (workflow
mode, `COMPANION_HARNESS=pi`) then gets five read-only tools over the Home
Simulator's **replay session** and is told the replay clock as the simulated
"now". No Compose service is added and nothing of the checkout is copied: the
launcher runs the checkout's own Python environment on the host.

| Setting | Meaning |
| --- | --- |
| `HOME_SIMULATOR_ROOT` | Required absolute path of your `home_simulator` checkout. `stack:config`/`pull`/`ps`/`down` only require it to be absolute; `stack:up` also requires the directory, its `.venv/bin/python` (`.venv\Scripts\python.exe` on Windows) and `applications/tool_service` to exist. Not passed to `ai`. |
| `HOME_SIMULATOR_SCENARIO` | Scenario to replay; default `avatar-support`. |
| `HOME_SIMULATOR_BRIDGE_PORT` | Host bridge port; default `8095`. |
| `HOME_SIMULATOR_BRIDGE_HOST` | Optional private host bind address; never `0.0.0.0` or loopback. Blank uses host-loopback forwarding on macOS or the network gateway on Linux. |

Selection fails fast, before anything starts: a missing or relative
`HOME_SIMULATOR_ROOT` stops with "Set HOME_SIMULATOR_ROOT in .env to the
absolute path of your home_simulator checkout", and `stack:up` stops with
"HOME_SIMULATOR_ROOT … does not exist" or "… is missing its Python environment
(create the checkout's .venv first)" for an unusable checkout. A Home Assistant
simulator alone is therefore not possible with the flag on. With
`HOME_PROVIDER=external-api` no Home Simulator helper is started, and no
handoff file or simulator setting is read. Only an existing bridge PID record
is checked for cleanup.

The `ai` service receives `HOME_SIMULATOR_BRIDGE_URL=http://<bridge host>:<port>`
(blank when the flag is off), where `<bridge host>` is the address chosen below;
`stack:up` sets it, and `stack:config` shows a `host.docker.internal` placeholder. While
the flag is on, the `HOME_GRAPH_*` and `HOME_DATA_SQLITE_*` settings stay valid but are
ignored: blanked for `ai`, not
validated, no readings file is mounted, and the graph and SQLite tools are not
offered. Switch to `HOME_PROVIDER=external-api` to use the graph and readings
again (see [the graph setup](#companion-workflow-against-the-test-graph)).

Every `stack:up` and `stack:down` first stops any host bridge recorded in
`logs/home-simulator/bridge.json`, even after switching the flag off.
`stack:down` does not require valid startup settings such as
`HOME_SIMULATOR_ROOT`. Before signalling a recorded PID, the launcher checks
that it still belongs to this worktree's bridge; a stale record pointing at an
unrelated process is removed without signalling it. A missing record is a
no-op, and the handoff and logs are left untouched.

With the flag on, `stack:up` then runs Compose, runs
`pnpm home-simulator:session`, starts the detached host bridge and waits for
`/health`. Stopping the bridge also stops its avatar child; repeated stops are
harmless. Every flag-on `stack:up` therefore starts a fresh replay session at
the beginning of the dataset.

The session script uses the checkout's unresolved `.venv/bin/python` path with
that checkout as its working directory. It drives the Home Simulator's
coordinator role privately on the host (never reachable from the bridge or the
assistant), asks it to generate the configured scenario's dataset on every
start, waits for the job and opens the replay session on the dataset ID the job
returns. The dataset ID is a digest of the generation inputs, so an unchanged
scenario yields the same dataset, while a scenario rewritten under the same name
yields a new one. Sodalis keeps no dataset state and never selects a registered
dataset by its `metadata.plan` name. Each start therefore pays the generation
cost, about 20 seconds for `avatar-support`, and the Home Simulator writes a new
job directory under `<root>/output/datasets/` each time; remove old ones by hand
if they pile up. Datasets, sessions and the MCP state
(`<root>/output/tool-service`) live in the checkout's own git-ignored `output/`
directory, and `stack:down` leaves them there. A generation failure fails the
start and leaves the previous handoff untouched. The coordinator connection
closes before the bridge starts. The upstream changes that would remove the
per-start cost are recorded in the
[Home Simulator change requests](home-simulator/change-requests.md).

`logs/home-simulator/session.json` is the shared session handoff. Its JSON fields
are `root` (absolute checkout path), `stateDir` (absolute path, normally
`<root>/output/tool-service`), `sessionId`, `datasetId` and `scenario`. The bridge
and operator script must read that same file. Standalone session/bridge commands
read `.env`, overridden by their environment; `HOME_SIMULATOR_HANDOFF_PATH` can
select a different handoff file. `bridge.json` in the same log directory records
`pid`, `host` and `port`; bridge stdout/stderr go to `bridge.log`.

A new replay session starts just before the dataset: its clock precedes the
first observation, so sensor, weather and agenda reads are empty until you
advance it. `pnpm home-simulator:advance` is the operator-only way to move the
replay on, for example to stage "what the home looks like now" before talking to
the companion. It reads the same handoff, starts its own avatar child on that
session, pages `next_interaction_batch` to `window_complete`, acknowledges the
batch as a `context` checkpoint (`sodalis-advance-<batch_id>`; nothing is stored
durably) and prints the new simulated time and next interaction. The bridge sees
the new clock on its next read. A failed run is safe to repeat: the pending
batch is re-read from page 1 and only acknowledged after all pages. Once the
dataset ends it prints "Dataset ended, nothing left to replay" and exits 0. The
bridge and the assistant cannot call it.

The unauthenticated bridge binds to `127.0.0.1` by default on macOS. The `ai`
container reaches it through `host.docker.internal`; this host-loopback forwarding
has been checked with the local Podman VM and Docker context, but depends on the
container runtime. On Linux the default is the gateway reported for the
`EXTERNAL_NETWORK_NAME` network (default `sodalis`; `.env.example` sets
`sodalis-network`), or `172.17.0.1` if that address exists. If neither is
available, `stack:up` stops rather than selecting unreachable loopback.

The `ai` service's `HOME_SIMULATOR_BRIDGE_URL` is set before Compose starts.
For a custom network, `HOME_SIMULATOR_BRIDGE_HOST` can override the default with
a private host address reachable by the container; this unauthenticated listener
may then be reachable by other devices, so restrict the host firewall. Explicit
loopback, wildcard and public IP bindings are rejected.

The bridge exposes only `/health`, `/clock`, `/observations/latest` and POST
calls to the five read-only avatar tools (`query_sensor_data`, `get_context`, `query_ontology`,
`query_weather`, `get_agenda`). Coordinator, batch, acknowledgement, claims and
session tools are never exposed. The replay is read-only: dialogue cannot
advance it or change the simulated home, and the companion's existing refusal to
execute Home actions without confirmation is unchanged. If the avatar child
exits, the bridge warns on stderr and responds with HTTP 503, and the companion
reports the Home Simulator as unavailable rather than an empty home.

`GET /observations/latest` serves the bridge's in-memory **latest-reading
index**: `{ simulationTime, readings, truncated }`, one event per
(`sensor_uri`, `property`) with the greatest measurement timestamp (sequence
breaks ties), payload unchanged plus `sequence`, sorted by sensor then property,
at most 500 (`truncated: true` beyond). The index tails `query_sensor_data`
with an `after_sequence` cursor bounded by the session clock, so history is
read once per bridge lifetime and afterwards only events made visible by an
advance; nothing is persisted, and a restarted bridge catches up once. A clock
earlier than the index's rebuilds it. Catch-up starts in the background at
bridge start and on every `/clock` request, without delaying or failing those.
A request waits at most 2,500 ms, then returns 503 `catching_up` while catch-up
continues; a malformed page or failed call returns 503 `unavailable`, keeping
the progress of earlier validated pages. See
[the server README](../apps/server/README.md#home-simulator-replay-tools) for
the tool limits.

#### Checking against a real checkout

Behaviour tests run against a fake MCP server and need no checkout. To check
the whole path against a real one (no cloud provider or credentials involved;
never run in CI):

```sh
HOME_SIMULATOR_ROOT=/absolute/path/to/home_simulator pnpm vitest run scripts/home-simulator/live.test.ts
```

It generates the scenario's dataset in the checkout's `output/` directory
(about 20 seconds on every run), opens a replay session, starts the
bridge on loopback, reads the clock and the five tools (including the
`query_ontology` sensor-identifier template), advances once and stops
every process it started. Without `HOME_SIMULATOR_ROOT` it is skipped, as in
`pnpm test` and CI.

### Home Simulator workflow evaluation

The local-only `pnpm home-simulator:eval` plan reads `.env`, the optional
`--env` overlay, the replay handoff, and a JSON manifest with `datasetId`,
`scenario`, `checkpoints` (each a unique `id` and exact replay `clock`) and a
`questions` array of 10 to 15 objects with unique `id`, `category`,
`checkpoint`, `question`, and `rubric` strings. Rubrics stay local: only the
question is submitted to the workflow. No speech APIs are involved.

The replay only stops at the scenario's interaction times and cannot rewind,
so each question names the checkpoint at which it is asked. An invocation
plans and submits only the questions whose checkpoint clock equals `--clock`
exactly (the bridge's spelling, for example `+00:00`, not `Z`); the plan lists
the others as `notApplicable`, and its submission and model-call envelope
covers only the selected questions. A clock matching no checkpoint is refused.
The dataset/scenario handoff match, bridge clock preflight, fresh sessions and
plan-digest approval apply to every invocation.

The committed `scripts/home-simulator/questions-avatar-support.json` has 15
questions for the rewritten `avatar-support` scenario (Sam, household
`walking-v1`, dataset `dataset-63277a1f9c35bd64`), verified against the replay
through the Sodalis tool adapters at both checkpoints: four current-state, two
recent-history and three full-day sensor questions, and one front-door,
weather, agenda, household, missing and empty question each. Seven are asked
at the morning checkpoint `2025-02-15T08:20:00+00:00` and eight at the evening
checkpoint `2025-02-15T20:15:00+00:00`, so one pass permits at most 56 and 64
model calls. Rubrics accept the derived power `state` and any evidence-backed
tool sequence. Results from the previous twelve-question manifest belong to the
old couple scenario and are not comparable.

Run both checkpoints in one fresh replay session. Start a session (or
`stack:up`), advance once with `pnpm home-simulator:advance` to 08:20Z, check
the bridge clock and run the morning invocation; then advance three more times
(08:45Z, 09:30Z, 20:15Z) and run the evening invocation. Do not advance during
an invocation. Each invocation is a separate plan and needs its own consent.

To run a dedicated AI service without restarting the shared stack, verify the
selected `.env` first, then in a separate terminal run (choose an unused port):

```sh
env -i PATH="$PATH" HOME="$HOME" HOST=127.0.0.1 PORT=3002 \
  HOME_SIMULATOR_BRIDGE_URL=http://172.19.0.1:8095 \
  node --env-file=.env --import tsx apps/server/src/assistant/main.ts
```

For an overlay add `--env-file=.env.azure` immediately after `--env-file=.env`;
use the same overlay for the plan. This starts only the AI service, not speech
or the bridge, and creates the provider without submitting a question. Confirm
that the selected `.env` enables Pi and audit, disables memory and email, and
selects the intended LLM. Stop only the AI process you started when finished.

```sh
pnpm home-simulator:eval --manifest scripts/home-simulator/questions-avatar-support.json \
  --bridge http://<local-bridge-ip>:8095 --workflow http://127.0.0.1:3002 \
  --clock 2025-02-15T08:20:00+00:00 --repetitions 1
```

The plan prints the questions, replay identifiers, selected provider,
deployment, reasoning effort, configuration fingerprint and task/model-call
envelope; it makes no network requests. Inspect the active stack separately:
the selected files and handoff do **not** prove which configuration or replay
the running processes use. Verify their identity and settings, audit enablement,
and data readiness. Obtain explicit consent for every Azure invocation,
including the disclosed data and envelope, before repeating the same command
with `--execute --approve <plan-digest>`. Repeat the plan with
`--clock 2025-02-15T20:15:00+00:00` after advancing to the evening checkpoint.
Use `--repetitions 3` for a confirmation checkpoint; each invocation permits at
most 45 submissions.
This does not enforce a cross-run spending budget: maintain that separately.
Execution probes bridge health, clock and context and stops on infrastructure
failure or clock drift. It also checks AI readiness and workflow mode; these
checks do not establish which provider or bridge the AI actually uses.
The source fingerprint identifies the evaluator checkout, not a separately
started AI process. Each request uses a fresh session; there are no retries.
The private run file in `logs/` records the submission before each request,
including uncertain submissions if a connection fails.

After the run, identify the corresponding private audit JSONL and generate the
existing offline report with `pnpm audit:report logs/<audit>.jsonl`. Then run
`pnpm home-simulator:eval --review logs/<run>.json --audit logs/<audit>.jsonl`.
If the AI runs from another worktree, copy its audit JSONL into this worktree's
private `logs/` first and keep it mode 0600; remove copies when no longer needed.
Review each rubric against the answer and linked audit workflow, and fill
`pass`, diagnostic `labels`, and `notes` in the run file; `null` is unscored,
not failure or success. `modelCalls` counts SDK-converted provider-context
records, not wire requests; tool counts come from dispatched audit events.
Missing/partial audit records are not proof of zero calls. Preserve these files
privately, compare per-question outcomes and raw counts, and publish only
appropriately reviewed, consolidated findings.

### Companion workflow against the test graph

The read-only Pi companion workflow (task 0067) is embedded in the existing
Compose `ai` container. It does not launch a Pi CLI or require a separate Pi
container. The standard `.env.example` selects `COMPANION_HARNESS=pi`.
Set `off` and clear graph/data settings for the existing turn mode.
Invalid selections fail explicitly. This graph path applies with
`HOME_PROVIDER=external-api`; with `HOME_PROVIDER=simulator` the
[Home Simulator](#home-simulator-replay-data) replaces it and the graph
settings below are ignored.
See [turn mode versus workflow mode](architecture/companion-harness.md#turn-mode-versus-workflow-mode)
before switching: workflow adds adaptive home investigation but currently
does not provide turn mode's desktop actions or optional long-term memory.

#### Shared graph network

The AI container also runs on a second, externally managed Docker network, the
**graph network**, which the externally managed Neo4j container must join.
In `compose.yaml` it is the network key `graph`; its Docker name is selected by
`EXTERNAL_NETWORK_NAME` (default `sodalis` when unset; `.env.example` selects
`sodalis-network`). It is independent of the worktree's container prefix. Only the
`ai` service joins it; gateway, speech, and the other services stay on the
project's default network. On that network Neo4j must be reachable under the
host name `neo4j`, which is what `HOME_GRAPH_URL=bolt://neo4j:7687` in
`.env.example` assumes.

Create the network before starting either stack, for example
`docker network create sodalis-network` when using `.env.example`. The
`home_simulator` Neo4j test container declares its external network through
`SODALIS_NETWORK`; set that to the same value as Sodalis's
`EXTERNAL_NETWORK_NAME` in its `containers/neo4j-test/.env`.
Either stack can then be started or restarted independently. Sodalis Compose
neither creates nor removes this external network, including on `stack:down`.

Check membership with
`docker network inspect <network-name> --format '{{range .Containers}}{{.Name}} {{end}}'`;
it should list both the AI container and Neo4j.

#### Setup

1. Set the following in Sodalis's ignored root `.env` (or an explicit `--env`
   overlay). Use an absolute host path for the readings file:

   ```sh
   COMPANION_HARNESS=pi
   HOME_GRAPH_URL=bolt://neo4j:7687
   HOME_GRAPH_PASSWORD='<NEO4J_PASSWORD from the container .env>'
   HOME_DATA_SQLITE_FILE=/absolute/path/to/home_simulator/testdata/neo4j-test/timeseries.sqlite
   ```

   Use `LLM_PROVIDER=mock` to check the plumbing without a model; it always
   gives the same canned answer. Azure needs the `AZURE_LLM_*` variables and
   explicit consent for each run.
   The existing `LLM_PROVIDER` configuration is reused. The launcher checks
   the readings source before restarting containers and automatically adds
   `compose.companion-data.yaml`: only the AI container receives the read-only
   file mount at `/data/home/readings.sqlite`. The path is resolved by the
   Docker daemon: Docker Engine on Linux or inside WSL2 can mount any path it
   can read, while Docker Desktop and Podman machines run containers in a VM
   and can only mount host paths shared into it (Docker Desktop's
   **Resources > File sharing** list, or the Podman machine's volumes). On
   Windows, use a path from the WSL distribution, such as `/home/...`.
   Only this file is mounted, not its directory. Use a closed snapshot such as
   the test container's `timeseries.sqlite`: a running writer's uncommitted WAL
   data is invisible, and a file replaced by rename stays stale until restart.
   The file is never copied into an image.
   Omit the file and endpoint settings if only graph structure is needed.
2. Ensure the external graph network exists, launch the normal stack, and open its
   gateway:

   ```sh
   pnpm stack:config
   pnpm stack:up
   ```

3. In your `home_simulator` checkout, start its Neo4j test container (see its
   `docs/neo4j-test-container.md`); it joins the
   [graph network](#shared-graph-network). It serves a fixed graph snapshot
   to the AI container as `bolt://neo4j:7687`, and to the host on
   `bolt://127.0.0.1:7687`, with the password from its own
   `containers/neo4j-test/.env`. Neo4j is externally managed, not automatically
   provisioned by this stack. For a Neo4j outside Docker,
   use a URL the AI container can reach instead; host loopback is not
   reachable through a host-gateway IP, and never expose an unauthenticated
   database publicly.
   The AI service keeps running if Neo4j is not up yet: startup warm-up logs
   `Home graph warm-up failed`, tools report `unavailable` until Neo4j is
   reachable, and later calls connect without restarting the AI container.
   Query plans are then not pre-warmed, so the first questions can hit the
   cold-query cost and time out; restart the `ai` container to warm them.

The desktop reads `GET /api/assistant/config` through the gateway and selects
the server's mode at runtime. No special frontend build is required. Reload
open desktop tabs after changing the mode. If discovery fails, the desktop
displays an error rather than falling back to another mode; reload to retry.

#### Read-only email (task 0072)

Email is disabled by default (`EMAIL_PROVIDER=off`). To exercise the
deterministic workflow, set `EMAIL_PROVIDER=mock` with
`COMPANION_HARNESS=pi`. This explicit selection uses synthetic fixtures only;
there is no real inbox, account connection, authentication UI, email HTTP
route, or provider network call. Mock mode exposes generic typed operations
for listing message metadata, fetching content on demand, and counting unread
messages in every workflow. The model translates the resident's request into
structured filters; adapters do not parse free-form questions. For example,
**"Summarize the last five emails I received"** is supported by composing
filters and pages, but is not a scope limit. Every result labels its provider
as `mock` and source as synthetic. The separate `MockMailApplication` fixture
app is unchanged.

Lists combine sender, subject, unread/read state and UTC half-open sent/received
windows with AND; they default to inbox and newest received first.
`all_mail` includes inbox, archive, and sent, excluding drafts, spam, trash,
and deleted. Sort by sent or received time in either direction. Pages contain
at most 100 messages and use opaque source/query-bound cursors; there is no
fixed total-result ceiling beyond existing workflow/time/tool budgets.
Content is fetched only by opaque reference, normalized to plain text, and
capped at 64 KiB UTF-8 with explicit truncation; attachments and remote links
are not returned. Unread counts are message-based and report exact/estimated
accuracy. Missing timestamps remain listable, do not match time filters, and
sort after available timestamps with stable reference ties. Unsupported
containers and invalid requests fail explicitly.

`EMAIL_PROVIDER=mock` works with `COMPANION_AUDIT=true`; audit does not disable
email tools. The development audit records email workflow and tool activity in
the local private logs for debugging, which may contain synthetic email content.

Only `off` and `mock` are valid `EMAIL_PROVIDER` values. Legacy `graph` and
`gmail` settings fail closed; there is no provider fallback. Microsoft Graph,
Gmail, OAuth, credential storage, connection UX, and live verification are
deferred until further notice. See the
[architecture](architecture/companion-harness.md#read-only-email-access-decision-0071)
and [task 0084](../TASKS/0084-gating-future-real-provider-access.md) for the
deferred design and future readiness gates. Task 0084 does not authorize
reintroducing provider code or connecting accounts.

The static
[security review](evaluations/email-journey-security-review.md) is historical:
it reviews the removed real-provider implementation and does not assess or
certify this mock-only revision. No live or cloud tests are part of normal
stack commands.

| Variable | Required | Meaning |
| --- | --- | --- |
| `COMPANION_HARNESS` | no | The example selects `pi`; `off` retains turn mode. Unset still means `off` for compatibility. Other values fail. |
| `EMAIL_PROVIDER` | no | Defaults to `off`; accepts only explicit `mock` or `off`. Real providers and account access are deferred. |
| `HOME_GRAPH_URL` | for graph tools | `bolt://` or `neo4j://` URL, without credentials. Without it every tool reports `unavailable`. |
| `HOME_GRAPH_PASSWORD` | with the URL | The test container's `NEO4J_PASSWORD`. |
| `HOME_GRAPH_USER` | no | Default `neo4j`. |
| `HOME_GRAPH_SCOPE` | no | Import scope; the default `cphs:simulation:couple-apartment` matches the test snapshot. |
| `HOME_GRAPH_DATABASE` | no | The example selects `neo4j`; blank uses the account's default database. |
| `HOME_DATA_SQLITE_FILE` | for readings | Absolute host path to the snapshot's `timeseries.sqlite`, mapped read-only into the AI container by the launcher. Neo4j holds only references. Without the file, entities and references are still found, but references show `readable: false` and `read_external_data` reports `unavailable`. |
| `HOME_DATA_SQLITE_ENDPOINT` | no | Not a path: the graph endpoint whose references are served from that file. The default `local://simulation/timeseries.sqlite` matches the snapshot (`sqliteEndpoint` in its `SOURCE.json`). Sodalis ignores the file path stored in the graph. |

Graph/data settings require `COMPANION_HARNESS=pi`; clear them when switching
back to `off`. They are ignored while `HOME_PROVIDER=simulator`. A configured readings file requires a graph URL and password.
With `pi` and no graph settings, tools explicitly report `unavailable`.
Workflow mode retains the read-only capability restrictions, cancellation,
and budgets; it does not offer desktop actions or retrieve/store long-term
memory. Turn mode keeps existing exact-action confirmations and memory consent.

For frontend-only development against the stack, use
`SODALIS_API_GATEWAY_URL=http://127.0.0.1:4176 pnpm dev`. Native AI development
still accepts the same settings as shell variables; in that case use native
reachable URLs and the actual SQLite path rather than its container mount path.

The AI API checks graph connectivity at startup and logs `Home graph warm-up
failed` if the container is unreachable or the password is wrong; it keeps
running and the tools report `unavailable`. To run the direct graph checks
against the same container:

```sh
HOME_GRAPH_TEST_URL=bolt://127.0.0.1:7687 \
HOME_GRAPH_TEST_PASSWORD='<NEO4J_PASSWORD>' \
HOME_DATA_TEST_SQLITE=/absolute/path/to/home_simulator/testdata/neo4j-test/timeseries.sqlite \
pnpm --filter @sodalis/server exec vitest run src/assistant/harness/homeGraph.integration.test.ts
```

### Offline sensor snapshot journey

Task 0070's local opt-in test needs only the existing
`home_simulator/testdata/neo4j-test/{SOURCE.json,neo4j.json,timeseries.sqlite}`
pair. Do not start Neo4j, HTTP services or a cloud provider for this check.
From the Sodalis root, with `CI` unset:

```sh
env -u HOME_GRAPH_TEST_URL -u HOME_GRAPH_TEST_PASSWORD -u HOME_DATA_TEST_SQLITE \
  -u AZURE_STT_ENDPOINT -u AZURE_STT_KEY \
  SODALIS_SENSOR_SNAPSHOT_DIR=/absolute/path/to/home_simulator/testdata/neo4j-test \
  pnpm --filter @sodalis/server exec vitest run src/assistant/harness/workflow.test.ts
```

The snapshot cases self-skip without this opt-in and always skip in CI. The
scripted model disables model networking and uses no credentials. Files stay
in the simulator checkout: graph/source files are read locally and SQLite is
opened read-only. The test exposes only the selected sensor/location/reference
projection, never agenda, messages or full export/audit payloads.

The loader pins the inspected graph/SQLite SHA-256 pair and simulator source
revision. It checks generated reference ownership, installed location, service
parameters, capability/unit and SQLite observation ownership. It never uses a
graph-supplied path to open a file. A different snapshot fails closed: inspect
its provenance, update pins and fixed-clock expectations deliberately, and do
not relabel a configured bedroom reference as the generated bathroom series.
No database or graph export belongs in this public repository.

See the [consolidated results and provenance](evaluations/companion-harness.md#local-simulator-snapshot-follow-up-2026-11-05).
This proves scripted orchestration and actual local source evidence, not a
live deployment or real-model quality. Later live external/cloud checks require
separate explicit consent.

### First-time Home Assistant simulator onboarding

With `HOME_PROVIDER=simulator`, leave `HOME_ADMIN_UI=1` and
`HOME_ASSISTANT_TOKEN=` empty. Start the stack and open the gateway URL: its
root serves Core's onboarding UI instead of the desktop. Core's bundled
`demo:` configuration supplies fake entities; never point this setup at your
real home.

1. At `http://127.0.0.1:4176/`, create a Core administrator and complete
   onboarding (including location and units). If setup takes a moment,
   revisit the gateway root rather than a stale `/onboarding.html` URL.
2. Under **Settings > People > Users**, create a separate **non-admin**
   user (the username does not need to be `sodalis`). Enable **Local access
   only** for this local simulator: the Docker/Podman private network counts
   as local. Sign out of the admin account, sign in as that user, and
   create a long-lived access token in **Profile > Security**.
3. Put the token only in your ignored `.env` as `HOME_ASSISTANT_TOKEN=...`,
   set `HOME_ADMIN_UI=0`, and run `pnpm stack:up` again. The same gateway
   root now serves the Sodalis desktop, and `/api/home/*` uses Core's
   simulated devices through the private Home API.
4. Run `pnpm stack:smoke`. This checks the Home route, speech, AI, and
   gateway; it does not exercise authenticated Home controls or replace
   checking the dedicated user's access in Core.

`HOME_SAFE_MIN_C` and `HOME_SAFE_MAX_C` bound climate controls. The admin
UI is intentionally localhost-only and intended solely for onboarding.
`stack:smoke` in admin mode checks the Core UI rather than an authenticated
Home API. Core's HTTP settings are UI-managed in 2026.8 and later; the
development gateway does not send `X-Forwarded-For` to Core, so no proxy
trust configuration or broad trusted-network allowlist is needed.

## Published images and CI

GitHub Actions publishes three images to GHCR for `linux/amd64` and
`linux/arm64` (Apple Silicon) on every push to `main` and every `v*` tag:
`ghcr.io/tno/sodalis-api`, `sodalis-gateway`, and `sodalis-parakeet-tdt`.
They are tagged `main`, `sha-<short commit>`, and on releases `X.Y.Z`, `X.Y`,
and `latest`. Each image carries OCI licence labels and a build provenance
attestation:

```sh
gh attestation verify oci://ghcr.io/tno/sodalis-parakeet-tdt:main --owner TNO
```

- **Parakeet TDT** is pulled, not built. Compose uses
  `ghcr.io/tno/sodalis-parakeet-tdt:${SODALIS_IMAGE_TAG}` (default `main`) and
  pulls it only when it is missing; `pnpm stack:pull` refreshes it. To test a
  change to `services/parakeet-tdt` or `services/speech-http`, set
  `SODALIS_LOCAL_IMAGES=true`. `compose.local-images.yaml` then builds the
  image locally.
- **The API and gateway** still build locally, so your code changes take
  effect. They reuse the published `:buildcache-amd64` and `:buildcache-arm64`
  layers, so FFmpeg is not recompiled. Dependencies are fetched from the
  lockfile in a separate layer, so source edits do not reinstall them.
- The published `gateway` image includes the CC BY-NC 4.0 TalkingHead avatar
  (non-commercial; `/srv/avatars/NOTICE.md`), and the Parakeet image includes
  CC BY 4.0 NVIDIA weights. Keep that attribution when redistributing either
  image.

### What CI checks

Pull requests run [`ci.yml`](../.github/workflows/ci.yml). The `ci-ok` job
summarizes it for branch protection. CI never contacts a cloud provider and
has no provider secrets, so live tests such as
`AzureRealtimeSttEngine.live.test.ts` skip.

A pull request that only changes `docs/**`, `TASKS/**` or root-level `*.md`
files skips every job below; `ci-ok` still reports success. Markdown elsewhere
(for example Aster's docs or avatar `NOTICE.md`, which ship in the desktop
build) still runs the full CI. Runs on `main` and tags always run every job.

Other pull requests also skip work their paths cannot affect:

- The macOS Node job runs only when a PR touches `apps/desktop/**`,
  `packages/desktop-host/**`, or the shared toolchain (`ci.yml`, the FFmpeg
  setup action,
  `package.json`, `pnpm-lock.yaml`, `pnpm-workspace.yaml`,
  `tsconfig.base.json`, `vitest.config.ts`).
- The `api` and `gateway` image builds run only when a PR touches `apps/**`,
  `packages/**`, `services/api/**`, `services/gateway/**`, `.dockerignore`, or
  that shared toolchain.

| Job | Runs | Reproduce locally |
| --- | --- | --- |
| Node (Ubuntu, macOS) | `pnpm typecheck`, `pnpm test`, `pnpm build`; Ubuntu installs FFmpeg so transcoder tests run; macOS only for desktop/host or toolchain changes on PRs | the same commands |
| Python | speech-http and TTS comparison `unittest` suites with FFmpeg | `pnpm test:python` |
| Compose config | `pnpm stack:config` for `.env.example`, with and without `SODALIS_LOCAL_IMAGES=true` | the same command |
| Image build | Builds `api` and `gateway` when app, package, Dockerfile or toolchain files change, and `parakeet-tdt` when its service files change | `docker build -f services/<image>/Dockerfile .` |
| Quality | actionlint; npm dependency audit blocks high/critical vulnerabilities | `pnpm audit:dependencies`; `docker run --rm -v "$PWD:/repo" -w /repo rhysd/actionlint:1.7.12` |

Both Linux test jobs share a cached static FFmpeg from the
[`ffmpeg-static` b6.1.1 release](https://github.com/eugeneware/ffmpeg-static/releases/tag/b6.1.1).
The [setup action](../.github/actions/setup-ffmpeg/action.yml) verifies a pinned
SHA-256 checksum for the compressed download and checks the executable's
checksum on every run, including cache hits. Its cache key includes the
platform and action contents; changing
the release requires updating the URL and both checksums together. No apt
repository refresh or package installation runs. Downloads have bounded
timeouts and retries, and each setup step has a three-minute limit. A failed
download or checksum check fails CI rather than silently skipping audio tests.
This test-only binary does not change the LGPL FFmpeg build in the API image.

Strict TypeScript checks, behaviour tests, actionlint, and the npm audit form
the free-tool quality baseline. Dependabot proposes weekly action, npm, and
base-image updates. CodeQL and Dependency Review are not configured; no paid
code-security licence or Dependency graph setting is required.

The audit queries the npm registry with package metadata (not source code or
provider data), includes runtime and development dependencies, and fails on
high/critical advisories or registry errors. It does not audit Python/container
dependencies or source-code vulnerabilities, or enforce licence policies.
Tool licensing is separate from Actions compute and storage billing; standard
hosted runners are free for public repositories, but private-repository usage
can be billable.

Without FFmpeg installed locally, the FFmpeg-dependent vitest and Python tests
skip; CI always runs them. The decision record is
[ADR 0006](adr/0006-ci-cd.md).

## Isolated Dutch audio.cpp experiment (macOS)

This optional push-to-talk experiment is separate from Sodalis and does not
change its speech configuration. On Apple Silicon it runs Cohere Transcribe 2
Nano and Dutch Phonon on Metal, with the [observed limitations and results](evaluations/sparklive-photoreal-avatar.md#dutch-audiocpp-experiment-on-apple-silicon).
It requires Node/pnpm and the following files under ignored `models/`:

```text
models/audio-cpp-experiment/
  prebuilt/audiocpp_cli
  prebuilt/audiocpp_server
  experiment-models/
    cohere/cohere-nano-q8.gguf
    phonon/config.json
    phonon/model.safetensors
    phonon/tokenizer.model
    phonon/embeddings/{Eva,Ingrid,Annemiek,Thijs,Rutger,Maarten}.safetensors
    flashhead/SoulX-FlashHead-Lite-Q8_0.gguf
    flashhead/mira.png
```

The tested binary is the official
[v0.9.8-mr3-acemusic macOS ARM64 Metal release](https://github.com/0xShug0/audio.cpp/releases/tag/v0.9.8-mr3-acemusic)
(`audio-v0.9.8-mr3-acemusic-bin-macos-arm64-metal.tar.gz`, SHA-256
`b0c976526a46b52b37547b6f21ea81f7af2b467ab7f3a560b7dbc792521c61e7`).
The tested [Cohere Nano Q8 GGUF](https://huggingface.co/audio-cpp/audio.cpp-gguf/blob/f05ebc0b19ecfb87f4e13c9727143e7f383d9da4/Cohere-Transcribe-2-GGUF/cohere-transcribe-2.0-nano-q8_0.gguf)
has SHA-256 `c2df7d2113cb12d230e04153ffc3610284f69d5eeb7b7f9735492ce5ef039fbe`.
Obtain `config.json`, `model.safetensors` and `tokenizer.model` from the gated
[Dutch Phonon checkpoint](https://huggingface.co/gradium/phonon-40m-nl/tree/327dae12de9b8e6669f9a78ef0df08f13dc55b1d)
using authorized access. The Gradium server's cached `model.q8.gguf` does not
load in this audio.cpp release. Copy the six selected voice latents from an
authorized [voice catalog](https://huggingface.co/gradium/phonon-voices) or
existing local cache, renaming each file to the corresponding name above.
Do not commit model weights, voice files or credentials; Phonon 40M is
CC BY-NC 4.0.

For avatar video, install FFmpeg with `ffmpeg` and `ffprobe`, and obtain
[FlashHead Lite Q8](https://huggingface.co/audio-cpp/SoulX-FlashHead-GGUF/blob/cc83157045008de647a4ba11ca5ed19e66caa575/SoulX-FlashHead-Lite-Q8_0.gguf)
(SHA-256 `29f186f666a4b1ee8af257a2163d521545d94c600c46d97998c57d6fefc95751`)
and the [Mira synthetic portrait](https://huggingface.co/Enntity/SparkLive-Starter-Mira/blob/b94d20e629113eb6207022d67b7503e77a826557/identity/home.png)
at the paths above. Mira is an Enntity CC BY 4.0 asset. FlashHead Lite uses an
LTX VAE limited to research use; do not assume the GGUF's code licence
overrides the model's component licences.

Start from the repository root:

```sh
pnpm exec tsx scripts/audio-cpp-dutch.ts
```

Open `http://127.0.0.1:43167/` and enter text, or record up to 30 seconds
after granting microphone access. Correct the transcription if needed;
choose a voice and generate speech as often as desired. **Generate avatar
video** renders the latest generated speech offline and can take several
times its duration.

The speech-only path holds recordings in memory. Avatar rendering writes
speech and intermediate frames to a private temporary directory, removed after
the request or on an orderly stop; an abnormal termination may leave it
behind. Click **Stop experiment** or press Ctrl-C in the terminal to stop
both processes. The page and API bind only to loopback; audio.cpp uses a Unix
socket in a private temporary directory. The UI restricts requests to its
own origin, but this is an unauthenticated local experiment, not a remote or
production service.

## Reproduce full-frame motion reconstruction

The reconstruction and region-decoder scripts, fixtures, and model files are
local research assets under ignored `models/video-avatar/reconstruction/`;
they are not product code and must not be committed. Start with the fixtures
and environment described in that directory's README. From the reconstruction
directory, fit the residual and direct-patch decoders against the frozen
training atlas:

```sh
py=../.venv/bin/python
OPENBLAS_NUM_THREADS=1 VECLIB_MAXIMUM_THREADS=1 OMP_NUM_THREADS=1 \
  "$py" renderer_regions.py fit --atlas renderer-atlas.npz --video train.mp4 \
  --motion renderer-train-motion.npz --tag residual-rerun
OPENBLAS_NUM_THREADS=1 VECLIB_MAXIMUM_THREADS=1 OMP_NUM_THREADS=1 \
  "$py" renderer_direct.py fit --atlas renderer-atlas.npz --video train.mp4 \
  --motion renderer-train-motion.npz --tag direct-rerun
```

Each fit writes its report, weights, and selection atlas to the same ignored
directory. Choose a new `--tag` for every rerun; the scripts refuse to
overwrite outputs. The direct decoder's `render` command accepts the
validation motion and audio to regenerate a local MP4 and timing report.
The local `renderer_widemask.py` follow-up harness compares opaque eye masks.
For example, run the 2 px dilation and 1 px feather variant from the
reconstruction directory:

```sh
OPENBLAS_NUM_THREADS=1 VECLIB_MAXIMUM_THREADS=1 OMP_NUM_THREADS=1 \
  "$py" renderer_widemask.py --model renderer-refined-atlas.npz \
  --motion renderer-test-motion.npz --audio ../compare/speech.wav \
  --output decoder-mask2-ingrid.mp4 --metrics decoder-mask2-ingrid-timings.json \
  --runs 3 --mask-dilation-px 2 --mask-feather-sigma-px 1
```

Use distinct output names for every run. The same command with
`--motion renderer-validation-motion.npz --audio validation.wav` checks Eva;
use `--mask-dilation-px 5 --mask-feather-sigma-px 2` for the wider variant.
Regenerate MediaPipe annotations and compare each result with
`compare-stability.py` before interpreting temporal or articulation metrics.
The measured comparison and current no-go decision are in the
[Mac video lip sync evaluation](evaluations/mac-video-avatar.md).

### Reproduce detail and native-resolution screens

These are local research probes only. From the reconstruction directory,
generate the detail-transfer candidates and the combined causal temperature
candidate. Use fresh output names for reruns; the generated media and metrics
remain in ignored `models/` storage:

```sh
py=../.venv/bin/python
"$py" renderer_detail_mix.py --stable renderer-stable-causal.mp4 \
  --previous renderer-refined.mp4 --audio ../compare/speech.wav \
  --out-prefix detail-mix-ingrid
"$py" - <<'PY'
import argparse
import cv2
import renderer_stable
from pathlib import Path

renderer_stable.TEMPERATURE.update(mouth=8.0, eye_left=2.0, eye_right=2.0)
cv2.setNumThreads(2)
renderer_stable.render(argparse.Namespace(
    style="causal", model=Path("renderer-refined-atlas.npz"),
    motion=Path("renderer-test-motion.npz"), audio=Path("../compare/speech.wav"),
    output=Path("renderer-temp-combined-ingrid.mp4"),
    metrics=Path("renderer-temp-combined-ingrid.json"), raw=None, runs=1,
))
PY
"$py" compare-stability.py --teacher ../compare/flashhead.mp4 \
  --geometry renderer-test-motion.npz --candidate renderer-temp-combined-ingrid.mp4 \
  --old renderer-stable-causal.mp4 --wav ../compare/speech.wav \
  --metrics renderer-temp-combined-ingrid-review.json \
  --out-prefix comparison-temp-combined-ingrid
```

For Eva, use `renderer-validation-motion.npz`, `validation.wav`,
`renderer-validation-causal.mp4`, and `renderer-temp-combined-eva.mp4` in the
temperature-render and comparison commands. To screen a native 1024 × 1024
FlashHead output without editing its pinned config, first make an isolated
0.8-second fixture from the existing local PCM:

```sh
mkdir -p models/video-avatar/reconstruction/native-1024-probe
ffmpeg -v error -y -i models/video-avatar/reconstruction/train.wav -t 0.8 \
  -ar 16000 -ac 1 -c:a pcm_s16le \
  models/video-avatar/reconstruction/native-1024-probe/train.wav
```

Then run the pinned MPS port from its own directory. The in-memory override
does not persist to source or configuration files:

```sh
cd models/audio-cpp-experiment/flashhead-mps
.venv/bin/python - <<'PY'
import runpy
import sys
from pathlib import Path
import flash_head.inference as inference

root = Path.cwd().parents[2]
fixture = root / "models/video-avatar/reconstruction/native-1024-probe"
inference.infer_params.update(height=1024, width=1024)
sys.argv = [
    "train-run.py", "--fixture", str(fixture), "--weights",
    str(Path.cwd() / "weights"), "--portrait",
    str(root / "models/video-avatar/compare/neutral512.png"),
]
runpy.run_path(str(root / "models/video-avatar/reconstruction/train-run.py"),
               run_name="__main__")
PY
```

The probe writes only under the isolated fixture. Downsample its output to
512 before comparing it with the original 512 run; a changed latent shape
changes the noise tensor, so this short screen is not a frame-matched quality
benchmark. See the [evaluation's resolution and detail results](evaluations/mac-video-avatar.md#eye-mask-and-preparation-resolution-follow-up).

### Reproduce the base-aware eye mask

The local `renderer_stable.py` causal and spatial styles now include the
base-aware eye mask, so earlier stabilized metrics were measured without it.
From the reconstruction directory, render and compare Ingrid; add
`renderer_stable.TEMPERATURE.update(eye_left=1.0, eye_right=1.0)` before
`render` in the Python form above for the sharper-eye variant:

```sh
py=../.venv/bin/python
"$py" renderer_stable.py --style causal --model renderer-refined-atlas.npz \
  --motion renderer-test-motion.npz --audio ../compare/speech.wav \
  --output renderer-stable-baseaware-ingrid.mp4 \
  --metrics renderer-stable-baseaware-ingrid.json --runs 3
"$py" compare-stability.py --teacher ../compare/flashhead.mp4 \
  --geometry renderer-test-motion.npz \
  --candidate renderer-stable-baseaware-ingrid.mp4 \
  --old renderer-stable-causal.mp4 --wav ../compare/speech.wav \
  --metrics renderer-stable-baseaware-ingrid-review.json \
  --out-prefix comparison-baseaware-ingrid
```

For Eva, use `validation.mp4`, `renderer-validation-motion.npz`,
`validation.wav` and `renderer-validation-causal.mp4`. The comparison
script's column labels still read "Previous" and "Stabilized"; here they mean
the old stabilized render and the base-aware candidate. Results are in the
[evaluation](evaluations/mac-video-avatar.md#base-aware-eye-mask).

The same renderer now also applies the rigid iris shift and the face-box
detail restore by default (`StablePart.gaze` and `StableRenderer.detail`),
so the command above reproduces the
[gaze and detail follow-up](evaluations/mac-video-avatar.md#gaze-eyebrow-and-skin-detail-follow-up)
when written to `renderer-gaze-detail-ingrid.mp4`. Pass several files as
`--candidate` to `compare-stability.py` to tabulate them together.

To reproduce the
[steady-lid eye atlas](evaluations/mac-video-avatar.md#steady-lid-eye-atlas),
rebuild the eye exemplars from steady-lid training frames, plus 48
[blink donors](evaluations/mac-video-avatar.md#blink-donors-in-the-eye-atlas),
cropped to [boxes that hold the brows](evaluations/mac-video-avatar.md#brow-box-in-the-eye-atlas):

```sh
"$py" clean_eye_atlas.py --model renderer-refined-atlas.npz \
  --video train.mp4 --motion renderer-train-motion.npz \
  --blink-donors 48 --brow-boxes --out renderer-steady-atlas.npz
```

Without `--brow-boxes` the command reproduces the earlier 88×88 eye
boxes, and without `--blink-donors` the steady-only atlas.

Then pass `--model renderer-steady-atlas.npz` to the render command above.
The renderer's `EYE_DONORS` cap of 16 is on by default.

## Troubleshooting

- **Compose not found or cannot connect:** Check `docker compose version`,
  or `docker-compose version` and the Podman machine/socket. On Podman, run
  `podman machine start` on macOS/Windows or enable the Podman socket on
  Linux. `DOCKER_HOST` can explicitly select your Podman socket.
- **Port 4176 is busy:** Stop the other stack using that port, or change
  `SODALIS_PORT` in `.env`. The gateway never binds to a LAN interface by
  default.
- **Model path error:** Download the named file and matching Piper JSON to
  the exact paths above, or set an external engine URL. On first use the CPU
  images can take several minutes to build or pull.
- **Cannot pull `ghcr.io/tno/...`:** The image may not be published yet or
  may be private. Run `docker login ghcr.io`, or set `SODALIS_LOCAL_IMAGES=true`
  to build it locally.
- **Gateway returns 502:** Inspect `pnpm exec tsx scripts/dev-stack.ts ps`
  and Compose logs for `speech`, `ai`, or the selected engine. Confirm the
  external URL is reachable from the container and speaks the expected
  protocol. A host `127.0.0.1` URL points at the container itself. Assistant
  configuration retries brief startup 502s; if the error persists after startup,
  inspect the AI service and reload the desktop.
- **Home route unavailable:** Complete Core onboarding, set the dedicated
  user's token, disable admin mode, and restart. If using `external-api`,
  verify that service implements Sodalis's semantic Home API rather than
  Core's raw REST API.
- **Core onboarding disconnects or returns 400:** Older stack versions
  included YAML `http:` proxy settings. Core 2026.8+ migrates those to a
  pending UI setting and can revert after five minutes, rejecting requests
  forwarded by the old gateway. Pull the current stack and run
  `pnpm stack:up` again; it keeps the named Core data volume. Return to
  `http://127.0.0.1:4176/` instead of reloading `/onboarding.html`.
  If it still returns 400, inspect the Home Assistant container log for
  `not set-up for reverse proxies`; do not delete the volume or disable
  proxy checks globally.
- **Podman image/platform failure:** The Whisper profile builds locally
  instead of pulling an ARM64-incompatible prebuilt image. Confirm enough
  disk/RAM for model builds; optional GPU acceleration is not required.
