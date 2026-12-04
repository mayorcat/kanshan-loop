import type { OnboardingSnapshot, OnboardingStep } from "./types";

const STEPS: readonly string[] = ["greet", "interest", "recommend", "example", "done"];
const MAX_HINTS = 8;
const MAX_HINT_LENGTH = 60;

function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === "object" && value !== null;
}

export function parseOnboardingSnapshot(input: unknown): OnboardingSnapshot | null {
  if (!isRecord(input)) return null;
  const step = input.step;
  const skipped = input.skipped;
  const hints = input.hints;
  const startedAt = input.startedAt;
  if (typeof step !== "string" || !STEPS.includes(step)) return null;
  if (typeof skipped !== "boolean") return null;
  if (!Array.isArray(hints)) return null;
  if (
    startedAt !== null &&
    (typeof startedAt !== "string" || Number.isNaN(Date.parse(startedAt)))
  ) {
    return null;
  }
  const kept: string[] = [];
  for (const hint of hints) {
    if (typeof hint !== "string" || hint.length > MAX_HINT_LENGTH) return null;
    // 重复选择兴趣会不断追加同一条轻提示，只保留前几条避免面板被撑爆。
    if (kept.length < MAX_HINTS) kept.push(hint);
  }
  return { step: step as OnboardingStep, skipped, hints: kept, startedAt };
}
