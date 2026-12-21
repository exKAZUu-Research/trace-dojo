import type { Node } from '@willbooster/web-tree-sitter';

import type { Candidate, Selector } from '../../types';
import { argumentPair, candidate, names } from './candidates';

export function advancedCandidates(root: Node, selectors: ReadonlySet<Selector>, pairs: boolean): Candidate[] {
  const candidates: Candidate[] = [];
  if (selectors.has('assignment') || selectors.has('typeDeclarationKeyword')) candidates.push(...dataTypes(root));
  if (selectors.has('assignment')) candidates.push(...bindings(root));
  if (selectors.has('construction')) candidates.push(...constructors(root));
  if (selectors.has('call') || pairs) candidates.push(...delegateCalls(root, selectors.has('call')));
  if (selectors.has('member')) candidates.push(...members(root));
  if (selectors.has('modifier')) {
    for (const modifier of root.descendantsOfType('modifier')) {
      if (['static', 'override', 'abstract', 'virtual', 'private'].includes(modifier.text))
        candidates.push(candidate(modifier));
    }
  }
  return candidates;
}

function dataTypes(root: Node): Candidate[] {
  return root.descendantsOfType(['class_declaration', 'struct_declaration']).flatMap((type) => {
    const kind = type.children.find((child) => child?.type === 'class' || child?.type === 'struct');
    if (!kind || type.descendantsOfType('method_declaration').length > 0) return [];
    return [candidate(kind, ['class', 'struct'])];
  });
}

function bindings(root: Node): Candidate[] {
  const functions = root.descendantsOfType('local_function_statement').flatMap(names);
  return root.descendantsOfType(['variable_declarator', 'assignment_expression', 'argument']).flatMap((node) => {
    const value = node.lastNamedChild;
    return value && functions.includes(value.text) ? [candidate(value, functions)] : [];
  });
}

function constructors(root: Node): Candidate[] {
  const types = root.descendantsOfType('class_declaration').flatMap(names);
  return root.descendantsOfType('object_creation_expression').flatMap((creation) => {
    const type = creation.childForFieldName('type');
    if (!type || !types.includes(type.text)) return [];
    const args = creation.childForFieldName('arguments');
    return [(args && argumentPair(args)) ?? candidate(type, types)];
  });
}

function delegateCalls(root: Node, includeNames: boolean): Candidate[] {
  const types = root.descendantsOfType('delegate_declaration').flatMap(names);
  if (types.length === 0) return [];
  const declarations = root.descendantsOfType('variable_declaration');
  return root.descendantsOfType('invocation_expression').flatMap((call) => {
    const fn = call.childForFieldName('function');
    const args = call.childForFieldName('arguments');
    if (!fn || !args) return [];
    const variables = declarations
      .filter(
        (declaration) =>
          declaration.endIndex < call.startIndex && types.includes(declaration.childForFieldName('type')?.text ?? '')
      )
      .flatMap((declaration) => declaration.descendantsOfType('variable_declarator').flatMap(names));
    if (!variables.includes(fn.text)) return [];
    const pair = argumentPair(args);
    if (pair) return [pair];
    return includeNames ? [candidate(fn, variables)] : [];
  });
}

function members(root: Node): Candidate[] {
  const fields = root
    .descendantsOfType('field_declaration')
    .flatMap((field) => field.descendantsOfType('variable_declarator').flatMap(names));
  fields.push(...root.descendantsOfType('property_declaration').flatMap(names));
  const methods = root.descendantsOfType('method_declaration').flatMap(names);
  return root.descendantsOfType('member_access_expression').flatMap((access) => {
    const name = access.childForFieldName('name');
    if (!name) return [];
    const options = access.parent?.type === 'invocation_expression' ? methods : fields;
    return options.includes(name.text) ? [candidate(name, options)] : [];
  });
}
