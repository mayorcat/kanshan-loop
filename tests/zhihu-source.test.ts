import { describe, expect, it } from "vitest";

import { parseAnswerId, parseQuestionId, toZhihuAnswerRef, type RawZhihuItem } from "../src/adapters/zhihu/raw";

function omit<T extends object, K extends keyof T>(obj: T, keys: readonly K[]): Omit<T, K> {
  const copy = { ...obj } as Record<string, unknown>;
  for (const key of keys) {
    delete copy[String(key)];
  }
  return copy as Omit<T, K>;
}

function makeRaw(overrides: Partial<RawZhihuItem> = {}): RawZhihuItem {
  return {
    ContentID: "456",
    ContentType: "回答",
    Title: "Blender 沿轴复制怎么做？",
    ContentText: "先提<b>X</b>？不对，是<em>沿 X 轴</em>复制 5 个、间距 2 米。",
    Url: "https://www.zhihu.com/question/123/answer/456",
    AuthorName: "某答主",
    AuthorBadgeText: "优秀回答者",
    EditTime: 1745486539,
    VoteUpCount: 42,
    CommentInfoList: [],
    ...overrides
  };
}

describe("原始字段映射", () => {
  it("完整条目映射为 ZhihuAnswerRef：标识、署名、时间、摘录与来源透传", () => {
    const ref = toZhihuAnswerRef(makeRaw(), { fetchedAt: "2026-12-01T00:00:00Z", mode: "live" });
    expect(ref).not.toBeNull();
    expect(ref?.answerId).toBe("456");
    expect(ref?.questionId).toBe("123");
    expect(ref?.url).toBe("https://www.zhihu.com/question/123/answer/456");
    expect(ref?.author).toEqual({ name: "某答主", url: null, badge: "优秀回答者" });
    expect(ref?.answeredAt).toBe("2025-04");
    expect(ref?.excerpt).toBe("先提<b>X</b>？不对，是沿 X 轴复制 5 个、间距 2 米。");
    expect(ref?.excerptKind).toBe("located");
    expect(ref?.fetchedAt).toBe("2026-12-01T00:00:00Z");
    expect(ref?.mode).toBe("live");
  });

  it("互动数字不进入经验卡引用", () => {
    const ref = toZhihuAnswerRef(makeRaw(), { fetchedAt: "2026-12-01T00:00:00Z", mode: "live" });
    expect(ref).not.toHaveProperty("VoteUpCount");
    expect(ref).not.toHaveProperty("CommentInfoList");
  });

  it("缺失作者、时间、徽标时如实为空，不填充", () => {
    const ref = toZhihuAnswerRef(
      omit(makeRaw(), ["AuthorName", "AuthorBadgeText", "EditTime"]),
      { fetchedAt: "2026-12-01T00:00:00Z", mode: "live" }
    );
    expect(ref?.author).toBeNull();
    expect(ref?.answeredAt).toBeNull();
  });

  it("匿名“知乎用户”按来源字面保留", () => {
    const ref = toZhihuAnswerRef(makeRaw({ AuthorName: "知乎用户" }), {
      fetchedAt: "2026-12-01T00:00:00Z",
      mode: "live"
    });
    expect(ref?.author?.name).toBe("知乎用户");
  });

  it("缺少 ContentID 时从链接解析答案标识", () => {
    const ref = toZhihuAnswerRef(omit(makeRaw(), ["ContentID"]), {
      fetchedAt: "2026-12-01T00:00:00Z",
      mode: "snapshot"
    });
    expect(ref?.answerId).toBe("456");
    expect(ref?.mode).toBe("snapshot");
  });

  it("无可定位答案标识的条目被丢弃", () => {
    expect(
      toZhihuAnswerRef(
        { ...omit(makeRaw(), ["ContentID"]), Url: "https://www.zhihu.com/question/q-1" },
        { fetchedAt: "2026-12-01T00:00:00Z", mode: "live" }
      )
    ).toBeNull();
    expect(
      toZhihuAnswerRef(makeRaw({ ContentID: "", Url: "" }), {
        fetchedAt: "2026-12-01T00:00:00Z",
        mode: "live"
      })
    ).toBeNull();
  });

  it("非法链接归一为空串，不进入可核验来源", () => {
    const ref = toZhihuAnswerRef(makeRaw({ Url: "http://insecure.example/answer/1" }), {
      fetchedAt: "2026-12-01T00:00:00Z",
      mode: "live"
    });
    expect(ref?.url).toBe("");
  });

  it("链接解析辅助函数", () => {
    expect(parseQuestionId("https://www.zhihu.com/question/123/answer/456")).toBe("123");
    expect(parseAnswerId("https://www.zhihu.com/question/123/answer/456")).toBe("456");
    expect(parseQuestionId("https://example.com/x")).toBeNull();
  });
});
