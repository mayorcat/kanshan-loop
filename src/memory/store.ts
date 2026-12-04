import { dismissalFingerprint, makeCandidate, scopeKey, validateMemoryText } from "./extract";
import {
  MemoryError,
  type MemoryCandidate,
  type MemoryClock,
  type MemoryFactInput,
  type MemoryItem,
  type MemoryRecallHit,
  type MemoryRecallInput,
  type MemoryStore,
  type MemoryStoreOptions
} from "./types";

function defaultClock(): MemoryClock {
  return {
    now: () => new Date().toISOString(),
    newId: () => crypto.randomUUID()
  };
}

function sameFact(left: Pick<MemoryFactInput, "factKey" | "scope">, right: Pick<MemoryFactInput, "factKey" | "scope">): boolean {
  return left.factKey === right.factKey && scopeKey(left.scope) === scopeKey(right.scope);
}

function clone<T>(value: T): T {
  return structuredClone(value);
}

function visibleInContext(item: MemoryItem, input: MemoryRecallInput): boolean {
  if (item.scope.kind === "global") {
    return true;
  }
  if (item.scope.kind === "project") {
    return item.scope.projectId === input.projectId;
  }
  return item.scope.ownerModule === input.ownerModule;
}

function relevance(item: MemoryItem, query: string): number {
  const needle = query.toLowerCase();
  const keywordScore = item.keywords.reduce(
    (score, keyword) => score + (needle.includes(keyword.toLowerCase()) ? 3 : 0),
    0
  );
  const textScore = item.text.toLowerCase().includes(needle) ? 2 : 0;
  const keyScore = item.factKey.toLowerCase().includes(needle) ? 1 : 0;
  return keywordScore + textScore + keyScore;
}

export function createMemoryStore(options: MemoryStoreOptions = {}): MemoryStore {
  const clock = options.clock ?? defaultClock();
  const items: MemoryItem[] = clone([...(options.snapshot?.items ?? [])]);
  const pending: MemoryCandidate[] = [];
  const dismissed = new Set<string>(options.snapshot?.dismissedFingerprints ?? []);
  const ignored = new Map<string, Set<string>>();

  return {
    propose(input) {
      if (dismissed.has(dismissalFingerprint(input))) {
        return null;
      }
      const waiting = pending.find((candidate) => sameFact(candidate, input));
      if (waiting) {
        return clone(waiting);
      }
      const existing = items.find((item) => sameFact(item, input));
      const candidate = makeCandidate(
        input,
        clock,
        existing ? "update" : "create",
        existing?.memoryId
      );
      pending.push(candidate);
      return clone(candidate);
    },

    pending() {
      return clone(pending);
    },

    confirm(candidateId) {
      const index = pending.findIndex((candidate) => candidate.candidateId === candidateId);
      const candidate = pending[index];
      if (!candidate) {
        throw new MemoryError("CANDIDATE_NOT_FOUND", "记忆候选不存在或已处理");
      }
      pending.splice(index, 1);
      const now = clock.now();
      if (candidate.action === "update") {
        const oldIndex = items.findIndex((item) => item.memoryId === candidate.previousMemoryId);
        const old = items[oldIndex];
        if (!old) {
          throw new MemoryError("CANDIDATE_NOT_FOUND", "待更新的记忆不存在");
        }
        const updated: MemoryItem = {
          ...old,
          text: candidate.text,
          sourceSessionId: candidate.sourceSessionId,
          sourceTaskId: candidate.sourceTaskId,
          keywords: candidate.keywords,
          updatedAt: now,
          confirmedAt: now,
          version: old.version + 1,
          history: [...old.history, old]
        };
        items[oldIndex] = updated;
        return clone(updated);
      }
      const memory: MemoryItem = {
        memoryId: clock.newId(),
        factKey: candidate.factKey,
        text: candidate.text,
        layer: candidate.layer,
        scope: candidate.scope,
        sourceSessionId: candidate.sourceSessionId,
        sourceTaskId: candidate.sourceTaskId,
        keywords: candidate.keywords,
        createdAt: candidate.createdAt,
        updatedAt: now,
        confirmedAt: now,
        version: 1,
        history: []
      };
      items.push(memory);
      return clone(memory);
    },

    reject(candidateId) {
      const index = pending.findIndex((candidate) => candidate.candidateId === candidateId);
      const candidate = pending[index];
      if (!candidate) {
        throw new MemoryError("CANDIDATE_NOT_FOUND", "记忆候选不存在或已处理");
      }
      pending.splice(index, 1);
      dismissed.add(dismissalFingerprint(candidate));
    },

    list() {
      return clone(items);
    },

    recall(input) {
      const query = input.query.trim();
      if (query.length === 0) {
        return [];
      }
      const sessionIgnored = ignored.get(input.sessionId);
      const hits: Array<{ item: MemoryItem; score: number }> = items
        .filter((item) => !sessionIgnored?.has(item.memoryId))
        .filter((item) => visibleInContext(item, input))
        .map((item) => ({ item, score: relevance(item, query) }))
        .filter(({ score }) => score > 0)
        .sort(
          (left, right) =>
            right.score - left.score ||
            right.item.confirmedAt.localeCompare(left.item.confirmedAt)
        )
        .slice(0, Math.min(input.limit ?? 5, 5));
      return hits.map(({ item }): MemoryRecallHit => ({
        memoryId: item.memoryId,
        factKey: item.factKey,
        text: item.text,
        layer: item.layer,
        scope: item.scope,
        sourceSessionId: item.sourceSessionId,
        sourceTaskId: item.sourceTaskId,
        confirmedAt: item.confirmedAt
      }));
    },

    ignoreForSession(memoryId, sessionId) {
      const current = ignored.get(sessionId) ?? new Set<string>();
      current.add(memoryId);
      ignored.set(sessionId, current);
    },

    edit(memoryId, text) {
      const index = items.findIndex((item) => item.memoryId === memoryId);
      const old = items[index];
      if (!old) {
        throw new MemoryError("CANDIDATE_NOT_FOUND", "记忆不存在");
      }
      const now = clock.now();
      const updated: MemoryItem = {
        ...old,
        text: validateMemoryText(text),
        updatedAt: now,
        version: old.version + 1,
        history: [...old.history, old]
      };
      items[index] = updated;
      return clone(updated);
    },

    remove(memoryId) {
      const index = items.findIndex((item) => item.memoryId === memoryId);
      if (index >= 0) {
        items.splice(index, 1);
      }
    },

    clearAll() {
      items.splice(0, items.length);
      pending.splice(0, pending.length);
    },

    snapshot() {
      return {
        items: clone(items),
        dismissedFingerprints: [...dismissed]
      };
    }
  };
}
