import {
  OpenAiCompatibleLlmProvider,
  type LlmTextGenerationProvider,
} from "./OpenAiCompatibleLlmProvider.js";
import { azureLlmExtraBody, azureLlmSettings, type LlmProviderSettings } from "./azureLlmSettings.js";
export {
  AZURE_LLM_REASONING_EFFORTS, azureLlmExtraBody, azureLlmSettings,
  type AzureLlmReasoningEffort, type AzureLlmSettings, type LlmProviderSettings,
} from "./azureLlmSettings.js";

export interface LlmProviderOptions {
  readonly fetch?: typeof fetch;
}

export function createLlmProvider(
  settings: LlmProviderSettings,
  options: LlmProviderOptions = {},
): LlmTextGenerationProvider {
  const fetchOption = options.fetch ? { fetch: options.fetch } : {};
  switch (settings.LLM_PROVIDER) {
    case "mock":
      return {
        id: "mock",
        async *generate(request) {
          request.signal.throwIfAborted();
          yield JSON.stringify({
            text: "Dit is een testantwoord.",
            affect: { expression: "neutral", valence: 0, arousal: 0.1, intensity: 0.1 },
            interruptible: true,
          });
        },
      };
    case "openai-compatible":
      if (!settings.LLM_BASE_URL?.trim()) {
        throw new Error("Set LLM_BASE_URL for LLM_PROVIDER=openai-compatible.");
      }
      if (!settings.LLM_MODEL?.trim()) {
        throw new Error("Set LLM_MODEL for LLM_PROVIDER=openai-compatible.");
      }
      return new OpenAiCompatibleLlmProvider({
        baseUrl: settings.LLM_BASE_URL,
        model: settings.LLM_MODEL,
        ...(settings.LLM_API_KEY ? { apiKey: settings.LLM_API_KEY } : {}),
        ...fetchOption,
      });
    case "azure": {
      const azure = azureLlmSettings(settings);
      return new OpenAiCompatibleLlmProvider({
        id: "azure-openai-v1",
        baseUrl: azure.url,
        model: azure.deployment,
        apiKey: azure.key,
        apiKeyHeader: "api-key",
        extraBody: azureLlmExtraBody(settings),
        ...fetchOption,
      });
    }
    default:
      throw new Error(
        settings.LLM_PROVIDER
          ? `Unsupported LLM_PROVIDER "${settings.LLM_PROVIDER}". Set LLM_PROVIDER to mock, openai-compatible or azure.`
          : "Set LLM_PROVIDER to mock, openai-compatible or azure.",
      );
  }
}
