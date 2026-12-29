import Papa from 'papaparse';
import { detectCsvDialect } from './csv-dialect';
import { parseNumericValue } from './timestamp';
import type {
  ColumnProfile,
  CsvParseOptions,
  DecimalSeparator,
  ParsedCsvData,
} from './types';

export function parseCsvString(
  csvText: string,
  fileName: string,
  fileSizeBytes = new Blob([csvText]).size,
  options: CsvParseOptions = {},
): ParsedCsvData {
  const cleanedText = csvText.replace(/^\uFEFF/, '');
  const rawLines = cleanedText.split(/\r?\n/);
  const hasAnyContent = rawLines.some((line) => line.trim() !== '');
  if (!hasAnyContent) {
    throw new Error('CSV file is empty.');
  }

  const { dialect, preambleLines, tableStartLineIndex } = detectCsvDialect(
    cleanedText,
    options,
  );

  // Build table text starting at tableStartLineIndex while tracking exact 1-based source line numbers.
  const tableLines: string[] = [];
  const lineNumberMap: number[] = [];
  for (let i = tableStartLineIndex; i < rawLines.length; i += 1) {
    const line = rawLines[i] ?? '';
    if (line.trim() === '' || line.trim().startsWith('#') || line.trim().startsWith('//')) {
      continue;
    }
    tableLines.push(line);
    lineNumberMap.push(i + 1); // 1-based source line number
  }

  if (tableLines.length === 0) {
    throw new Error('CSV file contains metadata/comments but no table rows.');
  }

  const result = Papa.parse<string[]>(tableLines.join('\n'), {
    delimiter: dialect.delimiter,
    skipEmptyLines: false,
    dynamicTyping: false,
  });

  const warnings: string[] = [...dialect.ambiguityReasons];
  for (const error of result.errors) {
    const originalLine =
      error.row !== undefined ? lineNumberMap[error.row] : undefined;
    if (originalLine !== undefined) {
      warnings.push(`Row ${originalLine}: ${error.message}`);
    } else {
      warnings.push(error.message);
    }
  }

  const allRows = result.data;
  if (allRows.length === 0) {
    throw new Error('CSV file is empty.');
  }

  const firstRow = allRows[0] ?? [];
  if (firstRow.length === 0) {
    throw new Error('CSV header row is missing.');
  }

  let headers: string[];
  let dataStartIdx: number;

  if (dialect.hasHeader) {
    headers = firstRow.map((h, idx) => {
      const trimmed = h.trim();
      return trimmed === '' ? `column_${idx + 1}` : trimmed;
    });
    dataStartIdx = 1;
  } else {
    headers = firstRow.map((_, idx) => `col_${idx + 1}`);
    dataStartIdx = 0;
  }

  const rows: string[][] = [];
  const sourceRowNumbers: number[] = [];
  let raggedRowCount = 0;

  for (let i = dataStartIdx; i < allRows.length; i += 1) {
    const rawRow = allRows[i];
    if (!rawRow) continue;
    if (rawRow.length !== headers.length) {
      raggedRowCount += 1;
    }
    rows.push(headers.map((_, idx) => (rawRow[idx] ?? '').trim()));
    sourceRowNumbers.push(lineNumberMap[i] ?? tableStartLineIndex + i + 1);
  }

  if (raggedRowCount > 0) {
    warnings.push(
      `${raggedRowCount} row(s) had a different column count than the header (${headers.length} columns).`,
    );
  }

  if (rows.length === 0) {
    throw new Error('CSV file contains headers but no data rows.');
  }

  return {
    fileName,
    fileSizeBytes,
    headers,
    rows,
    sourceRowNumbers,
    preambleLines,
    dialect,
    rowCount: rows.length,
    warnings: warnings.slice(0, 12),
  };
}

export async function parseCsvFile(
  file: File,
  options: CsvParseOptions = {},
): Promise<{ text: string; parsed: ParsedCsvData }> {
  const text = await file.text();
  return {
    text,
    parsed: parseCsvString(text, file.name, file.size, options),
  };
}

export function profileColumns(
  headers: string[],
  rows: string[][],
  maxSampleRows = 500,
  decimalSeparator: DecimalSeparator = '.',
): ColumnProfile[] {
  const sampleRows = rows.slice(0, maxSampleRows);

  return headers.map((name, index) => {
    let nonEmptyCount = 0;
    let numericCount = 0;

    for (const row of sampleRows) {
      const value = row[index]?.trim() ?? '';
      if (value === '') continue;
      nonEmptyCount += 1;
      if (Number.isFinite(parseNumericValue(value, decimalSeparator))) {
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
