import { describe, expect, it } from 'vitest';
import {
  clampViewportRange,
  rangesNearlyEqual,
  translateViewportRange,
} from '../src/core/viewport';
import { classifyRegionLane, projectFindingsToPixels } from '../src/core/finding-projection';
import type { Finding } from '../src/core/types';

describe('viewport utilities', () => {
  it('clamps out-of-bounds viewports cleanly within recording boundaries', () => {
    expect(clampViewportRange([-500, 2000], 0, 10_000)).toEqual([0, 2500]);
    expect(clampViewportRange([9000, 15_000], 0, 10_000)).toEqual([4000, 10_000]);
    expect(clampViewportRange([500, 500], 0, 10_000)).toEqual([500, 501]);
  });

  it('translates viewport during minimap dragging without changing span', () => {
    expect(translateViewportRange([2000, 4000], 1500, 0, 10_000)).toEqual([3500, 5500]);
    expect(translateViewportRange([2000, 4000], -5000, 0, 10_000)).toEqual([0, 2000]);
    expect(translateViewportRange([7000, 9000], 5000, 0, 10_000)).toEqual([8000, 10_000]);
  });

  it('detects nearly-equal ranges to prevent bidirectional sync loops', () => {
    expect(rangesNearlyEqual([100, 500], [100.2, 499.8])).toBe(true);
    expect(rangesNearlyEqual([100, 500], [110, 500])).toBe(false);
    expect(rangesNearlyEqual(null, null)).toBe(true);
    expect(rangesNearlyEqual(null, [0, 100])).toBe(false);
  });
});

describe('classifyRegionLane scientific distinctions', () => {
  it('classifies heuristic out-of-range as heuristic lane and manufacturer/validated bounds as observed', () => {
    expect(classifyRegionLane('out-of-range', 'heuristic')).toBe('heuristic');
    expect(classifyRegionLane('out-of-range', 'manufacturer-spec')).toBe('observed');
    expect(classifyRegionLane('out-of-range', 'validated')).toBe('observed');
    expect(classifyRegionLane('gap', 'heuristic')).toBe('observed');
    expect(classifyRegionLane('spike', 'heuristic')).toBe('heuristic');
  });

  it('preserves all overlapping findings when projecting heuristic out-of-range and spike together', () => {
    const findings: Finding[] = [
      {
        id: 'range-hr',
        ruleId: 'SC-RNG-001',
        category: 'range',
        status: 'flagged',
        severity: 'moderate',
        title: 'Out-of-range hr_bpm',
        count: 1,
        summary: '',
        whyItMatters: '',
        method: '',
        parameterBasis: 'heuristic',
        evidenceSource: '',
        affectedAnalyses: [],
        recommendation: '',
        examples: [],
        regions: [
          {
            kind: 'out-of-range',
            channel: 'hr_bpm',
            startTimeMs: 5000,
            endTimeMs: 5000,
            startRow: 5,
            endRow: 5,
            label: 'Out of range hr_bpm: 248',
          },
        ],
      },
      {
        id: 'spike-hr',
        ruleId: 'SC-SPK-001',
        category: 'spikes',
        status: 'flagged',
        severity: 'warning',
        title: 'Spike hr_bpm',
        count: 1,
        summary: '',
        whyItMatters: '',
        method: '',
        parameterBasis: 'heuristic',
        evidenceSource: '',
        affectedAnalyses: [],
        recommendation: '',
        examples: [],
        regions: [
          {
            kind: 'spike',
            channel: 'hr_bpm',
            startTimeMs: 5000,
            endTimeMs: 5000,
            startRow: 5,
            endRow: 5,
            label: 'Spike hr_bpm: 248',
          },
        ],
      },
    ];

    const res = projectFindingsToPixels({
      findings,
      viewMinMs: 0,
      viewMaxMs: 100_000,
      plotWidthPx: 1000,
    });
    expect(res.observed).toHaveLength(0);
    expect(res.heuristic).toHaveLength(1);
    expect(res.heuristic[0]?.maxSeverity).toBe('moderate');
    expect(res.heuristic[0]?.items).toHaveLength(2);
  });
});
