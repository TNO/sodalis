import type { AppActionInputProperty, AppActionInputSchema, AppActionRisk, AssistantAppContext, AvailableAppAction, ConversationMessage } from "@sodalis/assistant";

/** Request parsing shared by the assistant turn and workflow routes. */

const MAX_REQUEST_BYTES = 1024 * 1024;
const MAX_MESSAGES = 25;
export const MAX_MESSAGE_LENGTH = 12_000;
export const ID_PATTERN = /^[A-Za-z0-9._:-]{1,128}$/;
const MAX_AVAILABLE_ACTIONS = 32;
const MAX_ACTION_DESCRIPTION = 1_000;
const MAX_CONTEXT_TEXT = 160;
const ACTION_RISKS = [
  "read", "navigate", "draft", "safe-control", "external-effect", "destructive",
] as const satisfies readonly AppActionRisk[];

export class BodyLimitError extends Error {}

export async function readBoundedBody(request: Request): Promise<Uint8Array> {
  const reader = request.body?.getReader();
  if (!reader) return new Uint8Array();
  const chunks: Uint8Array[] = [];
  let byteLength = 0;
  try {
    while (true) {
      const { done, value } = await reader.read();
      if (done) break;
      byteLength += value.byteLength;
      if (byteLength > MAX_REQUEST_BYTES) {
        await reader.cancel();
        throw new BodyLimitError("Assistant request exceeds the size limit.");
      }
      chunks.push(value);
    }
  } finally {
    reader.releaseLock();
  }
  const body = new Uint8Array(byteLength);
  let offset = 0;
  for (const chunk of chunks) {
    body.set(chunk, offset);
    offset += chunk.byteLength;
  }
  return body;
}

export function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === "object" && value !== null && !Array.isArray(value);
}

export function readMessages(value: unknown): ConversationMessage[] | undefined {
  if (!Array.isArray(value) || value.length < 1 || value.length > MAX_MESSAGES) {
    return undefined;
  }
  const messages: ConversationMessage[] = [];
  for (const item of value) {
    if (
      !isRecord(item) ||
      (item.role !== "user" && item.role !== "assistant") ||
      typeof item.content !== "string" ||
      !item.content.trim() ||
      item.content.length > MAX_MESSAGE_LENGTH
    ) {
      return undefined;
    }
    messages.push({ role: item.role, content: item.content });
  }
  if (messages.at(-1)?.role !== "user") return undefined;
  return messages;
}

export function readAppContext(value: unknown): AssistantAppContext | undefined | null {
  if (value === undefined) return undefined;
  if (
    !isRecord(value) ||
    typeof value.appId !== "string" ||
    !ID_PATTERN.test(value.appId) ||
    typeof value.appName !== "string" ||
    !value.appName.trim() ||
    value.appName.length > MAX_CONTEXT_TEXT ||
    (value.category !== undefined &&
      (typeof value.category !== "string" ||
        value.category.length > MAX_CONTEXT_TEXT))
  ) {
    return null;
  }
  return {
    appId: value.appId,
    appName: value.appName,
    ...(typeof value.category === "string"
      ? { category: value.category }
      : {}),
  };
}

export function readAvailableActions(value: unknown): AvailableAppAction[] | undefined | null {
  if (value === undefined) return undefined;
  if (!Array.isArray(value) || value.length > MAX_AVAILABLE_ACTIONS) return null;
  const actions: AvailableAppAction[] = [];
  const ids = new Set<string>();
  for (const item of value) {
    if (
      !isRecord(item) ||
      typeof item.id !== "string" ||
      !ID_PATTERN.test(item.id) ||
      ids.has(item.id) ||
      typeof item.description !== "string" ||
      !item.description.trim() ||
      item.description.length > MAX_ACTION_DESCRIPTION ||
      !ACTION_RISKS.includes(item.risk as AppActionRisk) ||
      typeof item.requiresConfirmation !== "boolean" ||
      !isRecord(item.inputSchema) ||
      item.inputSchema.type !== "object" ||
      !isRecord(item.inputSchema.properties) ||
      Object.keys(item.inputSchema.properties).length > 64
    ) return null;
    const properties = Object.create(null) as Record<string, AppActionInputProperty>;
    for (const [name, property] of Object.entries(item.inputSchema.properties)) {
      if (
        !isRecord(property) ||
        !["string", "number", "boolean"].includes(String(property.type)) ||
        (property.description !== undefined &&
          (typeof property.description !== "string" ||
            property.description.length > MAX_ACTION_DESCRIPTION)) ||
        (property.maxLength !== undefined &&
          (typeof property.maxLength !== "number" ||
            !Number.isInteger(property.maxLength) ||
            property.maxLength < 0)) ||
        (property.enum !== undefined &&
          (!Array.isArray(property.enum) ||
            property.enum.length > 32 ||
            !property.enum.every(
              (entry) =>
                typeof entry === "string" ||
                typeof entry === "boolean" ||
                (typeof entry === "number" && Number.isFinite(entry)),
            )))
      ) return null;
      properties[name] = {
        type: property.type as AppActionInputProperty["type"],
        ...(typeof property.description === "string" ? { description: property.description } : {}),
        ...(typeof property.maxLength === "number" ? { maxLength: property.maxLength } : {}),
        ...(Array.isArray(property.enum) ? { enum: property.enum as AppActionInputProperty["enum"] } : {}),
      };
    }
    const required = item.inputSchema.required;
    if (
      (required !== undefined &&
        (!Array.isArray(required) ||
          required.length > 64 ||
          !required.every((field) => typeof field === "string" && Object.hasOwn(properties, field)))) ||
      (item.inputSchema.additionalProperties !== undefined &&
        typeof item.inputSchema.additionalProperties !== "boolean") ||
      (item.confirmationPhrase !== undefined &&
        (typeof item.confirmationPhrase !== "string" || item.confirmationPhrase.length > 100))
    ) return null;
    ids.add(item.id);
    const risk = item.risk as AppActionRisk;
    actions.push({
      id: item.id, description: item.description, risk,
      requiresConfirmation: item.requiresConfirmation || risk === "external-effect" || risk === "destructive",
      inputSchema: {
        type: "object", properties,
        ...(Array.isArray(required) ? { required: required as string[] } : {}),
        ...(typeof item.inputSchema.additionalProperties === "boolean" ? { additionalProperties: item.inputSchema.additionalProperties } : {}),
      } satisfies AppActionInputSchema,
      ...(typeof item.confirmationPhrase === "string" ? { confirmationPhrase: item.confirmationPhrase } : {}),
    });
  }
  return actions;
}
