/**
 * 会话与消息：轻聊与深度任务共享同一 session（docs/05:32、FR-04）。
 * sendMessage 只落消息，不创建任务、不触发工具（docs/06:135）。
 */

export interface ChatSession {
  readonly sessionId: string;
  readonly projectId?: string;
  readonly createdAt: string;
}

export interface ChatMessage {
  readonly messageId: string;
  readonly sessionId: string;
  readonly clientMessageId: string;
  readonly text: string;
  readonly createdAt: string;
}

export interface ChatClock {
  readonly now: () => string;
  readonly newId: () => string;
}

export function defaultChatClock(): ChatClock {
  return {
    now: () => new Date().toISOString(),
    newId: () => crypto.randomUUID()
  };
}

export class ChatError extends Error {
  constructor(message: string) {
    super(message);
    this.name = "ChatError";
  }
}

export interface ChatStore {
  openSession(projectId?: string): ChatSession;
  getSession(sessionId: string): ChatSession | null;
  sendMessage(sessionId: string, clientMessageId: string, text: string): ChatMessage;
  findMessage(sessionId: string, clientMessageId: string): ChatMessage | null;
  listMessages(sessionId: string): readonly ChatMessage[];
}

export function createChatStore(clock: ChatClock = defaultChatClock()): ChatStore {
  const sessions = new Map<string, ChatSession>();
  const messagesBySession = new Map<string, ChatMessage[]>();
  const clientIndex = new Map<string, ChatMessage>();

  function requireSession(sessionId: string): ChatSession {
    const session = sessions.get(sessionId);
    if (!session) {
      throw new ChatError(`会话不存在: ${sessionId}`);
    }
    return session;
  }

  return {
    openSession(projectId?: string): ChatSession {
      const session: ChatSession = {
        sessionId: clock.newId(),
        ...(projectId !== undefined ? { projectId } : {}),
        createdAt: clock.now()
      };
      sessions.set(session.sessionId, session);
      messagesBySession.set(session.sessionId, []);
      return session;
    },

    getSession(sessionId: string): ChatSession | null {
      return sessions.get(sessionId) ?? null;
    },

    sendMessage(sessionId: string, clientMessageId: string, text: string): ChatMessage {
      const session = requireSession(sessionId);
      if (!clientMessageId) {
        throw new ChatError("clientMessageId 不能为空");
      }
      if (!text) {
        throw new ChatError("消息内容不能为空");
      }
      const clientKey = `${sessionId}:${clientMessageId}`;
      const existing = clientIndex.get(clientKey);
      if (existing) {
        return existing;
      }
      const message: ChatMessage = {
        messageId: clock.newId(),
        sessionId: session.sessionId,
        clientMessageId,
        text,
        createdAt: clock.now()
      };
      messagesBySession.get(sessionId)?.push(message);
      clientIndex.set(clientKey, message);
      return message;
    },

    findMessage(sessionId: string, clientMessageId: string): ChatMessage | null {
      return clientIndex.get(`${sessionId}:${clientMessageId}`) ?? null;
    },

    listMessages(sessionId: string): readonly ChatMessage[] {
      requireSession(sessionId);
      return [...(messagesBySession.get(sessionId) ?? [])];
    }
  };
}
