import type { Node } from '@willbooster/web-tree-sitter';

import { CompileError } from '../interpreter/diagnostics';
import { emptyListItem } from '../interpreter/emptyListItem';
import type { TranslationUnit } from './ast';
import { C17_KEYWORDS } from './lexer';
import { CSyntaxError } from './syntaxDiagnostics';

const RESTRICTED_OPERANDS: Record<string, readonly string[]> = {
  binary_expression: ['left', 'right'],
  unary_expression: ['argument'],
  pointer_expression: ['argument'],
  update_expression: ['argument'],
  sizeof_expression: ['value'],
  conditional_expression: ['condition', 'alternative'],
};

export function validateSyntax(root: Node, checkFeature: (node: Node) => void): void {
  const pending = [root];
  while (pending.length > 0) {
    const node = pending.pop()!;
    checkFeature(node);
    validateDeclarationType(node);
    if (node.type === 'macro_specifier')
      throw new CSyntaxError(node, `「${node.text}」は型や指定子として宣言されていません。`);
    for (const name of RESTRICTED_OPERANDS[node.type] ?? []) {
      const operand = node.childForFieldName(name);
      if (operand?.type === 'assignment_expression')
        throw new CSyntaxError(operand, '代入する左側には、変数や配列の要素などを書いてください。');
    }
    if (node.type === 'argument_list') validateArguments(node);
    pending.push(...node.namedChildren.toReversed());
  }
}

function validateArguments(node: Node): void {
  const children = node.children.filter((child) => child?.type !== 'comment');
  const comma = emptyListItem(children);
  if (comma)
    fail(
      comma,
      comma === children.at(-2) ? '引数の最後のコンマの後には式が必要です。' : 'コンマの前には引数が必要です。'
    );
}

function validateDeclarationType(node: Node): void {
  const type = node.childForFieldName('type');
  if (!type || !['struct_specifier', 'union_specifier', 'enum_specifier'].includes(type.type)) return;
  const body = type.childForFieldName('body');
  if (!body) return;
  const extraType = declarationTypeNodes(node).find((child) => child.startIndex >= type.endIndex);
  if (extraType) throw new CompileError([{ row: body.endPosition.row, message: '「;」が足りません。' }]);
}

export function declarationTypeNodes(node: Node): Node[] {
  const first = node.childForFieldName('type');
  const end = node.childForFieldName('declarator')?.startIndex ?? node.endIndex;
  return node.namedChildren.filter(
    (child) =>
      child.startIndex < end &&
      (child.id === first?.id ||
        [
          'primitive_type',
          'sized_type_specifier',
          'type_identifier',
          'struct_specifier',
          'union_specifier',
          'enum_specifier',
        ].includes(child.type))
  );
}

function fail(node: Node, message: string): never {
  throw new CompileError([{ row: node.startPosition.row, message }]);
}

const NAME_FIELDS = new Set(['name', 'tag', 'label', 'field', 'member']);

export function validateNames(root: TranslationUnit): void {
  const pending: object[] = [root];
  while (pending.length > 0) {
    const item = pending.pop()!;
    const row = 'row' in item && typeof item.row === 'number' ? item.row : 0;
    for (const [key, value] of Object.entries(item)) {
      if (NAME_FIELDS.has(key) && typeof value === 'string' && C17_KEYWORDS.has(value)) {
        throw new CompileError([{ row, message: `「${value}」は予約語なので名前には使えません。` }]);
      }
      if (value && typeof value === 'object') pending.push(value);
    }
  }
}
