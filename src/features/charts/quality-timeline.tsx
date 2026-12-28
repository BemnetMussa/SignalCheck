import { formatTimestampLabel } from '../../core/timestamp';
import type { InspectionReport, RegionHighlight } from '../../core/types';

interface QualityTimelineProps {
  report: InspectionReport;
  onFocusRegion: (region: RegionHighlight) => void;
}

const KIND_STYLES: Record<RegionHighlight['kind'], { bg: string; label: string }> = {
  gap: { bg: '#f59e0b', label: 'Gap' },
  flatline: { bg: '#7c3aed', label: 'Flatline' },
  missing: { bg: '#e11d48', label: 'Missing' },
  'out-of-range': { bg: '#ea580c', label: 'Out of range' },
  spike: { bg: '#be123c', label: 'Spike' },
  duplicate: { bg: '#0284c7', label: 'Duplicate ts' },
  unordered: { bg: '#d97706', label: 'Unordered ts' },
};

/**
 * GGIR-style horizontal QC timeline ("broken_barh") giving an instant
 * overview of valid vs. flagged periods across the full recording duration.
 */
export function QualityTimeline({ report, onFocusRegion }: QualityTimelineProps) {
  const startMs = report.series.timestampsMs[0];
  const endMs = report.series.timestampsMs[report.series.timestampsMs.length - 1];
  if (startMs === undefined || endMs === undefined || endMs <= startMs) {
    return null;
  }

  const totalMs = endMs - startMs;
  const presentKinds = Array.from(new Set(report.highlights.map((h) => h.kind)));

  return (
    <div className="rounded-xl border border-slate-200 bg-white px-4 py-3 shadow-sm">
      <div className="mb-2 flex flex-wrap items-center justify-between gap-2">
        <div className="flex items-center gap-2">
          <h3 className="text-xs font-semibold text-slate-900">Quality timeline</h3>
          <span className="text-[11px] text-slate-500">
            {report.highlights.length === 0
              ? 'No flagged intervals'
              : `${report.highlights.length} flagged marker${report.highlights.length === 1 ? '' : 's'} — click any mark to zoom`}
          </span>
        </div>

        <div className="flex flex-wrap items-center gap-2.5 text-[11px] text-slate-600">
          <span className="inline-flex items-center gap-1">
            <span className="h-2.5 w-3 rounded-[2px] bg-emerald-500/80" aria-hidden="true" />
            Valid
          </span>
          {presentKinds.map((kind) => (
            <span key={kind} className="inline-flex items-center gap-1">
              <span
                className="h-2.5 w-3 rounded-[2px]"
                style={{ backgroundColor: KIND_STYLES[kind].bg }}
                aria-hidden="true"
              />
              {KIND_STYLES[kind].label}
            </span>
          ))}
        </div>
      </div>

      <div
        className="relative h-7 w-full overflow-hidden rounded-md bg-emerald-500/80 ring-1 ring-inset ring-black/5"
        role="img"
        aria-label="Horizontal data quality timeline across the recording"
      >
        {report.highlights.map((h, idx) => {
          const leftPct = Math.max(0, Math.min(100, ((h.startTimeMs - startMs) / totalMs) * 100));
          const rawWidthPct = ((Math.max(h.endTimeMs, h.startTimeMs) - h.startTimeMs) / totalMs) * 100;
          const widthPct = Math.max(0.45, Math.min(100 - leftPct, rawWidthPct));

          return (
            <button
              key={`${h.kind}-${h.startRow}-${idx}`}
              type="button"
              title={`${h.label} (${formatTimestampLabel(h.startTimeMs, report.timestampFormat)})`}
              onClick={() => onFocusRegion(h)}
              style={{
                left: `${leftPct}%`,
                width: `${widthPct}%`,
                backgroundColor: KIND_STYLES[h.kind].bg,
              }}
              className="absolute top-0 h-full cursor-pointer opacity-90 transition hover:z-10 hover:opacity-100 hover:ring-2 hover:ring-slate-900"
              aria-label={h.label}
            />
          );
        })}
      </div>

      <div className="mt-1 flex justify-between font-mono text-[10px] text-slate-400">
        <span>{formatTimestampLabel(startMs, report.timestampFormat)}</span>
        <span>{formatTimestampLabel(endMs, report.timestampFormat)}</span>
      </div>
    </div>
  );
}
