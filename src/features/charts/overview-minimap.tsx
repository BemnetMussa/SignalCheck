import { useEffect, useMemo, useRef, useState, type PointerEvent } from 'react';
import { buildDisplayEnvelope } from '../../core/display-envelope';
import { projectFindingsToPixels } from '../../core/finding-projection';
import { formatTimestampLabel } from '../../core/timestamp';
import {
  clampViewportRange,
  translateViewportRange,
  type ViewportRangeMs,
} from '../../core/viewport';
import type { InspectionReport } from '../../core/types';

interface OverviewMinimapProps {
  report: InspectionReport;
  viewRangeMs: ViewportRangeMs | null;
  onViewportChange: (next: ViewportRangeMs | null) => void;
}

const MINIMAP_HEIGHT = 52;

/**
 * Compact full-recording overview minimap reusing buildDisplayEnvelope and
 * projectFindingsToPixels. Supports dragging the viewport window and clicking
 * anywhere to jump — strictly synced via a single viewportRange source of truth.
 */
export function OverviewMinimap({
  report,
  viewRangeMs,
  onViewportChange,
}: OverviewMinimapProps) {
  const containerRef = useRef<HTMLDivElement>(null);
  const dragStateRef = useRef<{
    pointerId: number;
    startClientX: number;
    initialRange: ViewportRangeMs;
  } | null>(null);
  const [widthPx, setWidthPx] = useState(900);

  useEffect(() => {
    const el = containerRef.current;
    if (!el) return;
    setWidthPx(Math.max(240, Math.floor(el.clientWidth)));

    const observer = new ResizeObserver((entries) => {
      const entry = entries[0];
      if (!entry) return;
      setWidthPx(Math.max(240, Math.floor(entry.contentRect.width)));
    });
    observer.observe(el);
    return () => observer.disconnect();
  }, []);

  const fullMinMs = report.series.timestampsMs[0];
  const fullMaxMs = report.series.timestampsMs[report.series.timestampsMs.length - 1];
  const hasSpan = fullMinMs !== undefined && fullMaxMs !== undefined && fullMaxMs > fullMinMs;

  const envelope = useMemo(() => {
    if (!hasSpan) return null;
    const values: (number | null)[] =
      report.channels.length >= 2
        ? report.series.timestampsMs.map((_, i) => {
            let sumSq = 0;
            let hasValid = false;
            for (const name of report.channels) {
              const v = report.series.channels[name]?.[i];
              if (v !== undefined && Number.isFinite(v)) {
                sumSq += v * v;
                hasValid = true;
              }
            }
            return hasValid ? Math.sqrt(sumSq) : null;
          })
        : (report.series.channels[report.channels[0] ?? ''] ?? []).map((v) =>
            Number.isFinite(v) ? v : null,
          );

    const period = report.sampling.expectedPeriodMs;
    const gapThresholdMs =
      period !== null && period > 0 ? period * report.config.gapFactor : null;

    return buildDisplayEnvelope({
      timestampsMs: report.series.timestampsMs,
      values,
      viewMinMs: fullMinMs,
      viewMaxMs: fullMaxMs,
      plotWidthPx: Math.min(800, widthPx),
      gapThresholdMs,
    });
  }, [hasSpan, fullMinMs, fullMaxMs, widthPx, report]);

  const projection = useMemo(() => {
    if (!hasSpan) return { observed: [], heuristic: [], totalItems: 0 };
    return projectFindingsToPixels({
      findings: report.findings,
      viewMinMs: fullMinMs,
      viewMaxMs: fullMaxMs,
      plotWidthPx: widthPx,
      minMarkerWidthPx: 2,
    });
  }, [hasSpan, fullMinMs, fullMaxMs, widthPx, report.findings]);

  const svgPaths = useMemo(() => {
    if (!envelope || !hasSpan || envelope.xSeconds.length === 0) {
      return { outerPath: '', innerPath: '' };
    }

    let yMin = Infinity;
    let yMax = -Infinity;
    for (let i = 0; i < envelope.xSeconds.length; i += 1) {
      const lo = envelope.min[i];
      const hi = envelope.max[i];
      if (lo !== null && lo !== undefined && lo < yMin) yMin = lo;
      if (hi !== null && hi !== undefined && hi > yMax) yMax = hi;
    }
    if (!Number.isFinite(yMin) || !Number.isFinite(yMax)) {
      return { outerPath: '', innerPath: '' };
    }
    const ySpan = Math.max(1e-6, yMax - yMin);
    const xSpanMs = fullMaxMs - fullMinMs;
    const padY = 6;
    const usableH = MINIMAP_HEIGHT - padY * 2;
    const toX = (sec: number) => ((sec * 1000 - fullMinMs) / xSpanMs) * widthPx;
    const toY = (v: number) => padY + usableH - ((v - yMin) / ySpan) * usableH;

    const buildBandPath = (lower: (number | null)[], upper: (number | null)[]) => {
      const parts: string[] = [];
      let segStart = -1;
      const flush = (segEnd: number) => {
        if (segStart === -1 || segEnd < segStart) return;
        const cmds: string[] = [];
        for (let i = segStart; i <= segEnd; i += 1) {
          const x = toX(envelope.xSeconds[i]!);
          const y = toY(upper[i]!);
          cmds.push(`${i === segStart ? 'M' : 'L'}${x.toFixed(1)},${y.toFixed(1)}`);
        }
        for (let i = segEnd; i >= segStart; i -= 1) {
          const x = toX(envelope.xSeconds[i]!);
          const y = toY(lower[i]!);
          cmds.push(`L${x.toFixed(1)},${y.toFixed(1)}`);
        }
        cmds.push('Z');
        parts.push(cmds.join(' '));
        segStart = -1;
      };
      for (let i = 0; i < envelope.xSeconds.length; i += 1) {
        const lo = lower[i];
        const hi = upper[i];
        if (lo !== null && lo !== undefined && hi !== null && hi !== undefined) {
          if (segStart === -1) segStart = i;
        } else {
          flush(i - 1);
        }
      }
      flush(envelope.xSeconds.length - 1);
      return parts.join(' ');
    };

    return {
      outerPath: buildBandPath(envelope.min, envelope.max),
      innerPath: buildBandPath(envelope.p10, envelope.p90),
    };
  }, [envelope, hasSpan, fullMinMs, fullMaxMs, widthPx]);

  if (!hasSpan) return null;

  const fullSpanMs = fullMaxMs - fullMinMs;
  const activeRange: ViewportRangeMs = viewRangeMs
    ? clampViewportRange(viewRangeMs, fullMinMs, fullMaxMs)
    : [fullMinMs, fullMaxMs];
  const winLeftPx = ((activeRange[0] - fullMinMs) / fullSpanMs) * widthPx;
  const winWidthPx = Math.max(8, ((activeRange[1] - activeRange[0]) / fullSpanMs) * widthPx);
  const isZoomed = viewRangeMs !== null && activeRange[1] - activeRange[0] < fullSpanMs * 0.995;

  const handlePointerDown = (event: PointerEvent<HTMLDivElement>) => {
    const el = containerRef.current;
    if (!el) return;
    const rect = el.getBoundingClientRect();
    const clickX = event.clientX - rect.left;
    const clickMs = fullMinMs + (clickX / rect.width) * fullSpanMs;

    if (clickX >= winLeftPx && clickX <= winLeftPx + winWidthPx && isZoomed) {
      el.setPointerCapture(event.pointerId);
      dragStateRef.current = {
        pointerId: event.pointerId,
        startClientX: event.clientX,
        initialRange: activeRange,
      };
      return;
    }

    // Click outside active window: jump window centered on click while preserving current span.
    const currentSpan = isZoomed ? activeRange[1] - activeRange[0] : fullSpanMs * 0.25;
    const next = clampViewportRange(
      [clickMs - currentSpan / 2, clickMs + currentSpan / 2],
      fullMinMs,
      fullMaxMs,
    );
    onViewportChange(next);
  };

  const handlePointerMove = (event: PointerEvent<HTMLDivElement>) => {
    const drag = dragStateRef.current;
    if (!drag || drag.pointerId !== event.pointerId) return;
    const deltaPx = event.clientX - drag.startClientX;
    const deltaMs = (deltaPx / widthPx) * fullSpanMs;
    onViewportChange(
      translateViewportRange(drag.initialRange, deltaMs, fullMinMs, fullMaxMs),
    );
  };

  const handlePointerUp = (event: PointerEvent<HTMLDivElement>) => {
    if (dragStateRef.current?.pointerId === event.pointerId) {
      dragStateRef.current = null;
    }
  };

  return (
    <div className="rounded-xl border border-slate-200 bg-white px-4 py-2.5 shadow-sm">
      <div className="mb-1.5 flex items-center justify-between gap-2 text-[11px]">
        <div className="flex items-center gap-2">
          <span className="font-semibold text-slate-800">Overview minimap</span>
          <span className="text-slate-500">
            {isZoomed
              ? `Viewing ${formatTimestampLabel(activeRange[0], report.timestampFormat)} → ${formatTimestampLabel(activeRange[1], report.timestampFormat)}`
              : 'Full recording (drag plot or click here to navigate)'}
          </span>
        </div>
        {isZoomed && (
          <button
            type="button"
            onClick={() => onViewportChange(null)}
            className="font-medium text-sky-700 hover:underline"
          >
            Show full
          </button>
        )}
      </div>

      <div
        ref={containerRef}
        onPointerDown={handlePointerDown}
        onPointerMove={handlePointerMove}
        onPointerUp={handlePointerUp}
        onPointerCancel={handlePointerUp}
        style={{ height: MINIMAP_HEIGHT }}
        className={`relative w-full select-none overflow-hidden rounded-md border border-slate-200 bg-slate-50 ${
          isZoomed ? 'cursor-grab active:cursor-grabbing' : 'cursor-pointer'
        }`}
        role="region"
        aria-label="Global recording overview minimap"
      >
        <svg width={widthPx} height={MINIMAP_HEIGHT} className="block">
          {svgPaths.outerPath && (
            <path d={svgPaths.outerPath} fill="rgba(0, 114, 178, 0.2)" />
          )}
          {svgPaths.innerPath && (
            <path d={svgPaths.innerPath} fill="rgba(0, 114, 178, 0.42)" />
          )}
          {projection.heuristic.map((b, i) => (
            <rect
              key={`h-${i}`}
              x={b.leftPx}
              y={0}
              width={b.widthPx}
              height={4}
              fill="#E69F00"
            />
          ))}
          {projection.observed.map((b, i) => (
            <rect
              key={`o-${i}`}
              x={b.leftPx}
              y={MINIMAP_HEIGHT - 4}
              width={b.widthPx}
              height={4}
              fill="#D55E00"
            />
          ))}
        </svg>

        {isZoomed && (
          <>
            <div
              className="pointer-events-none absolute top-0 h-full bg-slate-900/15"
              style={{ left: 0, width: winLeftPx }}
            />
            <div
              className="pointer-events-none absolute top-0 h-full bg-slate-900/15"
              style={{ left: winLeftPx + winWidthPx, right: 0 }}
            />
            <div
              className="pointer-events-none absolute top-0 h-full border-x-2 border-slate-900/75 bg-white/10"
              style={{ left: winLeftPx, width: winWidthPx }}
            />
          </>
        )}
      </div>
    </div>
  );
}
