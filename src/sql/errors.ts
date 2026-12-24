import type { Span } from './ast';

/**
 * An error a statement raises while it runs, such as a missing table or a broken constraint, which ends the run as a
 * database ends the script that issued the statement.
 */
export class SqlRuntimeError extends Error {
  constructor(
    message: string,
    /** Where in the source the error lies, when a part of the statement causes it. */
    readonly span?: Span
  ) {
    super(message);
    this.name = 'SqlRuntimeError';
  }
}

/** Rejects a construct that the dialect has but this runtime does not implement. */
export function unsupported(what: string, span?: Span): SqlRuntimeError {
  return new SqlRuntimeError(`${what}は、この採点環境では使えません。`, span);
}
