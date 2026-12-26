import type { Node } from '@willbooster/web-tree-sitter';

import type { SourceDiagnostic } from '../interpreter/diagnostics';
import { type TraceAnnotation, traceAnnotationsIn, type TraceOptions } from '../interpreter/traceAnnotations';
import { commentTokens, loadParser, parseSource } from '../interpreter/treeSitter';
import type { Program } from './ast';
import { fail } from './convertNodes';
import { ProgramConverter } from './programConverter';

// The Script goal matches how learners' files run: no `import`, and `await` is an ordinary name.
const parser = await loadParser('@willbooster/tree-sitter-javascript/tree-sitter-javascript_script.wasm');

const DEFINITION_TYPES = new Set(['function_expression', 'generator_function', 'class']);

/**
 * Parses a script, throwing a `CompileError` for invalid or unsupported syntax.
 *
 * @param trace Makes the statements that record steps report their rows, for a model program.
 */
export function parseJavaScript(source: string, trace?: TraceOptions): Program {
  return withJavaScriptSyntaxTree(source, (root) => {
    rejectDeclarationsInExpressions(root);
    return new ProgramConverter(source, trace).convert(root);
  });
}

/** Rejects expression statements that start with a declaration, such as `function () {}()`, which the grammar accepts. */
function rejectDeclarationsInExpressions(root: Node): void {
  for (const statement of root.descendantsOfType([
    'function_declaration',
    'generator_function_declaration',
    'class_declaration',
    'expression_statement',
  ])) {
    if (statement.type !== 'expression_statement') {
      if (!statement.childForFieldName('name'))
        fail(statement, '文として書く function や class には、名前が必要です。');
      continue;
    }
    const definition = leadingDefinition(statement);
    if (!definition) continue;
    if (!definition.childForFieldName('name'))
      fail(definition, '文として書く function や class には、名前が必要です。');
    let next = definition.nextSibling;
    while (next?.isExtra) next = next.nextSibling;
    fail(next ?? definition, '書き方に誤りがあります。');
  }
}

function leadingDefinition(statement: Node): Node | undefined {
  let first = statement;
  while (first.firstChild) first = first.firstChild;
  const { parent } = first;
  return parent && DEFINITION_TYPES.has(parent.type) ? parent : undefined;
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
  if (node?.text === '(' && node.previousNamedSibling?.type === 'variable_declarator')
    return [{ row: node.startPosition.row, message: '「)」が足りません。' }];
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
