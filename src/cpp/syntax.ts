import type { Node } from '@willbooster/web-tree-sitter';

/**
 * A copy of a tree-sitter node that outlives the tree, which the compiler reads after the parser frees it.
 */
export interface Syntax {
  readonly type: string;
  readonly text: string;
  /** The 0-based row where the node starts. */
  readonly row: number;
  readonly endRow: number;
  /** The offset of the node in the source, in UTF-16 code units. */
  readonly start: number;
  readonly end: number;
  readonly isNamed: boolean;
  /** The field of the parent that holds this node, if any. */
  readonly field: string | undefined;
  /** Every child, including anonymous tokens such as operators and keywords. */
  readonly all: readonly Syntax[];
  readonly children: readonly Syntax[];
}

export function copySyntax(node: Node, field?: string, origin?: { row: number; index: number }): Syntax {
  const all: Syntax[] = [];
  for (let index = 0; index < node.childCount; index++) {
    const child = node.child(index);
    if (!child || child.type === 'comment') continue;
    all.push(copySyntax(child, node.fieldNameForChild(index) ?? undefined, origin));
  }
  return {
    type: node.type,
    text: node.text,
    row: node.startPosition.row + (origin?.row ?? 0),
    endRow: node.endPosition.row + (origin?.row ?? 0),
    start: node.startIndex + (origin?.index ?? 0),
    end: node.endIndex + (origin?.index ?? 0),
    isNamed: node.isNamed,
    field,
    all,
    children: all.filter((child) => child.isNamed),
  };
}

export function unparenthesized(node: Syntax): Syntax {
  let current = node;
  while (current.type === 'parenthesized_expression' && current.children.length === 1)
    current = current.children[0] as Syntax;
  return current;
}

const DERIVED_DECLARATORS = new Set(['pointer_declarator', 'reference_declarator', 'array_declarator']);

/** Whether a declarator declares a function, which the derivation nearest the name decides. */
export function isFunctionDeclarator(declarator: Syntax): boolean {
  // `int (*fp)(int)` and `void (A::*pm)()` declare pointers; `int* f()` and `int& f()` declare functions.
  let declaresFunction = false;
  let current: Syntax | undefined = declarator;
  while (current) {
    if (current.type === 'operator_cast') return true;
    if (current.type === 'function_declarator') declaresFunction = true;
    else if (DERIVED_DECLARATORS.has(current.type)) declaresFunction = false;
    current = fieldOf(current, 'declarator') ?? current.children.find((child) => child.type.endsWith('declarator'));
  }
  return declaresFunction;
}

export function fieldOf(node: Syntax, name: string): Syntax | undefined {
  return node.all.find((child) => child.field === name);
}

export function fieldsOf(node: Syntax, name: string): Syntax[] {
  return node.all.filter((child) => child.field === name);
}

/** Whether the node has an anonymous token of the given text among its children. */
export function hasToken(node: Syntax, token: string): boolean {
  return node.all.some((child) => !child.isNamed && child.type === token);
}

/** The anonymous token among the node's children that is one of `tokens`, such as the operator of an expression. */
export function tokenOf(node: Syntax, tokens: readonly string[]): string | undefined {
  return node.all.find((child) => !child.isNamed && tokens.includes(child.type))?.type;
}

/** The namespace names a nested namespace specifier (`a::b::c`) holds, which the grammar nests by twos. */
export function namespaceParts(node: Syntax): Syntax[] {
  return node.children.flatMap((part) => (part.type === 'nested_namespace_specifier' ? namespaceParts(part) : [part]));
}

/** The nodes whose code belongs to another function, or is not evaluated. */
export const OTHER_BODIES = new Set([
  'lambda_expression',
  'class_specifier',
  'struct_specifier',
  'union_specifier',
  'function_definition',
  'sizeof_expression',
  'decltype',
  'requires_expression',
]);

/** The first `return` statement in `node` that returns from its function, not from a lambda or a local class's. */
export function findReturnStatement(node: Syntax): Syntax | undefined {
  if (node.type === 'return_statement') return node;
  if (OTHER_BODIES.has(node.type)) return undefined;
  for (const child of node.children) {
    const found = findReturnStatement(child);
    if (found) return found;
  }
  return undefined;
}

/** The last name of a qualified name, without the `template` keyword a dependent name writes before it. */
export function innermostName(node: Syntax): Syntax {
  let current = withoutTemplateKeyword(node);
  while (current.type === 'qualified_identifier') current = withoutTemplateKeyword(fieldOf(current, 'name') as Syntax);
  return current;
}

export function withoutTemplateKeyword(node: Syntax): Syntax {
  return node.type === 'dependent_name' ? (node.children[0] as Syntax) : node;
}

/** The scope and the name of a qualified name, the scope undefined for a name of the global namespace (`::f`). */
export function splitQualified(node: Syntax): { scope: Syntax | undefined; name: Syntax } {
  const scope = fieldOf(node, 'scope');
  const name = fieldOf(node, 'name') as Syntax;
  if (name.type !== 'qualified_identifier') return { scope, name };
  const inner = splitQualified(name);
  if (!inner.scope) return inner;
  const innerScope = inner.scope;
  const all = node.all.map((child) => (child === name ? { ...innerScope, field: 'name' } : child));
  return { scope: { ...node, all, children: all.filter((child) => child.isNamed) }, name: inner.name };
}
