import { describe, expect, it } from "vitest";

import { escalate } from "../src/task/escalation";
import { createTaskStore, type Clock } from "../src/task/taskStore";

function fixedClock(): Clock & { ticks: string[] } {
  const ticks = ["2026-12-01T00:00:00Z", "2026-12-01T00:00:01Z"];
  return {
    ticks,
    now: () => ticks.shift() ?? "2026-12-01T00:00:02Z",
    newId: () => `id-${Math.floor(Math.random() * 1_000_000)}-${ticks.length}`
  };
}

describe("幂等升级", () => {
  it("重复点击升级只创建一个任务", () => {
    const store = createTaskStore();
    const input = {
      sessionId: "s1",
      messageId: "m1",
      mode: "default",
      moduleVersion: "0.1.0"
    };
    const first = escalate(input, store);
    const second = escalate(input, store);
    expect(first.created).toBe(true);
    expect(second.created).toBe(false);
    expect(second.task.taskId).toBe(first.task.taskId);
    expect(store.listBySession("s1")).toHaveLength(1);
  });

  it("不同消息或不同模块版本升级得到不同任务", () => {
    const store = createTaskStore();
    const a = escalate({ sessionId: "s1", messageId: "m1", mode: "default", moduleVersion: "0.1.0" }, store);
    const b = escalate({ sessionId: "s1", messageId: "m2", mode: "default", moduleVersion: "0.1.0" }, store);
    const c = escalate({ sessionId: "s1", messageId: "m1", mode: "default", moduleVersion: "0.2.0" }, store);
    expect(b.task.taskId).not.toBe(a.task.taskId);
    expect(c.task.taskId).not.toBe(a.task.taskId);
  });

  it("升级上下文快照写入任务记录（FR-04）", () => {
    const store = createTaskStore();
    const outcome = escalate(
      { sessionId: "s1", messageId: "m1", projectId: "p1", mode: "blender", moduleVersion: "1.1.0" },
      store
    );
    expect(outcome.task.modeSnapshot).toBe("blender");
    expect(outcome.task.moduleVersion).toBe("1.1.0");
    const record = store.findByEscalationKey(`s1:m1:1.1.0`);
    expect(record?.projectId).toBe("p1");
    expect(record?.sessionId).toBe("s1");
    expect(record?.messageId).toBe("m1");
  });

  it("升级创建的任务初始为 DRAFT 且只有 TASK_CREATED 事件", () => {
    const store = createTaskStore();
    const outcome = escalate({ sessionId: "s1", messageId: "m1", mode: "default", moduleVersion: "0.1.0" }, store);
    expect(outcome.task.status).toBe("DRAFT");
    const events = store.eventsOf(outcome.task.taskId);
    expect(events).toHaveLength(1);
    expect(events[0]?.type).toBe("TASK_CREATED");
    expect(events.filter((event) => event.type === "TOOL_CALLED")).toHaveLength(0);
  });

  it("注入时钟下跨时间点重复升级仍是同一任务", () => {
    const clock = fixedClock();
    const store = createTaskStore(clock);
    const input = { sessionId: "s1", messageId: "m1", mode: "default", moduleVersion: "0.1.0" };
    const first = escalate(input, store);
    const ticksAfterFirst = clock.ticks.length;
    const second = escalate(input, store);
    // 时钟前进（now 返回值变化）不影响键的稳定性；幂等命中不创建任务（不再消耗时钟）。
    expect(first.task.createdAt).toBe(second.task.createdAt);
    expect(second.task.taskId).toBe(first.task.taskId);
    expect(second.created).toBe(false);
    expect(clock.ticks.length).toBe(ticksAfterFirst);
  });
});

describe("事件守卫", () => {
  function seededStore() {
    const store = createTaskStore();
    const outcome = escalate({ sessionId: "s1", messageId: "m1", mode: "default", moduleVersion: "0.1.0" }, store);
    return { store, taskId: outcome.task.taskId };
  }

  it("终态后到达的事件一律忽略", () => {
    const { store, taskId } = seededStore();
    store.transition(taskId, "PREFLIGHT");
    store.transition(taskId, "QUEUED");
    store.transition(taskId, "RUNNING");
    store.transition(taskId, "SUCCEEDED");
    const result = store.appendEvent(taskId, "PROGRESS", "50%");
    expect(result).toEqual({ accepted: false, reason: "terminal" });
    const record = store.findByEscalationKey(`s1:m1:0.1.0`);
    expect(record?.status).toBe("SUCCEEDED");
    expect(store.eventsOf(taskId).at(-1)?.type).toBe("STATUS_CHANGED");
  });

  it("重试不得重放已完成的工具调用", () => {
    const { store, taskId } = seededStore();
    expect(store.appendEvent(taskId, "TOOL_CALLED", "tool:blender.copy:沿 X 复制").accepted).toBe(true);
    store.transition(taskId, "PREFLIGHT");
    store.transition(taskId, "QUEUED");
    store.transition(taskId, "RUNNING");
    store.transition(taskId, "FAILED");
    const retried = store.startNewAttempt(taskId);
    expect(retried.status).toBe("DRAFT");
    const replay = store.appendEvent(taskId, "TOOL_CALLED", "tool:blender.copy:沿 X 复制");
    expect(replay).toEqual({ accepted: false, reason: "replay" });
    const fresh = store.appendEvent(taskId, "TOOL_CALLED", "tool:blender.export:导出场景");
    expect(fresh.accepted).toBe(true);
  });

  it("同序号重发与乱序事件被拒绝", () => {
    const { store, taskId } = seededStore();
    expect(store.appendEvent(taskId, "PROGRESS", "10%", "p1").accepted).toBe(true);
    const duplicate = store.appendEvent(taskId, "PROGRESS", "10%", "p1");
    expect(duplicate.reason).toBe("duplicate");
    expect(store.appendEvent(taskId, "PROGRESS", "20%", "p2").accepted).toBe(true);
    const stale = store.appendEvent(taskId, "PROGRESS", "5%", "p3", 0);
    expect(stale).toEqual({ accepted: false, reason: "out_of_order" });
  });
});
