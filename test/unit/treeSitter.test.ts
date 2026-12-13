import { expect, test } from 'vitest';

import { loadParser, parseTree } from '../../src/interpreter/treeSitter';

test('a cancelled program cannot resume in the next parse or disturb a retained tree', async () => {
  const c = await loadParser('@willbooster/tree-sitter-c/tree-sitter-c.wasm');
  const python = await loadParser('@willbooster/tree-sitter-python/tree-sitter-python.wasm');
  const retained = parseTree(c, 'int count;');
  try {
    const cancelled = new Error('budget exhausted');
    expect(() =>
      parseTree(python, 'item = 1\n'.repeat(1000), () => {
        throw cancelled;
      })
    ).toThrow(cancelled);
    const next = parseTree(python, 'pass');
    try {
      expect(next.rootNode.toString()).toBe('(module (pass_statement))');
      expect(retained.rootNode.descendantsOfType('identifier').map((node) => node.text)).toEqual(['count']);
    } finally {
      next.delete();
    }
  } finally {
    retained.delete();
  }
});
