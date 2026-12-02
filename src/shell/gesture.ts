export const DRAG_THRESHOLD_PX = 6;
export const CLICK_MAX_MS = 400;

export interface PointerPoint {
  readonly x: number;
  readonly y: number;
}

export type PointerGesture = "click" | "drag" | "none";

export function classifyPointerGesture(
  start: PointerPoint,
  end: PointerPoint,
  elapsedMs: number,
  button: number
): PointerGesture {
  if (button !== 0) {
    return "none";
  }
  const distance = Math.hypot(end.x - start.x, end.y - start.y);
  if (distance >= DRAG_THRESHOLD_PX) {
    return "drag";
  }
  return elapsedMs <= CLICK_MAX_MS ? "click" : "none";
}
