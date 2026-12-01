/**
 * 预置短句库：本地常量、无模型调用（docs/03 FR-34:81）；文案语气遵循 docs/05 §7。
 */

export type PhraseKey =
  | "idle"
  | "hello"
  | "listening"
  | "thinking"
  | "working"
  | "waitingApproval"
  | "celebrating"
  | "afterglow"
  | "failure"
  | "cancelled"
  | "interrupted"
  | "cancelling"
  | "doze"
  | "wander"
  | "resourceFailure"
  | "slowFirstResult";

const PHRASES: Record<PhraseKey, string> = {
  idle: "安静待机。",
  hello: "你好呀！",
  listening: "我在听。",
  thinking: "我看看。",
  working: "我在看这一步。",
  waitingApproval: "等你确认，我再动手。",
  celebrating: "这一步，完成啦！",
  afterglow: "这一步，完成啦。我先待会儿。",
  failure: "这一步没走通，原因我记下来了。",
  cancelled: "已停下，随时可以继续。",
  interrupted: "刚才的实际状态我还不确定，先别操作。",
  cancelling: "正在停下，等确认。",
  doze: "休息一下，也很好。",
  wander: "我就在桌面走走。",
  resourceFailure: "形象没加载出来，但对话和任务还在。",
  slowFirstResult: "还在等结果，再给我一下下；也可以先取消。"
};

export function phraseFor(key: PhraseKey): string {
  return PHRASES[key];
}
