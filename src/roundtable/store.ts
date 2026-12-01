/** 圆桌内存仓库：清单读写、席位更新、收藏与启用的权限边界。 */

import {
  countVerifiableSources,
  parseRoundtable,
  type ParseResult,
  type Roundtable,
  type SchemaIssue,
  type Seat
} from "../data/schema";

export type ContentKind = "prompt" | "draft" | "roundtable";

export interface RoundtableState {
  table: Roundtable;
  favorite: boolean;
  grantedCapabilities: readonly string[];
}

export type EnableResult =
  | { ok: true; granted: readonly string[] }
  | {
      ok: false;
      code: "NOT_FOUND" | "DRAFT_UNCONFIRMED" | "UNKNOWN_CAPABILITY" | "NOT_ROUNDTABLE";
      unknown: readonly string[];
    };

export interface RoundtableStore {
  upsert(input: unknown): ParseResult;
  get(tableId: string): Roundtable | null;
  list(): readonly Roundtable[];
  updateSeat(tableId: string, seat: Seat): ParseResult;
  confirm(tableId: string): boolean;
  favorite(tableId: string): boolean;
  unfavorite(tableId: string): boolean;
  isFavorite(tableId: string): boolean;
  enable(tableId: string, requested: readonly string[]): EnableResult;
  disable(tableId: string): boolean;
  grantedCapabilities(tableId: string): readonly string[];
  contentKind(tableId: string): ContentKind | null;
  state(tableId: string): RoundtableState | null;
}

function declaredCapabilities(table: Roundtable): Set<string> {
  return new Set([...table.capabilities.tools, ...table.capabilities.permissions]);
}

export function createRoundtableStore(): RoundtableStore {
  const tables = new Map<string, Roundtable>();
  const favorites = new Set<string>();
  const grants = new Map<string, readonly string[]>();

  function upsert(input: unknown): ParseResult {
    const result = parseRoundtable(input);
    if (!result.ok) return result;
    const table = structuredClone(result.value);
    const previous = tables.get(table.id);
    // 确认状态由仓库掌管：覆盖写入不能把草稿直接变成正式圆桌。
    table.draft = previous ? previous.draft || result.value.draft : result.value.draft;
    tables.set(table.id, table);
    if (table.draft) {
      favorites.delete(table.id);
      grants.set(table.id, []);
    } else if (countVerifiableSources(table) < 3) {
      grants.set(table.id, []);
    } else {
      const declared = declaredCapabilities(table);
      grants.set(
        table.id,
        (grants.get(table.id) ?? []).filter((capability) => declared.has(capability))
      );
    }
    return { ok: true, value: structuredClone(table), warnings: result.warnings };
  }

  function notFound(path: string): ParseResult {
    const issue: SchemaIssue = { code: "NOT_FOUND", path, message: "目标圆桌或席位不存在" };
    return { ok: false, issues: [issue] };
  }

  return {
    upsert,

    get(tableId: string): Roundtable | null {
      const table = tables.get(tableId);
      return table ? structuredClone(table) : null;
    },

    list(): readonly Roundtable[] {
      return [...tables.values()].map((table) => structuredClone(table));
    },

    updateSeat(tableId: string, seat: Seat): ParseResult {
      const table = tables.get(tableId);
      if (!table) return notFound(tableId);
      const index = table.seats.findIndex((candidate) => candidate.seat_id === seat.seat_id);
      if (index < 0) return notFound(`${tableId}.${seat.seat_id}`);
      const updated = structuredClone(table);
      updated.seats[index] = structuredClone(seat);
      return upsert(updated);
    },

    confirm(tableId: string): boolean {
      const table = tables.get(tableId);
      if (!table) return false;
      table.draft = false;
      return true;
    },

    favorite(tableId: string): boolean {
      const table = tables.get(tableId);
      if (!table || table.draft) return false;
      favorites.add(tableId);
      return true;
    },

    unfavorite(tableId: string): boolean {
      if (!tables.has(tableId)) return false;
      favorites.delete(tableId);
      return true;
    },

    isFavorite(tableId: string): boolean {
      return favorites.has(tableId);
    },

    enable(tableId: string, requested: readonly string[]): EnableResult {
      const table = tables.get(tableId);
      if (!table) return { ok: false, code: "NOT_FOUND", unknown: [] };
      if (table.draft) return { ok: false, code: "DRAFT_UNCONFIRMED", unknown: [] };
      if (countVerifiableSources(table) < 3) {
        return { ok: false, code: "NOT_ROUNDTABLE", unknown: [] };
      }
      const declared = declaredCapabilities(table);
      const unknown = requested.filter((capability) => !declared.has(capability));
      if (unknown.length > 0) {
        return { ok: false, code: "UNKNOWN_CAPABILITY", unknown };
      }
      const granted = [...new Set(requested)].sort();
      grants.set(tableId, Object.freeze([...granted]));
      return { ok: true, granted: [...granted] };
    },

    disable(tableId: string): boolean {
      if (!tables.has(tableId)) return false;
      grants.set(tableId, []);
      return true;
    },

    grantedCapabilities(tableId: string): readonly string[] {
      return [...(grants.get(tableId) ?? [])];
    },

    contentKind(tableId: string): ContentKind | null {
      const table = tables.get(tableId);
      if (!table) return null;
      if (countVerifiableSources(table) < 3) return "prompt";
      return table.draft ? "draft" : "roundtable";
    },

    state(tableId: string): RoundtableState | null {
      const table = tables.get(tableId);
      if (!table) return null;
      return {
        table: structuredClone(table),
        favorite: favorites.has(tableId),
        grantedCapabilities: [...(grants.get(tableId) ?? [])]
      };
    }
  };
}
