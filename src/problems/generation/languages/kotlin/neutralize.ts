import type { Node } from '@willbooster/web-tree-sitter';

import { parseSource } from '../../../../interpreter/treeSitter';
import type { Candidate } from '../../types';
import { kotlinParser } from './collectCandidates';
import { isVariableUse, meaningfulChildren } from './sourceFacts';

const COMPOUND_STATEMENTS = new Set([
  'if_expression',
  'when_expression',
  'for_statement',
  'while_statement',
  'do_while_statement',
  'try_expression',
]);
const JUMPS = new Set(['return_expression', 'throw_expression', 'break_expression', 'continue_expression']);
/** Far enough from every number of the course programs that a value which matters changes the turtles or the lines run. */
const SHIFT = 90;

/** The programs that reach the target only when the text of the range does not matter. */
export function neutralizedPrograms(source: string, { start, end }: Candidate): string[] {
  return parseSource(kotlinParser, source, { identifier: '名前' }, (root) => {
    const programs = new Set<string>();
    const add = (from: number, to: number, text: string): void => {
      programs.add(source.slice(0, from) + text + source.slice(to));
    };
    // `Unit` works for an unused loop variable, and `;` for an `else` whose branch does not matter.
    add(start, end, 'Unit');
    add(start, end, ';');
    const target = root.descendantForIndex(start, end);
    if (target?.type === 'else' && target.parent) {
      const branch = meaningfulChildren(target.parent).at(-1)!;
      add(branch.startIndex, branch.endIndex, '{ throw Error() }');
      if (target.parent.type === 'if_expression') add(start, end, '; if (false)');
    }
    // An `Error` passes the handlers of the course programs, which catch exceptions, so it shows whether the code runs.
    for (let node = target; node; node = node.parent) {
      add(node.startIndex, node.endIndex, '(throw Error())');
      if (!isStatement(node)) continue;
      if (!COMPOUND_STATEMENTS.has(node.type)) add(node.startIndex, node.endIndex, 'Unit');
      break;
    }
    for (const text of target ? otherValues(target, start, end) : []) add(start, end, text);
    return [...programs];
  });
}

/**
 * The range with another value for the whole of it, or for one number or variable in it. The value must fit the type of
 * the original, which the compiler checks: `90 + x` fits only a number, `!x` a truth value and `"" + 90 + x` a string.
 */
function otherValues(node: Node, start: number, end: number): string[] {
  const changed = (part: Node, text: string): string =>
    node.text.slice(start - node.startIndex, part.startIndex - node.startIndex) +
    text +
    node.text.slice(part.endIndex - node.startIndex, end - node.startIndex);
  const texts = node
    .descendantsOfType(['number_literal', 'identifier'])
    .filter((part) => part !== null && part.startIndex >= start && part.endIndex <= end)
    .filter((part) => part.type === 'number_literal' || isVariableUse(part))
    .map((part) => changed(part, `(${SHIFT} + ${part.text})`));
  if (node.startIndex !== start || node.endIndex !== end || !node.isNamed || JUMPS.has(node.type) || isStatement(node))
    return texts;
  // Moving a negative number down keeps it negative, as moving a positive one up keeps it positive.
  return [
    ...texts,
    `(${node.text.startsWith('-') ? -SHIFT : SHIFT} + (${node.text}))`,
    `!(${node.text})`,
    `"" + ${SHIFT} + (${node.text})`,
  ];
}

/** Whether a node is a statement of a block, or the only one of a branch or loop without braces. */
function isStatement(node: Node): boolean {
  const { parent } = node;
  if (!parent || !node.isNamed || node.type === 'block') return false;
  if (parent.type === 'block') return true;
  if (parent.type === 'if_expression') return parent.childForFieldName('condition')?.id !== node.id;
  return (
    ['when_entry', 'for_statement', 'while_statement'].includes(parent.type) &&
    meaningfulChildren(parent).at(-1)?.id === node.id
  );
}
