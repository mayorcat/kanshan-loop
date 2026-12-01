/**
 * 轻聊门面：消息 → 升级上下文 → 任务只读门面。
 * escalate 以 client_message_id 定位消息；未找到即抛错，不静默升级（docs/06:136）。
 */

import { ChatError, type ChatMessage, type ChatSession, type ChatStore } from "./session";
import type { EscalationOutcome, TaskService, TaskView } from "../task";

export interface EscalateFromChatInput {
  readonly sessionId: string;
  readonly clientMessageId: string;
  readonly mode: string;
  readonly moduleVersion: string;
  readonly projectId?: string;
}

export interface ChatFacade {
  openSession(projectId?: string): ChatSession;
  getSession(sessionId: string): ChatSession | null;
  sendMessage(sessionId: string, clientMessageId: string, text: string): ChatMessage;
  listMessages(sessionId: string): readonly ChatMessage[];
  escalate(input: EscalateFromChatInput): EscalationOutcome;
  sessionTasks(sessionId: string): readonly TaskView[];
}

export function createChatFacade(chats: ChatStore, tasks: TaskService): ChatFacade {
  return {
    openSession: (projectId) => chats.openSession(projectId),
    getSession: (sessionId) => chats.getSession(sessionId),
    sendMessage: (sessionId, clientMessageId, text) => chats.sendMessage(sessionId, clientMessageId, text),
    listMessages: (sessionId) => chats.listMessages(sessionId),
    escalate: (input) => {
      const message = chats.findMessage(input.sessionId, input.clientMessageId);
      if (!message) {
        throw new ChatError("消息不存在，无法升级为深度任务");
      }
      return tasks.createTaskFromEscalation({
        sessionId: input.sessionId,
        messageId: message.messageId,
        ...(input.projectId !== undefined ? { projectId: input.projectId } : {}),
        mode: input.mode,
        moduleVersion: input.moduleVersion
      });
    },
    sessionTasks: (sessionId) => tasks.listTasksBySession(sessionId)
  };
}
