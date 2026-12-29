import { formatTimestampLabel } from '../timestamp';
import { formatDuration, formatHz } from '../../shared/format';
import type {
  Finding,
  InspectionConfig,
  RegionHighlight,
  SamplingStats,
} from '../types';

function percentile(sorted: number[], p: number): number | null {
  if (sorted.length === 0) return null;
  const idx = Math.min(
    sorted.length - 1,
    Math.max(0, Math.floor((sorted.length - 1) * p)),
  );
  return sorted[idx] ?? null;
}

export interface TimestampAnalysisResult {
  sampling: SamplingStats;
  findings: Finding[];
  wasUnordered: boolean;
}

export function checkTimestamps(
  rawTimestampsMs: number[],
  rawSourceRows: number[],
  sortedTimestampsMs: number[],
  sortedSourceRows: number[],
  config: InspectionConfig,
): TimestampAnalysisResult {
  const findings: Finding[] = [];

  // 1. Check unordered timestamps on raw file order.
  let unorderedCount = 0;
  const unorderedExamples: string[] = [];
  const unorderedRegions: RegionHighlight[] = [];
  for (let i = 1; i < rawTimestampsMs.length; i += 1) {
    const prev = rawTimestampsMs[i - 1];
    const curr = rawTimestampsMs[i];
    if (prev !== undefined && curr !== undefined && curr < prev) {
      unorderedCount += 1;
      const prevRow = rawSourceRows[i - 1] ?? i;
      const currRow = rawSourceRows[i] ?? i + 1;
      unorderedRegions.push({
        kind: 'unordered',
        startTimeMs: curr,
        endTimeMs: prev,
        startRow: currRow,
        endRow: prevRow,
        label: `Unordered: row ${currRow}`,
      });
      if (unorderedExamples.length < 5) {
        unorderedExamples.push(
          `Row ${currRow} (${formatTimestampLabel(curr, config.timestampFormat)}) precedes row ${prevRow}`,
        );
      }
    }
  }

  if (unorderedCount > 0) {
    findings.push({
      id: 'unordered-timestamps',
      ruleId: 'SC-TIM-001',
      category: 'timing',
      status: 'flagged',
      severity: 'critical',
      title: 'Unordered timestamps',
      count: unorderedCount,
      summary: `Found ${unorderedCount} backwards time jump(s) in raw row order. Gap, flatline, and spike checks were run on a chronologically sorted view in memory (your file is untouched).`,
      whyItMatters:
        'Out-of-order samples corrupt rolling windows, derivatives, and resampling if fed directly into time-series models.',
      method: 'Compared each valid raw timestamp against the preceding valid timestamp (curr < prev).',
      parameterBasis: 'validated',
      evidenceSource: 'TsQuality timeliness/consistency checks',
      affectedAnalyses: ['Derivatives', 'Rolling windows', 'Resampling', 'Sequence models'],
      recommendation: 'Verify why rows arrived out of order (multi-thread logging or clock resets) and sort explicitly before modeling.',
      examples: unorderedExamples,
      regions: unorderedRegions,
    });
  }

  // 2. Check duplicate timestamps on sorted order.
  let duplicateCount = 0;
  const duplicateExamples: string[] = [];
  const duplicateRegions: RegionHighlight[] = [];
  for (let i = 1; i < sortedTimestampsMs.length; i += 1) {
    const prev = sortedTimestampsMs[i - 1];
    const curr = sortedTimestampsMs[i];
    if (prev !== undefined && curr !== undefined && curr === prev) {
      duplicateCount += 1;
      const prevRow = sortedSourceRows[i - 1] ?? i;
      const currRow = sortedSourceRows[i] ?? i + 1;
      duplicateRegions.push({
        kind: 'duplicate',
        startTimeMs: curr,
        endTimeMs: curr,
        startRow: prevRow,
        endRow: currRow,
        label: `Duplicate: rows ${prevRow} & ${currRow}`,
      });
      if (duplicateExamples.length < 5) {
        duplicateExamples.push(
          `Rows ${prevRow} & ${currRow} share ${formatTimestampLabel(curr, config.timestampFormat)}`,
        );
      }
    }
  }

  if (duplicateCount > 0) {
    findings.push({
      id: 'duplicate-timestamps',
      ruleId: 'SC-TIM-002',
      category: 'timing',
      status: 'flagged',
      severity: 'moderate',
      title: 'Duplicate timestamps',
      count: duplicateCount,
      summary: `Found ${duplicateCount} repeated timestamp(s).`,
      whyItMatters:
        'Duplicate timestamps often indicate re-transmitted packets or logging glitches and can bias frequency estimates or crash interpolation.',
      method: 'Sorted valid timestamps chronologically and counted consecutive equal values (Δt = 0).',
      parameterBasis: 'validated',
      evidenceSource: 'TsQuality consistency dimension',
      affectedAnalyses: ['Interpolation', 'Resampling', 'Rate estimation'],
      recommendation: 'Inspect whether duplicates hold identical values (safe to deduplicate) or conflicting readings (requires domain review).',
      examples: duplicateExamples,
      regions: duplicateRegions,
    });
  }

  // 3. Compute positive sampling intervals (Δt > 0).
  const positiveDeltas: number[] = [];
  for (let i = 1; i < sortedTimestampsMs.length; i += 1) {
    const prev = sortedTimestampsMs[i - 1];
    const curr = sortedTimestampsMs[i];
    if (prev !== undefined && curr !== undefined && curr > prev) {
      positiveDeltas.push(curr - prev);
    }
  }

  const sortedDeltas = [...positiveDeltas].sort((a, b) => a - b);
  const minDeltaMs = sortedDeltas[0] ?? null;
  const medianDeltaMs = percentile(sortedDeltas, 0.5);
  const p95DeltaMs = percentile(sortedDeltas, 0.95);
  const maxDeltaMs = sortedDeltas[sortedDeltas.length - 1] ?? null;

  let meanDeltaMs: number | null = null;
  let stdDeltaMs: number | null = null;
  let cv: number | null = null;

  if (positiveDeltas.length > 0) {
    meanDeltaMs = positiveDeltas.reduce((sum, d) => sum + d, 0) / positiveDeltas.length;
    const variance =
      positiveDeltas.reduce((sum, d) => sum + (d - meanDeltaMs!) ** 2, 0) /
      positiveDeltas.length;
    stdDeltaMs = Math.sqrt(variance);
    cv = meanDeltaMs > 0 ? stdDeltaMs / meanDeltaMs : null;
  }

  const estimatedHz = medianDeltaMs && medianDeltaMs > 0 ? 1000 / medianDeltaMs : null;
  const expectedPeriodMs =
    config.expectedHz && config.expectedHz > 0
      ? 1000 / config.expectedHz
      : medianDeltaMs;

  const sampling: SamplingStats = {
    expectedHz: config.expectedHz,
    estimatedHz,
    expectedPeriodMs,
    minDeltaMs,
    medianDeltaMs,
    p95DeltaMs,
    maxDeltaMs,
    meanDeltaMs,
    stdDeltaMs,
    cv,
  };

  // 4. Detect timestamp gaps (Δt > gapFactor * expectedPeriodMs).
  if (expectedPeriodMs !== null && expectedPeriodMs > 0) {
    const gapThresholdMs = expectedPeriodMs * config.gapFactor;
    const gapRegions: RegionHighlight[] = [];
    const gapExamples: string[] = [];

    for (let i = 1; i < sortedTimestampsMs.length; i += 1) {
      const prev = sortedTimestampsMs[i - 1];
      const curr = sortedTimestampsMs[i];
      if (prev === undefined || curr === undefined) continue;
      const delta = curr - prev;
      if (delta > gapThresholdMs) {
        const startRow = sortedSourceRows[i - 1] ?? i;
        const endRow = sortedSourceRows[i] ?? i + 1;
        gapRegions.push({
          kind: 'gap',
          startTimeMs: prev,
          endTimeMs: curr,
          startRow,
          endRow,
          label: `Gap: ${formatDuration(delta)}`,
        });
        if (gapExamples.length < 5) {
          gapExamples.push(
            `${formatDuration(delta)} between rows ${startRow} and ${endRow} (${formatTimestampLabel(prev, config.timestampFormat)} → ${formatTimestampLabel(curr, config.timestampFormat)})`,
          );
        }
      }
    }

    if (gapRegions.length > 0) {
      const totalGapMs = gapRegions.reduce((s, r) => s + (r.endTimeMs - r.startTimeMs), 0);
      findings.push({
        id: 'timestamp-gaps',
        ruleId: 'SC-TIM-003',
        category: 'timing',
        status: 'flagged',
        severity: 'moderate',
        title: 'Missing time intervals (gaps)',
        count: gapRegions.length,
        summary: `Detected ${gapRegions.length} gap(s) exceeding ${config.gapFactor}× the ${config.expectedHz ? 'expected' : 'median'} period (${gapThresholdMs.toFixed(1)} ms), totaling ${formatDuration(totalGapMs)}.`,
        whyItMatters:
          'Long pauses or dropped bursts break continuous-time assumptions in sliding windows, filters, and sequence models.',
        method: `Flagged consecutive positive intervals where Δt > ${config.gapFactor} × ${expectedPeriodMs.toFixed(2)} ms.`,
        parameterBasis: 'heuristic',
        evidenceSource: 'TsQuality completeness/timeliness; SignalCheck configurable factor',
        affectedAnalyses: ['Continuous sliding windows', 'FFT/spectral features', 'Sequence models'],
        recommendation: 'Segment the recording around large gaps or document missing intervals rather than interpolating blindly across dropouts.',
        examples: gapExamples,
        regions: gapRegions,
      });
    }

    // 5. Check sampling-rate mismatch when user provided expectedHz.
    if (config.expectedHz !== null && estimatedHz !== null) {
      const relDiff = Math.abs(estimatedHz - config.expectedHz) / config.expectedHz;
      if (relDiff > 0.1) {
        findings.push({
          id: 'sampling-rate-mismatch',
          ruleId: 'SC-TIM-004',
          category: 'timing',
          status: 'flagged',
          severity: 'moderate',
          title: 'Observed sampling rate differs from expected',
          count: 1,
          summary: `Median observed rate is ${formatHz(estimatedHz)}, which is ${(relDiff * 100).toFixed(1)}% away from the expected ${formatHz(config.expectedHz)}.`,
          whyItMatters:
            'Using the wrong sampling rate skews frequency bands, step counts, and window durations.',
          method: 'Compared median positive interval (1000 / median Δt) against user-specified expectedHz (>10% tolerance).',
          parameterBasis: 'heuristic',
          evidenceSource: 'SignalCheck configurable engineering heuristic',
          affectedAnalyses: ['Frequency-domain filters', 'Window lengths', 'Step/cadence metrics'],
          recommendation: 'Confirm the device logging configuration and update expectedHz or resample explicitly before frequency analysis.',
          examples: [`Expected ${formatHz(config.expectedHz)}, measured ${formatHz(estimatedHz)}`],
          regions: [],
        });
      }
    }

    // 6. Check sampling jitter using Coefficient of Variation (CV).
    const regularDeltas = positiveDeltas.filter((d) => d <= gapThresholdMs);
    if (regularDeltas.length > 5) {
      const regMean = regularDeltas.reduce((s, d) => s + d, 0) / regularDeltas.length;
      const regVar =
        regularDeltas.reduce((s, d) => s + (d - regMean) ** 2, 0) / regularDeltas.length;
      const regCv = regMean > 0 ? Math.sqrt(regVar) / regMean : 0;

      if (regCv > config.jitterCvThreshold) {
        findings.push({
          id: 'sampling-jitter',
          ruleId: 'SC-TIM-005',
          category: 'timing',
          status: 'flagged',
          severity: 'warning',
          title: 'Irregular sampling / jitter detected',
          count: 1,
          summary: `Outside of large gaps, interval variation (CV) is ${(regCv * 100).toFixed(1)}% (threshold ${(config.jitterCvThreshold * 100).toFixed(0)}%).`,
          whyItMatters:
            'Smartphone OS schedulers frequently produce jittery timestamps; spectral analysis (FFT) assumes uniform spacing unless resampled.',
          method: `Computed CV = std(Δt) / mean(Δt) over non-gap intervals (Δt ≤ ${gapThresholdMs.toFixed(1)} ms).`,
          parameterBasis: 'heuristic',
          evidenceSource: 'SignalCheck configurable engineering heuristic',
          affectedAnalyses: ['FFT/PSD spectral analysis', 'Uniform-grid FIR/IIR filters'],
          recommendation: 'Inspect the Sampling (Δt) histogram and Instant rate Hz track; resample onto a uniform grid before FFT.',
          examples: [
            `min=${minDeltaMs?.toFixed(1)} ms, median=${medianDeltaMs?.toFixed(1)} ms, p95=${p95DeltaMs?.toFixed(1)} ms, max=${maxDeltaMs?.toFixed(1)} ms`,
          ],
          regions: [],
        });
      }
    }
  }

  if (findings.length === 0) {
    findings.push({
      id: 'timing-pass',
      ruleId: 'SC-TIM-000',
      category: 'timing',
      status: 'pass',
      severity: 'info',
      title: 'Timestamps and sampling rate look consistent',
      count: 0,
      summary: `No duplicates, reversals, or gaps above ${config.gapFactor}× period. Median rate: ${formatHz(estimatedHz)}.`,
      whyItMatters: 'Regular, monotonic timestamps support reliable windowing, filtering, and feature extraction.',
      method: 'Checked monotonicity, Δt = 0 duplicates, gap threshold, and non-gap interval CV.',
      parameterBasis: 'heuristic',
      evidenceSource: 'TsQuality timeliness/consistency checks',
      affectedAnalyses: [],
      recommendation: 'No action needed for timing integrity.',
      examples: [],
      regions: [],
    });
  }

  return {
    sampling,
    findings,
    wasUnordered: unorderedCount > 0,
  };
}
