import { useState } from 'react';
import { ChevronDown, ChevronUp, FileSpreadsheet, SlidersHorizontal } from 'lucide-react';
import { formatBytes, formatHz } from '../../shared/format';
import type {
  ColumnProfile,
  InspectionConfig,
  ParsedCsvData,
  TimestampFormat,
} from '../../core/types';

interface ConfigPanelProps {
  csv: ParsedCsvData;
  profiles: ColumnProfile[];
  config: InspectionConfig;
  estimatedHz: number | null;
  onConfigChange: (next: InspectionConfig) => void;
}

const TIMESTAMP_FORMAT_LABELS: Record<TimestampFormat, string> = {
  iso: 'ISO 8601 date/time',
  'unix-ms': 'Unix epoch (ms)',
  'unix-s': 'Unix epoch (s)',
  'elapsed-s': 'Elapsed seconds',
  unknown: 'Unknown / select manually',
};

export function ConfigPanel({
  csv,
  profiles,
  config,
  estimatedHz,
  onConfigChange,
}: ConfigPanelProps) {
  const [showThresholds, setShowThresholds] = useState(false);

  const toggleChannel = (index: number) => {
    const exists = config.channelIndices.includes(index);
    const next = exists
      ? config.channelIndices.filter((i) => i !== index)
      : [...config.channelIndices, index].sort((a, b) => a - b);
    if (next.length === 0) return;
    onConfigChange({ ...config, channelIndices: next });
  };

  return (
    <section className="rounded-xl border border-slate-200 bg-white p-4 shadow-sm sm:p-5">
      <div className="flex flex-col gap-3 border-b border-slate-100 pb-4 sm:flex-row sm:items-center sm:justify-between">
        <div className="flex items-center gap-2.5">
          <FileSpreadsheet className="h-5 w-5 text-slate-500" aria-hidden="true" />
          <div>
            <h2 className="text-sm font-semibold text-slate-900">{csv.fileName}</h2>
            <p className="text-xs text-slate-500">
              {csv.rowCount.toLocaleString()} rows · {csv.headers.length} columns ·{' '}
              {formatBytes(csv.fileSizeBytes)}
            </p>
          </div>
        </div>

        <button
          type="button"
          onClick={() => setShowThresholds((prev) => !prev)}
          className="inline-flex items-center gap-1.5 self-start rounded-lg border border-slate-200 px-3 py-1.5 text-xs font-medium text-slate-700 transition hover:bg-slate-50 sm:self-auto"
        >
          <SlidersHorizontal className="h-3.5 w-3.5" aria-hidden="true" />
          Thresholds
          {showThresholds ? (
            <ChevronUp className="h-3.5 w-3.5" aria-hidden="true" />
          ) : (
            <ChevronDown className="h-3.5 w-3.5" aria-hidden="true" />
          )}
        </button>
      </div>

      <div className="mt-4 grid gap-4 md:grid-cols-3">
        <label className="block space-y-1">
          <span className="text-xs font-medium text-slate-700">Timestamp column</span>
          <select
            value={config.timestampColumnIndex}
            onChange={(e) => {
              const nextIndex = Number(e.target.value);
              const nextChannels = config.channelIndices.filter((i) => i !== nextIndex);
              onConfigChange({
                ...config,
                timestampColumnIndex: nextIndex,
                channelIndices: nextChannels.length > 0 ? nextChannels : config.channelIndices,
              });
            }}
            className="w-full rounded-lg border border-slate-300 bg-white px-2.5 py-1.5 text-sm text-slate-900 focus:border-sky-500 focus:outline-none focus:ring-2 focus:ring-sky-500/20"
          >
            {csv.headers.map((header, idx) => (
              <option key={header + idx} value={idx}>
                {header}
              </option>
            ))}
          </select>
        </label>

        <label className="block space-y-1">
          <span className="text-xs font-medium text-slate-700">Timestamp format</span>
          <select
            value={config.timestampFormat}
            onChange={(e) =>
              onConfigChange({
                ...config,
                timestampFormat: e.target.value as TimestampFormat,
              })
            }
            className="w-full rounded-lg border border-slate-300 bg-white px-2.5 py-1.5 text-sm text-slate-900 focus:border-sky-500 focus:outline-none focus:ring-2 focus:ring-sky-500/20"
          >
            {(Object.keys(TIMESTAMP_FORMAT_LABELS) as TimestampFormat[]).map((fmt) => (
              <option key={fmt} value={fmt}>
                {TIMESTAMP_FORMAT_LABELS[fmt]}
              </option>
            ))}
          </select>
        </label>

        <label className="block space-y-1">
          <span className="text-xs font-medium text-slate-700">
            Expected rate (Hz){' '}
            <span className="font-normal text-slate-400">
              optional · est. {formatHz(estimatedHz)}
            </span>
          </span>
          <input
            type="number"
            min="0.01"
            step="any"
            placeholder="Auto (median Δt)"
            value={config.expectedHz ?? ''}
            onChange={(e) => {
              const raw = e.target.value.trim();
              const parsed = raw === '' ? null : Number(raw);
              onConfigChange({
                ...config,
                expectedHz: parsed !== null && Number.isFinite(parsed) && parsed > 0 ? parsed : null,
              });
            }}
            className="w-full rounded-lg border border-slate-300 bg-white px-2.5 py-1.5 text-sm text-slate-900 placeholder:text-slate-400 focus:border-sky-500 focus:outline-none focus:ring-2 focus:ring-sky-500/20"
          />
        </label>
      </div>

      <div className="mt-4 space-y-1.5">
        <span className="block text-xs font-medium text-slate-700">Sensor channels</span>
        <div className="flex flex-wrap gap-2">
          {profiles
            .filter((p) => p.index !== config.timestampColumnIndex)
            .map((profile) => {
              const isSelected = config.channelIndices.includes(profile.index);
              return (
                <button
                  key={profile.name + profile.index}
                  type="button"
                  onClick={() => toggleChannel(profile.index)}
                  className={`rounded-full border px-3 py-1 text-xs font-medium transition ${
                    isSelected
                      ? 'border-slate-900 bg-slate-900 text-white'
                      : 'border-slate-300 bg-white text-slate-700 hover:border-slate-400'
                  }`}
                >
                  {profile.name}
                  {!profile.isLikelyNumeric && (
                    <span className="ml-1 opacity-70">(text)</span>
                  )}
                </button>
              );
            })}
        </div>
      </div>

      {showThresholds && (
        <div className="mt-4 grid gap-3 border-t border-slate-100 pt-4 sm:grid-cols-2 lg:grid-cols-5">
          <label className="block space-y-1">
            <span className="text-xs text-slate-600">Gap factor (× period)</span>
            <input
              type="number"
              min="1.1"
              step="0.5"
              value={config.gapFactor}
              onChange={(e) => {
                const v = Number(e.target.value);
                if (Number.isFinite(v) && v > 1) {
                  onConfigChange({ ...config, gapFactor: v });
                }
              }}
              className="w-full rounded-lg border border-slate-300 px-2.5 py-1 text-xs text-slate-900"
            />
          </label>

          <label className="block space-y-1">
            <span className="text-xs text-slate-600">Jitter CV threshold</span>
            <input
              type="number"
              min="0.05"
              max="2"
              step="0.05"
              value={config.jitterCvThreshold}
              onChange={(e) => {
                const v = Number(e.target.value);
                if (Number.isFinite(v) && v > 0) {
                  onConfigChange({ ...config, jitterCvThreshold: v });
                }
              }}
              className="w-full rounded-lg border border-slate-300 px-2.5 py-1 text-xs text-slate-900"
            />
          </label>

          <label className="block space-y-1">
            <span className="text-xs text-slate-600">Flatline min samples</span>
            <input
              type="number"
              min="2"
              step="1"
              value={config.flatlineMinSamples}
              onChange={(e) => {
                const v = Math.round(Number(e.target.value));
                if (Number.isFinite(v) && v >= 2) {
                  onConfigChange({ ...config, flatlineMinSamples: v });
                }
              }}
              className="w-full rounded-lg border border-slate-300 px-2.5 py-1 text-xs text-slate-900"
            />
          </label>

          <label className="block space-y-1">
            <span className="text-xs text-slate-600">Flatline epsilon (±)</span>
            <input
              type="number"
              min="0"
              step="0.0001"
              value={config.flatlineEpsilon}
              onChange={(e) => {
                const v = Number(e.target.value);
                if (Number.isFinite(v) && v >= 0) {
                  onConfigChange({ ...config, flatlineEpsilon: v });
                }
              }}
              className="w-full rounded-lg border border-slate-300 px-2.5 py-1 text-xs text-slate-900"
            />
          </label>

          <label className="block space-y-1">
            <span className="text-xs text-slate-600">Spike |Mz| threshold</span>
            <input
              type="number"
              min="2"
              step="0.5"
              value={config.spikeModifiedZThreshold}
              onChange={(e) => {
                const v = Number(e.target.value);
                if (Number.isFinite(v) && v > 0) {
                  onConfigChange({ ...config, spikeModifiedZThreshold: v });
                }
              }}
              className="w-full rounded-lg border border-slate-300 px-2.5 py-1 text-xs text-slate-900"
            />
          </label>
        </div>
      )}
    </section>
  );
}
