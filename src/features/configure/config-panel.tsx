import { useEffect, useState } from 'react';
import {
  AlertTriangle,
  ChevronDown,
  ChevronUp,
  FileSpreadsheet,
  SlidersHorizontal,
} from 'lucide-react';
import { detectTimestampFormat } from '../../core/timestamp';
import { applySensorPreset, SENSOR_PRESETS } from '../../core/presets';
import { formatBytes, formatHz } from '../../shared/format';
import type {
  ColumnProfile,
  CsvDelimiter,
  CsvParseOptions,
  DecimalSeparator,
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
  onDialectOverride?: (options: CsvParseOptions) => void;
}

const TIMESTAMP_FORMAT_LABELS: Record<TimestampFormat, string> = {
  iso: 'ISO 8601 date/time',
  'unix-s': 'Unix epoch (s)',
  'unix-ms': 'Unix epoch (ms)',
  'unix-us': 'Unix epoch (μs, BigInt)',
  'unix-ns': 'Unix epoch (ns, BigInt)',
  'elapsed-s': 'Elapsed seconds',
  'monotonic-ns': 'Monotonic clock (ns, BigInt)',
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
  onDialectOverride,
}: ConfigPanelProps) {
  const [isExpanded, setIsExpanded] = useState(
    config.timestampFormat === 'unknown' || csv.dialect.isAmbiguous,
  );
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

  const activePresetLabel =
    SENSOR_PRESETS.find((p) => p.id === config.presetId)?.label ?? 'Custom';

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
    <section className="rounded-xl border border-slate-200 bg-white px-4 py-2.5 shadow-sm">
      <div className="flex flex-wrap items-center justify-between gap-2">
        <div className="flex min-w-0 items-center gap-2 text-xs text-slate-600">
          <FileSpreadsheet className="h-4 w-4 shrink-0 text-slate-500" aria-hidden="true" />
          <span className="truncate font-semibold text-slate-900">{csv.fileName}</span>
          <span className="text-slate-300">·</span>
          <span className="shrink-0">{csv.rowCount.toLocaleString()} rows</span>
          <span className="hidden text-slate-300 sm:inline">·</span>
          <span className="hidden shrink-0 sm:inline">{formatBytes(csv.fileSizeBytes)}</span>
          <span className="hidden text-slate-300 md:inline">·</span>
          <span className="hidden shrink-0 md:inline">{activePresetLabel}</span>
          <span className="hidden text-slate-300 md:inline">·</span>
          <span className="hidden shrink-0 md:inline">{formatHz(estimatedHz)}</span>
          {csv.preambleLines.length > 0 && (
            <>
              <span className="hidden text-slate-300 lg:inline">·</span>
              <span className="hidden shrink-0 lg:inline">
                {csv.preambleLines.length} preamble line{csv.preambleLines.length === 1 ? '' : 's'} skipped
              </span>
            </>
          )}
        </div>

        <button
          type="button"
          onClick={() => setIsExpanded((prev) => !prev)}
          className="inline-flex items-center gap-1.5 rounded-lg border border-slate-200 px-2.5 py-1 text-xs font-medium text-slate-700 transition hover:bg-slate-50"
        >
          <SlidersHorizontal className="h-3.5 w-3.5" aria-hidden="true" />
          {isExpanded ? 'Hide settings' : 'Edit settings'}
          {isExpanded ? (
            <ChevronUp className="h-3.5 w-3.5" aria-hidden="true" />
          ) : (
            <ChevronDown className="h-3.5 w-3.5" aria-hidden="true" />
          )}
        </button>
      </div>

      {csv.warnings.length > 0 && (
        <div
          role="status"
          className="mt-2.5 rounded-lg border border-amber-200 bg-amber-50 px-3 py-2 text-xs text-amber-900"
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

      {isExpanded && (
        <div className="mt-3 space-y-4 border-t border-slate-100 pb-2 pt-3">
          {onDialectOverride && (
            <div className="grid gap-3 rounded-lg border border-slate-100 bg-slate-50/70 p-3 sm:grid-cols-3">
              <label className="block space-y-1">
                <span className="text-[11px] font-medium text-slate-600">CSV delimiter</span>
                <select
                  value={csv.dialect.delimiter}
                  onChange={(e) =>
                    onDialectOverride({
                      delimiter: e.target.value as CsvDelimiter,
                      decimalSeparator: csv.dialect.decimalSeparator,
                      hasHeader: csv.dialect.hasHeader,
                    })
                  }
                  className="w-full rounded-md border border-slate-300 bg-white px-2 py-1 text-xs text-slate-900"
                >
                  <option value=",">Comma (,)</option>
                  <option value=";">Semicolon (;)</option>
                  <option value={'\t'}>Tab (\t)</option>
                </select>
              </label>

              <label className="block space-y-1">
                <span className="text-[11px] font-medium text-slate-600">Decimal separator</span>
                <select
                  value={csv.dialect.decimalSeparator}
                  onChange={(e) =>
                    onDialectOverride({
                      delimiter: csv.dialect.delimiter,
                      decimalSeparator: e.target.value as DecimalSeparator,
                      hasHeader: csv.dialect.hasHeader,
                    })
                  }
                  className="w-full rounded-md border border-slate-300 bg-white px-2 py-1 text-xs text-slate-900"
                >
                  <option value=".">Dot (.)</option>
                  <option value=",">Comma (,)</option>
                </select>
              </label>

              <label className="block space-y-1">
                <span className="text-[11px] font-medium text-slate-600">Header row</span>
                <select
                  value={csv.dialect.hasHeader ? 'yes' : 'no'}
                  onChange={(e) =>
                    onDialectOverride({
                      delimiter: csv.dialect.delimiter,
                      decimalSeparator: csv.dialect.decimalSeparator,
                      hasHeader: e.target.value === 'yes',
                    })
                  }
                  className="w-full rounded-md border border-slate-300 bg-white px-2 py-1 text-xs text-slate-900"
                >
                  <option value="yes">First row is header</option>
                  <option value="no">Headerless (col_1, col_2…)</option>
                </select>
              </label>
            </div>
          )}

          <div className="grid gap-3 md:grid-cols-2 lg:grid-cols-4">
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
                <span className="font-normal text-slate-400">optional</span>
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
                    expectedHz:
                      parsed !== null && Number.isFinite(parsed) && parsed > 0 ? parsed : null,
                  });
                }}
                className="w-full rounded-lg border border-slate-300 bg-white px-2.5 py-1.5 text-sm text-slate-900 placeholder:text-slate-400 focus:border-sky-500 focus:outline-none focus:ring-2 focus:ring-sky-500/20"
              />
            </label>
          </div>

          <div className="space-y-1.5">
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

          <div className="grid gap-3 border-t border-slate-100 pt-3 sm:grid-cols-2 lg:grid-cols-7">
            <label className="block space-y-1">
              <span className="text-xs text-slate-600">Gap factor</span>
              <input
                type="number"
                min="1.1"
                step="0.5"
                value={drafts.gapFactor}
                onChange={(e) =>
                  updateThreshold('gapFactor', e.target.value, (v) => (v > 1 ? v : null))
                }
                onBlur={() => resetDraft('gapFactor')}
                className="w-full rounded-lg border border-slate-300 px-2 py-1 text-xs text-slate-900"
              />
            </label>

            <label className="block space-y-1">
              <span className="text-xs text-slate-600">Jitter CV</span>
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
                className="w-full rounded-lg border border-slate-300 px-2 py-1 text-xs text-slate-900"
              />
            </label>

            <label className="block space-y-1">
              <span className="text-xs text-slate-600">Flatline N</span>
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
                className="w-full rounded-lg border border-slate-300 px-2 py-1 text-xs text-slate-900"
              />
            </label>

            <label className="block space-y-1">
              <span className="text-xs text-slate-600">Flatline ±ε</span>
              <input
                type="number"
                min="0"
                step="0.0001"
                value={drafts.flatlineEpsilon}
                onChange={(e) =>
                  updateThreshold('flatlineEpsilon', e.target.value, (v) => (v >= 0 ? v : null))
                }
                onBlur={() => resetDraft('flatlineEpsilon')}
                className="w-full rounded-lg border border-slate-300 px-2 py-1 text-xs text-slate-900"
              />
            </label>

            <label className="block space-y-1">
              <span className="text-xs text-slate-600">Spike |Mz|</span>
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
                className="w-full rounded-lg border border-slate-300 px-2 py-1 text-xs text-slate-900"
              />
            </label>

            <label className="block space-y-1">
              <span className="text-xs text-slate-600">Range min</span>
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
                className="w-full rounded-lg border border-slate-300 px-2 py-1 text-xs text-slate-900 placeholder:text-slate-400"
              />
            </label>

            <label className="block space-y-1">
              <span className="text-xs text-slate-600">Range max</span>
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
                className="w-full rounded-lg border border-slate-300 px-2 py-1 text-xs text-slate-900 placeholder:text-slate-400"
              />
            </label>
          </div>
        </div>
      )}
    </section>
  );
}
