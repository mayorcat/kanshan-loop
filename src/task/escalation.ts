/**
 * 升级规则：轻聊 → 深度任务。
 * 键来自 src/core/idempotency.ts 的 upgradeKey（session_id:message_id:module_version）；
 * 命中即返回同一任务（created=false），未命中才创建——重复点击不产生第二个任务（FR-04）。
 * project_id / 模式 / 模块版本作为上下文快照写入任务记录，不参与键（001/design.md T3 节）。
 */

import { upgradeKey } from "../core/idempotency";
import { toTaskView, type EscalationInput, type TaskStore, type TaskView } from "./taskStore";

export type { EscalationInput };

export interface EscalationOutcome {
  readonly task: TaskView;
  readonly created: boolean;
}

export function escalate(input: EscalationInput, store: TaskStore): EscalationOutcome {
  const key = upgradeKey({
    sessionId: input.sessionId,
    messageId: input.messageId,
    moduleVersion: input.moduleVersion
  });
  const existing = store.findByEscalationKey(key);
  if (existing) {
    return { task: toTaskView(existing), created: false };
  }
  const record = store.createTask(input, key);
  return { task: toTaskView(record), created: true };
}
