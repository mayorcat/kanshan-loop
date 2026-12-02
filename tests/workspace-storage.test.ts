import { describe, expect, it } from "vitest";
import { createFeedbackStore } from "../src/experience/feedback";
import {
  DEFAULT_WORKSPACE_STATE,
  loadWorkspaceState,
  saveWorkspaceState,
  updateWorkspaceState,
  type WorkspaceStorageLike
} from "../src/app/workspaceStorage";

function memoryStorage(): WorkspaceStorageLike & { readonly data: Map<string, string> } {
  const data = new Map<string, string>();
  return {
    data,
    getItem: (key) => data.get(key) ?? null,
    setItem: (key, value) => {
      data.set(key, value);
    }
  };
}

function sampleFeedback() {
  return createFeedbackStore().submit({
    userId: "local-default",
    cardId: "demo-card-1",
    taskStatus: "SUCCEEDED",
    usedCardIds: ["demo-card-1"],
    result: "useful",
    environment: "Blender 4.3",
    cost: "约 2 分钟"
  });
}

describe("工作台本地存储", () => {
  it("保存并恢复确认、收藏、实践与草稿", () => {
    const storage = memoryStorage();
    const feedback = sampleFeedback();
    expect(
      saveWorkspaceState(storage, {
        version: 1,
        confirmed: true,
        favorite: true,
        feedback: { version: 1, records: [feedback] },
        draft: "# 草稿"
      })
    ).toBe(true);
    const loaded = loadWorkspaceState(storage);
    expect(loaded.confirmed).toBe(true);
    expect(loaded.favorite).toBe(true);
    expect(loaded.feedback.records).toHaveLength(1);
    expect(loaded.draft).toBe("# 草稿");
  });

  it("缺失、损坏或版本不符时回退默认", () => {
    expect(loadWorkspaceState(memoryStorage())).toEqual(DEFAULT_WORKSPACE_STATE);
    const storage = memoryStorage();
    storage.setItem("kanshan.workspace.v1", "{not-json");
    expect(loadWorkspaceState(storage)).toEqual(DEFAULT_WORKSPACE_STATE);
    saveWorkspaceState(storage, { ...DEFAULT_WORKSPACE_STATE, version: 2 as 1 });
    expect(loadWorkspaceState(storage)).toEqual(DEFAULT_WORKSPACE_STATE);
  });

  it("更新保留未修改字段", () => {
    const storage = memoryStorage();
    saveWorkspaceState(storage, {
      ...DEFAULT_WORKSPACE_STATE,
      confirmed: true,
      favorite: true
    });
    expect(updateWorkspaceState(storage, { draft: "只更新草稿" })).toBe(true);
    const loaded = loadWorkspaceState(storage);
    expect(loaded.confirmed).toBe(true);
    expect(loaded.favorite).toBe(true);
    expect(loaded.draft).toBe("只更新草稿");
  });

  it("写入失败时返回 false，不抛出", () => {
    const storage: WorkspaceStorageLike = {
      getItem: () => null,
      setItem: () => {
        throw new Error("quota");
      }
    };
    expect(saveWorkspaceState(storage, DEFAULT_WORKSPACE_STATE)).toBe(false);
  });
});
