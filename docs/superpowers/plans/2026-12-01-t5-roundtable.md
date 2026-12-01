# T5 Roundtable Data and Detail View Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** Implement a validated in-memory roundtable model with seat/consensus/disagreement rules, favorite/enable separation, and a nine-section detail view whose first screen reports disagreement count.

**Architecture:** Pure TypeScript. `src/data/schema.ts` validates untrusted manifests into typed data; `src/roundtable/` owns the in-memory store, practice aggregation, and detail view model. React windows, SQLite, and real MCP execution remain in T12; feedback/draft editing is T13.

**Tech Stack:** TypeScript strict, Vitest, pnpm; no new dependencies.

**Spec:** `openspec/changes/001-golden-path/design.md` (T5), `openspec/changes/001-golden-path/tasks.md` (T5), `openspec/specs/roundtable/spec.md`.

## Global Constraints

- No `any`, `console.log`, new dependencies, React/SQLite/Rust changes, or changes outside the T5 files.
- One curator, 1–8 seats; tools/permissions/capabilities inside a seat reject the whole package.
- Fewer than 3 verifiable sources produces a prompt, never a forced roundtable; each seat needs at least one source.
- Personal notes are labeled「我的笔记」and never count as verifiable sources.
- Single-seat support is not consensus; disagreements keep positions and conditions without a verdict.
- Favorite grants nothing; enable grants only a user-selected subset of curator-declared capabilities.
- AI drafts display「AI 起草，未经桌主确认」and cannot be favored/enabled before confirmation.
- No downloads, ratings, fabricated participation, or cross-user percentages; fewer than 5 practice records shows counts only.
- Follow existing style: double quotes, semicolons, 2-space indent, Chinese test names, explicit Vitest imports.
- Every commit stays below 400 diff lines and requires green tests; final verification is `pnpm gate`.

## Review Focus

- Seat-smuggled `tools`/`permissions`/`capabilities` fields must reject the entire manifest — Task 2 test.
- Two sources plus a personal note must remain two sources, producing a prompt rather than a roundtable — Tasks 2 and 3 tests.
- Single-seat「consensus」must be dropped with a warning, never rendered as consensus — Tasks 2 and 5 tests.
- Draft enable/favorite attempts must fail until curator confirmation — Task 3 test.
- Practice records with unknown versions and fewer than five entries must show raw counts without percentages — Task 4 test.

---

### Task 1: Manifest types and happy-path parser

**Files:**
- Create: `src/data/schema.ts`
- Test: `tests/roundtable.test.ts`

**Interfaces:**
- Produces: `Roundtable`, `Seat`, `ExperienceCard`, `PracticeRecord`, `SourceRef`, `SchemaIssue`, `ParseResult`, `parseRoundtable(input: unknown): ParseResult`, `countVerifiableSources(table: Roundtable): number`.

- [ ] **Step 1: Write the failing happy-path test**

```ts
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
```

- [ ] **Step 2: Run it and verify failure**

Run: `pnpm test -- roundtable`
Expected: FAIL because `src/data/schema.ts` does not exist.

- [ ] **Step 3: Implement the typed model and minimal parser**

Create these public types in `src/data/schema.ts` (fields stay snake_case to match the manifest):

```ts
export type SourceMode = "live" | "snapshot" | "user-url";
export interface SourceRef { answer_ref: string; excerpt: string; answered_at: string | null; fetched_at: string; mode: SourceMode; }
export interface PracticeRecord { result: "useful" | "partial" | "not_useful"; environment: string | null; cost: string | null; note: string | null; }
export interface ExperienceCard { card_id: string; claim: string; conditions: string[]; source: SourceRef; note: string | null; practice: PracticeRecord[]; }
export interface PersonRef { display: string; profile_ref: string | null; badges: string[]; verified: boolean; }
export interface Seat { seat_id: string; scope: string; author: PersonRef | null; applies_to: { software: string; versions: string | null; platform: string | null }; curator_note: string | null; seat_revision: number; cards: ExperienceCard[]; }
export interface ConsensusEntry { statement: string; supported_by: string[]; source_count: number; }
export interface Disagreement { question: string; status: "未定论"; positions: { seat_id: string; stance: string; condition: string }[]; }
export interface Capabilities { tools: string[]; permissions: string[]; notes: string; }
export interface ChangelogEntry { at: string; by: string; change: string; }
export interface Roundtable { schema_version: "1.1"; kind: "roundtable"; id: string; title: string; topic: { primary: string; children: string[] }; curator: PersonRef & { role: string }; period: { edition: string; starts_at: string; review_at: string | null }; draft: boolean; seats: Seat[]; consensus: ConsensusEntry[]; disagreements: Disagreement[]; capabilities: Capabilities; changelog: ChangelogEntry[]; }
export interface SchemaIssue { code: string; path: string; message: string; }
export type ParseResult = { ok: true; value: Roundtable; warnings: SchemaIssue[] } | { ok: false; issues: SchemaIssue[] };

export function countVerifiableSources(table: Roundtable): number {
  return table.seats.reduce((total, seat) => total + seat.cards.length, 0);
}
```

Implement `parseRoundtable` with `isRecord`, `requiredString`, `optionalString`, `stringArray`, `parseSource`, `parseCard`, and `parsePerson` helpers. It must reject a non-object, wrong `kind`/`schema_version`, missing curator, and malformed source HTTPS URL with `SchemaIssue { code, path, message }`. `draft` defaults to `false`; `note`, `curator_note`, `review_at`, `platform`, and `versions` are nullable. The happy path above must pass without warnings.

- [ ] **Step 4: Run the focused test**

Run: `pnpm test -- roundtable`
Expected: PASS, 1 test.

- [ ] **Step 5: Commit**

```bash
git add src/data/schema.ts tests/roundtable.test.ts
git commit -m "feat(roundtable): 清单类型与合法来源解析"
```

### Task 2: Strict validation, source limits, and warnings

**Files:**
- Modify: `src/data/schema.ts`
- Test: `tests/roundtable.test.ts`

**Interfaces:**
- Consumes: Task 1 parser and types.
- Produces: stable codes `SEAT_CAPABILITY_FORBIDDEN`, `DUPLICATE_SEAT`, `INVALID_CONSENSUS`, `INVALID_DISAGREEMENT`, `CONDITION_UNSPECIFIED`, `UNKNOWN_FIELD`.

- [ ] **Step 1: Add failing validation tests**

```ts
function manifestWithSeatExtras(extra: Record<string, unknown>) {
  return { ...validManifest, seats: [{ ...validManifest.seats[0], ...extra }] };
}

it("席位声明工具或权限时整包拒绝", () => {
  for (const key of ["tools", "permissions", "capabilities"]) {
    const result = parseRoundtable(manifestWithSeatExtras({ [key]: ["blender.write"] }));
    expect(result.ok).toBe(false);
    if (!result.ok) expect(result.issues[0]?.code).toBe("SEAT_CAPABILITY_FORBIDDEN");
  }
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
  }
});

it("分歧不接受裁决字段，两个来源加笔记仍只有两个来源", () => {
  const result = parseRoundtable({
    ...validManifest,
    disagreements: [{ question: "先复制还是先移动", status: "未定论", winner: "seat-axis", positions: [] }]
  });
  expect(result.ok).toBe(false);
  if (!result.ok) expect(result.issues[0]?.code).toBe("UNKNOWN_FIELD");
});
```

Add tests for duplicate `seat_id`, duplicate `scope`, zero/9 seats, a seat with no cards, and a disagreement position referencing an unknown seat.

- [ ] **Step 2: Verify the new tests fail**

Run: `pnpm test -- roundtable`
Expected: validation cases FAIL.

- [ ] **Step 3: Harden the parser**

Implement these exact behaviors:
- Allowed seat keys are `seat_id`, `scope`, `author`, `applies_to`, `curator_note`, `seat_revision`, `cards`; check `tools`, `permissions`, `capabilities` first and return `SEAT_CAPABILITY_FORBIDDEN`, then reject other unknown keys.
- Seat IDs/scopes are unique, seats count is 1–8, every seat has at least one card.
- Filter `consensus` entries with fewer than two distinct existing seat IDs into warnings; valid entries require positive integer `source_count >= supported_by.length`.
- Disagreements require at least two positions, existing seat IDs, nonempty stance/condition, and only `question`, `status`, `positions` keys. Unknown keys return `UNKNOWN_FIELD`.
- Versions `通用`, `全部`, or empty strings normalize to `null` with `CONDITION_UNSPECIFIED`; this does not reject the manifest.
- A disagreement never gains a winner/correct/right field.

- [ ] **Step 4: Run all parser tests**

Run: `pnpm test -- roundtable`
Expected: all tests PASS.

- [ ] **Step 5: Commit**

```bash
git add src/data/schema.ts tests/roundtable.test.ts
git commit -m "feat(roundtable): 席位越权与共识分歧严格校验"
```

### Task 3: In-memory store and favorite/enable boundary

**Files:**
- Create: `src/roundtable/store.ts`
- Test: `tests/roundtable.test.ts`

**Interfaces:**
- Consumes: `parseRoundtable`, `Roundtable`, `Seat`, `ParseResult`.
- Produces: `ContentKind`, `RoundtableState`, `EnableResult`, `createRoundtableStore()` with `upsert`, `get`, `list`, `updateSeat`, `confirm`, `favorite`, `unfavorite`, `isFavorite`, `enable`, `disable`, `grantedCapabilities`, `contentKind`, `state`.

- [ ] **Step 1: Add failing store tests**

```ts
import { createRoundtableStore } from "../src/roundtable/store";

it("收藏不授权，启用只授予已声明能力的子集", () => {
  const store = createRoundtableStore();
  const table = { ...validManifest, capabilities: { tools: ["scene.read", "scene.write"], permissions: ["network.search"], notes: "写操作需确认" } };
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
  const seat = { ...validManifest.seats[0], seat_revision: 2 };
  const result = store.updateSeat("table.copy", seat);
  expect(result.ok).toBe(true);
  expect(store.get("table.copy")?.seats[0]?.seat_revision).toBe(2);
  expect(store.get("table.copy")?.capabilities.notes).toBe("仅步骤");
});
```

- [ ] **Step 2: Verify store tests fail**

Run: `pnpm test -- roundtable`
Expected: FAIL because `store.ts` is missing.

- [ ] **Step 3: Implement the store**

Use these public types and semantics:

```ts
export type ContentKind = "prompt" | "draft" | "roundtable";
export interface RoundtableState { table: Roundtable; favorite: boolean; grantedCapabilities: readonly string[]; }
export type EnableResult = { ok: true; granted: readonly string[] } | { ok: false; code: "NOT_FOUND" | "DRAFT_UNCONFIRMED" | "UNKNOWN_CAPABILITY"; unknown: readonly string[] };
```

`upsert` stores a deep clone of the parsed table and returns `ParseResult`. `updateSeat` replaces the matching seat by ID, reparses the whole table, and leaves capabilities/other seats unchanged. `favorite` returns false for missing/draft tables and never changes grants. `enable` returns `UNKNOWN_CAPABILITY` with all undeclared IDs and leaves previous grants unchanged; otherwise it stores a sorted unique subset. `disable` clears grants. `contentKind` returns `prompt` below 3 cards, `draft` for unconfirmed tables with enough sources, and `roundtable` otherwise.

- [ ] **Step 4: Run store tests**

Run: `pnpm test -- roundtable`
Expected: all parser/store tests PASS.

- [ ] **Step 5: Commit**

```bash
git add src/roundtable/store.ts tests/roundtable.test.ts
git commit -m "feat(roundtable): 内存仓库与收藏启用权限边界"
```

