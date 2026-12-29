import { useEffect, useMemo, useRef, useState } from 'react';
import uPlot from 'uplot';
import { ImageDown, RotateCcw } from 'lucide-react';
import {
  buildDisplayEnvelope,
  computeRobustYRange,
  type DisplayRenderMode,
} from '../../core/display-envelope';
import {
  chooseDefaultWindowSeconds,
  computeInstantaneousHz,
  computeRollingStats,
} from '../../core/signal-stats';
import { buildQualityManifest } from '../../core/report-json';
import { formatTimestampLabel } from '../../core/timestamp';
import { formatDuration, formatHz } from '../../shared/format';
import { rangesNearlyEqual, type ViewportRangeMs } from '../../core/viewport';
import type { InspectionReport, RegionHighlight } from '../../core/types';

export interface FocusTarget {
  region: RegionHighlight;
  nonce: number;
}

interface SignalChartsProps {
  report: InspectionReport;
  viewRangeMs: ViewportRangeMs | null;
  onViewportChange: (next: ViewportRangeMs | null) => void;
  focusTarget: FocusTarget | null;
  onClearFocus?: () => void;
}

type PlotMode = 'all' | 'magnitude' | string;
type DiagnosticMode = 'sd' | 'hz';

const WINDOW_OPTIONS = [
  { label: 'Off', seconds: 0 },
  { label: '1s', seconds: 1 },
  { label: '2s', seconds: 2 },
  { label: '5s', seconds: 5 },
  { label: '10s', seconds: 10 },
  { label: '30s', seconds: 30 },
  { label: '1m', seconds: 60 },
  { label: '2m', seconds: 120 },
  { label: '5m', seconds: 300 },
];

// Okabe-Ito colorblind-conscious palette.
const OKABE_PRIMARY = '#0072B2'; // blue
const OKABE_OBSERVED = '#D55E00'; // vermillion
const OKABE_HEURISTIC = '#E69F00'; // orange

const CHANNEL_COLORS = [
  '#0072B2', // blue
  '#009E73', // bluish green
  '#CC79A7', // reddish purple
  '#D55E00', // vermillion
  '#56B4E9', // sky blue
  '#E69F00', // orange
];

function binarySearchClosest(arr: readonly number[], target: number): number {
  if (arr.length === 0) return -1;
  let lo = 0;
  let hi = arr.length - 1;
  while (lo < hi) {
    const mid = (lo + hi) >> 1;
    const midVal = arr[mid] ?? 0;
    if (midVal < target) {
      lo = mid + 1;
    } else {
      hi = mid;
    }
  }
  if (lo > 0) {
    const prevDiff = Math.abs((arr[lo - 1] ?? 0) - target);
    const currDiff = Math.abs((arr[lo] ?? 0) - target);
    if (prevDiff < currDiff) return lo - 1;
  }
  return lo;
}

function drawHighlights(
  u: uPlot,
  visibleChannel: string | null,
  seriesIndexByChannel: Record<string, number>,
  highlights: RegionHighlight[],
  xSecondsFull: readonly number[],
  ySeriesFull: Record<string, (number | null)[]>,
  drawPointMarkers: boolean,
) {
  const ctx = u.ctx;
  const { left, top, width, height } = u.bbox;

  ctx.save();
  ctx.beginPath();
  ctx.rect(left, top, width, height);
  ctx.clip();

  for (const h of highlights) {
    if (visibleChannel && visibleChannel !== '__magnitude__' && h.channel && h.channel !== visibleChannel) {
      continue;
    }
    const xStartVal = h.startTimeMs / 1000;
    const xEndVal = h.endTimeMs / 1000;

    if (h.kind === 'spike' || h.kind === 'out-of-range') {
      if (!drawPointMarkers) continue;
      const targetKey =
        visibleChannel === '__magnitude__'
          ? '__magnitude__'
          : h.channel && ySeriesFull[h.channel]
            ? h.channel
            : Object.keys(seriesIndexByChannel)[0] ?? '__magnitude__';
      const ySeries = ySeriesFull[targetKey];
      if (!ySeries) continue;

      const cx = u.valToPos(xStartVal, 'x', true);
      const idx = binarySearchClosest(xSecondsFull, xStartVal);
      const yVal = idx >= 0 ? ySeries[idx] : null;
      if (yVal === null || yVal === undefined || !Number.isFinite(yVal)) continue;
      const cy = u.valToPos(yVal, 'y', true);

      ctx.beginPath();
      ctx.arc(cx, cy, Math.max(4, 4.5 * devicePixelRatio), 0, Math.PI * 2);
      ctx.fillStyle =
        h.kind === 'out-of-range'
          ? OKABE_OBSERVED
          : OKABE_HEURISTIC;
      ctx.fill();
      ctx.lineWidth = Math.max(1, 1.5 * devicePixelRatio);
      ctx.strokeStyle = '#ffffff';
      ctx.stroke();
      continue;
    }

    if (h.kind === 'duplicate' || h.kind === 'unordered') {
      const cx = u.valToPos(xStartVal, 'x', true);
      ctx.save();
      ctx.beginPath();
      ctx.setLineDash(h.kind === 'unordered' ? [4 * devicePixelRatio, 3 * devicePixelRatio] : []);
      ctx.lineWidth = Math.max(1.25, 1.25 * devicePixelRatio);
      ctx.strokeStyle =
        h.kind === 'duplicate'
          ? 'rgba(0, 114, 178, 0.7)'
          : 'rgba(213, 94, 0, 0.8)';
      ctx.moveTo(cx, top);
      ctx.lineTo(cx, top + height);
      ctx.stroke();
      ctx.restore();
      continue;
    }

    const x0 = u.valToPos(xStartVal, 'x', true);
    const x1 = u.valToPos(xEndVal, 'x', true);
    const minWidth = Math.max(3, 3 * devicePixelRatio);
    const drawWidth = Math.max(minWidth, x1 - x0);
    const drawX = x1 - x0 < minWidth ? (x0 + x1) / 2 - minWidth / 2 : x0;

    if (h.kind === 'gap') {
      ctx.fillStyle = 'rgba(213, 94, 0, 0.16)'; // observed vermillion
    } else if (h.kind === 'flatline') {
      ctx.fillStyle = 'rgba(204, 121, 167, 0.22)'; // observed constant pattern
    } else {
      ctx.fillStyle = 'rgba(213, 94, 0, 0.24)'; // missing
    }
    ctx.fillRect(drawX, top, drawWidth, height);
  }

  ctx.restore();
}

function drawHorizontalLine(u: uPlot, value: number, color: string) {
  const ctx = u.ctx;
  const { left, top, width, height } = u.bbox;
  const y = u.valToPos(value, 'y', true);
  if (y < top || y > top + height) return;

  ctx.save();
  ctx.beginPath();
  ctx.setLineDash([5 * devicePixelRatio, 4 * devicePixelRatio]);
  ctx.lineWidth = Math.max(1, 1 * devicePixelRatio);
  ctx.strokeStyle = color;
  ctx.moveTo(left, y);
  ctx.lineTo(left + width, y);
  ctx.stroke();
  ctx.restore();
}

function drawEnvelopeBand(
  u: uPlot,
  xSeconds: number[],
  lower: (number | null)[],
  upper: (number | null)[],
  fillStyle: string,
) {
  const ctx = u.ctx;
  const { left, top, width, height } = u.bbox;

  ctx.save();
  ctx.beginPath();
  ctx.rect(left, top, width, height);
  ctx.clip();
  ctx.fillStyle = fillStyle;

  let segStart = -1;
  const flush = (segEnd: number) => {
    if (segStart === -1 || segEnd < segStart) return;
    ctx.beginPath();
    for (let i = segStart; i <= segEnd; i += 1) {
      const x = u.valToPos(xSeconds[i]!, 'x', true);
      const y = u.valToPos(upper[i]!, 'y', true);
      if (i === segStart) ctx.moveTo(x, y);
      else ctx.lineTo(x, y);
    }
    for (let i = segEnd; i >= segStart; i -= 1) {
      const x = u.valToPos(xSeconds[i]!, 'x', true);
      const y = u.valToPos(lower[i]!, 'y', true);
      ctx.lineTo(x, y);
    }
    ctx.closePath();
    ctx.fill();
    segStart = -1;
  };

  for (let i = 0; i < xSeconds.length; i += 1) {
    const lo = lower[i];
    const hi = upper[i];
    if (
      lo !== null &&
      lo !== undefined &&
      hi !== null &&
      hi !== undefined &&
      Number.isFinite(lo) &&
      Number.isFinite(hi)
    ) {
      if (segStart === -1) segStart = i;
    } else {
      flush(i - 1);
    }
  }
  flush(xSeconds.length - 1);
  ctx.restore();
}

function resolutionLabel(mode: DisplayRenderMode, samplesPerPixel: number): string {
  if (mode === 'envelope') {
    return `Aggregated envelope · ~${samplesPerPixel.toFixed(1)} samples/px (not a reconstructed waveform)`;
  }
  if (mode === 'hybrid') {
    return `Hybrid min–max · ~${samplesPerPixel.toFixed(1)} samples/px`;
  }
  return `Native resolution · ${samplesPerPixel.toFixed(1)} samples/px`;
}

export function SignalCharts({
  report,
  viewRangeMs,
  onViewportChange,
  focusTarget,
  onClearFocus,
}: SignalChartsProps) {
  const sectionRef = useRef<HTMLElement>(null);
  const signalContainerRef = useRef<HTMLDivElement>(null);
  const diagContainerRef = useRef<HTMLDivElement>(null);
  const signalPlotRef = useRef<uPlot | null>(null);
  const diagPlotRef = useRef<uPlot | null>(null);
  const readoutRef = useRef<HTMLSpanElement>(null);

  const canComputeMagnitude = report.channels.length >= 2;
  const [mode, setMode] = useState<PlotMode>(() =>
    report.channels.length === 3 ? 'magnitude' : 'all',
  );
  const [diagMode, setDiagMode] = useState<DiagnosticMode>('sd');
  const [windowSeconds, setWindowSeconds] = useState<number>(0);
  const [yScaleMode, setYScaleMode] = useState<'full' | 'focus'>('full');
  const [plotWidthPx, setPlotWidthPx] = useState(900);
  const [resetTick, setResetTick] = useState(0);

  const effectiveMode: PlotMode =
    mode === 'magnitude' && !canComputeMagnitude
      ? 'all'
      : mode !== 'all' && mode !== 'magnitude' && !report.channels.includes(mode)
        ? 'all'
        : mode;

  const isElapsedSeconds =
    report.timestampFormat === 'elapsed-s' ||
    report.timestampFormat === 'monotonic-ns' ||
    report.timestampFormat === 'unix-ns' ||
    report.timestampFormat === 'unix-us';

  const syncKey = useMemo(
    () => `signalcheck-figure-${report.fileName}-${report.channels.join('-')}`,
    [report.fileName, report.channels],
  );

  const fullMinMs = report.series.timestampsMs[0] ?? 0;
  const fullMaxMs = report.series.timestampsMs[report.series.timestampsMs.length - 1] ?? fullMinMs + 1000;

  const xSecondsFull = useMemo(
    () => report.series.timestampsMs.map((ms) => ms / 1000),
    [report.series.timestampsMs],
  );

  const gapThresholdMs = useMemo(() => {
    const period = report.sampling.expectedPeriodMs;
    return period !== null && period > 0 ? period * report.config.gapFactor : null;
  }, [report.sampling.expectedPeriodMs, report.config.gapFactor]);

  const effectiveWindow =
    windowSeconds > 0 ? windowSeconds : chooseDefaultWindowSeconds(report.durationMs);

  // Full-resolution immutable channel maps (used for calculations & exact marker lookup).
  const ySeriesFull = useMemo(() => {
    const map: Record<string, (number | null)[]> = {};
    for (const name of report.channels) {
      map[name] = (report.series.channels[name] ?? []).map((v) =>
        Number.isFinite(v) ? v : null,
      );
    }
    if (canComputeMagnitude) {
      map.__magnitude__ = report.series.timestampsMs.map((_, i) => {
        let sumSq = 0;
        let hasValid = false;
        for (const name of report.channels) {
          const val = report.series.channels[name]?.[i];
          if (val !== undefined && Number.isFinite(val)) {
            sumSq += val * val;
            hasValid = true;
          }
        }
        return hasValid ? Math.sqrt(sumSq) : null;
      });
    }
    return map;
  }, [canComputeMagnitude, report.channels, report.series.channels, report.series.timestampsMs]);

  const activeRangeMs: [number, number] = viewRangeMs ?? [fullMinMs, fullMaxMs];

  const activeTargetKey =
    effectiveMode === 'magnitude'
      ? '__magnitude__'
      : effectiveMode === 'all'
        ? report.channels[0] ?? ''
        : effectiveMode;

  // Cached strictly per channel/dataset load (never recomputed on zoom, pan, or resize).
  const focusYRange = useMemo(() => {
    if (effectiveMode === 'all') return null;
    const raw = ySeriesFull[activeTargetKey] ?? [];
    return computeRobustYRange(raw);
  }, [effectiveMode, activeTargetKey, ySeriesFull]);

  // Primary display envelope (gap-aware, display-only).
  const primaryEnvelope = useMemo(() => {
    const rawValues = ySeriesFull[activeTargetKey] ?? [];
    return buildDisplayEnvelope({
      timestampsMs: report.series.timestampsMs,
      values: rawValues,
      viewMinMs: activeRangeMs[0],
      viewMaxMs: activeRangeMs[1],
      plotWidthPx: Math.max(200, plotWidthPx - 70),
      gapThresholdMs,
    });
  }, [
    activeTargetKey,
    ySeriesFull,
    report.series.timestampsMs,
    activeRangeMs,
    plotWidthPx,
    gapThresholdMs,
  ]);

  // Signal plot data & series (adaptive envelope for single/magnitude; native + gap breaks for 'all').
  const {
    signalData,
    signalSeries,
    seriesIndexByChannel,
    activeChannelFilter,
    rollingStd,
  } = useMemo(() => {
    const indexMap: Record<string, number> = {};
    const seriesOpts: uPlot.Series[] = [{ label: 'Time' }];
    const yArrays: (number | null)[][] = [];

    if (effectiveMode !== 'all') {
      const targetKey = effectiveMode === 'magnitude' ? '__magnitude__' : effectiveMode;
      const rawValues = ySeriesFull[targetKey] ?? [];
      const stats = computeRollingStats(rawValues, report.series.timestampsMs, effectiveWindow);
      const isAggregated = primaryEnvelope.mode !== 'native';

      if (isAggregated) {
        // Provide min & max hidden bounds so uPlot auto-scales Y cleanly, plus centerline.
        yArrays.push(primaryEnvelope.min, primaryEnvelope.max, primaryEnvelope.center);
        seriesOpts.push(
          { label: 'min', stroke: 'transparent', width: 0, points: { show: false } },
          { label: 'max', stroke: 'transparent', width: 0, points: { show: false } },
          {
            label: effectiveMode === 'magnitude' ? 'Magnitude (median)' : `${effectiveMode} (median)`,
            stroke: OKABE_PRIMARY,
            width: 1.5,
            spanGaps: false,
            points: { show: false },
          },
        );
        return {
          signalData: [primaryEnvelope.xSeconds, ...yArrays] as (number | null)[][],
          signalSeries: seriesOpts,
          seriesIndexByChannel: { [targetKey]: 3 },
          activeChannelFilter: targetKey,
          rollingStd: stats.std,
        };
      }

      // Native resolution mode: original samples + explicit null gap breaks + optional rolling mean.
      const showSmooth = windowSeconds > 0;
      yArrays.push(primaryEnvelope.min);
      seriesOpts.push({
        label: effectiveMode === 'magnitude' ? 'Magnitude (raw)' : effectiveMode,
        stroke: showSmooth ? 'rgba(0, 114, 178, 0.35)' : OKABE_PRIMARY,
        width: showSmooth ? 1.1 : 1.5,
        spanGaps: false,
        points: { show: false },
      });
      if (showSmooth) {
        // Re-align rolling mean on native timestamps if no gap break altered length; skip if gap-split.
        if (primaryEnvelope.gapBreakCount === 0 && primaryEnvelope.xSeconds.length === report.series.timestampsMs.length) {
          yArrays.push(stats.mean);
          seriesOpts.push({
            label: `${windowSeconds}s mean`,
            stroke: '#0f766e',
            width: 2.1,
            spanGaps: false,
            points: { show: false },
          });
        }
      }
      return {
        signalData: [primaryEnvelope.xSeconds, ...yArrays] as (number | null)[][],
        signalSeries: seriesOpts,
        seriesIndexByChannel: { [targetKey]: 1 },
        activeChannelFilter: targetKey,
        rollingStd: stats.std,
      };
    }

    // Multi-channel 'All' view with explicit gap breaks.
    let stdSeries: (number | null)[] = new Array(xSecondsFull.length).fill(null);
    report.channels.forEach((name, idx) => {
      const raw = ySeriesFull[name] ?? [];
      const baseColor = CHANNEL_COLORS[idx % CHANNEL_COLORS.length] ?? OKABE_PRIMARY;
      yArrays.push(raw);
      indexMap[name] = idx + 1;
      seriesOpts.push({
        label: name,
        stroke: baseColor,
        width: 1.35,
        spanGaps: false,
        points: { show: false },
      });
      if (idx === 0) {
        stdSeries = computeRollingStats(raw, report.series.timestampsMs, effectiveWindow).std;
      }
    });

    return {
      signalData: [xSecondsFull, ...yArrays] as (number | null)[][],
      signalSeries: seriesOpts,
      seriesIndexByChannel: indexMap,
      activeChannelFilter: null,
      rollingStd: stdSeries,
    };
  }, [
    effectiveMode,
    effectiveWindow,
    windowSeconds,
    primaryEnvelope,
    ySeriesFull,
    report.channels,
    report.series.timestampsMs,
    xSecondsFull,
  ]);

  const instantHz = useMemo(
    () => computeInstantaneousHz(report.series.timestampsMs, effectiveWindow),
    [report.series.timestampsMs, effectiveWindow],
  );

  // Sync focusTarget from findings/timeline click into single-source viewRangeMs.
  useEffect(() => {
    if (!focusTarget) return;
    if (sectionRef.current) {
      sectionRef.current.scrollIntoView({ behavior: 'smooth', block: 'nearest' });
    }
  }, [focusTarget]);

  useEffect(() => {
    const signalEl = signalContainerRef.current;
    const diagEl = diagContainerRef.current;
    if (!signalEl || !diagEl || xSecondsFull.length === 0) return;

    const initialWidth = Math.max(300, signalEl.clientWidth);
    if (Math.abs(initialWidth - plotWidthPx) > 16) {
      setPlotWidthPx(initialWidth);
    }
    const signalHeight = 260;
    const diagHeight = 108;

    const signalOpts: uPlot.Options = {
      width: initialWidth,
      height: signalHeight,
      padding: [10, 14, 0, 8],
      cursor: {
        sync: { key: syncKey, setSeries: true },
        drag: { x: true, y: false },
      },
      legend: { show: false },
      scales: {
        x: {
          time: !isElapsedSeconds,
          min: activeRangeMs[0] / 1000,
          max: activeRangeMs[1] / 1000,
        },
        y:
          yScaleMode === 'focus' && focusYRange
            ? { min: focusYRange.focusMin, max: focusYRange.focusMax, auto: false }
            : { auto: true },
      },
      axes: [
        { show: false },
        {
          stroke: '#64748b',
          grid: { stroke: '#e2e8f0', width: 1 },
          ticks: { stroke: '#cbd5e1', width: 1 },
          font: '11px ui-sans-serif, system-ui, sans-serif',
          size: 56,
        },
      ],
      series: signalSeries,
      hooks: {
        setCursor: [
          (u) => {
            const el = readoutRef.current;
            if (!el) return;
            const idx = u.cursor.idx;
            const xs = signalData[0] ?? [];
            if (idx === null || idx === undefined || idx < 0 || idx >= xs.length) {
              el.textContent = 'Hover for values · Drag to zoom';
              return;
            }
            const tSec = xs[idx];
            const timeLabel =
              tSec !== undefined && tSec !== null
                ? formatTimestampLabel(tSec * 1000, report.timestampFormat)
                : '—';
            if (effectiveMode !== 'all' && primaryEnvelope.mode !== 'native') {
              const lo = primaryEnvelope.min[idx];
              const hi = primaryEnvelope.max[idx];
              const med = primaryEnvelope.center[idx];
              el.textContent =
                lo !== null && hi !== null && med !== null && lo !== undefined && hi !== undefined && med !== undefined
                  ? `min ${lo.toFixed(3)} · med ${med.toFixed(3)} · max ${hi.toFixed(3)}  @  ${timeLabel}`
                  : `gap  @  ${timeLabel}`;
              return;
            }
            const parts: string[] = [];
            for (let s = 1; s < signalSeries.length; s += 1) {
              const name = signalSeries[s]?.label ?? `ch${s}`;
              const val = signalData[s]?.[idx];
              parts.push(
                `${name}: ${val !== null && val !== undefined && Number.isFinite(val) ? val.toFixed(3) : 'missing'}`,
              );
            }
            el.textContent = `${parts.join(' · ')}  @  ${timeLabel}`;
          },
        ],
        draw: [
          (u) => {
            if (effectiveMode !== 'all' && primaryEnvelope.mode === 'envelope') {
              drawEnvelopeBand(
                u,
                primaryEnvelope.xSeconds,
                primaryEnvelope.min,
                primaryEnvelope.max,
                'rgba(0, 114, 178, 0.16)',
              );
              drawEnvelopeBand(
                u,
                primaryEnvelope.xSeconds,
                primaryEnvelope.p10,
                primaryEnvelope.p90,
                'rgba(0, 114, 178, 0.34)',
              );
            } else if (effectiveMode !== 'all' && primaryEnvelope.mode === 'hybrid') {
              drawEnvelopeBand(
                u,
                primaryEnvelope.xSeconds,
                primaryEnvelope.min,
                primaryEnvelope.max,
                'rgba(0, 114, 178, 0.22)',
              );
            }

            drawHighlights(
              u,
              activeChannelFilter,
              seriesIndexByChannel,
              report.highlights,
              xSecondsFull,
              ySeriesFull,
              true,
            );
            if (report.config.rangeMin !== null) {
              drawHorizontalLine(u, report.config.rangeMin, OKABE_OBSERVED);
            }
            if (report.config.rangeMax !== null) {
              drawHorizontalLine(u, report.config.rangeMax, OKABE_OBSERVED);
            }
            if (yScaleMode === 'focus' && focusYRange) {
              const ctx = u.ctx;
              const { left, top, width, height } = u.bbox;
              ctx.save();
              ctx.beginPath();
              ctx.rect(left, top, width, height);
              ctx.clip();
              ctx.fillStyle = OKABE_OBSERVED;
              const sz = Math.max(4, 5 * devicePixelRatio);
              for (let i = 0; i < primaryEnvelope.xSeconds.length; i += 1) {
                const hi = primaryEnvelope.max[i];
                const lo = primaryEnvelope.min[i];
                const x = u.valToPos(primaryEnvelope.xSeconds[i]!, 'x', true);
                if (x < left || x > left + width) continue;
                if (hi !== null && hi !== undefined && hi > focusYRange.focusMax) {
                  ctx.beginPath();
                  ctx.moveTo(x, top + 2);
                  ctx.lineTo(x - sz * 0.7, top + sz + 2);
                  ctx.lineTo(x + sz * 0.7, top + sz + 2);
                  ctx.closePath();
                  ctx.fill();
                }
                if (lo !== null && lo !== undefined && lo < focusYRange.focusMin) {
                  ctx.beginPath();
                  ctx.moveTo(x, top + height - 2);
                  ctx.lineTo(x - sz * 0.7, top + height - sz - 2);
                  ctx.lineTo(x + sz * 0.7, top + height - sz - 2);
                  ctx.closePath();
                  ctx.fill();
                }
              }
              ctx.restore();
            }
          },
        ],
        setSelect: [
          (u) => {
            const leftSec = u.posToVal(u.select.left, 'x');
            const rightSec = u.posToVal(u.select.left + u.select.width, 'x');
            if (u.select.width > 6 && rightSec > leftSec) {
              const next: ViewportRangeMs = [leftSec * 1000, rightSec * 1000];
              if (!rangesNearlyEqual(next, viewRangeMs)) {
                onViewportChange(next);
              }
            }
          },
        ],
      },
    };

    const diagY = diagMode === 'sd' ? rollingStd : instantHz;
    const diagColor = diagMode === 'sd' ? '#56B4E9' : OKABE_PRIMARY;
    const diagOpts: uPlot.Options = {
      width: initialWidth,
      height: diagHeight,
      padding: [6, 14, 2, 8],
      cursor: {
        sync: { key: syncKey, setSeries: true },
        drag: { x: true, y: false },
      },
      legend: { show: false },
      scales: {
        x: {
          time: !isElapsedSeconds,
          min: activeRangeMs[0] / 1000,
          max: activeRangeMs[1] / 1000,
        },
        y: { auto: true },
      },
      axes: [
        {
          stroke: '#64748b',
          grid: { stroke: '#e2e8f0', width: 1 },
          ticks: { stroke: '#cbd5e1', width: 1 },
          font: '11px ui-sans-serif, system-ui, sans-serif',
        },
        {
          stroke: '#64748b',
          grid: { stroke: '#f1f5f9', width: 1 },
          ticks: { stroke: '#cbd5e1', width: 1 },
          font: '10px ui-sans-serif, system-ui, sans-serif',
          size: 56,
        },
      ],
      series: [
        { label: 'Time' },
        {
          label: diagMode === 'sd' ? 'Rolling SD' : 'Instant Hz',
          stroke: diagColor,
          width: 1.5,
          fill: 'rgba(0, 114, 178, 0.08)',
          spanGaps: false,
          points: { show: false },
        },
      ],
      hooks: {
        draw: [
          (u) => {
            drawHighlights(
              u,
              activeChannelFilter,
              seriesIndexByChannel,
              report.highlights,
              xSecondsFull,
              ySeriesFull,
              false,
            );
            if (diagMode === 'hz' && report.sampling.expectedHz !== null) {
              drawHorizontalLine(
                u,
                report.sampling.expectedHz,
                'rgba(15, 23, 42, 0.45)',
              );
            }
          },
        ],
      },
    };

    const signalPlot = new uPlot(signalOpts, signalData as uPlot.AlignedData, signalEl);
    const diagPlot = new uPlot(diagOpts, [xSecondsFull, diagY] as uPlot.AlignedData, diagEl);
    signalPlotRef.current = signalPlot;
    diagPlotRef.current = diagPlot;

    const observer = new ResizeObserver((entries) => {
      const entry = entries[0];
      if (!entry) return;
      const nextWidth = Math.max(300, Math.floor(entry.contentRect.width));
      signalPlotRef.current?.setSize({ width: nextWidth, height: signalHeight });
      diagPlotRef.current?.setSize({ width: nextWidth, height: diagHeight });
      setPlotWidthPx((prev) => (Math.abs(prev - nextWidth) > 16 ? nextWidth : prev));
    });
    observer.observe(signalEl);

    return () => {
      observer.disconnect();
      signalPlot.destroy();
      diagPlot.destroy();
      signalPlotRef.current = null;
      diagPlotRef.current = null;
    };
  }, [
    signalData,
    signalSeries,
    seriesIndexByChannel,
    activeChannelFilter,
    primaryEnvelope,
    report.highlights,
    report.config.rangeMin,
    report.config.rangeMax,
    report.sampling.expectedHz,
    report.timestampFormat,
    diagMode,
    effectiveMode,
    rollingStd,
    instantHz,
    isElapsedSeconds,
    syncKey,
    xSecondsFull,
    ySeriesFull,
    activeRangeMs,
    plotWidthPx,
    resetTick,
    yScaleMode,
    focusYRange,
  ]);

  const handleExportPng = () => {
    const sCanvas = signalPlotRef.current?.ctx.canvas;
    const dCanvas = diagPlotRef.current?.ctx.canvas;
    if (!sCanvas || !dCanvas) return;

    const manifest = buildQualityManifest(report);
    const pad = 32;
    const headerH = 66;
    const gapH = 26;
    const footerH = 44;
    const outW = Math.max(sCanvas.width, dCanvas.width) + pad * 2;
    const outH = headerH + sCanvas.height + gapH + dCanvas.height + footerH + pad;

    const out = document.createElement('canvas');
    out.width = outW;
    out.height = outH;
    const ctx = out.getContext('2d');
    if (!ctx) return;

    ctx.fillStyle = '#ffffff';
    ctx.fillRect(0, 0, outW, outH);

    ctx.fillStyle = '#0f172a';
    ctx.font = 'bold 24px ui-sans-serif, system-ui, sans-serif';
    ctx.fillText(`SignalCheck QC — ${manifest.file.name}`, pad, 32);

    ctx.fillStyle = '#475569';
    ctx.font = '14px ui-sans-serif, system-ui, sans-serif';
    const modeLabel =
      effectiveMode === 'magnitude'
        ? 'Vector Magnitude √(Σx²)'
        : effectiveMode === 'all'
          ? report.channels.join(', ')
          : effectiveMode;
    const renderDisclosure =
      effectiveMode === 'all'
        ? 'Native multi-channel'
        : resolutionLabel(primaryEnvelope.mode, primaryEnvelope.samplesPerPixel);
    const yDisclosure = yScaleMode === 'focus' ? ' · Y: Focus (P1–P99)' : ' · Y: Full';
    const smoothDisclosure = windowSeconds > 0 ? ` · ${windowSeconds}s rolling mean` : '';
    ctx.fillText(`${modeLabel} · ${renderDisclosure}${yDisclosure}${smoothDisclosure}`, pad, 54);

    ctx.drawImage(sCanvas, pad, headerH);
    ctx.fillStyle = '#475569';
    ctx.font = 'bold 14px ui-sans-serif, system-ui, sans-serif';
    ctx.fillText(
      diagMode === 'sd'
        ? `Rolling SD (${effectiveWindow}s window)`
        : `Instantaneous sampling rate (Hz, ${effectiveWindow}s window)`,
      pad,
      headerH + sCanvas.height + 18,
    );
    ctx.drawImage(dCanvas, pad, headerH + sCanvas.height + gapH);

    const footerY = headerH + sCanvas.height + gapH + dCanvas.height + 22;
    ctx.fillStyle = '#64748b';
    ctx.font = '12px ui-sans-serif, system-ui, sans-serif';
    ctx.fillText(
      `Duration: ${formatDuration(manifest.file.durationMs)} · Samples: ${manifest.file.validTimestampRows}/${manifest.file.totalRows} · Rate: ${formatHz(manifest.sampling.estimatedHz)} (expected: ${formatHz(manifest.sampling.expectedHz)}) · Time: ${manifest.timestamp.format} (${manifest.timestamp.origin}/${manifest.timestamp.precision})`,
      pad,
      footerY,
    );
    ctx.fillText(
      `SignalCheck v${manifest.appVersion} (manifest ${manifest.schemaVersion}) · Observed (#D55E00) vs Heuristic (#E69F00) · Flagged: ${manifest.summary.flagged} · Raw data unmodified`,
      pad,
      footerY + 18,
    );

    const link = document.createElement('a');
    const safeName = report.fileName.replace(/\.csv$/i, '').replace(/[^a-zA-Z0-9_-]+/g, '-');
    link.download = `${safeName || 'signalcheck'}-qc-figure.png`;
    link.href = out.toDataURL('image/png');
    link.click();
  };

  if (xSecondsFull.length === 0) return null;

  return (
    <section
      ref={sectionRef}
      className="scroll-mt-20 space-y-2.5 rounded-xl border border-slate-200 bg-white p-4 shadow-sm"
    >
      <div className="flex flex-wrap items-center justify-between gap-2">
        <div className="flex flex-wrap items-center gap-1.5">
          {canComputeMagnitude && (
            <button
              type="button"
              onClick={() => setMode('magnitude')}
              className={`rounded-md px-2.5 py-1 text-xs font-medium transition ${
                effectiveMode === 'magnitude'
                  ? 'bg-slate-900 text-white'
                  : 'bg-slate-100 text-slate-700 hover:bg-slate-200'
              }`}
            >
              Magnitude
            </button>
          )}

          <button
            type="button"
            onClick={() => setMode('all')}
            className={`rounded-md px-2.5 py-1 text-xs font-medium transition ${
              effectiveMode === 'all'
                ? 'bg-slate-900 text-white'
                : 'bg-slate-100 text-slate-700 hover:bg-slate-200'
            }`}
          >
            All ({report.channels.length})
          </button>

          {report.channels.map((name, idx) => {
            const isSelected = effectiveMode === name;
            return (
              <button
                key={name}
                type="button"
                onClick={() => setMode(name)}
                className={`inline-flex items-center gap-1.5 rounded-md px-2.5 py-1 text-xs font-medium transition ${
                  isSelected
                    ? 'bg-slate-900 text-white'
                    : 'bg-slate-100 text-slate-700 hover:bg-slate-200'
                }`}
              >
                <span
                  className="h-2 w-2 rounded-full"
                  style={{
                    backgroundColor: isSelected
                      ? '#ffffff'
                      : CHANNEL_COLORS[idx % CHANNEL_COLORS.length] ?? OKABE_PRIMARY,
                  }}
                  aria-hidden="true"
                />
                {name}
              </button>
            );
          })}
        </div>

        <div className="flex flex-wrap items-center gap-2">
          {effectiveMode !== 'all' && focusYRange && (
            <button
              type="button"
              onClick={() => setYScaleMode((m) => (m === 'full' ? 'focus' : 'full'))}
              title="Toggle between full Y-axis range and P1–P99 focus range (off-scale extrema remain marked)"
              className={`rounded-md border px-2 py-1 text-xs font-medium transition ${
                yScaleMode === 'focus'
                  ? 'border-orange-300 bg-orange-50 text-orange-900'
                  : 'border-slate-300 bg-white text-slate-700 hover:bg-slate-50'
              }`}
            >
              {yScaleMode === 'focus' ? 'Y: Focus (P1–P99)' : 'Y: Full'}
            </button>
          )}

          <label className="inline-flex items-center gap-1.5 text-xs text-slate-600">
            <span>Smooth</span>
            <select
              value={windowSeconds}
              onChange={(e) => setWindowSeconds(Number(e.target.value))}
              className="rounded-md border border-slate-300 bg-white px-2 py-1 text-xs font-medium text-slate-800"
            >
              {WINDOW_OPTIONS.map((opt) => (
                <option key={opt.seconds} value={opt.seconds}>
                  {opt.label}
                </option>
              ))}
            </select>
          </label>

          <button
            type="button"
            onClick={() => {
              onClearFocus?.();
              onViewportChange(null);
              setResetTick((t) => t + 1);
            }}
            className="inline-flex items-center gap-1 rounded-md border border-slate-300 bg-white px-2 py-1 text-xs font-medium text-slate-700 transition hover:bg-slate-50"
          >
            <RotateCcw className="h-3 w-3" aria-hidden="true" />
            Reset
          </button>

          <button
            type="button"
            onClick={handleExportPng}
            className="inline-flex items-center gap-1 rounded-md border border-slate-300 bg-white px-2 py-1 text-xs font-medium text-slate-700 transition hover:bg-slate-50"
          >
            <ImageDown className="h-3 w-3" aria-hidden="true" />
            PNG
          </button>
        </div>
      </div>

      <div className="flex flex-wrap items-center justify-between gap-2 px-1">
        <span
          ref={readoutRef}
          className="truncate font-mono text-[11px] text-slate-600"
        >
          Hover for values · Drag to zoom
        </span>
        {effectiveMode !== 'all' && (
          <div className="flex flex-wrap items-center gap-1.5">
            {yScaleMode === 'focus' &&
              focusYRange &&
              (focusYRange.offScaleAbove > 0 || focusYRange.offScaleBelow > 0) && (
                <span className="rounded bg-orange-50 px-2 py-0.5 text-[11px] font-medium text-orange-900">
                  ▲ {focusYRange.offScaleAbove} above · ▼ {focusYRange.offScaleBelow} below
                  {' '}(true {focusYRange.trueMin.toFixed(2)} to {focusYRange.trueMax.toFixed(2)})
                </span>
              )}
            <span className="shrink-0 rounded bg-slate-100 px-2 py-0.5 text-[11px] font-medium text-slate-600">
              {resolutionLabel(primaryEnvelope.mode, primaryEnvelope.samplesPerPixel)}
            </span>
          </div>
        )}
      </div>

      <div ref={signalContainerRef} className="w-full" />

      <div className="border-t border-slate-100 pt-2">
        <div className="mb-1 flex items-center justify-between px-1">
          <div className="flex items-center gap-1.5">
            <button
              type="button"
              onClick={() => setDiagMode('sd')}
              className={`rounded px-2 py-0.5 text-[11px] font-medium transition ${
                diagMode === 'sd'
                  ? 'bg-sky-100 text-sky-900'
                  : 'text-slate-500 hover:bg-slate-100 hover:text-slate-800'
              }`}
            >
              Rolling SD ({effectiveWindow}s)
            </button>
            <button
              type="button"
              onClick={() => setDiagMode('hz')}
              className={`rounded px-2 py-0.5 text-[11px] font-medium transition ${
                diagMode === 'hz'
                  ? 'bg-sky-100 text-sky-900'
                  : 'text-slate-500 hover:bg-slate-100 hover:text-slate-800'
              }`}
            >
              Instant rate Hz ({effectiveWindow}s)
            </button>
          </div>
          <span className="text-[11px] text-slate-400">
            {diagMode === 'sd'
              ? 'Low SD = stationary/non-wear candidate (heuristic)'
              : 'Dips = OS throttling / packet loss'}
          </span>
        </div>
        <div ref={diagContainerRef} className="w-full" />
      </div>
    </section>
  );
}
