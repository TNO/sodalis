# Local video lip sync on M4 Max

Status — Offline renderer comparisons, decoder and mask no-gos, plus native
resolution and detail follow-up complete, 2026-12-17. The doubled Ingrid
eyelid is traced to the base portrait's own eye and is removed in the local
causal renderer by a base-aware eye mask. Live playback and broader quality
validation remain open in [0122](../../TASKS/0122-mac-video-avatar.md).

## Summary and recommendation

Native Ampixa renders an 8.37-second Dutch sample in 6.79–6.81 seconds warm
on the M4 Max. It passes the render throughput screen for prepared speech.
Keep it as an offline clip generator and a visual baseline. Its whole-file
API and future-dependent motion rule it out for the proposed 200 ms
live input as shipped. The next local streaming candidate is a
portrait-specific renderer or a mouth editor with measured lookahead.

In the matched portrait comparison, FlashHead Lite supplies the broadest
expression and head motion. MuseTalk gives more distinct lip shapes than
Ampixa on both a still and a moving base and carries the moving base's
blink through the edit. The measured fp16 MuseTalk port and eager
FlashHead Lite are both below playback speed. Use the paired clips for
quality review and the moving-base result to guide the next gesture test.

A portrait-specific renderer reproduced the held-out FlashHead clip from
known motion and produced a complete MP4 in 0.70 s on the M4 Max CPU.
It preserved the main pose changes and three blinks. The sweater lost
some knit detail and movement. Speech-to-motion remains the missing input
stage for a live system.

Two specialized eye/mouth decoder designs were tested against the stabilized
renderer. The residual model made only negligible sharpness changes and did
not reduce temporal error; a direct patch predictor was rejected by the
training-only selection split for all three regions. The doubled eyelid
remains unresolved, so neither decoder is a candidate for product integration.

Widening the opaque eye mask reduced eye-region error slightly, but softened
the eyes and left the doubled contour visible. A smaller expansion preserved
more sharpness but also gave back some of the error reduction. Neither mask
variant is a candidate for integration. A one-chunk native 1024 × 1024
FlashHead screen ran, but its downsampled output did not improve detail and
its facial motion differed from the 512 run. A conservative donor-weight
adjustment improved measured eye and mouth sharpness on Ingrid and Eva, with
a small increase in low-motion texture error; the eye artifact remains.
Neither experiment currently justifies product integration.

The doubled eyelid came from the renderer's open-eyed base portrait, not
from donor blending. The whole-face warp cannot lower or close that eye, and
the fixed eye oval faded out over it. Extending each eye mask over the
warped base eyelid removed the second eye on Ingrid and Eva at about 1%
render cost. It lowers measured eye sharpness unless combined with a lower
eye donor temperature; see
[base-aware eye mask](#base-aware-eye-mask).

Keep FlashHead Lite research-only. The earlier desk comparison suggests
Spark parity is unlikely with the unchanged full-frame workload. [SparkLive
timings and LTX component terms](https://github.com/enntity/sparklive#license)

## Scope

Compare unpaced generation at 25 fps. Ampixa produces a 512 × 512 aligned
face crop and composites it onto a 512 × 512 source frame. Its one-step
motion model and renderer differ from the four-step FlashHead Lite reference.
Live response and concurrent inference need separate tests.

## Method and hardware

The live host was a MacBook Pro Mac16,5 with a 16-core M4 Max CPU, 40-core
GPU, 128 GB unified memory, and macOS 27.2.1 (26B131), on AC with Low Power
Mode off. The pinned Ampixa source was `7200e67e3522fb4875bd64d3024d58872ad36445`
with weights `4b65dd2b5df7c69264302a086d09dd999f26a185` (172.94 MB including
the manifest and license). Small networks used ONNX Runtime 1.32.0 on CPU,
the warp used Core ML `ALL`, and the decoder selected `CPU_AND_NE` after
scoring 51.7 dB against the upstream reference. The compositor used FFmpeg
9.1 with VideoToolbox H.264. The Python process and all media were local.
[Ampixa source and notices](https://github.com/Ampixa/talkinghead/tree/7200e67e3522fb4875bd64d3024d58872ad36445)
and [pinned model files](https://huggingface.co/ampixa/talkinghead/tree/4b65dd2b5df7c69264302a086d09dd999f26a185).

Piper 1.8.0 with `nl_BE-nathalie-medium` synthesized short sentences with
p/b/m sounds and pauses. The harness took a complete 16 kHz mono PCM WAV and
registered the 512 × 512 short-haired portrait once per process. Four calls
shared one avatar per input length. The long version repeated the same PCM
four times. Whole-call time runs from the start of `Avatar.speak` with the
WAV available through compositing, H.264 encoding, AAC mux, and final file
write. It excludes Python imports, portrait registration, and TTS. First
frame is the time to submit the first rendered crop to the compositor queue.
The queue uses backpressure. Its timestamps precede paste-back and encoding
for each submitted crop. [Reproduction](../development-stack.md#benchmark-ampixa-video-lip-sync-on-apple-silicon)

The earlier desk comparison uses the supplied 16 December report
`flashhead-mac-acceleration.md` (40-core GPU M4 Max, 128 GB, compiled
PyTorch MPS, BF16 Lite, 512 × 512, four steps, offline Dutch audio)
and [SparkLive's published GB10 figures](https://github.com/enntity/sparklive)
for Glitter FlashHead Lite NVFP4.

## Results

| Ampixa run | Audio | Whole call | Audio + motion | Render and compositor drain | First crop queued |
| --- | ---: | ---: | ---: | ---: | ---: |
| Short, first call | 8.37 s | 13.54 s | 2.22 s | 8.76 s | 6.89 s |
| Short, three warm calls | 8.37 s | 6.79–6.81 s | 0.12–0.14 s | 6.59–6.60 s | 0.26–0.28 s |
| Long, first call in a new process | 33.47 s | 30.32 s | 1.88 s | 26.03 s | 4.36 s |
| Long, three warm calls | 33.47 s | 26.62–26.76 s | 0.48–0.54 s | 26.01–26.07 s | 0.62–0.69 s |

Portrait registration took 0.33–0.35 s. Imports took 10.44 s on the first
run, which built the Matplotlib font cache, and 0.69 s on the later process.
The first-call timings include lazy model startup with weights already on
disk. A separate harness check after the main series measured 10.29 s for
the first short call in a fresh process with host caches warm and 6.78 s
on the second. The return came 0.10–0.16 s after the last crop was queued on warm
calls. The benchmark process peaked at 1.11 GiB on the short run and 1.88
GiB on the long run. Those memory values exclude child processes.

| Long warm run | 24-frame windows | Mean submit interval | p95 | Maximum |
| --- | ---: | ---: | ---: | ---: |
| 1 | 34 | 0.746 s | 0.775 s | 0.824 s |
| 2 | 34 | 0.745 s | 0.759 s | 0.802 s |
| 3 | 34 | 0.744 s | 0.746 s | 0.789 s |

The short clip has 210 H.264 frames and 8.367875 s of AAC audio. Both
streams start at zero. The picture ends 32 ms after the audio because time
was rounded up to a frame. The long clip has 837 frames, with a video tail
of 8.5 ms. FFmpeg decoded both lengths without errors. A contact sheet
shows consistent portrait framing and identity, subtle head and mouth
motion, a blink, and a static torso. Phoneme alignment still needs review.

The local package under `models/video-avatar/short-hair-ampixa/` contains
the portrait, Dutch speech and plain and nod variants, an English rendering,
and a silent idle loop. The English smoke sample uses the female English
FLEURS recording shipped by Ampixa. The nod is timed to the start of the
farewell and changes the rendered pose during the expected interval on the
same Dutch audio. [English sample attribution](https://github.com/Ampixa/talkinghead/blob/7200e67e3522fb4875bd64d3024d58872ad36445/ampixa_talkinghead/web/examples/README.md)

The reviewer found the first Dutch clip less natural than FlashHead. The
held smile and small mouth movements made different sounds look similar.
Head and eye motion were too subtle to read as natural movement. They also
asked how separately prepared gestures could join without a visible cut.
For the follow-up, the user supplied a neutral closed-mouth portrait to
avoid carrying the smile directly into the render. The shared soundtrack
is Netherlands Dutch from the local Phonon Ingrid voice. Both the portrait
and soundtrack are new inputs, so the first and follow-up Ampixa clips
cannot isolate the effect of using a neutral expression.

### Neutral-portrait comparison

The paired renders use an identical 512 × 512 portrait and an 8.52 s
Ingrid fixture from the local Phonon Dutch Q8 model. The three-panel
`models/video-avatar/compare/comparison.mp4` shows FlashHead Lite, MuseTalk
on the still, and MuseTalk on a silent FlashHead animation. Ampixa on the
same pair is `ampixa.mp4` in that directory. The four individual renders
and composite each contain 213 frames at 25 fps. Frame timestamps begin
at zero and are spaced by 40 ms. The decoded AAC soundtrack has zero
sample offset from the canonical PCM in each file. The composite carries
a single copy of that soundtrack. [Comparison reproduction](../development-stack.md#reproduce-the-neutral-portrait-comparison)

| Variant | Wall time for 8.52 s | Measured scope |
| --- | ---: | --- |
| FlashHead Lite, Dutch | 45.49 s | Nine windows, including 3.92 s encoding and mux, with 15.05 s model load and 3.39 s reference preparation measured separately |
| FlashHead Lite, silent base | 59.20 s | Nine windows in first run, including 3.61 s encoding |
| MuseTalk fp16, still | 23.76–30.92 s | Three warm calls with one source latent already cached |
| MuseTalk fp16, moving base | 20.22–33.34 s | Three warm calls with 213 tracked source latents already cached |

The FlashHead runs use the eager BF16 MPS port with four denoising steps
per 24 new frames. Nine speech windows averaged 4.62 s with a 5.04 s p95.
Those measurements cover a separate build from the earlier optimized Mac
reference. MuseTalk used fp16 MLX, one 256 × 256 face inpainting step,
MediaPipe face tracking, and cheek/jaw blending onto the 512 × 512 base.
Tracking plus source-latent preparation took 3.26 s for the still and
18.63 s for the moving base, with 212 MB of cached latents for the video.
The eight complete warm 24-frame windows in
each call averaged 2.62–2.90 s for still inputs and 1.87–3.62 s for video.
Pooling three repeats gives p95 of 5.55 s and 6.44 s respectively.
The calls were short offline trials under shared machine use. The spread
does not establish a performance advantage from using a moving base.

| Variant | Bilateral blink candidates | Head pitch span, p5–p95 | Mouth-pucker score, p95 |
| --- | ---: | ---: | ---: |
| FlashHead Lite, Dutch | 3 | 8.42° | 0.967 |
| FlashHead Lite, silent base | 1 | 0.57° | 0.006 |
| MuseTalk, still | 0 | 1.66° | 0.963 |
| MuseTalk, moving base | 1 | 1.59° | 0.950 |
| Ampixa, neutral control | 0 | 3.35° | 0.060 |

These are descriptive MediaPipe estimates. Mouth shape can affect tracked
pose, and a blink candidate requires both classifier scores to cross 0.5.
The blink near 3.92 s was visually checked in the silent base and is
present in the MuseTalk edit. The base otherwise has only small pose
changes, so the result says little about a wide head turn or hand passing
in front of the mouth.

At matched frame times around “brood en boter” and “proef maar,” FlashHead
and both MuseTalk variants show distinctly rounded shapes and near-closed
lips. Ampixa has less lip rounding and sometimes holds a teeth-visible
mouth where the other variants close. MuseTalk visibly parts its lips
during the quiet gap before “Tot morgen” while FlashHead settles nearer a
closed-mouth rest. Both MuseTalk results have very similar articulation
on this largely steady base. The observations come from same-time frame
sequences and audio phrase boundaries. Exact Dutch phoneme alignment and
listener preference still need review.

### Historical FlashHead reference

| Reference | Seconds per chunk | Throughput needed relative to Mac |
| --- | ---: | ---: |
| Mac after decoder and audio changes | 1.964 | 1.00× |
| Continuous playback | 0.960 | 2.05× |
| Spark reported generation | 0.424 | 4.63× |

### Full-frame motion reconstruction

This experiment isolates the renderer with measured motion from the
original FlashHead clip. The entire 213-frame neutral-portrait Ingrid
clip is held out from avatar preparation. The 741-frame training clip
uses the same portrait and speaker with a different passage about cycling
past a harbor. SHA-256 checks distinguish the source video, audio, and
text for each set, and the decoded video sets share zero exact frame
hashes. The shared neutral portrait is the avatar identity in both runs.

A separate extraction process reads the held-out video and writes 209
points (151 face and 58 hair, neck, shoulder, and clothing) quantized to
1/16 pixel, plus 17 eight-bit expression activations per frame. The
complete compressed motion trace is 148,315 bytes. The renderer thus
gets known motion for all frames, including blinking and body motion.
Speech-to-motion prediction remains a separate experiment. The original
Ingrid audio is attached to both panels for playback review.

The renderer uses a full-frame piecewise warp, pose-conditioned low-resolution
shading, and 128 eye or mouth texture exemplars per region. Its 18.19 MB
atlas was fitted from the separate 741-frame training clip only. The
training source generation took 78.81 s after 6.99 s model loading and
1.20 s reference preparation. Training geometry extraction took 2.82 s
after startup, and atlas fitting and serialization took 1.35 s.

| Held-out stage | Time | Scope |
| --- | ---: | --- |
| Tracking and decoding | 0.889 s | 213 frames, excludes 1.074 s extractor startup and motion-file writes |
| CPU rendering | 0.479–0.489 s | Three warm calls with precomputed geometry, 436–445 fps, 2.58–2.66 ms/frame p95 |
| CPU rendering through MP4 | 0.701–0.702 s | Three warm calls with precomputed geometry, includes encoder drain and audio mux |
| Source decode through MP4 | 1.501–1.524 s | Three warm calls including FlashHead input decoding, tracking, render, encoding, and mux, 140–142 fps |

The first 512 × 512 frame reached the MP4 input pipe in
23.4–24.0 ms per measured call. These results time image reconstruction
from tracked geometry. FlashHead's reported times also generate the
motion. The two timing scopes measure different work.

| Region | Reconstruction PSNR | Static portrait PSNR | Frozen FlashHead frame PSNR |
| --- | ---: | ---: | ---: |
| Full frame | 29.71 dB | 23.24 dB | 24.22 dB |
| Eye region | 25.74 dB | 16.66 dB | 16.81 dB |
| Mouth region | 25.62 dB | 20.17 dB | 20.59 dB |
| Side hair | 31.51 dB | 26.13 dB | 27.77 dB |
| Sweater | 26.96 dB | 21.51 dB | 23.46 dB |
| Shoulder contour | 26.53 dB | 18.50 dB | 18.59 dB |

The decoded MP4s matched all 213 frame timestamps. The side-by-side MP4
has one shared soundtrack, with zero sample offset from the canonical PCM.
MediaPipe measurements had same-frame correlation 0.934 for relative lip
gap, 0.913 for pucker, and 0.965 for head pitch. The detector marked three
bilateral blinks in each clip, with onsets within one frame. Matched frames
show that rounded lips and blink shape are broadly preserved. The teeth
and exact mouth opening differ in some frames, especially around 4.68 s.

The shoulder contours move and track closer to FlashHead than either
static baseline. The sweater retains about half of FlashHead's
high-frequency texture energy and 29% of its frame-difference magnitude.
Whole-frame motion magnitude correlates 0.884, while mean pixel error in
the signed frame-to-frame changes is 3.71 code values per channel versus 3.48 for the
static controls. The temporal residual and texture measurements expose
errors that framewise PSNR alone would miss.

The side-by-side clip, raw metrics, region mask definitions, and runnable local
prototype are under `models/video-avatar/reconstruction/`. See the
[reproduction guide](../development-stack.md#reproduce-full-frame-motion-reconstruction).

#### Exploratory refinements

The initial result prompted two variants on the same held-out clip. Both
use a single cubic full-frame warp and target the tracked lip and eye
points directly. The second adds an 87,801-parameter neural correction
to the low-resolution shading. The correction was fitted on the separate
training clip and selected with 149 frames held out within that clip.
Choosing to try the refinements after reviewing the reconstruction makes
this an exploratory comparison. An untouched clip should confirm the result.

| Variant | Whole-frame PSNR | Sweater texture energy, % of source | Renderer only | Pretracked through MP4 | Decode and track through MP4 |
| --- | ---: | ---: | ---: | ---: | ---: |
| Initial | 29.71 dB | 50% | 436–445 fps | 303–304 fps | 140–142 fps |
| Sharper warp | 28.70 dB | 104% | 306–317 fps | 245–250 fps | 122 fps |
| Sharper warp and neural correction | 28.70 dB | 104% | 306–309 fps | 241–242 fps | 120–121 fps |

Both refinements sharpened the sweater while matching about 49% of the
source's frame-difference magnitude in that region, up from 29%. Both
retained the three blinks within a frame. Relative lip-gap correlation
was 0.921 with the sharper warp and 0.918 with the neural correction,
compared with 0.934 initially. The neural correction added 0.0006 dB
full-frame PSNR over the sharper warp, and matched crops looked alike.
Keep the initial renderer as the quantitative baseline and the sharper
warp for a visual texture comparison. Further neural tuning needs a
fresh quality target or additional motion. Labeled files
`comparison-refined.mp4` and `comparison-neural.mp4` are in the same
directory as the initial result. Both have the verified 213-frame
timeline and the same zero-offset soundtrack.

#### Mouth and eye shimmer

The reviewer reported visible shimmer around the mouth and eyes in the
reconstruction. The follow-up tested smooth atlas weights, a smooth local
warp and feathering around the tracked lips and eyelids, and an adaptive
causal prior on atlas weights. In the causal variant, donors are still
warped to the current measured landmarks. The prior has less influence on
large expression changes and blinks. The frame and audio timestamps are
preserved.

For each frame, align both clips with the same transform fitted to the
FlashHead nose and cheek landmarks. Within each region, measure the
frame-to-frame change in reconstructed-minus-FlashHead luma. Repeat after
subtracting a local Gaussian blur for sensitivity to fine texture. Report
all adjacent pairs and the quarter with the least teacher landmark motion.
This estimates extra temporal changes in pixels. It also responds to shape
or appearance discrepancies that change over time. Eye and mouth Laplacian
energy give a check on sharpness loss.

| Ingrid metric | Previous refined | Stabilized causal |
| --- | ---: | ---: |
| Eyes residual luma change, all frames | 5.57 | 4.76 |
| Mouth residual luma change, all frames | 6.90 | 3.96 |
| Eyes residual luma change, low motion | 3.35 | 2.87 |
| Mouth residual luma change, low motion | 4.45 | 2.31 |
| Eyes high-pass residual change, low motion | 1.91 | 1.75 |
| Mouth high-pass residual change, low motion | 1.20 | 1.00 |
| Eye sharpness, % of teacher | 87.8% | 81.2% |
| Mouth sharpness, % of teacher | 88.0% | 84.3% |

Atlas weights alone gave a larger eye reduction with more softening in
both regions. The spatial and causal variants reduced the mouth residual
more, and the causal version preserved slightly more edge energy. It also
matched all 15 teacher near-closure events on Ingrid versus 14 for the
previous render. Onset error averaged 0.47 frame across matches versus
0.57 frame, with a maximum of two frames versus one. All three detected
bilateral blink onsets matched within one frame. The causal render crossed
the blink threshold on four of seven teacher blink-active frames, down
from six. One blink spent less time above the threshold.

Near-closures here use a MediaPipe inner-lip gap of at most 2% of mouth
width for two consecutive frames, with up to three frames' onset tolerance
for matching. Bilateral blinks require both eye scores to reach 0.5. These
are detector measurements. The paired video remains the check on perceived
flicker, the naturalness of each blink, and speech articulation.

The stabilized render still shows a doubled upper-eyelid contour near
3.84 s on Ingrid. At the same point the teeth are softer than in the
previous render. The mouth improvement is larger than the eye improvement.
Read the pixel measures together with those visible differences.

The causal version was frozen on Ingrid before the independent Eva clip
was rendered. Eva reads a new Dutch passage about a paper boat, with a
pause between sentences. Both renderers used the same unchanged atlas and
the new clip's measured motion. Over its 161 frames, residual luma changes
fell from 5.51 to 4.59 around the eyes and from 7.34 to 4.36 around the
mouth. On the lowest-motion quarter, they fell from 4.35 to 3.45 and from
4.92 to 2.46 respectively. Eye sharpness retained 92% of the previous
render and mouth sharpness retained 97%. The sole bilateral blink matched
at onset and throughout the teacher's active frames. The chosen variant
matched 11 of 14 near-closure onsets versus 12 previously, with the largest
matched onset error rising from one to three frames. The overall lip-gap
correlation increased from 0.930 to 0.935. Temporal improvement generalized
on this clip with mixed closure timing.

On the M4 Max, three warm passes of the stabilized Ingrid clip took
1.686–1.689 s for rendering frames and 1.859–1.867 s through encoded MP4
with motion already extracted. Three warm passes from FlashHead video
decoding and tracking through MP4 took 2.767–2.772 s (76.8–77.0 fps), with
14.04–14.21 ms per-frame p95 before encoder drain. The previous refined
pipeline reached 122 fps in the same scope. The additional appearance and
warp work thus trades throughput for stability while keeping this
known-motion workload above playback rate.

The local normal-speed comparisons are `comparison-stability.mp4` and
`comparison-stability-eva.mp4`. The corresponding `-eyes-mouth.mp4` versions
also show FlashHead in close-up. All four passed full decoding, exact 25 fps
frame timing, and zero-offset checks against the single shared soundtrack
for their fixture.

#### Specialized eye and mouth neural decoders

The next experiment followed the remaining doubled upper eyelid near 3.84 s.
It compared two per-region MLP approaches, trained from the 741-frame Ingrid
preparation clip. Both used the first 592 frames for fitting and the contiguous
149-frame tail for model selection; the independent Eva recording was not
used to select the decoder.

The residual decoder predicts a masked full-resolution pixel correction over
the frozen causal renderer. On the lowest-motion quarter, its temporal
high-pass residual and sharpness changed as follows:

| Clip | Region | High-pass residual change, causal → decoder | Sharpness, % of teacher |
| --- | --- | ---: | ---: |
| Ingrid | Eyes | 1.747 → 1.749 | 81.2% → 81.8% |
| Ingrid | Mouth | 1.000 → 1.001 | 84.2% → 84.8% |
| Eva | Eyes | 1.914 → 1.919 | 81.6% → 82.2% |
| Eva | Mouth | 1.098 → 1.097 | 87.1% → 87.5% |

These are negligible changes in texture sharpness without temporal
improvement. The upper-eyelid doubling remains visible. On Ingrid, blink
active-frame recall stayed at 57.1%, while near-closed-lip recall fell from
93.6% to 90.4% and lip-gap correlation from 0.933 to 0.930. On Eva, blink
recall stayed at 100%; closure recall changed from 90.3% to 88.9%, while
lip-gap correlation changed from 0.938 to 0.939. The detector metrics do not
show a consistent articulation benefit.

A second decoder predicts each eye or mouth patch directly from tracked
motion, then alpha-blends it over the causal renderer. The held-out training
tail selected a gain of 0.0 for the mouth, left eye, and right eye: every
nonzero blend increased patch error. A smoke check on four Eva frames was
pixel-identical to the causal baseline because the selected gains disabled
all patches. It was therefore not run as an independent Eva render or
performance candidate.

The residual-model comparisons are
`decoder-ingrid-review-eyes-mouth.mp4` and
`decoder-eva-default-review-eyes-mouth.mp4` in the local ignored
`models/video-avatar/reconstruction/` directory. They show FlashHead Lite,
the causal baseline, a mouth-only ablation, and the full residual decoder.
The [local reproduction commands](../development-stack.md#reproduce-full-frame-motion-reconstruction)
use the existing training fixtures and preserve all raw media and weights
under ignored `models/`.

The attempted rerun was not a valid hardware benchmark: host load averaged
15.68 on 16 CPU cores. Baseline MP4 measurements during that contention were
about 16.8 fps on Ingrid and 19.9–22.1 fps on Eva, versus the earlier
uncontended 77–82 fps Ingrid reference documented above. Treat the new values
as contention-confounded, not as evidence that the M4 Max cannot sustain the
workload. No performance claim is made for the rejected direct decoder.

#### Eye mask and preparation-resolution follow-up

The frame-96 probe found that a 5 px dilation with a 2 px Gaussian feather
reduced extra upper-eye edges, but a full-clip comparison showed a material
sharpness tradeoff. A 2 px dilation with a 1 px feather was then run on both
the Ingrid holdout and independent Eva recording. The table reports low-motion
quarter high-pass residual change and eye sharpness relative to FlashHead;
lower residual is better, while sharpness closer to 100% retains more detail.

| Clip | Causal baseline | 2 px dilation / 1 px feather | 5 px dilation / 2 px feather |
| --- | ---: | ---: | ---: |
| Ingrid | 1.747 / 81.2% | 1.734 / 71.8% | 1.725 / 70.1% |
| Eva | 1.914 / 81.6% | 1.886 / 73.4% | 1.875 / 71.8% |

Both mask variants leave the extra eyelid contour visible in the close-up
comparisons. The wider mask reduces matched-frame eye luma error (Ingrid
8.097→7.620; Eva 8.685→8.092), but its sharpness loss outweighs that modest
change. The narrower mask recovers only 1.7 percentage points of eye
sharpness on each clip relative to the wider mask, while its low-motion
high-pass error is slightly worse. Mouth metrics are effectively unchanged.
Blink and closure detector scores do not establish an articulation
improvement.

Three warm M4 Max passes with precomputed geometry measured the following
median rates. MP4 includes encoding and audio mux; neither scope includes
motion extraction or speech-to-motion.

| Mask | Ingrid render / MP4 | Eva render / MP4 |
| --- | ---: | ---: |
| 2 px / 1 px | 85.5 / 80.8 fps | 92.0 / 85.9 fps |
| 5 px / 2 px | 87.6 / 82.4 fps | 95.0 / 87.4 fps |

The labeled close-ups are `comparison-mask2-ingrid-eyes-mouth.mp4`,
`comparison-mask2-eva-eyes-mouth.mp4`, `comparison-widemask-ingrid-eyes-mouth.mp4`,
and `comparison-widemask-eva-eyes-mouth.mp4` in the ignored reconstruction
directory. Both variants remain above 25 fps for this known-motion renderer
scope, but neither resolves the visual defect; no product change is justified.

##### Native 1024 × 1024 preparation screen

The local MPS port accepts width and height through its inference parameters,
which default to 512. An in-memory 1024 override successfully generated one
24-new-frame chunk from a 0.8-second Ingrid fixture without editing the
pinned source or config. One 24-frame window took 10.11 seconds through
generation and readback; 20 frames were retained for the 0.8-second clip.
MPS reported 4,504 MiB allocated and 11,202 MiB driver memory.

After Lanczos downsampling to 512, the first 20 frames had mean Laplacian
variance of 121.6 in the eye crop and 63.3 in the mouth crop, compared with
340.4 and 90.9 for native 512 generation. The 1024 sample also differed in
expression timing and pose. This is a one-chunk screen, not a controlled
perceptual benchmark: changing the latent shape changes the random-noise
tensor, so the two clips are not frame-matched samples. It provides no
evidence that higher-resolution preparation improves the 512 renderer, so a
full 1024 training clip was not generated. The local contact sheet is
`native-1024-probe/comparison.png`.

##### Detail transfer and donor-temperature tests

Transferring the fine-detail-band difference from the previous refined render
into the causal output at gains 0.25 and 0.50 did not restore sharpness. At
gain 0.50, eye and mouth sharpness fell from 81.2% / 84.3% to
79.8% / 81.4% of FlashHead on Ingrid, and from 81.7% / 86.9% to
80.1% / 83.4% on Eva. The Ingrid phrase-local extra-eye-edge count fell by
5.3%, but this was accompanied by lower sharpness, so the transfer is a
no-go.

The causal atlas renderer uses donor temperatures of 3.8 for each eye and
15.0 for the mouth. Lowering a region's temperature concentrates its
appearance weights. The table shows sharpness relative to FlashHead and the
Ingrid phrase-local edge diagnostic for the tested settings:

| Causal donor setting | Eye sharpness, Ingrid / Eva | Mouth sharpness, Ingrid / Eva | Ingrid mean extra eye edges |
| --- | ---: | ---: | ---: |
| Baseline: eyes 3.8, mouth 15 | 81.2% / 81.7% | 84.3% / 86.9% | 361.4 |
| Eyes 2, mouth 15 | 85.0% / 85.7% | 84.4% / 86.9% | 356.8 |
| Eyes 1, mouth 15 | 89.6% / 89.8% | 84.2% / 86.9% | 370.0 |
| Eyes 2, mouth 8 | 85.0% / 85.6% | 87.7% / 90.2% | 358.5 |

The eyes-1 setting gives the largest sharpness gain, but raises the Ingrid
low-motion eye high-pass residual by 5.4% and phrase-local extra edges by
2.4%. The eyes-2 / mouth-8 setting is the better balance: its low-motion
high-pass residuals rise by 1.7% / 2.5% on Ingrid and 1.8% / 3.6% on Eva
(eyes / mouth), while phrase-local extra edges fall by only 0.8%. Frame 90
remains the peak, and the doubled upper eyelid is still visible in the
side-by-side review. These image and edge measures are diagnostics, not
perceptual scores; retain the combined setting only as a review candidate.
The normal-speed comparisons are `comparison-temp-combined-ingrid.mp4` and
`comparison-temp-combined-eva.mp4`; their close-ups include FlashHead and the
causal baseline.

##### Base-aware eye mask

A fast frame-window probe isolated the doubled eyelid at Ingrid frame 92,
where FlashHead looks down with half-closed lids. Rendering the base layer
alone showed the cause. The renderer starts from one open-eyed portrait and
bends it with a 64-cell whole-face warp. That warp cannot lower or close an
eye, so the portrait's lid, crease and iris stay above the target eye. The
eye patch was masked to the target lid polygon and then multiplied by a fixed
reference oval, whose upper falloff let the base eye show through.

Single-donor rendering, rigid donor placement and residual-warp scaling all
left the second contour in place, ruling out donor blending and patch
bending. Raw donor crops were clean.

The causal and spatial styles of `renderer_stable.py` now rasterize each
base eyelid polygon once, warp it with the same field as the base portrait,
grow it by 14 px with a 6 px feather, and take the maximum of that cover and
the target lid mask. The fixed oval no longer caps the eye mask in those
styles. Only the eye box is remapped, reusing the base warp's grid weights.

| Ingrid / Eva | Eye sharpness vs FlashHead | Eye luma MAE | Low-motion eye high-pass change |
| --- | ---: | ---: | ---: |
| Stabilized, before | 81.2% / 81.7% | 8.10 / 8.68 | 1.746 / 1.917 |
| Base-aware mask, eyes 3.8 | 73.7% / 75.3% | 7.52 / 8.18 | 1.734 / 1.888 |
| Base-aware mask, eyes 2 | 78.4% / 80.4% | 7.76 / 8.33 | 1.771 / 1.937 |
| Base-aware mask, eyes 1 | 84.5% / 85.7% | 8.13 / 8.56 | 1.848 / 2.006 |

Mouth metrics did not change. In side-by-side review, all base-aware
variants show one eye through "Proef maar" and through Eva's near-closed
frame 53, where the previous render showed a second lid line. Eyes 1 is
visibly the sharpest. It matches the previous eye error but raises
low-motion eye texture change by about 5%. The sharpness drop at the default
temperature partly reflects the removed false edges. These measures are
diagnostics, not perceptual scores.

A residual issue is eyelid timing: at Ingrid frame 90, FlashHead already
looks down while every reconstruction keeps the eyes open. That is a
separate aperture-tracking or appearance-prior lag, not doubling.

With host load averaging about 5, Ingrid rendered at 91.5–92.0 fps
renderer-only and 85.2–85.6 fps with MP4 output. The same build with the
cover disabled rendered at 92.0–93.3 and 85.9–86.6 fps. Eva rendered at
98.2–99.4 and 89.9–90.5 fps. All are well above 25 fps; these are not clean
benchmarks. The four-column close-ups are `comparison-eyefix-ingrid.mp4`
and `comparison-eyefix-eva.mp4` (FlashHead, previous stabilized, base-aware,
base-aware with eyes 1).

##### Gaze, eyebrow and skin-detail follow-up

Review of the base-aware build raised three issues:

- Ingrid's brows shimmer around "Proef maar" and "binnen".
- Eva looks straight ahead in the last shot, while FlashHead looks left.
- FlashHead's skin looks warmer and less pale.

**Gaze.** An iris probe compares the dark-pixel centroid inside each
rendered lid with FlashHead along the eye-corner axis. Over Eva's last 20
frames the error was 0.031 and 0.041 (left and right eye), against about
0.005 for Ingrid. The tracked iris was correct, but the lid anchors
stretched the donor iris instead of moving it. The renderer now blends the
eye warp towards a rigid shift of a small iris disc inside the lid
opening, limited to 8 px. Eva's last-glance error fell to 0.021 and 0.033.
The remaining gap is training-data coverage: FlashHead's gaze ratios
(0.56 and 0.66) lie beyond every atlas donor (at most 0.52 and 0.60).

**Eyebrows.** A brow probe ruled out steady-state texture flicker. On still
frames our brow change is lower than FlashHead's (2.3 against 3.8 for
Ingrid; 2.7 against 3.9 for Eva). Using the base brow, or keeping the eye
cover out of the brow, did not reduce the spikes. The spikes coincide with
head motion of 6–11 px per frame and with the downward glance in "Proef
maar" (frames 86–95) and frames 150–155. There, blended eye donors with
different lid heights draw faint doubled lid and inner-brow lines, and the
left lid reopens about one frame after FlashHead's. MediaPipe image and
video modes agree, so this is not tracker lag. This issue remains open.

**Colour.** Regional Lab means match FlashHead within 1–2 L and 0.5 a/b.
The paler look comes from missing fine detail rather than hue: the finest
detail band had about 15% less energy than FlashHead, and the 1–3 px band
about 5% less. A face-box post-filter adds 0.3 and 0.1 of those bands back
and lifts L by 1, which brings the band energies to within 0–5% of
FlashHead.

| Ingrid / Eva | Mouth sharpness | Eye sharpness | Eye luma MAE | Low-motion eye change |
| --- | ---: | ---: | ---: | ---: |
| Base-aware, eyes 3.8 | 84.3% / 86.9% | 73.7% / 75.3% | 7.52 / 8.18 | 1.734 / 1.888 |
| Gaze + detail, eyes 3.8 | 96.3% / 99.4% | 86.0% / 88.0% | 7.64 / 8.28 | 1.762 / 1.943 |
| Gaze + detail, eyes 2 | 96.3% / 99.4% | 92.0% / 94.5% | 7.95 / 8.51 | 1.818 / 2.009 |

Mouth luma error rose by less than 0.12. The sharper result costs 2–3% in
low-motion eye change at eyes 3.8. With host load averaging about 4,
Ingrid ran at 75 fps renderer-only and 72 fps with MP4 output, and Eva at
82 and 77 fps. These are not clean benchmarks. The four-column close-ups
are `comparison-gaze-detail-ingrid.mp4` and
`comparison-gaze-detail-eva.mp4` (FlashHead, base-aware, gaze + detail,
gaze + detail with eyes 2).

The reviewer kept eye temperature 3.8.

##### Steady-lid eye atlas

During Ingrid's downward glance in "Proef maar" (frames 90–95), the render
showed two upper-lid lines. Each test below changed one thing:

- **Blending was not the cause.** Rendering one donor per frame still drew
  two lines.
- **The selection carry-over was not the cause.** The renderer passes donor
  weights from one frame to the next. Turning that off made no difference.
- **Gating by lid opening was not the cause.** Restricting the blend to
  donors with a similar lid opening made no difference either. The chosen
  donors already matched the target opening within about 1 unit.
- **Brow weighting only partly helped.** Brow distances dominated eye
  matching. Weighting them down removed the wide-open eye at frames 90–91,
  but the doubled line remained and the eyes softened.
- **The donor itself carries the second line.** Laying out every donor
  with a similar lid opening showed this directly. Donor 25, which supplied
  62–68% of each frame from 92 onwards, has two lid lines in its own
  texture.

Its source is training frame 463. There, the lid opening went from 47 to
38 to 32 across three frames, so the camera caught the lid at two
positions mid-blink. The atlas builder picks exemplars by farthest-point
sampling, which favours unusual frames, and mid-blink frames are the most
unusual. Of the 128 donors per eye, 66 (left) and 64 (right) came from
frames where the lid opening changed by more than 4.5 units per frame.

`clean_eye_atlas.py` rebuilds both eye atlases with the same sampling,
limited to steady frames: 610 and 616 of the 741 training frames. Mouth,
shading and the base portrait are copied unchanged into
`renderer-steady-atlas.npz`.

The renderer settings did not change. Steady donors sit closer together,
so each eye blended 33 donors per frame instead of 18, which cut the frame
rate from 75 to 55 fps. Keeping each eye's 16 strongest donors and
renormalizing (`EYE_DONORS`) restores the speed, with eye sharpness within
1% of the uncapped result.

| Ingrid / Eva | Mouth sharpness | Eye sharpness | Eye luma MAE | Low-motion eye change |
| --- | ---: | ---: | ---: | ---: |
| Gaze + detail, eyes 3.8 | 96.3% / 99.4% | 86.0% / 88.0% | 7.64 / 8.28 | 1.762 / 1.943 |
| Steady-lid atlas, 16 eye donors | 96.5% / 99.4% | 83.5% / 87.2% | 7.62 / 8.21 | 1.761 / 1.965 |

What changed in review:

- **Downward glance:** frames 92–95 now show a single lid line, and frames
  150–155 no longer show the ghosted crease.
- **Blinks:** the eye now closes further, closer to FlashHead's blink at
  frames 146–150.
- **Eva:** her frame 155 no longer shows a doubled crease.
- **Sharpness:** eye sharpness is 1–2.5 points lower, which is within the
  probe's spread between runs.
- **Eye-window error:** the error in Ingrid's two eye windows rose from
  17.2 to 18.1 and from 13.2 to 14.2. The new eye pose there is closer to
  FlashHead's but not equal to it.
- **Speed:** in alternating runs at a load average of 5.6, Ingrid renders
  at 82–83 fps, against 74–75 fps for the previous atlas.

The three-column comparisons are `comparison-lid-ingrid.mp4` and
`comparison-lid-eva.mp4` (FlashHead, gaze + detail, steady-lid atlas).

Still open:

- FlashHead keeps the eye more open during the glance.
- Our lowest steady donors are slightly heavier-lidded.
- Gaze coverage beyond the atlas range.

#### Speech-to-motion driver

The renderer above replays motion extracted from a FlashHead clip. A live
avatar must predict that motion from speech alone. This section measures
two drivers against held-out FlashHead motion. Both use the same neutral
portrait and the steady-lid atlas.

**Ridge baseline.** A ridge regression maps a window of log-mel frames to
64 PCA coefficients of the renderer motion. It was trained on one
FlashHead clip (`train.wav`, 741 frames).

**Teacher corpus.** A larger training set was rendered offline with
FlashHead Lite on a DGX Spark:

- **Audio:** 570 Dutch clips, 28.1 minutes in total, from Phonon with the
  Eva and Ingrid voices.
  - 40 base sentences.
  - 245 sentences across seven emotion styles: neutral, warm, happy,
    attentive, thinking, concerned and surprised.
- **Container:** `nvcr.io/nvidia/pytorch:26.11-py3` running bf16 PyTorch,
  not SparkLive's NVFP4 build.
- **Speed:** each clip renders at 1.27–1.33× real time after about 100 s
  of warm-up. The full neutral corpus took about 55 minutes.
- **Image setup:** two fixes were needed.
  - Remove the image's bundled `torchao`. It breaks the wav2vec2 import in
    transformers.
  - Run FlashHead from its source directory, because it reads its config
    through a relative path.
- **Motion extraction:** the M4 Max extracted motion from 283 clips in
  16 s with eight processes, so a full 570-clip base takes about half a
  minute.

**Temporal driver.** `driver_tcn.py` is a causal dilated temporal CNN.

- **Size:** 1.2 M parameters; it trains in 20 s on MPS.
- **Inputs:** log-mel features plus prosody (pitch, energy, zero-crossing
  rate and spectral flatness), with 80 ms of lookahead.
- **Output:** the same 64 PCA coefficients as the ridge baseline.
- **Loss terms:**
  - landmark error, with mouth landmarks weighted 4×;
  - lip-opening error, with closed-lip frames weighted 4×;
  - velocity and acceleration matching.
- **Holdout:** every eighth sentence per voice and style.

The first version without the acceleration term moved 1.3–1.6× as jerkily
as the teacher. Adding the acceleration term brought that below 1 without
reducing opening accuracy.

Results on the held-out "Proef maar" clips:

| Ingrid / Eva | Ridge, one clip | Temporal driver, corpus |
| --- | ---: | ---: |
| Lip-opening correlation | 0.62 / 0.65 | 0.82 / 0.81 |
| Lip-opening error (px) | 2.63 / 3.84 | 1.79 / 2.28 |
| Opening range vs teacher | 0.62 / 0.65 | 0.99 / 0.81 |
| Closed-lip recall | 0.23 / 0.06 | 0.55 / 0.59 |
| Jaw correlation | 0.31 / 0.67 | 0.59 / 0.72 |
| Jerk vs teacher | 0.43 / 0.38 | 0.91 / 0.85 |
| Head position error (px) | 5.50 / 6.86 | 6.04 / 6.55 |

Notes on the results:

- **Holdout sentences:** opening correlation is 0.82–0.95 and closed-lip
  recall 0.43–0.91 across the 16 voice-and-style groups.
- **Seed variance:** two more seeds put Ingrid's opening correlation
  between 0.77 and 0.82.
- **Ensemble:** averaging the three seeds gave Ingrid 0.82 correlation and
  1.86 px error, at 3× the driver cost.
- **Head pose:** head position is no better than a static head (7.15 /
  6.29 px).
- **Blinks:** neither driver reproduces the teacher's blink.
- **Speed:** with driver motion, the renderer runs at 79–80 fps.

Speech fixes mouth and jaw motion, but not head motion or blinks. Those
need a separate procedural or clip-based layer.

The comparisons are `comparison-tcn-ingrid.mp4` and
`comparison-tcn-eva.mp4`. Their four columns are FlashHead, the atlas with
FlashHead motion, the ridge driver and the temporal driver.

**Head and blink layer.** `motion_layer.py` adds the motion the driver
cannot predict. From the 80 held-out neutral corpus clips (232 s) it
stores:

- the teacher's per-frame head transform: scale, rotation and translation
  of the stable face points;
- the teacher's eye and brow residuals, blink and brow activations, and
  hair, neck and clothing motion.

Mouth and jaw residuals are discarded. The first version, at render
time:

- removed the driver's own head motion from the face points;
- sampled 50–150-frame segments from the library, joined continuously by
  decaying each segment's start offset over 40 frames;
- applied the sampled head motion to the face points and the sampled
  hair and body residuals to the rest.

That version moved the face inside the hair (see the image-level check
below). For speech, `apply` now keeps the driver's own head motion for
every point and adds only blinks: eye offsets from a blink basis, and
the sampled blink and brow activations. Idle keeps the sampled head,
because there the rest face, head and body come from the same idle clip.

Results on the same held-out clips:

| Ingrid / Eva | Teacher | Driver | Driver and layer |
| --- | ---: | ---: | ---: |
| Head position spread (px) | 8.4 / 7.6 | 4.9 / 6.9 | 4.9 / 6.9 |
| Head speed (px per frame) | 1.24 / 0.99 | 0.82 / 0.87 | 0.82 / 0.87 |
| Head position error (px) | | 6.0 / 6.6 | 6.0 / 6.6 |
| Blinks per minute | 21 / 9 | 0 / 0 | 21 / 19 |
| Lip-opening correlation | | 0.82 / 0.81 | 0.82 / 0.81 |

The layer adds blinks and leaves the mouth and head unchanged. The head
moves about 40% less than FlashHead's on Ingrid. The sampled head made
the spread match FlashHead (9.0 / 8.8 px), but it was not synchronised
with speech and raised head position error to 12 px. The renders are
`renderer-layered-ingrid.mp4` and `renderer-layered-eva.mp4`.

**Image-level check of the layer.** The first version grafted the
teacher's raw eye and body residuals onto the driver output. Its renders
had eyes that jumped in blocks and a head outline that morphed. The
landmark metrics and still frames used above did not show this, because
MediaPipe's face model smooths it away.

`flow_fidelity.py` therefore measures the rendered pixels. Per region it
computes the dense optical flow between frames and removes the region's
best-fit affine motion. "Pop" is the 95th percentile of the
frame-to-frame change in what remains.

Pop per region, shown as mean / median over frames (the median ignores
the few real blinks):

| Ingrid | Eyes | Brows | Face | Hair |
| --- | ---: | ---: | ---: | ---: |
| FlashHead | 0.82 / 0.58 | 0.76 / 0.62 | 1.04 / 0.93 | 0.65 / 0.60 |
| Driver only | 0.52 / 0.45 | 0.48 / 0.40 | 0.91 / 0.81 | 0.40 / 0.36 |
| Raw layer | 1.26 / 1.03 | 1.19 / 0.95 | 1.90 / 1.60 | 1.28 / 0.73 |
| Cleaned layer | 0.93 / 0.63 | 0.72 / 0.56 | 1.16 / 1.03 | 0.45 / 0.42 |

Ablations found the cause in the non-rigid residuals:

- Removing the head transform barely changed pop.
- Removing the eye and body residuals brought pop to FlashHead level, but
  then the lids never closed.
- Rebuilding the layer against a smoothed driver did not help.

The teacher's landmark-tracking noise in the eyes and hair no longer
matches the rest of the face once grafted onto another utterance, so the
warp mesh tears.

`clean()` in `motion_layer.py` replaces those residuals:

- The eye points follow a linear blink basis fitted on the library's
  residuals and driven by the sampled blink activations.
- The body residual and sampled head transform are smoothed with σ = 2
  frames. Speech no longer uses either (see below).

This brought pop to about 1.0–1.4× FlashHead, but the face still slid
inside the hair. `slide_fidelity.py` measures that: the mean optical
flow of the inner face minus that of the hair at the sides and top,
accumulated over 1 s windows. The cleaned layer drifted 11.4 px (Ingrid)
and 12.8 px (Eva) per second, against FlashHead's 4.8. The cause: the
layer removed the driver's head motion from the face points only and
applied a head transform from another clip to the face points only.
Face and hair followed different heads. The same mismatch put the eyes
12–14 px RMS (up to 34 px) from FlashHead's.

Speech now uses the driver's own head for all points, plus blink-basis
eye offsets:

| Ingrid / Eva | FlashHead | Sampled head | Driver head |
| --- | ---: | ---: | ---: |
| Face–hair drift per 1 s, median (px) | 4.8 / 4.8 | 11.4 / 12.8 | 3.0 / 5.8 |
| Eye-region offset from FlashHead, RMS (px) | | 12.1 / 13.7 | 6.5 / 6.6 |
| Eye-region offset from FlashHead, max (px) | | 25.7 / 34.3 | 15.3 / 14.7 |
| Eye pop, mean / median | 0.82 / 0.58 (Ingrid) | 0.93 / 0.63 | 0.87 / 0.58 |
| Face pop, mean / median | 1.04 / 0.93 (Ingrid) | 1.16 / 1.03 | 1.08 / 0.92 |

On the friendly and smile `happy` clips the drift is 8.0 and 8.7 px,
against FlashHead's 7.7 and 8.1. Idle drifts 0.19 px against
FlashHead's 0.17. Ingrid blinks 4 times, 8.9 px deep from a 12.0 px open
lid; FlashHead reaches 11.2 px. `--raw` grafts the uncleaned residuals,
for comparison only. The sampled-head variant was removed after review.

The face does not shrink. Rendered face height (forehead to chin),
eye-to-lip distance and width are within 1 px of FlashHead's on
average, and an affine fit of the head region gives scale 1.00 in both
axes. FlashHead does dip its head during speech, which moves the face
lower in the hair. The driver predicts those nods only partly (eye-height
correlation 0.48), so at some moments our face sits up to 15 px higher
and looks shorter. Amplifying the driver's head motion raised the error.
Fed FlashHead's own motion, the atlas places the eyes within 2 px.

Remaining issues:

- The head moves less than FlashHead's, and nods are not synchronised
  with FlashHead's.
- Mid-blink frames showed the iris faintly through the closing lid; see
  [blink donors](#blink-donors-in-the-eye-atlas) for the fix.
- Mouth pop on the smile portrait stays at 2.0–2.9, against FlashHead's
  1.6. The raw layer showed the same, so it comes from the smile driver.

The normal-speed comparisons (FlashHead, sampled head, driver head, each
with an eye close-up) are `comparison-driver-head-ingrid.mp4`,
`comparison-driver-head-eva.mp4`, and
`pack/atlas/{friendly,smile}/comparison-driver-head-*.mp4`. They predate
the blink donors.

**Second portrait.** The same chain was repeated for the friendly
portrait. The friendly corpus uses the same audio, rendered by FlashHead
from that portrait.

- **Atlas:** built from 847 frames of 11 friendly corpus clips across the
  styles. The fit, refinement and steady-lid steps took about 5 s.
  `concat_clips.py` assembles the training clip.
- **Driver transfer:** the neutral driver was trained only on
  neutral-portrait motion. It drives the friendly portrait by adding its
  predicted displacement to the friendly reference landmarks.
  - Friendly holdout, 40 clips: opening correlation 0.916, error 1.83 px,
    closed-lip recall 0.70, jaw correlation 0.82.
  - Same sentences on the neutral portrait: 0.917, 1.80 px, 0.73 and
    0.81.
  - One driver can therefore serve several portraits of the same face.
  - A driver trained on both corpora (`--corpus` repeated) raised
    closed-lip recall on the 80 holdout clips of each portrait from 0.71 to
    0.73. Opening correlation stayed at 0.91. On the "Proef maar" clips,
    Ingrid dropped to 0.79 correlation and Eva's closed-lip recall to 0.35.
    Both changes are within seed variance. Pooling adds no clear benefit,
    because both corpora use the same sentences.
- **Visual check:** three held-out clips, rendered with the driver and
  layer, are compared with FlashHead in
  `pack/atlas/friendly/comparison-friendly.mp4`, which uses the raw layer;
  see the image-level check above for its artefacts and the fix. Brows are
  sometimes tenser than FlashHead's.

**Third portrait.** The smile portrait went through the same steps, with
the same 11 training clips. Its open, smiling mouth differs more from the
neutral portrait, and transfer suffers:

| Smile holdout, 80 clips | Neutral driver | Smile-only driver | Pooled, three portraits |
| --- | ---: | ---: | ---: |
| Lip-opening correlation | 0.89 | 0.90 | 0.89 |
| Lip-opening error (px) | 2.44 | 2.11 | 2.42 |
| Closed-lip recall | 0.64 | 0.63 | 0.67 |
| Jerk vs teacher | 0.73 | 0.88 | 0.71 |

A driver trained only on the smile corpus fits the smile portrait best.
On the neutral portrait it falls to 2.42 px error. Pooling three
portraits into one model averages their mouth shapes and does not help
the smile. A per-portrait driver costs 20 s of training and 5 MB.
`pack/atlas/smile/comparison-smile.mp4` compares three held-out clips
with FlashHead, using the smile driver and the raw head and blink layer.
The smile and teeth stay sharp. The driver-head versions are in
`comparison-driver-head-smile.mp4`.

**Idle state.** FlashHead rendered six 12 s clips per base from
near-silent input (brown noise at -55 dBFS): 18 clips in about 2.5
minutes on the DGX Spark. In those clips the mouth stays closed, eyes
blink 10–20 times per minute, and the head moves 0.02–0.12 px per frame,
about a tenth of its speaking speed. The speech driver should not run
while idle: on near-silence it parts the lips by 4.4 px against
FlashHead's -0.2 px. `motion_layer.py --idle` therefore replaces the
driver output with the portrait's rest face and samples a layer built
from the idle clips. A 20 s neutral render keeps the mouth closed, with
12 blinks per minute and 0.03 px per frame of head motion. Idle layers
for the three bases add 72 s of motion each.
`pack/atlas/comparison-idle-neutral.mp4` compares FlashHead with the
render.

#### Blink donors in the eye atlas

**Symptom.** Reviewers saw shimmer around the eyes in some frames, for
example at the end of "Kijk" in Eva's clip (frames 67–71). There, the
layer adds a blink: the lid opening falls from 47 to 17 and back to 44 in
five frames. The render showed a smeared lid with the iris ghosting
through it, and a wavy brow.

**Cause.** The steady-lid atlas keeps only frames where the lid opening
changes by at most 4.5 units per frame. FlashHead's lids snap shut within
one frame, so almost no blink frame passes: of 74 training frames with an
opening below 30, 3 are steady. The neutral atlas held 8 of its 128 eye
donors below 35, and one near 11. During a blink each frame therefore
used a single donor (effective donor count 1.9), and consecutive frames
swapped to a different donor, with its own lighting and iris position
(weight change 0.63 per frame).

Two cheaper checks failed first:

- Restricting donors to similar lid openings left the residual brightness
  change unchanged (p95 30–33).
- A per-frame flicker measure after flow compensation cannot separate
  this artefact from the blink itself. FlashHead scores one high frame
  per blink, as its lid snaps shut; our layer blinks over 4–5 frames.

**Fix.** `clean_eye_atlas.py --blink-donors 48` adds 48 exemplars,
chosen by farthest-point sampling from training frames with an opening
below 35, to the 128 steady ones. Each donor's lid landmarks keep it away
from open-eye targets: on open frames blink donors get at most 3% of the
weight on the neutral portrait, and 10% on one friendly frame, with no
visible double lid. All three bases were rebuilt (the smile portrait's
right eye had 38 blink frames to add).

| Mid-blink frames | Previous | Blink donors |
| --- | ---: | ---: |
| Effective donors, Eva / Ingrid | 1.9 / 1.7 | 4.6 / 4.7 |
| Effective donors, friendly (3 clips) | 1.4–2.0 | 4.4–6.2 |
| Effective donors, smile (3 clips) | 1.3–1.7 | 3.1–4.2 |
| Eye pop, mean, Ingrid / Eva | 0.87 / 0.96 | 0.83 / 0.91 |

The blend now crosses more donors per frame, so the weight change per
blink frame rose to 0.77–0.86. Each frame is a plausible half-closed lid
rather than one unrelated donor, so the swaps no longer read as shimmer.
Mid-blink lids are softer than FlashHead's. Mouth pop, face–hair drift
and open-eye frames are unchanged, and render speed stays at 72–76 fps.

`comparison-blink-ingrid.mp4`, `comparison-blink-eva.mp4` and
`pack/atlas/{friendly,smile}/comparison-blink-*.mp4` show FlashHead,
the previous render and the blink-donor render, with an eye close-up.
These, and the render speed above, predate the brow box below.

#### Brow box in the eye atlas

**Symptom.** On the friendly base, the eyebrow looked cut off at "lijk"
in "Heerlijk" (`nl-eva-happy-008`, frames 8–18), where FlashHead raises
the brows.

**Cause.** The eye boxes were 88×88 px from y=145, but the brow
landmarks sit at y≈117–140, and the right eye's inner brow ends left of
its box. The eye mask includes a 10 px band around the brow at weight
0.88, so the box edge clipped it at 0.88–1.0 in nearly every frame. The
patch replaced only the lower half of each brow; when the donor brow rose,
it split from the base brow along the box's top and inner edges.

**Fix.** `clean_eye_atlas.py --brow-boxes` crops eye exemplars to
130×142 and 144×142 px boxes that hold the brow band and the grown lid
cover over every corpus frame of the three bases. The atlas stores the
box as `eye_*_box`. The renderer uses that box and fades the blend to
zero within 6 px of its edge. Atlases without a stored box render as
before. Donor selection is unchanged.

The seam metric is the excess grey-level step across the old box's top
and inner edges, above the step between neighbouring rows or columns.

| Worst frame, per clip | FlashHead | Previous | Brow box |
| --- | ---: | ---: | ---: |
| Top edges, 8 clips | 1.4–4.2 | 15–49 | 0.9–2.2 |
| Inner edges, 8 clips | 0.9–1.9 | 1.6–11 | 1.0–2.2 |
| Brow pop, mean, Ingrid / Eva / friendly | 0.76 / 0.66 / 0.78 | 0.57 / 0.66 / 0.73 | 0.55 / 0.63 / 0.65 |

Eye pop changed by 0.03 or less. Larger patches cost render speed: 50–54
fps on the neutral and friendly bases and 58–62 fps on the smile base,
against 72–80 fps before, still twice real time. Our brows still move
less than FlashHead's (brow warp 0.21–0.26 against 0.33–0.39).

`comparison-brow-{ingrid,eva}.mp4` and
`pack/atlas/{friendly,smile}/comparison-brow-*.mp4` show FlashHead, the
previous render and the brow-box render, with a close-up of eyes and
brows.

#### Unseen sentences

The held-out corpus clips share their text with training clips in other
emotion styles, so they do not test new wording. Eight new Dutch
sentences (4.2–8.2 s, longer than any training clip's 4.4 s) were
synthesised with Phonon for Eva and Ingrid. Each was rendered by the
pipeline without a teacher (driver, motion layer, atlas renderer) on the
three bases. The same 16 recordings were rendered by FlashHead Lite on
the Spark as a reference (1.24–1.38× real time) and their motion
extracted. Medians over 16 clips per base:

| Measure | Neutral | Friendly | Smile |
| --- | ---: | ---: | ---: |
| Lip-opening correlation with FlashHead | 0.83 | 0.83 | 0.83 |
| Lip-opening amplitude, ours ÷ FlashHead | 0.97 | 0.97 | 1.01 |
| Audio–mouth sync, FlashHead / ours | 0.35 / 0.34 | 0.36 / 0.34 | 0.36 / 0.35 |
| Mouth pop, FlashHead / ours | 1.39 / 1.68 | 1.40 / 1.89 | 1.61 / 2.76 |
| Eye pop, FlashHead / ours | 0.87 / 0.83 | 0.89 / 0.87 | 0.82 / 1.01 |
| Brow warp, FlashHead / ours | 0.29 / 0.23 | 0.29 / 0.25 | 0.35 / 0.35 |

Audio–mouth sync is a teacher-free score: the peak correlation, within
±6 frames, between frame-to-frame change in the mouth box and the
audio-energy onset. Pop and warp come from `flow_fidelity.py`. The table
predates the mouth step limit below.

- **Articulation generalises but loses timing detail.** The opening
  amplitude holds, including in the 8 s sentence. The per-frame
  correlation falls from a median of 0.92 on the 80 held-out friendly
  clips to 0.83 (lowest 0.71). The driver was trained on at most 285
  sentences.
- **Sync matches FlashHead.** Both score about 0.35 on these sentences,
  against 0.47 for FlashHead on held-out clips; the lower score reflects
  the content, not the renderer.
- **Mouth pop was a renderer gap, not a generalisation gap.** Four
  held-out clips per base show the same excess (friendly 1.85 against
  1.46, smile 2.52 against 1.55).
- **Eyes and brows behave as on held-out clips.** Neutral and friendly
  brows still move less than FlashHead's.

#### Mouth donor step limit

Rendering the four held-out smile clips from FlashHead's own extracted
motion still gave a mouth pop of 2.28, and removing the mouth patch
dropped it to 1.54. So the pops came from the mouth atlas blend, not from
the driver. Detail restoration and the patch's colour shift had no
effect. The cause is abrupt changes in donor weights: the history prior
fades donors that are far from the current features, so a new nearest
donor can take over within a frame.

The renderer now limits how much mouth donor weight may move per frame
(`MOUTH_STEP = 0.5`, as total variation). A still mouth keeps a sharp,
narrow blend; only switches are spread over a few frames. Alternatives
measured on the same clips, with mouth sharpness as the Laplacian
variance in the mouth box:

| Smile base, driver motion | Mouth pop | Mouth sharpness |
| --- | ---: | ---: |
| FlashHead | 1.55 | 64.7 |
| Previous renderer | 2.52 | 64.2 |
| Mouth temperature 30, history speed 9 | 1.75 | 57.9 |
| Mouth temperature 45, history speed 9 | 1.56 | 54.0 |
| Step limit 0.35 | 1.33 | 58.2 |
| **Step limit 0.5 (chosen)** | **1.57** | **59.9** |
| Step limit 0.7 | 1.96 | 61.5 |

On the friendly base the limit lowers mouth pop from 1.85 to 1.33
(FlashHead 1.46) and sharpness from 58.3 to 55.7. On the unseen
sentences, mouth pop is now 1.30 / 1.38 / 1.80 on the neutral, friendly
and smile bases (FlashHead 1.39 / 1.40 / 1.61). Audio–mouth sync rose
to 0.35–0.37, and eye and brow scores are unchanged. The cost is a
4–7% softer mouth during transitions; the visual effect is not yet
reviewed.

`unseen-{friendly,smile,neutral}-*.mp4` show FlashHead and the render
with the step limit side by side, for the long sentence on the friendly
base and two others.

#### Brows, blinks and expression styles

These checks follow up on "brows move less than FlashHead's"; none led
to a renderer change.

- **Brows.** On the four held-out friendly clips, landmark brow
  amplitude in our render is 93–98% of the teacher's. The flow-based
  brow warp is lower (0.28 against 0.37), but most of that gap is
  texture boil in FlashHead: on still frames the teacher scores 0.166
  against our 0.103. Driver brow pop (0.62) stays below the teacher's
  (0.79).
- **Blinks.** On the 48 unseen clips, the driver blinks 27 / 27 / 25
  times per minute against the teacher's 37 / 35 / 26 (neutral, friendly,
  smile). Both blinks last 4 frames, and closure is slightly shallower
  (0.24 against 0.17–0.20 of the open lid).
- **Expression styles.** Across 140 corpus clips per style, FlashHead's
  per-style brow and lid offsets from the `neutral` style are below 1 px
  (interocular distance 121 px), within the 1.2 px spread between clips.
  Only `attentive` (brows about 1 px lower) and `surprised` on the smile
  base (0.7 px higher) stand out. FlashHead does not render the speaking
  style as a facial expression, so corpus style averages cannot supply
  the `concerned` and `surprised` offsets of the proposed avatar pack.
- **Authored brow offsets.** As a prototype, fixed landmark offsets were
  added to the driver motion before rendering: all brow points up 6.75 px
  for `surprised`, inner brows up 5 px and inward for `concerned`, faded
  in and out over 10 frames. The renderer's face warp follows them: the
  brow band moves 2–5 px with little change elsewhere (mean grey-level
  difference below 1.6 outside the brows), and brow-band frame-to-frame
  change stays at its speech-only level (95th percentile 11.8–12.4
  against 11.9). Visual review shows clean raised and knitted brows on
  one neutral-base clip; larger offsets and other bases are untested.
  `authored-brows-nl-eva-neutral-000.mp4` shows speech only, surprised
  and concerned side by side, with an eye close-up row.

## Analysis

Median short and long Ampixa calls are 1.23× and 1.26× playback speed.
All three long runs pass the 0.960 s mean and p95 submission screen, and
their mean sits below the 0.800 s headroom target. Warm long whole-call cost
amortizes to 0.763–0.767 s per 24 frames, around 1.8× Spark's published
0.424 s of generation. Spark measures another model and covers a different
timing boundary. The five-minute queue, concurrent inference, interruption,
and end-user lip-sync checks are outstanding.

Ampixa ingests and encodes the complete audio before rendering, then
generates motion in 80-frame (3.2 s) windows with 10-frame overlap.
Re-running the audio and motion stages on cumulative 200 ms prefixes, with
fixed noise, changed expression predictions for the first five frames as
future audio arrived. For this clip, first-five-frame audio-feature error
reached roughly 10⁻⁷ RMS at a 1.0 s prefix. Expression error against the
full-utterance render was 0.0030 RMS at 0.2 s, 0.00088 at 1.0 s, and below
5 × 10⁻⁷ at 3.6 s. This diagnostic recomputes from the start each time.
The perceptual threshold and a stateful stream remain to be tested.
Cutting speech into independent MP4 calls discards the
continuity that Ampixa provides inside a whole call. [Audio and motion
implementation](https://github.com/Ampixa/talkinghead/blob/7200e67e3522fb4875bd64d3024d58872ad36445/ampixa_talkinghead/avatar.py)

For FlashHead, real time requires removing 1.004 seconds per chunk. An earlier Mac
profile spent about 1.15 seconds denoising alone, plus 0.61–0.63 decoding
and 0.17–0.18 encoding motion. Spark reports 285 ms denoising and 139 ms
decoding. The Mac report estimates 24.45 effective TFLOP/s needed for
even a subset of operations versus 13.6–14.5 measured on two large kernels.
Those samples establish no hardware ceiling. They favor reducing computation
across both stages. Even halving the earlier denoising time alone would
save only about 575 ms if everything else stayed constant.

At realistic batch size the tested MLX four-bit FFNs lost to dense BF16.
Direct Metal FP4 also took roughly twice as long with inputs already packed.
The measured benefit of a fused VAE block did not reliably survive a full
chunk. Adding those isolated gains would overstate the case for parity.

## Limitations

The published timings may cover different work, especially feedback and
delivery. Confirm matching resolution, settings and stage boundaries before
claiming parity. Short warm runs cannot establish sustained playback,
perceptual equivalence or conversational latency.

The upstream audio model is evaluated for English and Nepali. Ampixa runs
on arbitrary speech PCM and accepted both local test languages. Dutch and
other languages still need perceptual checks for closures, rounding and
coarticulation on representative voices and utterances. Container timestamp
alignment alone gives no evidence that the mouth leads or follows the
audio correctly. [Ampixa training and evaluation notes](https://github.com/Ampixa/talkinghead/blob/7200e67e3522fb4875bd64d3024d58872ad36445/TRAIN.md)

The Ampixa runtime and weight repos declare Apache-2.0 and upstream notices
credit MIT components including LivePortrait. The runtime package also
contains separately licensed example media. The local package contains
the portrait, inputs, and rendered assets. Piper 1.8.0 declares GPL-3.0-or-later, and
the Nathalie voice card identifies CC0 source data.
[Runtime notices](https://github.com/Ampixa/talkinghead/blob/7200e67e3522fb4875bd64d3024d58872ad36445/NOTICE),
[Piper license](https://github.com/OHF-Voice/piper1-gpl/blob/main/COPYING),
[Nathalie voice card](https://huggingface.co/rhasspy/piper-voices/blob/v1.0.0/nl/nl_BE/nathalie/medium/MODEL_CARD).

The Phonon Dutch checkpoint declares CC BY-NC 4.0. MuseTalk and the MLX
conversion declare MIT terms, with a separate upstream caveat on commercial
use of the HDTF dataset. This comparison uses each candidate for local
research. [Phonon checkpoint](https://huggingface.co/gradium/phonon-40m-nl),
[MuseTalk notices](https://github.com/TMElyralab/MuseTalk#disclaimerlicense),
[MLX conversion](https://huggingface.co/mlx-community/MuseTalk-1.5-fp16).

## Alternatives for streaming speech

Ampixa's gestures are head poses such as nods, tilts and looks. A hand wave
needs a wider, authored motion clip or a body rig. One route is to prepare
a matching rendered wave as the base video and use a speech-driven mouth
editor such as MuseTalk to revoice the face while retaining the body
performance. A wave without simultaneous speech can also play as a separate
asset. The video route still needs local checks for pose changes, hands
crossing the mouth, cut transitions, and each target language. Ampixa can
accept an input video, but composites an animated face region and registers
the source per frame. Its pose retention and cost on waving footage are
unmeasured here. [Ampixa API](https://github.com/Ampixa/talkinghead/tree/7200e67e3522fb4875bd64d3024d58872ad36445#options)
and [MuseTalk](https://github.com/TMElyralab/MuseTalk).

### Custom option for a fixed portrait

Move expensive synthesis into avatar preparation. For a frontal pose,
generate a short calibration performance offline using a local renderer.
Include silence, closed lips, rounded vowels, wide vowels and lip-to-teeth
contact at several jaw openings. Select clean lower-face patches, align
them to neutral landmarks and store texture, mesh offsets and feather masks.
Hold out unrelated sentences for testing. A still alone supplies no
evidence of teeth or tongue appearance. Review invented detail explicitly.

At runtime use local TTS phoneme timings when available, otherwise test
a small streaming audio-to-viseme predictor. Schedule transitions using
neighboring sounds, preserving complete p/b/m closure. Drive a cheek and
jaw mesh, warp selected patches into the same geometry before blending,
and switch mouth interiors at compatible poses to avoid doubled teeth.
Composite on the GPU. Synchronize to the audio clock and return to neutral
on interruption. Add blink and idle motion only after articulation passes.
For moving heads, track pose and limit motion to covered angles.

Keep the avatar replaceable by storing the portrait, aligned crop, masks,
canonical neutral pose, and renderer-specific cache with each avatar.
Warm a newly selected avatar against the same interface. If hand-built
mouth textures lack articulation, test a small per-avatar adapter fitted
offline on aligned, local FlashHead samples of that portrait. Hold out
Dutch and English phrases, unseen poses, and head turns to test reuse across
language and different utterances. Check permitted uses of the teacher,
weights, and generated training material before any redistribution. Training
cost, adapter size, and ability to preserve lip details are unmeasured.

### Separate gesture clips with a shared facial renderer

The user described Pixel's workflow as using LTX-2.5 to prepare scene or
gesture clips independently of speech. Follow that separation by using
silent idle, listening, and wave clips as bases and applying the same
speech-driven mouth renderer to whichever base is currently playing.
Prepare each clip with the same portrait, camera framing, lighting, and
neutral entry and exit poses. Align poses and blend a short overlap before
the mouth pass, then keep the mouth pass on one audio clock across the cut.
Include hand occlusion and changing head angles in a future gesture test.
An offline face edit on moving footage establishes compatibility with one
base clip. Live switching and seamless joins require their own tests.

## Open items

[0122](../../TASKS/0122-mac-video-avatar.md) remains open for paired review on
three portraits, bilabial closure timing, eyelid timing on downward glances,
gesture entry and exit, interruption,
and concurrent local playback on a candidate with incremental speech input.
