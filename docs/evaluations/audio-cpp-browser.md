# audio.cpp in the browser

**Status:** source research complete; no browser build tested. **Date:** 2026-12-15.

## Summary and recommendation

audio.cpp has a browser-native WebAssembly/WebGPU example, separate from its
server-backed WebUI. A static demo is plausible, but do not assume the three
models in the [local experiment](sparklive-photoreal-avatar.md#dutch-audiocpp-experiment-on-apple-silicon)
work in it or can simply be published on GitHub Pages. First test each model
in the browser, then verify hosting headers, performance and model licences.

## Scope

Browser execution of Cohere Transcribe 2 Nano, Dutch Phonon 40M and
SoulX-FlashHead Lite, and whether a static GitHub Pages demo could serve them.

## Method and hardware

Reviewed upstream audio.cpp documentation and source at
[`2fbd1e2c7312`](https://github.com/0xShug0/audio.cpp/tree/2fbd1e2c7312761411b8d46499dbe0c43019d314),
model cards and GitHub Pages documentation. No browser build, deployment or
browser performance test was performed.

## Results

- The [WebGPU example](https://github.com/0xShug0/audio.cpp/blob/2fbd1e2c7312761411b8d46499dbe0c43019d314/docs/build/webgpu.md)
  runs inference in a browser worker. The existing
  [WebUI](https://github.com/0xShug0/audio.cpp/blob/2fbd1e2c7312761411b8d46499dbe0c43019d314/webui/README.md)
  instead uses an audio.cpp server.
- Upstream's [browser validation report](https://github.com/0xShug0/audio.cpp/blob/2fbd1e2c7312761411b8d46499dbe0c43019d314/docs/reports/webgpu_browser_validation.md)
  does not establish support for `cohere_asr2`, Dutch `gradium_phonon` or
  `soulx_flashhead`. The similarly named Cohere Transcribe, PocketTTS and
  SoulX-Singer entries are not proof for these models.
- The [documented build](https://github.com/0xShug0/audio.cpp/blob/2fbd1e2c7312761411b8d46499dbe0c43019d314/docs/build/webgpu.md)
  requires WebGPU, shader-f16 and JSPI; its pthread configuration needs
  cross-origin isolation. The example uses locally selected model files, not
  automatic downloads. The guide notes additional WASM32/WASM64 constraints
  for large files.
- GitHub Pages serves static assets, not a native inference server, and has a
  [1 GB published-site limit](https://docs.github.com/en/pages/getting-started-with-github-pages/github-pages-limits).
  The local experiment's Cohere Q8 file is approximately 544 MB; FlashHead
  Lite Q8 alone is approximately 2.85 GB. Browser-side download from a
  separate host would need an implementation and compatible CORS.

## Analysis

A Pages frontend would need a browser inference build rather than the current
local server, and a way to obtain the models without bundling them in the
site. The documented threaded build's required isolation headers must be
verified on the actual deployment; another host or a separately tested
non-threaded build may be necessary. Microphone capture requires HTTPS and
user permission. Model size, GPU memory, upload/loading time and output video
handling may all limit practicality.

Code and model licences differ. Dutch Phonon 40M is gated and CC BY-NC 4.0.
FlashHead Lite includes the LTX VAE; the
[original model card](https://huggingface.co/Soul-AILab/SoulX-FlashHead-1_3B/blob/74d81686a7bd750b276ec1ade295bc4077c5868a/README.md)
requires preserving its separate
[research-use licence](https://huggingface.co/Lightricks/LTX-Video/blob/main/ltx-video-2b-v0.9.license.txt).
Do not treat the GGUF card's code-licence metadata as permission to
redistribute all included model components.

## Limitations

These are documentation findings, not measurements of browser compatibility,
quality, latency, memory, or Pages headers. The local Metal experiment uses
native binaries and is not evidence that the models run in a browser.

## Open items

Validate a browser build and each requested model; measure latency and memory;
check whether Pages satisfies the chosen threading and isolation requirements;
and review model-access and redistribution terms before publishing.
