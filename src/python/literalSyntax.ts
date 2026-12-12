import type { Node } from '@willbooster/web-tree-sitter';

import { children } from './convertNodes';

const STRING_PREFIXES = new Set(['', 'r', 'u', 'b', 'f', 't', 'br', 'rb', 'fr', 'rf', 'tr', 'rt']);

export function dictionarySyntaxError(node: Node): string | undefined {
  return children(node)[1]?.type === ',' ? '辞書の { の直後に「,」は書けません。' : undefined;
}

export function stringPrefix(node: Node): string {
  return children(node)[0]
    .text.replace(/['"]+$/, '')
    .toLowerCase();
}

export function stringPrefixError(prefix: string): string | undefined {
  if (prefix.includes('b') && /[fut]/.test(prefix))
    return 'bytes のリテラルには、接頭辞 b と f・u・t を一緒に付けられません。';
  if (prefix.includes('u') && prefix !== 'u') return '接頭辞 u は、ほかの接頭辞と組み合わせられません。';
  if (prefix.includes('t') && prefix.includes('f')) return '接頭辞 t と f は、組み合わせられません。';
  return STRING_PREFIXES.has(prefix) ? undefined : `文字列の接頭辞「${prefix}」は使えません。`;
}
