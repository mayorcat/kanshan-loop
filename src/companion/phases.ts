/**
 * 角色阶段机：消费 T3 任务事实、用户输入与时钟 tick（docs/06 §4.2 映射）。
 * 优先级（docs/05:143）：授权/失败 > 用户输入 > 任务执行 > 任务完成 > 问候 > 空闲动作。
 * 纯同步规则层：300ms 首响不依赖网络（docs/03 FR-34:81）。
 */

import { phraseFor } from "./phrases";
import {
  present,
  DEFAULT_SETTINGS,
  type CharacterPhase,
  type CompanionPresentation,
  type CompanionSettings
} from "./presentation";
import type { TaskStatus } from "../task";

export const CELEBRATE_MAX_MS = 4000;
export const AFTERGLOW_TOTAL_MS = 5000;
export const SLOW_RESULT_MS = 3000;

const HIGH_PRIORITY_PHASES: readonly CharacterPhase[] = [
  "waitingApproval",
  "failure",
  "cancelled",
  "interrupted"
];

export interface CompanionClock {
  readonly now: () => string;
}

export function systemCompanionClock(): CompanionClock {
  return { now: () => new Date().toISOString() };
}

export type CompanionFact =
  | { readonly kind: "userInput" }
  | { readonly kind: "taskStatus"; readonly status: TaskStatus }
  | { readonly kind: "tick" };

export interface CompanionState {
  readonly phase: CharacterPhase;
  readonly enteredAt: string;
  readonly celebratedAt?: string;
  readonly workingSince?: string;
  readonly explaining: boolean;
}

export function initialCompanionState(now: string): CompanionState {
  return { phase: "idle", enteredAt: now, explaining: false };
}

function elapsedMs(fromIso: string, toIso: string): number {
  return Date.parse(toIso) - Date.parse(fromIso);
}

function isHighPriority(phase: CharacterPhase): boolean {
  return HIGH_PRIORITY_PHASES.includes(phase);
}

export function reduceCompanion(
  state: CompanionState,
  fact: CompanionFact,
  clock: CompanionClock
): CompanionState {
  const now = clock.now();

  if (fact.kind === "userInput") {
    // 授权/失败优先于用户输入：这些状态下输入不改变角色阶段（docs/05:143）。
    if (isHighPriority(state.phase)) {
      return state;
    }
    // 收尾可被任意输入打断（spec:67-70）：立即退出收尾/完成反馈进入倾听。
    if (state.phase === "celebrating" || state.phase === "afterglow" || state.phase !== "listening") {
      return { phase: "listening", enteredAt: now, workingSince: now, explaining: false };
    }
    return state;
  }

  if (fact.kind === "tick") {
    if (state.phase === "celebrating" && state.celebratedAt) {
      if (elapsedMs(state.celebratedAt, now) >= CELEBRATE_MAX_MS) {
        return { phase: "afterglow", enteredAt: now, celebratedAt: state.celebratedAt, explaining: false };
      }
      return state;
    }
    if (state.phase === "afterglow") {
      // 收尾总窗从 SUCCEEDED 起算，全程 ≤5s（docs/01:462、spec:59）。
      if (state.celebratedAt && elapsedMs(state.celebratedAt, now) >= AFTERGLOW_TOTAL_MS) {
        return { phase: "idle", enteredAt: now, explaining: false };
      }
      return state;
    }
    if ((state.phase === "thinking" || state.phase === "working") && state.workingSince) {
      if (!state.explaining && elapsedMs(state.workingSince, now) >= SLOW_RESULT_MS) {
        return { ...state, explaining: true };
      }
    }
    return state;
  }

  const status = fact.status;
  if (status === "DRAFT" || status === "PREFLIGHT") {
    if (isHighPriority(state.phase)) {
      return state;
    }
    if (state.phase === "thinking" || state.phase === "working") {
      return state;
    }
    return { phase: "thinking", enteredAt: now, workingSince: now, explaining: false };
  }
  if (status === "QUEUED" || status === "RUNNING") {
    if (isHighPriority(state.phase)) {
      return state;
    }
    if (state.phase === "working") {
      return state;
    }
    const workingSince = state.phase === "thinking" && state.workingSince ? state.workingSince : now;
    return { phase: "working", enteredAt: now, workingSince, explaining: state.explaining };
  }
  if (status === "WAITING_APPROVAL") {
    return { phase: "waitingApproval", enteredAt: now, explaining: false };
  }
  if (status === "SUCCEEDED") {
    if (isHighPriority(state.phase) || state.phase === "celebrating") {
      return state;
    }
    // celebrate 最多一次：重复的 SUCCEEDED 事实不重置庆祝起点。
    return { phase: "celebrating", enteredAt: now, celebratedAt: now, explaining: false };
  }
  if (status === "FAILED") {
    return { phase: "failure", enteredAt: now, explaining: false };
  }
  if (status === "CANCELLING") {
    return { phase: "cancelling", enteredAt: now, explaining: false };
  }
  if (status === "CANCELLED") {
    return { phase: "cancelled", enteredAt: now, explaining: false };
  }
  return { phase: "interrupted", enteredAt: now, explaining: false };
}

/** 状态 → 展示描述；3 秒解释句在 thinking/working 阶段替换文案（docs/06:119）。 */
export function describe(
  state: CompanionState,
  settings: CompanionSettings = DEFAULT_SETTINGS
): CompanionPresentation {
  const base = present(state.phase, settings);
  if (state.explaining && (state.phase === "thinking" || state.phase === "working")) {
    return { ...base, label: phraseFor("slowFirstResult") };
  }
  return base;
}
