import { describe, expect, it } from 'vitest';
import {
  detectTimestampColumn,
  detectTimestampFormat,
  parseNumericValue,
  parseTimestampMs,
} from '../src/core/timestamp';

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
    expect(res.validCount).toBe(3);
  });

  it('detects Unix milliseconds', () => {
    const res = detectTimestampFormat(['1760256000000', '1760256000020', '1760256000040']);
    expect(res.format).toBe('unix-ms');
  });

  it('detects Unix seconds', () => {
    const res = detectTimestampFormat(['1760256000', '1760256000.02', '1760256000.04']);
    expect(res.format).toBe('unix-s');
  });

  it('detects elapsed seconds when monotonic', () => {
    const res = detectTimestampFormat(['0.00', '0.02', '0.04', '0.06', '0.08']);
    expect(res.format).toBe('elapsed-s');
  });

  it('returns unknown for non-timestamp text', () => {
    const res = detectTimestampFormat(['walking', 'running', 'idle']);
    expect(res.format).toBe('unknown');
  });
});

describe('parseTimestampMs', () => {
  it('converts each format to milliseconds', () => {
    expect(parseTimestampMs('2026-10-12T08:00:00.000Z', 'iso')).toBe(
      Date.parse('2026-10-12T08:00:00.000Z'),
    );
    expect(parseTimestampMs('2026-10-12 08:00:00.500Z', 'iso')).toBe(
      Date.parse('2026-10-12T08:00:00.500Z'),
    );
    expect(parseTimestampMs('1760256000123', 'unix-ms')).toBe(1760256000123);
    expect(parseTimestampMs('1760256000.5', 'unix-s')).toBe(1760256000500);
    expect(parseTimestampMs('1.25', 'elapsed-s')).toBe(1250);
    expect(parseTimestampMs('not-a-date', 'iso')).toBeNaN();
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
