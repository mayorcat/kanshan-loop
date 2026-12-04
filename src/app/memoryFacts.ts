import { MAIN_SESSION } from "../chat/protocol";
import type { PracticeFeedback, PracticeResult } from "../experience/feedback";
import { validateMemoryText, type MemoryFactInput } from "../memory";
import { itemTitle, queryTokens, type ToolItem } from "./toolState";

const MAX_KEYWORDS = 8;
const MAX_KEYWORD_LENGTH = 24;

// 与 src/app/ExperienceDetail.tsx 的结果文案保持一致，记忆文本会与详情并排展示。
const RESULT_LABELS: Record<PracticeResult, string> = {
  useful: "有用",
  partial: "部分有效",
  not_useful: "没解决"
};

function keywordsOf(...sources: readonly string[]): readonly string[] {
  const keywords: string[] = [];
  for (const source of sources) {
    for (const token of queryTokens(source)) {
      if (token.length > MAX_KEYWORD_LENGTH) continue;
      if (keywords.includes(token)) continue;
      if (keywords.length >= MAX_KEYWORDS) return keywords;
      keywords.push(token);
    }
  }
  return keywords;
}

function fact(input: MemoryFactInput): MemoryFactInput | null {
  try {
    validateMemoryText(input.text);
  } catch {
    return null;
  }
  return input;
}

export function interestFact(interest: string): MemoryFactInput | null {
  const trimmed = interest.trim();
  if (trimmed.length === 0) return null;
  return fact({
    factKey: "interest.primary",
    text: `平时折腾：${trimmed}`,
    layer: "user",
    scope: { kind: "global" },
    sourceSessionId: MAIN_SESSION,
    sourceTaskId: "onboarding:interest",
    keywords: keywordsOf(trimmed)
  });
}

export function practiceFact(
  record: PracticeFeedback,
  item: ToolItem
): MemoryFactInput | null {
  const title = itemTitle(item);
  const environment = record.environment?.trim() ?? "";
  const text = `「${title}」试过：${RESULT_LABELS[record.result]}${
    environment.length > 0 ? `（${environment}）` : ""
  }`;
  return fact({
    factKey: `practice.${record.cardId}`,
    text,
    layer: "method",
    scope: { kind: "global" },
    sourceSessionId: MAIN_SESSION,
    sourceTaskId: `practice:${record.cardId}`,
    keywords: keywordsOf(title, environment)
  });
}
