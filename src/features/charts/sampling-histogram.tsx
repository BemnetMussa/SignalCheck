import { useMemo } from 'react';
import { buildSamplingHistogram } from '../../core/sampling-histogram';
import type { InspectionReport } from '../../core/types';

interface SamplingHistogramProps {
  report: InspectionReport;
}

export function SamplingHistogram({ report }: SamplingHistogramProps) {
  const hist = useMemo(
    () =>
      buildSamplingHistogram(
        report.series.timestampsMs,
        report.sampling.expectedPeriodMs,
        report.config.gapFactor,
      ),
    [report.series.timestampsMs, report.sampling.expectedPeriodMs, report.config.gapFactor],
  );

  if (!hist) {
    return (
      <div className="rounded-xl border border-slate-200 bg-white p-6 text-sm text-slate-500">
        Not enough valid timestamps to compute an interval distribution.
      </div>
    );
  }

  const expectedPeriod = report.sampling.expectedPeriodMs;
  const firstStart = hist.bins[0]?.startMs ?? 0;
  const lastEnd = hist.bins[hist.bins.length - 1]?.endMs ?? 1;
  const span = Math.max(1e-6, lastEnd - firstStart);
  const expectedPct =
    expectedPeriod !== null && expectedPeriod >= firstStart && expectedPeriod <= lastEnd
      ? ((expectedPeriod - firstStart) / span) * 100
      : null;

  return (
    <section className="space-y-4 rounded-xl border border-slate-200 bg-white p-5 shadow-sm">
      <div className="flex flex-wrap items-start justify-between gap-2">
        <div>
          <h3 className="text-sm font-semibold text-slate-900">
            Sampling interval (Δt) distribution
          </h3>
          <p className="text-xs text-slate-500">
            A healthy fixed-rate recording shows one tight peak at the expected period.
            Multiple peaks suggest OS throttling; bars to the right indicate dropped packets.
          </p>
        </div>
        <div className="flex items-center gap-3 text-[11px] text-slate-600">
          {expectedPeriod !== null && (
            <span className="inline-flex items-center gap-1.5">
              <span className="h-3 w-0.5 bg-sky-600" aria-hidden="true" />
              Expected: {expectedPeriod.toFixed(1)} ms
            </span>
          )}
          <span className="inline-flex items-center gap-1.5">
            <span className="h-2.5 w-3 rounded-[2px] bg-slate-800" aria-hidden="true" />
            Regular
          </span>
          {hist.gapIntervals > 0 && (
            <span className="inline-flex items-center gap-1.5">
              <span className="h-2.5 w-3 rounded-[2px] bg-amber-500" aria-hidden="true" />
              Gap tail ({hist.gapIntervals})
            </span>
          )}
        </div>
      </div>

      <div className="relative h-56 w-full rounded-lg border border-slate-100 bg-slate-50/60 px-3 pb-2 pt-6">
        {expectedPct !== null && (
          <div
            style={{ left: `${expectedPct}%` }}
            className="pointer-events-none absolute bottom-2 top-3 z-10 w-0.5 bg-sky-600/80"
          />
        )}

        <div className="flex h-full items-end gap-1">
          {hist.bins.map((bin, idx) => {
            const heightPct = bin.count > 0 ? Math.max(2, (bin.count / hist.maxBinCount) * 100) : 0;
            return (
              <div
                key={idx}
                className="flex h-full flex-1 flex-col justify-end"
                title={`${bin.startMs.toFixed(1)}–${bin.endMs.toFixed(1)} ms: ${bin.count} interval(s)`}
              >
                <div
                  style={{ height: `${heightPct}%` }}
                  className={`w-full rounded-t-[2px] transition ${
                    bin.isGapTail ? 'bg-amber-500/85' : 'bg-slate-800/85 hover:bg-slate-900'
                  }`}
                />
              </div>
            );
          })}
        </div>
      </div>

      <div className="flex justify-between font-mono text-[11px] text-slate-400">
        <span>{firstStart.toFixed(1)} ms</span>
        <span>
          {(firstStart + span * 0.5).toFixed(1)} ms
        </span>
        <span>
          {lastEnd.toFixed(1)} ms{hist.maxMs > lastEnd ? ` (max ${hist.maxMs.toFixed(0)} ms)` : ''}
        </span>
      </div>

      <div className="grid gap-3 border-t border-slate-100 pt-4 text-xs sm:grid-cols-3 lg:grid-cols-6">
        <div>
          <span className="text-slate-500">Min Δt</span>
          <p className="mt-0.5 font-mono font-semibold text-slate-900">
            {report.sampling.minDeltaMs?.toFixed(2) ?? '—'} ms
          </p>
        </div>
        <div>
          <span className="text-slate-500">Median Δt</span>
          <p className="mt-0.5 font-mono font-semibold text-slate-900">
            {report.sampling.medianDeltaMs?.toFixed(2) ?? '—'} ms
          </p>
        </div>
        <div>
          <span className="text-slate-500">Mean Δt</span>
          <p className="mt-0.5 font-mono font-semibold text-slate-900">
            {report.sampling.meanDeltaMs?.toFixed(2) ?? '—'} ms
          </p>
        </div>
        <div>
          <span className="text-slate-500">p95 Δt</span>
          <p className="mt-0.5 font-mono font-semibold text-slate-900">
            {report.sampling.p95DeltaMs?.toFixed(2) ?? '—'} ms
          </p>
        </div>
        <div>
          <span className="text-slate-500">Max Δt</span>
          <p className="mt-0.5 font-mono font-semibold text-slate-900">
            {report.sampling.maxDeltaMs?.toFixed(2) ?? '—'} ms
          </p>
        </div>
        <div>
          <span className="text-slate-500">CV (all)</span>
          <p className="mt-0.5 font-mono font-semibold text-slate-900">
            {report.sampling.cv !== null ? `${(report.sampling.cv * 100).toFixed(1)}%` : '—'}
          </p>
        </div>
      </div>
    </section>
  );
}
