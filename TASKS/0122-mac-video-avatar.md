# 0122 Test faster-than-real-time lip sync on M4 Max

Status: in_progress
Priority: medium
Subsystem: avatar
Depends on: none

## Context

Can Sodalis sustain a speaking video portrait locally alongside the assistant?
Use [the feasibility assessment](../docs/evaluations/mac-video-avatar.md)
for the Mac baseline, Spark comparison and limits. Preserve 512 × 512,
four steps and 25 fps for the reference. Report any changed workload separately.
Keep Lite in an isolated research harness with synthetic or consented inputs.

## Acceptance Criteria

- [x] Benchmark a warm candidate and publish stage times, end-to-end timings,
  variability, output checks and a decision for each attempted variant.
- [ ] Classify sustained playback using the proposed criteria below. Report
  distance to Spark separately and identify differences in timing boundaries.
- [ ] Review paired clips for lip sync, identity, motion and interruption.
  Document which quality compromises, if any, were needed.
- [x] Update the linked evaluation and its index with a go or no-go decision,
  remaining limitations and licensing constraints. A measured no-go is valid.

## Implementation Notes

1. Use the local, git-ignored models/video-avatar/short-hair.png first,
   then Mira and a third portrait. Compare the same Dutch PCM, framing,
   512 px output and timestamps. Keep original portraits local. Check code,
   model and dependency terms. Pin revisions and log power mode and memory.
   Use existing FlashHead clips if available. Rebuilding it is optional.
2. Screen [Ampixa talkinghead](https://github.com/Ampixa/talkinghead)
   with a resident portrait and native Core ML renderer. Measure cold setup,
   warm whole utterances and time to first frame separately. Inspect audio
   context requirements. Feed 200 ms increments without access to future
   speech, carrying motion state across boundaries. Measure required
   lookahead, discontinuities and cancellation. Flag offline-only results.
3. Prototype the portrait-specific renderer described in the
   [assessment](../docs/evaluations/mac-video-avatar.md) if streaming,
   speed or quality falls short. Test a fixed pose first. Reject visible
   pasted lips or implausible teeth before investing in pose coverage.
   Compare [MuseTalk MLX](https://github.com/xocialize/musetalk-mlx)
   as a learned crop alternative if the atlas lacks articulation.
4. Benchmark unpaced production of timestamped frames including audio
   processing, compositing and delivery, excluding deliberate playback
   waits. Measure three warm runs of ≥30 nonoverlapping 24-frame windows.
   Count only newly rendered speech frames. Report native crop size,
   offline preparation, cache size and thermal drift.
5. For viable candidates feed timestamped local speech into a bounded
   playback queue. Run five minutes solo and again with local Sodalis LLM
   and TTS active. Verify local selections before running. Log p50/p95
   service time, queue depth, underruns, dropped frames, audio/video drift,
   first paired output from speech availability and cancellation latency.
   Interrupt mid-word and restart. Discard stale frames and motion state.
   Proposed pass requires mean and p95 <960 ms per 24 new frames, no underruns
   after one chunk of startup buffering, no growing backlog or cumulative
   drift and no stale playback. Report mean ≤800 ms as desirable headroom.
6. Compare shuffled clips against the control across at least three
   portraits, rapid Dutch speech, pauses and visible p/b/m closures.
   Annotate closure offsets against audio and inspect long-run identity
   and flicker. Require no perceptible regression for a quality match.
   Keep raw media and metrics under ignored models/. Document reproduction
   in docs/development-stack.md. Defer product integration.

## Agent Notes

- 2026-12-16 — Planning only. The supplied flashhead-mac-acceleration.md
  describes session-local prototypes absent from this checkout. Locate
  flashhead-metal-study and flashhead-metal-followup before rebuilding.
  FlashHead control now optional. No live runs performed.
- 2026-12-16 — Scope expanded to any local renderer, including a custom
  implementation. Start with Ampixa and the short-haired portrait. The
  original PNG was copied byte-for-byte into ignored local storage.
- 2026-12-16 — Ran native Ampixa with the new portrait and local Piper
  Nathalie audio. The [evaluation](../docs/evaluations/mac-video-avatar.md)
  has short and long timings, first-frame submission, and the offline
  decision. Reproduction is in
  [the development stack guide](../docs/development-stack.md#benchmark-ampixa-video-lip-sync-on-apple-silicon).
  Raw timings and prefix probes are in ignored `models/video-avatar/ampixa-benchmark/`.
  The local `models/video-avatar/short-hair-ampixa.zip` contains the avatar
  portrait, Dutch and English samples, silent idle loop, and a farewell nod
  on the same Dutch speech. The published API takes complete audio files.
  The cumulative 200 ms prefix probe measured how early outputs change with
  added audio, without implementing a continuous stream. Next resume with
  perceptual review and a short-lookahead candidate, then run the sustained
  queue checks if the candidate qualifies.
- 2026-12-16 — The first Dutch clip looked less natural than FlashHead to
  the reviewer. They saw a held smile, little head or eye motion, and mouth
  opening without distinct speech shapes. They also asked about seamless
  transitions between prepared gestures. Kept the original local clip and
  switched the controlled comparison to the supplied closed-mouth portrait
  and Phonon Ingrid (Netherlands Dutch). The comparison inputs are in
  ignored storage under `models/video-avatar/compare/`. Use the same audio
  and portrait for the baselines. Try a separate moving base to test reuse
  of authored gesture clips.
- 2026-12-16 — Completed the paired static and moving-base comparison and
  validated four input-aligned renders. `models/video-avatar/compare/comparison.mp4`
  has labeled FlashHead Lite, MuseTalk still portrait, and MuseTalk moving
  base panels with one shared Ingrid audio track. `ampixa.mp4` is the
  matched control. Review details, stage timing, and follow-up are in
  [the evaluation](../docs/evaluations/mac-video-avatar.md#neutral-portrait-comparison).
  The moving base contains a blink and subtle pose motion. An authored
  hand wave, seamless gesture transitions, and interactive playback remain
  to be tested.
- 2026-12-17 — Started the per-avatar full-frame motion experiment. Use a
  separately generated FlashHead clip for preparation, then reconstruct the
  entire original 213-frame Ingrid clip from tracked motion. This test
  isolates image reconstruction given known motion. Audio-to-motion is a
  separate follow-up. Compare the reconstruction to FlashHead and the
  static neutral portrait, including shoulder contours and sweater texture.
- 2026-12-17 — Ran full-frame reconstruction on the intact holdout.
  The ignored `models/video-avatar/reconstruction/` folder holds the
  prototype, `README.md`, raw metrics, and labeled `comparison.mp4`,
  `comparison-refined.mp4`, and `comparison-neural.mp4`. The sharper warp
  improved texture at lower pixel similarity. The neural correction
  made a negligible difference on this clip. The
  [evaluation](../docs/evaluations/mac-video-avatar.md#full-frame-motion-reconstruction)
  records throughput with known motion. Continue with new holdouts,
  motion prediction from speech, and interactive and concurrent tests.
- 2026-12-17 — Responded to mouth and eye shimmer in experiment 1. Selected
  causal atlas weighting on Ingrid and verified the unchanged variant on
  a separate Eva clip. The
  [evaluation](../docs/evaluations/mac-video-avatar.md#mouth-and-eye-shimmer)
  records quieter temporal residuals, remaining eyelid doubling and
  articulation tradeoffs, and CPU timings. Normal-speed and eye/mouth
  comparisons are in the local reconstruction directory.
- 2026-12-17 — Tested specialized neural decoders for the remaining eye and
  mouth artifacts. The residual decoder produced negligible sharpness
  changes, no temporal improvement, and lower closure recall on both Ingrid
  and Eva. The direct-patch decoder selected zero blend gain for every region
  on the held-out training tail; a four-frame Eva smoke check was identical
  to the causal baseline. No decoder is ready for integration. The attempted
  M4 Max rerun was confounded by host load averaging 15.68 on 16 cores, so a
  clean performance comparison remains open. Findings and reproduction
  commands are in the [consolidated evaluation](../docs/evaluations/mac-video-avatar.md#specialized-eye-and-mouth-neural-decoders).
- 2026-12-17 — Completed full-clip 5 px and 2 px opaque eye-mask trials on
  Ingrid and independent Eva. The wider mask modestly reduced eye error but
  lost sharpness; the smaller mask recovered little sharpness and slightly
  worsened temporal error. The double contour remains visible, so neither
  mask is ready for integration. The clean M4 Max runs stayed above 25 fps
  with precomputed geometry, excluding tracking and speech-to-motion. At that
  point, native 1024 px preparation remained untested and was unlikely to fix
  geometry by itself. See the [evaluation follow-up](../docs/evaluations/mac-video-avatar.md#eye-mask-and-preparation-resolution-follow-up)
  and reproduction commands in the development-stack guide.
- 2026-12-17 — Screened native 1024 × 1024 FlashHead MPS generation on a
  one-chunk Ingrid fixture. It ran, but the 1024-to-512 output was softer in
  the sampled eye and mouth crops and did not preserve the same expression
  timing; the latent-shape change prevents a paired-sample conclusion, so no
  full high-resolution training clip was generated. A high-pass detail
  transfer was also a no-go. Lower eye/mouth atlas donor temperatures modestly
  improved sharpness on Ingrid and Eva, but the combined candidate still shows
  the doubled eyelid and slightly increases low-motion texture error. The
  candidate comparison clips and final no-go/review decision are in the
  [consolidated evaluation](../docs/evaluations/mac-video-avatar.md#eye-mask-and-preparation-resolution-follow-up).
- 2026-12-17 — Traced the doubled eyelid to the open-eyed base portrait
  showing through the fixed eye oval when the target looks down. The local
  causal renderer now extends each eye mask over the warped base eyelid;
  Ingrid and Eva show one eye with about 1% render cost. Eye sharpness drops
  unless the eye donor temperature is lowered; eyes 1 restores it to 84–86%
  of FlashHead with a 5% low-motion texture penalty. Eyelid timing lag near
  Ingrid frame 90 remains open. See the
  [evaluation](../docs/evaluations/mac-video-avatar.md#base-aware-eye-mask).
- 2026-12-17 — Added a rigid iris shift and a face-box detail restore to
  the causal renderer. Eva's last-glance gaze error fell by about a third;
  the rest exceeds the atlas gaze range. Mouth and eye sharpness rose to
  96–99% and 86–88% of FlashHead at 72–82 fps under load. Brow spikes
  follow fast motion and the downward-glance lid blend; that remains open.
  The reviewer still has to choose the eye temperature. See the
  [evaluation](../docs/evaluations/mac-video-avatar.md#gaze-eyebrow-and-skin-detail-follow-up).
- 2026-12-17 — The reviewer kept eye temperature 3.8.
  - **Cause of the doubled lid:** about half of each eye atlas came from
    motion-blurred mid-blink frames. Farthest-point sampling favours them,
    and their textures already contain two lid lines.
  - **Fix:** `clean_eye_atlas.py` rebuilds the eye exemplars from
    steady-lid frames only (`renderer-steady-atlas.npz`). The renderer now
    caps each eye at 16 donors.
  - **Result:** the downward glance shows one lid line, and blinks close
    further. The renderer runs at 82 fps, against 75 before, under the same
    load.
  - See the
    [evaluation](../docs/evaluations/mac-video-avatar.md#steady-lid-eye-atlas).
- 2026-12-17 — Trained a speech-to-motion driver on a FlashHead teacher
  corpus.
  - **Corpus:** 570 Dutch Eva and Ingrid clips, 28 minutes in total, across
    a base set and seven emotion styles. FlashHead Lite rendered them on a
    DGX Spark at 1.27–1.33× real time per clip, using bf16 PyTorch in
    `nvcr.io/nvidia/pytorch:26.11-py3`. The image needs `torchao` removed,
    and FlashHead must run from its own source directory.
  - **Driver:** `driver_tcn.py`, a causal temporal CNN with 80 ms of
    lookahead and an acceleration-matching loss.
  - **Result:** on the held-out clips, lip-opening correlation rose from
    0.62/0.65 (ridge) to 0.82/0.81, and closed-lip recall from 0.23/0.06 to
    0.55/0.59. Jitter stays at or below the teacher's.
  - **Not predicted:** head pose and blinks.
  - See the
    [evaluation](../docs/evaluations/mac-video-avatar.md#speech-to-motion-driver).
- 2026-12-17 — Added `motion_layer.py`.
  - **Layer:** sampled from held-out corpus clips, it adds the teacher's
    head pose, blinks, brows and body motion to the driver output.
  - **Result:** blink rate and head spread now match the teacher, and mouth
    accuracy is unchanged.
  - **Friendly portrait:** built a steady-lid atlas from 847 friendly
    corpus frames. The neutral driver transfers without retraining: opening
    correlation is 0.916 on the friendly portrait and 0.917 on the neutral
    one.
  - **Smile portrait:** the neutral driver transfers worse, with 2.44 px
    opening error. A smile-only driver brings that to 2.11 px, so each
    portrait whose mouth shape differs gets its own driver.
  - **Idle:** FlashHead idles plausibly on near-silent input. Idle
    layers for the three bases use the rest face instead of the driver
    (`motion_layer.py --idle`), because the driver parts the lips on
    silence.
- 2026-12-18 — The layered renders regressed in image quality: eyes
  jumped in blocks and the head outline morphed. The 2026-12-17 checks
  measured landmarks and stills only, which hid it.
  - **Measurement:** `flow_fidelity.py` measures per-region optical-flow
    pop against FlashHead. Raw layer offsets gave 1.6–2× FlashHead's pop.
  - **Cause:** the grafted teacher eye and body residuals carry
    landmark-tracking noise that tears the warp mesh.
  - **Fix:** `motion_layer.py apply` now uses a blink basis for the eyes
    and smooths the head and body (σ = 2 frames). `--raw` keeps the old
    behaviour for comparison.
  - **Result:** pop came within about 10–25% of FlashHead's, but the
    face still slid inside the hair.
  - **Second cause:** the layer applied a head motion from another clip
    to the face points only. `slide_fidelity.py` measured 11–13 px of
    face–hair drift per second, against FlashHead's 4.8.
  - **Second fix:** speech now keeps the driver's own head for all
    points and adds only blink-basis eye offsets. Drift is 3.0–5.8 px
    (at or below FlashHead's on all four portraits). The eye-position
    error from FlashHead halved to 6.5 px RMS.
  - **Vertical shrink:** not a shape change. Face height and aspect match
    FlashHead within 1 px. The driver misses some of FlashHead's head
    nods, so the face sometimes sits higher in the hair. See the
    [evaluation](../docs/evaluations/mac-video-avatar.md#speech-to-motion-driver).
  - **Eye shimmer at blinks** (for example the end of "Kijk" in Eva's
    clip): the steady-lid atlas had almost no half-closed donors, so each
    blink frame swapped to one unrelated donor. `clean_eye_atlas.py
    --blink-donors 48` adds blink-range donors to all three bases; mid-blink
    frames now blend about 4–6 donors instead of 1–2. The sampled-head
    option was removed. See
    [blink donors](../docs/evaluations/mac-video-avatar.md#blink-donors-in-the-eye-atlas).
  - **Cut-off eyebrow** (friendly base, "Heerlijk"): the eye boxes
    clipped the brow band, so a raised brow split along the box edge.
    `clean_eye_atlas.py --brow-boxes` widens the boxes to hold the
    brows and the renderer fades the blend before the edge; render speed
    drops to 50–62 fps. See
    [brow box](../docs/evaluations/mac-video-avatar.md#brow-box-in-the-eye-atlas).
  - **Unseen sentences**: eight new sentences, up to 8.2 s, against
    FlashHead renders of the same audio. Amplitude and sync match the
    teacher; lip-opening correlation drops from 0.92 to 0.83. See
    [unseen sentences](../docs/evaluations/mac-video-avatar.md#unseen-sentences).
  - **Mouth donor step limit**: mouth pop came from abrupt mouth-donor
    switches in the renderer. Limiting the per-frame change in mouth donor
    weights to 0.5 brings unseen mouth pop to 1.30 / 1.38 / 1.80 (FlashHead
    1.39 / 1.40 / 1.61), with a 4–7% softer mouth. See
    [mouth donor step limit](../docs/evaluations/mac-video-avatar.md#mouth-donor-step-limit).
  - **Brows, blinks and styles**: brow amplitude and blink rate are close
    enough to FlashHead's to need no fix. FlashHead's speaking styles change
    brows by under 1 px, so expression offsets must be authored; a
    prototype with fixed brow offsets renders cleanly. See
    [brows, blinks and expression styles](../docs/evaluations/mac-video-avatar.md#brows-blinks-and-expression-styles).

## Proposed avatar pack

This is a plan, not implemented behavior. One pack holds one identity and
plugs into the existing `AvatarController` states and `AvatarAffect`.

- **Bases:** three still portraits of the same identity: neutral, friendly
  and smile. Each base has its own steady-lid atlas, built from that base's
  FlashHead corpus.
- **Expression mapping:**
  - `neutral` → neutral base;
  - `warm` and `reassuring` → friendly base;
  - `happy` → smile base;
  - `concerned`, `sad` and `surprised` → neutral base plus an authored
    brow and lid offset. The corpus's style averages are too small to use
    (under 1 px).

  There is no `sad` material yet. Switch bases only at rest, with a short
  crossfade.
- **Speech:** a speech-to-motion driver outputs displacements that are
  added to the active base. Neutral and friendly share one driver; smile
  has its own.
- **Non-speech layer:** blinks, head drift and gaze. For speaking,
  the driver supplies the head and `motion_layer.py` adds blinks sampled
  from teacher corpus segments. For idle,
  listening and thinking, use the same layer with libraries built from
  matching corpus styles. `attentive` and `thinking` corpus
  clips supply listening and thinking statistics.
- **Gestures:** `nod`, `shake-head` and `acknowledge` as short head-pose
  curves applied through the same renderer. Full-frame LTX clips, for
  example a wave, come later as separate video segments with neutral
  entry and exit poses.
- **Manifest:** identity, bases with their atlases, driver weights and
  lookahead, the expression mapping, idle parameters, and provenance (the
  teacher model, voices, and the terms that apply to the generated
  material).
