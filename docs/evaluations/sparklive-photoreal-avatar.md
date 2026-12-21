# SparkLive / Enntity photoreal talking-head avatar

Status: research and isolated Spark and Mac experiments complete as of
2026-12-15. The user found the Dutch lip sync convincing; systematic perceptual
evaluation, live playback and concurrent operation remain unmeasured. Sources
checked 2026-12-14 (SparkLive `main` at `264c3b7bd6039996eb724e21168c18b6e6c3c37e`,
Glitter `main` at `7ba5789be6eeefaeb9eee5bf1b9b44e6652178e5`; pinned model-card
revisions are listed under Sources). No task number yet; link this document
from the task if one is opened. Revised 2026-12-14 with component-by-component
findings ([Component findings](#component-findings-ltx-25-flashhead-sparkscore-drama-3))
and corrections to the first version (see [Corrections](#corrections-to-the-first-version)).

## Summary and recommendation

The X post (Jason McCartney, "Pixel") describes a continuously running,
fully local avatar on one NVIDIA DGX Spark [1]. A public repo exists that matches
the video/voice part of the claim: **`Enntity/sparklive`** (Apache-2.0 code), on
the **`Enntity/glitter`** engine (Apache-2.0) [2][3]. The *public SparkLive
repo* renders its avatar as **generated video** (SoulX-FlashHead lip-synced to
speech at 25 fps), not a rigged 3D model [2 README:14]. The supplied screenshot
shows a realistic-looking face, but cannot prove the generation path, and
Pixel is a private build that may differ from the public repo. This report
therefore describes what SparkLive does and does not assert that Pixel uses the
same pipeline or the same LTX clip strategy.

**Recommendation: do not adopt it as a Sodalis dependency or default, but do
run a phased, measurable local proof of concept (PoC).** The public stack needs
a DGX Spark (GB10 TensorRT engines), the shipped FlashHead *Lite* video pack
is research-only, the engine has no authentication, and it targets a
different avatar paradigm than Sodalis' GLB/viseme pipeline. Two of the four
components you named have materially better terms than the first version of
this report implied (SparkScore is Apache-2.0 and its documented HTTP shape
appears compatible with `SystemOneHttpGate`; FlashHead describes an Apache-2.0
*Pro* variant), and the
two others (Drama 3, LTX-2.5) are usable for evaluation but need a licence
decision before any production use. See the component findings and the phased
PoC plan below. In short:

1. Treat the video avatar as an *optional "photoreal presentation"* experiment
   behind a new adapter, with research use first and a separate licence
   decision before any production use (see Improvements).
2. Borrow its **interface ideas** (paired audio+video, pre-filmed idle clips)
   where Sodalis does not already have them. Interruption/cancellation and an
   arousal scalar already exist in Sodalis (see Analysis).

## Scope

Questions: what is verifiable about the post's claims; real-time and hardware
fit; availability and licences; what applies to Sodalis. Only first-party
sources. An isolated component benchmark is included; no user study or live
lip-sync quality evaluation was conducted.

## Method and hardware

Desk review via the X page, GitHub API/raw content of the Enntity repos, the
NVIDIA DGX Spark product page, and Sodalis source. Unless explicitly identified
as the Sodalis Spark-0 test below, performance numbers are **Enntity's own**.

### Initial FlashHead test on Spark-0

On 2026-12-14, with the user's approval, the Qwen4 Alzeo service was paused
while the FlashHead benchmark ran, then started again; its health endpoint
subsequently returned HTTP 200. Glitter was built at
commit `7ba5789be6eeefaeb9eee5bf1b9b44e6652178e5` in NVIDIA's
`pytorch:25.10-py3` image with CUDA 13, TensorRT and CUTLASS. The research-only
FlashHead Lite NVFP4 pack was checksum-verified by Glitter's installer.
Enntity's CC BY 4.0 synthetic Mira starter bank and its 9.15-second,
44.1 kHz mono reference speech WAV supplied the portrait motion and audio.
The [starter metadata](https://huggingface.co/Enntity/SparkLive-Starter-Mira/raw/b94d20e629113eb6207022d67b7503e77a826557/voice/registers/registers.json)
identifies that WAV as English; it was not Phonon. The benchmark resampled the WAV to
16 kHz and used consecutive audio windows to generate speech frames. It did
not save or play a synchronized audio/video recording.

One `bench-flashhead` run rendered three 24-frame speech chunks. The reported
steady chunk time was **251.42 ms**, or **95.5 generated fps**, averaged over
the last two chunks after the first; model load was **2.17 s**. The first
idle decode was 120.83 ms. These are isolated component timings, not a
live 25-fps session, user-perceived response latency, or a concurrent
Alzeo benchmark. The program produced a six-frame contact strip, not a video,
so visual continuity and lip sync cannot yet be assessed. The benchmark
checkout, model pack and strip remain under `~/dev/sodalis-flashhead-test`
on the Spark. The clip is research-only; retain Enntity's attribution.

Alzeo and Glitter serve different purposes: Alzeo manages model lanes while
Glitter supplies the Spark-specific FlashHead runtime. Running both together
is **not validated**. Before pausing Qwen4, Spark-0 had 18 GiB available and its
SGLang scheduler held about 91 GiB; even SparkLive's smallest complete avatar
profile is reported to need 25 GiB. Keep Phonon as Sodalis' existing TTS and
test its PCM with FlashHead separately; no active Phonon endpoint was found
during this first run. See [Alzeo's GB10 memory guidance](https://github.com/hasso5703/alzeo/blob/main/docs/gb10-memory.md).

The only ready-made Enntity avatar found in the public sources is
[Mira](https://huggingface.co/Enntity/SparkLive-Starter-Mira), not a
confirmed copy of the short-haired Pixel portrait in the X screenshot.
SparkLive also supports building an avatar from a supplied portrait; that does
not establish rights to use the screenshot or its likeness. Pixel's own
portrait and availability remain unverified.

### Dutch Phonon and FlashHead recording

The existing healthy `sodalis-phonon` Podman container on the Mac supplied a
local Dutch Eva utterance; no cloud inference was used. Phonon's 24 kHz mono
PCM was resampled to 16 kHz and rendered by the same Mira bank and Lite pack
on Spark-0. The output was encoded as a 512×512 video at 25 fps with the same
audio: 168 frames and 6.72 seconds for each stream.

The isolated benchmark was modified to export its full RGB frames. Its normal
audio windows read ahead instead of using the rolling two-second buffer used
by Glitter's live/offscreen avatar path, so the first render was discarded
and a second render used that rolling buffer. The corrected render measured
250.90 ms per steady 24-frame chunk, or 95.7 generated fps; this is still an
offline component measurement, not end-to-end live latency. Matching stream
timestamps and durations do not establish perceptual Dutch lip-sync quality.
The output remains a research-only demonstration; retain Mira attribution.
Alzeo was paused with approval for each render and restarted after each one.

### Full SparkLive stack on Spark-0, 18 December 2026

SparkLive `2ce0d09` (0.4.3) with Glitter `1476e21`, both the latest main
branch, was installed in the `single-box` profile on Spark-0, with all models
on the box and no cloud keys. The README quick start worked unchanged:

| Step | Time |
| --- | --- |
| Build the engine and gateway images | 98 s and 55 s (base image cached) |
| Download 9 packs and Mira, 116 GB | 24 min |
| Start the engine until it reports healthy | 42 s |

The only local change was security. Both containers use the host network and
listen on all interfaces by default. Adding `--host 127.0.0.1` to both
compose commands restricted ports 8790, 8791 and 8443 to localhost. An admin
token protects the gateway's admin, LLM and TTS routes, but the engine on
port 8791 has no authentication, so any local user can call it. WebRTC was
not tested; its media ports would open on all interfaces.

Memory peaked at about 97 GiB while loading. At rest, the engine process held
about 91 GiB, more than the README's 72 GiB: its KV and activation pools take
most of the remaining memory. The profile therefore needs the whole Spark;
Alzeo's Qwen service, about 91 GiB, cannot run beside it. Alzeo was down for
about 7.5 minutes, with approval, and is active again.

Warm results, measured on localhost through the gateway:

| Part | Result |
| --- | --- |
| Qwen4 35B A3B mind | About 90–105 tokens/s including prefill; fluent Dutch text |
| Drama 3 voice | 2.35× real time; Dutch output not yet judged by ear |
| Parakeet 0.6B | 5.2 s of English transcribed exactly in 67–89 ms; English only |
| SparkScore | 108 ms for three multiple-choice questions; yes/no types rejected |
| Qwen3 Embedding 4B | Two inputs in 234 ms |
| FlashHead live video | 25.0 fps, 248 ms per 0.96 s chunk, no audio underruns |
| Typed question to Mira speaking | First speaking frame after 1.9 s |

LTX-2.5, Qwen-Image and avatar building were not tested. Parakeet cannot
transcribe Dutch, so Sodalis would keep its own Dutch speech-to-text. The
FlashHead video decoder and Qwen-Image remain research-only, and Drama 3
limits revenue and hosted speech services. `single-box` is therefore a
demonstration that occupies the whole Spark, not a deployment beside Alzeo.

### Dutch SparkLive with Sodalis portraits, 18 December 2026

The same installation was switched to Dutch. Speech recognition is Cohere
Transcribe 2 Nano, the voice is Phonon nl (the same image as the Mac setup)
and the face is a Sodalis portrait instead of Mira. Alzeo's Qwen
service is stopped while this runs.

Two Dutch speech-to-text models were compared on the Spark. The test set had
30 human FLEURS nl test clips, plus 41 Phonon clips. WER counts lowercase
words with punctuation removed; latency was measured warm, one request at a
time.

| Model, as run | FLEURS nl WER | Median latency | GPU memory |
| --- | ---: | ---: | ---: |
| Cohere Transcribe 2 Nano, bf16, `transformers` | 6.8% | 0.15 s | 1.3 GiB |
| Nemotron 3.5 Transcribe 30B-A4B, NVFP4, NeMo-Speech.cpp | 7.4% | 0.56 s | about 27 GiB |

The accuracy difference is within the noise of 30 clips. The model cards
claim 4.8% (Cohere) and 3.75–4.5% (Nemotron) on FLEURS nl. Cohere was chosen
because it is 3.7× faster, uses about 25 GiB less memory and is
Apache-2.0.

SparkLive needed a small local patch to call external speech services and
use a Dutch system prompt; without those settings it behaves as before.
A lean bundle without Drama 3 and Parakeet runs at about 83 GiB instead of
about 100 GiB. Three avatars were built through SparkLive's studio API,
one per Sodalis portrait: `sodalis-friendly` (the default), `sodalis-smile`
with Ingrid's voice and `sodalis-neutral` with Eva's. Each build took
about 85 s, plus about 7.5–13 minutes for LTX-2.5 to generate its 18 idle
and gesture clips. One neutral run stopped at 15 of 18 clips without an
error, and a rerun generated the missing three. Memory peaked at 103.9 GiB
while building on the full profile.

| Measurement | Result |
| --- | --- |
| Speech-to-text, 4.2 s question | 0.1 s, transcript exact |
| Mind, first sentence | 0.7–0.9 s |
| Phonon, whole 5.5–5.9 s line | 0.5–0.6 s |
| Dutch question to first speaking frame | 2.5–3.1 s over three runs |
| Video | 25.0 fps, no audio underruns |
| Phonon clip to first speaking frame | 0.28–0.33 s, all three avatars |

About 1 s of each turn is spent inside SparkLive's bridge before the first
frame; this was inferred, not instrumented. Phonon is not streamed into the
lip-sync, so the bridge waits for each segment's whole WAV. After a restart
the new avatar can show flat grey frames until it is explicitly switched to;
the start script does that. The services listen on localhost only.

Phonon nl is licensed CC-BY-NC-4.0, so this setup is for non-commercial
research only, as is the FlashHead decoder. Live microphone turns and
barge-in were not tested.

#### Live browser call from a Mac, 21 December 2026

The stock SparkLive page could not start a call from a Mac through an SSH
tunnel, for two reasons:

- The gateway had an admin token. The page sends no token, so `/offer`
  returned HTTP 401 and the page showed "Offline". The token is now off
  (upstream's open mode). The services still listen on loopback only, so
  callers need SSH access to the Spark.
- WebRTC media is UDP, and UDP from the Mac to the Spark is blocked. The
  client creates its peer connection with no ICE servers, and the
  WebSocket fallback its header mentions is not implemented in `connect()`.

The fix keeps SparkLive unchanged:

1. A coturn container on the Spark (`sparklive-turn`) listens on
   127.0.0.1:3478 and relays on loopback.
2. The SSH tunnel also forwards TCP 3478.
3. A small local proxy on the Mac serves the page on
   `http://localhost:8790` and wraps `RTCPeerConnection` so that it relays
   through that TURN server over TCP.

With this, the call ran at 512 × 512 and 25 fps with audio. A typed Dutch
turn showed the first caption of the reply about 0.5 s after it was sent.
Chrome on `localhost` can use the microphone; the in-app browser cannot.

Two problems showed up in spoken calls:

- **The mind did not see the webcam.** Upstream scores each webcam frame
  with SparkScore only for presence, emotion and attention, which drive the
  mood mirror. The image reaches the mind only on typed turns that set
  `attach_camera`; spoken (VAD) turns never do. A one-line patch in
  `bridge/call_session.py` now attaches the latest frame, if it is at most
  15 s old, to spoken turns too. The image `sparklive-gateway:dutch` was
  rebuilt with it, and 185 of the 186 upstream tests pass. The failure is
  `test_compose_serves_the_presence_bundle…`, which looks for
  `deploy/docker-compose.yml`; that folder is not mounted in the test
  container.
- **The mind assumed the user was typing.** No saved per-avatar mind
  exists, so the bridge uses `SPARKLIVE_SYSTEM_PROMPT`. That prompt did not
  say that input is a speech transcript. It now says, in Dutch, that the user
  speaks, that the text is an automatic transcript that may contain errors,
  and that an attached image is the user's webcam at that moment.

Check, 21 December 2026: a webcam frame (a portrait JPEG) was sent over
`/ws/call`, followed by a spoken Phonon WAV, "Wat zie je nu op dit moment,
als je naar mij kijkt?". The reply described the portrait ("donker haar tot
op je schouders, … een koraalrode trui") in 2.6 s. Latency with and without
the image was not compared.

Direct access without the tunnel is not possible yet. Only TCP 22 on the
Spark is reachable from the Mac, and the host firewall (ufw) blocks the
rest. Opening a port needs sudo, HTTPS (browsers allow the microphone and
camera only on `localhost` or HTTPS), a TURN port reachable over TCP, and
authentication, because open mode lets anyone who can reach the page edit
avatars.

SparkLive can take an external mind on `/ws/agent`. The mind receives
`user.turn` with the transcript, a social hint and a webcam snapshot. It
sends text deltas, moods, gestures and overlays. It can speak only inside a
user turn: the bridge drops messages outside one. Unprompted speech would
need the engine's `/v1/live/speak` and `/v1/live/direct`. The engine also
serves its Qwen mind as an OpenAI-compatible `/v1/chat/completions`.

## Results

### Post claims vs. verification

| Post claim [1] | Status | Evidence |
| --- | --- | --- |
| Runs 100% local on one DGX Spark in "Glitter runtime" | Partly verifiable: Glitter is a public C++/CUDA runtime for SM121 | [3] |
| "Enntity runtime" holding the persona, memory, continuous life | **Not public**: README says the Enntity Runtime "is not public yet" | [2 README:22] |
| Drama 3 voice, Parakeet 0.6B STT, SoulX FlashHead Lite 25 fps video, SparkScore d3-ultra | Verified as components of the **public SparkLive repo**; not verifiable for private Pixel | [2 README:13-17,113-118] |
| LTX-2.5 22B for "live full-frame scenes and gestures" | **Not verifiable for Pixel.** In the *public SparkLive repo*, LTX-2.5 pre-films idle/gesture clips when an avatar is built, loaded then unloaded, plus an offline video composer (`studio/motions.py` header); the public repo shows no live per-frame LTX generation. Pixel's private runtime may use LTX differently; do not assume the same clip strategy | [2 README:17,65-67; studio/motions.py:1-12] |
| Qwen Image 2.1 Turbo "swapping in on demand" | Verified (on-demand load/unload; portraits) | [2 README:17; API.md:10] |
| Qwen "4 35B A3B" mind, Qwen3-Embedding 4B | Only in the `single-box` profile; default `presence` profile has **no local LLM** (cloud/own agent/Enntity Runtime) | [2 README:60,84-88] |
| "Everything runs in one process" in 128 GB | Consistent with README (single engine process; 72 GiB at rest, 97 GiB peak for `single-box`) | [2 README:12,88] |
| Continuous operation, "develops interests, learns" | **Unverifiable**: agent behaviour lives in the non-public runtime | [2 README:22] |
| Visual quality ("much better") | The supplied screenshot shows a realistic-looking face; a still image can neither prove that it was generated by FlashHead, LTX, a mesh renderer or another path, nor show temporal quality (lip-sync, flicker, idle seams) |  |

Caveat: the repo's own `single-box` receipt lists `inkling-2-mini` as the LLM, not
Qwen4-35B-A3B [4], so the README's model list and the benchmark receipt do not
fully match. The X page could not be fetched past the post text (login wall);
replies and media were not read.

### Rendering and real-time (vendor-measured, GB10, 2026-12-01)

From the README table [2 README:161-172]:

- Video: 424 ms per 24-frame chunk (0.96 s of video), i.e. faster than real
  time on this GPU; Voice 12.5 ms/frame; Parakeet 39 ms for 1 s of speech.
- Spoken turn with a local mind via an Enntity Runtime entity: first token
  585 ms, first paired audio+video **3.0 s**.
- 0 audio underruns in 61 samples with an LLM answering concurrently.
- Barge-in documented as <30 ms to flush queues [2 docs/API.md:21].

These are self-reported receipts in `results/` [4]; not reproduced here.
3.0 s to first paired audio+video is slower than a conversational ideal and
should be compared with Sodalis' own budget ([harness latency](harness-latency.md)).

### Hardware fit

NVIDIA lists DGX Spark with GB10, up to 128 GB unified memory (64 GB only via
OEM partners), up to 1 petaFLOP FP4 [5]. SparkLive's default profile needs
43 GiB at rest / 61 GiB peak; `single-box` 72/97 GiB. `compact` and
`avatar-only` are "sized for" 64 GB but only run on a Spark, and the
TensorRT engines are built for GB10/TensorRT 10.13; other GPUs need rebuilds
[2 README:31,84-91]. The published packs (and so SparkLive as shipped) cannot
run on a Mac host (Sodalis' typical dev target), because they are
TensorRT/CUDA artefacts built for GB10. This does not exclude running the
*upstream* models elsewhere: upstream FlashHead needs CUDA (PyTorch 2.7.1/cu128)
[13] and d3-ultra is documented for GPU `transformers` [15]. Since this
initial assessment, a community FlashHead Lite port has been measured on
Apple Silicon; see the [MPS follow-up](#follow-up-apple-mps-runtime-15-december-2026).
NVIDIA's page does not mention avatar/video-generation workloads; it supports
the memory and FP4 figures only [5].

### Availability and licences

Code is Apache-2.0 [2 README:198-200]; models are licensed separately
[2 README:113-125]. The table is **SparkLive's summary**; the verified
upstream texts and the research-versus-production reading are under
[Component findings](#component-findings-ltx-25-flashhead-sparkscore-drama-3).

| Component | Licence (per SparkLive) | Sodalis consequence (after reading the texts) |
| --- | --- | --- |
| FlashHead video pack (Lite) | Apache-2.0 **except** decoder/encoders under LTX-Video 0.9 RAIL-M: **research use only** | Research/PoC only. Upstream also ships a *Pro* variant using the Apache-2.0 Wan 2.1 VAE, which the upstream card says is wholly Apache-2.0 |
| Qwen-Image 2.1 Turbo | Qwen Research License: research/evaluation only | Skip; upload photos instead (not read upstream) |
| Fish Drama 3 | Fish Audio Community 1.0 | Free for research/non-commercial; commercial below USD 500k annual revenue (entity plus affiliates); hosted TTS service needs a separate licence, but an assistant's own spoken replies are carved out |
| LTX-2.5 | LTX-2.x Community: free <USD 10M revenue | Entities at or above USD 10M need a paid licence for anything but narrow non-commercial testing; user-facing use does not qualify |
| Parakeet 0.6B, SparkScore, Qwen4, Qwen3-Embedding | NVIDIA Open Model / Apache-2.0 | SparkScore verified Apache-2.0; others not individually opened |

Parakeet is described as "unified English 0.6B"; **Dutch support is not
claimed**. Drama 3's upstream card lists `nl` among its languages (metadata
only; no Dutch evaluation). Sodalis is Dutch-first (see [TTS](tts-providers.md),
[STT](stt-providers.md)), so Dutch quality remains a major open question for
every component. Licence summaries in SparkLive are the repo's, not legal advice.

### Security posture

SparkLive states **no authentication**, listens on all interfaces, and can
spend saved API keys [2 README:33]. This conflicts with Sodalis' privacy and
host-capability boundaries (AGENTS.md) unless fronted by Sodalis' own server.

### Protocol (integration surface)

Useful HTTP/WS API: `/v1/live/speak` (text + mood → synced audio+video),
`/v1/live/barge_in`, `/v1/live/direct` (mood, gesture, energy),
`/v1/live/play_pcm` (**drive lip-sync from external PCM**), `/offer` WebRTC
H.264+Opus, `/ws/stream` paired 25 fps frames, `/ws/call`, `/ws/agent`
[2 docs/API.md:12-41]. `play_pcm` means Sodalis could keep its own TTS and
use SparkLive only as a face; the repo does not say how it performs with
non-Drama audio or Dutch.

## Component findings: LTX-2.5, FlashHead, SparkScore, Drama 3

All four have **ungated Enntity packs** (`gated: False` on the Hugging Face
API for each pinned revision) [9][10][12][14][15]. The upstream LTX-2.5
repository is gated, so its original weights require acceptance of its terms.
The initial test downloaded the FlashHead pack and Mira assets; the other
components were not run.
Terms are summarised from the licence texts themselves, with clause locations.
"Research/PoC" and "commercial/production" are separated explicitly because the
licences separate them.

### Research/PoC versus commercial/production, at a glance

| Component | Research / evaluation / PoC | Commercial or production (user-facing product) | Outputs |
| --- | --- | --- | --- |
| Drama 3 (Fish Audio Community Licence 1.0) | Free for Research and Non-Commercial use, which includes "evaluation and testing" [10 LICENSE.md:15-19] | Free only while annual revenue of "You and Your Affiliates... from all sources" is under USD 500,000; internal operations count as Commercial Purpose; any Hosted Service needs a separate licence [10 LICENSE.md:23-33] | You own outputs "to the extent permitted by applicable law" [10 LICENSE.md:64]; but no output may imitate an identifiable person without consent, impersonate to deceive, or train/distil any speech or audio model; "Built with Fish Audio" must be displayed when you distribute or make available a product using it [10 LICENSE.md:46,54-56] |
| FlashHead **Lite** (Apache-2.0 + LTX-Video 0.9 RAIL-M on the VAE) | Allowed: "Permitted Purpose means for academic or research purposes only" [12 LICENSE.md:39] | **Not licensed**: ask Lightricks [12 README.md:46] | Lightricks claims no rights in Output, but you are accountable for it and it may not contravene the licence; Attachment A bars machine-generated content without disclosure and impersonation without consent [12 LICENSE.md:55,75-77] |
| FlashHead **Pro** (upstream) | Apache-2.0 DiT + Apache-2.0 Wan 2.1 VAE | Upstream card: "If you only use Pro variant (VAE_WAN), the whole workflow is under Apache-2.0" [13 HF README:166-175]. Not independently confirmed by a legal reading; Wan VAE weights not opened | Apache-2.0 does not address outputs |
| LTX-2.5 (LTX-2.x Community Licence) | Free for individuals' research; entities with revenue of USD 10M or more may use it only for "testing, evaluation, or non-commercial research and development in a non-production or development environment" [14 LICENSE.md:156-170] | Under USD 10M annual revenue: any purpose subject to Attachment A. At or above: paid "Commercial Use Agreement"; revenue-generating use, use "in direct interactions with or that has impact on end users", or training/distilling for commercial use is not non-commercial [14 LICENSE.md:125-142,170-178] | Lightricks claims no rights in Output [14 LICENSE.md:276-280]; you must keep any safety, watermark, provenance or "latent disclosure" features and comply with the EU AI Act and similar transparency laws [14 LICENSE.md:288-310] |
| SparkScore / d3-ultra (Apache-2.0) | Free | Free; Apache-2.0 carries NOTICE obligations (pack `NOTICE` carries the d3-ultra notice and states Enntity's changes) [15 pack NOTICE] | Outputs are classifications; Apache-2.0 asserts no rights over them |

Entity status matters for two of these: Sodalis' owner is TNO (repository
`TNO/sodalis`). Whether TNO or its affiliates are above either revenue
threshold, and whether a funded pilot with older adults is "research" or a
"Commercial Purpose", is a **legal question not answerable from the texts**; it
is flagged under Open items. Separately from model licences, a photoreal avatar
of a real person needs that person's consent and a data-protection basis; the
licences only prohibit use *without* consent (Fish IV(b), RAIL-M Attachment A),
they do not grant likeness rights. A synthetic, non-real face avoids that
question but is not free of it, and SparkLive's starter avatar "Mira" is
described as fully generated and CC BY 4.0 [2 README:123].

### Drama 3 (voice)

- **Public variants.** Upstream `fishaudio/drama-3` at
  `78e5ab79e49aa9a25abe8799eff2c4d73a1c3216`: 35B parameters, 3B active (MoE),
  10-codebook decoder, FP8 experts, up to 16 speaker tags, point tags such as
  `[sighs]`, `[laughs]`; served with SGLang-Omni; vendor numbers are on H200
  GPUs [11 README:99-113,147-153,200-214]. Enntity's `Drama-3-NVFP4-Sparkle`
  (pack v1.1.0, revision `cdc7b3b717a5827ec2516308c3eacbe4ca376261`) is a
  **quantised derivative** (dense layers NVFP4, tower/heads BF16) with TensorRT
  codec engines built for GB10/TensorRT 10.13.3.9; they "do not load on other
  GPUs or other TensorRT versions" [10 README:24-38; NOTICE]. The pack card
  reports speed but no quality loss from quantisation, and Sodalis has not measured it.
- **Implemented in SparkLive.** `/v1/audio/speech` (44.1 kHz WAV/PCM, OpenAI
  style), six "voice registers" minted per avatar, voice cloning from a
  ≤29 s recording through `/v1/audio/encode` [2 docs/API.md:26,32,56-57;
  10 README:30,36].
- **Licence wrinkles verified.** (1) SparkLive's "no hosted TTS" is a
  simplification: the licence's Hosted Service definition expressly excludes
  "an assistant's spoken replies" and speech in "Your own product", so a
  Sodalis companion speaking with it is *not* a Hosted Service; exposing
  synthesis to third parties who supply text or voice samples is [10
  LICENSE.md:29]. (2) The upstream card metadata says
  `license_name: fish-audio-research-license`, but the `LICENSE` file in the same
  revision is the Community Licence 1.0 (last updated 2026-10-13); the file
  text was used here, and the discrepancy should be raised with Fish Audio
  before production use [11 README:87-89; 11 LICENSE:1-3]. (3) Revenue is
  aggregated across affiliates and counts "all sources", not product revenue
  [10 LICENSE.md:25].
- **Dutch.** Upstream metadata lists `nl` in 90 languages [11 README:2-86];
  no Dutch example, benchmark or evaluation exists in the card or SparkLive.
  Dutch is **unverified**. Prior Sodalis Fish evidence is for Fish Speech 1.5,
  which was too slow on CPU/MPS and has a different licence [tts-providers.md:147-155,270]; it says
  nothing about Drama 3.
- **Runtime.** Public packs: GB10 only. Upstream model: GPU-class
  (H200 benchmarks; 35B MoE). No evidence of Mac execution.
- **Opportunity.** A drop-in *remote* `TextToSpeechProvider` that streams
  chunks and cancels on abort, like the existing providers, behind the same
  speech seam used today; measure it against the existing Dutch gates before
  anything else. Tradeoff: new GPU dependency and the licence caveats above.

### SoulX-FlashHead (video)

- **Public variants.** Upstream `Soul-AILab/SoulX-FlashHead-1_3B`
  (`74d81686a7bd750b276ec1ade295bc4077c5868a`) has `Model_Lite` (LTX-0.9 VAE)
  and `Model_Pro` (Wan 2.1 VAE), image-to-video, audio-driven. The GitHub README
  (`8ca0f753181ec972eb6eff8455638f0878a74317`) now claims Pro runs at 30.6 FPS
  on **one RTX 5090** with `FLASHHEAD_LOSSY_ACCEL=1` (20.2 FPS without), and Lite
  at 96 FPS or 3 concurrent real-time streams on a 4090; the Hugging Face card
  is older (Pro real-time only on two 5090s) [13 GitHub README:18-24; HF
  README:26-27]. Vendor numbers, unreproduced.
- **What SparkLive implements.** Only **Lite**, quantised NVFP4, with TensorRT
  engines for the wav2vec2 audio encoder and the LTX VAE, built for GB10; 424 ms
  per 24-frame chunk (285 ms diffusion, 139 ms decode) [12 README:24-40;
  2 README:166]. SparkLive adds what upstream lacks: an avatar bank (portrait
  plus filmed idle/gesture clips), idle scheduling, WebRTC/WebSocket transport,
  and `play_pcm` to drive lips from any PCM [2 docs/API.md:14,23,27].
- **Inputs/outputs.** In: a 512×512 portrait anchor (`/v1/live/encode_anchor`)
  and audio. Out: 25 fps frames, paired with 44.1 kHz PCM
  (`[0x03][seq][flags][pcm_len][pcm][jpeg]`) or H.264+Opus over WebRTC [2
  docs/API.md:14,27].
- **Licence is the crux.** Lite requires the LTX-Video 0.9 VAE under RAIL-M,
  limited to "academic or research purposes only", while Pro uses the Wan VAE and
  is stated to be Apache-2.0 end to end [12 LICENSE.md:39; 13 HF README:166-175].
  This is the single most valuable fact for Sodalis: a licence-clean
  *commercial* path may exist via Pro, and it is real-time only on top-end
  consumer GPUs (and then with a "slight loss in visual quality" per the
  vendor). Enntity's NVFP4/TensorRT work covers Lite only.
- **Dutch.** The audio encoder is `facebook/wav2vec2-base-960h`, trained on
  English LibriSpeech [12 README:28; HF model card]. Whether its features drive
  Dutch visemes well is **unmeasured**; the same applies to upstream training
  data (VividHead, CC BY 4.0 per its dataset metadata; language mix not checked).
- **Opportunity.** Use as a *face-only* presenter driven by Sodalis' own TTS
  audio (`play_pcm` in SparkLive, or direct upstream inference), keeping
  Dutch TTS, memory and tools untouched. Tradeoffs: no mesh, so `setViseme`,
  `lookAt` and `playGesture` have no equivalent; one portrait identity; a
  second device or GPU; face data leaves the Mac if remote.

### Mac feasibility and FlashHead memory

Short answer: the *Glitter/SparkLive pack* needs a Spark; the *model* does not.
Memory capacity on a 128 GB Apple Silicon Mac is not expected to be the
blocker; what is missing is a validated runtime and any Apple speed measurement. Facts are marked **[source]**, our reasoning
**[estimate]**; nothing below was run on a Mac in this evaluation.

**Why the Spark pack does not run on the Mac.** The Enntity Lite pack is
NVFP4 plus TensorRT engines for GB10 ([12]; [2 README:84-91]). Those are NVIDIA
artefacts, so memory size is irrelevant: 128 GB of unified memory on the Mac
does not make FP4/TensorRT engines loadable. **[source]**

**Memory required.**

| Item | Evidence |
|---|---|
| Weights, upstream bf16 DiT | `Model_Lite` 6.11 GB, `Model_Pro` 6.03 GB safetensors; LTX VAE 1.68 GB (Lite), Wan 2.1 VAE 0.51 GB (Pro); wav2vec2-base-960h 0.38 GB (`model.safetensors`) **[source: HF file-tree API, `Soul-AILab/SoulX-FlashHead-1_3B` and `facebook/wav2vec2-base-960h`]** |
| Lite total weights | about 6.1 + 1.7 + 0.4 = 8.2 GB; Pro about 6.9 GB **[estimate: sum of the sizes above]** |
| Lite peak VRAM, measured | audio.cpp port (GGUF Q8, CUDA, RTX 5090, 42 s clip, 512x512): 8.9 GiB peak, 5.0 GiB with cuDNN conv3d; its docs say 9,152 to 5,168 MiB; warm RTF 0.490 / 0.215 **[source: upstream issue #85; audio.cpp `docs/models/soulx_flashhead.md`]**. This is the only peak figure found; it is a third-party quantised port on CUDA, not upstream PyTorch and not Apple |
| Pro / upstream PyTorch peak | No official peak-VRAM figure found in the README, model card or issues **[gap]**. Expect low tens of GB at most (weights about 7 GB plus activations) **[estimate]** |
| SparkLive Lite pack | Not separable: the 25 GiB "smallest avatar profile" and the 43/61 GiB defaults cover the whole stack (voice, STT, video, scorer), not FlashHead alone [2 README:31,84-91]. FlashHead alone is far below that |
| Community Mac README | "needs ~4-6 GB RAM on Mac": unmeasured claim, below the weight sizes above, so unreliable **[source: manmastersg README]** |

GPU vs shared: on a Mac, GPU and CPU share one unified pool. **Measured on this
Mac with a Metal query:** Apple M4 Max, 40-core
GPU, unified memory, `recommendedMaxWorkingSetSize` = 120 GiB. That is far above
the roughly 7-10 GiB FlashHead weights and the one measured Lite peak, so memory
capacity is not expected to be the blocker **[measured fact + estimate]**. Fit
says nothing about speed: **no FlashHead benchmark on any Apple chip was found**,
so whether real time (25 FPS) is reachable on this M4 Max is **unknown**.

**Speed evidence (vendor-reported or third-party, none on Apple).**
Upstream README: Lite 96 FPS or 3 concurrent real-time streams on one RTX 4090;
Pro 30.6 FPS on one RTX 5090 with `FLASHHEAD_LOSSY_ACCEL=1` (20.2 FPS without);
its inference notes also say Pro real time needs two 5090s with SageAttention
[13 GitHub README, Highlights and Inference]. Open issues #13/#18 report about
25 FPS for Lite on a 4090, so the numbers are contested. Spark: 24 frames in
424 ms, vendor-measured [2 README]. audio.cpp Lite Q8, 512x512, 4 steps:
RTX 5090 CUDA warm RTF 0.490 (GGML VAE) / 0.215 (cuDNN); Vulkan/GGML warm RTF
0.673 (PR #1167, GPU not stated in the lines I read). RTF below 1 is faster than
real time. No Mac figure exists, so no Apple-versus-NVIDIA comparison is made.

**What is NVIDIA-specific upstream.** `requirements.txt` pins `xformers==0.0.31`,
`xfuser`, `nvidia-nccl-cu12`, `flash_attn==2.8.0.post2` (README step 4);
README installs PyTorch from the cu128 index. `fused_rmsnorm_rope.py` is a
Triton kernel; `fp8_gemm.py` uses vLLM's `Fp8LinearOp` and CUDA weights;
`usp_device.py` uses NCCL/`cuda:N` for multi-GPU **[source: upstream repo files,
`main`]**. The core DiT/VAE are ordinary PyTorch modules, and the Lite/Pro
paths include a non-FP8 route, so a port is mostly replacing attention
kernels and device selection **[estimate]**. Risks: Conv3D performance on MPS
(audio.cpp itself shows cuDNN conv3d halves VRAM/time on CUDA, so the VAE is
the hot spot), fp16/bf16 correctness on MPS, and per-chunk latency.

**Existing Apple paths: claimed support versus verified results.**
1. **`manmastersg/soulX-flashhead-local`** (community PyTorch MPS port;
   Apache-2.0; 4 stars; commits 2026-07-12 to 2026-07-17; no GitHub issues).
   *Claimed:* "Lite & Pro models"; runs on MPS. *What the code shows:* the
   repo is a patched copy of upstream with `--model_type pro|lite` retained in
   `generate_video.py`, and a Gradio app that picks `mps` when available,
   downcasts float64 to float32, patches `torch.cuda.synchronize` to
   `torch.mps.synchronize`, disables `torch.compile`, and sets SDPA attention
   `[source: README and gradio_app.py:27-100]`. `setup.sh` downloads the full
   `Soul-AILab/SoulX-FlashHead-1_3B` repo (both variants) plus wav2vec2.
   *Not shown:* any run log, FPS, RTF, memory figure, screenshot or
   per-variant result; the README only says slow inference "is expected on
   MPS". `generate_video.py` still calls `torch.cuda.synchronize()` (lines
   144-190), so that CLI path appears CUDA-only; the MPS patches are in
   `gradio_app.py`. Its streaming Gradio app is unchecked. Verdict: Pro and Lite
   are **selectable in code, with no verified result for either**. This
   replaces my earlier mixed statement that Pro "has no Mac port": more
   precisely, no *verified* Pro Mac result exists.
2. **`0xShug0/audio.cpp`** (Apache-2.0 code). FlashHead Lite GGUF (Q8 2.85 GB,
   BF16 4.27 GB) with offline and streaming modes. *Model-specific Metal
   evidence:* PR #1169 (merged/closed 2026-11) adds a Metal `IM2COL_3D` kernel
   because generic Conv3D graphs "fail Metal backend validation"; the author
   validated on an **Apple M4 Pro** that SoulX-FlashHead Q8 default-plan
   512x512 generation succeeds, repeatability/streaming/resolution-switch tests
   pass, and 64x64 output is byte-identical to a Metal direct-convolution
   reference; "full-resolution legacy numerical parity was not measured". **No
   Metal RTF, FPS, memory or visual-quality figure was reported**, and the
   published FlashHead docs/demo list CUDA and Vulkan numbers only. The same
   docs say Pro "has also been executed from normalized source weights" (backend
   not stated) and that its Wan VAE passes a forced-latent comparison; only Lite
   GGUFs are published. Verdict: Lite runs on Metal per the author, speed
   unknown; Pro is not packaged. All from the PR text; not reproduced.
3. **MLX**: no FlashHead MLX port found (GitHub search for flashhead with
   mlx/mps/mac/apple) **[gap]**.
4. Upstream has no Apple support; issue #64 (TensorRT) is open.

**Work needed (estimate).** Cheapest next step, still unrun: try audio.cpp
(Metal build, Lite Q8) and, separately, the community MPS app on this M4 Max with
one approved portrait and the Dutch Phonon WAV; record first-chunk latency, warm
RTF per 24-frame chunk, peak memory, and a visual check. Then decide. A
first-party PyTorch port (device abstraction, SDPA, drop Triton/FP8, streaming
wrapper, MPS numerical checks) is a larger project; days to weeks is a guess.
Conclusion: a Spark is **not required for the model to fit or, per the audio.cpp
author, to run Lite on Metal**, but real-time speed on a Mac is unproven and
Glitter's avatar bank, idle scheduling and WebRTC transport would not come with
it.

**Licensing.** Unchanged by the platform. Lite uses the LTX-Video 0.9 VAE
under RAIL-M (research only); Pro uses the Wan VAE and is stated to be
Apache-2.0. The upstream weights folder has no LICENSE file and issues #86 (is
1_3B Pro/Lite Apache-2.0 for commercial use?) and #88 (is Lite commercial-OK?)
are open without a maintainer answer at the time of checking (2026-12-14)
**[source: GitHub issues]**. The audio.cpp GGUF is a derived Lite model and
inherits the Lite VAE terms **[estimate]**. Running Lite on a Mac is therefore
still research-only; Pro is the commercial candidate but has no published Mac
result or GGUF and unmeasured Mac compute needs.

### Lite, Pro and audio.cpp follow-up

Lite is named for lower inference cost, not smaller checkpoint files. Both
variants have 30 transformer layers, width 1536 and 12 heads, but their
different video VAEs and patch configurations give Pro a finer token grid:
for equal output dimensions, roughly twice the density in time and in each
spatial dimension. This is a geometric comparison, not a measured FLOP or
speed ratio. See the [Lite configuration](https://huggingface.co/Soul-AILab/SoulX-FlashHead-1_3B/blob/main/Model_Lite/config.json)
and [Pro configuration](https://huggingface.co/Soul-AILab/SoulX-FlashHead-1_3B/blob/main/Model_Pro/config.json).
Licensing follows each VAE's terms rather than performance: Lite uses the
research-only LTX VAE; Pro uses the Wan VAE, which upstream describes as
Apache-2.0. Visual quality and speed on the same hardware remain unmeasured.

At audio.cpp revision [`2fbd1e2c7312`](https://github.com/0xShug0/audio.cpp/commit/2fbd1e2c7312),
the following were documented before the isolated speech experiment below:

- The inspected Sodalis speech container is configured for **Cohere Transcribe
  2 Nano through oMLX** and Phonon TTS. On 2026-12-15 its configured oMLX
  endpoint was not listening; configuration alone does not establish a working
  STT engine. Sodalis's [earlier probe](stt-providers.md#cohere-transcribe-2-nano-local-omlx-probe-2026-12-11)
  found the existing oMLX 0.8.5 installation did not support the model; a
  temporary server with newer mlx-audio did. audio.cpp supports
  [Cohere Transcribe 2 Nano](https://github.com/0xShug0/audio.cpp/blob/2fbd1e2c7312/docs/models/cohere_asr2.md)
  and Dutch using a separate GGUF conversion. Its streaming mode uses noncausal
  windows; optional 0.5-second provisional updates may revise text. Comparative
  accuracy, latency and cancellation versus the MLX checkpoint are unmeasured.
- The portable default
  [Parakeet TDT v3](https://github.com/0xShug0/audio.cpp/blob/2fbd1e2c7312/docs/models/parakeet_tdt.md)
  is also supported through different converted weights; equivalence to
  Sodalis's sherpa-onnx version is unverified.
- Its [Phonon implementation](https://github.com/0xShug0/audio.cpp/blob/2fbd1e2c7312/docs/models/gradium_phonon.md)
  supports English 31M and French/multilingual 40M, but neither a Dutch 40M
  package nor Dutch validation is documented upstream. The Dutch checkpoint
  worked in the isolated test below; its weights remain CC BY-NC 4.0.
- audio.cpp supports streaming FlashHead Lite and reports Pro execution from
  normalized source weights, but publishes only a Lite GGUF and has no
  verified Pro Mac performance result. Its
  [server](https://github.com/0xShug0/audio.cpp/blob/2fbd1e2c7312/app/server/api.md)
  has speech endpoints but no built-in authentication. Matching endpoint
  names do not establish compatibility with Sodalis's payloads, streaming,
  cancellation or rate handling.

### Dutch audio.cpp experiment on Apple Silicon

On 2026-12-15, an isolated experiment on the M4 Max used the official
[audio.cpp v0.9.8-mr3-acemusic Metal release](https://github.com/0xShug0/audio.cpp/releases/tag/v0.9.8-mr3-acemusic)
(binary commit `d6b1e19f`), with [Cohere Nano Q8](https://huggingface.co/audio-cpp/audio.cpp-gguf/tree/f05ebc0b19ecfb87f4e13c9727143e7f383d9da4/Cohere-Transcribe-2-GGUF)
and the gated [Dutch Phonon 40M](https://huggingface.co/gradium/phonon-40m-nl/tree/327dae12de9b8e6669f9a78ef0df08f13dc55b1d)
original safetensors, config and tokenizer. The existing Gradium `model.q8.gguf`
was **not** loadable: audio.cpp rejected a tensor name exceeding its GGUF
limit. Access to the original files was available through the existing
Phonon container's authorization; no credential was written to the experiment.
The installed Command Line Tools lacked `metal` and `metallib`, so the official
prebuilt release was used instead of a local Metal build.

- Cohere transcribed a 6.72-second Dutch Phonon sample correctly apart from
  punctuation; the CLI reported 629 ms session wall time and approximately
  719 MiB peak physical footprint for that run.
- Dutch Phonon generated a 3.12-second sentence with Eva; the CLI reported
  529 ms wall time and approximately 524 MiB peak physical footprint.
  Cohere recognized that output, with “Mac” capitalized as “MAC.”
  These isolated single-run figures are not end-to-end or cold-start benchmarks.
- The server returned WAV audio for all six locally cached voices: Eva,
  Ingrid, Annemiek, Thijs, Rutger and Maarten. Only the Eva sample was
  transcribed as an intelligibility check; the others were not listener-rated.
- The local browser path was exercised using a synthetic microphone stream,
  yielding a partial transcript and generated audio. A physical microphone,
  real-user speech accuracy, playback quality and interruption have not been
  verified. The experiment is push-to-talk, not low-latency streaming.

The [local setup](../development-stack.md#isolated-dutch-audiocpp-experiment-macos)
keeps the existing Sodalis services untouched. It runs both models in one
audio.cpp process behind a private Unix socket and exposes only the narrow
experimental UI on loopback. This demonstrates that one inference framework
can run these two models on this Mac, not that it is ready to replace the
production speech stack. Dutch Phonon is noncommercial under CC BY-NC 4.0;
its weights and voice assets must remain local.

On the same Mac, FlashHead Lite Q8 generated a 512 × 512 Mira video from
3.12 seconds of Phonon speech in 24.26 seconds of reported session wall
time, with approximately 4.1 GiB peak physical footprint. The four 24-frame
chunks took 5.34–5.81 seconds each; 24 frames represent 0.96 seconds at
25 fps. A separate 192 × 192, one-second probe took 1.17 and 1.41 seconds
for two padded chunks, still slower than real time. These are isolated
offline runs, not live-stream or concurrency benchmarks.

For one 512-pixel chunk, audio.cpp's timers reported roughly 2.29 seconds
for VAE decoding, 1.76 seconds for four DiT steps, 0.74 seconds for colour
correction and 0.57 seconds for VAE motion encoding, within 5.39 seconds
total. The weights and graphs were placed on the M4 Max Metal device; this
is not simply a CPU-only run. The Spark measurement used a different
implementation and precision—Glitter, TensorRT and NVFP4 rather than
audio.cpp, Metal and Q8—so it cannot isolate a hardware difference. Unified
memory capacity alone does not determine the throughput of these particular
GPU kernels. A matched-model comparison and profiling are needed to identify
how much of the gap is due to the runtime, numerical precision or hardware.

#### Follow-up: Apple MPS runtime, 15 December 2026

The community MPS port at
[`e7dc9cb`](https://github.com/manmastersg/soulX-flashhead-local/tree/e7dc9cbe563684b97670f66d19dcf8d2aa2c9045)
was tested locally with the original Lite weights, BF16, and the same synthetic
Mira portrait and Dutch speech. Its checkout was missing its LTX decoder source;
the missing directory was supplied from
[upstream `8ca0f75`](https://github.com/Soul-AILab/SoulX-FlashHead/tree/8ca0f753181ec972eb6eff8455638f0878a74317).
The test ran offline, without the port's public-sharing Gradio UI. The
weights and the port remain separate from Sodalis and inherit their own terms.

| Model output | Steps | Measured warm chunk time | Result |
|---|---:|---:|---|
| 512 × 512 | 4 | 2.19–2.22 s | Better appearance, but slower than 0.96 s playback |
| 320 × 384 | 2 | 0.81 s average over 11 chunks | Faster than playback; visible loss of detail and intermittent facial distortion |
| 256 × 352 | 4 | 0.883 s average, 0.886 s maximum over 11 chunks | Faster than playback with better temporal quality than the two-step candidate, but visibly softer than 512px and little headroom |
| 192 × 512 | 4 | 0.943 s average, 0.946 s maximum over 11 chunks | Preserves full vertical detail but gives a very narrow portrait and only 14–17 ms headroom |
| 192 × 512, compiled denoiser | 4 | 0.864 s average, 0.867 s maximum over 11 chunks | Better component headroom, but still narrow and untested with a real assistant |
| 512 × 512, compiled denoiser | 4 | 2.001–2.019 s over 2 warm chunks | Full-size output remains more than twice the playback deadline |

The longer runs used an 11.52-second audio clip made by repeating the same
synthetic speech, with the first chunk excluded from the warm averages. The
measured code includes audio encoding and video generation, not streaming
delivery, browser display, simultaneous Sodalis models or long-term stability.
The model was loaded afresh and the complete 256 × 352 run, including video
encoding, took about 13 seconds. Thus these are **component throughput
measurements**, not evidence of an interactive real-time assistant. A
512px VAE-only synthetic-latent probe took approximately 0.60 seconds warm
on MPS versus approximately 2.3 seconds in the prior audio.cpp run; these
use different implementations and precisions, so this is not a controlled
hardware comparison.

The compiled rows wrap the port's denoiser with `torch.compile`; the test does
not establish that every operation was compiled. PyTorch warned that complex
operators lack Inductor code generation. First-chunk generation took 40.5 s
on the initial narrow test, 19.2 s on a later narrow process, and 43.2 s on the
first full-size test; these costs make cold starts unsuitable for conversation.
The benchmarks were separate local runs, not a controlled statistical study.
Removing GPU synchronization and caching rotary position embeddings did not
improve the narrow benchmark. Upstream's newer Pro acceleration uses CUDA
FP8 GEMM, Triton fused RMSNorm/RoPE and cuDNN; those implementations are not
directly portable to Metal. The compiled narrow result is promising only for
further research: startup, real speech streaming, concurrency, visual quality
and long-term stability still need measurement, and the user preferred quality
over the visibly degraded fast modes.

The local page can render a synchronized MP4 of the selected generated
speech with Mira. This waits for the full offline render. audio.cpp also
documents [streaming FlashHead chunks](https://github.com/0xShug0/audio.cpp/blob/2fbd1e2c7312/docs/models/soulx_flashhead.md#server-streaming),
but chunk delivery alone cannot make the measured 512-pixel Mac path keep
up with real-time playback. The earlier Spark test's 95.7 generated fps was
an offline GPU measurement, not an end-to-end live latency result.

The user reported that Phonon worked very well and Cohere performed well
but misrecognized “Sodalis” in one Dutch utterance. This is individual
feedback, not a corpus accuracy result; the experiment now permits editing
the transcript before trying multiple voices. FlashHead Lite remains
research-use-only because of its LTX VAE; Mira is an Enntity synthetic
starter portrait under CC BY 4.0.

The [community MPS port](https://github.com/manmastersg/soulX-flashhead-local/commit/e7dc9cbe5636)
last changed on 2026-07-17; the later
[upstream changes](https://github.com/Soul-AILab/SoulX-FlashHead/compare/9bc03de06bb0...8ca0f753181e)
include both general changes and CUDA-specific optimizations. Porting the
latter to Metal is not a straightforward merge. The port's CLI still calls
CUDA synchronization, so test its MPS path rather than assuming either
variant works unchanged.

The separate [LiveAvatar evaluation](liveavatar-performance.md) compares the
alternative and the current audio.cpp Metal limitation. The
[Apple Silicon acceleration evaluation](flashhead-mac-acceleration.md)
examines upstream ideas, Metal kernels and low-bit quantization. Selective
audio.cpp Q4 reduced memory but was not faster, and an experimental fused
Metal kernel gave a small improvement without reaching real time.

### Changing the portrait

SparkLive's [avatar builder](https://github.com/Enntity/sparklive/blob/264c3b7bd6039996eb724e21168c18b6e6c3c37e/studio/builder.py)
accepts a supplied portrait, crops it to 512×512 and asks the running engine
to encode the anchor. Its minimal bank contains that anchor and no idle clips;
all moods initially use the same portrait. This image-to-anchor step does not
itself require Qwen-Image or LTX. For example, a properly licensed synthetic
short-haired portrait could be used instead of Mira. This path has been
inspected in source but not tested; behaviour between utterances with an empty
clip bank is unknown.

The [studio and CLI](https://github.com/Enntity/sparklive/blob/264c3b7bd6039996eb724e21168c18b6e6c3c37e/docs/AVATAR_STUDIO.md)
can also build an avatar with an uploaded image and voice reference, register
it with the engine, and optionally generate idle clips with a motion model.
Omitting the voice reference uses Drama 3 to generate a voice; supplying one
does not establish that the shipped full engine can run without Drama 3.
The advertised `avatar-only` profile does not build avatars, so whether this
creation workflow works with that profile is unverified. In contrast,
Sodalis-supplied PCM is a promising face-only route, but registration and
playback without a Drama voice reference remain untested. User-supplied clips
are another way to provide idle motion without LTX. Respect portrait and voice
likeness rights; the screenshot does not establish permission to reuse Pixel.

### LTX-2.5 (avatar clip generation)

- **Public variants.** Upstream `Lightricks/LTX-2.5`
  (`69ecadd4932572caf956135d41cbcdbd697aa442`, gated "auto", i.e. accept terms):
  dev and distilled 22B transformers in bf16, int8 and NVFP4, Gemma 4 12B text
  encoder, audio and video VAEs; language tags en, de, es, fr, ja, ko, zh, it,
  pt (**no Dutch**) [14 HF API]. The SparkLive pack is a **distilled 22B NVFP4
  conversion** plus Gemma 4 encoder and TensorRT VAEs at 512×512, whose VAEs
  Enntity says were exported from LTX-2.3 weights "identical" to LTX-2.5's (not
  verified here) [14 pack README:24-37, NOTICE].
- **What SparkLive actually does with it.** It films an avatar's idle/gesture
  clips from the portrait at build time (4.8 s = 120 frames per clip; rest clips
  192 frames; 18 clips for about 6 minutes; "9 to 12 s" per 4.8 s clip),
  with prompts that name only small motions and a tone-matching and quality
  check to avoid held photographs [2 README:65-67; studio/motions.py:45-90;
  14 pack README:39-41]. The motions file also contains an optional "open-ended
  video" composer. None of the public sources show LTX generating frames live.
  Whether Pixel does so is unknown (see Post claims).
- **Constraints.** GB10 TensorRT engines; 22B model; revenue threshold and the
  end-user-interaction clause above. For an entity at or above USD 10M revenue,
  **even a pilot with older adults interacting with LTX-generated clips is
  arguably outside the narrow testing carve-out** (clause 2.2(b)); this
  reading needs legal confirmation.
- **Dutch.** Not applicable for silent idle clips; LTX can also generate audio,
  which SparkLive does not use for speech, so no Dutch statement applies.
- **Opportunity.** Offline, one-off generation of a household's calm idle
  loops from an approved, consented or synthetic portrait; Sodalis stores the
  clips as ordinary assets and needs no live LTX. Tradeoff: needs Spark-class
  hardware once per avatar, clip-seam/flicker risk (SparkLive itself documents
  exposure drift and camera push-in [2 docs/AVATAR_STUDIO.md:32; studio/motions.py:73-75]), and the same
  licensing for the clips' *generation*. A hand-authored or licensed loop
  achieves the same outcome without the dependency and is the baseline to beat.

### SparkScore (d3-ultra scorer)

- **Public variants.** "SparkScore" is Enntity's name for
  `vllm-sr/d3-ultra` (Apache-2.0, 26.09B parameters including a 0.46B vision
  encoder, 131,072-token context, released 2026-10-26) at revision
  `3ac9ff15579ca9193a0d44f4fa9056f2ea62731d`; the pack
  `Enntity/d3-ultra-NVFP4-Sparkle` is an NVFP4 conversion with a 17.2 GB
  weights file (`sparkle.json`), GB10-targeted and not tied to TensorRT [15 HF
  README:19-32; pack README:7-28]. A 26B model in bf16 is about 52 GB of
  weights by arithmetic (not a measured figure).
- **Interface, native versus HTTP.** Upstream d3-ultra is a model with a
  `decide`-style Python API accepting typed questions: choice, noul (yes/no),
  score, plus box and track [15 HF README:36-40,86-132]. SparkLive's Glitter
  engine exposes it as `POST /v1/systemone` and accepts only `noul`, `choice`
  and `score`; **`box` is explicitly rejected** [16 server.cpp:1396-1402]. It
  returns `{answers:{key:{type, noul | choice+confidence+probabilities |
  score+legend+probabilities}}, usage:{input_tokens}}` [16 server.cpp:1578-1612].
  Sodalis' `SystemOneHttpGate` sends `{model, state, questions:{key:{type:
  "noul"|"choice", instructions, criteria}}}` and reads `noul` or
  `choice`+`probabilities` and `usage.input_tokens`
  (`packages/memory/src/SystemOneHttpGate.ts:55-94`). **The wire shapes match by
  source inspection** (SparkLive's own call uses the same keys,
  `bridge/call_session.py:379-405`), so the gate should work against Glitter
  with `model: "sparkscore-d3"` — but this was never executed, and Glitter
  is unauthenticated. "Model compatibility" and "HTTP compatibility" are
  different questions: the first requires a d3-ultra runtime (Glitter on GB10
  or upstream on a big GPU), and the second still needs an end-to-end test.
- **What SparkLive uses it for.** A tone/voice-register choice per turn
  (0.35 s timeout) and a camera percept (presence, emotion, attention, 1.5 s
  timeout), plus a 5-level `energy` score question normalised to 0..1 [2
  bridge/call_session.py:375-425,470-495; bridge/embodiment.py:212-221,630-637].
  That is opportunistic avatar styling, not memory or safety gating.
- **Sodalis context.** The production memory gate is `LlmDecisionGate` via an
  OpenAI-compatible client (or pass-through);
  `SystemOneHttpGate` is selected only by the evaluation config
  (`apps/server/src/assistant/memoryConfig.ts:107-118`, `packages/memory/eval/config.ts`).
  The earlier Dutch evaluation tested **Vela-2.0-0.3B and d3-edge, not d3-ultra**:
  Vela reached AUC 0.31 and d3-edge 0.71 on `memory_worthy` against 0.998 for the
  current gemma4 gate, and `d3-nano` did not fit in 8 GiB [memory.md:256-285].
  Larger d3-ultra is untested; neither the upstream nor the pack card states
  Dutch support or Dutch evaluation.
- **Opportunity.** Highest value per effort: (a) test the existing gate
  against a SparkScore-compatible endpoint on the same Dutch labels; (b) use
  `arousal`/mood scoring on Dutch utterances to drive `AvatarAffect` (one more
  consumer of the same interface). Tradeoffs: a 26B GPU model for a scoring job
  that a smaller LLM currently does at AUC 0.998; latency 173–179 ms is vendor-measured
  with six models resident [2 README:168].

## Corrections to the first version

- "The avatar visuals in the screenshot are generated video" was overstated; the
  *public repo's* design is generated video, and a screenshot cannot prove the
  path. Pixel may differ from the public repo; LTX use in Pixel is unverified.
- "Proven benefit" for idle clips and energy: removed; unmeasured.
- A new "energy" scalar and a new barge-in contract were proposed; Sodalis already
  has `AvatarAffect.arousal` [6] and `SpeechPlaybackController` interruption with a
  `cancellation-to-silence` metric.
- "No hosted TTS" for Drama 3 and "Check" for LTX/Parakeet/SparkScore "Fine" were
  summaries; replaced with the licence-text findings above.
- "No model cards or licence texts were opened" is no longer true for four
  components; it remains true for Qwen-Image, Parakeet, Qwen4 and Qwen3-Embedding.

## Analysis

- Sodalis renders a **GLB avatar** driven by visemes, expressions and gestures
  through `AvatarController` [6]. The TTS contract supports viseme and word
  timings [7], but the current desktop speech playback uses audio amplitude
  to drive open-mouth/silence visemes and uses word timings for highlighting
  (`apps/desktop/src/avatar/SpeechPlaybackController.ts`,
  `AmplitudeLipSyncAdapter.ts`). A video avatar has no mesh, so `setViseme`, `lookAt`, and `playGesture`
  do not map; the integration is a new presentation, not an adapter swap. ADR 0004
  already separates behaviour, rendering and asset approval [8], which is the
  right seam.
- Hosting a Spark is an extra, costly device, whereas Sodalis targets
  household companions; a remote GPU also moves face/voice data off the
  device (privacy review needed).
- Pre-filmed idle/gesture clips and an arousal-like scalar are cheap ideas, but
  their benefit is **unmeasured** by Sodalis; SparkLive reports no user
  study. The scalar already exists in Sodalis as `AvatarAffect.arousal`
  (0..1, clamped in `normalizeAvatarAffect`) [6]. SparkLive's "energy" is
  likewise a 0..1 value derived from a 5-level score question, then used to
  pace idle accents [2 docs/API.md:19; bridge/embodiment.py:212-221,630-637].
  Do not add a second scalar; map `arousal` to the video avatar's `energy`.
- **Interruption already exists.** `SpeechPlaybackController` stops scheduled
  audio, aborts synthesis, and measures `cancellation-to-silence` latency
  (`apps/desktop/src/avatar/SpeechPlaybackController.ts:25,340-356,540-545`;
  test "stops scheduled audio and aborts synthesis on interruption",
  `SpeechPlaybackController.test.ts:250`). A video avatar needs the same
  contract extended to flush video, not a new barge-in concept.

## Prioritised improvements for Sodalis

1. **Decide scope first (cheap, no code):** record a decision whether a
   non-GLB photoreal mode is in scope, given model-specific licences; add it to
   the future-work index. Owner decision needed.
2. **Add a presentation-agnostic "video avatar" seam** in `@sodalis/avatar`:
   a controller variant taking audio + affect events and exposing
   speak/interrupt/gesture, no viseme dependence. Keeps ADR 0004 intact. Needs
   behaviour tests per AGENTS.md.
3. **Extend the existing interruption contract to video** (flush audio *and*
   video within a stated budget). `SpeechPlaybackController` already measures
   `cancellation-to-silence`; add the equivalent video-flush metric to the
   PoC. SparkLive's <30 ms flush is a vendor target, not a Sodalis claim.
4. **Map `AvatarAffect.arousal` to idle pacing** (GLB or video). No new scalar
   is needed; schedule idle accents from the existing field and measure whether
   it changes perceived liveliness.
5. **Time-boxed spike (only after 1, with explicit consent and a Spark):**
   point `/v1/live/play_pcm` at Sodalis' own TTS output and measure Dutch
   lip-sync quality, first-frame latency, and memory; keep it off CI and behind
   a suitably secured Sodalis service boundary.
6. **Do not copy** SparkLive's all-in-one process model or cloud key handling.
   Evaluate LTX separately for offline clips rather than adopting it by default.

## Phased local proof-of-concept options

Each phase has a stop condition so a failure ends the effort cheaply. Hardware
is stated per phase; none requires a cloud inference call. Except for the
isolated Lite benchmark and short Dutch recording above, these phases have not
been run.
"Existing gates" refer to Sodalis' own evaluation conventions
([TTS gates](tts-providers.md): median synthesis ≤ 1.5 s and corpus WER ≤ 10%
over 50 Dutch clips, scored with Parakeet).

| Phase | Hardware | What to do | Measure | Stop if |
| --- | --- | --- | --- | --- |
| 0. Seams, no models | Mac, CI-safe | Contract tests that a mock `/v1/systemone` server returning Glitter's documented shape [16 server.cpp:1578-1612] satisfies `SystemOneHttpGate` (choice, noul; `score` is outside the gate's types); sketch a video-avatar port taking audio + `AvatarAffect` and exposing speak/interrupt, with a mock implementation; extend interruption tests to a video flush | Tests pass; flush latency of the mock | The port needs viseme data (then it is not a clean seam) |
| 1. SparkScore | Any host that can serve d3-ultra or a SparkScore-compatible endpoint (GB10 via Glitter, or a GPU running upstream `transformers`); smaller `d3-edge` as a control | Run the existing Dutch memory-gate labels (241 turns, 120 worthy) through `SystemOneHttpGate`; add ~50 hand-labelled Dutch utterances for a 5-level arousal question | AUC and best P/R of `memory_worthy` against 0.998 (gemma4 gate); correlation of the arousal answer with labels; latency per call; memory use | AUC < 0.9 on Dutch for memory, or arousal agreement not better than the existing `AvatarAffect` source |
| 2. FlashHead, face only | One NVIDIA workstation (RTX 4090/5090-class) running upstream FlashHead, both Pro and Lite, with an approved synthetic portrait | Feed existing Sodalis TTS Dutch clips (the 50-sentence corpus); no SparkLive, no Mac | FPS and first-frame latency; VRAM; lip-sync agreement (a SyncNet-style confidence score) and a blind Dutch-speaker rating against the GLB avatar on the same audio; behaviour on 10-min continuous speech (drift) | Pro cannot reach real time with acceptable quality; Dutch lip-sync rated worse than GLB visemes |
| 3. Drama 3 Dutch | GB10 via SparkLive/Glitter, or GPU running upstream with SGLang-Omni | Run the 50 Dutch sentences; also with a consented reference recording | Median synthesis, RTF, Parakeet WER (note Parakeet is English-labelled; use the same Dutch scorer already used in the TTS evaluation), listener grade, cancellation latency on client abort | WER > 10% or median > 1.5 s; no cancellation |
| 4. LTX-2.5 idle clips | GB10 only (public packs) | Film the rest/idle set once for one approved portrait; compare with a hand-made loop | Seconds per clip; seam/flicker/tone drift score; blind preference vs loop | Clips show drift or held-photo feel; or licence review blocks use |
| 5. Integration spike | Relevant earlier phases pass | Behind the new port and a secured Sodalis service boundary | End-to-end first paired audio+video from Sodalis' own LLM and TTS; interruption to silence; 30-min soak; face/voice data flow review | Any unresolved privacy or licence item |

Recommended order: 0 → 1 (cheapest, directly testable against existing
labels) → 2 (largest visible payoff, and the one place a licence-clean Pro
variant may exist) → 3 → 4. Phase 3 matters only if Drama 3 is wanted *instead
of* the current Dutch TTS, not as a requirement for the face.

## Limitations

- The supplied screenshot cannot establish the
  generation path; X replies and linked threads could not be retrieved. Pixel's
  private runtime may differ from the public repo.
- Enntity Runtime/"Pixel" behaviour is unverifiable; the repo is v0.4.2,
  created 2026-12-07 [2], so it is very young.
- The FlashHead benchmarks cover isolated short Spark and Mac runs, not
  sustained real-time streaming; other externally attributed performance
  numbers are vendor receipts. Licence texts were read for Drama
  3, FlashHead, LTX-2.x and SparkScore but not for Qwen-Image,
  Parakeet or Qwen4; this is not legal advice.

## Open items

- Legal: are TNO and its affiliates above Fish's USD 500k or LTX's USD 10M
  revenue lines, and is a funded pilot with older adults "research" or "end-user"
  use? Plus portrait/likeness consent, GDPR and EU AI Act transparency for a
  photoreal avatar. Not answerable from the licence texts.
- Dutch support for Drama 3 and d3-ultra, and perceptual quality of
  wav2vec2-driven FlashHead lip-sync: unmeasured (phases 1-3).
- Fish Audio: which licence governs `fishaudio/drama-3` (card metadata says
  Research Licence, the file is Community Licence 1.0); whether outputs are
  watermarked.
- FlashHead Pro: confirm the Wan 2.1 VAE licence text and real-time speed on a
  single consumer GPU.
- Whether Glitter's `/v1/systemone` accepts requests without `priority`/`remember`
  (what `SystemOneHttpGate` sends).
- Whether Glitter/FlashHead can run on 64 GB GB10 OEM hardware (stated, unmeasured).
- Licences not read: Parakeet, Qwen-Image, Qwen4/Qwen3-Embedding, Wan VAE.
- Replies on the X thread and the Enntity Runtime release.

## Sources

1. X post: https://x.com/jmacftw/status/2132210107308245131
2. SparkLive repo, pinned `264c3b7bd6039996eb724e21168c18b6e6c3c37e`:
   https://github.com/Enntity/sparklive/blob/264c3b7bd6039996eb724e21168c18b6e6c3c37e/README.md
   (also `docs/API.md`, `docs/AVATAR_STUDIO.md`, `bridge/call_session.py`,
   `bridge/embodiment.py`, `studio/motions.py`, `bin/sparklive`)
3. Glitter engine (Apache-2.0 per GitHub metadata): https://github.com/Enntity/glitter
4. Receipts: https://github.com/Enntity/sparklive/tree/264c3b7bd6039996eb724e21168c18b6e6c3c37e/results
5. NVIDIA DGX Spark: https://www.nvidia.com/en-us/products/workstations/dgx-spark/
6. `packages/avatar/src/index.ts:131-136,189-223`
7. `packages/speech/src/index.ts:168-220`
8. [`docs/adr/0004-avatar-runtime-and-asset-profile.md`](https://github.com/TNO/sodalis/blob/main/docs/adr/0004-avatar-runtime-and-asset-profile.md); `docs/architecture/decisions.md:94-104`
9. Glitter pack pins: https://github.com/Enntity/glitter/blob/7ba5789be6eeefaeb9eee5bf1b9b44e6652178e5/sparkles/catalog.json
10. Drama 3 pack: https://huggingface.co/Enntity/Drama-3-NVFP4-Sparkle/raw/cdc7b3b717a5827ec2516308c3eacbe4ca376261/README.md (also `LICENSE.md`, `NOTICE`)
11. Drama 3 upstream: https://huggingface.co/fishaudio/drama-3/raw/78e5ab79e49aa9a25abe8799eff2c4d73a1c3216/README.md (also `LICENSE`)
12. FlashHead pack: https://huggingface.co/Enntity/SoulX-FlashHead-Lite-NVFP4-Sparkle/raw/2b705586d7687bea353c7740670c2dbb2a1fc956/README.md (also `LICENSE.md`, `NOTICE`)
13. FlashHead upstream: https://huggingface.co/Soul-AILab/SoulX-FlashHead-1_3B/raw/74d81686a7bd750b276ec1ade295bc4077c5868a/README.md; GitHub README at `8ca0f753181ec972eb6eff8455638f0878a74317`; wav2vec2: https://huggingface.co/facebook/wav2vec2-base-960h
14. LTX-2.5 pack: https://huggingface.co/Enntity/LTX-2.5-NVFP4-Sparkle/raw/2d1c3e6f094760b5e7a0bd15b3f894603c9b67ff/README.md; licence reproduced in the pack: https://huggingface.co/Enntity/LTX-2.5-NVFP4-Sparkle/raw/2d1c3e6f094760b5e7a0bd15b3f894603c9b67ff/LICENSE.md; upstream gated licence: https://huggingface.co/Lightricks/LTX-2.5/raw/69ecadd4932572caf956135d41cbcdbd697aa442/LICENSE
15. d3-ultra pack: https://huggingface.co/Enntity/d3-ultra-NVFP4-Sparkle/raw/4922f8d069cc73a270ca409925b441801764b7b3/README.md; upstream https://huggingface.co/vllm-sr/d3-ultra/raw/3ac9ff15579ca9193a0d44f4fa9056f2ea62731d/README.md
16. Glitter SparkScore server: https://github.com/Enntity/glitter/blob/7ba5789be6eeefaeb9eee5bf1b9b44e6652178e5/sparkles/sparkscore/server.cpp
17. Sodalis: `packages/memory/src/SystemOneHttpGate.ts`; `apps/server/src/assistant/memoryConfig.ts:107-118`; `apps/desktop/src/avatar/SpeechPlaybackController.ts` (+ test); `docs/evaluations/memory.md`; `docs/evaluations/tts-providers.md`

Line numbers for [2] refer to the pinned commit. Line numbers cited for
licence and card files ([10]-[15]) were taken from text fetches and may be off by
a few lines; re-check against the pinned URLs before quoting.
