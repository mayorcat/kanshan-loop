import { describe, expect, it } from "vitest";

import { CHARACTER_PHASES } from "../src/companion/presentation";
import {
  CHARACTER_STATES,
  FALLBACK_IMAGE,
  resolveCharacterPresentation,
  shortPhaseLabel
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

  it("角色窗口短句覆盖全部阶段且单行放得下", () => {
    for (const phase of CHARACTER_PHASES) {
      const label = shortPhaseLabel(phase);
      expect(label.length).toBeGreaterThan(0);
      expect(label.length).toBeLessThanOrEqual(5);
    }
  });

  it("六个状态的动画与静态首帧一一对应且不重复", () => {
    const animatedSources = new Set<string>();
    const stillSources = new Set<string>();
    for (const state of CHARACTER_STATES) {
      const animated = resolveCharacterPresentation(state, false);
      const still = resolveCharacterPresentation(state, true);
      expect(animatedSources.has(animated.source)).toBe(false);
      expect(stillSources.has(still.source)).toBe(false);
      animatedSources.add(animated.source);
      stillSources.add(still.source);
    }
  });
});
