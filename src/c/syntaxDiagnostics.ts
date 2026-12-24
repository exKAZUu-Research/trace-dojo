import type { Node } from '@willbooster/web-tree-sitter';

import { CompileError, type SourceDiagnostic } from '../interpreter/diagnostics';
import { ExecutionBudget } from '../interpreter/limits';
import type { LanguageParser } from '../interpreter/treeSitter';
import { C17_KEYWORDS } from './lexer';
import {
  sizeofTypeFollowers,
  type SourceToken,
  sourceTokens,
  syntaxBoundaryFollowers,
  type TypeScope,
} from './syntaxTokens';

export function cSyntaxDiagnostics(
  parser: LanguageParser,
  source: string,
  root: Node,
  errors: SourceDiagnostic[],
  context: { headerTypes: readonly string[]; typeScopes: readonly TypeScope[]; errorOffset?: number }
): SourceDiagnostic[] {
  if (errors.length === 0) return errors;
  const { headerTypes, typeScopes, errorOffset } = context;
  const budget = new ExecutionBudget();
  budget.spend(source.length);
  const failure = errorOffset === undefined ? firstRecovery(parser, source, budget) : undefined;
  if (!failure && errorOffset === undefined) return errors;
  const illegal = firstIllegalConstruct(root, headerTypes);
  const next = errorOffset === undefined ? nextToken(source, failure!) : { offset: errorOffset, row: errors[0].row };
  if (illegal && errorOffset === illegal.startIndex)
    return [{ row: illegal.startPosition.row, message: 'ここには関数の定義や文を書けません。' }];
  const tokens = sourceTokens(source, budget);
  const names = knownTypes(root, headerTypes);
  const earlyError = invalidCToken(root);
  if (earlyError && earlyError.startIndex < next.offset) {
    next.offset = earlyError.startIndex;
    next.row = earlyError.startPosition.row;
  }
  const candidates = [
    ...sizeofTypeFollowers(tokens, typeScopes, names, budget),
    ...syntaxBoundaryFollowers(tokens, declarationStarts(root, budget), typeScopes, names, budget),
  ]
    .filter((token) => token.start < next.offset)
    .toSorted((a, b) => a.start - b.start);
  let semicolon: number | undefined;
  for (const candidate of candidates) {
    semicolon = missingSemicolonRow(parser, source, tokens, candidate.start, budget);
    if (semicolon !== undefined) break;
  }
  semicolon ??= missingSemicolonRow(parser, source, tokens, next.offset, budget);
  const row = semicolon ?? next.row;
  if (illegal && illegal.startPosition.row <= row)
    return [{ row: illegal.startPosition.row, message: 'ここには関数の定義や文を書けません。' }];
  return [{ row, message: semicolon !== undefined ? '「;」が足りません。' : errors[0].message }];
}

/**
 * The first statement without its `;`, which the grammar accepts when a line ends with a call or a name, as macros can
 * be statements. The preprocessor has already expanded those.
 */
export function unterminatedStatement(root: Node): SourceDiagnostic | undefined {
  for (const statement of root.descendantsOfType(['expression_statement', 'macro_block_statement'])) {
    const code =
      statement.type === 'macro_block_statement' ? statement.childForFieldName('macro') : statement.firstNamedChild;
    // Recovery can also end a statement in the middle of code with another error.
    const isRecovered = !code || code.hasError || statement.children.some(({ isError }) => isError);
    if (!isRecovered && !statement.children.some(({ type }) => type === ';'))
      return { row: code.endPosition.row, message: '「;」が足りません。' };
  }
  return undefined;
}

function declarationStarts(root: Node, budget: ExecutionBudget): number[] {
  const starts: number[] = [];
  const pending = [root];
  while (pending.length > 0) {
    budget.spend();
    const node = pending.pop()!;
    if (
      node.isError ||
      (node.parent?.type === 'translation_unit' &&
        ['struct_specifier', 'union_specifier', 'enum_specifier'].includes(node.type)) ||
      (['declaration', 'type_definition', 'function_definition', 'field_declaration', 'expression_statement'].includes(
        node.type
      ) &&
        (node.type === 'expression_statement' || node.childForFieldName('type')))
    )
      starts.push(node.startIndex);
    pending.push(...node.namedChildren);
  }
  return starts;
}

export class CSyntaxError extends CompileError {
  readonly offset: number;

  constructor(node: Node, message: string, position?: { row: number; offset: number }) {
    super([{ row: position?.row ?? node.startPosition.row, message }]);
    this.offset = position?.offset ?? node.startIndex;
  }
}

interface RecoveryPosition {
  row: number;
  column: number;
}

// code-gauge-allow functionCognitiveComplexity -- One callback tracks the parser versions and first recovery cycle while its logger is installed.
function firstRecovery(parser: LanguageParser, source: string, budget: ExecutionBudget): RecoveryPosition | undefined {
  const positions = new Map<string, { row: number; column: number }>();
  let failure: RecoveryPosition | undefined;
  let settled = false;
  // Branch-local failures are speculative; capture the parser's first resumed recovery cycle.
  // Tree-sitter's logger reports byte columns; this runtime supplies UTF-16 input.
  const tree = parser.parse(source, undefined, (message, isLex) => {
    if (settled || isLex) return;
    budget.spend();
    const process = /^process version:(\d+), .*row:(\d+), col:(\d+)/.exec(message);
    if (process) {
      if (failure) settled = true;
      else positions.set(process[1], { row: Number(process[2]), column: Number(process[3]) / 2 });
      return;
    }
    const resume = /^resume version:(\d+)/.exec(message);
    if (resume && !failure) {
      const position = positions.get(resume[1]);
      if (position) failure = position;
    }
  });
  if (tree && !tree.rootNode.hasError) failure = undefined;
  tree?.delete();
  return failure;
}

function nextToken(source: string, position: RecoveryPosition): { offset: number; row: number } {
  const lines = source.split('\n');
  let at = lines.slice(0, position.row).reduce((length, line) => length + line.length + 1, 0) + position.column;
  let row = position.row;
  while (at < source.length && /\s/.test(source[at])) {
    if (source[at] === '\n') row++;
    at++;
  }
  return { offset: at, row: at === source.length ? lines.length - (source.endsWith('\n') ? 2 : 1) : row };
}

function missingSemicolonRow(
  parser: LanguageParser,
  source: string,
  tokens: SourceToken[],
  failureOffset: number,
  budget: ExecutionBudget
): number | undefined {
  const previous = tokens.findLast((token) => token.end <= failureOffset);
  if (!previous || ['return', ';', '{'].includes(previous.token.text)) return;
  const end = previous.end;
  budget.spend(source.length);
  const patched = source.slice(0, end) + ';' + source.slice(end);
  const recovered = firstRecovery(parser, patched, budget);
  if (!recovered) return previous.token.row;
  const next = nextToken(patched, recovered).offset;
  if (next - (next > end ? 1 : 0) > failureOffset) return previous.token.row;
  return undefined;
}

function invalidCToken(root: Node): Node | undefined {
  const invalid = [
    ...root
      .descendantsOfType('concatenated_string')
      .flatMap((node) =>
        node.namedChildren.filter((child) => child.type !== 'string_literal' && child.type !== 'comment')
      ),
    ...root.descendantsOfType(['update_expression', 'pointer_expression']).flatMap((node) => invalidLvalueToken(node)),
  ];
  return invalid.toSorted((a, b) => a.startIndex - b.startIndex)[0];
}

function invalidLvalueToken(node: Node): Node[] {
  const operand = node.childForFieldName('argument');
  const operator = node.childForFieldName('operator');
  if (!operand || !operator) return [];
  const prefix = operator.startIndex < operand.startIndex;
  return operand.type === 'update_expression' && prefix && (node.type === 'update_expression' || operator.type === '&')
    ? [operator]
    : [];
}

function knownTypes(root: Node, headerTypes: readonly string[]): ReadonlySet<string> {
  const types = new Set(headerTypes);
  for (const definition of root.descendantsOfType('type_definition'))
    for (const name of definition.childrenForFieldName('declarator')) types.add(firstNamedLeaf(name).text);
  return types;
}

function firstIllegalConstruct(root: Node, headerTypes: readonly string[]): Node | undefined {
  const typedefs = knownTypes(root, headerTypes);
  const pending = [root];
  while (pending.length > 0) {
    const node = pending.pop()!;
    if (node.type === 'function_definition' && node.parent?.type === 'compound_statement') {
      const declarator = node.childForFieldName('declarator');
      if (
        declarator &&
        !declarator.hasError &&
        !C17_KEYWORDS.has(firstNamedLeaf(declarator).text) &&
        declarator.descendantsOfType('macro_specifier').length === 0 &&
        isFunctionDeclarator(declarator)
      )
        return node.childForFieldName('body') ?? node;
    }
    if (
      node.parent?.type === 'translation_unit' &&
      node.type.endsWith('_statement') &&
      !typedefs.has(firstNamedLeaf(node).text)
    )
      return node;
    pending.push(...node.namedChildren.toReversed());
  }
  return undefined;
}

function isFunctionDeclarator(node: Node): boolean {
  let current: Node | undefined = node;
  let kind: string | undefined;
  while (current) {
    if (
      current.type === 'function_declarator' &&
      current.childForFieldName('parameters')?.endIndex !== current.endIndex
    )
      return false;
    if (['function_declarator', 'pointer_declarator', 'array_declarator'].includes(current.type)) kind = current.type;
    current =
      current.childForFieldName('declarator') ??
      (current.type === 'parenthesized_declarator' ? (current.firstNamedChild ?? undefined) : undefined);
  }
  return kind === 'function_declarator';
}

function firstNamedLeaf(node: Node): Node {
  let leaf = node;
  while (leaf.firstNamedChild) leaf = leaf.firstNamedChild;
  return leaf;
}
