import { useRef, useState, type DragEvent, type ChangeEvent } from 'react';
import { ArrowRight, ShieldCheck, Upload } from 'lucide-react';

export type DemoDatasetKind = 'messy' | 'heart-rate' | 'clean';

interface UploadPanelProps {
  isLoading: boolean;
  error: string | null;
  onFileSelected: (file: File) => void;
  onLoadDemo: (kind: DemoDatasetKind) => void;
}

const DEMO_ITEMS: {
  id: DemoDatasetKind;
  title: string;
  meta: string;
  detail: string;
}[] = [
  {
    id: 'messy',
    title: '3-axis accelerometer (messy)',
    meta: '50 Hz · 2,003 rows',
    detail: 'Gaps, jitter, duplicates, unordered rows, flatline, spikes',
  },
  {
    id: 'heart-rate',
    title: 'Heart rate & skin temp',
    meta: '1 Hz · 600 rows',
    detail: 'Normal plateau vs. frozen sensor, gap, out-of-range values',
  },
  {
    id: 'clean',
    title: 'Clean accelerometer reference',
    meta: '50 Hz · 1,500 rows',
    detail: 'Healthy baseline with zero flagged issues',
  },
];

const CHECK_SPECS = [
  {
    label: 'Completeness',
    detail: 'Empty, NaN, Infinity, non-numeric cells & invalid timestamps.',
  },
  {
    label: 'Timing & Δt distribution',
    detail: 'Backwards jumps, duplicates, missing intervals, rate drift & jitter histogram.',
  },
  {
    label: 'Stability & bounds',
    detail: 'Frozen/flatlined runs with sensor presets plus optional min/max limits.',
  },
  {
    label: 'Outliers & export',
    detail: 'Robust MAD spike candidates, QC timeline strip, and standalone HTML report.',
  },
];

export function UploadPanel({
  isLoading,
  error,
  onFileSelected,
  onLoadDemo,
}: UploadPanelProps) {
  const inputRef = useRef<HTMLInputElement>(null);
  const [isDragging, setIsDragging] = useState(false);

  const handleDragOver = (event: DragEvent<HTMLDivElement>) => {
    event.preventDefault();
    setIsDragging(true);
  };

  const handleDragLeave = () => {
    setIsDragging(false);
  };

  const handleDrop = (event: DragEvent<HTMLDivElement>) => {
    event.preventDefault();
    setIsDragging(false);
    const file = event.dataTransfer.files[0];
    if (file) {
      onFileSelected(file);
    }
  };

  const handleChange = (event: ChangeEvent<HTMLInputElement>) => {
    const file = event.target.files?.[0];
    if (file) {
      onFileSelected(file);
    }
    event.target.value = '';
  };

  return (
    <section className="mx-auto max-w-5xl space-y-8 py-4 sm:py-8">
      <div className="grid items-start gap-8 lg:grid-cols-12">
        <div className="space-y-5 lg:col-span-6">
          <div className="space-y-3">
            <h2 className="text-2xl font-semibold tracking-tight text-slate-900 sm:text-3xl">
              Check wearable &amp; motion-sensor CSVs before analysis.
            </h2>
            <p className="text-sm leading-relaxed text-slate-600">
              Built for recordings from smartphones, smartwatches, IMUs, and physiological
              loggers. SignalCheck inspects timing, completeness, flatlines, and outliers
              without modifying your file or leaving your browser.
            </p>
          </div>

          <div className="space-y-2">
            <p className="text-[11px] font-semibold uppercase tracking-wider text-slate-500">
              Try a sample recording
            </p>
            <div className="divide-y divide-slate-200 overflow-hidden rounded-lg border border-slate-200 bg-white">
              {DEMO_ITEMS.map((demo) => (
                <button
                  key={demo.id}
                  type="button"
                  disabled={isLoading}
                  onClick={() => onLoadDemo(demo.id)}
                  className="flex w-full items-center justify-between gap-3 px-3.5 py-2.5 text-left transition hover:bg-slate-50 disabled:opacity-50"
                >
                  <div className="min-w-0">
                    <div className="flex flex-wrap items-baseline gap-x-2">
                      <span className="text-xs font-semibold text-slate-900">
                        {demo.title}
                      </span>
                      <span className="font-mono text-[11px] text-slate-500">
                        {demo.meta}
                      </span>
                    </div>
                    <p className="truncate text-[11px] text-slate-500">{demo.detail}</p>
                  </div>
                  <ArrowRight className="h-3.5 w-3.5 shrink-0 text-slate-400" aria-hidden="true" />
                </button>
              ))}
            </div>
          </div>
        </div>

        <div className="space-y-3 lg:col-span-6">
          <div
            onDragOver={handleDragOver}
            onDragLeave={handleDragLeave}
            onDrop={handleDrop}
            onClick={() => inputRef.current?.click()}
            role="button"
            tabIndex={0}
            onKeyDown={(e) => {
              if (e.key === 'Enter' || e.key === ' ') {
                e.preventDefault();
                inputRef.current?.click();
              }
            }}
            className={`flex min-h-[250px] cursor-pointer flex-col items-center justify-center rounded-xl border border-dashed p-8 text-center transition ${
              isDragging
                ? 'border-sky-600 bg-sky-50'
                : 'border-slate-300 bg-white hover:border-slate-500 hover:bg-slate-50/70'
            }`}
          >
            <input
              ref={inputRef}
              type="file"
              accept=".csv,text/csv"
              onChange={handleChange}
              className="hidden"
              aria-label="Upload sensor CSV file"
            />
            <div className="flex h-10 w-10 items-center justify-center rounded-lg border border-slate-200 bg-slate-50 text-slate-700">
              <Upload className="h-5 w-5" aria-hidden="true" />
            </div>
            <p className="mt-4 text-sm font-semibold text-slate-900">
              {isLoading ? 'Parsing CSV locally…' : 'Drop a CSV file, or click to select'}
            </p>
            <p className="mt-1 max-w-xs text-xs text-slate-500">
              Requires a timestamp column (ISO 8601, Unix ms/s, or elapsed seconds) and at
              least one numeric sensor column.
            </p>
            <p className="mt-4 inline-flex items-center gap-1.5 text-xs font-medium text-emerald-700">
              <ShieldCheck className="h-3.5 w-3.5" aria-hidden="true" />
              <span>Local-only — zero bytes uploaded</span>
            </p>
          </div>

          {error && (
            <div
              role="alert"
              className="rounded-lg border border-rose-200 bg-rose-50 px-3.5 py-2.5 text-xs text-rose-800"
            >
              {error}
            </div>
          )}
        </div>
      </div>

      <div className="grid gap-4 border-t border-slate-200 pt-6 sm:grid-cols-2 lg:grid-cols-4">
        {CHECK_SPECS.map((spec) => (
          <div key={spec.label} className="space-y-1">
            <h3 className="text-xs font-semibold text-slate-900">{spec.label}</h3>
            <p className="text-xs leading-relaxed text-slate-500">{spec.detail}</p>
          </div>
        ))}
      </div>
    </section>
  );
}
