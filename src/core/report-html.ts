import { buildQualityManifest } from './report-json';
import { formatBytes, formatDuration, formatHz } from '../shared/format';
import type { CheckStatus, FindingSeverity, InspectionReport } from './types';

function escapeHtml(value: string): string {
  return value
    .replaceAll('&', '&amp;')
    .replaceAll('<', '&lt;')
    .replaceAll('>', '&gt;')
    .replaceAll('"', '&quot;')
    .replaceAll("'", '&#39;');
}

function badgeLabel(status: CheckStatus, severity: FindingSeverity): string {
  if (status === 'pass') return 'Pass';
  if (status === 'not-assessed') return 'Not assessed';
  if (status === 'not-applicable') return 'N/A';
  if (severity === 'critical') return 'Critical';
  if (severity === 'moderate') return 'Moderate';
  if (severity === 'warning') return 'Warning';
  return 'Info';
}

function badgeClass(status: CheckStatus, severity: FindingSeverity): string {
  if (status === 'pass') return 'badge-pass';
  if (severity === 'critical') return 'badge-critical';
  if (severity === 'moderate') return 'badge-moderate';
  if (severity === 'warning') return 'badge-warning';
  return 'badge-info';
}

export function generateHtmlReport(report: InspectionReport): string {
  const manifest = buildQualityManifest(report);
  const issueCount = manifest.summary.flagged;
  const rowsHtml = report.findings
    .map((f) => {
      const examplesHtml =
        f.examples.length > 0
          ? `<ul class="examples">${f.examples.map((ex) => `<li>${escapeHtml(ex)}</li>`).join('')}</ul>`
          : '';
      const affectedHtml =
        f.affectedAnalyses.length > 0
          ? `<p class="meta"><strong>Affected analyses:</strong> ${escapeHtml(f.affectedAnalyses.join(', '))}</p>`
          : '';
      return `
        <article class="finding">
          <header class="finding-head">
            <div>
              <h3>${escapeHtml(f.ruleId)} · ${escapeHtml(f.title)}</h3>
              <span class="meta">${escapeHtml(f.category)} · ${escapeHtml(f.parameterBasis)}${f.count > 0 ? ` · ${f.count}` : ''}</span>
            </div>
            <span class="badge ${badgeClass(f.status, f.severity)}">${badgeLabel(f.status, f.severity)}</span>
          </header>
          <p class="summary">${escapeHtml(f.summary)}</p>
          <div class="grid-2">
            <div><strong>Why it matters</strong><p>${escapeHtml(f.whyItMatters)}</p></div>
            <div><strong>Detection method</strong><p>${escapeHtml(f.method)}</p></div>
          </div>
          <div class="grid-2" style="margin-top:8px;">
            <div><strong>Recommendation</strong><p>${escapeHtml(f.recommendation)}</p></div>
            <div><strong>Source</strong><p>${escapeHtml(f.evidenceSource)}</p></div>
          </div>
          ${affectedHtml}
          ${examplesHtml}
        </article>`;
    })
    .join('\n');

  return `<!doctype html>
<html lang="en">
<head>
  <meta charset="UTF-8" />
  <meta name="viewport" content="width=device-width, initial-scale=1.0" />
  <title>SignalCheck Report — ${escapeHtml(report.fileName)}</title>
  <style>
    :root { color-scheme: light; }
    * { box-sizing: border-box; }
    body {
      margin: 0;
      padding: 32px 20px;
      font-family: Inter, ui-sans-serif, system-ui, -apple-system, "Segoe UI", Roboto, sans-serif;
      background: #f8fafc;
      color: #0f172a;
      line-height: 1.5;
    }
    .container { max-width: 900px; margin: 0 auto; }
    header.top {
      display: flex;
      justify-content: space-between;
      align-items: flex-start;
      gap: 16px;
      padding-bottom: 18px;
      border-bottom: 1px solid #e2e8f0;
    }
    h1 { margin: 0; font-size: 20px; }
    h2 { margin: 28px 0 12px; font-size: 15px; }
    h3 { margin: 0; font-size: 14px; }
    .sub { margin: 4px 0 0; font-size: 12px; color: #64748b; }
    .privacy {
      font-size: 11px;
      font-weight: 600;
      color: #065f46;
      background: #ecfdf5;
      border: 1px solid #a7f3d0;
      border-radius: 999px;
      padding: 4px 10px;
      white-space: nowrap;
    }
    .stats {
      display: grid;
      grid-template-columns: repeat(auto-fit, minmax(175px, 1fr));
      gap: 12px;
      margin-top: 20px;
    }
    .stat {
      background: #ffffff;
      border: 1px solid #e2e8f0;
      border-radius: 10px;
      padding: 12px 14px;
    }
    .stat .label { font-size: 11px; color: #64748b; }
    .stat .value { font-size: 17px; font-weight: 600; margin-top: 2px; }
    .stat .detail { font-size: 11px; color: #64748b; margin-top: 2px; }
    .finding {
      background: #ffffff;
      border: 1px solid #e2e8f0;
      border-radius: 10px;
      padding: 14px 16px;
      margin-bottom: 12px;
      break-inside: avoid;
    }
    .finding-head {
      display: flex;
      justify-content: space-between;
      align-items: flex-start;
      gap: 12px;
    }
    .meta { font-size: 11px; color: #64748b; text-transform: capitalize; }
    .badge {
      font-size: 11px;
      font-weight: 600;
      border-radius: 999px;
      padding: 2px 9px;
      white-space: nowrap;
    }
    .badge-pass { background: #d1fae5; color: #065f46; }
    .badge-info { background: #e0f2fe; color: #075985; }
    .badge-warning { background: #fef3c7; color: #92400e; }
    .badge-moderate { background: #ffedd5; color: #9a3412; }
    .badge-critical { background: #ffe4e6; color: #9f1239; }
    .summary { margin: 10px 0; font-size: 13px; color: #1e293b; }
    .grid-2 {
      display: grid;
      grid-template-columns: 1fr 1fr;
      gap: 12px;
      font-size: 12px;
      color: #475569;
    }
    .grid-2 p { margin: 3px 0 0; }
    .examples {
      margin: 10px 0 0;
      padding-left: 18px;
      font-size: 12px;
      color: #475569;
    }
    footer {
      margin-top: 28px;
      padding-top: 14px;
      border-top: 1px solid #e2e8f0;
      font-size: 11px;
      color: #64748b;
    }
    @media (max-width: 640px) {
      .grid-2 { grid-template-columns: 1fr; }
      header.top { flex-direction: column; }
    }
    @media print {
      body { background: #ffffff; padding: 0; }
    }
  </style>
</head>
<body>
  <div class="container">
    <header class="top">
      <div>
        <h1>SignalCheck — Data Quality Report</h1>
        <p class="sub">
          File: <strong>${escapeHtml(report.fileName)}</strong> (${formatBytes(report.fileSizeBytes)}) ·
          Generated ${escapeHtml(report.inspectedAtIso)}
        </p>
      </div>
      <span class="privacy">Generated locally · no uploads</span>
    </header>

    <section class="stats">
      <div class="stat">
        <div class="label">Duration</div>
        <div class="value">${escapeHtml(formatDuration(report.durationMs))}</div>
        <div class="detail">${report.validTimestampRows.toLocaleString()} / ${report.totalRows.toLocaleString()} valid rows</div>
      </div>
      <div class="stat">
        <div class="label">Sampling Rate</div>
        <div class="value">${escapeHtml(formatHz(report.sampling.estimatedHz))}</div>
        <div class="detail">${report.sampling.expectedHz ? `Expected: ${escapeHtml(formatHz(report.sampling.expectedHz))}` : 'Auto-estimated median'}</div>
      </div>
      <div class="stat">
        <div class="label">Interval (Δt)</div>
        <div class="value">${report.sampling.medianDeltaMs !== null ? `${report.sampling.medianDeltaMs.toFixed(1)} ms` : '—'}</div>
        <div class="detail">p95: ${report.sampling.p95DeltaMs !== null ? `${report.sampling.p95DeltaMs.toFixed(1)} ms` : '—'} · max: ${report.sampling.maxDeltaMs !== null ? `${report.sampling.maxDeltaMs.toFixed(1)} ms` : '—'}</div>
      </div>
      <div class="stat">
        <div class="label">Findings</div>
        <div class="value">${issueCount === 0 ? 'All clear' : `${issueCount} issue${issueCount === 1 ? '' : 's'}`}</div>
        <div class="detail">Channels: ${escapeHtml(report.channels.join(', '))}</div>
      </div>
    </section>

    <h2>Detailed Findings</h2>
    ${rowsHtml}

    <footer>
      <strong>Provenance:</strong> SignalCheck v${escapeHtml(manifest.appVersion)} (manifest schema ${escapeHtml(manifest.schemaVersion)}).
      Timestamp: <code>${escapeHtml(manifest.timestamp.column)}</code> (${escapeHtml(manifest.timestamp.format)}, origin=${escapeHtml(manifest.timestamp.origin)}, precision=${escapeHtml(manifest.timestamp.precision)})${manifest.timestamp.originTimestampRaw ? `, anchor=${escapeHtml(manifest.timestamp.originTimestampRaw)}` : ''}.
      Thresholds: gap &gt; ${report.config.gapFactor}× period, jitter CV &gt; ${report.config.jitterCvThreshold},
      flatline ≥ ${report.config.flatlineMinSamples} samples (±${report.config.flatlineEpsilon}),
      spike |Modified Z-score| &gt; ${report.config.spikeModifiedZThreshold}.
      Colors follow Okabe–Ito guidance: observed defects (#D55E00) are separated from heuristic warnings (#E69F00).
      SignalCheck inspects data without modifying the original CSV.
    </footer>
  </div>
</body>
</html>`;
}

export function downloadHtmlReport(report: InspectionReport): void {
  const html = generateHtmlReport(report);
  const blob = new Blob([html], { type: 'text/html;charset=utf-8' });
  const url = URL.createObjectURL(blob);
  const safeName = report.fileName.replace(/\.csv$/i, '').replace(/[^a-zA-Z0-9_-]+/g, '-');

  const anchor = document.createElement('a');
  anchor.href = url;
  anchor.download = `${safeName || 'signalcheck'}-quality-report.html`;
  document.body.appendChild(anchor);
  anchor.click();
  document.body.removeChild(anchor);
  URL.revokeObjectURL(url);
}
