import { listen } from "@tauri-apps/api/event";
import { useCallback, useEffect, useMemo, useState } from "react";

import { useLiveChat } from "../chat/useLiveChat";
import { resolveCompanionAsset } from "../shell/character";
import { AskPanel } from "./AskPanel";
import { ExperienceDetail } from "./ExperienceDetail";
import { ExperienceList } from "./ExperienceList";
import { SettingsDrawer } from "./SettingsDrawer";
import { ToolTopBar } from "./ToolTopBar";
import {
  authorName,
  deriveStage,
  filterItems,
  itemTitle,
  matchesQuery,
  type FilterId,
  type ToolItem
} from "./toolState";
import { useWorkspaceState } from "./useWorkspaceState";
import "./tool.css";

const VERSION = "v0.1.2 · 快照 + 轻聊";

function buildContext(item: ToolItem): string {
  const { view, seat, card } = item;
  const excerpt =
    card.claim.length > 800 ? `${card.claim.slice(0, 800)}…` : card.claim;
  return [
    `答主：${authorName(view)}`,
    `时间：${view.time.value ?? "时间未知"}`,
    `适用：${seat.applies_to.versions ?? "条件未说明"}`,
    `原文：${excerpt}`,
    `链接：${view.canonicalUrl ?? "无"}`
  ].join("\n");
}

export function Workbench() {
  const ws = useWorkspaceState();
  const chat = useLiveChat();
  const [filter, setFilter] = useState<FilterId>("all");
  const [selectedId, setSelectedId] = useState<string | null>(null);
  const [drawerOpen, setDrawerOpen] = useState(false);
  const [contextLabel, setContextLabel] = useState<string | null>(null);

  const visible = useMemo(
    () =>
      filterItems(ws.items, filter, ws.adopted, ws.practiced).filter((item) =>
        matchesQuery(item, chat.draft)
      ),
    [ws.items, filter, ws.adopted, ws.practiced, chat.draft]
  );
  const selected =
    visible.find((item) => item.id === selectedId) ?? visible[0] ?? null;

  useEffect(() => {
    let active = true;
    let unlisten: (() => void) | undefined;
    void listen<unknown>("workbench-navigate-v1", (event) => {
      const payload = event.payload;
      if (typeof payload !== "object" || payload === null) return;
      if ((payload as { page?: unknown }).page === "settings") {
        setDrawerOpen(true);
      }
    })
      .then((stop) => {
        if (active) {
          unlisten = stop;
        } else {
          stop();
        }
      })
      .catch(() => {});
    return () => {
      active = false;
      unlisten?.();
    };
  }, []);

  const stage = deriveStage({
    adopted: ws.adopted,
    practiced: ws.practiced,
    hasDraft: Boolean(ws.draft)
  });
  const pet = resolveCompanionAsset(chat.presentation.asset, chat.reducedMotion);

  const onProcess = useCallback(async () => {
    if (!selected) return;
    setContextLabel(`${authorName(selected.view)} · ${itemTitle(selected)}`);
    await chat.send(buildContext(selected));
  }, [selected, chat]);

  if (!ws.loaded) {
    return <main className="tool-loading">加载经验…</main>;
  }

  return (
    <div className="tool-shell">
      <ToolTopBar
        stage={stage}
        model={chat.model}
        petSource={pet.source}
        onOpenSettings={() => setDrawerOpen(true)}
      />
      <main className="tool-main">
        <div className="tool-left">
          <AskPanel
            chat={chat}
            contextLabel={contextLabel}
            canProcess={selected !== null}
            onProcess={() => void onProcess()}
            onOpenSettings={() => setDrawerOpen(true)}
          />
          <ExperienceList
            items={ws.items}
            filter={filter}
            query={chat.draft}
            selectedId={selected?.id ?? null}
            adopted={ws.adopted}
            practiced={ws.practiced}
            onFilter={setFilter}
            onSelect={setSelectedId}
          />
          {ws.persistFailed ? (
            <p className="tool-note warn">本次状态未保存</p>
          ) : null}
        </div>
        <ExperienceDetail
          key={selected?.id ?? "none"}
          item={selected}
          table={ws.workspace?.table ?? null}
          adopted={selected ? ws.adopted.includes(selected.id) : false}
          practiced={selected ? ws.practiced.includes(selected.id) : false}
          practiceRecords={selected ? ws.listPractice(selected.id) : []}
          draft={ws.draft}
          onToggleAdopt={() => {
            if (selected) ws.toggleAdopt(selected.id);
          }}
          onSubmitPractice={(input) =>
            selected ? ws.submitPractice({ cardId: selected.id, ...input }) : false
          }
          onDraftChange={(value) => ws.setDraft(value)}
        />
      </main>
      <SettingsDrawer
        key={drawerOpen ? "open" : "closed"}
        open={drawerOpen}
        model={chat.model}
        version={VERSION}
        onClose={() => setDrawerOpen(false)}
        onModelChange={() => {
          void chat.refresh();
        }}
        onClearData={ws.clearAll}
      />
    </div>
  );
}
