import { useEffect, useRef, useState } from "react";
import type { FeedbackSnapshot } from "../experience/feedback";
import { FALLBACK_IMAGE, resolveCharacterPresentation } from "../shell/character";
import { Icon } from "./Icon";
import { PAGE_TITLES, type PageId } from "./types";
import type { WorkbenchPageActions, WorkbenchPageData } from "./pageProps";
import { ChatPage } from "./pages/ChatPage";
import {
  DiscoverPage,
  FavoritesPage,
  SettingsPage,
  TopicsPage,
  WorkbenchTaskPage,
  WorkshopPage
} from "./pages/LibraryPages";
import { RoundtablePage } from "./pages/RoundtablePage";
import { TodayPage } from "./pages/TodayPage";
import {
  buildDemoDetail,
  createDemoWorkspace,
  type DemoWorkspace
} from "./workspace";
import {
  DEFAULT_WORKSPACE_STATE,
  WORKSPACE_STORAGE_KEY,
  browserWorkspaceStorage,
  loadWorkspaceState,
  updateWorkspaceState
} from "./workspaceStorage";
import "./workbench-base.css";
import "./workbench-content.css";
import "./workbench-home-chat.css";
import "./workbench-library.css";
import "./workbench-roundtable.css";
import "./workbench-responsive.css";

interface LoadedWorkspace {
  readonly workspace: DemoWorkspace;
  readonly initialFeedback: FeedbackSnapshot;
  readonly initialDraft: string | null;
}

type NavItem = { id: PageId; label: string; icon: Parameters<typeof Icon>[0]["name"] };

const NAV_NOW: readonly NavItem[] = [
  { id: "today", label: "今天", icon: "home" },
  { id: "chat", label: "对话", icon: "chat" },
  { id: "workbench", label: "工作台", icon: "work" }
];

const NAV_EXPERIENCE: readonly NavItem[] = [
  { id: "discover", label: "发现", icon: "compass" },
  { id: "topics", label: "话题", icon: "topic" },
  { id: "roundtable", label: "圆桌", icon: "table" },
  { id: "workshop", label: "共进工坊", icon: "shield" },
  { id: "favorites", label: "我的收藏", icon: "bookmark" }
];

function persistWorkspace(patch: { confirmed?: boolean; favorite?: boolean }): boolean {
  const storage = browserWorkspaceStorage();
  return storage ? updateWorkspaceState(storage, patch) : false;
}

export function Workbench() {
  const [loaded, setLoaded] = useState<LoadedWorkspace | null>(null);
  const [page, setPage] = useState<PageId>("today");
  const [query, setQuery] = useState("");
  const [revision, setRevision] = useState(0);
  const [notice, setNotice] = useState<string | null>(null);
  const [liveFeedback, setLiveFeedback] = useState<FeedbackSnapshot | null>(null);
  const [liveDraft, setLiveDraft] = useState<{ value: string | null } | null>(null);
  const searchInput = useRef<HTMLInputElement | null>(null);
  const reducedMotion =
    window.matchMedia?.("(prefers-reduced-motion: reduce)").matches ?? false;
  const pet = resolveCharacterPresentation("idle", reducedMotion);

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

  useEffect(() => {
    const onKeyDown = (event: KeyboardEvent) => {
      if ((event.ctrlKey || event.metaKey) && event.key.toLowerCase() === "k") {
        event.preventDefault();
        searchInput.current?.focus();
      }
    };
    window.addEventListener("keydown", onKeyDown);
    return () => window.removeEventListener("keydown", onKeyDown);
  }, []);

  if (!loaded) {
    return <main className="wb-loading">正在整理核对过的经验…</main>;
  }

  const { workspace, initialFeedback, initialDraft } = loaded;
  const detail = buildDemoDetail(workspace);
  const state = workspace.store.state(workspace.table.id);
  const draft = state?.table.draft ?? true;
  const favorite = state?.favorite ?? false;
  const feedback = liveFeedback ?? initialFeedback;
  const savedDraft = liveDraft ? liveDraft.value : initialDraft;

  const refresh = (message: string) => {
    setNotice(message);
    setRevision(revision + 1);
  };

  const confirm = () => {
    workspace.store.confirm(workspace.table.id);
    const stored = persistWorkspace({ confirmed: true });
    refresh(`已确认这张桌。收藏仍不会授予任何执行权限。${stored ? "" : "本次状态未能保存。"}`);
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

  const clearLocalData = () => {
    if (!window.confirm("清空本机的确认、收藏、实践与草稿？此操作无法撤销。")) return;
    try {
      window.localStorage.removeItem(WORKSPACE_STORAGE_KEY);
    } catch {
      // 存储不可用时无可清空。
    }
    window.location.reload();
  };

  const actions: WorkbenchPageActions = {
    navigate: setPage,
    search: setQuery,
    confirm,
    toggleFavorite,
    enable,
    clearLocalData,
    feedbackChanged: setLiveFeedback,
    draftChanged: (value) => setLiveDraft({ value })
  };

  const data: WorkbenchPageData = {
    workspace,
    detail,
    state,
    feedback,
    draft: savedDraft,
    notice,
    query
  };

  const counts = {
    roundtable: draft ? "待确认" : "1",
    favorites: favorite ? "1" : "0"
  };

  return (
    <div className="wb-shell" data-revision={revision}>
      <aside className="rail" aria-label="主导航">
        <button type="button" className="brand" onClick={() => setPage("today")} aria-label="回到今天">
          <img src={FALLBACK_IMAGE} alt="" width="42" height="42" />
          <span className="brand-text">
            <span className="brand-name">看山·共进</span>
            <span className="brand-sub">经验，一起用上</span>
          </span>
        </button>

        <button type="button" className="ask" onClick={() => setPage("chat")}>
          <Icon name="plus" />
          <span>问看山</span>
        </button>

        <nav className="nav">
          <p className="nav-label">此刻</p>
          {NAV_NOW.map((item) => (
            <button
              key={item.id}
              type="button"
              className={page === item.id ? "on" : undefined}
              aria-current={page === item.id ? "page" : undefined}
              onClick={() => setPage(item.id)}
            >
              <Icon name={item.icon} />
              <span>{item.label}</span>
            </button>
          ))}
          <p className="nav-label">经验</p>
          {NAV_EXPERIENCE.map((item) => (
            <button
              key={item.id}
              type="button"
              className={page === item.id ? "on" : undefined}
              aria-current={page === item.id ? "page" : undefined}
              onClick={() => setPage(item.id)}
            >
              <Icon name={item.icon} />
              <span>{item.label}</span>
              {item.id === "roundtable" ? <span className="count">{counts.roundtable}</span> : null}
              {item.id === "favorites" ? <span className="count">{counts.favorites}</span> : null}
            </button>
          ))}
        </nav>

        <div className="rail-bottom">
          <nav className="nav" aria-label="系统导航">
            <button
              type="button"
              className={page === "settings" ? "on" : undefined}
              aria-current={page === "settings" ? "page" : undefined}
              onClick={() => setPage("settings")}
            >
              <Icon name="settings" />
              <span>设置</span>
            </button>
          </nav>
          <button type="button" className="pet" onClick={() => setPage("chat")}>
            <img src={pet.source} alt="" width="40" height="40" />
            <span>
              <strong>看山在这儿</strong>
              <small>不读屏 · 不打扰</small>
            </span>
          </button>
          <p className="rail-version">v0.1.0 · 快照版</p>
        </div>
      </aside>

      <main className="main">
        <header className="topbar">
          <div className="location">
            <span className="root">看山·共进</span>
            <span className="sep">/</span>
            <strong>{PAGE_TITLES[page]}</strong>
          </div>
          <form
            className="search"
            onSubmit={(event) => {
              event.preventDefault();
              setPage("discover");
            }}
          >
            <Icon name="search" />
            <input
              ref={searchInput}
              value={query}
              onChange={(event) => setQuery(event.target.value)}
              placeholder="找经验、话题或答主"
              aria-label="搜索经验和话题"
            />
            <kbd>Ctrl K</kbd>
          </form>
          <div className="top-actions">
            <span className="demo-label">快照数据 · 未连接</span>
          </div>
        </header>

        <div className="workspace">
          {page === "today" ? <TodayPage data={data} actions={actions} /> : null}
          {page === "chat" ? <ChatPage data={data} actions={actions} /> : null}
          {page === "workbench" ? <WorkbenchTaskPage data={data} actions={actions} /> : null}
          {page === "discover" ? <DiscoverPage data={data} actions={actions} /> : null}
          {page === "topics" ? <TopicsPage data={data} actions={actions} /> : null}
          {page === "roundtable" ? <RoundtablePage data={data} actions={actions} /> : null}
          {page === "workshop" ? <WorkshopPage data={data} actions={actions} /> : null}
          {page === "favorites" ? <FavoritesPage data={data} actions={actions} /> : null}
          {page === "settings" ? <SettingsPage data={data} actions={actions} /> : null}
        </div>
      </main>
    </div>
  );
}
