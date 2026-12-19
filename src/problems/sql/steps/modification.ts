import type { SqlExecution } from '../../../sql/execute';
import { type ColumnId, columnIdsOf, parseColumn, type SqlSource, type StepTable } from './columns';
import type { SqlStep } from './plan';

/** What learners who write a DELETE pick to do with the rows that its WHERE picks; only `DELETE` removes them. */
export const DELETE_STATEMENTS = ['DELETE', 'SELECT'] as const;
export type DeleteStatement = (typeof DELETE_STATEMENTS)[number];

/** An UPDATE or a DELETE of one table, with where its parts lie in the model answer. */
export interface SqlModification {
  kind: 'set' | 'delete';
  table: string;
  /** `UPDATE … SET …` or `DELETE FROM …`. */
  head: Span;
  where: Span;
}

interface Span {
  start: number;
  end: number;
}

type Executed = Extract<SqlExecution, { kind: 'executed' }>;

const MODIFICATION = /^\s*(?:UPDATE|DELETE)\b/i;
const UPDATE = /^\s*(UPDATE\s+(\w+)\s+SET\s+[^;]+?)(?:\s+(WHERE\s+[^;]+?))?\s*;?\s*$/di;
const DELETE = /^\s*(DELETE\s+FROM\s+(\w+))(?:\s+(WHERE\s+[^;]+?))?\s*;?\s*$/di;
/** Another table read, a subquery or returned rows, which the steps do not show. */
const UNSHOWN = /\b(?:FROM|SELECT|RETURNING)\b/i;
/** An assignment that the parts of `assembly.ts` make: a value, or a column computed with one. */
const ASSEMBLABLE_ASSIGNMENT = /^(\w+)\s*=\s*(?:(\w+)\s*[-+*/]\s*)?(?:-?\d+(?:\.\d+)?|'(?:[^']|'')*')$/;

export function isModification(answer: string): boolean {
  return MODIFICATION.test(answer);
}

/** Reads an UPDATE or a DELETE whose `WHERE` picks the rows; without `WHERE`, the statement is its only step. */
export function parseModification(answer: string): SqlModification | 'oneStep' | 'unsupported' {
  const match = UPDATE.exec(answer) ?? DELETE.exec(answer);
  if (!match?.indices) return 'unsupported';
  const [, head, table, where] = match;
  if (UNSHOWN.test(head.replace(/^DELETE\s+FROM\b/i, '')) || (where && UNSHOWN.test(where))) return 'unsupported';
  if (!where) return 'oneStep';
  const span = (group: number): Span => {
    const [start, end] = match.indices?.[group] ?? [0, 0];
    return { start, end };
  };
  return { kind: /^\s*UPDATE/i.test(answer) ? 'set' : 'delete', table, head: span(1), where: span(3) };
}

/**
 * Reads the columns that `SET` changes, or returns `undefined` when one is not a column of the table, or when learners
 * who write the SQL could not make an assignment with the parts offered.
 */
export function assignedColumnsOf(
  head: string,
  sources: readonly SqlSource[],
  assemblable: boolean
): ColumnId[] | undefined {
  const assignments = head
    .replace(/^UPDATE\s+\w+\s+SET\s+/i, '')
    .split(',')
    .map((assignment) => assignment.trim());
  if (assemblable && !assignments.every((assignment) => assemblableAssignment(assignment, sources))) return undefined;
  const columns = [...head.matchAll(/(?:\bSET|,)\s*(\w+)\s*=/gi)].map(([, name]) => parseColumn(name, sources));
  return columns.every((column) => column !== undefined) ? columns : undefined;
}

/** A SELECT that gives the rows of a table that a `WHERE` picks, whose clause trace marks the others removed. */
export function targetsQuery(table: string, where: string): string {
  return `SELECT * FROM ${table}\n${where};`;
}

/** The table before an UPDATE or a DELETE, with the rows that its `WHERE` picks marked, from a run of {@link targetsQuery}. */
export function targetsOf(execution: Executed, sources: readonly SqlSource[]): StepTable {
  const where = execution.clauses?.find(({ clause }) => clause === 'where');
  if (!where) throw new Error('The query of the targets has no WHERE clause.');
  return {
    clause: 'targets',
    columns: columnIdsOf(sources),
    rows: where.rows.map(({ cells, removed }) => (removed ? { cells } : { cells, targeted: true })),
  };
}

/** The table after an UPDATE or a DELETE, or the transaction around it, whose rows stay in their places. */
export function modifiedOf(
  execution: Executed,
  clause: 'set' | 'delete' | 'endTransaction',
  sources: readonly SqlSource[]
): StepTable {
  const [{ table: name }] = sources;
  const table = execution.tables.find((candidate) => candidate.name === name);
  if (!table) throw new Error(`The SQL left no table ${name}.`);
  return { clause, columns: columnIdsOf(sources), rows: table.rows.map((cells) => ({ cells })) };
}

/** Whether the steps change rows with `SET` or remove them, or `undefined` for the steps of a query. */
export function modificationKindOf(steps: readonly SqlStep[]): SqlModification['kind'] | undefined {
  for (const { clause } of steps) if (clause === 'set' || clause === 'delete') return clause;
  return undefined;
}

function assemblableAssignment(assignment: string, sources: readonly SqlSource[]): boolean {
  const match = ASSEMBLABLE_ASSIGNMENT.exec(assignment);
  if (!match) return false;
  const [, column, operand] = match;
  return [column, operand].every((name) => name === undefined || parseColumn(name, sources) !== undefined);
}
