import { validateMemoryText } from "./extract";
import type { MemoryItem, MemoryLayer, MemoryScope, MemorySnapshot } from "./types";

const LAYERS: readonly string[] = ["user", "project", "method"];
const MAX_KEYWORDS = 8;
const MAX_KEYWORD_LENGTH = 24;

function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === "object" && value !== null;
}

function isNonEmptyString(value: unknown): value is string {
  return typeof value === "string" && value.trim().length > 0;
}

function parseLayer(value: unknown): MemoryLayer | null {
  return typeof value === "string" && LAYERS.includes(value) ? (value as MemoryLayer) : null;
}

function parseScope(value: unknown): MemoryScope | null {
  if (!isRecord(value)) return null;
  if (value.kind === "global") return { kind: "global" };
  if (value.kind === "project" && isNonEmptyString(value.projectId)) {
    return { kind: "project", projectId: value.projectId };
  }
  if (value.kind === "module" && isNonEmptyString(value.ownerModule)) {
    return { kind: "module", ownerModule: value.ownerModule };
  }
  return null;
}

function parseKeywords(value: unknown): readonly string[] | null {
  if (!Array.isArray(value) || value.length > MAX_KEYWORDS) return null;
  const keywords: string[] = [];
  for (const keyword of value) {
    if (typeof keyword !== "string") return null;
    const trimmed = keyword.trim();
    if (trimmed.length === 0 || trimmed.length > MAX_KEYWORD_LENGTH) return null;
    keywords.push(trimmed);
  }
  return keywords;
}

function parseText(value: unknown): string | null {
  if (typeof value !== "string") return null;
  try {
    return validateMemoryText(value);
  } catch {
    return null;
  }
}

function parseItem(value: unknown, nested: boolean): MemoryItem | null {
  if (!isRecord(value)) return null;
  const layer = parseLayer(value.layer);
  const scope = parseScope(value.scope);
  const text = parseText(value.text);
  const keywords = parseKeywords(value.keywords);
  if (layer === null || scope === null || text === null || keywords === null) return null;
  if (layer === "user" && scope.kind !== "global") return null;
  if (layer === "project" && scope.kind !== "project") return null;
  if (
    !isNonEmptyString(value.memoryId) ||
    !isNonEmptyString(value.factKey) ||
    !isNonEmptyString(value.sourceSessionId) ||
    !isNonEmptyString(value.sourceTaskId) ||
    !isNonEmptyString(value.createdAt) ||
    !isNonEmptyString(value.updatedAt) ||
    !isNonEmptyString(value.confirmedAt) ||
    typeof value.version !== "number" ||
    !Number.isInteger(value.version) ||
    value.version < 1 ||
    !Array.isArray(value.history)
  ) {
    return null;
  }
  // 历史条目只保留一层：每次编辑都会把旧版本连同其历史一起嵌套，不截断会让快照体积翻倍。
  const history: MemoryItem[] = [];
  if (!nested) {
    for (const entry of value.history) {
      const parsed = parseItem(entry, true);
      if (!parsed) return null;
      history.push(parsed);
    }
  }
  return {
    memoryId: value.memoryId,
    factKey: value.factKey,
    text,
    layer,
    scope,
    sourceSessionId: value.sourceSessionId,
    sourceTaskId: value.sourceTaskId,
    keywords,
    createdAt: value.createdAt,
    updatedAt: value.updatedAt,
    confirmedAt: value.confirmedAt,
    version: value.version,
    history
  };
}

export function parseMemorySnapshot(input: unknown): MemorySnapshot | null {
  if (
    !isRecord(input) ||
    !Array.isArray(input.items) ||
    !Array.isArray(input.dismissedFingerprints)
  ) {
    return null;
  }
  const items: MemoryItem[] = [];
  for (const raw of input.items) {
    const item = parseItem(raw, false);
    if (!item) return null;
    items.push(item);
  }
  const dismissedFingerprints: string[] = [];
  for (const fingerprint of input.dismissedFingerprints) {
    if (typeof fingerprint !== "string") return null;
    dismissedFingerprints.push(fingerprint);
  }
  return { items, dismissedFingerprints };
}
