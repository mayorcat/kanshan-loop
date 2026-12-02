import { resolveCharacterPresentation } from "../../shell/character";
import { Avatar, ModeTag, shortText } from "../common";
import { Icon } from "../Icon";
import type { WorkbenchPageProps } from "../pageProps";

const WEEKDAYS = ["星期日", "星期一", "星期二", "星期三", "星期四", "星期五", "星期六"];

function todayLabel(): string {
  const now = new Date();
  return `${now.getMonth() + 1} 月 ${now.getDate()} 日 · ${WEEKDAYS[now.getDay()]}`;
}

export function TodayPage({ data, actions }: WorkbenchPageProps) {
  const { workspace, state } = data;
  const table = workspace.table;
  const draft = state?.table.draft ?? true;
  const favorite = state?.favorite ?? false;
  const granted = state?.grantedCapabilities ?? [];
  const cards = table.seats.flatMap((seat) => seat.cards);
  const reducedMotion =
    window.matchMedia?.("(prefers-reduced-motion: reduce)").matches ?? false;
  const pet = resolveCharacterPresentation("idle", reducedMotion);
  const firstExperience = workspace.experiences[0];

  return (
    <div className="page on">
      <div className="canvas">
        <div className="today-hero">
          <p className="date-line">{todayLabel()}</p>
          <h1>接着做，<br />不必从头说起。</h1>
          <p className="page-desc">只呈现与你确认过的项目、关注与收藏有关的事。这里没有热度排行，也没有替你裁决。</p>
        </div>

        <div className="today-grid">
          <section aria-label="继续当前圆桌">
            <div className="continue">
              <div className="meta">
                <span className="tag blue">继续上次</span>
                <span>{workspace.snapshotNote}</span>
              </div>
              <h2>{table.title}</h2>
              <p className="summary">
                {table.seats.length} 位答主、{cards.length} 条依据。草稿标为「AI 起草，未经桌主确认」，先核对来源，再决定要不要启用。
              </p>
              <div className="steps-inline">
                <span className="done"><Icon name="check" /> 找到快照</span>
                <Icon name="arrow" />
                <span className="done"><Icon name="check" /> 核对来源</span>
                <Icon name="arrow" />
                <span className="active">{draft ? "03 确认圆桌" : "03 查看能力"}</span>
              </div>
              <div className="actions">
                {draft ? (
                  <button type="button" className="btn primary" onClick={actions.confirm}>
                    确认这张桌
                  </button>
                ) : (
                  <button type="button" className="btn primary" onClick={() => actions.navigate("roundtable")}>
                    回到执行单
                  </button>
                )}
                <button type="button" className="btn" onClick={() => actions.navigate("chat")}>
                  查看对话
                </button>
                <span className="tag">{favorite ? "已收藏" : "未收藏"}</span>
                {!draft ? <span className="tag green">已授予：{granted.length > 0 ? granted.join("、") : "无"}</span> : null}
              </div>
            </div>

            {data.notice ? <p className="notice" role="status">{data.notice}</p> : null}

            <section className="section">
              <div className="section-head">
                <h2>与你有关的更新</h2>
                <span>来自这张桌的快照依据，不依据热度</span>
                <button type="button" className="link-btn right" onClick={() => actions.navigate("roundtable")}>
                  进入圆桌 →
                </button>
              </div>
              <ul className="signal-list">
                {table.seats.map((seat, index) => {
                  const card = seat.cards[0];
                  return (
                    <li key={seat.seat_id}>
                      <button type="button" className="signal" onClick={() => actions.navigate("roundtable")}>
                        <span className="signal-index">{String(index + 1).padStart(2, "0")}</span>
                        <span>
                          <span className="signal-title">{seat.scope}</span>
                          <span className="signal-desc">
                            {card ? shortText(card.claim, 120) : "这条席位暂无摘录"}
                          </span>
                          <span className="meta signal-meta">
                            <Avatar name={seat.author?.display ?? "作者信息不可用"} />
                            <span>{seat.author?.display ?? "作者信息不可用"}</span>
                            <span>{seat.applies_to.versions ?? "条件未说明"}</span>
                            {card ? <ModeTag mode={card.source.mode} /> : null}
                          </span>
                        </span>
                        <Icon name="arrow" className="signal-arrow" />
                      </button>
                    </li>
                  );
                })}
              </ul>
            </section>
          </section>

          <aside className="today-aside" aria-label="看山状态">
            <img className="pet-large" src={pet.source} alt="" />
            <h3>我在，没乱动。</h3>
            <p>
              这张桌来自 {workspace.snapshotNote.slice(0, 20)}。实时问答未连接，我不会假装回答，也不会声称已经操作了 Blender。
            </p>
            <button type="button" className="link-btn" onClick={() => actions.navigate("chat")}>
              跟看山说一句 →
            </button>
            <div className="aside-block">
              <div className="aside-title">今天的状态</div>
              <div className="context-list">
                <div className="context-item"><Icon name="table" /><span>1 张圆桌 · {draft ? "待确认" : "已确认"}</span></div>
                <div className="context-item"><Icon name="bookmark" /><span>{favorite ? "已收藏，不授予权限" : "尚未收藏"}</span></div>
                <div className="context-item"><Icon name="shield" /><span>Blender 未连接 · 仅步骤</span></div>
              </div>
            </div>
            {firstExperience?.canOpenOriginal ? (
              <div className="aside-block">
                <div className="aside-title">一张经验便签</div>
                <blockquote className="aside-quote">
                  {firstExperience.original.text
                    ? shortText(firstExperience.original.text, 110)
                    : "概述无法回溯到原文，已降级展示。"}
                </blockquote>
                <p className="meta">
                  <span>{firstExperience.author.kind === "known" ? firstExperience.author.name : "作者信息不可用"}</span>
                  <span>{firstExperience.time.label}</span>
                  <ModeTag mode={firstExperience.mode} />
                </p>
              </div>
            ) : null}
          </aside>
        </div>
      </div>
    </div>
  );
}
