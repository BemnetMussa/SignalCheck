import { describe, expect, it } from 'vitest';
import { parseCsvString } from '../../src/core/csv-parser';
import { generateCleanAccelCsv, generateMessyAccelCsv } from '../../src/core/sample-data';
import { runInspection } from '../../src/core/run-inspection';
import { DEFAULT_THRESHOLDS, type InspectionConfig } from '../../src/core/types';

function makeConfig(overrides: Partial<InspectionConfig> = {}): InspectionConfig {
  return {
    timestampColumnIndex: 0,
    timestampFormat: 'iso',
    channelIndices: [1, 2, 3],
    expectedHz: 50,
    ...DEFAULT_THRESHOLDS,
    ...overrides,
  };
}

describe('runInspection on clean dataset', () => {
  it('passes all checks with ~50 Hz measured rate', () => {
    const csv = parseCsvString(generateCleanAccelCsv(), 'clean-accel-50hz.csv');
    const report = runInspection(csv, makeConfig());

    expect(report.sampling.estimatedHz).toBeCloseTo(50, 1);
    expect(report.findings.every((f) => f.severity === 'pass')).toBe(true);
    expect(report.highlights).toHaveLength(0);
  });
});

describe('runInspection on messy synthetic dataset', () => {
  it('detects missing values, duplicates, unordered rows, gap, flatline, and spikes', () => {
    const csv = parseCsvString(generateMessyAccelCsv(), 'messy-accel-50hz.csv');
    const report = runInspection(csv, makeConfig());

    const ids = report.findings.map((f) => f.id);
    expect(ids).toContain('missing-values-acc_x');
    expect(ids).toContain('missing-values-acc_y');
    expect(ids).toContain('missing-values-acc_z');
    expect(ids).toContain('duplicate-timestamps');
    expect(ids).toContain('unordered-timestamps');
    expect(ids).toContain('timestamp-gaps');
    expect(ids).toContain('flatline-acc_z');
    expect(ids).toContain('spikes-acc_x');
    expect(ids).toContain('spikes-acc_y');
    expect(ids).toContain('spikes-acc_z');

    expect(report.series.wasReorderedForAnalysis).toBe(true);
    expect(report.highlights.some((h) => h.kind === 'gap')).toBe(true);
    expect(report.highlights.some((h) => h.kind === 'flatline')).toBe(true);
    expect(report.highlights.some((h) => h.kind === 'spike')).toBe(true);
  });
});

describe('edge cases', () => {
  it('handles constant channel (MAD = 0) without dividing by zero or flagging NaN spikes', () => {
    const rows = ['timestamp,acc_x'];
    for (let i = 0; i < 30; i += 1) {
      rows.push(`2026-10-12T08:00:${String(i).padStart(2, '0')}.000Z,5.0`);
    }
    const csv = parseCsvString(rows.join('\n'), 'constant.csv');
    const report = runInspection(csv, makeConfig({ channelIndices: [1], expectedHz: 1 }));

    expect(report.findings.some((f) => f.id === 'flatline-acc_x')).toBe(true);
    expect(report.findings.some((f) => f.id === 'spikes-pass')).toBe(true);
  });

  it('reports invalid timestamp rows cleanly without crashing', () => {
    const csv = parseCsvString(
      'timestamp,acc_x\n2026-10-12T08:00:00Z,1.0\nBAD_TS,2.0\n2026-10-12T08:00:01Z,3.0\n',
      'bad-ts.csv',
    );
    const report = runInspection(csv, makeConfig({ channelIndices: [1], expectedHz: 1 }));

    expect(report.totalRows).toBe(3);
    expect(report.validTimestampRows).toBe(2);
    expect(report.findings.some((f) => f.id === 'missing-timestamps')).toBe(true);
  });

  it('flags sampling-rate mismatch when observed rate differs from expectedHz', () => {
    const csv = parseCsvString(generateCleanAccelCsv(), 'clean-50hz.csv');
    const report = runInspection(csv, makeConfig({ expectedHz: 100 }));
    expect(report.findings.some((f) => f.id === 'sampling-rate-mismatch')).toBe(true);
  });
});
