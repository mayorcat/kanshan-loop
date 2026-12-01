/**
 * 冻结的任务状态机（docs/06 §4.1）。
 * 状态名与迁移表不得增删改名；展示状态见 src/shell/character.ts，两者分离。
 */

export type TaskStatus =
  | "DRAFT"
  | "PREFLIGHT"
  | "QUEUED"
  | "RUNNING"
  | "WAITING_APPROVAL"
  | "SUCCEEDED"
  | "FAILED"
  | "CANCELLING"
  | "CANCELLED"
  | "INTERRUPTED";

export const TERMINAL_STATUSES: readonly TaskStatus[] = [
  "SUCCEEDED",
  "FAILED",
  "CANCELLED",
  "INTERRUPTED"
];

export function isTerminal(status: TaskStatus): boolean {
  return TERMINAL_STATUSES.includes(status);
}

/** 迁移守卫：CANCELLING → CANCELLED 必须携带工具停止确认（docs/06:107）。 */
export interface TransitionGuard {
  readonly confirmedStopped?: boolean;
}

export class TaskStateError extends Error {
  constructor(message: string) {
    super(message);
    this.name = "TaskStateError";
  }
}

/** 直接迁移白名单（键：`from>to`）；取消与中断见 canTransition 的通用规则。 */
const DIRECT_TRANSITIONS: readonly string[] = [
  "DRAFT>PREFLIGHT",
  "PREFLIGHT>QUEUED",
  "PREFLIGHT>DRAFT",
  "PREFLIGHT>FAILED",
  "QUEUED>RUNNING",
  "RUNNING>WAITING_APPROVAL",
  "WAITING_APPROVAL>RUNNING",
  "RUNNING>SUCCEEDED",
  "RUNNING>FAILED",
  "WAITING_APPROVAL>FAILED"
];

export function canTransition(from: TaskStatus, to: TaskStatus, guard?: TransitionGuard): boolean {
  if (isTerminal(from)) {
    return false;
  }
  if (to === "CANCELLED") {
    return from === "CANCELLING" && guard?.confirmedStopped === true;
  }
  if (to === "CANCELLING" || to === "INTERRUPTED") {
    return true;
  }
  return DIRECT_TRANSITIONS.includes(`${from}>${to}`);
}

export function assertTransition(from: TaskStatus, to: TaskStatus, guard?: TransitionGuard): void {
  if (!canTransition(from, to, guard)) {
    throw new TaskStateError(`非法任务状态迁移: ${from} -> ${to}`);
  }
}
