import {
  MAIN_SESSION,
  type ChatMessage,
  type ChatMessageEvent,
  type ChatRunStatus,
  type ChatSnapshot,
  type ChatStatusEvent,
  type ModelConfigView
} from "./protocol";

export interface LiveChatState {
  readonly connected: boolean;
  readonly messages: readonly ChatMessage[];
  readonly model: ModelConfigView | null;
  readonly lastSeq: number;
  readonly runStatus: ChatRunStatus;
  readonly errorCode: string | null;
}

export function initialLiveChatState(): LiveChatState {
  return {
    connected: false,
    messages: [],
    model: null,
    lastSeq: 0,
    runStatus: "idle",
    errorCode: null
  };
}

export function deriveRunStatus(messages: readonly ChatMessage[]): ChatRunStatus {
  const last = messages[messages.length - 1];
  if (!last) return "idle";
  if (last.role === "user") return "thinking";
  if (last.status === "streaming") {
    return last.text.length > 0 ? "streaming" : "thinking";
  }
  if (last.status === "done") return "done";
  if (last.status === "cancelled") return "cancelled";
  return "error";
}

export function applySnapshot(
  _state: LiveChatState,
  snapshot: ChatSnapshot
): LiveChatState {
  return {
    connected: true,
    messages: snapshot.messages,
    model: snapshot.model,
    lastSeq: snapshot.seq,
    runStatus: deriveRunStatus(snapshot.messages),
    errorCode: lastAssistantError(snapshot.messages)
  };
}

export function applyMessageEvent(
  state: LiveChatState,
  event: ChatMessageEvent
): LiveChatState {
  if (event.seq <= state.lastSeq) return state;
  const index = state.messages.findIndex(
    (message) => message.messageId === event.message.messageId
  );
  const messages =
    index >= 0
      ? state.messages.map((message, current) =>
          current === index ? event.message : message
        )
      : [...state.messages, event.message];
  return {
    ...state,
    messages,
    lastSeq: event.seq,
    runStatus: deriveRunStatus(messages),
    errorCode:
      event.message.role === "assistant" ? event.message.errorCode : state.errorCode
  };
}

export function applyStatusEvent(
  state: LiveChatState,
  event: ChatStatusEvent
): LiveChatState {
  const terminal =
    state.runStatus === "done" ||
    state.runStatus === "error" ||
    state.runStatus === "cancelled";
  const incomingTerminal =
    event.status === "done" ||
    event.status === "error" ||
    event.status === "cancelled";
  if (terminal && !incomingTerminal) {
    return state;
  }
  return { ...state, runStatus: event.status };
}

export function beginSend(
  state: LiveChatState,
  text: string,
  clientMessageId: string,
  createdAt: string
): { readonly state: LiveChatState; readonly message: ChatMessage } {
  const message: ChatMessage = {
    messageId: `user-${clientMessageId}`,
    sessionId: MAIN_SESSION,
    clientMessageId,
    role: "user",
    text,
    status: "done",
    errorCode: null,
    createdAt
  };
  return {
    message,
    state: {
      ...state,
      messages: [...state.messages, message],
      runStatus: "thinking",
      errorCode: null
    }
  };
}

export function failSend(
  state: LiveChatState,
  clientMessageId: string,
  errorCode: string
): LiveChatState {
  return {
    ...state,
    messages: state.messages.filter(
      (message) => message.clientMessageId !== clientMessageId
    ),
    runStatus: "error",
    errorCode
  };
}

export function lastAssistant(
  messages: readonly ChatMessage[]
): ChatMessage | null {
  for (let index = messages.length - 1; index >= 0; index -= 1) {
    const message = messages[index];
    if (message && message.role === "assistant") return message;
  }
  return null;
}

export function lastUser(messages: readonly ChatMessage[]): ChatMessage | null {
  for (let index = messages.length - 1; index >= 0; index -= 1) {
    const message = messages[index];
    if (message && message.role === "user") return message;
  }
  return null;
}

export function isBusy(status: ChatRunStatus): boolean {
  return status === "thinking" || status === "streaming";
}

/** 失败后输入框必须保留用户原文：已有内容时不覆盖，为空时回填最后一条用户消息。 */
export function draftAfterError(
  current: string,
  lastUserText: string | null
): string {
  if (current.trim().length > 0) {
    return current;
  }
  return lastUserText ?? "";
}

export function canSend(state: LiveChatState): boolean {
  return (
    state.connected &&
    state.model?.configured === true &&
    !isBusy(state.runStatus)
  );
}

export function lastAssistantError(
  messages: readonly ChatMessage[]
): string | null {
  const assistant = lastAssistant(messages);
  return assistant?.status === "error" ? assistant.errorCode : null;
}
