import { useEffect, useState, type ReactNode } from "react";

import { resolveCharacterPresentation } from "../shell/character";
import type { DetailSection } from "../roundtable/detail";
import type { FeedbackSnapshot } from "../experience/feedback";
import { ExperienceList } from "./ExperienceList";
import {
  buildDemoDetail,
  createDemoWorkspace,
  sampleQuestion,
  type DemoWorkspace
} from "./workspace";
import {
  DEFAULT_WORKSPACE_STATE,
  browserWorkspaceStorage,
  loadWorkspaceState,
  updateWorkspaceState
} from "./workspaceStorage";
import "./workbench.css";

const SOURCE_LABELS = {
  live: "实时",
  snapshot: "快照",
  "user-url": "用户提供"
} as const;

function SourceBadge({ mode }: { readonly mode: keyof typeof SOURCE_LABELS }) {
  return <span className={`source source-${mode}`}>{SOURCE_LABELS[mode]}</span>;
}

function renderSection(section: DetailSection): ReactNode {
  switch (section.kind) {
    case "header":
      return (
        <header className="panel header-panel">
          <div className="eyebrow">圆桌 · {section.edition}</div>
          <h2>{section.title}</h2>
          <p>{section.summary}</p>
          {section.draftLabel ? <span className="draft-badge">{section.draftLabel}</span> : null}
        </header>
      );
    case "metrics":
      return (
        <section className="metrics" aria-label="数据条">
          <div><strong>{section.participantCount}</strong><span>席位</span></div>
          <div><strong>{section.usefulCount}</strong><span>实践有效</span></div>
          <div><strong>{section.notUsefulCount}</strong><span>实践无效</span></div>
          <div><strong>{section.favorite ? "已收藏" : "未收藏"}</strong><span>收藏不授权</span></div>
        </section>
      );
    case "curator":
      return (
        <p className="curator">
          桌主：{section.display} · {section.role}
          {section.verified ? " · 已核验" : " · 未核验"}
        </p>
      );
    case "scopes":
      return (
        <section className="panel">
          <h3>讨论范围</h3>
          <ul>{section.items.map((item) => <li key={item.seat_id}>{item.scope}</li>)}</ul>
        </section>
      );
    case "consensus":
      return (
        <section className="panel">
          <h3>共识</h3>
          {section.items.length === 0 ? <p className="muted">这张桌暂无共识。</p> : (
            <ul>{section.items.map((item) => (
              <li key={item.statement}>{item.statement}（{item.supporterCount} 席支持）</li>
            ))}</ul>
          )}
        </section>
      );
    case "disagreements":
      return (
        <section className="panel">
          <h3>分歧 · {section.count}</h3>
          {section.items.length === 0 ? <p className="muted">{section.emptyText ?? "这桌暂无分歧"}</p> : (
            section.items.map((item) => (
              <article key={item.question}>
                <h4>{item.question}</h4>
                {item.positions.map((position) => (
                  <p key={position.seat_id}>{position.stance}；条件：{position.condition}</p>
                ))}
              </article>
            ))
          )}
        </section>
      );
    case "seats":
      return (
        <section className="panel">
          <h3>席位 · {section.items.length}</h3>
          {section.items.map((seat) => (
            <article className="seat" key={seat.seat_id}>
              <div className="seat-title">
                <strong>{seat.authorDisplay}</strong>
                <span>{seat.versionsLabel}</span>
              </div>
              <div className="chips">
                {seat.badges.map((badge) => <span key={badge}>{badge}</span>)}
                {seat.cards.map((card) => (
                  <section className="seat-card" key={card.card_id}>
                    <p>{card.claim.length > 180 ? `${card.claim.slice(0, 180)}…` : card.claim}</p>
                    <div className="seat-meta">
                      <SourceBadge mode={card.source.mode} />
                      <span>{card.source.answered_at ?? "时间未知"}</span>
                      <span>获取 {card.source.fetched_at.slice(0, 10)}</span>
                      {card.noteLabel ? <span>{card.noteLabel}</span> : null}
                    </div>
                  </section>
                ))}
              </div>
            </article>
          ))}
        </section>
      );
    case "capabilities":
      return (
        <section className="panel">
          <h3>能力与权限</h3>
          <p>工具：{section.tools.length > 0 ? section.tools.join("、") : "未声明"}</p>
          <p>权限：{section.permissions.length > 0 ? section.permissions.join("、") : "未声明"}</p>
          <p className="muted">{section.notes}</p>
        </section>
      );
    case "changelog":
      return (
        <section className="panel">
          <h3>编辑记录</h3>
          {section.items.length === 0 ? <p className="muted">暂无编辑记录。</p> : (
            <ul>{section.items.map((item) => <li key={`${item.at}-${item.by}`}>{item.at}：{item.change}</li>)}</ul>
          )}
        </section>
      );
  }
}

interface LoadedWorkspace {
  readonly workspace: DemoWorkspace;
  readonly initialFeedback: FeedbackSnapshot;
  readonly initialDraft: string | null;
}

function persistWorkspace(patch: {
  confirmed?: boolean;
  favorite?: boolean;
}): boolean {
  const storage = browserWorkspaceStorage();
  return storage ? updateWorkspaceState(storage, patch) : false;
}

export function Workbench() {
  const [loaded, setLoaded] = useState<LoadedWorkspace | null>(null);
  const [revision, setRevision] = useState(0);
  const [notice, setNotice] = useState<string | null>(null);
  const [asked, setAsked] = useState<string | null>(null);
  const reducedMotion = window.matchMedia?.("(prefers-reduced-motion: reduce)").matches ?? false;

  useEffect(() => {
    let active = true;
    const storage = browserWorkspaceStorage();
    const saved = storage ? loadWorkspaceState(storage) : DEFAULT_WORKSPACE_STATE;
    void createDemoWorkspace().then((workspace) => {
      if (saved.confirmed) {
        workspace.store.confirm(workspace.table.id);
      }
      if (saved.favorite) {
        workspace.store.favorite(workspace.table.id);
      }
      if (active) {
        setLoaded({
          workspace,
          initialFeedback: saved.feedback,
          initialDraft: saved.draft
        });
      }
    });
    return () => {
      active = false;
    };
  }, []);

  if (!loaded) {
    return <main className="loading">正在整理核对过的经验…</main>;
  }

  const { workspace, initialFeedback, initialDraft } = loaded;
  const detail = buildDemoDetail(workspace);
  const state = workspace.store.state(workspace.table.id);
  const draft = state?.table.draft ?? true;
  const favorite = state?.favorite ?? false;
  const granted = state?.grantedCapabilities ?? [];
  const character = resolveCharacterPresentation("idle", reducedMotion);

  const refresh = (message: string) => {
    setNotice(message);
    setRevision(revision + 1);
  };

  const confirm = () => {
    workspace.store.confirm(workspace.table.id);
    const stored = persistWorkspace({ confirmed: true });
    refresh(
      `已确认这张桌。收藏仍不会授予任何执行权限。${stored ? "" : "；本次状态未能保存。"}`
    );
  };
  const toggleFavorite = () => {
    const changed = favorite
      ? workspace.store.unfavorite(workspace.table.id)
      : workspace.store.favorite(workspace.table.id);
    if (!changed) {
      refresh("草稿桌确认后才能收藏。");
      return;
    }
    const stored = persistWorkspace({
      confirmed: state ? !state.table.draft : false,
      favorite: !favorite
    });
    refresh(`收藏已更新；收藏不授予工具或权限。${stored ? "" : "本次状态未能保存。"}`);
  };
  const enable = () => {
    const result = workspace.store.enable(workspace.table.id, []);
    refresh(
      result.ok
        ? result.granted.length === 0
          ? "已启用。这张桌未声明工具或权限，仅提供步骤。"
          : `已启用：${result.granted.join("、")}`
        : "启用失败：请先确认草稿，并检查声明能力。"
    );
  };

  return (
    <main className="workbench" data-revision={revision}>
      <header className="topbar">
        <div>
          <div className="brand">看山·共进</div>
          <h1>把答主的经验，放到手边</h1>
        </div>
        <div className="top-meta">
          <span className="snapshot-note">{workspace.snapshotNote}</span>
          <span className="offline-note">实时问答未连接 · 先看已核对快照</span>
        </div>
      </header>

      <div className="layout">
        <aside className="assistant">
          <img src={character.source} alt="" className="assistant-image" />
          <strong>{character.label}</strong>
          <p>我在桌边。先一起核对这桌经验，再决定要不要做。</p>
          <button type="button" className="sample" onClick={() => setAsked(sampleQuestion(workspace))}>
            用一个示例问题开始
          </button>
          {asked ? <p className="notice">已放入提问：{asked}<br />实时问答未连接，不伪造回答。</p> : null}
          <div className="capability-card">
            <strong>Blender</strong>
            <span>未连接 · 仅步骤</span>
            <p>不显示执行按钮，也不声称已经完成本机操作。</p>
          </div>
        </aside>

        <section className="content">
          <div className="actions" aria-label="圆桌操作">
            {draft ? <button type="button" onClick={confirm}>确认这张桌</button> : null}
            <button type="button" onClick={toggleFavorite} disabled={draft}>
              {favorite ? "取消收藏" : "收藏"}
            </button>
            <button type="button" onClick={enable} disabled={draft}>启用（仅步骤）</button>
            <span className="granted">已授予：{granted.length > 0 ? granted.join("、") : "无"}</span>
          </div>
          {notice ? <p className="notice" role="status">{notice}</p> : null}
          {detail ? detail.sections.map((section) => (
            <div key={section.kind}>{renderSection(section)}</div>
          )) : <p className="notice">这张桌暂时不可用。</p>}
          <ExperienceList
            workspace={workspace}
            initialFeedback={initialFeedback}
            initialDraft={initialDraft}
          />
        </section>
      </div>
    </main>
  );
}
