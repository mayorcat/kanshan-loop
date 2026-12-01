import { describe, expect, it } from "vitest";

import snapshotFile from "./fixtures/zhihu/blender-copy.json";
import type { ZhihuAnswerRef } from "../src/adapters/zhihu/mapping";
import { toZhihuAnswerRef, type RawZhihuItem } from "../src/adapters/zhihu/raw";
import { buildExperienceCard, type CardOptions, type ExperienceCardView } from "../src/experience";

function makeRef(overrides: Partial<ZhihuAnswerRef> = {}): ZhihuAnswerRef {
  return {
    answerId: "456",
    questionId: "123",
    url: "https://www.zhihu.com/question/123/answer/456",
    author: { name: "某答主", url: null, badge: null },
    answeredAt: "2025-04",
    excerpt: "沿 X 轴复制 5 个、间距 2 米即可。",
    fetchedAt: "2026-12-01T00:00:00Z",
    mode: "live",
    ...overrides
  };
}

const realRefs = snapshotFile.items
  .map((item) =>
    toZhihuAnswerRef(item as RawZhihuItem, {
      fetchedAt: snapshotFile.fetchedAt,
      mode: "live"
    })
  )
  .filter((ref): ref is ZhihuAnswerRef => ref !== null);

function realAt(index: number): ZhihuAnswerRef {
  const ref = realRefs[index];
  if (!ref) {
    throw new Error("真实快照样本缺失");
  }
  return ref;
}

interface Sample {
  readonly id: string;
  readonly ref: ZhihuAnswerRef;
  readonly options?: CardOptions;
  readonly check: (view: ExperienceCardView) => void;
}

const WITH_CONDITIONS: CardOptions = { conditions: ["Blender 4.x"] };

const SAMPLES: readonly Sample[] = [
  {
    id: "1 真实快照：五要素齐全且链接剥除追踪参数",
    ref: realAt(0),
    options: WITH_CONDITIONS,
    check: (view) => {
      expect(view.kind).toBe("experience");
      expect(view.missingFields).toEqual([]);
      expect(view.canonicalUrl).not.toContain("utm_");
      expect(view.author.kind).toBe("known");
    }
  },
  {
    id: "2 真实快照：发布时间与五段一致",
    ref: realAt(1),
    options: WITH_CONDITIONS,
    check: (view) => {
      expect(view.kind).toBe("experience");
      expect(view.time.value).not.toBeNull();
      expect(view.original.isOverview).toBe(false);
      expect(view.canOpenOriginal).toBe(true);
    }
  },
  {
    id: "3 真实快照：来源模式如实透传",
    ref: realAt(2),
    options: WITH_CONDITIONS,
    check: (view) => {
      expect(view.kind).toBe("experience");
      expect(view.mode).toBe("live");
      expect(view.missingFields).toEqual([]);
    }
  },
  {
    id: "4 缺作者：标注缺失，不猜测补全",
    ref: makeRef({ author: null }),
    options: WITH_CONDITIONS,
    check: (view) => {
      expect(view.kind).toBe("partial");
      expect(view.missingFields).toContain("author");
      expect(view.author.kind).toBe("missing");
    }
  },
  {
    id: "5 缺时间：标注时间未知，时效不得默认有效",
    ref: makeRef({ answeredAt: null }),
    options: WITH_CONDITIONS,
    check: (view) => {
      expect(view.kind).toBe("partial");
      expect(view.time.value).toBeNull();
      expect(view.time.label).toBe("时间未知");
      expect(view.time.staleness.kind).toBe("unknown");
    }
  },
  {
    id: "6 缺条件：标注条件未说明",
    ref: makeRef(),
    check: (view) => {
      expect(view.kind).toBe("partial");
      expect(view.conditions.kind).toBe("missing");
      expect(view.missingFields).toContain("conditions");
    }
  },
  {
    id: "7 缺链接：不可核验且降级为概述",
    ref: makeRef({ url: "" }),
    options: WITH_CONDITIONS,
    check: (view) => {
      expect(view.kind).toBe("overview");
      expect(view.verifiable).toBe(false);
      expect(view.canOpenOriginal).toBe(false);
    }
  },
  {
    id: "8 缺摘录：展示为概述态",
    ref: makeRef({ excerpt: "" }),
    options: WITH_CONDITIONS,
    check: (view) => {
      expect(view.kind).toBe("overview");
      expect(view.original.isOverview).toBe(true);
      expect(view.original.text).toBeNull();
    }
  },
  {
    id: "9 来源只有概述：概述文本进入概述区，不冒充原文",
    ref: makeRef({ excerptKind: "summary", excerpt: "这是搜索摘要。" }),
    options: WITH_CONDITIONS,
    check: (view) => {
      expect(view.kind).toBe("overview");
      expect(view.original.isOverview).toBe(true);
      expect(view.original.text).toBe("这是搜索摘要。");
    }
  },
  {
    id: "10 概述可回溯到定位摘录",
    ref: realAt(0),
    options: { ...WITH_CONDITIONS, overview: "系统理解：Shift+D 是轴向复制。" },
    check: (view) => {
      expect(view.kind).toBe("experience");
      expect(view.overview.text).toBe("系统理解：Shift+D 是轴向复制。");
      expect(view.overview.backtrace).not.toBeNull();
      expect(view.overview.backtrace).toBe(view.original.text);
    }
  },
  {
    id: "11 概述无法回溯：降级为相关但未确认支持",
    ref: makeRef({ excerptKind: "summary", excerpt: "只有摘要。" }),
    options: { ...WITH_CONDITIONS, overview: "系统理解：……" },
    check: (view) => {
      expect(view.kind).toBe("unconfirmed");
      expect(view.overview.text).toBe("系统理解：……");
      expect(view.overview.backtrace).toBeNull();
    }
  },
  {
    id: "12 跨两个大版本：时效提示含具体年月与版本号",
    ref: realAt(0),
    options: { ...WITH_CONDITIONS, staleness: { answeredMajor: 2, currentMajor: 4 } },
    check: (view) => {
      expect(view.kind).toBe("experience");
      expect(view.time.staleness.kind).toBe("hint");
      expect(view.time.staleness.text).toContain("v2");
      expect(view.time.staleness.text).toContain("v4");
      expect(view.time.staleness.text).toContain(view.time.value ?? "");
    }
  },
  {
    id: "13 用户标记仍然有效后关闭时效提示",
    ref: realAt(0),
    options: {
      ...WITH_CONDITIONS,
      staleness: { answeredMajor: 2, currentMajor: 4, stillValid: true }
    },
    check: (view) => {
      expect(view.time.staleness.kind).toBe("none");
      expect(view.time.staleness.text).toBe("");
    }
  },
  {
    id: "14 匿名作者与站内公开标识透传",
    ref: makeRef({ author: { name: "知乎用户", url: null, badge: "优秀回答者" } }),
    options: WITH_CONDITIONS,
    check: (view) => {
      expect(view.kind).toBe("experience");
      expect(view.author.kind).toBe("known");
      expect(view.author.kind === "known" && view.author.name).toBe("知乎用户");
      expect(view.author.kind === "known" && view.author.badge).toBe("优秀回答者");
    }
  },
  {
    id: "15 答主原文、系统概述与模型建议分区不混排",
    ref: realAt(0),
    options: { ...WITH_CONDITIONS, overview: "系统理解……", suggestion: "建议先只读预检。" },
    check: (view) => {
      expect(view.suggestion).toBe("建议先只读预检。");
      expect(view.original.text).not.toBe(view.suggestion);
      expect(view.overview.text).not.toBe(view.suggestion);
      expect(view.overview.text).not.toBe(view.original.text);
    }
  },
  {
    id: "16 不含未经核验的点赞或官方推荐字段",
    ref: realAt(0),
    options: WITH_CONDITIONS,
    check: (view) => {
      expect(view).not.toHaveProperty("voteCount");
      expect(view).not.toHaveProperty("recommendation");
      expect(view).not.toHaveProperty("officialRecommendation");
    }
  },
  {
    id: "17 规范化链接剥除全部 utm 参数",
    ref: makeRef({ url: "https://zhuanlan.zhihu.com/p/123?utm_medium=x&utm_source=y" }),
    options: WITH_CONDITIONS,
    check: (view) => {
      expect(view.canonicalUrl).toBe("https://zhuanlan.zhihu.com/p/123");
      expect(view.canonicalUrl).not.toContain("utm_");
    }
  },
  {
    id: "18 快照来源在展示模型中保持快照标注",
    ref: makeRef({ mode: "snapshot", fetchedAt: "2026-11-30T00:00:00Z" }),
    options: WITH_CONDITIONS,
    check: (view) => {
      expect(view.mode).toBe("snapshot");
      expect(view.kind).toBe("experience");
    }
  },
  {
    id: "19 全部要素缺失：概述态且缺失字段完整",
    ref: makeRef({ author: null, answeredAt: null, url: "", excerpt: "" }),
    check: (view) => {
      expect(view.kind).toBe("overview");
      expect(view.missingFields).toEqual(["author", "answeredAt", "conditions", "url", "excerpt"]);
    }
  },
  {
    id: "20 无定位摘录也无系统概述：概述态且内容为空",
    ref: makeRef({ excerpt: "", excerptKind: "summary" }),
    check: (view) => {
      expect(view.kind).toBe("overview");
      expect(view.original.text).toBeNull();
      expect(view.overview.text).toBeNull();
    }
  }
];

describe("经验卡五要素：20 条固定样本", () => {
  it("真实快照样本数量与字段可用", () => {
    expect(realRefs).toHaveLength(3);
  });

  for (const sample of SAMPLES) {
    it(sample.id, () => {
      const view = buildExperienceCard(sample.ref, sample.options ?? {});
      if (view.canonicalUrl) {
        expect(view.canonicalUrl).not.toContain("utm_");
      }
      // 原文/概述与模型建议不混排：仅在存在建议时比较（空值不参与）。
      if (view.suggestion !== null) {
        expect(view.original.text).not.toBe(view.suggestion);
        expect(view.overview.text).not.toBe(view.suggestion);
      }
      sample.check(view);
    });
  }
});
