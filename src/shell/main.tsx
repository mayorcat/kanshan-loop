import { getCurrentWindow } from "@tauri-apps/api/window";
import { StrictMode } from "react";
import { createRoot } from "react-dom/client";

import "./shell.css";
import { Workbench } from "../app/Workbench";
import { CompanionWindow } from "./CompanionWindow";

function isWorkbenchWindow(): boolean {
  if (new URLSearchParams(window.location.search).get("view") === "workbench") {
    return true;
  }
  try {
    return getCurrentWindow().label === "workbench";
  } catch {
    return false;
  }
}

const rootElement = document.getElementById("root");
if (!rootElement) {
  throw new Error("missing #root");
}

createRoot(rootElement).render(
  <StrictMode>
    {isWorkbenchWindow() ? <Workbench /> : <CompanionWindow />}
  </StrictMode>
);
