/**
 * Z3：ZhihuAnswerRef → 经验卡五要素映射（openspec/changes/002-zhihu-source/design.md）。
 * 缺失以可辨识联合显式表达并携带标注词，不填空串或默认值；
 * 摘录仅剥除高亮标记（规范化，非改写），其余字符逐字保留。
 */

export type SourceMode = "live" | "snapshot" | "user-url";

export interface ZhihuAnswerRef {
  readonly answerId: string;
  readonly questionId: string;
  readonly url: string;
  readonly author: { readonly name: string; readonly url: string | null } | null;
  readonly answeredAt: string | null;
  readonly excerpt: string;
  readonly fetchedAt: string;
  readonly mode: SourceMode;
}

export type MissingField = "author" | "answeredAt" | "conditions" | "url" | "excerpt";

export interface ExperienceCardDraft {
  readonly sourceId: string;
  readonly mode: SourceMode;
  readonly fetchedAt: string;
  readonly authorDisplay:
    | { readonly kind: "known"; readonly name: string; readonly url: string | null }
    | { readonly kind: "missing"; readonly label: "作者信息不可用" };
  readonly answeredAt:
    | { readonly kind: "known"; readonly value: string }
    | { readonly kind: "missing"; readonly label: "时间未知" };
  readonly conditions:
    | { readonly kind: "stated"; readonly items: readonly string[] }
    | { readonly kind: "missing"; readonly label: "条件未说明" };
  readonly excerpt:
    | { readonly kind: "verbatim"; readonly text: string }
    | { readonly kind: "missing"; readonly label: "概述" };
  readonly canonicalUrl: string | null;
  readonly missingFields: readonly MissingField[];
}

export interface MappingOptions {
  /** 调用方提供的适用条件（未来由抽取器或用户补充）；缺省走「条件未说明」。 */
  readonly conditions?: readonly string[];
}

/** 匿名占位署名是来源的约定语义，视为有效署名而非缺失（002/design.md 映射细则）。 */
const ANONYMOUS_AUTHOR_NAME = "知乎用户";

/** 剥除来源摘要中的高亮标记；仅删标签、其余逐字保留（规范化，不算改写）。 */
export function normalizeExcerpt(raw: string): string {
  return raw.replace(/<\/?em>/g, "");
}

/** 秒级时间戳 → ISO 年月（UTC）；缺失或非法返回 null（映射细则：时间）。 */
export function answeredAtFromEpoch(seconds: number | null | undefined): string | null {
  if (seconds === null || seconds === undefined || !Number.isFinite(seconds) || seconds <= 0) {
    return null;
  }
  const date = new Date(seconds * 1000);
  if (Number.isNaN(date.getTime())) {
    return null;
  }
  const month = `${date.getUTCMonth() + 1}`.padStart(2, "0");
  return `${date.getUTCFullYear()}-${month}`;
}

export function toExperienceCard(ref: ZhihuAnswerRef, options: MappingOptions = {}): ExperienceCardDraft {
  const missingFields: MissingField[] = [];

  const authorDisplay = ref.author
    ? ({
        kind: "known",
        name: ref.author.name === "" ? ANONYMOUS_AUTHOR_NAME : ref.author.name,
        url: ref.author.url
      } as const)
    : ({ kind: "missing", label: "作者信息不可用" } as const);
  if (!ref.author) {
    missingFields.push("author");
  }

  const answeredAt = ref.answeredAt
    ? ({ kind: "known", value: ref.answeredAt } as const)
    : ({ kind: "missing", label: "时间未知" } as const);
  if (!ref.answeredAt) {
    missingFields.push("answeredAt");
  }

  const providedConditions = (options.conditions ?? [])
    .map((item) => item.trim())
    .filter((item) => item.length > 0);
  const conditions =
    providedConditions.length > 0
      ? ({ kind: "stated", items: providedConditions } as const)
      : ({ kind: "missing", label: "条件未说明" } as const);
  if (providedConditions.length === 0) {
    missingFields.push("conditions");
  }

  const canonicalUrl = ref.url.length > 0 ? ref.url : null;
  if (canonicalUrl === null) {
    missingFields.push("url");
  }

  const excerptText = normalizeExcerpt(ref.excerpt);
  const excerpt =
    excerptText.length > 0
      ? ({ kind: "verbatim", text: excerptText } as const)
      : ({ kind: "missing", label: "概述" } as const);
  if (excerptText.length === 0) {
    missingFields.push("excerpt");
  }

  return {
    sourceId: ref.answerId,
    mode: ref.mode,
    fetchedAt: ref.fetchedAt,
    authorDisplay,
    answeredAt,
    conditions,
    excerpt,
    canonicalUrl,
    missingFields
  };
}
