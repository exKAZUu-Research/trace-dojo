import type { Node } from '@willbooster/web-tree-sitter';

import { descendants, isPatternBinding } from './sourceFacts';

interface Variable {
  mutable: boolean;
  /** Whether the variable may be a reference, so that a write to a part of it reaches another variable. */
  borrowed: boolean;
  mutated: boolean;
  /** The offset after which each value assigned to the variable must be read, and the loops around it. */
  assignments: { index: number; loops: readonly Node[] }[];
  reads: number[];
  /** The block of the latest assignment while nothing has read its value yet. */
  unreadIn?: number;
  overwritten: boolean;
  /** The loops whose every pass assigns the variable before reading it. */
  resettingLoops: Node[];
}

/** How one function uses its variables, read in the order in which rustc sees their bindings and uses. */
export class VariableUsage {
  private readonly variables: Variable[] = [];
  private readonly scopes: Map<string, Variable>[] = [];
  private loops: readonly Node[] = [];

  constructor(
    functionItem: Node,
    private readonly mutatingMethods: ReadonlySet<string>
  ) {
    this.inScope(() => this.visitChildren(functionItem));
  }

  /** Whether a variable or a value assigned to it is never read, or a `mut` is not needed. */
  hasWarning(): boolean {
    return this.variables.some(
      ({ mutable, mutated, reads, assignments, overwritten, resettingLoops }) =>
        reads.length === 0 ||
        (mutable && !mutated) ||
        overwritten ||
        resettingLoops.some((loop) => reads.every((read) => contains(loop, read))) ||
        assignments.some(({ index, loops }) => !reads.some((read) => isReadAfter(read, index, loops)))
    );
  }

  // code-gauge-allow functionNcss -- One case per construct that binds, reads or assigns, each a line or two long.
  private visit(node: Node | null): void {
    switch (node?.type) {
      case undefined:
      case 'self_parameter': {
        return;
      }
      case 'block':
      case 'if_expression': {
        this.inScope(() => this.visitChildren(node));
        return;
      }
      case 'parameter':
      case 'let_declaration':
      case 'let_condition': {
        this.visit(node.childForFieldName('value'));
        this.bind(node, node.childForFieldName('pattern'));
        return;
      }
      case 'match_arm': {
        this.inScope(() => this.visitArm(node));
        return;
      }
      case 'for_expression': {
        this.visit(node.childForFieldName('value'));
        this.inScope(() => {
          this.bind(node, node.childForFieldName('pattern'));
          this.inLoop(node, () => this.visit(node.childForFieldName('body')));
        });
        return;
      }
      case 'while_expression':
      case 'loop_expression': {
        this.inLoop(node, () => this.visitChildren(node));
        return;
      }
      case 'assignment_expression':
      case 'compound_assignment_expr': {
        this.visit(node.childForFieldName('right'));
        this.assign(node, node.childForFieldName('left')!);
        return;
      }
      case 'identifier':
      case 'shorthand_field_initializer': {
        this.read(node);
        return;
      }
      default: {
        if (node) {
          this.mutateOperand(node);
          this.visitChildren(node);
        }
      }
    }
  }

  private visitChildren(node: Node): void {
    for (const child of node.namedChildren) this.visit(child);
  }

  private visitArm(arm: Node): void {
    const pattern = arm.childForFieldName('pattern')!;
    const condition = pattern.childForFieldName('condition');
    for (const child of pattern.namedChildren) if (child?.id !== condition?.id) this.bind(arm, child);
    this.visit(condition);
    this.visit(arm.childForFieldName('value'));
  }

  private inScope(run: () => void): void {
    this.scopes.push(new Map());
    run();
    this.scopes.pop();
  }

  private inLoop(loop: Node, run: () => void): void {
    const outer = this.loops;
    this.loops = [...outer, loop];
    run();
    this.loops = outer;
  }

  private bind(declaration: Node, pattern: Node | null): void {
    if (!pattern) return;
    const mutable = isMutable(declaration);
    for (const name of descendants(pattern, 'identifier', 'shorthand_field_identifier')) {
      if (!isPatternBinding(name) || name.text.startsWith('_') || name.parent?.type === 'scoped_identifier') continue;
      const variable: Variable = {
        mutable: mutable || name.previousSibling?.type === 'mutable_specifier',
        borrowed: mayBorrow(declaration),
        mutated: false,
        assignments: [{ index: name.endIndex, loops: [] }],
        reads: [],
        unreadIn: blockOf(declaration),
        overwritten: false,
        resettingLoops: [],
      };
      this.scopes.at(-1)!.set(name.text, variable);
      this.variables.push(variable);
    }
  }

  private read(name: Node): void {
    const variable = this.lookup(name);
    if (!variable) return;
    variable.reads.push(name.startIndex);
    variable.unreadIn = undefined;
  }

  private assign(assignment: Node, target: Node): void {
    const variable = this.lookup(target);
    if (!variable) {
      this.assignPart(assignment, target);
      return;
    }
    const block = blockOf(assignment);
    const loop = this.loops.at(-1);
    if (assignment.type === 'assignment_expression' && variable.unreadIn !== undefined) {
      if (variable.unreadIn === block) variable.overwritten = true;
      else if (loop && loop.childForFieldName('body')?.id === block) variable.resettingLoops.push(loop);
    }
    variable.mutated = true;
    variable.unreadIn = block;
    variable.assignments.push({ index: assignment.endIndex, loops: this.loops });
  }

  /** Records a write to a field or an element, which like one to the whole variable is no read of it. */
  private assignPart(assignment: Node, target: Node): void {
    const owner = ownerOf(target);
    const variable = this.lookup(owner);
    if (!variable || variable.borrowed) {
      this.visit(target);
      return;
    }
    for (let part = target; part.id !== owner.id; part = part.namedChildren[0]!)
      if (part.type === 'index_expression') this.visit(part.namedChildren[1]);
    variable.mutated = true;
    variable.assignments.push({ index: assignment.endIndex, loops: this.loops });
  }

  /** Marks what `&mut` borrows, or the receiver of a method that changes it. */
  private mutateOperand(node: Node): void {
    if (node.type === 'reference_expression' && isMutable(node)) this.mutate(node.childForFieldName('value'));
    const callee = node.type === 'call_expression' ? node.childForFieldName('function') : undefined;
    if (callee?.type === 'field_expression' && this.mutatingMethods.has(callee.childForFieldName('field')?.text ?? ''))
      this.mutate(callee.childForFieldName('value'));
  }

  /** Marks the variable that owns a changed place. */
  private mutate(place: Node | null): void {
    const variable = place && this.lookup(ownerOf(place));
    if (variable) variable.mutated = true;
  }

  private lookup(name: Node): Variable | undefined {
    if (!['identifier', 'shorthand_field_initializer'].includes(name.type)) return;
    return this.scopes.findLast((scope) => scope.has(name.text))?.get(name.text);
  }
}

/** The start of a place, such as `w` of `w.t`; a place behind a `*` belongs to no variable of its own. */
function ownerOf(place: Node): Node {
  let owner = place;
  while (['field_expression', 'index_expression'].includes(owner.type)) owner = owner.namedChildren[0]!;
  return owner;
}

function mayBorrow(declaration: Node): boolean {
  if (declaration.type === 'parameter') return declaration.childForFieldName('type')?.type === 'reference_type';
  return (
    declaration.type !== 'let_declaration' || declaration.childForFieldName('value')?.type === 'reference_expression'
  );
}

function isMutable(node: Node): boolean {
  return node.namedChildren.some((child) => child?.type === 'mutable_specifier');
}

/** A later pass of a loop around the assignment can also read the value. */
function isReadAfter(read: number, index: number, loops: readonly Node[]): boolean {
  return read >= index || loops.some((loop) => contains(loop, read));
}

function contains(node: Node, index: number): boolean {
  return node.startIndex <= index && index < node.endIndex;
}

/** The block a statement runs in, which for a parameter is its function's body. */
function blockOf(node: Node): number | undefined {
  if (node.type === 'parameter') return node.parent?.parent?.childForFieldName('body')?.id;
  let block = node.parent;
  while (block && block.type !== 'block') block = block.parent;
  return block?.id;
}
