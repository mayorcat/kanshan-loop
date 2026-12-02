import { describe, expect, it } from "vitest";
import type { Roundtable } from "../src/data/schema";
import { createRoundtableStore } from "../src/roundtable/store";
import { createOnboarding, type OnboardingClock } from "../src/onboarding";
function seat(index: number): Roundtable["seats"][number] {
  return {
    seat_id: `seat-${index}`, scope: `沿轴复制 ${index}`,
    author: { display: `@答主${index}`, profile_ref: null, badges: [], verified: false },
    applies_to: { software: "Blender", versions: "4.x", platform: "Windows" },
    curator_note: null, seat_revision: 1,
    cards: [{
      card_id: `card-${index}`, claim: "先复制再锁定轴向", conditions: ["Blender 4.x"],
      source: {
        answer_ref: `https://www.zhihu.com/question/12${index}/answer/45${index}`,
        excerpt: "Shift+D+X", answered_at: "2025-04",
        fetched_at: "2026-12-01T00:00:00Z", mode: "snapshot"
      },
      note: null, practice: []
    }]
  };
}

function table(): Roundtable {
  return {
    schema_version: "1.1", kind: "roundtable", id: "table.copy", title: "沿轴复制",
    topic: { primary: "Blender", children: ["复制"] },
    curator: { display: "@桌主", profile_ref: null, badges: [], role: "整理经验", verified: false },
    period: { edition: "2026 冬", starts_at: "2026-11-01", review_at: null },
    draft: false, seats: [seat(1), seat(2), seat(3)],
    consensus: [], disagreements: [],
    capabilities: { tools: [], permissions: ["读取场景"], notes: "仅步骤" }, changelog: []
  };
}

function tables() {
  const store = createRoundtableStore();
  expect(store.upsert(table()).ok).toBe(true);
  return store;
}
function clock(): { clock: OnboardingClock; advance: (ms: number) => void } {
  let now = Date.parse("2026-12-02T00:00:00.000Z");
  return {
    clock: { now: () => new Date(now).toISOString() },
    advance: (ms: number) => {
      now += ms;
    }
  };
}

const TERMS = /模型|Key|Agent|MCP/;
describe("T9 首启流程", () => {
  it("角色先说话，只问一个问题并提供 4 个选项", () => {
    const flow = createOnboarding({ tables: tables(), clock: clock().clock });
    const greeting = flow.start();
    expect(greeting.step).toBe("greet");
    expect(greeting.greeting).toContain("你好");

    const interest = flow.next();
    expect(interest.step).toBe("interest");
    expect(interest.question).toBe("你平时折腾什么比较多？");
    expect(interest.options).toHaveLength(4);
    expect(interest.options).toEqual(expect.arrayContaining(["Blender"]));
    expect(JSON.stringify(interest)).not.toMatch(TERMS);
  });

  it("推荐只来自真实正式圆桌，并展示作者与能力", () => {
    const flow = createOnboarding({ tables: tables(), clock: clock().clock });
    flow.start();
    flow.next();
    const view = flow.chooseInterest("Blender");

    expect(view.step).toBe("recommend");
    expect(view.recommendation).toEqual(
      expect.objectContaining({
        tableId: "table.copy",
        title: "沿轴复制",
        authors: expect.arrayContaining(["@答主1", "@答主2"]),
        capabilities: expect.arrayContaining(["读取场景"])
      })
    );
    expect(view.recommendation?.summary).toContain("3 位答主");
    expect(JSON.stringify(view)).not.toMatch(TERMS);
  });

  it("无匹配时明确不推荐，不伪造桌或答主", () => {
    const flow = createOnboarding({ tables: tables(), clock: clock().clock });
    flow.start();
    flow.next();
    const view = flow.chooseInterest("烘焙");

    expect(view.step).toBe("recommend");
    expect(view.recommendation).toBeNull();
    expect(view.hints.length).toBeGreaterThan(0);
  });

  it("示例问题只返回提问动作，不伪造答案", () => {
    const flow = createOnboarding({ tables: tables(), clock: clock().clock });
    flow.start();
    flow.next();
    flow.chooseInterest("Blender");
    const example = flow.next();
    expect(example.step).toBe("example");
    expect(example.example).toEqual({
      question: expect.stringContaining("沿轴复制"),
      tableId: "table.copy",
      action: "ask"
    });
    const clicked = flow.clickExample();
    expect(clicked).toEqual(example.example);
    expect(JSON.stringify(clicked)).not.toContain("answer");
  });

  it("任一步可跳过，轻提示保留且最终完成", () => {
    const flow = createOnboarding({ tables: tables(), clock: clock().clock });
    flow.start();
    expect(flow.skip().step).toBe("interest");
    expect(flow.skip().step).toBe("recommend");
    expect(flow.skip().step).toBe("done");
    expect(flow.current().done).toBe(true);
    expect(flow.current().hints.length).toBeGreaterThan(0);
  });

  it("完成快照再次启动直接完成，不再显示首启", () => {
    const time = clock();
    const first = createOnboarding({ tables: tables(), clock: time.clock });
    first.start();
    first.skip();
    first.skip();
    first.skip();
    const snapshot = first.snapshot();

    const second = createOnboarding({
      tables: tables(),
      clock: time.clock,
      snapshot
    });
    const view = second.start();
    expect(view.step).toBe("done");
    expect(view.greeting).toBeUndefined();
    expect(view.done).toBe(true);
  });

  it("预算标记使用注入时钟且不依赖网络", () => {
    const time = clock();
    const flow = createOnboarding({ tables: tables(), clock: time.clock });
    flow.start();
    time.advance(50_000);
    expect(flow.budget()).toEqual({ elapsedMs: 50_000, withinBudget: true });
    time.advance(40_000);
    expect(flow.budget()).toEqual({ elapsedMs: 90_000, withinBudget: true });
    time.advance(1);
    expect(flow.budget()?.withinBudget).toBe(false);
  });
});
