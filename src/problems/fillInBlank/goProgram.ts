import type { Node } from '@willbooster/web-tree-sitter';

import { loadParser, parseTree } from '../../interpreter/treeSitter';

const parser = await loadParser('@willbooster/tree-sitter-go/tree-sitter-go.wasm');

/** Stands for the word that the learner is typing, so that the text around it parses. */
const WORD = '入力中';

const VALUE_PARENTS = new Set(['argument_list', 'expression_list', 'literal_element']);

/** What a program that may still have syntax errors offers at a word. */
export interface GoCompletionSite {
  /** The expression before the word's dot: its type without pointers, such as `Turtle` or `[]Turtle`, and its text. */
  receiver?: { type: string | undefined; text: string };
  /** Whether the member after the receiver is a value, such as an argument, rather than a statement of its own. */
  isValue: boolean;
  /** The fields and methods of the receiver. */
  members: string[];
  /** The names of the program, and in a struct literal its fields. */
  names: string[];
}

/** Reads the program for the word between `from` and `to`. */
export function goCompletionSite(source: string, from: number, to: number): GoCompletionSite {
  // An unfilled `【1】` is no token of Go, and a block that is not closed yet hides what it contains.
  const program = (source.slice(0, from) + WORD + source.slice(to)).replaceAll(/[【】]/g, '_');
  const unclosed = Math.max(0, program.split('{').length - program.split('}').length);
  const tree = parseTree(parser, program + '\n}'.repeat(unclosed));
  try {
    const root = tree.rootNode;
    const word = root.descendantForIndex(from, from + WORD.length - 1);
    const operand = word?.parent?.type === 'selector_expression' ? word.parent.childForFieldName('operand') : undefined;
    if (operand && operand.id !== word?.id) {
      const type = typeOf(operand);
      return {
        receiver: { type, text: operand.text },
        isValue: VALUE_PARENTS.has(parentOutsideParentheses(word?.parent)?.type ?? ''),
        members: [...membersOf(type, root).keys()],
        names: [],
      };
    }
    const packages = root
      .descendantsOfType('import_spec')
      .map((spec) => spec.childForFieldName('path')!.text.replaceAll(/^"|"$/g, ''));
    const names = root
      .descendantsOfType(['identifier', 'type_identifier', 'label_name'])
      .map(({ text }) => text)
      .filter((name) => name && name !== WORD && !/^_\d*_?$/.test(name));
    return { isValue: false, members: [], names: [...new Set([...literalFields(word), ...packages, ...names])] };
  } finally {
    tree.delete();
  }
}

function parentOutsideParentheses(expression: Node | null | undefined): Node | null | undefined {
  const parent = expression?.parent;
  return parent?.type === 'parenthesized_expression' ? parentOutsideParentheses(parent) : parent;
}

/** The fields that a key of the struct literal around the word can name. */
function literalFields(word: Node | null): string[] {
  let node = word?.parent;
  while (node && !['literal_value', 'block'].includes(node.type)) node = node.parent;
  const type = node?.type === 'literal_value' ? plainType(node.parent?.childForFieldName('type')) : undefined;
  return word && type ? fieldsOf(type, rootOf(word)).flatMap(({ names }) => names) : [];
}

function typeOf(expression: Node | null | undefined): string | undefined {
  if (!expression) return;
  switch (expression.type) {
    case 'identifier': {
      return variableType(expression);
    }
    case 'selector_expression': {
      const members = membersOf(typeOf(expression.childForFieldName('operand')), rootOf(expression));
      return members.get(expression.childForFieldName('field')?.text ?? '')?.[0];
    }
    case 'call_expression': {
      return resultTypes(expression)[0];
    }
    case 'index_expression': {
      return elementOf(typeOf(expression.childForFieldName('operand')));
    }
    case 'slice_expression':
    case 'unary_expression': {
      return typeOf(expression.childForFieldName('operand'));
    }
    case 'parenthesized_expression': {
      return typeOf(expression.namedChildren[0]);
    }
    case 'composite_literal':
    case 'type_assertion_expression': {
      return plainType(expression.childForFieldName('type'));
    }
    default: {
      return;
    }
  }
}

type Types = (string | undefined)[];

function resultTypes(call: Node): Types {
  const callee = call.childForFieldName('function');
  const [firstArgument] = call.childForFieldName('arguments')?.namedChildren ?? [];
  if (callee?.type === 'selector_expression') {
    const members = membersOf(typeOf(callee.childForFieldName('operand')), rootOf(call));
    return members.get(callee.childForFieldName('field')?.text ?? '') ?? [];
  }
  if (callee?.text === 'NewTurtle') return ['Turtle'];
  if (callee?.text === 'make') return [plainType(firstArgument)];
  if (callee?.text === 'append') return [typeOf(firstArgument)];
  const declaration = rootOf(call)
    .descendantsOfType('function_declaration')
    .find((node) => node.childForFieldName('name')?.text === callee?.text);
  return declaration ? declaredResults(declaration) : [];
}

function declaredResults(declaration: Node): Types {
  const result = declaration.childForFieldName('result');
  if (result?.type !== 'parameter_list') return [plainType(result)];
  return result.namedChildren.flatMap((parameter) => {
    const type = plainType(parameter.childForFieldName('type'));
    return Array.from({ length: Math.max(1, parameter.childrenForFieldName('name').length) }, () => type);
  });
}

/** The type that the innermost declaration before a variable gives it. */
function variableType(variable: Node): string | undefined {
  for (let scope: Node = variable; scope.parent; scope = scope.parent) {
    // A variable of a type switch has the type of a case that lists a single one.
    if (scope.type === 'type_case' && scope.parent.childForFieldName('alias')?.text === variable.text) {
      const types = scope.childrenForFieldName('type');
      return types.length === 1 ? plainType(types[0]) : undefined;
    }
    for (const node of nodesInScope(scope, scope.parent).toReversed()) {
      const declaration = declarationIn(node, variable.text);
      if (declaration) return declaration.type;
    }
  }
  return;
}

/** The siblings of a node whose declarations it sees: those before it, and in a function every package variable. */
function nodesInScope(node: Node, parent: Node): Node[] {
  return parent.type === 'source_file' && node.type !== 'var_declaration'
    ? parent.namedChildren.filter(({ type }) => type === 'var_declaration')
    : parent.namedChildren.filter(({ endIndex }) => endIndex <= node.startIndex);
}

/** What a statement, a header clause or a parameter list declares a name as, if it does. */
function declarationIn(node: Node, name: string): { type: string | undefined } | undefined {
  switch (node.type) {
    case 'var_declaration':
    case 'var_spec_list':
    case 'for_clause':
    case 'parameter_list': {
      return node.namedChildren.map((child) => declarationIn(child, name)).findLast(Boolean);
    }
    case 'parameter_declaration':
    case 'variadic_parameter_declaration':
    case 'var_spec': {
      const index = node.childrenForFieldName('name').findIndex(({ text }) => text === name);
      if (index === -1) return;
      const type = node.childForFieldName('type');
      if (!type) return { type: valueTypes(node.childForFieldName('value'))[index] };
      return { type: node.type === 'variadic_parameter_declaration' ? sliceOf(plainType(type)) : plainType(type) };
    }
    case 'short_var_declaration':
    case 'range_clause': {
      const names = node.childForFieldName('left')?.namedChildren ?? [];
      const index = names.findIndex(({ text }) => text === name);
      if (index === -1) return;
      const right = node.childForFieldName('right');
      if (node.type === 'short_var_declaration') return { type: valueTypes(right)[index] };
      return { type: index === 1 ? elementOf(typeOf(right)) : undefined };
    }
    default: {
      return;
    }
  }
}

/** The types of the values on the right of a declaration, which may be the results of one call. */
function valueTypes(values: Node | null): Types {
  const expressions = values?.namedChildren ?? [];
  const [first] = expressions;
  if (expressions.length === 1 && first.type === 'call_expression') return resultTypes(first);
  return expressions.map((value) => typeOf(value));
}

/** The fields and methods of a declared type and of those it embeds, with the types of their values or results. */
function membersOf(type: string | undefined, root: Node, visited: readonly string[] = []): Map<string, Types> {
  if (!type || visited.includes(type)) return new Map();
  if (type === 'error') return new Map([['Error', ['string']]]);
  const fields = fieldsOf(type, root);
  const own: [string, Types][] = [
    ...fields.flatMap(({ names, type: fieldType }) => names.map((name): [string, Types] => [name, [fieldType]])),
    ...methodsOf(type, root).map((method): [string, Types] => [
      method.childForFieldName('name')?.text ?? '',
      declaredResults(method),
    ]),
  ];
  const promoted = fields
    .filter(({ isEmbedded }) => isEmbedded)
    .flatMap((field) => [...membersOf(field.type, root, [...visited, type])]);
  const hidden = new Set(own.map(([name]) => name));
  return new Map([...own, ...promoted.filter(([name]) => !hidden.has(name))]);
}

/** The methods that an interface lists or that the program declares on a type. */
function methodsOf(type: string, root: Node): Node[] {
  const listed = declaredType(type, root)?.namedChildren.filter((child) => child.type === 'method_elem') ?? [];
  const declared = root
    .descendantsOfType('method_declaration')
    .filter((method) => plainType(method.childForFieldName('receiver')?.namedChildren[0]) === type);
  return [...listed, ...declared];
}

function fieldsOf(type: string, root: Node): { names: string[]; type: string | undefined; isEmbedded: boolean }[] {
  const fields = declaredType(type, root)?.namedChildren[0]?.namedChildren ?? [];
  return fields
    .filter((field) => field.type === 'field_declaration')
    .map((field) => {
      const names = field.childrenForFieldName('name').map(({ text }) => text);
      const fieldType = plainType(field.childForFieldName('type'));
      return { names: names.length > 0 ? names : [fieldType ?? ''], type: fieldType, isEmbedded: names.length === 0 };
    });
}

/** The struct or interface that the program declares under a name. */
function declaredType(name: string, root: Node): Node | undefined {
  const declaration = root.descendantsOfType('type_spec').find((node) => node.childForFieldName('name')?.text === name);
  return declaration?.childForFieldName('type') ?? undefined;
}

/** A type without the pointers around it, or the type of a parameter. */
function plainType(type: Node | null | undefined): string | undefined {
  switch (type?.type) {
    case 'identifier':
    case 'type_identifier': {
      return type.text;
    }
    case 'pointer_type': {
      return plainType(type.namedChildren[0]);
    }
    case 'slice_type':
    case 'array_type':
    case 'implicit_length_array_type': {
      return sliceOf(plainType(type.childForFieldName('element')));
    }
    case 'parameter_declaration': {
      return plainType(type.childForFieldName('type'));
    }
    default: {
      return;
    }
  }
}

function sliceOf(element: string | undefined): string | undefined {
  return element && `[]${element}`;
}

function elementOf(type: string | undefined): string | undefined {
  return type?.startsWith('[]') ? type.slice(2) : undefined;
}

function rootOf(node: Node): Node {
  return node.tree.rootNode;
}
