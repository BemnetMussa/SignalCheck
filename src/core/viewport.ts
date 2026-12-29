export type ViewportRangeMs = [number, number];

const MIN_VIEWPORT_MS = 1;

/**
 * Clamps a requested viewport range to [fullMinMs, fullMaxMs] while ensuring
 * start < end and never exceeding total recording bounds.
 */
export function clampViewportRange(
  range: ViewportRangeMs,
  fullMinMs: number,
  fullMaxMs: number,
): ViewportRangeMs {
  const totalSpan = Math.max(MIN_VIEWPORT_MS, fullMaxMs - fullMinMs);
  const rawStart = Number.isFinite(range[0]) ? range[0] : fullMinMs;
  const rawEnd = Number.isFinite(range[1]) ? range[1] : fullMaxMs;
  const lo = Math.min(rawStart, rawEnd);
  const hi = Math.max(rawStart, rawEnd);
  const span = Math.min(totalSpan, Math.max(MIN_VIEWPORT_MS, hi - lo));

  let start = Math.max(fullMinMs, lo);
  let end = start + span;
  if (end > fullMaxMs) {
    end = fullMaxMs;
    start = Math.max(fullMinMs, end - span);
  }
  return [start, end];
}

/**
 * Translates an existing viewport by deltaMs (e.g., dragging the minimap window)
 * without changing its duration and strictly clamped inside [fullMinMs, fullMaxMs].
 */
export function translateViewportRange(
  range: ViewportRangeMs,
  deltaMs: number,
  fullMinMs: number,
  fullMaxMs: number,
): ViewportRangeMs {
  const clamped = clampViewportRange(range, fullMinMs, fullMaxMs);
  const span = clamped[1] - clamped[0];
  let nextStart = clamped[0] + deltaMs;
  if (nextStart < fullMinMs) nextStart = fullMinMs;
  if (nextStart + span > fullMaxMs) nextStart = fullMaxMs - span;
  return [nextStart, nextStart + span];
}

/**
 * Shallow tolerance comparison to prevent bidirectional sync feedback loops
 * between OverviewMinimap and uPlot X-scales.
 */
export function rangesNearlyEqual(
  a: ViewportRangeMs | null,
  b: ViewportRangeMs | null,
  epsilonMs = 0.5,
): boolean {
  if (a === b) return true;
  if (!a || !b) return false;
  return Math.abs(a[0] - b[0]) <= epsilonMs && Math.abs(a[1] - b[1]) <= epsilonMs;
}
