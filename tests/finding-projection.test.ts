import { describe, expect, it } from 'vitest';
import { projectFindingsToPixels } from '../src/core/finding-projection';
import type { Finding } from '../src/core/types';

function makeFinding(overrides: Partial<Finding>): Finding {
  return {
    id: 'test-finding',
    ruleId: 'SC-TEST-001',
    category: 'timing',
    status: 'flagged',
    severity: 'warning',
    title: 'Test finding',
    count: 1,
    summary: 'summary',
    whyItMatters: 'why',
    method: 'method',
    parameterBasis: 'heuristic',
    evidenceSource: 'source',
    affectedAnalyses: [],
    recommendation: 'rec',
    examples: [],
    regions: [],
    ...overrides,
  };
}

describe('projectFindingsToPixels', () => {
  it('keeps a single-sample spike inside a 4-hour recording visible and marks it widened', () => {
    const fourHoursMs = 4 * 60 * 60 * 1000;
    const spikeTimeMs = 2 * 60 * 60 * 1000;
    const findings: Finding[] = [
      makeFinding({
        id: 'spike-1',
        ruleId: 'SC-SPK-001',
        severity: 'warning',
        regions: [
          {
            kind: 'spike',
            channel: 'acc_x',
            startTimeMs: spikeTimeMs,
            endTimeMs: spikeTimeMs,
            startRow: 360000,
            endRow: 360000,
            label: 'Spike acc_x',
          },
        ],
      }),
    ];

    const res = projectFindingsToPixels({
      findings,
      viewMinMs: 0,
      viewMaxMs: fourHoursMs,
      plotWidthPx: 1000,
      minMarkerWidthPx: 3,
    });

    expect(res.observed).toHaveLength(0);
    expect(res.heuristic).toHaveLength(1);
    const bucket = res.heuristic[0]!;
    expect(bucket.widthPx).toBeGreaterThanOrEqual(3);
    expect(bucket.isWidened).toBe(true);
    expect(bucket.items[0]?.startTimeMs).toBe(spikeTimeMs);
    expect(bucket.items[0]?.durationMs).toBe(0);
    expect(bucket.items[0]?.sampleCount).toBe(1);
  });

  it('uses max severity for bucket styling while preserving ALL lower-severity overlapping items', () => {
    const findings: Finding[] = [
      makeFinding({
        id: 'flat-1',
        ruleId: 'SC-STB-001',
        severity: 'warning',
        regions: [
          {
            kind: 'flatline',
            channel: 'acc_z',
            startTimeMs: 1000,
            endTimeMs: 1020,
            startRow: 50,
            endRow: 60,
            label: 'Constant acc_z',
          },
        ],
      }),
      makeFinding({
        id: 'gap-1',
        ruleId: 'SC-TIM-003',
        severity: 'critical',
        regions: [
          {
            kind: 'gap',
            startTimeMs: 1010,
            endTimeMs: 1030,
            startRow: 60,
            endRow: 61,
            label: 'Gap 20ms',
          },
        ],
      }),
    ];

    const res = projectFindingsToPixels({
      findings,
      viewMinMs: 0,
      viewMaxMs: 100_000,
      plotWidthPx: 1000,
      minMarkerWidthPx: 3,
    });

    expect(res.observed).toHaveLength(1);
    const bucket = res.observed[0]!;
    expect(bucket.maxSeverity).toBe('critical');
    expect(bucket.items).toHaveLength(2);
    const ruleIds = bucket.items.map((i) => i.ruleId).sort();
    expect(ruleIds).toEqual(['SC-STB-001', 'SC-TIM-003']);
  });
});
