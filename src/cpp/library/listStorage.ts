import type { Value } from '../values';
import { nextPriority } from './nodePositions';

class ListNode {
  left?: ListNode;
  right?: ListNode;
  size = 1;
  readonly priority = nextPriority();

  constructor(public value: Value) {}
}

/** Order-statistic treap backing `std::list` so front/middle edits and run splices run in O(log n). */
export class ListStorage {
  private root?: ListNode;

  constructor(initial: Value[]) {
    this.root = buildListTreap(initial);
  }

  get length(): number {
    return this.root?.size ?? 0;
  }

  get(index: number): Value {
    return nodeAt(this.root, index).value;
  }

  set(index: number, value: Value): void {
    nodeAt(this.root, index).value = value;
  }

  push(value: Value): void {
    this.root = mergeList(this.root, new ListNode(value));
  }

  splice(from: number, remove: number, items: Value[]): Value[] {
    const [left, rest] = splitList(this.root, from);
    const [removed, right] = remove === 0 ? [undefined, rest] : splitList(rest, remove);
    const inserted = items.length === 1 ? new ListNode(items[0]) : buildListTreap(items);
    this.root = mergeList(mergeList(left, inserted), right);
    return removed ? collectListValues(removed) : [];
  }

  slice(from: number, to: number): Value[] {
    const start = Math.max(0, from);
    const end = Math.min(this.length, to);
    if (start >= end) return [];
    if (end - start === 1) return [this.get(start)];
    const values: Value[] = [];
    this.forEachInRange(start, end, (value) => values.push(value));
    return values;
  }

  moveBefore(first: number, last: number, destination: number): void {
    if (destination >= first || first >= last) return;
    const [before, rest] = splitList(this.root, destination);
    const [shifted, tail] = splitList(rest, first - destination);
    const [moved, after] = splitList(tail, last - first);
    this.root = mergeList(mergeList(before, moved), mergeList(shifted, after));
  }

  transferTo(destination: ListStorage, from: number, count: number): void {
    if (count === 0) return;
    const [left, rest] = splitList(this.root, from);
    const [moved, right] = splitList(rest, count);
    this.root = mergeList(left, right);
    destination.root = mergeList(destination.root, moved);
  }

  forEachInRange(from: number, to: number, visit: (value: Value, index: number) => void): void {
    const start = Math.max(0, from);
    const end = Math.min(this.length, to);
    if (!this.root || start >= end) return;
    visitRange(this.root, 0, start, end, visit);
  }

  toArray(): Value[] {
    return this.root ? collectListValues(this.root) : [];
  }

  replaceWith(values: Value[]): void {
    this.root = buildListTreap(values);
  }

  take(other: ListStorage): void {
    this.root = other.root;
    other.root = undefined;
  }

  swap(other: ListStorage): void {
    const root = this.root;
    this.root = other.root;
    other.root = root;
  }
}

function nodeAt(root: ListNode | undefined, index: number): ListNode {
  let current = root;
  let remaining = index;
  while (current) {
    const leftSize = current.left?.size ?? 0;
    if (remaining < leftSize) current = current.left;
    else if (remaining === leftSize) return current;
    else {
      remaining -= leftSize + 1;
      current = current.right;
    }
  }
  throw new RangeError(`ListStorage index out of bounds: ${index}`);
}

function splitList(root: ListNode | undefined, count: number): [ListNode | undefined, ListNode | undefined] {
  if (!root || count <= 0) return [undefined, root];
  if (count >= root.size) return [root, undefined];
  const leftSentinel: { right?: ListNode } = {};
  const rightSentinel: { left?: ListNode } = {};
  let leftTail = leftSentinel;
  let rightTail = rightSentinel;
  let current: ListNode | undefined = root;
  let remaining = count;
  while (current) {
    const leftSize = current.left?.size ?? 0;
    if (leftSize < remaining) {
      const next: ListNode | undefined = current.right;
      current.size = remaining;
      current.right = undefined;
      leftTail = leftTail.right = current;
      remaining -= leftSize + 1;
      current = next;
    } else {
      const next: ListNode | undefined = current.left;
      current.size -= remaining;
      current.left = undefined;
      rightTail = rightTail.left = current;
      current = next;
    }
  }
  return [leftSentinel.right, rightSentinel.left];
}

function mergeList(left: ListNode | undefined, right: ListNode | undefined): ListNode | undefined {
  if (!left || !right) return left ?? right;
  const sentinel: { left?: ListNode; right?: ListNode } = {};
  let tail: { left?: ListNode; right?: ListNode } = sentinel;
  let attachRight = true;
  while (left && right) {
    const takeLeft: boolean = left.priority > right.priority;
    const chosen = takeLeft ? left : right;
    const next: ListNode | undefined = takeLeft ? left.right : right.left;
    chosen.size += takeLeft ? right.size : left.size;
    linkListChild(tail, attachRight, chosen);
    tail = chosen;
    attachRight = takeLeft;
    if (takeLeft) left = next;
    else right = next;
  }
  linkListChild(tail, attachRight, left ?? right);
  return sentinel.right;
}

function linkListChild(
  parent: { left?: ListNode; right?: ListNode },
  onRight: boolean,
  child: ListNode | undefined
): void {
  if (onRight) parent.right = child;
  else parent.left = child;
}

function visitRange(
  node: ListNode,
  offset: number,
  from: number,
  to: number,
  visit: (value: Value, index: number) => void
): void {
  const leftSize = node.left?.size ?? 0;
  const index = offset + leftSize;
  if (node.left && from < index) visitRange(node.left, offset, from, to, visit);
  if (index >= from && index < to) visit(node.value, index);
  if (node.right && index + 1 < to) visitRange(node.right, index + 1, from, to, visit);
}

function collectListValues(root: ListNode): Value[] {
  const values: Value[] = [];
  const stack: ListNode[] = [];
  let current: ListNode | undefined = root;
  while (current || stack.length > 0) {
    while (current) {
      stack.push(current);
      current = current.left;
    }
    const node = stack.pop() as ListNode;
    values.push(node.value);
    current = node.right;
  }
  return values;
}

function buildListTreap(values: Value[]): ListNode | undefined {
  const stack: ListNode[] = [];
  for (const value of values) {
    const node = new ListNode(value);
    let lastPopped: ListNode | undefined;
    while (stack.length > 0 && (stack.at(-1) as ListNode).priority < node.priority) {
      lastPopped = stack.pop() as ListNode;
      updateListSize(lastPopped);
    }
    node.left = lastPopped;
    const parent = stack.at(-1);
    if (parent) parent.right = node;
    stack.push(node);
  }
  for (let index = stack.length - 1; index >= 0; index--) updateListSize(stack[index]);
  return stack[0];
}

function updateListSize(node: ListNode): void {
  node.size = 1 + (node.left?.size ?? 0) + (node.right?.size ?? 0);
}
