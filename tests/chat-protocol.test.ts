import { describe, expect, it } from "vitest";

import {
  parseChatMessageEvent,
  parseChatSnapshot,
  parseChatStatusEvent,
  parseModelConfig
} from "../src/chat/protocol";

const model = {
  baseUrl: "https://example.com/v1/chat/completions",
  model: "test-model",
  hasApiKey: true,
  keyringAvailable: true,
  configured: true
};

const message = {
  messageId: "assistant-1",
  sessionId: "main",
  clientMessageId: null,
  role: "assistant",
  text: "你好",
  status: "streaming",
  errorCode: null,
  createdAt: "1"
};

describe("chat protocol parsers", () => {
  it("解析合法快照", () => {
    const parsed = parseChatSnapshot({
      sessionId: "main",
      messages: [message],
      model,
      seq: 3
    });
    expect(parsed?.seq).toBe(3);
    expect(parsed?.messages[0]?.text).toBe("你好");
    expect(parsed?.model.configured).toBe(true);
  });

  it("拒绝坏快照", () => {
    expect(parseChatSnapshot(null)).toBeNull();
    expect(
      parseChatSnapshot({
        sessionId: "main",
        messages: [{ ...message, role: "system" }],
        model,
        seq: 1
      })
    ).toBeNull();
    expect(
      parseChatSnapshot({ sessionId: "main", messages: [], model, seq: 1 })
    ).not.toBeNull();
  });

  it("解析消息事件并拒绝非法 seq", () => {
    const parsed = parseChatMessageEvent({
      sessionId: "main",
      seq: 2,
      message
    });
    expect(parsed?.seq).toBe(2);
    expect(
      parseChatMessageEvent({ sessionId: "main", seq: -1, message })
    ).toBeNull();
  });

  it("解析状态事件", () => {
    const parsed = parseChatStatusEvent({
      sessionId: "main",
      status: "streaming",
      messageId: "assistant-1",
      errorCode: null
    });
    expect(parsed?.status).toBe("streaming");
    expect(
      parseChatStatusEvent({ sessionId: "main", status: "unknown" })
    ).toBeNull();
  });

  it("解析模型配置", () => {
    expect(parseModelConfig(model)?.hasApiKey).toBe(true);
    expect(parseModelConfig({ ...model, configured: "yes" })).toBeNull();
    expect(parseModelConfig(null)).toBeNull();
  });
});
