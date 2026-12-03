import type { CompanionAsset } from "../companion/presentation";
import iconPng from "../../assets/kanshan/icon.png";
import celebrateGif from "../../assets/kanshan/gif/celebrate.gif";
import dozeGif from "../../assets/kanshan/gif/doze.gif";
import helloGif from "../../assets/kanshan/gif/hello.gif";
import idleGif from "../../assets/kanshan/gif/idle.gif";
import wanderGif from "../../assets/kanshan/gif/wander.gif";
import workingGif from "../../assets/kanshan/gif/working.gif";
import celebratePng from "./assets/kanshan/static/celebrate.png";
import dozePng from "./assets/kanshan/static/doze.png";
import helloPng from "./assets/kanshan/static/hello.png";
import idlePng from "./assets/kanshan/static/idle.png";
import wanderPng from "./assets/kanshan/static/wander.png";
import workingPng from "./assets/kanshan/static/working.png";

export const CHARACTER_STATES = [
  "idle",
  "hello",
  "working",
  "celebrate",
  "doze",
  "wander"
] as const;

export type CharacterState = (typeof CHARACTER_STATES)[number];

export interface CharacterPresentation {
  state: CharacterState;
  label: string;
  source: string;
  animated: boolean;
}

interface CharacterAssets {
  label: string;
  gif: string;
  still: string;
}

const PRESENTATIONS: Record<CharacterState, CharacterAssets> = {
  idle: { label: "安静待机", gif: idleGif, still: idlePng },
  hello: { label: "你好呀", gif: helloGif, still: helloPng },
  working: { label: "我在看这一步", gif: workingGif, still: workingPng },
  celebrate: { label: "完成啦", gif: celebrateGif, still: celebratePng },
  doze: { label: "休息一下", gif: dozeGif, still: dozePng },
  wander: { label: "随便走走", gif: wanderGif, still: wanderPng }
};

export const FALLBACK_IMAGE = iconPng;

export function resolveCharacterPresentation(
  state: CharacterState,
  reducedMotion: boolean
): CharacterPresentation {
  const assets = PRESENTATIONS[state] ?? PRESENTATIONS.idle;
  return {
    state,
    label: assets.label,
    source: reducedMotion ? assets.still : assets.gif,
    animated: !reducedMotion
  };
}

export function resolveCompanionAsset(
  asset: CompanionAsset,
  reducedMotion: boolean
): CharacterPresentation {
  if (asset === "icon") {
    return {
      state: "idle",
      label: "看山",
      source: FALLBACK_IMAGE,
      animated: false
    };
  }
  return resolveCharacterPresentation(asset, reducedMotion);
}
