import { dismissalFingerprint, makeCandidate, scopeKey } from "./extract";
import {
  MemoryError,
  type MemoryCandidate,
  type MemoryClock,
  type MemoryFactInput,
  type MemoryItem,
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

export function createMemoryStore(options: MemoryStoreOptions = {}): MemoryStore {
  const clock = options.clock ?? defaultClock();
  const items: MemoryItem[] = clone([...(options.snapshot?.items ?? [])]);
  const pending: MemoryCandidate[] = [];
  const dismissed = new Set<string>(options.snapshot?.dismissedFingerprints ?? []);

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

    snapshot() {
      return {
        items: clone(items),
        dismissedFingerprints: [...dismissed]
      };
    }
  };
}
