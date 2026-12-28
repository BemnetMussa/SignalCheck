import { useState } from 'react';
import {
  AlertTriangle,
  CheckCircle2,
  ChevronDown,
  ChevronRight,
  Info,
  ZoomIn,
} from 'lucide-react';
import { formatDuration, formatHz } from '../../shared/format';
import type {
  CheckCategory,
  Finding,
  FindingSeverity,
  InspectionReport,
  RegionHighlight,
} from '../../core/types';

interface FindingsPanelProps {
  report: InspectionReport;
  onFocusRegion?: (region: RegionHighlight) => void;
}

const CATEGORY_META: Record<CheckCategory, { label: string; description: string }> = {
  completeness: {
    label: 'Completeness',
    description: 'Missing & invalid values',
  },
  timing: {
    label: 'Timing & Sampling',
    description: 'Order, duplicates, gaps, jitter',
  },
  stability: {
    label: 'Signal Stability',
    description: 'Flatlines & stuck values',
  },
  spikes: {
    label: 'Spike Candidates',
    description: 'Robust MAD outliers',
  },
  range: {
    label: 'Range Bounds',
    description: 'Configured min/max limits',
  },
};

function severityBadge(severity: FindingSeverity) {
  if (severity === 'warning') {
    return (
      <span className="inline-flex items-center gap-1 rounded-full bg-amber-100 px-2 py-0.5 text-xs font-medium text-amber-900">
        <AlertTriangle className="h-3 w-3" aria-hidden="true" />
        Attention
      </span>
    );
  }
  if (severity === 'info') {
    return (
      <span className="inline-flex items-center gap-1 rounded-full bg-sky-100 px-2 py-0.5 text-xs font-medium text-sky-900">
        <Info className="h-3 w-3" aria-hidden="true" />
        Review
      </span>
    );
  }
  return (
    <span className="inline-flex items-center gap-1 rounded-full bg-emerald-100 px-2 py-0.5 text-xs font-medium text-emerald-900">
      <CheckCircle2 className="h-3 w-3" aria-hidden="true" />
      OK
    </span>
  );
}

function getCategorySeverity(findings: Finding[]): FindingSeverity {
  if (findings.some((f) => f.severity === 'warning')) return 'warning';
  if (findings.some((f) => f.severity === 'info')) return 'info';
  return 'pass';
}

export function FindingsPanel({ report, onFocusRegion }: FindingsPanelProps) {
  const [activeCategory, setActiveCategory] = useState<CheckCategory | 'all'>('all');
  const [expandedIds, setExpandedIds] = useState<Set<string>>(() => {
    const initial = new Set<string>();
    for (const f of report.findings) {
      if (f.severity !== 'pass') initial.add(f.id);
    }
    return initial;
  });

  const toggleExpand = (id: string) => {
    setExpandedIds((prev) => {
      const next = new Set(prev);
      if (next.has(id)) {
        next.delete(id);
      } else {
        next.add(id);
      }
      return next;
    });
  };

  const hasRangeCheck = report.findings.some((f) => f.category === 'range');
  const categories: CheckCategory[] = hasRangeCheck
    ? ['completeness', 'timing', 'stability', 'spikes', 'range']
    : ['completeness', 'timing', 'stability', 'spikes'];
  const visibleFindings =
    activeCategory === 'all'
      ? report.findings
      : report.findings.filter((f) => f.category === activeCategory);

  return (
    <section className="space-y-4">
      <div className="grid gap-3 sm:grid-cols-2 lg:grid-cols-4">
        <div className="rounded-xl border border-slate-200 bg-white px-4 py-3 shadow-sm">
          <p className="text-xs text-slate-500">Duration</p>
          <p className="mt-0.5 text-lg font-semibold text-slate-900">
            {formatDuration(report.durationMs)}
          </p>
          <p className="text-xs text-slate-500">
            {report.validTimestampRows.toLocaleString()} valid rows
          </p>
        </div>

        <div className="rounded-xl border border-slate-200 bg-white px-4 py-3 shadow-sm">
          <p className="text-xs text-slate-500">Measured sampling rate</p>
          <p className="mt-0.5 text-lg font-semibold text-slate-900">
            {formatHz(report.sampling.estimatedHz)}
          </p>
          <p className="text-xs text-slate-500">
            {report.sampling.expectedHz
              ? `Expected: ${formatHz(report.sampling.expectedHz)}`
              : 'No expected rate set'}
          </p>
        </div>

        <div className="rounded-xl border border-slate-200 bg-white px-4 py-3 shadow-sm">
          <p className="text-xs text-slate-500">Interval (Δt) median / p95</p>
          <p className="mt-0.5 text-lg font-semibold text-slate-900">
            {report.sampling.medianDeltaMs !== null
              ? `${report.sampling.medianDeltaMs.toFixed(1)} ms`
              : '—'}
          </p>
          <p className="text-xs text-slate-500">
            p95:{' '}
            {report.sampling.p95DeltaMs !== null
              ? `${report.sampling.p95DeltaMs.toFixed(1)} ms`
              : '—'}{' '}
            · max:{' '}
            {report.sampling.maxDeltaMs !== null
              ? `${report.sampling.maxDeltaMs.toFixed(1)} ms`
              : '—'}
          </p>
        </div>

        <div className="rounded-xl border border-slate-200 bg-white px-4 py-3 shadow-sm">
          <p className="text-xs text-slate-500">Channels inspected</p>
          <p className="mt-0.5 text-lg font-semibold text-slate-900">
            {report.channels.length}
          </p>
          <p className="truncate text-xs text-slate-500">
            {report.channels.join(', ')}
          </p>
        </div>
      </div>

      <div className={`grid gap-3 sm:grid-cols-2 ${hasRangeCheck ? 'lg:grid-cols-5' : 'lg:grid-cols-4'}`}>
        {categories.map((cat) => {
          const catFindings = report.findings.filter((f) => f.category === cat);
          const issueCount = catFindings.filter((f) => f.severity !== 'pass').length;
          const severity = getCategorySeverity(catFindings);
          const isSelected = activeCategory === cat;

          return (
            <button
              key={cat}
              type="button"
              onClick={() => setActiveCategory(isSelected ? 'all' : cat)}
              className={`rounded-xl border p-4 text-left transition ${
                isSelected
                  ? 'border-slate-900 bg-slate-900 text-white shadow-sm'
                  : 'border-slate-200 bg-white hover:border-slate-300'
              }`}
            >
              <div className="flex items-center justify-between gap-2">
                <span className="text-sm font-semibold">{CATEGORY_META[cat].label}</span>
                {!isSelected && severityBadge(severity)}
              </div>
              <p className={`mt-1 text-xs ${isSelected ? 'text-slate-300' : 'text-slate-500'}`}>
                {CATEGORY_META[cat].description}
              </p>
              <p className={`mt-2 text-xs font-medium ${isSelected ? 'text-white' : 'text-slate-700'}`}>
                {issueCount === 0
                  ? 'No issues found'
                  : `${issueCount} finding${issueCount === 1 ? '' : 's'}`}
              </p>
            </button>
          );
        })}
      </div>

      <div className="space-y-2.5">
        <div className="flex items-center justify-between">
          <h3 className="text-sm font-semibold text-slate-900">
            Detailed findings
            {activeCategory !== 'all' && (
              <span className="ml-2 font-normal text-slate-500">
                — {CATEGORY_META[activeCategory].label}
              </span>
            )}
          </h3>
          {activeCategory !== 'all' && (
            <button
              type="button"
              onClick={() => setActiveCategory('all')}
              className="text-xs font-medium text-sky-700 hover:underline"
            >
              Show all categories
            </button>
          )}
        </div>

        {visibleFindings.map((finding) => {
          const isOpen = expandedIds.has(finding.id);
          return (
            <article
              key={finding.id}
              className="overflow-hidden rounded-xl border border-slate-200 bg-white shadow-sm"
            >
              <button
                type="button"
                onClick={() => toggleExpand(finding.id)}
                className="flex w-full items-center justify-between gap-3 px-4 py-3 text-left transition hover:bg-slate-50"
              >
                <div className="flex items-center gap-2.5">
                  {isOpen ? (
                    <ChevronDown className="h-4 w-4 text-slate-400" aria-hidden="true" />
                  ) : (
                    <ChevronRight className="h-4 w-4 text-slate-400" aria-hidden="true" />
                  )}
                  <span className="text-sm font-medium text-slate-900">{finding.title}</span>
                  {finding.count > 0 && (
                    <span className="rounded-md bg-slate-100 px-1.5 py-0.5 text-xs font-medium text-slate-700">
                      {finding.count}
                    </span>
                  )}
                </div>
                {severityBadge(finding.severity)}
              </button>

              {isOpen && (
                <div className="space-y-3 border-t border-slate-100 bg-slate-50/50 px-4 py-3.5 text-xs text-slate-700">
                  <p className="text-sm text-slate-800">{finding.summary}</p>
                  <div className="grid gap-3 md:grid-cols-2">
                    <div>
                      <p className="font-semibold text-slate-900">Why it matters</p>
                      <p className="mt-0.5 leading-relaxed text-slate-600">
                        {finding.whyItMatters}
                      </p>
                    </div>
                    <div>
                      <p className="font-semibold text-slate-900">Detection method</p>
                      <p className="mt-0.5 leading-relaxed text-slate-600">
                        {finding.method}
                      </p>
                    </div>
                  </div>

                  {finding.examples.length > 0 && (
                    <div>
                      <p className="font-semibold text-slate-900">Examples</p>
                      <ul className="mt-1 list-inside list-disc space-y-0.5 text-slate-600">
                        {finding.examples.map((ex, i) => (
                          <li key={i}>{ex}</li>
                        ))}
                      </ul>
                    </div>
                  )}

                  {onFocusRegion && finding.regions.length > 0 && (
                    <div className="flex flex-wrap gap-1.5 pt-1">
                      {finding.regions.slice(0, 6).map((region, idx) => (
                        <button
                          key={idx}
                          type="button"
                          onClick={() => onFocusRegion(region)}
                          className="inline-flex items-center gap-1 rounded-md border border-sky-200 bg-sky-50 px-2 py-1 text-xs font-medium text-sky-800 transition hover:bg-sky-100"
                        >
                          <ZoomIn className="h-3 w-3" aria-hidden="true" />
                          {region.label}
                        </button>
                      ))}
                    </div>
                  )}
                </div>
              )}
            </article>
          );
        })}
      </div>
    </section>
  );
}
