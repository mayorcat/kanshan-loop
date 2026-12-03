import {
  AFTERGLOW_TOTAL_MS,
  CELEBRATE_MAX_MS,
  SLOW_RESULT_MS,
  type CompanionClock,
  type CompanionState
} from "../companion/phases";
import {
  DEFAULT_SETTINGS,
  present,
  type CharacterPhase,
  type CompanionPresentation,
  type CompanionSettings
} from "../companion/presentation";

import type { ChatRunStatus } from "./protocol";

export type ChatCompanionFact =
  | { readonly kind: "submit" }
  | { readonly kind: "firstDelta" }
  | { readonly kind: "done" }
  | { readonly kind: "error" }
  | { readonly kind: "cancel" }
  | { readonly kind: "userInput" }
  | { readonly kind: "tick" };

/** 对话运行状态 → 角色事实；idle 不产生事实，角色保持当前阶段。 */
export function chatStatusFact(status: ChatRunStatus): ChatCompanionFact | null {
  switch (status) {
    case "thinking":
      return { kind: "submit" };
    case "streaming":
      return { kind: "firstDelta" };
    case "done":
      return { kind: "done" };
    case "error":
      return { kind: "error" };
    case "cancelled":
      return { kind: "cancel" };
    default:
      return null;
  }
}

export function initialChatCompanion(now: string): CompanionState {
  return { phase: "idle", enteredAt: now, explaining: false };
}

function elapsedMs(fromIso: string, toIso: string): number {
  return Date.parse(toIso) - Date.parse(fromIso);
}

function isTerminalFailure(phase: CharacterPhase): boolean {
  return phase === "failure" || phase === "cancelled" || phase === "interrupted";
}

export function reduceChatCompanion(
  state: CompanionState,
  fact: ChatCompanionFact,
  clock: CompanionClock
): CompanionState {
  const now = clock.now();

  if (fact.kind === "submit") {
    return {
      phase: "thinking",
      enteredAt: now,
      workingSince: now,
      explaining: false
    };
  }

  if (fact.kind === "firstDelta") {
    if (state.phase === "thinking" || state.phase === "listening") {
      return {
        ...state,
        phase: "working",
        enteredAt: now,
        workingSince: state.workingSince ?? now
      };
    }
    return state;
  }

  if (fact.kind === "done") {
    if (isTerminalFailure(state.phase)) return state;
    if (state.phase === "celebrating" || state.phase === "afterglow") {
      return state;
    }
    return {
      phase: "celebrating",
      enteredAt: now,
      celebratedAt: now,
      explaining: false
    };
  }

  if (fact.kind === "error") {
    return { phase: "failure", enteredAt: now, explaining: false };
  }

  if (fact.kind === "cancel") {
    return { phase: "cancelled", enteredAt: now, explaining: false };
  }

  if (fact.kind === "userInput") {
    if (isTerminalFailure(state.phase)) return state;
    if (state.phase === "celebrating" || state.phase === "afterglow") {
      return {
        phase: "listening",
        enteredAt: now,
        workingSince: now,
        explaining: false
      };
    }
    return state;
  }

  if (state.phase === "celebrating" && state.celebratedAt) {
    if (elapsedMs(state.celebratedAt, now) >= CELEBRATE_MAX_MS) {
      return {
        phase: "afterglow",
        enteredAt: now,
        celebratedAt: state.celebratedAt,
        explaining: false
      };
    }
    return state;
  }
  if (state.phase === "afterglow") {
    if (state.celebratedAt && elapsedMs(state.celebratedAt, now) >= AFTERGLOW_TOTAL_MS) {
      return { phase: "idle", enteredAt: now, explaining: false };
    }
    return state;
  }
  if (
    (state.phase === "thinking" || state.phase === "working") &&
    state.workingSince &&
    !state.explaining &&
    elapsedMs(state.workingSince, now) >= SLOW_RESULT_MS
  ) {
    return { ...state, explaining: true };
  }
  return state;
}

function chatLabel(phase: CharacterPhase, explaining: boolean): string {
  if (explaining && (phase === "thinking" || phase === "working")) {
    return "还在等模型回话，再给我一下下；也可以先取消。";
  }
  switch (phase) {
    case "idle":
      return "安静待机。";
    case "hello":
      return "你好呀！";
    case "listening":
      return "我在听。";
    case "thinking":
      return "我看一下。";
    case "working":
      return "我在说。";
    case "celebrating":
    case "afterglow":
      return "说到这儿。";
    case "failure":
      return "刚才没接上。";
    case "cancelled":
      return "好，停下了。";
    case "cancelling":
      return "正在停下。";
    case "doze":
      return "休息一下。";
    case "wander":
      return "我就在桌面走走。";
    default:
      return "我在。";
  }
}

export function describeChat(
  state: CompanionState,
  settings: CompanionSettings = DEFAULT_SETTINGS
): CompanionPresentation {
  const base = present(state.phase, settings);
  return { ...base, label: chatLabel(state.phase, state.explaining) };
}
