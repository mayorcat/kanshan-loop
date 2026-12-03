import { describe, expect, it } from "vitest";

import {
  chatStatusFact,
  describeChat,
  initialChatCompanion,
  reduceChatCompanion,
  type ChatCompanionFact
} from "../src/chat/chatPhase";
import type { CompanionClock, CompanionState } from "../src/companion/phases";

const START = "2026-12-03T00:00:00.000Z";

function makeClock(): {
  clock: CompanionClock;
  advance: (ms: number) => void;
} {
  let current = Date.parse(START);
  return {
    clock: { now: () => new Date(current).toISOString() },
    advance: (ms) => {
      current += ms;
    }
  };
}

function fact(
  state: CompanionState,
  payload: ChatCompanionFact,
  clock: CompanionClock
): CompanionState {
  return reduceChatCompanion(state, payload, clock);
}

describe("chat companion phase", () => {
  it("运行状态映射为角色事实，idle 不产生事实", () => {
    expect(chatStatusFact("thinking")).toEqual({ kind: "submit" });
    expect(chatStatusFact("streaming")).toEqual({ kind: "firstDelta" });
    expect(chatStatusFact("done")).toEqual({ kind: "done" });
    expect(chatStatusFact("error")).toEqual({ kind: "error" });
    expect(chatStatusFact("cancelled")).toEqual({ kind: "cancel" });
    expect(chatStatusFact("idle")).toBeNull();
  });

  it("提交即思考，首片段转执行，3 秒给解释", () => {
    const { clock, advance } = makeClock();
    let state = initialChatCompanion(START);
    state = fact(state, { kind: "submit" }, clock);
    expect(state.phase).toBe("thinking");
    advance(100);
    state = fact(state, { kind: "firstDelta" }, clock);
    expect(state.phase).toBe("working");
    advance(2899);
    state = fact(state, { kind: "tick" }, clock);
    expect(state.explaining).toBe(false);
    advance(1);
    state = fact(state, { kind: "tick" }, clock);
    expect(state.explaining).toBe(true);
    expect(describeChat(state).label).toContain("还在等模型回话");
  });

  it("完成后 4 秒转收尾，5 秒回待机", () => {
    const { clock, advance } = makeClock();
    let state = initialChatCompanion(START);
    state = fact(state, { kind: "submit" }, clock);
    state = fact(state, { kind: "done" }, clock);
    expect(state.phase).toBe("celebrating");
    advance(3999);
    state = fact(state, { kind: "tick" }, clock);
    expect(state.phase).toBe("celebrating");
    advance(1);
    state = fact(state, { kind: "tick" }, clock);
    expect(state.phase).toBe("afterglow");
    expect(describeChat(state).label).toBe("说到这儿。");
    advance(999);
    state = fact(state, { kind: "tick" }, clock);
    expect(state.phase).toBe("afterglow");
    advance(1);
    state = fact(state, { kind: "tick" }, clock);
    expect(state.phase).toBe("idle");
  });

  it("失败与取消不进入收尾", () => {
    const { clock } = makeClock();
    let failed = initialChatCompanion(START);
    failed = fact(failed, { kind: "error" }, clock);
    expect(failed.phase).toBe("failure");
    expect(describeChat(failed).desaturated).toBe(true);

    let cancelled = initialChatCompanion(START);
    cancelled = fact(cancelled, { kind: "cancel" }, clock);
    expect(cancelled.phase).toBe("cancelled");
  });

  it("收尾可被输入打断，失败不被输入静默清除", () => {
    const { clock } = makeClock();
    let state = initialChatCompanion(START);
    state = fact(state, { kind: "done" }, clock);
    state = fact(state, { kind: "userInput" }, clock);
    expect(state.phase).toBe("listening");

    let failed = initialChatCompanion(START);
    failed = fact(failed, { kind: "error" }, clock);
    failed = fact(failed, { kind: "userInput" }, clock);
    expect(failed.phase).toBe("failure");
  });

  it("减少动态时关闭动画但保留文案", () => {
    const { clock } = makeClock();
    let state = initialChatCompanion(START);
    state = fact(state, { kind: "done" }, clock);
    const presentation = describeChat(state, {
      reducedMotion: true,
      doNotDisturb: false
    });
    expect(presentation.animated).toBe(false);
    expect(presentation.label.length).toBeGreaterThan(0);
  });
});
