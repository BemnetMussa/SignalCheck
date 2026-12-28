/**
 * Deterministic synthetic 3-axis accelerometer datasets (50 Hz, 60 seconds).
 * Used both for the in-browser demo button and for generating committed CSV fixtures.
 */

function createSeededRandom(seed: number): () => number {
  let state = seed >>> 0;
  return () => {
    state = (1664525 * state + 1013904223) >>> 0;
    return state / 0xffffffff;
  };
}

function round(value: number, decimals = 4): string {
  const factor = 10 ** decimals;
  return (Math.round(value * factor) / factor).toFixed(decimals);
}

export function generateCleanAccelCsv(): string {
  const rand = createSeededRandom(42);
  const startMs = Date.parse('2026-10-12T08:00:00.000Z');
  const sampleRateHz = 50;
  const durationSeconds = 30;
  const totalSamples = sampleRateHz * durationSeconds;
  const periodMs = 1000 / sampleRateHz;

  const lines: string[] = ['timestamp,acc_x,acc_y,acc_z'];
  for (let i = 0; i < totalSamples; i += 1) {
    const tSec = i / sampleRateHz;
    const ts = new Date(startMs + i * periodMs).toISOString();
    const noise = () => (rand() - 0.5) * 0.04;
    const accX = 0.25 * Math.sin(2 * Math.PI * 1.4 * tSec) + noise();
    const accY = 0.18 * Math.cos(2 * Math.PI * 1.4 * tSec) + noise();
    const accZ = 9.81 + 0.35 * Math.sin(2 * Math.PI * 2.8 * tSec) + noise();
    lines.push(`${ts},${round(accX)},${round(accY)},${round(accZ)}`);
  }

  return lines.join('\n');
}

export function generateMessyAccelCsv(): string {
  const rand = createSeededRandom(2026);
  const startMs = Date.parse('2026-10-12T09:15:00.000Z');
  const sampleRateHz = 50;
  const periodMs = 1000 / sampleRateHz;
  const totalSamples = 2000; // 40 seconds nominal

  interface RowItem {
    ts: string;
    x: string;
    y: string;
    z: string;
  }

  const items: RowItem[] = [];
  let currentMs = startMs;

  for (let i = 0; i < totalSamples; i += 1) {
    // Inject a 2.4-second gap starting at sample 520.
    if (i === 520) {
      currentMs += 2400;
    }

    // Inject jittery sampling between samples 900 and 980.
    const jitterMs = i >= 900 && i <= 980 ? Math.round((rand() - 0.2) * 32) : 0;
    const stepMs = Math.max(4, periodMs + jitterMs);
    if (i > 0) {
      currentMs += stepMs;
    }

    const tSec = (currentMs - startMs) / 1000;
    const noise = () => (rand() - 0.5) * 0.05;
    let xVal = 0.3 * Math.sin(2 * Math.PI * 1.6 * tSec) + noise();
    let yVal = 0.2 * Math.cos(2 * Math.PI * 1.6 * tSec) + noise();
    let zVal = 9.81 + 0.4 * Math.sin(2 * Math.PI * 3.2 * tSec) + noise();

    // Inject flatline on acc_z from sample 1200 to 1260 (61 identical samples).
    if (i >= 1200 && i <= 1260) {
      zVal = 9.81;
    }

    // Inject 3 extreme spikes.
    if (i === 300) xVal = 18.5;
    if (i === 1450) yVal = -16.2;
    if (i === 1700) zVal = 31.4;

    let x = round(xVal);
    let y = round(yVal);
    let z = round(zVal);

    // Inject missing and invalid values.
    if (i >= 200 && i <= 207) x = '';
    if (i === 760) y = 'NaN';
    if (i === 761) z = 'ERR';

    items.push({
      ts: new Date(currentMs).toISOString(),
      x,
      y,
      z,
    });
  }

  // Inject 3 duplicate timestamps by duplicating rows 410..412.
  const dupSlice = items.slice(410, 413).map((item) => ({ ...item }));
  items.splice(413, 0, ...dupSlice);

  // Inject unordered timestamps by swapping two pairs.
  const rowA = items[1550];
  const rowB = items[1554];
  if (rowA && rowB) {
    items[1550] = rowB;
    items[1554] = rowA;
  }

  const lines = ['timestamp,acc_x,acc_y,acc_z'];
  for (const item of items) {
    lines.push(`${item.ts},${item.x},${item.y},${item.z}`);
  }
  return lines.join('\n');
}

/**
 * Deterministic synthetic 1 Hz wearable heart-rate CSV (~10 minutes)
 * demonstrating non-motion physiological sensor inspection.
 */
export function generateMessyHeartRateCsv(): string {
  const rand = createSeededRandom(9001);
  const startMs = Date.parse('2026-10-12T10:00:00.000Z');
  const totalSamples = 600; // 10 minutes at 1 Hz

  const lines = ['timestamp,hr_bpm,skin_temp_c'];
  let currentMs = startMs;

  for (let i = 0; i < totalSamples; i += 1) {
    // Inject a 25-second wearable strap dropout gap at sample 180.
    if (i === 180) {
      currentMs += 25_000;
    } else if (i > 0) {
      currentMs += 1000;
    }

    const tMin = i / 60;
    let hr = 72 + 12 * Math.sin((2 * Math.PI * tMin) / 6) + (rand() - 0.5) * 3;
    let temp = 33.4 + 0.4 * Math.sin((2 * Math.PI * tMin) / 10) + (rand() - 0.5) * 0.08;

    // Normal short resting plateau (12s) — biometrics preset should NOT flag this as flatline.
    if (i >= 80 && i <= 92) {
      hr = 74;
    }

    // Long frozen optical sensor reading (75s) — biometrics preset SHOULD flag this.
    if (i >= 320 && i <= 394) {
      hr = 81;
    }

    // Out-of-range sentinel & extreme artifacts.
    if (i === 250) hr = 0;
    if (i === 480) hr = 248;

    const hrCell = i >= 140 && i <= 143 ? '' : String(Math.round(hr));
    const tempCell = i === 510 ? 'NaN' : round(temp, 2);
    lines.push(`${new Date(currentMs).toISOString()},${hrCell},${tempCell}`);
  }

  return lines.join('\n');
}
