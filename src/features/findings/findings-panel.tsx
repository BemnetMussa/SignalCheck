import { useState } from 'react';
import {
  AlertTriangle,
  CheckCircle2,
  ChevronDown,
  ChevronRight,
  Info,
  ZoomIn,
} from 'lucide-react';
import type {
  Finding,
  FindingSeverity,
  InspectionReport,
  RegionHighlight,
} from '../../core/types';

interface FindingsPanelProps {
  report: InspectionReport;
  onFocusRegion?: (region: RegionHighlight) => void;
}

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

function FindingRow({
  finding,
  isOpen,
  onToggle,
  onFocusRegion,
}: {
  finding: Finding;
  isOpen: boolean;
  onToggle: () => void;
  onFocusRegion?: (region: RegionHighlight) => void;
}) {
  return (
    <article className="overflow-hidden rounded-lg border border-slate-200 bg-white">
      <button
        type="button"
        onClick={onToggle}
        className="flex w-full items-center justify-between gap-3 px-3.5 py-2.5 text-left transition hover:bg-slate-50"
      >
        <div className="flex min-w-0 items-center gap-2">
          {isOpen ? (
            <ChevronDown className="h-4 w-4 shrink-0 text-slate-400" aria-hidden="true" />
          ) : (
            <ChevronRight className="h-4 w-4 shrink-0 text-slate-400" aria-hidden="true" />
          )}
          <span className="truncate text-sm font-medium text-slate-900">
            {finding.title}
          </span>
          {finding.count > 0 && (
            <span className="shrink-0 rounded bg-slate-100 px-1.5 py-0.5 font-mono text-[11px] font-medium text-slate-700">
              {finding.count}
            </span>
          )}
        </div>
        <div className="flex shrink-0 items-center gap-2">
          {onFocusRegion && finding.regions[0] && (
            <span
              role="button"
              tabIndex={0}
              onClick={(e) => {
                e.stopPropagation();
                onFocusRegion(finding.regions[0]!);
              }}
              onKeyDown={(e) => {
                if (e.key === 'Enter' || e.key === ' ') {
                  e.stopPropagation();
                  e.preventDefault();
                  onFocusRegion(finding.regions[0]!);
                }
              }}
              className="hidden items-center gap-1 rounded border border-sky-200 bg-sky-50 px-2 py-0.5 text-[11px] font-medium text-sky-800 hover:bg-sky-100 sm:inline-flex"
            >
              <ZoomIn className="h-3 w-3" aria-hidden="true" />
              Jump
            </span>
          )}
          {severityBadge(finding.severity)}
        </div>
      </button>

      {isOpen && (
        <div className="space-y-2.5 border-t border-slate-100 bg-slate-50/60 px-4 py-3 text-xs text-slate-700">
          <p className="text-[13px] text-slate-800">{finding.summary}</p>
          <div className="grid gap-3 md:grid-cols-2">
            <div>
              <p className="font-semibold text-slate-900">Why it matters</p>
              <p className="mt-0.5 leading-relaxed text-slate-600">{finding.whyItMatters}</p>
            </div>
            <div>
              <p className="font-semibold text-slate-900">Detection method</p>
              <p className="mt-0.5 leading-relaxed text-slate-600">{finding.method}</p>
            </div>
          </div>

          {finding.examples.length > 0 && (
            <ul className="list-inside list-disc space-y-0.5 text-slate-600">
              {finding.examples.map((ex, i) => (
                <li key={i}>{ex}</li>
              ))}
            </ul>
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
}

/**
 * Compact findings list: issues start collapsed to 1-line scannable rows,
 * and passing checks are tucked under a quiet disclosure toggle.
 */
export function FindingsPanel({ report, onFocusRegion }: FindingsPanelProps) {
  const [expandedIds, setExpandedIds] = useState<Set<string>>(() => new Set());
  const [showPassed, setShowPassed] = useState(false);

  const issueFindings = report.findings.filter((f) => f.severity !== 'pass');
  const passedFindings = report.findings.filter((f) => f.severity === 'pass');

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

  return (
    <section className="space-y-2.5">
      <div className="flex items-center justify-between">
        <h3 className="text-xs font-semibold uppercase tracking-wide text-slate-500">
          {issueFindings.length === 0
            ? 'Findings — all checks passed'
            : `Findings (${issueFindings.length} to review)`}
        </h3>
        {passedFindings.length > 0 && (
          <button
            type="button"
            onClick={() => setShowPassed((p) => !p)}
            className="text-xs font-medium text-slate-600 hover:text-slate-900"
          >
            {showPassed
              ? `Hide passed (${passedFindings.length})`
              : `Show passed (${passedFindings.length})`}
          </button>
        )}
      </div>

      {issueFindings.length > 0 && (
        <div className="space-y-1.5">
          {issueFindings.map((finding) => (
            <FindingRow
              key={finding.id}
              finding={finding}
              isOpen={expandedIds.has(finding.id)}
              onToggle={() => toggleExpand(finding.id)}
              onFocusRegion={onFocusRegion}
            />
          ))}
        </div>
      )}

      {(showPassed || issueFindings.length === 0) && passedFindings.length > 0 && (
        <div className="space-y-1.5">
          {passedFindings.map((finding) => (
            <FindingRow
              key={finding.id}
              finding={finding}
              isOpen={expandedIds.has(finding.id)}
              onToggle={() => toggleExpand(finding.id)}
            />
          ))}
        </div>
      )}
    </section>
  );
}
