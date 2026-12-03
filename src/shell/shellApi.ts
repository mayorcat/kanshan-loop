import { invoke } from "@tauri-apps/api/core";

import { DEFAULT_SHELL_SNAPSHOT, parseShellSnapshot, type ShellSnapshot } from "./shellState";

export async function getShellState(): Promise<ShellSnapshot> {
  try {
    const value: unknown = await invoke("shell_get_state");
    return parseShellSnapshot(value) ?? DEFAULT_SHELL_SNAPSHOT;
  } catch {
    return DEFAULT_SHELL_SNAPSHOT;
  }
}

export async function openBubble(): Promise<boolean> {
  try {
    await invoke("open_bubble");
    return true;
  } catch {
    return false;
  }
}

export async function hideBubble(): Promise<boolean> {
  try {
    await invoke("hide_bubble");
    return true;
  } catch {
    return false;
  }
}

export async function openWorkbench(page?: string): Promise<boolean> {
  try {
    await invoke("open_workbench", page ? { page } : {});
    return true;
  } catch {
    return false;
  }
}

export async function openExternal(url: string): Promise<boolean> {
  try {
    await invoke("open_external", { url });
    return true;
  } catch {
    return false;
  }
}
