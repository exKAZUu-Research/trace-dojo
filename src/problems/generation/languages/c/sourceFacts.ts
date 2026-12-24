import type { Node } from '@willbooster/web-tree-sitter';

import { meaningfulChildren } from '../../syntaxRanges';

/** The constructs whose declarations a reference outside them cannot see. */
const ENCLOSING = new Set(['compound_statement', 'for_statement']);

function rootOf(node: Node): Node {
  let root = node;
  while (root.parent) root = root.parent;
  return root;
}

function descendants(node: Node, type: string): Node[] {
  const found: Node[] = [];
  const stack = [node];
  while (stack.length > 0) {
    const current = stack.pop()!;
    if (current.type === type) found.push(current);
    for (const child of current.namedChildren) if (child) stack.push(child);
  }
  return found;
}

function declaredName(declarator: Node | null): string | undefined {
  const innermost = declaratorChain(declarator).at(-1);
  return innermost && ['identifier', 'type_identifier'].includes(innermost.type) ? innermost.text : undefined;
}

/** A declarator and those nested in it, down to the name it declares, if any: a parameter may be unnamed. */
function declaratorChain(declarator: Node | null): Node[] {
  const chain: Node[] = [];
  let current: Node | null | undefined = declarator;
  while (current) {
    chain.push(current);
    current =
      current.childForFieldName('declarator') ??
      (current.type.endsWith('parenthesized_declarator') ? meaningfulChildren(current)[0] : undefined);
  }
  return chain;
}

/**
 * The type a declarator gives its name, written alike for `int *` and `int[]`, and for a function and a pointer to it,
 * since C converts one to the other.
 */
function declaredType(declaration: Node, declarator: Node | null): string {
  const base = declaration.childForFieldName('type')?.text ?? '';
  return base + declaratorChain(declarator).map(typeSuffix).join('').replace(/\)\*$/, ')');
}

function typeSuffix(declarator: Node): string {
  if (isFunctionDeclarator(declarator)) return `(${parameterTypes(declarator).join(',')})`;
  return /^(?:abstract_)?(?:pointer|array)_declarator$/.test(declarator.type) ? '*' : '';
}

function isFunctionDeclarator(node: Node): boolean {
  return node.type.endsWith('function_declarator');
}

function parameterTypes(functionDeclarator: Node): string[] {
  return parameterDeclarations(functionDeclarator)
    .map((parameter) => declaredType(parameter, parameter.childForFieldName('declarator')))
    .filter((type) => type !== 'void');
}

function parameterDeclarations(functionDeclarator: Node | undefined): Node[] {
  const parameters = functionDeclarator?.childForFieldName('parameters');
  return parameters ? meaningfulChildren(parameters) : [];
}

/** The struct types the program declares with `typedef` or a tag. */
function structNames(node: Node): Set<string> {
  const root = rootOf(node);
  const aliases = descendants(root, 'type_definition')
    .filter((definition) => definition.childForFieldName('type')?.type === 'struct_specifier')
    .flatMap((definition) => declaredName(definition.childForFieldName('declarator')) ?? []);
  const tags = descendants(root, 'struct_specifier').flatMap((struct) => {
    const tag = struct.childForFieldName('name')?.text;
    return tag ? [`struct ${tag}`] : [];
  });
  return new Set([...aliases, ...tags]);
}

/** The functions that build a value, which a learner reads like Java's constructors: those returning a struct. */
function constructorNames(node: Node): Set<string> {
  const structs = structNames(node);
  const names = descendants(rootOf(node), 'function_definition')
    .filter((definition) => structs.has(definition.childForFieldName('type')?.text ?? ''))
    .flatMap((definition) => declaredName(definition.childForFieldName('declarator')) ?? []);
  return new Set(['new_turtle', ...names]);
}

/** Whether a node is the `return 0;` that ends `main`, which tells the system a status and changes no trace. */
export function isExitStatus(node: Node): boolean {
  if (node.type !== 'return_statement') return false;
  const definition = node.parent?.parent;
  return (
    definition?.type === 'function_definition' && declaredName(definition.childForFieldName('declarator')) === 'main'
  );
}

export function isConstruction(call: Node): boolean {
  const callee = call.childForFieldName('function');
  return callee?.type === 'identifier' && constructorNames(call).has(callee.text);
}

/** What a braced initializer fills in: an array (or a row of one), or a struct. */
export function initializedKind(list: Node): 'array' | 'struct' | undefined {
  let depth = 0;
  let holder = list.parent;
  while (holder?.type === 'initializer_list') {
    depth++;
    holder = holder.parent;
  }
  if (holder?.type !== 'init_declarator') return;
  let dimensions = 0;
  for (
    let declarator = holder.childForFieldName('declarator');
    declarator?.type === 'array_declarator';
    declarator = declarator.childForFieldName('declarator')
  )
    dimensions++;
  if (depth < dimensions) return 'array';
  return structNames(list).has(holder.parent?.childForFieldName('type')?.text ?? '') ? 'struct' : undefined;
}

/** Whether an identifier reads a variable, as opposed to declaring or assigning one, or naming a function. */
export function isVariableUse(node: Node): boolean {
  const { parent } = node;
  if (!parent) return false;
  if (parent.type === 'init_declarator') return parent.childForFieldName('value')?.id === node.id;
  if (parent.type.endsWith('declarator') || parent.type.endsWith('declaration')) return false;
  if (['enumerator', 'update_expression'].includes(parent.type)) return false;
  if (parent.type === 'assignment_expression') return parent.childForFieldName('left')?.id !== node.id;
  if (parent.type === 'call_expression') return parent.childForFieldName('function')?.id !== node.id;
  return true;
}

interface Variable {
  name: string;
  type: string;
}

/**
 * The names a reference or the callee of a call could be confused with. Only those of the same type count, since C
 * compiles a pointer in place of an integer, or to another struct, with no more than a warning.
 */
export function interchangeableNames(node: Node): string[] {
  const types = visibleTypes(node);
  const type = types.get(node.text);
  const excluded = new Set([node.text, 'main', ...constructorNames(node)]);
  return [...types].flatMap(([name, candidate]) => (candidate === type && !excluded.has(name) ? [name] : []));
}

/** The type of each function and variable visible at a node, where a name of an inner scope hides those outside. */
function visibleTypes(node: Node): Map<string, string> {
  let definition = node.parent;
  while (definition && definition.type !== 'function_definition') definition = definition.parent;
  const declared = [
    ...descendants(rootOf(node), 'function_definition').flatMap(functionOf),
    ...fileScopeVariables(node),
    ...(definition ? [...parametersOf(definition), ...variablesDeclaredBefore(definition, node)] : []),
  ];
  return new Map(declared.map(({ name, type }) => [name, type]));
}

function functionOf(definition: Node): Variable[] {
  const declarator = definition.childForFieldName('declarator');
  const name = declaredName(declarator);
  return name ? [{ name, type: declaredType(definition, declarator) }] : [];
}

function fileScopeVariables(node: Node): Variable[] {
  return meaningfulChildren(rootOf(node))
    .filter((child) => child.type === 'declaration')
    .flatMap(variablesOf);
}

/** The variables of a declaration or a parameter, leaving out the functions that a prototype declares. */
function variablesOf(declaration: Node): Variable[] {
  return declaration
    .childrenForFieldName('declarator')
    .filter((declarator) => !isPrototype(declarator))
    .flatMap((declarator) => {
      const name = declaredName(declarator);
      return name ? [{ name, type: declaredType(declaration, declarator) }] : [];
    });
}

/** Whether the declared name is a function itself; in `void (*f)(void)` a pointer stands between the two. */
function isPrototype(declarator: Node): boolean {
  const holder = declaratorChain(declarator)
    .slice(0, -1)
    .findLast((node) => node.type !== 'parenthesized_declarator');
  return !!holder && isFunctionDeclarator(holder);
}

function parametersOf(definition: Node): Variable[] {
  const declarator = declaratorChain(definition.childForFieldName('declarator')).find(isFunctionDeclarator);
  return parameterDeclarations(declarator).flatMap(variablesOf);
}

function variablesDeclaredBefore(definition: Node, reference: Node): Variable[] {
  const variables: Variable[] = [];
  const stack = [definition.childForFieldName('body') ?? definition];
  while (stack.length > 0) {
    const current = stack.pop()!;
    if (current.startIndex >= reference.startIndex) continue;
    const isEncloser = reference.endIndex <= current.endIndex;
    if (ENCLOSING.has(current.type) && !isEncloser) continue;
    if (current.type === 'declaration' && !isEncloser) variables.push(...variablesOf(current));
    for (const child of current.namedChildren.toReversed()) if (child) stack.push(child);
  }
  return variables;
}

/** The innermost construct that a `break` leaves; a `continue` in a `switch` belongs to the loop around it. */
export function jumpTarget(node: Node): 'loop' | 'switch' | undefined {
  for (let scope = node.parent; scope; scope = scope.parent) {
    if (scope.type === 'switch_statement') return 'switch';
    if (['for_statement', 'while_statement', 'do_statement'].includes(scope.type)) return 'loop';
  }
  return undefined;
}
