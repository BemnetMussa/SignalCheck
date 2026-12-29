import { formatPercent } from '../../shared/format';
import type { Finding, PreparedSeries, RegionHighlight } from '../types';

export function checkMissingValues(
  series: PreparedSeries,
  droppedTimestampRows: number,
  totalRawRows: number,
): Finding[] {
  const findings: Finding[] = [];

  if (droppedTimestampRows > 0) {
    findings.push({
      id: 'missing-timestamps',
      ruleId: 'SC-CMP-001',
      category: 'completeness',
      status: 'flagged',
      severity: 'critical',
      title: 'Invalid or missing timestamps',
      count: droppedTimestampRows,
      summary: `${droppedTimestampRows} of ${totalRawRows} rows (${formatPercent(droppedTimestampRows, totalRawRows)}) had empty or unparseable timestamps and were excluded from timing/signal plots.`,
      whyItMatters:
        'Rows without valid timestamps cannot be aligned on the time axis, which distorts duration, sampling rate, and windowed features.',
      method: 'Each row in the selected timestamp column was parsed with the confirmed format.',
      parameterBasis: 'validated',
      evidenceSource: 'TsQuality completeness dimension; SaQC flagNAN',
      affectedAnalyses: ['Time-domain windowing', 'Resampling', 'FFT/spectral analysis', 'Duration estimates'],
      recommendation: 'Inspect the excluded CSV row numbers for blank lines, corrupted writes, or mixed timestamp formats before downstream analysis.',
      examples: ['Check the source CSV for blank lines, corrupted rows, or mixed date formats.'],
      regions: [],
    });
  }

  for (const channelName of series.channelNames) {
    const values = series.channels[channelName] ?? [];
    let missingCount = 0;
    const regions: RegionHighlight[] = [];
    const examples: string[] = [];

    let runStartIdx: number | null = null;
    for (let i = 0; i < values.length; i += 1) {
      const val = values[i];
      const isMissing = val === undefined || !Number.isFinite(val);
      if (isMissing) {
        missingCount += 1;
        if (runStartIdx === null) {
          runStartIdx = i;
        }
      } else if (runStartIdx !== null) {
        const startTimeMs = series.timestampsMs[runStartIdx] ?? 0;
        const endTimeMs = series.timestampsMs[i - 1] ?? startTimeMs;
        const startRow = series.sourceRowNumbers[runStartIdx] ?? runStartIdx + 1;
        const endRow = series.sourceRowNumbers[i - 1] ?? startRow;
        regions.push({
          kind: 'missing',
          channel: channelName,
          startTimeMs,
          endTimeMs,
          startRow,
          endRow,
          label: `Missing ${channelName} (${i - runStartIdx} sample${i - runStartIdx === 1 ? '' : 's'})`,
        });
        if (examples.length < 5) {
          examples.push(
            startRow === endRow
              ? `Row ${startRow}`
              : `Rows ${startRow}–${endRow} (${i - runStartIdx} samples)`,
          );
        }
        runStartIdx = null;
      }
    }

    if (runStartIdx !== null && values.length > 0) {
      const lastIdx = values.length - 1;
      const startTimeMs = series.timestampsMs[runStartIdx] ?? 0;
      const endTimeMs = series.timestampsMs[lastIdx] ?? startTimeMs;
      const startRow = series.sourceRowNumbers[runStartIdx] ?? runStartIdx + 1;
      const endRow = series.sourceRowNumbers[lastIdx] ?? startRow;
      regions.push({
        kind: 'missing',
        channel: channelName,
        startTimeMs,
        endTimeMs,
        startRow,
        endRow,
        label: `Missing ${channelName} (${values.length - runStartIdx} samples)`,
      });
      if (examples.length < 5) {
        examples.push(
          startRow === endRow
            ? `Row ${startRow}`
            : `Rows ${startRow}–${endRow} (${values.length - runStartIdx} samples)`,
        );
      }
    }

    if (missingCount > 0) {
      findings.push({
        id: `missing-values-${channelName}`,
        ruleId: 'SC-CMP-002',
        category: 'completeness',
        status: 'flagged',
        severity: 'moderate',
        title: `Missing or invalid values in ${channelName}`,
        channel: channelName,
        count: missingCount,
        summary: `${missingCount} of ${values.length} samples (${formatPercent(missingCount, values.length)}) are empty, NaN, infinite, or non-numeric.`,
        whyItMatters:
          'Missing or non-numeric readings can break filters, FFTs, and ML feature pipelines unless explicitly handled before analysis.',
        method: 'Checked each cell with strict finite-number parsing (empty strings, NaN, Infinity, and text fail).',
        parameterBasis: 'validated',
        evidenceSource: 'TsQuality completeness dimension; SaQC flagNAN',
        affectedAnalyses: ['Digital filters', 'FFT/spectral features', 'ML feature extraction'],
        recommendation: 'Decide explicitly whether to mask, segment around, or impute missing intervals based on gap length.',
        examples,
        regions,
      });
    }
  }

  if (findings.length === 0) {
    findings.push({
      id: 'completeness-pass',
      ruleId: 'SC-CMP-000',
      category: 'completeness',
      status: 'pass',
      severity: 'info',
      title: 'No missing or invalid values detected',
      count: 0,
      summary: `All ${totalRawRows} rows parsed cleanly with valid timestamps and finite numeric values across ${series.channelNames.length} channel(s).`,
      whyItMatters: 'Complete numeric records can enter downstream analysis without unexpected NaN propagation.',
      method: 'Strict timestamp parsing and finite-number validation across all selected channels.',
      parameterBasis: 'validated',
      evidenceSource: 'TsQuality completeness dimension; SaQC flagNAN',
      affectedAnalyses: [],
      recommendation: 'No action needed for completeness.',
      examples: [],
      regions: [],
    });
  }

  return findings;
}
