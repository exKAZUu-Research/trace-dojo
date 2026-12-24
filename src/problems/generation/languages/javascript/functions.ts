import type { Node } from '@willbooster/web-tree-sitter';

import type { Candidate, Selector } from '../../types';

export function functionCandidates(
  root: Node,
  selectors: ReadonlySet<Selector>,
  blank: boolean,
  argumentList: boolean
): Candidate[] {
  const includePairs = selectors.has('call') || argumentList;
  if (!selectors.has('return') && !includePairs) return [];
  const candidates: Candidate[] = [];
  const pairs = new Set<string>();
  for (const fn of root.namedChildren) {
    if (fn?.type !== 'function_declaration') continue;
    const parameters = fn.childForFieldName('parameters')?.namedChildren ?? [];
    if (parameters.some((parameter) => parameter?.type !== 'identifier')) continue;
    const name = fn.childForFieldName('name');
    if (includePairs && name && parameters.length === 2) pairs.add(name.text);
    const body = fn.childForFieldName('body');
    if (body && selectors.has('return'))
      candidates.push(
        ...returns(
          body,
          parameters.map((parameter) => parameter!.text),
          blank
        )
      );
  }
  if (pairs.size > 0)
    candidates.push(...root.descendantsOfType('call_expression').flatMap((call) => argumentPair(call, pairs)));
  return candidates;
}

function returns(body: Node, names: string[], blank: boolean): Candidate[] {
  const candidates: Candidate[] = [];
  for (const statement of body.namedChildren) {
    if (statement?.type === 'lexical_declaration') names.push(...initializedNames(statement));
    if (statement?.type !== 'return_statement') continue;
    const result = statement.firstNamedChild;
    if (!result) continue;
    if (blank) {
      candidates.push({ start: statement.startIndex, end: statement.startIndex + 'return'.length, replacements: [] });
    } else if (result.type === 'identifier' && names.includes(result.text)) {
      candidates.push({ start: result.startIndex, end: result.endIndex, replacements: [...names] });
    }
  }
  return candidates;
}

function initializedNames(declaration: Node): string[] {
  const names: string[] = [];
  for (const variable of declaration.namedChildren) {
    const name = variable?.childForFieldName('name');
    if (name?.type === 'identifier' && variable?.childForFieldName('value')) names.push(name.text);
  }
  return names;
}

export function argumentPair(call: Node, pairs: ReadonlySet<string>): Candidate[] {
  const callee = call.childForFieldName(call.type === 'new_expression' ? 'constructor' : 'function');
  const args = call.childForFieldName('arguments')?.namedChildren;
  if (callee?.type !== 'identifier' || !pairs.has(callee.text) || args?.length !== 2) return [];
  const [first, second] = args;
  if (!first || !second || !simpleArgument(first) || !simpleArgument(second)) return [];
  return [
    {
      start: first.startIndex,
      end: second.endIndex,
      replacements: [`${second.text}, ${first.text}`],
    },
  ];
}

function simpleArgument(argument: Node): boolean {
  return argument.type === 'identifier' || (argument.type === 'number' && /^\d+$/.test(argument.text));
}
