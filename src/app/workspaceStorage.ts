import {
  parseFeedbackSnapshot,
  type FeedbackSnapshot
} from "../experience/feedback";

export const WORKSPACE_STORAGE_KEY = "kanshan.workspace.v1";

export interface WorkspaceStorageLike {
  readonly getItem: (key: string) => string | null;
  readonly setItem: (key: string, value: string) => void;
}

export interface StoredWorkspaceState {
  readonly version: 1;
  readonly confirmed: boolean;
  readonly favorite: boolean;
  readonly feedback: FeedbackSnapshot;
  readonly draft: string | null;
}

export type WorkspacePatch = Partial<
  Pick<StoredWorkspaceState, "confirmed" | "favorite" | "feedback" | "draft">
>;

export const DEFAULT_WORKSPACE_STATE: StoredWorkspaceState = {
  version: 1,
  confirmed: false,
  favorite: false,
  feedback: { version: 1, records: [] },
  draft: null
};

function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === "object" && value !== null;
}

function parseState(value: unknown): StoredWorkspaceState | null {
  if (!isRecord(value) || value.version !== 1) {
    return null;
  }
  if (typeof value.confirmed !== "boolean" || typeof value.favorite !== "boolean") {
    return null;
  }
  const feedback = parseFeedbackSnapshot(value.feedback);
  if (!feedback || (value.draft !== null && typeof value.draft !== "string")) {
    return null;
  }
  return {
    version: 1,
    confirmed: value.confirmed,
    favorite: value.favorite,
    feedback,
    draft: value.draft
  };
}

export function loadWorkspaceState(storage: WorkspaceStorageLike): StoredWorkspaceState {
  try {
    const raw = storage.getItem(WORKSPACE_STORAGE_KEY);
    if (!raw) {
      return DEFAULT_WORKSPACE_STATE;
    }
    return parseState(JSON.parse(raw) as unknown) ?? DEFAULT_WORKSPACE_STATE;
  } catch {
    return DEFAULT_WORKSPACE_STATE;
  }
}

export function saveWorkspaceState(
  storage: WorkspaceStorageLike,
  state: StoredWorkspaceState
): boolean {
  try {
    storage.setItem(WORKSPACE_STORAGE_KEY, JSON.stringify(state));
    return true;
  } catch {
    return false;
  }
}

export function updateWorkspaceState(
  storage: WorkspaceStorageLike,
  patch: WorkspacePatch
): boolean {
  const current = loadWorkspaceState(storage);
  return saveWorkspaceState(storage, { ...current, ...patch });
}

export function browserWorkspaceStorage(): WorkspaceStorageLike | null {
  try {
    return window.localStorage;
  } catch {
    return null;
  }
}
