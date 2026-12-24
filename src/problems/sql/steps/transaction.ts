export const TRANSACTION_ENDS = ['COMMIT', 'ROLLBACK'] as const;
export type TransactionEnd = (typeof TRANSACTION_ENDS)[number];

/** An UPDATE or a DELETE in a transaction, and a SELECT after it, with where they lie in the model answer. */
export interface SqlTransaction {
  statement: Span;
  /** `COMMIT` or `ROLLBACK`. */
  end: Span;
  /** Where the SELECT after the transaction starts, if there is one. */
  mainStart?: number;
}

interface Span {
  start: number;
  end: number;
}

const TRANSACTION =
  /^\s*BEGIN\s*;\s*((?:UPDATE|DELETE)\b[^;]*?)\s*;\s*(COMMIT|ROLLBACK)\s*;\s*(SELECT\b[^;]*?)?\s*;?\s*$/di;

export function isTransaction(answer: string): boolean {
  return /^\s*BEGIN\b/i.test(answer);
}

/** Reads a transaction of one UPDATE or DELETE, which a SELECT may follow. */
export function parseTransaction(answer: string): SqlTransaction | undefined {
  const indices = TRANSACTION.exec(answer)?.indices;
  if (!indices?.[1] || !indices[2]) return undefined;
  return { statement: spanOf(indices[1]), end: spanOf(indices[2]), mainStart: indices[3]?.[0] };
}

function spanOf([start, end]: [number, number]): Span {
  return { start, end };
}
