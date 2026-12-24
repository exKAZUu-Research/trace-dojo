import type { Node } from '@willbooster/web-tree-sitter';

import { loadParser, parseTree } from '../../interpreter/treeSitter';
import { declarationsBefore, declaratorChain, declaredName, descendants, isFunctionDeclarator } from '../cDeclarations';

const parser = await loadParser('@willbooster/tree-sitter-c/tree-sitter-c.wasm');

export interface ProgramNames {
  /** Every name in the program besides the word being typed. */
  all: string[];
  /** The members of every struct, whose types the editor does not follow. */
  members: string[];
  /**
   * The turtle that the cursor's function declares last, which the learner most likely moves next: a variable or a
   * parameter, an element of an array, or a member of a struct, such as `self->t`.
   */
  nearestTurtle: string | undefined;
}

/** What a program that may still have syntax errors declares, for the word between `from` and `to`. */
export function programNames(source: string, from: number, to: number): ProgramNames {
  // The parser finds no function around an unfilled `【1】`, which is no token of C, or before a `}` is typed.
  const tree = parseTree(parser, source.replaceAll(/[【】]/g, '_') + '}'.repeat(source.split('{').length));
  try {
    const root = tree.rootNode;
    return {
      all: ['identifier', 'type_identifier', 'field_identifier']
        .flatMap((type) => descendants(root, type))
        .filter(({ startIndex, endIndex }) => (startIndex > to || endIndex < from) && source[startIndex] !== '【')
        .filter(({ isMissing }) => !isMissing)
        .map(({ text }) => text),
      members: descendants(root, 'field_declaration').flatMap((declaration) =>
        declaration.childrenForFieldName('declarator').flatMap((declarator) => declaredName(declarator) ?? [])
      ),
      nearestTurtle: nearestTurtle(root, from, to),
    };
  } finally {
    tree.delete();
  }
}

function nearestTurtle(root: Node, from: number, to: number): string | undefined {
  const definition = descendants(root, 'function_definition').find(
    ({ startIndex, endIndex }) => startIndex <= from && to <= endIndex
  );
  if (!definition) return;
  const turtleMembers = new Map<string, string>();
  // A struct ends after those it holds, whose turtles must be known first.
  const structs = descendants(root, 'struct_specifier').toSorted((a, b) => a.endIndex - b.endIndex);
  for (const struct of structs) {
    const fields = struct.childForFieldName('body')?.namedChildren ?? [];
    const [member] = fields.flatMap((field) => turtlesIn(field, turtleMembers));
    if (member) for (const name of structNames(struct)) turtleMembers.set(name, member);
  }
  return declarationsBefore(definition, from, to)
    .flatMap((declaration) => turtlesIn(declaration, turtleMembers))
    .at(-1);
}

/** What a declaration may call a struct: its tag, its aliases, or its whole definition. */
function structNames(struct: Node): string[] {
  const { parent } = struct;
  const aliases = parent?.type === 'type_definition' ? parent.childrenForFieldName('declarator') : [];
  const names = [struct.childForFieldName('name'), ...aliases].flatMap((name) => declaredName(name) ?? []);
  return [...names, struct.text];
}

/** The expressions for the turtles that a declaration holds, given the turtle inside each struct type. */
function turtlesIn(declaration: Node, turtleMembers: ReadonlyMap<string, string>): string[] {
  const type = declaration.childForFieldName('type');
  const typeName = (type?.childForFieldName('name') ?? type)?.text ?? '';
  return declaration.childrenForFieldName('declarator').flatMap((declarator) => {
    const chain = declaratorChain(declarator);
    const name = declaredName(declarator);
    if (!name || chain.some(isFunctionDeclarator)) return [];
    const count = (type: string): number => chain.filter((node) => node.type === type).length;
    const stars = count('pointer_declarator');
    const element = name + '[0]'.repeat(count('array_declarator'));
    if (typeName === 'Turtle') return stars ? '*'.repeat(stars - 1) + element : [];
    const member = turtleMembers.get(typeName);
    return member && stars <= 1 ? `${element}${stars ? '->' : '.'}${member}` : [];
  });
}
