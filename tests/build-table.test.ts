import { describe, expect, it } from "vitest";

import { ZhihuSourceError, type ZhihuSource } from "../src/adapters/zhihu";
import type { ZhihuAnswerRef } from "../src/adapters/zhihu/mapping";
import { buildTable } from "../src/core/build-table";
import { createRoundtableStore } from "../src/roundtable";
import { buildRoundtableDetail } from "../src/roundtable/detail";

const CURATOR = {
  display: "@我",
  profile_ref: null,
  badges: [],
  role: "整理与确认",
  verified: false
};

function makeRef(id: string, author: string | null): ZhihuAnswerRef {
  return {
    answerId: id,
    questionId: "123",
    url: `https://www.zhihu.com/question/123/answer/${id}`,
    author: author === null ? null : { name: author, url: null, badge: null },
    answeredAt: "2025-04",
    excerpt: `做法 ${id}：先复制再锁定轴向。`,
    fetchedAt: "2026-12-01T00:00:00Z",
    mode: "live"
  };
}

function sourceOf(refs: readonly ZhihuAnswerRef[]): ZhihuSource {
  return { searchAnswers: async () => [...refs] };
}

describe("建桌流水线", () => {
  it("没有可核验来源时明说没有可验证做法且不建桌", async () => {
    const store = createRoundtableStore();
    const result = await buildTable(
      { query: "Blender 沿轴复制", curator: CURATOR },
      { source: sourceOf([]), store }
    );
    expect(result.kind).toBe("empty");
    expect(result.kind === "empty" && result.message).toBe("没有可验证的做法");
    expect(result.kind === "empty" && result.suggestions.length).toBeGreaterThan(0);
    expect(store.list()).toHaveLength(0);
  });

  it("单篇来源只存提示，不创建圆桌", async () => {
    const store = createRoundtableStore();
    const result = await buildTable(
      { query: "Blender 沿轴复制", curator: CURATOR },
      { source: sourceOf([makeRef("1", "答主 A")]), store }
    );
    expect(result.kind).toBe("prompt");
    expect(result.kind === "prompt" && result.sources).toHaveLength(1);
    expect(result.kind === "prompt" && result.message).toBe("先存为提示");
    expect(store.list()).toHaveLength(0);
  });

  it("两条来源仍不足三条，不硬凑圆桌", async () => {
    const store = createRoundtableStore();
    const result = await buildTable(
      { query: "Blender 沿轴复制", curator: CURATOR },
      { source: sourceOf([makeRef("1", "答主 A"), makeRef("2", "答主 B")]), store }
    );
    expect(result.kind).toBe("prompt");
    expect(result.kind === "prompt" && result.sources).toHaveLength(2);
    expect(store.list()).toHaveLength(0);
  });

  it("三条去重来源生成草稿圆桌并保留作者与链接", async () => {
    const store = createRoundtableStore();
    const refs = [makeRef("1", "答主 A"), makeRef("2", "答主 B"), makeRef("3", "答主 C")].map((ref) => ({
      ...ref,
      url: `${ref.url}?utm_source=test`,
      mode: "snapshot" as const
    }));
    const result = await buildTable(
      { query: "Blender 沿轴复制", curator: CURATOR },
      { source: sourceOf(refs), store }
    );
    expect(result.kind).toBe("draft");
    if (result.kind !== "draft") return;
    expect(result.table.draft).toBe(true);
    expect(result.table.seats).toHaveLength(3);
    expect(result.table.consensus).toEqual([]);
    expect(result.table.disagreements).toEqual([]);
    expect(result.table.seats[0]?.cards[0]?.source.answer_ref).not.toContain("utm_");
    expect(result.table.seats[0]?.cards[0]?.source.mode).toBe("snapshot");
    expect(result.table.seats[0]?.cards[0]?.source.excerpt).toContain("先复制再锁定轴向");
    expect(store.get(result.table.id)?.draft).toBe(true);
    expect(store.favorite(result.table.id)).toBe(false);
    expect(store.enable(result.table.id, []).ok).toBe(false);
    expect(buildRoundtableDetail(result.table).firstScreen.draftLabel).toBe("AI 起草，未经桌主确认");
  });

  it("相同回答链接去重后不足三条仍只是提示", async () => {
    const refs = [makeRef("1", "答主 A"), makeRef("1", "答主 A"), makeRef("2", "答主 B")];
    const result = await buildTable(
      { query: "Blender 沿轴复制", curator: CURATOR },
      { source: sourceOf(refs) }
    );
    expect(result.kind).toBe("prompt");
    expect(result.kind === "prompt" && result.sources).toHaveLength(2);
  });

  it("未知作者不合并为同一席位", async () => {
    const refs = [makeRef("1", null), makeRef("2", null), makeRef("3", "答主 C")];
    const result = await buildTable(
      { query: "Blender 沿轴复制", curator: CURATOR },
      { source: sourceOf(refs) }
    );
    expect(result.kind).toBe("draft");
    if (result.kind !== "draft") return;
    expect(result.table.seats).toHaveLength(3);
    expect(result.table.seats.filter((seat) => seat.author === null)).toHaveLength(2);
  });

  it("来源错误原样抛出，不静默伪造降级", async () => {
    const source: ZhihuSource = {
      searchAnswers: async () => {
        throw new ZhihuSourceError("RATE_LIMITED", "请求过于频繁");
      }
    };
    await expect(
      buildTable({ query: "Blender 沿轴复制", curator: CURATOR }, { source })
    ).rejects.toMatchObject({ code: "RATE_LIMITED" });
  });

  it("空检索词直接拒绝", async () => {
    await expect(
      buildTable({ query: "   ", curator: CURATOR }, { source: sourceOf([]) })
    ).rejects.toThrow("检索词不能为空");
  });
});
