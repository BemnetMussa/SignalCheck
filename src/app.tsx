import { useMemo, useState } from 'react';
import { Activity, Download, RotateCcw, ShieldCheck } from 'lucide-react';
import { parseCsvFile, parseCsvString, profileColumns } from './core/csv-parser';
import { detectTimestampColumn } from './core/timestamp';
import {
  generateCleanAccelCsv,
  generateMessyAccelCsv,
  generateMessyHeartRateCsv,
} from './core/sample-data';
import { applySensorPreset } from './core/presets';
import { runInspection } from './core/run-inspection';
import { downloadHtmlReport } from './core/report-html';
import {
  DEFAULT_THRESHOLDS,
  type InspectionConfig,
  type ParsedCsvData,
  type RegionHighlight,
} from './core/types';
import { UploadPanel, type DemoDatasetKind } from './features/upload/upload-panel';
import { ConfigPanel } from './features/configure/config-panel';
import { SignalCharts, type FocusTarget } from './features/charts/signal-charts';
import { FindingsPanel } from './features/findings/findings-panel';

function buildInitialConfig(csv: ParsedCsvData): InspectionConfig {
  const profiles = profileColumns(csv.headers, csv.rows);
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
  const [config, setConfig] = useState<InspectionConfig | null>(null);
  const [focusTarget, setFocusTarget] = useState<FocusTarget | null>(null);
  const [isLoading, setIsLoading] = useState(false);
  const [error, setError] = useState<string | null>(null);

  const profiles = useMemo(
    () => (csv ? profileColumns(csv.headers, csv.rows) : []),
    [csv],
  );

  const report = useMemo(() => {
    if (!csv || !config) return null;
    if (config.channelIndices.length === 0) return null;
    return runInspection(csv, config);
  }, [csv, config]);

  const handleLoadParsed = (parsed: ParsedCsvData) => {
    const initialConfig = buildInitialConfig(parsed);
    setCsv(parsed);
    setConfig(initialConfig);
    setError(null);
  };

  const handleFileSelected = async (file: File) => {
    setIsLoading(true);
    setError(null);
    try {
      const parsed = await parseCsvFile(file);
      handleLoadParsed(parsed);
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Failed to parse CSV file.');
    } finally {
      setIsLoading(false);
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
        // Default to inspecting hr_bpm with the biometrics range bounds.
        initialConfig.channelIndices = [1];
      } else {
        initialConfig.expectedHz = 50;
      }
      setCsv(parsed);
      setConfig(initialConfig);
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Failed to load demo dataset.');
    } finally {
      setIsLoading(false);
    }
  };

  const handleReset = () => {
    setCsv(null);
    setConfig(null);
    setFocusTarget(null);
    setError(null);
  };

  return (
    <div className="min-h-screen bg-slate-50 text-slate-900">
      <header className="sticky top-0 z-10 border-b border-slate-200 bg-white/95 backdrop-blur">
        <div className="mx-auto flex max-w-6xl items-center justify-between gap-3 px-4 py-3.5 sm:px-6">
          <div className="flex items-center gap-2.5">
            <div className="flex h-8 w-8 items-center justify-center rounded-lg bg-slate-900 text-white">
              <Activity className="h-4 w-4" aria-hidden="true" />
            </div>
            <div>
              <h1 className="text-sm font-semibold tracking-tight text-slate-900">
                SignalCheck
              </h1>
              <p className="text-[11px] text-slate-500">
                Sensor Data Quality Inspector
              </p>
            </div>
          </div>

          <div className="flex items-center gap-2">
            <div className="hidden items-center gap-1.5 rounded-full border border-emerald-200 bg-emerald-50 px-3 py-1 text-xs font-medium text-emerald-800 sm:flex">
              <ShieldCheck className="h-3.5 w-3.5" aria-hidden="true" />
              <span>100% local · no uploads</span>
            </div>

            {report && config && config.timestampFormat !== 'unknown' && (
              <button
                type="button"
                onClick={() => downloadHtmlReport(report)}
                className="inline-flex items-center gap-1.5 rounded-lg bg-slate-900 px-3 py-1.5 text-xs font-medium text-white transition hover:bg-slate-800"
              >
                <Download className="h-3.5 w-3.5" aria-hidden="true" />
                Download report
              </button>
            )}

            {csv && (
              <button
                type="button"
                onClick={handleReset}
                className="inline-flex items-center gap-1.5 rounded-lg border border-slate-300 bg-white px-3 py-1.5 text-xs font-medium text-slate-700 transition hover:bg-slate-50"
              >
                <RotateCcw className="h-3.5 w-3.5" aria-hidden="true" />
                New CSV
              </button>
            )}
          </div>
        </div>
      </header>

      <main className="mx-auto max-w-6xl space-y-6 px-4 py-8 sm:px-6">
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
            />

            {csv.fileSizeBytes > 30 * 1024 * 1024 && (
              <div
                role="status"
                className="rounded-xl border border-amber-200 bg-amber-50 px-4 py-3 text-sm text-amber-900"
              >
                This CSV is over 30 MB. Inspection runs on the main browser thread, so
                re-configuring thresholds or zooming may feel slower than usual.
              </div>
            )}

            {config.timestampFormat === 'unknown' && (
              <div
                role="alert"
                className="rounded-xl border border-amber-200 bg-amber-50 px-4 py-3 text-sm text-amber-900"
              >
                Could not auto-detect the timestamp format. Choose the right format in the
                dropdown above to inspect timing and signals.
              </div>
            )}

            {report && config && config.timestampFormat !== 'unknown' && (
              <>
                <SignalCharts
                  report={report}
                  focusTarget={focusTarget}
                  onClearFocus={() => setFocusTarget(null)}
                />
                <FindingsPanel
                  key={`${report.fileName}-${report.channels.join(',')}`}
                  report={report}
                  onFocusRegion={(region: RegionHighlight) =>
                    setFocusTarget({ region, nonce: Date.now() })
                  }
                />
              </>
            )}
          </>
        )}
      </main>
    </div>
  );
}
