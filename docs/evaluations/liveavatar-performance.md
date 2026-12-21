# LiveAvatar performance and Sodalis fit

Status: source research complete on 2026-12-15; LiveAvatar has not been run
or visually evaluated on this Mac or Spark. No task number has been assigned.

## Summary and recommendation

[LiveAvatar](https://github.com/Alibaba-Quark/LiveAvatar/tree/c3c47d031d8bf3247428333c1fe610579c71a551)
is a different, more general audio-driven video model from FlashHead. It can
animate a reference image and scene, but neither its published real-time
results nor audio.cpp's CUDA results demonstrate real-time operation on a
single Mac or Spark. The tested
[FlashHead MPS route](sparklive-photoreal-avatar.md#follow-up-apple-mps-runtime-15-december-2026)
is currently the more direct quality-first experiment for Sodalis.

Do not integrate LiveAvatar as a real-time renderer yet. Its code and upstream
model cards declare Apache-2.0, which merits separate licence verification
before deployment, and its visual possibilities merit a later offline
comparison. The existing audio.cpp implementation is experimental and its
published default NVFP4 package cannot use Metal for NVFP4 matrix
multiplications in the inspected source revision.

## Scope

Assess whether LiveAvatar, including the implementation in audio.cpp, is a
practical alternative for a local, Dutch-speaking Sodalis avatar. Distinguish
reported results from measured Sodalis results; no live service or cloud
inference was used.

## Method and hardware

Reviewed the original project, paper and model cards, and audio.cpp source
revision
[`2fbd1e2c`](https://github.com/0xShug0/audio.cpp/tree/2fbd1e2c7312761411b8d46499dbe0c43019d314).
Checked the converted model package at
[`5b372e2b`](https://huggingface.co/audio-cpp/LiveAvatar-GGUF/tree/5b372e2b8839350576c6bb0faf48ebacf1f3051e).
The target Mac is an M4 Max with 40 GPU cores and 128 GB unified memory.
The installed audio.cpp Metal binary identifies a different revision
(`d6b1e19f`), so conclusions about source code are not binary test results.

## Results

- LiveAvatar uses Wan2.2-S2V 14B with a LiveAvatar LoRA, a reference image,
  audio and optional text. The authors report 45.2 FPS and 1.21 s to first
  frame at 720 × 400 on five H100 GPUs in the
  [paper](https://arxiv.org/html/2512.04677). The
  [project page](https://liveavatar.github.io/) instead names five H800s;
  the [model card](https://huggingface.co/Quark-Vision/Live-Avatar/blob/92cdccd12a91e8a63767a7c821b7c75e51d5a172/README.md)
  cites 20 FPS. These are distinct reported claims, not measurements on our
  hardware.
- The [upstream README](https://github.com/Alibaba-Quark/LiveAvatar/blob/c3c47d031d8bf3247428333c1fe610579c71a551/README.md)
  describes real-time pipeline parallelism across five GPUs, single-GPU
  offline inference on 80 GB, and an FP8 option for a 48 GB GPU. These are
  upstream configuration claims, not measured Mac or Spark requirements.
- audio.cpp implements this model and marks it experimental in its
  [model spec](https://github.com/0xShug0/audio.cpp/blob/2fbd1e2c7312761411b8d46499dbe0c43019d314/model_specs/liveavatar.json).
  Its published [converted package](https://huggingface.co/audio-cpp/LiveAvatar-GGUF/tree/5b372e2b8839350576c6bb0faf48ebacf1f3051e)
  requires three files totaling 18.24 GB: 13.86 GB NVFP4 denoiser, 4.13 GB
  support models and 0.25 GB VAE. File sizes are not peak runtime memory.
- The inspected [Metal backend](https://github.com/0xShug0/audio.cpp/blob/2fbd1e2c7312761411b8d46499dbe0c43019d314/external/ggml/src/ggml-metal/ggml-metal-device.m)
  explicitly rejects NVFP4 for `MUL_MAT`. CPU fallback, load failures, other
  quantizations and performance in the installed binary have not been tested.
  General audio.cpp Metal support is therefore not evidence that the default
  package can run its denoiser on the Mac GPU.
- The GGUF package card reports 13.33 s model time for a 240p resident-weight
  configuration on an RTX 5090, versus 21.73 s when streaming weights.
  Its separate 416 × 240, 81-frame, four-step reference took 24.44 s wall
  time including loading. These are publisher measurements using a CUDA debug
  build, not a direct comparison with our FlashHead tests.
- audio.cpp's LiveAvatar can emit video chunks, but the inspected
  [session implementation](https://github.com/0xShug0/audio.cpp/blob/2fbd1e2c7312761411b8d46499dbe0c43019d314/src/community_models/liveavatar/session.cpp)
  takes the audio in the initial request and rejects streaming audio input.
  This does not yet demonstrate incremental Phonon-to-video speech.

## Analysis

Sodalis could eventually use a renderer that consumes its existing Phonon
audio and returns timestamped video through a host-controlled interface.
Real-time delivery also needs incremental input, synchronized output,
interruption, bounded buffering, and measured concurrent assistant load.
Generating chunks after receiving a complete audio file is not equivalent.

The [converted package card](https://huggingface.co/audio-cpp/LiveAvatar-GGUF/blob/5b372e2b8839350576c6bb0faf48ebacf1f3051e/README.md),
the [LiveAvatar model card](https://huggingface.co/Quark-Vision/Live-Avatar/blob/92cdccd12a91e8a63767a7c821b7c75e51d5a172/README.md),
and [Wan2.2 model card](https://huggingface.co/Wan-AI/Wan2.2-S2V-14B/blob/dab4e9c55bbe4c8c4d03db1c2c98c7f0ac9c454b/README.md)
declare Apache-2.0. Review the specific downloaded assets, dependencies,
attribution and portrait/voice rights independently before deployment.
This is not legal advice.

## Limitations

There is no measured LiveAvatar Mac or Spark performance, memory peak,
visual quality or Dutch lip-sync result. The Metal finding applies to the
inspected source revision and default NVFP4 weights; it does not prove that
all Metal-compatible conversions or future releases will fail. No attempt was
made to download the 18.24 GB package or run a predictable CPU fallback.

## Open items

- Check a Metal-supported denoiser conversion and runtime compatibility
  before spending time and disk space on a Mac benchmark.
- If an appropriate package becomes available, measure initialization,
  first frame, sustained frame delivery, memory, interruption and visual
  quality with the same portrait and Dutch audio as the FlashHead experiment.
- Only compare an NVIDIA/Spark implementation when the user explicitly
  authorizes that run and its resource impact; compare concurrent workloads
  as well as an isolated model.
