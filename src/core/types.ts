export type TimestampFormat = 'iso' | 'unix-ms' | 'unix-s' | 'elapsed-s' | 'unknown';

export type CheckCategory =
  | 'completeness'
  | 'timing'
  | 'stability'
  | 'spikes'
  | 'range';

export type SensorPresetId = 'imu' | 'biometrics' | 'environment' | 'custom';

export type FindingSeverity = 'pass' | 'info' | 'warning';

export interface ParsedCsvData {
  fileName: string;
  fileSizeBytes: number;
  headers: string[];
  rows: string[][];
  rowCount: number;
  warnings: string[];
}

export interface ColumnProfile {
  name: string;
  index: number;
  nonEmptyCount: number;
  numericCount: number;
  numericRatio: number;
  isLikelyNumeric: boolean;
}

export interface TimestampDetectionResult {
  columnIndex: number;
  columnName: string;
  format: TimestampFormat;
  confidence: number;
  validCount: number;
  invalidCount: number;
}

export interface InspectionConfig {
  timestampColumnIndex: number;
  timestampFormat: TimestampFormat;
  channelIndices: number[];
  expectedHz: number | null;
  gapFactor: number;
  jitterCvThreshold: number;
  flatlineMinSamples: number;
  flatlineEpsilon: number;
  spikeModifiedZThreshold: number;
  /** Optional physical lower bound applied across selected channels. */
  rangeMin: number | null;
  /** Optional physical upper bound applied across selected channels. */
  rangeMax: number | null;
  presetId: SensorPresetId;
}

export interface RegionHighlight {
  kind: 'gap' | 'flatline' | 'spike' | 'missing' | 'duplicate' | 'unordered' | 'out-of-range';
  channel?: string;
  startTimeMs: number;
  endTimeMs: number;
  startRow: number;
  endRow: number;
  label: string;
}

export interface Finding {
  id: string;
  category: CheckCategory;
  severity: FindingSeverity;
  title: string;
  channel?: string;
  count: number;
  summary: string;
  whyItMatters: string;
  method: string;
  examples: string[];
  regions: RegionHighlight[];
}

export interface SamplingStats {
  expectedHz: number | null;
  estimatedHz: number | null;
  expectedPeriodMs: number | null;
  minDeltaMs: number | null;
  medianDeltaMs: number | null;
  p95DeltaMs: number | null;
  maxDeltaMs: number | null;
  meanDeltaMs: number | null;
  stdDeltaMs: number | null;
  cv: number | null;
}

export interface PreparedSeries {
  channelNames: string[];
  /** Sorted timestamps in milliseconds (epoch or relative from 0). */
  timestampsMs: number[];
  /** Original 1-based CSV row numbers matching each sorted sample. */
  sourceRowNumbers: number[];
  /** Numeric values per channel (NaN for missing/invalid entries). */
  channels: Record<string, number[]>;
  /** True if rows had to be sorted chronologically for signal checks. */
  wasReorderedForAnalysis: boolean;
  /** Number of rows with unparseable timestamps omitted from the sorted series. */
  droppedTimestampRows: number;
}

export interface InspectionReport {
  fileName: string;
  fileSizeBytes: number;
  inspectedAtIso: string;
  totalRows: number;
  validTimestampRows: number;
  durationMs: number | null;
  timestampColumn: string;
  timestampFormat: TimestampFormat;
  channels: string[];
  config: InspectionConfig;
  sampling: SamplingStats;
  findings: Finding[];
  highlights: RegionHighlight[];
  series: PreparedSeries;
}

export const DEFAULT_THRESHOLDS = {
  gapFactor: 2.5,
  jitterCvThreshold: 0.25,
  flatlineMinSamples: 10,
  flatlineEpsilon: 1e-6,
  spikeModifiedZThreshold: 6,
  rangeMin: null as number | null,
  rangeMax: null as number | null,
  presetId: 'imu' as SensorPresetId,
};
