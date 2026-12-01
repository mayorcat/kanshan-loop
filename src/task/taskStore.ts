/**
 * 内存任务存储：T3 规则层的权威状态（docs/06 §4）。
 * T12 接线时由持久化快照重建；事件守卫顺序 = 终态 → 重复 → 乱序 → 重放。
 */

import {
  TASK_EVENT_SCHEMA_VERSION,
  toolKeyFromPayload,
  type TaskEventV1,
  type TaskEventType
} from "./events";
import { assertTransition, isTerminal, TaskStateError, type TaskStatus, type TransitionGuard } from "./status";

export interface EscalationInput {
  readonly sessionId: string;
  readonly messageId: string;
  readonly projectId?: string;
  readonly mode: string;
  readonly moduleVersion: string;
}

export interface TaskRecord {
  readonly taskId: string;
  readonly attemptId: string;
  readonly status: TaskStatus;
  readonly modeSnapshot: string;
  readonly moduleVersion: string;
  readonly createdAt: string;
  readonly escalationKey: string;
  readonly sessionId: string;
  readonly messageId: string;
  readonly projectId?: string;
  readonly events: readonly TaskEventV1[];
}

/** chat 可见的只读任务视图：无任何 mutator 字段（docs/06 §5.2 Task 最小实体子集）。 */
export type TaskView = Readonly<
  Pick<
    TaskRecord,
    "taskId" | "attemptId" | "status" | "modeSnapshot" | "moduleVersion" | "createdAt" | "sessionId"
  >
>;

export function toTaskView(record: TaskRecord): TaskView {
  return Object.freeze({
    taskId: record.taskId,
    attemptId: record.attemptId,
    status: record.status,
    modeSnapshot: record.modeSnapshot,
    moduleVersion: record.moduleVersion,
    createdAt: record.createdAt,
    sessionId: record.sessionId
  });
}

export type EventApplyReason = "ok" | "duplicate" | "out_of_order" | "terminal" | "replay" | "invalid";

export interface EventApplyResult {
  readonly accepted: boolean;
  readonly reason: EventApplyReason;
}

export interface Clock {
  readonly now: () => string;
  readonly newId: () => string;
}

export function defaultClock(): Clock {
  return {
    now: () => new Date().toISOString(),
    newId: () => crypto.randomUUID()
  };
}

interface MutableTask {
  taskId: string;
  attemptId: string;
  status: TaskStatus;
  modeSnapshot: string;
  moduleVersion: string;
  createdAt: string;
  escalationKey: string;
  sessionId: string;
  messageId: string;
  projectId?: string;
  events: TaskEventV1[];
  seenEventIds: Set<string>;
  lastSequence: number;
  calledToolKeys: Set<string>;
}

export interface TaskStore {
  createTask(input: EscalationInput, escalationKey: string): TaskRecord;
  findByEscalationKey(escalationKey: string): TaskRecord | null;
  listBySession(sessionId: string): readonly TaskRecord[];
  transition(taskId: string, to: TaskStatus, guard?: TransitionGuard): TaskRecord;
  appendEvent(
    taskId: string,
    type: TaskEventType,
    payloadSummary: string,
    eventId?: string,
    sequence?: number
  ): EventApplyResult;
  startNewAttempt(taskId: string): TaskRecord;
  eventsOf(taskId: string): readonly TaskEventV1[];
}

export function createTaskStore(clock: Clock = defaultClock()): TaskStore {
  const tasks = new Map<string, MutableTask>();
  const escalationIndex = new Map<string, string>();

  function requireTask(taskId: string): MutableTask {
    const task = tasks.get(taskId);
    if (!task) {
      throw new TaskStateError(`任务不存在: ${taskId}`);
    }
    return task;
  }

  function snapshot(task: MutableTask): TaskRecord {
    return {
      taskId: task.taskId,
      attemptId: task.attemptId,
      status: task.status,
      modeSnapshot: task.modeSnapshot,
      moduleVersion: task.moduleVersion,
      createdAt: task.createdAt,
      escalationKey: task.escalationKey,
      sessionId: task.sessionId,
      messageId: task.messageId,
      ...(task.projectId !== undefined ? { projectId: task.projectId } : {}),
      events: [...task.events]
    };
  }

  function applyEvent(task: MutableTask, event: TaskEventV1): EventApplyResult {
    if (isTerminal(task.status)) {
      return { accepted: false, reason: "terminal" };
    }
    if (task.seenEventIds.has(event.eventId)) {
      return { accepted: false, reason: "duplicate" };
    }
    if (event.sequence <= task.lastSequence) {
      return { accepted: false, reason: "out_of_order" };
    }
    if (event.type === "TOOL_CALLED") {
      const toolKey = toolKeyFromPayload(event.payloadSummary);
      if (toolKey && task.calledToolKeys.has(toolKey)) {
        return { accepted: false, reason: "replay" };
      }
    }
    task.seenEventIds.add(event.eventId);
    task.lastSequence = event.sequence;
    task.events.push(event);
    if (event.type === "TOOL_CALLED") {
      const toolKey = toolKeyFromPayload(event.payloadSummary);
      if (toolKey) {
        task.calledToolKeys.add(toolKey);
      }
    }
    return { accepted: true, reason: "ok" };
  }

  function pushEvent(task: MutableTask, type: TaskEventType, payloadSummary: string): void {
    const event: TaskEventV1 = {
      schemaVersion: TASK_EVENT_SCHEMA_VERSION,
      eventId: clock.newId(),
      taskId: task.taskId,
      attemptId: task.attemptId,
      sequence: task.lastSequence + 1,
      type,
      payloadSummary,
      occurredAt: clock.now()
    };
    const result = applyEvent(task, event);
    if (!result.accepted) {
      throw new TaskStateError(`内部事件被拒绝: ${result.reason}`);
    }
  }

  return {
    createTask(input: EscalationInput, escalationKey: string): TaskRecord {
      const task: MutableTask = {
        taskId: clock.newId(),
        attemptId: clock.newId(),
        status: "DRAFT",
        modeSnapshot: input.mode,
        moduleVersion: input.moduleVersion,
        createdAt: clock.now(),
        escalationKey,
        sessionId: input.sessionId,
        messageId: input.messageId,
        ...(input.projectId !== undefined ? { projectId: input.projectId } : {}),
        events: [],
        seenEventIds: new Set<string>(),
        lastSequence: -1,
        calledToolKeys: new Set<string>()
      };
      tasks.set(task.taskId, task);
      escalationIndex.set(escalationKey, task.taskId);
      pushEvent(task, "TASK_CREATED", `session:${input.sessionId}`);
      return snapshot(task);
    },

    findByEscalationKey(escalationKey: string): TaskRecord | null {
      const taskId = escalationIndex.get(escalationKey);
      return taskId ? snapshot(requireTask(taskId)) : null;
    },

    listBySession(sessionId: string): readonly TaskRecord[] {
      return [...tasks.values()]
        .filter((task) => task.sessionId === sessionId)
        .map((task) => snapshot(task));
    },

    transition(taskId: string, to: TaskStatus, guard?: TransitionGuard): TaskRecord {
      const task = requireTask(taskId);
      const from = task.status;
      assertTransition(from, to, guard);
      // 先落事件再改状态：终态守卫基于迁移前状态，SUCCEEDED 状态本身不能再收事件。
      pushEvent(task, "STATUS_CHANGED", `${from}>${to}`);
      task.status = to;
      return snapshot(task);
    },

    appendEvent(
      taskId: string,
      type: TaskEventType,
      payloadSummary: string,
      eventId?: string,
      sequence?: number
    ): EventApplyResult {
      const task = requireTask(taskId);
      const event: TaskEventV1 = {
        schemaVersion: TASK_EVENT_SCHEMA_VERSION,
        eventId: eventId ?? clock.newId(),
        taskId: task.taskId,
        attemptId: task.attemptId,
        sequence: sequence ?? task.lastSequence + 1,
        type,
        payloadSummary,
        occurredAt: clock.now()
      };
      return applyEvent(task, event);
    },

    startNewAttempt(taskId: string): TaskRecord {
      const task = requireTask(taskId);
      if (task.status !== "FAILED" && task.status !== "CANCELLED" && task.status !== "INTERRUPTED") {
        throw new TaskStateError(`当前状态不允许重试: ${task.status}`);
      }
      const previous = task.status;
      // calledToolKeys 跨 attempt 保留：重试不得重放已完成的工具调用（docs/06:108）。
      task.attemptId = clock.newId();
      task.status = "DRAFT";
      pushEvent(task, "STATUS_CHANGED", `${previous}>DRAFT`);
      return snapshot(task);
    },

    eventsOf(taskId: string): readonly TaskEventV1[] {
      return [...requireTask(taskId).events];
    }
  };
}
