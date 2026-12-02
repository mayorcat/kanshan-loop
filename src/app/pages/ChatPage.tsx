import { resolveCharacterPresentation, FALLBACK_IMAGE } from "../../shell/character";
import { sampleQuestion } from "../workspace";
import { Avatar, ModeTag, shortText } from "../common";
import type { WorkbenchPageProps } from "../pageProps";

export function ChatPage({ data, actions }: WorkbenchPageProps) {
  const { workspace } = data;
  const reducedMotion =
    window.matchMedia?.("(prefers-reduced-motion: reduce)").matches ?? false;
  const pet = resolveCharacterPresentation("idle", reducedMotion);
  const firstSeat = workspace.table.seats[0];
  const firstCard = firstSeat?.cards[0];
  const firstExperience = workspace.experiences[0];

  return (
    <div className="page on">
      <div className="canvas chat-page">
        <header className="chat-head">
          <p className="eyebrow">SESSION / 本地会话</p>
          <h1>把问题说清楚，再决定动不动手。</h1>
          <div className="meta">
            <span className="tag amber">实时问答未连接</span>
            <span>仅使用一张人工核对快照</span>
            <span>不伪造回答</span>
          </div>
        </header>

        <div className="thread">
          <article className="message">
            <img className="message-mark" src={FALLBACK_IMAGE} alt="" />
            <div>
              <div className="message-author">看山 · 本地摘要，未调用模型</div>
              <div className="message-body">
                这张桌收录了 {workspace.table.seats.length} 位答主对「{workspace.table.topic.primary}」的做法。
                实时的问答通道还没接通，所以我先把能核对的部分放在这里，不替你把摘要说成答主原文。
              </div>
            </div>
          </article>

          {firstSeat && firstCard ? (
            <section className="source-card" aria-label="经验来源">
              <div className="byline">
                <Avatar name={firstSeat.author?.display ?? "作者信息不可用"} />
                <strong>{firstSeat.author?.display ?? "作者信息不可用"}</strong>
                <span className="tag">{firstSeat.applies_to.versions ?? "条件未说明"}</span>
                <span>{firstCard.source.answered_at ?? "时间未知"}</span>
                <ModeTag mode={firstCard.source.mode} />
              </div>
              <blockquote>{shortText(firstCard.claim, 260)}</blockquote>
              <div className="source-label">
                答主原文摘录 · {firstSeat.applies_to.software} · {firstSeat.applies_to.versions ?? "条件未说明"} · 来自快照，非实时检索
              </div>
              {firstExperience?.canOpenOriginal && firstExperience.canonicalUrl ? (
                <div className="actions">
                  <a className="link-btn" href={firstExperience.canonicalUrl} target="_blank" rel="noreferrer">
                    查看原回答与获取时间
                  </a>
                </div>
              ) : null}
            </section>
          ) : null}

          <article className="message empty-chat-note">
            <img className="message-mark" src={pet.source} alt="" />
            <div>
              <div className="message-author">看山 · 降级说明</div>
              <div className="message-body">
                实时模型和知乎检索均未接入。你可以先查看圆桌里的完整依据，或把自己的问题留到本地下一次接入。
                不会出现“已连接”或“执行成功”的假状态。
              </div>
              <div className="actions">
                <button type="button" className="btn primary" onClick={() => actions.navigate("roundtable")}>
                  查看这张桌
                </button>
                <button type="button" className="btn" onClick={() => actions.navigate("discover")}>
                  去找来源
                </button>
              </div>
            </div>
          </article>
        </div>

        <div className="composer-wrap">
          <div className="composer">
            <label htmlFor="local-question">实时发送未连接 · 这里是本地示例问题</label>
            <div className="composer-row">
              <textarea id="local-question" readOnly value={sampleQuestion(workspace)} />
              <button type="button" className="btn primary" disabled>发送</button>
            </div>
            <div className="composer-bottom">
              <span className="tag amber">未连接</span>
              <span className="composer-hint">不会发送到模型，不会产生费用</span>
            </div>
          </div>
        </div>
      </div>
    </div>
  );
}
