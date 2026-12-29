import { describe, expect, it } from 'vitest';
import {
  buildDisplayEnvelope,
  computeRobustYRange,
  splitContinuousSegments,
} from '../src/core/display-envelope';

describe('splitContinuousSegments', () => {
  it('splits continuous segments around a gap even inside a narrow window', () => {
    const ts = [0, 20, 40, 60, 160, 180, 200]; // 100 ms gap between 60 and 160
    const segments = splitContinuousSegments(ts, 0, ts.length - 1, 50);
    expect(segments).toEqual([
      { startIdx: 0, endIdx: 3 },
      { startIdx: 4, endIdx: 6 },
    ]);
  });

  it('keeps a single segment when gapThresholdMs is null (event-driven)', () => {
    const ts = [0, 50, 10_000, 10_020];
    expect(splitContinuousSegments(ts, 0, ts.length - 1, null)).toEqual([
      { startIdx: 0, endIdx: 3 },
    ]);
  });
});

describe('buildDisplayEnvelope', () => {
  it('preserves single-sample positive and negative spikes in envelope mode', () => {
    const n = 20_000;
    const ts = Array.from({ length: n }, (_, i) => i * 20);
    const values = Array.from({ length: n }, (_, i) => Math.sin(i * 0.05));
    values[5000] = 42.5;
    values[14000] = -39.2;

    const env = buildDisplayEnvelope({
      timestampsMs: ts,
      values,
      viewMinMs: ts[0]!,
      viewMaxMs: ts[n - 1]!,
      plotWidthPx: 800,
      gapThresholdMs: 50,
    });

    expect(env.mode).toBe('envelope');
    expect(env.samplesPerPixel).toBeGreaterThan(4);

    const maxSeen = Math.max(...env.max.filter((v): v is number => v !== null));
    const minSeen = Math.min(...env.min.filter((v): v is number => v !== null));
    expect(maxSeen).toBe(42.5);
    expect(minSeen).toBe(-39.2);
  });

  it('never aggregates across a 100 ms gap inside a single pixel bucket', () => {
    // 1000 samples total compressed into 100 px (10 samples/px).
    // Gap occurs between index 500 (t=10000) and index 501 (t=10100).
    const ts: number[] = [];
    const values: number[] = [];
    let t = 0;
    for (let i = 0; i < 1000; i += 1) {
      if (i === 501) t += 100; // 100 ms dropout (> 50 ms threshold)
      else if (i > 0) t += 20;
      ts.push(t);
      values.push(i < 501 ? 1.0 : 9.0);
    }

    const env = buildDisplayEnvelope({
      timestampsMs: ts,
      values,
      viewMinMs: ts[0]!,
      viewMaxMs: ts[ts.length - 1]!,
      plotWidthPx: 100,
      gapThresholdMs: 50,
    });

    expect(env.gapBreakCount).toBe(1);
    const nullIdx = env.min.findIndex((v) => v === null);
    expect(nullIdx).toBeGreaterThan(0);

    // Bucket strictly before null must only contain 1.0; strictly after must only contain 9.0.
    expect(env.max[nullIdx - 1]).toBe(1.0);
    expect(env.min[nullIdx + 1]).toBe(9.0);
  });

  it('keeps flatlines intact and distinct from gap breaks', () => {
    const n = 5000;
    const ts = Array.from({ length: n }, (_, i) => i * 20);
    const values = Array.from({ length: n }, () => 9.81);

    const env = buildDisplayEnvelope({
      timestampsMs: ts,
      values,
      viewMinMs: ts[0]!,
      viewMaxMs: ts[n - 1]!,
      plotWidthPx: 200,
      gapThresholdMs: 50,
    });

    expect(env.gapBreakCount).toBe(0);
    expect(env.min.every((v) => v === 9.81)).toBe(true);
    expect(env.max.every((v) => v === 9.81)).toBe(true);
    expect(env.p10.every((v) => v === 9.81)).toBe(true);
    expect(env.p90.every((v) => v === 9.81)).toBe(true);
  });

  it('switches to native mode when zoomed in (<= 2 samples/px) and does not mutate input arrays', () => {
    const ts = Array.from({ length: 100 }, (_, i) => i * 20);
    const values = Array.from({ length: 100 }, (_, i) => i * 0.5);
    const tsSnapshot = [...ts];
    const valSnapshot = [...values];

    const env = buildDisplayEnvelope({
      timestampsMs: ts,
      values,
      viewMinMs: 0,
      viewMaxMs: 1980,
      plotWidthPx: 800,
      gapThresholdMs: 50,
    });

    expect(env.mode).toBe('native');
    expect(env.samplesPerPixel).toBeLessThanOrEqual(2);
    expect(env.xSeconds).toHaveLength(100);
    expect(ts).toEqual(tsSnapshot);
    expect(values).toEqual(valSnapshot);
  });

  it('computes hybrid mode between 2 and 4 samples per pixel', () => {
    const ts = Array.from({ length: 300 }, (_, i) => i * 20);
    const values = Array.from({ length: 300 }, (_, i) => Math.cos(i * 0.1));
    const env = buildDisplayEnvelope({
      timestampsMs: ts,
      values,
      viewMinMs: 0,
      viewMaxMs: ts[299]!,
      plotWidthPx: 100,
      gapThresholdMs: 50,
    });
    expect(env.mode).toBe('hybrid');
    expect(env.samplesPerPixel).toBeCloseTo(3, 1);
  });

  it('computes robust P1–P99 focus range and counts off-scale extreme spikes without hiding true extrema', () => {
    const values = Array.from({ length: 500 }, (_, i) => 9.81 + Math.sin(i * 0.2) * 0.15);
    values[100] = 85.0; // extreme positive spike
    values[300] = -40.0; // extreme negative spike

    const range = computeRobustYRange(values);
    expect(range).not.toBeNull();
    expect(range!.trueMax).toBe(85.0);
    expect(range!.trueMin).toBe(-40.0);
    expect(range!.focusMax).toBeLessThan(12);
    expect(range!.focusMin).toBeGreaterThan(8);
    expect(range!.offScaleAbove).toBe(1);
    expect(range!.offScaleBelow).toBe(1);
  });

  it('handles tied values, constant signals, and small datasets reproducibly without mutating input', () => {
    // Small dataset (< 10 samples) returns null cleanly.
    expect(computeRobustYRange([1, 2, 3, 4, 5])).toBeNull();

    // Constant signal: zero off-scale points, exact trueMin === trueMax.
    const constant = Array.from({ length: 50 }, () => 7.5);
    const constRange = computeRobustYRange(constant);
    expect(constRange).not.toBeNull();
    expect(constRange!.trueMin).toBe(7.5);
    expect(constRange!.trueMax).toBe(7.5);
    expect(constRange!.offScaleAbove).toBe(0);
    expect(constRange!.offScaleBelow).toBe(0);

    // Tied values with outliers: deterministic counts & raw array preserved.
    const tied = [1, 1, 1, 1, 1, 2, 2, 2, 2, 2, 100, -50];
    const snapshot = [...tied];
    const tiedRange = computeRobustYRange(tied);
    expect(tiedRange!.trueMin).toBe(-50);
    expect(tiedRange!.trueMax).toBe(100);
    expect(tied).toEqual(snapshot);
  });
});
