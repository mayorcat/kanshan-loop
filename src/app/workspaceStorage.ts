import {
  parseFeedbackSnapshot,
  type FeedbackSnapshot
} from "../experience/feedback";
import { parseMemorySnapshot, type MemorySnapshot } from "../memory";
import { parseOnboardingSnapshot, type OnboardingSnapshot } from "../onboarding";

export const WORKSPACE_STORAGE_KEY = "kanshan.workspace.v1";

export interface WorkspaceStorageLike {
  readonly getItem: (key: string) => string | null;
  readonly setItem: (key: string, value: string) => void;
}

const EMPTY_MEMORY: MemorySnapshot = { items: [], dismissedFingerprints: [] };
const EMPTY_ONBOARDING: OnboardingSnapshot = {
  step: "greet",
  skipped: false,
  hints: [],
  startedAt: null
};

export interface StoredWorkspaceState {
  readonly version: 3;
  readonly adopted: readonly string[];
  readonly feedback: FeedbackSnapshot;
  readonly draft: string | null;
  readonly memory: MemorySnapshot;
  readonly onboarding: OnboardingSnapshot;
}

export type WorkspacePatch = Partial<
  Pick<StoredWorkspaceState, "adopted" | "feedback" | "draft" | "memory" | "onboarding">
>;

export const DEFAULT_WORKSPACE_STATE: StoredWorkspaceState = {
  version: 3,
  adopted: [],
  feedback: { version: 1, records: [] },
  draft: null,
  memory: EMPTY_MEMORY,
  onboarding: EMPTY_ONBOARDING
};

function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === "object" && value !== null;
}

function parseState(value: unknown): StoredWorkspaceState | null {
  if (!isRecord(value) || (value.version !== 1 && value.version !== 2 && value.version !== 3)) {
    return null;
  }
  const adopted = value.version === 1 ? [] : value.adopted;
  if (!Array.isArray(adopted) || adopted.some((id) => typeof id !== "string")) {
    return null;
  }
  const feedback = parseFeedbackSnapshot(value.feedback);
  if (!feedback || (value.draft !== null && typeof value.draft !== "string")) {
    return null;
  }
  return {
    version: 3,
    adopted: adopted as string[],
    feedback,
    draft: value.draft,
    memory: parseMemorySnapshot(value.memory) ?? EMPTY_MEMORY,
    onboarding: parseOnboardingSnapshot(value.onboarding) ?? EMPTY_ONBOARDING
  };
}

export function loadWorkspaceState(
  storage: WorkspaceStorageLike
): StoredWorkspaceState {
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
