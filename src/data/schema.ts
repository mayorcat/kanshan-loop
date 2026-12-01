/** 圆桌清单类型与运行时解析：字段保持 manifest 的 snake_case。 */

export type SourceMode = "live" | "snapshot" | "user-url";
export interface SourceRef {
  answer_ref: string;
  excerpt: string;
  answered_at: string | null;
  fetched_at: string;
  mode: SourceMode;
}
export interface PracticeRecord {
  result: "useful" | "partial" | "not_useful";
  environment: string | null;
  cost: string | null;
  note: string | null;
}
export interface ExperienceCard {
  card_id: string;
  claim: string;
  conditions: string[];
  source: SourceRef;
  note: string | null;
  practice: PracticeRecord[];
}
export interface PersonRef {
  display: string;
  profile_ref: string | null;
  badges: string[];
  verified: boolean;
}
export interface Seat {
  seat_id: string;
  scope: string;
  author: PersonRef | null;
  applies_to: { software: string; versions: string | null; platform: string | null };
  curator_note: string | null;
  seat_revision: number;
  cards: ExperienceCard[];
}
export interface ConsensusEntry {
  statement: string;
  supported_by: string[];
  source_count: number;
}
export interface Disagreement {
  question: string;
  status: "未定论";
  positions: { seat_id: string; stance: string; condition: string }[];
}
export interface Capabilities {
  tools: string[];
  permissions: string[];
  notes: string;
}
export interface ChangelogEntry {
  at: string;
  by: string;
  change: string;
}
export interface Roundtable {
  schema_version: "1.1";
  kind: "roundtable";
  id: string;
  title: string;
  topic: { primary: string; children: string[] };
  curator: PersonRef & { role: string };
  period: { edition: string; starts_at: string; review_at: string | null };
  draft: boolean;
  seats: Seat[];
  consensus: ConsensusEntry[];
  disagreements: Disagreement[];
  capabilities: Capabilities;
  changelog: ChangelogEntry[];
}
export interface SchemaIssue {
  code: string;
  path: string;
  message: string;
}
export type ParseResult =
  | { ok: true; value: Roundtable; warnings: SchemaIssue[] }
  | { ok: false; issues: SchemaIssue[] };

class SchemaFailure extends Error {
  readonly issue: SchemaIssue;

  constructor(issue: SchemaIssue) {
    super(issue.message);
    this.name = "SchemaFailure";
    this.issue = issue;
  }
}

function fail(code: string, path: string, message: string): never {
  throw new SchemaFailure({ code, path, message });
}

function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === "object" && value !== null && !Array.isArray(value);
}

function requiredString(record: Record<string, unknown>, key: string, path: string): string {
  const value = record[key];
  if (typeof value !== "string" || value.trim().length === 0) {
    fail("INVALID_STRING", `${path}.${key}`, `${key} 必须是非空字符串`);
  }
  return value.trim();
}

function optionalString(record: Record<string, unknown>, key: string, path: string): string | null {
  const value = record[key];
  if (value === undefined || value === null) return null;
  if (typeof value !== "string") {
    fail("INVALID_STRING", `${path}.${key}`, `${key} 必须是字符串或 null`);
  }
  return value;
}

function optionalBoolean(record: Record<string, unknown>, key: string, path: string, fallback: boolean): boolean {
  const value = record[key];
  if (value === undefined) return fallback;
  if (typeof value !== "boolean") {
    fail("INVALID_BOOLEAN", `${path}.${key}`, `${key} 必须是布尔值`);
  }
  return value;
}

function requiredBoolean(record: Record<string, unknown>, key: string, path: string): boolean {
  const value = record[key];
  if (typeof value !== "boolean") {
    fail("INVALID_BOOLEAN", `${path}.${key}`, `${key} 必须是布尔值`);
  }
  return value;
}

function requiredInteger(record: Record<string, unknown>, key: string, path: string, minimum: number): number {
  const value = record[key];
  if (typeof value !== "number" || !Number.isInteger(value) || value < minimum) {
    fail("INVALID_NUMBER", `${path}.${key}`, `${key} 必须是不小于 ${minimum} 的整数`);
  }
  return value;
}

function stringArray(value: unknown, path: string): string[] {
  if (!Array.isArray(value)) {
    fail("INVALID_ARRAY", path, "必须是字符串数组");
  }
  return value.map((item, index) => {
    if (typeof item !== "string" || item.trim().length === 0) {
      fail("INVALID_STRING", `${path}[${index}]`, "数组项必须是非空字符串");
    }
    return item.trim();
  });
}

function objectArray(value: unknown, path: string): Record<string, unknown>[] {
  if (!Array.isArray(value)) {
    fail("INVALID_ARRAY", path, "必须是数组");
  }
  return value.map((item, index) => {
    if (!isRecord(item)) {
      fail("INVALID_OBJECT", `${path}[${index}]`, "数组项必须是对象");
    }
    return item;
  });
}

function parsePerson(value: unknown, path: string): PersonRef {
  if (!isRecord(value)) fail("INVALID_OBJECT", path, "必须是对象");
  return {
    display: requiredString(value, "display", path),
    profile_ref: optionalString(value, "profile_ref", path),
    badges: value.badges === undefined ? [] : stringArray(value.badges, `${path}.badges`),
    verified: requiredBoolean(value, "verified", path)
  };
}

function parseSource(value: unknown, path: string): SourceRef {
  if (!isRecord(value)) fail("INVALID_OBJECT", path, "来源必须是对象");
  const answerRef = requiredString(value, "answer_ref", path);
  try {
    if (new URL(answerRef).protocol !== "https:") {
      fail("INVALID_SOURCE_URL", `${path}.answer_ref`, "来源链接必须使用 https");
    }
  } catch {
    fail("INVALID_SOURCE_URL", `${path}.answer_ref`, "来源链接不是合法 URL");
  }
  const mode = requiredString(value, "mode", path);
  if (mode !== "live" && mode !== "snapshot" && mode !== "user-url") {
    fail("INVALID_SOURCE_MODE", `${path}.mode`, "来源模式必须是 live、snapshot 或 user-url");
  }
  return {
    answer_ref: answerRef,
    excerpt: requiredString(value, "excerpt", path),
    answered_at: optionalString(value, "answered_at", path),
    fetched_at: requiredString(value, "fetched_at", path),
    mode
  };
}

function parsePractice(value: unknown, path: string): PracticeRecord {
  if (!isRecord(value)) fail("INVALID_OBJECT", path, "实践记录必须是对象");
  const result = requiredString(value, "result", path);
  if (result !== "useful" && result !== "partial" && result !== "not_useful") {
    fail("INVALID_PRACTICE_RESULT", `${path}.result`, "实践结果必须是 useful、partial 或 not_useful");
  }
  return {
    result,
    environment: optionalString(value, "environment", path),
    cost: optionalString(value, "cost", path),
    note: optionalString(value, "note", path)
  };
}

function parseCard(value: unknown, path: string): ExperienceCard {
  if (!isRecord(value)) fail("INVALID_OBJECT", path, "经验卡必须是对象");
  return {
    card_id: requiredString(value, "card_id", path),
    claim: requiredString(value, "claim", path),
    conditions: value.conditions === undefined ? [] : stringArray(value.conditions, `${path}.conditions`),
    source: parseSource(value.source, `${path}.source`),
    note: optionalString(value, "note", path),
    practice: value.practice === undefined
      ? []
      : objectArray(value.practice, `${path}.practice`).map((item, index) =>
          parsePractice(item, `${path}.practice[${index}]`)
        )
  };
}

function assertNoSeatCapabilities(value: unknown, path: string): void {
  if (Array.isArray(value)) {
    value.forEach((item, index) => assertNoSeatCapabilities(item, `${path}[${index}]`));
    return;
  }
  if (!isRecord(value)) return;
  for (const [key, child] of Object.entries(value)) {
    if (key === "tools" || key === "permissions" || key === "capabilities") {
      fail("SEAT_CAPABILITY_FORBIDDEN", `${path}.${key}`, "席位及其内容不得声明工具或权限");
    }
    assertNoSeatCapabilities(child, `${path}.${key}`);
  }
}

function parseSeat(value: unknown, path: string, warnings: SchemaIssue[]): Seat {
  if (!isRecord(value)) fail("INVALID_OBJECT", path, "席位必须是对象");
  assertNoSeatCapabilities(value, path);
  const allowedKeys = new Set(["seat_id", "scope", "author", "applies_to", "curator_note", "seat_revision", "cards"]);
  for (const key of Object.keys(value)) {
    if (!allowedKeys.has(key)) {
      fail("UNKNOWN_FIELD", `${path}.${key}`, `席位包含未知字段 ${key}`);
    }
  }
  const appliesTo = value.applies_to;
  if (!isRecord(appliesTo)) fail("INVALID_OBJECT", `${path}.applies_to`, "适用条件必须是对象");
  const rawVersions = optionalString(appliesTo, "versions", `${path}.applies_to`);
  let versions = rawVersions?.trim() || null;
  if (versions === "通用" || versions === "全部") {
    warnings.push({ code: "CONDITION_UNSPECIFIED", path: `${path}.applies_to.versions`, message: "通用版本表述按条件未说明处理" });
    versions = null;
  }
  return {
    seat_id: requiredString(value, "seat_id", path),
    scope: requiredString(value, "scope", path),
    author: value.author === null || value.author === undefined ? null : parsePerson(value.author, `${path}.author`),
    applies_to: {
      software: requiredString(appliesTo, "software", `${path}.applies_to`),
      versions,
      platform: optionalString(appliesTo, "platform", `${path}.applies_to`)
    },
    curator_note: optionalString(value, "curator_note", path),
    seat_revision: requiredInteger(value, "seat_revision", path, 1),
    cards: objectArray(value.cards, `${path}.cards`).map((item, index) => parseCard(item, `${path}.cards[${index}]`))
  };
}

function parseConsensus(value: unknown, path: string): ConsensusEntry {
  if (!isRecord(value)) fail("INVALID_OBJECT", path, "共识必须是对象");
  return {
    statement: requiredString(value, "statement", path),
    supported_by: stringArray(value.supported_by, `${path}.supported_by`),
    source_count: requiredInteger(value, "source_count", path, 1)
  };
}

function parseDisagreement(value: unknown, path: string): Disagreement {
  if (!isRecord(value)) fail("INVALID_OBJECT", path, "分歧必须是对象");
  const allowedKeys = new Set(["question", "status", "positions"]);
  for (const key of Object.keys(value)) {
    if (!allowedKeys.has(key)) {
      fail("UNKNOWN_FIELD", `${path}.${key}`, `分歧包含未知字段 ${key}`);
    }
  }
  const status = requiredString(value, "status", path);
  if (status !== "未定论") fail("INVALID_DISAGREEMENT", `${path}.status`, "分歧状态只能是未定论");
  return {
    question: requiredString(value, "question", path),
    status,
    positions: objectArray(value.positions, `${path}.positions`).map((position, index) => {
      const positionPath = `${path}.positions[${index}]`;
      return {
        seat_id: requiredString(position, "seat_id", positionPath),
        stance: requiredString(position, "stance", positionPath),
        condition: requiredString(position, "condition", positionPath)
      };
    })
  };
}

function validateStructure(table: Roundtable, warnings: SchemaIssue[]): void {
  if (table.seats.length < 1 || table.seats.length > 8) {
    fail("INVALID_SEAT_COUNT", "$.seats", "圆桌必须有 1—8 个席位");
  }
  const seatIds = new Set<string>();
  const scopes = new Set<string>();
  for (const [index, seat] of table.seats.entries()) {
    if (seatIds.has(seat.seat_id) || scopes.has(seat.scope)) {
      fail("DUPLICATE_SEAT", `$.seats[${index}]`, "席位 ID 与范围必须唯一");
    }
    seatIds.add(seat.seat_id);
    scopes.add(seat.scope);
    if (seat.cards.length === 0) {
      fail("INVALID_SEAT_SOURCES", `$.seats[${index}].cards`, "每个席位至少一条可核验来源");
    }
  }

  table.consensus = table.consensus.filter((entry) => {
    const supporters = new Set(entry.supported_by);
    const valid =
      supporters.size >= 2 &&
      [...supporters].every((seatId) => seatIds.has(seatId)) &&
      entry.source_count >= supporters.size;
    if (!valid) {
      warnings.push({
        code: "INVALID_CONSENSUS",
        path: "$.consensus",
        message: "共识至少需要两个现有席位支持，且来源数不得少于支持席位数"
      });
    }
    return valid;
  });

  for (const [index, disagreement] of table.disagreements.entries()) {
    if (disagreement.positions.length < 2) {
      fail("INVALID_DISAGREEMENT", `$.disagreements[${index}].positions`, "分歧至少需要两个立场");
    }
    for (const position of disagreement.positions) {
      if (!seatIds.has(position.seat_id)) {
        fail("INVALID_DISAGREEMENT", `$.disagreements[${index}].positions`, "分歧立场引用了不存在的席位");
      }
    }
  }
}

export function parseRoundtable(input: unknown): ParseResult {
  const warnings: SchemaIssue[] = [];
  try {
    if (!isRecord(input)) fail("INVALID_OBJECT", "$", "清单必须是对象");
    if (input.kind !== "roundtable") fail("INVALID_KIND", "$.kind", "kind 必须是 roundtable");
    if (input.schema_version !== "1.1") fail("INVALID_SCHEMA_VERSION", "$.schema_version", "仅支持 manifest 1.1");
    const curator = input.curator;
    if (!isRecord(curator)) fail("INVALID_CURATOR", "$.curator", "必须有一位桌主");
    const topic = input.topic;
    if (!isRecord(topic)) fail("INVALID_OBJECT", "$.topic", "议题必须是对象");
    const period = input.period;
    if (!isRecord(period)) fail("INVALID_OBJECT", "$.period", "期号必须是对象");
    const capabilities = input.capabilities;
    if (!isRecord(capabilities)) fail("INVALID_OBJECT", "$.capabilities", "能力声明必须是对象");

    const table: Roundtable = {
      schema_version: "1.1",
      kind: "roundtable",
      id: requiredString(input, "id", "$"),
      title: requiredString(input, "title", "$"),
      topic: {
        primary: requiredString(topic, "primary", "$.topic"),
        children: topic.children === undefined ? [] : stringArray(topic.children, "$.topic.children")
      },
      curator: {
        ...parsePerson(curator, "$.curator"),
        role: requiredString(curator, "role", "$.curator")
      },
      period: {
        edition: requiredString(period, "edition", "$.period"),
        starts_at: requiredString(period, "starts_at", "$.period"),
        review_at: optionalString(period, "review_at", "$.period")
      },
      draft: optionalBoolean(input, "draft", "$", false),
      seats: objectArray(input.seats, "$.seats").map((item, index) => parseSeat(item, `$.seats[${index}]`, warnings)),
      consensus: input.consensus === undefined
        ? []
        : objectArray(input.consensus, "$.consensus").map((item, index) => parseConsensus(item, `$.consensus[${index}]`)),
      disagreements: input.disagreements === undefined
        ? []
        : objectArray(input.disagreements, "$.disagreements").map((item, index) =>
            parseDisagreement(item, `$.disagreements[${index}]`)
          ),
      capabilities: {
        tools: capabilities.tools === undefined ? [] : stringArray(capabilities.tools, "$.capabilities.tools"),
        permissions: capabilities.permissions === undefined
          ? []
          : stringArray(capabilities.permissions, "$.capabilities.permissions"),
        notes: requiredString(capabilities, "notes", "$.capabilities")
      },
      changelog: input.changelog === undefined
        ? []
        : objectArray(input.changelog, "$.changelog").map((entry, index) => ({
            at: requiredString(entry, "at", `$.changelog[${index}]`),
            by: requiredString(entry, "by", `$.changelog[${index}]`),
            change: requiredString(entry, "change", `$.changelog[${index}]`)
          }))
    };
    validateStructure(table, warnings);
    return { ok: true, value: table, warnings };
  } catch (error) {
    if (error instanceof SchemaFailure) {
      return { ok: false, issues: [error.issue] };
    }
    throw error;
  }
}

export function countVerifiableSources(table: Roundtable): number {
  const sources = new Set<string>();
  for (const seat of table.seats) {
    for (const card of seat.cards) {
      sources.add(card.source.answer_ref);
    }
  }
  return sources.size;
}
