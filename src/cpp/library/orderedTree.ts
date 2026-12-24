import type { Value } from '../values';

type Side = 0 | 1;

interface EntryOperations {
  copy: (entry: Value) => Value;
  assign: (target: Value, source: Value) => Value;
  destroy: (entry: Value) => void;
}

class Node {
  parent?: Node;
  readonly children: [Node?, Node?] = [];
  size = 1;

  constructor(
    public value: Value,
    public black = false
  ) {}
}

/** The red-black shape libc++ uses to decide which ordered entries to assign during a copy. */
export class OrderedTree {
  private root?: Node;
  private begin?: Node;
  private cachedSize = 0n;
  // Keeps index-based lookups mapped to pre-assignment nodes while assignSubtree runs user copy/assign/destroy code.
  private snapshot?: Node[];

  get length(): number {
    return this.snapshot ? this.snapshot.length : (this.root?.size ?? 0);
  }

  get size(): bigint {
    return this.cachedSize;
  }

  get beginIndex(): number {
    if (!this.begin) return this.length;
    if (this.snapshot) return this.snapshot.indexOf(this.begin);
    return indexOf(this.begin);
  }

  at(index: number): Value {
    return this.snapshot ? this.snapshot[index].value : this.nodeAt(index).value;
  }

  findEqual(compare: (entry: Value) => -1 | 0 | 1): [number, boolean] {
    if (this.snapshot) return findEqualInSnapshot(this.snapshot, compare);
    let current = this.root;
    let rank = 0;
    while (current) {
      const leftSize = subtreeSize(current.children[0]);
      const currentRank = rank + leftSize;
      const direction = compare(current.value);
      if (direction < 0) current = current.children[0];
      else if (direction > 0) {
        rank = currentRank + 1;
        current = current.children[1];
      } else return [currentRank, true];
    }
    return [rank, false];
  }

  bound(goRight: (entry: Value) => boolean): number {
    if (this.snapshot) return boundInSnapshot(this.snapshot, goRight);
    let current = this.root;
    let rank = 0;
    let result = this.length;
    while (current) {
      const leftSize = subtreeSize(current.children[0]);
      const currentRank = rank + leftSize;
      if (goRight(current.value)) {
        rank = currentRank + 1;
        current = current.children[1];
      } else {
        result = currentRank;
        current = current.children[0];
      }
    }
    return result;
  }

  toArray(): Value[] {
    if (this.snapshot) return this.snapshot.map((node) => node.value);
    const values: Value[] = [];
    const stack: Node[] = [];
    let current = this.root;
    while (current || stack.length > 0) {
      while (current) {
        stack.push(current);
        current = current.children[0];
      }
      const node = stack.pop() as Node;
      values.push(node.value);
      current = node.children[1];
    }
    return values;
  }

  *values(): Iterable<Value> {
    if (this.snapshot) {
      for (const node of this.snapshot) yield node.value;
      return;
    }
    const stack: Node[] = [];
    let current = this.root;
    while (current || stack.length > 0) {
      while (current) {
        stack.push(current);
        current = current.children[0];
      }
      const node = stack.pop() as Node;
      yield node.value;
      current = node.children[1];
    }
  }

  splice(index: number, count: number, inserted: Value[]): Value[] {
    const removed: Value[] = [];
    if (count > 0) {
      const begin = this.beginIndex;
      if (index <= begin && begin < index + count) {
        const nextIndex = index + count;
        this.begin = nextIndex < this.length ? this.nodeAt(nextIndex) : undefined;
      }
      const toRemove: Node[] = [];
      let current: Node | undefined = this.nodeAt(index);
      for (let offset = 0; offset < count && current; offset++) {
        toRemove.push(current);
        removed.push(current.value);
        current = nextInorder(current);
      }
      for (const node of toRemove) this.remove(node);
      this.cachedSize = BigInt.asUintN(64, this.cachedSize - BigInt(count));
    }
    for (const [offset, value] of inserted.entries()) this.insert(index + offset, value);
    return removed;
  }

  set(index: number, value: Value): void {
    if (this.snapshot) this.snapshot[index].value = value;
    else this.nodeAt(index).value = value;
  }

  clear(): void {
    this.root = undefined;
    this.begin = undefined;
    this.cachedSize = 0n;
  }

  assignFrom(
    source: OrderedTree,
    operations: EntryOperations,
    publish: (order: { index: number; value: Value }[]) => void
  ): void {
    const existing: Node[] = [];
    inorder(this.root, existing);
    const previous = new Map(existing.map((node, index) => [node, index]));
    const savedSnapshot = this.snapshot;
    this.snapshot = existing;
    try {
      this.root = assignSubtree(this.cachedSize === 0n ? undefined : this.root, source.root, operations);
      this.begin = this.root;
      while (this.begin?.children[0]) this.begin = this.begin.children[0];
      this.cachedSize = source.cachedSize;
    } finally {
      this.snapshot = savedSnapshot;
      recomputeSizes(this.root);
      const order: Node[] = [];
      inorder(this.root, order);
      publish(order.map((node) => ({ index: previous.get(node) ?? -1, value: node.value })));
    }
  }

  private nodeAt(index: number): Node {
    let current = this.root;
    let remaining = index;
    while (current) {
      const leftSize = subtreeSize(current.children[0]);
      if (remaining < leftSize) current = current.children[0];
      else if (remaining === leftSize) return current;
      else {
        remaining -= leftSize + 1;
        current = current.children[1];
      }
    }
    throw new RangeError(`OrderedTree index out of bounds: ${index}`);
  }

  private insert(index: number, value: Value): void {
    const node = new Node(value);
    const successor = index < this.length ? this.nodeAt(index) : undefined;
    if (successor && !successor.children[0]) {
      setChild(successor, 0, node);
      updateSizesUp(successor);
    } else if (index > 0) {
      const predecessor = successor?.children[0] ? rightmost(successor.children[0]) : this.nodeAt(index - 1);
      setChild(predecessor, 1, node);
      updateSizesUp(predecessor);
    } else {
      this.root = node;
    }
    this.begin = this.begin ? (this.begin.children[0] ?? this.begin) : this.root;
    this.balanceInsertion(node);
    this.cachedSize = BigInt.asUintN(64, this.cachedSize + 1n);
  }

  private balanceInsertion(node: Node): void {
    while (node.parent && !node.parent.black) {
      let parent = node.parent;
      const grandparent = parent.parent as Node;
      const side = sideOf(parent);
      const other = opposite(side);
      const uncle = grandparent.children[other];
      if (uncle && !uncle.black) {
        parent.black = true;
        uncle.black = true;
        grandparent.black = false;
        node = grandparent;
        continue;
      }
      if (sideOf(node) !== side) {
        this.rotate(parent, side);
        parent = node;
      }
      parent.black = true;
      grandparent.black = false;
      this.rotate(grandparent, other);
      break;
    }
    if (this.root) this.root.black = true;
  }

  private remove(node: Node): void {
    const [left, right] = node.children;
    let removed = node;
    if (left && right) {
      removed = right;
      while (removed.children[0]) removed = removed.children[0];
    }
    const hole = removed.children[0] ?? removed.children[1];
    const removedBlack = removed.black;
    let parent = removed.parent;
    let side = sideOf(removed);
    this.replace(removed, hole);
    if (removed !== node) {
      this.replace(node, removed);
      setChild(removed, 0, node.children[0]);
      setChild(removed, 1, node.children[1]);
      removed.black = node.black;
      if (parent === node) {
        parent = removed;
        side = 1;
      }
    }
    updateSizesUp(parent);
    if (!removedBlack) return;
    if (hole) hole.black = true;
    else this.balanceRemoval(parent, side);
  }

  private balanceRemoval(parent: Node | undefined, side: Side): void {
    while (parent) {
      const other = opposite(side);
      let sibling = parent.children[other];
      if (sibling && !sibling.black) {
        sibling.black = true;
        parent.black = false;
        this.rotate(parent, side);
        sibling = parent.children[other];
      }
      const inner = sibling?.children[side];
      const outer = sibling?.children[other];
      if (sibling && (isRed(inner) || isRed(outer))) {
        this.rebalanceWithRedChild(parent, sibling, side);
        return;
      }
      if (sibling) sibling.black = false;
      if (!parent.black) {
        parent.black = true;
        return;
      }
      side = sideOf(parent);
      parent = parent.parent;
    }
  }

  private rebalanceWithRedChild(parent: Node, sibling: Node, side: Side): void {
    const other = opposite(side);
    if (!isRed(sibling.children[other])) {
      const inner = sibling.children[side] as Node;
      inner.black = true;
      sibling.black = false;
      this.rotate(sibling, other);
      sibling = inner;
    }
    sibling.black = parent.black;
    parent.black = true;
    const outer = sibling.children[other] as Node;
    outer.black = true;
    this.rotate(parent, side);
  }

  private rotate(node: Node, side: Side): void {
    const other = opposite(side);
    const pivot = node.children[other] as Node;
    const inner = pivot.children[side];
    this.replace(node, pivot);
    setChild(node, other, inner);
    setChild(pivot, side, node);
    updateSize(node);
    updateSize(pivot);
  }

  private replace(node: Node, substitute: Node | undefined): void {
    const parent = node.parent;
    if (parent) setChild(parent, sideOf(node), substitute);
    else {
      this.root = substitute;
      if (substitute) substitute.parent = undefined;
    }
  }
}

function findEqualInSnapshot(nodes: readonly Node[], compare: (entry: Value) => -1 | 0 | 1): [number, boolean] {
  let low = 0;
  let high = nodes.length;
  while (low < high) {
    const middle = (low + high) >> 1;
    const direction = compare(nodes[middle].value);
    if (direction < 0) high = middle;
    else if (direction > 0) low = middle + 1;
    else return [middle, true];
  }
  return [low, false];
}

function boundInSnapshot(nodes: readonly Node[], goRight: (entry: Value) => boolean): number {
  let low = 0;
  let high = nodes.length;
  while (low < high) {
    const middle = (low + high) >> 1;
    if (goRight(nodes[middle].value)) low = middle + 1;
    else high = middle;
  }
  return low;
}

function assignSubtree(
  target: Node | undefined,
  source: Node | undefined,
  operations: EntryOperations
): Node | undefined {
  if (!source) {
    destroySubtree(target, operations.destroy);
    return undefined;
  }
  if (!target) return copySubtree(source, operations);
  target.value = operations.assign(target.value, source.value);
  target.black = source.black;
  for (const side of [0, 1] as const) {
    const child = assignSubtree(target.children[side], source.children[side], operations);
    setChild(target, side, child);
  }
  updateSize(target);
  return target;
}

function copySubtree(source: Node, operations: EntryOperations): Node {
  const node = new Node(operations.copy(source.value), source.black);
  try {
    for (const side of [0, 1] as const) {
      const child = source.children[side];
      if (child) setChild(node, side, copySubtree(child, operations));
    }
    updateSize(node);
    return node;
  } catch (error) {
    destroySubtree(node, operations.destroy);
    throw error;
  }
}

function recomputeSizes(node: Node | undefined): number {
  if (!node) return 0;
  node.size = 1 + recomputeSizes(node.children[0]) + recomputeSizes(node.children[1]);
  return node.size;
}

function inorder(node: Node | undefined, to: Node[]): void {
  if (!node) return;
  inorder(node.children[0], to);
  to.push(node);
  inorder(node.children[1], to);
}

function destroySubtree(node: Node | undefined, destroy: (value: Value) => void): void {
  if (!node) return;
  destroySubtree(node.children[0], destroy);
  destroy(node.value);
  destroySubtree(node.children[1], destroy);
}

function indexOf(node: Node): number {
  let rank = subtreeSize(node.children[0]);
  let current = node;
  while (current.parent) {
    if (current.parent.children[1] === current) rank += subtreeSize(current.parent.children[0]) + 1;
    current = current.parent;
  }
  return rank;
}

function rightmost(node: Node): Node {
  let current = node;
  while (current.children[1]) current = current.children[1];
  return current;
}

function nextInorder(node: Node): Node | undefined {
  if (node.children[1]) {
    let current = node.children[1];
    while (current.children[0]) current = current.children[0];
    return current;
  }
  let current = node;
  while (current.parent && current.parent.children[1] === current) current = current.parent;
  return current.parent;
}

function subtreeSize(node: Node | undefined): number {
  return node ? node.size : 0;
}

function updateSize(node: Node): void {
  node.size = 1 + subtreeSize(node.children[0]) + subtreeSize(node.children[1]);
}

function updateSizesUp(node: Node | undefined): void {
  for (let current = node; current; current = current.parent) updateSize(current);
}

function setChild(parent: Node, side: Side, child: Node | undefined): void {
  parent.children[side] = child;
  if (child) child.parent = parent;
}

function sideOf(node: Node): Side {
  return node.parent?.children[1] === node ? 1 : 0;
}

function opposite(side: Side): Side {
  return side === 0 ? 1 : 0;
}

function isRed(node: Node | undefined): boolean {
  return !!node && !node.black;
}
