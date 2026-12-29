import { describe, expect, it } from 'vitest';
import { parseCsvString, profileColumns } from '../src/core/csv-parser';
import { parseNumericValue } from '../src/core/timestamp';

describe('CSV dialect detection', () => {
  it('detects semicolon delimiter with decimal comma (phyphox EU export style)', () => {
    const csv = [
      'Time (s);Acceleration x (m/s^2);Acceleration y (m/s^2);Acceleration z (m/s^2)',
      '0,00;0,12;-0,04;9,81',
      '0,02;0,15;-0,03;9,80',
      '0,04;0,18;-0,01;9,82',
    ].join('\n');

    const parsed = parseCsvString(csv, 'phyphox-eu.csv');
    expect(parsed.dialect.delimiter).toBe(';');
    expect(parsed.dialect.decimalSeparator).toBe(',');
    expect(parsed.dialect.hasHeader).toBe(true);
    expect(parseNumericValue(parsed.rows[0]?.[3], parsed.dialect.decimalSeparator)).toBeCloseTo(
      9.81,
    );

    const profiles = profileColumns(
      parsed.headers,
      parsed.rows,
      100,
      parsed.dialect.decimalSeparator,
    );
    expect(profiles[1]?.isLikelyNumeric).toBe(true);
  });

  it('detects tab-delimited CSV with dot decimals', () => {
    const csv = [
      'timestamp\tacc_x\tacc_y',
      '2026-10-12T08:00:00Z\t0.10\t9.81',
      '2026-10-12T08:00:01Z\t0.20\t9.79',
    ].join('\n');

    const parsed = parseCsvString(csv, 'sensor.tsv');
    expect(parsed.dialect.delimiter).toBe('\t');
    expect(parsed.dialect.decimalSeparator).toBe('.');
    expect(parsed.rowCount).toBe(2);
  });

  it('skips metadata preamble lines and preserves exact 1-based source row numbers', () => {
    const csv = [
      '# Device: Pixel 8 Pro',
      '# Sensor Logger v1.40',
      'Exported: 2026-10-12',
      'time_ns,x,y,z',
      '1760256000000000000,0.1,0.2,9.8',
      '1760256000020000000,0.2,0.1,9.7',
    ].join('\n');

    const parsed = parseCsvString(csv, 'sensor-logger-preamble.csv');
    expect(parsed.preambleLines).toHaveLength(3);
    expect(parsed.headers).toEqual(['time_ns', 'x', 'y', 'z']);
    // Line 1-3 preamble, line 4 header, line 5 first data row, line 6 second data row.
    expect(parsed.sourceRowNumbers).toEqual([5, 6]);
  });

  it('detects headerless Empatica-style numeric CSV and flags ambiguity', () => {
    const csv = [
      '1760256000,0.12,-0.05,0.98',
      '1760256001,0.14,-0.04,0.99',
      '1760256002,0.11,-0.06,0.97',
    ].join('\n');

    const parsed = parseCsvString(csv, 'empatica-like.csv');
    expect(parsed.dialect.hasHeader).toBe(false);
    expect(parsed.dialect.isAmbiguous).toBe(true);
    expect(parsed.headers).toEqual(['col_1', 'col_2', 'col_3', 'col_4']);
    expect(parsed.rowCount).toBe(3);
    expect(parsed.sourceRowNumbers).toEqual([1, 2, 3]);
  });

  it('reports ragged/malformed rows without silently dropping them', () => {
    const csv = [
      'timestamp,acc_x,acc_y',
      '0.00,0.1,9.8',
      '0.02,0.2', // missing column
      '0.04,0.3,9.9',
    ].join('\n');

    const parsed = parseCsvString(csv, 'ragged.csv');
    expect(parsed.rowCount).toBe(3);
    expect(parsed.warnings.some((w) => w.includes('different column count'))).toBe(true);
  });

  it('allows manual override for delimiter, decimal separator, and header flag', () => {
    const csv = ['0,0;1,5', '0,5;2,5'].join('\n');
    const parsed = parseCsvString(csv, 'manual.csv', undefined, {
      delimiter: ';',
      decimalSeparator: ',',
      hasHeader: false,
    });
    expect(parsed.dialect.delimiter).toBe(';');
    expect(parsed.dialect.decimalSeparator).toBe(',');
    expect(parsed.dialect.hasHeader).toBe(false);
    expect(parsed.rowCount).toBe(2);
  });
});
