import { useEffect, useMemo, useRef, useState } from 'react';
import uPlot from 'uplot';
import { ImageDown, RotateCcw } from 'lucide-react';
import {
  chooseDefaultWindowSeconds,
  computeInstantaneousHz,
  computeRollingStats,
} from '../../core/signal-stats';
import { formatTimestampLabel } from '../../core/timestamp';
import type { InspectionReport, RegionHighlight } from '../../core/types';

export interface FocusTarget {
  region: RegionHighlight;
  nonce: number;
}

interface SignalChartsProps {
  report: InspectionReport;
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

const CHANNEL_COLORS = [
  '#0f172a', // slate-900
  '#0369a1', // sky-700
  '#047857', // emerald-700
  '#b45309', // amber-700
  '#6d28d9', // violet-700
  '#be123c', // rose-700
];

function binarySearchClosest(arr: number[], target: number): number {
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
  xSeconds: number[],
  alignedData: (number | null)[][],
  drawPointMarkers: boolean,
) {
  const ctx = u.ctx;
  const { left, top, width, height } = u.bbox;

  ctx.save();
  ctx.beginPath();
  ctx.rect(left, top, width, height);
  ctx.clip();

  for (const h of highlights) {
    if (visibleChannel && h.channel && h.channel !== visibleChannel) continue;
    const xStartVal = h.startTimeMs / 1000;
    const xEndVal = h.endTimeMs / 1000;

    if (h.kind === 'spike' || h.kind === 'out-of-range') {
      if (!drawPointMarkers) continue;
      const targetSeriesIdx =
        visibleChannel === '__magnitude__'
          ? 1
          : h.channel
            ? seriesIndexByChannel[h.channel] ?? 1
            : 1;
      const ySeries = alignedData[targetSeriesIdx];
      if (!ySeries) continue;

      const cx = u.valToPos(xStartVal, 'x', true);
      const idx = binarySearchClosest(xSeconds, xStartVal);
      const yVal = idx >= 0 ? ySeries[idx] : null;
      if (yVal === null || yVal === undefined || !Number.isFinite(yVal)) continue;
      const cy = u.valToPos(yVal, 'y', true);

      ctx.beginPath();
      ctx.arc(cx, cy, Math.max(4, 4.5 * devicePixelRatio), 0, Math.PI * 2);
      ctx.fillStyle =
        h.kind === 'out-of-range'
          ? 'rgba(234, 88, 12, 0.9)'
          : 'rgba(225, 29, 72, 0.85)';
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
          ? 'rgba(2, 132, 199, 0.65)'
          : 'rgba(217, 119, 6, 0.7)';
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
      ctx.fillStyle = 'rgba(245, 158, 11, 0.22)';
    } else if (h.kind === 'flatline') {
      ctx.fillStyle = 'rgba(139, 92, 246, 0.20)';
    } else {
      ctx.fillStyle = 'rgba(244, 63, 94, 0.24)';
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

export function SignalCharts({ report, focusTarget, onClearFocus }: SignalChartsProps) {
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
  const [windowSeconds, setWindowSeconds] = useState<number>(() =>
    chooseDefaultWindowSeconds(report.durationMs),
  );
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

  const xSeconds = useMemo(
    () => report.series.timestampsMs.map((ms) => ms / 1000),
    [report.series.timestampsMs],
  );

  const effectiveWindow = windowSeconds > 0 ? windowSeconds : chooseDefaultWindowSeconds(report.durationMs);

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

    if (effectiveMode === 'magnitude') {
      const magValues: (number | null)[] = xSeconds.map((_, i) => {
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
      const stats = computeRollingStats(magValues, report.series.timestampsMs, effectiveWindow);
      yArrays.push(magValues);
      seriesOpts.push({
        label: 'Magnitude (raw)',
        stroke: windowSeconds > 0 ? 'rgba(15, 23, 42, 0.28)' : '#0f172a',
        width: windowSeconds > 0 ? 1 : 1.5,
        spanGaps: false,
        points: { show: false },
      });
      if (windowSeconds > 0) {
        yArrays.push(stats.mean);
        seriesOpts.push({
          label: `${windowSeconds}s mean`,
          stroke: '#0f766e',
          width: 2.2,
          spanGaps: false,
          points: { show: false },
        });
      }
      return {
        signalData: [xSeconds, ...yArrays] as (number | null)[][],
        signalSeries: seriesOpts,
        seriesIndexByChannel: indexMap,
        activeChannelFilter: '__magnitude__' as string | null,
        rollingStd: stats.std,
      };
    }

    const activeChannels =
      effectiveMode === 'all' ? report.channels : [effectiveMode];
    const showSmooth = activeChannels.length === 1 && windowSeconds > 0;
    let stdSeries: (number | null)[] = new Array(xSeconds.length).fill(null);

    activeChannels.forEach((name, idx) => {
      const origIdx = Math.max(0, report.channels.indexOf(name));
      const raw = (report.series.channels[name] ?? []).map((v) =>
        Number.isFinite(v) ? v : null,
      );
      const baseColor = CHANNEL_COLORS[origIdx % CHANNEL_COLORS.length] ?? '#0f172a';
      yArrays.push(raw);
      indexMap[name] = idx + 1;
      seriesOpts.push({
        label: name,
        stroke: showSmooth ? 'rgba(15, 23, 42, 0.28)' : baseColor,
        width: showSmooth ? 1 : 1.35,
        spanGaps: false,
        points: { show: false },
      });

      if (idx === 0) {
        const stats = computeRollingStats(raw, report.series.timestampsMs, effectiveWindow);
        stdSeries = stats.std;
        if (showSmooth) {
          yArrays.push(stats.mean);
          seriesOpts.push({
            label: `${windowSeconds}s mean`,
            stroke: '#0f766e',
            width: 2.2,
            spanGaps: false,
            points: { show: false },
          });
        }
      }
    });

    return {
      signalData: [xSeconds, ...yArrays] as (number | null)[][],
      signalSeries: seriesOpts,
      seriesIndexByChannel: indexMap,
      activeChannelFilter: effectiveMode === 'all' ? null : effectiveMode,
      rollingStd: stdSeries,
    };
  }, [
    effectiveMode,
    effectiveWindow,
    windowSeconds,
    report.channels,
    report.series.channels,
    report.series.timestampsMs,
    xSeconds,
  ]);

  const instantHz = useMemo(
    () => computeInstantaneousHz(report.series.timestampsMs, effectiveWindow),
    [report.series.timestampsMs, effectiveWindow],
  );

  const zoomRange = useMemo<[number, number] | null>(() => {
    const focusRegion = focusTarget?.region;
    if (!focusRegion || xSeconds.length === 0) return null;
    const minX = xSeconds[0] ?? 0;
    const maxX = xSeconds[xSeconds.length - 1] ?? minX + 1;
    const start = focusRegion.startTimeMs / 1000;
    const end = focusRegion.endTimeMs / 1000;
    const span = Math.max(0.5, end - start);
    const pad = Math.max(1.0, span * 1.2);
    return [Math.max(minX, start - pad), Math.min(maxX, end + pad)];
  }, [focusTarget, xSeconds]);

  // Mount Signal + Diagnostic synchronized uPlot instances.
  useEffect(() => {
    const signalEl = signalContainerRef.current;
    const diagEl = diagContainerRef.current;
    if (!signalEl || !diagEl || xSeconds.length === 0) return;

    const initialWidth = Math.max(300, signalEl.clientWidth);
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
        x: { time: !isElapsedSeconds },
        y: { auto: true },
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
            if (idx === null || idx === undefined || idx < 0 || idx >= xSeconds.length) {
              el.textContent = 'Hover for values · Drag to zoom';
              return;
            }
            const tSec = xSeconds[idx];
            const timeLabel =
              tSec !== undefined ? formatTimestampLabel(tSec * 1000, report.timestampFormat) : '—';
            const parts: string[] = [];
            for (let s = 1; s < signalSeries.length; s += 1) {
              const name = signalSeries[s]?.label ?? `ch${s}`;
              const val = signalData[s]?.[idx];
              parts.push(
                `${name}: ${val !== null && val !== undefined && Number.isFinite(val) ? val.toFixed(3) : 'missing'}`,
              );
            }
            const diagVal = diagMode === 'sd' ? rollingStd[idx] : instantHz[idx];
            const diagLabel = diagMode === 'sd' ? 'SD' : 'Rate';
            if (diagVal !== null && diagVal !== undefined && Number.isFinite(diagVal)) {
              parts.push(`${diagLabel}: ${diagVal.toFixed(diagMode === 'sd' ? 3 : 1)}${diagMode === 'hz' ? ' Hz' : ''}`);
            }
            el.textContent = `${parts.join(' · ')}  @  ${timeLabel}`;
          },
        ],
        draw: [
          (u) => {
            drawHighlights(
              u,
              activeChannelFilter,
              seriesIndexByChannel,
              report.highlights,
              xSeconds,
              signalData,
              true,
            );
            if (report.config.rangeMin !== null) {
              drawHorizontalLine(u, report.config.rangeMin, 'rgba(234, 88, 12, 0.7)');
            }
            if (report.config.rangeMax !== null) {
              drawHorizontalLine(u, report.config.rangeMax, 'rgba(234, 88, 12, 0.7)');
            }
          },
        ],
      },
    };

    const diagY = diagMode === 'sd' ? rollingStd : instantHz;
    const diagColor = diagMode === 'sd' ? '#6d28d9' : '#0369a1';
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
        x: { time: !isElapsedSeconds },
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
          fill:
            diagMode === 'sd'
              ? 'rgba(109, 40, 217, 0.08)'
              : 'rgba(3, 105, 161, 0.08)',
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
              xSeconds,
              signalData,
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
    const diagPlot = new uPlot(diagOpts, [xSeconds, diagY] as uPlot.AlignedData, diagEl);
    signalPlotRef.current = signalPlot;
    diagPlotRef.current = diagPlot;

    const observer = new ResizeObserver((entries) => {
      const entry = entries[0];
      if (!entry) return;
      const nextWidth = Math.max(300, Math.floor(entry.contentRect.width));
      signalPlotRef.current?.setSize({ width: nextWidth, height: signalHeight });
      diagPlotRef.current?.setSize({ width: nextWidth, height: diagHeight });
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
    report.highlights,
    report.config.rangeMin,
    report.config.rangeMax,
    report.sampling.expectedHz,
    report.timestampFormat,
    diagMode,
    rollingStd,
    instantHz,
    isElapsedSeconds,
    syncKey,
    xSeconds,
  ]);

  useEffect(() => {
    const sPlot = signalPlotRef.current;
    const dPlot = diagPlotRef.current;
    if (!sPlot || !dPlot || xSeconds.length === 0) return;

    const range = zoomRange ?? [xSeconds[0] ?? 0, xSeconds[xSeconds.length - 1] ?? 1];
    sPlot.setScale('x', { min: range[0], max: range[1] });
    dPlot.setScale('x', { min: range[0], max: range[1] });
  }, [zoomRange, resetTick, xSeconds]);

  useEffect(() => {
    if (focusTarget && sectionRef.current) {
      sectionRef.current.scrollIntoView({ behavior: 'smooth', block: 'nearest' });
    }
  }, [focusTarget]);

  const handleExportPng = () => {
    const sCanvas = signalPlotRef.current?.ctx.canvas;
    const dCanvas = diagPlotRef.current?.ctx.canvas;
    if (!sCanvas || !dCanvas) return;

    const pad = 32;
    const headerH = 56;
    const gapH = 26;
    const outW = Math.max(sCanvas.width, dCanvas.width) + pad * 2;
    const outH = headerH + sCanvas.height + gapH + dCanvas.height + pad;

    const out = document.createElement('canvas');
    out.width = outW;
    out.height = outH;
    const ctx = out.getContext('2d');
    if (!ctx) return;

    ctx.fillStyle = '#ffffff';
    ctx.fillRect(0, 0, outW, outH);

    ctx.fillStyle = '#0f172a';
    ctx.font = 'bold 24px ui-sans-serif, system-ui, sans-serif';
    ctx.fillText(`SignalCheck QC — ${report.fileName}`, pad, 34);

    ctx.fillStyle = '#64748b';
    ctx.font = '16px ui-sans-serif, system-ui, sans-serif';
    const modeLabel =
      effectiveMode === 'magnitude'
        ? 'Vector Magnitude √(Σx²)'
        : effectiveMode === 'all'
          ? report.channels.join(', ')
          : effectiveMode;
    const smoothLabel = windowSeconds > 0 ? ` · ${windowSeconds}s rolling mean` : '';
    ctx.fillText(
      `View: ${modeLabel}${smoothLabel} · Diagnostic: ${diagMode === 'sd' ? 'Rolling SD' : 'Instant rate (Hz)'}`,
      pad,
      54,
    );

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

    const link = document.createElement('a');
    const safeName = report.fileName.replace(/\.csv$/i, '').replace(/[^a-zA-Z0-9_-]+/g, '-');
    link.download = `${safeName || 'signalcheck'}-qc-figure.png`;
    link.href = out.toDataURL('image/png');
    link.click();
  };

  if (xSeconds.length === 0) return null;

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
                      : CHANNEL_COLORS[idx % CHANNEL_COLORS.length] ?? '#0f172a',
                  }}
                  aria-hidden="true"
                />
                {name}
              </button>
            );
          })}
        </div>

        <div className="flex flex-wrap items-center gap-2">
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

      <div className="flex items-center justify-between gap-2 px-1">
        <span
          ref={readoutRef}
          className="truncate font-mono text-[11px] text-slate-600"
        >
          Hover for values · Drag to zoom
        </span>
        {windowSeconds > 0 && effectiveMode !== 'all' && (
          <span className="inline-flex shrink-0 items-center gap-1.5 text-[11px] text-teal-800">
            <span className="h-0.5 w-3.5 bg-teal-700" aria-hidden="true" />
            {windowSeconds}s rolling mean
          </span>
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
                  ? 'bg-violet-100 text-violet-900'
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
              ? 'Flat near 0 = idle / non-wear candidate'
              : 'Dips = OS throttling / packet loss'}
          </span>
        </div>
        <div ref={diagContainerRef} className="w-full" />
      </div>
    </section>
  );
}
