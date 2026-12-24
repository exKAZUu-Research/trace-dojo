import type { Node } from '@willbooster/web-tree-sitter';

import type { SourceDiagnostic } from '../interpreter/diagnostics';
import { type TraceAnnotation, traceAnnotationsIn, type TraceOptions } from '../interpreter/traceAnnotations';
import { commentTokens, loadParser, parseSource, parseTree } from '../interpreter/treeSitter';
import type { Program } from './ast';
import { INVALID_TARGET_ERROR } from './expressionConverter';
import { ProgramConverter } from './programConverter';

// The Script goal matches how learners' files run: no `import`, and `await` is an ordinary name.
const parser = await loadParser('@willbooster/tree-sitter-javascript/tree-sitter-javascript_script.wasm');

/**
 * Parses a script, throwing a `CompileError` for invalid or unsupported syntax.
 *
 * @param trace Makes the statements that record steps report their rows, for a model program.
 */
export function parseJavaScript(source: string, trace?: TraceOptions): Program {
  return withJavaScriptSyntaxTree(source, (root) => new ProgramConverter(source, trace).convert(root));
}

/** The tree is alive only during the callback. */
export function withJavaScriptSyntaxTree<T>(source: string, convert: (root: Node) => T): T {
  return parseSource(parser, source, { identifier: '名前' }, convert, {
    locateErrors: (root, errors) => scriptSyntaxErrors(root, source, errors),
  });
}

/** The `// atomic` annotations of a script, read from its comment tokens. */
export function findJavaScriptTraceAnnotations(source: string): TraceAnnotation[] {
  return traceAnnotationsIn(commentTokens(parser, source).filter((comment) => comment.text.startsWith('//')));
}

function scriptSyntaxErrors(root: Node, source: string, errors: SourceDiagnostic[]): SourceDiagnostic[] {
  if (errors.length === 0) return errors;
  let node: Node | undefined = root;
  while (node && !node.isError) node = node.children.find((child) => child.hasError);
  const keyword = node?.firstChild?.text;
  if (node && (keyword === 'import' || keyword === 'export') && isStatementPosition(node)) {
    return [{ row: node.startPosition.row, message: 'import や export は、この採点環境では使えません。' }];
  }
  const target = assignedCallAtFault(root, source);
  return target ? [{ row: target.startPosition.row, message: INVALID_TARGET_ERROR }] : errors;
}

/** The first call that is assigned to, if the script would parse with names in place of such calls. */
function assignedCallAtFault(root: Node, source: string): Node | undefined {
  const calls = root.descendantsOfType('ERROR').flatMap((error) => assignedCall(error) ?? []);
  if (calls.length === 0 || calls.some((call) => call.hasError)) return undefined;
  let repaired = '';
  let copied = 0;
  for (const call of calls) {
    repaired += `${source.slice(copied, call.startIndex)}_`;
    copied = call.endIndex;
  }
  const tree = parseTree(parser, repaired + source.slice(copied));
  try {
    return tree.rootNode.hasError ? undefined : calls[0];
  } finally {
    tree.delete();
  }
}

/** The call that an assignment operator in an error node would assign to. */
function assignedCall(error: Node): Node | undefined {
  const [first, second] = error.children;
  if (first?.type === 'call_expression') return second?.type === '=' ? first : undefined;
  if (first?.type !== '=') return undefined;
  let target = error.previousSibling;
  // Only the `=` of `f() += 1` is in the error node.
  if (target && !target.isNamed && target.endIndex === first.startIndex) target = target.previousSibling;
  return target?.type === 'call_expression' ? target : undefined;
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
