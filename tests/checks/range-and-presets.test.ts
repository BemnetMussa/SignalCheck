import { describe, expect, it } from 'vitest';
import { parseCsvString } from '../../src/core/csv-parser';
import { applySensorPreset } from '../../src/core/presets';
import { runInspection } from '../../src/core/run-inspection';
import { DEFAULT_THRESHOLDS, type InspectionConfig } from '../../src/core/types';

function baseConfig(overrides: Partial<InspectionConfig> = {}): InspectionConfig {
  return {
    timestampColumnIndex: 0,
    timestampFormat: 'elapsed-s',
    channelIndices: [1],
    expectedHz: 1,
    ...DEFAULT_THRESHOLDS,
    ...overrides,
  };
}

describe('range bounds check & sensor presets', () => {
  it('flags out-of-range heart rate values when biometrics preset is applied', () => {
    const rows = ['time_s,hr_bpm'];
    for (let i = 0; i < 20; i += 1) {
      let hr = 70 + (i % 5);
      if (i === 6) hr = 0; // dropout sentinel
      if (i === 14) hr = 245; // implausible spike
      rows.push(`${i},${hr}`);
    }
    const csv = parseCsvString(rows.join('\n'), 'hr.csv');
    const config = applySensorPreset(baseConfig(), 'biometrics');
    const report = runInspection(csv, config);

    const rangeFinding = report.findings.find((f) => f.id === 'range-hr_bpm');
    expect(rangeFinding).toBeDefined();
    expect(rangeFinding?.count).toBe(2);
    expect(report.highlights.filter((h) => h.kind === 'out-of-range')).toHaveLength(2);
  });

  it('skips range check when neither min nor max is set', () => {
    const rows = ['time_s,val', '0,1', '1,2', '2,3'];
    const csv = parseCsvString(rows.join('\n'), 'generic.csv');
    const report = runInspection(csv, baseConfig({ rangeMin: null, rangeMax: null }));
    expect(report.findings.some((f) => f.category === 'range')).toBe(false);
  });
});
