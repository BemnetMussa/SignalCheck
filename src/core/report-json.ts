import type { InspectionReport } from './types';

export const MANIFEST_SCHEMA_VERSION = '1.0.0';
export const APP_VERSION = '0.1.0';

export interface QualityManifest {
  schemaVersion: string;
  appVersion: string;
  inspectedAtIso: string;
  file: {
    name: string;
    sizeBytes: number;
    totalRows: number;
    validTimestampRows: number;
    durationMs: number | null;
    channels: string[];
  };
  timestamp: {
    column: string;
    format: InspectionReport['timestampFormat'];
    origin: InspectionReport['timestampOrigin'];
    precision: InspectionReport['timestampPrecision'];
    /** Always serialized as a string to preserve BigInt epoch precision without Number rounding. */
    originTimestampRaw: string | null;
    originTimestampBigInt: string | null;
    droppedTimestampRows: number;
    wasReorderedForAnalysis: boolean;
  };
  parameters: InspectionReport['config'];
  sampling: InspectionReport['sampling'];
  summary: {
    totalFindings: number;
    flagged: number;
    passed: number;
    notAssessed: number;
    notApplicable: number;
    bySeverity: {
      critical: number;
      moderate: number;
      warning: number;
      info: number;
    };
  };
  findings: InspectionReport['findings'];
}

/**
 * Generates a deterministic, machine-readable JSON quality manifest.
 * Intentionally excludes raw sensor series and participant-identifying values.
 */
export function buildQualityManifest(report: InspectionReport): QualityManifest {
  const flagged = report.findings.filter((f) => f.status === 'flagged');
  const passed = report.findings.filter((f) => f.status === 'pass');
  const notAssessed = report.findings.filter((f) => f.status === 'not-assessed');
  const notApplicable = report.findings.filter((f) => f.status === 'not-applicable');

  return {
    schemaVersion: MANIFEST_SCHEMA_VERSION,
    appVersion: APP_VERSION,
    inspectedAtIso: report.inspectedAtIso,
    file: {
      name: report.fileName,
      sizeBytes: report.fileSizeBytes,
      totalRows: report.totalRows,
      validTimestampRows: report.validTimestampRows,
      durationMs: report.durationMs,
      channels: [...report.channels],
    },
    timestamp: {
      column: report.timestampColumn,
      format: report.timestampFormat,
      origin: report.timestampOrigin,
      precision: report.timestampPrecision,
      originTimestampRaw: report.originTimestampRaw,
      originTimestampBigInt:
        report.series.originTimestampBigInt !== null
          ? report.series.originTimestampBigInt.toString()
          : null,
      droppedTimestampRows: report.series.droppedTimestampRows,
      wasReorderedForAnalysis: report.series.wasReorderedForAnalysis,
    },
    parameters: { ...report.config, channelIndices: [...report.config.channelIndices] },
    sampling: { ...report.sampling },
    summary: {
      totalFindings: report.findings.length,
      flagged: flagged.length,
      passed: passed.length,
      notAssessed: notAssessed.length,
      notApplicable: notApplicable.length,
      bySeverity: {
        critical: flagged.filter((f) => f.severity === 'critical').length,
        moderate: flagged.filter((f) => f.severity === 'moderate').length,
        warning: flagged.filter((f) => f.severity === 'warning').length,
        info: flagged.filter((f) => f.severity === 'info').length,
      },
    },
    findings: report.findings,
  };
}

export function generateJsonManifest(report: InspectionReport): string {
  return JSON.stringify(buildQualityManifest(report), null, 2);
}

export function downloadJsonManifest(report: InspectionReport): void {
  const json = generateJsonManifest(report);
  const blob = new Blob([json], { type: 'application/json;charset=utf-8' });
  const url = URL.createObjectURL(blob);
  const safeName = report.fileName.replace(/\.csv$/i, '').replace(/[^a-zA-Z0-9_-]+/g, '-');

  const anchor = document.createElement('a');
  anchor.href = url;
  anchor.download = `${safeName || 'signalcheck'}-quality-manifest.json`;
  document.body.appendChild(anchor);
  anchor.click();
  document.body.removeChild(anchor);
  URL.revokeObjectURL(url);
}
