/**
 * ZhihuSource 三种模式（002/design.md 适配器接线）：
 * live = 注入 runner + 当日缓存；snapshot = 人工核对快照；user-url = 注入 resolver。
 * 限流/未授权在适配器层降级 snapshot：不重试、不静默、不回显凭证。
 */

import { cacheKey, type ZhihuCache } from "./cache";
import { normalizeHttpsUrl, type SourceMode, type ZhihuAnswerRef } from "./mapping";
import { toZhihuAnswerRef, type RawZhihuItem } from "./raw";

export type ZhihuSourceErrorCode =
  | "RATE_LIMITED"
  | "AUTH_REQUIRED"
  | "UPSTREAM"
  | "INVALID_USER_URL"
  | "NO_SNAPSHOT";

export class ZhihuSourceError extends Error {
  readonly code: ZhihuSourceErrorCode;

  constructor(code: ZhihuSourceErrorCode, message: string) {
    super(message);
    this.name = "ZhihuSourceError";
    this.code = code;
  }
}

export interface ZhihuSearchRunner {
  searchZhihu(input: { query: string; limit: number }): Promise<readonly RawZhihuItem[]>;
}

export interface ZhihuSourceClock {
  readonly now: () => string;
}

export interface ZhihuSourceDeps {
  readonly mode: SourceMode;
  readonly runner?: ZhihuSearchRunner;
  readonly snapshot?: readonly ZhihuAnswerRef[];
  readonly resolveUserUrl?: (url: string) => Promise<ZhihuAnswerRef | null>;
  readonly cache?: ZhihuCache;
  readonly clock?: ZhihuSourceClock;
}

export interface ZhihuSource {
  searchAnswers(input: { query: string; limit: number }): Promise<readonly ZhihuAnswerRef[]>;
}

const MAX_LIMIT = 20;

function isDegradable(error: unknown): boolean {
  return (
    error instanceof ZhihuSourceError &&
    (error.code === "RATE_LIMITED" || error.code === "AUTH_REQUIRED")
  );
}

function snapshotRefs(snapshot: readonly ZhihuAnswerRef[]): readonly ZhihuAnswerRef[] {
  // 快照不得显示为实时：统一覆盖来源模式（docs/02、002 design）。
  return snapshot.map((ref) => ({ ...ref, mode: "snapshot" }));
}

async function fetchLive(
  runner: ZhihuSearchRunner,
  query: string,
  limit: number,
  fetchedAt: string
): Promise<readonly ZhihuAnswerRef[]> {
  const raw = await runner.searchZhihu({ query, limit });
  return raw
    .map((item) => toZhihuAnswerRef(item, { fetchedAt, mode: "live" }))
    .filter((ref): ref is ZhihuAnswerRef => ref !== null)
    .slice(0, limit);
}

export function createZhihuSource(deps: ZhihuSourceDeps): ZhihuSource {
  const clock = deps.clock ?? { now: () => new Date().toISOString() };

  return {
    async searchAnswers(input: { query: string; limit: number }): Promise<readonly ZhihuAnswerRef[]> {
      const query = input.query.trim();
      if (query.length === 0) {
        throw new ZhihuSourceError("UPSTREAM", "检索词不能为空");
      }
      const limit = Math.max(1, Math.min(input.limit, MAX_LIMIT));

      if (deps.mode === "user-url") {
        const url = normalizeHttpsUrl(query);
        if (!url || !url.includes("zhihu.com")) {
          throw new ZhihuSourceError("INVALID_USER_URL", "只接受知乎内容链接");
        }
        if (!deps.resolveUserUrl) {
          throw new ZhihuSourceError("INVALID_USER_URL", "链接解析未启用");
        }
        const ref = await deps.resolveUserUrl(url);
        if (!ref) {
          throw new ZhihuSourceError("INVALID_USER_URL", "链接内容无法解析");
        }
        return [{ ...ref, mode: "user-url" }];
      }

      if (deps.mode === "snapshot") {
        if (!deps.snapshot) {
          throw new ZhihuSourceError("NO_SNAPSHOT", "没有可用的快照");
        }
        return snapshotRefs(deps.snapshot);
      }

      const fetchedAt = clock.now();
      const key = cacheKey("live", query, limit, fetchedAt);
      if (deps.cache) {
        const hit = await deps.cache.get(key);
        if (hit) {
          return hit.refs;
        }
      }
      if (!deps.runner) {
        throw new ZhihuSourceError("UPSTREAM", "实时检索未启用");
      }

      let refs: readonly ZhihuAnswerRef[];
      try {
        refs = await fetchLive(deps.runner, query, limit, fetchedAt);
      } catch (error) {
        if (isDegradable(error) && deps.snapshot) {
          return snapshotRefs(deps.snapshot);
        }
        if (error instanceof ZhihuSourceError) {
          throw error;
        }
        throw new ZhihuSourceError("UPSTREAM", "检索失败，请稍后再试");
      }

      if (deps.cache) {
        await deps.cache.set(key, { fetchedAt, refs });
      }
      return refs;
    }
  };
}
