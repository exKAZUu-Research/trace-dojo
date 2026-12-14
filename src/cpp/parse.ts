import type { Node } from '@willbooster/web-tree-sitter';

import type { SourceDiagnostic } from '../interpreter/diagnostics';
import { type TraceAnnotation, traceAnnotationsIn } from '../interpreter/traceAnnotations';
import { commentTokens, loadParser, parseSource } from '../interpreter/treeSitter';
import { stripAttributes } from './attributes';
import { unsupportedMessage } from './errors';
import { preprocessCpp } from './preprocessor';
import { rejectUnsupportedSyntax } from './stages';
import { copySyntax, type Syntax } from './syntax';

const parser = await loadParser('@willbooster/tree-sitter-cpp/tree-sitter-cpp.wasm');

const MISSING_TOKEN_NAMES: Record<string, string> = {
  identifier: '名前',
  type_identifier: '型の名前',
  field_identifier: 'メンバの名前',
  namespace_identifier: '名前空間の名前',
  statement_identifier: 'ラベルの名前',
  primitive_type: '型',
};

/** Parses a translation unit, throwing a `CompileError` for invalid syntax or syntax the interpreter leaves out. */
export function parseCpp(written: string): Syntax {
  const source = withDirectInitCaptures(withTypenameConversions(withTemplateGuides(preprocessCpp(written))));
  return parseSource(
    parser,
    source,
    MISSING_TOKEN_NAMES,
    (root) => {
      const syntax = copySyntax(root);
      rejectUnsupportedSyntax(syntax);
      return stripAttributes(syntax);
    },
    { locateErrors: (root, errors) => locateErrors(root, errors, source) }
  );
}

/**
 * A deduction guide that is no template (`Name(const char*) -> Name<std::string>;`), which the grammar cannot parse,
 * with `template <>` before it, which the grammar parses as a template declaration of the same guide.
 */
const NON_TEMPLATE_GUIDE =
  /^([ \t]*)((?:explicit[ \t]+)?([A-Za-z_]\w*)[ \t]*\([^;{}]*\)\s*->\s*(?:\w+::)*\3[ \t]*<[^;{}]*>[ \t]*;)/gm;

function withTemplateGuides(source: string): string {
  if (source.search(NON_TEMPLATE_GUIDE) === -1) return source;
  const literalRows = rowsInsideTokens(source);
  return source.replaceAll(NON_TEMPLATE_GUIDE, (line: string, indent: string, guide: string, _name, at: number) =>
    literalRows.has(source.slice(0, at).split('\n').length - 1) ? line : `${indent}template <> ${guide}`
  );
}

/**
 * A conversion to a type a typename-specifier names (`typename T::value_type(5)`, `typename T::value_type{}`), which
 * the grammar cannot parse, with the keyword blanked out: the compiler reads `T::value_type(...)` as the same type.
 */
function withTypenameConversions(source: string): string {
  if (!/\btypename\b/.test(source)) return source;
  const insideToken = tokensOfInvalidSource(source);
  if (!insideToken) return source;
  return source.replaceAll(/\btypename\b/g, (keyword: string, at: number) =>
    !insideToken(at) && isFollowedByConversion(source, at + keyword.length) ? ' '.repeat(keyword.length) : keyword
  );
}

/**
 * For a source the grammar cannot parse, whether an offset is inside a comment or a literal, whose text no rewrite may
 * change; undefined for a source it parses.
 */
function tokensOfInvalidSource(source: string): ((at: number) => boolean) | undefined {
  const tree = parser.parse(source);
  if (!tree) return undefined;
  try {
    if (!tree.rootNode.hasError) return undefined;
    const tokens = tree.rootNode
      .descendantsOfType(['comment', 'raw_string_literal', 'string_literal', 'char_literal'])
      .flatMap((node) => (node ? [{ startIndex: node.startIndex, endIndex: node.endIndex }] : []));
    return (at) => tokens.some((node) => at >= node.startIndex && at < node.endIndex);
  } finally {
    tree.delete();
  }
}

/**
 * An init-capture initialized with braces or parentheses (`[n{0}]`, `[it(end(v))]`), which the grammar cannot parse,
 * written as `[n=(0)]`, which the grammar parses and which deduces the same type from the single initializer. A list of
 * several initializers, which C++ rejects, stays as written.
 */
function withDirectInitCaptures(source: string): string {
  if (!/\[[^\]]*?&?\s*[A-Za-z_]\w*\s*[({]/.test(source)) return source;
  const insideToken = tokensOfInvalidSource(source);
  if (!insideToken) return source;
  const replacements: { at: number; open: number; close: number }[] = [];
  for (const { index } of source.matchAll(/\[/g)) {
    if (!insideToken(index) && startsExpression(source.slice(0, index)))
      replacements.push(...directInitCaptures(source, index, insideToken));
  }
  let result = source;
  for (const { open, close } of replacements.toReversed())
    result = `${result.slice(0, open)}=(${result.slice(open + 1, close)})${result.slice(close + 1)}`;
  return result;
}

/** Whether a `[` after this text starts an expression (a lambda), not a subscript or an attribute. */
function startsExpression(before: string): boolean {
  const previous = /(\w+|\S)\s*$/.exec(before)?.[1];
  if (previous === undefined) return true;
  if (/^\w+$/.test(previous)) return ['return', 'co_return', 'co_yield', 'throw', 'case'].includes(previous);
  return !')]['.includes(previous);
}

/** The braces or parentheses of the init-captures of the capture list opening at `[`, if a lambda follows it. */
function directInitCaptures(
  source: string,
  open: number,
  insideToken: (at: number) => boolean
): { at: number; open: number; close: number }[] {
  const found: { at: number; open: number; close: number }[] = [];
  let at = open + 1;
  for (;;) {
    const item = /^\s*&?\s*[A-Za-z_]\w*\s*([({])/.exec(source.slice(at));
    const end = closingOf(source, item ? at + item[0].length - 1 : at, insideToken, !item);
    if (end === undefined) return [];
    if (item && end.commas === 0) found.push({ at, open: at + item[0].length - 1, close: end.at });
    at = item ? end.at + 1 : end.at;
    const next = /^\s*([,\]])/.exec(source.slice(at));
    if (!next) return [];
    at += next[0].length;
    if (next[1] === ']') break;
  }
  return /^\s*(?:[({<]|->|mutable\b|constexpr\b|consteval\b|noexcept\b)/.test(source.slice(at)) ? found : [];
}

/**
 * Where the bracket at `open` closes, with the commas directly inside it; with `toItemEnd`, where the capture item
 * starting at `open` ends instead (before its `,` or the list's `]`). Undefined past a `;` or the source's end.
 */
function closingOf(
  source: string,
  open: number,
  insideToken: (at: number) => boolean,
  toItemEnd: boolean
): { at: number; commas: number } | undefined {
  let depth = toItemEnd ? 1 : 0;
  let commas = 0;
  for (let at = open; at < source.length; at++) {
    if (insideToken(at)) continue;
    const char = source[at] as string;
    if ('([{'.includes(char)) depth++;
    else if (')]}'.includes(char)) {
      depth--;
      if (depth === 0) return { at, commas };
    } else if (char === ',' && depth === 1) {
      if (toItemEnd) return { at, commas };
      commas++;
    } else if (char === ';') return undefined;
  }
  return undefined;
}

function isFollowedByConversion(source: string, start: number): boolean {
  const name = /^\s*(?:::)?\s*[A-Za-z_]\w*/.exec(source.slice(start));
  if (!name) return false;
  let at = start + name[0].length;
  for (;;) {
    if (source[at] === '<') {
      let depth = 0;
      for (; at < source.length; at++) {
        if (source[at] === '<') depth++;
        else if (source[at] === '>' && --depth === 0) break;
        else if (';{}'.includes(source[at] as string)) return false;
      }
      at++;
    }
    const next = /^\s*::\s*(?:template\s+)?[A-Za-z_]\w*/.exec(source.slice(at));
    if (!next) break;
    at += next[0].length;
  }
  return /^\s*[({]/.test(source.slice(at));
}

/** The rows that start inside a comment or a string literal, whose text no rewrite may change. */
function rowsInsideTokens(source: string): Set<number> {
  const tree = parser.parse(source);
  const rows = new Set<number>();
  for (const node of tree?.rootNode.descendantsOfType(['comment', 'raw_string_literal', 'string_literal']) ?? []) {
    for (let row = node.startPosition.row + 1; row <= node.endPosition.row; row++) rows.add(row);
  }
  tree?.delete();
  return rows;
}

/**
 * The row the interpreter's own library source starts at, below every row of a program, so that its code records no
 * steps and shows no calls.
 */
export const LIBRARY_ROW = -1_000_000;

export function parseLibrarySource(source: string): Syntax {
  return parseSource(parser, source, MISSING_TOKEN_NAMES, (root) =>
    copySyntax(root, undefined, { row: LIBRARY_ROW, index: 0 })
  );
}

/**
 * Parses a statement as a declaration, which the grammar reads as comparisons when a class template's arguments are
 * all values (`std::bitset<8> b;`): `const` before it leaves the grammar a declaration only, and the copy drops it.
 */
export function parseAsDeclaration(statement: Syntax): Syntax | undefined {
  const prefix = 'void declaration_probe() { const ';
  const tree = parser.parse(`${prefix}${statement.text} }`);
  if (!tree) return undefined;
  try {
    const { rootNode } = tree;
    if (rootNode.hasError) return undefined;
    const declaration = rootNode.namedChild(0)?.childForFieldName('body')?.namedChild(0);
    if (declaration?.type !== 'declaration' || declaration.endIndex !== prefix.length + statement.text.length)
      return undefined;
    const syntax = copySyntax(declaration, undefined, { row: statement.row, index: statement.start - prefix.length });
    const all = syntax.all.slice(1);
    return { ...syntax, all, children: all.filter((child) => child.isNamed) };
  } finally {
    tree.delete();
  }
}

/** Parses the text of an expression that starts at a node, as the grammar would parse it alone in parentheses. */
export function parseExpressionAt(text: string, at: Syntax): Syntax | undefined {
  const prefix = 'void expression_probe() { (';
  const tree = parser.parse(`${prefix}${text}); }`);
  if (!tree) return undefined;
  try {
    const { rootNode } = tree;
    if (rootNode.hasError) return undefined;
    const statement = rootNode.namedChild(0)?.childForFieldName('body')?.namedChild(0);
    const expression = statement?.namedChild(0)?.namedChild(0);
    if (!expression) return undefined;
    return copySyntax(expression, undefined, { row: at.row, index: at.start - prefix.length });
  } finally {
    tree.delete();
  }
}

export function parseStatementAt(text: string, row: number): Syntax {
  const prefix = 'void statement_probe() { ';
  const tree = parser.parse(`${prefix}${text} }`);
  if (!tree) throw new Error(`cannot parse ${text}`);
  try {
    const { rootNode } = tree;
    const statement = rootNode.namedChild(0)?.childForFieldName('body')?.namedChild(0);
    if (rootNode.hasError || !statement) throw new Error(`cannot parse ${text}`);
    return copySyntax(statement, undefined, { row, index: -prefix.length });
  } finally {
    tree.delete();
  }
}

export function parseInitializerArguments(parameters: Syntax): Syntax | undefined {
  const prefix = 'void initializer_probe() { initializer_probe';
  const tree = parser.parse(`${prefix}${parameters.text}; }`);
  if (!tree) return undefined;
  try {
    const { rootNode } = tree;
    if (rootNode.hasError) return undefined;
    const body = rootNode.namedChild(0)?.childForFieldName('body');
    const call = body?.namedChild(0)?.namedChild(0);
    const args = call?.childForFieldName('arguments');
    if (!args || args.endIndex !== prefix.length + parameters.text.length) return undefined;
    const syntax = copySyntax(args, 'value', { row: parameters.row, index: parameters.start - prefix.length });
    rejectUnsupportedSyntax(syntax);
    return syntax;
  } finally {
    tree.delete();
  }
}

function locateErrors(root: Node, errors: SourceDiagnostic[], source: string): SourceDiagnostic[] {
  const thrown = throwOperand(root);
  if (thrown) return thrown;
  if (errors.length === 0) return afterStringLiteral(root, source) ?? errors;
  const strayElse = root
    .descendantsOfType('compound_literal_expression')
    .find(
      (node) =>
        node.hasError === false &&
        node.startPosition.row <= errors[0].row &&
        node.childForFieldName('type')?.text === 'else'
    );
  if (strayElse) return [{ row: strayElse.startPosition.row, message: '対応する if のない else は書けません。' }];
  const firstError = root.descendantsOfType('ERROR')[0];
  const diagnosticRow = errors[0].row;
  const sites = [
    tokenBeforeRow(root, firstError?.startPosition.row ?? diagnosticRow),
    tokenBeforeRow(root, diagnosticRow),
  ];
  for (const previous of new Set(sites)) {
    if (!previous || previous.type === ';' || previous.type === '{') continue;
    const repaired = missingSemicolon(previous, source);
    if (repaired) return repaired;
  }
  return errors;
}

/**
 * A `throw` written as an operand (`x ? x : throw e`), which the grammar reads only as a statement: it parses as a name
 * or an error, so it is reported as the left-out feature it is instead of the syntax error the grammar makes of it.
 */
function throwOperand(root: Node): SourceDiagnostic[] | undefined {
  const name = root
    .descendantsOfType(['identifier', 'namespace_identifier', 'type_identifier'])
    .find((node) => node?.text === 'throw');
  if (name)
    return [
      { row: name.startPosition.row, message: unsupportedMessage('式の中の throw（条件演算子の後ろなどの throw）') },
    ];
}

function afterStringLiteral(root: Node, source: string): SourceDiagnostic[] | undefined {
  for (const string of root.descendantsOfType('concatenated_string')) {
    const parts = string.namedChildren.filter((child) => child.type !== 'comment');
    for (const [index, part] of parts.entries()) {
      const previous = parts[index - 1];
      if (part.type !== 'identifier' || previous?.type !== 'string_literal') continue;
      if (part.startPosition.row <= previous.endPosition.row) continue;
      const repaired = missingSemicolon(previous, source);
      if (repaired) return repaired;
    }
  }
}

function missingSemicolon(previous: Node, source: string): SourceDiagnostic[] | undefined {
  const patched = parser.parse(source.slice(0, previous.endIndex) + ';' + source.slice(previous.endIndex));
  try {
    if (patched && !patched.rootNode.hasError)
      return [{ row: previous.endPosition.row, message: '「;」が足りません。' }];
  } finally {
    patched?.delete();
  }
}

function tokenBeforeRow(node: Node, row: number): Node | undefined {
  if (node.startPosition.row >= row || node.type === 'comment' || node.isMissing) return;
  const children = node.children;
  if (children.length === 0) return node.endPosition.row < row ? node : undefined;
  for (let index = children.length - 1; index >= 0; index--) {
    const previous = tokenBeforeRow(children[index], row);
    if (previous) return previous;
  }
}

/** The `// atomic` annotations of a program, read from its line comments. */
export function findCppTraceAnnotations(source: string): TraceAnnotation[] {
  return traceAnnotationsIn(commentTokens(parser, source).filter((comment) => comment.text.startsWith('//')));
}
