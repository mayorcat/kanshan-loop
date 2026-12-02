import type { RoundtableStore } from "../roundtable/store";

export type OnboardingStep = "greet" | "interest" | "recommend" | "example" | "done";

export interface OnboardingClock {
  readonly now: () => string;
}
export interface OnboardingRecommendation {
  readonly tableId: string;
  readonly title: string;
  readonly summary: string;
  readonly authors: readonly string[];
  readonly capabilities: readonly string[];
  readonly capabilityNotes: string;
}
export interface OnboardingExample {
  readonly question: string;
  readonly tableId: string;
  readonly action: "ask";
}
export interface OnboardingSnapshot {
  readonly step: OnboardingStep;
  readonly skipped: boolean;
  readonly hints: readonly string[];
  readonly startedAt: string | null;
}
export interface OnboardingView {
  readonly step: OnboardingStep;
  readonly done: boolean;
  readonly greeting?: string;
  readonly question?: string;
  readonly options?: readonly string[];
  readonly recommendation?: OnboardingRecommendation | null;
  readonly example?: OnboardingExample | null;
  readonly hints: readonly string[];
}
export interface OnboardingBudget {
  readonly elapsedMs: number;
  readonly withinBudget: boolean;
}
export interface OnboardingOptions {
  readonly tables: RoundtableStore;
  readonly clock?: OnboardingClock;
  readonly snapshot?: OnboardingSnapshot;
}
export interface OnboardingFlow {
  start(): OnboardingView;
  next(): OnboardingView;
  skip(): OnboardingView;
  chooseInterest(interest: string): OnboardingView;
  clickExample(): OnboardingExample | null;
  current(): OnboardingView;
  budget(): OnboardingBudget | null;
  snapshot(): OnboardingSnapshot;
}
