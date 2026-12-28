import { describe, expect, it } from 'vitest';
import {
  chooseDefaultWindowSeconds,
  computeContinuityPercent,
  computeInstantaneousHz,
  computeRollingStats,
} from '../src/core/signal-stats';

describe('computeRollingStats', () => {
  it('computes trailing rolling mean and SD accurately and ignores nulls', () => {
    const timestamps = [0, 1000, 2000, 3000, 4000];
    const values: (number | null)[] = [10, 10, null, 20, 20];
    const { mean, std } = computeRollingStats(values, timestamps, 1);

    expect(mean[0]).toBeCloseTo(10);
    expect(std[0]).toBeCloseTo(0);
    expect(mean[1]).toBeCloseTo(10);
    expect(std[1]).toBeCloseTo(0);
    expect(mean[2]).toBeCloseTo(10); // ignores null at t=2s, keeps t=1s
    expect(mean[3]).toBeCloseTo(20); // only t=3s is finite in [2s, 3s]
    expect(mean[4]).toBeCloseTo(20);
    expect(std[4]).toBeCloseTo(0);
  });

  it('handles empty inputs gracefully', () => {
    const res = computeRollingStats([], [], 5);
    expect(res.mean).toEqual([]);
    expect(res.std).toEqual([]);
  });
});

describe('computeInstantaneousHz', () => {
  it('estimates constant 50 Hz rate and detects slowdown', () => {
    const ts: number[] = [];
    let t = 0;
    for (let i = 0; i < 60; i += 1) {
      ts.push(t);
      t += i < 30 ? 20 : 100; // drops from 50 Hz to 10 Hz
    }
    const hz = computeInstantaneousHz(ts, 1);
    expect(hz[25]).toBeCloseTo(50, 0);
    expect(hz[59]).toBeCloseTo(10, 0);
  });
});

describe('computeContinuityPercent', () => {
  it('computes continuity % and clamps to 100%', () => {
    expect(computeContinuityPercent(1001, 20_000, 50)).toBeCloseTo(100, 1);
    expect(computeContinuityPercent(901, 20_000, 50)).toBeCloseTo(90, 1);
    expect(computeContinuityPercent(10, null, 50)).toBeNull();
  });
});

describe('chooseDefaultWindowSeconds', () => {
  it('picks sensible smoothing windows by recording duration', () => {
    expect(chooseDefaultWindowSeconds(20_000)).toBe(1);
    expect(chooseDefaultWindowSeconds(60_000)).toBe(2);
    expect(chooseDefaultWindowSeconds(600_000)).toBe(10);
    expect(chooseDefaultWindowSeconds(3_600_000)).toBe(120);
  });
});
