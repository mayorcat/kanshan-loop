import { describe, expect, it } from "vitest";

import {
  answeredAtFromEpoch,
  normalizeAnsweredAt,
  normalizeExcerpt,
  normalizeHttpsUrl,
  toExperienceCard,
  type ZhihuAnswerRef
} from "../src/adapters/zhihu/mapping";

function makeRef(overrides: Partial<ZhihuAnswerRef> = {}): ZhihuAnswerRef {
  return {
    answerId: "ans-1",
    questionId: "q-1",
    url: "https://www.zhihu.com/question/q-1/answer/ans-1",
    author: { name: "某答主", url: null, badge: null },
    answeredAt: "2025-04",
    excerpt: "沿 X 轴复制 5 个、间距 2 米即可。",
    fetchedAt: "2026-12-01T00:00:00Z",
    mode: "live",
    ...overrides
  };
}

describe("经验卡五要素映射", () => {
  it("要素齐全时五段均可展示，来源模式与获取时间透传", () => {
    const card = toExperienceCard(makeRef(), { conditions: ["Blender 4.x", "Windows"] });
    expect(card.authorDisplay).toEqual({
      kind: "known",
      name: "某答主",
      url: null,
      badge: null
    });
    expect(card.answeredAt).toEqual({ kind: "known", value: "2025-04" });
    expect(card.conditions).toEqual({ kind: "stated", items: ["Blender 4.x", "Windows"] });
    expect(card.excerpt).toEqual({ kind: "verbatim", text: "沿 X 轴复制 5 个、间距 2 米即可。" });
    expect(card.canonicalUrl).toBe("https://www.zhihu.com/question/q-1/answer/ans-1");
    expect(card.verifiable).toBe(true);
    expect(card.overviewText).toBeNull();
    expect(card.mode).toBe("live");
    expect(card.fetchedAt).toBe("2026-12-01T00:00:00Z");
    expect(card.missingFields).toEqual([]);
  });

  it("缺作者：标注“作者信息不可用”，不猜测补全", () => {
    const card = toExperienceCard(makeRef({ author: null }));
    expect(card.authorDisplay).toEqual({ kind: "missing", label: "作者信息不可用" });
    expect(card.missingFields).toContain("author");
  });

  it("空白作者名同样视为无效署名，不做默认填充", () => {
    const card = toExperienceCard(makeRef({ author: { name: "   ", url: null } }));
    expect(card.authorDisplay).toEqual({ kind: "missing", label: "作者信息不可用" });
    expect(card.missingFields).toContain("author");
  });

  it("缺时间或时间非法：标注“时间未知”", () => {
    for (const answeredAt of [null, "not-a-date", "2025-13", "  ", "25-04"]) {
      const card = toExperienceCard(makeRef({ answeredAt }));
      expect(card.answeredAt).toEqual({ kind: "missing", label: "时间未知" });
      expect(card.missingFields).toContain("answeredAt");
    }
    expect(toExperienceCard(makeRef({ answeredAt: " 2025-04 " })).answeredAt).toEqual({
      kind: "known",
      value: "2025-04"
    });
  });

  it("缺条件：标注“条件未说明”；调用方提供条件时转为已说明并去空", () => {
    expect(toExperienceCard(makeRef()).conditions).toEqual({
      kind: "missing",
      label: "条件未说明"
    });
    expect(toExperienceCard(makeRef(), { conditions: [" ", ""] }).conditions).toEqual({
      kind: "missing",
      label: "条件未说明"
    });
    expect(
      toExperienceCard(makeRef(), { conditions: [" Blender 4.x ", ""] }).conditions
    ).toEqual({ kind: "stated", items: ["Blender 4.x"] });
  });

  it("缺链接：不可核验、canonicalUrl 为 null 且记入缺失字段", () => {
    for (const url of ["", "   ", "javascript:alert(1)", "http://insecure.example"]) {
      const card = toExperienceCard(makeRef({ url }));
      expect(card.canonicalUrl).toBeNull();
      expect(card.verifiable).toBe(false);
      expect(card.missingFields).toContain("url");
    }
  });

  it("缺摘录或纯空白摘录：降级为概述态并标注“概述”", () => {
    for (const excerpt of ["", "   "]) {
      const card = toExperienceCard(makeRef({ excerpt }));
      expect(card.excerpt).toEqual({ kind: "missing", label: "概述" });
      expect(card.missingFields).toContain("excerpt");
    }
  });

  it("来源只有概述：输出概述态并保留概述文本，不作为答主原文", () => {
    const card = toExperienceCard(
      makeRef({ excerpt: "这是搜索摘要，不是原文片段。", excerptKind: "summary" })
    );
    expect(card.excerpt).toEqual({ kind: "missing", label: "概述" });
    expect(card.overviewText).toBe("这是搜索摘要，不是原文片段。");
    expect(card.missingFields).toContain("excerpt");
  });

  it("多个缺失合并记录，顺序稳定", () => {
    const card = toExperienceCard(makeRef({ author: null, url: "", excerpt: "" }));
    expect(card.missingFields).toEqual(["author", "conditions", "url", "excerpt"]);
  });

  it("匿名“知乎用户”是有效署名，不视为缺失", () => {
    const card = toExperienceCard(makeRef({ author: { name: "知乎用户", url: null } }), {
      conditions: ["Blender 4.x"]
    });
    expect(card.authorDisplay).toEqual({
      kind: "known",
      name: "知乎用户",
      url: null,
      badge: null
    });
    expect(card.missingFields).toEqual([]);
  });

  it("站内公开标识透传，非法作者链接归一为 null", () => {
    const card = toExperienceCard(
      makeRef({ author: { name: "某答主", url: "  ", badge: " 优秀回答者 " } }),
      { conditions: ["Blender 4.x"] }
    );
    expect(card.authorDisplay).toEqual({
      kind: "known",
      name: "某答主",
      url: null,
      badge: "优秀回答者"
    });
  });

  it("快照来源如实透传，不伪装为实时", () => {
    const card = toExperienceCard(makeRef({ mode: "snapshot", fetchedAt: "2026-11-30T10:00:00Z" }));
    expect(card.mode).toBe("snapshot");
    expect(card.fetchedAt).toBe("2026-11-30T10:00:00Z");
  });
});

describe("摘录规范化与时间换算", () => {
  it("剥除大小写/带属性的高亮标记，其余字符逐字保留", () => {
    expect(normalizeExcerpt("先提<b>X</b>？不对，是<em>沿 X 轴</em>复制。")).toBe(
      "先提<b>X</b>？不对，是沿 X 轴复制。"
    );
    expect(normalizeExcerpt('A<em class="highlight">B</em>C')).toBe("ABC");
    expect(normalizeExcerpt("<EM>D</EM>")).toBe("D");
    expect(normalizeExcerpt("间距 <em >2</em > 米。")).toBe("间距 2 米。");
  });

  it("秒级时间戳换算为 ISO 年月（UTC），越界与非法返回 null", () => {
    expect(answeredAtFromEpoch(1745486539)).toBe("2025-04");
    expect(answeredAtFromEpoch(315532800)).toBe("1980-01");
    expect(answeredAtFromEpoch(0)).toBeNull();
    expect(answeredAtFromEpoch(-1)).toBeNull();
    expect(answeredAtFromEpoch(null)).toBeNull();
    expect(answeredAtFromEpoch(undefined)).toBeNull();
    expect(answeredAtFromEpoch(Number.NaN)).toBeNull();
    expect(answeredAtFromEpoch(1.5)).toBeNull();
    expect(answeredAtFromEpoch(1e12)).toBeNull();
    expect(answeredAtFromEpoch(8.64e12)).toBeNull();
    expect(answeredAtFromEpoch(1745486539000)).toBeNull();
  });

  it("YYYY-MM 校验：合法保留、非法为 null", () => {
    expect(normalizeAnsweredAt("2025-04")).toBe("2025-04");
    expect(normalizeAnsweredAt(" 2025-04 ")).toBe("2025-04");
    expect(normalizeAnsweredAt("2025-4")).toBeNull();
    expect(normalizeAnsweredAt("2025-13")).toBeNull();
    expect(normalizeAnsweredAt("not-a-date")).toBeNull();
    expect(normalizeAnsweredAt(null)).toBeNull();
  });

  it("URL 只接受 https 并归一化，剥除 utm 追踪参数", () => {
    expect(normalizeHttpsUrl(" https://www.zhihu.com/question/123/answer/456 ")).toBe(
      "https://www.zhihu.com/question/123/answer/456"
    );
    expect(
      normalizeHttpsUrl(
        "https://zhuanlan.zhihu.com/p/2020558982914348921?utm_medium=openapi_platform&utm_source=b38f6831b176&keep=1"
      )
    ).toBe("https://zhuanlan.zhihu.com/p/2020558982914348921?keep=1");
    expect(
      normalizeHttpsUrl("https://zhuanlan.zhihu.com/p/2020558982914348921?utm_medium=openapi_platform")
    ).toBe("https://zhuanlan.zhihu.com/p/2020558982914348921");
    expect(normalizeHttpsUrl("http://example.com")).toBeNull();
    expect(normalizeHttpsUrl("javascript:alert(1)")).toBeNull();
    expect(normalizeHttpsUrl("   ")).toBeNull();
  });

  it("映射后的摘录已规范化且不改写", () => {
    const card = toExperienceCard(makeRef({ excerpt: "先沿 <em>X 轴</em>复制 5 个、间距 2 米。" }));
    expect(card.excerpt).toEqual({ kind: "verbatim", text: "先沿 X 轴复制 5 个、间距 2 米。" });
  });
});
