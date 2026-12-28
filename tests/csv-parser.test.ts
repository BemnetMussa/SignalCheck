import { describe, expect, it } from 'vitest';
import { parseCsvString, profileColumns } from '../src/core/csv-parser';
import { generateCleanAccelCsv, generateMessyAccelCsv } from '../src/core/sample-data';

describe('parseCsvString', () => {
  it('parses headers, trims cells, and strips UTF-8 BOM', () => {
    const csv = '\uFEFFtimestamp,acc_x,acc_y\n0.00, 0.1 , 9.8\n0.02,0.2,9.7\n';
    const parsed = parseCsvString(csv, 'test.csv');
    expect(parsed.headers).toEqual(['timestamp', 'acc_x', 'acc_y']);
    expect(parsed.rowCount).toBe(2);
    expect(parsed.rows[0]).toEqual(['0.00', '0.1', '9.8']);
  });

  it('throws clear error on empty CSV', () => {
    expect(() => parseCsvString('', 'empty.csv')).toThrow(/empty/i);
  });

  it('throws clear error on header-only CSV', () => {
    expect(() => parseCsvString('timestamp,acc_x\n', 'header-only.csv')).toThrow(/no data rows/i);
  });

  it('profiles numeric vs non-numeric columns accurately', () => {
    const parsed = parseCsvString(
      'timestamp,acc_x,label\n2026-10-12T08:00:00Z,0.1,walk\n2026-10-12T08:00:01Z,0.2,walk\n',
      'profile.csv',
    );
    const profiles = profileColumns(parsed.headers, parsed.rows);
    expect(profiles[0]?.isLikelyNumeric).toBe(false);
    expect(profiles[1]?.isLikelyNumeric).toBe(true);
    expect(profiles[2]?.isLikelyNumeric).toBe(false);
  });
});

describe('sample-data generators', () => {
  it('generates clean and messy synthetic accelerometer CSVs', () => {
    const clean = parseCsvString(generateCleanAccelCsv(), 'clean.csv');
    const messy = parseCsvString(generateMessyAccelCsv(), 'messy.csv');
    expect(clean.headers).toEqual(['timestamp', 'acc_x', 'acc_y', 'acc_z']);
    expect(clean.rowCount).toBe(1500);
    expect(messy.rowCount).toBe(2003);
  });
});
