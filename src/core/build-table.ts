/**
 * Z6 建桌流水线：指定/搜索/快照来源 → 提示或草稿圆桌。
 * 0 条明说无可验证做法；1—2 条只存提示；≥3 条按作者分席并保留草稿边界。
 */

import type { ZhihuSource } from "../adapters/zhihu";
import { normalizeHttpsUrl, type ZhihuAnswerRef } from "../adapters/zhihu/mapping";
import { parseRoundtable, type Roundtable, type SchemaIssue } from "../data/schema";
import type { RoundtableStore } from "../roundtable";

export interface BuildTableInput {
  readonly query: string;
  readonly curator: Roundtable["curator"];
}

export interface BuildTableDeps {
  readonly source: ZhihuSource;
  readonly store?: RoundtableStore;
  readonly clock?: { readonly now: () => string };
}

export type BuildTableResult =
  | {
      readonly kind: "empty";
      readonly message: "没有可验证的做法";
      readonly suggestions: readonly string[];
    }
  | {
      readonly kind: "prompt";
      readonly message: "先存为提示";
      readonly sources: readonly ZhihuAnswerRef[];
      readonly suggestions: readonly string[];
    }
  | {
      readonly kind: "draft";
      readonly table: Roundtable;
      readonly warnings: readonly SchemaIssue[];
      readonly omittedSources: readonly ZhihuAnswerRef[];
    }
  | {
      readonly kind: "conflict";
      readonly existingTableId: string;
      readonly message: "该问题已有草稿或圆桌，请先编辑或确认后再建桌";
    };

const SUGGESTIONS = ["补充一个具体的回答或文章链接", "换一个更具体的关键词再搜索"] as const;

function normalizeRef(ref: ZhihuAnswerRef): ZhihuAnswerRef | null {
  // 只有摘要的来源不算可定位原文，不参与建桌。
  if (ref.excerptKind === "summary") return null;
  const url = normalizeHttpsUrl(ref.url);
  if (!url || ref.excerpt.trim().length === 0) return null;
  return { ...ref, url };
}

function dedupeSources(refs: readonly ZhihuAnswerRef[]): ZhihuAnswerRef[] {
  const byUrl = new Map<string, ZhihuAnswerRef>();
  for (const ref of refs) {
    const normalized = normalizeRef(ref);
    if (!normalized) continue;
    if (!byUrl.has(normalized.url)) {
      byUrl.set(normalized.url, normalized);
    }
  }
  return [...byUrl.values()];
}

function buildDraftTable(
  query: string,
  curator: Roundtable["curator"],
  sources: readonly ZhihuAnswerRef[],
  now: string
): {
  table: Roundtable;
  omittedSources: readonly ZhihuAnswerRef[];
  warnings: readonly SchemaIssue[];
} {
  const groups = new Map<string, ZhihuAnswerRef[]>();
  for (const [index, ref] of sources.entries()) {
    const authorName = ref.author?.name.trim() ?? "";
    const key = authorName.length > 0 ? `author:${authorName}` : `unknown:${index}`;
    const group = groups.get(key) ?? [];
    group.push(ref);
    groups.set(key, group);
  }

  const groupedSources = [...groups.values()];
  const selectedGroups = groupedSources.slice(0, 8);
  const omittedSources = groupedSources.slice(8).flat();

  const seats = selectedGroups.map((cards, seatIndex) => {
    const first = cards[0]!;
    const authorName = first.author?.name.trim() ?? "";
    return {
      seat_id: `seat-${seatIndex + 1}`,
      scope: authorName.length > 0 ? `${authorName} 的做法` : `未署名来源 ${seatIndex + 1}`,
      author: first.author && authorName.length > 0
        ? {
            display: authorName,
            profile_ref: first.author.url,
            badges: first.author.badge ? [first.author.badge] : [],
            verified: false
          }
        : null,
      applies_to: { software: "未知", versions: null, platform: null },
      curator_note: "AI 起草，席位范围与适用条件待确认",
      seat_revision: 1,
      cards: cards.map((ref, cardIndex) => ({
        card_id: `card-${seatIndex + 1}-${cardIndex + 1}`,
        claim: ref.excerpt,
        conditions: [],
        source: {
          answer_ref: ref.url,
          excerpt: ref.excerpt,
          answered_at: ref.answeredAt,
          fetched_at: ref.fetchedAt,
          mode: ref.mode
        },
        note: null,
        practice: []
      }))
    };
  });

  const table: Roundtable = {
    schema_version: "1.1",
    kind: "roundtable",
    id: `draft:${query}`,
    title: query,
    topic: { primary: query, children: [] },
    curator: structuredClone(curator),
    period: { edition: "草稿", starts_at: now.slice(0, 10), review_at: null },
    draft: true,
    seats,
    consensus: [],
    disagreements: [],
    capabilities: { tools: [], permissions: [], notes: "仅步骤；未声明工具或权限" },
    changelog: []
  };
  return {
    table,
    omittedSources,
    warnings: omittedSources.length > 0
      ? [{
          code: "SEAT_LIMIT_TRIMMED",
          path: "$.seats",
          message: `超过 8 席，仅保留前 8 席，${omittedSources.length} 条来源未进入草稿`
        }]
      : []
  };
}

export async function buildTable(
  input: BuildTableInput,
  deps: BuildTableDeps
): Promise<BuildTableResult> {
  const query = input.query.trim();
  if (query.length === 0) {
    throw new Error("检索词不能为空");
  }
  const tableId = `draft:${query}`;
  if (deps.store?.get(tableId)) {
    return {
      kind: "conflict",
      existingTableId: tableId,
      message: "该问题已有草稿或圆桌，请先编辑或确认后再建桌"
    };
  }

  const refs = dedupeSources(await deps.source.searchAnswers({ query, limit: 10 }));
  if (refs.length === 0) {
    return { kind: "empty", message: "没有可验证的做法", suggestions: SUGGESTIONS };
  }
  if (refs.length < 3) {
    return { kind: "prompt", message: "先存为提示", sources: refs, suggestions: SUGGESTIONS };
  }

  const now = (deps.clock ?? { now: () => new Date().toISOString() }).now();
  const draft = buildDraftTable(query, input.curator, refs, now);
  const parsed = parseRoundtable(draft.table);
  if (!parsed.ok) {
    const issue = parsed.issues[0];
    throw new Error(`建桌清单校验失败: ${issue ? `${issue.code} ${issue.path}` : "UNKNOWN"}`);
  }

  let table = parsed.value;
  const warnings = [...parsed.warnings, ...draft.warnings];
  if (deps.store) {
    const stored = deps.store.upsert(parsed.value);
    if (!stored.ok) {
      const issue = stored.issues[0];
      throw new Error(`建桌清单写入失败: ${issue ? `${issue.code} ${issue.path}` : "UNKNOWN"}`);
    }
    table = stored.value;
    warnings.push(...stored.warnings);
  }
  return { kind: "draft", table, warnings, omittedSources: draft.omittedSources };
}
