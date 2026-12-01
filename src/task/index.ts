/**
 * 任务模块唯一公共出口：只读门面（TaskService）。
 * transition / appendEvent / startNewAttempt 不在此导出——
 * 「跨模块偷改任务状态」在编译期被阻止（001/design.md T3 节）。
 */

import type { TaskEventV1 } from "./events";
import type { TaskStatus } from "./status";
import { escalate, type EscalationOutcome } from "./escalation";
import { toTaskView, type EscalationInput, type TaskStore, type TaskView } from "./taskStore";

export interface TaskService {
  createTaskFromEscalation(input: EscalationInput): EscalationOutcome;
  findTaskByEscalationKey(escalationKey: string): TaskView | null;
  listTasksBySession(sessionId: string): readonly TaskView[];
  eventsOf(taskId: string): readonly TaskEventV1[];
}

export function createTaskService(store: TaskStore): TaskService {
  return {
    createTaskFromEscalation: (input) => escalate(input, store),
    findTaskByEscalationKey: (escalationKey) => {
      const record = store.findByEscalationKey(escalationKey);
      return record ? toTaskView(record) : null;
    },
    listTasksBySession: (sessionId) => store.listBySession(sessionId).map((task) => toTaskView(task)),
    eventsOf: (taskId) => store.eventsOf(taskId)
  };
}

export type { EscalationInput, EscalationOutcome, TaskEventV1, TaskStatus, TaskView };
