import { useMemo, useState } from 'react';
import { Activity, Download, FileJson, RotateCcw, ShieldCheck } from 'lucide-react';
import { parseCsvFile, parseCsvString, profileColumns } from './core/csv-parser';
import { detectTimestampColumn } from './core/timestamp';
import {
  generateCleanAccelCsv,
  generateMessyAccelCsv,
  generateMessyHeartRateCsv,
} from './core/sample-data';
import { applySensorPreset } from './core/presets';
import { runInspection } from './core/run-inspection';
import { computeContinuityPercent } from './core/signal-stats';
import { downloadHtmlReport } from './core/report-html';
import { downloadJsonManifest } from './core/report-json';
import { formatDuration, formatHz } from './shared/format';
import {
  DEFAULT_THRESHOLDS,
  type CsvParseOptions,
  type InspectionConfig,
  type ParsedCsvData,
  type RegionHighlight,
} from './core/types';
import { clampViewportRange, rangesNearlyEqual, type ViewportRangeMs } from './core/viewport';
import { UploadPanel, type DemoDatasetKind } from './features/upload/upload-panel';
import { ConfigPanel } from './features/configure/config-panel';
import { OverviewMinimap } from './features/charts/overview-minimap';
import { QualityTimeline } from './features/charts/quality-timeline';
import { SignalCharts, type FocusTarget } from './features/charts/signal-charts';
import { SamplingHistogram } from './features/charts/sampling-histogram';
import { FindingsPanel } from './features/findings/findings-panel';

type DashboardTab = 'overview' | 'sampling' | 'preview';

function buildInitialConfig(csv: ParsedCsvData): InspectionConfig {
  const profiles = profileColumns(
    csv.headers,
    csv.rows,
    500,
    csv.dialect.decimalSeparator,
  );
  const detectedTs = detectTimestampColumn(csv.headers, csv.rows);
  const timestampColumnIndex = detectedTs?.columnIndex ?? 0;
  const timestampFormat = detectedTs?.format ?? 'unknown';

  const numericChannels = profiles
    .filter((p) => p.index !== timestampColumnIndex && p.isLikelyNumeric)
    .map((p) => p.index);

  const fallbackChannels = profiles
    .filter((p) => p.index !== timestampColumnIndex)
    .slice(0, 3)
    .map((p) => p.index);

  return {
    timestampColumnIndex,
    timestampFormat,
    channelIndices: numericChannels.length > 0 ? numericChannels : fallbackChannels,
    expectedHz: null,
    ...DEFAULT_THRESHOLDS,
  };
}

export function App() {
  const [csv, setCsv] = useState<ParsedCsvData | null>(null);
  const [rawCsvText, setRawCsvText] = useState<string | null>(null);
  const [config, setConfig] = useState<InspectionConfig | null>(null);
  const [activeTab, setActiveTab] = useState<DashboardTab>('overview');
  const [viewRangeMs, setViewRangeMs] = useState<ViewportRangeMs | null>(null);
  const [focusTarget, setFocusTarget] = useState<FocusTarget | null>(null);
  const [isLoading, setIsLoading] = useState(false);
  const [error, setError] = useState<string | null>(null);

  const profiles = useMemo(
    () =>
      csv
        ? profileColumns(csv.headers, csv.rows, 500, csv.dialect.decimalSeparator)
        : [],
    [csv],
  );

  const report = useMemo(() => {
    if (!csv || !config) return null;
    if (config.channelIndices.length === 0) return null;
    return runInspection(csv, config);
  }, [csv, config]);

  const issueCount = useMemo(
    () => (report ? report.findings.filter((f) => f.status === 'flagged').length : 0),
    [report],
  );

  const continuityPct = useMemo(
    () =>
      report
        ? computeContinuityPercent(
            report.validTimestampRows,
            report.durationMs,
            report.sampling.expectedHz ?? report.sampling.estimatedHz,
          )
        : null,
    [report],
  );

  const handleLoadParsed = (parsed: ParsedCsvData, rawText: string) => {
    const initialConfig = buildInitialConfig(parsed);
    setRawCsvText(rawText);
    setCsv(parsed);
    setConfig(initialConfig);
    setActiveTab('overview');
    setViewRangeMs(null);
    setFocusTarget(null);
    setError(null);
  };

  const handleFileSelected = async (file: File) => {
    setIsLoading(true);
    setError(null);
    try {
      const { text, parsed } = await parseCsvFile(file);
      handleLoadParsed(parsed, text);
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Failed to parse CSV file.');
    } finally {
      setIsLoading(false);
    }
  };

  const handleDialectOverride = (options: CsvParseOptions) => {
    if (!rawCsvText || !csv) return;
    try {
      const reparsed = parseCsvString(rawCsvText, csv.fileName, csv.fileSizeBytes, options);
      const nextConfig = buildInitialConfig(reparsed);
      setCsv(reparsed);
      setConfig(nextConfig);
      setError(null);
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Failed to re-parse CSV with selected dialect.');
    }
  };

  const handleLoadDemo = (kind: DemoDatasetKind) => {
    setIsLoading(true);
    setError(null);
    try {
      const raw =
        kind === 'messy'
          ? generateMessyAccelCsv()
          : kind === 'heart-rate'
            ? generateMessyHeartRateCsv()
            : generateCleanAccelCsv();
      const fileName =
        kind === 'messy'
          ? 'messy-accel-50hz.csv'
          : kind === 'heart-rate'
            ? 'messy-heart-rate-1hz.csv'
            : 'clean-accel-50hz.csv';
      const parsed = parseCsvString(raw, fileName);
      let initialConfig = buildInitialConfig(parsed);
      if (kind === 'heart-rate') {
        initialConfig = applySensorPreset(initialConfig, 'biometrics');
        initialConfig.expectedHz = 1;
        initialConfig.channelIndices = [1];
      } else {
        initialConfig.expectedHz = 50;
      }
      setRawCsvText(raw);
      setCsv(parsed);
      setConfig(initialConfig);
      setActiveTab('overview');
      setViewRangeMs(null);
      setFocusTarget(null);
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Failed to load demo dataset.');
    } finally {
      setIsLoading(false);
    }
  };

  const handleReset = () => {
    setRawCsvText(null);
    setCsv(null);
    setConfig(null);
    setActiveTab('overview');
    setViewRangeMs(null);
    setFocusTarget(null);
    setError(null);
  };

  const handleViewportChange = (next: ViewportRangeMs | null) => {
    if (!next) {
      setViewRangeMs((prev) => (prev === null ? prev : null));
      return;
    }
    const fullMin = report?.series.timestampsMs[0];
    const fullMax = report?.series.timestampsMs[report.series.timestampsMs.length - 1];
    const clamped =
      fullMin !== undefined && fullMax !== undefined && fullMax > fullMin
        ? clampViewportRange(next, fullMin, fullMax)
        : next;
    setViewRangeMs((prev) => (rangesNearlyEqual(prev, clamped) ? prev : clamped));
  };

  const handleFocusRegion = (region: RegionHighlight) => {
    setActiveTab('overview');
    if (report) {
      const fullMin = report.series.timestampsMs[0] ?? 0;
      const fullMax = report.series.timestampsMs[report.series.timestampsMs.length - 1] ?? fullMin + 1000;
      const span = Math.max(500, region.endTimeMs - region.startTimeMs);
      const pad = Math.max(1000, span * 1.2);
      handleViewportChange([region.startTimeMs - pad, region.endTimeMs + pad]);
      if (fullMax <= fullMin) {
        setViewRangeMs(null);
      }
    }
    setFocusTarget({ region, nonce: Date.now() });
  };

  return (
    <div className="min-h-screen bg-slate-50 text-slate-900">
      <header className="sticky top-0 z-20 border-b border-slate-200 bg-white/95 backdrop-blur">
        <div className="mx-auto flex max-w-6xl items-center justify-between gap-3 px-4 py-2.5 sm:px-6">
          <div className="flex items-center gap-2.5">
            <div className="flex h-7 w-7 items-center justify-center rounded-md bg-slate-900 text-white">
              <Activity className="h-4 w-4" aria-hidden="true" />
            </div>
            <div className="flex items-baseline gap-2">
              <h1 className="text-sm font-semibold tracking-tight text-slate-900">
                SignalCheck
              </h1>
              <span className="hidden text-xs text-slate-500 sm:inline">
                Sensor CSV Quality Inspector
              </span>
            </div>
          </div>

          <div className="flex items-center gap-2">
            <div className="hidden items-center gap-1.5 rounded-full border border-emerald-200 bg-emerald-50 px-2.5 py-0.5 text-[11px] font-medium text-emerald-800 sm:flex">
              <ShieldCheck className="h-3 w-3" aria-hidden="true" />
              <span>100% local · no uploads</span>
            </div>

            {report && config && config.timestampFormat !== 'unknown' && (
              <>
                <button
                  type="button"
                  onClick={() => downloadJsonManifest(report)}
                  className="inline-flex items-center gap-1.5 rounded-lg border border-slate-300 bg-white px-2.5 py-1.5 text-xs font-medium text-slate-700 transition hover:bg-slate-50"
                >
                  <FileJson className="h-3.5 w-3.5" aria-hidden="true" />
                  JSON
                </button>
                <button
                  type="button"
                  onClick={() => downloadHtmlReport(report)}
                  className="inline-flex items-center gap-1.5 rounded-lg bg-slate-900 px-3 py-1.5 text-xs font-medium text-white transition hover:bg-slate-800"
                >
                  <Download className="h-3.5 w-3.5" aria-hidden="true" />
                  Report
                </button>
              </>
            )}

            {csv && (
              <button
                type="button"
                onClick={handleReset}
                className="inline-flex items-center gap-1.5 rounded-lg border border-slate-300 bg-white px-2.5 py-1.5 text-xs font-medium text-slate-700 transition hover:bg-slate-50"
              >
                <RotateCcw className="h-3.5 w-3.5" aria-hidden="true" />
                New
              </button>
            )}
          </div>
        </div>
      </header>

      <main className="mx-auto max-w-6xl space-y-4 px-4 py-5 sm:px-6">
        {!csv || !config ? (
          <UploadPanel
            isLoading={isLoading}
            error={error}
            onFileSelected={handleFileSelected}
            onLoadDemo={handleLoadDemo}
          />
        ) : (
          <>
            <ConfigPanel
              csv={csv}
              profiles={profiles}
              config={config}
              estimatedHz={report?.sampling.estimatedHz ?? null}
              onConfigChange={setConfig}
              onDialectOverride={handleDialectOverride}
            />

            {csv.fileSizeBytes > 30 * 1024 * 1024 && (
              <div
                role="status"
                className="rounded-lg border border-amber-200 bg-amber-50 px-3.5 py-2 text-xs text-amber-900"
              >
                This CSV is over 30 MB. Inspection runs on the main browser thread, so
                re-configuring thresholds or zooming may feel slower than usual.
              </div>
            )}

            {config.timestampFormat === 'unknown' && (
              <div
                role="alert"
                className="rounded-lg border border-amber-200 bg-amber-50 px-4 py-3 text-sm text-amber-900"
              >
                Could not auto-detect the timestamp format. Choose the right format in{' '}
                <strong>Edit settings</strong> above to inspect timing and signals.
              </div>
            )}

            {report && config.timestampFormat !== 'unknown' && (
              <>
                <div className="flex flex-wrap items-center justify-between gap-3 border-b border-slate-200">
                  <nav className="flex gap-1" aria-label="Inspection views">
                    {(
                      [
                        { id: 'overview', label: 'Overview' },
                        { id: 'sampling', label: 'Sampling (Δt)' },
                        { id: 'preview', label: 'Data preview' },
                      ] as const
                    ).map((tab) => {
                      const isActive = activeTab === tab.id;
                      return (
                        <button
                          key={tab.id}
                          type="button"
                          onClick={() => setActiveTab(tab.id)}
                          className={`border-b-2 px-3 py-2 text-xs font-medium transition ${
                            isActive
                              ? 'border-slate-900 text-slate-900'
                              : 'border-transparent text-slate-500 hover:text-slate-800'
                          }`}
                        >
                          {tab.label}
                        </button>
                      );
                    })}
                  </nav>

                  <div className="hidden items-center gap-4 pb-1.5 text-xs text-slate-600 md:flex">
                    <span>
                      <strong className="font-semibold text-slate-900">
                        {formatDuration(report.durationMs)}
                      </strong>{' '}
                      duration
                    </span>
                    <span>
                      <strong className="font-semibold text-slate-900">
                        {formatHz(report.sampling.estimatedHz)}
                      </strong>{' '}
                      measured
                    </span>
                    {continuityPct !== null && (
                      <span>
                        <strong className="font-semibold text-slate-900">
                          {continuityPct.toFixed(1)}%
                        </strong>{' '}
                        continuity
                      </span>
                    )}
                    <span>
                      <strong
                        className={`font-semibold ${
                          issueCount === 0 ? 'text-emerald-700' : 'text-amber-700'
                        }`}
                      >
                        {issueCount === 0 ? 'All clear' : `${issueCount} to review`}
                      </strong>
                    </span>
                  </div>
                </div>

                {activeTab === 'overview' && (
                  <div className="space-y-4">
                    <OverviewMinimap
                      report={report}
                      viewRangeMs={viewRangeMs}
                      onViewportChange={handleViewportChange}
                    />
                    <QualityTimeline
                      report={report}
                      onFocusRegion={handleFocusRegion}
                    />
                    <SignalCharts
                      report={report}
                      viewRangeMs={viewRangeMs}
                      onViewportChange={handleViewportChange}
                      focusTarget={focusTarget}
                      onClearFocus={() => setFocusTarget(null)}
                    />
                    <FindingsPanel
                      key={`${report.fileName}-${report.channels.join(',')}`}
                      report={report}
                      onFocusRegion={handleFocusRegion}
                    />
                  </div>
                )}

                {activeTab === 'sampling' && <SamplingHistogram report={report} />}

                {activeTab === 'preview' && (
                  <div className="overflow-x-auto rounded-xl border border-slate-200 bg-white shadow-sm">
                    <table className="min-w-full divide-y divide-slate-200 text-left text-xs">
                      <thead className="bg-slate-50 text-slate-600">
                        <tr>
                          <th className="px-3 py-2 font-medium text-slate-400">Row</th>
                          {csv.headers.map((header, idx) => {
                            const isTs = idx === config.timestampColumnIndex;
                            const isChannel = config.channelIndices.includes(idx);
                            return (
                              <th
                                key={header + idx}
                                className="whitespace-nowrap px-3 py-2 font-semibold"
                              >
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
                        {csv.rows.slice(0, 20).map((row, rowIdx) => (
                          <tr key={rowIdx}>
                            <td className="px-3 py-1.5 text-slate-400">
                              {csv.sourceRowNumbers[rowIdx] ?? rowIdx + 2}
                            </td>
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
                    <p className="border-t border-slate-100 bg-slate-50 px-3 py-2 text-[11px] text-slate-500">
                      Showing first {Math.min(20, csv.rows.length)} of{' '}
                      {csv.rowCount.toLocaleString()} raw rows (unmodified).
                    </p>
                  </div>
                )}
              </>
            )}
          </>
        )}
      </main>
    </div>
  );
}
