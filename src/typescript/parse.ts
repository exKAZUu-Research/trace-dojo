import type { Node } from '@willbooster/web-tree-sitter';

import { CompileError, diagnosticIndex, type SourceDiagnostic, sourceDiagnostic } from '../interpreter/diagnostics';
import { ExecutionBudget } from '../interpreter/limits';
import { type TraceAnnotation, traceAnnotationsIn, type TraceOptions } from '../interpreter/traceAnnotations';
import { commentTokens, findSyntaxErrors, loadParser, parseSource } from '../interpreter/treeSitter';
import type { Program } from '../javascript/ast';
import { nameOf } from '../javascript/convertNodes';
import { unparsedAwaitMessage } from './checker/awaited';
import { checkTypeScript } from './checker/checker';
import { hasInvalidCharacterEscape, isConstructorSignature, isRawTypeTemplateFragment, named } from './checker/syntax';
import { javaScriptViewOf } from './jsView';
import { TypeScriptProgramConverter } from './programConverter';
import { rejectUnsupportedSyntax } from './unsupported';

/** The members that may be a get or set accessor: in a class, an object literal, an interface, or an object type. */
const accessorTypes = new Set(['method_definition', 'method_signature']);

const assignmentOperandParentTypes = new Set([
  'binary_expression',
  'unary_expression',
  'update_expression',
  'type_assertion',
]);
const assignmentTypes = new Set(['assignment_expression', 'augmented_assignment_expression']);
const optionalAnnotationTypes = new Set([
  'opting_type_annotation',
  'omitting_type_annotation',
  'adding_type_annotation',
]);

const strictIdentifierTypes = new Set([
  'identifier',
  'type_identifier',
  'statement_identifier',
  'shorthand_property_identifier',
  'shorthand_property_identifier_pattern',
]);
const operandEndedTypes = new Set([
  'conditional_type',
  'constructor_type',
  'function_type',
  'index_type_query',
  'intersection_type',
  'readonly_type',
  'union_type',
]);
const predicateTypes = new Set(['asserts', 'asserts_annotation', 'type_predicate', 'type_predicate_annotation']);
const strictReservedWords = new Set([
  'implements',
  'interface',
  'let',
  'package',
  'private',
  'protected',
  'public',
  'static',
  'yield',
]);

const MISSING_TOKEN_NAMES = { identifier: '名前', type_identifier: '型の名前' };

const parser = await loadParser('@willbooster/tree-sitter-typescript/tree-sitter-typescript.wasm');

/**
 * Parses and type-checks a program, throwing a `CompileError` for invalid or unsupported syntax and for the type
 * errors `tsc --strict` reports.
 *
 * @param trace Makes the statements that record steps report their rows, for a model program.
 */
export function parseTypeScript(source: string, trace?: TraceOptions): Program {
  const budget = new ExecutionBudget();
  return parseSource(
    parser,
    source,
    MISSING_TOKEN_NAMES,
    (root) => {
      rejectUnsupportedSyntax(root);
      let program: Program | undefined;
      let converterErrors: SourceDiagnostic[] = [];
      try {
        program = new TypeScriptProgramConverter(source, trace).convert(javaScriptViewOf(root, budget));
      } catch (error) {
        if (!(error instanceof CompileError)) throw error;
        converterErrors = error.diagnostics;
      }
      const diagnostics = checkWithDecodedNames(root, source, budget);
      const described = new Set(diagnostics.map(diagnosticIndex).filter((index) => index !== undefined));
      const all = [
        ...diagnostics,
        ...converterErrors.filter((diagnostic) => !described.has(diagnosticIndex(diagnostic) ?? -1)),
      ].toSorted((left, right) => left.row - right.row || (diagnosticIndex(left) ?? 0) - (diagnosticIndex(right) ?? 0));
      if (all.length > 0 || !program) throw new CompileError(all);
      return program;
    },
    { locateErrors: (root, errors) => typeScriptSyntaxErrors(root, source, errors) }
  );
}

/** Type-checks a program with the `\u` escapes of its names decoded, as tsc reads them, which keeps every row. */
function checkWithDecodedNames(root: Node, source: string, budget: ExecutionBudget): SourceDiagnostic[] {
  const decoded = decodeNameEscapes(root, source, budget);
  if (decoded.text === source) return checkTypeScript(root, budget);
  const tree = parser.parse(decoded.text);
  try {
    if (!tree || tree.rootNode.toString() !== root.toString()) return checkTypeScript(root, budget);
    return restoreDiagnosticIndices(checkTypeScript(tree.rootNode, budget), decoded.offsets);
  } finally {
    tree?.delete();
  }
}

interface NameOffset {
  end: number;
  removed: number;
}

function decodeNameEscapes(
  root: Node,
  source: string,
  budget: ExecutionBudget
): { text: string; offsets: NameOffset[] } {
  if (!source.includes(String.raw`\u`)) return { text: source, offsets: [] };
  let decoded = '';
  let end = 0;
  const offsets: NameOffset[] = [];
  const visit = (node: Node): void => {
    budget.spend();
    if (node.childCount > 0) {
      for (const child of node.children) if (child) visit(child);
    } else if ((node.type.endsWith('identifier') || strictIdentifierTypes.has(node.type)) && node.text.includes('\\')) {
      decoded += source.slice(end, node.startIndex) + decodedName(node);
      end = node.endIndex;
      offsets.push({ end: decoded.length, removed: end - decoded.length });
    }
  };
  visit(root);
  return { text: decoded + source.slice(end), offsets };
}

function restoreDiagnosticIndices(diagnostics: SourceDiagnostic[], offsets: NameOffset[]): SourceDiagnostic[] {
  let current = 0;
  let removed = 0;
  return diagnostics.map((diagnostic) => {
    const index = diagnosticIndex(diagnostic);
    if (index === undefined) return diagnostic;
    while (current < offsets.length && offsets[current].end <= index) removed = offsets[current++].removed;
    return sourceDiagnostic(diagnostic.row, index + removed, diagnostic.message);
  });
}

/** The name a node spells, or its source text when an escape is invalid there, which the converter reports. */
function decodedName(node: Node): string {
  try {
    return nameOf(node);
  } catch (error) {
    if (error instanceof CompileError) return node.text;
    throw error;
  }
}

/** The syntax errors tsc's parser reports where the tree-sitter grammar accepts the program. */
function typeScriptSyntaxErrors(root: Node, source: string, parseErrors: SourceDiagnostic[]): SourceDiagnostic[] {
  const errors = withUnterminatedStrings(root, source, parseErrors).map((error) =>
    error.message === '「unique symbol」が足りません。' ? { row: error.row, message: "'symbol' が必要です。" } : error
  );
  const visit = (node: Node): void => {
    const message =
      inferPlacementError(node) ??
      numericEscapeError(node, source) ??
      characterEscapeError(node) ??
      methodModifierError(node) ??
      strictIdentifierError(node);
    if (message) errors.push({ row: node.startPosition.row, message });
    checkMixedLogicalOperators(node, errors);
    const located =
      superTypeArgumentError(node) ??
      exponentiationBaseError(node) ??
      operandAssignmentError(node) ??
      optionalIndexSignatureError(node) ??
      parenthesizedTypeError(node) ??
      constructorPredicateError(node) ??
      importTypeMemberError(node);
    if (located) errors.push(located);
    for (const child of node.children) if (child) visit(child);
  };
  visit(root);
  return withNamedSyntaxErrors(root, source, errors).toSorted((left, right) => left.row - right.row);
}

function constructorPredicateError(node: Node): SourceDiagnostic | undefined {
  const annotation = isConstructorSignature(node) ? node.childForFieldName('return_type') : undefined;
  if (!annotation || !predicateTypes.has(annotation.type)) return undefined;
  const type = annotation.type.endsWith('_annotation') ? named(annotation)[0] : annotation;
  return sourceDiagnostic(
    type.startPosition.row,
    type.startIndex,
    '型述語は、関数やメソッドの戻り値の型にしか書けません。'
  );
}

function importTypeMemberError(node: Node): SourceDiagnostic | undefined {
  if (node.type !== 'import_type' || !node.childForFieldName('type_arguments')) return undefined;
  let next = node.nextSibling;
  while (next?.isExtra) next = next.nextSibling;
  return next?.type === '.'
    ? sourceDiagnostic(next.startPosition.row, next.startIndex, '書き方に誤りがあります。')
    : undefined;
}

function withNamedSyntaxErrors(root: Node, source: string, errors: SourceDiagnostic[]): SourceDiagnostic[] {
  const named = root.descendantsOfType('ERROR').flatMap((node): SourceDiagnostic[] => {
    const message = namedSyntaxError(node, source);
    return message ? [{ row: node.startPosition.row, message }] : [];
  });
  const rows = new Set(named.map((error) => error.row));
  return [...errors.filter((error) => !rows.has(error.row) || error.message !== '書き方に誤りがあります。'), ...named];
}

function namedSyntaxError(node: Node, source: string): string | undefined {
  if (node.text === 'await') return unparsedAwaitMessage(node);
  const operand = node.previousNamedSibling;
  if (
    node.parent?.type === 'expression_statement' &&
    node.firstChild?.type === '=' &&
    operand &&
    assignmentOperandParentTypes.has(operand.type)
  )
    return "';' が必要です。";
  if (source.startsWith('<!--', node.startIndex)) return '型が必要です。';
  if (
    source.startsWith('-->', node.startIndex) ||
    (node.text === '>' && source.slice(node.startIndex - 2, node.endIndex) === '-->')
  )
    return '式が必要です。';
  const last = node.lastChild;
  if (last?.previousSibling?.type === ':') {
    if (last.type === '*') return 'JSDoc の型は、ドキュメントコメントの中でしか使えません。';
    if (last.type === '?') return '型が必要です。';
    if (last.type === 'unique') return "'symbol' が必要です。";
  }
  return markedTypeError(node);
}

function markedTypeError(node: Node): string | undefined {
  const mark = node.text;
  if (mark !== '?' && mark !== '!') return undefined;
  const prefix = node.parent?.type === 'type_annotation' || node.parent?.type === 'type_alias_declaration';
  const type = prefix ? node.nextNamedSibling : postfixMarkedType(node);
  if (!type) return undefined;
  const suffix = mark === '!' ? '' : prefix ? ' | null | undefined' : ' | undefined';
  return `'${mark}' が型の${prefix ? '先頭' : '末尾'}にある書き方は、TypeScript では使えません。'${type.text}${suffix}' と書くつもりでしたか？`;
}

/**
 * The type an unread `?` follows: that of a variable, a property, a parameter, or what a construct signature returns.
 * Any other return type is left to the general syntax error.
 */
function postfixMarkedType(mark: Node): Node | undefined {
  const before = mark.previousSibling;
  if (!before || mark.parent?.childForFieldName('return_type')?.id === before.id) return undefined;
  // A parameter's annotation ends the parameter, which the `?` then follows.
  const annotation =
    before.type === 'type_annotation'
      ? before
      : before.childForFieldName(before.type === 'construct_signature' ? 'return_type' : 'type');
  // A `?` after an initializer follows the value, not the type.
  if (annotation?.type !== 'type_annotation' || annotation.endIndex !== before.endIndex) return undefined;
  let type: Node | undefined = named(annotation)[0];
  if (type?.isError) return undefined;
  // As in tsc, the mark belongs to the last operand, such as the `string` of `() => string?`.
  while (type && operandEndedTypes.has(type.type)) type = named(type).at(-1);
  return type;
}

/**
 * Names each quoted string with a raw line break in the text the parser could not read, which tsc reports as
 * unterminated, in place of the syntax errors it causes: those are the errors that disappear when the program is
 * parsed again with each such string made valid, while every other mistake still shows there.
 */
function withUnterminatedStrings(root: Node, source: string, parseErrors: SourceDiagnostic[]): SourceDiagnostic[] {
  const lexer: Lexer = { source, validTokenEnds: validTokenEnds(root), strings: [] };
  let lexedUntil = 0;
  for (const node of unreadNodes(root)) {
    // A string opening in the node may run past its end, which the parser can place before the line break.
    let end = node.endIndex;
    lexedUntil = lexCode(lexer, Math.max(node.startIndex, lexedUntil), end);
    // The parser tokenized the rest of the line a string ran into from inside it, so that is lexed here to stay aligned.
    while (lexedUntil > end) {
      const lineEnd = source.indexOf('\n', lexedUntil);
      end = lineEnd === -1 ? source.length : lineEnd;
      lexedUntil = lexCode(lexer, lexedUntil, end);
    }
  }
  const { strings } = lexer;
  if (strings.length === 0) return [...parseErrors];
  let repaired = '';
  let copiedUntil = 0;
  for (const { startIndex, endIndex, closed } of strings) {
    const text = source.slice(startIndex, endIndex);
    repaired += source.slice(copiedUntil, startIndex) + validStringOfSameShape(text, closed);
    copiedUntil = endIndex;
  }
  repaired += source.slice(copiedUntil);
  return [
    ...findSyntaxErrors(parser, repaired, MISSING_TOKEN_NAMES, false),
    ...strings.map(({ breakIndex }) => ({
      row: rowAt(source, breakIndex),
      message: '文字列リテラルが閉じられていません。',
    })),
  ];
}

/**
 * A valid replacement for `text` keeping every index and row, so the token still ends on its last row, where a token
 * missing after it is placed: the same quotes around blanks with each line break escaped, or, where a line break
 * follows the opening quote or another break with no room for its `\`, a template, which is invalid only where a
 * string literal must appear, such as a module specifier. An unclosed string gives up its last character for its
 * closing quote.
 */
function validStringOfSameShape(text: string, closed: boolean): string {
  const blank = text.slice(1, closed ? -1 : undefined).replaceAll(/[^\r\n]/g, ' ');
  if (!closed && !blank.endsWith(' ')) return `0${blank}`;
  const inner = closed ? blank : blank.slice(0, -1);
  const continued = inner.replaceAll(/ (?=\r\n|\r(?!\n)|(?<!\r)\n)/g, '\\');
  const allEscaped = !/[\r\n]/.test(continued.replaceAll(/\\(?:\r\n|[\r\n])/g, ''));
  return allEscaped ? `${text[0]}${continued}${text[0]}` : `\`${inner}\``;
}

/**
 * A quoted string with a raw line break: `closed` when a matching quote follows, as in a string spanning lines, and
 * otherwise ending at its first line break, as an unclosed one.
 */
interface BrokenString {
  startIndex: number;
  endIndex: number;
  breakIndex: number;
  closed: boolean;
}

interface Lexer {
  source: string;
  /** The ends of the tokens with quote-like text that the parser read validly, keyed by their starts. */
  validTokenEnds: Map<number, number>;
  strings: BrokenString[];
}

function validTokenEnds(root: Node): Map<number, number> {
  const tokens = root.descendantsOfType(['comment', 'regex', 'regex_pattern', 'string', 'template_string']);
  return new Map(tokens.filter((token) => !token.hasError).map((token) => [token.startIndex, token.endIndex]));
}

/** The outermost ERROR nodes, and the strings whose closing quote the parser inserted. */
function unreadNodes(root: Node): Node[] {
  const found: Node[] = [];
  const visit = (node: Node): void => {
    if (node.isError || (node.type === 'string' && node.hasError)) found.push(node);
    else if (node.hasError) for (const child of node.children) visit(child);
  };
  visit(root);
  return found;
}

/**
 * Lexes code from `index` up to `end`, or with no `end` through the `}` closing a template substitution, recording the
 * quoted strings with a raw line break; returns where lexing stopped.
 */
function lexCode(lexer: Lexer, index: number, end: number | undefined): number {
  const { source } = lexer;
  let braceDepth = 0;
  while (index < (end ?? source.length)) {
    const char = source[index];
    const skippedEnd = skippedTokenEnd(lexer, index);
    if (skippedEnd !== undefined) {
      index = skippedEnd;
    } else if (char === '`') {
      index = lexTemplate(lexer, index + 1);
    } else if (char === "'" || char === '"') {
      index = lexQuotedString(lexer, index);
    } else if (end === undefined && char === '}' && braceDepth === 0) {
      return index + 1;
    } else {
      if (char === '{') braceDepth++;
      if (char === '}') braceDepth--;
      index++;
    }
  }
  return index;
}

/** The end of a token starting at `index` that holds no string to lex: one the parser read, or a comment. */
function skippedTokenEnd({ source, validTokenEnds }: Lexer, index: number): number | undefined {
  const validTokenEnd = validTokenEnds.get(index);
  if (validTokenEnd !== undefined) return validTokenEnd;
  if (source.startsWith('//', index)) {
    const lineEnd = source.indexOf('\n', index);
    return lineEnd === -1 ? source.length : lineEnd;
  }
  if (source.startsWith('/*', index)) {
    const close = source.indexOf('*/', index + 2);
    return close === -1 ? source.length : close + 2;
  }
  return undefined;
}

function lexQuotedString({ source, strings }: Lexer, opening: number): number {
  const { close, breakIndex } = scanQuotedString(source, opening);
  const closed = source[close] === source[opening];
  const endIndex = closed ? close + 1 : (breakIndex ?? close);
  if (breakIndex !== undefined || !closed) {
    strings.push({ startIndex: opening, endIndex, breakIndex: breakIndex ?? close, closed });
  }
  return endIndex;
}

function lexTemplate(lexer: Lexer, index: number): number {
  const { source } = lexer;
  while (index < source.length) {
    if (source[index] === '`') return index + 1;
    if (source.startsWith('${', index)) index = lexCode(lexer, index + 2, undefined);
    else index += source[index] === '\\' ? 2 : 1;
  }
  // A backslash ending the program steps past its end.
  return Math.min(index, source.length);
}

/** The index of the quote closing the string opening at `opening`, or the end, and of its first raw line break. */
function scanQuotedString(source: string, opening: number): { close: number; breakIndex: number | undefined } {
  let breakIndex: number | undefined;
  let index = opening + 1;
  while (index < source.length) {
    const char = source[index];
    if (char === source[opening]) return { close: index, breakIndex };
    if ((char === '\r' || char === '\n') && breakIndex === undefined) breakIndex = index;
    index += char === '\\' ? (source.startsWith('\r\n', index + 1) ? 3 : 2) : 1;
  }
  return { close: source.length, breakIndex };
}

function rowAt(source: string, index: number): number {
  let row = 0;
  for (
    let position = source.indexOf('\n');
    position !== -1 && position < index;
    position = source.indexOf('\n', position + 1)
  ) {
    row++;
  }
  return row;
}

/** Reports an `infer` declaration outside the extends type of a conditional type, the only place it declares a type. */
function inferPlacementError(node: Node): string | undefined {
  if (node.type !== 'infer_type') return undefined;
  for (let child = node; child.parent; child = child.parent) {
    if (child.parent.type === 'conditional_type' && child.parent.childForFieldName('right')?.id === child.id) return;
  }
  return 'infer による宣言は、条件型の extends 節の中にしか書けません。';
}

function strictIdentifierError(node: Node): string | undefined {
  if (!strictIdentifierTypes.has(node.type)) return undefined;
  const name = decodedName(node);
  return strictReservedWords.has(name) ? `識別子が必要です。'${name}' は Strict モードでは予約語です。` : undefined;
}

function checkMixedLogicalOperators(node: Node, errors: SourceDiagnostic[]): void {
  if (node.type !== 'binary_expression') return;
  const operator = node.childForFieldName('operator')?.type;
  if (operator !== '??' && operator !== '&&' && operator !== '||') return;
  for (const field of ['left', 'right']) {
    const operand = node.childForFieldName(field);
    if (operand?.type !== 'binary_expression') continue;
    const other = operand.childForFieldName('operator');
    if (operator === '??' ? other?.type === '&&' || other?.type === '||' : other?.type === '??') {
      errors.push({
        row: operand.startPosition.row,
        message: '?? と && または || を組み合わせるときは、括弧で囲んでください。',
      });
    }
  }
}

function numericEscapeError(node: Node, source: string): string | undefined {
  if (node.type !== 'escape_sequence' || !/^\\[0-9]/.test(node.text)) return undefined;
  const nullEscape = node.text === String.raw`\0` && !/[0-9]/.test(source[node.endIndex] ?? '');
  return isRawTypeTemplateFragment(node) || isTaggedTemplateEscape(node) || nullEscape
    ? undefined
    : '8進数や10進数のエスケープシーケンスは使えません。';
}

function characterEscapeError(node: Node): string | undefined {
  if (isRawTypeTemplateFragment(node) || isTaggedTemplateEscape(node)) return undefined;
  return hasInvalidCharacterEscape(node) ? 'エスケープシーケンスの書き方に誤りがあります。' : undefined;
}

function isTaggedTemplateEscape(node: Node): boolean {
  const template = node.parent;
  return template?.type === 'template_string' && template.parent?.type === 'call_expression';
}

function superTypeArgumentError(node: Node): SourceDiagnostic | undefined {
  if (node.type !== 'call_expression' || node.childForFieldName('function')?.type !== 'super') return undefined;
  const argumentsNode = node.childForFieldName('type_arguments');
  return argumentsNode
    ? { row: argumentsNode.startPosition.row, message: 'super の呼び出しに型引数は指定できません。' }
    : undefined;
}

/** An unparenthesized unary, `await`, or type assertion expression as the base of `**`, which tsc's parser rejects. */
function exponentiationBaseError(node: Node): SourceDiagnostic | undefined {
  const base = node.type === 'binary_expression' ? node.childForFieldName('left') : undefined;
  if (!base || node.childForFieldName('operator')?.type !== '**') return undefined;
  const row = base.startPosition.row;
  if (base.type === 'type_assertion')
    return { row, message: '** の左辺に型アサーションを書くときは、括弧で囲んでください。' };
  if (base.type !== 'unary_expression' && base.type !== 'await_expression') return undefined;
  const operator = base.firstChild?.type ?? '';
  return { row, message: `** の左辺に ${operator} 演算子を使った式を書くときは、括弧で囲んでください。` };
}

/**
 * An unparenthesized assignment as an operand of another operator, such as `a > 0 && b = 1`, which tsc's parser
 * rejects, while the tree-sitter grammar reads it as `a > 0 && (b = 1)`.
 */
function operandAssignmentError(node: Node): SourceDiagnostic | undefined {
  if (!assignmentOperandParentTypes.has(node.type)) return undefined;
  const assignment = node.children.find((child) => child && assignmentTypes.has(child.type));
  const operator = assignment?.childForFieldName('left')?.nextSibling;
  if (!operator) return undefined;
  return { row: operator.startPosition.row, message: '括弧で囲まない代入式は、演算子の対象にできません。' };
}

/** A `?`, `-?`, or `+?` after an index signature that is not a mapped type's, which tsc's parser rejects. */
function optionalIndexSignatureError(node: Node): SourceDiagnostic | undefined {
  if (node.type !== 'index_signature' || node.children.some((child) => child?.type === 'mapped_type_clause'))
    return undefined;
  const annotation = node.childForFieldName('type');
  if (!annotation || !optionalAnnotationTypes.has(annotation.type)) return undefined;
  return { row: annotation.startPosition.row, message: 'インデックスシグネチャに ? は付けられません。' };
}

const PARENTHESIZED_TYPE_ERROR =
  '括弧の中の式に「: 型」は付けられません。型を指定するには ((式) as 型) と書いてください。';

/** The type annotation in `(value: Type)`, a Flow cast that the grammar accepts. */
function parenthesizedTypeError(node: Node): SourceDiagnostic | undefined {
  const annotation = node.type === 'parenthesized_expression' ? node.childForFieldName('type') : undefined;
  return annotation
    ? sourceDiagnostic(annotation.startPosition.row, annotation.startIndex, PARENTHESIZED_TYPE_ERROR)
    : undefined;
}

/** A `?` after an accessor's name, which tsc's parser rejects wherever an accessor may appear. */
function methodModifierError(node: Node): string | undefined {
  const member = node.parent;
  if (!member || !accessorTypes.has(member.type)) return undefined;
  if (node.type === 'readonly') return "'readonly' 修飾子はプロパティ宣言かインデックス シグネチャにしか書けません。";
  if (node.type !== '?') return undefined;
  const tokens = new Set(member.children.map((child) => child?.type));
  return tokens.has('get') || tokens.has('set') ? 'アクセサーに ? は付けられません。' : undefined;
}

/** The `// atomic` annotations of a program, read from its comment tokens. */
export function findTypeScriptTraceAnnotations(source: string): TraceAnnotation[] {
  return traceAnnotationsIn(commentTokens(parser, source).filter((comment) => comment.text.startsWith('//')));
}
