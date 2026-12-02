export type MemoryLayer = "user" | "project" | "method";

export type MemoryScope =
  | { readonly kind: "global" }
  | { readonly kind: "project"; readonly projectId: string }
  | { readonly kind: "module"; readonly ownerModule: string };

export interface MemoryClock {
  readonly now: () => string;
  readonly newId: () => string;
}
export interface MemoryFactInput {
  readonly factKey: string;
  readonly text: string;
  readonly layer: MemoryLayer;
  readonly scope: MemoryScope;
  readonly sourceSessionId: string;
  readonly sourceTaskId: string;
  readonly keywords?: readonly string[];
}
export interface MemoryCandidate {
  readonly candidateId: string;
  readonly factKey: string;
  readonly text: string;
  readonly layer: MemoryLayer;
  readonly scope: MemoryScope;
  readonly sourceSessionId: string;
  readonly sourceTaskId: string;
  readonly keywords: readonly string[];
  readonly action: "create" | "update";
  readonly previousMemoryId?: string;
  readonly createdAt: string;
}
export interface MemoryItem {
  readonly memoryId: string;
  readonly factKey: string;
  readonly text: string;
  readonly layer: MemoryLayer;
  readonly scope: MemoryScope;
  readonly sourceSessionId: string;
  readonly sourceTaskId: string;
  readonly keywords: readonly string[];
  readonly createdAt: string;
  readonly updatedAt: string;
  readonly confirmedAt: string;
  readonly version: number;
  readonly history: readonly MemoryItem[];
}
export interface MemorySnapshot {
  readonly items: readonly MemoryItem[];
  readonly dismissedFingerprints: readonly string[];
}

export interface MemoryRecallInput {
  readonly query: string;
  readonly sessionId: string;
  readonly projectId?: string;
  readonly ownerModule?: string;
  readonly limit?: number;
}

export interface MemoryRecallHit {
  readonly memoryId: string;
  readonly factKey: string;
  readonly text: string;
  readonly layer: MemoryLayer;
  readonly scope: MemoryScope;
  readonly sourceSessionId: string;
  readonly sourceTaskId: string;
  readonly confirmedAt: string;
}
export type MemoryErrorCode =
  | "INVALID_FACT"
  | "INVALID_SCOPE"
  | "SENSITIVE_MEMORY"
  | "CANDIDATE_NOT_FOUND";

export class MemoryError extends Error {
  readonly code: MemoryErrorCode;

  constructor(code: MemoryErrorCode, message: string) {
    super(message);
    this.name = "MemoryError";
    this.code = code;
  }
}
export interface MemoryStoreOptions {
  readonly clock?: MemoryClock;
  readonly snapshot?: MemorySnapshot;
}
export interface MemoryStore {
  propose(input: MemoryFactInput): MemoryCandidate | null;
  pending(): readonly MemoryCandidate[];
  confirm(candidateId: string): MemoryItem;
  reject(candidateId: string): void;
  list(): readonly MemoryItem[];
  recall(input: MemoryRecallInput): readonly MemoryRecallHit[];
  ignoreForSession(memoryId: string, sessionId: string): void;
  edit(memoryId: string, text: string): MemoryItem;
  remove(memoryId: string): void;
  clearAll(): void;
  snapshot(): MemorySnapshot;
}
