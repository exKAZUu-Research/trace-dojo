import type { SqlDialectName } from '../../../sql/dialects';
import type { SqlExecution } from '../../../sql/execute';
import type { StepTable } from './columns';
import type { SqlStep } from './plan';

/** Two SELECTs that a set operation combines, with where their parts lie in the model answer. */
export interface SqlCompound {
  queries: [Span, Span];
  operator: Span;
}

interface Span {
  start: number;
  end: number;
}

const SET_OPERATORS = ['UNION', 'UNION ALL', 'INTERSECT', 'EXCEPT'] as const;
const ORACLE_SET_OPERATORS = ['UNION', 'UNION ALL', 'INTERSECT', 'MINUS'] as const;
export type SetOperator = (typeof SET_OPERATORS | typeof ORACLE_SET_OPERATORS)[number];

const SET_OPERATION = /\b(?:UNION|INTERSECT|EXCEPT|MINUS)\b/i;
const COMPOUND = /^\s*(SELECT\b[^;]*?)\s+(UNION\s+ALL|UNION|INTERSECT|EXCEPT|MINUS)\s+(SELECT\b[^;]*?)\s*;?\s*$/di;
/** Parts that apply to the combined result, or a third SELECT, which the steps do not show. */
const UNSHOWN = /\b(?:UNION|INTERSECT|EXCEPT|MINUS|ORDER\s+BY|LIMIT|OFFSET|FETCH)\b/i;

export function setOperatorsOf(dialect: SqlDialectName): readonly SetOperator[] {
  return dialect === 'oracle' ? ORACLE_SET_OPERATORS : SET_OPERATORS;
}

export function isCompound(answer: string): boolean {
  return /^\s*SELECT\b/i.test(answer) && SET_OPERATION.test(answer);
}

/** Reads two SELECTs that one set operation combines. */
export function parseCompound(answer: string): SqlCompound | undefined {
  const match = COMPOUND.exec(answer);
  if (!match?.indices || UNSHOWN.test(match[3])) return undefined;
  const span = (group: number): Span => {
    const [start, end] = match.indices?.[group] ?? [0, 0];
    return { start, end };
  };
  return { queries: [span(1), span(3)], operator: span(2) };
}

/** The result of the SQL, as the table of its set operation. */
export function combinedOf(execution: Extract<SqlExecution, { kind: 'executed' }>): StepTable {
  if (!execution.result) throw new Error('The SQL returned no result.');
  const { columns, rows } = execution.result;
  return { clause: 'setOperation', columns, rows: rows.map((cells) => ({ cells })) };
}

/** Whether the steps combine two SELECTs. */
export function isCompoundPlan(steps: readonly SqlStep[]): boolean {
  return steps.some(({ clause }) => clause === 'setOperation');
}
