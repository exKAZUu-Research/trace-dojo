import type { SqlClause, SqlClauseTable, SqlTableContents } from '../../../sql/execute';
import type { SqlProblem } from '../types';
import {
  type ColumnId,
  columnIdsOf,
  columnSql,
  parseColumn,
  type SqlSource,
  type StepTable,
  stepTableOf,
} from './columns';
import { itemsEqual, parseItem, parseSelectItems, type SelectItem } from './selectItems';

/** A clause of the model answer whose table learners make. */
export interface SqlStep {
  clause: SqlClause;
  /** Where the clause lies in the model answer. */
  start: number;
  end: number;
  /** The table before the clause and the one it leaves, on the dataset that learners see. */
  before: StepTable;
  after: StepTable;
  /** The table that the clause leaves on each dataset. */
  expected: StepTable[];
}

/** How learners solve a problem one clause at a time, in the order SQL evaluates the clauses. */
export interface SqlStepPlan {
  /** The tables that the model answer reads. */
  sources: SqlSource[];
  steps: SqlStep[];
  /** The columns that the model answer's `SELECT` takes. */
  selected: SelectItem[];
  /** The columns that `ORDER BY` orders rows by although `SELECT` does not take them. */
  hiddenSortKeys: ColumnId[];
}

/** With one step, learners would answer the problem itself over again. */
const MIN_STEPS = 2;

/**
 * Plans the steps of a problem from the tables that the clauses of its model answer leave on each dataset, or returns
 * `undefined` when the answer is too short for steps or has a part that learners cannot make with the parts offered.
 */
export function planSteps(
  problem: SqlProblem,
  initialTables: readonly SqlTableContents[],
  traces: readonly (SqlClauseTable[] | undefined)[]
): SqlStepPlan | undefined {
  const { answer } = problem;
  const [shown] = traces;
  const from = shown?.find(({ clause }) => clause === 'from');
  const select = shown?.find(({ clause }) => clause === 'select');
  if (!shown || !from || !select || answer.trim().slice(0, -1).includes(';')) return undefined;

  const sources = parseSources(answer.slice(from.start, from.end), initialTables);
  if (!sources || !readsColumnsOf(from, sources)) return undefined;
  const selected = parseSelectItems(answer.slice(select.start, select.end), sources);
  if (!selected || (problem.kind === 'writeSql' && !canAssemble(problem, shown))) return undefined;
  const grouping = shown.find(({ clause }) => clause === 'groupBy');
  if (grouping && !groupsByColumns(answer.slice(grouping.start, grouping.end), sources)) return undefined;
  const ordering = shown.find(({ clause }) => clause === 'orderBy');
  const hiddenSortKeys = ordering
    ? parseHiddenSortKeys(answer.slice(ordering.start, ordering.end), sources, selected, select.columns)
    : [];
  if (!hiddenSortKeys) return undefined;

  const tables = traces.map((trace) => trace?.map((table) => stepTableOf(table, sources)) ?? []);
  const steps = shown.flatMap(({ clause, start, end }, index): SqlStep[] => {
    if (clause === 'from' && sources.length === 1) return [];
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
  return steps.length >= MIN_STEPS ? { sources, steps, selected, hiddenSortKeys } : undefined;
}

/** Reads the tables of a `FROM` clause, unless it reads a view, a query or a table twice. */
function parseSources(clause: string, tables: readonly SqlTableContents[]): SqlSource[] | undefined {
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

/** Whether learners can write the answer with the parts of `assembly.ts`, which have no subqueries, aliases or `DISTINCT`. */
function canAssemble({ answer, columnNames }: SqlProblem, clauses: readonly SqlClauseTable[]): boolean {
  return (
    !columnNames && answer.match(/\bSELECT\b/gi)?.length === 1 && clauses.every(({ clause }) => clause !== 'distinct')
  );
}
