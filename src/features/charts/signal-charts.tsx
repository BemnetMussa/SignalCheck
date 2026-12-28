import { useEffect, useMemo, useRef, useState } from 'react';
import uPlot from 'uplot';
import { RotateCcw } from 'lucide-react';
import { formatTimestampLabel } from '../../core/timestamp';
import type { InspectionReport, RegionHighlight, TimestampFormat } from '../../core/types';

export interface FocusTarget {
  region: RegionHighlight;
  nonce: number;
}

interface SignalChartsProps {
  report: InspectionReport;
  focusTarget: FocusTarget | null;
  onClearFocus?: () => void;
}

const CHANNEL_COLORS = [
  '#0f172a', // slate-900
  '#0369a1', // sky-700
  '#047857', // emerald-700
  '#b45309', // amber-700
  '#6d28d9', // violet-700
  '#be123c', // rose-700
];

function drawHighlights(
  u: uPlot,
  channelName: string,
  highlights: RegionHighlight[],
  xSeconds: number[],
  yValues: (number | null)[],
) {
  const ctx = u.ctx;
  const { left, top, width, height } = u.bbox;

  ctx.save();
  ctx.beginPath();
  ctx.rect(left, top, width, height);
  ctx.clip();

  for (const h of highlights) {
    if (h.channel && h.channel !== channelName) continue;
    const xStartVal = h.startTimeMs / 1000;
    const xEndVal = h.endTimeMs / 1000;

    if (h.kind === 'spike' || h.kind === 'out-of-range') {
      const cx = u.valToPos(xStartVal, 'x', true);
      const idx = binarySearchClosest(xSeconds, xStartVal);
      const yVal = idx >= 0 ? yValues[idx] : null;
      if (yVal === null || yVal === undefined || !Number.isFinite(yVal)) continue;
      const cy = u.valToPos(yVal, 'y', true);

      ctx.beginPath();
      ctx.arc(cx, cy, Math.max(4, 4.5 * devicePixelRatio), 0, Math.PI * 2);
      ctx.fillStyle =
        h.kind === 'out-of-range'
          ? 'rgba(234, 88, 12, 0.9)' // orange-600
          : 'rgba(225, 29, 72, 0.85)'; // rose-600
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
      ctx.lineWidth = Math.max(1.5, 1.5 * devicePixelRatio);
      ctx.strokeStyle =
        h.kind === 'duplicate'
          ? 'rgba(2, 132, 199, 0.7)' // sky-600
          : 'rgba(217, 119, 6, 0.75)'; // amber-600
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
      ctx.fillStyle = 'rgba(245, 158, 11, 0.24)';
    } else if (h.kind === 'flatline') {
      ctx.fillStyle = 'rgba(139, 92, 246, 0.22)';
    } else {
      ctx.fillStyle = 'rgba(244, 63, 94, 0.26)';
    }
    ctx.fillRect(drawX, top, drawWidth, height);
  }

  ctx.restore();
}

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

interface ChannelPlotProps {
  channelName: string;
  color: string;
  xSeconds: number[];
  yValues: (number | null)[];
  highlights: RegionHighlight[];
  timestampFormat: TimestampFormat;
  syncKey: string;
  zoomRange: [number, number] | null;
  resetTick: number;
}

function ChannelPlot({
  channelName,
  color,
  xSeconds,
  yValues,
  highlights,
  timestampFormat,
  syncKey,
  zoomRange,
  resetTick,
}: ChannelPlotProps) {
  const containerRef = useRef<HTMLDivElement>(null);
  const plotRef = useRef<uPlot | null>(null);
  const readoutRef = useRef<HTMLSpanElement>(null);
  const isElapsedSeconds = timestampFormat === 'elapsed-s';

  useEffect(() => {
    const container = containerRef.current;
    if (!container || xSeconds.length === 0) return;

    const initialWidth = Math.max(300, container.clientWidth);
    const opts: uPlot.Options = {
      width: initialWidth,
      height: 170,
      padding: [10, 14, 0, 6],
      cursor: {
        sync: {
          key: syncKey,
          setSeries: true,
        },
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
          font: '11px ui-sans-serif, system-ui, sans-serif',
          size: 52,
        },
      ],
      series: [
        { label: 'Time' },
        {
          label: channelName,
          stroke: color,
          width: 1.5,
          spanGaps: false,
          points: { show: false },
        },
      ],
      hooks: {
        setCursor: [
          (u) => {
            const el = readoutRef.current;
            if (!el) return;
            const idx = u.cursor.idx;
            if (idx === null || idx === undefined || idx < 0 || idx >= xSeconds.length) {
              el.textContent = 'Hover to inspect values · Drag to zoom';
              return;
            }
            const tSec = xSeconds[idx];
            const val = yValues[idx];
            const timeLabel =
              tSec !== undefined ? formatTimestampLabel(tSec * 1000, timestampFormat) : '—';
            const valueLabel =
              val !== null && val !== undefined && Number.isFinite(val)
                ? val.toFixed(4)
                : 'missing';
            el.textContent = `${valueLabel} @ ${timeLabel}`;
          },
        ],
        draw: [
          (u) => {
            drawHighlights(u, channelName, highlights, xSeconds, yValues);
          },
        ],
      },
    };

    const data: uPlot.AlignedData = [xSeconds, yValues];
    const plot = new uPlot(opts, data, container);
    plotRef.current = plot;

    const observer = new ResizeObserver((entries) => {
      const entry = entries[0];
      if (!entry || !plotRef.current) return;
      const nextWidth = Math.max(300, Math.floor(entry.contentRect.width));
      plotRef.current.setSize({ width: nextWidth, height: 170 });
    });
    observer.observe(container);

    return () => {
      observer.disconnect();
      plot.destroy();
      plotRef.current = null;
    };
  }, [channelName, color, xSeconds, yValues, highlights, isElapsedSeconds, timestampFormat, syncKey]);

  useEffect(() => {
    const plot = plotRef.current;
    if (!plot || xSeconds.length === 0) return;

    if (zoomRange) {
      plot.setScale('x', { min: zoomRange[0], max: zoomRange[1] });
    } else {
      const min = xSeconds[0] ?? 0;
      const max = xSeconds[xSeconds.length - 1] ?? 1;
      plot.setScale('x', { min, max });
    }
  }, [zoomRange, resetTick, xSeconds]);

  return (
    <div className="rounded-lg border border-slate-200 bg-white p-3">
      <div className="mb-1 flex items-center justify-between gap-2 px-1">
        <div className="flex items-center gap-2">
          <span
            className="inline-block h-2.5 w-2.5 rounded-full"
            style={{ backgroundColor: color }}
            aria-hidden="true"
          />
          <span className="text-xs font-semibold text-slate-800">{channelName}</span>
        </div>
        <span
          ref={readoutRef}
          className="truncate font-mono text-[11px] text-slate-500"
        >
          Hover to inspect values · Drag to zoom
        </span>
      </div>
      <div ref={containerRef} className="w-full" />
    </div>
  );
}

export function SignalCharts({ report, focusTarget, onClearFocus }: SignalChartsProps) {
  const sectionRef = useRef<HTMLElement>(null);
  const [resetTick, setResetTick] = useState(0);
  const syncKey = useMemo(
    () => `signalcheck-${report.fileName}-${report.channels.join('-')}`,
    [report.fileName, report.channels],
  );

  const xSeconds = useMemo(
    () => report.series.timestampsMs.map((ms) => ms / 1000),
    [report.series.timestampsMs],
  );

  const channelData = useMemo(() => {
    const map: Record<string, (number | null)[]> = {};
    for (const name of report.channels) {
      const raw = report.series.channels[name] ?? [];
      map[name] = raw.map((v) => (Number.isFinite(v) ? v : null));
    }
    return map;
  }, [report.channels, report.series.channels]);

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

  useEffect(() => {
    if (focusTarget && sectionRef.current) {
      sectionRef.current.scrollIntoView({ behavior: 'smooth', block: 'start' });
    }
  }, [focusTarget]);

  if (xSeconds.length === 0) return null;

  return (
    <section
      ref={sectionRef}
      className="scroll-mt-20 space-y-3 rounded-xl border border-slate-200 bg-white p-4 shadow-sm sm:p-5"
    >
      <div className="flex flex-col gap-2 sm:flex-row sm:items-center sm:justify-between">
        <div>
          <h3 className="text-sm font-semibold text-slate-900">
            Interactive signal inspector
          </h3>
          <p className="text-xs text-slate-500">
            Channels share a synchronized time axis. Hover for exact values, drag to zoom
            in, or click a finding badge below to jump directly to a suspicious region.
          </p>
        </div>

        <button
          type="button"
          onClick={() => {
            onClearFocus?.();
            setResetTick((t) => t + 1);
          }}
          className="inline-flex items-center gap-1.5 self-start rounded-lg border border-slate-300 bg-white px-2.5 py-1.5 text-xs font-medium text-slate-700 transition hover:bg-slate-50 sm:self-auto"
        >
          <RotateCcw className="h-3.5 w-3.5" aria-hidden="true" />
          Reset zoom
        </button>
      </div>

      <div className="flex flex-wrap items-center gap-3 text-[11px] text-slate-600">
        <span className="inline-flex items-center gap-1.5">
          <span className="h-2.5 w-3.5 rounded-sm bg-amber-400/50" aria-hidden="true" />
          Gap
        </span>
        <span className="inline-flex items-center gap-1.5">
          <span className="h-2.5 w-3.5 rounded-sm bg-violet-500/40" aria-hidden="true" />
          Flatline
        </span>
        <span className="inline-flex items-center gap-1.5">
          <span className="h-2.5 w-3.5 rounded-sm bg-rose-500/40" aria-hidden="true" />
          Missing values
        </span>
        <span className="inline-flex items-center gap-1.5">
          <span className="h-2.5 w-2.5 rounded-full bg-rose-600" aria-hidden="true" />
          Spike candidate
        </span>
        {report.highlights.some((h) => h.kind === 'out-of-range') && (
          <span className="inline-flex items-center gap-1.5">
            <span className="h-2.5 w-2.5 rounded-full bg-orange-600" aria-hidden="true" />
            Out of range
          </span>
        )}
        <span className="inline-flex items-center gap-1.5">
          <span className="h-3 w-0.5 bg-sky-600" aria-hidden="true" />
          Duplicate ts
        </span>
        <span className="inline-flex items-center gap-1.5">
          <span className="h-3 w-0.5 border-l-2 border-dashed border-amber-600" aria-hidden="true" />
          Unordered ts
        </span>
      </div>

      <div className="space-y-3">
        {report.channels.map((channelName, idx) => (
          <ChannelPlot
            key={channelName}
            channelName={channelName}
            color={CHANNEL_COLORS[idx % CHANNEL_COLORS.length] ?? '#0f172a'}
            xSeconds={xSeconds}
            yValues={channelData[channelName] ?? []}
            highlights={report.highlights}
            timestampFormat={report.timestampFormat}
            syncKey={syncKey}
            zoomRange={zoomRange}
            resetTick={resetTick}
          />
        ))}
      </div>
    </section>
  );
}
