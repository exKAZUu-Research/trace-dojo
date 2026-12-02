import type { Node } from '@willbooster/web-tree-sitter';

import type { SourceDiagnostic } from '../interpreter/diagnostics';
import { type TraceAnnotation, traceAnnotationsIn, type TraceOptions } from '../interpreter/traceAnnotations';
import { commentTokens, loadParser, parseSource } from '../interpreter/treeSitter';
import type { Program } from './ast';
import { ProgramConverter } from './programConverter';

// The Script goal matches how learners' files run: no `import`, and `await` is an ordinary name.
const parser = await loadParser('@willbooster/tree-sitter-javascript/tree-sitter-javascript_script.wasm');

/**
 * Parses a script, throwing a `CompileError` for invalid or unsupported syntax.
 *
 * @param trace Makes the statements that record steps report their rows, for a model program.
 */
export function parseJavaScript(source: string, trace?: TraceOptions): Program {
  return parseSource(
    parser,
    source,
    { identifier: '名前' },
    (root) => new ProgramConverter(source, trace).convert(root),
    { locateErrors: scriptSyntaxErrors }
  );
}

/** The `// atomic` annotations of a script, read from its comment tokens. */
export function findJavaScriptTraceAnnotations(source: string): TraceAnnotation[] {
  return traceAnnotationsIn(commentTokens(parser, source).filter((comment) => comment.text.startsWith('//')));
}

function scriptSyntaxErrors(root: Node, errors: SourceDiagnostic[]): SourceDiagnostic[] {
  if (errors.length === 0) return errors;
  let node: Node | undefined = root;
  while (node && !node.isError) node = node.children.find((child) => child.hasError);
  const keyword = node?.firstChild?.text;
  if (node && (keyword === 'import' || keyword === 'export') && isStatementPosition(node)) {
    return [{ row: node.startPosition.row, message: 'import や export は、この採点環境では使えません。' }];
  }
  return errors;
}

function isStatementPosition(node: Node): boolean {
  const parent = node.parent?.type;
  return (
    parent === 'program' ||
    parent === 'statement_block' ||
    parent === 'switch_case' ||
    parent === 'switch_default' ||
    node.nextNamedSibling?.type.endsWith('_statement') === true
  );
}
