import type { Node } from '@willbooster/web-tree-sitter';

import { loadParser, parseSource } from '../../../../interpreter/treeSitter';
import { descendants, isInPattern, meaningfulChildren } from './sourceFacts';
import { VariableUsage } from './variableUsage';

const parser = await loadParser('@willbooster/tree-sitter-rust/tree-sitter-rust.wasm');

/** Methods of the standard library that borrow their receiver mutably, as every movement of a turtle does. */
const MUTATING_METHODS = [
  '前に進む',
  '後に戻る',
  '右を向く',
  '左を向く',
  'push',
  'push_str',
  'pop',
  'remove',
  'insert',
];

/**
 * Whether rustc would warn about a program that compiles: a variable, an assigned value, or an item that nothing uses,
 * a `mut` that nothing needs, an assignment to itself, or a `match` arm that another arm shadows. The interpreter
 * reports none of these, but a learner who runs the program elsewhere would see the warning point at the bug.
 */
export function hasCompilerWarning(source: string): boolean {
  try {
    return parseSource(
      parser,
      source,
      {},
      (root) =>
        hasUnusedItem(root) ||
        descendants(root, 'function_item').some((item) =>
          new VariableUsage(item, mutatingMethods(root)).hasWarning()
        ) ||
        descendants(root, 'match_expression').some((match) => hasUnreachableArm(match)) ||
        descendants(root, 'assignment_expression').some(
          (node) => node.childForFieldName('left')?.text === node.childForFieldName('right')?.text
        )
    );
  } catch {
    // The interpreter rejects a program that does not parse.
    return false;
  }
}

function hasUnusedItem(root: Node): boolean {
  const items = descendants(root, 'function_item', 'function_signature_item', 'const_item', 'enum_variant');
  const declared = new Set(items.map((item) => item.childForFieldName('name')?.id));
  const used = new Set(
    descendants(root, 'identifier', 'field_identifier')
      .filter((name) => !declared.has(name.id) && !isVariantPattern(name) && !isInUse(name))
      .map((name) => name.text)
  );
  return items
    .filter((item) => !isRequiredByTrait(item))
    .map((item) => item.childForFieldName('name')?.text ?? 'main')
    .some((name) => name !== 'main' && !used.has(name));
}

function isInUse(name: Node): boolean {
  for (let node = name.parent; node; node = node.parent) if (node.type === 'use_declaration') return true;
  return false;
}

function isRequiredByTrait(item: Node): boolean {
  return !!item.parent?.parent?.childForFieldName('trait');
}

/** An enum's variant that only a pattern names is never constructed. */
function isVariantPattern(name: Node): boolean {
  return name.parent?.type === 'scoped_identifier' && isInPattern(name);
}

function mutatingMethods(root: Node): Set<string> {
  const own = descendants(root, 'function_item', 'function_signature_item').filter((item) =>
    descendants(item.childForFieldName('parameters') ?? item, 'self_parameter').some((self) =>
      /^&\s*mut\b/.test(self.text)
    )
  );
  return new Set([...MUTATING_METHODS, ...own.map((item) => item.childForFieldName('name')?.text ?? '')]);
}

function hasUnreachableArm(match: Node): boolean {
  const covered: [number, number][] = [];
  for (const arm of meaningfulChildren(match.childForFieldName('body') ?? match)) {
    const pattern = arm.childForFieldName('pattern');
    if (!pattern || pattern.childForFieldName('condition')) continue;
    const ranges = pattern.text.split('|').flatMap((text) => {
      const [, first, last] = /^\s*(-?\d+)(?:\s*\.\.=\s*(-?\d+))?\s*$/.exec(text) ?? [];
      return first === undefined ? [] : [[Number(first), Number(last ?? first)] as [number, number]];
    });
    for (const [first, last] of ranges) {
      if (isCovered(first, last, covered)) return true;
      covered.push([first, last]);
    }
  }
  return false;
}

function isCovered(first: number, last: number, covered: readonly [number, number][]): boolean {
  let next = first;
  for (const [from, to] of covered.toSorted((a, b) => a[0] - b[0])) if (from <= next && next <= to) next = to + 1;
  return next > last;
}
