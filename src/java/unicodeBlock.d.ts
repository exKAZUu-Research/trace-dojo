declare module 'unicode-block' {
  export function listUnicodeBlocks(): Set<string>;
  export function unicodeBlockInfo(name: string): { first: number; last: number } | undefined;
}
