export type TimestampFormat =
  | 'iso'
  | 'unix-s'
  | 'unix-ms'
  | 'unix-us'
  | 'unix-ns'
  | 'elapsed-s'
  | 'monotonic-ns'
  | 'unknown';

export type TimestampOrigin = 'epoch' | 'relative' | 'monotonic' | 'unknown';

export type TimestampPrecision = 's' | 'ms' | 'us' | 'ns' | 'iso' | 'unknown';

export type CheckCategory =
  | 'completeness'
  | 'timing'
  | 'stability'
  | 'spikes'
  | 'range';

export type SensorPresetId = 'imu' | 'biometrics' | 'environment' | 'custom';

export type FindingSeverity = 'critical' | 'moderate' | 'warning' | 'info';

export type CheckStatus = 'pass' | 'flagged' | 'not-assessed' | 'not-applicable';

export type ParameterBasis =
  | 'validated'
  | 'manufacturer-spec'
  | 'library-default'
  | 'heuristic';

export type CsvDelimiter = ',' | ';' | '\t';

export type DecimalSeparator = '.' | ',';

export interface CsvDialectInfo {
  delimiter: CsvDelimiter;
  decimalSeparator: DecimalSeparator;
  hasHeader: boolean;
  /** Number of leading metadata/comment lines skipped before the table. */
  preambleLineCount: number;
  /** True when delimiter, decimal separator, or header detection is uncertain. */
  isAmbiguous: boolean;
  /** Plain-language reasons explaining any ambiguity for the user to confirm. */
  ambiguityReasons: string[];
}

export interface CsvParseOptions {
  delimiter?: CsvDelimiter;
  decimalSeparator?: DecimalSeparator;
  hasHeader?: boolean;
  skipRows?: number;
}

export interface ParsedCsvData {
  fileName: string;
  fileSizeBytes: number;
  headers: string[];
  rows: string[][];
  /** Exact 1-based source file line number for each row in `rows`. */
  sourceRowNumbers: number[];
  /** Leading metadata or comment lines preserved verbatim (not parsed as data). */
  preambleLines: string[];
  dialect: CsvDialectInfo;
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
  origin: TimestampOrigin;
  precision: TimestampPrecision;
  isAmbiguous: boolean;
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
  ruleId: string;
  category: CheckCategory;
  status: CheckStatus;
  severity: FindingSeverity;
  title: string;
  channel?: string;
  count: number;
  summary: string;
  whyItMatters: string;
  method: string;
  parameterBasis: ParameterBasis;
  evidenceSource: string;
  affectedAnalyses: string[];
  recommendation: string;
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
  /** Sorted timestamps in milliseconds (epoch ms for s/ms/iso; relative from anchor for us/ns/monotonic). */
  timestampsMs: number[];
  /** Exact raw timestamp string for the earliest valid sample (anchor for BigInt offsets). */
  originTimestampRaw: string | null;
  /** Exact BigInt anchor when parsed from high-precision integer timestamps (us/ns/monotonic-ns). */
  originTimestampBigInt: bigint | null;
  /** Preserved original timestamp strings matching each sorted sample. */
  rawTimestamps: string[];
  /** Timestamp origin classification. */
  timestampOrigin: TimestampOrigin;
  /** Timestamp precision classification. */
  timestampPrecision: TimestampPrecision;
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
  timestampOrigin: TimestampOrigin;
  timestampPrecision: TimestampPrecision;
  originTimestampRaw: string | null;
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
