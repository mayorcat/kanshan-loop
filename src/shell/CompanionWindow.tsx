import { useEffect, useState } from "react";

import { FALLBACK_IMAGE, resolveCharacterPresentation, type CharacterState } from "./character";
import { getShellState } from "./shellApi";
import { DEFAULT_SHELL_SNAPSHOT, type ShellSnapshot } from "./shellState";

const DEFAULT_STATE: CharacterState = "idle";

export function CompanionWindow() {
  const [reducedMotion, setReducedMotion] = useState(false);
  const [failed, setFailed] = useState(false);
  const [shell, setShell] = useState<ShellSnapshot>(DEFAULT_SHELL_SNAPSHOT);

  useEffect(() => {
    if (typeof window.matchMedia !== "function") {
      return;
    }
    const query = window.matchMedia("(prefers-reduced-motion: reduce)");
    const update = () => setReducedMotion(query.matches);
    update();
    query.addEventListener("change", update);
    return () => query.removeEventListener("change", update);
  }, []);

  useEffect(() => {
    let active = true;
    void getShellState().then((snapshot) => {
      if (active) {
        setShell(snapshot);
      }
    });
    return () => {
      active = false;
    };
  }, []);

  const presentation = resolveCharacterPresentation(DEFAULT_STATE, reducedMotion);
  const source = failed ? FALLBACK_IMAGE : presentation.source;

  return (
    <div className="companion" data-tauri-drag-region data-size={shell.sizeTier}>
      <img
        className="character"
        src={source}
        alt=""
        draggable={false}
        onError={() => setFailed(true)}
      />
      <span className="status" role="status" aria-live="polite">
        {presentation.label}
      </span>
    </div>
  );
}
