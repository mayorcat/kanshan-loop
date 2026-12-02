import { useState } from "react";

import {
  createFeedbackStore,
  renderFeedbackText,
  type FeedbackCard,
  type FeedbackSnapshot,
  type PracticeResult
} from "../experience/feedback";
import {
  createAnswerDraft,
  toMarkdown
} from "../experience/draft";
import type { ExperienceCardView } from "../experience";
import type { DemoWorkspace } from "./workspace";
import {
  browserWorkspaceStorage,
  updateWorkspaceState,
  type WorkspacePatch
} from "./workspaceStorage";
import "./experience.css";

const MODE_LABELS = { live: "实时", snapshot: "快照", "user-url": "用户提供" } as const;
const KIND_LABELS = {
  experience: "经验",
  partial: "部分要素",
  overview: "概述",
  unconfirmed: "未确认支持"
} as const;
const RESULT_LABELS: Record<PracticeResult, string> = {
  useful: "有用",
  partial: "部分有效",
  not_useful: "没有解决问题"
};

function claimText(card: ExperienceCardView): string {
  const text = card.original.text ?? card.overview.text ?? "概述";
  return text.length > 300 ? `${text.slice(0, 300)}…` : text;
}

function conditionsText(card: ExperienceCardView): string {
  return card.conditions.kind === "stated" && card.conditions.items.length > 0
    ? card.conditions.items.join("；")
    : "条件未说明";
}

function authorText(card: ExperienceCardView): string {
  return card.author.kind === "known" ? card.author.name : card.author.label;
}

function feedbackCard(card: ExperienceCardView, cardId: string): FeedbackCard {
  return {
    cardId,
    claim: claimText(card),
    conditions:
      card.conditions.kind === "stated" ? card.conditions.items : [],
    authorDisplay: authorText(card),
    sourceUrl: card.canonicalUrl ?? ""
  };
}

interface ExperienceListProps {
  readonly workspace: DemoWorkspace;
  readonly initialFeedback: FeedbackSnapshot;
  readonly initialDraft: string | null;
  readonly onFeedbackChange?: (snapshot: FeedbackSnapshot) => void;
  readonly onDraftChange?: (draft: string | null) => void;
}

function persist(patch: WorkspacePatch): boolean {
  const storage = browserWorkspaceStorage();
  return storage ? updateWorkspaceState(storage, patch) : false;
}

export function ExperienceList({
  workspace,
  initialFeedback,
  initialDraft,
  onFeedbackChange,
  onDraftChange
}: ExperienceListProps) {
  const [feedbackStore] = useState(() =>
    createFeedbackStore({ snapshot: initialFeedback })
  );
  const [selected, setSelected] = useState<number | null>(null);
  const [result, setResult] = useState<PracticeResult>("useful");
  const [environment, setEnvironment] = useState("");
  const [cost, setCost] = useState("");
  const [practiced, setPracticed] = useState(false);
  const [notice, setNotice] = useState("");
  const [draft, setDraft] = useState<string | null>(initialDraft);
  const [revision, setRevision] = useState(0);

  const cardId = (index: number) => `demo-card-${index + 1}`;

  const submit = (index: number) => {
    const card = workspace.experiences[index];
    if (!card) return;
    if (!practiced) {
      setNotice("请先确认你已按步骤实际试过，且操作没有失败。");
      return;
    }
    const id = cardId(index);
    feedbackStore.submit({
      userId: "local-default",
      cardId: id,
      taskStatus: "SUCCEEDED",
      usedCardIds: [id],
      result,
      environment: environment.trim() || null,
      cost: cost.trim() || null
    });
    const snapshot = feedbackStore.snapshot();
    const stored = persist({ feedback: snapshot });
    onFeedbackChange?.(snapshot);
    setNotice(
      `实践记录已保存在本机；环境与成本可留空。${stored ? "" : "本次状态未能保存。"}`
    );
    setSelected(null);
    setPracticed(false);
    setRevision(revision + 1);
  };

  const favorite = () => {
    const changed = workspace.store.favorite(workspace.table.id);
    setNotice(
      changed
        ? "提示已收藏。收藏不会授予任何执行权限。"
        : "草稿桌确认后才能收藏。"
    );
    setRevision(revision + 1);
  };

  const write = (index: number) => {
    const card = workspace.experiences[index];
    if (!card) return;
    const id = cardId(index);
    const feedback = feedbackStore.listByCard(id)[0];
    if (!feedback) {
      setNotice("先提交「我试过」，再整理回答草稿。");
      return;
    }
    if (!card.canonicalUrl) {
      setNotice("缺少原文链接，不能生成可核验引用。");
      return;
    }
    try {
      const answer = createAnswerDraft({
        question: `「${claimText(card)}」这条经验怎么用？`,
        background: `来源：${authorText(card)} · ${MODE_LABELS[card.mode]}；原文与获取时间见引用。`,
        attempted: "按经验卡步骤实际尝试。",
        approach: claimText(card),
        result: `${RESULT_LABELS[feedback.result]}${feedback.environment ? `；环境：${feedback.environment}` : ""}${feedback.cost ? `；成本：${feedback.cost}` : ""}`,
        citations: [
          {
            authorDisplay: authorText(card),
            url: card.canonicalUrl,
            usedIn: ["result"]
          }
        ]
      });
      const markdown = toMarkdown(answer);
      setDraft(markdown);
      onDraftChange?.(markdown);
      const stored = persist({ draft: markdown });
      setNotice(
        `草稿已保存在本机；发布由你核对后自行完成。${stored ? "" : "本次状态未能保存。"}`
      );
    } catch {
      setNotice("当前来源缺少可核验作者或 https 原文，不能生成草稿。");
    }
  };

  const copy = () => {
    if (!draft) return;
    const clipboard = navigator.clipboard;
    if (!clipboard) {
      setNotice("当前环境不支持一键复制，请手动选择文本。");
      return;
    }
    void clipboard.writeText(draft).then(
      () => setNotice("草稿已复制。请核对后自行发布。"),
      () => setNotice("复制失败，请手动选择文本。")
    );
  };

  return (
    <section className="experience-list" data-revision={revision}>
      <p className="section-note">
        只记录你实际试过的结果；收藏是记住，不等于授权。草稿只保存在本机，由你核对后自行发布。
      </p>
      {workspace.experiences.map((card, index) => {
        const id = cardId(index);
        const feedback = feedbackStore.listByCard(id)[0];
        return (
          <article className="experience-card" key={`${card.canonicalUrl ?? "missing"}-${index}`}>
            <div className="experience-head">
              <strong>{authorText(card)}</strong>
              <div className="experience-badges">
                <span>{MODE_LABELS[card.mode]}</span>
                <span>{KIND_LABELS[card.kind]}</span>
                <span>{card.time.label}</span>
                <span>{conditionsText(card)}</span>
              </div>
            </div>
            <p className="experience-original">{claimText(card)}</p>
            {card.canonicalUrl ? (
              <a href={card.canonicalUrl} target="_blank" rel="noreferrer">打开原文</a>
            ) : <span className="muted">原文链接不可用</span>}
            {feedback ? (
              <p className="notice" role="status">
                {renderFeedbackText(feedback, feedbackCard(card, id))}
              </p>
            ) : null}
            <div className="experience-actions">
              <button type="button" className="btn small" onClick={favorite}>收藏提示</button>
              <button type="button" className="btn small" onClick={() => setSelected(index)}>我试过</button>
              <button type="button" className="btn small" onClick={() => write(index)} disabled={!feedback || !card.canonicalUrl}>
                写经验
              </button>
            </div>
            {selected === index ? (
              <form
                className="experience-form"
                onSubmit={(event) => {
                  event.preventDefault();
                  submit(index);
                }}
              >
                <label>
                  结果
                  <select value={result} onChange={(event) => setResult(event.target.value as PracticeResult)}>
                    <option value="useful">有用</option>
                    <option value="partial">部分有效</option>
                    <option value="not_useful">没有解决问题</option>
                  </select>
                </label>
                <label>
                  环境（可留空）
                  <input type="text" value={environment} onChange={(event) => setEnvironment(event.target.value)} />
                </label>
                <label>
                  成本（可留空）
                  <input type="text" value={cost} onChange={(event) => setCost(event.target.value)} />
                </label>
                <label>
                  <input type="checkbox" checked={practiced} onChange={(event) => setPracticed(event.target.checked)} />
                  我已按步骤实际试过，且操作没有失败
                </label>
                <button type="submit" className="btn primary small">保存实践记录</button>
              </form>
            ) : null}
          </article>
        );
      })}
      {draft ? (
        <div className="experience-form">
          <strong>本地回答草稿 · 看山整理，请核对后发布</strong>
          <p className="draft-note">六段已生成。可直接编辑；草稿保存在本机，系统不会自动发布、评论或私信。</p>
          <textarea
            value={draft}
            aria-label="回答草稿"
            onChange={(event) => {
              const value = event.target.value;
              setDraft(value);
              onDraftChange?.(value);
              persist({ draft: value });
            }}
          />
          <button type="button" className="btn small" onClick={copy}>复制草稿</button>
        </div>
      ) : null}
      {notice ? <p className="notice" role="status">{notice}</p> : null}
    </section>
  );
}
