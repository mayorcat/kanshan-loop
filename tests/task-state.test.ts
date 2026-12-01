import { describe, expect, it } from "vitest";

import {
  completedToolKeys,
  parseTaskEvent,
  sortAndDedupeEvents,
  toolKeyFromPayload,
  TASK_EVENT_SCHEMA_VERSION,
  type TaskEventV1
} from "../src/task/events";
import { assertTransition, canTransition, isTerminal, TaskStateError } from "../src/task/status";

function makeEvent(overrides: Partial<TaskEventV1> = {}): TaskEventV1 {
  return {
    schemaVersion: TASK_EVENT_SCHEMA_VERSION,
    eventId: "e1",
    taskId: "t1",
    attemptId: "a1",
    sequence: 0,
    type: "STATUS_CHANGED",
    payloadSummary: "DRAFT>PREFLIGHT",
    occurredAt: "2026-12-01T00:00:00Z",
    ...overrides
  };
}

describe("任务状态机迁移", () => {
  it("合法全链迁移逐一通过", () => {
    assertTransition("DRAFT", "PREFLIGHT");
    assertTransition("PREFLIGHT", "QUEUED");
    assertTransition("QUEUED", "RUNNING");
    assertTransition("RUNNING", "WAITING_APPROVAL");
    assertTransition("WAITING_APPROVAL", "RUNNING");
    assertTransition("RUNNING", "SUCCEEDED");
  });

  it("预检失败可回 DRAFT 或进 FAILED", () => {
    assertTransition("PREFLIGHT", "DRAFT");
    assertTransition("PREFLIGHT", "FAILED");
  });

  it("取消分支：任意非终态可进 CANCELLING，确认停止后才可 CANCELLED", () => {
    expect(canTransition("DRAFT", "CANCELLING")).toBe(true);
    expect(canTransition("CANCELLING", "CANCELLED")).toBe(false);
    expect(canTransition("CANCELLING", "CANCELLED", { confirmedStopped: true })).toBe(true);
    assertTransition("CANCELLING", "INTERRUPTED");
  });

  it("非法迁移逐条抛 TaskStateError", () => {
    expect(() => assertTransition("DRAFT", "RUNNING")).toThrow(TaskStateError);
    expect(() => assertTransition("QUEUED", "SUCCEEDED")).toThrow(TaskStateError);
    expect(() => assertTransition("RUNNING", "PREFLIGHT")).toThrow(TaskStateError);
    expect(() => assertTransition("DRAFT", "CANCELLED")).toThrow(TaskStateError);
  });

  it("终态没有出边", () => {
    for (const status of ["SUCCEEDED", "FAILED", "CANCELLED", "INTERRUPTED"] as const) {
      expect(isTerminal(status)).toBe(true);
      expect(canTransition(status, "RUNNING")).toBe(false);
      expect(() => assertTransition(status, "CANCELLING")).toThrow(TaskStateError);
    }
  });
});

describe("task.event.v1 校验", () => {
  it("合法事件通过校验", () => {
    const event = makeEvent();
    expect(parseTaskEvent(event)).toEqual(event);
  });

  it("畸形事件返回 null 而非抛错", () => {
    expect(parseTaskEvent(null)).toBeNull();
    expect(parseTaskEvent("x")).toBeNull();
    expect(parseTaskEvent({ ...makeEvent(), schemaVersion: "task.event.v2" })).toBeNull();
    expect(parseTaskEvent({ ...makeEvent(), eventId: "" })).toBeNull();
    expect(parseTaskEvent({ ...makeEvent(), sequence: -1 })).toBeNull();
    expect(parseTaskEvent({ ...makeEvent(), sequence: 1.5 })).toBeNull();
    expect(parseTaskEvent({ ...makeEvent(), type: "NOT_A_TYPE" })).toBeNull();
    expect(parseTaskEvent({ ...makeEvent(), occurredAt: 123 })).toBeNull();
  });
});

describe("四键排序去重", () => {
  it("乱序输入输出确定性排序", () => {
    const events = [
      makeEvent({ eventId: "b", sequence: 1 }),
      makeEvent({ eventId: "a", sequence: 0 })
    ];
    const result = sortAndDedupeEvents(events);
    expect(result.map((event) => event.eventId)).toEqual(["a", "b"]);
  });

  it("完全相同四键的重复事件只保留一条", () => {
    const events = [makeEvent(), makeEvent()];
    expect(sortAndDedupeEvents(events)).toHaveLength(1);
  });

  it("同 sequence 不同 event_id 视为重发冲突，保留排序后首见", () => {
    const events = [
      makeEvent({ eventId: "bbb", sequence: 0 }),
      makeEvent({ eventId: "aaa", sequence: 0 })
    ];
    const result = sortAndDedupeEvents(events);
    expect(result).toHaveLength(1);
    expect(result[0]?.eventId).toBe("aaa");
  });

  it("跨 attempt 的事件互不影响", () => {
    const events = [
      makeEvent({ attemptId: "a2", sequence: 0 }),
      makeEvent({ attemptId: "a1", sequence: 1 })
    ];
    const result = sortAndDedupeEvents(events);
    expect(result.map((event) => event.attemptId)).toEqual(["a1", "a2"]);
  });
});

describe("工具键", () => {
  it("从 TOOL_CALLED payload 提取工具键", () => {
    expect(toolKeyFromPayload("tool:blender.copy:沿 X 复制 5 个")).toBe("blender.copy");
    expect(toolKeyFromPayload("tool:search")).toBe("search");
    expect(toolKeyFromPayload("progress:50%")).toBeNull();
  });

  it("completedToolKeys 汇总去重", () => {
    const events = [
      makeEvent({ eventId: "e1", type: "TOOL_CALLED", payloadSummary: "tool:a:1" }),
      makeEvent({ eventId: "e2", type: "TOOL_CALLED", payloadSummary: "tool:b:2" }),
      makeEvent({ eventId: "e3", type: "TOOL_CALLED", payloadSummary: "tool:a:1" }),
      makeEvent({ eventId: "e4", type: "PROGRESS", payloadSummary: "tool:c:3" })
    ];
    expect(completedToolKeys(events)).toEqual(["a", "b"]);
  });
});
