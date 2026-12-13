# Sodalis services

Speech and AI run as separate Hono processes. The speech service owns
`/api/speech/*` (STT session lifecycle and streamed TTS); the AI service owns
`/api/assistant/turns` (streamed generation and future memory). Neither service
calls the other. The browser uses the same-origin Vite proxy during development;
it never receives provider URLs or credentials. Each service has `/healthz`
(process liveness) and `/readyz` (configured API readiness); these do not probe
the availability of external models. Speech listens on port 3001 and AI on
3002 by default; use `HOST` and `PORT` to override either process. Start them
in separate terminals with `pnpm dev:speech` and `pnpm dev:ai`.
For the containerized gateway and independently selected engines, see
[`docs/development-stack.md`](../../docs/development-stack.md).

## Speech

The speech API is implemented with Hono. Its STT route accepts bounded audio
segments and delegates recognition to the Whisper.cpp HTTP server, keeping the
recognition engine replaceable.

Start Whisper.cpp with a multilingual model and audio conversion enabled, for
example:

```sh
whisper-server -m /path/to/ggml-base.bin --host 127.0.0.1 --port 8081 --convert
```

Then start the Sodalis server:

```sh
STT_PROVIDER=whisper-cpp WHISPER_CPP_URL=http://127.0.0.1:8081 \
TTS_PROVIDER=piper PIPER_MODEL_PATH=/path/to/nl_NL-ronnie-medium.onnx \
pnpm dev:speech
```

The desktop Vite development server proxies `/api/speech` to port 3001 and
`/api/assistant` to port 3002.

Whisper.cpp is used because its self-hosted multilingual models provide a
privacy-preserving server-side path and support Dutch without binding Sodalis
to a hosted speech API. Its HTTP interface returns only a final transcript;
the speech API derives replaceable interim transcripts by re-transcribing the
growing audio snapshot, and does not synthesize confidence values. A successful
snapshot `/partial` response includes `X-Sodalis-Audio-Bytes`, the number of
encoded session bytes in that particular snapshot. Streaming
engines (Azure STT) instead receive each audio chunk as it arrives: the speech
API converts WebM/Opus to 16 kHz PCM with FFmpeg, `/partial` returns the
recognizer's latest hypothesis without new recognition, and session creation
returns `partialIntervalMs`, `provider`, and `cloud` so the browser polls more
often and can disclose cloud processing.

`WhisperCppHttpEngine` sends whisper.cpp's `no_speech_thold` form field
(default `0.6`, overridable via `noSpeechThreshold`) on every request so the
engine suppresses low-confidence output on silence or background noise. This
guards against a known whisper.cpp failure mode where near-silent audio is
transcribed as unrelated hallucinated text (e.g. stock phrases from its
training data). It works together with the microphone VAD's energy threshold
and end-of-speech hangover (see `packages/speech/src/voiceActivity.ts`) and the
minimum speech-segment duration gate (see `SpeechInputControllerOptions.minSegmentDurationMs`
in `packages/speech/src/SpeechInputController.ts`), which keep short noise
blips from ever reaching Whisper.

The local-only `POST /api/speech/stt/align` endpoint accepts multipart fields
`sourceText`, `language`, and `audio`. With whisper.cpp selected it requests
`verbose_json` word timestamps and aligns them to source words by normalized
content, interpolating missing source words between adjacent timestamps.
It uses local FFmpeg `silencedetect` to remove leading-silence offset and trims
unsupported transcript words at the tail. Timestamps are seconds from the
start of speech. All-silence audio returns `422`; FFmpeg failures return an
explicit error. Providers without word-level timing support return `503` from
this endpoint; the existing text-only STT session API is unchanged.

The requested Whistle comparison used two synthetic Dutch utterances. Whistle
misheard “Anne” as “alle” once and changed “afspraak” to “afspraken” once.
Whisper.cpp with `ggml-base.bin` also misheard “Anne” (“aan de”) and differed
in tokenization on the second clip. This sample is too small to establish a
general accuracy ranking. On the M4 Max test machine, warm Whistle inference
was fast, but the first call included a 5-second model setup/download; Whisper
processed both clips in 0.67 seconds. Whistle's Python package enabled
anonymous function/version/OS telemetry by default; the evaluation disabled
it. These measurements are specific to synthetic samples and that machine.

## Text-to-speech

The optional Piper CLI uses the male Netherlands-Dutch
`nl_NL-ronnie-medium` voice. It was chosen in the
[Dutch TTS evaluation](../../docs/evaluations/tts-providers.md) and replaces
the earlier `nl_BE-nathalie-medium`. Install Piper separately, then download
both the `.onnx` model and its matching `.onnx.json` configuration from the
[official Piper voice catalog](https://huggingface.co/rhasspy/piper-voices/tree/main/nl/nl_NL/ronnie/medium).
The model is not bundled with Sodalis.

Configure the server with the model path and, if `piper` is not on `PATH`, its
executable path:

```sh
STT_PROVIDER=whisper-cpp WHISPER_CPP_URL=http://127.0.0.1:8081 \
TTS_PROVIDER=piper PIPER_MODEL_PATH=/path/to/nl_NL-ronnie-medium.onnx \
PIPER_EXECUTABLE=piper \
pnpm dev:speech
```

The endpoint streams mono, signed 16-bit little-endian PCM at 22,050 Hz. The
desktop's “Read aloud” control plays the response and drives approximate,
amplitude-based mouth movement; Piper's CLI does not provide phoneme or viseme
timing. The Sodalis TTS route removes Markdown formatting from replies before
passing their readable text to the selected engine. `STT_PROVIDER` defaults to
`parakeet-tdt` (requires `PARAKEET_TDT_URL`);
other choices are `whisper-cpp` (`WHISPER_CPP_URL`), `whistle`
(`WHISTLE_URL`), `omlx` (`OMLX_STT_URL`, `OMLX_STT_MODEL`), and opt-in cloud `azure` (`AZURE_STT_ENDPOINT`,
`AZURE_STT_KEY`; Azure Speech real-time recognition, never selected
implicitly; requires `ffmpeg` on `PATH` when run natively).
oMLX receives audio at its OpenAI-compatible transcription endpoint; see the
[host-native oMLX setup](../../docs/development-stack.md#use-host-native-omlx-for-stt)
and keep that endpoint private.
`TTS_PROVIDER` defaults to `phonon`, which uses `PHONON_TTS_URL` (default
`http://127.0.0.1:8880`) and `PHONON_TTS_VOICE` (`Eva` by default, or
`Thijs`). Its local runtime and gated non-commercial Dutch model are set up
by the [Compose launcher](../../docs/development-stack.md#use-phonon-tts).
For `piper`, set `PIPER_MODEL_PATH` and the matching `.onnx.json`.
The speech service fails startup for missing settings
or unknown provider IDs rather than falling back. Either role can instead
select `mock`, a deterministic fixture with no engine dependencies.
TTS text is split sentence-first into chunks before synthesis, with long
sentences split at clauses and whitespace. `TTS_CHUNK_MAX_CHARACTERS` defaults
to 320 and is clamped to 80–1,000; `TTS_CHUNK_PAUSE_MS` defaults to 120 ms of
inserted silence and is clamped to 0–1,000 ms.
`TTS_PROVIDER=piper-http` uses an explicitly configured `PIPER_HTTP_URL`;
that Piper HTTP service must return standard 22,050 Hz mono PCM16 WAV for a
JSON `{"text": "..."}` request to `/synthesize`. STT's Whisper.cpp URL can likewise point to
a remote/native host instance; keep such endpoints private and trusted.
Piper HTTP's format is specific to that adapter, not a generic engine
protocol. `TTS_PROVIDER=azure` streams from Azure AI Speech instead. It
requires `AZURE_TTS_URL`, `AZURE_TTS_KEY`, and `AZURE_TTS_VOICE`.

`TTS_PROVIDER=pocket-http` selects Pocket TTS only when
`POCKET_TTS_URL`, `POCKET_TTS_API_KEY`, and `POCKET_TTS_VOICE` are explicitly
set. The server normalizes Dutch text before sending it to Pocket, and
streams 24 kHz mono PCM16 to the existing browser speech route. It never
falls back to a cloud provider. Pocket's native runtime and Q8 GGUF model
must be installed separately on the Mac host; neither weights nor reference
audio are part of this repository. See
[`docs/development-stack.md`](../../docs/development-stack.md#use-pocket-tts-on-the-mac-host)
for host setup, endpoint security, and voice attribution.

- `AZURE_TTS_URL` is a Speech or Foundry resource endpoint, or a regional
  `/cognitiveservices/v1` endpoint.
- `AZURE_TTS_VOICE` is any Azure voice name, such as
  `nl-NL-Sander:MAI-Voice-2.1-Flash`.

Azure is only ever an explicit choice, never a fallback. See the
[configuration guide](../../docs/development-stack.md#use-azure-ai-speech-opt-in).

STT and TTS can be mixed freely, retain the existing browser
session/stream contract, and require no GPU; model CPU performance varies.

The Piper engine (`piper-tts`, piper1-gpl) is GPL-3.0-or-later; whether that
is acceptable for a distributed build is an open legal review item. The
Ronnie voice card lists its training dataset under CC0. Check the upstream
voice repository's terms for the separate model files before redistributing
them.

## Conversation assistant

Sodalis has two execution paths: **turn mode** (`COMPANION_HARNESS=off`, also
used when unset) retains desktop actions and optional consent-based memory;
**workflow mode** (`COMPANION_HARNESS=pi`) uses an embedded Pi investigation
loop with read-only home tools, registered semantic desktop actions and
optional consent-governed memory.
Both use the same selected model provider and desktop speech facilities.
The standard `.env.example` enables workflow mode with the simulated home, which
needs `HOME_SIMULATOR_ROOT` (see [Home Simulator replay tools](#home-simulator-replay-tools));
the prefilled `HOME_GRAPH_*` settings apply only with `HOME_PROVIDER=external-api`,
where `HOME_GRAPH_PASSWORD` is required.
The [mode comparison and switching guide](../../docs/architecture/companion-harness.md#turn-mode-versus-workflow-mode)
documents context, answer delivery, steering, barge-in, cancellation, and
current limitations side by side. The turn-mode behavior follows here;
[workflow routes and setup](#companion-workflow-pi-harness) follow below.

The AI service requires `LLM_PROVIDER=mock` for deterministic local development,
`LLM_PROVIDER=openai-compatible` for an OpenAI Chat Completions-compatible
streaming provider, or `LLM_PROVIDER=azure` for Azure OpenAI. For
`openai-compatible`, set `LLM_BASE_URL` to the service's API base (for example,
`http://127.0.0.1:1234/v1`) and `LLM_MODEL` to an enabled model. Set
`LLM_API_KEY` only when that service requires it; the key remains on the server.
Local, remote, and cloud endpoints can use this adapter when they implement
its protocol; unsupported vendors need their own explicit adapter.

`LLM_PROVIDER=azure` uses the same streaming adapter against the Azure OpenAI
v1 API (provider ID `azure-openai-v1`). It requires:

- `AZURE_LLM_URL`: the HTTPS resource endpoint
  `https://<resource>.openai.azure.com/openai/v1` (`.services.ai.azure.com`
  and `.cognitiveservices.azure.com` resource hosts are also accepted; a bare
  host is completed to `/openai/v1`). Deployment URLs and Foundry project
  endpoints (`/api/projects/...`) are rejected.
- `AZURE_LLM_KEY`: the resource key, sent server-side as the `api-key` header.
- `AZURE_LLM_DEPLOYMENT`: the deployment name, sent as `model` (for example
  `gpt-5`).
- `AZURE_LLM_REASONING_EFFORT` (optional): `minimal` (default), `low`,
  `medium`, or `high`; `off` omits the field for non-reasoning deployments
  such as `gpt-4.1-mini`.

No temperature or token limit is sent, and 429/5xx responses are surfaced as
errors without retries. Azure content-filter blocks fail the turn with an
`LlmContentFilterError`. A generation request may pass an `onUsage` callback
(used by the evaluation scripts); only then is `stream_options.include_usage`
requested and token usage, including reasoning tokens, reported. Only the selected provider's settings are read, so
local `LLM_*` and `AZURE_LLM_*` values may coexist; `mock` ignores both.
Missing or unknown provider IDs and incomplete configuration fail startup
rather than silently switching to another endpoint. Generation remains behind the AI
service's provider interface; long-term memory (below) adds context there
without a browser API change.

Conversation turns include a short in-memory history (at most 12 messages) and,
when available, the current built-in Aster app's semantic identity (app ID,
name, and category). Document contents are not included. No history is
persisted. The server requests streamed JSON with a semantic utterance
(`text`, `affect`, optional `gesture`, and `interruptible`). The desktop
validates and clamps affect before using the existing avatar controller; only
the validated `text` is captioned, spoken, and retained in conversation
history. Configure a local or otherwise trusted endpoint appropriate for the
data Sodalis may send.

The desktop also sends its registered semantic action descriptions to the LLM
for discovery. Action execution remains in the desktop's trusted action
registry; external-effect and destructive risks always require a separate
confirmation, regardless of the LLM response. Confirmation is bound to the
pending action and arguments, and conversational confirmation requires the
action-specific phrase shown in the companion card. The initial Mail actions
operate on deterministic in-memory fixtures only; mock sending never delivers
real email.

## Companion workflow (Pi harness)

Main sessions may request a separate user-directed side session through
`start_side_session`. SSE `session`/`side_result` events are nonterminal; the
desktop waits for side-result speech to end, then posts
`/api/assistant/workflows/:workflowId/resume` with `{sessionId}`. A wrong or
stale side ID returns 409. Stop during a side task posts
`/api/assistant/workflows/:workflowId/side/cancel`; abort must settle before
the main session can resume. These routes do not execute or confirm Home
actions themselves. The configured avatar has one executing workflow;
original model/tool/steering/timeout budgets apply across all handoffs.

The desktop supplies its current semantic app identity and available action
descriptors at workflow start. Pi may request a registered action, but the
desktop independently checks its current availability and arguments and
owns exact-action confirmation by GUI or the displayed voice phrase. The
model cannot confirm; only the desktop's action result returns to Pi.
Pending requests belong to the main or side session that requested them.
Stop, disconnect, newer input or timeout invalidates pending confirmation.
An action already executing may still take effect; uncertain outcomes are
reported and never automatically retried. Proactive notification sessions
have no action capability. This adds no Home Simulator controls or new
action definitions; real Home actions remain subject to their own policy.

### Reactive household notifications (0120)

The native AI server can opt into deterministic local rules. Set
`COMPANION_RULES_FILE=/absolute/path/to/household-rules.json` and
`COMPANION_RULES_DB=/absolute/path/to/private/rules.sqlite`, alongside
`COMPANION_HARNESS=pi` and `HOME_SIMULATOR_BRIDGE_URL`. The normal desktop
workflow discovers this through `/api/assistant/notifications/poll`.
No new notification model run starts while the avatar is disconnected or
reports busy. An already-running read-only run may finish, but its output
remains blocked and must pass fresh eligibility/availability checks. There is no
new microphone activation, appliance control or confirmation authority.
Existing provider selections apply: enabling rules permits eligible reminders
to invoke that configured model and speech provider. Use local/mock providers
for development; do not run a cloud selection without the required consent.
For Compose, set only `COMPANION_RULES_FILE` to an absolute path on the host.
The stack launcher mounts it read-only and stores rule state in a separate
persistent Compose volume; leave `COMPANION_RULES_DB` unset. The file requires
`COMPANION_HARNESS=pi` and `HOME_PROVIDER=simulator`. Rules remain opt-in.

Copy [`examples/household-rules.json`](examples/household-rules.json) outside
the public repository. All example rules are disabled, and every sensor and
resident ID is deliberately synthetic. Replace IDs, property/value mappings,
weather fields and calendar field names with supported source facts before
enabling a rule. No IDs or household policy are guessed. Invalid JSON, duplicate
IDs, overlapping predicates, unknown facts or mismatched timezones fail startup.
`HOUSEHOLD_TIME_ZONE` defaults to `Europe/Amsterdam` and must match the JSON.
Change `generation` when replacing a replay/scenario without rewinding time;
the current bridge exposes no scenario identity to detect that automatically.

For a **synthetic recording only**, the development stack can instead read a
local fridge fixture. This is not Home Simulator telemetry and is unavailable
in production. Create a private directory with `state.json` containing
`{"fridgeOpen":false,"kitchenOccupied":false}`, then set these absolute paths
in the stack's `.env` (with Pi and the simulator selected):

```dotenv
COMPANION_RULES_FILE=/absolute/path/to/sodalis/apps/server/examples/recording-fridge-rules.json
COMPANION_RECORDING_STATE_DIR=/absolute/path/to/private-recording-state
```

Start the stack with local or mock model and speech providers. Set
`fridgeOpen` to `true` to start the one-minute timer; the warning is deferred
while `kitchenOccupied` is `true` and cancelled when the fridge closes. Change
the JSON with an atomic file replacement, keeping both values boolean. The
directory, not the file, is mounted read-only into the AI container, so
replacement is visible. The example disables quiet hours for rehearsal and
rule state persists in the Compose volume. The fixture uses the host's current
clock; the separate Home Simulator context can still contain historical replay
time and must not be interpreted as current. This setup does not prove avatar
delivery or model grounding.

For example, after creating the configured state directory, stage an opening
and then a closing with atomic replacements:

```sh
printf '%s\n' '{"fridgeOpen":true,"kitchenOccupied":false}' > /absolute/path/to/private-recording-state/state.json.next
mv /absolute/path/to/private-recording-state/state.json.next /absolute/path/to/private-recording-state/state.json
# Wait for the warning, then close the synthetic door.
printf '%s\n' '{"fridgeOpen":false,"kitchenOccupied":false}' > /absolute/path/to/private-recording-state/state.json.next
mv /absolute/path/to/private-recording-state/state.json.next /absolute/path/to/private-recording-state/state.json
```

For the temperature recording, the `avatar-support` replay starts before its
first measurement. After the stack is ready, run `pnpm home-simulator:advance`
three times against its own handoff. In the tested dataset this reached the
09:30 UTC interaction; edited scenarios or dates can produce different data.
Ask “Wat is in de simulatie de temperatuur in de badkamer? Noem de gesimuleerde
datum en tijd van de meting.” The observed sample was 20.04 °C on
15 February 2025 at 10:30 +01:00; it is not today's weather or a live reading.
The model may omit or misstate the date, so verify its response before recording.
Advancing changes the replay session for every client using that handoff.

| Setting/rule | Example and exact meaning |
| --- | --- |
| `pollMs` | 5000; wall-time source reconciliation cadence, **not** a rule deadline. All rule arithmetic uses the supplied household/replay clock. |
| `freshnessMs`, `recheckMs` | 120000 and 30000; observations older than the former or from the future are unknown; occupied, stale, weather-exempt and quiet-hour triggers postpone by the latter. |
| `quietHours` | `{"start":"22:00","end":"07:00"}`, or `null`; evaluated in household local time, including DST. |
| Fact mapping | Exact sensor URI/property or weather row field; explicit `trueWhen` and `falseWhen` equals/range predicates. Unmatched/conflicting values are unknown, not false. Observation timestamps are required. |
| Fridge | 60000 ms from the first observed opening, with fresh room-wide occupancy proving nobody is in the kitchen. A single resident's absence is not room-wide emptiness. |
| Outside door | 300000 ms, except nice weather before local 22:00. The exception is reevaluated; it never permanently dismisses an opening. |
| Walk | Local 16:00 for the configured resident. Requires a fresh explicit no-outing fact whose `coverage_date` equals today's household date and a fresh dry-weather fact. Missing events alone never establish no outing. |
| Calendar | Case-insensitive configured title match; due at start minus configured 20-minute travel and 10-minute preparation. Explicit-offset starts and stable **occurrence** IDs are required. Optional `residentField` restricts the match; otherwise the local rule declares its intended resident. |

Rules read the entire agenda horizon supplied by the source so a departure
may fall before midnight for an event starting tomorrow; ordinary 0119
startup context still contains today's calendar.

These are example values, not universal policy. There is no rule editor,
executable rule language, automatic rule creation, route planning, inferred
weather forecast, room audio routing or speaker recognition. The entire
available 0119 household snapshot accompanies a new reminder session; memory
consent/health filters are unchanged. Synthetic trigger prompts are not
learned as resident statements. Notification answers enter assistant memory
only after the owning avatar acknowledges successful speech, with a unique
receipt identity; undelivered drafts and interrupted speech are not recorded.

Only the existing read-only simulator tools and permitted memory recall are
available to notification sessions; email, desktop actions and side spawning
are excluded by the host. A resident request takes priority: the coordinator
waits for the proactive run's tool to stop before starting foreground work.
Avatar polls report speech, listening/transcription, workflow and confirmation
busy state. A single 15-second wall-time lease handles channel liveness; it is
not a simulated rule timer. Client checks busy state again after handoff.
Speech does not open a listening window.

Conditions are checked before model creation and again before releasing its
answer. A generated answer waits for an idle owning avatar and a final fresh
check before the database records a handoff claim. The claim is committed
**before** returning text; the desktop later acknowledges completion or
interruption. There is at most one automatic handoff attempt per occurrence,
with no repeat policy in this version. Lost receipts and crashes after claim
are uncertain and are not replayed. This does **not** guarantee exactly-once
audibility or atomicity between a physical state change and audio playback.

SQLite stores configuration, source watermarks/generations, deadlines,
occurrence state, bounded deferral history and delivery attempts, not Pi
transcripts or full resident profiles. A unique durable claim also prevents
a replacement host from handing off an already claimed occurrence.
Run one authoritative AI server per household; this is not a distributed
voice-arbitration service. The database is owner-readable/writable;
keep its directory private and outside version control. Restart reconstructs
pending timers, then requires current evidence. It never restores an LLM run.
Structured `Household rule(s)` diagnostics identify missing/stale sources,
deferrals, closure, generation reset and delivery uncertainty. Closing a door
invalidates pending/queued output at the next observation; reopening starts a
new observed delay.

This adapter polls the supported immutable replay interfaces. It cannot
observe changes between polls or prove an exact physical opening time;
timestamps in trigger evidence say **first observed open**, not exact
transition. Reconnects recheck current conditions; duplicate/out-of-order
snapshots and retired generations cannot resurrect cancelled work. Complete
daily outing coverage, room-wide presence, stable calendar occurrence IDs,
source revisions/reset identities and push events may be missing upstream;
the system diagnoses/defer those cases rather than fabricating them. See the
[architecture notes](../../docs/architecture/companion-harness.md#reactive-household-rules-0120).
This is convenience support, not an emergency or safety-critical alarm.

With the Home Simulator configured, startup context includes full available
synthetic resident/entity properties, room/sensor IDs, current observed
readings, the replay clock, today's agenda and weather. Missing/partial sources
are explicit; required-context budget overflow fails instead of truncating
profiles. Tools refresh the replay clock before reads, so queries made later
do not reuse old-clock results. See the
[context contract and limits](../../docs/architecture/companion-harness.md#household-startup-context-0119).

An opt-in second path embeds the [Pi](https://pi.dev/) agent SDK
(`@earendil-works/pi-coding-agent`, pinned to 1.5.0) as a companion that
investigates the home knowledge graph through successive tool calls; see the
[companion architecture](../../docs/architecture/companion-harness.md) and
[ADR 0007](../../docs/adr/0007-companion-harness.md). The turn path above is
unchanged. Set `COMPANION_HARNESS=pi` to register these routes on the AI
service:

| Route | Body | Response |
| --- | --- | --- |
| `POST /api/assistant/workflows` | `sessionId`, `workflowId`, `inputId`, `messages`, optional `appContext`, `availableActions` | SSE: `started`, optional `session`, `side_result`, `action` and `action_cancelled` events, then exactly one terminal `answer`, `failed` or `cancelled` |
| `POST /api/assistant/workflows/:id/actions/result` | `sessionId`, `requestId`, `result {status, message}` | `202 {status: accepted}` for the outstanding owner/request, otherwise `409 {status: conflict}` |
| `POST /api/assistant/workflows/:id/steer` | `inputId`, `text` | `202 {status: accepted\|duplicate}` or `409 {status: not_running\|conflict}` |
| `POST /api/assistant/workflows/:id/cancel` | `{}` | `200 {status: cancelled}` or `409 {status: not_running}` |

One workflow runs per conversation (`409` otherwise). New resident input while
it runs is Pi steering, delivered after the current model turn and its tool
calls; an answer is published only after Pi settles and covers the latest
accepted input. Closing the stream aborts the work. The desktop uses this path
according to `GET /api/assistant/config`, which returns only
`{mode: "workflow"}` or `{mode: "turn"}` with caching disabled. The same desktop
image supports both without a build flag. Discovery failure is displayed and disables assistant input rather than
silently switching modes. Reload the desktop after changing the server mode.
Both paths use the configured optional memory service with its existing consent, health, retention and deletion
controls. Pi refreshes memory before model requests and provides the bounded
`recall_memory` tool; it does not archive complete Pi transcripts.

### Development-only audit

The local developer audit is off by default. Set `COMPANION_AUDIT=true` with
`COMPANION_HARNESS=pi` and `NODE_ENV=development` to enable it; startup rejects
an enabled audit when `NODE_ENV=production`. The stack launcher defaults to
development, while direct Compose invocation defaults to production. The AI
container writes a human-readable chronological transcript and structured
JSONL under `/app/logs`; Compose bind-mounts the repository-root `./logs/`
directory there, so the files survive container shutdown. The directory is
git-ignored.

The stack launcher creates `logs/` as the invoking host user before starting
containers (mode `0700`). New audit files remain private (`0600`); a root AI
container assigns them to the bind directory's owner and group so that the
developer can open them in VS Code without sudo. Direct Compose users must
create the directory themselves first: `mkdir -p -m 700 ./logs`.

If an earlier deployment already created root-owned logs, stop the stack and
repair only this checkout's audit directory from the repository root:

```sh
sudo chown -R "$(id -u):$(id -g)" ./logs
chmod 700 ./logs
```

This one-time repair is manual; the launcher reports inaccessible directories
rather than elevating privileges or making sensitive logs world-readable.

Both files are written from the same internal Pi event stream. They include
text messages, model and tool lifecycle, tool selection/dispatch/results,
arguments, validation decisions, timestamps, durations, correlation IDs, and
terminal outcomes. For each request, the public Pi `context_with_system`
boundary records the effective prompt and ordered model-visible messages,
active tool definitions, model identity and reasoning settings;
`before_provider_request` records the SDK-converted payload, not exact
provider-wire bytes. Requests and tool calls correlate with workflow, turn,
request and call IDs. Selection is distinct from host execution and validation.
This shows available context and host decisions, not why a tool was selected.

Pi 1.5.0 exposes no supported reasoning summary distinct from opaque/private
reasoning, so the audit records an explicit unavailable status and reason.
Thinking, reasoning and signature blocks are excluded. Only non-negative safe
integer input, output, cache-read, cache-write and total counts in known
assistant-message usage telemetry bypass token-key redaction. Credential keys,
nested secrets, inline credentials, credential-shaped usage strings, and other
token-like keys remain redacted. Usage is provider-reported only when Pi
reports a non-zero count; missing or zero-only counts are unavailable, not
zero workflow totals. Previously redacted historical counts cannot be
recovered. Spoken input is captured only as text; audio bytes, recordings and
artifacts are not captured.

Create a standalone offline report without starting the stack or making a
model/network request:

```sh
pnpm audit:report logs/<audit-file>.jsonl [logs/<report-file>.html]
```

The default output name matches the input. Input and output must be direct
children of the git-ignored `logs/` directory; symlinks and paths elsewhere
are rejected. Reports are sanitized again on read, use private `0600`
permissions, escape all log values, and contain no scripts or external assets.
They group interleaved workflows and show chronological events with expandable
requests and tool calls. Older logs are labeled as lacking request context and
reliable usage. A truncated final JSONL line gets a visible partial-log warning;
other malformed lines fail with their line number. Developers manually delete
logs and generated reports; there is no automatic expiry, quota manager,
warning UI, or compliance-grade guarantee. Audit records are separate from
resident HTTP/SSE responses and workflow memory, and are never uploaded or
added to durable assistant memory. Ordinary write failures use the server's
standard error logger; there is no resident-facing error behavior.

The model uses the existing `LLM_PROVIDER` settings; `mock` answers with a
fixed sentence without calling a model service. The explicit prompt, three
read-only tools, resource restrictions, provider mapping, and host limits are
described in the [architecture](../../docs/architecture/companion-harness.md).
Tools run inside the AI service process, not an operating-system sandbox.

Without the Home Simulator (see [below](#home-simulator-replay-tools)), the graph tools run fixed, parameterized read queries against the Neo4j
import from the separate `home_simulator` project (`--neo4j-readable`), within
`HOME_GRAPH_SCOPE`. They never return health, profile or interest records,
or service connection details. `read_external_data` resolves a discovered
reference on the server and reads only the `home_simulator` SQLite `readings`
series at `HOME_DATA_SQLITE_FILE`, for references whose endpoint is
`HOME_DATA_SQLITE_ENDPOINT`; other adapters (time-series HTTP, Microsoft Graph
calendar, weather, agenda) report `unavailable`. Results distinguish
`current`, `stale` and `last_change` observations. Without `HOME_GRAPH_URL`
the tools report `unavailable`.

### Home Simulator replay tools

With `COMPANION_HARNESS=pi`, set `HOME_SIMULATOR_BRIDGE_URL` to the private
HTTP(S) origin of the host bridge (for example `http://<network-gateway>:<bridge-port>`).
The Compose launcher sets it, and starts the bridge and a fresh replay session on
every `stack:up`, whenever `HOME_PROVIDER=simulator`; running the server natively,
set it yourself. See the
[stack guide](../../docs/development-stack.md#home-simulator-replay-data) for
`HOME_SIMULATOR_ROOT`, the session and advance scripts, and the bridge's private
binding. This replaces the graph and SQLite tools with exactly five read-only Home
Simulator tools: `query_sensor_data`, `get_context`, `query_ontology`,
`query_weather`, and `get_agenda`. Neo4j/SQLite settings are ignored in this mode;
email remains independently opt-in. An unset bridge URL preserves the graph
path. With the harness off, no bridge is contacted.

Every workflow reads the replay clock and appends simulated now and its
Europe/Amsterdam local time to the companion prompt. Freshness uses that clock,
not today's date. Sensor reads clamp `end` to the clock (including microseconds);
for recent readings, use `start` near simulated now because results are oldest
first. The replay is immutable: dialogue cannot advance it or change the home.
Existing Home action confirmation requirements are unchanged.

Before the clock text, each workflow adds a home catalogue built locally from
up to eight unfiltered `get_context` pages and one latest-reading index snapshot
at that workflow's replay clock. It groups resident-facing labelled entities
with their full URIs and class IRIs, and lists observed sensor sources with
`target_uri`, `property` and unit, not actual readings. Observed sensors are
not repeated in the entity groups. Copy identifiers from the catalogue when
present; use `query_sensor_data` for values. The catalogue is capped
at 8,000 characters, keeping sensors, rooms and people first. Omission counts
and incomplete listings are explicit. Use `get_context` paging or unfiltered
`query_sensor_data` to discover more; absence from the catalogue is not evidence
of absence from the home. If a read fails before producing a listing, the
snapshot is unavailable or at a different clock, or the catalogue reads exceed
four seconds, the prompt falls back to tool discovery and retains the clock
text. The effective prompt, including the catalogue, is captured when developer
companion auditing is enabled.

`query_sensor_data` also accepts `latest: true`: it returns the latest event by
observation timestamp per matching sensor/property at the replay clock, breaking
timestamp ties by sequence, with `selection: "latest_per_sensor_property"` and
`through` set to the clock. It reads one snapshot of the bridge's latest-reading
index (`GET /observations/latest`) instead of scanning history. It accepts only
`sensor_uri`, `property`, `limit` (distinct results, default 50) and an `end`
not before the clock; `start`, `after_sequence` or an earlier `end` return
`invalid_arguments` (past windows use history without `latest`). `truncated`
means other results or evidence were omitted, including a truncated index.
When the matching readings exceed the bounded response size, the result lists
the leading readings that fit whole (never a reading with a cut field) with
`truncated: true`; it is `incomplete` only if not even one reading fits.
The result is `incomplete`, never newer data, when the index is at another
clock (the replay advanced during the conversation) or is truncated without a
match. While the bridge is still indexing, the result is `incomplete` with
`retryable: true`; such results are not cached, so an identical retry reaches
the bridge again within the per-workflow call budget. Without `latest`,
history pagination is unchanged, but a raw history result with `has_more: true`
carries `partial_evidence`: the page covers only part of the window, is not
evidence that a value never occurred, and whole-window questions should use
`summary` or `changes`. Results without `has_more` are unchanged.

History and latest results return the same compact sensor events: only
`sensor_uri`, `target_uri`, `property`, `timestamp`, `value`, `unit`,
`event_type` and `sequence`, named as in the simulator so they can be copied
into follow-up calls (`sequence` as `after_sequence`). Delivery fields such as
`event_id`, `run_id`, `received_at`, `series` and `synthetic` are dropped, so
one bounded result holds about 45 events (a two-hour window of one 5-minute
sensor fits whole). A `Power` reading in `watt` also gets `state`, Sodalis's
generic interpretation of the raw `value` (which is kept): `off` at 0 W,
`standby` above 0 and under 5 W, `on` at 5 W or more. Other readings get no
`state`. The bridge, its latest-reading index and the Home Simulator MCP are
unchanged.

For hours or a whole day, `query_sensor_data` accepts one of two opt-in window
modes instead of paging raw history. `changes: true` returns, per
sensor/property, `initial` (the state at the window start, which is not a
transition), `changes` (only readings whose state differs from the previous
one: the derived `state` for watt `Power`, the raw `value` otherwise) and
`last`; a steady window has an empty `changes` list. `summary: true` returns, per sensor/property, `count`,
`first` and `last` readings and, for numeric values, `min` and `max` with their
timestamps. Both answer as `selection: "changes_per_sensor_property"` or
`"summary_per_sensor_property"`, with `start`, `through` (the clamped end),
`scanned` (readings in the window) and `series` entries of `sensor_uri`,
`target_uri`, `property`, `unit` and `count`; their readings carry only
`timestamp`, `value`, `state` (power) and `sequence`. Both scan the complete
window through at most eight bridge history pages of 250 events within the
ordinary tool timeout. A larger window or an unusable continuation is
`incomplete` with a reason to narrow `sensor_uri`, `property` or the window,
never a partial answer. Only whole series that fit the result bound are listed;
any other series is named in `omitted` (`sensor_uri`, `property`, `count`) with
`truncated: true` and an `omitted_reason` saying to request each with its
`sensor_uri` and `property`. An empty window is `no_data` (with
source feedback when filtered), unless the filter was never observed (below). `limit` is ignored; combining the two modes,
or either with `latest` or `after_sequence`, is `invalid_arguments` with a
corrective reason.

The descriptions steer whole-window questions to these modes: `summary` for
min, max, count, first or last over a period, `changes` for when something was
on, open or changed. They also say to omit `end` for windows up to now (it
defaults to the replay clock) and to give timestamps an explicit offset copied
from the replay clock rather than assumed local time.

Tool descriptions direct the model to discover unknown identifiers from
unfiltered sensor events and copy exact `sensor_uri` and `property` values.
An unfiltered `latest: true` call lists the observed sensor/property combinations
with their `target_uri`, subject to the index and result bounds above.
`query_ontology` remains available for static context queries, but its
description does not offer a competing sensor-discovery template. This
description-only candidate retains the index and source-feedback behavior;
see the [tool-use evaluation](../../docs/evaluations/home-simulator-tool-use.md).

On the first `query_ontology` call of each workflow, the adapter reads and
reuses bounded lists of predicates and `rdf:type` classes used in the Home
Simulator graph. Queries with unknown predicates or classes return
`invalid_arguments` without running the original query. `unknown_vocabulary`
lists the unrecognized IRIs and up to three similar known terms per IRI, with
the same local name ranked first. Use `get_context` to find individual entities
and their relationships. Unparseable SPARQL and queries for which the vocabulary
read fails or is incomplete are forwarded unchanged. A failed vocabulary read
is retried on the next distinct `query_ontology` call in the workflow. Valid
queries with no matches still return `no_data`.

An empty sensor lookup (latest or history) with a sensor or property filter
includes bounded `source_feedback` from one index snapshot. `observed` means
the filter combination was seen at the replay clock; `not_observed` means it
was not seen in a complete index; `unknown` means neither could be established
(truncated or unusable index). An index at another clock yields `unknown`,
`complete: false` and no sources, so sources first observed after the
conversation clock never leak. The source list has at most eight entries,
ranked by similarity to the supplied identifiers, and `complete: false`
indicates a partial list. The list covers only observations visible at the
replay clock, not the home sensor inventory.

When that feedback is `not_observed`, the requested
`sensor_uri` or `property` is treated as a guessed identifier rather than
empty data, even when the list holds only the eight most similar sources:
history, `latest`, `changes` and `summary` lookups return
`invalid_arguments` with the bounded `source_feedback`. The reason says this
is a wrong identifier, not missing data, and asks for a retry with an exact
`sensor_uri` and `property` from the listed sources. It does not prove the home
lacks such a device. An observed filter with an empty window, or `unknown`
feedback, stays `no_data`.

When the Home Simulator rejects a `get_context` `entity_uri` as not present,
the result stays `invalid_arguments` and gains `candidates` (`uri`, `label` and
type IRIs), and the reason says to copy one `uri` exactly. The candidates come
from the unfiltered listing, paged with `limit: 50` and `next_offset` up to
eight pages (at most 400 entities, fewer when pages are short); `listed_entities` counts the unique entities read.
The whole feedback stays within 12,000 JSON characters. Similar matches
appear first, ranked by identifier and label. If every candidate fits, the
rest follow in listing order. Otherwise `candidates_truncated` is true and
selection balances similarity with the existing type-diverse fallback: type
groups (including an untyped group, `type: null`) are visited rarest first with
type-IRI tie-breaking, one candidate per group per round, with no hard-coded
class names. `included_candidates` and `type_counts` (`listed`, `included`,
`omitted` per type membership, so multi-typed entities count in each type)
report the omissions. `listing_complete: false` separately marks an incomplete
scan (page cap, an unusable `next_offset` or an unreadable later page), with
`listing_incomplete_reason` and, where known, `listing_next_offset`; earlier
candidates are kept and omitted entities are not reported as absent. Truncated
or incomplete feedback includes a `continuation` to omit `entity_uri` and page
the ordinary listing by `offset` and `next_offset`. If the first listing page
cannot be read, the original refusal is returned unchanged; other refusals,
entity reads and listings are unchanged.

Both rejections include `suggested` only for a single clear best match (for
`get_context`, from a complete listing). On a tie, ask the resident or check each candidate rather
than choosing one automatically. The adapter never runs a corrected call on
the companion's behalf.

Calls use the ordinary four-second tool timeout and repeat-call budget. Tool
parameters allow at most 50 rows, ontology queries at most 8,000 characters, and
model-facing results at most 16,000 JSON characters, with a `truncated` marker
and continuation metadata where supported. Oversized bridge responses (over
1 MiB), invalid replies, connection failures and timeouts report `unavailable`,
not an empty home; server warnings are limited to one per minute. Simulator
validation errors report `invalid_arguments`. If the clock cannot be read, the
prompt says the Home Simulator is unavailable instead of inventing a time.
The server calls only `/clock`, `/observations/latest` and the five fixed tool paths; it follows no
redirects and exposes no coordinator, replay-advance or mutation capability.

### Read-only email (task 0072, mock-only)

Email is off by default (`EMAIL_PROVIDER=off`). With
`COMPANION_HARNESS=pi`, explicitly set `EMAIL_PROVIDER=mock` to use deterministic
synthetic fixtures; there is no account connection, authentication UI, email
HTTP route, or provider network integration. Mock mode exposes typed
`listMessages`, `getMessageContent`, and `countUnread` operations in every
workflow; the model maps resident requests to structured filters and paging.
The example request "Summarize the last five emails I received" is not a scope
limit. Results and message sources identify the synthetic mailbox. The
separate `MockMailApplication` fixture app is unchanged.

Lists support inbox/all-mail containers, AND-combined sender, subject,
read-state and UTC half-open time filters, received/sent sorting, and
source/query-bound cursors with at most 100 messages per page. Content is
fetched on demand, normalized to plain text, and capped at 64 KiB UTF-8 with
explicit truncation; attachments and remote links are not returned. Unread
counts are message-based and report exact/estimated accuracy. Email reads are
not persisted to long-term memory. When the development audit is enabled,
email workflows and tool activity are included in its local logs for debugging;
those logs may contain email content and should be treated as sensitive.
Metadata may omit `receivedAt`; missing timestamps do not match time filters
and sort after available timestamps with stable reference ties.
Source evidence is typed as synthetic/provider and contains only a safe label
and container; sent timestamps distinguish provider, sender-supplied,
synthetic, and missing provenance.

Microsoft Graph/Gmail adapters, OAuth, account authorization, secret
configuration, and connection UI are deferred and unsupported. See the
[architecture](../../docs/architecture/companion-harness.md#read-only-email-access-decision-0071)
for the retained future design. The
[historical security review](../../docs/evaluations/email-journey-security-review.md)
covers the removed real-provider implementation and does not review or certify
this mock-only revision.

```sh
COMPANION_HARNESS=pi LLM_PROVIDER=mock \
HOME_GRAPH_URL=bolt://127.0.0.1:7687 HOME_GRAPH_PASSWORD=... \
HOME_DATA_SQLITE_FILE=/absolute/path/to/home_simulator/testdata/neo4j-test/timeseries.sqlite \
pnpm dev:ai
```

The command above is an optional native development setup. For the normal
Compose stack, set these variables in the root `.env` and run `pnpm stack:up`.
The launcher interprets `HOME_DATA_SQLITE_FILE` as an absolute host path and
mounts it read-only at `/data/home/readings.sqlite` in the existing AI container,
using the optional `compose.companion-data.yaml` overlay. A missing, unreadable,
or non-file source fails preflight before restarting the stack; Docker may not
create a missing bind source. No simulator data is copied into an image.
Use a Neo4j address reachable from the container, not `127.0.0.1`; Neo4j remains
externally managed. In Compose, the AI container joins a second
[graph network](../../docs/development-stack.md#shared-graph-network) that the
Neo4j container is expected to join as `neo4j`. For local testing, run the Neo4j test container
from your `home_simulator` checkout (see its `docs/neo4j-test-container.md`).
It loads a fixed snapshot of the simulator import on `127.0.0.1:7687`, and its
`testdata/neo4j-test/` holds the matching SQLite file. No simulator data is
copied into this repository. The step-by-step setup and every variable are in
[Companion workflow against the test graph](../../docs/development-stack.md#companion-workflow-against-the-test-graph).

This path now retrieves and records through the existing optional memory
service (0076). Memory remains off unless configured and permitted; assistant
answers are context only, not a fact source. The host binds the service, not
the request or model.
Automated tests use Pi's
scripted faux model and never call a paid model. The direct graph checks in
`homeGraph.integration.test.ts` run only when `HOME_GRAPH_TEST_URL` and
`HOME_GRAPH_TEST_PASSWORD` point at a simulator import, such as the test
container (and optionally `HOME_DATA_TEST_SQLITE` at its snapshot SQLite file).
They do not run in CI yet.
`COMPANION_HARNESS` accepts only `off` (when unset) or `pi` (the standard example); invalid values
fail startup. Graph/data settings require `pi`, and readings require a graph
URL and password. With `pi` but no graph settings, ordinary conversation works
and graph tools explicitly report `unavailable`.
Recorded graph-only findings and the first manual end-to-end check are in the
[evaluation](../../docs/evaluations/companion-harness.md); remaining manual
acceptance and the known gaps (no developer-visible trace of retrieved context,
tool calls, or model requests; no sensor readings obtained yet) are tracked in
[task 0067](../../TASKS/0067-companion-harness.md#known-gaps). Today the only
diagnostics are AI-container log lines for failures (`docker logs <prefix>-ai`).

## Long-term memory

`@sodalis/memory` implements [ADR 0005](../../docs/adr/0005-long-term-memory.md)
in the AI service. The local development stack enables it without general
consent by default; see the [stack guide](../../docs/development-stack.md#long-term-memory).
Elsewhere it is off unless `MEMORY_ENABLED=true`, and requires general consent
unless `MEMORY_REQUIRE_CONSENT=false`. Extracting and retrieving health facts
still requires separate `health` consent. Turns can contain health details
even without that consent. When active:

- every user turn is stored in SQLite after credential redaction (L1), then queued for a
  background write path: a **gate** decides whether the turn is
  worth analysing, an **extraction** model extracts memories (L2 events,
  L3 transient states, L4 facts), and the same model **reconciles** them
  against similar memories (ADD, UPDATE, SUPERSEDE, NOOP) while keeping
  history;
- before generating a reply, the server retrieves a token-budgeted memory
  block (vector and full-text search plus pinned identity and upcoming
  dates) and adds it to the prompt; the model may answer with a
  `recall_memory` request for an older or more specific search first;
- when idle and at most once every 20 hours, **consolidation** (System 2)
  induces L5–L7 patterns, preferences, and routines from clusters of related
  memories, with their evidence.

Settings (defaults in brackets):

- `MEMORY_DB_PATH` [`data/memory.db`; `/data/memory/memory.db` in Compose],
  `MEMORY_REQUIRE_CONSENT` [`true`, except local development stack], `MEMORY_CONSOLIDATION` [`true`],
  `MEMORY_OBSERVATION_SOURCES` [`home`].
- `MEMORY_HEALTH_CONSENT` [`false`]: for development, records the `health`
  consent at startup when none has been recorded yet (policy version `env`).
  A later withdrawal through the API is kept, so it never re-grants a
  withdrawn consent. Real users should give it through the API instead.
- Embeddings: `MEMORY_EMBED_PROVIDER` (`openai-compatible` or `mock`),
  `MEMORY_EMBED_BASE_URL`, `MEMORY_EMBED_MODEL`, `MEMORY_EMBED_DIMS` [512],
  `MEMORY_EMBED_API_KEY`.
- Gate: `MEMORY_GATE_PROVIDER` (`openai-compatible` or `pass-through`),
  `MEMORY_GATE_BASE_URL`, `MEMORY_GATE_MODEL`, `MEMORY_GATE_API_KEY`,
  `MEMORY_GATE_EXTRA_BODY` (JSON), `MEMORY_GATE_THRESHOLD` [0.3].
- Extraction, reconciliation, and consolidation: `MEMORY_EXTRACT_PROVIDER`
  (`openai-compatible` or `azure`, which reuses the `AZURE_LLM_*` resource),
  `MEMORY_EXTRACT_BASE_URL`, `MEMORY_EXTRACT_MODEL`,
  `MEMORY_EXTRACT_API_KEY`, `MEMORY_EXTRACT_EXTRA_BODY` (JSON),
  `MEMORY_EXTRACT_RESPONSE_FORMAT` (`json_schema`, `json_object`, or `none`).
- Retrieval: `MEMORY_TOKEN_BUDGET` [800], `MEMORY_MIN_SIMILARITY` [0.35].

With the `azure` extraction provider, the user's messages leave the machine;
obtain consent for that separately. Credentials are redacted before
storage and extraction.

The `/api/memory/*` routes, reachable through the gateway, let the desktop
show and manage what is remembered: `status`, `consent`, `retention` (how long transcripts are kept),
`items` (list, show with sources and history, `PATCH` to correct, `DELETE`
to forget, cascading to inferred items that lose their evidence), `search`,
`about?q=` (what is known about a person or topic), `DELETE transcripts`, and
`POST observations`, through which trusted sources (by default `home`) add
observed events. Health details in observations are dropped.
`status.consentRequired` identifies whether general memory consent controls
activation. When it is false, rejecting general consent returns HTTP 409
instead of claiming that always-on memory was disabled.

The desktop's `/setup` page includes a **Geheugen** section that explains what
is retained before offering separate memory and health-consent controls. In
always-on development mode the memory control is checked and locked; health
consent remains independently configurable. It shows the configured
transcript retention, lets users inspect, correct, and delete active memories,
and delete transcripts without deleting derived memories. In turn mode, an
explicit English or Dutch forget command is handled locally before model
generation: only a clear unique lexical match is hard-deleted; ambiguous
requests ask for clarification, and the request itself is not stored.
Conversational forgetting atomically removes the matched item, its superseded
versions and linked source turns with their paired user/assistant replies,
so transcript recall cannot restore those sources. It does not delete whole
sessions: unrelated turns and facts remain. A source utterance containing
multiple facts is removed as a whole transcript turn, though unrelated
derived facts remain. General item deletion through the management API is
unchanged and does not perform this conversational source purge. The
Pi workflow retains its existing memory boundary but does not yet use this
turn-mode command handler.

## Home Assistant simulator

`pnpm dev:home` starts the independent Home API on port 3003. Set
`HOME_PROVIDER=simulator`, `HOME_ASSISTANT_URL` to the Home Assistant Core
instance (for example `http://127.0.0.1:8123`), and
`HOME_ASSISTANT_TOKEN` to a dedicated non-admin user's long-lived token.
The token stays in ignored local `.env` configuration, never in the browser.
The bundled `services/homeassistant/configuration.yaml` enables Core's
built-in demo integration: `light.bed_light` starts off,
`fan.living_room_fan` starts off, `media_player.walkman` starts playing,
and `climate.hvac` starts cooling at 21 °C. Core's demo also includes other
fake entities; these four have repeatable initial state on a fresh Core
configuration. Core owns the simulator; the Home API does not impersonate it.

`GET /api/home/entities?q=...` discovers semantic entities,
`GET /api/home/entities/:entityId` reads state, and
`GET /api/home/actions` lists the typed operation descriptors. Submit
`{ "id": "home.light.turn-on", "arguments": { "entityId": "light.bed_light" } }`
to `POST /api/home/actions`. Light on/off and brightness 0–100%, fan on/off
and speed 0–100%, media play/pause and volume 0–100%, and climate target
temperature 16–26 °C are available without confirmation. Set
`HOME_SAFE_MIN_C` and `HOME_SAFE_MAX_C` to change the climate range;
the target-temperature operation requires a Celsius entity.
HVAC mode, scripts, scenes, locks, alarms, and covers require a returned
confirmation ID, submitted alone as
`{ "confirmationId": "..." }` to `POST /api/home/confirm`. The existing
assistant confirmation runtime binds it to one exact action and arguments;
unknown domains/services are rejected, never forwarded as arbitrary HA calls.
The Home API returns explicit errors if Core or a requested entity is
unavailable. `/healthz` checks the process, `/readyz` checks Core connectivity.

For first-time setup, run the desktop gateway with `HOME_ADMIN_UI=1` and
`HOME_ASSISTANT_URL` pointing to Core. While enabled, the gateway's root
route serves Core's admin UI instead of the desktop, on the **same local
origin**; `/api/speech`, `/api/assistant`, and `/api/home` still route to their
own services. Complete onboarding with an admin user, then
create a separate **non-admin** user for Sodalis under Settings → People →
Users. Sign in as that user and create a long-lived access token in its
Profile → Security page. Put the token only in your ignored `.env`, restart
the Home API, and unset `HOME_ADMIN_UI` after setup. Home Assistant
Core's standard non-admin user can still control configured demo devices; it
does not provide per-entity token scopes. Do not point the simulator provider
at a real home. A real Home adapter is deferred to task 0038.
