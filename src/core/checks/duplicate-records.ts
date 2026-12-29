import type { Finding, ParsedCsvData } from '../types';

/**
 * Detects exact duplicate records across raw CSV rows without deleting any rows.
 * Distinct from duplicate-timestamp detection: two rows sharing a timestamp with
 * different sensor values are NOT flagged here.
 */
export function checkDuplicateRecords(csv: ParsedCsvData): Finding[] {
  const seen = new Map<string, number>();
  let duplicateCount = 0;
  const examples: string[] = [];

  for (let i = 0; i < csv.rows.length; i += 1) {
    const row = csv.rows[i];
    if (!row) continue;
    const rowNumber = csv.sourceRowNumbers[i] ?? i + 2;
    const key = row.join('\u001f');
    const firstSeenRow = seen.get(key);
    if (firstSeenRow !== undefined) {
      duplicateCount += 1;
      if (examples.length < 5) {
        examples.push(`Row ${rowNumber} is an exact copy of row ${firstSeenRow}`);
      }
    } else {
      seen.set(key, rowNumber);
    }
  }

  if (duplicateCount === 0) {
    return [];
  }

  return [
    {
      id: 'duplicate-records',
      ruleId: 'SC-CMP-003',
      category: 'completeness',
      status: 'flagged',
      severity: 'warning',
      title: 'Exact duplicate records detected',
      count: duplicateCount,
      summary: `Found ${duplicateCount} row(s) whose entire cell contents match an earlier row exactly. No rows were deleted.`,
      whyItMatters:
        'Duplicate records can result from buffered re-exports, concatenated files, or double writes and can bias counts, averages, and sampling rates.',
      method: 'Compared exact raw row tuples (delimiter-agnostic field key) across all parsed rows.',
      parameterBasis: 'validated',
      evidenceSource: 'TsQuality consistency dimension',
      affectedAnalyses: ['Sample counts', 'Summary statistics', 'ML train/test splits'],
      recommendation:
        'Confirm whether duplicate lines reflect legitimate repeated events or an export glitch before deduplicating downstream.',
      examples,
      regions: [],
    },
  ];
}
