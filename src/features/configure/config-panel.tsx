import { useEffect, useState } from 'react';
import {
  AlertTriangle,
  ChevronDown,
  ChevronUp,
  FileSpreadsheet,
  SlidersHorizontal,
  Table2,
} from 'lucide-react';
import { detectTimestampFormat } from '../../core/timestamp';
import { applySensorPreset, SENSOR_PRESETS } from '../../core/presets';
import { formatBytes, formatHz } from '../../shared/format';
import type {
  ColumnProfile,
  InspectionConfig,
  ParsedCsvData,
  SensorPresetId,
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

interface ThresholdDrafts {
  gapFactor: string;
  jitterCvThreshold: string;
  flatlineMinSamples: string;
  flatlineEpsilon: string;
  spikeModifiedZThreshold: string;
}

function toDrafts(config: InspectionConfig): ThresholdDrafts {
  return {
    gapFactor: String(config.gapFactor),
    jitterCvThreshold: String(config.jitterCvThreshold),
    flatlineMinSamples: String(config.flatlineMinSamples),
    flatlineEpsilon: String(config.flatlineEpsilon),
    spikeModifiedZThreshold: String(config.spikeModifiedZThreshold),
  };
}

export function ConfigPanel({
  csv,
  profiles,
  config,
  estimatedHz,
  onConfigChange,
}: ConfigPanelProps) {
  const [showThresholds, setShowThresholds] = useState(false);
  const [showPreview, setShowPreview] = useState(false);
  const [drafts, setDrafts] = useState<ThresholdDrafts>(() => toDrafts(config));

  useEffect(() => {
    setDrafts(toDrafts(config));
  }, [
    config.gapFactor,
    config.jitterCvThreshold,
    config.flatlineMinSamples,
    config.flatlineEpsilon,
    config.spikeModifiedZThreshold,
  ]);

  const toggleChannel = (index: number) => {
    const exists = config.channelIndices.includes(index);
    if (exists && config.channelIndices.length === 1) {
      return;
    }
    const next = exists
      ? config.channelIndices.filter((i) => i !== index)
      : [...config.channelIndices, index].sort((a, b) => a - b);
    onConfigChange({ ...config, channelIndices: next });
  };

  const handleTimestampColumnChange = (nextIndex: number) => {
    const samples = csv.rows.slice(0, 200).map((row) => row[nextIndex] ?? '');
    const detected = detectTimestampFormat(samples);

    let nextChannels = config.channelIndices.filter((i) => i !== nextIndex);
    if (nextChannels.length === 0) {
      const candidate =
        profiles.find((p) => p.index !== nextIndex && p.isLikelyNumeric)?.index ??
        profiles.find((p) => p.index !== nextIndex)?.index;
      if (candidate !== undefined) {
        nextChannels = [candidate];
      }
    }

    onConfigChange({
      ...config,
      timestampColumnIndex: nextIndex,
      timestampFormat: detected.format,
      channelIndices: nextChannels,
    });
  };

  const updateThreshold = (
    key: keyof ThresholdDrafts,
    raw: string,
    validate: (value: number) => number | null,
  ) => {
    setDrafts((prev) => ({ ...prev, [key]: raw }));
    const trimmed = raw.trim();
    if (trimmed === '') return;
    const parsed = Number(trimmed);
    const valid = Number.isFinite(parsed) ? validate(parsed) : null;
    if (valid !== null) {
      onConfigChange({ ...config, [key]: valid });
    }
  };

  const resetDraft = (key: keyof ThresholdDrafts) => {
    setDrafts((prev) => ({ ...prev, [key]: String(config[key]) }));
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

        <div className="flex flex-wrap items-center gap-2 self-start sm:self-auto">
          <button
            type="button"
            onClick={() => setShowPreview((prev) => !prev)}
            className="inline-flex items-center gap-1.5 rounded-lg border border-slate-200 px-3 py-1.5 text-xs font-medium text-slate-700 transition hover:bg-slate-50"
          >
            <Table2 className="h-3.5 w-3.5" aria-hidden="true" />
            Preview rows
            {showPreview ? (
              <ChevronUp className="h-3.5 w-3.5" aria-hidden="true" />
            ) : (
              <ChevronDown className="h-3.5 w-3.5" aria-hidden="true" />
            )}
          </button>

          <button
            type="button"
            onClick={() => setShowThresholds((prev) => !prev)}
            className="inline-flex items-center gap-1.5 rounded-lg border border-slate-200 px-3 py-1.5 text-xs font-medium text-slate-700 transition hover:bg-slate-50"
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
      </div>

      {csv.warnings.length > 0 && (
        <div
          role="status"
          className="mt-4 rounded-lg border border-amber-200 bg-amber-50 px-3 py-2.5 text-xs text-amber-900"
        >
          <div className="flex items-center gap-1.5 font-semibold">
            <AlertTriangle className="h-3.5 w-3.5" aria-hidden="true" />
            CSV parser warnings ({csv.warnings.length})
          </div>
          <ul className="mt-1 list-inside list-disc space-y-0.5 text-amber-800">
            {csv.warnings.slice(0, 5).map((warning, idx) => (
              <li key={idx}>{warning}</li>
            ))}
          </ul>
        </div>
      )}

      <div className="mt-4 grid gap-4 md:grid-cols-2 lg:grid-cols-4">
        <label className="block space-y-1">
          <span className="text-xs font-medium text-slate-700">Sensor preset</span>
          <select
            value={config.presetId}
            onChange={(e) =>
              onConfigChange(
                applySensorPreset(config, e.target.value as SensorPresetId),
              )
            }
            className="w-full rounded-lg border border-slate-300 bg-white px-2.5 py-1.5 text-sm text-slate-900 focus:border-sky-500 focus:outline-none focus:ring-2 focus:ring-sky-500/20"
          >
            {SENSOR_PRESETS.map((preset) => (
              <option key={preset.id} value={preset.id}>
                {preset.label}
              </option>
            ))}
          </select>
        </label>

        <label className="block space-y-1">
          <span className="text-xs font-medium text-slate-700">Timestamp column</span>
          <select
            value={config.timestampColumnIndex}
            onChange={(e) => handleTimestampColumnChange(Number(e.target.value))}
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
        <div className="flex items-center justify-between gap-2">
          <span className="block text-xs font-medium text-slate-700">Sensor channels</span>
          {config.channelIndices.length === 1 && (
            <span className="text-[11px] text-slate-400">
              At least one channel must stay selected
            </span>
          )}
        </div>
        <div className="flex flex-wrap gap-2">
          {profiles
            .filter((p) => p.index !== config.timestampColumnIndex)
            .map((profile) => {
              const isSelected = config.channelIndices.includes(profile.index);
              const isOnlySelected = isSelected && config.channelIndices.length === 1;
              return (
                <button
                  key={profile.name + profile.index}
                  type="button"
                  disabled={isOnlySelected}
                  title={
                    isOnlySelected
                      ? 'At least one sensor channel must stay selected'
                      : undefined
                  }
                  onClick={() => toggleChannel(profile.index)}
                  className={`rounded-full border px-3 py-1 text-xs font-medium transition ${
                    isSelected
                      ? 'border-slate-900 bg-slate-900 text-white disabled:cursor-not-allowed disabled:opacity-80'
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

      {showPreview && (
        <div className="mt-4 overflow-x-auto rounded-lg border border-slate-200">
          <table className="min-w-full divide-y divide-slate-200 text-left text-xs">
            <thead className="bg-slate-50 text-slate-600">
              <tr>
                <th className="px-3 py-2 font-medium text-slate-400">Row</th>
                {csv.headers.map((header, idx) => {
                  const isTs = idx === config.timestampColumnIndex;
                  const isChannel = config.channelIndices.includes(idx);
                  return (
                    <th key={header + idx} className="whitespace-nowrap px-3 py-2 font-semibold">
                      <span>{header}</span>
                      {isTs && (
                        <span className="ml-1.5 rounded bg-sky-100 px-1.5 py-0.5 text-[10px] font-medium text-sky-800">
                          time
                        </span>
                      )}
                      {!isTs && isChannel && (
                        <span className="ml-1.5 rounded bg-slate-200 px-1.5 py-0.5 text-[10px] font-medium text-slate-700">
                          channel
                        </span>
                      )}
                    </th>
                  );
                })}
              </tr>
            </thead>
            <tbody className="divide-y divide-slate-100 bg-white font-mono text-[11px] text-slate-700">
              {csv.rows.slice(0, 5).map((row, rowIdx) => (
                <tr key={rowIdx}>
                  <td className="px-3 py-1.5 text-slate-400">{rowIdx + 2}</td>
                  {csv.headers.map((_, colIdx) => (
                    <td key={colIdx} className="whitespace-nowrap px-3 py-1.5">
                      {row[colIdx] === '' ? (
                        <span className="italic text-slate-300">empty</span>
                      ) : (
                        row[colIdx]
                      )}
                    </td>
                  ))}
                </tr>
              ))}
            </tbody>
          </table>
          <p className="border-t border-slate-100 bg-slate-50 px-3 py-1.5 text-[11px] text-slate-500">
            Showing first {Math.min(5, csv.rows.length)} of {csv.rowCount.toLocaleString()} raw
            data rows (unmodified).
          </p>
        </div>
      )}

      {showThresholds && (
        <div className="mt-4 grid gap-3 border-t border-slate-100 pt-4 sm:grid-cols-2 lg:grid-cols-5">
          <label className="block space-y-1">
            <span className="text-xs text-slate-600">Gap factor (× period)</span>
            <input
              type="number"
              min="1.1"
              step="0.5"
              value={drafts.gapFactor}
              onChange={(e) =>
                updateThreshold('gapFactor', e.target.value, (v) => (v > 1 ? v : null))
              }
              onBlur={() => resetDraft('gapFactor')}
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
              value={drafts.jitterCvThreshold}
              onChange={(e) =>
                updateThreshold('jitterCvThreshold', e.target.value, (v) => (v > 0 ? v : null))
              }
              onBlur={() => resetDraft('jitterCvThreshold')}
              className="w-full rounded-lg border border-slate-300 px-2.5 py-1 text-xs text-slate-900"
            />
          </label>

          <label className="block space-y-1">
            <span className="text-xs text-slate-600">Flatline min samples</span>
            <input
              type="number"
              min="2"
              step="1"
              value={drafts.flatlineMinSamples}
              onChange={(e) =>
                updateThreshold('flatlineMinSamples', e.target.value, (v) => {
                  const rounded = Math.round(v);
                  return rounded >= 2 ? rounded : null;
                })
              }
              onBlur={() => resetDraft('flatlineMinSamples')}
              className="w-full rounded-lg border border-slate-300 px-2.5 py-1 text-xs text-slate-900"
            />
          </label>

          <label className="block space-y-1">
            <span className="text-xs text-slate-600">Flatline epsilon (±)</span>
            <input
              type="number"
              min="0"
              step="0.0001"
              value={drafts.flatlineEpsilon}
              onChange={(e) =>
                updateThreshold('flatlineEpsilon', e.target.value, (v) => (v >= 0 ? v : null))
              }
              onBlur={() => resetDraft('flatlineEpsilon')}
              className="w-full rounded-lg border border-slate-300 px-2.5 py-1 text-xs text-slate-900"
            />
          </label>

          <label className="block space-y-1">
            <span className="text-xs text-slate-600">Spike |Mz| threshold</span>
            <input
              type="number"
              min="2"
              step="0.5"
              value={drafts.spikeModifiedZThreshold}
              onChange={(e) =>
                updateThreshold('spikeModifiedZThreshold', e.target.value, (v) =>
                  v > 0 ? v : null,
                )
              }
              onBlur={() => resetDraft('spikeModifiedZThreshold')}
              className="w-full rounded-lg border border-slate-300 px-2.5 py-1 text-xs text-slate-900"
            />
          </label>

          <label className="block space-y-1">
            <span className="text-xs text-slate-600">Range min (optional)</span>
            <input
              type="number"
              step="any"
              placeholder="None"
              value={config.rangeMin ?? ''}
              onChange={(e) => {
                const raw = e.target.value.trim();
                const parsed = raw === '' ? null : Number(raw);
                onConfigChange({
                  ...config,
                  rangeMin: parsed !== null && Number.isFinite(parsed) ? parsed : null,
                });
              }}
              className="w-full rounded-lg border border-slate-300 px-2.5 py-1 text-xs text-slate-900 placeholder:text-slate-400"
            />
          </label>

          <label className="block space-y-1">
            <span className="text-xs text-slate-600">Range max (optional)</span>
            <input
              type="number"
              step="any"
              placeholder="None"
              value={config.rangeMax ?? ''}
              onChange={(e) => {
                const raw = e.target.value.trim();
                const parsed = raw === '' ? null : Number(raw);
                onConfigChange({
                  ...config,
                  rangeMax: parsed !== null && Number.isFinite(parsed) ? parsed : null,
                });
              }}
              className="w-full rounded-lg border border-slate-300 px-2.5 py-1 text-xs text-slate-900 placeholder:text-slate-400"
            />
          </label>
        </div>
      )}
    </section>
  );
}
