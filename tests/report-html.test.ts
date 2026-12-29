import { describe, expect, it } from 'vitest';
import { parseCsvString } from '../src/core/csv-parser';
import { generateMessyAccelCsv } from '../src/core/sample-data';
import { runInspection } from '../src/core/run-inspection';
import { generateHtmlReport } from '../src/core/report-html';
import { DEFAULT_THRESHOLDS } from '../src/core/types';

describe('generateHtmlReport', () => {
  it('produces a self-contained HTML report with escaped metadata and findings', () => {
    const csv = parseCsvString(generateMessyAccelCsv(), 'messy<script>.csv');
    const report = runInspection(csv, {
      timestampColumnIndex: 0,
      timestampFormat: 'iso',
      channelIndices: [1, 2, 3],
      expectedHz: 50,
      ...DEFAULT_THRESHOLDS,
    });

    const html = generateHtmlReport(report);
    expect(html).toContain('<!doctype html>');
    expect(html).toContain('messy&lt;script&gt;.csv');
    expect(html).not.toContain('<script>');
    expect(html).toContain('Constant/flatlined segment(s) in acc_z');
    expect(html).toContain('Missing time intervals (gaps)');
    expect(html).toContain('manifest schema 1.0.0');
    expect(html).toContain('Okabe–Ito');
  });
});
