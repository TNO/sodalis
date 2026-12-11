import type { SpeechRecognitionEngine } from "./WhisperCppHttpEngine.js";
import { WhisperCppHttpEngine } from "./WhisperCppHttpEngine.js";
import { LocalSpeechHttpEngine } from "./LocalSpeechHttpEngine.js";
import { OmlxSttHttpEngine } from "./OmlxSttHttpEngine.js";
import type { SpeechSynthesisEngine } from "./PiperTtsEngine.js";
import { PiperTtsEngine } from "./PiperTtsEngine.js";
import { PiperHttpEngine } from "./PiperHttpEngine.js";
import { AzureTtsEngine } from "./AzureTtsEngine.js";
import { AzureRealtimeSttEngine } from "./AzureRealtimeSttEngine.js";
import type { StreamingSpeechRecognitionEngine } from "./StreamingRecognition.js";
import { PocketTtsHttpEngine } from "./PocketTtsHttpEngine.js";
import { PhononTtsHttpEngine } from "./PhononTtsHttpEngine.js";

export interface SpeechProviderSettings {
  readonly STT_PROVIDER?: string;
  readonly TTS_PROVIDER?: string;
  readonly WHISPER_CPP_URL?: string;
  readonly WHISTLE_URL?: string;
  readonly PARAKEET_TDT_URL?: string;
  readonly OMLX_STT_URL?: string;
  readonly OMLX_STT_MODEL?: string;
  readonly AZURE_STT_ENDPOINT?: string;
  readonly AZURE_STT_KEY?: string;
  readonly PIPER_MODEL_PATH?: string;
  readonly PIPER_EXECUTABLE?: string;
  readonly PIPER_HTTP_URL?: string;
  readonly AZURE_TTS_URL?: string;
  readonly AZURE_TTS_KEY?: string;
  readonly AZURE_TTS_VOICE?: string;
  readonly POCKET_TTS_URL?: string;
  readonly POCKET_TTS_API_KEY?: string;
  readonly POCKET_TTS_VOICE?: string;
  readonly PHONON_TTS_URL?: string;
  readonly PHONON_TTS_VOICE?: string;
}

function required(value: string | undefined, name: string): string {
  if (!value?.trim()) throw new Error(`Set ${name} for the selected speech provider.`);
  return value;
}

export function createSpeechProviders(settings: SpeechProviderSettings): {
  stt: SpeechRecognitionEngine | StreamingSpeechRecognitionEngine;
  tts: SpeechSynthesisEngine;
} {
  const stt: SpeechRecognitionEngine | StreamingSpeechRecognitionEngine = (() => {
    switch (settings.STT_PROVIDER ?? "parakeet-tdt") {
      case "whisper-cpp":
        return new WhisperCppHttpEngine({
          serverUrl: required(settings.WHISPER_CPP_URL, "WHISPER_CPP_URL"),
        });
      case "whistle":
        return new LocalSpeechHttpEngine({
          serverUrl: required(settings.WHISTLE_URL, "WHISTLE_URL"),
          name: "Whistle",
        });
      case "parakeet-tdt":
        return new LocalSpeechHttpEngine({
          serverUrl: required(settings.PARAKEET_TDT_URL, "PARAKEET_TDT_URL"),
          name: "Parakeet TDT",
        });
      case "omlx":
        return new OmlxSttHttpEngine({
          serverUrl: required(settings.OMLX_STT_URL, "OMLX_STT_URL"),
          model: required(settings.OMLX_STT_MODEL, "OMLX_STT_MODEL"),
        });
      case "azure":
        return new AzureRealtimeSttEngine({
          endpoint: required(settings.AZURE_STT_ENDPOINT, "AZURE_STT_ENDPOINT"),
          key: required(settings.AZURE_STT_KEY, "AZURE_STT_KEY"),
        });
      case "mock":
        return {
          async transcribe({ signal }) {
            signal.throwIfAborted();
            return { text: "Dit is een test." };
          },
        };
      default:
        throw new Error(`Unsupported STT_PROVIDER "${settings.STT_PROVIDER}".`);
    }
  })();
  const tts: SpeechSynthesisEngine = (() => {
    switch (settings.TTS_PROVIDER ?? "phonon") {
      case "phonon":
        return new PhononTtsHttpEngine({
          serverUrl: settings.PHONON_TTS_URL?.trim() || "http://127.0.0.1:8880",
          voice: settings.PHONON_TTS_VOICE?.trim() || "Eva",
        });
      case "piper":
        return new PiperTtsEngine({
          executable: settings.PIPER_EXECUTABLE ?? "piper",
          modelPath: required(settings.PIPER_MODEL_PATH, "PIPER_MODEL_PATH"),
        });
      case "piper-http":
        return new PiperHttpEngine({
          serverUrl: required(settings.PIPER_HTTP_URL, "PIPER_HTTP_URL"),
        });
      case "azure":
        return new AzureTtsEngine({
          endpoint: required(settings.AZURE_TTS_URL, "AZURE_TTS_URL"),
          key: required(settings.AZURE_TTS_KEY, "AZURE_TTS_KEY"),
          voice: required(settings.AZURE_TTS_VOICE, "AZURE_TTS_VOICE"),
        });
      case "pocket-http":
        return new PocketTtsHttpEngine({
          serverUrl: required(settings.POCKET_TTS_URL, "POCKET_TTS_URL"),
          apiKey: required(settings.POCKET_TTS_API_KEY, "POCKET_TTS_API_KEY"),
          voice: required(settings.POCKET_TTS_VOICE, "POCKET_TTS_VOICE"),
        });
      case "mock":
        return {
          async *synthesize(_request, signal) {
            signal.throwIfAborted();
            yield new Uint8Array([0, 0, 0, 0]);
          },
        };
      default:
        throw new Error(`Unsupported TTS_PROVIDER "${settings.TTS_PROVIDER}".`);
    }
  })();
  return { stt, tts };
}
