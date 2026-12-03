import { listen } from "@tauri-apps/api/event";
import { getCurrentWindow } from "@tauri-apps/api/window";
import { useEffect, useMemo, useRef, useState, type KeyboardEvent, type PointerEvent } from "react";

import { chatStatusFact, initialChatCompanion, reduceChatCompanion } from "../chat/chatPhase";
import { parseChatStatusEvent } from "../chat/protocol";
import { systemCompanionClock } from "../companion/phases";
import { DEFAULT_SETTINGS, present } from "../companion/presentation";
import {
  FALLBACK_IMAGE,
  resolveCompanionAsset,
  shortPhaseLabel
} from "./character";
import {
  classifyPointerGesture,
  DRAG_THRESHOLD_PX,
  type PointerPoint
} from "./gesture";
import { getShellState, openBubble } from "./shellApi";
import { DEFAULT_SHELL_SNAPSHOT, parseShellSnapshot, type ShellSnapshot } from "./shellState";

function prefersReducedMotion(): boolean {
  return (
    typeof window !== "undefined" &&
    typeof window.matchMedia === "function" &&
    window.matchMedia("(prefers-reduced-motion: reduce)").matches
  );
}

export function CompanionWindow() {
  const [reducedMotion, setReducedMotion] = useState(prefersReducedMotion);
  const [failed, setFailed] = useState(false);
  const [shell, setShell] = useState<ShellSnapshot>(DEFAULT_SHELL_SNAPSHOT);
  const clock = useMemo(() => systemCompanionClock(), []);
  const [companion, setCompanion] = useState(() =>
    initialChatCompanion(clock.now())
  );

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

  useEffect(() => {
    let active = true;
    let unlisten: (() => void) | undefined;
    void listen<unknown>("shell-state-v1", (event) => {
      const snapshot = parseShellSnapshot(event.payload);
      if (active && snapshot) {
        setShell(snapshot);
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
      if (unlisten) {
        unlisten();
      }
    };
  }, []);

  useEffect(() => {
    let active = true;
    let unlisten: (() => void) | undefined;
    void listen<unknown>("chat-status-v1", (event) => {
      const parsed = parseChatStatusEvent(event.payload);
      const fact = parsed ? chatStatusFact(parsed.status) : null;
      if (active && fact) {
        setCompanion((previous) => reduceChatCompanion(previous, fact, clock));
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
      if (unlisten) {
        unlisten();
      }
    };
  }, [clock]);

  useEffect(() => {
    const timer = window.setInterval(() => {
      setCompanion((previous) => reduceChatCompanion(previous, { kind: "tick" }, clock));
    }, 500);
    return () => window.clearInterval(timer);
  }, [clock]);

  const presentation = present(companion.phase, {
    ...DEFAULT_SETTINGS,
    reducedMotion
  });
  const source = failed
    ? FALLBACK_IMAGE
    : resolveCompanionAsset(presentation.asset, reducedMotion).source;
  const gesture = useRef<{ point: PointerPoint; startedAt: number } | null>(null);
  const dragStarted = useRef(false);

  const handlePointerDown = (event: PointerEvent<HTMLDivElement>) => {
    if (event.button !== 0) {
      return;
    }
    dragStarted.current = false;
    gesture.current = {
      point: { x: event.clientX, y: event.clientY },
      startedAt: Date.now()
    };
    event.currentTarget.setPointerCapture(event.pointerId);
  };

  const handlePointerMove = (event: PointerEvent<HTMLDivElement>) => {
    const start = gesture.current;
    if (!start || dragStarted.current) {
      return;
    }
    const distance = Math.hypot(
      event.clientX - start.point.x,
      event.clientY - start.point.y
    );
    if (distance >= DRAG_THRESHOLD_PX) {
      dragStarted.current = true;
      gesture.current = null;
      void getCurrentWindow().startDragging().catch(() => {});
    }
  };

  const handlePointerUp = (event: PointerEvent<HTMLDivElement>) => {
    const start = gesture.current;
    gesture.current = null;
    if (!start || dragStarted.current) {
      return;
    }
    const action = classifyPointerGesture(
      start.point,
      { x: event.clientX, y: event.clientY },
      Date.now() - start.startedAt,
      event.button
    );
    if (action === "click") {
      void openBubble();
    }
  };

  const handleKeyDown = (event: KeyboardEvent<HTMLDivElement>) => {
    if (event.key === "Enter" || event.key === " ") {
      event.preventDefault();
      void openBubble();
    }
  };

  return (
    <div
      className="companion"
      data-size={shell.sizeTier}
      role="button"
      tabIndex={0}
      aria-label="打开看山轻聊"
      onPointerDown={handlePointerDown}
      onPointerMove={handlePointerMove}
      onPointerUp={handlePointerUp}
      onPointerCancel={() => {
        gesture.current = null;
      }}
      onKeyDown={handleKeyDown}
    >
      <img
        className={`character${presentation.desaturated ? " desaturated" : ""}`}
        src={source}
        alt=""
        draggable={false}
        onError={() => setFailed(true)}
      />
      <span className="status" role="status" aria-live="polite">
        {shortPhaseLabel(companion.phase)}
      </span>
    </div>
  );
}
