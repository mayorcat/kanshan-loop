import { describe, expect, it } from "vitest";
import { countVerifiableSources, parseRoundtable } from "../src/data/schema";

const validManifest = {
  schema_version: "1.1", kind: "roundtable", id: "table.copy", title: "沿轴复制",
  topic: { primary: "Blender", children: ["复制"] },
  curator: { display: "@桌主", profile_ref: null, role: "整理经验", verified: false },
  period: { edition: "2026 冬", starts_at: "2026-11-01", review_at: null },
  draft: false,
  seats: [{
    seat_id: "seat-axis", scope: "轴向复制",
    author: { display: "@答主", profile_ref: null, badges: [], verified: false },
    applies_to: { software: "Blender", versions: "4.x", platform: "Windows" },
    curator_note: null, seat_revision: 1,
    cards: [{
      card_id: "card-axis", claim: "先复制再锁定轴向", conditions: ["Blender 4.x"],
      source: { answer_ref: "https://www.zhihu.com/question/123/answer/456", excerpt: "Shift+D+X", answered_at: "2025-04", fetched_at: "2026-12-01T00:00:00Z", mode: "snapshot" },
      note: "我的笔记：先备份", practice: []
    }]
  }],
  consensus: [], disagreements: [],
  capabilities: { tools: [], permissions: [], notes: "仅步骤" }, changelog: []
};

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
