import { describe, expect, it } from "vitest";

import {
  present,
  CHARACTER_PHASES,
  DEFAULT_SETTINGS,
  type CompanionSettings
} from "../src/companion/presentation";
import {
  describe as describeState,
  initialCompanionState,
  reduceCompanion,
  type CompanionClock,
  type CompanionState
} from "../src/companion/phases";
import type { TaskStatus } from "../src/task";

const SETTINGS: CompanionSettings = { reducedMotion: false, doNotDisturb: false };

/** 可推进的注入时钟：毫秒级单调，零异步、零网络（docs/03 FR-34:81）。 */
function makeClock(startIso: string): { clock: CompanionClock; advance: (ms: number) => void; nowMs: () => number } {
  let current = Date.parse(startIso);
  return {
    clock: { now: () => new Date(current).toISOString() },
    advance: (ms) => {
      current += ms;
    },
    nowMs: () => current
  };
}

function status(status: TaskStatus) {
  return { kind: "taskStatus" as const, status };
}

describe("九态素材映射", () => {
  it("每个阶段都有非空文案与合法素材", () => {
    for (const phase of CHARACTER_PHASES) {
      const presentation = present(phase);
      expect(presentation.label.length).toBeGreaterThan(0);
      expect(presentation.asset.length).toBeGreaterThan(0);
    }
  });

  it("勿扰/减少动态只关动画、文字完整", () => {
    const reduced = present("working", { reducedMotion: true, doNotDisturb: false });
    expect(reduced.animated).toBe(false);
    expect(reduced.label).toBe(present("working", DEFAULT_SETTINGS).label);
    const dnd = present("celebrating", { reducedMotion: false, doNotDisturb: true });
    expect(dnd.animated).toBe(false);
    expect(dnd.label.length).toBeGreaterThan(0);
  });

  it("等待授权/取消中/已取消/中断为静态展示", () => {
    for (const phase of ["waitingApproval", "cancelling", "cancelled", "interrupted"] as const) {
      expect(present(phase).animated).toBe(false);
    }
  });

  it("失败/取消/中断降低饱和度", () => {
    for (const phase of ["failure", "cancelled", "interrupted"] as const) {
      expect(present(phase).desaturated).toBe(true);
    }
    expect(present("working").desaturated).toBe(false);
  });

  it("资源失败回退 icon 且不播动画", () => {
    const presentation = present("resourceFailure");
    expect(presentation.asset).toBe("icon");
    expect(presentation.animated).toBe(false);
  });
});

describe("首响与解释句", () => {
  it("输入后 300ms 内本地反应：同步、不依赖网络", () => {
    const { clock, advance } = makeClock("2026-12-01T00:00:00Z");
    const before = initialCompanionState(clock.now());
    advance(120);
    const after = reduceCompanion(before, { kind: "userInput" }, clock);
    expect(after.phase).toBe("listening");
    const elapsed = Date.parse(after.enteredAt) - Date.parse(before.enteredAt);
    expect(elapsed).toBeLessThanOrEqual(300);
    expect(after instanceof Promise).toBe(false);
    expect(describeState(after, SETTINGS).label.length).toBeGreaterThan(0);
  });

  it("3 秒未出结果给解释性短句与取消入口，不显示虚构进度", () => {
    const { clock, advance } = makeClock("2026-12-01T00:00:00Z");
    let state: CompanionState = initialCompanionState(clock.now());
    state = reduceCompanion(state, status("RUNNING"), clock);
    advance(2500);
    state = reduceCompanion(state, { kind: "tick" }, clock);
    expect(state.explaining).toBe(false);
    advance(800);
    state = reduceCompanion(state, { kind: "tick" }, clock);
    expect(state.explaining).toBe(true);
    const label = describeState(state, SETTINGS).label;
    expect(label).toContain("取消");
    expect(label).not.toMatch(/%|percent/i);
  });
});

describe("收尾时刻", () => {
  it("成功后 5 秒内完成 celebrate → afterglow → idle", () => {
    const { clock, advance } = makeClock("2026-12-01T00:00:00Z");
    let state: CompanionState = initialCompanionState(clock.now());
    state = reduceCompanion(state, status("RUNNING"), clock);
    state = reduceCompanion(state, status("SUCCEEDED"), clock);
    expect(state.phase).toBe("celebrating");
    advance(1000);
    state = reduceCompanion(state, { kind: "tick" }, clock);
    expect(state.phase).toBe("celebrating");
    advance(3200);
    state = reduceCompanion(state, { kind: "tick" }, clock);
    expect(state.phase).toBe("afterglow");
    advance(1200);
    state = reduceCompanion(state, { kind: "tick" }, clock);
    expect(state.phase).toBe("idle");
  });

  it("收尾可被任意输入打断，立即进入倾听", () => {
    const { clock, advance } = makeClock("2026-12-01T00:00:00Z");
    let state: CompanionState = initialCompanionState(clock.now());
    state = reduceCompanion(state, status("SUCCEEDED"), clock);
    advance(200);
    state = reduceCompanion(state, { kind: "tick" }, clock);
    expect(state.phase).toBe("celebrating");
    state = reduceCompanion(state, { kind: "userInput" }, clock);
    expect(state.phase).toBe("listening");
    expect(describeState(state, SETTINGS).label).toBe("我在听。");
  });

  it("celebrate 最多一次：重复的 SUCCEEDED 不重置庆祝起点", () => {
    const { clock, advance } = makeClock("2026-12-01T00:00:00Z");
    let state: CompanionState = initialCompanionState(clock.now());
    state = reduceCompanion(state, status("SUCCEEDED"), clock);
    const firstCelebratedAt = state.celebratedAt;
    advance(500);
    state = reduceCompanion(state, status("SUCCEEDED"), clock);
    expect(state.celebratedAt).toBe(firstCelebratedAt);
  });

  it("失败/取消/中断不进入收尾", () => {
    const { clock, advance } = makeClock("2026-12-01T00:00:00Z");
    let state: CompanionState = initialCompanionState(clock.now());
    state = reduceCompanion(state, status("FAILED"), clock);
    expect(state.phase).toBe("failure");
    advance(10000);
    state = reduceCompanion(state, { kind: "tick" }, clock);
    expect(state.phase).toBe("failure");
    state = reduceCompanion(state, status("CANCELLED"), clock);
    expect(state.phase).toBe("cancelled");
    state = reduceCompanion(state, status("INTERRUPTED"), clock);
    expect(describeState(state, SETTINGS).label).toContain("不确定");
  });
});

describe("优先级与任务事实", () => {
  it("DRAFT/PREFLIGHT 进入思考，QUEUED/RUNNING 进入执行且计时延续", () => {
    const { clock, advance } = makeClock("2026-12-01T00:00:00Z");
    let state: CompanionState = initialCompanionState(clock.now());
    state = reduceCompanion(state, status("DRAFT"), clock);
    expect(state.phase).toBe("thinking");
    advance(1000);
    state = reduceCompanion(state, status("RUNNING"), clock);
    expect(state.phase).toBe("working");
    expect(state.workingSince).toBeDefined();
    advance(2500);
    state = reduceCompanion(state, { kind: "tick" }, clock);
    expect(state.explaining).toBe(true);
  });

  it("授权/失败优先于用户输入与普通任务事实", () => {
    const { clock } = makeClock("2026-12-01T00:00:00Z");
    let state: CompanionState = initialCompanionState(clock.now());
    state = reduceCompanion(state, status("WAITING_APPROVAL"), clock);
    expect(state.phase).toBe("waitingApproval");
    state = reduceCompanion(state, { kind: "userInput" }, clock);
    expect(state.phase).toBe("waitingApproval");
    state = reduceCompanion(state, status("RUNNING"), clock);
    expect(state.phase).toBe("waitingApproval");
    state = reduceCompanion(state, status("FAILED"), clock);
    expect(state.phase).toBe("failure");
    state = reduceCompanion(state, status("SUCCEEDED"), clock);
    expect(state.phase).toBe("failure");
  });
});
