import { useCallback, useState } from "react";

import {
  createOnboarding,
  type OnboardingFlow,
  type OnboardingView
} from "../onboarding";
import type { RoundtableStore } from "../roundtable/store";
import {
  DEFAULT_WORKSPACE_STATE,
  browserWorkspaceStorage,
  loadWorkspaceState,
  updateWorkspaceState
} from "./workspaceStorage";

function readSaved() {
  const storage = browserWorkspaceStorage();
  return storage ? loadWorkspaceState(storage) : DEFAULT_WORKSPACE_STATE;
}

export interface OnboardingPanelState {
  readonly view: OnboardingView;
  readonly next: () => void;
  readonly skip: () => void;
  readonly choose: (interest: string) => void;
}

export function useOnboarding(tables: RoundtableStore): OnboardingPanelState {
  const [saved] = useState(readSaved);
  const [flow] = useState<OnboardingFlow>(() =>
    createOnboarding({ tables, snapshot: saved.onboarding })
  );
  const [view, setView] = useState<OnboardingView>(() => flow.start());

  const apply = useCallback(
    (next: OnboardingView) => {
      setView(next);
      const storage = browserWorkspaceStorage();
      if (storage) {
        updateWorkspaceState(storage, { onboarding: flow.snapshot() });
      }
    },
    [flow]
  );

  const next = useCallback(() => apply(flow.next()), [flow, apply]);
  const skip = useCallback(() => apply(flow.skip()), [flow, apply]);
  const choose = useCallback(
    (interest: string) => apply(flow.chooseInterest(interest)),
    [flow, apply]
  );

  return { view, next, skip, choose };
}
