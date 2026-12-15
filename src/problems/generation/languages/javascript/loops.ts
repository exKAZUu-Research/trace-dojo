import type { Node } from '@willbooster/web-tree-sitter';

import type { Candidate, Selector } from '../../types';

export function loopCandidates(root: Node, selectors: ReadonlySet<Selector>): Candidate[] {
  const candidates: Candidate[] = [];
  const types: string[] = [];
  if (selectors.has('updateOperator')) types.push('update_expression');
  if (selectors.has('break')) types.push('break_statement');
  if (selectors.has('continue')) types.push('continue_statement');
  if (types.length === 0) return [];
  const swap = selectors.has('break') && selectors.has('continue');
  for (const node of root.descendantsOfType(types)) {
    const candidate = loopCandidate(node, swap);
    if (candidate) candidates.push(candidate);
  }
  return candidates;
}

function loopCandidate(node: Node, swap: boolean): Candidate | undefined {
  const update = node.type === 'update_expression';
  if (update && node.parent?.type !== 'expression_statement') return;
  const token = update ? node.childForFieldName('operator') : node.firstChild;
  if (!token) return;
  if (update && node.parent?.parent?.type === 'program') return topLevelUpdate(node, token);
  if (node.childForFieldName('label') || !insideCountedLoop(node)) return;
  const replacements = !update && swap ? [token.text === 'break' ? 'continue' : 'break'] : [];
  return { start: token.startIndex, end: token.endIndex, replacements };
}

function topLevelUpdate(node: Node, token: Node): Candidate | undefined {
  const target = node.childForFieldName('argument');
  if (target?.type !== 'identifier' || target.endIndex > token.startIndex) return;
  return { start: token.startIndex, end: token.endIndex, replacements: [token.text === '++' ? '--' : '++'] };
}

function insideCountedLoop(node: Node): boolean {
  const target = node.childForFieldName('argument');
  if (target && target.type !== 'identifier') return false;
  let found = false;
  for (let scope = node.parent; scope; scope = scope.parent) {
    if (scope.type === 'program') break;
    if (['expression_statement', 'statement_block', 'if_statement', 'else_clause'].includes(scope.type)) continue;
    if (scope.type !== 'for_statement') return false;
    const counter = countedLoopCounter(scope);
    if (!counter || target?.text === counter) return false;
    if (!target) return true;
    found = true;
  }
  return found;
}

function countedLoopCounter(loop: Node): string | undefined {
  const header = loop.childForFieldName('header');
  const condition = header?.childForFieldName('condition');
  const increment = header?.childForFieldName('increment');
  const counter = condition?.childForFieldName('left');
  if (counter?.type !== 'identifier' || condition?.childForFieldName('right')?.type !== 'number') return;
  if (increment?.type !== 'update_expression' || increment.childForFieldName('argument')?.text !== counter.text) return;
  const body = loop.childForFieldName('body');
  if (!body || writesCounter(body, counter.text)) return;
  const comparison = condition.childForFieldName('operator')?.text;
  const update = increment.childForFieldName('operator')?.text;
  if ((comparison === '<' || comparison === '<=') && update === '++') return counter.text;
  if ((comparison === '>' || comparison === '>=') && update === '--') return counter.text;
}

function writesCounter(body: Node, counter: string): boolean {
  return body
    .descendantsOfType(['assignment_expression', 'augmented_assignment_expression', 'update_expression'])
    .some(
      (write) => write.childForFieldName(write.type === 'update_expression' ? 'argument' : 'left')?.text === counter
    );
}
