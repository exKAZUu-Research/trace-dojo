import type { Node } from '@willbooster/web-tree-sitter';

import { CompileError, diagnosticIndex, type SourceDiagnostic, sourceDiagnostic } from '../interpreter/diagnostics';
import { type TraceAnnotation, traceAnnotationsIn } from '../interpreter/traceAnnotations';
import { collectSyntaxErrors, commentTokens, loadParser, parseSource, parseTree } from '../interpreter/treeSitter';
import type { File } from './ast';
import { Converter } from './convert';
import { decodeRuneLiteral, decodeStringLiteral } from './literals';

const parser = await loadParser('@willbooster/tree-sitter-go/tree-sitter-go.wasm');

/** Parses a source file, throwing a `CompileError` for invalid or unsupported syntax. */
export function parseGo(source: string): File {
  return parseSource(parser, source, MISSING_TOKEN_NAMES, (root) => new Converter().convertFile(root), {
    locateErrors: (root, errors) => locateNewlineErrors(root, literalEscapeErrors(root, source, errors)),
  });
}

function literalEscapeErrors(root: Node, source: string, errors: SourceDiagnostic[]): SourceDiagnostic[] {
  if (errors.length === 0) return errors;
  const node = firstErrorNode(root);
  if (!node || node.startPosition.row !== errors[0].row) return errors;
  const quoted = /"(?:[^"\\\r\n]|\\[^\r\n])*"|'(?:[^'\\\r\n]|\\[^\r\n])*'/y;
  for (const quote of [node, ...node.descendantsOfType(['"', 'ERROR'])]) {
    const offset = quote.startIndex;
    if (offset < quoted.lastIndex) continue;
    quoted.lastIndex = offset;
    const literal = quoted.exec(source)?.[0];
    if (!literal?.includes('\\')) continue;
    const decode = literal.startsWith("'") ? decodeRuneLiteral : decodeStringLiteral;
    decode(literal, (message) => {
      const earlier = offset > node.startIndex && hasEarlierError(source, offset, literal);
      return new CompileError(earlier ? errors : [{ row: quote.startPosition.row, message }]);
    });
  }
  return errors;
}

function firstErrorNode(root: Node): Node | undefined {
  let node: Node | undefined = root;
  while (node && !node.isError) node = node.children.find((child) => child.hasError);
  return node;
}

function hasEarlierError(source: string, offset: number, literal: string): boolean {
  const replacement = literal.startsWith("'") ? "'x'" : '""';
  const tree = parseTree(parser, source.slice(0, offset) + replacement + source.slice(offset + literal.length));
  try {
    const [first] = collectSyntaxErrors(tree.rootNode, MISSING_TOKEN_NAMES, true);
    return first !== undefined && (diagnosticIndex(first) ?? offset) < offset;
  } finally {
    tree.delete();
  }
}

const MISSING_TOKEN_NAMES = {
  identifier: '名前',
  type_identifier: '型の名前',
  field_identifier: '名前',
  package_identifier: 'パッケージの名前',
};

/** The `// atomic` annotations of a file, read from its line comments. */
export function findGoTraceAnnotations(source: string): TraceAnnotation[] {
  return traceAnnotationsIn(commentTokens(parser, source).filter((comment) => comment.text.startsWith('//')));
}

/** The tokens after which Go's lexer ends a statement at a newline. */
const SEMICOLON_TRIGGERS = new Set([
  'identifier',
  'field_identifier',
  'type_identifier',
  'package_identifier',
  'label_name',
  'blank_identifier',
  'int_literal',
  'float_literal',
  'imaginary_literal',
  'rune_literal',
  'true',
  'false',
  'nil',
  'iota',
  'break',
  'continue',
  'fallthrough',
  'return',
  '++',
  '--',
  ')',
  ']',
  '}',
]);

/** The constructs whose elements a semicolon separates, where a newline may end an element. */
const SEMICOLON_LISTS = new Set([
  'source_file',
  'block',
  'statement_list',
  'field_declaration_list',
  'interface_type',
  'import_spec_list',
  'import_declaration',
  'var_spec_list',
  'var_declaration',
  'const_declaration',
  'type_declaration',
  'expression_switch_statement',
  'type_switch_statement',
  'select_statement',
  'expression_case',
  'type_case',
  'default_case',
  'communication_case',
  'labeled_statement',
]);

const SWITCH_STATEMENTS = new Set(['expression_switch_statement', 'type_switch_statement', 'select_statement']);

/**
 * Finds newlines that Go's lexer turns into a semicolon where the grammar allows none, which tree-sitter's grammar,
 * lacking the lexer's rule, accepts: a `{` or `else` on the next line, or a list of arguments or elements whose line
 * ends without a comma.
 */
function locateNewlineErrors(root: Node, syntax: SourceDiagnostic[]): SourceDiagnostic[] {
  const { leaves, argumentEnds } = newlineTokens(root);
  const errors: SourceDiagnostic[] = [];
  for (let index = 0; index + 1 < leaves.length; index++) {
    const token = leaves[index];
    const next = leaves[index + 1];
    if (next.startPosition.row <= token.endPosition.row || !triggersSemicolon(token)) continue;
    if (syntax.length > 0 && (next.type !== '{' || token.endPosition.row > syntax[0].row)) continue;
    const container = commonAncestor(token, next);
    if (container && SEMICOLON_LISTS.has(container.type) && !beforeBody(container, next)) continue;
    errors.push({ row: token.endPosition.row, message: newlineMessage(next) });
    if (errors.length >= 5) break;
  }
  if (errors.length > 0) return errors;
  return syntax.map((error) => {
    const index = diagnosticIndex(error);
    const row = index === undefined ? undefined : argumentEnds.get(index);
    return row === undefined || index === undefined ? error : sourceDiagnostic(row, index, error.message);
  });
}

function newlineTokens(root: Node): { leaves: Node[]; argumentEnds: Map<number, number> } {
  // An invalid_expression can absorb the newline after an argument, so recovery starts at the next token.
  const argumentEnds = new Map<number, number>();
  const leaves: Node[] = [];
  const collect = (node: Node): void => {
    if (node.type === 'comment' || node.isMissing) return;
    // A string's content may hold newlines (raw strings), but only its closing quote ends a token.
    if (node.childCount === 0 || node.type.endsWith('string_literal') || node.type === 'rune_literal') {
      leaves.push(node);
      return;
    }
    for (const child of node.children) collect(child);
    const last = leaves.at(-1);
    if (node.type === 'invalid_expression' && last && last.endPosition.row < node.endPosition.row)
      argumentEnds.set(node.endIndex, last.endPosition.row);
  };
  collect(root);
  return { leaves, argumentEnds };
}

/** Whether a token lies in the header of a `switch` or `select`, before the `{` that opens the clauses. */
function beforeBody(container: Node, token: Node): boolean {
  if (!SWITCH_STATEMENTS.has(container.type)) return false;
  const brace = container.children.find((child) => child.type === '{');
  return brace !== undefined && token.startIndex <= brace.startIndex;
}

function triggersSemicolon(token: Node): boolean {
  if (token.type.endsWith('string_literal') || token.type === 'rune_literal') return true;
  return SEMICOLON_TRIGGERS.has(token.type);
}

function newlineMessage(next: Node): string {
  if (next.type === '{') return '{ は、前の行の終わりに書いてください（Go では行の終わりで文が終わります）。';
  if (next.type === 'else') return 'else は、前の } と同じ行に書いてください。';
  return '行の終わりに「,」が足りないか、式の途中で改行しています（Go では行の終わりで文が終わります）。';
}

function commonAncestor(a: Node, b: Node): Node | undefined {
  const ancestors = new Set<number>();
  for (let node: Node | null = a.parent; node; node = node.parent) ancestors.add(node.id);
  for (let node: Node | null = b.parent; node; node = node.parent) if (ancestors.has(node.id)) return node;
  return undefined;
}
