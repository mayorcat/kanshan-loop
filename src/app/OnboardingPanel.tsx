import { useState } from "react";

import type { RoundtableStore } from "../roundtable/store";
import { useOnboarding } from "./useOnboarding";

interface OnboardingPanelProps {
  readonly tables: RoundtableStore;
  readonly exampleQuestion: string;
  readonly onInterest: (interest: string) => void;
  readonly onExample: (question: string) => void;
}

export function OnboardingPanel({
  tables,
  exampleQuestion,
  onInterest,
  onExample
}: OnboardingPanelProps) {
  const onboarding = useOnboarding(tables);
  const [interest, setInterest] = useState("");
  const { view } = onboarding;
  if (view.done) return null;

  const choose = (value: string) => {
    onboarding.choose(value);
    onInterest(value);
  };

  const showExample =
    view.step === "example" || (view.step === "recommend" && !view.recommendation);
  const exampleText = view.example?.question ?? exampleQuestion;
  const recommendation = view.recommendation ?? null;

  return (
    <section className="tool-onboarding" aria-label="第一次使用">
      {view.greeting ? <p className="tool-onboarding-text">{view.greeting}</p> : null}
      {view.question ? <p className="tool-onboarding-text">{view.question}</p> : null}

      {view.options ? (
        <div className="tool-onboarding-options">
          {view.options.map((option) => (
            <button
              key={option}
              type="button"
              className="tool-btn"
              onClick={() => choose(option)}
            >
              {option}
            </button>
          ))}
        </div>
      ) : null}

      {view.question ? (
        <div className="tool-onboarding-free">
          <input
            type="text"
            value={interest}
            onChange={(event) => setInterest(event.target.value)}
            aria-label="其他兴趣"
            placeholder="也可以直接写"
          />
          <button
            type="button"
            className="tool-btn"
            onClick={() => choose(interest)}
            disabled={interest.trim().length === 0}
          >
            继续
          </button>
        </div>
      ) : null}

      {recommendation ? (
        <div className="tool-onboarding-recommend">
          <p className="tool-onboarding-title">{recommendation.title}</p>
          <p className="tool-onboarding-text">{recommendation.summary}</p>
          <p className="tool-memory-meta">
            席位：{recommendation.authors.join("、")} · 能力：
            {recommendation.capabilities.length > 0
              ? recommendation.capabilities.join("、")
              : "未声明"}
          </p>
        </div>
      ) : null}

      {view.hints.map((hint, index) => (
        <p key={`${index}-${hint}`} className="tool-memory-meta">
          {hint}
        </p>
      ))}

      {showExample ? (
        <>
          <button type="button" className="tool-btn" onClick={() => onExample(exampleText)}>
            {exampleText}
          </button>
          <div className="tool-onboarding-loop" aria-label="闭环提示">
            <p>先这样试一次：</p>
            <p>1 挑一条经验，看看别人是怎么做的</p>
            <p>2 真的试过，点「我试过」记一笔</p>
            <p>3 想回一句话，点「生成反馈文本」</p>
          </div>
        </>
      ) : null}

      <div className="tool-drawer-actions">
        <button type="button" className="tool-btn primary" onClick={onboarding.next}>
          {view.step === "recommend" && !recommendation ? "完成" : "下一步"}
        </button>
        <button type="button" className="tool-btn" onClick={onboarding.skip}>
          跳过
        </button>
      </div>
    </section>
  );
}
