import { beforeEach, describe, expect, it, vi } from "vitest";

const { invokeMock } = vi.hoisted(() => ({ invokeMock: vi.fn() }));

vi.mock("@tauri-apps/api/core", () => ({ invoke: invokeMock }));

import { getShellState } from "../src/shell/shellApi";
import { DEFAULT_SHELL_SNAPSHOT } from "../src/shell/shellState";

describe("getShellState", () => {
  beforeEach(() => {
    invokeMock.mockReset();
  });

  it("返回解析后的窗口快照", async () => {
    invokeMock.mockResolvedValue({
      sizeTier: "large",
      alwaysOnTop: false,
      placementMode: "dock",
      visible: true
    });
    await expect(getShellState()).resolves.toEqual({
      sizeTier: "large",
      alwaysOnTop: false,
      placementMode: "dock",
      visible: true
    });
  });

  it("IPC 失败时回退默认快照", async () => {
    invokeMock.mockRejectedValue(new Error("ipc unavailable"));
    await expect(getShellState()).resolves.toEqual(DEFAULT_SHELL_SNAPSHOT);
  });

  it("返回值不合法时回退默认快照", async () => {
    invokeMock.mockResolvedValue({ sizeTier: "huge" });
    await expect(getShellState()).resolves.toEqual(DEFAULT_SHELL_SNAPSHOT);
  });
});
