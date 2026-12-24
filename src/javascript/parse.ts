import type { Node } from '@willbooster/web-tree-sitter';

import type { SourceDiagnostic } from '../interpreter/diagnostics';
import { type TraceAnnotation, traceAnnotationsIn, type TraceOptions } from '../interpreter/traceAnnotations';
import { commentTokens, loadParser, parseSource } from '../interpreter/treeSitter';
import type { Program } from './ast';
import { fail } from './convertNodes';
import { ProgramConverter } from './programConverter';

// The Script goal matches how learners' files run: no `import`, and `await` is an ordinary name.
const parser = await loadParser('@willbooster/tree-sitter-javascript/tree-sitter-javascript_script.wasm');

/**
 * Parses a script, throwing a `CompileError` for invalid or unsupported syntax.
 *
 * @param trace Makes the statements that record steps report their rows, for a model program.
 */
export function parseJavaScript(source: string, trace?: TraceOptions): Program {
  return withJavaScriptSyntaxTree(source, (root) => {
    rejectUnnamedDeclarations(root);
    return new ProgramConverter(source, trace).convert(root);
  });
}

/** Rejects expression statements that start like a declaration, such as `function () {}()`, which the grammar accepts. */
function rejectUnnamedDeclarations(root: Node): void {
  const statement = root.descendantsOfType('expression_statement').find(startsLikeDeclaration);
  if (statement) fail(statement, '文として書く function や class には、名前が必要です。');
}

function startsLikeDeclaration(statement: Node): boolean {
  let first = statement;
  while (first.firstChild) first = first.firstChild;
  if (first.type === 'async') return ['function_expression', 'generator_function'].includes(first.parent?.type ?? '');
  return first.type === 'function' || first.type === 'class';
}

/** The tree is alive only during the callback. */
export function withJavaScriptSyntaxTree<T>(source: string, convert: (root: Node) => T): T {
  return parseSource(parser, source, { identifier: '名前' }, convert, { locateErrors: scriptSyntaxErrors });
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
  const parent = node.parent;
  if (!parent) return false;
  if (['program', 'statement_block', 'switch_case', 'switch_default', 'else_clause'].includes(parent.type)) return true;
  if (parent.type === 'switch_body') {
    let clause = node.previousNamedSibling;
    while (clause?.type === 'comment') clause = clause.previousNamedSibling;
    return (
      (clause?.type === 'switch_case' || clause?.type === 'switch_default') &&
      clause.children.some((child) => child.type === ':' && !child.isMissing)
    );
  }
  if (!parent.type.endsWith('_statement')) return false;
  let next = node.nextNamedSibling;
  while (next?.type === 'comment') next = next.nextNamedSibling;
  return (
    next !== null &&
    (parent.childForFieldName('body')?.id === next.id || parent.childForFieldName('consequence')?.id === next.id)
  );
}
