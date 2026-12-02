import { buildRoundtableDetail } from "../roundtable/detail";
import { GREETING, INTEREST_OPTIONS, INTEREST_QUESTION, SKIP_HINT } from "./copy";
import type {
  OnboardingBudget,
  OnboardingClock,
  OnboardingExample,
  OnboardingFlow,
  OnboardingOptions,
  OnboardingRecommendation,
  OnboardingSnapshot,
  OnboardingStep,
  OnboardingView
} from "./types";

const BUDGET_MS = 90_000;

function defaultClock(): OnboardingClock {
  return { now: () => new Date().toISOString() };
}

function matchTable(
  options: OnboardingOptions,
  interest: string
): OnboardingRecommendation | null {
  const query = interest.trim().toLowerCase();
  if (query.length === 0) {
    return null;
  }
  const tokens = query.split(/[^\p{L}\p{N}]+/u).filter((token) => token.length >= 2);
  const matches = options.tables.list().filter((table) => {
    if (options.tables.contentKind(table.id) !== "roundtable") {
      return false;
    }
    const haystack = [
      table.title,
      table.topic.primary,
      ...table.topic.children,
      ...table.seats.map((seat) => seat.scope),
      ...table.seats.flatMap((seat) => seat.cards.map((card) => card.claim))
    ]
      .join(" ")
      .toLowerCase();
    return tokens.some((token) => haystack.includes(token));
  });
  const table = matches[0];
  if (!table) {
    return null;
  }
  const detail = buildRoundtableDetail(table);
  return {
    tableId: table.id,
    title: table.title,
    summary: detail.firstScreen.summary,
    authors: table.seats
      .map((seat) => seat.author?.display ?? "作者信息不可用")
      .slice(0, 2),
    capabilities: [...table.capabilities.tools, ...table.capabilities.permissions],
    capabilityNotes: table.capabilities.notes
  };
}

export function createOnboarding(options: OnboardingOptions): OnboardingFlow {
  const clock = options.clock ?? defaultClock();
  let step: OnboardingStep = options.snapshot?.step ?? "greet";
  let skipped = options.snapshot?.skipped ?? false;
  const hints: string[] = [...(options.snapshot?.hints ?? [])];
  let startedAt: string | null = options.snapshot?.startedAt ?? null;
  let recommendation: OnboardingRecommendation | null = null;

  function exampleFor(table: OnboardingRecommendation): OnboardingExample {
    return {
      question: `能按「${table.title}」里的经验，教我先做哪一步吗？`,
      tableId: table.tableId,
      action: "ask"
    };
  }

  function current(): OnboardingView {
    const base = { step, done: step === "done", hints: [...hints] };
    switch (step) {
      case "greet":
        return { ...base, greeting: GREETING };
      case "interest":
        return {
          ...base,
          question: INTEREST_QUESTION,
          options: [...INTEREST_OPTIONS]
        };
      case "recommend":
        return { ...base, recommendation };
      case "example": {
        const table = recommendation;
        return {
          ...base,
          recommendation: table,
          example: table ? exampleFor(table) : null
        };
      }
      case "done":
        return base;
    }
  }

  function addSkipHint(): void {
    if (!hints.includes(SKIP_HINT)) {
      hints.push(SKIP_HINT);
    }
  }

  function advance(from: OnboardingStep): OnboardingStep {
    switch (from) {
      case "greet":
        return "interest";
      case "interest":
        recommendation = null;
        return "recommend";
      case "recommend":
        return recommendation ? "example" : "done";
      case "example":
      case "done":
        return "done";
    }
  }

  return {
    start() {
      if (step !== "done" && startedAt === null) {
        startedAt = clock.now();
      }
      return current();
    },

    next() {
      step = advance(step);
      return current();
    },

    skip() {
      skipped = true;
      addSkipHint();
      step = advance(step);
      return current();
    },

    chooseInterest(interest) {
      recommendation = matchTable(options, interest);
      if (!recommendation) {
        hints.push("暂时没有完全匹配的桌子，可以先随便问我一句。");
      }
      step = "recommend";
      return current();
    },

    clickExample() {
      const table = recommendation;
      return table ? exampleFor(table) : null;
    },

    current,

    budget(): OnboardingBudget | null {
      if (startedAt === null) {
        return null;
      }
      const elapsedMs = Math.max(0, Date.parse(clock.now()) - Date.parse(startedAt));
      return { elapsedMs, withinBudget: elapsedMs <= BUDGET_MS };
    },

    snapshot(): OnboardingSnapshot {
      return {
        step,
        skipped,
        hints: [...hints],
        startedAt
      };
    }
  };
}
