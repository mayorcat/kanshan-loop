import { describe, expect, it } from "vitest";
import { createMemoryStore, parseMemorySnapshot } from "../src/memory";

function item(overrides: Record<string, unknown> = {}): Record<string, unknown> {
  return {
    memoryId: "memory-1",
    factKey: "practice.demo-card-1",
    text: "「Blender快捷键」试过：有用（Blender 4.3）",
    layer: "method",
    scope: { kind: "global" },
    sourceSessionId: "main",
    sourceTaskId: "practice:demo-card-1",
    keywords: ["blender", "快捷键"],
    createdAt: "2026-12-04T00:00:00.000Z",
    updatedAt: "2026-12-04T00:00:00.000Z",
    confirmedAt: "2026-12-04T00:00:00.000Z",
    version: 1,
    history: [],
    ...overrides
  };
}

describe("记忆快照解析", () => {
  it("合法快照可解析并被存储恢复后召回", () => {
    const parsed = parseMemorySnapshot({
      items: [item()],
      dismissedFingerprints: ["global|interest.primary"]
    });
    expect(parsed).not.toBeNull();
    if (!parsed) throw new Error("snapshot missing");

    const store = createMemoryStore({ snapshot: parsed });
    expect(store.list()).toHaveLength(1);
    expect(store.recall({ query: "blender", sessionId: "main" })).toHaveLength(1);
    expect(store.pending()).toEqual([]);
  });

  it("结构不完整或类型不符时整份拒绝", () => {
    expect(parseMemorySnapshot(null)).toBeNull();
    expect(parseMemorySnapshot({ items: [] })).toBeNull();
    expect(parseMemorySnapshot({ items: [], dismissedFingerprints: "no" })).toBeNull();
    expect(
      parseMemorySnapshot({ items: [item({ memoryId: 1 })], dismissedFingerprints: [] })
    ).toBeNull();
    expect(
      parseMemorySnapshot({ items: [item({ version: 0 })], dismissedFingerprints: [] })
    ).toBeNull();
    expect(
      parseMemorySnapshot({ items: [item({ history: "none" })], dismissedFingerprints: [] })
    ).toBeNull();
    expect(
      parseMemorySnapshot({ items: [], dismissedFingerprints: [1] })
    ).toBeNull();
  });

  it("敏感或超长文本不进入快照", () => {
    expect(
      parseMemorySnapshot({
        items: [item({ text: "密钥是 sk-live-abcdefghijklmnop" })],
        dismissedFingerprints: []
      })
    ).toBeNull();
    expect(
      parseMemorySnapshot({
        items: [item({ text: "经验".repeat(80) })],
        dismissedFingerprints: []
      })
    ).toBeNull();
  });

  it("关键词数量与长度受限时整份拒绝", () => {
    expect(
      parseMemorySnapshot({
        items: [item({ keywords: Array.from({ length: 9 }, (_, index) => `k${index}`) })],
        dismissedFingerprints: []
      })
    ).toBeNull();
    expect(
      parseMemorySnapshot({
        items: [item({ keywords: ["k".repeat(25)] })],
        dismissedFingerprints: []
      })
    ).toBeNull();
  });

  it("层与作用域不匹配时整份拒绝", () => {
    expect(
      parseMemorySnapshot({
        items: [item({ layer: "user", scope: { kind: "project", projectId: "p1" } })],
        dismissedFingerprints: []
      })
    ).toBeNull();
    expect(
      parseMemorySnapshot({
        items: [item({ layer: "project", scope: { kind: "global" } })],
        dismissedFingerprints: []
      })
    ).toBeNull();
    expect(
      parseMemorySnapshot({
        items: [item({ scope: { kind: "module", ownerModule: "" } })],
        dismissedFingerprints: []
      })
    ).toBeNull();
  });

  it("历史条目只保留一层，避免快照体积翻倍", () => {
    const parsed = parseMemorySnapshot({
      items: [
        item({
          version: 3,
          history: [
            item({ memoryId: "memory-0", version: 2, history: [item({ memoryId: "memory-x" })] })
          ]
        })
      ],
      dismissedFingerprints: []
    });
    expect(parsed?.items[0]?.history).toHaveLength(1);
    expect(parsed?.items[0]?.history[0]?.history).toEqual([]);
  });
});
