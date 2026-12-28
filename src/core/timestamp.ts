import type { TimestampDetectionResult, TimestampFormat } from './types';

const ISO_DATE_PATTERN =
  /^\d{4}-\d{2}-\d{2}(?:[T\s]\d{2}:\d{2}(?::\d{2}(?:\.\d+)?)?(?:Z|[+-]\d{2}:?\d{2})?)?$/;

const COMMON_TIMESTAMP_HEADERS = [
  'timestamp',
  'time',
  'datetime',
  'date_time',
  'ts',
  'epoch',
  'time_ms',
  'time_s',
  'elapsed',
  'elapsed_s',
  't',
];

const UNIX_MS_MIN = 946_684_800_000; // 2000-01-01T00:00:00Z
const UNIX_MS_MAX = 4_102_444_800_000; // 2100-01-01T00:00:00Z
const UNIX_S_MIN = 946_684_800; // 2000-01-01T00:00:00Z
const UNIX_S_MAX = 4_102_444_800; // 2100-01-01T00:00:00Z

export function parseNumericValue(raw: string | undefined): number {
  if (raw === undefined) return Number.NaN;
  const trimmed = raw.trim();
  if (trimmed === '') return Number.NaN;
  const num = Number(trimmed);
  return Number.isFinite(num) ? num : Number.NaN;
}

export function parseTimestampMs(raw: string | undefined, format: TimestampFormat): number {
  if (raw === undefined) return Number.NaN;
  const trimmed = raw.trim();
  if (trimmed === '') return Number.NaN;

  switch (format) {
    case 'iso': {
      const normalized = trimmed.includes(' ') && !trimmed.includes('T')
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
    case 'unknown':
      return Number.NaN;
  }
}

export function detectTimestampFormat(samples: string[]): {
  format: TimestampFormat;
  validCount: number;
  invalidCount: number;
  confidence: number;
} {
  const nonEmpty = samples.map((s) => s.trim()).filter((s) => s !== '');
  if (nonEmpty.length === 0) {
    return { format: 'unknown', validCount: 0, invalidCount: 0, confidence: 0 };
  }

  let isoValid = 0;
  let unixMsValid = 0;
  let unixSValid = 0;
  let numericValid = 0;

  for (const value of nonEmpty) {
    if (ISO_DATE_PATTERN.test(value)) {
      const parsed = parseTimestampMs(value, 'iso');
      if (Number.isFinite(parsed)) {
        isoValid += 1;
      }
      continue;
    }

    const num = Number(value);
    if (!Number.isFinite(num)) {
      continue;
    }
    numericValid += 1;

    if (num >= UNIX_MS_MIN && num <= UNIX_MS_MAX) {
      unixMsValid += 1;
    } else if (num >= UNIX_S_MIN && num <= UNIX_S_MAX) {
      unixSValid += 1;
    }
  }

  const total = nonEmpty.length;
  if (isoValid / total >= 0.7) {
    return {
      format: 'iso',
      validCount: isoValid,
      invalidCount: total - isoValid,
      confidence: isoValid / total,
    };
  }

  if (unixMsValid / total >= 0.7) {
    return {
      format: 'unix-ms',
      validCount: unixMsValid,
      invalidCount: total - unixMsValid,
      confidence: unixMsValid / total,
    };
  }

  if (unixSValid / total >= 0.7) {
    return {
      format: 'unix-s',
      validCount: unixSValid,
      invalidCount: total - unixSValid,
      confidence: unixSValid / total,
    };
  }

  if (numericValid / total >= 0.7) {
    // Check if the numeric values are mostly non-decreasing (typical of elapsed seconds).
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
        validCount: numericValid,
        invalidCount: total - numericValid,
        confidence: (numericValid / total) * monoRatio * 0.85,
      };
    }
  }

  return { format: 'unknown', validCount: 0, invalidCount: total, confidence: 0 };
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
        confidence: Math.min(1, detected.confidence),
        validCount: detected.validCount,
        invalidCount: detected.invalidCount,
      };
    }
  }

  return best;
}

export function formatTimestampLabel(ms: number, format: TimestampFormat): string {
  if (!Number.isFinite(ms)) return 'Invalid';
  if (format === 'elapsed-s') {
    return `${(ms / 1000).toFixed(3)}s`;
  }
  const iso = new Date(ms).toISOString();
  return iso.replace('T', ' ').replace('Z', '');
}
