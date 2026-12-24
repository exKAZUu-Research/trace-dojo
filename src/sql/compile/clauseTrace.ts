import type { Span } from '../ast';
import type { Row } from '../storage';
import type { SqlValue } from '../values';
import { type Frame, isVisible, type ScopeColumn } from './scope';

/** The clauses of a SELECT that a trace shows, in the order SQL evaluates them. */
export type SqlClause = 'from' | 'where' | 'groupBy' | 'having' | 'select' | 'distinct' | 'orderBy' | 'limit';

/** The table that a clause of the traced SELECT left, with the rows that the clause dropped kept and marked. */
export interface ClauseTable {
  clause: SqlClause;
  /** Where the clause's text lies in the statement's source, as offsets in UTF-16 code units. */
  start: number;
  end: number;
  columns: string[];
  rows: ClauseRow[];
}

export interface ClauseRow {
  values: readonly SqlValue[];
  /** The group of the row, counted from 0, from `GROUP BY` until `SELECT` makes one row of each group. */
  group?: number;
  /** Whether the clause dropped the row. */
  removed?: true;
}

/** The words that start each clause, which a clause's span takes in before the clause's first part. */
const CLAUSE_KEYWORDS: Record<SqlClause, RegExp> = {
  from: /\bFROM\s*$/i,
  where: /\bWHERE\s*$/i,
  groupBy: /\bGROUP\s+BY\s*$/i,
  having: /\bHAVING\s*$/i,
  select: /\bSELECT(?:\s+DISTINCT)?\s*$/i,
  distinct: /\bSELECT\s+DISTINCT\s*$/i,
  orderBy: /\bORDER\s+BY\s*$/i,
  limit: /\b(?:LIMIT|OFFSET|FETCH\s+(?:FIRST|NEXT))\s*$/i,
};
/** The words that end a `FETCH FIRST` clause after its count. */
const FETCH_END = /^\s*ROWS?\s+(?:ONLY|WITH\s+TIES)/i;

/** A part of a clause, `undefined` when the query leaves it out, such as the `OFFSET` of a `LIMIT`. */
type OptionalSpan = Span | undefined;
type ResultColumns = readonly { name: string }[];

/**
 * Records the tables that the clauses of a query's SELECT leave, when given a list to record them in; otherwise each
 * method only passes its rows on.
 */
export class ClauseRecorder {
  constructor(
    protected readonly tables: ClauseTable[] | undefined,
    protected readonly source: string
  ) {}

  /** A recorder of the same SELECT that also records the rows of its `FROM`, which have these columns. */
  withSource(columns: readonly ScopeColumn[]): SelectRecorder {
    return new SelectRecorder(this.tables, this.source, columns);
  }

  selected(spans: readonly OptionalSpan[], columns: ResultColumns, outputs: readonly { row: Row }[]): void {
    this.recordOutputs('select', spans, columns, () => outputs.map(({ row }) => row));
  }

  distinct<T extends { row: Row }>(
    spans: readonly OptionalSpan[],
    columns: ResultColumns,
    outputs: readonly T[],
    kept: T[]
  ): T[] {
    this.recordOutputs(
      'distinct',
      spans,
      columns,
      () => outputs.map(({ row }) => row),
      () => kept.map(({ row }) => row)
    );
    return kept;
  }

  ordered(spans: readonly OptionalSpan[], columns: ResultColumns, rows: Row[]): Row[] {
    this.recordOutputs('orderBy', spans, columns, () => rows);
    return rows;
  }

  limited(spans: readonly OptionalSpan[], columns: ResultColumns, rows: readonly Row[], kept: Row[]): Row[] {
    this.recordOutputs(
      'limit',
      spans,
      columns,
      () => rows,
      () => kept
    );
    return kept;
  }

  protected record(
    clause: SqlClause,
    spans: readonly OptionalSpan[],
    columns: string[],
    rows: () => ClauseRow[]
  ): void {
    this.tables?.push({ clause, ...clauseSpan(this.source, clause, spans), columns, rows: rows() });
  }

  /** Records rows of the result columns, marking those left out of `kept` as dropped; rows are told apart by identity. */
  private recordOutputs(
    clause: SqlClause,
    spans: readonly OptionalSpan[],
    columns: ResultColumns,
    rows: () => readonly Row[],
    kept?: () => readonly Row[]
  ): void {
    this.record(
      clause,
      spans,
      columns.map((column) => column.name),
      () => {
        const keptRows = kept && new Set(kept());
        return rows().map((values): ClauseRow => ({
          values,
          ...(keptRows && !keptRows.has(values) && { removed: true }),
        }));
      }
    );
  }
}

/** Records a SELECT's clauses, including those over the rows of its `FROM`. */
export class SelectRecorder extends ClauseRecorder {
  private readonly visible: number[];
  private readonly sourceColumns: string[];

  constructor(tables: ClauseTable[] | undefined, source: string, columns: readonly ScopeColumn[]) {
    super(tables, source);
    this.visible = columns.flatMap((column, index) => (isVisible(column, undefined) ? [index] : []));
    const qualified = new Set(this.visible.map((index) => columns[index].table)).size > 1;
    this.sourceColumns = this.visible.map((index) => {
      const { name, table } = columns[index];
      return qualified && table ? `${table}.${name}` : name;
    });
  }

  /** Records the rows of `FROM`, unless the SELECT has none. */
  from(spans: readonly OptionalSpan[], frames: readonly Frame[]): void {
    if (spans.length > 0) this.recordFrames('from', spans, frames);
  }

  filtered(
    clause: 'where' | 'having',
    spans: readonly OptionalSpan[],
    frames: readonly Frame[],
    kept: Frame[]
  ): Frame[] {
    this.recordFrames(clause, spans, frames, kept);
    return kept;
  }

  /** Records the groups of `GROUP BY`, unless the SELECT groups its rows only because it aggregates them. */
  grouped(spans: readonly OptionalSpan[], groups: Frame[]): Frame[] {
    if (spans.length > 0) this.recordFrames('groupBy', spans, groups);
    return groups;
  }

  /** Records frames, each one row or, once grouped, one group, marking those left out of `kept` as dropped. */
  private recordFrames(
    clause: SqlClause,
    spans: readonly OptionalSpan[],
    frames: readonly Frame[],
    kept?: readonly Frame[]
  ): void {
    const keptFrames = kept && new Set(kept);
    const grouped = frames.some((frame) => frame.group);
    this.record(clause, spans, this.sourceColumns, () =>
      frames.flatMap((frame, index) => {
        const removed = keptFrames && !keptFrames.has(frame);
        return (frame.group ?? [frame.row]).map((row): ClauseRow => ({
          values: this.visible.map((column) => row[column]),
          ...(grouped && { group: index }),
          ...(removed && { removed: true }),
        }));
      })
    );
  }
}

/** A recorder that records nothing, for the SELECTs that no trace covers. */
export const UNTRACED = new ClauseRecorder(undefined, '');

/** Where a clause lies in `source`: its parts, with the words that start it and, for `FETCH FIRST`, end it. */
function clauseSpan(source: string, clause: SqlClause, spans: readonly OptionalSpan[]): Span {
  const present = spans.filter((span) => span !== undefined);
  let start = Math.min(...present.map((span) => span.start));
  let end = Math.max(...present.map((span) => span.end));
  const keyword = CLAUSE_KEYWORDS[clause].exec(source.slice(0, start));
  if (keyword) start = keyword.index;
  if (clause === 'limit') end += FETCH_END.exec(source.slice(end))?.[0].length ?? 0;
  return { start, end };
}
