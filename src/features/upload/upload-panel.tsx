import { useRef, useState, type DragEvent, type ChangeEvent } from 'react';
import { FileSpreadsheet, ShieldCheck, Sparkles, Upload } from 'lucide-react';

export type DemoDatasetKind = 'messy' | 'heart-rate' | 'clean';

interface UploadPanelProps {
  isLoading: boolean;
  error: string | null;
  onFileSelected: (file: File) => void;
  onLoadDemo: (kind: DemoDatasetKind) => void;
}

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
    <section className="mx-auto max-w-3xl space-y-6">
      <div className="space-y-2 text-center">
        <h2 className="text-2xl font-semibold tracking-tight text-slate-900 sm:text-3xl">
          Know if your sensor CSV is usable in seconds
        </h2>
        <p className="mx-auto max-w-xl text-sm text-slate-600 sm:text-base">
          Inspect wearable and motion-sensor recordings for missing values, duplicate or
          unordered timestamps, gaps, jitter, flatlines, and spikes — without writing scripts
          or modifying your original file.
        </p>
      </div>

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
        className={`cursor-pointer rounded-2xl border-2 border-dashed p-10 text-center transition ${
          isDragging
            ? 'border-sky-500 bg-sky-50'
            : 'border-slate-300 bg-white hover:border-slate-400 hover:bg-slate-50/70'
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
        <div className="mx-auto flex h-12 w-12 items-center justify-center rounded-xl bg-slate-100 text-slate-700">
          <Upload className="h-6 w-6" aria-hidden="true" />
        </div>
        <p className="mt-4 text-sm font-semibold text-slate-900">
          {isLoading ? 'Parsing CSV locally…' : 'Drop a sensor CSV here, or click to browse'}
        </p>
        <p className="mt-1 text-xs text-slate-500">
          CSV files with a timestamp column and numeric sensor channels (best under 30 MB)
        </p>
        <div className="mt-4 inline-flex items-center gap-1.5 rounded-full bg-emerald-50 px-3 py-1 text-xs font-medium text-emerald-800">
          <ShieldCheck className="h-3.5 w-3.5" aria-hidden="true" />
          <span>Processed entirely in your browser — nothing is uploaded</span>
        </div>
      </div>

      {error && (
        <div
          role="alert"
          className="rounded-lg border border-rose-200 bg-rose-50 px-4 py-3 text-sm text-rose-800"
        >
          {error}
        </div>
      )}

      <div className="flex flex-col items-center justify-center gap-3 rounded-xl border border-slate-200 bg-white px-5 py-4 sm:flex-row sm:justify-between">
        <div className="flex items-center gap-2 text-sm text-slate-700">
          <Sparkles className="h-4 w-4 text-amber-500" aria-hidden="true" />
          <span>No CSV handy? Try a built-in synthetic dataset:</span>
        </div>
        <div className="flex flex-wrap items-center justify-center gap-2">
          <button
            type="button"
            disabled={isLoading}
            onClick={() => onLoadDemo('messy')}
            className="inline-flex items-center gap-1.5 rounded-lg bg-slate-900 px-3 py-1.5 text-xs font-medium text-white transition hover:bg-slate-800 disabled:opacity-50"
          >
            <FileSpreadsheet className="h-3.5 w-3.5" aria-hidden="true" />
            Motion demo (50 Hz)
          </button>
          <button
            type="button"
            disabled={isLoading}
            onClick={() => onLoadDemo('heart-rate')}
            className="inline-flex items-center gap-1.5 rounded-lg border border-slate-300 bg-white px-3 py-1.5 text-xs font-medium text-slate-700 transition hover:bg-slate-50 disabled:opacity-50"
          >
            Heart rate demo (1 Hz)
          </button>
          <button
            type="button"
            disabled={isLoading}
            onClick={() => onLoadDemo('clean')}
            className="inline-flex items-center gap-1.5 rounded-lg border border-slate-300 bg-white px-3 py-1.5 text-xs font-medium text-slate-700 transition hover:bg-slate-50 disabled:opacity-50"
          >
            Clean demo
          </button>
        </div>
      </div>
    </section>
  );
}
