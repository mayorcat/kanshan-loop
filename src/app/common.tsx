import type { SourceMode } from "../adapters/zhihu/mapping";

export const MODE_LABELS: Record<SourceMode, string> = {
  live: "实时",
  snapshot: "快照",
  "user-url": "用户提供"
};

const AVATAR_TONES = ["orange", "green", "purple"] as const;

export function ModeTag({ mode }: { readonly mode: SourceMode }) {
  return <span className={`tag${mode === "snapshot" ? " outline" : ""}`}>{MODE_LABELS[mode]}</span>;
}

export function Avatar({ name }: { readonly name: string }) {
  const initial = name.trim().slice(0, 1) || "?";
  const tone = AVATAR_TONES[(initial.codePointAt(0) ?? 0) % AVATAR_TONES.length];
  return <span className={`avatar ${tone ?? "orange"}`}>{initial}</span>;
}

export function shortText(text: string, length = 180): string {
  return text.length > length ? `${text.slice(0, length)}…` : text;
}
