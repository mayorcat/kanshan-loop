import { describe, expect, it } from "vitest";

import { interestFact } from "../src/app/memoryFacts";
import { createDemoWorkspace, sampleQuestion } from "../src/app/workspace";
import {
  createOnboarding,
  GREETING,
  INTEREST_OPTIONS,
  INTEREST_QUESTION,
  SKIP_HINT,
  type OnboardingSnapshot
} from "../src/onboarding";

const TERMS = /模型|密钥|Key|Agent|MCP/i;

describe("首启面板接线", () => {
  it("当前仓库只有草稿桌时推荐如实为空并给出轻提示", async () => {
    const workspace = await createDemoWorkspace();
    const flow = createOnboarding({ tables: workspace.store });

    expect(flow.start().step).toBe("greet");
    expect(flow.next().step).toBe("interest");

    for (const option of INTEREST_OPTIONS) {
      const view = flow.chooseInterest(option);
      expect(view.step).toBe("recommend");
      expect(view.recommendation).toBeNull();
      expect(view.hints.length).toBeGreaterThan(0);
      expect(flow.clickExample()).toBeNull();
      expect(flow.next().done).toBe(true);
      expect(flow.start().step).toBe("done");
    }
  });

  it("没有推荐桌时示例问题退化为工作台示例问句", async () => {
    const workspace = await createDemoWorkspace();
    const question = sampleQuestion(workspace);
    expect(question).toContain(workspace.table.title);
    expect(question).not.toMatch(TERMS);
  });

  it("完成或跳过的快照恢复后不再显示首启", async () => {
    const workspace = await createDemoWorkspace();
    const snapshot: OnboardingSnapshot = {
      step: "done",
      skipped: true,
      hints: [SKIP_HINT],
      startedAt: "2026-12-04T00:00:00.000Z"
    };
    const restored = createOnboarding({ tables: workspace.store, snapshot });
    expect(restored.start().done).toBe(true);
    expect(restored.snapshot().skipped).toBe(true);
  });

  it("任一步可跳过且保留轻提示", async () => {
    const workspace = await createDemoWorkspace();
    const flow = createOnboarding({ tables: workspace.store });
    flow.start();
    expect(flow.skip().hints).toContain(SKIP_HINT);
    expect(flow.skip().step).toBe("recommend");
    expect(flow.skip().done).toBe(true);
  });

  it("预算标记可在注入时钟下观察", async () => {
    const workspace = await createDemoWorkspace();
    let now = "2026-12-04T00:00:00.000Z";
    const flow = createOnboarding({
      tables: workspace.store,
      clock: { now: () => now }
    });
    flow.start();
    now = "2026-12-04T00:01:00.000Z";
    expect(flow.budget()).toEqual({ elapsedMs: 60_000, withinBudget: true });
  });

  it("首启文案与兴趣候选都不含技术术语", async () => {
    const workspace = await createDemoWorkspace();
    const flow = createOnboarding({ tables: workspace.store });
    const texts = [
      GREETING,
      INTEREST_QUESTION,
      SKIP_HINT,
      ...INTEREST_OPTIONS,
      ...flow.start().hints,
      ...flow.chooseInterest("Blender").hints
    ];
    for (const text of texts) {
      expect(text).not.toMatch(TERMS);
    }
    for (const option of INTEREST_OPTIONS) {
      expect(interestFact(option)).not.toBeNull();
    }
  });
});
