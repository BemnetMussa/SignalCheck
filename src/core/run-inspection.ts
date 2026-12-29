import { parseNumericValue, parseTimestampColumn } from './timestamp';
import { checkMissingValues } from './checks/missing-values';
import { checkDuplicateRecords } from './checks/duplicate-records';
import { checkTimestamps } from './checks/timestamps';
import { checkFlatlines } from './checks/flatlines';
import { checkSpikes } from './checks/spikes';
import { checkRangeBounds } from './checks/range-bounds';
import type {
  InspectionConfig,
  InspectionReport,
  ParsedCsvData,
  PreparedSeries,
  RegionHighlight,
} from './types';

interface IndexedSample {
  timestampMs: number;
  timestampBigInt: bigint | null;
  rawTimestamp: string;
  sourceRow: number;
  rawIndex: number;
  values: Record<string, number>;
}

export function runInspection(
  csv: ParsedCsvData,
  config: InspectionConfig,
): InspectionReport {
  const channelNames = config.channelIndices.map(
    (idx) => csv.headers[idx] ?? `column_${idx + 1}`,
  );
  const timestampColumn = csv.headers[config.timestampColumnIndex] ?? 'timestamp';

  const parsedTs = parseTimestampColumn(
    csv.rows.map((row) => row[config.timestampColumnIndex]),
    config.timestampFormat,
  );

  const rawSamples: IndexedSample[] = [];
  let droppedTimestampRows = 0;

  for (let i = 0; i < csv.rows.length; i += 1) {
    const row = csv.rows[i];
    if (!row) continue;
    const tsMs = parsedTs.timestampsMs[i];
    if (tsMs === null || tsMs === undefined || !Number.isFinite(tsMs)) {
      droppedTimestampRows += 1;
      continue;
    }

    const values: Record<string, number> = {};
    for (let c = 0; c < config.channelIndices.length; c += 1) {
      const colIdx = config.channelIndices[c]!;
      const name = channelNames[c]!;
      values[name] = parseNumericValue(row[colIdx], csv.dialect.decimalSeparator);
    }

    rawSamples.push({
      timestampMs: tsMs,
      timestampBigInt: parsedTs.timestampsBigInt[i] ?? null,
      rawTimestamp: parsedTs.rawTimestamps[i] ?? '',
      sourceRow: csv.sourceRowNumbers[i] ?? i + 2, // exact 1-based source file row
      rawIndex: i,
      values,
    });
  }

  const rawTimestampsMs = rawSamples.map((s) => s.timestampMs);
  const rawSourceRows = rawSamples.map((s) => s.sourceRow);

  // Create a chronologically sorted view in memory; compare BigInt when present for exact ordering.
  const sortedSamples = [...rawSamples].sort((a, b) => {
    if (a.timestampBigInt !== null && b.timestampBigInt !== null) {
      if (a.timestampBigInt < b.timestampBigInt) return -1;
      if (a.timestampBigInt > b.timestampBigInt) return 1;
      return a.rawIndex - b.rawIndex;
    }
    return a.timestampMs === b.timestampMs
      ? a.rawIndex - b.rawIndex
      : a.timestampMs - b.timestampMs;
  });

  const sortedTimestampsMs = sortedSamples.map((s) => s.timestampMs);
  const sortedSourceRows = sortedSamples.map((s) => s.sourceRow);
  const sortedRawTimestamps = sortedSamples.map((s) => s.rawTimestamp);

  const channels: Record<string, number[]> = {};
  for (const name of channelNames) {
    channels[name] = sortedSamples.map((s) => s.values[name] ?? Number.NaN);
  }

  const timestampResult = checkTimestamps(
    rawTimestampsMs,
    rawSourceRows,
    sortedTimestampsMs,
    sortedSourceRows,
    config,
  );

  const series: PreparedSeries = {
    channelNames,
    timestampsMs: sortedTimestampsMs,
    originTimestampRaw: parsedTs.originTimestampRaw,
    originTimestampBigInt: parsedTs.originTimestampBigInt,
    rawTimestamps: sortedRawTimestamps,
    timestampOrigin: parsedTs.origin,
    timestampPrecision: parsedTs.precision,
    sourceRowNumbers: sortedSourceRows,
    channels,
    wasReorderedForAnalysis: timestampResult.wasUnordered,
    droppedTimestampRows,
  };

  const missingFindings = checkMissingValues(series, droppedTimestampRows, csv.rowCount);
  const duplicateRecordFindings = checkDuplicateRecords(csv);
  const flatlineFindings = checkFlatlines(series, config);
  const spikeFindings = checkSpikes(series, config);
  const rangeFindings = checkRangeBounds(series, config);

  const findings = [
    ...missingFindings,
    ...duplicateRecordFindings,
    ...timestampResult.findings,
    ...flatlineFindings,
    ...spikeFindings,
    ...rangeFindings,
  ];

  const highlights: RegionHighlight[] = findings.flatMap((f) => f.regions);
  const firstTs = sortedTimestampsMs[0];
  const lastTs = sortedTimestampsMs[sortedTimestampsMs.length - 1];
  const durationMs =
    firstTs !== undefined && lastTs !== undefined && lastTs >= firstTs
      ? lastTs - firstTs
      : null;

  return {
    fileName: csv.fileName,
    fileSizeBytes: csv.fileSizeBytes,
    inspectedAtIso: new Date().toISOString(),
    totalRows: csv.rowCount,
    validTimestampRows: sortedSamples.length,
    durationMs,
    timestampColumn,
    timestampFormat: config.timestampFormat,
    timestampOrigin: parsedTs.origin,
    timestampPrecision: parsedTs.precision,
    originTimestampRaw: parsedTs.originTimestampRaw,
    channels: channelNames,
    config,
    sampling: timestampResult.sampling,
    findings,
    highlights,
    series,
  };
}
