import { describe, expect, it } from "vitest";

import { createMemoryCache } from "../src/adapters/zhihu/cache";
import { createZhihuSource, ZhihuSourceError, type ZhihuSearchRunner } from "../src/adapters/zhihu";
import { answeredAtFromEpoch, type ZhihuAnswerRef } from "../src/adapters/zhihu/mapping";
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

  it("链接剥除 utm 追踪参数", () => {
    const ref = toZhihuAnswerRef(
      makeRaw({
        Url: "https://zhuanlan.zhihu.com/p/2020558982914348921?utm_medium=openapi_platform&utm_source=b38f6831b176"
      }),
      { fetchedAt: "2026-12-01T00:00:00Z", mode: "live" }
    );
    expect(ref?.url).toBe("https://zhuanlan.zhihu.com/p/2020558982914348921");
  });

  it("回答时间优先发布时间 CreateTime，缺失回退 EditTime", () => {
    const withCreate = toZhihuAnswerRef(makeRaw({ CreateTime: 1774518966, EditTime: 1745486539 }), {
      fetchedAt: "2026-12-01T00:00:00Z",
      mode: "live"
    });
    expect(withCreate?.answeredAt).toBe(answeredAtFromEpoch(1774518966));
    const editOnly = toZhihuAnswerRef(makeRaw(), {
      fetchedAt: "2026-12-01T00:00:00Z",
      mode: "live"
    });
    expect(editOnly?.answeredAt).toBe("2025-04");
  });

  it("链接解析辅助函数", () => {
    expect(parseQuestionId("https://www.zhihu.com/question/123/answer/456")).toBe("123");
    expect(parseAnswerId("https://www.zhihu.com/question/123/answer/456")).toBe("456");
    expect(parseQuestionId("https://example.com/x")).toBeNull();
  });
});

function makeRef(overrides: Partial<ZhihuAnswerRef> = {}): ZhihuAnswerRef {
  return {
    answerId: "456",
    questionId: "123",
    url: "https://www.zhihu.com/question/123/answer/456",
    author: { name: "某答主", url: null, badge: null },
    answeredAt: "2025-04",
    excerpt: "快照片段。",
    fetchedAt: "2026-11-30T00:00:00Z",
    mode: "live",
    ...overrides
  };
}

function makeClock(startIso: string) {
  let current = Date.parse(startIso);
  return {
    clock: { now: () => new Date(current).toISOString() },
    advance: (ms: number) => {
      current += ms;
    }
  };
}

function makeRunner(items: readonly RawZhihuItem[] = [makeRaw()]) {
  const calls: Array<{ query: string; limit: number }> = [];
  const runner: ZhihuSearchRunner = {
    searchZhihu: async (input) => {
      calls.push(input);
      return items;
    }
  };
  return { runner, calls };
}

describe("三模式适配器", () => {
  it("live 模式映射原始条目并记录获取时间", async () => {
    const { clock } = makeClock("2026-12-01T08:00:00Z");
    const { runner, calls } = makeRunner();
    const source = createZhihuSource({ mode: "live", runner, clock });
    const refs = await source.searchAnswers({ query: " Blender 沿轴复制 ", limit: 5 });
    expect(refs).toHaveLength(1);
    expect(refs[0]?.mode).toBe("live");
    expect(refs[0]?.fetchedAt).toBe("2026-12-01T08:00:00.000Z");
    expect(refs[0]?.answerId).toBe("456");
    expect(calls).toEqual([{ query: "Blender 沿轴复制", limit: 5 }]);
  });

  it("当日同 query+limit 命中缓存不重复请求；换 limit 或换日会重新请求", async () => {
    const { clock, advance } = makeClock("2026-12-01T08:00:00Z");
    const { runner, calls } = makeRunner();
    const cache = createMemoryCache();
    const source = createZhihuSource({ mode: "live", runner, cache, clock });
    await source.searchAnswers({ query: "Blender", limit: 5 });
    await source.searchAnswers({ query: "Blender", limit: 5 });
    expect(calls).toHaveLength(1);
    await source.searchAnswers({ query: "Blender", limit: 10 });
    expect(calls).toHaveLength(2);
    advance(24 * 60 * 60 * 1000);
    await source.searchAnswers({ query: "Blender", limit: 5 });
    expect(calls).toHaveLength(3);
  });

  it("限流与未授权降级快照，不重试、不静默", async () => {
    for (const code of ["RATE_LIMITED", "AUTH_REQUIRED"] as const) {
      const { clock } = makeClock("2026-12-01T08:00:00Z");
      const runner: ZhihuSearchRunner = {
        searchZhihu: async () => {
          throw new ZhihuSourceError(code, "实时检索不可用");
        }
      };
      const source = createZhihuSource({
        mode: "live",
        runner,
        snapshot: [makeRef()],
        clock
      });
      const refs = await source.searchAnswers({ query: "Blender", limit: 5 });
      expect(refs[0]?.mode).toBe("snapshot");
      expect(refs[0]?.fetchedAt).toBe("2026-11-30T00:00:00Z");
    }
  });

  it("没有快照时限流错误原样抛出", async () => {
    const runner: ZhihuSearchRunner = {
      searchZhihu: async () => {
        throw new ZhihuSourceError("RATE_LIMITED", "请求过于频繁");
      }
    };
    const source = createZhihuSource({ mode: "live", runner });
    await expect(source.searchAnswers({ query: "Blender", limit: 5 })).rejects.toMatchObject({
      code: "RATE_LIMITED"
    });
  });

  it("上游错误归一为稳定错误码且不泄露细节", async () => {
    const runner: ZhihuSearchRunner = {
      searchZhihu: async () => {
        throw new Error("secret-xyz boom");
      }
    };
    const source = createZhihuSource({ mode: "live", runner });
    try {
      await source.searchAnswers({ query: "Blender", limit: 5 });
      expect.unreachable("应当抛出错误");
    } catch (error) {
      expect(error).toBeInstanceOf(ZhihuSourceError);
      expect((error as ZhihuSourceError).code).toBe("UPSTREAM");
      expect((error as Error).message).not.toContain("secret-xyz");
    }
  });

  it("snapshot 模式只读快照并如实标注来源", async () => {
    const source = createZhihuSource({ mode: "snapshot", snapshot: [makeRef()] });
    const refs = await source.searchAnswers({ query: "Blender", limit: 5 });
    expect(refs[0]?.mode).toBe("snapshot");
  });

  it("user-url 模式只接受知乎链接并经 resolver 解析", async () => {
    const resolveUserUrl = async () => makeRef();
    const source = createZhihuSource({ mode: "user-url", resolveUserUrl });
    const refs = await source.searchAnswers({
      query: "https://www.zhihu.com/question/123/answer/456",
      limit: 1
    });
    expect(refs[0]?.mode).toBe("user-url");
    await expect(source.searchAnswers({ query: "https://example.com/x", limit: 1 })).rejects.toMatchObject({
      code: "INVALID_USER_URL"
    });
  });

  it("resolver 解析失败报 INVALID_USER_URL", async () => {
    const source = createZhihuSource({ mode: "user-url", resolveUserUrl: async () => null });
    await expect(
      source.searchAnswers({ query: "https://www.zhihu.com/question/123/answer/456", limit: 1 })
    ).rejects.toMatchObject({ code: "INVALID_USER_URL" });
  });

  it("空检索词与未启用实时检索给出稳定错误", async () => {
    const liveNoRunner = createZhihuSource({ mode: "live" });
    await expect(liveNoRunner.searchAnswers({ query: "   ", limit: 5 })).rejects.toMatchObject({
      code: "UPSTREAM"
    });
    await expect(liveNoRunner.searchAnswers({ query: "Blender", limit: 5 })).rejects.toMatchObject({
      code: "UPSTREAM"
    });
  });
});
