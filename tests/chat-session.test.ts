import { describe, expect, it } from "vitest";

import { ChatError, createChatStore } from "../src/chat/session";
import { createTaskService } from "../src/task";
import { createTaskStore } from "../src/task/taskStore";

describe("共享会话", () => {
  it("工作台经 getSession 复用气泡创建的会话", () => {
    const chats = createChatStore();
    const session = chats.openSession();
    const reused = chats.getSession(session.sessionId);
    expect(reused?.sessionId).toBe(session.sessionId);
    expect(chats.getSession("missing")).toBeNull();
  });

  it("sendMessage 幂等：同 clientMessageId 重发返回首条消息", () => {
    const chats = createChatStore();
    const session = chats.openSession();
    const first = chats.sendMessage(session.sessionId, "c1", "第一次发送");
    const second = chats.sendMessage(session.sessionId, "c1", "重试发送");
    expect(second.messageId).toBe(first.messageId);
    expect(second.text).toBe("第一次发送");
    expect(chats.listMessages(session.sessionId)).toHaveLength(1);
  });

  it("不同 clientMessageId 产生两条消息", () => {
    const chats = createChatStore();
    const session = chats.openSession();
    chats.sendMessage(session.sessionId, "c1", "第一条");
    chats.sendMessage(session.sessionId, "c2", "第二条");
    expect(chats.listMessages(session.sessionId)).toHaveLength(2);
  });

  it("非法输入抛 ChatError", () => {
    const chats = createChatStore();
    const session = chats.openSession();
    expect(() => chats.sendMessage("missing", "c1", "hi")).toThrow(ChatError);
    expect(() => chats.sendMessage(session.sessionId, "", "hi")).toThrow(ChatError);
    expect(() => chats.sendMessage(session.sessionId, "c1", "")).toThrow(ChatError);
  });
});

describe("任务模块只读门面", () => {
  it("门面只暴露白名单方法，无状态迁移入口", () => {
    const service = createTaskService(createTaskStore());
    expect(Object.keys(service).sort()).toEqual([
      "createTaskFromEscalation",
      "eventsOf",
      "findTaskByEscalationKey",
      "listTasksBySession"
    ]);
  });

  it("TaskView 只读：编译期赋值报错，运行期冻结不可变", () => {
    const chats = createChatStore();
    const service = createTaskService(createTaskStore());
    const outcome = service.createTaskFromEscalation({
      sessionId: chats.openSession().sessionId,
      messageId: "m1",
      mode: "default",
      moduleVersion: "0.1.0"
    });
    const view = outcome.task;
    const attempt = () => {
      // @ts-expect-error TaskView 字段全部 readonly，跨模块赋值必须编译失败
      view.status = "SUCCEEDED";
    };
    expect(attempt).toThrow(TypeError);
    expect(view.status).toBe("DRAFT");
  });
});
