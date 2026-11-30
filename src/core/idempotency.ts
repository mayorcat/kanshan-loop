/**
 * 轻聊升级为深度任务时的幂等键。
 *
 * 同一次升级（同一会话、同一条消息、同一个模块版本）重复点击必须得到同一个键，
 * 否则会创建第二个任务，导致工具被重复执行。
 */
export interface UpgradeInput {
  sessionId: string;
  messageId: string;
  moduleVersion: string;
}

export function upgradeKey(input: UpgradeInput): string {
  if (!input.sessionId) throw new Error("sessionId 不能为空");
  if (!input.messageId) throw new Error("messageId 不能为空");
  if (!input.moduleVersion) throw new Error("moduleVersion 不能为空");
  return `${input.sessionId}:${input.messageId}:${input.moduleVersion}`;
}
