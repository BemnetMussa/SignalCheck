import { useEffect, useMemo, useRef, useState } from 'react';
import { X, ZoomIn } from 'lucide-react';
import {
  projectFindingsToPixels,
  type ProjectedBucket,
} from '../../core/finding-projection';
import { formatTimestampLabel } from '../../core/timestamp';
import { formatDuration } from '../../shared/format';
import type { FindingSeverity, InspectionReport, RegionHighlight } from '../../core/types';

interface QualityTimelineProps {
  report: InspectionReport;
  onFocusRegion: (region: RegionHighlight) => void;
}

const OBSERVED_BG: Record<FindingSeverity, string> = {
  critical: '#b53f00',
  moderate: '#D55E00', // Okabe-Ito vermillion
  warning: '#CC79A7', // Okabe-Ito reddish purple (e.g., constant pattern)
  info: '#0072B2', // Okabe-Ito blue
};

const HATCHED_HEURISTIC_STYLE = {
  backgroundImage:
    'repeating-linear-gradient(45deg, #E69F00, #E69F00 4px, #f6c453 4px, #f6c453 7px)',
  border: '1px dashed #92400e',
};

/**
 * Two-lane QC timeline using pixel-bucketed max-severity projection:
 * - Lane A (Observed): solid Okabe-Ito fills (missing, gap, duplicate, unordered, constant, out-of-range)
 * - Lane B (Heuristic): hatched dashed Okabe-Ito orange (suspected spikes, heuristic flags)
 *
 * Clicking any projected marker reveals ALL underlying findings with exact timestamps/durations.
 */
export function QualityTimeline({ report, onFocusRegion }: QualityTimelineProps) {
  const trackRef = useRef<HTMLDivElement>(null);
  const [trackWidthPx, setTrackWidthPx] = useState(900);
  const [selectedBucket, setSelectedBucket] = useState<ProjectedBucket | null>(null);

  useEffect(() => {
    const el = trackRef.current;
    if (!el) return;
    setTrackWidthPx(Math.max(200, Math.floor(el.clientWidth)));

    const observer = new ResizeObserver((entries) => {
      const entry = entries[0];
      if (!entry) return;
      setTrackWidthPx(Math.max(200, Math.floor(entry.contentRect.width)));
    });
    observer.observe(el);
    return () => observer.disconnect();
  }, []);

  // Reset open popover if a new file is inspected.
  useEffect(() => {
    setSelectedBucket(null);
  }, [report.fileName, report.channels]);

  const startMs = report.series.timestampsMs[0];
  const endMs = report.series.timestampsMs[report.series.timestampsMs.length - 1];

  const projection = useMemo(() => {
    if (startMs === undefined || endMs === undefined || endMs <= startMs) {
      return { observed: [], heuristic: [], totalItems: 0 };
    }
    return projectFindingsToPixels({
      findings: report.findings,
      viewMinMs: startMs,
      viewMaxMs: endMs,
      plotWidthPx: trackWidthPx,
      minMarkerWidthPx: 3,
    });
  }, [report.findings, startMs, endMs, trackWidthPx]);

  if (startMs === undefined || endMs === undefined || endMs <= startMs) {
    return null;
  }

  return (
    <div className="rounded-xl border border-slate-200 bg-white px-4 py-3 shadow-sm">
      <div className="mb-2 flex flex-wrap items-center justify-between gap-2">
        <div className="flex items-center gap-2">
          <h3 className="text-xs font-semibold text-slate-900">QC timeline</h3>
          <span className="text-[11px] text-slate-500">
            {projection.totalItems === 0
              ? 'No flagged regions'
              : `${projection.totalItems} projected region${projection.totalItems === 1 ? '' : 's'} — click any mark to inspect & zoom`}
          </span>
        </div>

        <div className="flex flex-wrap items-center gap-3 text-[11px] text-slate-600">
          <span className="inline-flex items-center gap-1.5">
            <span
              className="h-2.5 w-3.5 rounded-[2px]"
              style={{ backgroundColor: '#D55E00' }}
              aria-hidden="true"
            />
            Observed (solid)
          </span>
          <span className="inline-flex items-center gap-1.5">
            <span
              className="h-2.5 w-3.5 rounded-[2px]"
              style={HATCHED_HEURISTIC_STYLE}
              aria-hidden="true"
            />
            Heuristic (hatched)
          </span>
        </div>
      </div>

      <div className="space-y-1.5">
        <div className="flex items-center gap-2">
          <span className="w-16 shrink-0 text-[10px] font-medium text-slate-500">
            Observed
          </span>
          <div
            ref={trackRef}
            className="relative h-5 flex-1 overflow-hidden rounded bg-slate-100 ring-1 ring-inset ring-slate-200"
            role="img"
            aria-label="Observed defects timeline lane"
          >
            {projection.observed.map((bucket, idx) => (
              <button
                key={`obs-${idx}`}
                type="button"
                title={`Observed (${bucket.items.length} item${bucket.items.length === 1 ? '' : 's'}, max: ${bucket.maxSeverity})`}
                onClick={() => setSelectedBucket(bucket)}
                style={{
                  left: `${bucket.leftPx}px`,
                  width: `${bucket.widthPx}px`,
                  backgroundColor: OBSERVED_BG[bucket.maxSeverity],
                }}
                className="absolute top-0 h-full cursor-pointer transition hover:z-10 hover:ring-2 hover:ring-slate-900"
                aria-label={`Observed bucket with ${bucket.items.length} finding(s)`}
              />
            ))}
          </div>
        </div>

        <div className="flex items-center gap-2">
          <span className="w-16 shrink-0 text-[10px] font-medium text-slate-500">
            Heuristic
          </span>
          <div
            className="relative h-5 flex-1 overflow-hidden rounded bg-slate-100 ring-1 ring-inset ring-slate-200"
            role="img"
            aria-label="Heuristic warnings timeline lane"
          >
            {projection.heuristic.map((bucket, idx) => (
              <button
                key={`heu-${idx}`}
                type="button"
                title={`Heuristic (${bucket.items.length} item${bucket.items.length === 1 ? '' : 's'}, max: ${bucket.maxSeverity})`}
                onClick={() => setSelectedBucket(bucket)}
                style={{
                  left: `${bucket.leftPx}px`,
                  width: `${bucket.widthPx}px`,
                  ...HATCHED_HEURISTIC_STYLE,
                }}
                className="absolute top-0 h-full cursor-pointer transition hover:z-10 hover:ring-2 hover:ring-slate-900"
                aria-label={`Heuristic bucket with ${bucket.items.length} finding(s)`}
              />
            ))}
          </div>
        </div>
      </div>

      <div className="mt-1 flex justify-between pl-[72px] font-mono text-[10px] text-slate-400">
        <span>{formatTimestampLabel(startMs, report.timestampFormat)}</span>
        <span>{formatTimestampLabel(endMs, report.timestampFormat)}</span>
      </div>

      {selectedBucket && (
        <div className="mt-2.5 rounded-lg border border-slate-200 bg-slate-50 p-3">
          <div className="mb-2 flex items-center justify-between gap-2">
            <div className="text-xs font-semibold text-slate-900">
              {selectedBucket.lane === 'observed' ? 'Observed' : 'Heuristic'} marker —{' '}
              {selectedBucket.items.length} underlying finding
              {selectedBucket.items.length === 1 ? '' : 's'}
              {selectedBucket.isWidened && (
                <span className="ml-1.5 font-normal text-slate-500">
                  (marker widened to ≥3 px for visibility; exact durations below)
                </span>
              )}
            </div>
            <button
              type="button"
              onClick={() => setSelectedBucket(null)}
              className="rounded p-0.5 text-slate-400 hover:bg-slate-200 hover:text-slate-700"
              aria-label="Close marker details"
            >
              <X className="h-3.5 w-3.5" aria-hidden="true" />
            </button>
          </div>

          <ul className="space-y-1.5">
            {selectedBucket.items.map((item) => (
              <li
                key={item.id}
                className="flex flex-wrap items-center justify-between gap-2 rounded-md border border-slate-200 bg-white px-2.5 py-1.5 text-xs"
              >
                <div className="min-w-0 space-y-0.5">
                  <div className="flex flex-wrap items-center gap-1.5">
                    <span className="font-mono text-[10px] text-slate-400">
                      {item.ruleId}
                    </span>
                    <span className="font-medium text-slate-900">
                      {item.region.label}
                    </span>
                    <span className="rounded bg-slate-100 px-1.5 py-0.5 text-[10px] font-medium capitalize text-slate-700">
                      {item.severity}
                    </span>
                  </div>
                  <div className="font-mono text-[10px] text-slate-500">
                    {formatTimestampLabel(item.startTimeMs, report.timestampFormat)} · duration{' '}
                    {formatDuration(item.durationMs)} · {item.sampleCount} sample
                    {item.sampleCount === 1 ? '' : 's'}
                  </div>
                </div>
                <button
                  type="button"
                  onClick={() => onFocusRegion(item.region)}
                  className="inline-flex shrink-0 items-center gap-1 rounded border border-sky-200 bg-sky-50 px-2 py-1 text-[11px] font-medium text-sky-800 hover:bg-sky-100"
                >
                  <ZoomIn className="h-3 w-3" aria-hidden="true" />
                  Zoom
                </button>
              </li>
            ))}
          </ul>
        </div>
      )}
    </div>
  );
}
