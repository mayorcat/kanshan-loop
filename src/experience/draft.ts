import { normalizeHttpsUrl } from "../adapters/zhihu/mapping";

export type DraftSectionKey =
  | "question"
  | "background"
  | "attempted"
  | "approach"
  | "result"
  | "citations";

export interface DraftCitationInput {
  readonly authorDisplay: string;
  readonly url: string;
  readonly usedIn: readonly DraftSectionKey[];
}

export interface AnswerDraftInput {
  readonly question: string;
  readonly background: string;
  readonly attempted: string;
  readonly approach: string;
  readonly result: string;
  readonly citations: readonly DraftCitationInput[];
}

export interface DraftCitation {
  readonly citationId: string;
  readonly authorDisplay: string;
  readonly url: string;
  readonly usedIn: readonly DraftSectionKey[];
}

export interface DraftSection {
  readonly key: DraftSectionKey;
  readonly title: string;
  readonly text: string;
  readonly pending: boolean;
  readonly citationIds: readonly string[];
}

export interface AnswerDraft {
  readonly draftId: string;
  readonly status: "local";
  readonly createdAt: string;
  readonly updatedAt: string;
  readonly sections: readonly DraftSection[];
  readonly citations: readonly DraftCitation[];
  readonly disclaimer: "看山整理，请核对后发布";
}

export type DraftErrorCode = "INVALID_CITATION" | "INVALID_SECTION";

export class DraftError extends Error {
  readonly code: DraftErrorCode;

  constructor(code: DraftErrorCode, message: string) {
    super(message);
    this.name = "DraftError";
    this.code = code;
  }
}

export const DISCLAIMER = "看山整理，请核对后发布" as const;

const SECTION_TITLES: Record<DraftSectionKey, string> = {
  question: "问题",
  background: "背景",
  attempted: "已尝试",
  approach: "做法",
  result: "结果",
  citations: "引用来源"
};

const SUPPORT_KEYS: readonly DraftSectionKey[] = [
  "question",
  "background",
  "attempted",
  "approach",
  "result"
];

function now(): string {
  return new Date().toISOString();
}

function citationCountText(count: number): string {
  return count === 0 ? "暂无引用" : `共 ${count} 条引用`;
}

function validateCitation(input: DraftCitationInput): DraftCitation {
  const authorDisplay = input.authorDisplay.trim();
  const url = normalizeHttpsUrl(input.url);
  if (
    authorDisplay.length === 0 ||
    url === null ||
    input.usedIn.length === 0 ||
    input.usedIn.some((key) => !SUPPORT_KEYS.includes(key))
  ) {
    throw new DraftError("INVALID_CITATION", "引用必须包含作者、https 原文与依赖段落");
  }
  return {
    citationId: crypto.randomUUID(),
    authorDisplay,
    url,
    usedIn: [...input.usedIn]
  };
}

function section(
  key: DraftSectionKey,
  text: string,
  citationIds: readonly string[] = []
  ): DraftSection {
  return {
    key,
    title: SECTION_TITLES[key],
    text,
    pending: false,
    citationIds
  };
}

export function createAnswerDraft(input: AnswerDraftInput): AnswerDraft {
  const citations = input.citations.map(validateCitation);
  const sections: DraftSection[] = [
    section("question", input.question.trim()),
    section("background", input.background.trim()),
    section("attempted", input.attempted.trim()),
    section("approach", input.approach.trim()),
    section(
      "result",
      input.result.trim(),
      citations.map((citation) => citation.citationId)
    ),
    section("citations", citationCountText(citations.length))
  ];
  const stamp = now();
  return {
    draftId: crypto.randomUUID(),
    status: "local",
    createdAt: stamp,
    updatedAt: stamp,
    sections,
    citations,
    disclaimer: DISCLAIMER
  };
}

export function editSection(
  draft: AnswerDraft,
  key: DraftSectionKey,
  text: string
): AnswerDraft {
  const index = draft.sections.findIndex((section) => section.key === key);
  if (index < 0) {
    throw new DraftError("INVALID_SECTION", "草稿段落不存在");
  }
  const sections = draft.sections.map((section, sectionIndex) =>
    sectionIndex === index ? { ...section, text: text.trim() } : section
  );
  return { ...draft, sections: structuredClone(sections), updatedAt: now() };
}

export function removeCitation(draft: AnswerDraft, citationId: string): AnswerDraft {
  const citations = draft.citations.filter((citation) => citation.citationId !== citationId);
  const sections = draft.sections.map((current) => {
    const citationIds = current.citationIds.filter((id) => id !== citationId);
    if (current.citationIds.length === citationIds.length) {
      return current;
    }
    const missing = current.text.includes("待补充") ? current.text : `${current.text}（待补充）`;
    return { ...current, citationIds, pending: true, text: missing };
  });
  const citationSection = sections.findIndex((current) => current.key === "citations");
  if (citationSection >= 0) {
    sections[citationSection] = {
      ...sections[citationSection],
      text: citationCountText(citations.length)
    } as DraftSection;
  }
  return { ...draft, citations, sections, updatedAt: now() };
}

export function toMarkdown(draft: AnswerDraft): string {
  const body = draft.sections.map((current) => {
    if (current.key === "citations") {
      const items = draft.citations.map(
        (citation) => `- ${citation.authorDisplay}：${citation.url}`
      );
      return `## ${current.title}\n\n${items.length > 0 ? items.join("\n") : "暂无引用"}`;
    }
    return `## ${current.title}\n\n${current.text}`;
  });
  return `${body.join("\n\n")}\n\n> ${draft.disclaimer}\n`;
}
