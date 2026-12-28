export interface HistogramBin {
  startMs: number;
  endMs: number;
  count: number;
  isGapTail: boolean;
}

export interface SamplingHistogramResult {
  bins: HistogramBin[];
  totalIntervals: number;
  nonGapIntervals: number;
  gapIntervals: number;
  minMs: number;
  maxMs: number;
  maxBinCount: number;
  displayMaxMs: number;
}

/**
 * Computes a clean histogram of consecutive positive timestamp intervals (Δt).
 * Caps the x-axis at the 98th percentile (or gap threshold, whichever is larger)
 * so one massive dropout gap does not squash the entire main distribution into 1 bar.
 */
export function buildSamplingHistogram(
  sortedTimestampsMs: number[],
  expectedPeriodMs: number | null,
  gapFactor: number,
  binCount = 24,
): SamplingHistogramResult | null {
  const deltas: number[] = [];
  for (let i = 1; i < sortedTimestampsMs.length; i += 1) {
    const prev = sortedTimestampsMs[i - 1];
    const curr = sortedTimestampsMs[i];
    if (prev !== undefined && curr !== undefined && curr > prev) {
      deltas.push(curr - prev);
    }
  }

  if (deltas.length === 0) return null;

  const sorted = [...deltas].sort((a, b) => a - b);
  const minMs = sorted[0] ?? 0;
  const maxMs = sorted[sorted.length - 1] ?? minMs;
  const p98Idx = Math.min(sorted.length - 1, Math.floor((sorted.length - 1) * 0.98));
  const p98Ms = sorted[p98Idx] ?? maxMs;
  const gapThresholdMs =
    expectedPeriodMs && expectedPeriodMs > 0 ? expectedPeriodMs * gapFactor : null;

  const nonGapIntervals = gapThresholdMs
    ? deltas.filter((d) => d <= gapThresholdMs).length
    : deltas.length;
  const gapIntervals = deltas.length - nonGapIntervals;

  let displayMaxMs = Math.max(p98Ms, gapThresholdMs ? gapThresholdMs * 1.1 : p98Ms);
  if (displayMaxMs <= minMs) {
    // Constant sampling rate: pad slightly around minMs so the single peak sits centered.
    const pad = Math.max(1, minMs * 0.1);
    displayMaxMs = minMs + pad;
  }
  const displayMinMs = displayMaxMs === maxMs ? minMs : Math.max(0, minMs - (displayMaxMs - minMs) * 0.05);
  const span = Math.max(1e-6, displayMaxMs - displayMinMs);
  const binWidth = span / binCount;

  const bins: HistogramBin[] = Array.from({ length: binCount }, (_, idx) => {
    const startMs = displayMinMs + idx * binWidth;
    const endMs = startMs + binWidth;
    return {
      startMs,
      endMs,
      count: 0,
      isGapTail: gapThresholdMs !== null && startMs > gapThresholdMs,
    };
  });

  for (const delta of deltas) {
    if (delta > displayMaxMs) {
      const last = bins[bins.length - 1];
      if (last) {
        last.count += 1;
        last.isGapTail = gapThresholdMs !== null && delta > gapThresholdMs;
      }
      continue;
    }
    const rawIdx = Math.floor((delta - displayMinMs) / binWidth);
    const idx = Math.min(binCount - 1, Math.max(0, rawIdx));
    const bin = bins[idx];
    if (bin) bin.count += 1;
  }

  const maxBinCount = Math.max(1, ...bins.map((b) => b.count));

  return {
    bins,
    totalIntervals: deltas.length,
    nonGapIntervals,
    gapIntervals,
    minMs,
    maxMs,
    maxBinCount,
    displayMaxMs,
  };
}
