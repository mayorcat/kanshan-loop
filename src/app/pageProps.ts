import type { FeedbackSnapshot } from "../experience/feedback";
import type { RoundtableDetail } from "../roundtable/detail";
import type { RoundtableState } from "../roundtable/store";
import type { DemoWorkspace } from "./workspace";
import type { PageId } from "./types";

export interface WorkbenchPageData {
  readonly workspace: DemoWorkspace;
  readonly detail: RoundtableDetail | null;
  readonly state: RoundtableState | null;
  readonly feedback: FeedbackSnapshot;
  readonly draft: string | null;
  readonly notice: string | null;
  readonly query: string;
}

export interface WorkbenchPageActions {
  readonly navigate: (page: PageId) => void;
  readonly search: (query: string) => void;
  readonly confirm: () => void;
  readonly toggleFavorite: () => void;
  readonly enable: () => void;
  readonly clearLocalData: () => void;
  readonly feedbackChanged: (snapshot: FeedbackSnapshot) => void;
  readonly draftChanged: (draft: string | null) => void;
}

export interface WorkbenchPageProps {
  readonly data: WorkbenchPageData;
  readonly actions: WorkbenchPageActions;
}
