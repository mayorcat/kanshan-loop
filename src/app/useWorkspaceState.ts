import { useCallback, useEffect, useMemo, useRef, useState } from "react";

import {
  createFeedbackStore,
  type FeedbackSnapshot,
  type PracticeFeedback,
  type PracticeResult
} from "../experience/feedback";
import { buildToolItems, type ToolItem } from "./toolState";
import { createDemoWorkspace, type DemoWorkspace } from "./workspace";
import {
  DEFAULT_WORKSPACE_STATE,
  WORKSPACE_STORAGE_KEY,
  browserWorkspaceStorage,
  loadWorkspaceState,
  updateWorkspaceState,
  type WorkspacePatch
} from "./workspaceStorage";

export interface PracticeInput {
  readonly cardId: string;
  readonly result: PracticeResult;
  readonly environment: string | null;
  readonly cost: string | null;
}

export interface WorkspaceView {
  readonly loaded: boolean;
  readonly workspace: DemoWorkspace | null;
  readonly items: readonly ToolItem[];
  readonly adopted: readonly string[];
  readonly practiced: readonly string[];
  readonly feedback: FeedbackSnapshot;
  readonly draft: string | null;
  readonly persistFailed: boolean;
  readonly toggleAdopt: (id: string) => void;
  readonly submitPractice: (input: PracticeInput) => boolean;
  readonly listPractice: (cardId: string) => readonly PracticeFeedback[];
  readonly setDraft: (value: string | null) => void;
  readonly clearAll: () => void;
}

function readSaved() {
  const storage = browserWorkspaceStorage();
  return storage ? loadWorkspaceState(storage) : DEFAULT_WORKSPACE_STATE;
}

export function useWorkspaceState(): WorkspaceView {
  const [saved] = useState(readSaved);
  const storeRef = useRef<ReturnType<typeof createFeedbackStore> | null>(null);
  if (storeRef.current === null) {
    storeRef.current = createFeedbackStore({ snapshot: saved.feedback });
  }
  const [workspace, setWorkspace] = useState<DemoWorkspace | null>(null);
  const [adopted, setAdopted] = useState<readonly string[]>(saved.adopted);
  const [feedback, setFeedback] = useState<FeedbackSnapshot>(saved.feedback);
  const [draft, setDraftState] = useState<string | null>(saved.draft);
  const [persistFailed, setPersistFailed] = useState(false);

  useEffect(() => {
    let active = true;
    void createDemoWorkspace().then((loaded) => {
      if (active) setWorkspace(loaded);
    });
    return () => {
      active = false;
    };
  }, []);

  const persist = useCallback((patch: WorkspacePatch) => {
    const storage = browserWorkspaceStorage();
    if (!storage) {
      setPersistFailed(true);
      return;
    }
    setPersistFailed(!updateWorkspaceState(storage, patch));
  }, []);

  const toggleAdopt = useCallback(
    (id: string) => {
      setAdopted((current) => {
        const next = current.includes(id)
          ? current.filter((value) => value !== id)
          : [...current, id];
        persist({ adopted: next });
        return next;
      });
    },
    [persist]
  );

  const submitPractice = useCallback(
    (input: PracticeInput): boolean => {
      const store = storeRef.current;
      if (!store) return false;
      try {
        store.submit({
          userId: "local-default",
          cardId: input.cardId,
          taskStatus: "SUCCEEDED",
          usedCardIds: [input.cardId],
          result: input.result,
          environment: input.environment,
          cost: input.cost
        });
      } catch {
        return false;
      }
      const snapshot = store.snapshot();
      setFeedback(snapshot);
      persist({ feedback: snapshot });
      return true;
    },
    [persist]
  );

  const listPractice = useCallback((cardId: string) => {
    return storeRef.current?.listByCard(cardId) ?? [];
  }, []);

  const setDraft = useCallback(
    (value: string | null) => {
      setDraftState(value);
      persist({ draft: value });
    },
    [persist]
  );

  const clearAll = useCallback(() => {
    if (!window.confirm("清空本机的采纳、实践与草稿？")) return;
    try {
      window.localStorage.removeItem(WORKSPACE_STORAGE_KEY);
    } catch {
      // 存储不可用时无可清空。
    }
    window.location.reload();
  }, []);

  const items = useMemo(
    () => (workspace ? buildToolItems(workspace) : []),
    [workspace]
  );
  const practiced = useMemo(
    () => feedback.records.map((record) => record.cardId),
    [feedback]
  );

  return {
    loaded: workspace !== null,
    workspace,
    items,
    adopted,
    practiced,
    feedback,
    draft,
    persistFailed,
    toggleAdopt,
    submitPractice,
    listPractice,
    setDraft,
    clearAll
  };
}
