import { listUnicodeBlocks, unicodeBlockInfo } from 'unicode-block';

const legacyNames = new Map([
  ['Greek and Coptic', 'GREEK'],
  ['Cyrillic Supplement', 'CYRILLIC_SUPPLEMENTARY'],
  ['Combining Diacritical Marks for Symbols', 'COMBINING_MARKS_FOR_SYMBOLS'],
]);
const blocks = new Map<string, string>();
for (const name of listUnicodeBlocks()) {
  const range = unicodeBlockInfo(name);
  if (!range) continue;
  const source = `[\\u{${range.first.toString(16)}}-\\u{${range.last.toString(16)}}]`;
  const upper = name.toUpperCase();
  blocks.set(upper, source);
  blocks.set(upper.replaceAll(' ', ''), source);
  blocks.set(legacyNames.get(name) ?? upper.replaceAll(/[- ]/g, '_'), source);
}

export function javaRegexBlock(name: string): string | undefined {
  return blocks.get(name.toUpperCase());
}
