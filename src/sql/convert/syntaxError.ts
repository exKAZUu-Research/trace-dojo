import type { Span } from '../ast';

/** Rejects source that the converter cannot turn into a tree, located by its span. */
export class SqlSyntaxError extends Error {
  constructor(
    message: string,
    readonly span: Span
  ) {
    super(message);
    this.name = 'SqlSyntaxError';
  }
}
