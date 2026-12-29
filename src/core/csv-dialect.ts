import type {
  CsvDelimiter,
  CsvDialectInfo,
  CsvParseOptions,
  DecimalSeparator,
} from './types';

const CANDIDATE_DELIMITERS: CsvDelimiter[] = [',', ';', '\t'];
const DECIMAL_COMMA_PATTERN = /^[+-]?\d+,\d+$/;
const DECIMAL_DOT_PATTERN = /^[+-]?\d+\.\d+$/;
const PLAIN_INT_PATTERN = /^[+-]?\d+$/;

function splitLine(line: string, delimiter: CsvDelimiter): string[] {
  const fields: string[] = [];
  let current = '';
  let inQuotes = false;

  for (let i = 0; i < line.length; i += 1) {
    const ch = line[i]!;
    if (ch === '"') {
      if (inQuotes && line[i + 1] === '"') {
        current += '"';
        i += 1;
      } else {
        inQuotes = !inQuotes;
      }
    } else if (ch === delimiter && !inQuotes) {
      fields.push(current.trim());
      current = '';
    } else {
      current += ch;
    }
  }
  fields.push(current.trim());
  return fields;
}

function isCommentLine(line: string): boolean {
  const trimmed = line.trim();
  return trimmed.startsWith('#') || trimmed.startsWith('//');
}

function looksNumericWithDecimal(value: string, decimal: DecimalSeparator): boolean {
  const trimmed = value.trim();
  if (trimmed === '') return false;
  if (PLAIN_INT_PATTERN.test(trimmed)) return true;
  if (decimal === ',') return DECIMAL_COMMA_PATTERN.test(trimmed);
  return DECIMAL_DOT_PATTERN.test(trimmed);
}

/**
 * Finds the best delimiter by scoring rectangular consistency across non-comment lines.
 * Skips leading metadata preamble lines (single-column or comment lines before the table).
 */
export function detectCsvDialect(
  csvText: string,
  options: CsvParseOptions = {},
): {
  dialect: CsvDialectInfo;
  preambleLineNumbers: number[];
  preambleLines: string[];
  tableStartLineIndex: number;
} {
  const cleaned = csvText.replace(/^\uFEFF/, '');
  const rawLines = cleaned.split(/\r?\n/);
  const ambiguityReasons: string[] = [];

  // Score candidate delimiters over the first 40 non-empty, non-comment lines.
  const scoreDelimiter = (delim: CsvDelimiter) => {
    const counts: number[] = [];
    for (let i = 0; i < rawLines.length && counts.length < 40; i += 1) {
      const line = rawLines[i] ?? '';
      if (line.trim() === '' || isCommentLine(line)) continue;
      counts.push(splitLine(line, delim).length);
    }
    if (counts.length === 0) return { modeCount: 1, consistency: 0, score: 0 };

    // Find modal column count > 1 (preferring lines from the bottom of the sample so short preambles don't dominate).
    const freq = new Map<number, number>();
    for (const c of counts) {
      if (c > 1) freq.set(c, (freq.get(c) ?? 0) + 1);
    }
    if (freq.size === 0) return { modeCount: 1, consistency: 0, score: 0 };

    let modeCount = 1;
    let modeFreq = 0;
    for (const [colCount, f] of freq.entries()) {
      if (f > modeFreq || (f === modeFreq && colCount > modeCount)) {
        modeCount = colCount;
        modeFreq = f;
      }
    }
    const consistency = modeFreq / counts.length;
    const score = modeFreq * Math.log2(modeCount + 1);
    return { modeCount, consistency, score };
  };

  let delimiter: CsvDelimiter = options.delimiter ?? ',';
  let expectedColumns = 1;

  if (!options.delimiter) {
    const scores = CANDIDATE_DELIMITERS.map((d) => ({ delim: d, ...scoreDelimiter(d) }));
    scores.sort((a, b) => b.score - a.score);
    const best = scores[0]!;
    const runnerUp = scores[1];
    delimiter = best.score > 0 ? best.delim : ',';
    expectedColumns = best.modeCount;

    if (best.score === 0) {
      ambiguityReasons.push('Could not confidently detect a multi-column delimiter.');
    } else if (runnerUp && runnerUp.score > 0 && runnerUp.score >= best.score * 0.85) {
      ambiguityReasons.push(
        `Delimiter is ambiguous between "${best.delim === '\t' ? 'tab' : best.delim}" and "${runnerUp.delim === '\t' ? 'tab' : runnerUp.delim}".`,
      );
    }
  } else {
    expectedColumns = scoreDelimiter(delimiter).modeCount;
  }

  // Identify preamble lines before the table starts.
  const preambleLineNumbers: number[] = [];
  const preambleLines: string[] = [];
  let tableStartLineIndex = 0;

  if (options.skipRows !== undefined && options.skipRows >= 0) {
    let skipped = 0;
    for (let i = 0; i < rawLines.length; i += 1) {
      if (skipped >= options.skipRows) {
        tableStartLineIndex = i;
        break;
      }
      preambleLineNumbers.push(i + 1);
      preambleLines.push(rawLines[i] ?? '');
      skipped += 1;
      tableStartLineIndex = i + 1;
    }
  } else {
    for (let i = 0; i < rawLines.length; i += 1) {
      const line = rawLines[i] ?? '';
      if (line.trim() === '') {
        continue;
      }
      if (isCommentLine(line)) {
        preambleLineNumbers.push(i + 1);
        preambleLines.push(line);
        tableStartLineIndex = i + 1;
        continue;
      }
      const cols = splitLine(line, delimiter).length;
      if (expectedColumns > 1 && cols < expectedColumns && preambleLines.length < 25) {
        // Likely a metadata preamble row (e.g., "Device: Pixel 8" or "Exported: 2026-10-12").
        preambleLineNumbers.push(i + 1);
        preambleLines.push(line);
        tableStartLineIndex = i + 1;
        continue;
      }
      tableStartLineIndex = i;
      break;
    }
  }

  // Sample rows from the detected table body for decimal-separator and header detection.
  const sampleTableRows: string[][] = [];
  for (let i = tableStartLineIndex; i < rawLines.length && sampleTableRows.length < 30; i += 1) {
    const line = rawLines[i] ?? '';
    if (line.trim() === '' || isCommentLine(line)) continue;
    sampleTableRows.push(splitLine(line, delimiter));
  }

  // Detect decimal separator carefully together with delimiter.
  let decimalSeparator: DecimalSeparator = options.decimalSeparator ?? '.';
  if (!options.decimalSeparator) {
    let commaMatches = 0;
    let dotMatches = 0;
    const dataRows = sampleTableRows.slice(1);
    for (const row of dataRows) {
      for (const cell of row) {
        if (DECIMAL_COMMA_PATTERN.test(cell)) commaMatches += 1;
        else if (DECIMAL_DOT_PATTERN.test(cell)) dotMatches += 1;
      }
    }

    if (delimiter === ',' && commaMatches > 0) {
      // Unquoted decimal commas inside a comma-delimited file would split columns — flag ambiguity.
      ambiguityReasons.push(
        'Detected comma-decimal values alongside a comma delimiter; confirm delimiter/decimal settings.',
      );
      decimalSeparator = '.';
    } else if (commaMatches > 0 && dotMatches === 0) {
      decimalSeparator = ',';
    } else if (commaMatches > 0 && dotMatches > 0) {
      decimalSeparator = commaMatches > dotMatches ? ',' : '.';
      ambiguityReasons.push(
        'Both decimal dots and decimal commas appeared in sample values; confirm decimal separator.',
      );
    } else {
      decimalSeparator = '.';
    }
  }

  // Detect whether the first table row is a header or raw data (headerless CSV).
  let hasHeader = options.hasHeader ?? true;
  if (options.hasHeader === undefined && sampleTableRows.length >= 2) {
    const firstRow = sampleTableRows[0] ?? [];
    const secondRow = sampleTableRows[1] ?? [];
    const firstNumericCount = firstRow.filter((cell) =>
      looksNumericWithDecimal(cell, decimalSeparator),
    ).length;
    const secondNumericCount = secondRow.filter((cell) =>
      looksNumericWithDecimal(cell, decimalSeparator),
    ).length;

    const firstAllNumericOrEmpty =
      firstRow.length > 0 &&
      firstRow.every((c) => c === '' || looksNumericWithDecimal(c, decimalSeparator));
    const firstMatchesNumericRatio =
      firstRow.length > 0 &&
      firstNumericCount / firstRow.length >= 0.7 &&
      secondNumericCount > 0;

    if (firstAllNumericOrEmpty || firstMatchesNumericRatio) {
      hasHeader = false;
      ambiguityReasons.push(
        'First row looks numeric; treated as headerless CSV (col_1, col_2, …). Confirm in Edit settings.',
      );
    }
  }

  return {
    dialect: {
      delimiter,
      decimalSeparator,
      hasHeader,
      preambleLineCount: preambleLines.length,
      isAmbiguous: ambiguityReasons.length > 0,
      ambiguityReasons,
    },
    preambleLineNumbers,
    preambleLines,
    tableStartLineIndex,
  };
}
