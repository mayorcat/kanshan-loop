import { describe, expect, it } from "vitest";

import {
  applyMessageEvent,
  applySnapshot,
  applyStatusEvent,
  beginSend,
  canSend,
  draftAfterError,
  deriveRunStatus,
  failSend,
  initialLiveChatState,
  lastAssistant,
  lastUser,
  type LiveChatState
} from "../src/chat/live";
import type {
  ChatMessage,
  ChatSnapshot,
  ModelConfigView
} from "../src/chat/protocol";

const MODEL: ModelConfigView = {
  baseUrl: "https://example.com/v1/chat/completions",
  model: "test-model",
  hasApiKey: true,
  keyringAvailable: true,
  configured: true
};

function message(
  overrides: Partial<ChatMessage> & Pick<ChatMessage, "messageId" | "role">
): ChatMessage {
  return {
    sessionId: "main",
    clientMessageId: overrides.role === "user" ? "client-1" : null,
    text: "",
    status: "done",
    errorCode: null,
    createdAt: "1",
    ...overrides
  };
}

function snapshot(messages: ChatMessage[], seq = 0): ChatSnapshot {
  return { sessionId: "main", messages, model: MODEL, seq };
}

describe("失败后保留用户输入", () => {
  it("输入框为空时回填最后一条用户消息", () => {
    expect(draftAfterError("", "这一条会失败")).toBe("这一条会失败");
    expect(draftAfterError("   ", "这一条会失败")).toBe("这一条会失败");
  });

  it("输入框已有内容时不覆盖，没有用户消息时保持为空", () => {
    expect(draftAfterError("我自己写的", "这一条会失败")).toBe("我自己写的");
    expect(draftAfterError("", null)).toBe("");
  });
});

describe("live chat controller", () => {
  it("应用快照后连接并推导状态", () => {
    const state = applySnapshot(
      initialLiveChatState(),
      snapshot(
        [
          message({ messageId: "user-1", role: "user", text: "hi" }),
          message({ messageId: "assistant-1", role: "assistant", text: "你好" })
        ],
        2
      )
    );
    expect(state.connected).toBe(true);
    expect(state.lastSeq).toBe(2);
    expect(state.runStatus).toBe("done");
    expect(state.model).toEqual(MODEL);
  });

  it("按 seq 丢弃重复和乱序事件", () => {
    const base = applySnapshot(
      initialLiveChatState(),
      snapshot([], 5)
    );
    const event = {
      sessionId: "main",
      seq: 5,
      message: message({ messageId: "assistant-1", role: "assistant", text: "a" })
    };
    expect(applyMessageEvent(base, event)).toBe(base);
    const newer = applyMessageEvent(base, { ...event, seq: 6 });
    expect(newer.lastSeq).toBe(6);
    expect(newer.messages).toHaveLength(1);
  });

  it("按 messageId upsert 整条消息", () => {
    const first = applyMessageEvent(
      applySnapshot(initialLiveChatState(), snapshot([], 0)),
      {
        sessionId: "main",
        seq: 1,
        message: message({ messageId: "assistant-1", role: "assistant", text: "你" })
      }
    );
    const second = applyMessageEvent(first, {
      sessionId: "main",
      seq: 2,
      message: message({
        messageId: "assistant-1",
        role: "assistant",
        text: "你好",
        status: "streaming"
      })
    });
    expect(second.messages).toHaveLength(1);
    expect(second.messages[0]?.text).toBe("你好");
    expect(second.runStatus).toBe("streaming");
  });

  it("乐观发送、失败恢复与状态推导", () => {
    const initial: LiveChatState = {
      ...initialLiveChatState(),
      connected: true,
      model: MODEL
    };
    const pending = beginSend(initial, "你好", "client-1", "1");
    expect(pending.message.messageId).toBe("user-client-1");
    expect(pending.state.runStatus).toBe("thinking");
    expect(canSend(pending.state)).toBe(false);
    const failed = failSend(pending.state, "client-1", "MODEL_NETWORK");
    expect(failed.messages).toHaveLength(0);
    expect(failed.runStatus).toBe("error");
    expect(failed.errorCode).toBe("MODEL_NETWORK");
  });

  it("推导流式、完成、取消和错误状态", () => {
    expect(
      deriveRunStatus([message({ messageId: "u", role: "user" })])
    ).toBe("thinking");
    expect(
      deriveRunStatus([
        message({ messageId: "u", role: "user" }),
        message({ messageId: "a", role: "assistant", status: "streaming" })
      ])
    ).toBe("thinking");
    expect(
      deriveRunStatus([
        message({ messageId: "u", role: "user" }),
        message({
          messageId: "a",
          role: "assistant",
          status: "streaming",
          text: "在说"
        })
      ])
    ).toBe("streaming");
    expect(
      deriveRunStatus([
        message({ messageId: "a", role: "assistant", status: "cancelled" })
      ])
    ).toBe("cancelled");
    expect(
      deriveRunStatus([
        message({
          messageId: "a",
          role: "assistant",
          status: "error",
          errorCode: "MODEL_HTTP"
        })
      ])
    ).toBe("error");
  });

  it("终态不被迟到的非终态状态事件覆盖", () => {
    const done: LiveChatState = {
      ...initialLiveChatState(),
      runStatus: "done"
    };
    expect(
      applyStatusEvent(done, {
        sessionId: "main",
        status: "streaming",
        messageId: null,
        errorCode: null
      })
    ).toBe(done);
    expect(
      applyStatusEvent(done, {
        sessionId: "main",
        status: "cancelled",
        messageId: null,
        errorCode: null
      }).runStatus
    ).toBe("cancelled");
  });

  it("可发送条件与最后消息查找", () => {
    const idle: LiveChatState = {
      ...initialLiveChatState(),
      connected: true,
      model: MODEL
    };
    expect(canSend(idle)).toBe(true);
    expect(canSend({ ...idle, connected: false })).toBe(false);
    expect(canSend({ ...idle, model: { ...MODEL, configured: false } })).toBe(false);
    expect(canSend({ ...idle, runStatus: "thinking" })).toBe(false);

    const user = message({ messageId: "u", role: "user", text: "第一句" });
    const assistant = message({ messageId: "a", role: "assistant", text: "回答" });
    expect(lastUser([user, assistant])?.text).toBe("第一句");
    expect(lastAssistant([user, assistant])?.text).toBe("回答");
  });
});
