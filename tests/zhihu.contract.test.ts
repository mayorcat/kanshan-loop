import { describe, expect, it } from "vitest";

import sourceFile from "./fixtures/zhihu/blender-copy.json";
import { createZhihuSource } from "../src/adapters/zhihu";
import { answeredAtFromEpoch, toExperienceCard, type ZhihuAnswerRef } from "../src/adapters/zhihu/mapping";
import { toZhihuAnswerRef, type RawZhihuItem } from "../src/adapters/zhihu/raw";

interface SnapshotItem {
  readonly Title?: string;
  readonly ContentType?: string;
  readonly ContentID?: string;
  readonly ContentText?: string;
  readonly Url?: string;
  readonly AuthorName?: string;
  readonly AuthorBadgeText?: string;
  readonly CreateTime?: number;
  readonly EditTime?: number;
}

interface SnapshotFile {
  readonly query: string;
  readonly mode: string;
  readonly fetchedAt: string;
  readonly reviewedAt: string;
  readonly reviewNote: string;
  readonly items: readonly SnapshotItem[];
}

const snapshot = sourceFile as unknown as SnapshotFile;

const ALLOWED_ITEM_KEYS = new Set([
  "Title",
  "ContentType",
  "ContentID",
  "ContentText",
  "Url",
  "AuthorName",
  "AuthorBadgeText",
  "CreateTime",
  "EditTime"
]);

function buildRefs(): readonly ZhihuAnswerRef[] {
  return snapshot.items.map((item) => {
    const ref = toZhihuAnswerRef(item as RawZhihuItem, {
      fetchedAt: snapshot.fetchedAt,
      mode: "snapshot"
    });
    if (!ref) {
      throw new Error("快照条目缺少有效答案标识");
    }
    return ref;
  });
}

describe("知乎快照契约", () => {
  it("快照结构完整且如实标注来源模式", () => {
    expect(snapshot.mode).toBe("snapshot");
    expect(snapshot.items.length).toBeGreaterThanOrEqual(3);
    expect(Number.isNaN(Date.parse(snapshot.fetchedAt))).toBe(false);
    expect(snapshot.reviewedAt.length).toBeGreaterThan(0);
    expect(snapshot.reviewNote.length).toBeGreaterThan(0);
  });

  it("仅保留五要素所需字段，不含头像/评论/点赞或凭证", () => {
    for (const item of snapshot.items) {
      for (const key of Object.keys(item)) {
        expect(ALLOWED_ITEM_KEYS.has(key)).toBe(true);
      }
      const serialized = JSON.stringify(item).toLowerCase();
      expect(serialized).not.toMatch(/secret|cookie|token|access[_-]?key/);
    }
  });

  it("每条快照可映射为来源引用：时间、链接与摘录可核验", () => {
    const refs = buildRefs();
    expect(refs).toHaveLength(snapshot.items.length);
    refs.forEach((ref, index) => {
      const item = snapshot.items[index];
      expect(ref.mode).toBe("snapshot");
      expect(ref.url).toMatch(/^https:\/\/(www|zhuanlan)\.zhihu\.com\//);
      expect(ref.url).not.toContain("utm_");
      expect(ref.answeredAt).toMatch(/^\d{4}-\d{2}$/);
      expect(ref.answeredAt).toBe(
        answeredAtFromEpoch(item?.CreateTime ?? item?.EditTime)
      );
      expect(ref.excerpt.length).toBeGreaterThan(0);
      expect(ref.excerpt).not.toContain("<em>");
    });
  });

  it("每条快照可构成五要素齐全的经验卡，来源仍标注快照", () => {
    const refs = buildRefs();
    for (const ref of refs) {
      const card = toExperienceCard(ref, { conditions: ["Blender 4.x"] });
      expect(card.missingFields).toEqual([]);
      expect(card.authorDisplay.kind).toBe("known");
      expect(card.answeredAt.kind).toBe("known");
      expect(card.conditions.kind).toBe("stated");
      expect(card.excerpt.kind).toBe("verbatim");
      expect(card.verifiable).toBe(true);
      expect(card.mode).toBe("snapshot");
    }
  });

  it("快照适配器强制标注快照，不伪装为实时", async () => {
    const refs = buildRefs();
    const source = createZhihuSource({
      mode: "snapshot",
      snapshot: refs.map((ref) => ({ ...ref, mode: "live" as const }))
    });
    const results = await source.searchAnswers({ query: snapshot.query, limit: 10 });
    expect(results).toHaveLength(refs.length);
    expect(results.every((ref) => ref.mode === "snapshot")).toBe(true);
  });

  it("快照条数满足建桌最少来源门槛（≥3）", () => {
    expect(buildRefs().length).toBeGreaterThanOrEqual(3);
  });
});
