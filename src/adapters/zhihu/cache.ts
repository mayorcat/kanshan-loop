/**
 * 知乎来源缓存：键 = mode + query + limit + 日期（002/design.md）。
 * Z4 只提供内存实现；文件按日期分片由 Rust 侧注入（T12）。
 */

import type { ZhihuAnswerRef } from "./mapping";

export interface ZhihuCacheEntry {
  readonly fetchedAt: string;
  readonly refs: readonly ZhihuAnswerRef[];
}

export interface ZhihuCache {
  get(key: string): Promise<ZhihuCacheEntry | null>;
  set(key: string, entry: ZhihuCacheEntry): Promise<void>;
}

export function createMemoryCache(): ZhihuCache {
  const entries = new Map<string, ZhihuCacheEntry>();
  return {
    async get(key: string): Promise<ZhihuCacheEntry | null> {
      return entries.get(key) ?? null;
    },
    async set(key: string, entry: ZhihuCacheEntry): Promise<void> {
      entries.set(key, entry);
    }
  };
}

/** ISO 时间 → UTC 日期（YYYY-MM-DD）；非法时间返回 invalid-date，避免跨日误命中。 */
export function cacheDate(iso: string): string {
  const date = new Date(iso);
  if (Number.isNaN(date.getTime())) {
    return "invalid-date";
  }
  return date.toISOString().slice(0, 10);
}

export function cacheKey(mode: string, query: string, limit: number, iso: string): string {
  return `${mode}|${query}|${limit}|${cacheDate(iso)}`;
}
