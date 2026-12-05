import type { Node } from '@willbooster/web-tree-sitter';

import { CompileError, type SourceDiagnostic } from '../interpreter/diagnostics';
import { type TraceAnnotation, traceAnnotationsIn } from '../interpreter/traceAnnotations';
import { commentTokens, loadParser, parseSource } from '../interpreter/treeSitter';
import type { CompilationUnit } from './ast';
import { Converter, lateUsingErrors } from './convert';
import { preprocess } from './preprocessor';

const parser = await loadParser('@willbooster/tree-sitter-c-sharp/tree-sitter-c_sharp.wasm');

/** The errors of extension members, which stand for the file's syntax errors when no error lies outside the blocks. */
interface ExtensionErrors {
  errors: SourceDiagnostic[];
  contains: (row: number) => boolean;
}

/** Parses a C# source file, throwing a `CompileError` for invalid or unsupported syntax. */
export function parseCSharp(source: string, isLibrary = false): CompilationUnit {
  const { text, options, lineMap, diagnostics } = isLibrary
    ? { text: source, options: undefined, lineMap: undefined, diagnostics: [] as SourceDiagnostic[] }
    : preprocess(source);
  let unit: CompilationUnit | undefined;
  let syntaxErrors: SourceDiagnostic[] = [];
  let extension: ExtensionErrors | undefined;
  try {
    unit = parseSource(
      parser,
      parenthesizeExpressionStatements(text),
      MISSING_TOKEN_NAMES,
      (root) => ({
        ...new Converter(isLibrary, options?.allowUnsafe ?? false).convertCompilationUnit(root),
        options,
        lineMap,
      }),
      {
        locateErrors: (root: Node, errors: SourceDiagnostic[]) => {
          const located = roslynSyntaxErrors(root, errors);
          if (Array.isArray(located)) return located;
          // Only the converter tells whether the rest of the file has an error, which Roslyn reports in their place.
          extension = located;
          return [];
        },
      }
    );
  } catch (error) {
    if (!(error instanceof CompileError)) throw error;
    syntaxErrors = error.diagnostics;
  }
  if (extension && (unit || syntaxErrors.every((diagnostic) => extension?.contains(diagnostic.row)))) {
    unit = undefined;
    syntaxErrors = extension.errors;
  }
  if (!unit || diagnostics.length > 0) {
    const merged =
      diagnostics.length > 0 ? [...diagnostics, ...syntaxErrors].toSorted((a, b) => a.row - b.row) : syntaxErrors;
    const error = new CompileError(merged);
    throw lineMap ? lineMap.remap(error) : error;
  }
  return unit;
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
function roslynSyntaxErrors(root: Node, all: SourceDiagnostic[]): SourceDiagnostic[] | ExtensionErrors {
  // An extension block's invalid member is also a syntax error to tree-sitter, which Roslyn reports as the member's
  // own error only when the file has no other syntax error.
  const extension = extensionMemberErrors(root);
  const bodies = root.descendantsOfType('extension_body').filter((body): body is Node => body !== null);
  const inExtension = (row: number): boolean =>
    extension.length > 0 && bodies.some((body) => row >= body.startPosition.row && row <= body.endPosition.row);
  const others = syntaxErrorsOutside(root, all, inExtension);
  return extension.length > 0 && others.length === 0 ? { errors: extension, contains: inExtension } : others;
}

/** The syntax errors of a file outside its extension blocks, the first kind found of those Roslyn words first. */
function syntaxErrorsOutside(
  root: Node,
  all: SourceDiagnostic[],
  inExtension: (row: number) => boolean
): SourceDiagnostic[] {
  const outside = (diagnostics: SourceDiagnostic[]): SourceDiagnostic[] =>
    diagnostics.filter((diagnostic) => !inExtension(diagnostic.row));
  const strayElse = outside(strayElseErrors(root) ?? []);
  if (strayElse.length > 0) return strayElse;
  const misplaced = misplacedKeywordError(root);
  if (misplaced && !inExtension(misplaced.row)) return [misplaced];
  const namespaceModifiers = outside(namespaceModifierErrors(root));
  if (namespaceModifiers.length > 0) return namespaceModifiers;
  const diagnostics = missingTokenErrors(root, outside(all));
  for (const error of outermostErrors(root))
    if (!inExtension(error.startPosition.row)) diagnostics.push(...roslynErrorsOf(root, error));
  // A misplaced statement's error is at the statement's start, before any other on its row.
  const statements = diagnostics.length > 0 ? [...misplacedTopLevelStatements(root), ...lateUsingErrors(root)] : [];
  return [...statements, ...diagnostics].toSorted((a, b) => a.row - b.row);
}

/**
 * The top-level statements after a type or namespace declaration, which Roslyn's parser reports (CS8803) beside the
 * file's other syntax errors; the converter reports them for a file without any.
 */
function misplacedTopLevelStatements(root: Node): SourceDiagnostic[] {
  const members = root.namedChildren.filter((child): child is Node => child !== null);
  const firstDeclaration = members.findIndex(
    (member) => member.type !== 'global_statement' && member.type !== 'using_directive' && member.type !== 'comment'
  );
  if (firstDeclaration === -1) return [];
  const statement = members.slice(firstDeclaration).find((member) => member.type === 'global_statement');
  return statement
    ? [
        {
          row: statement.startPosition.row,
          message: 'CS8803: トップレベルのステートメントは、名前空間および型の宣言の前にある必要があります。',
        },
      ]
    : [];
}

/** Roslyn's errors for the tokens tree-sitter found missing, as `; が必要です`. */
function missingTokenErrors(root: Node, errors: SourceDiagnostic[]): SourceDiagnostic[] {
  const diagnostics: SourceDiagnostic[] = [];
  for (const diagnostic of errors) {
    const missing = /^「(.+)」が足りません。$/.exec(diagnostic.message);
    if (!missing) continue;
    const endsDeclaration = missing[1] === ';' && endsDeclarationBeforeMore(root, diagnostic.row);
    const token = endsDeclaration ? ',' : missing[1];
    const message = MISSING_TOKENS[token] ?? `CS1003: 構文エラーです。'${token}' が必要です`;
    diagnostics.push({ row: diagnostic.row, message });
    if (endsDeclaration) diagnostics.push(...skippedDeclarationErrors(root, diagnostic.row));
  }
  return diagnostics;
}

const TYPE_DECLARATION_KEYWORDS = new Set(['class', 'struct', 'interface', 'enum', 'record']);
const NOT_IN_EXTENSION = 'CS9282: このメンバーは拡張ブロックでは使用できません';

/**
 * The errors of the members that an extension block may not declare, which the grammar does not read there: fields,
 * events, constructors, conversion operators, nested types, and indexers, which C# 14 leaves in preview.
 */
function extensionMemberErrors(root: Node): SourceDiagnostic[] {
  return root
    .descendantsOfType('extension_body')
    .flatMap((body) => body?.namedChildren ?? [])
    .flatMap((member) => {
      if (!member) return [];
      const own = extensionMemberMessages(member).map((message) => ({ row: member.startPosition.row, message }));
      // A member the grammar cannot read before another one becomes an ERROR inside the next member's declaration.
      // It comes before the member's own name, where an ERROR after the name is a part of the member itself, as an
      // indexer's parameters or a method's unclosed parameter list.
      const name = member.childForFieldName('name');
      const absorbed =
        member.type === 'ERROR'
          ? []
          : member.namedChildren.filter(
              (child) => child?.type === 'ERROR' && (!name || child.startIndex < name.startIndex)
            );
      return [
        ...absorbed.map((error) => ({ row: (error as Node).startPosition.row, message: NOT_IN_EXTENSION })),
        ...own,
      ];
    });
}

function extensionMemberMessages(member: Node): string[] {
  const name = member.childForFieldName('name');
  const type = member.childForFieldName('type');
  if (member.type === 'ERROR') return [NOT_IN_EXTENSION];
  if (member.type === 'property_declaration' && name?.text === 'this')
    return [
      "CS8652: 機能 '拡張インデクサー' は現在、プレビュー段階であり、*サポートされていません*。プレビュー機能を使用するには、'preview' 言語バージョンを使用してください。",
    ];
  if (member.type === 'property_declaration' && type && TYPE_DECLARATION_KEYWORDS.has(type.text))
    return [NOT_IN_EXTENSION];
  if (member.type === 'method_declaration' && (!name || name.isMissing || name.text === ''))
    return ['CS1520: メソッドは戻り値の型を持たなければなりません', NOT_IN_EXTENSION];
  return [];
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

const NAMESPACE_MEMBER =
  'CS0116: 名前空間にフィールドやメソッド、またはステートメントのようなメンバーを直接含めることはできません';
const NAMESPACE_MODIFIERS = 'CS1671: 名前空間の宣言に、修飾子または属性を指定することはできません';

/**
 * The errors of attributes or modifiers before a `namespace`, which the grammar does not read there: Roslyn reports
 * the first attribute list and the first modifier once each.
 */
function namespaceModifierErrors(root: Node): SourceDiagnostic[] {
  const leaves = leavesOf(root).filter((leaf) => leaf.type !== 'comment');
  const diagnostics: SourceDiagnostic[] = [];
  for (const [index, leaf] of leaves.entries()) {
    if (leaf.type !== 'identifier' || leaf.text !== 'namespace') continue;
    let attribute: Node | undefined;
    let modifier: Node | undefined;
    for (let before = index - 1; before >= 0; before--) {
      const token = leaves[before];
      if (MODIFIERS.has(token.text)) modifier = token;
      else if (token.type === ']' && token.parent?.type === 'attribute_list') {
        const opening = token.parent.firstChild ?? token;
        attribute = opening;
        before = leaves.findIndex((other) => other.id === opening.id);
      } else break;
    }
    const found = [attribute, modifier].filter((token): token is Node => token !== undefined);
    found.sort((a, b) => a.startIndex - b.startIndex);
    // A namespace inside another's body takes its modifiers as a member's of that namespace (CS0116).
    const isNested =
      leaves
        .slice(0, index)
        .reduce((depth, token) => depth + (token.type === '{' ? 1 : token.type === '}' ? -1 : 0), 0) > 0;
    // Roslyn reports a nested one once, at its modifier when it has one, and a top-level one's modifiers each.
    const reported = isNested ? [modifier ?? attribute].filter((token): token is Node => token !== undefined) : found;
    const message = isNested ? NAMESPACE_MEMBER : NAMESPACE_MODIFIERS;
    diagnostics.push(...reported.map((token) => ({ row: token.startPosition.row, message })));
  }
  return diagnostics;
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
  // A type, namespace, or modified member after it ends the declaration, which Roslyn reports as a missing `;`.
  return next !== undefined && next.type !== '}' && !DECLARATION_STARTS.has(next.text);
}

/** The tokens that begin a declaration after a top-level statement, before which Roslyn expects the `;` itself. */
const DECLARATION_STARTS = new Set([
  'class',
  'struct',
  'interface',
  'enum',
  'record',
  'delegate',
  'namespace',
  'using',
  'extern',
  ...MODIFIERS,
]);

/**
 * The errors after a top-level declaration without its `;`, which Roslyn reads on as declarators to skip: up to the
 * next `;`, or else to a `}`, before which it expects the `;` (CS1002); a `}` whose `{` it skipped then closes nothing
 * (CS1022). A skip that stops inside parentheses, at a label's `:`, or before a clause such as `else` leaves Roslyn
 * more errors to report, which only the first stands for here.
 */
function skippedDeclarationErrors(root: Node, row: number): SourceDiagnostic[] {
  const leaves = leavesOf(root).filter((leaf) => !leaf.isMissing && leaf.type !== 'comment');
  const missing = leavesOf(root).find((leaf) => leaf.isMissing && leaf.type === ';' && leaf.startPosition.row === row);
  if (!missing) return [];
  const skip = skippedTokens(
    leaves,
    leaves.findIndex((leaf) => leaf.startIndex >= missing.endIndex)
  );
  if (!skip) return [];
  const diagnostics: SourceDiagnostic[] = [];
  if (leaves[skip.end].type === '}')
    diagnostics.push({ row: leaves[skip.end - 1].startPosition.row, message: MISSING_TOKENS[';'] });
  return unmatchedBraces(root, skip.opened, diagnostics);
}

const NESTING: Record<string, number> = { '(': 1, '[': 1, ')': -1, ']': -1 };

/**
 * Where the skip from a token ends: at the `;` or `}` outside parentheses, with the `{` it passes; or undefined when it
 * meets a `:` or `,` first, or none.
 */
function skippedTokens(leaves: Node[], start: number): { end: number; opened: Node[] } | undefined {
  if (start < 0) return undefined;
  const opened: Node[] = [];
  let depth = 0;
  for (let index = start; index < leaves.length; index++) {
    const { type } = leaves[index];
    if (type === ':' || type === ',' || depth < 0) return undefined;
    if (type === ';' || type === '}') return depth === 0 ? { end: index, opened } : undefined;
    if (type === '{') opened.push(leaves[index]);
    depth += NESTING[type] ?? 0;
  }
  return undefined;
}

/** The skipped `{` of blocks, whose `}` each then stands alone (CS1022), unless a clause follows it. */
function unmatchedBraces(root: Node, opened: Node[], diagnostics: SourceDiagnostic[]): SourceDiagnostic[] {
  for (const brace of opened) {
    const close = brace.parent?.type === 'block' ? lastLeafOf(brace.parent) : undefined;
    if (close?.type !== '}') return [];
    const next = nextLeafOf(root, close);
    if (next && ['else', 'catch', 'finally'].includes(next.type)) return [];
    diagnostics.push({
      row: close.startPosition.row,
      message: 'CS1022: 型、名前空間の定義、またはファイルの終わりが必要です',
    });
  }
  return diagnostics;
}

function outermostErrors(root: Node): Node[] {
  return root.descendantsOfType('ERROR').filter((error): error is Node => error !== null && !hasErrorAncestor(error));
}

function hasErrorAncestor(node: Node): boolean {
  for (let current = node.parent; current; current = current.parent) if (current.type === 'ERROR') return true;
  return false;
}

// code-gauge-allow functionCognitiveComplexity -- Each branch handles one case of the C# rule that the function applies.
function roslynErrorsOf(root: Node, error: Node): SourceDiagnostic[] {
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
    !root.text.slice(charOpening.endIndex, charClosing.startIndex).startsWith('\\')
  )
    return [{ row: charOpening.startPosition.row, message: 'CS1012: 文字リテラルに文字が多すぎます' }];
  if (error.parent?.type === 'compilation_unit' && tokens.every((token) => token.type === '}')) {
    return [{ row: error.startPosition.row, message: 'CS1022: 型、名前空間の定義、またはファイルの終わりが必要です' }];
  }
  return [roslynErrorOf(root, error, tokens, inDeclaration)];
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
function roslynErrorOf(root: Node, error: Node, tokens: Node[], inDeclaration: boolean): SourceDiagnostic {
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
  const previous = previousLeafOf(root, error);
  const first = tokens[0] ?? error;
  if (previous && first.startPosition.row > previous.endPosition.row) {
    return { row: previous.endPosition.row, message: inDeclaration ? MISSING_TOKENS[','] : MISSING_TOKENS[';'] };
  }
  if (previous && ancestorOfType(error, 'variable_declarator') && /^[\p{L}_]/u.test(first.text)) {
    return { row: previous.endPosition.row, message: inDeclaration ? MISSING_TOKENS[','] : MISSING_TOKENS[';'] };
  }
  const next = nextLeafOf(root, error);
  if (tokens.length > 0 && tokens.every((token) => OPERATORS.has(token.type)) && next) {
    return { row: next.startPosition.row, message: `CS1525: '${next.text}' は無効です` };
  }
  return { row: first.startPosition.row, message: `CS1525: '${first.text.split(/\s/)[0]}' は無効です` };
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
  if (node.childCount === 0) return [node];
  return node.children.filter((child): child is Node => child !== null).flatMap(leavesOf);
}

function lastLeafOf(node: Node): Node {
  return leavesOf(node).at(-1) ?? node;
}

function previousLeafOf(root: Node, node: Node): Node | undefined {
  return leavesOf(root).findLast((leaf) => leaf.endIndex <= node.startIndex && leaf.type !== 'comment');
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

/**
 * Parenthesizes expressions that stand as statements, such as `1 + 2;`, which C#'s grammar accepts (the compiler
 * then rejects them as CS0201) but tree-sitter's cannot parse; a parenthesized expression parses, keeping the rows.
 */
function parenthesizeExpressionStatements(source: string): string {
  const tree = parser.parse(source);
  if (!tree) return source;
  try {
    const joined = [...parenthesizedErrors(tree.rootNode), ...parenthesizedSplitStatements(tree.rootNode)];
    const edits = [...joined, ...parenthesizedStatements(tree.rootNode, source, joined)];
    let result = source;
    for (const edit of edits.toSorted((a, b) => b.index - a.index))
      result = result.slice(0, edit.index) + edit.text + result.slice(edit.index);
    return result;
  } finally {
    tree.delete();
  }
}

interface Edit {
  index: number;
  text: string;
}

/** `x + 1;` read as an error `x` and the statement `+ 1;` on the same row, which the edits join as one expression. */
function parenthesizedErrors(root: Node): Edit[] {
  const edits: Edit[] = [];
  for (const error of root.descendantsOfType('ERROR')) {
    const sibling = error?.nextNamedSibling;
    // A top-level statement is wrapped in a global statement.
    const next = sibling?.type === 'global_statement' ? sibling.firstNamedChild : sibling;
    if (
      !error ||
      next?.type !== 'expression_statement' ||
      next.startPosition.row !== error.endPosition.row ||
      !isStatementHolder(error.parent)
    )
      continue;
    const semicolon = next.lastChild;
    if (semicolon?.type !== ';') continue;
    edits.push({ index: error.startIndex, text: '(' }, { index: semicolon.startIndex, text: ')' });
  }
  return edits;
}

/** The statement after one, looking through the global statements that wrap top-level ones. */
function statementAfter(statement: Node): Node | null {
  const holder = statement.parent?.type === 'global_statement' ? statement.parent : statement;
  const next = holder.nextNamedSibling;
  return next?.type === 'global_statement' ? next.firstNamedChild : next;
}

/** `1 + 2;` read as `1` without its `;` and then `+2;`, which the edits join as one expression. */
function parenthesizedSplitStatements(root: Node): Edit[] {
  const edits: Edit[] = [];
  for (const statement of root.descendantsOfType('expression_statement')) {
    const missing = statement?.lastChild;
    if (!statement || !missing?.isMissing || missing.type !== ';') continue;
    const next = statementAfter(statement);
    const operator = next?.firstChild?.firstChild;
    if (next?.type !== 'expression_statement' || next.startPosition.row !== statement.endPosition.row) continue;
    if (!operator || !['+', '-', '*', '/', '%', '==', '!=', '<', '>'].includes(operator.type)) continue;
    const semicolon = next.lastChild;
    if (semicolon?.type !== ';' || semicolon.isMissing) continue;
    edits.push({ index: statement.startIndex, text: '(' }, { index: semicolon.startIndex, text: ')' });
  }
  return edits;
}

/**
 * The edits that parenthesize the other statements with an error inside, such as `x + y;`, `x ? 1 : 2;`, or a `switch`
 * expression, which tree-sitter reads as broken declarations, labels, or blocks: from such a statement to the first
 * `;` of it or of the statements after it whose text parses as an expression once parenthesized.
 */
function parenthesizedStatements(root: Node, source: string, edits: Edit[]): Edit[] {
  const added: Edit[] = [];
  let covered = -1;
  for (const statement of root.descendantsOfType([
    'expression_statement',
    'local_declaration_statement',
    'labeled_statement',
  ])) {
    if (!statement?.hasError || statement.startIndex < covered) continue;
    const holder = statement.parent?.type === 'global_statement' ? statement.parent : statement;
    if (holder === statement && !isStatementHolder(statement.parent)) continue;
    if (edits.some((edit) => edit.index >= statement.startIndex && edit.index < statement.endIndex)) continue;
    const end = expressionEnd(holder, statement.startIndex, source);
    if (end === undefined) continue;
    added.push({ index: statement.startIndex, text: '(' }, { index: end, text: ')' });
    covered = end;
  }
  return added;
}

/** Whether a node holds statements: a block, the compilation unit, or a statement that embeds one, as `if` does. */
function isStatementHolder(node: Node | null): boolean {
  return node !== null && STATEMENT_HOLDERS.has(node.type);
}

const STATEMENT_HOLDERS = new Set([
  'block',
  'compilation_unit',
  'if_statement',
  'while_statement',
  'do_statement',
  'for_statement',
  'foreach_statement',
]);

/** The position of the first `;`, of a statement or of a few after it, up to which the text from `start` parses. */
function expressionEnd(holder: Node, start: number, source: string): number | undefined {
  // Roslyn reads `a ? b` as a declaration of a nullable type, so `a ? b : c;` is not an expression to it.
  if (/^[A-Z_a-z]\w*\s*\?\s*[@A-Z_a-z]/u.test(source.slice(start))) return undefined;
  let current: Node | null = holder;
  for (let count = 0; current && count < 8; count++, current = current.nextNamedSibling) {
    const semicolon = lastToken(current);
    if (semicolon.type !== ';' || semicolon.isMissing) continue;
    if (parsesAsExpression(source.slice(start, semicolon.startIndex))) return semicolon.startIndex;
  }
  return undefined;
}

function lastToken(node: Node): Node {
  let current = node;
  while (current.lastChild) current = current.lastChild;
  return current;
}

/** Whether a text parses without errors as a parenthesized expression statement. */
function parsesAsExpression(text: string): boolean {
  const tree = parser.parse(`class C { void M() { (${text}); } }`);
  if (!tree) return false;
  try {
    return !tree.rootNode.hasError;
  } finally {
    tree.delete();
  }
}

/** The `// atomic` annotations of a source, read from its line comments. */
export function findCSharpTraceAnnotations(source: string): TraceAnnotation[] {
  return traceAnnotationsIn(commentTokens(parser, source).filter((comment) => comment.text.startsWith('//')));
}
