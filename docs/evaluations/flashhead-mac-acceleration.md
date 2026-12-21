# FlashHead acceleration on Apple Silicon

Status: source review and isolated MPS, Metal and MLX experiments updated
2026-12-16. No full-resolution real-time Mac implementation has been demonstrated.

## Summary and recommendation

**Keep the compiled MPS denoiser and optimize the dense feed-forward layers
and the LTX video convolutions together.** At 512 × 512, four steps and
25 fps, a paired change saved **48 ms**: from 2.042 to
1.994 s per 24 delivered frames (about 12 generated fps). It avoids only
decoder work that cannot affect those frames and packs bytes on the GPU.
All 72 tested frames and all three next-chunk motion states matched exactly.
In a second paired test with this change already applied, compiling and
reusing audio conditioning reduced 2.015 to **1.964 s**, matching 48
sampled frames and feedback exactly. That leaves **1.004 s to remove per
0.960 s of playback**. Even eliminating the entire VAE would leave the
denoiser alone over budget.

**Keep the FFN weights pretransposed and match the VAE's reduction
order.** The former saved about 0.2 ms per FFN in isolation. A revised
Metal PixelNorm + SiLU + halo kernel preserved all sampled step outputs,
BF16 frames, posterior moments, RGB bytes and feedback over three chunks.
It saved about **10% per tested residual block**. The whole-chunk
comparison was noisy and did not establish a net gain. Spatial Winograd
and packed QKV with custom RMSNorm/RoPE still changed recurrent output.
These separate experiments cannot be added as independent gains.

Four-bit weights are not the first speed lever. Selective audio.cpp Q4
saved memory but not time. On this M4 Max, MLX affine Q4, NVFP4 and
MXFP4 all **won at one row** but lost by 11–12% on a **real 1,280-row
Lite FFN**. They compress weights, not the BF16 matrix arithmetic.
Pre-dequantizing the same Q4 values restored dense matrix speed. Direct
**Metal 4.1 FP4 × FP4** also worked here, but took 4.58 / 5.13 ms vs
2.34 / 2.40 ms dense for the two matrices, even with prepacked inputs.

Compiling the Lite VAE and expressing RoPE using real arithmetic alone did
not establish a further meaningful improvement. Keep these research-only
Lite prototypes out of the production path.

## Scope

Identify actionable ideas from
[SoulX-FlashHead](https://github.com/Soul-AILab/SoulX-FlashHead/tree/8ca0f753181ec972eb6eff8455638f0878a74317)
and Apple Silicon inference tooling without sacrificing the user's preferred
full-resolution visual quality. This does not evaluate LiveAvatar; see the
[separate evaluation](liveavatar-performance.md).

## Method and hardware

Reviewed upstream code at `8ca0f753181ec972eb6eff8455638f0878a74317`, the
community MPS port and Metal quantization sources. Local inference used the
same M4 Max (40 GPU cores, 128 GB unified memory), synthetic Mira portrait,
Dutch Phonon sample, original Lite weights run in BF16 and four-step settings as the
[earlier MPS measurements](sparklive-photoreal-avatar.md#follow-up-apple-mps-runtime-15-december-2026).
Experiments were offline, isolated and not run with a concurrent Sodalis LLM.
They did not change production code or the existing experiment page. The 4-bit
conversion, test harnesses and output remain in session files; they are not
part of Sodalis or the published model packages.

The follow-up used macOS 27.2.1, PyTorch 2.15.0
([build `d0f2af8`](https://github.com/pytorch/pytorch/tree/d0f2af8b66b20da4baa50644c0cd3f887a2eae2e/aten/src/ATen/native/mps/operations))
with optional MPS CPU fallback disabled, and a separate, already installed
MLX 0.30.6. No new models, dependencies or services were needed. The local
`Model_Lite`, `VAE_LTX` and `wav2vec2` safetensors headers actually list
843, 190 and 212 **FP32** tensors respectively. The port casts DiT and VAE
on load; the audio encoder and its output are FP32. File sizes are not
resident BF16 memory. The preinstalled runtime shader compiler works;
`xcrun` could find neither `metal` nor `xctrace`. The measurements below
are wall-clock experiments and activation hooks, not a Metal counter trace.

## Results

The upstream
[pipeline](https://github.com/Soul-AILab/SoulX-FlashHead/blob/8ca0f753181ec972eb6eff8455638f0878a74317/flash_head/src/pipeline/flash_head_pipeline.py)
compiles both the denoiser and VAE. Its opt-in lossy path also includes FP8
GEMM and, for Pro, optimized VAE operations; the model has an optional
[fused RMSNorm/RoPE Triton kernel](https://github.com/Soul-AILab/SoulX-FlashHead/blob/8ca0f753181ec972eb6eff8455638f0878a74317/flash_head/src/modules/fused_rmsnorm_rope.py).
These CUDA/Triton operations cannot simply be switched on in Metal. The
[upstream README](https://github.com/Soul-AILab/SoulX-FlashHead/blob/8ca0f753181ec972eb6eff8455638f0878a74317/README.md)
reports Pro at 30.6 FPS on an RTX 5090 with lossy acceleration, versus
20.2 FPS without; these are vendor claims on a different GPU, not Mac results.

| 512 × 512, four steps | Warm chunk times | Interpretation |
| --- | --- | --- |
| Compiled denoiser, existing test | 2.001–2.019 s, two chunks | Still over the 0.96 s playback interval |
| Compiled denoiser and Lite VAE | 2.057–2.083 s, two chunks | No demonstrated improvement; first chunk 31.3 s including compilation |
| Compiled denoiser and real-arithmetic RoPE adaptation | 1.988–1.998 s, two chunks | Too close to baseline to establish a meaningful speedup; first chunk 45.8 s |

These are short separate runs on different days, not a controlled statistical
comparison. The real-arithmetic experiment adapted upstream's idea to the
port's float32 RoPE; it did not port upstream's whole implementation or
prove identical output. Encoded videos had an aggregate SSIM of 0.988 for the
real-RoPE and baseline runs; that alone does not establish perceptual
equivalence or isolate the source of differences.

In the earlier full-size compiled run, each warm chunk spent roughly 1.15 s
in four denoising steps, 0.61–0.63 s decoding the VAE, 0.17–0.18 s encoding
motion and 0.05 s on color correction. These are individual in-loop timers,
not a full GPU profile; transfer, synchronization and interactions still
need profiling. For comparison, the different audio.cpp Metal/Q8
implementation spent roughly 2.29 s in VAE decode and 0.74 s in color
correction. Its timings cannot be transplanted to the MPS implementation.

### Selective 4-bit audio.cpp test

The existing audio.cpp Metal binary and a locally converted GGUF were tested
with the same 512 × 512 portrait, 2.88 seconds of Dutch speech and four
steps. Only 308 denoiser tensors changed from Q8_0 to Q4_K; unchanged tensors,
including the VAE and audio encoder, were byte-compared. This is **not**
NVFP4 and is not a test of a four-bit MPS or MLX implementation.

| Model | Warm chunk time, two chunks | Peak physical footprint | GGUF size |
| --- | --- | --- | --- |
| Q8_0 baseline | 5.278 s average | 4,171 MiB | 2.85 GB |
| Selective Q4_K | 5.333 s average | 3,448 MiB | 2.09 GB |

The first chunks took 5.335 s and 5.481 s respectively. The short runs do
not establish statistical confidence, but show no speed improvement despite
lower memory use. Raw RGB videos had SSIM 0.954; three sampled frames looked
similar, but neither result establishes equivalent lip sync or perceptual
quality. This is the slower audio.cpp backend, not a direct comparison
against the BF16 MPS results.

### Fused Metal RMSNorm/RoPE experiment

An experimental single-GPU Metal shader fuses the self-attention Q/K
RMSNorm and RoPE operations for the Lite model's 1,536-wide BF16 vectors.
A synthetic 1,024-token operation test produced the same BF16 values as
the current PyTorch reference for that input. Its warm timings were 0.467 ms
per call for the eager reference and 0.013 ms for the shader, over 100 calls.
This is a microbenchmark, not a model throughput figure.

For the full model, the custom shader was registered as a PyTorch custom
operation so the denoiser could also be compiled. At 512 × 512/four steps,
the 11 warm chunks of repeated Dutch speech averaged 1.990 s with the shader
versus 2.061 s without it. Both exceeded the 0.96 s playback interval.
The runs were sequential and showed timing drift, so the roughly 3.5%
apparent gain is indicative, not a controlled estimate. A short eager-mode
comparison also showed a small improvement: 2.088–2.099 s versus
2.166–2.192 s without the shader. The first compiled chunk took 18.6 s
with the shader in the long run; a resident, prewarmed process would still
need separate interactive measurement.

The long-run encoded videos had SSIM 0.987; this does not prove equivalent
motion or lip sync. The shader handles only this fixed model shape and single
GPU, and has not been validated on varied portraits, audio, or concurrent
workloads. It is not integrated into the experiment page or product.

### What this Mac actually runs

Source coordinates below are relative to `models/audio-cpp-experiment/`.
`P` is the [community port at `e7dc9cb`](https://github.com/manmastersg/soulX-flashhead-local/tree/e7dc9cbe563684b97670f66d19dcf8d2aa2c9045)
in `flashhead-mps/`; `M` is its
[flash_head_model.py](https://github.com/manmastersg/soulX-flashhead-local/blob/e7dc9cbe563684b97670f66d19dcf8d2aa2c9045/flash_head/src/modules/flash_head_model.py),
`G` its
[flash_head_pipeline.py](https://github.com/manmastersg/soulX-flashhead-local/blob/e7dc9cbe563684b97670f66d19dcf8d2aa2c9045/flash_head/src/pipeline/flash_head_pipeline.py).
The missing LTX autoencoder sources came from `flashhead-upstream/`
([`8ca0f75`](https://github.com/Soul-AILab/SoulX-FlashHead/tree/8ca0f753181ec972eb6eff8455638f0878a74317/flash_head/ltx_video/models/autoencoders));
the corresponding Python files matched locally. The following uses runtime
hooks and `P/weights/Model_Lite/config.json:4–23`, **not** the Pro-like
dimensions in some inline comments.

1. `P/generate_video.py:160–195`, `P/flash_head/configs/infer_params.yaml:1–10`
   and `P/flash_head/inference.py:26–35,56–76`: `stream` advances the
   eight-second, initially silent audio ring by 15,360 samples at 16 kHz.
   Wav2Vec2 processes all 128,000 samples; gather centres 167–199 with
   offsets −2…2, clamped at the right edge. The result is
   `[1,33,5,12,768]`. This is neither the earlier two-second Spark ring
   nor the port's `once` path. `P/flash_head/audio_analysis/wav2vec2.py:30–52`
   interpolates before the contextual encoder: blindly reusing old hidden
   states as the window moves is not equivalent.
2. `G:163–205,230–318`: the repeated portrait is encoded **once**. Lite
   overwrites the leading noise with **one** reference latent initially,
   then **two** motion latents on later chunks, at every step and before
   decoding. Four calls, not eight: the extra unconditioned pass is for
   `pretrained`, not Lite. Keep the shifted `[1000,750,500,250,0]`
   schedule and the generator sequence (including the zero-weight final
   noise draw). Both input and reference have shape `[128,5,16,16]`.
3. `M:357–399,406–490,524–556`: channel concatenation plus a 1³ patch
   convolution gives **1,280 tokens**, 5 × 16 × 16. The audio adapter takes
   one five-position window then four groups of 12 positions (3 + 6 + 3),
   producing `[1,5,32,1536]`. Each of 30 blocks runs four times. Self
   attention spans all 1,280 tokens; cross attention is five independent
   groups of 256 queries on **32** keys, not 1,280 queries on 160 shared keys.
   `has_image_input=false` does not mean the portrait can be removed.
4. `P/flash_head/ltx_video/ltx_vae.py:37–64` and upstream
   [config mapping:106–136](https://github.com/Soul-AILab/SoulX-FlashHead/blob/8ca0f753181ec972eb6eff8455638f0878a74317/flash_head/ltx_video/utils/diffusers_config_mapping.py):
   the **noncausal** decoder expands 5 → 9 → 17 → 33 times and 16 → 32 →
   64 → 128 spatially, then unpacks 4 × 4 patches to 512 × 512 RGB.
   The causal encoder consumes the **last nine corrected frames** to
   condition the next chunk. The stream delivers indices 9–32, including
   on chunk zero. Substituting the previous noise suffix for the encode,
   dropping the first nine frames at decoder input, or reusing DiT self
   K/V would all change inputs on which visible frames depend.

Unlike this port (`M:113–149,183–209`), upstream
[shares a real RoPE table across blocks](https://github.com/Soul-AILab/SoulX-FlashHead/blob/8ca0f753181ec972eb6eff8455638f0878a74317/flash_head/src/modules/flash_head_model.py#L505-L512)
and gates its Triton route on CUDA, BF16, batch one and lossy acceleration.
Its [FP8 linear operator](https://github.com/Soul-AILab/SoulX-FlashHead/blob/8ca0f753181ec972eb6eff8455638f0878a74317/flash_head/fp8_gemm.py#L12-L49)
uses vLLM/CUDA. Neither Pro's Wan VAE nor CUDA graph flags describe this
Lite workload.

### Paired full-size experiment: remove only unobservable work

**Implemented in session files, not the port.** The last decoder stage
has four two-convolution residual blocks, then one output convolution.
Each 3³ convolution depends on one frame either side; PixelNorm reduces
channels only, and SiLU and patch unpacking do not mix time. Therefore
all 33 inputs to this stage matter, but after convolution one, output 0
cannot reach a delivered frame; after convolution two, outputs 0–1 cannot,
and so on. Omit the **left** duplicate, keep the right duplicate, and
advance the skip branch by two samples per block. The nine successive
output lengths are 32 down to 24, saving about 0.571 trillion direct
operations. No output frame, diffusion step or spatial sample is removed.
This depends on the exact architecture, not merely the name “causal VAE”.
See upstream `causal_conv3d.py:44–59`, `pixel_norm.py:5–12` and
[causal_video_autoencoder.py:731–797,1046–1072,1204–1265](https://github.com/Soul-AILab/SoulX-FlashHead/blob/8ca0f753181ec972eb6eff8455638f0878a74317/flash_head/ltx_video/models/autoencoders/causal_video_autoencoder.py#L1204-L1265).

The port's Lab mean and population standard deviation are per frame over
height and width (`P/flash_head/utils/utils.py:106–182`), so only those 24
frames need correction. Keep the motion input in model precision. After
the normal FP32 range conversion and clamp, cast to contiguous uint8 on
MPS before staging **18 MiB**, rather than copying **72 MiB** of FP32
and truncating on the CPU. No codec or quality setting changed.

`tail.py:5–72` used the same resident, static compiled DiT in both arms.
One warm-up chunk per path, then **A–B–B–A**, three consecutive chunks
per arm per pass; six warm timings per variant, only 72 distinct frames.
Each pass resets the rolling audio, portrait state, dedicated MPS noise
generator (42) and global RNG (303), reusing the same prepared anchor.
The port's `base_seed` alone does **not** seed every draw: LTX calls
posterior `.sample()` without a generator, including on motion feedback
(`ltx_vae.py:38–41`; installed `diffusers/models/autoencoders/vae.py:691–713`).
Earlier encoded-video differences cannot be assigned to a kernel alone.

| Warm mean, ms per 24 frames | A: port + compiled DiT | B: decoder tail + GPU byte staging |
| --- | ---: | ---: |
| Ring, Wav2Vec2 and gather | 18.4 | 18.7 |
| Four denoise steps including updates | 1,165.5 | 1,160.3 |
| LTX decode | 621.0 | 596.6 |
| Lab correction and motion slice | 47.9 | 35.1 |
| LTX motion encode | 176.6 | 179.5 |
| Other work through GPU-ready frames (residual) | 5.7 | 3.5 |
| Host staging including uint8 conversion where needed | 7.2 | 0.8 |
| **Total to CPU RGB** | **2,042.3** | **1,994.4** |
| Median (range) | 2,037 (2,023–2,080) | 1,986 (1,977–2,026) |

Paired result: **2.34% lower mean**, with overlapping ranges. Both B
passes had zero differing RGB bytes and zero maximum absolute difference
in the returned motion latents against A, including across chunk boundaries.
Treat unchanged-stage deltas as noise. The first A chunk took 22.29 s
including compilation, not model load. These numbers run from already
available PCM through CPU RGB, including feedback, not audio collection,
encoding, muxing, playback or browser transport. The older port timer
stops **before** `.cpu()` (`generate_video.py:190–195`).

### Compilation, conditioning and timing controls

- **Reproduced a second graph.** `M:377,429–430` creates `freqs` as a
  CPU tensor, not a registered buffer, and mutates it on first forward.
  The two-step Dynamo diagnostic (`conditioning.py:6–16`, eager backend)
  logged a CPU → MPS dispatch-key guard failure and two unique graphs.
  Placing `model.freqs` on MPS *before* `torch.compile(dynamic=False)`
  yielded one graph, 4,420 captured calls and no recorded graph breaks
  through the paired run. First step 20.52 s, second 0.290 s, versus two
  expensive steps (9.52 and 9.20 s) in the earlier compiled log. Different
  caches and warm-up conditions: this removes a specialization, not proof
  of faster cold start. Inductor still warns on complex operators; one
  graph is not one Metal kernel. Prewarm both reset and recurrent chunks
  and restore all RNG and feedback state afterward.
- **Reuse audio within a chunk.** The port recomputes `audio_proj` and
  each layer's normalized audio K and unnormalized V on all four calls
  (`M:231–246,271–289,445–486`). Only Q changes with video. Store 30 pairs of
  `[5,32,1536]` BF16 tensors (28.125 MiB); invalidate for every new
  context, stream/reset, weight, precision or device change. The inspected
  [audio.cpp source already has a conditioning graph](https://github.com/0xShug0/audio.cpp/blob/2fbd1e2c7312761411b8d46499dbe0c43019d314/src/models/soulx_flashhead/dit.cpp#L56-L81)
  and [prepares before the Lite loop](https://github.com/0xShug0/audio.cpp/blob/2fbd1e2c7312761411b8d46499dbe0c43019d314/src/models/soulx_flashhead/pipeline.cpp#L66-L81);
  this is not a claim about the different prebuilt binary. An eager MPS
  A–B–B–A test (two consecutive chunks per pass) went from 2,220 to
  2,170 ms including CPU staging, with exact RGB and feedback. Denoising
  alone went from 1,338 to 1,302 ms; do not credit the entire delta to K/V.
- **Compilation boundary mattered for quality.** `combined.py:10–56`
  separated audio grouping, projection and K/V materialization from a
  fixed-shape compiled denoiser. Both arms used the trimmed decoder and
  GPU byte packing, one warm-up each, then two chunks per pass A–B–B–A.
  With **eager** preparation the cached arm measured 1,936 vs 1,988 ms,
  but RGB mean absolute differences were 0.494 then 0.584 on the 0–255
  scale (maxima 31 and 58); motion-latent maximum error rose from 0.416
  to 0.539. **Do not select it on timing.** Compiling preparation as
  well restored zero differences in both repeats on this sample.
  Arithmetic fusion or rounding is plausible, not an isolated root cause.
  In that second run, control vs cached means were **2,015 vs 1,964 ms**
  (ranges 1,972–2,062 vs 1,939–2,000). Audio including preparation rose
  18.9 → 26.8 ms, four updates fell 1,184 → 1,137 ms; the cached arm
  also took 585 ms decode, 34.6 ms color, 177 ms motion and 4.5 ms other
  including host transfer. Count the net ~39 ms within audio + DiT,
  not every millisecond of the overall delta. Both controls slowed late;
  these are short trials, not confidence intervals or evidence that the
  earlier custom shader can be stacked without revalidation.
- **Time completed work.** The old harness redirects CUDA fences to
  `torch.mps.synchronize()`; this follow-up kept those fences and used
  `perf_counter` around the chunk, audio and host handoff. Disabling
  inner fences requires retaining an outer completion fence, and then
  inner Python timings no longer assign GPU cost. On the actual first
  FFN, host submission averaged only about 0.06 ms versus **5.19 ms**
  completed. Fence removal cannot be valued from dispatch time alone.
  The prior 11-chunk runs averaged 1,183 vs 1,137 ms of DiT and 630 vs
  608 ms of *unchanged* decode without/with the fused RoPE kernel. This
  is why the earlier 71 ms total delta is not solely attributable to it.

### Which operations warrant Metal work?

**Calculated from captured shapes**, counting a multiply-add as two
operations, not GPU counters. For 120 block visits at sequence length
1,280 and width 1,536, the two FFN matrices alone cost
`120 × 4 × 1280 × 1536 × 8960` operations.

| Dense work per baseline chunk | Trillion operations |
| --- | ---: |
| FFN expansion and contraction | 8.456 |
| Self Q/K/V/output; cross Q/output; audio K/V | 2.899 + 1.450 + 0.181 |
| Self and cross QKᵀ and probability × V | 1.208 + 0.030 |
| LTX decode and motion encode (45 Conv3d calls each) | 7.714 + 2.104 |
| **Subtotal** | **24.042** |

This excludes normalization, activations, softmax, input/output projections
outside blocks, audio, color and movement. After the decoder trim, even
the subtotal requires **24.45 effective TFLOP/s** for 960 ms. The measured
large FFN and convolution below sustain about **13.6 and 14.5** respectively
by the same convention. These are workload rates, not a hardware ceiling;
faster algorithms can reduce the direct operation count. But dispatch and
small caches alone are not credible ways to close this gap.

`probe.py` captured the first real eager block and decoder activations.
Medians of three warmed synchronized batches, **not additive stage times**:

| Operation (BF16 unless noted) | ms/call | Implication |
| --- | ---: | --- |
| Whole DiT block / FFN / one self projection | 11.35 / 5.19 / 0.484 | FFN is 59% of counted block arithmetic. FP16 FFN was 5.19 with 0.177% relative L2 error, not a speed win. |
| Self SDPA `[1,12,1280,128]` | 0.970 | Explicit contiguous inputs 1.004, FP16 including casts 1.034 |
| Cross SDPA `[5,12,256,128]` on 32 keys | 0.0445 | Explicit contiguous 0.0795, FP16 with casts 0.0978 |
| Packed self QKV / three projections **plus concatenation** | 1.330 / 1.449 | Packed projection matched, but the port doesn't need that concatenation. No demonstrated block gain. |
| Last 128-channel 3³ convolution, 33 × 128 × 128 output | 33.03 | Channels-last-3D input 86.43, equal output. Full two-convolution residual block 74.59 vs 86.78. |
| 256-channel 3³ convolution, 17 × 64 × 64 output | 16.97 | Channels-last-3D 45.61; residual block 36.09 vs 37.52 |

Convolution-only tests used the captured block input with temporal padding,
not the exact post-SiLU tensor. Block tests include normalization and
padding, whose intermediate layouts can change; do not multiply the
channels-last convolution penalty through the entire VAE.

### MLX quantization on an actual Lite FFN

`ffn.py` captured the first pre-FFN activation and its reference output;
`mlxffn.py` read the same two weight matrices and biases. Batch one becomes
**1,280 rows**, not an LLM's single-token matrix-vector multiply. This
exercises [MLX's matrix route](https://github.com/ml-explore/mlx/blob/v0.30.6/mlx/backend/metal/quantized.cpp#L1294-L1335).
Both linear layers, biases and tanh-approximate GELU were timed; MLX used
FP32 GELU arithmetic with BF16 output. MLX compiled each variant, quantized
weights once outside timing and evaluated every call with GPU completion
at batch boundaries. Three batches of ten after warm-up; medians below.

| Runtime and weight format | ms/FFN | Output L2 difference / reference L2 |
| --- | ---: | ---: |
| MPS BF16 default / `PYTORCH_MPS_PREFER_METAL=1` | 5.194 / 5.197 | 0 / 0 |
| MLX BF16, bracketing runs | 5.116 / 5.092 | 0.0066% |
| MLX affine 4-bit, group 64 | 5.652 | 2.30% |
| MLX NVFP4, group 16 | 5.719 | 2.63% |
| MLX MXFP4, group 32 | 5.765 | 6.52% |
| MLX affine 8-bit, group 64 | 5.726 | 0.51% |

This is weight-only quantization with BF16 activations, **not** a complete
MLX pipeline or an image-quality test. The default-vs-forced check ran in
separate MPS processes; the [matmul preference](https://github.com/pytorch/pytorch/blob/d0f2af8b66b20da4baa50644c0cd3f887a2eae2e/aten/src/ATen/native/mps/operations/LinearAlgebra.mm#L622-L633)
does not guarantee every linear dispatch changes. A single activation and
reused weights do not predict every layer, nor does MLX's small dense
advantage justify inter-runtime synchronization 120 times per chunk.

### Why three different four-bit formats can all lose

**Smaller stored weights do not mean four times less arithmetic.**
The MLX 0.30.6 test is weight-only: BF16 inputs, BF16 output and 35.23
billion multiply/add operations per matrix at 1,280 rows, regardless of
storage format. Each `8960 × 1536` matrix occupies 27,525,120 bytes in
BF16, 7,741,440 in affine Q4 or NVFP4, 7,311,360 in MXFP4 including
metadata. At one row, reading a weight once buys one multiply-add; at
1,280 rows it can feed many. **Even ideal** one-read/one-write traffic
for one large matrix includes 26.87 MB of BF16 input and output. These
are size calculations, not measured memory traffic. Cache reuse, tile
reloads, arithmetic, synchronization and instruction issue still matter.

`flashhead-metal-followup/sweep.py` used the same real BF16 activation
and the same hidden tensor for all contraction tests, without bias or
GELU in the matrix timings. Smaller row counts are diagnostic slices,
**not** proposals to discard tokens. Median milliseconds per call over
four warm batches in forward, reverse, rotated and reversed rotated order;
50 calls per batch through 32 rows, ten at 160, six at 1,280. Every
result submitted with `mx.async_eval`, `mx.synchronize()` before and
after each batch. These are amortized service times, not single-call
host latencies. Quantization and pre-dequantization were outside timing.

| Matrix / rows | BF16 | Q4 | NVFP4 | MXFP4 |
| --- | ---: | ---: | ---: | ---: |
| Expand / 1 | 0.0455 | 0.0291 | 0.0303 | 0.0309 |
| Expand / 9 | 0.1692 | 0.0783 | 0.0752 | 0.0750 |
| Expand / 10 | 0.1691 | 0.0924 | 0.0936 | 0.0941 |
| Expand / 160 | 0.4103 | 0.3754 | 0.3814 | 0.3777 |
| **Expand / 1,280** | **2.448** | 2.724 | 2.772 | 2.742 |
| Contract / 1 | 0.0426 | 0.0313 | 0.0307 | 0.0303 |
| Contract / 9 | 0.0662 | 0.0850 | 0.0853 | 0.0828 |
| Contract / 10 | 0.0665 | 0.1899 | 0.1920 | 0.1915 |
| Contract / 160 | 0.3701 | 0.4374 | 0.4415 | 0.4412 |
| **Contract / 1,280** | **2.468** | 2.785 | 2.790 | 2.791 |
| **Compiled FFN including both biases and GELU** | **5.051** | 5.591 | 5.643 | 5.616 |

**Control for quantization error:** expand Q4 *once* to BF16, keep
those rounded weights resident and use dense GEMM. At 1,280 rows the
two matrices then took **2.433 / 2.474 ms**, with **zero** maximum
difference from their on-the-fly Q4 counterparts on this input. This
restores dense speed but also dense resident weight size, not original
accuracy. It implicates the packed execution path rather than the
changed values. Equality did not hold for all smaller shapes. Compiled
FFN batch ranges were 4.970–5.160 ms dense vs 5.566–5.703 across all
three four-bit formats. Dense pretransposition gave 5.041 ms, separate
bias additions 5.027 ms (relative error 0.254% vs MPS), uncompiled
7.060 ms. First-call costs
varied, e.g. 28.5 ms pretransposed. MLX peak active memory was 1,307
MiB with multiple variants resident, not a model-size estimate.

**Code explanation, not a counter trace.** MLX reported `applegpu_g16s`.

- With one dimension 8,960 and transposed weights the [vector limit](https://github.com/ml-explore/mlx/blob/v0.30.6/mlx/backend/metal/quantized.cpp#L84-L127)
  is **10** rows. [Dispatch](https://github.com/ml-explore/mlx/blob/v0.30.6/mlx/backend/metal/quantized.cpp#L1294-L1341)
  changes from QMV to QMM there. That is not a universal speed crossover:
  the contraction jumps at ten, whereas expansion still wins at 160.
  Dense [GEMV](https://github.com/ml-explore/mlx/blob/v0.30.6/mlx/backend/metal/matmul.cpp#L1256-L1284)
  and [split-K](https://github.com/ml-explore/mlx/blob/v0.30.6/mlx/backend/metal/matmul.cpp#L916-L955)
  use different rules; the short wide-K contraction can use split-K.
- Generation 16 fails the [NAX availability gate](https://github.com/ml-explore/mlx/blob/v0.30.6/mlx/backend/metal/device.h#L268-L287).
  At 1,280 rows the code predicts aligned [32 × 32 QMM tiles](https://github.com/ml-explore/mlx/blob/v0.30.6/mlx/backend/metal/quantized.cpp#L695-L750)
  vs regular [64 × 64 dense Steel tiles](https://github.com/ml-explore/mlx/blob/v0.30.6/mlx/backend/metal/matmul.cpp#L163-L169).
  That's 40 output row tiles instead of 20; workgroups can repeatedly
  decode the same weights even if the packed bytes hit cache.
- [Affine Q4](https://github.com/ml-explore/mlx/blob/v0.30.6/mlx/backend/metal/kernels/quantized.h#L521-L526)
  extracts nibbles and applies BF16 scale and offset per 64 weights.
  [FP4](https://github.com/ml-explore/mlx/blob/v0.30.6/mlx/backend/metal/kernels/fp_quantized.h#L30-L59)
  uses E2M1 values and byte scales: E4M3 per 16 for NVFP4, E8M0
  per 32 for MXFP4. Both [affine](https://github.com/ml-explore/mlx/blob/v0.30.6/mlx/backend/metal/kernels/quantized.h#L1121-L1199)
  and [FP4](https://github.com/ml-explore/mlx/blob/v0.30.6/mlx/backend/metal/kernels/fp_quantized.h#L661-L739)
  load reconstructed tiles into threadgroup memory before the BF16
  matrix multiply. This is **not** a Blackwell native FP4 Tensor Core
  instruction, nor a separate full-weight decode pass on every call.
  The controls cannot apportion the penalty among tile size, unpack,
  scale conversion, barriers, occupancy and memory traffic. A useful
  next low-bit test would hold the tile schedule fixed while varying
  the loader, not re-quantize all 30 layers in these same formats.

### Can four packed weights do four multiplies at once?

**Four fit in the space; four independent products require an operation
that understands the lanes.** This Mac can run *typed* packed matrix
operations in Metal, including FP4 × FP4, independently of what the
installed MLX version chooses. I tested them on both Lite matrices.
They did not beat dense BF16, even excluding FP4 input conversion.

- A 16-bit word holds four nibbles. A BF16 multiply sees **one** sign,
  one exponent and seven explicit fraction bits. Reinterpreting the
  word as BF16 does not give it four exponents. Integer multiplication
  does not isolate lanes either: `0x11 × 0x11 = 0x121` has the two
  cross-products in the middle. Even `15 × 15 = 225` needs eight bits.
  For four unsigned 4-bit products a dot can reach 900, needing ten
  bits. With 1,536 or 8,960 terms it can reach 345,600 or 2,016,000.
  Guard bits and reversed packing can extract **a sum**, not four
  separate four-bit answers, and require wider operands, shifts and
  masks. Lite's other operand is normally BF16, not four-bit.
- [`Metal Shading Language` 4.1](https://developer.apple.com/metal/Metal-Shading-Language-Specification.pdf)
  §§2.1–2.4, 6.8–6.9: `int4` means four **32-bit** integers (measured
  `sizeof(int4)=16` bytes), not four-bit arithmetic. Standard `dot`
  takes half/float vectors; the old SIMD-group 8 × 8 API lists half,
  BF16 and float. On this runtime `dot(char4,char4)` and
  `simdgroup_matrix<char,8,8>` failed compilation, while `dot(float4,
  float4)` worked. This is not a claim about undocumented silicon.
  `popcount` exists (§6, integer functions), but even a bit-plane
  implementation for two 4-bit integers needs 16 weighted bit-plane
  intersections per packed span, with signed corrections as applicable.
  Four weight planes against eight activation planes need 32. Neither
  computes a BF16 dot without conversion or a separate exponent path.
- **Different API:** Metal Performance Primitives (MPP) `matmul2d`
  Table 7.3, pp. 351–354, allows BF16 × `int4b_format` → float and
  8-bit integer × signed INT4 → int from OS 26.4. Here explicitly
  using `int8_t` worked where plain `char` hit an MPP type assertion.
  Metal 4.1 also lists half × E2M1 and E2M1 × E2M1 → float, **not**
  BF16 × E2M1. §§2.21–2.22 specify packed tensor views and a blockwise
  UE8M0 scale plane per 32, **not** the E4M3-per-16 plus tensor-scale
  recipe of [Blackwell NVFP4](https://developer.nvidia.com/blog/introducing-nvfp4-for-efficient-and-accurate-low-precision-inference/).
  [Apple's feature tables](https://developer.apple.com/metal/Metal-Feature-Set-Tables.pdf)
  pp. 2, 5, 17 and `supportsFamily` identify M4 Max as Apple9, not
  Apple10. API acceptance does not establish a native four-lane
  instruction or a specific internal implementation.
- The inspected `audio.cpp` checkout at `2fbd1e2` already packs Q4_K:
  `external/ggml/src/ggml-metal/ggml-metal.metal:681–699,10773–10834,11880`
  masks nibbles, reconstructs scale/min-adjusted values, and instantiates
  the Q4_K matrix kernel with half operands. The MPP branch explicitly
  stages dequantized tiles before matmul. This is not evidence that the
  different prebuilt binary used that branch, or that MLX dispatches MPP.

#### Direct packed integer test

`flashhead-packed-study/tensors.py` checked actual compiler/runtime
support, then `packed.py` timed the real `[1280,1536]` activation,
`[1280,8960]` hidden tensor, original weights and biases. The matrix
columns test the same input for each variant; the FFN column propagates
each variant's own result through tanh GELU and the second projection.
One warm-up then four alternating batches of three, MPS fenced, medians
in ms. Bias adds are separate across all FFN arms here, unlike the
earlier fused `addmm` test. Output relative L2 is vs this dense control.

| Route | Expand | Contract | FFN | FFN error |
| --- | ---: | ---: | ---: | ---: |
| MPS BF16 | 2.577 | 2.621 | 5.822 | — |
| MPS pretransposed BF16 | **2.442** | 2.536 | **5.598** | 0 |
| MPP dense BF16 → FP32 → BF16 | 2.518 | **2.497** | 5.691 | 0.0084% |
| MPP BF16 × signed INT4, per output scale | 3.162 | 2.688 | 6.518 | 5.37% |
| MPP dynamic INT8 × signed INT4 → INT32 | 4.065 | 4.354 | 9.106 | 5.65% |
| MPP BF16 × packed MLX affine Q4, groups of 64 | 4.159 | 4.167 | 9.090 | 2.30% |

The first two packed routes use 64 × 64 output tiles, four SIMD groups,
weights rounded to −7…7 with one scale per output channel. INT8 input
uses one dynamic scale per row, −127…127, conversion included. The raw
INT32 sums matched both expanded INT8 weights and FP32 reference dots
exactly on both matrices. Even with inputs already quantized, INT8 ×
INT4 plus rescaling took 3.700 / 2.876 ms vs 3.781 / 2.989 with the
same integers in INT8 weights. Packing helped slightly there, but did
not make this path faster than dense BF16.

MLX affine Q4 needs **different** scales and offsets every 64 K values.
The 32 × 32 cooperative prototype computes a packed dot per group,
multiplies by that group's scale, adds its offset times the group's
activation sum and accumulates in FP32. That entails 24 or 140 partial
dots, not one rescale at the end. Its FFN differed from MLX Q4 by
0.131% relative L2; applying group corrections after a dot is not the
same rounding sequence as reconstructing each BF16 weight first.
`mlxpack.py` regenerated those exact packed bytes; separate MLX runs
with explicit bias adds gave 5.059 / 5.629 / 5.635 ms for compiled
BF16 / affine Q4 / MXFP4. Different compilation and runtimes: compare
within each harness, not as a controlled ranking across them.

#### Direct packed floating-point test

`torch.mps.compile_shader` reported MSL 4.0 (`__METAL_VERSION__=400`)
and rejected the FP4 format name. **That was not a hardware verdict.**
`native.mm` used the installed SDK 27.2, Objective-C++ and Metal's
runtime library compiler with `MTLLanguageVersion4_1`, no standalone
`metal` tool. It ran **the MLX-packed E2M1 bytes and scale planes**,
including both operands quantized in the final row. Same real FFN
shapes, one 64 × 64 output tile per 128 threads, FP32 destination,
one warm-up then four alternating batches of four. Median completed
command-buffer GPU ms per matrix, **excluding** host work, activation
packing or half conversion, biases, GELU and output conversion.

| MPP 4.1 inputs | Expand | Contract | Relative L2 vs MLX dense BF16, expand / contract |
| --- | ---: | ---: | ---: |
| BF16 × BF16 | **2.339** | **2.398** | 0.166% / 0.166% |
| Half × MXFP4 | 3.557 | 3.976 | 6.32% / 3.58% |
| MXFP4 × MXFP4 | 4.582 | 5.133 | 10.12% / 6.82% |

The dense reference is rounded BF16, not FP32 ground truth. Half ×
MXFP4 differed from MLX weight-only MXFP4 by 0.166% on each matrix.
First GPU invocations ranged from 9.5 to 17.7 ms; even the dense first
timed batches were unusually slow (5.44 / 5.81 ms, retained). This
shows that the packed operation is usable **and still slower here**.
It does not prove why, nor rule out another tile, backend or Apple GPU.
No low-bit path cleared both the latency and accuracy gates for a
whole-model trial.

### FFN and attention: implementation trials

`flashhead-metal-followup/layers.py` captured block **0 / step 1**,
**15 / step 3**, **29 / step 4**, then replayed the inputs to the
subgraphs (`M:166–209,248–289`). BF16, one warm-up per path, four
alternating batches of four FFNs or five self-attentions, fenced before
and after each batch. Medians in milliseconds, including the output
projection for attention and the gated residual for the FFN.

| Operator | First | Middle | Last |
| --- | ---: | ---: | ---: |
| FFN eager | 5.316 | 5.307 | 5.275 |
| FFN compiled | 5.285 | 5.270 | 5.263 |
| FFN pretransposed `addmm` | **5.063** | **5.061** | **5.067** |
| FFN prototype Metal GEMMs with fused epilogues | 5.769 | 5.737 | 5.739 |
| Self attention eager | 3.663 | 3.676 | 3.650 |
| Self attention compiled | 3.088 | 3.129 | 3.088 |
| Separate Q/K/V + fused RMSNorm/RoPE | 2.885 | 2.905 | 2.887 |
| Packed QKV + strided fused RMSNorm/RoPE | **2.803** | **2.852** | **2.809** |
| Same, explicitly copy V | 2.822 | 2.853 | 2.826 |
| Packed and compiled, no explicit V copy | 2.811 | 2.862 | 2.823 |

- **FFN:** store each transpose contiguously once. Use two 2D `addmm`
  calls with the original biases and tanh GELU. Exact vs eager on all
  three probes. By contrast the custom 64 × 64 Metal tile used four
  SIMD groups, BF16 8 × 8 operands and FP32 accumulators, bias + GELU
  and bias + gated skip epilogues. It lost despite avoiding separate
  launches; relative L2 error vs eager was 0.0021–0.0141%. This tests
  one direct-load implementation with a threadgroup store/barrier,
  not an upper bound on optimized Metal.
- **Self attention:** one 4,608-wide projection, two custom operators
  reading Q and K at the proper offsets and 4,608-element stride,
  cached 3D sin/cos tables, unmodified SDPA and V view. All three
  results matched the separate-projection fused implementation exactly.
  Packing alone saved only 0.05–0.08 ms vs separate fused projections.
  The packed result differed from **compiled native** attention by
  0.278–0.536% relative L2, but from **eager native** by only
  0.0039–0.0234%. The compiled and eager controls themselves differ.
  The full test below does not isolate all sources of rounding.

**Whole chunks (`full.py`, `full.log`).** A is the trimmed, byte-staged
compiled baseline with compiled audio K/V preparation. B changes only
the FFN to pretransposed `addmm`; C adds packed QKV and fused RMSNorm/RoPE.
For these and the VAE trials below: same resident process per comparison,
one warm-up per variant, then A–B–C–C–B–A, two consecutive chunks per
pass, reset RNGs and anchor as above. Thus four warm timings but only
48 distinct frames per variant. Timings include PCM-to-host-RGB, all
four updates and feedback. Flow predictions were retained for comparison
outside timing. Means in ms; last column shows warm extrema.

| Variant | Audio + prep | DiT | Decode | Color | Motion | Other incl. host | Total | Range |
| --- | ---: | ---: | ---: | ---: | ---: | ---: | ---: | --- |
| A | 31.9 | 1,276.4 | 638.3 | 43.5 | 194.7 | 4.6 | 2,189.5 | 2,134–2,254 |
| B | 31.1 | 1,230.8 | 632.4 | 43.0 | 194.2 | 4.7 | 2,136.3 | 2,110–2,178 |
| C | 31.0 | 1,173.6 | 643.6 | 42.4 | 192.6 | 4.5 | 2,087.9 | 2,081–2,102 |

**B was exact** for every step output, RGB byte and motion state in
both repeats. Do not bank the entire 53 ms gap: the final A pass
averaged 2,244 vs 2,135 ms initially. The first A→B pair saved 23 ms
overall and 24 ms in DiT, consistent with the isolated savings × 120.
**C was not exact.** First-chunk flow relative L2 error rose from
0.83% at step one to 2.61% at step four, reaching 4.18% by the second
chunk's last step. RGB MAE 0.632 / 0.674, maximum 61 / 67, PSNR
45.69 / 44.67 dB; motion relative L2 6.61 / 8.14%. All finite and
repeatable. Do not select C without longer temporal and lip-sync review.

Setup through portrait preparation took 2.26 s. Keeping original plus
duplicate FFN and QKV weights for comparison cost 26.3 ms to pack and
raised live MPS allocations from 4,091 to 6,087 MiB. Replace rather
than duplicate immutable weights in an eventual serving implementation.
First chunks took 23.69 / 21.78 / 16.76 s including compilation, **not**
independent cold starts. Four graphs total including shared preparation,
no Dynamo breaks recorded. Sampled driver allocations reached 10,480
MiB; process peak RSS reported 9,823 MiB. These trials ran slower than
the earlier conditioned run even for the same baseline. Do not subtract
across processes or infer thermal throttling from drift alone.

### LTX: faster 3D convolutions, but watch the next chunk

`vae.py:59–109` captured the **actual** first 128-channel residual input
on each side and used its true post-SiLU, padded activation for the
convolution tests. The decoder input is a view with storage offset
16,384 and channel stride 557,056, not contiguous. Block and preparation
medians use four warm batches, convolutions three, alternating order,
fenced. Untrimmed decoder here (33 frames), causal encoder (nine).

| BF16, 128 channels at 128 × 128, ms | Decoder | Motion encoder |
| --- | ---: | ---: |
| PixelNorm + SiLU + temporal padding | 4.193 | 1.811 |
| Same fused in Metal, NCDHW output | **1.011** | **0.412** |
| One native 3³ convolution | 32.568 | 9.105 |
| Same with DHWIO weight strides | 32.576 | 9.124 |
| Three native 2D convolutions and sum | 30.213 | 8.560 |
| Spatial Winograd, including transforms and layout | **24.762** | **6.926** |
| Entire native two-convolution residual | 73.806 | 20.922 |
| Residual with fused preparation only | 68.973 | 18.845 |
| Fused preparation and DHWIO weights | 68.682 | 18.848 |

- The preparation shader maps adjacent threads to adjacent pixels,
  reduces squared values over channels in FP32 with explicit BF16
  rounding points, applies epsilon, division and SiLU, then writes
  the corresponding frame including endpoint repeats. The sampled
  encoder block matched exactly; decoder block relative L2 was 0.0032%.
  Weight layout alone had no useful effect. Three temporal taps as
  separate 2D convolutions gave ~0.28–0.30% convolution error.
- `makewino` transforms each spatial 3 × 3 kernel once on CPU, then
  runs Metal input/output transforms around a BF16 `torch.bmm`.
  For each 2 × 2 output tile the 4 × 4 input transform is shared
  across output channels. Fold the **three temporal taps** into K,
  so the 16 spatial coefficients give `[16,T×4096,384]` times
  `[16,384,128]`. This reduces the matrix multiplies by 2.25×, not
  wall time: the transformed BF16 input alone is **1,584 MiB** at T=33,
  output 528 MiB. Spatial padding remains zero, not edge replication.
  Convolution relative L2 was 0.315% decoder, 0.302% encoder; the
  three decoder timings were 37.38, 24.76 and 24.69 ms. The first
  cold invocation took 71.7 ms. No claim of bitwise equivalence.

**Whole chunks (`fullvae.py`, `fullvae.log`).** All variants retain B's
pretransposed FFN, compiled preparation and ordinary compiled attention.
V0 uses baseline VAE and color. V1 replaces both preparation passes
in each of `encoder.down_blocks[0].res_blocks[0:4]` and
`decoder.up_blocks[9].res_blocks[0:4]`, and caches reference color
statistics. V2 also replaces all **16** corresponding convolutions
with Winograd. The trimmed decoder shader writes just the right
duplicate, shrinks time by one per convolution and keeps the shifted
skip. The encoder retains both left duplicates. Same warm-up and
ordering protocol as `full.py`; per-stage medians in ms, no outlier
removal.

| Variant | DiT (unchanged) | Decode | Motion | Total median | Mean | Range |
| --- | ---: | ---: | ---: | ---: | ---: | --- |
| V0 | 1,147 | 605 | 183 | 2,003 | 2,005 | 1,907–2,105 |
| V1 | 1,273 | 647 | 191 | 2,186 | 2,249 | 1,863–2,760 |
| V2 | 1,265 | 574 | 170 | 2,114 | 2,108 | 2,073–2,131 |

**No end-to-end win established.** V2's median VAE stages fell, but
even unchanged DiT varied markedly; one V1 chunk spent 1,643 ms there
and V2 audio once took 108 ms. The fastest V1 chunk is not a sustainable
rate. V0/V1/V2 warm-ups took 10.12 / 1.88 / 1.83 s with shared graphs
and prior disk cache. Prepacking VAE variants took 34 ms. Sampled driver
allocation rose from 10,472 to **25,576 MiB** after V2 warm-up, although
live tensor samples stayed near 6,120 MiB. Do not confuse allocator
retention with live weights. Subsequent GPU checks saw high utilization;
an extra replay with eight-output-frame tiles and two input halo frames
was **not run**. Do not infer a specific competing workload or a thermal
cause from these readings.

**Recurrent accuracy is the blocker.** First-chunk DiT outputs matched
exactly, so compare the consequences of changing downstream work:

| Variant | RGB MAE, chunks 1 / 2 | RGB max | Motion relative L2 | Chunk 2 final flow relative L2 |
| --- | ---: | ---: | ---: | ---: |
| V1 | 0.0015 / 0.486 | 7 / 16 | 1.01% / 6.49% | 1.87% |
| V2 | 0.154 / 0.570 | 11 / 39 | 3.77% / 8.50% | 2.87% |

Both repeats agreed and all flow outputs were finite. Even V1's first
chunk, with only 23,402 changed bytes out of 18,874,368, is not a
safe equivalence test. Separate decoder-only and feedback-only changes
next, comparing **corrected BF16 pixels before truncation** as well as
posterior parameters and matched-RNG samples. A zero RGB byte difference
alone does not imply the next motion input is equal.

### Locating and fixing the fused VAE drift

`flashhead-packed-study/feedback.py` captured one eager first-chunk
latent immediately before decode. It held that input fixed, retained
native color correction, and independently switched the decoder and
motion encoder between baseline and candidate. The encoder-only arm
always used the same corrected baseline frames. Compare the last nine
BF16 frames **before** byte conversion, then actual posterior mean and
variance `[1,128,2,16,16]`, then a normalized posterior sample with
the global RNG reset to 303 before each draw. The control sample
repeated exactly. See `P/flash_head/ltx_video/ltx_vae.py:38–58`,
`models/autoencoders/vae.py:226–260` under that LTX directory, and
`P/.venv/lib/python3.12/site-packages/diffusers/models/autoencoders/vae.py:691–714`.
Variance is `exp(clamp(logvar,-30,20))`, not the sampled noise. The
control's variances were small, 2.24e-7 to 2.40e-6.

| Change on fixed input | Posterior mean relative L2 | Variance relative L2 | Normalized sample relative L2 |
| --- | ---: | ---: | ---: |
| Original fused prep, decoder only | 0.476% | 2.32% | 1.10% |
| Original fused prep, encoder only | 0.138% | 0.69% | 0.31% |
| Original fused prep, both | 0.480% | 2.35% | 1.11% |
| Winograd plus original fused prep, decoder only | 1.51% | 3.14% | 3.70% |
| Winograd plus original fused prep, encoder only | 0.60% | 2.74% | 1.37% |
| Winograd plus original fused prep, both | 1.53% | 3.07% | 3.74% |
| Eight-chain fused prep, decoder only / encoder only / both | **0** | **0** | **0** |

Both sides contributed, with more drift through decode on this example.
The original fused decoder changed 106,143 raw BF16 values, 52,278
after correction, including 20,016 in the feedback tail (relative L2
0.0784%). Winograd plus that fusion changed 940,317 tail values.
Cached reference Lab statistics alone reproduced corrected BF16 exactly.

**The reduction order mattered.** In the first high-resolution decoder
block 685 normalized values differed **before** SiLU. Substituting
[native `precise::exp`](https://github.com/pytorch/pytorch/blob/d0f2af8b66b20da4baa50644c0cd3f887a2eae2e/aten/src/ATen/native/mps/kernels/ActivationKernel.metal#L222-L230)
or even a table of all 65,536 BF16 SiLU bit patterns still left 536
different activated/padded values. Feeding a natively computed PixelNorm
denominator into the remaining fused work removed all differences.
For this channel/stride layout the PyTorch
[dispatch](https://github.com/pytorch/pytorch/blob/d0f2af8b66b20da4baa50644c0cd3f887a2eae2e/aten/src/ATen/native/mps/operations/ReduceOps.mm#L450-L485)
selects [one row worker](https://github.com/pytorch/pytorch/blob/d0f2af8b66b20da4baa50644c0cd3f887a2eae2e/aten/src/ATen/native/mps/kernels/ReduceOps.metal#L970-L977)
using [eight accumulation chains](https://github.com/pytorch/pytorch/blob/d0f2af8b66b20da4baa50644c0cd3f887a2eae2e/aten/src/ATen/native/mps/kernels/ReduceOps.h#L5)
and [combining them in order](https://github.com/pytorch/pytorch/blob/d0f2af8b66b20da4baa50644c0cd3f887a2eae2e/aten/src/ATen/native/mps/kernels/ReduceOps.metal#L489-L510).
The fix accumulates BF16-rounded squares into eight FP32 sums, one for
each channel index modulo eight, folds sums 0…7, then applies the same
BF16 rounding, epsilon, division and precise SiLU. **One serial sum
was not equivalent.** This is specific to the pinned build and layout,
not a promise that other reductions or future MPS kernels will match.

**Matched block replays (`blocks.log`):** six alternating warm fenced
samples each, actual inputs, trimmed decoder skip and halo, two native
convolutions per block. First decoder residual median **72.84 → 65.12
ms**, first motion residual **21.04 → 18.94 ms**. Both were exact;
the warm ranges did not overlap. Do not multiply that saving by four:
the later decoder inputs are shorter.

**Full confirmation (`exact.log`, `report.log`):** both arms used
pretransposed FFNs, compiled audio preparation and DiT, native attention,
trimmed decoder, native color and GPU byte staging. Only the preparation
of the 16 high-resolution residual convolutions changed. One warm-up
each then A–B–B–A, three consecutive chunks per pass. All four flow
predictions, raw and corrected BF16, posterior means and variances,
sampled normalized motion and delivered bytes matched exactly on both
repeats, **72 distinct frames**. Two graphs and no reported breaks;
initial compilation included in the first 28.12 s A warm-up, not
the 1.85 s B warm-up. Peak sampled driver allocation 11,496 MiB with
comparison tensors retained, process peak RSS 9,826 MiB.

| Warm timings, ms | Median DiT | Median decode | Median motion | Total median | Total mean | Total range |
| --- | ---: | ---: | ---: | ---: | ---: | --- |
| A native | 1,160 | 633 | 184 | 2,043 | 2,136 | 1,888–2,851 |
| B eight-chain fused | 1,225 | 603 | 184 | 2,100 | 2,091 | 2,031–2,150 |

**Do not claim a 45 ms net win.** The mean and median disagree.
One A chunk spent 1,896 ms in unchanged DiT; unchanged color medians
were 35 vs 45 ms. GPU use was checked before launches; checks sometimes
saw high activity and waited for three low samples. No `pmset` warning
was recorded. The cause of the variation is unverified. The evidence
supports numerical repair and an isolated block improvement, not a
sustained 25 fps implementation.

### Smaller invariants and failed transformations

- `invariants.py` replayed a real `[1,3,24,512,512]` BF16 decoded chunk.
  At **strength 1 only**, cache the fixed portrait's Lab mean and
  population standard deviation and omit the zero-weight blend. Keep
  per-frame source statistics, the `<1e-8` denominator guard and color
  transforms (`P/flash_head/utils/utils.py:10–182`). Median 34.08 →
  32.74 ms, identical BF16 output and RGB bytes on this input. Compiling
  the rewrite instead took 35.54 ms, changing 8,275,919 bytes (MAE
  0.562, max 12). Do not use this graph as an exact implementation.
  The isolated color probe's separate posterior samples did **not**
  reset RNG; only the complete-chunk comparisons control both RNGs.
- `M:78–83,433–437` and block modulation: compiling the naive concatenate
  of 30 separately modulated tensors failed in Inductor-generated Metal
  with “no 'buffer' resource location available” (`vae.log`, after the
  completed operator tests). Packing the 30 constant tables **before**
  adding the timestep projection worked (`fullvae.py:39–46`): 0.266 ms
  eager / 0.167 ms compiled per isolated step, exact on the first time
  value. Even removing that entire measured cost four times is about
  0.7 ms, not an estimate of savings inside the compiled denoiser.

### Spark parity, roofline and Neural Engine screen

This follow-up asked whether the M4 Max can match the DGX Spark, which
runs about 95 fps on Glitter, at 512 × 512 and four steps. The scripts and
logs are in the session folder `files/flashhead-speed-2/`.

**Glitter.** Glitter has no algorithmic shortcut to copy. It runs 1,280
tokens, 30 blocks and four steps, as the MPS port does, and its shift-5
timesteps reduce to the port's `[1000, 750, 500, 250]`. Its advantage comes
from fused kernels, one CUDA graph per step and Spark hardware. NVFP4
contributed about 17% (430 against 517 ms per chunk, vendor figures).

**GPU roofline.** Dense BF16 matmuls peaked at 15.1 TFLOP/s in MLX and
14.7 in MPS. FP16 was no faster. A chunk needs about 23.5 TFLOP, so the
GPU alone cannot go below about 1.57 s (about 15 fps). The current
1.96 s is already about 80% of that limit. The DiT alone needs about
0.95 s, which uses the entire 25 fps budget.

**Neural Engine.** These FP16 Core ML measurements were taken on single
layers, with every operation placed on the ANE according to
`MLComputePlan`:

- **VAE-shaped 3D convolutions:** 12.2–13.6 TFLOP/s on the ANE, against
  3.5 TFLOP/s when Core ML ran them on the GPU.
- **DiT FFN:** 10.5 TFLOP/s when cut into quarter-width slices. The
  full-width layer fell to 3.4 TFLOP/s.
- **All engines at once:** GPU 13.9–14.1, ANE 8.8–10.5 and CPU about
  5.3 TFLOP/s. That is about 29 TFLOP/s combined, against roughly 24.5
  needed for 25 fps.

| Option | Expected saving per chunk | Exact against BF16 |
| --- | --- | --- |
| VAE decode and motion encode on the ANE, split with the GPU | 0.3–0.45 s | No (FP16) |
| DiT FFN split across GPU, ANE and CPU | 0.2–0.25 s before handoff cost | No (FP16) |
| Glitter-style fused kernels | 0.1–0.2 s | Yes |
| Whole-step graph capture | 0.02–0.08 s | Yes |

Pipelining across chunks does not help. The next chunk's first denoising
step depends on the motion encode of the previous chunk's last nine
frames, so each stage must be split across engines instead.

With the GPU alone, the realistic target is about 1.15–1.4 s per chunk
(17–21 fps). Reaching 25 fps needs near-perfect scheduling across all
three engines. Not yet measured:

- A whole-VAE Core ML export.
- The cost of handing data between GPU and ANE, about 240 times per chunk.
- Whether FP16 output matches the BF16 reference.

These timings were taken at a load average of 4–6.

## Analysis

### Priorities for the next Metal experiments

**Decision threshold, not a prediction:** in the original paired
decoder-trim run, 58 ms
outside DiT and both VAE passes leaves about 902 ms for 1,936 ms of work.
Even halving *both* would give about 1,026 ms. A useful engineering target
is 500 ms DiT, 300 ms decode, 90 ms motion and 70 ms other work. This
only ties playback, without assistant or delivery headroom. Retain the
tested tail optimization, byte staging and static frequency placement as
controls. The trials above narrow the next steps:

1. **Keep pretransposed FFNs as the new exact control.** Their
   `1280 × 8960` BF16 intermediate is 21.875 MiB. Only revisit fused
   epilogues with a GEMM that first beats the measured dense pair;
   compare bias + tanh GELU on the expansion and bias + gated residual
   on contraction against the compiled graph
   (`M:260–289`). A separate GELU read/write alone represents 5.13 GiB
   over 120 calls if fully materialized; check the trace first. Avoid a
   split that writes one full-width partial sum per tile. Retain FP32
   accumulation and check the original BF16 rounding points. Also test
   fused LayerNorm + timestep scale/shift before the GEMMs. Time unfused
   and fused on several blocks and all four steps: a 10% saving on the
   isolated FFN would extrapolate to only ~62 ms. If the dense pair
   stays near 5 ms, a routine backend rewrite is unlikely to suffice.
2. **Target the 128-channel VAE stage in both directions.** Its eight
   3³ convolutions account for 3.827 of 7.714 trillion decoder operations
   and 1.044 of 2.104 trillion motion-encoder operations before trimming.
   These are not generic MPSGraph Conv3D calls: the installed PyTorch
   [dispatch](https://github.com/pytorch/pytorch/blob/d0f2af8b66b20da4baa50644c0cd3f887a2eae2e/aten/src/ATen/native/mps/operations/Convolution.mm#L871-L879)
   and [heuristic](https://github.com/pytorch/pytorch/blob/d0f2af8b66b20da4baa50644c0cd3f887a2eae2e/aten/src/ATen/native/mps/operations/ConvolutionHeuristics.cpp#L79-L112)
   select direct Metal for the BF16 padded 3³ case, not explicit im2col.
   [That path](https://github.com/pytorch/pytorch/blob/d0f2af8b66b20da4baa50644c0cd3f887a2eae2e/aten/src/ATen/native/mps/operations/Convolution.mm#L315-L409)
   prepares NDHWC activations and DHWIO weights, and selects MPP or
   SIMD-group kernels. Verify which kernel ran rather than inferring
   it from the OS. Prioritize a bounded-scratch Winograd replay, not
   another weight-layout change. Use the exact eight-chain PixelNorm +
   SiLU + temporal halo write as the control for that test,
   preserving spatial zero padding, noncausal decoder endpoints and
   causal encoder left repeats. One 33-frame 128-channel feature map
   is **132 MiB**. Measure the entire residual including layout changes
   against 74.6 ms, not just the convolution. Test higher-precision
   transforms and accumulation, accounting for scratch and layout costs.
   Contiguous eight-frame output tiles need ten padded input frames
   per convolution. That bounds transformed input/output to 384/128
   MiB per tile, not total live memory. Never pad an internal tile
   boundary as a video edge.
3. **Keep SDPA; optimize its boundaries first.** `M:45–76` falls through
   to PyTorch SDPA. Both captured shapes qualify for this build's
   [prefill path](https://github.com/pytorch/pytorch/blob/d0f2af8b66b20da4baa50644c0cd3f887a2eae2e/aten/src/ATen/native/mps/operations/Attention.mm#L817-L855):
   query length >8, BF16, head dimension [128 supported](https://github.com/pytorch/pytorch/blob/d0f2af8b66b20da4baa50644c0cd3f887a2eae2e/aten/src/ATen/native/mps/operations/Attention.mm#L530-L547),
   no mask, last stride one. Do not assume materialization of 12 full
   score matrices or a CPU fallback. Self Q/K/V strides in heads-first
   shape end in `[128,1536,1]`; output ends in `[163840,128,1]`.
   Inspect the flatten/reorder before the output projection. Isolate the
   packed 4,608-wide projection from **strided** fused norm/RoPE and
   first reproduce native compiled rounding. The old shader assumes
   contiguous 1,536-wide rows. Preserve RMS across all 1,536 features,
   22/21/21 complex pairs for time/height/width in each head, and the
   pre-weight BF16 rounding. Bind tables to model/device identity, not
   just a reusable storage address. The isolated SDPA numbers extrapolate
   to ~122 ms combined: replacing attention alone cannot close the gap.
4. **Move only genuinely invariant work.** Reference Lab statistics,
   frame indices and the four timestep embeddings/modulations are
   configuration-specific and small. Retain per-frame source statistics,
   right-edge clamping and the corrected last nine frames. A fused RGB →
   Lab/reduction and Lab → RGB/packing pass may reduce memory traffic,
   but the entire trimmed color stage is only ~35 ms. Avoid changing
   epsilon, gamut clamp, gamma or round-vs-truncate rules. Do not treat
   fixed leading motion tokens as immutable through all layers: their
   first self-attention already mixes in the new frames.
5. **Gate alternative runtimes on the measured shapes.** The installed
   MLX [3D convolution](https://github.com/ml-explore/mlx/blob/v0.30.6/mlx/backend/metal/conv.cpp#L982-L1039)
   calls [explicit unfold + GEMM](https://github.com/ml-explore/mlx/blob/v0.30.6/mlx/backend/metal/conv.cpp#L23-L76):
   `540672 × 3456` BF16 values, **3.48 GiB** of unfolded scratch for
   one full late convolution by calculation, not a measured allocation.
   Require a direct or tiled VAE before a wholesale port. Revisit
   [MLX low-bit formats](https://ml-explore.github.io/mlx/build/html/python/_autosummary/mlx.core.quantize.html)
   for memory or a demonstrably different kernel, not because
   [NVIDIA NVFP4](https://developer.nvidia.com/blog/introducing-nvfp4-for-efficient-and-accurate-low-precision-inference/)
   and Glitter use them. For Core ML, first export just a fixed-shape
   residual stage or FFN with real-valued operations. Inspect
   [MLComputePlan device usage](https://developer.apple.com/documentation/coreml/mlcomputeplan-1w21n)
   and benchmark GPU versus allowed Neural Engine placement including
   conversions and handoff. No ANE placement, speed or parity was verified.
   Splitting sequential stages across processors is not free parallelism.
   The slower audio.cpp implementation already caches graphs and keeps
   pixels on-device through correction and feedback (`docs/models/soulx_flashhead.md:137–141`
   in that checkout); its cuDNN path is not a Metal switch.

### Streaming, memory and acceptance criteria

The dependency is PCM → context → four updates → decode → corrected tail →
motion → next chunk. With PCM available, next-window audio and previous
frame delivery are candidates for overlap. Delivering RGB before motion
encode could shorten first-picture latency, not remove recurrent work;
only a known final chunk can omit feedback if no continuation is needed.
The current loop wants 960 ms of PCM up front; prebuffering cannot fix a
sustained generation deficit. Use a bounded frame ring, paired timestamps
and a per-turn cancellation token. Drop stale queued frames and invalidate
state on interruption; do not share mutable caches or generators across
speakers. Test completion fences at handoff, not per-kernel waits. Earlier
narrow synchronization and RoPE-cache trials did not establish speedups.

Sequential local trials were on AC power, not an idle-lab guarantee. In
the paired process, live MPS tensors sampled after chunks were ~4,098 MiB;
driver allocations ranged from 6,344 to 9,424 MiB, **not peak RSS**.
No `pmset` thermal warning was recorded; this does not establish stable
clocks. The original compiled series rose from 1.997 to 2.156 s.
Alternate order, record power/thermal state, resident and peak allocation,
Metal queue gaps and bandwidth before attributing small deltas to kernels.
Measure sustained p50/p95 and missed deadlines **with** local speech and
LLM workloads separately; unified memory and GPU time are shared.

For any changed arithmetic compare per-step finite values and relative
errors, corrected RGB, motion latents, seam flicker and cumulative drift
through several chunks. Include silence, plosives, sustained vowels,
head motion and multiple consented or synthetic portraits. Check Dutch
lip timing against the same PCM with blinded review; aggregate SSIM
cannot decide it. Require p95 below 960 ms **including delivery**, no
growing queue or audible underruns, and report first paired output and
interruption-to-silence separately.

Local evidence (not shipped): under the evaluation session's `files/`,
`flashhead-metal-study/` contains `common.py`, `run.sh`, `probe.py` /
`probe.log`, `tail.py` / `paired.log`, `conditioning.py` / `conditioning.log`,
`combined.py` / `combined.log` and `compiled-prep.log`, `ffn.py`,
`mlxffn.py` / `ffn.log`, and `report.py` / `report.log` for the aggregates.
`flashhead-metal-followup/` contains `run.sh`, `probes.py`, `sweep.py`,
`layers.py`, `full.py`, `vae.py`, `invariants.py`, `fullvae.py`, their
logs (`invariants.py` output in `vae.log`), and `report.py` with
`report.log` and `reportvae.log`. `replay.py` is an untested tiled
prototype, not evidence of a speedup.
`flashhead-packed-study/` contains `run.sh`, `tensors.py` /
`tensors3.log`, `mlxpack.py` / `fixtures.log`, `packed.py` /
`packed.log`, `activation.py` / `act.log`, `native.mm` / `native2.log`,
`feedback.py` / `feedback.log` and `chain.log`, `blocks.py` /
`blocks.log`, `exact.py` / `exact.log` and `report.log`. Packed
weight fixtures and compiler caches were disposable, not shipped.
Earlier controls are in `flashhead-perf/`
(`full-mps-benchmark.py`, `compiled-current-long.log`,
`metal_fused_rope.py`, `metal-rope-custom-compiled-long.log`) and
`flashhead-q4-run/` (`analysis.log`, `q4.log`, `q8.log`).

## Limitations

The short timing samples do not establish long-term variability, interactive
streaming throughput, time to first paired audio/video, interruption behavior,
quality across portraits or audio, or operation alongside Sodalis models. Any
optimizations must preserve portrait and lip-sync quality, not just lower
timing numbers.
Lite uses the research-only LTX VAE; Pro's separate Apache-2.0 model path
requires its own compatibility and performance evaluation.

## Open items

- Capture a full-size, synchronized Metal GPU profile and check memory and
  thermals during concurrent assistant inference.
- Repeat pretransposed FFNs and eight-chain VAE fusion under stable
  load with varied portraits and longer audio. Test bounded Winograd
  against that exact control, separating decoder and encoder. Only
  extend low-bit trials if the real-shape kernel wins or memory is limiting.
- Evaluate a practical Pro implementation and its terms independently before
  considering deployment.
