import { describe, expect, it } from "vitest";
import { parseOnboardingSnapshot } from "../src/onboarding";

function snapshot(overrides: Record<string, unknown> = {}): Record<string, unknown> {
  return {
    step: "recommend",
    skipped: false,
    hints: ["暂时没有完全匹配的桌子，可以先随便问我一句。"],
    startedAt: "2026-12-04T00:00:00.000Z",
    ...overrides
  };
}

describe("首启快照解析", () => {
  it("合法快照可解析", () => {
    const parsed = parseOnboardingSnapshot(snapshot());
    expect(parsed).toEqual({
      step: "recommend",
      skipped: false,
      hints: ["暂时没有完全匹配的桌子，可以先随便问我一句。"],
      startedAt: "2026-12-04T00:00:00.000Z"
    });
  });

  it("步骤、跳过标记与开始时间非法时整份拒绝", () => {
    expect(parseOnboardingSnapshot(null)).toBeNull();
    expect(parseOnboardingSnapshot(snapshot({ step: "unknown" }))).toBeNull();
    expect(parseOnboardingSnapshot(snapshot({ skipped: "yes" }))).toBeNull();
    expect(parseOnboardingSnapshot(snapshot({ startedAt: "不是时间" }))).toBeNull();
    expect(parseOnboardingSnapshot(snapshot({ startedAt: 1 }))).toBeNull();
    expect(parseOnboardingSnapshot({ step: "greet", skipped: false, hints: [] })).toBeNull();
  });

  it("开始时间允许为空", () => {
    expect(parseOnboardingSnapshot(snapshot({ startedAt: null }))?.startedAt).toBeNull();
  });

  it("轻提示类型非法时整份拒绝，条数过多时只保留前八条", () => {
    expect(parseOnboardingSnapshot(snapshot({ hints: "跳过" }))).toBeNull();
    expect(parseOnboardingSnapshot(snapshot({ hints: [1] }))).toBeNull();
    expect(parseOnboardingSnapshot(snapshot({ hints: ["字".repeat(61)] }))).toBeNull();

    const many = Array.from({ length: 11 }, (_, index) => `提示 ${index}`);
    const parsed = parseOnboardingSnapshot(snapshot({ hints: many }));
    expect(parsed?.hints).toHaveLength(8);
    expect(parsed?.hints[0]).toBe("提示 0");
  });
});
