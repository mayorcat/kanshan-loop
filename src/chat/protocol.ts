export const MAIN_SESSION = "main";

export type ChatRole = "user" | "assistant";
export type ChatMessageStatus = "done" | "streaming" | "error" | "cancelled";
export type ChatRunStatus =
  | "idle"
  | "thinking"
  | "streaming"
  | "done"
  | "error"
  | "cancelled";

export interface ChatMessage {
  readonly messageId: string;
  readonly sessionId: string;
  readonly clientMessageId: string | null;
  readonly role: ChatRole;
  readonly text: string;
  readonly status: ChatMessageStatus;
  readonly errorCode: string | null;
  readonly createdAt: string;
}

export interface ModelConfigView {
  readonly baseUrl: string;
  readonly model: string;
  readonly hasApiKey: boolean;
  readonly keyringAvailable: boolean;
  readonly configured: boolean;
}

export interface ChatSnapshot {
  readonly sessionId: string;
  readonly messages: readonly ChatMessage[];
  readonly model: ModelConfigView;
  readonly seq: number;
}

export interface ChatMessageEvent {
  readonly sessionId: string;
  readonly seq: number;
  readonly message: ChatMessage;
}

export interface ChatStatusEvent {
  readonly sessionId: string;
  readonly status: ChatRunStatus;
  readonly messageId: string | null;
  readonly errorCode: string | null;
}

function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === "object" && value !== null;
}

function asString(value: unknown): string | null {
  return typeof value === "string" ? value : null;
}

function asNullableString(value: unknown): string | null {
  return value === null || value === undefined ? null : asString(value);
}

function isRole(value: unknown): value is ChatRole {
  return value === "user" || value === "assistant";
}

function isMessageStatus(value: unknown): value is ChatMessageStatus {
  return (
    value === "done" ||
    value === "streaming" ||
    value === "error" ||
    value === "cancelled"
  );
}

function isRunStatus(value: unknown): value is ChatRunStatus {
  return (
    value === "idle" ||
    value === "thinking" ||
    value === "streaming" ||
    value === "done" ||
    value === "error" ||
    value === "cancelled"
  );
}

export function parseChatMessage(value: unknown): ChatMessage | null {
  if (!isRecord(value)) return null;
  const messageId = asString(value.messageId);
  const sessionId = asString(value.sessionId);
  const role = value.role;
  const text = asString(value.text);
  const status = value.status;
  const createdAt = asString(value.createdAt);
  if (
    !messageId ||
    !sessionId ||
    !isRole(role) ||
    text === null ||
    !isMessageStatus(status) ||
    !createdAt
  ) {
    return null;
  }
  const clientMessageId = asNullableString(value.clientMessageId);
  const errorCode = asNullableString(value.errorCode);
  if (clientMessageId === undefined || errorCode === undefined) {
    return null;
  }
  return {
    messageId,
    sessionId,
    clientMessageId,
    role,
    text,
    status,
    errorCode,
    createdAt
  };
}

export function parseModelConfig(value: unknown): ModelConfigView | null {
  if (!isRecord(value)) return null;
  const baseUrl = asString(value.baseUrl);
  const model = asString(value.model);
  if (baseUrl === null || model === null) return null;
  if (
    typeof value.hasApiKey !== "boolean" ||
    typeof value.keyringAvailable !== "boolean" ||
    typeof value.configured !== "boolean"
  ) {
    return null;
  }
  return {
    baseUrl,
    model,
    hasApiKey: value.hasApiKey,
    keyringAvailable: value.keyringAvailable,
    configured: value.configured
  };
}

export function parseChatSnapshot(value: unknown): ChatSnapshot | null {
  if (!isRecord(value)) return null;
  const sessionId = asString(value.sessionId);
  const model = parseModelConfig(value.model);
  const rawMessages = value.messages;
  if (!sessionId || !model || !Array.isArray(rawMessages)) return null;
  const messages: ChatMessage[] = [];
  for (const raw of rawMessages) {
    const message = parseChatMessage(raw);
    if (!message) return null;
    messages.push(message);
  }
  const seq = typeof value.seq === "number" && value.seq >= 0 ? value.seq : 0;
  return { sessionId, messages, model, seq };
}

export function parseChatMessageEvent(value: unknown): ChatMessageEvent | null {
  if (!isRecord(value)) return null;
  const sessionId = asString(value.sessionId);
  const message = parseChatMessage(value.message);
  if (!sessionId || !message) return null;
  if (typeof value.seq !== "number" || value.seq < 0) return null;
  return { sessionId, seq: value.seq, message };
}

export function parseChatStatusEvent(value: unknown): ChatStatusEvent | null {
  if (!isRecord(value)) return null;
  const sessionId = asString(value.sessionId);
  if (!sessionId || !isRunStatus(value.status)) return null;
  return {
    sessionId,
    status: value.status,
    messageId: asNullableString(value.messageId),
    errorCode: asNullableString(value.errorCode)
  };
}
