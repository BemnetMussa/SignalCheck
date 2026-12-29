import { describe, expect, it } from 'vitest';
import {
  convertBigIntOffsetToMs,
  detectTimestampColumn,
  detectTimestampFormat,
  parseBigIntTimestamp,
  parseNumericValue,
  parseTimestampColumn,
  parseTimestampMs,
} from '../src/core/timestamp';
import { parseCsvString } from '../src/core/csv-parser';
import { runInspection } from '../src/core/run-inspection';
import { DEFAULT_THRESHOLDS } from '../src/core/types';

describe('parseNumericValue', () => {
  it('parses valid finite numbers and rejects invalid strings', () => {
    expect(parseNumericValue('9.81')).toBeCloseTo(9.81);
    expect(parseNumericValue('  -3.5 ')).toBeCloseTo(-3.5);
    expect(parseNumericValue('')).toBeNaN();
    expect(parseNumericValue('NaN')).toBeNaN();
    expect(parseNumericValue('Infinity')).toBeNaN();
    expect(parseNumericValue('ERR')).toBeNaN();
    expect(parseNumericValue(undefined)).toBeNaN();
  });
});

describe('detectTimestampFormat', () => {
  it('detects ISO 8601 timestamps', () => {
    const res = detectTimestampFormat([
      '2026-10-12T08:00:00.000Z',
      '2026-10-12T08:00:00.020Z',
      '2026-10-12T08:00:00.040Z',
    ]);
    expect(res.format).toBe('iso');
    expect(res.origin).toBe('epoch');
    expect(res.precision).toBe('iso');
    expect(res.isAmbiguous).toBe(false);
  });

  it('detects Unix milliseconds and seconds', () => {
    const msRes = detectTimestampFormat(['1760256000000', '1760256000020', '1760256000040']);
    expect(msRes.format).toBe('unix-ms');
    expect(msRes.origin).toBe('epoch');
    expect(msRes.precision).toBe('ms');

    const sRes = detectTimestampFormat(['1760256000', '1760256000.02', '1760256000.04']);
    expect(sRes.format).toBe('unix-s');
    expect(sRes.precision).toBe('s');
  });

  it('detects Unix microseconds (16 digits)', () => {
    const res = detectTimestampFormat([
      '1760256000000000',
      '1760256000020000',
      '1760256000040000',
    ]);
    expect(res.format).toBe('unix-us');
    expect(res.origin).toBe('epoch');
    expect(res.precision).toBe('us');
    expect(res.isAmbiguous).toBe(false);
  });

  it('detects Unix epoch nanoseconds (19 digits within 2000–2100)', () => {
    const res = detectTimestampFormat([
      '1760256000000000000',
      '1760256000020000000',
      '1760256000040000000',
    ]);
    expect(res.format).toBe('unix-ns');
    expect(res.origin).toBe('epoch');
    expect(res.precision).toBe('ns');
    expect(res.isAmbiguous).toBe(false);
  });

  it('does NOT classify non-epoch monotonic 19-digit integers as Unix epoch ns', () => {
    const res = detectTimestampFormat([
      '8451230000000000000',
      '8451230000020000000',
      '8451230000040000000',
    ]);
    expect(res.format).toBe('monotonic-ns');
    expect(res.origin).toBe('monotonic');
    expect(res.precision).toBe('ns');
    expect(res.isAmbiguous).toBe(true);
  });

  it('detects monotonic elapsed seconds', () => {
    const res = detectTimestampFormat(['0.00', '0.02', '0.04', '0.06', '0.08']);
    expect(res.format).toBe('elapsed-s');
    expect(res.origin).toBe('relative');
  });

  it('returns unknown for non-timestamp text', () => {
    const res = detectTimestampFormat(['walking', 'running', 'idle']);
    expect(res.format).toBe('unknown');
  });
});

describe('BigInt-safe high-precision parsing', () => {
  it('preserves exact sub-millisecond differences on 19-digit epoch ns', () => {
    const t0 = parseBigIntTimestamp('1760256000000000000')!;
    const t1 = parseBigIntTimestamp('1760256000000000100')!; // +100 ns (would be lost in Number!)
    expect(t1 - t0).toBe(100n);
    expect(convertBigIntOffsetToMs(t1, t0, 'ns')).toBeCloseTo(0.0001, 7);

    // parseTimestampMs intentionally refuses direct Number conversion for unix-ns.
    expect(parseTimestampMs('1760256000000000000', 'unix-ns')).toBeNaN();
    expect(parseTimestampMs('1760256000000000', 'unix-us')).toBeNaN();
  });

  it('detects duplicate epoch-ns timestamps and preserves raw anchor string', () => {
    const csv = parseCsvString(
      [
        'time_ns,acc_x',
        '1760256000000000000,0.1',
        '1760256000020000000,0.2',
        '1760256000020000000,0.2', // duplicate exact ns timestamp
        '1760256000040000000,0.3',
      ].join('\n'),
      'android-ns.csv',
    );
    const report = runInspection(csv, {
      timestampColumnIndex: 0,
      timestampFormat: 'unix-ns',
      channelIndices: [1],
      expectedHz: 50,
      ...DEFAULT_THRESHOLDS,
    });

    expect(report.originTimestampRaw).toBe('1760256000000000000');
    expect(report.series.originTimestampBigInt).toBe(1760256000000000000n);
    expect(report.timestampOrigin).toBe('epoch');
    expect(report.timestampPrecision).toBe('ns');
    expect(report.findings.some((f) => f.id === 'duplicate-timestamps')).toBe(true);
    expect(report.sampling.estimatedHz).toBeCloseTo(50, 1);
  });

  it('handles microsecond offsets accurately via parseTimestampColumn', () => {
    const series = parseTimestampColumn(
      ['1760256000000000', '1760256000010500', '1760256000021000'],
      'unix-us',
    );
    expect(series.originTimestampRaw).toBe('1760256000000000');
    expect(series.timestampsMs[0]).toBe(0);
    expect(series.timestampsMs[1]).toBeCloseTo(10.5, 5);
    expect(series.timestampsMs[2]).toBeCloseTo(21.0, 5);
  });
});

describe('detectTimestampColumn', () => {
  it('prefers column named timestamp over numeric sensor channels', () => {
    const headers = ['acc_x', 'timestamp', 'acc_y'];
    const rows = [
      ['0.1', '2026-10-12T08:00:00.000Z', '9.8'],
      ['0.2', '2026-10-12T08:00:00.020Z', '9.7'],
      ['0.3', '2026-10-12T08:00:00.040Z', '9.9'],
    ];
    const detected = detectTimestampColumn(headers, rows);
    expect(detected?.columnIndex).toBe(1);
    expect(detected?.format).toBe('iso');
  });
});
