import type { Node } from '@willbooster/web-tree-sitter';

import type { SourceDiagnostic } from '../interpreter/diagnostics';
import { type TraceAnnotation, traceAnnotationsIn } from '../interpreter/traceAnnotations';
import { commentTokens, loadParser, parseSource, parseTree } from '../interpreter/treeSitter';
import type { CompilationUnit } from './ast';
import { Converter } from './convert';
import { unsupported } from './convertBase';

const parser = await loadParser('@willbooster/tree-sitter-c-sharp/tree-sitter-c_sharp.wasm');

/** Parses a C# source file, throwing a `CompileError` for invalid or unsupported syntax. */
export function parseCSharp(source: string, isLibrary = false): CompilationUnit {
  return parseSource(
    parser,
    maskWithCalls(source),
    MISSING_TOKEN_NAMES,
    (root) => {
      if (source.includes('#')) {
        const directives = root.tree.language.types.filter((type) => type?.startsWith('preproc_'));
        const [first] = root.descendantsOfType(directives);
        if (first) unsupported(first, 'プリプロセッサ ディレクティブ（`#region`・`#if` など）');
      }
      return new Converter(isLibrary, source).convertCompilationUnit(root);
    },
    {
      locateErrors: (root, errors) => roslynSyntaxErrors(root, errors, source),
      isBenignError: (node) =>
        node.isMissing && node.type === '!' && node.parent?.parent?.type === 'expression_statement',
    }
  );
}

// C# 14 permits calls named with in collections. The grammar reads them as C# 15 collection arguments.
// Keep offsets unchanged so the converter reads the original identifier from the source.
function maskWithCalls(source: string): string {
  if (!source.includes('with') || !source.includes('[')) return source;
  const tree = parseTree(parser, source);
  try {
    const parts: string[] = [];
    let start = 0;
    const tokens = leavesOf(tree.rootNode).filter((token) => token.type !== 'comment' && !token.isMissing);
    for (const [i, token] of tokens.entries()) {
      if (token.type !== 'with' || tokens[i + 1]?.type !== '(') continue;
      const before = tokens[i - 1]?.type;
      if (before !== '[' && before !== ',') continue;
      parts.push(source.slice(start, token.startIndex), '_ith');
      start = token.endIndex;
    }
    return start === 0 ? source : parts.join('') + source.slice(start);
  } finally {
    tree.delete();
  }
}

const MISSING_TOKEN_NAMES = { identifier: '識別子' };

/** Roslyn's codes and messages for the tokens a program may leave out. */
const MISSING_TOKENS: Record<string, string> = {
  ';': 'CS1002: ; が必要です',
  ')': 'CS1026: ) が必要です',
  '}': 'CS1513: } が必要です',
  '{': 'CS1514: { が必要です',
  ']': "CS1003: 構文エラーです。']' が必要です",
  '(': "CS1003: 構文エラーです。'(' が必要です",
  ',': "CS1003: 構文エラーです。',' が必要です",
  識別子: 'CS1001: 識別子がありません',
};

/**
 * Words the syntax errors as Roslyn does for the mistakes learners make most: a token left out, which tree-sitter
 * shows as a missing node or as an error spanning the next line, an unclosed parenthesis or brace, and an operator
 * without its operand.
 */
function roslynSyntaxErrors(root: Node, errors: SourceDiagnostic[], source: string): SourceDiagnostic[] {
  const strayElse = strayElseErrors(root);
  if (strayElse) return strayElse;
  const misplaced = misplacedKeywordError(root);
  if (misplaced) return [misplaced];
  const diagnostics: SourceDiagnostic[] = [];
  for (const diagnostic of errors) {
    const missing = /^「(.+)」が足りません。$/.exec(diagnostic.message);
    if (missing) {
      const token = missing[1] === ';' && endsDeclarationBeforeMore(root, diagnostic.row) ? ',' : missing[1];
      const message = MISSING_TOKENS[token] ?? `CS1003: 構文エラーです。'${token}' が必要です`;
      diagnostics.push({ row: diagnostic.row, message });
    }
  }
  for (const error of outermostErrors(root)) diagnostics.push(...roslynErrorsOf(root, error, source));
  return diagnostics.toSorted((a, b) => a.row - b.row);
}

const MODIFIERS = new Set([
  'public',
  'private',
  'protected',
  'internal',
  'static',
  'abstract',
  'sealed',
  'virtual',
  'override',
  'readonly',
  'new',
  'extern',
]);

const TYPE_KEYWORDS = new Set([
  'void',
  'int',
  'long',
  'short',
  'byte',
  'char',
  'bool',
  'string',
  'double',
  'float',
  'decimal',
  'object',
]);

/**
 * The error of a member declaration whose modifiers or type a typo breaks, which the grammar reads as identifiers: a
 * modifier after the type, as in `pubilc static` or `void static`, or a type after a misspelled one, as in
 * `Static void`.
 */
function misplacedKeywordError(root: Node): SourceDiagnostic | undefined {
  const keyword = leavesOf(root).find(
    (leaf) =>
      leaf.type === 'identifier' &&
      (MODIFIERS.has(leaf.text) || TYPE_KEYWORDS.has(leaf.text)) &&
      ancestorOfType(leaf, 'block') === undefined &&
      ancestorOfType(leaf, 'declaration_list') !== undefined
  );
  if (!keyword) return undefined;
  const row = keyword.startPosition.row;
  if (MODIFIERS.has(keyword.text))
    return { row, message: `CS1585: メンバーの種類と名前の前にメンバー修飾子'${keyword.text}' が必要です` };
  return { row, message: `CS1519: メンバー宣言のトークン '${keyword.text}' が無効です` };
}

/**
 * The errors of an `else` inside the block it should follow, as `if (x) { a(); else { b(); }`, which the grammar reads
 * as an identifier: Roslyn reads a statement that cannot start with `else`, then misses the block's `}` at the end.
 */
function strayElseErrors(root: Node): SourceDiagnostic[] | undefined {
  const leaves = leavesOf(root);
  const stray = leaves.find((leaf) => leaf.type === 'identifier' && leaf.text === 'else');
  if (!stray) return undefined;
  const row = stray.startPosition.row;
  const diagnostics: SourceDiagnostic[] = [
    { row, message: "CS8641: 'else' でステートメントを開始することはできません。" },
    { row, message: MISSING_TOKENS['('] },
    { row, message: "CS1525: 'else' は無効です" },
    { row, message: MISSING_TOKENS[')'] },
    { row, message: MISSING_TOKENS[';'] },
  ];
  const opened = leaves.filter((leaf) => leaf.type === '{' && !leaf.isMissing).length;
  const closed = leaves.filter((leaf) => leaf.type === '}' && !leaf.isMissing).length;
  if (opened > closed) diagnostics.push({ row: lastLeafOf(root).endPosition.row, message: MISSING_TOKENS['}'] });
  return diagnostics;
}

/**
 * Whether a top-level local declaration lacks its `;` on a row before more code, where Roslyn expects another
 * declarator; inside a method it expects the `;`.
 */
function endsDeclarationBeforeMore(root: Node, row: number): boolean {
  const missing = leavesOf(root).find((leaf) => leaf.isMissing && leaf.type === ';' && leaf.startPosition.row === row);
  if (missing?.parent?.type !== 'local_declaration_statement' || missing.parent.parent?.type !== 'global_statement')
    return false;
  const next = nextLeafOf(root, missing);
  return next !== undefined && next.type !== '}';
}

function outermostErrors(root: Node): Node[] {
  return root.descendantsOfType('ERROR').filter((error): error is Node => error !== null && !hasErrorAncestor(error));
}

function hasErrorAncestor(node: Node): boolean {
  for (let current = node.parent; current; current = current.parent) if (current.type === 'ERROR') return true;
  return false;
}

// code-gauge-allow functionCognitiveComplexity -- Each branch handles one case of the C# rule that the function applies.
function roslynErrorsOf(root: Node, error: Node, source: string): SourceDiagnostic[] {
  const tokens = leavesOf(error);
  // Roslyn reads on into a top-level declaration, expecting another declarator, where in a method it expects `;`.
  const inDeclaration =
    ancestorOfType(error, 'variable_declaration') !== undefined &&
    ancestorOfType(error, 'global_statement') !== undefined;
  const quote = unterminatedQuote(tokens);
  if (quote) {
    // An unterminated string ends at the line's end, after which a declaration expects its next declarator.
    const row = quote.startPosition.row;
    const diagnostics = [{ row, message: 'CS1010: 定数の 新しい行です' }];
    const declares =
      ancestorOfType(error, 'variable_declaration') !== undefined || tokens.some((token) => token.type === '=');
    const before = tokens.filter((token) => token.startIndex < quote.startIndex);
    // A string in a call's arguments leaves the call and its statement open too.
    const inArguments =
      before.filter((token) => token.type === '(').length > before.filter((token) => token.type === ')').length;
    if (inArguments) diagnostics.push({ row, message: MISSING_TOKENS[')'] });
    if (inDeclaration) diagnostics.push({ row, message: MISSING_TOKENS[','] });
    else if (declares || inArguments) diagnostics.push({ row, message: MISSING_TOKENS[';'] });
    // The string swallows the rest of its line, with the braces that would have closed the blocks.
    const opened =
      before.filter((token) => token.type === '{').length - before.filter((token) => token.type === '}').length;
    if (opened > 0 && !nextLeafOf(root, error))
      diagnostics.push({ row: lastLeafOf(root).endPosition.row, message: MISSING_TOKENS['}'] });
    return diagnostics;
  }
  // A character literal of several characters, as `'ab'`.
  const charOpening = tokens.find((token) => token.type === "'");
  const charClosing =
    charOpening && tokens.find((token) => token.type === "'" && token.startIndex > charOpening.startIndex);
  if (
    charOpening &&
    charClosing &&
    charClosing.startIndex - charOpening.endIndex > 1 &&
    !source.slice(charOpening.endIndex, charClosing.startIndex).startsWith('\\')
  )
    return [{ row: charOpening.startPosition.row, message: 'CS1012: 文字リテラルに文字が多すぎます' }];
  if (error.parent?.type === 'compilation_unit' && tokens.every((token) => token.type === '}')) {
    return [{ row: error.startPosition.row, message: 'CS1022: 型、名前空間の定義、またはファイルの終わりが必要です' }];
  }
  return [roslynErrorOf(root, error, tokens, source)];
}

/** The opening quote of a string that its line does not close, which the grammar leaves in an error. */
function unterminatedQuote(tokens: Node[]): Node | undefined {
  // Quotes pair up in order: each opening one with the next, which must be on its line.
  let opening: Node | undefined;
  for (const token of tokens) {
    if (token.type !== '"') continue;
    if (!opening) opening = token;
    else if (token.startPosition.row !== opening.startPosition.row) return opening;
    else opening = undefined;
  }
  return opening;
}

// code-gauge-allow functionCognitiveComplexity -- Each branch handles one case of the C# rule that the function applies.
function roslynErrorOf(root: Node, error: Node, tokens: Node[], source: string): SourceDiagnostic {
  const count = (text: string): number => tokens.filter((token) => token.type === text).length;
  // A `for` header with a comma for its second `;`, as `for (int i = 0; i < 3, i++)`.
  if (tokens[0]?.type === 'for' && count(';') < 2) {
    const lastSemicolon = tokens.findLast((token) => token.type === ';');
    const comma = tokens.find(
      (token) => token.type === ',' && (!lastSemicolon || token.startIndex > lastSemicolon.startIndex)
    );
    return { row: (comma ?? tokens[0]).startPosition.row, message: MISSING_TOKENS[';'] };
  }
  // An expression statement whose `;` is missing before the `}` that closes its block, as `{ i++ }`.
  const children = error.namedChildren.filter((child): child is Node => child !== null);
  if (
    children.length === 1 &&
    children[0].endIndex === error.endIndex &&
    nextLeafOf(root, error)?.type === '}' &&
    /expression|identifier/.test(children[0].type)
  )
    return { row: error.endPosition.row, message: MISSING_TOKENS[';'] };
  if (count('{') > count('}') && !nextLeafOf(root, error)) {
    return { row: lastLeafOf(root).endPosition.row, message: MISSING_TOKENS['}'] };
  }
  const open = tokens.find((token) => token.type === '(');
  if (open && count('(') > count(')')) {
    // Roslyn expects `)` after the last token before the one that cannot continue the parenthesized part.
    const stop = tokens.find((token) => token.startIndex > open.startIndex && token.type === '{');
    const before = stop ? tokens.findLast((token) => token.endIndex <= stop.startIndex) : open;
    return { row: (before ?? open).endPosition.row, message: MISSING_TOKENS[')'] };
  }
  // A whole declaration whose `;` is missing, as the field `int x` that tree-sitter wraps in an ERROR node of its own.
  if (children.length === 1 && children[0].endIndex === error.endIndex && children[0].type === 'variable_declaration')
    return { row: error.endPosition.row, message: MISSING_TOKENS[';'] };
  const next = nextLeafOf(root, error);
  const missingArgument =
    error.parent?.type === 'argument_list' &&
    error.childCount === 1 &&
    tokens[0]?.type === ',' &&
    next?.type === ')' &&
    next.parent?.id === error.parent.id;
  const missingOperand = tokens.length > 0 && tokens.every((token) => OPERATORS.has(token.type));
  const invalid = next && (missingArgument || missingOperand) ? next : (tokens[0] ?? error);
  const text = source.slice(invalid.startIndex, invalid.endIndex).split(/\s/)[0];
  return { row: invalid.startPosition.row, message: `CS1525: '${text}' は無効です` };
}

const OPERATORS = new Set([
  '+',
  '-',
  '*',
  '/',
  '%',
  '==',
  '!=',
  '<',
  '>',
  '<=',
  '>=',
  '&&',
  '||',
  '=',
  '+=',
  '-=',
  '&',
  '|',
  '^',
]);

function leavesOf(node: Node): Node[] {
  const stack = [node];
  const leaves: Node[] = [];
  while (stack.length > 0) {
    const current = stack.pop()!;
    if (current.childCount === 0) leaves.push(current);
    else for (const child of current.children.toReversed()) stack.push(child);
  }
  return leaves;
}

function lastLeafOf(node: Node): Node {
  return leavesOf(node).at(-1) ?? node;
}

function nextLeafOf(root: Node, node: Node): Node | undefined {
  return leavesOf(root).find(
    (leaf) => leaf.startIndex >= node.endIndex && leaf.id !== node.id && !leaf.isMissing && leaf.type !== 'comment'
  );
}

function ancestorOfType(node: Node, type: string): Node | undefined {
  for (let current = node.parent; current; current = current.parent) if (current.type === type) return current;
  return undefined;
}

/** The `// atomic` annotations of a source, read from its line comments. */
export function findCSharpTraceAnnotations(source: string): TraceAnnotation[] {
  return traceAnnotationsIn(commentTokens(parser, source).filter((comment) => comment.text.startsWith('//')));
}
