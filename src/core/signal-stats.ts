export interface RollingStatsResult {
  mean: (number | null)[];
  std: (number | null)[];
}

/**
 * O(n) time-based trailing rolling mean and standard deviation.
 * Handles irregular timestamps and skips NaN/non-finite entries cleanly.
 */
export function computeRollingStats(
  values: (number | null)[],
  timestampsMs: number[],
  windowSeconds: number,
): RollingStatsResult {
  const n = values.length;
  const mean: (number | null)[] = new Array(n).fill(null);
  const std: (number | null)[] = new Array(n).fill(null);

  if (n === 0 || windowSeconds <= 0) {
    return { mean, std };
  }

  const windowMs = windowSeconds * 1000;
  let left = 0;
  let count = 0;
  let sum = 0;
  let sumSq = 0;

  for (let right = 0; right < n; right += 1) {
    const rightTs = timestampsMs[right];
    if (rightTs === undefined) continue;

    const val = values[right];
    if (val !== null && val !== undefined && Number.isFinite(val)) {
      count += 1;
      sum += val;
      sumSq += val * val;
    }

    while (left < right) {
      const leftTs = timestampsMs[left];
      if (leftTs !== undefined && rightTs - leftTs <= windowMs) break;
      const oldVal = values[left];
      if (oldVal !== null && oldVal !== undefined && Number.isFinite(oldVal)) {
        count -= 1;
        sum -= oldVal;
        sumSq -= oldVal * oldVal;
      }
      left += 1;
    }

    if (count > 0) {
      const m = sum / count;
      mean[right] = m;
      const variance = Math.max(0, sumSq / count - m * m);
      std[right] = Math.sqrt(variance);
    }
  }

  return { mean, std };
}

/**
 * Estimates local sampling rate (Hz) over a trailing time window.
 * Shows smartphone OS throttling or bursty dropouts cleanly over time.
 */
export function computeInstantaneousHz(
  timestampsMs: number[],
  windowSeconds: number,
): (number | null)[] {
  const n = timestampsMs.length;
  const rates: (number | null)[] = new Array(n).fill(null);
  if (n < 2 || windowSeconds <= 0) return rates;

  const windowMs = windowSeconds * 1000;
  let left = 0;

  for (let right = 1; right < n; right += 1) {
    const rightTs = timestampsMs[right];
    if (rightTs === undefined) continue;

    while (left < right - 1) {
      const leftTs = timestampsMs[left];
      if (leftTs !== undefined && rightTs - leftTs <= windowMs) break;
      left += 1;
    }

    const startTs = timestampsMs[left];
    if (startTs === undefined) continue;
    const spanSec = (rightTs - startTs) / 1000;
    const intervals = right - left;
    if (spanSec > 0 && intervals > 0) {
      rates[right] = intervals / spanSec;
    }
  }

  return rates;
}

/**
 * Continuity (%) = valid rows / expected rows over the recording duration.
 * Returns null if duration or reference rate is unavailable.
 */
export function computeContinuityPercent(
  validRows: number,
  durationMs: number | null,
  referenceHz: number | null,
): number | null {
  if (
    durationMs === null ||
    durationMs <= 0 ||
    referenceHz === null ||
    referenceHz <= 0
  ) {
    return null;
  }
  const expectedSamples = (durationMs / 1000) * referenceHz + 1;
  if (expectedSamples <= 0) return null;
  return Math.min(100, Math.max(0, (validRows / expectedSamples) * 100));
}

export function chooseDefaultWindowSeconds(durationMs: number | null): number {
  if (durationMs === null || durationMs <= 0) return 5;
  const sec = durationMs / 1000;
  if (sec <= 30) return 1;
  if (sec <= 120) return 2;
  if (sec <= 600) return 10;
  if (sec <= 1800) return 30;
  return 120;
}
