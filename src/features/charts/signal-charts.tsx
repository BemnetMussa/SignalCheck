import { useEffect, useMemo, useRef, useState } from 'react';
import uPlot from 'uplot';
import { RotateCcw } from 'lucide-react';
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
      ctx.lineWidth = Math.max(1.5, 1.5 * devicePixelRatio);
      ctx.strokeStyle =
        h.kind === 'duplicate'
          ? 'rgba(2, 132, 199, 0.7)'
          : 'rgba(217, 119, 6, 0.75)';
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

export function SignalCharts({ report, focusTarget, onClearFocus }: SignalChartsProps) {
  const sectionRef = useRef<HTMLElement>(null);
  const containerRef = useRef<HTMLDivElement>(null);
  const plotRef = useRef<uPlot | null>(null);
  const readoutRef = useRef<HTMLSpanElement>(null);

  const canComputeMagnitude = report.channels.length >= 2;
  const [mode, setMode] = useState<PlotMode>('all');
  const [resetTick, setResetTick] = useState(0);

  // If the user clicks a channel-specific finding badge, switch focus to it only when in single-channel mode or keep 'all'.
  const effectiveMode: PlotMode =
    mode === 'magnitude' && !canComputeMagnitude
      ? 'all'
      : mode !== 'all' && mode !== 'magnitude' && !report.channels.includes(mode)
        ? 'all'
        : mode;

  const isElapsedSeconds = report.timestampFormat === 'elapsed-s';
  const xSeconds = useMemo(
    () => report.series.timestampsMs.map((ms) => ms / 1000),
    [report.series.timestampsMs],
  );

  const { alignedData, seriesConfig, seriesIndexByChannel, activeChannelFilter } = useMemo(() => {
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
      yArrays.push(magValues);
      seriesOpts.push({
        label: 'Magnitude √(Σx²)',
        stroke: '#0f172a',
        width: 1.75,
        spanGaps: false,
        points: { show: false },
      });
      return {
        alignedData: [xSeconds, ...yArrays] as (number | null)[][],
        seriesConfig: seriesOpts,
        seriesIndexByChannel: indexMap,
        activeChannelFilter: '__magnitude__' as string | null,
      };
    }

    const activeChannels =
      effectiveMode === 'all' ? report.channels : [effectiveMode];

    activeChannels.forEach((name, idx) => {
      const origIdx = Math.max(0, report.channels.indexOf(name));
      const raw = report.series.channels[name] ?? [];
      yArrays.push(raw.map((v) => (Number.isFinite(v) ? v : null)));
      indexMap[name] = idx + 1;
      seriesOpts.push({
        label: name,
        stroke: CHANNEL_COLORS[origIdx % CHANNEL_COLORS.length] ?? '#0f172a',
        width: activeChannels.length === 1 ? 1.75 : 1.35,
        spanGaps: false,
        points: { show: false },
      });
    });

    return {
      alignedData: [xSeconds, ...yArrays] as (number | null)[][],
      seriesConfig: seriesOpts,
      seriesIndexByChannel: indexMap,
      activeChannelFilter: effectiveMode === 'all' ? null : effectiveMode,
    };
  }, [effectiveMode, report.channels, report.series.channels, xSeconds]);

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
    const container = containerRef.current;
    if (!container || xSeconds.length === 0) return;

    const plotHeight = 300;
    const initialWidth = Math.max(300, container.clientWidth);
    const opts: uPlot.Options = {
      width: initialWidth,
      height: plotHeight,
      padding: [12, 16, 4, 8],
      cursor: {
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
          size: 54,
        },
      ],
      series: seriesConfig,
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
            for (let s = 1; s < seriesConfig.length; s += 1) {
              const name = seriesConfig[s]?.label ?? `ch${s}`;
              const val = alignedData[s]?.[idx];
              parts.push(
                `${name}: ${val !== null && val !== undefined && Number.isFinite(val) ? val.toFixed(3) : 'missing'}`,
              );
            }
            el.textContent = `${parts.join('  ·  ')}  @  ${timeLabel}`;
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
              alignedData,
            );
          },
        ],
      },
    };

    const plot = new uPlot(opts, alignedData as uPlot.AlignedData, container);
    plotRef.current = plot;

    const observer = new ResizeObserver((entries) => {
      const entry = entries[0];
      if (!entry || !plotRef.current) return;
      const nextWidth = Math.max(300, Math.floor(entry.contentRect.width));
      plotRef.current.setSize({ width: nextWidth, height: plotHeight });
    });
    observer.observe(container);

    return () => {
      observer.disconnect();
      plot.destroy();
      plotRef.current = null;
    };
  }, [
    alignedData,
    seriesConfig,
    seriesIndexByChannel,
    activeChannelFilter,
    report.highlights,
    report.timestampFormat,
    isElapsedSeconds,
    xSeconds,
  ]);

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

  useEffect(() => {
    if (focusTarget && sectionRef.current) {
      sectionRef.current.scrollIntoView({ behavior: 'smooth', block: 'nearest' });
    }
  }, [focusTarget]);

  if (xSeconds.length === 0) return null;

  return (
    <section
      ref={sectionRef}
      className="scroll-mt-20 space-y-2.5 rounded-xl border border-slate-200 bg-white p-4 shadow-sm"
    >
      <div className="flex flex-wrap items-center justify-between gap-2">
        <div className="flex flex-wrap items-center gap-1.5">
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
              Magnitude √(Σx²)
            </button>
          )}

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

        <button
          type="button"
          onClick={() => {
            onClearFocus?.();
            setResetTick((t) => t + 1);
          }}
          className="inline-flex items-center gap-1.5 rounded-lg border border-slate-300 bg-white px-2.5 py-1 text-xs font-medium text-slate-700 transition hover:bg-slate-50"
        >
          <RotateCcw className="h-3.5 w-3.5" aria-hidden="true" />
          Reset zoom
        </button>
      </div>

      <div className="flex items-center justify-between gap-2 px-1">
        <span
          ref={readoutRef}
          className="truncate font-mono text-[11px] text-slate-600"
        >
          Hover for values · Drag to zoom
        </span>
        {report.highlights.length > 0 && (
          <span className="shrink-0 text-[11px] text-slate-400">
            Overlays match quality timeline above
          </span>
        )}
      </div>

      <div ref={containerRef} className="w-full" />
    </section>
  );
}
