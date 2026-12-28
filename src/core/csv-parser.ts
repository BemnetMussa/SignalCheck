import Papa from 'papaparse';
import { parseNumericValue } from './timestamp';
import type { ColumnProfile, ParsedCsvData } from './types';

export function parseCsvString(
  csvText: string,
  fileName: string,
  fileSizeBytes = new Blob([csvText]).size,
): ParsedCsvData {
  const cleanedText = csvText.replace(/^\uFEFF/, '');
  const result = Papa.parse<string[]>(cleanedText, {
    skipEmptyLines: 'greedy',
    dynamicTyping: false,
  });

  const warnings: string[] = [];
  for (const error of result.errors) {
    if (error.row !== undefined) {
      warnings.push(`Row ${error.row + 1}: ${error.message}`);
    } else {
      warnings.push(error.message);
    }
  }

  const allRows = result.data;
  if (allRows.length === 0) {
    throw new Error('CSV file is empty.');
  }

  const headerRow = allRows[0];
  if (!headerRow || headerRow.length === 0) {
    throw new Error('CSV header row is missing.');
  }

  const headers = headerRow.map((h, idx) => {
    const trimmed = h.trim();
    return trimmed === '' ? `column_${idx + 1}` : trimmed;
  });

  const rows = allRows.slice(1).map((row) =>
    headers.map((_, idx) => (row[idx] ?? '').trim()),
  );

  if (rows.length === 0) {
    throw new Error('CSV file contains headers but no data rows.');
  }

  return {
    fileName,
    fileSizeBytes,
    headers,
    rows,
    rowCount: rows.length,
    warnings: warnings.slice(0, 10),
  };
}

export async function parseCsvFile(file: File): Promise<ParsedCsvData> {
  const text = await file.text();
  return parseCsvString(text, file.name, file.size);
}

export function profileColumns(
  headers: string[],
  rows: string[][],
  maxSampleRows = 500,
): ColumnProfile[] {
  const sampleRows = rows.slice(0, maxSampleRows);

  return headers.map((name, index) => {
    let nonEmptyCount = 0;
    let numericCount = 0;

    for (const row of sampleRows) {
      const value = row[index]?.trim() ?? '';
      if (value === '') continue;
      nonEmptyCount += 1;
      if (Number.isFinite(parseNumericValue(value))) {
        numericCount += 1;
      }
    }

    const numericRatio = nonEmptyCount > 0 ? numericCount / nonEmptyCount : 0;
    return {
      name,
      index,
      nonEmptyCount,
      numericCount,
      numericRatio,
      isLikelyNumeric: nonEmptyCount > 0 && numericRatio >= 0.7,
    };
  });
}
