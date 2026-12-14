import { LIMITS } from '../interpreter/limits';
import type { ProgramRecording } from '../interpreter/program';
import type { ProgramInput } from '../interpreter/programIo';
import type { TraceOptions } from '../interpreter/traceAnnotations';
import {
  recordTrace,
  TRACE_NODE_COST,
  traceBudget,
  traceItemBaseCost,
  type TraceVariables,
} from '../interpreter/traceRecorder';
import type { DisplayNode, TraceItem, TraceItemVariable } from '../problems/trace';
import { byteArray } from './bytes';
import type { CompiledProgram } from './compiler';
import { CppRuntimeError } from './errors';
import { compileCpp, runProgram } from './execute';
import { MapValue, SequenceValue } from './library/containerValues';
import { StringValue } from './library/string';
import { type Frame, Runtime } from './runtime';
import { type ClassInfo, type FieldInfo, isCharType, type Type } from './types';
import { ArrayStore, type Box, CObject, isIndeterminate, Ptr, type Store, UNINIT, type Value } from './values';

export function traceCppProgram(program: string, trace: TraceOptions, input?: ProgramInput): ProgramRecording {
  const compiled = compileCpp(program, { trace });
  const runtime = new Runtime(input);
  const snapshotter = new Snapshotter(compiled);
  return recordTrace(runtime, {
    isAtomic: (frame) => frame.fn?.isAtomic === true,
    // The library's code, which the interpreter writes in C++ at negative rows, shows no call of its own.
    hidesCallRow: (frame) => (frame.fn?.row ?? 0) < 0,
    recordItem: (item) => snapshotter.recordItem(item),
    scalarVarsOf: (frame) => snapshotter.variablesOf(frame, true, false).vars,
    variablesOf: (frame) => snapshotter.variablesOf(frame, true, true),
    run: (keepFinalVars) =>
      runProgram(runtime, compiled, (frame) => keepFinalVars(snapshotter.variablesOf(frame, false, false).vars)),
  });
}

const NOT_SCALAR = Symbol('notScalar');
type Scalar = TraceItemVariable[string];
interface ShownField {
  name: string;
  owner: ClassInfo;
  node: DisplayNode;
}
// oxlint-disable-next-line unicorn/no-null -- The trace format shows nullptr as null.
const NULL_NODE: DisplayNode = { kind: 'value', value: null };
const WRAPPED_MEMBERS = new Map([
  ['unique_ptr', '__ptr'],
  ['shared_ptr', '__ptr'],
  ['weak_ptr', '__ptr'],
  ['reference_wrapper', '__pointer'],
  ['forward_list', '__items'],
]);

/** Reads the program's variables as learners see them, leaving out values the program never wrote. */
class Snapshotter {
  private readonly take = traceBudget(LIMITS.maxTraceSize);

  constructor(private readonly program: CompiledProgram) {}

  recordItem(item: TraceItem): TraceItem {
    this.take(traceItemBaseCost(item));
    return item;
  }

  /** The variables a frame shows: its locals in scope, then the members of `this` and the static variables. */
  // code-gauge-allow functionCognitiveComplexity -- The three scopes share the shadowing rules and snapshot budget.
  variablesOf(frame: Frame, withContext: boolean, withReferences: boolean): TraceVariables {
    this.take(TRACE_NODE_COST * 2);
    const variables: TraceVariables = { vars: {}, referenceVars: {} };
    const hidesArgs = frame.fn === this.program.main && this.program.mainTakesArguments;
    const locals = activeLocals(frame, hidesArgs);
    for (const [name, { slot, type }] of locals) {
      const value = slot instanceof Ptr ? readLocation(slot) : (slot as Box).value;
      this.addVariable(variables, name, value, type.kind === 'reference' ? type.to : type, withReferences);
    }
    if (!withContext) return variables;
    const self = aliveReceiver(frame);
    const owner = frame.fn?.owner;
    if (self && owner) this.addReceiver(variables, self, owner, withReferences);
    const runtime = frame.runtime;
    for (const global of this.program.shownGlobals) {
      if (locals.has(global.name)) continue;
      const store = runtime.globals[global.index] as Box | undefined;
      if (!store) continue;
      if (global.type.kind === 'reference') {
        const value = store.value instanceof Ptr ? readLocation(store.value) : UNINIT;
        this.addVariable(variables, global.name, value, global.type.to, withReferences);
      } else {
        this.addVariable(variables, global.name, store.value, global.type, withReferences);
      }
    }
    return variables;
  }

  private addReceiver(variables: TraceVariables, self: CObject, owner: ClassInfo, withReferences: boolean): void {
    if (owner.isLambda) return this.addCaptures(variables, self, owner, withReferences);
    for (const field of owner.fields) {
      if (field.owner.isLibrarySource || isInactiveUnionMember(self, field)) continue;
      const scalar = this.scalarOf(self.values[field.index], field.type);
      if (scalar === NOT_SCALAR || scalar === undefined) continue;
      const shown = shownFieldName(field.name);
      if (shown === undefined) continue;
      const name = `this->${shown}`;
      this.take(TRACE_NODE_COST + name.length);
      variables.vars[name] = scalar;
    }
    if (!withReferences) return;
    const node = this.nodeOf(self, { kind: 'class', cls: owner }, new Set(), owner);
    if (node) variables.referenceVars.this = node;
  }

  /**
   * A lambda's captures, shown as the variables they capture, which the lambda's own locals shadow, and the object a
   * captured `this` points to (or `*this` copies), shown as the enclosing member function shows its `this`.
   */
  private addCaptures(variables: TraceVariables, closure: CObject, cls: ClassInfo, withReferences: boolean): void {
    for (const field of cls.fields) {
      const value = closure.values[field.index];
      if (field.name === THIS_CAPTURE) {
        const objectType = field.type.kind === 'pointer' ? field.type.to : field.type;
        const object = field.type.kind === 'pointer' && value instanceof Ptr ? readLocation(value) : value;
        if (object instanceof CObject && objectType.kind === 'class')
          this.addReceiver(variables, object, objectType.cls, withReferences);
        continue;
      }
      const name = shownFieldName(field.name);
      if (name === undefined || name in variables.vars || name in variables.referenceVars) continue;
      if (field.type.kind === 'reference')
        this.addVariable(
          variables,
          name,
          value instanceof Ptr ? readLocation(value) : UNINIT,
          field.type.to,
          withReferences
        );
      else this.addVariable(variables, name, value, field.type, withReferences);
    }
  }

  private addVariable(
    variables: TraceVariables,
    name: string,
    value: Value,
    type: Type,
    withReferences: boolean
  ): void {
    if (isIndeterminate(value) || value === undefined) return;
    this.take(TRACE_NODE_COST + name.length);
    const scalar = this.scalarOf(value, type);
    if (scalar === undefined) return;
    if (scalar !== NOT_SCALAR) variables.vars[name] = scalar;
    // Arrays also appear as references so that learners can expand their elements.
    if (!withReferences || (scalar !== NOT_SCALAR && !Array.isArray(scalar))) return;
    this.take(name.length);
    const node = this.nodeOf(value, type, new Set());
    if (node) variables.referenceVars[name] = node;
  }

  /** The node that shows a value in the trace's reference view, or undefined for one that shows nothing. */
  // code-gauge-allow functionCognitiveComplexity -- Dispatches by type and value with one cycle guard.
  // code-gauge-allow functionNcss -- Dispatch and cycle detection belong to the same traversal.
  private nodeOf(value: Value, type: Type, seen: Set<unknown>, receiverClass?: ClassInfo): DisplayNode | undefined {
    this.take(TRACE_NODE_COST);
    if (isIndeterminate(value) || value === undefined) return undefined;
    if (type.kind === 'reference')
      return value instanceof Ptr ? this.nodeOf(readLocation(value), type.to, seen) : undefined;
    if (type.kind === 'pointer') {
      const pointer = value as Ptr;
      if (pointer.isNull) return NULL_NODE;
      if (isCharType(type.to)) {
        const text = this.cStringOf(pointer);
        if (text !== undefined) return { kind: 'value', value: text };
      }
      return this.nodeOf(readLocation(pointer), type.to, seen);
    }
    if (!(value instanceof ArrayStore || value instanceof SequenceValue)) {
      const scalar = this.scalarOf(value, type);
      if (scalar !== NOT_SCALAR && scalar !== undefined && !Array.isArray(scalar))
        return { kind: 'value', value: scalar };
    }
    if (typeof value !== 'object' || seen.has(value)) return undefined;
    seen.add(value);
    try {
      if (value instanceof CObject) {
        if (value.cls.isLibrarySource) return this.libraryObjectNode(value, seen);
        return this.objectNode(value, receiverClass ?? value.cls, seen);
      }
      if (value instanceof ArrayStore && type.kind === 'array') return this.arrayNode(value.values, type.of, seen);
      if (value instanceof SequenceValue) return this.arrayNode(value.items, value.elementType, seen);
      if (value instanceof MapValue)
        return value.displayNode((item, itemType) => this.nodeOf(item, itemType, seen) ?? NULL_NODE);
      return undefined;
    } finally {
      seen.delete(value);
    }
  }

  private objectNode(value: CObject, cls: ClassInfo, seen: Set<unknown>): DisplayNode | undefined {
    if (value.cls.isTurtle) {
      const turtle = value.turtle;
      if (!turtle?.isAlive) return undefined;
      this.take(TRACE_NODE_COST * 2);
      return {
        kind: 'object',
        entries: { x: { kind: 'value', value: turtle.x }, y: { kind: 'value', value: turtle.y } },
      };
    }
    const entries = this.messageEntries(value);
    const fields: ShownField[] = [];
    this.collectFields(fields, value, cls, seen);
    // The plain name goes to the member the program's `object.name` finds: the one whose class derives from the
    // classes of all others of that name, or the first when the name is ambiguous.
    const found = new Map<string, ClassInfo>();
    for (const { name, owner } of fields) {
      const earlier = found.get(name);
      if (!earlier || owner.isDerivedFrom(earlier)) found.set(name, owner);
    }
    for (const { name, owner, node } of fields) {
      const shown = found.get(name) === owner ? name : `${owner.name}::${name}`;
      this.take(shown.length);
      entries[shown] = node;
    }
    return { kind: 'object', entries };
  }

  private collectFields(
    fields: ShownField[],
    value: CObject,
    cls: ClassInfo,
    seen: Set<unknown>,
    anonymousOwner?: ClassInfo
  ): void {
    for (const field of cls.fields) {
      if (field.owner.isLibrarySource || isInactiveUnionMember(value, field)) continue;
      const item = value.values[field.index];
      // An anonymous member's members are members of the class that holds it, as the program names them.
      const owner = anonymousOwner ?? field.owner;
      if (SUBOBJECT_FIELD.test(field.name)) {
        if (item instanceof CObject && !item.cls.isLibrarySource && !seen.has(item)) {
          seen.add(item);
          const holder = field.name.startsWith(ANONYMOUS_FIELD) ? owner : undefined;
          this.collectFields(fields, item, item.cls, seen, holder);
        }
        continue;
      }
      const name = shownFieldName(field.name);
      if (name === undefined) continue;
      const node = this.nodeOf(item, field.type, seen);
      if (node) fields.push({ name, owner, node });
    }
  }

  private messageEntries(value: CObject): Record<string, DisplayNode> {
    if (value.message === undefined) return {};
    this.take(TRACE_NODE_COST + value.message.length);
    return { message: { kind: 'value', value: new TextDecoder().decode(byteArray(value.message)) } };
  }

  // code-gauge-allow functionCognitiveComplexity -- One case per library class.
  private libraryObjectNode(value: CObject, seen: Set<unknown>): DisplayNode {
    const wrapped = WRAPPED_MEMBERS.get(value.cls.name);
    if (wrapped) return this.heldNode(memberOf(value, wrapped), seen);
    switch (value.cls.name) {
      case 'optional': {
        if (!memberOf(value, '__engaged')?.value) return NULL_NODE;
        const storage = memberOf(value, '__storage');
        const held = storage?.value instanceof CObject ? memberOf(storage.value, '__value') : undefined;
        return this.heldNode(held, seen);
      }
      case 'initializer_list':
      case 'span': {
        const data = memberOf(value, '__data');
        if (!(data?.value instanceof Ptr) || data.type.kind !== 'pointer') break;
        const items = elementsFrom(data.value, Number(memberOf(value, '__size')?.value ?? 0));
        return this.arrayNode(items, data.type.to, seen);
      }
      case 'tuple': {
        return this.tupleNode(value, seen);
      }
      case 'variant': {
        let storage = memberOf(value, '__storage');
        for (let index = Number(memberOf(value, '__index')?.value); index > 0 && storage; index--)
          storage = storage?.value instanceof CObject ? memberOf(storage.value, '__tail') : undefined;
        const held = storage?.value instanceof CObject ? memberOf(storage.value, '__head') : undefined;
        return this.heldNode(held, seen);
      }
      case 'any': {
        const holder = memberOf(value, '__held')?.value;
        const object = holder instanceof Ptr && !holder.isNull ? readLocation(holder) : undefined;
        const held = object instanceof CObject ? memberOf(object, '__value') : undefined;
        return this.heldNode(held, seen);
      }
    }
    return { kind: 'object', entries: this.messageEntries(value) };
  }

  /** A tuple, which holds its first element in its first base and derives secondarily from the tuple of the rest. */
  private tupleNode(value: CObject, seen: Set<unknown>): DisplayNode {
    const entries: Record<string, DisplayNode> = {};
    let rest: CObject | undefined = value;
    for (let index = 0; rest; index++) {
      const head = memberOf(rest, '__head');
      if (!head) break;
      entries[index] = this.heldNode(head, seen);
      const tail: FieldInfo | undefined = rest.cls.secondaryBases[0]?.field;
      const tailValue: Value | undefined = tail && rest.values[tail.index];
      rest = tailValue instanceof CObject ? tailValue : undefined;
    }
    return { kind: 'array', entries };
  }

  private heldNode(held: { value: Value; type: Type } | undefined, seen: Set<unknown>): DisplayNode {
    return (held && this.nodeOf(held.value, held.type, seen)) ?? NULL_NODE;
  }

  private arrayNode(items: readonly Value[], type: Type, seen: Set<unknown>): DisplayNode {
    const entries: Record<string, DisplayNode> = {};
    for (const [index, item] of items.entries()) entries[index] = this.nodeOf(item, type, seen) ?? NULL_NODE;
    return { kind: 'array', entries };
  }

  /** A value as learners write it, NOT_SCALAR for an object, or undefined for a value the program never wrote. */
  // code-gauge-allow functionCognitiveComplexity -- One case per kind of type.
  // code-gauge-allow functionNcss -- One case per kind of type.
  private scalarOf(value: Value, type: Type): Scalar | typeof NOT_SCALAR | undefined {
    if (isIndeterminate(value) || value === undefined) return undefined;
    switch (type.kind) {
      case 'int': {
        if (type.name === 'bool') return value !== 0;
        // A char shows as the character it holds, as Java's char does.
        if (isCharType(type)) return String.fromCodePoint(Number(value) & 0xff);
        const number = Number(value);
        return Number.isSafeInteger(number) ? number : (value as bigint);
      }
      case 'float': {
        return type.name === 'float' ? shortestFloat(Number(value)) : Number(value);
      }
      case 'reference': {
        return value instanceof Ptr ? this.scalarOf(readLocation(value), type.to) : undefined;
      }
      case 'pointer': {
        const pointer = value as Ptr;
        if (pointer.isNull) return NOT_SCALAR;
        if (isCharType(type.to)) return this.cStringOf(pointer) ?? NOT_SCALAR;
        return NOT_SCALAR;
      }
      case 'array': {
        if (!(value instanceof ArrayStore)) return NOT_SCALAR;
        if (!hasScalarElements(type.of)) return NOT_SCALAR;
        return this.scalarArray(value.values, type.of);
      }
      case 'class': {
        return this.scalarOfClass(value, type.cls);
      }
      default: {
        return NOT_SCALAR;
      }
    }
  }

  private scalarOfClass(value: Value, cls: ClassInfo): Scalar | typeof NOT_SCALAR | undefined {
    if (cls.isLibrarySource) return value instanceof CObject ? this.libraryScalar(value) : NOT_SCALAR;
    const scalar = cls.library?.scalarValue;
    if (scalar) {
      try {
        return this.scalarOf(scalar.read(value), scalar.type);
      } catch (error) {
        if (error instanceof CppRuntimeError) return;
        throw error;
      }
    }
    if (value instanceof StringValue) {
      this.take(value.length);
      return value.text;
    }
    if (value instanceof SequenceValue && value.isArrayLike && hasScalarElements(value.elementType))
      return this.scalarArray(value.items, value.elementType);
    return NOT_SCALAR;
  }

  private libraryScalar(value: CObject): Scalar | typeof NOT_SCALAR | undefined {
    if (value.cls.name === 'bitset') return this.bitsOf(value);
    if (value.cls.name !== 'string_view') return NOT_SCALAR;
    const data = memberOf(value, '__data')?.value;
    if (!(data instanceof Ptr) || data.isNull) return '';
    const size = Number(memberOf(value, '__size')?.value ?? 0);
    this.take(size);
    const bytes = elementsFrom(data, size);
    if (!bytes.every((byte) => typeof byte === 'number' || typeof byte === 'bigint')) return;
    return new TextDecoder().decode(Uint8Array.from(bytes, (byte) => Number(byte) & 0xff));
  }

  private bitsOf(bitset: CObject): Scalar | typeof NOT_SCALAR {
    const size = bitset.cls.templateArgs?.[0];
    const words = memberOf(bitset, '__w')?.value;
    if (size?.kind !== 'int' || size.templateValue === undefined || !(words instanceof ArrayStore)) return NOT_SCALAR;
    const count = Number(size.templateValue);
    this.take(count);
    let bits = '';
    for (let index = count - 1; index >= 0; index--) {
      const word = words.values[Math.floor(index / 64)];
      bits += typeof word === 'bigint' || typeof word === 'number' ? (BigInt(word) >> BigInt(index % 64)) & 1n : 0;
    }
    return bits;
  }

  private scalarArray(items: readonly Value[], type: Type): Scalar {
    this.take(TRACE_NODE_COST * items.length);
    return items.map((item) => {
      const scalar = this.scalarOf(item, type);
      // oxlint-disable-next-line unicorn/no-null -- The trace format shows values never written as null.
      return scalar === NOT_SCALAR || scalar === undefined ? null : scalar;
    }) as Scalar;
  }

  /** The text of a null-terminated string, or undefined when the pointer reaches none. */
  private cStringOf(pointer: Ptr): string | undefined {
    try {
      const store = pointer.target();
      let bytes = '';
      for (let index = pointer.index; index < store.length; index++) {
        const value = store.get(index);
        if (value === 0) return new TextDecoder().decode(byteArray(bytes));
        this.take(1);
        bytes += String.fromCodePoint(Number(value) & 0xff);
      }
    } catch (error) {
      if (!(error instanceof CppRuntimeError)) throw error;
    }
  }
}

function activeLocals(frame: Frame, hidesArgs: boolean): Map<string, { slot: Store | Ptr; type: Type }> {
  const locals = new Map<string, { slot: Store | Ptr; type: Type }>();
  for (const local of frame.compiled?.locals ?? []) {
    if (local.name.startsWith('\0') || (hidesArgs && local.isParameter)) continue;
    const slot = frame.slots[local.slot];
    if (slot !== undefined) locals.set(local.name, { slot, type: local.type });
  }
  return locals;
}

const THIS_CAPTURE = '\0capture \0this';
const SUBOBJECT_FIELD = /^\0(?:base |anonymous#)/;
const ANONYMOUS_FIELD = '\0anonymous#';

function shownFieldName(name: string): string | undefined {
  const shown = name.startsWith('\0capture ') ? name.slice('\0capture '.length) : name;
  return shown.startsWith('\0') ? undefined : shown;
}

/** The value of an object's member of a name, the last one of that name its class has. */
function memberOf(object: CObject, name: string): { value: Value; type: Type } | undefined {
  const field = object.cls.fields.findLast((candidate) => candidate.name === name);
  return field && { value: object.values[field.index], type: field.type };
}

/** The elements a pointer and a count reach, up to the end of the storage the pointer points into. */
function elementsFrom(pointer: Ptr, count: number): Value[] {
  let reachable = 0;
  try {
    reachable = Math.max(0, Math.min(count, pointer.target().length - pointer.index));
  } catch (error) {
    if (!(error instanceof CppRuntimeError)) throw error;
  }
  return Array.from({ length: reachable }, (_, index) => {
    try {
      return readLocation(pointer.offset(index));
    } catch (error) {
      if (error instanceof CppRuntimeError) return UNINIT;
      throw error;
    }
  });
}

function readLocation(pointer: Ptr): Value {
  try {
    const store = pointer.target();
    if (pointer.index < 0 || pointer.index >= store.length) return UNINIT;
    return pointer.readRaw();
  } catch {
    return UNINIT;
  }
}

function hasScalarElements(type: Type): boolean {
  if (type.kind === 'array') return hasScalarElements(type.of);
  if (type.kind === 'class') {
    const kind = type.cls.library?.kind;
    if (kind === 'vector' || kind === 'array' || kind === 'deque')
      return hasScalarElements(type.cls.library?.args[0] as Type);
    return kind === 'string';
  }
  return type.kind === 'int' || type.kind === 'float';
}

/** The shortest double that rounds to the same float, which is how learners write a float's value. */
function shortestFloat(value: number): number {
  if (!Number.isFinite(value)) return value;
  for (let precision = 1; precision <= 9; precision++) {
    const candidate = Number(value.toPrecision(precision));
    if (Math.fround(candidate) === value) return candidate;
  }
  return value;
}

export type { Store };

/**
 * The object a member function runs on, undefined when its lifetime has ended: a frame may stay on the stack after
 * that, as `await_suspend` does when resuming a continuation destroys its coroutine, as long as it reads no member.
 * It is read raw, since a program's read of a union member would make that member the active one.
 */
function aliveReceiver(frame: Frame): CObject | undefined {
  try {
    // Not readLocation: an element a container constructs in place lies past the elements the container counts.
    const value = frame.self?.readRaw();
    return value instanceof CObject ? value : undefined;
  } catch (error) {
    if (error instanceof CppRuntimeError) return undefined;
    throw error;
  }
}

/** Whether a member of a union is not the one in use, whose bytes the member written last has taken over. */
function isInactiveUnionMember(object: CObject, field: FieldInfo): boolean {
  return object.completeClass.isUnion && object.activeMember !== undefined && object.activeMember !== field.index;
}
