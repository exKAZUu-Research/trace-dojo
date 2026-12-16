import { CppRuntimeError } from '../errors';
import { Box, Ptr, type Store, type Value } from '../values';

export interface IndexedValue {
  index: number;
  value: Value;
}

interface PositionHost {
  owner: Store;
  alive: boolean;
}

// Invalidated nodes use a permanently alive sentinel store so dereferencing them reports `invalidIterator`
// rather than `deadVariable` even if their former container (e.g. a temporary `remove` list) has ended lifetime.
const DEAD_HOST: PositionHost = { owner: new Box(undefined, false), alive: false };

// Deterministic xorshift32 state so treap shapes never depend on wall clock or Math.random().
let priorityState = 0x9e_37_79_b9;

export function nextPriority(): number {
  priorityState ^= priorityState << 13;
  priorityState ^= priorityState >>> 17;
  priorityState ^= priorityState << 5;
  return priorityState >>> 0;
}

export class NodePosition extends Ptr {
  left?: NodePosition;
  right?: NodePosition;
  parent?: NodePosition;
  shift = 0;
  readonly priority = nextPriority();
  private cell?: Ptr;
  private dequeCell?: Ptr;

  constructor(
    public host: PositionHost | undefined,
    public key: number,
    private readonly isEnd = false
  ) {
    super(undefined, 0);
  }

  override get store(): Store {
    return (rootOf(this).host as PositionHost).owner;
  }

  override get index(): number {
    if (this.isEnd) {
      const host = this.host as PositionHost;
      if (!host.alive) throw new CppRuntimeError('invalidIterator');
      return host.owner.length;
    }
    return positionOfNode(this);
  }

  invalidate(): void {
    this.host = DEAD_HOST;
  }

  cellLocation(create: () => Ptr): Ptr {
    this.cell ??= create();
    return this.cell;
  }

  dequeLocation(create: () => Ptr): Ptr {
    this.dequeCell ??= create();
    return this.dequeCell;
  }
}

/** Associates tracked node addresses with their current positions in a container's traversal order. */
export class NodePositions {
  private root?: NodePosition;
  private readonly host: PositionHost;
  private end: NodePosition;

  constructor(private readonly owner: Store) {
    this.host = { owner, alive: true };
    this.end = new NodePosition({ owner, alive: true }, 0, true);
  }

  createStandalone(index: number): NodePosition {
    return new NodePosition({ owner: this.owner, alive: true }, index);
  }

  at(index: number): NodePosition {
    if (index === this.owner.length) return this.end;
    if (index < 0 || index > this.owner.length) throw new CppRuntimeError('invalidIterator');
    const existing = findPosition(this.root, index);
    if (existing) return existing;
    const node = new NodePosition(undefined, index);
    this.insertNode(node, index);
    return node;
  }

  invalidateEnd(): void {
    this.end.invalidate();
    this.end = new NodePosition({ owner: this.owner, alive: true }, 0, true);
  }

  invalidate(index: number): void {
    if (!this.root) return;
    const [left, rest] = splitByKey(this.root, index);
    const [removed, right] = splitByKey(rest, index + 1);
    if (removed) this.markDead(removed);
    this.setRoot(mergeTrees(left, right));
  }

  install(node: NodePosition): void {
    const index = node.index;
    node.left = undefined;
    node.right = undefined;
    node.parent = undefined;
    node.host = undefined;
    node.key = index;
    node.shift = 0;
    const [left, rest] = splitByKey(this.root, index);
    const [replaced, right] = splitByKey(rest, index + 1);
    if (replaced && replaced !== node) this.markDead(replaced);
    this.setRoot(mergeTrees(mergeTrees(left, node), right));
  }

  detach(index: number, value: Value): NodePosition | undefined {
    if (!this.root) return undefined;
    const [left, rest] = splitByKey(this.root, index);
    const [target, right] = splitByKey(rest, index + 1);
    this.setRoot(mergeTrees(left, right));
    if (!target) return undefined;
    target.left = undefined;
    target.right = undefined;
    target.parent = undefined;
    target.key = 0;
    target.shift = 0;
    target.host = { owner: new Box(value, false), alive: true };
    return target;
  }

  transferTo(destination: NodePositions, from: number, count: number): void {
    if (!this.root || count === 0) return;
    const start = destination.owner.length;
    const [left, rest] = splitByKey(this.root, from);
    const [moved, right] = splitByKey(rest, from + count);
    applyShift(right, -count);
    this.setRoot(mergeTrees(left, right));
    if (!moved) return;
    applyShift(moved, start - from);
    destination.setRoot(mergeTrees(destination.root, moved));
  }

  moveBefore(first: number, last: number, destination: number): void {
    if (!this.root || destination >= first || first >= last) return;
    const [before, rest] = splitByKey(this.root, destination);
    const [shifted, tail] = splitByKey(rest, first);
    const [moved, after] = splitByKey(tail, last);
    applyShift(shifted, last - first);
    applyShift(moved, destination - first);
    this.setRoot(mergeTrees(mergeTrees(before, moved), mergeTrees(shifted, after)));
  }

  invalidateFrom(index: number, until = Infinity): void {
    if (!this.root || index >= until) return;
    const [left, rest] = splitByKey(this.root, index);
    const [removed, right] = until === Infinity ? [rest, undefined] : splitByKey(rest, until);
    if (removed) this.markDead(removed);
    this.setRoot(mergeTrees(left, right));
  }

  splice(from: number, remove: number, insert: number): void {
    if (!this.root || (remove === 0 && from === this.owner.length)) return;
    const delta = insert - remove;
    if (from === 0 && remove === 0) {
      applyShift(this.root, delta);
      return;
    }
    const [left, rest] = splitByKey(this.root, from);
    const [removed, right] = remove === 0 ? [undefined, rest] : splitByKey(rest, from + remove);
    if (removed) this.markDead(removed);
    applyShift(right, delta);
    this.setRoot(mergeTrees(left, right));
  }

  reorder(order: IndexedValue[]): void {
    if (!this.root) return;
    const previous = new Map<number, NodePosition>();
    collectPositions(this.root, previous);
    this.root = undefined;
    const kept: NodePosition[] = [];
    for (const [index, entry] of order.entries()) {
      const node = previous.get(entry.index);
      if (!node) continue;
      previous.delete(entry.index);
      node.left = undefined;
      node.right = undefined;
      node.parent = undefined;
      node.host = undefined;
      node.key = index;
      node.shift = 0;
      kept.push(node);
    }
    for (const discarded of previous.values()) {
      discarded.left = undefined;
      discarded.right = undefined;
      discarded.parent = undefined;
      discarded.host = DEAD_HOST;
    }
    this.setRoot(buildPositionTreap(kept));
  }

  take(other: NodePositions): void {
    if (this.root) this.markDead(this.root);
    const taken = other.root;
    other.root = undefined;
    this.setRoot(taken);
  }

  swap(other: NodePositions): void {
    if (this === other) return;
    const first = this.root;
    const second = other.root;
    this.setRoot(second);
    other.setRoot(first);
  }

  private insertNode(node: NodePosition, index: number): void {
    const [left, right] = splitByKey(this.root, index);
    this.setRoot(mergeTrees(mergeTrees(left, node), right));
  }

  private setRoot(root: NodePosition | undefined): void {
    this.root = root;
    if (root) {
      root.parent = undefined;
      root.host = this.host;
    }
  }

  private markDead(subtree: NodePosition): void {
    subtree.parent = undefined;
    subtree.host = DEAD_HOST;
  }
}

function rootOf(node: NodePosition): NodePosition {
  let current = node;
  while (current.parent) current = current.parent;
  return current;
}

function positionOfNode(node: NodePosition): number {
  let position = node.key;
  let current = node;
  while (current.parent) {
    current = current.parent;
    position += current.shift;
  }
  if (!current.host?.alive) throw new CppRuntimeError('invalidIterator');
  return position;
}

function findPosition(root: NodePosition | undefined, key: number): NodePosition | undefined {
  let current = root;
  let offset = 0;
  while (current) {
    const position = current.key + offset;
    if (key === position) return current;
    offset += current.shift;
    current = key < position ? current.left : current.right;
  }
  return undefined;
}

function splitByKey(root: NodePosition | undefined, key: number): [NodePosition | undefined, NodePosition | undefined] {
  const leftSentinel: { right?: NodePosition } = {};
  const rightSentinel: { left?: NodePosition } = {};
  let leftTail: NodePosition | { right?: NodePosition } = leftSentinel;
  let rightTail: NodePosition | { left?: NodePosition } = rightSentinel;
  let current = root;
  while (current) {
    pushShift(current);
    if (current.key < key) {
      const next: NodePosition | undefined = current.right;
      current.right = undefined;
      if (leftTail instanceof NodePosition) setRight(leftTail, current);
      else leftTail.right = current;
      leftTail = current;
      current = next;
    } else {
      const next: NodePosition | undefined = current.left;
      current.left = undefined;
      if (rightTail instanceof NodePosition) setLeft(rightTail, current);
      else rightTail.left = current;
      rightTail = current;
      current = next;
    }
  }
  return [detachRoot(leftSentinel.right), detachRoot(rightSentinel.left)];
}

function mergeTrees(left: NodePosition | undefined, right: NodePosition | undefined): NodePosition | undefined {
  if (!left || !right) return detachParent(left ?? right);
  const sentinel: { left?: NodePosition; right?: NodePosition } = {};
  let tail: NodePosition | { left?: NodePosition; right?: NodePosition } = sentinel;
  let attachRight = true;
  while (left && right) {
    const takeLeft: boolean = left.priority > right.priority;
    const chosen = takeLeft ? left : right;
    pushShift(chosen);
    const next: NodePosition | undefined = takeLeft ? left.right : right.left;
    attachChild(tail, attachRight, chosen);
    tail = chosen;
    attachRight = takeLeft;
    if (takeLeft) left = next;
    else right = next;
  }
  attachChild(tail, attachRight, left ?? right);
  return detachParent(sentinel.right);
}

function attachChild(
  parent: NodePosition | { left?: NodePosition; right?: NodePosition },
  onRight: boolean,
  child: NodePosition | undefined
): void {
  if (parent instanceof NodePosition) {
    if (onRight) setRight(parent, child);
    else setLeft(parent, child);
  } else if (onRight) {
    parent.right = child;
  } else {
    parent.left = child;
  }
}

function detachRoot(node: NodePosition | undefined): NodePosition | undefined {
  if (node) {
    node.parent = undefined;
    node.host = undefined;
  }
  return node;
}

function detachParent(node: NodePosition | undefined): NodePosition | undefined {
  if (node) node.parent = undefined;
  return node;
}

function collectPositions(root: NodePosition, target: Map<number, NodePosition>): void {
  const stack: NodePosition[] = [];
  let current: NodePosition | undefined = root;
  while (current || stack.length > 0) {
    while (current) {
      pushShift(current);
      stack.push(current);
      current = current.left;
    }
    const node = stack.pop() as NodePosition;
    target.set(node.key, node);
    current = node.right;
  }
}

function buildPositionTreap(nodes: NodePosition[]): NodePosition | undefined {
  const stack: NodePosition[] = [];
  for (const node of nodes) {
    let lastPopped: NodePosition | undefined;
    while (stack.length > 0 && (stack.at(-1) as NodePosition).priority < node.priority) {
      lastPopped = stack.pop();
    }
    if (lastPopped) setLeft(node, lastPopped);
    const parent = stack.at(-1);
    if (parent) setRight(parent, node);
    stack.push(node);
  }
  const root = stack[0];
  if (root) root.parent = undefined;
  return root;
}

function applyShift(node: NodePosition | undefined, delta: number): void {
  if (!node || delta === 0) return;
  node.key += delta;
  node.shift += delta;
}

function pushShift(node: NodePosition): void {
  const { shift } = node;
  if (shift === 0) return;
  applyShift(node.left, shift);
  applyShift(node.right, shift);
  node.shift = 0;
}

function setLeft(parent: NodePosition, child: NodePosition | undefined): void {
  parent.left = child;
  if (child) {
    child.parent = parent;
    child.host = undefined;
  }
}

function setRight(parent: NodePosition, child: NodePosition | undefined): void {
  parent.right = child;
  if (child) {
    child.parent = parent;
    child.host = undefined;
  }
}
