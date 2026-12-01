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
    };

const SUGGESTIONS = ["补充一个具体的回答或文章链接", "换一个更具体的关键词再搜索"] as const;

function normalizeRef(ref: ZhihuAnswerRef): ZhihuAnswerRef | null {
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
): Roundtable {
  const groups = new Map<string, ZhihuAnswerRef[]>();
  for (const [index, ref] of sources.entries()) {
    const authorName = ref.author?.name.trim() ?? "";
    const key = authorName.length > 0 ? `author:${authorName}` : `unknown:${index}`;
    const group = groups.get(key) ?? [];
    group.push(ref);
    groups.set(key, group);
  }

  const seats = [...groups.values()].map((cards, seatIndex) => {
    const first = cards[0]!;
    const authorName = first.author?.name.trim() ?? "";
    return {
      seat_id: `seat-${seatIndex + 1}`,
      scope: authorName.length > 0 ? `${authorName} 的做法` : `未署名来源 ${seatIndex + 1}`,
      author: first.author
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

  return {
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
}

export async function buildTable(
  input: BuildTableInput,
  deps: BuildTableDeps
): Promise<BuildTableResult> {
  const query = input.query.trim();
  if (query.length === 0) {
    throw new Error("检索词不能为空");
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
  const parsed = parseRoundtable(draft);
  if (!parsed.ok) {
    throw new Error(`建桌清单校验失败: ${parsed.issues[0]?.code ?? "UNKNOWN"}`);
  }

  let table = parsed.value;
  const warnings = [...parsed.warnings];
  if (deps.store) {
    const stored = deps.store.upsert(parsed.value);
    if (!stored.ok) {
      throw new Error(`建桌清单写入失败: ${stored.issues[0]?.code ?? "UNKNOWN"}`);
    }
    table = stored.value;
    warnings.push(...stored.warnings);
  }
  return { kind: "draft", table, warnings };
}
