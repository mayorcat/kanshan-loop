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
