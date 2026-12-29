export type DisplayRenderMode = 'native' | 'hybrid' | 'envelope';

export interface DisplayEnvelopeSeries {
  mode: DisplayRenderMode;
  samplesPerPixel: number;
  visibleSampleCount: number;
  plotWidthPx: number;
  gapBreakCount: number;
  /** X-axis timestamps in seconds (null entries are not used; Y arrays carry null gap breaks). */
  xSeconds: number[];
  /** Outer min values (or native values in native mode). null represents an explicit gap break. */
  min: (number | null)[];
  /** Outer max values (equals min in native mode). null represents an explicit gap break. */
  max: (number | null)[];
  /** Exact P10 values (null for gap breaks or native mode). */
  p10: (number | null)[];
  /** Exact P90 values (null for gap breaks or native mode). */
  p90: (number | null)[];
  /** Exact median values (null for gap breaks or native mode). */
  center: (number | null)[];
}

export interface ContinuousSegment {
  startIdx: number;
  endIdx: number; // inclusive
}

/**
 * Splits a sorted timestamp slice [viewStartIdx, viewEndIdx] into continuous
 * segments BEFORE any bucketing, so samples on opposite sides of a detected
 * timestamp gap are never aggregated together.
 */
export function splitContinuousSegments(
  timestampsMs: readonly number[],
  viewStartIdx: number,
  viewEndIdx: number,
  gapThresholdMs: number | null,
): ContinuousSegment[] {
  if (viewEndIdx < viewStartIdx) return [];
  if (gapThresholdMs === null || !Number.isFinite(gapThresholdMs) || gapThresholdMs <= 0) {
    return [{ startIdx: viewStartIdx, endIdx: viewEndIdx }];
  }

  const segments: ContinuousSegment[] = [];
  let segStart = viewStartIdx;

  for (let i = viewStartIdx + 1; i <= viewEndIdx; i += 1) {
    const prev = timestampsMs[i - 1];
    const curr = timestampsMs[i];
    if (prev !== undefined && curr !== undefined && curr - prev > gapThresholdMs) {
      segments.push({ startIdx: segStart, endIdx: i - 1 });
      segStart = i;
    }
  }
  segments.push({ startIdx: segStart, endIdx: viewEndIdx });
  return segments;
}

/**
 * Linear interpolation quantile (R/Hyndman-Fan Type 7; matches NumPy default).
 * pos = (n - 1) * q, interpolating linearly between floor(pos) and ceil(pos).
 */
function exactQuantile(sorted: number[], q: number): number {
  const n = sorted.length;
  if (n === 0) return Number.NaN;
  if (n === 1) return sorted[0]!;
  const pos = (n - 1) * q;
  const lo = Math.floor(pos);
  const hi = Math.ceil(pos);
  const loVal = sorted[lo]!;
  const hiVal = sorted[hi]!;
  if (lo === hi) return loVal;
  return loVal + (hiVal - loVal) * (pos - lo);
}

function lowerBound(arr: readonly number[], target: number): number {
  let lo = 0;
  let hi = arr.length;
  while (lo < hi) {
    const mid = (lo + hi) >> 1;
    if ((arr[mid] ?? -Infinity) < target) {
      lo = mid + 1;
    } else {
      hi = mid;
    }
  }
  return lo;
}

function upperBound(arr: readonly number[], target: number): number {
  let lo = 0;
  let hi = arr.length;
  while (lo < hi) {
    const mid = (lo + hi) >> 1;
    if ((arr[mid] ?? Infinity) <= target) {
      lo = mid + 1;
    } else {
      hi = mid;
    }
  }
  return lo - 1;
}

export interface BuildEnvelopeOptions {
  timestampsMs: readonly number[];
  values: readonly (number | null)[];
  viewMinMs: number;
  viewMaxMs: number;
  plotWidthPx: number;
  /** Existing gap threshold in ms (expectedPeriodMs * gapFactor). Null skips gap splitting (e.g., event-driven). */
  gapThresholdMs: number | null;
}

/**
 * Builds a display-only adaptive representation of a single time-series channel.
 * Never mutates input arrays.
 * - <= 2 samples/px: native full-resolution samples with explicit null gap breaks
 * - (2, 4] samples/px: hybrid (min/max envelope + centerline)
 * - > 4 samples/px: full exact Min-Max + exact P10-P90 + median envelope
 */
export function buildDisplayEnvelope(
  options: BuildEnvelopeOptions,
): DisplayEnvelopeSeries {
  const { timestampsMs, values, viewMinMs, viewMaxMs, gapThresholdMs } = options;
  const plotWidthPx = Math.max(1, Math.floor(options.plotWidthPx));
  const empty: DisplayEnvelopeSeries = {
    mode: 'native',
    samplesPerPixel: 0,
    visibleSampleCount: 0,
    plotWidthPx,
    gapBreakCount: 0,
    xSeconds: [],
    min: [],
    max: [],
    p10: [],
    p90: [],
    center: [],
  };

  if (timestampsMs.length === 0 || values.length === 0 || viewMaxMs <= viewMinMs) {
    return empty;
  }

  const startIdx = Math.max(0, lowerBound(timestampsMs, viewMinMs) - 1);
  const endIdx = Math.min(timestampsMs.length - 1, upperBound(timestampsMs, viewMaxMs) + 1);
  if (endIdx < startIdx) return empty;

  const visibleSampleCount = endIdx - startIdx + 1;
  const samplesPerPixel = visibleSampleCount / plotWidthPx;
  const mode: DisplayRenderMode =
    samplesPerPixel <= 2 ? 'native' : samplesPerPixel <= 4 ? 'hybrid' : 'envelope';

  const segments = splitContinuousSegments(timestampsMs, startIdx, endIdx, gapThresholdMs);
  const gapBreakCount = Math.max(0, segments.length - 1);

  const xSeconds: number[] = [];
  const min: (number | null)[] = [];
  const max: (number | null)[] = [];
  const p10: (number | null)[] = [];
  const p90: (number | null)[] = [];
  const center: (number | null)[] = [];

  const pushGapBreak = (prevEndMs: number, nextStartMs: number) => {
    xSeconds.push(((prevEndMs + nextStartMs) / 2) / 1000);
    min.push(null);
    max.push(null);
    p10.push(null);
    p90.push(null);
    center.push(null);
  };

  if (mode === 'native') {
    for (let s = 0; s < segments.length; s += 1) {
      const seg = segments[s]!;
      if (s > 0) {
        const prevSeg = segments[s - 1]!;
        pushGapBreak(
          timestampsMs[prevSeg.endIdx] ?? viewMinMs,
          timestampsMs[seg.startIdx] ?? viewMaxMs,
        );
      }
      for (let i = seg.startIdx; i <= seg.endIdx; i += 1) {
        const ts = timestampsMs[i];
        if (ts === undefined) continue;
        const val = values[i];
        const finite = val !== null && val !== undefined && Number.isFinite(val) ? val : null;
        xSeconds.push(ts / 1000);
        min.push(finite);
        max.push(finite);
        p10.push(finite);
        p90.push(finite);
        center.push(finite);
      }
    }

    return {
      mode,
      samplesPerPixel,
      visibleSampleCount,
      plotWidthPx,
      gapBreakCount,
      xSeconds,
      min,
      max,
      p10,
      p90,
      center,
    };
  }

  // Envelope / Hybrid mode: aggregate STRICTLY within each continuous segment.
  const viewSpanMs = viewMaxMs - viewMinMs;
  const sortBuffer: number[] = [];

  for (let s = 0; s < segments.length; s += 1) {
    const seg = segments[s]!;
    if (s > 0) {
      const prevSeg = segments[s - 1]!;
      pushGapBreak(
        timestampsMs[prevSeg.endIdx] ?? viewMinMs,
        timestampsMs[seg.startIdx] ?? viewMaxMs,
      );
    }

    const segStartMs = timestampsMs[seg.startIdx] ?? viewMinMs;
    const segEndMs = timestampsMs[seg.endIdx] ?? segStartMs;
    const segSpanMs = Math.max(0, segEndMs - segStartMs);
    const segPixels = Math.max(1, Math.round((segSpanMs / viewSpanMs) * plotWidthPx));
    const bucketCount = Math.min(seg.endIdx - seg.startIdx + 1, segPixels);
    const segLen = seg.endIdx - seg.startIdx + 1;

    for (let b = 0; b < bucketCount; b += 1) {
      const bStart = seg.startIdx + Math.floor((b * segLen) / bucketCount);
      const bEnd = seg.startIdx + Math.floor(((b + 1) * segLen) / bucketCount) - 1;
      if (bEnd < bStart) continue;

      let bMin = Infinity;
      let bMax = -Infinity;
      sortBuffer.length = 0;

      for (let i = bStart; i <= bEnd; i += 1) {
        const val = values[i];
        if (val === null || val === undefined || !Number.isFinite(val)) continue;
        if (val < bMin) bMin = val;
        if (val > bMax) bMax = val;
        sortBuffer.push(val);
      }

      const midIdx = (bStart + bEnd) >> 1;
      const repTs = timestampsMs[midIdx] ?? timestampsMs[bStart] ?? segStartMs;
      xSeconds.push(repTs / 1000);

      if (sortBuffer.length === 0) {
        min.push(null);
        max.push(null);
        p10.push(null);
        p90.push(null);
        center.push(null);
        continue;
      }

      sortBuffer.sort((a, bVal) => a - bVal);
      min.push(bMin);
      max.push(bMax);
      p10.push(exactQuantile(sortBuffer, 0.1));
      p90.push(exactQuantile(sortBuffer, 0.9));
      center.push(exactQuantile(sortBuffer, 0.5));
    }
  }

  return {
    mode,
    samplesPerPixel,
    visibleSampleCount,
    plotWidthPx,
    gapBreakCount,
    xSeconds,
    min,
    max,
    p10,
    p90,
    center,
  };
}

export interface RobustYRange {
  focusMin: number;
  focusMax: number;
  trueMin: number;
  trueMax: number;
  p1: number;
  p99: number;
  offScaleAbove: number;
  offScaleBelow: number;
}

/**
 * Computes an optional P1–P99 display Y range so a few extreme spikes do not
 * squash a stable baseline. Never modifies underlying values.
 */
export function computeRobustYRange(
  values: readonly (number | null)[],
  paddingFraction = 0.12,
): RobustYRange | null {
  const finite: number[] = [];
  let trueMin = Infinity;
  let trueMax = -Infinity;

  for (let i = 0; i < values.length; i += 1) {
    const v = values[i];
    if (v === null || v === undefined || !Number.isFinite(v)) continue;
    finite.push(v);
    if (v < trueMin) trueMin = v;
    if (v > trueMax) trueMax = v;
  }

  if (finite.length < 10) return null;

  finite.sort((a, b) => a - b);
  const p1 = exactQuantile(finite, 0.01);
  const p99 = exactQuantile(finite, 0.99);
  const span = Math.max(1e-6, p99 - p1);
  const pad = span * paddingFraction;
  const focusMin = p1 - pad;
  const focusMax = p99 + pad;

  let offScaleAbove = 0;
  let offScaleBelow = 0;
  for (let i = 0; i < finite.length; i += 1) {
    const v = finite[i]!;
    if (v > focusMax) offScaleAbove += 1;
    else if (v < focusMin) offScaleBelow += 1;
  }

  return {
    focusMin,
    focusMax,
    trueMin,
    trueMax,
    p1,
    p99,
    offScaleAbove,
    offScaleBelow,
  };
}
