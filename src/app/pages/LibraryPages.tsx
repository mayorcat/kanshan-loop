import { useState } from "react";
import { Avatar, ModeTag, shortText } from "../common";
import { Icon } from "../Icon";
import type { WorkbenchPageProps } from "../pageProps";

function matchesQuery(needle: string, data: WorkbenchPageProps["data"]): boolean {
  const query = needle.trim().toLowerCase();
  if (query.length === 0) return true;
  const table = data.workspace.table;
  const haystack = [
    table.title,
    table.topic.primary,
    ...table.topic.children,
    ...table.seats.map((seat) => `${seat.scope} ${seat.author?.display ?? ""}`),
    ...table.seats.flatMap((seat) => seat.cards.map((card) => card.claim))
  ]
    .join(" ")
    .toLowerCase();
  return query
    .split(/[^\p{L}\p{N}]+/u)
    .filter((token) => token.length >= 2)
    .some((token) => haystack.includes(token)) || haystack.includes(query);
}

export function DiscoverPage({ data, actions }: WorkbenchPageProps) {
  const table = data.workspace.table;
  const firstSeat = table.seats[0];
  const visible = matchesQuery(data.query, data);

  return (
    <div className="page on">
      <div className="canvas">
        <div className="page-head">
          <div>
            <p className="eyebrow">DISCOVER / 发现</p>
            <h1>好经验，不该只停在收藏夹。</h1>
            <p className="page-desc">按当前项目和人工核对快照找经验。每一次展示都有理由，不按热度排序。</p>
          </div>
        </div>
        <label className="search-hero" htmlFor="discover-search">
          <Icon name="search" />
          <input
            id="discover-search"
            value={data.query}
            placeholder="搜话题、问题，或一个小技巧…"
            onChange={(event) => actions.search(event.target.value)}
          />
        </label>

        <div className="discover-grid">
          <main>
            <section className="section">
              <div className="section-head">
                <h2>与「Blender」有关的依据</h2>
                <span>来自快照 · 不按热度排序</span>
              </div>
              {visible ? (
                <article className="feed-item on">
                  <div className="feed-top">
                    <div>
                      <div className="meta">
                        <span className="tag blue">圆桌</span>
                        <span>{table.topic.primary} · {table.period.edition}</span>
                        <ModeTag mode="snapshot" />
                      </div>
                      <button type="button" className="feed-title" onClick={() => actions.navigate("roundtable")}>
                        {table.title}
                      </button>
                      <p className="feed-desc">
                        {data.detail?.firstScreen.summary}。草稿标为「AI 起草，未经桌主确认」，原文链接与获取日期可回溯。
                      </p>
                    </div>
                  </div>
                  <div className="feed-bottom">
                    <div className="byline">
                      <Avatar name={firstSeat?.author?.display ?? "作者信息不可用"} />
                      <strong>{firstSeat?.author?.display ?? "作者信息不可用"}</strong>
                      <span>等 {table.seats.length} 位答主</span>
                      <span className="dot" />
                      <span>{table.disagreements.length} 处分歧</span>
                    </div>
                    <button type="button" className="btn small" onClick={() => actions.navigate("roundtable")}>
                      进入圆桌
                    </button>
                  </div>
                </article>
              ) : (
                <div className="empty-note">
                  <h3>没有找到与「{data.query}」匹配的经验。</h3>
                  <p>当前演示只有一张人工核对快照圆桌。换一个「Blender」「沿轴复制」等关键词试试。</p>
                </div>
              )}
            </section>

            <section className="section">
              <div className="section-head">
                <h2>这张桌里的三条依据</h2>
                <span>三条来自公开文章，均为快照</span>
              </div>
              {table.seats.map((seat) => {
                const card = seat.cards[0];
                if (!card) return null;
                return (
                  <article className="tip-row" key={seat.seat_id}>
                    <div>
                      <h3>{shortText(card.claim, 140)}</h3>
                      <p>{seat.applies_to.versions ?? "条件未说明"}；原文获取于 {card.source.fetched_at.slice(0, 10)}。</p>
                      <div className="meta">
                        <Avatar name={seat.author?.display ?? "作者信息不可用"} />
                        <span>{seat.author?.display ?? "作者信息不可用"}</span>
                        <span>{card.source.answered_at ?? "时间未知"}</span>
                        <ModeTag mode={card.source.mode} />
                      </div>
                    </div>
                    <button type="button" className="btn small" onClick={() => actions.navigate("roundtable")}>
                      看依据
                    </button>
                  </article>
                );
              })}
            </section>
          </main>

          <aside>
            <div className="aside-block">
              <div className="aside-title">这不是商店</div>
              <p>
                没有下载榜、评分和独立评论区。经验是否被看见，看来源、版本与真实实践；作者与原文始终可回溯。
              </p>
              <button type="button" className="link-btn" onClick={() => actions.navigate("topics")}>
                看看关注的话题 →
              </button>
            </div>
            <div className="aside-block">
              <div className="aside-title">当前数据边界</div>
              <p>只内置 3 条人工核对快照；实时知乎检索与模型问答未接通。不会伪造“刚刚搜到”的来源。</p>
            </div>
          </aside>
        </div>
      </div>
    </div>
  );
}

export function TopicsPage({ data, actions }: WorkbenchPageProps) {
  const table = data.workspace.table;
  const cards = table.seats.flatMap((seat) => seat.cards);

  return (
    <div className="page on">
      <div className="canvas">
        <div className="page-head">
          <div>
            <p className="eyebrow">TOPICS / 话题</p>
            <h1>关注一个方向，不是订阅噪音。</h1>
            <p className="page-desc">话题里有具体问题的圆桌，也有拿来就用的小提示。不够成桌，就如实留空。</p>
          </div>
        </div>
        <div className="topic-layout">
          <aside className="topic-index">
            <h2>Blender</h2>
            <p>建模、复制、材质与导出。只使用已核对快照；不读取当前窗口，不声称实时。</p>
            <button type="button" className="btn small" onClick={() => actions.navigate("roundtable")}>
              进入唯一圆桌
            </button>
            <div className="topic-stats">
              <div className="topic-stat"><strong>{table.seats.length}</strong><span>位答主</span></div>
              <div className="topic-stat"><strong>1</strong><span>张圆桌</span></div>
              <div className="topic-stat"><strong>{cards.length}</strong><span>条依据</span></div>
            </div>
          </aside>
          <main className="topic-content">
            <section className="section">
              <div className="section-head">
                <h2>不必开桌的小提示</h2>
                <span>单点经验，条件清楚即可</span>
              </div>
              {table.seats.map((seat) => {
                const card = seat.cards[0];
                if (!card) return null;
                return (
                  <article className="tip-row" key={seat.seat_id}>
                    <div>
                      <h3>{shortText(card.claim, 120)}</h3>
                      <p>{seat.scope}；{seat.applies_to.versions ?? "条件未说明"}。</p>
                      <div className="meta">
                        <Avatar name={seat.author?.display ?? "作者信息不可用"} />
                        <span>{seat.author?.display ?? "作者信息不可用"}</span>
                        <span>{card.source.answered_at ?? "时间未知"}</span>
                        <ModeTag mode={card.source.mode} />
                      </div>
                    </div>
                    <button type="button" className="btn small" onClick={() => actions.navigate("roundtable")}>
                      看共识
                    </button>
                  </article>
                );
              })}
            </section>
            <section className="section">
              <div className="empty-note">
                <h3>脚本与小工具：这里暂时没有圆桌。</h3>
                <p>当前只有复制方向的三条依据，彼此不构成独立分歧。要成为圆桌，需要至少 3 条可核验来源与明确席主。</p>
              </div>
            </section>
          </main>
        </div>
      </div>
    </div>
  );
}

export function WorkshopPage({ data, actions }: WorkbenchPageProps) {
  const table = data.workspace.table;
  const cards = table.seats.flatMap((seat) => seat.cards);

  return (
    <div className="page on">
      <div className="canvas">
        <div className="page-head">
          <div>
            <p className="eyebrow">WORKSHOP / 共进工坊</p>
            <h1>经验不是流量，<br />是能被核对的做法。</h1>
            <p className="page-desc">
              工坊只维护有来源、有条件、有实践反馈的圆桌。这里没有下载榜、评分和公开上传。
            </p>
          </div>
        </div>

        <div className="topic-layout">
          <aside className="topic-index">
            <h2>当前工坊</h2>
            <p>只内置一张 Blender 沿轴复制快照圆桌；公开上传与创作者后台尚未开放。</p>
            <div className="topic-stats">
              <div className="topic-stat"><strong>1</strong><span>张圆桌</span></div>
              <div className="topic-stat"><strong>{table.seats.length}</strong><span>位答主</span></div>
              <div className="topic-stat"><strong>{cards.length}</strong><span>条依据</span></div>
            </div>
          </aside>
          <main className="topic-content">
            <section className="section">
              <div className="section-head">
                <h2>工坊的三条原则</h2>
                <span>可见、可回溯、可纠正</span>
              </div>
              <article className="contribution">
                <h3>署名与原文可回溯</h3>
                <p>每条经验保留答主、回答时间、适用条件、原文链接与定位摘录；缺失就标缺失，不猜作者。</p>
              </article>
              <article className="contribution">
                <h3>实践替代赞同</h3>
                <p>用「我试过」记录结果、环境与成本，不把点赞或收藏当作可用性。少于 5 条只显示条数。</p>
              </article>
              <article className="contribution">
                <h3>分歧保留条件</h3>
                <p>不同答主的做法并列展示适用版本与条件，不替用户裁决谁对谁错，也不隐藏仍未定论的部分。</p>
              </article>
            </section>

            <section className="section">
              <div className="section-head">
                <h2>正在维护的圆桌</h2>
                <span>草稿与快照均如实标注</span>
              </div>
              <div className="library-row">
                <div>
                  <h3>{table.title}</h3>
                  <p>{table.seats.length} 位答主 · {table.disagreements.length} 处分歧 · {data.workspace.snapshotNote}</p>
                  <div className="meta">
                    <span className="tag amber">{data.state?.table.draft ? "AI 起草，未经桌主确认" : "已确认"}</span>
                    <span className="tag">未开放公开上传</span>
                  </div>
                </div>
                <button type="button" className="btn" onClick={() => actions.navigate("roundtable")}>查看圆桌</button>
              </div>
            </section>

            <section className="section">
              <div className="empty-note">
                <h3>未开放的部分</h3>
                <p>公开上传、评分、下载榜、创作者后台和跨用户聚合都不在本版本里。不会用假数字填充工坊。</p>
              </div>
            </section>
          </main>
        </div>
      </div>
    </div>
  );
}

export function FavoritesPage({ data, actions }: WorkbenchPageProps) {
  const table = data.workspace.table;
  const favorite = data.state?.favorite ?? false;
  const practices = data.feedback.records.length;

  return (
    <div className="page on">
      <div className="canvas">
        <div className="page-head">
          <div>
            <p className="eyebrow">LIBRARY / 我的收藏</p>
            <h1>收藏是记住，不是授权。</h1>
            <p className="page-desc">这里只保存你主动收藏的圆桌；启用能力仍在圆桌页逐项确认。</p>
          </div>
        </div>
        {favorite ? (
          <div className="library-row">
            <div>
              <h3>{table.title}</h3>
              <p>{table.seats.length} 位答主 · {table.disagreements.length} 处分歧 · 快照圆桌</p>
              <div className="meta">
                <span className="tag green">{practices} 条本地实践</span>
                {data.draft ? <span className="tag">已保存草稿</span> : <span className="tag">尚无草稿</span>}
                <span className="tag blue">收藏不授予权限</span>
              </div>
            </div>
            <button type="button" className="btn" onClick={() => actions.navigate("roundtable")}>打开圆桌</button>
          </div>
        ) : (
          <div className="empty-note">
            <h3>还没有收藏的圆桌。</h3>
            <p>先到圆桌页确认并收藏；收藏不会授予任何工具或权限。</p>
            <button type="button" className="btn primary" onClick={() => actions.navigate("roundtable")}>去圆桌页</button>
          </div>
        )}
      </div>
    </div>
  );
}

export function WorkbenchTaskPage({ data, actions }: WorkbenchPageProps) {
  const table = data.workspace.table;
  const seat = table.seats[0];
  const card = seat?.cards[0];
  const experience = data.workspace.experiences[0];
  const draft = data.state?.table.draft ?? true;

  return (
    <div className="page on">
      <div className="canvas">
        <div className="page-head">
          <div>
            <p className="eyebrow">WORKBENCH / 工作台</p>
            <h1>沿轴复制，<br />还差最后一步。</h1>
            <p className="page-desc">
              这张桌只提供手动步骤。实时任务、模型调用与 Blender 执行均未接通，所以这里不会出现“执行”或“完成”的假按钮。
            </p>
          </div>
        </div>

        <div className="continue">
          <div className="meta">
            <span className="tag blue">仅步骤</span>
            <span className="tag amber">Blender 未连接</span>
            <span>{data.workspace.snapshotNote}</span>
          </div>
          <h2>{table.title}</h2>
          <p className="summary">
            {draft ? "圆桌还是草稿，先确认来源。" : "圆桌已确认，但当前没有可执行能力。"}
            三条依据都来自人工核对快照；条件缺失处保持「条件未说明」。
          </p>
          <div className="steps-inline">
            <span className="done"><Icon name="check" /> 找到经验</span>
            <Icon name="arrow" />
            <span className={draft ? "active" : "done"}><Icon name={draft ? "clock" : "check"} /> 核对版本</span>
            <Icon name="arrow" />
            <span className="active">03 确认执行（未连接）</span>
          </div>
          <div className="actions">
            <button type="button" className="btn primary" onClick={() => actions.navigate("roundtable")}>
              回到圆桌
            </button>
            <button type="button" className="btn" disabled>启动任务（未连接）</button>
          </div>
        </div>

        {data.notice ? <p className="notice" role="status">{data.notice}</p> : null}

        {seat && card ? (
          <section className="section">
            <div className="section-head">
              <h2>可以手动照做的步骤</h2>
              <span>答主原文摘录 · 不做自动执行</span>
            </div>
            <article className="claim">
              <div className="claim-number">01</div>
              <div>
                <h3>{seat.scope}</h3>
                <div className="byline">
                  <Avatar name={seat.author?.display ?? "作者信息不可用"} />
                  <strong>{seat.author?.display ?? "作者信息不可用"}</strong>
                  <span>{seat.applies_to.versions ?? "条件未说明"}</span>
                  <ModeTag mode={card.source.mode} />
                </div>
                <blockquote className="claim-quote">{shortText(card.claim, 600)}</blockquote>
                <div className="meta">
                  <span>获取 {card.source.fetched_at.slice(0, 10)}</span>
                  <span>{card.source.answered_at ?? "时间未知"}</span>
                  {experience?.canOpenOriginal && experience.canonicalUrl ? (
                    <a className="link-btn" href={experience.canonicalUrl} target="_blank" rel="noreferrer">
                      查看原文
                    </a>
                  ) : null}
                </div>
              </div>
            </article>
          </section>
        ) : null}

        <section className="section">
          <div className="section-head">
            <h2>能力与权限</h2>
            <span>当前没有连接，也没有声明权限</span>
          </div>
          <div className="permission">
            <Icon name="shield" />
            <div>
              <strong>仅步骤 · 不启动进程 · 不读写工程</strong>
              <p>
                收藏不授权；启用只按桌主声明授予能力。本桌工具与权限均为空，
                因此不会有任何本机操作。需要真实执行时，必须先显式连接第三方服务并逐次确认。
              </p>
            </div>
          </div>
        </section>
      </div>
    </div>
  );
}

export function SettingsPage({ data, actions }: WorkbenchPageProps) {
  const [tab, setTab] = useState<"data" | "connection">("data");
  const confirmed = data.state ? !data.state.table.draft : false;
  return (
    <div className="page on">
      <div className="canvas">
        <div className="page-head">
          <div>
            <p className="eyebrow">SETTINGS / 设置</p>
            <h1>本地、可删，不假装在线。</h1>
            <p className="page-desc">这一版只保存工作台状态，不保存凭证或完整聊天；清空后回到默认快照。</p>
          </div>
        </div>
        <div className="settings-layout">
          <nav className="settings-nav" aria-label="设置分类">
            <button type="button" className={tab === "data" ? "on" : undefined} onClick={() => setTab("data")}>本地数据</button>
            <button type="button" className={tab === "connection" ? "on" : undefined} onClick={() => setTab("connection")}>连接状态</button>
          </nav>
          {tab === "data" ? (
            <section className="setting-panel on">
              <h2>本地数据</h2>
              <p>确认、收藏、实践与草稿保存在当前 Windows 用户的 WebView 本地存储。跨设备不同步。</p>
              <div className="setting-row">
                <div className="setting-main">
                  <strong>已确认这张桌</strong>
                  <p>{confirmed ? "重启后会恢复已确认状态。" : "尚未确认，重启后仍是草稿。"}</p>
                </div>
                <span className={confirmed ? "tag green" : "tag"}>{confirmed ? "已确认" : "草稿"}</span>
              </div>
              <div className="setting-row">
                <div className="setting-main">
                  <strong>收藏与授权</strong>
                  <p>恢复收藏不会恢复执行权限；已授予能力在每次启动时重置为空。</p>
                </div>
                <span className="tag blue">{data.state?.favorite ? "已收藏" : "未收藏"}</span>
              </div>
              <div className="setting-row">
                <div className="setting-main">
                  <strong>实践与草稿</strong>
                  <p>{data.feedback.records.length} 条实践记录；{data.draft ? "有 1 份本地草稿。" : "暂无草稿。"}</p>
                </div>
                <span className="tag">{data.draft ? "已保存" : "无草稿"}</span>
              </div>
              <div className="setting-row">
                <div className="setting-main">
                  <strong>清空本地工作台状态</strong>
                  <p>删除确认、收藏、实践与草稿。不会删除应用或源数据。</p>
                </div>
                <button type="button" className="btn" onClick={actions.clearLocalData}>清空并重启恢复默认</button>
              </div>
            </section>
          ) : (
            <section className="setting-panel on">
              <h2>连接与降级</h2>
              <p>这里只显示当前真实状态；没有连接就不会出现执行按钮或成功结果。</p>
              <div className="setting-row">
                <div className="setting-main">
                  <strong>实时问答</strong>
                  <p>未连接。对话页只展示本地摘要，不伪造回答。</p>
                </div>
                <span className="tag amber">未连接</span>
              </div>
              <div className="setting-row">
                <div className="setting-main">
                  <strong>Blender</strong>
                  <p>未连接。所有卡片只提供「仅步骤」，不出现执行按钮。</p>
                </div>
                <span className="tag amber">仅步骤</span>
              </div>
              <div className="setting-row">
                <div className="setting-main">
                  <strong>知乎来源</strong>
                  <p>使用项目内人工核对快照；显示获取日期，不显示为实时。</p>
                </div>
                <span className="tag">快照</span>
              </div>
              <div className="setting-row">
                <div className="setting-main">
                  <strong>版本</strong>
                  <p>看山·共进 v0.1.0 · 快照数据 2026-12-01。</p>
                </div>
                <span className="tag">本地</span>
              </div>
            </section>
          )}
        </div>
      </div>
    </div>
  );
}
