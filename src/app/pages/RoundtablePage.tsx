import { ExperienceList } from "../ExperienceList";
import { Avatar, ModeTag, shortText } from "../common";
import { Icon } from "../Icon";
import type { WorkbenchPageProps } from "../pageProps";

export function RoundtablePage({ data, actions }: WorkbenchPageProps) {
  const { workspace, detail, state } = data;
  const table = workspace.table;
  const draft = state?.table.draft ?? true;
  const favorite = state?.favorite ?? false;
  const granted = state?.grantedCapabilities ?? [];
  const cards = table.seats.flatMap((seat) => seat.cards);

  if (!detail) {
    return (
      <div className="page on">
        <div className="canvas">
          <p className="empty-note">这张桌暂时不可用。</p>
        </div>
      </div>
    );
  }

  return (
    <div className="page on">
      <div className="canvas">
        <header className="round-head">
          <div>
            <p className="eyebrow">{table.topic.primary} / 圆桌 · {table.period.edition}</p>
            <h1>{table.title}</h1>
            <div className="byline">
              <Avatar name={table.curator.display} />
              <strong>{table.curator.display}</strong>
              <span>{table.curator.role}</span>
              <span className="tag blue">{table.seats.length} 位答主</span>
              {draft ? <span className="tag amber">AI 起草，未经桌主确认</span> : <span className="tag green">已确认</span>}
            </div>
            <div className="round-meta">
              <span><strong>{table.seats.length}</strong> 席位</span>
              <span><strong>{cards.length}</strong> 条依据</span>
              <span><strong>{table.disagreements.length}</strong> 处分歧</span>
              <span><strong>{state?.favorite ? "已收藏" : "未收藏"}</strong> 不授予权限</span>
              <span>{workspace.snapshotNote}</span>
            </div>
            <p className="round-summary">{detail.firstScreen.summary}。{draft ? "请先核对来源，再决定是否确认。" : "这张桌已确认，仍可逐项决定是否启用。"}</p>
          </div>
          <aside className="round-aside">
            <div className="aside-title">先做决定</div>
            <p>确认、收藏、启用是三个动作。收藏不授权；这张桌当前未声明任何工具或权限。</p>
            <div className="actions">
              {draft ? <button type="button" className="btn primary" onClick={actions.confirm}>确认这张桌</button> : null}
              <button type="button" className="btn" disabled={draft} onClick={actions.toggleFavorite}>
                {favorite ? "取消收藏" : "收藏"}
              </button>
              <button type="button" className="btn subtle" disabled={draft} onClick={actions.enable}>启用（仅步骤）</button>
            </div>
            <div className="meta round-granted">
              <span className="tag green">已授予：{granted.length > 0 ? granted.join("、") : "无"}</span>
              <span className="tag amber">未连接 · 仅步骤</span>
            </div>
            {data.notice ? <p className="notice" role="status">{data.notice}</p> : null}
          </aside>
        </header>

        <div className="round-body">
          <main>
            <section className="round-section" id="scopes">
              <h2>讨论范围</h2>
              <div className="scope-list">
                {table.seats.map((seat) => (
                  <div className="scope-row" key={seat.seat_id}>
                    <span>{seat.scope}</span>
                    <span className="meta">{seat.applies_to.versions ?? "条件未说明"}</span>
                  </div>
                ))}
              </div>
            </section>

            <section className="round-section" id="consensus">
              <h2>共识</h2>
              {detail.sections.find((section) => section.kind === "consensus")?.kind === "consensus" ? (
                (() => {
                  const section = detail.sections.find((item) => item.kind === "consensus");
                  if (!section || section.kind !== "consensus") return null;
                  return section.items.length > 0 ? (
                    <div className="consensus">
                      {section.items.map((item) => (
                        <article key={item.statement}>
                          <h3>{item.statement}</h3>
                          <p>{item.supporterCount} 席支持 · {item.sourceCount} 条来源</p>
                        </article>
                      ))}
                    </div>
                  ) : (
                    <p className="empty-note">这张桌暂无共识。单席位结论不会被标成共识。</p>
                  );
                })()
              ) : null}
            </section>

            <section className="round-section" id="conflicts">
              <h2>分歧与版本</h2>
              {table.disagreements.length === 0 ? (
                <p className="empty-note">这桌暂无分歧；也不代表已有的经验就是定论。</p>
              ) : (
                table.disagreements.map((item) => (
                  <article className="conflict" key={item.question}>
                    <div className="conflict-head">
                      <Icon name="info" />
                      <h3>{item.question}</h3>
                    </div>
                    <p>只记录立场与适用条件，不替你裁决谁对谁错。</p>
                    <div className="positions">
                      {item.positions.map((position) => (
                        <div className="position" key={position.seat_id}>
                          <strong>{position.stance}</strong>
                          <p>{position.condition}</p>
                        </div>
                      ))}
                    </div>
                  </article>
                ))
              )}
            </section>

            <section className="round-section" id="seats">
              <h2>答主与依据</h2>
              {table.seats.map((seat, index) => (
                <article className="claim" key={seat.seat_id}>
                  <div className="claim-number">{String(index + 1).padStart(2, "0")}</div>
                  <div>
                    <h3>{seat.scope}</h3>
                    <div className="byline">
                      <Avatar name={seat.author?.display ?? "作者信息不可用"} />
                      <strong>{seat.author?.display ?? "作者信息不可用"}</strong>
                      <span>{seat.applies_to.versions ?? "条件未说明"}</span>
                      <span className="tag">未取得答主本人确认</span>
                    </div>
                    {seat.cards.map((card) => (
                      <div className="claim-quote-wrap" key={card.card_id}>
                        <blockquote className="claim-quote">{shortText(card.claim, 320)}</blockquote>
                        <div className="meta">
                          <ModeTag mode={card.source.mode} />
                          <span>{card.source.answered_at ?? "时间未知"}</span>
                          <span>获取 {card.source.fetched_at.slice(0, 10)}</span>
                          <span>{card.conditions.length > 0 ? card.conditions.join("；") : "条件未说明"}</span>
                          {card.note ? <span className="tag amber">我的笔记</span> : null}
                          <a className="link-btn" href={card.source.answer_ref} target="_blank" rel="noreferrer">
                            查看原文
                          </a>
                        </div>
                      </div>
                    ))}
                  </div>
                </article>
              ))}
            </section>

            <section className="round-section" id="capabilities">
              <h2>能力与权限</h2>
              <div className="permission">
                <Icon name="shield" />
                <div>
                  <strong>工具：{table.capabilities.tools.length > 0 ? table.capabilities.tools.join("、") : "未声明"}</strong>
                  <p>权限：{table.capabilities.permissions.length > 0 ? table.capabilities.permissions.join("、") : "未声明"}；{table.capabilities.notes}</p>
                  <p>收藏不授予权限；启用只按桌主声明授予，逐项可拒绝。</p>
                </div>
              </div>
            </section>

            <section className="round-section" id="experience">
              <h2>快捷反馈与经验整理</h2>
              <ExperienceList
                workspace={workspace}
                initialFeedback={data.feedback}
                initialDraft={data.draft}
                onFeedbackChange={actions.feedbackChanged}
                onDraftChange={actions.draftChanged}
              />
            </section>

            <section className="round-section" id="history">
              <h2>编辑记录</h2>
              {table.changelog.length === 0 ? (
                <p className="empty-note">暂无编辑记录。</p>
              ) : (
                table.changelog.map((entry) => (
                  <div className="history" key={`${entry.at}-${entry.by}`}>
                    <time>{entry.at}</time>
                    {entry.by}：{entry.change}
                  </div>
                ))
              )}
            </section>
          </main>

          <aside className="round-nav" aria-label="圆桌页内导航">
            <div className="aside-title">这张桌</div>
            <a href="#scopes">01 讨论范围</a>
            <a href="#consensus">02 共识</a>
            <a href="#conflicts">03 分歧与版本</a>
            <a href="#seats">04 答主与依据</a>
            <a href="#capabilities">05 能力与权限</a>
            <a href="#experience">06 快捷反馈</a>
            <a href="#history">07 编辑记录</a>
            <div className="aside-block">
              <div className="aside-title">为什么看到它</div>
              <p>来自项目内人工核对快照，不依据热度、评分或下载量。快照不显示为实时。</p>
              <button type="button" className="link-btn" onClick={() => actions.navigate("discover")}>
                查看来源说明 →
              </button>
            </div>
          </aside>
        </div>
      </div>
    </div>
  );
}
