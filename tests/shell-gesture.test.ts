import { describe, expect, it } from "vitest";
import { classifyPointerGesture } from "../src/shell/gesture";

describe("shell 点击与拖动仲裁", () => {
  it("小于阈值且短按视为点击", () => {
    expect(
      classifyPointerGesture({ x: 10, y: 10 }, { x: 14, y: 13 }, 300, 0)
    ).toBe("click");
  });

  it("位移达到阈值视为拖动", () => {
    expect(
      classifyPointerGesture({ x: 10, y: 10 }, { x: 18, y: 10 }, 100, 0)
    ).toBe("drag");
  });

  it("超时但未移动不触发点击", () => {
    expect(
      classifyPointerGesture({ x: 10, y: 10 }, { x: 12, y: 11 }, 401, 0)
    ).toBe("none");
  });

  it("非左键不触发动作", () => {
    expect(
      classifyPointerGesture({ x: 10, y: 10 }, { x: 10, y: 10 }, 100, 2)
    ).toBe("none");
  });
});
