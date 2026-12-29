import type {
  Finding,
  InspectionConfig,
  PreparedSeries,
  RegionHighlight,
} from '../types';

/**
 * Optional physical range check across selected channels.
 * Only flags findings when rangeMin or rangeMax is configured.
 */
export function checkRangeBounds(
  series: PreparedSeries,
  config: InspectionConfig,
): Finding[] {
  const { rangeMin, rangeMax } = config;
  if (rangeMin === null && rangeMax === null) {
    return [];
  }

  const findings: Finding[] = [];
  const boundsLabel = [
    rangeMin !== null ? `min ${rangeMin}` : null,
    rangeMax !== null ? `max ${rangeMax}` : null,
  ]
    .filter(Boolean)
    .join(', ');

  for (const channelName of series.channelNames) {
    const values = series.channels[channelName] ?? [];
    const regions: RegionHighlight[] = [];
    const examples: string[] = [];

    for (let i = 0; i < values.length; i += 1) {
      const val = values[i];
      if (val === undefined || !Number.isFinite(val)) continue;
      const belowMin = rangeMin !== null && val < rangeMin;
      const aboveMax = rangeMax !== null && val > rangeMax;
      if (!belowMin && !aboveMax) continue;

      const timeMs = series.timestampsMs[i] ?? 0;
      const rowNum = series.sourceRowNumbers[i] ?? i + 1;
      regions.push({
        kind: 'out-of-range',
        channel: channelName,
        startTimeMs: timeMs,
        endTimeMs: timeMs,
        startRow: rowNum,
        endRow: rowNum,
        label: `Out of range ${channelName}: ${val.toFixed(2)}`,
      });
      if (examples.length < 5) {
        examples.push(
          `Row ${rowNum}: value ${val.toFixed(3)} (${belowMin ? `< ${rangeMin}` : `> ${rangeMax}`})`,
        );
      }
    }

    if (regions.length > 0) {
      findings.push({
        id: `range-${channelName}`,
        ruleId: 'SC-RNG-001',
        category: 'range',
        status: 'flagged',
        severity: 'moderate',
        title: `Out-of-range values in ${channelName}`,
        channel: channelName,
        count: regions.length,
        summary: `Found ${regions.length} sample(s) outside the configured bounds (${boundsLabel}).`,
        whyItMatters:
          'Readings outside plausible physical limits usually indicate sensor dropouts, encoding errors (e.g., -1 sentinel values), or wrong units.',
        method: `Checked each finite sample against configured bounds (${boundsLabel}).`,
        parameterBasis: 'heuristic',
        evidenceSource: 'TsQuality validity dimension; SaQC flagRange',
        affectedAnalyses: ['Summary statistics', 'Thresholding/classification', 'Feature scaling'],
        recommendation: 'Verify device units and confirm whether out-of-range values represent sentinel error codes before excluding them.',
        examples,
        regions,
      });
    }
  }

  if (findings.length === 0) {
    findings.push({
      id: 'range-pass',
      ruleId: 'SC-RNG-000',
      category: 'range',
      status: 'pass',
      severity: 'info',
      title: 'All values within configured range',
      count: 0,
      summary: `Every finite reading stayed within (${boundsLabel}) across ${series.channelNames.length} channel(s).`,
      whyItMatters: 'Values fall within plausible physical limits for this sensor type.',
      method: `Checked each finite sample against configured bounds (${boundsLabel}).`,
      parameterBasis: 'heuristic',
      evidenceSource: 'TsQuality validity dimension; SaQC flagRange',
      affectedAnalyses: [],
      recommendation: 'No action needed for configured range bounds.',
      examples: [],
      regions: [],
    });
  }

  return findings;
}
