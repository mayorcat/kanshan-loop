import { StrictMode } from "react";
import { createRoot } from "react-dom/client";

import { CompanionWindow } from "./CompanionWindow";
import "./shell.css";

const rootElement = document.getElementById("root");
if (!rootElement) {
  throw new Error("missing #root");
}

createRoot(rootElement).render(
  <StrictMode>
    <CompanionWindow />
  </StrictMode>
);
