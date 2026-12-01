import { describe, expect, it } from "vitest";

import { present, CHARACTER_PHASES, DEFAULT_SETTINGS } from "../src/companion/presentation";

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
