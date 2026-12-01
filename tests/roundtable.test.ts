import { describe, expect, it } from "vitest";
import { countVerifiableSources, parseRoundtable, type Roundtable, type Seat } from "../src/data/schema";
import { createRoundtableStore } from "../src/roundtable/store";
import { summarizePractice } from "../src/roundtable/practice";
import { buildRoundtableDetail } from "../src/roundtable/detail";

const validManifest = {
  schema_version: "1.1", kind: "roundtable", id: "table.copy", title: "沿轴复制",
  topic: { primary: "Blender", children: ["复制"] },
  curator: { display: "@桌主", profile_ref: null, badges: [], role: "整理经验", verified: false },
  period: { edition: "2026 冬", starts_at: "2026-11-01", review_at: null },
  draft: false,
  seats: [{
    seat_id: "seat-axis", scope: "轴向复制",
    author: { display: "@答主", profile_ref: null, badges: [], verified: false },
    applies_to: { software: "Blender", versions: "4.x", platform: "Windows" },
    curator_note: null, seat_revision: 1,
    cards: [{
      card_id: "card-axis", claim: "先复制再锁定轴向", conditions: ["Blender 4.x"],
      source: { answer_ref: "https://www.zhihu.com/question/123/answer/456", excerpt: "Shift+D+X", answered_at: "2025-04", fetched_at: "2026-12-01T00:00:00Z", mode: "snapshot" as const },
      note: "我的笔记：先备份", practice: []
    }]
  }],
  consensus: [], disagreements: [],
  capabilities: { tools: [], permissions: [], notes: "仅步骤" }, changelog: []
} satisfies Roundtable;

describe("圆桌清单解析", () => {
  it("解析合法清单并保留来源与个人笔记边界", () => {
    const result = parseRoundtable(validManifest);
    expect(result.ok).toBe(true);
    if (!result.ok) return;
    expect(result.value.curator.display).toBe("@桌主");
    expect(result.value.seats[0]?.cards[0]?.note).toBe("我的笔记：先备份");
    expect(countVerifiableSources(result.value)).toBe(1);
  });
});

function manifestWithSeatExtras(extra: Record<string, unknown>) {
  return { ...validManifest, seats: [{ ...validManifest.seats[0], ...extra }] };
}

function secondSeat(overrides: Record<string, unknown> = {}) {
  return {
    ...validManifest.seats[0],
    seat_id: "seat-other",
    scope: "连续复制",
    ...overrides
  };
}

describe("圆桌严格校验", () => {
  it("席位声明工具或权限时整包拒绝", () => {
    for (const key of ["tools", "permissions", "capabilities"]) {
      const result = parseRoundtable(manifestWithSeatExtras({ [key]: ["blender.write"] }));
      expect(result.ok).toBe(false);
      if (!result.ok) expect(result.issues[0]?.code).toBe("SEAT_CAPABILITY_FORBIDDEN");
    }
  });

  it("席位 ID 与范围不得重复", () => {
    const duplicateId = parseRoundtable({
      ...validManifest,
      seats: [validManifest.seats[0], secondSeat({ seat_id: "seat-axis" })]
    });
    expect(duplicateId.ok).toBe(false);
    if (!duplicateId.ok) expect(duplicateId.issues[0]?.code).toBe("DUPLICATE_SEAT");

    const duplicateScope = parseRoundtable({
      ...validManifest,
      seats: [validManifest.seats[0], secondSeat({ scope: "轴向复制" })]
    });
    expect(duplicateScope.ok).toBe(false);
    if (!duplicateScope.ok) expect(duplicateScope.issues[0]?.code).toBe("DUPLICATE_SEAT");
  });

  it("席位数量必须在 1—8 之间且每席至少一条来源", () => {
    expect(parseRoundtable({ ...validManifest, seats: [] }).ok).toBe(false);
    expect(
      parseRoundtable({
        ...validManifest,
        seats: Array.from({ length: 9 }, (_, index) => ({
          ...validManifest.seats[0],
          seat_id: `seat-${index}`,
          scope: `范围 ${index}`
        }))
      }).ok
    ).toBe(false);
    expect(parseRoundtable(manifestWithSeatExtras({ cards: [] })).ok).toBe(false);
  });

  it("单席共识被丢弃并产生警告，通用版本条件降级", () => {
    const input = {
      ...validManifest,
      seats: [{ ...validManifest.seats[0], applies_to: { software: "Blender", versions: "通用", platform: null } }],
      consensus: [{ statement: "先备份", supported_by: ["seat-axis"], source_count: 1 }]
    };
    const result = parseRoundtable(input);
    expect(result.ok).toBe(true);
    if (result.ok) {
      expect(result.value.consensus).toEqual([]);
      expect(result.value.seats[0]?.applies_to.versions).toBeNull();
      expect(result.warnings.map((issue) => issue.code)).toContain("INVALID_CONSENSUS");
      expect(result.warnings.map((issue) => issue.code)).toContain("CONDITION_UNSPECIFIED");
    }
  });

  it("分歧不接受裁决字段", () => {
    const result = parseRoundtable({
      ...validManifest,
      disagreements: [{ question: "先复制还是先移动", status: "未定论", winner: "seat-axis", positions: [] }]
    });
    expect(result.ok).toBe(false);
    if (!result.ok) expect(result.issues[0]?.code).toBe("UNKNOWN_FIELD");
  });

  it("分歧至少需要两个立场且席位必须存在", () => {
    const missingSeat = parseRoundtable({
      ...validManifest,
      disagreements: [{
        question: "先复制还是先移动",
        status: "未定论",
        positions: [
          { seat_id: "seat-axis", stance: "先复制", condition: "4.0" },
          { seat_id: "ghost", stance: "先移动", condition: "4.2" }
        ]
      }]
    });
    expect(missingSeat.ok).toBe(false);
    if (!missingSeat.ok) expect(missingSeat.issues[0]?.code).toBe("INVALID_DISAGREEMENT");

    const singlePosition = parseRoundtable({
      ...validManifest,
      disagreements: [{
        question: "先复制还是先移动",
        status: "未定论",
        positions: [{ seat_id: "seat-axis", stance: "先复制", condition: "4.0" }]
      }]
    });
    expect(singlePosition.ok).toBe(false);
  });
});

describe("圆桌内存仓库", () => {
  it("收藏不授权，启用只授予已声明能力的子集", () => {
    const store = createRoundtableStore();
    const table = {
      ...withCards(threeSourceCards()),
      capabilities: { tools: ["scene.read", "scene.write"], permissions: ["network.search"], notes: "写操作需确认" }
    };
    expect(store.upsert(table).ok).toBe(true);
    expect(store.favorite("table.copy")).toBe(true);
    expect(store.grantedCapabilities("table.copy")).toEqual([]);
    expect(store.isFavorite("table.copy")).toBe(true);
    expect(store.enable("table.copy", ["scene.read"]).ok).toBe(true);
    expect(store.grantedCapabilities("table.copy")).toEqual(["scene.read"]);
    expect(store.enable("table.copy", ["scene.delete"]).ok).toBe(false);
    expect(store.grantedCapabilities("table.copy")).toEqual(["scene.read"]);
  });

  it("草稿确认前不能收藏或启用，确认后可收藏", () => {
    const store = createRoundtableStore();
    store.upsert({ ...validManifest, draft: true });
    expect(store.favorite("table.copy")).toBe(false);
    expect(store.enable("table.copy", []).ok).toBe(false);
    expect(store.confirm("table.copy")).toBe(true);
    expect(store.favorite("table.copy")).toBe(true);
  });

  it("少于三条可核验来源只是提示，个人笔记不补数", () => {
    const store = createRoundtableStore();
    store.upsert(validManifest);
    expect(store.contentKind("table.copy")).toBe("prompt");
  });

  it("席位可独立更新且不改写桌主能力", () => {
    const store = createRoundtableStore();
    store.upsert(validManifest);
    const seat: Seat = {
      seat_id: "seat-axis",
      scope: "轴向复制",
      author: validManifest.seats[0]!.author,
      applies_to: validManifest.seats[0]!.applies_to,
      curator_note: null,
      seat_revision: 2,
      cards: validManifest.seats[0]!.cards
    };
    const result = store.updateSeat("table.copy", seat);
    expect(result.ok).toBe(true);
    expect(store.get("table.copy")?.seats[0]?.seat_revision).toBe(2);
    expect(store.get("table.copy")?.capabilities.notes).toBe("仅步骤");
  });
});

function practiceCard(result: "useful" | "partial" | "not_useful", environment: string | null) {
  return {
    ...validManifest.seats[0]!.cards[0]!,
    practice: [{ result, environment, cost: null, note: null }]
  };
}

describe("结构化实践汇总", () => {
  it("少于五条只显示原始条数，不显示比例", () => {
    const summary = summarizePractice([practiceCard("useful", "4.2"), practiceCard("not_useful", "4.3")]);
    expect(summary.total).toBe(2);
    expect(summary.showPercentage).toBe(false);
    expect(summary).not.toHaveProperty("percentage");
  });

  it("按版本分组并指出失败集中的版本", () => {
    const cards = [
      ...Array.from({ length: 6 }, () => practiceCard("useful", "4.2")),
      ...Array.from({ length: 3 }, () => practiceCard("not_useful", "4.3"))
    ];
    const summary = summarizePractice(cards);
    expect(summary.total).toBe(9);
    expect(summary.showPercentage).toBe(true);
    expect(summary.failureFocus).toBe("4.3");
    expect(summary.byEnvironment.find((item) => item.environment === "4.2")?.useful).toBe(6);
  });

  it("未填写环境只标注未注明版本，不代替用户补全", () => {
    const summary = summarizePractice([practiceCard("partial", null)]);
    expect(summary.byEnvironment[0]?.environment).toBe("未注明版本");
    expect(summary.byEnvironment[0]?.partial).toBe(1);
    expect(summary.showPercentage).toBe(false);
  });
});

describe("圆桌详情页视图模型", () => {
  it("九区块顺序固定，首屏出现席位与分歧数", () => {
    const table = {
      ...validManifest,
      disagreements: [{
        question: "先复制还是先移动",
        status: "未定论" as const,
        positions: [
          { seat_id: "seat-axis", stance: "先复制", condition: "Blender 4.0" },
          { seat_id: "seat-axis", stance: "先移动", condition: "Blender 4.2" }
        ]
      }]
    };
    const detail = buildRoundtableDetail(table, { favorite: true, grantedCapabilities: [] });
    expect(detail.firstScreen.summary).toBe("1 位答主，1 张桌子，1 处仍有分歧");
    expect(detail.sections.map((section) => section.kind)).toEqual([
      "header", "metrics", "curator", "scopes", "consensus", "disagreements", "seats", "capabilities", "changelog"
    ]);
    expect(detail).not.toHaveProperty("downloadCount");
    expect(detail).not.toHaveProperty("rating");
  });

  it("无分歧显示暂无分歧，快照显示获取日期，笔记单独标注", () => {
    const detail = buildRoundtableDetail(validManifest, {});
    expect(detail.firstScreen.disagreementCount).toBe(0);
    expect(detail.sections[5]).toMatchObject({ kind: "disagreements", emptyText: "这桌暂无分歧" });
    expect(detail.sections[6]).toMatchObject({
      kind: "seats",
      items: [{
        cards: [{ noteLabel: "我的笔记", source: { mode: "snapshot", fetched_at: "2026-12-01T00:00:00Z" } }]
      }]
    });
  });

  it("草稿与单席共识的展示不越过确认边界", () => {
    const detail = buildRoundtableDetail({ ...validManifest, draft: true }, {});
    expect(detail.firstScreen.draftLabel).toBe("AI 起草，未经桌主确认");
    expect(detail.firstScreen.summary).toContain("0 处仍有分歧");
    const consensusSection = detail.sections[4];
    expect(consensusSection).toMatchObject({ kind: "consensus", items: [] });
  });
});

function withCards(cards: unknown) {
  return {
    ...validManifest,
    seats: [{ ...validManifest.seats[0]!, cards }]
  };
}

function extraCard(cardId: string, answerRef: string) {
  return {
    ...validManifest.seats[0]!.cards[0]!,
    card_id: cardId,
    source: { ...validManifest.seats[0]!.cards[0]!.source, answer_ref: answerRef }
  };
}

function threeSourceCards() {
  return [
    validManifest.seats[0]!.cards[0]!,
    extraCard("card-b", "https://www.zhihu.com/question/123/answer/457"),
    extraCard("card-c", "https://www.zhihu.com/question/123/answer/458")
  ];
}

describe("最终权限与来源边界回归", () => {
  it("修改 enable 成功结果不会反向篡改仓库授权", () => {
    const store = createRoundtableStore();
    store.upsert({
      ...withCards(threeSourceCards()),
      capabilities: { tools: ["scene.read"], permissions: [], notes: "只读" }
    });
    const result = store.enable("table.copy", ["scene.read"]);
    expect(result.ok).toBe(true);
    if (result.ok) {
      (result.granted as string[]).push("scene.delete");
    }
    expect(store.grantedCapabilities("table.copy")).toEqual(["scene.read"]);
  });

  it("覆盖为草稿会清除收藏与授权，草稿不能直接覆盖成已确认", () => {
    const store = createRoundtableStore();
    const capable = {
      ...withCards(threeSourceCards()),
      capabilities: { tools: ["scene.read"], permissions: [], notes: "只读" }
    };
    store.upsert(capable);
    store.favorite("table.copy");
    store.enable("table.copy", ["scene.read"]);
    store.upsert({ ...capable, draft: true });
    expect(store.isFavorite("table.copy")).toBe(false);
    expect(store.grantedCapabilities("table.copy")).toEqual([]);

    const second = createRoundtableStore();
    second.upsert({ ...validManifest, draft: true });
    second.upsert({ ...validManifest, draft: false });
    expect(second.favorite("table.copy")).toBe(false);
    expect(second.enable("table.copy", []).ok).toBe(false);
  });

  it("提示不能启用，降为提示时清空旧授权", () => {
    const store = createRoundtableStore();
    expect(store.upsert(validManifest).ok).toBe(true);
    expect(store.contentKind("table.copy")).toBe("prompt");
    expect(store.enable("table.copy", []).ok).toBe(false);

    const threeCards = [
      validManifest.seats[0]!.cards[0]!,
      extraCard("card-b", "https://www.zhihu.com/question/123/answer/457"),
      extraCard("card-c", "https://www.zhihu.com/question/123/answer/458")
    ];
    const second = createRoundtableStore();
    second.upsert({
      ...withCards(threeCards),
      capabilities: { tools: ["scene.read"], permissions: [], notes: "只读" }
    });
    expect(second.contentKind("table.copy")).toBe("roundtable");
    expect(second.enable("table.copy", ["scene.read"]).ok).toBe(true);
    const reduced: Seat = { ...validManifest.seats[0]!, seat_revision: 2 };
    second.updateSeat("table.copy", reduced);
    expect(second.contentKind("table.copy")).toBe("prompt");
    expect(second.grantedCapabilities("table.copy")).toEqual([]);
  });

  it("席位嵌套对象中的能力字段同样整包拒绝", () => {
    const inAuthor = parseRoundtable({
      ...validManifest,
      seats: [{
        ...validManifest.seats[0]!,
        author: { ...validManifest.seats[0]!.author!, permissions: ["blender.write"] }
      }]
    });
    expect(inAuthor.ok).toBe(false);
    if (!inAuthor.ok) expect(inAuthor.issues[0]?.code).toBe("SEAT_CAPABILITY_FORBIDDEN");

    const inCard = parseRoundtable(
      withCards([{ ...validManifest.seats[0]!.cards[0]!, tools: ["blender.write"] }])
    );
    expect(inCard.ok).toBe(false);
    if (!inCard.ok) expect(inCard.issues[0]?.code).toBe("SEAT_CAPABILITY_FORBIDDEN");

    const inSource = parseRoundtable(
      withCards([{
        ...validManifest.seats[0]!.cards[0]!,
        source: { ...validManifest.seats[0]!.cards[0]!.source, capabilities: {} }
      }])
    );
    expect(inSource.ok).toBe(false);
    if (!inSource.ok) expect(inSource.issues[0]?.code).toBe("SEAT_CAPABILITY_FORBIDDEN");
  });

  it("同一回答的多张卡不重复计来源，个人笔记也不补数", () => {
    const same = validManifest.seats[0]!.cards[0]!;
    const duplicates = [same, extraCard("card-b", same.source.answer_ref), extraCard("card-c", same.source.answer_ref)];
    const parsed = parseRoundtable(withCards(duplicates));
    expect(parsed.ok).toBe(true);
    if (parsed.ok) expect(countVerifiableSources(parsed.value)).toBe(1);

    const store = createRoundtableStore();
    store.upsert(withCards(duplicates));
    expect(store.contentKind("table.copy")).toBe("prompt");

    const twoDifferent = [
      same,
      extraCard("card-b", "https://www.zhihu.com/question/123/answer/457")
    ];
    const twoParsed = parseRoundtable(withCards(twoDifferent));
    expect(twoParsed.ok).toBe(true);
    if (twoParsed.ok) expect(countVerifiableSources(twoParsed.value)).toBe(2);

    const third = createRoundtableStore();
    third.upsert(withCards([...twoDifferent, extraCard("card-c", "https://www.zhihu.com/question/123/answer/458")]));
    expect(third.contentKind("table.copy")).toBe("roundtable");
  });

  it("缺作者显示作者信息不可用，单席共识不进入详情共识区", () => {
    const table: Roundtable = {
      ...validManifest,
      seats: [{ ...validManifest.seats[0]!, author: null }]
    };
    const detail = buildRoundtableDetail(table, {});
    expect(detail.sections[6]).toMatchObject({
      kind: "seats",
      items: [{ authorDisplay: "作者信息不可用" }]
    });

    const parsed = parseRoundtable({
      ...validManifest,
      consensus: [{ statement: "先备份", supported_by: ["seat-axis"], source_count: 1 }]
    });
    expect(parsed.ok).toBe(true);
    if (parsed.ok) {
      const withConsensus = buildRoundtableDetail(parsed.value, {});
      expect(withConsensus.sections[4]).toMatchObject({ kind: "consensus", items: [] });
      expect(parsed.warnings.map((issue) => issue.code)).toContain("INVALID_CONSENSUS");
    }
  });
});
