import type { ProgramRecording } from '../interpreter/program';
import type { ProgramInput } from '../interpreter/programIo';
import type { TraceOptions } from '../interpreter/traceAnnotations';
import { recordTrace, type TraceVariables } from '../interpreter/traceRecorder';
import type { DisplayEntry, DisplayNode, TraceItemVariable } from '../problems/trace';
import type { Scalar } from './arith';
import type { CompiledProgram } from './compiler';
import { CRuntimeError } from './errors';
import { compileC, runProgram } from './execute';
import { readBits, readScalar } from './expressionCompiler';
import type { Allocation } from './memory';
import { reachableEnd } from './pointerBounds';
import { type Frame, type FunctionInfo, Runtime } from './runtime';
import { type CType, hasVla, isCharType, sizeIn, sizeOf } from './types';

export function traceCProgram(program: string, trace: TraceOptions, input?: ProgramInput): ProgramRecording {
  const compiled = compileC(program, { trace });
  const runtime = new Runtime(input);
  const snapshotter = new Snapshotter(runtime, compiled);
  return recordTrace(runtime, {
    isAtomic: (frame) => frame.fn.isAtomic,
    variablesOf: (frame) => snapshotter.variablesOf(frame, true),
    run: (keepFinalVars) =>
      runProgram(runtime, compiled, (frame) => keepFinalVars(snapshotter.variablesOf(frame, false).vars)),
  });
}

const NOT_SCALAR = Symbol('notScalar');
type Scalarish = TraceItemVariable[string];
// oxlint-disable-next-line unicorn/no-null -- The trace format shows NULL as null.
const NULL_NODE: DisplayNode = { kind: 'value', value: null };
/** A value the program never wrote, which holds no particular value in C, not NULL either. */
const UNWRITTEN_NODE: DisplayNode = { kind: 'value', value: '未初期化', verbatim: true };

/** Reads the program's variables as learners see them, without stopping at bytes the program never wrote. */
class Snapshotter {
  constructor(
    private readonly runtime: Runtime,
    private readonly program: CompiledProgram
  ) {}

  /** The lengths of the variable-length arrays of the frame whose variables are being read. */
  private vla: readonly number[] = [];

  private lengthOf(type: Extract<CType, { kind: 'array' }>): number {
    return type.vla === undefined ? (type.length ?? 0) : (this.vla[type.vla] ?? 0);
  }

  /** The variables a frame shows: its own in scope, then the file-scope variables when `withContext`. */
  // code-gauge-allow functionCognitiveComplexity -- Lexical locals, receiver fields, and globals must obey one shadowing order.
  variablesOf(frame: Frame, withContext: boolean): TraceVariables {
    this.vla = frame.vla;
    const variables: TraceVariables = { vars: {}, referenceVars: {} };
    const hidesArgs = frame.fn === this.program.main && frame.fn.params.length === 2;
    const locals =
      frame.visibleLocals ?? frame.finalVisibleLocals ?? frame.fn.locals.filter((local) => frame.live[local.index]);
    for (const local of locals) {
      // main's parameters only receive the launcher's arguments, which these programs never use.
      if ((hidesArgs && local.isParameter) || local.name.startsWith('\0')) continue;
      if (!local.inMemory) {
        const value = frame.slots[local.index];
        if (value !== undefined) this.addVariable(variables, local.name, local.type, { value });
        continue;
      }
      const address = local.staticGlobal
        ? this.runtime.globals[local.staticGlobal.index]?.base
        : frame.bases[local.index];
      if (address !== undefined) this.addVariable(variables, local.name, local.type, { address });
    }
    if (!withContext) return variables;
    this.addReceiverFields(variables, frame);
    const ownNames = new Set(Object.keys(variables.vars));
    for (const global of this.program.globals) {
      if (!global.isShown || locals.some((local) => local.name === global.name)) continue;
      const block = this.runtime.globals[global.index];
      if (block) this.addVariable(variables, global.name, global.type, { address: block.base });
    }
    const globalNames = Object.keys(variables.vars).filter((name) => !ownNames.has(name));
    if (globalNames.length > 0) variables.globalNames = globalNames;
    return variables;
  }

  /**
   * The members of the struct that a function's first parameter points to, as `m->x`: C's way to write a method takes
   * the object as its first parameter, and Java shows the fields of `this` alike.
   */
  private addReceiverFields(variables: TraceVariables, frame: Frame): void {
    const [first] = frame.fn.params;
    if (!first || first.type.kind !== 'pointer' || first.type.to.kind !== 'record' || first.type.to.info.isTurtle)
      return;
    if (!frame.live[first.index] || frame.fn === this.program.main) return;
    const where: Where = first.inMemory
      ? { address: frame.bases[first.index] }
      : { value: frame.slots[first.index] as Scalar };
    const address = this.read(first.type, where);
    if (address === undefined || address === 0) return;
    for (const field of first.type.to.info.fields ?? []) {
      if (field.name === undefined || field.bitWidth !== undefined) continue;
      const scalar = this.scalarOf(field.type, { address: (address as number) + field.offset });
      if (scalar !== NOT_SCALAR && scalar !== undefined) variables.vars[`${first.name}->${field.name}`] = scalar;
    }
  }

  private addVariable(variables: TraceVariables, name: string, type: CType, where: Where): void {
    const scalar = this.scalarOf(type, where);
    if (scalar === undefined) return;
    if (scalar !== NOT_SCALAR) variables.vars[name] = scalar;
    // Arrays also appear as references so that learners can expand their elements.
    const isArray =
      (type.kind === 'array' && !isCharType(type.of)) ||
      (type.kind === 'pointer' && isArrayLike(this.runtime, type, where));
    if (scalar !== NOT_SCALAR && !isArray) return;
    const node = this.nodeOf(type, where, new Set());
    if (node) variables.referenceVars[name] = node;
  }

  /** A value read from a variable or from memory, or undefined for one the program never wrote. */
  private read(type: CType, where: Where): Scalar | undefined {
    if ('value' in where) return where.value;
    const block = this.runtime.memory.find(where.address);
    if (!block) return undefined;
    const offset = where.address - block.base;
    const size = sizeOf(type);
    if (offset + size > block.size) return undefined;
    for (let index = offset; index < offset + size; index++) if (block.initialized[index] !== 255) return undefined;
    return readScalar(block.view, offset, type);
  }

  private scalarOf(type: CType, where: Where): Scalarish | typeof NOT_SCALAR | undefined {
    switch (type.kind) {
      case 'int':
      case 'float': {
        const value = this.read(type, where);
        return value === undefined ? undefined : scalarValue(type, value);
      }
      case 'pointer': {
        return this.pointerScalar(type, where);
      }
      case 'array': {
        if (!('address' in where)) return NOT_SCALAR;
        if (isCharType(type.of)) return this.stringAt(where.address, sizeIn(type, this.vla)) ?? NOT_SCALAR;
        if (!hasScalarElements(type)) return NOT_SCALAR;
        const elementSize = sizeIn(type.of, this.vla);
        const items: Scalarish[] = [];
        for (let index = 0; index < this.lengthOf(type); index++) {
          const item = this.scalarOf(type.of, { address: where.address + index * elementSize });
          // oxlint-disable-next-line unicorn/no-null -- The trace format shows values never written as null.
          items.push(item === NOT_SCALAR || item === undefined ? null : item);
        }
        return items as Scalarish;
      }
      default: {
        return NOT_SCALAR;
      }
    }
  }

  /**
   * Whether a pointer is a `va_list`, a `char *` into a call's extra arguments, whose bytes are no string; Java has no
   * such variable, so the trace leaves it out.
   */
  private isVaList(address: number): boolean {
    const block =
      address === 0 ? undefined : (this.runtime.memory.find(address) ?? this.runtime.memory.find(address - 1));
    return block !== undefined && this.runtime.varargTypes.has(block.base);
  }

  /**
   * A pointer as a scalar: the string it points to, or the elements it reaches in an array of scalars. A pointer to
   * nothing readable, such as one to freed memory, is none, since learners answer every string among the scalars.
   */
  private pointerScalar(
    type: Extract<CType, { kind: 'pointer' }>,
    where: Where
  ): Scalarish | typeof NOT_SCALAR | undefined {
    const value = this.read(type, where);
    if (value === undefined || this.isVaList(value as number)) return undefined;
    if (value === 0) return NOT_SCALAR;
    if (isCharType(type.to)) return this.stringAt(value as number) ?? NOT_SCALAR;
    if (isArrayLike(this.runtime, type, where)) return this.elementsFrom(type.to, value as number);
    return NOT_SCALAR;
  }

  /** The elements a pointer into an array of scalars reaches, from the pointer to the array's end. */
  private elementsFrom(type: CType, address: number): Scalarish | typeof NOT_SCALAR {
    if (!isScalarElement(type)) return NOT_SCALAR;
    const block = this.runtime.memory.find(address);
    if (!block) return NOT_SCALAR;
    const size = sizeIn(type, this.vla);
    if (size === 0) return NOT_SCALAR;
    const items: Scalarish[] = [];
    const end = reachableEnd(block, address, type);
    for (let at = address; at + size <= end; at += size) {
      const item = this.scalarOf(type, { address: at });
      // oxlint-disable-next-line unicorn/no-null -- The trace format shows values never written as null.
      items.push(item === NOT_SCALAR || item === undefined ? null : item);
    }
    return items as Scalarish;
  }

  /** The text of a null-terminated string, read as UTF-8, or undefined when it is no string. */
  private stringAt(address: number, limit = Number.POSITIVE_INFINITY): string | undefined {
    const block = this.runtime.memory.find(address);
    if (!block) return undefined;
    const start = address - block.base;
    let end = start;
    while (end < block.size && end - start < limit && block.initialized[end] === 255 && block.bytes[end] !== 0) end++;
    return new TextDecoder().decode(block.bytes.subarray(start, end));
  }

  private nodeOf(type: CType, where: Where, seen: Set<number>): DisplayNode | undefined {
    switch (type.kind) {
      case 'int':
      case 'float': {
        const value = this.read(type, where);
        return value === undefined
          ? UNWRITTEN_NODE
          : { kind: 'value', value: scalarValue(type, value) as number | string | boolean };
      }
      case 'pointer': {
        const value = this.read(type, where);
        if (value === undefined || this.isVaList(value as number)) return undefined;
        if (value === 0) return NULL_NODE;
        const pointee = this.pointeeNode(type.to, value as number, seen);
        if (pointee?.kind === 'object') return { ...pointee, isPointer: true };
        return pointee ?? { kind: 'value', value: `0x${Number(value).toString(16)}` };
      }
      case 'array': {
        return 'address' in where ? this.arrayNode(type, where.address, seen) : undefined;
      }
      case 'record': {
        return 'address' in where ? this.recordNode(type, where.address, seen) : undefined;
      }
      default: {
        return undefined;
      }
    }
  }

  private arrayNode(type: Extract<CType, { kind: 'array' }>, address: number, seen: Set<number>): DisplayNode {
    const size = sizeIn(type.of, this.vla);
    const entries: DisplayEntry[] = [];
    const length =
      type.length === undefined && type.vla === undefined ? this.flexibleLength(address, size) : this.lengthOf(type);
    if (isCharType(type.of)) return { kind: 'value', value: this.stringAt(address, length * size) ?? '' };
    for (let index = 0; index < length; index++) {
      entries.push([String(index), this.nodeOf(type.of, { address: address + index * size }, seen) ?? UNWRITTEN_NODE]);
    }
    return { kind: 'array', entries };
  }

  /** The elements of a flexible array member, `int a[];`: as many as the rest of the struct's block holds. */
  private flexibleLength(address: number, size: number): number {
    const block = this.runtime.memory.find(address);
    return block && size > 0 ? Math.max(Math.floor((block.end - address) / size), 0) : 0;
  }

  private recordNode(type: Extract<CType, { kind: 'record' }>, address: number, seen: Set<number>): DisplayNode {
    const alreadySeen = seen.has(address);
    seen.add(address);
    const entries: DisplayEntry[] = [];
    for (const field of type.info.fields ?? []) {
      if (field.isAnonymous) {
        // An unnamed member's members show as the struct's own, as the program names them.
        const inner = this.nodeOf(field.type, { address: address + field.offset }, seen);
        if (inner?.kind === 'object') entries.push(...inner.entries);
        continue;
      }
      if (field.name === undefined) continue;
      const node =
        field.bitWidth === undefined
          ? this.nodeOf(field.type, { address: address + field.offset }, seen)
          : this.bitFieldNode(type, field.name, address);
      entries.push([field.name, node ?? UNWRITTEN_NODE]);
    }
    if (!alreadySeen) seen.delete(address);
    return { kind: 'object', entries };
  }

  private bitFieldNode(type: Extract<CType, { kind: 'record' }>, name: string, address: number): DisplayNode {
    const field = type.info.field(name);
    const block = this.runtime.memory.find(address);
    if (!field || !block || field.bitWidth === undefined) return NULL_NODE;
    const offset = address - block.base + field.offset;
    if (field.type.kind !== 'int') return NULL_NODE;
    try {
      return {
        kind: 'value',
        value: Number(readBits(block, offset, field.bitOffset ?? 0, field.bitWidth, field.type)),
      };
    } catch (error) {
      if (!(error instanceof CRuntimeError) || error.kind !== 'uninitialized') throw error;
      return UNWRITTEN_NODE;
    }
  }

  /** What a pointer points to: a turtle, a struct, the elements from it to its array's end, or a single value. */
  private pointeeNode(type: CType, address: number, seen: Set<number>): DisplayNode | undefined {
    // A struct that points back to one being shown, as in a cyclic list, shows as nothing there.
    if (seen.has(address)) return undefined;
    seen.add(address);
    const node = this.pointeeNodeAt(type, address, seen);
    seen.delete(address);
    return node;
  }

  private pointeeNodeAt(type: CType, address: number, seen: Set<number>): DisplayNode | undefined {
    const block = this.runtime.memory.find(address);
    if (!block) return { kind: 'value', value: `0x${address.toString(16)}` };
    if (block.turtle) {
      if (!block.turtle.isAlive) return undefined;
      return {
        kind: 'object',
        entries: [
          ['x', { kind: 'value', value: block.turtle.x }],
          ['y', { kind: 'value', value: block.turtle.y }],
        ],
      };
    }
    // A function pointer shows the name of the function, as the program wrote it where it stored the pointer.
    if (type.kind === 'function')
      return block.target ? { kind: 'value', value: (block.target as FunctionInfo).name } : undefined;
    if (type.kind === 'void') return undefined;
    if (isCharType(type)) return { kind: 'value', value: this.stringAt(address) ?? '' };
    const size = sizeIn(type, this.vla);
    if (size > 0 && blockIsArray(block, type) && type.kind !== 'record') {
      const entries: DisplayEntry[] = [];
      let index = 0;
      const end = reachableEnd(block, address, type);
      for (let at = address; at + size <= end; at += size)
        entries.push([String(index++), this.nodeOf(type, { address: at }, seen) ?? UNWRITTEN_NODE]);
      return { kind: 'array', entries };
    }
    return this.nodeOf(type, { address }, seen);
  }
}

type Where = { value: Scalar } | { address: number };

function scalarValue(type: CType, value: Scalar): Scalarish {
  if (type.kind === 'float') return type.name === 'float' ? shortestFloat(value as number) : (value as number);
  if (type.kind !== 'int') return Number(value);
  if (type.name === 'bool') return value !== 0;
  // A char shows as the character it holds, as Java's char does.
  if (type.name === 'char') return String.fromCodePoint(Number(value) & 0xff);
  if (type.enumInfo) {
    for (const [name, constant] of type.enumInfo.constants) if (constant === Number(value)) return name;
  }
  const number = Number(value);
  return Number.isSafeInteger(number) ? number : (value as bigint);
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

function isScalarElement(type: CType): boolean {
  return type.kind === 'int' || type.kind === 'float' || (type.kind === 'pointer' && isCharType(type.to));
}

function hasScalarElements(type: CType): boolean {
  if (type.kind === 'array') return isCharType(type.of) || hasScalarElements(type.of);
  return isScalarElement(type);
}

/** Whether a block holds an array of a type: an array variable, or a block from malloc, rather than one value. */
function blockIsArray(block: Allocation, type: CType): boolean {
  if (block.isHeap) return true;
  const declared = block.type;
  if (declared?.kind !== 'array') return false;
  // A variable-length array's element size is known only in its frame, and a pointer into it reaches its elements.
  return hasVla(declared.of) || hasVla(type) || sizeOf(type) <= sizeOf(declared.of);
}

/** Whether a pointer variable points into an array of scalars, which learners see as the elements it reaches. */
function isArrayLike(runtime: Runtime, type: Extract<CType, { kind: 'pointer' }>, where: Where): boolean {
  if (!isScalarElement(type.to) || isCharType(type.to)) return false;
  let address: number | undefined;
  if ('value' in where) address = where.value as number;
  else {
    const block = runtime.memory.find(where.address);
    if (!block) return false;
    const offset = where.address - block.base;
    address = block.view.getUint32(offset, true) + block.view.getUint32(offset + 4, true) * 2 ** 32;
  }
  const target = address === 0 ? undefined : runtime.memory.find(address);
  return target !== undefined && blockIsArray(target, type.to);
}
