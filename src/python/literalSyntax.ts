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

/** The undecoded texts and the interpolations between the quotes of a string, in their order. */
export function stringSpans(string: Node): (string | Node)[] {
  const nodes = children(string);
  const start = nodes[0];
  const isFormatted = /[ft]/.test(stringPrefix(string));
  const spans: (string | Node)[] = [];
  let position = start.endIndex;
  const pushText = (end: number): void => {
    if (end <= position) return;
    const text = string.text.slice(position - string.startIndex, end - string.startIndex);
    spans.push(isFormatted ? text.replaceAll('{{', '{').replaceAll('}}', '}') : text);
  };
  for (const node of nodes) {
    if (node.type !== 'interpolation') continue;
    pushText(node.startIndex);
    spans.push(node);
    position = node.endIndex;
  }
  // The grammar's string_end of a raw string such as r"\\" also covers the text, so the quote alone is measured.
  pushText(string.endIndex - start.text.replace(/^[a-zA-Z]+/, '').length);
  return spans;
}
