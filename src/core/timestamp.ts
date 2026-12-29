import type {
  DecimalSeparator,
  TimestampDetectionResult,
  TimestampFormat,
  TimestampOrigin,
  TimestampPrecision,
} from './types';

const ISO_DATE_PATTERN =
  /^\d{4}-\d{2}-\d{2}(?:[T\s]\d{2}:\d{2}(?::\d{2}(?:\.\d+)?)?(?:Z|[+-]\d{2}:?\d{2})?)?$/;

const STRICT_INT_PATTERN = /^[+-]?\d+$/;

const COMMON_TIMESTAMP_HEADERS = [
  'timestamp',
  'time',
  'datetime',
  'date_time',
  'ts',
  'epoch',
  'time_ms',
  'time_s',
  'time_us',
  'time_ns',
  'elapsed',
  'elapsed_s',
  'elapsed_ns',
  't',
];

const UNIX_S_MIN = 946_684_800; // 2000-01-01T00:00:00Z
const UNIX_S_MAX = 4_102_444_800; // 2100-01-01T00:00:00Z
const UNIX_MS_MIN = 946_684_800_000;
const UNIX_MS_MAX = 4_102_444_800_000;
const UNIX_US_MIN = 946_684_800_000_000n;
const UNIX_US_MAX = 4_102_444_800_000_000n;
const UNIX_NS_MIN = 946_684_800_000_000_000n;
const UNIX_NS_MAX = 4_102_444_800_000_000_000n;

/** Minimum digit count treated as a potential monotonic nanosecond clock when non-epoch. */
const MONOTONIC_NS_MIN = 1_000_000_000_000n; // >= 1,000 s in ns (13+ digits)

export function getTimestampMetadata(format: TimestampFormat): {
  origin: TimestampOrigin;
  precision: TimestampPrecision;
} {
  switch (format) {
    case 'iso':
      return { origin: 'epoch', precision: 'iso' };
    case 'unix-s':
      return { origin: 'epoch', precision: 's' };
    case 'unix-ms':
      return { origin: 'epoch', precision: 'ms' };
    case 'unix-us':
      return { origin: 'epoch', precision: 'us' };
    case 'unix-ns':
      return { origin: 'epoch', precision: 'ns' };
    case 'elapsed-s':
      return { origin: 'relative', precision: 's' };
    case 'monotonic-ns':
      return { origin: 'monotonic', precision: 'ns' };
    case 'unknown':
      return { origin: 'unknown', precision: 'unknown' };
  }
}

export function isBigIntTimestampFormat(format: TimestampFormat): boolean {
  return format === 'unix-us' || format === 'unix-ns' || format === 'monotonic-ns';
}

export function parseNumericValue(
  raw: string | undefined,
  decimalSeparator: DecimalSeparator = '.',
): number {
  if (raw === undefined) return Number.NaN;
  const trimmed = raw.trim();
  if (trimmed === '') return Number.NaN;
  const normalized =
    decimalSeparator === ',' ? trimmed.replace(',', '.') : trimmed;
  // Reject values that still contain a stray comma after single replacement (e.g., "1,2,3").
  if (decimalSeparator === ',' && normalized.includes(',')) {
    return Number.NaN;
  }
  const num = Number(normalized);
  return Number.isFinite(num) ? num : Number.NaN;
}

/**
 * Strictly parses an integer timestamp string into BigInt without touching Number.
 */
export function parseBigIntTimestamp(raw: string | undefined): bigint | null {
  if (raw === undefined) return null;
  const trimmed = raw.trim();
  if (!STRICT_INT_PATTERN.test(trimmed)) return null;
  try {
    return BigInt(trimmed);
  } catch {
    return null;
  }
}

/**
 * Converts a BigInt timestamp offset (ts - anchor) into JS Number milliseconds.
 * Subtraction happens strictly in BigInt before conversion to preserve precision.
 */
export function convertBigIntOffsetToMs(
  tsBigInt: bigint,
  anchorBigInt: bigint,
  precision: TimestampPrecision,
): number {
  const delta = tsBigInt - anchorBigInt;
  if (precision === 'ns') {
    return Number(delta) / 1_000_000;
  }
  if (precision === 'us') {
    return Number(delta) / 1_000;
  }
  if (precision === 'ms') {
    return Number(delta);
  }
  return Number(delta) * 1000;
}

/**
 * Parses standard precision timestamps directly into JS Number ms.
 * High-precision integer formats (unix-us, unix-ns, monotonic-ns) intentionally
 * return NaN here so callers use the BigInt-safe offset path instead.
 */
export function parseTimestampMs(raw: string | undefined, format: TimestampFormat): number {
  if (raw === undefined) return Number.NaN;
  const trimmed = raw.trim();
  if (trimmed === '') return Number.NaN;

  switch (format) {
    case 'iso': {
      const normalized =
        trimmed.includes(' ') && !trimmed.includes('T')
          ? trimmed.replace(' ', 'T')
          : trimmed;
      const ms = Date.parse(normalized);
      return Number.isFinite(ms) ? ms : Number.NaN;
    }
    case 'unix-ms': {
      const value = parseNumericValue(trimmed);
      return Number.isFinite(value) ? value : Number.NaN;
    }
    case 'unix-s':
    case 'elapsed-s': {
      const value = parseNumericValue(trimmed);
      return Number.isFinite(value) ? value * 1000 : Number.NaN;
    }
    case 'unix-us':
    case 'unix-ns':
    case 'monotonic-ns':
    case 'unknown':
      return Number.NaN;
  }
}

function isMostlyNonDecreasingBigInt(values: bigint[]): number {
  if (values.length <= 1) return 1;
  let ok = 0;
  for (let i = 1; i < values.length; i += 1) {
    const prev = values[i - 1];
    const curr = values[i];
    if (prev !== undefined && curr !== undefined && curr >= prev) {
      ok += 1;
    }
  }
  return ok / (values.length - 1);
}

export function detectTimestampFormat(samples: string[]): {
  format: TimestampFormat;
  origin: TimestampOrigin;
  precision: TimestampPrecision;
  isAmbiguous: boolean;
  validCount: number;
  invalidCount: number;
  confidence: number;
} {
  const nonEmpty = samples.map((s) => s.trim()).filter((s) => s !== '');
  if (nonEmpty.length === 0) {
    return {
      format: 'unknown',
      origin: 'unknown',
      precision: 'unknown',
      isAmbiguous: false,
      validCount: 0,
      invalidCount: 0,
      confidence: 0,
    };
  }

  let isoValid = 0;
  let unixNsValid = 0;
  let unixUsValid = 0;
  let unixMsValid = 0;
  let unixSValid = 0;
  let numericValid = 0;
  const bigInts: bigint[] = [];

  for (const value of nonEmpty) {
    if (ISO_DATE_PATTERN.test(value)) {
      const parsed = parseTimestampMs(value, 'iso');
      if (Number.isFinite(parsed)) {
        isoValid += 1;
      }
      continue;
    }

    const bi = parseBigIntTimestamp(value);
    if (bi !== null) {
      bigInts.push(bi);
      if (bi >= UNIX_NS_MIN && bi <= UNIX_NS_MAX) {
        unixNsValid += 1;
      } else if (bi >= UNIX_US_MIN && bi <= UNIX_US_MAX) {
        unixUsValid += 1;
      }
    }

    // Only check JS Number range for non-16+/19+ digit integers.
    if (bi === null || (bi >= -9_007_199_254_740_991n && bi <= 9_007_199_254_740_991n)) {
      const num = Number(value);
      if (Number.isFinite(num)) {
        numericValid += 1;
        if (num >= UNIX_MS_MIN && num <= UNIX_MS_MAX) {
          unixMsValid += 1;
        } else if (num >= UNIX_S_MIN && num <= UNIX_S_MAX) {
          unixSValid += 1;
        }
      }
    }
  }

  const total = nonEmpty.length;
  if (isoValid / total >= 0.7) {
    return {
      format: 'iso',
      origin: 'epoch',
      precision: 'iso',
      isAmbiguous: false,
      validCount: isoValid,
      invalidCount: total - isoValid,
      confidence: isoValid / total,
    };
  }

  if (unixNsValid / total >= 0.7) {
    return {
      format: 'unix-ns',
      origin: 'epoch',
      precision: 'ns',
      isAmbiguous: false,
      validCount: unixNsValid,
      invalidCount: total - unixNsValid,
      confidence: unixNsValid / total,
    };
  }

  if (unixUsValid / total >= 0.7) {
    return {
      format: 'unix-us',
      origin: 'epoch',
      precision: 'us',
      isAmbiguous: false,
      validCount: unixUsValid,
      invalidCount: total - unixUsValid,
      confidence: unixUsValid / total,
    };
  }

  // Non-epoch large monotonic integers (e.g., Android boot clock elapsedRealtimeNanos).
  // Intentionally marked isAmbiguous: true because origin vs precision should be confirmed.
  const largeNonEpoch = bigInts.filter((b) => b >= MONOTONIC_NS_MIN);
  if (largeNonEpoch.length / total >= 0.7 && unixMsValid / total < 0.7) {
    const monoRatio = isMostlyNonDecreasingBigInt(largeNonEpoch);
    if (monoRatio >= 0.85) {
      return {
        format: 'monotonic-ns',
        origin: 'monotonic',
        precision: 'ns',
        isAmbiguous: true,
        validCount: largeNonEpoch.length,
        invalidCount: total - largeNonEpoch.length,
        confidence: (largeNonEpoch.length / total) * monoRatio * 0.8,
      };
    }
  }

  if (unixMsValid / total >= 0.7) {
    return {
      format: 'unix-ms',
      origin: 'epoch',
      precision: 'ms',
      isAmbiguous: false,
      validCount: unixMsValid,
      invalidCount: total - unixMsValid,
      confidence: unixMsValid / total,
    };
  }

  if (unixSValid / total >= 0.7) {
    return {
      format: 'unix-s',
      origin: 'epoch',
      precision: 's',
      isAmbiguous: false,
      validCount: unixSValid,
      invalidCount: total - unixSValid,
      confidence: unixSValid / total,
    };
  }

  if (numericValid / total >= 0.7) {
    const nums = nonEmpty
      .map((s) => Number(s))
      .filter((n) => Number.isFinite(n));
    let nonDecreasingPairs = 0;
    for (let i = 1; i < nums.length; i += 1) {
      const prev = nums[i - 1];
      const curr = nums[i];
      if (prev !== undefined && curr !== undefined && curr >= prev) {
        nonDecreasingPairs += 1;
      }
    }
    const monoRatio = nums.length > 1 ? nonDecreasingPairs / (nums.length - 1) : 1;
    if (monoRatio >= 0.85) {
      return {
        format: 'elapsed-s',
        origin: 'relative',
        precision: 's',
        isAmbiguous: false,
        validCount: numericValid,
        invalidCount: total - numericValid,
        confidence: (numericValid / total) * monoRatio * 0.85,
      };
    }
  }

  return {
    format: 'unknown',
    origin: 'unknown',
    precision: 'unknown',
    isAmbiguous: false,
    validCount: 0,
    invalidCount: total,
    confidence: 0,
  };
}

export function detectTimestampColumn(
  headers: string[],
  rows: string[][],
  maxSampleRows = 200,
): TimestampDetectionResult | null {
  const sampleRows = rows.slice(0, maxSampleRows);
  let best: TimestampDetectionResult | null = null;
  let bestScore = -1;

  for (let colIdx = 0; colIdx < headers.length; colIdx += 1) {
    const header = headers[colIdx] ?? `column_${colIdx + 1}`;
    const normalizedHeader = header.trim().toLowerCase();
    const samples = sampleRows.map((row) => row[colIdx] ?? '');
    const detected = detectTimestampFormat(samples);

    if (detected.format === 'unknown') continue;

    const headerBonus = COMMON_TIMESTAMP_HEADERS.includes(normalizedHeader)
      ? 0.35
      : normalizedHeader.includes('time') || normalizedHeader.includes('date')
        ? 0.2
        : 0;
    const formatBonus = detected.format === 'elapsed-s' ? 0 : 0.1;
    const score = detected.confidence + headerBonus + formatBonus;

    if (score > bestScore) {
      bestScore = score;
      best = {
        columnIndex: colIdx,
        columnName: header,
        format: detected.format,
        origin: detected.origin,
        precision: detected.precision,
        isAmbiguous: detected.isAmbiguous,
        confidence: Math.min(1, detected.confidence),
        validCount: detected.validCount,
        invalidCount: detected.invalidCount,
      };
    }
  }

  return best;
}

export interface ParsedTimestampSeries {
  /** Parsed timestamps in ms (epoch ms for iso/s/ms/elapsed-s; relative from earliest anchor for us/ns/monotonic-ns). */
  timestampsMs: (number | null)[];
  /** Exact BigInt values when format uses BigInt parsing. */
  timestampsBigInt: (bigint | null)[];
  /** Preserved original raw timestamp string for each row. */
  rawTimestamps: string[];
  originTimestampRaw: string | null;
  originTimestampBigInt: bigint | null;
  origin: TimestampOrigin;
  precision: TimestampPrecision;
}

/**
 * Parses an entire timestamp column safely.
 * For unix-us, unix-ns, and monotonic-ns, parses strictly via BigInt, finds the
 * minimum valid BigInt anchor, and subtracts in BigInt BEFORE converting to Number ms.
 */
export function parseTimestampColumn(
  rawValues: (string | undefined)[],
  format: TimestampFormat,
): ParsedTimestampSeries {
  const { origin, precision } = getTimestampMetadata(format);
  const rawTimestamps = rawValues.map((v) => (v ?? '').trim());

  if (isBigIntTimestampFormat(format)) {
    const timestampsBigInt: (bigint | null)[] = rawTimestamps.map((raw) =>
      parseBigIntTimestamp(raw),
    );
    let minBigInt: bigint | null = null;
    let minRaw: string | null = null;

    for (let i = 0; i < timestampsBigInt.length; i += 1) {
      const val = timestampsBigInt[i];
      if (val === null || val === undefined) continue;
      if (minBigInt === null || val < minBigInt) {
        minBigInt = val;
        minRaw = rawTimestamps[i] ?? null;
      }
    }

    const timestampsMs = timestampsBigInt.map((val) =>
      val === null || minBigInt === null
        ? null
        : convertBigIntOffsetToMs(val, minBigInt, precision),
    );

    return {
      timestampsMs,
      timestampsBigInt,
      rawTimestamps,
      originTimestampRaw: minRaw,
      originTimestampBigInt: minBigInt,
      origin,
      precision,
    };
  }

  const timestampsMs = rawTimestamps.map((raw) => {
    const ms = parseTimestampMs(raw, format);
    return Number.isFinite(ms) ? ms : null;
  });

  let minMs: number | null = null;
  let minRaw: string | null = null;
  for (let i = 0; i < timestampsMs.length; i += 1) {
    const val = timestampsMs[i];
    if (val === null || val === undefined) continue;
    if (minMs === null || val < minMs) {
      minMs = val;
      minRaw = rawTimestamps[i] ?? null;
    }
  }

  return {
    timestampsMs,
    timestampsBigInt: rawTimestamps.map(() => null),
    rawTimestamps,
    originTimestampRaw: minRaw,
    originTimestampBigInt: null,
    origin,
    precision,
  };
}

export function formatTimestampLabel(ms: number, format: TimestampFormat): string {
  if (!Number.isFinite(ms)) return 'Invalid';
  if (
    format === 'elapsed-s' ||
    format === 'monotonic-ns' ||
    format === 'unix-ns' ||
    format === 'unix-us'
  ) {
    return `${(ms / 1000).toFixed(3)}s`;
  }
  const iso = new Date(ms).toISOString();
  return iso.replace('T', ' ').replace('Z', '');
}
