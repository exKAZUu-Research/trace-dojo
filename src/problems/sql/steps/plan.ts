import type { SqlClauseTable, SqlTableContents } from '../../../sql/execute';
import type { SqlProblem } from '../types';
import {
  type ColumnId,
  columnIdsOf,
  columnSql,
  parseColumn,
  type SqlSource,
  type SqlStepClause,
  type StepTable,
  stepTableOf,
} from './columns';
import type { NamedQueryKind } from './namedQuery';
import { selectRows } from './operations';
import { itemsEqual, parseItem, parseSelectItems, type SelectItem } from './selectItems';

/** A part of the model answer whose table learners make. */
export interface SqlStep {
  clause: SqlStepClause;
  /** Where the part lies in the model answer. */
  start: number;
  end: number;
  /** The table before the clause and the one it leaves, on the dataset that learners see. */
  before: StepTable;
  after: StepTable;
  /** The table that the clause leaves on each dataset. */
  expected: StepTable[];
  /** For a clause of the query that the SELECT reads, how the SELECT reads it; its steps come before the SELECT's. */
  part?: NamedQueryKind;
  /** For SQL of several queries, the query that the step belongs to. */
  query?: StepQuery;
  /** For the order of a window function's rows, the columns of the partitions, each of which it orders on its own. */
  partition?: ColumnId[];
}

/** The tables and the columns of one of the queries of SQL. */
export interface StepQuery extends Pick<SqlStepPlan, 'sources' | 'selected' | 'hiddenSortKeys'> {
  /** The tables that the query can read, when they are not only those before the SQL. */
  tables?: SqlTableContents[];
}

/** How learners solve a problem one part at a time, in the order SQL evaluates the parts. */
export interface SqlStepPlan {
  /** The tables that the model answer reads or changes. */
  sources: SqlSource[];
  steps: SqlStep[];
  /** The columns that the model answer's `SELECT` takes. */
  selected: SelectItem[];
  /**
   * For each column of the result, the name that it gets with `AS`, when the statement asks for names and the model
   * answer's column does not have its name already.
   */
  aliases?: (string | undefined)[];
  /** The columns that `ORDER BY` orders rows by although `SELECT` does not take them. */
  hiddenSortKeys: ColumnId[];
  /** The columns that the model answer's `SET` changes. */
  assigned: ColumnId[];
  /** How the model answer names a query that its SELECT reads, the name and the columns of the query. */
  named?: { kind: NamedQueryKind; name: string; columns: string[] };
}

/**
 * Why a problem has no steps, which its screen tells learners: `noTables` when its answer only creates tables or adds
 * rows, `oneStep` when one clause makes the whole answer, and `unsupported` when the answer has a part that learners
 * cannot make with the parts offered.
 */
export type SqlStepsAbsence = 'noTables' | 'oneStep' | 'unsupported';

/** With one step, learners would answer the problem itself over again. */
export const MIN_STEPS = 2;

/** Plans the steps of a problem from the tables that the clauses of its model answer leave on each dataset. */
export function planSteps(
  problem: SqlProblem,
  initialTables: readonly SqlTableContents[],
  traces: readonly (SqlClauseTable[] | undefined)[],
  minSteps = MIN_STEPS
): SqlStepPlan | SqlStepsAbsence {
  const { answer } = problem;
  const [shown] = traces;
  const from = shown?.find(({ clause }) => clause === 'from');
  const select = shown?.find(({ clause }) => clause === 'select');
  if (!shown || !from || !select || answer.trim().slice(0, -1).includes(';')) return 'unsupported';

  const sources = parseSources(answer.slice(from.start, from.end), initialTables);
  if (!sources) return 'unsupported';
  const clauses = shown.filter(({ clause }) => clause !== 'from' || sources.length > 1);
  if (clauses.length < minSteps) return 'oneStep';
  const parts = readParts(problem, shown, sources);
  if (!parts) return 'unsupported';
  const { selected, hiddenSortKeys } = parts;

  const tables = traces.map((trace) => trace?.map((table) => stepTableOf(table, sources)) ?? []);
  const steps = shown.flatMap(({ clause, start, end }, index): SqlStep[] => {
    if (!clauses.includes(shown[index])) return [];
    const [after] = tables.map((trace) => trace[index]);
    return [
      {
        clause,
        start,
        end,
        before: tables[0][index - 1] ?? after,
        after,
        expected: tables.map((trace) => trace[index]),
      },
    ];
  });
  // SQLite gives a column beside `MAX` the value of one row of the group, which learners could not pick from the group.
  const selecting = steps.find(({ clause }) => clause === 'select');
  if (
    selecting &&
    selectRows(selecting, selected)
      .flat()
      .some(({ kind }) => kind === 'ambiguous')
  )
    return 'unsupported';
  const aliases =
    problem.columnNames &&
    selected.map((item, index) => {
      const name = select.columns[index];
      return item.kind === 'column' && item.column.split('.')[1] === name ? undefined : name;
    });
  return { sources, steps, selected, aliases, hiddenSortKeys, assigned: [] };
}

/** Reads the parts of the model answer that learners make, or returns `undefined` when the parts offered cannot make one. */
function readParts(
  problem: SqlProblem,
  shown: readonly SqlClauseTable[],
  sources: readonly SqlSource[]
): Pick<SqlStepPlan, 'selected' | 'hiddenSortKeys'> | undefined {
  const { answer } = problem;
  const [from, select, grouping, ordering] = (['from', 'select', 'groupBy', 'orderBy'] as const).map((name) =>
    shown.find(({ clause }) => clause === name)
  );
  if (!from || !select || !readsColumnsOf(from, sources)) return undefined;
  const selected = parseSelectItems(answer.slice(select.start, select.end), sources);
  if (!selected || (problem.kind === 'writeSql' && !canAssemble(problem, shown, sources))) return undefined;
  if (grouping && !groupsByColumns(answer.slice(grouping.start, grouping.end), sources)) return undefined;
  const hiddenSortKeys = ordering
    ? parseHiddenSortKeys(answer.slice(ordering.start, ordering.end), sources, selected, select.columns)
    : [];
  return hiddenSortKeys && { selected, hiddenSortKeys };
}

/** Reads the tables of a `FROM` clause, unless it reads a view, a query or a table twice. */
export function parseSources(clause: string, tables: readonly SqlTableContents[]): SqlSource[] | undefined {
  if (clause.includes(',') || clause.includes('(')) return undefined;
  const sources = [
    ...clause.matchAll(
      /\b(?:FROM|JOIN)\s+(\w+)(?:\s+(?:AS\s+)?(?!(?:INNER|LEFT|RIGHT|FULL|CROSS|JOIN|ON|USING)\b)(\w+))?/gi
    ),
  ].map(([, name, alias = name]): SqlSource | undefined => {
    const table = tables.find((candidate) => candidate.name === name);
    return table && { alias, table: name, columns: table.columns };
  });
  if (sources.some((source) => source === undefined)) return undefined;
  const read = sources.filter((source) => source !== undefined);
  return new Set(read.map(({ table }) => table)).size === read.length ? read : undefined;
}

/** Whether `FROM` gives every column of its tables in order, which `USING`, for one, does not. */
function readsColumnsOf(from: SqlClauseTable, sources: readonly SqlSource[]): boolean {
  const columns = columnIdsOf(sources).map((id) => columnSql(id, sources));
  return JSON.stringify(columns) === JSON.stringify(from.columns);
}

function groupsByColumns(clause: string, sources: readonly SqlSource[]): boolean {
  return clause
    .replace(/^GROUP\s+BY\s+/i, '')
    .split(',')
    .every((column) => parseColumn(column.trim(), sources) !== undefined);
}

/** Reads the sort keys that the result lacks, or returns `undefined` when one of them is not a column of the tables. */
function parseHiddenSortKeys(
  clause: string,
  sources: readonly SqlSource[],
  selected: readonly SelectItem[],
  resultColumns: readonly string[]
): ColumnId[] | undefined {
  const keys = clause
    .replace(/^ORDER\s+BY\s+/i, '')
    .split(',')
    .map((key) => key.trim().replace(/\s+(?:ASC|DESC)$/i, ''))
    .filter((key) => !resultColumns.includes(key))
    .map((key) => parseItem(key, sources)?.[0])
    .filter((item) => !item || !selected.some((other) => itemsEqual(item, other)));
  const columns = keys.map((item) => (item?.kind === 'column' ? item.column : undefined));
  return columns.every((column) => column !== undefined) ? columns : undefined;
}

/**
 * Whether learners can write the answer with the parts of `assembly.ts`, which have no subqueries, `DISTINCT`, joins
 * on several conditions, `GLOB`, or conditions that compare two columns.
 */
function canAssemble(
  { answer }: SqlProblem,
  clauses: readonly SqlClauseTable[],
  sources: readonly SqlSource[]
): boolean {
  if (answer.match(/\bSELECT\b/gi)?.length !== 1) return false;
  return clauses.every(({ clause, start, end }) => {
    const sql = answer.slice(start, end);
    if (clause === 'from') return !/\bAND\b/i.test(sql);
    if (clause === 'where') return !/\bGLOB\b/i.test(sql) && !comparesWithColumn(sql, sources);
    return clause !== 'distinct';
  });
}

/** Whether a condition compares with a column rather than a value, as in `salary > average`. */
function comparesWithColumn(condition: string, sources: readonly SqlSource[]): boolean {
  return [...condition.matchAll(/[=<>]\s*([\w.]+)/g)].some(
    ([, operand]) => parseColumn(operand, sources) !== undefined
  );
}
