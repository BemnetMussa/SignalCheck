import { describe, expect, it } from 'vitest';
import { parseCsvString } from '../../src/core/csv-parser';
import { runInspection } from '../../src/core/run-inspection';
import { DEFAULT_THRESHOLDS } from '../../src/core/types';

describe('exact duplicate record detection & decimal-comma inspection', () => {
  it('flags exact duplicate records as warning with exact source row numbers after preamble', () => {
    const csv = parseCsvString(
      [
        '# Device: Sensor Logger',
        'time_s,acc_x,acc_y',
        '0.00,0.1,9.8',
        '0.02,0.2,9.7',
        '0.02,0.2,9.7', // exact duplicate of line 4 on line 5
        '0.04,0.3,9.9',
      ].join('\n'),
      'dup-preamble.csv',
    );

    const report = runInspection(csv, {
      timestampColumnIndex: 0,
      timestampFormat: 'elapsed-s',
      channelIndices: [1, 2],
      expectedHz: 50,
      ...DEFAULT_THRESHOLDS,
    });

    const dup = report.findings.find((f) => f.ruleId === 'SC-CMP-003');
    expect(dup?.status).toBe('flagged');
    expect(dup?.severity).toBe('warning');
    expect(dup?.count).toBe(1);
    expect(dup?.examples[0]).toContain('Row 5');
    expect(dup?.examples[0]).toContain('row 4');
    // Raw row count must remain unchanged (non-destructive).
    expect(report.totalRows).toBe(4);
  });

  it('does NOT flag rows sharing a timestamp when sensor values differ', () => {
    const csv = parseCsvString(
      [
        'time_s,acc_x',
        '0.00,0.1',
        '0.02,0.2',
        '0.02,0.5', // same timestamp, different reading
        '0.04,0.3',
      ].join('\n'),
      'same-ts-diff-val.csv',
    );

    const report = runInspection(csv, {
      timestampColumnIndex: 0,
      timestampFormat: 'elapsed-s',
      channelIndices: [1],
      expectedHz: 50,
      ...DEFAULT_THRESHOLDS,
    });

    expect(report.findings.some((f) => f.ruleId === 'SC-CMP-003')).toBe(false);
    expect(report.findings.some((f) => f.ruleId === 'SC-TIM-002')).toBe(true);
  });

  it('parses semicolon + decimal-comma values end to end during inspection', () => {
    const csv = parseCsvString(
      [
        'Time (s);ax;ay',
        '0;0,12;9,81',
        '1;0,15;9,79',
        '2;0,10;9,82',
      ].join('\n'),
      'eu-phyphox.csv',
    );

    const report = runInspection(csv, {
      timestampColumnIndex: 0,
      timestampFormat: 'elapsed-s',
      channelIndices: [1, 2],
      expectedHz: 1,
      ...DEFAULT_THRESHOLDS,
    });

    expect(report.series.channels.ax).toEqual([0.12, 0.15, 0.1]);
    expect(report.series.channels.ay).toEqual([9.81, 9.79, 9.82]);
  });
});
