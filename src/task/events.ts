/**
 * 任务事件契约：版本化 DTO `task.event.v1`（docs/06 §5.1）与四键去重。
 * 去重键 = task_id + attempt_id + sequence + event_id（docs/06:123、docs/01:468）。
 */

export type TaskEventType =
  | "TASK_CREATED"
  | "STATUS_CHANGED"
  | "TOOL_CALLED"
  | "TOOL_RESULT"
  | "PROGRESS"
  | "APPROVAL_REQUIRED"
  | "ERROR";

export const TASK_EVENT_SCHEMA_VERSION = "task.event.v1";

export interface TaskEventV1 {
  readonly schemaVersion: typeof TASK_EVENT_SCHEMA_VERSION;
  readonly eventId: string;
  readonly taskId: string;
  readonly attemptId: string;
  readonly sequence: number;
  readonly type: TaskEventType;
  readonly payloadSummary: string;
  readonly occurredAt: string;
}

const TASK_EVENT_TYPES: readonly TaskEventType[] = [
  "TASK_CREATED",
  "STATUS_CHANGED",
  "TOOL_CALLED",
  "TOOL_RESULT",
  "PROGRESS",
  "APPROVAL_REQUIRED",
  "ERROR"
];

/** 运行时校验：畸形事件返回 null，不抛错（仿 src/shell/shellState.ts 的 parseShellSnapshot）。 */
export function parseTaskEvent(value: unknown): TaskEventV1 | null {
  if (typeof value !== "object" || value === null) {
    return null;
  }
  const record = value as Record<string, unknown>;
  if (record.schemaVersion !== TASK_EVENT_SCHEMA_VERSION) {
    return null;
  }
  if (typeof record.eventId !== "string" || record.eventId.length === 0) {
    return null;
  }
  if (typeof record.taskId !== "string" || record.taskId.length === 0) {
    return null;
  }
  if (typeof record.attemptId !== "string" || record.attemptId.length === 0) {
    return null;
  }
  if (typeof record.sequence !== "number" || !Number.isInteger(record.sequence) || record.sequence < 0) {
    return null;
  }
  if (typeof record.type !== "string" || !TASK_EVENT_TYPES.includes(record.type as TaskEventType)) {
    return null;
  }
  if (typeof record.payloadSummary !== "string" || typeof record.occurredAt !== "string") {
    return null;
  }
  return {
    schemaVersion: TASK_EVENT_SCHEMA_VERSION,
    eventId: record.eventId,
    taskId: record.taskId,
    attemptId: record.attemptId,
    sequence: record.sequence,
    type: record.type as TaskEventType,
    payloadSummary: record.payloadSummary,
    occurredAt: record.occurredAt
  };
}

/**
 * 批量重放口径：按四键稳定排序；同一 (task, attempt, sequence) 出现不同 event_id
 * 视为重发冲突，保留排序后首见、丢弃其余；输出确定性与输入顺序无关。
 */
export function sortAndDedupeEvents(events: readonly TaskEventV1[]): readonly TaskEventV1[] {
  const sorted = [...events].sort(
    (a, b) =>
      a.taskId.localeCompare(b.taskId) ||
      a.attemptId.localeCompare(b.attemptId) ||
      a.sequence - b.sequence ||
      a.eventId.localeCompare(b.eventId)
  );
  const seen = new Set<string>();
  const lastSequence = new Map<string, number>();
  const output: TaskEventV1[] = [];
  for (const event of sorted) {
    const dedupeKey = `${event.taskId}:${event.attemptId}:${event.sequence}:${event.eventId}`;
    if (seen.has(dedupeKey)) {
      continue;
    }
    seen.add(dedupeKey);
    const sequenceKey = `${event.taskId}:${event.attemptId}`;
    const previous = lastSequence.get(sequenceKey);
    if (previous !== undefined && event.sequence <= previous) {
      continue;
    }
    lastSequence.set(sequenceKey, event.sequence);
    output.push(event);
  }
  return output;
}

/** TOOL_* 事件 payload 约定：`tool:<toolId>:<操作摘要>`；返回工具键或 null。 */
export function toolKeyFromPayload(payloadSummary: string): string | null {
  if (!payloadSummary.startsWith("tool:")) {
    return null;
  }
  const rest = payloadSummary.slice("tool:".length);
  const separator = rest.indexOf(":");
  return separator === -1 ? rest : rest.slice(0, separator);
}

/** 跨 attempt 累积的已调用工具键：重试不得重放（docs/06:108）。 */
export function completedToolKeys(events: readonly TaskEventV1[]): readonly string[] {
  const keys = new Set<string>();
  for (const event of events) {
    if (event.type !== "TOOL_CALLED") {
      continue;
    }
    const key = toolKeyFromPayload(event.payloadSummary);
    if (key) {
      keys.add(key);
    }
  }
  return [...keys];
}
