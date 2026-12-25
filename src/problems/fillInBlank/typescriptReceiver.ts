import { ExecutionBudget, ExecutionLimitError } from '../../interpreter/limits';
import { loadParser } from '../../interpreter/treeSitter';
import { withChecker } from '../../typescript/checker/checker';
import type { Type } from '../../typescript/checker/types';

const parser = await loadParser('@willbooster/tree-sitter-typescript/tree-sitter-typescript.wasm');

/** @param memberStart Where the member name after the receiver's dot starts, whether or not a name is there yet. */
export function isTurtleReceiver(source: string, memberStart: number): boolean {
  const tree = parser.parse(`${source.slice(0, memberStart)}member${source.slice(memberStart)}`);
  if (!tree) return false;
  try {
    const member = tree.rootNode.descendantForIndex(memberStart)?.parent;
    const receiver = member?.type === 'member_expression' ? member.childForFieldName('object') : undefined;
    if (!receiver) return false;
    return withChecker(tree.rootNode, new ExecutionBudget(), (checker) => {
      const types = new Map<number, Type | undefined>([[receiver.id, undefined]]);
      checker.expressions.observeTypes(types, () => checker.check());
      const type = types.get(receiver.id);
      return !!type && checker.isLibraryType(type, 'Turtle');
    });
  } catch (error) {
    if (error instanceof ExecutionLimitError) return false;
    throw error;
  } finally {
    tree.delete();
  }
}
