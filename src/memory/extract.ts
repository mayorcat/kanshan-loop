import {
  MemoryError,
  type MemoryCandidate,
  type MemoryClock,
  type MemoryFactInput,
  type MemoryLayer,
  type MemoryScope
} from "./types";

const MAX_TEXT_LENGTH = 120;
const FACT_KEY = /^[a-z0-9][a-z0-9._-]{0,63}$/i;
const SENSITIVE = /(sk-[a-z0-9-]{8,}|api[-_ ]?key|password|passwd|private[-_ ]?key|access[-_ ]?token|-----BEGIN|密码|密钥|令牌|secret)/i;

export function scopeKey(scope: MemoryScope): string {
  switch (scope.kind) {
    case "global":
      return "global";
    case "project":
      return `project:${scope.projectId}`;
    case "module":
      return `module:${scope.ownerModule}`;
  }
}

export function dismissalFingerprint(input: MemoryFactInput): string {
  return `${scopeKey(input.scope)}|${input.factKey}`;
}

function validateScope(layer: MemoryLayer, scope: MemoryScope): void {
  if (layer === "user" && scope.kind !== "global") {
    throw new MemoryError("INVALID_SCOPE", "用户画像记忆只允许全局作用域");
  }
  if (layer === "project" && scope.kind !== "project") {
    throw new MemoryError("INVALID_SCOPE", "项目记忆必须绑定项目");
  }
  if (scope.kind === "project" && scope.projectId.trim().length === 0) {
    throw new MemoryError("INVALID_SCOPE", "项目标识不可为空");
  }
  if (scope.kind === "module" && scope.ownerModule.trim().length === 0) {
    throw new MemoryError("INVALID_SCOPE", "模块标识不可为空");
  }
}

function normalizeKeywords(keywords: readonly string[] | undefined): readonly string[] {
  if (!keywords) {
    return [];
  }
  return keywords
    .map((keyword) => keyword.trim())
    .filter((keyword) => keyword.length > 0 && keyword.length <= 24)
    .filter((keyword, index, all) => all.indexOf(keyword) === index)
    .slice(0, 8);
}

export function validateMemoryText(text: string): string {
  const trimmed = text.trim();
  if (SENSITIVE.test(trimmed)) {
    throw new MemoryError("SENSITIVE_MEMORY", "敏感内容不得进入长期记忆");
  }
  if (trimmed.length === 0 || trimmed.length > MAX_TEXT_LENGTH) {
    throw new MemoryError("INVALID_FACT", "记忆事实格式无效");
  }
  return trimmed;
}

export function makeCandidate(
  input: MemoryFactInput,
  clock: MemoryClock,
  action: "create" | "update",
  previousMemoryId?: string
): MemoryCandidate {
  const text = validateMemoryText(input.text);
  if (
    FACT_KEY.test(input.factKey) === false ||
    input.sourceSessionId.trim().length === 0 ||
    input.sourceTaskId.trim().length === 0
  ) {
    throw new MemoryError("INVALID_FACT", "记忆事实格式无效");
  }
  validateScope(input.layer, input.scope);

  const common = {
    candidateId: clock.newId(),
    factKey: input.factKey,
    text,
    layer: input.layer,
    scope: input.scope,
    sourceSessionId: input.sourceSessionId,
    sourceTaskId: input.sourceTaskId,
    keywords: normalizeKeywords(input.keywords),
    action,
    createdAt: clock.now()
  };
  return previousMemoryId === undefined ? common : { ...common, previousMemoryId };
}
