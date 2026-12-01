import { describe, expect, it } from "vitest";

import { DEFAULT_SHELL_SNAPSHOT, parseShellSnapshot } from "../src/shell/shellState";

describe("parseShellSnapshot", () => {
  it("接受完整的角色窗口快照", () => {
    const snapshot = {
      sizeTier: "large",
      alwaysOnTop: false,
      placementMode: "dock",
      visible: true
    };
    expect(parseShellSnapshot(snapshot)).toEqual(snapshot);
  });

  it("拒绝缺失字段的快照", () => {
    expect(parseShellSnapshot({ sizeTier: "medium" })).toBeNull();
  });

  it("拒绝未知的尺寸档位与停靠模式", () => {
    expect(
      parseShellSnapshot({
        sizeTier: "huge",
        alwaysOnTop: true,
        placementMode: "free",
        visible: true
      })
    ).toBeNull();
    expect(
      parseShellSnapshot({
        sizeTier: "medium",
        alwaysOnTop: true,
        placementMode: "floating",
        visible: true
      })
    ).toBeNull();
  });

  it("拒绝布尔字段类型错误的快照", () => {
    expect(
      parseShellSnapshot({
        sizeTier: "medium",
        alwaysOnTop: "yes",
        placementMode: "free",
        visible: true
      })
    ).toBeNull();
    expect(
      parseShellSnapshot({
        sizeTier: "medium",
        alwaysOnTop: true,
        placementMode: "free",
        visible: "yes"
      })
    ).toBeNull();
  });

  it("默认快照与 Rust 侧默认值一致", () => {
    expect(DEFAULT_SHELL_SNAPSHOT).toEqual({
      sizeTier: "medium",
      alwaysOnTop: true,
      placementMode: "free",
      visible: true
    });
  });
});
