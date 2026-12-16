import { readFileSync, writeFileSync } from 'node:fs';

import { parse } from 'csv-parse/sync';
import { stringify } from 'csv-stringify/sync';
import iconv from 'iconv-lite';

export const studentIdColumn = '管理ID';

export interface CsvFormat {
  encoding: 'utf8' | 'shift_jis';
  lineEnding: '\n' | '\r\n';
}

export interface CsvFile {
  format: CsvFormat;
  rows: string[][];
}

/** Maps each normalized student ID to its row keyed by column name, keeping the first row of a duplicated ID. */
export type Roster = Map<string, Map<string, string>>;

export function loadRoster(csvPath: string): Roster {
  const [header = [], ...rows] = readCsvFile(csvPath).rows;
  const columns = header.map((column) => column.trim());
  const studentIdColumnIndex = columns.indexOf(studentIdColumn);
  if (studentIdColumnIndex === -1) {
    throw new Error(`No ${studentIdColumn} column found in ${csvPath}`);
  }

  const roster: Roster = new Map();
  for (const row of rows) {
    const studentId = normalizeStudentId(row[studentIdColumnIndex]);
    if (studentId && !roster.has(studentId)) {
      roster.set(studentId, new Map(columns.map((column, index) => [column, row[index] ?? ''])));
    }
  }

  if (roster.size === 0) {
    throw new Error(`No valid student IDs found in ${csvPath}`);
  }
  return roster;
}

export function normalizeStudentId(value: string | undefined): string {
  return value?.trim().toUpperCase() ?? '';
}

export function readCsvFile(csvPath: string): CsvFile {
  const bytes = readFileSync(csvPath);
  const { encoding, text } = decode(bytes);
  return {
    format: { encoding, lineEnding: text.includes('\r\n') ? '\r\n' : '\n' },
    rows: parse(text, { bom: true, skip_empty_lines: true }) as string[][],
  };
}

export function writeCsvFile(csvPath: string, rows: string[][], format: CsvFormat): void {
  const text = stringify(rows, { record_delimiter: format.lineEnding === '\r\n' ? 'windows' : 'unix' });
  // Windows-31J (cp932) is what Japanese systems emit as Shift_JIS and what `TextDecoder('shift_jis')` decodes.
  writeFileSync(csvPath, format.encoding === 'utf8' ? text : iconv.encode(text, 'cp932'));
}

function decode(bytes: Buffer): { encoding: CsvFormat['encoding']; text: string } {
  try {
    return { encoding: 'utf8', text: new TextDecoder('utf-8', { fatal: true }).decode(bytes) };
  } catch {
    return { encoding: 'shift_jis', text: new TextDecoder('shift_jis', { fatal: true }).decode(bytes) };
  }
}
