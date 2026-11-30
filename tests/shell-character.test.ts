import { describe, expect, it } from "vitest";

import {
  CHARACTER_STATES,
  FALLBACK_IMAGE,
  resolveCharacterPresentation
} from "../src/shell/character";

describe("resolveCharacterPresentation", () => {
  it("六个状态都有文案与资源", () => {
    for (const state of CHARACTER_STATES) {
      const presentation = resolveCharacterPresentation(state, false);
      expect(presentation.label.length).toBeGreaterThan(0);
      expect(presentation.source.length).toBeGreaterThan(0);
      expect(presentation.animated).toBe(true);
    }
  });

  it("减少动态效果时使用静态首帧并保留状态文案", () => {
    const animated = resolveCharacterPresentation("idle", false);
    const still = resolveCharacterPresentation("idle", true);
    expect(still.animated).toBe(false);
    expect(still.source).not.toBe(animated.source);
    expect(still.label).toBe(animated.label);
  });

  it("资源加载失败时有可回退的静态图标", () => {
    expect(FALLBACK_IMAGE.length).toBeGreaterThan(0);
  });
});
