import type {
  Finding,
  InspectionConfig,
  PreparedSeries,
  RegionHighlight,
} from '../types';

function computeMedian(sorted: number[]): number {
  const n = sorted.length;
  if (n === 0) return 0;
  const mid = Math.floor(n / 2);
  if (n % 2 === 1) {
    return sorted[mid] ?? 0;
  }
  const left = sorted[mid - 1] ?? 0;
  const right = sorted[mid] ?? 0;
  return (left + right) / 2;
}

/**
 * Robust spike detection using Modified Z-score based on Median Absolute Deviation (MAD).
 * Mz = 0.6745 * (x - median) / MAD
 * Guards against MAD === 0 (constant or nearly-constant channels).
 */
export function checkSpikes(
  series: PreparedSeries,
  config: InspectionConfig,
): Finding[] {
  const findings: Finding[] = [];
  const threshold = config.spikeModifiedZThreshold;

  for (const channelName of series.channelNames) {
    const values = series.channels[channelName] ?? [];
    const finiteValues = values.filter((v): v is number => Number.isFinite(v));
    if (finiteValues.length < 10) continue;

    const sorted = [...finiteValues].sort((a, b) => a - b);
    const median = computeMedian(sorted);
    const absDevs = finiteValues.map((v) => Math.abs(v - median)).sort((a, b) => a - b);
    const mad = computeMedian(absDevs);

    // Avoid dividing by zero when a channel is constant or almost entirely flat.
    if (mad === 0) continue;

    const regions: RegionHighlight[] = [];
    const examples: string[] = [];

    for (let i = 0; i < values.length; i += 1) {
      const val = values[i];
      if (val === undefined || !Number.isFinite(val)) continue;
      const modifiedZ = (0.6745 * (val - median)) / mad;
      if (Math.abs(modifiedZ) > threshold) {
        const timeMs = series.timestampsMs[i] ?? 0;
        const rowNum = series.sourceRowNumbers[i] ?? i + 1;
        regions.push({
          kind: 'spike',
          channel: channelName,
          startTimeMs: timeMs,
          endTimeMs: timeMs,
          startRow: rowNum,
          endRow: rowNum,
          label: `Spike ${channelName}: ${val.toFixed(2)} (Mz=${modifiedZ.toFixed(1)})`,
        });
        if (examples.length < 5) {
          examples.push(
            `Row ${rowNum}: value ${val.toFixed(3)} (modified Z-score ${modifiedZ.toFixed(1)})`,
          );
        }
      }
    }

    if (regions.length > 0) {
      findings.push({
        id: `spikes-${channelName}`,
        ruleId: 'SC-SPK-001',
        category: 'spikes',
        status: 'flagged',
        severity: 'warning',
        title: `Unusual spike candidates in ${channelName}`,
        channel: channelName,
        count: regions.length,
        summary: `Flagged ${regions.length} sample(s) with |Modified Z-score| > ${threshold} (median=${median.toFixed(3)}, MAD=${mad.toFixed(3)}).`,
        whyItMatters:
          'Extreme values may be sensor glitches or genuine high-impact motion (like drops or jumps). Review highlighted points before dropping them.',
        method: `Modified Z-score = 0.6745 × (x − median) / MAD, flagging |Mz| > ${threshold}.`,
        parameterBasis: 'heuristic',
        evidenceSource: 'Iglewicz & Hoaglin (1993) Modified Z-score formulation (conservative threshold)',
        affectedAnalyses: ['Mean/SD summary statistics', 'Peak detection', 'Model scaling/normalization'],
        recommendation: 'Inspect flagged samples visually against surrounding context before treating them as corrupted measurements.',
        examples,
        regions,
      });
    }
  }

  if (findings.length === 0) {
    findings.push({
      id: 'spikes-pass',
      ruleId: 'SC-SPK-000',
      category: 'spikes',
      status: 'pass',
      severity: 'info',
      title: 'No unusual spike candidates detected',
      count: 0,
      summary: `No samples exceeded |Modified Z-score| > ${threshold} across ${series.channelNames.length} channel(s).`,
      whyItMatters: 'Values sit consistently relative to each channel’s typical spread.',
      method: `Modified Z-score = 0.6745 × (x − median) / MAD, threshold ${threshold}.`,
      parameterBasis: 'heuristic',
      evidenceSource: 'Iglewicz & Hoaglin (1993) Modified Z-score formulation',
      affectedAnalyses: [],
      recommendation: 'No action needed for extreme spikes.',
      examples: [],
      regions: [],
    });
  }

  return findings;
}
