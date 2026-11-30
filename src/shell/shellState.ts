export type SizeTier = "small" | "medium" | "large";
export type PlacementMode = "free" | "dock";

export interface ShellSnapshot {
  sizeTier: SizeTier;
  alwaysOnTop: boolean;
  placementMode: PlacementMode;
  visible: boolean;
}

const SIZE_TIERS: readonly SizeTier[] = ["small", "medium", "large"];
const PLACEMENT_MODES: readonly PlacementMode[] = ["free", "dock"];

export const DEFAULT_SHELL_SNAPSHOT: ShellSnapshot = {
  sizeTier: "medium",
  alwaysOnTop: true,
  placementMode: "free",
  visible: true
};

export function parseShellSnapshot(value: unknown): ShellSnapshot | null {
  if (typeof value !== "object" || value === null) {
    return null;
  }

  const record = value as Record<string, unknown>;
  if (!SIZE_TIERS.includes(record.sizeTier as SizeTier)) {
    return null;
  }
  if (!PLACEMENT_MODES.includes(record.placementMode as PlacementMode)) {
    return null;
  }
  if (typeof record.alwaysOnTop !== "boolean" || typeof record.visible !== "boolean") {
    return null;
  }

  return {
    sizeTier: record.sizeTier as SizeTier,
    alwaysOnTop: record.alwaysOnTop,
    placementMode: record.placementMode as PlacementMode,
    visible: record.visible
  };
}
