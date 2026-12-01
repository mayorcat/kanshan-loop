/**
 * 展示描述与九态→素材映射（docs/05 §4）。
 * 勿扰/减少动态只关动画（animated=false），状态文字完整（docs/05:148、docs/03:99）。
 */

import { phraseFor, type PhraseKey } from "./phrases";

export type CharacterPhase =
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
  | "resourceFailure";

export const CHARACTER_PHASES: readonly CharacterPhase[] = [
  "idle",
  "hello",
  "listening",
  "thinking",
  "working",
  "waitingApproval",
  "celebrating",
  "afterglow",
  "failure",
  "cancelled",
  "interrupted",
  "cancelling",
  "doze",
  "wander",
  "resourceFailure"
];

export type CompanionAsset = "idle" | "hello" | "working" | "celebrate" | "doze" | "wander" | "icon";

export interface CompanionSettings {
  readonly reducedMotion: boolean;
  readonly doNotDisturb: boolean;
}

export const DEFAULT_SETTINGS: CompanionSettings = {
  reducedMotion: false,
  doNotDisturb: false
};

export interface CompanionPresentation {
  readonly phase: CharacterPhase;
  readonly label: string;
  readonly asset: CompanionAsset;
  readonly animated: boolean;
  readonly desaturated: boolean;
}

interface AssetRule {
  readonly asset: CompanionAsset;
  readonly phrase: PhraseKey;
  readonly static?: boolean;
  readonly desaturated?: boolean;
}

const RULES: Record<CharacterPhase, AssetRule> = {
  idle: { asset: "idle", phrase: "idle" },
  hello: { asset: "hello", phrase: "hello" },
  listening: { asset: "idle", phrase: "listening" },
  thinking: { asset: "idle", phrase: "thinking" },
  working: { asset: "working", phrase: "working" },
  waitingApproval: { asset: "idle", phrase: "waitingApproval", static: true },
  celebrating: { asset: "celebrate", phrase: "celebrating" },
  afterglow: { asset: "idle", phrase: "afterglow" },
  failure: { asset: "idle", phrase: "failure", desaturated: true },
  cancelled: { asset: "idle", phrase: "cancelled", desaturated: true, static: true },
  interrupted: { asset: "idle", phrase: "interrupted", desaturated: true, static: true },
  cancelling: { asset: "idle", phrase: "cancelling", static: true },
  doze: { asset: "doze", phrase: "doze" },
  wander: { asset: "wander", phrase: "wander" },
  resourceFailure: { asset: "icon", phrase: "resourceFailure", static: true }
};

export function present(
  phase: CharacterPhase,
  settings: CompanionSettings = DEFAULT_SETTINGS
): CompanionPresentation {
  const rule = RULES[phase];
  const animated =
    rule.asset !== "icon" && rule.static !== true && !settings.reducedMotion && !settings.doNotDisturb;
  return {
    phase,
    label: phraseFor(rule.phrase),
    asset: rule.asset,
    animated,
    desaturated: rule.desaturated === true
  };
}
