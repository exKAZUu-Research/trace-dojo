import type { BoundExpression, BoundLValue } from './bound';
import { hasSuspension, variableOperands } from './operands';
import { isValueType } from './types';
import { isVariable } from './variables';

const SKIPPED_KEYS = new Set(['type', 'from', 'syntax', 'node', 'context', 'arrayType', 'objectType', 'disposable']);

/**
 * Marks the statements and expressions of an iterator's or an async function's body that a `yield return` or an
 * `await` inside may suspend, which then run as generators; a lambda inside is a function of its own.
 */
// code-gauge-allow functionCognitiveComplexity -- Each branch handles one case of the C# rule that the function applies.
export function markSuspends(node: unknown, seen = new Set<object>()): boolean {
  if (typeof node !== 'object' || node === null || seen.has(node)) return false;
  seen.add(node);
  if (Array.isArray(node)) {
    let any = false;
    for (const item of node) if (markSuspends(item, seen)) any = true;
    return any;
  }
  if (Object.getPrototypeOf(node) !== Object.prototype) return false;
  const record = node as Record<string, unknown> & { kind?: string; suspends?: true };
  if (record.kind === 'lambda' || record.kind === 'unbound') return false;
  let suspends =
    record.kind === 'await' || record.kind === 'yieldReturn' || (record.kind === 'using' && record.isAwait === true);
  for (const [key, value] of Object.entries(record)) {
    // Types and the syntax a node keeps hold no part of the code that runs here.
    if (SKIPPED_KEYS.has(key)) continue;
    if (markSuspends(value, seen)) suspends = true;
  }
  if (suspends) record.suspends = true;
  return suspends;
}

/**
 * The row of an `await` that a marked body has where the suspending executor keeps no variable across it: in an
 * initializer's indexer target, in a call on a struct reached through a field or an element, which the call would
 * change after the await, or in a variable passed, assigned, or initialized by reference; undefined when there is none.
 */
// code-gauge-allow functionCognitiveComplexity -- A depth-first walk over a bound tree's arrays and plain objects, which awaitRow repeats with a different test at each node.
export function unspilledAwaitRow(node: unknown, seen = new Set<object>()): number | undefined {
  if (typeof node !== 'object' || node === null || seen.has(node)) return undefined;
  seen.add(node);
  if (Array.isArray(node)) {
    for (const item of node) {
      const row = unspilledAwaitRow(item, seen);
      if (row !== undefined) return row;
    }
    return undefined;
  }
  if (Object.getPrototypeOf(node) !== Object.prototype) return undefined;
  const record = node as Record<string, unknown> & { kind?: string };
  if (record.kind === 'lambda' || record.kind === 'unbound') return undefined;
  const held = heldAcrossAwait(record);
  if (held !== undefined) return awaitRow(held);
  for (const [key, value] of Object.entries(record)) {
    if (SKIPPED_KEYS.has(key)) continue;
    const row = unspilledAwaitRow(value, seen);
    if (row !== undefined) return row;
  }
  return undefined;
}

/** The part of a node that holds a variable across an `await` inside it, if any. */
function heldAcrossAwait(record: Record<string, unknown> & { kind?: string }): unknown {
  if (record.kind === 'memberInit') {
    const target = record.target as BoundLValue;
    if ((target.kind === 'property' || target.kind === 'element') && variableOperands(target).some(hasSuspension))
      return target;
    const refTarget = record.refTarget as BoundLValue | undefined;
    if (refTarget && hasSuspension(refTarget)) return refTarget;
  }
  if ((record.kind === 'call' || record.kind === 'property') && hasSuspension(record)) {
    const receiver = record.receiver as BoundExpression | undefined;
    if (
      receiver &&
      (receiver.kind === 'field' || receiver.kind === 'element') &&
      isValueType(receiver.type) &&
      isVariable(receiver, false)
    )
      return record;
  }
  if ((record.kind === 'refArgument' || record.kind === 'refAssign') && hasSuspension(record.target))
    return record.target;
  return undefined;
}

/** The row of the first `await` in a node. */
// code-gauge-allow functionCognitiveComplexity -- A depth-first walk over a bound tree's arrays and plain objects, which unspilledAwaitRow repeats with a different test at each node.
function awaitRow(node: unknown, seen = new Set<object>()): number | undefined {
  if (typeof node !== 'object' || node === null || seen.has(node)) return undefined;
  seen.add(node);
  if (Array.isArray(node)) {
    for (const item of node) {
      const row = awaitRow(item, seen);
      if (row !== undefined) return row;
    }
    return undefined;
  }
  if (Object.getPrototypeOf(node) !== Object.prototype) return undefined;
  const record = node as Record<string, unknown> & { kind?: string; row?: number };
  if (record.kind === 'await') return record.row;
  if (record.kind === 'lambda' || record.kind === 'unbound') return undefined;
  for (const [key, value] of Object.entries(record)) {
    if (SKIPPED_KEYS.has(key)) continue;
    const row = awaitRow(value, seen);
    if (row !== undefined) return row;
  }
  return undefined;
}
