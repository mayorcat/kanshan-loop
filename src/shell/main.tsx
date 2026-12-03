import { getCurrentWindow } from "@tauri-apps/api/window";
import { StrictMode } from "react";
import { createRoot } from "react-dom/client";

import "./shell.css";
import { Workbench } from "../app/Workbench";
import { BubbleWindow } from "./BubbleWindow";
import { CompanionWindow } from "./CompanionWindow";

function currentLabel(): string | null {
  try {
    return getCurrentWindow().label;
  } catch {
    return null;
  }
}

function isWorkbenchWindow(): boolean {
  return (
    new URLSearchParams(window.location.search).get("view") === "workbench" ||
    currentLabel() === "workbench"
  );
}

function isBubbleWindow(): boolean {
  return (
    new URLSearchParams(window.location.search).get("view") === "bubble" ||
    currentLabel() === "bubble"
  );
}

const rootElement = document.getElementById("root");
if (!rootElement) {
  throw new Error("missing #root");
}

createRoot(rootElement).render(
  <StrictMode>
    {isWorkbenchWindow() ? (
      <Workbench />
    ) : isBubbleWindow() ? (
      <BubbleWindow />
    ) : (
      <CompanionWindow />
    )}
  </StrictMode>
);
