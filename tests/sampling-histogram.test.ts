import { describe, expect, it } from 'vitest';
import { buildSamplingHistogram } from '../src/core/sampling-histogram';

describe('buildSamplingHistogram', () => {
  it('handles constant 50 Hz timestamps cleanly', () => {
    const ts = Array.from({ length: 100 }, (_, i) => i * 20);
    const hist = buildSamplingHistogram(ts, 20, 2.5);
    expect(hist).not.toBeNull();
    expect(hist?.totalIntervals).toBe(99);
    expect(hist?.gapIntervals).toBe(0);
    expect(hist?.minMs).toBe(20);
    expect(hist?.maxMs).toBe(20);
  });

  it('separates large gap intervals into gapIntervals without collapsing the main peak', () => {
    const ts: number[] = [];
    let t = 0;
    for (let i = 0; i < 60; i += 1) {
      ts.push(t);
      t += i === 30 ? 2500 : 20;
    }
    const hist = buildSamplingHistogram(ts, 20, 2.5);
    expect(hist?.gapIntervals).toBe(1);
    expect(hist?.nonGapIntervals).toBe(58);
    expect(hist?.displayMaxMs).toBeLessThan(200);
  });

  it('returns null when fewer than 2 timestamps exist', () => {
    expect(buildSamplingHistogram([1000], 20, 2.5)).toBeNull();
  });
});
