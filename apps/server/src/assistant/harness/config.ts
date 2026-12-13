import type { LlmProviderSettings } from "../providers.js";
import type { MemoryService } from "@sodalis/memory";
import { createCompanionModel } from "./companionModel.js";
import { createCompanionSession } from "./companionSession.js";
import { SqliteReadingsReader } from "./externalData.js";
import { Neo4jHomeGraph } from "./homeGraph.js";
import { HomeSimulatorBridge } from "./homeSimulator.js";
import { buildSimulatorHouseholdContext, renderHouseholdContext } from "./householdContext.js";
import { createHomeTools } from "./tools.js";
import { FileCompanionAuditWriter } from "./audit.js";
import { CompanionWorkflows, type CompanionSessionInput } from "./workflow.js";
import { PreparedSession } from "./preparedSession.js";
import { createMockEmailReader } from "./emailReader.js";
import {
  validateCompanionAuditSettings,
  validateCompanionSettings,
  validateReadingsFile,
  validateEmailSettings,
  type CompanionAuditSettings,
  type CompanionDataSettings,
  type EmailSettings,
} from "./settings.js";

export interface CompanionHarnessSettings extends LlmProviderSettings, CompanionDataSettings, CompanionAuditSettings, EmailSettings {}

const DEFAULT_SCOPE = "cphs:simulation:couple-apartment";
const DEFAULT_SQLITE_ENDPOINT = "local://simulation/timeseries.sqlite";

function allowsPreparation(settings: CompanionHarnessSettings): boolean {
  if (settings.LLM_PROVIDER === "mock") return true;
  if (settings.LLM_PROVIDER !== "openai-compatible" || !settings.LLM_BASE_URL) return false;
  try {
    const url = new URL(settings.LLM_BASE_URL);
    return url.protocol === "http:" &&
      ["localhost", "127.0.0.1", "[::1]", "host.docker.internal", "host.containers.internal"].includes(url.hostname);
  } catch {
    return false;
  }
}

/**
 * The companion workflows from environment settings, or undefined when the
 * harness is switched off. The graph driver lives for the process lifetime.
 */
export async function createCompanionHarnessFromEnv(
  settings: CompanionHarnessSettings,
  options: { readonly memoryForSession?: (sessionId: string) => MemoryService | undefined } = {},
): Promise<CompanionWorkflows | undefined> {
  const emailProvider = validateEmailSettings(settings);
  const auditEnabled = validateCompanionAuditSettings(settings);
  if (validateCompanionSettings(settings) === "off") return undefined;
  const userName = settings.COMPANION_USER_NAME?.trim();
  if (userName && !/^[\p{L}\p{M}][\p{L}\p{M}\p{N} .'’\-]{0,79}$/u.test(userName)) {
    throw new Error("COMPANION_USER_NAME must be a name of at most 80 characters without line breaks.");
  }
  const addressee = userName
    ? [`The person speaking with Sodalis prefers to be addressed as ${JSON.stringify(userName)}. Do not equate this person with any simulated resident without explicit evidence.`]
    : [];
  const bridgeUrl = settings.HOME_SIMULATOR_BRIDGE_URL?.trim();
  const bridge = bridgeUrl ? new HomeSimulatorBridge(bridgeUrl) : undefined;
  const timeZone = settings.HOUSEHOLD_TIME_ZONE?.trim() || "Europe/Amsterdam";
  new Intl.DateTimeFormat("en", { timeZone });
  const file = bridge ? undefined : settings.HOME_DATA_SQLITE_FILE?.trim();
  if (file) validateReadingsFile(file);
  const model = await createCompanionModel(settings);
  const reader = file
    ? new SqliteReadingsReader({
        file,
        endpoint: settings.HOME_DATA_SQLITE_ENDPOINT?.trim() || DEFAULT_SQLITE_ENDPOINT,
      })
    : undefined;
  let graph: Neo4jHomeGraph | undefined;
  if (!bridge && settings.HOME_GRAPH_URL?.trim()) {
    graph = new Neo4jHomeGraph({
      url: settings.HOME_GRAPH_URL.trim(),
      user: settings.HOME_GRAPH_USER?.trim() || "neo4j",
      password: settings.HOME_GRAPH_PASSWORD!,
      scope: settings.HOME_GRAPH_SCOPE?.trim() || DEFAULT_SCOPE,
      ...(settings.HOME_GRAPH_DATABASE?.trim() ? { database: settings.HOME_GRAPH_DATABASE.trim() } : {}),
      isReadable: (adapter, endpoint) => reader?.isReadable(adapter, endpoint) ?? false,
    });
    // An unreachable graph is reported by the tools as `unavailable`; startup continues.
    graph.warmUp().catch((error: unknown) => console.error("Home graph warm-up failed:", error));
  } else if (!bridge) {
    console.warn("COMPANION_HARNESS=pi without HOME_GRAPH_URL: home tools report unavailable.");
  }
  const createSession = async (input: CompanionSessionInput, isPreparing?: () => boolean) => {
    const { budget, observeModelRequest, memory, requestSideSession, notificationOnly, desktopActions } = input;
    const snapshot = bridge ? await buildSimulatorHouseholdContext(bridge, { timeZone }) : undefined;
    let simulationTime = snapshot?.clock?.now;
    const simulator = bridge ? {
      bridge,
      get simulationTime() { return simulationTime; },
      refreshClock: async () => { simulationTime = await bridge.readClock(); },
    } : undefined;
    const emailReader = emailProvider === "mock" ? createMockEmailReader() : undefined;
    const availableTools = createHomeTools({
      ...(simulator ? { simulator } : {}),
      ...(graph ? { graph } : {}),
      ...(reader ? { reader } : {}),
      ...(emailReader ? { emailReader } : {}),
      budget,
    });
    const notificationTools = new Set(["query_sensor_data", "get_context", "query_ontology", "query_weather", "get_agenda"]);
    const tools = notificationOnly ? availableTools.filter(({ name }) => notificationTools.has(name)) : availableTools;
    const authority = [...addressee, ...(notificationOnly
      ? ["Notification-only authority: inform or suggest only. No device actions, app actions, confirmations, side sessions or automatic microphone/listening. Tool availability is host-restricted."]
      : [])];
    // Bytes conservatively bound tokens, including tool/history/prompt overhead.
    const contextBudget = () => model.model.contextWindow - model.model.maxTokens -
      Buffer.byteLength(JSON.stringify({ history: input.history, question: input.question,
        desktop: desktopActions ? { actions: desktopActions.availableActions, context: desktopActions.appContext } : undefined,
        tools: tools.map(({ name, description, parameters }) => ({ name, description, parameters })) })) - 16_384;
    return createCompanionSession({
      model,
      ...(desktopActions && !notificationOnly ? { desktopActions } : {}),
      ...(requestSideSession ? { requestSideSession } : {}),
      ...(memory ? { memory } : {}),
      history: input.history,
      tools,
      ...(snapshot && bridge ? {
        appendSystemPrompt: [...authority, renderHouseholdContext(snapshot, contextBudget(), isPreparing?.() ?? false)],
        refreshContext: async () => {
          const current = await buildSimulatorHouseholdContext(bridge, { timeZone });
          simulationTime = current.clock?.now;
          return [...authority, renderHouseholdContext(current, contextBudget())].join("\n\n");
        },
      } : { appendSystemPrompt: authority, ...(isPreparing ? { refreshContext: async () => authority.join("\n\n") } : {}) }),
      ...(observeModelRequest ? { observeModelRequest } : {}),
      ...(isPreparing ? { isPreparing } : {}),
    });
  };
  const preparation = allowsPreparation(settings)
    ? new PreparedSession(model, options.memoryForSession, createSession)
    : undefined;
  return new CompanionWorkflows({
    ...options,
    maxConcurrentWorkflows: 1,
    ...(auditEnabled ? { audit: new FileCompanionAuditWriter() } : {}),
    ...(preparation ? { preparation } : {}),
    createSession: async (input) => {
      if (input.notificationOnly) {
        await preparation?.cancelAll();
      } else {
        const prepared = await preparation?.claim(input);
        if (prepared) return prepared;
      }
      return createSession(input);
    },
  });
}
