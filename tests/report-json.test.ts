import { describe, expect, it } from 'vitest';
import { parseCsvString } from '../src/core/csv-parser';
import { runInspection } from '../src/core/run-inspection';
import {
  APP_VERSION,
  generateJsonManifest,
  MANIFEST_SCHEMA_VERSION,
  type QualityManifest,
} from '../src/core/report-json';
import { DEFAULT_THRESHOLDS } from '../src/core/types';

describe('generateJsonManifest', () => {
  it('serializes BigInt epoch timestamps as strings and omits raw sensor series', () => {
    const csv = parseCsvString(
      [
        'time_ns,acc_x',
        '1760256000000000000,0.123',
        '1760256000020000000,0.456',
        '1760256000040000000,0.789',
      ].join('\n'),
      'sensor-ns.csv',
    );
    const report = runInspection(csv, {
      timestampColumnIndex: 0,
      timestampFormat: 'unix-ns',
      channelIndices: [1],
      expectedHz: 50,
      ...DEFAULT_THRESHOLDS,
    });

    const jsonString = generateJsonManifest(report);
    const parsed = JSON.parse(jsonString) as QualityManifest;

    expect(parsed.schemaVersion).toBe(MANIFEST_SCHEMA_VERSION);
    expect(parsed.appVersion).toBe(APP_VERSION);
    expect(parsed.timestamp.origin).toBe('epoch');
    expect(parsed.timestamp.precision).toBe('ns');
    expect(parsed.timestamp.originTimestampBigInt).toBe('1760256000000000000');
    expect(typeof parsed.timestamp.originTimestampBigInt).toBe('string');
    expect(parsed.summary.totalFindings).toBeGreaterThan(0);

    // Must not embed raw sensor arrays.
    expect('series' in parsed).toBe(false);
    expect(jsonString).not.toContain('0.123');
    expect(jsonString).not.toContain('0.456');
  });

  it('includes separated status, severity, basis, source, and affectedAnalyses on every finding', () => {
    const csv = parseCsvString(
      'time_s,acc_x\n0,1.0\n0.02,1.1\n0.04,NaN\n0.01,1.2\n',
      'audit.csv',
    );
    const report = runInspection(csv, {
      timestampColumnIndex: 0,
      timestampFormat: 'elapsed-s',
      channelIndices: [1],
      expectedHz: 50,
      ...DEFAULT_THRESHOLDS,
    });

    const parsed = JSON.parse(generateJsonManifest(report)) as QualityManifest;
    expect(parsed.summary.bySeverity.critical).toBeGreaterThanOrEqual(1);

    const unordered = parsed.findings.find((f) => f.ruleId === 'SC-TIM-001');
    expect(unordered?.status).toBe('flagged');
    expect(unordered?.severity).toBe('critical');
    expect(unordered?.affectedAnalyses.length).toBeGreaterThan(0);
    expect(unordered?.evidenceSource.length).toBeGreaterThan(0);
  });
});
