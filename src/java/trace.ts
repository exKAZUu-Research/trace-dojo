import type { ProgramRecording } from '../interpreter/program';
import type { ProgramInput } from '../interpreter/programIo';
import type { TraceOptions } from '../interpreter/traceAnnotations';
import { recordTrace, type TraceVariables } from '../interpreter/traceRecorder';
import type { TurtleState } from '../interpreter/turtleWorld';
import type { DisplayEntry, DisplayNode, TraceItemVariable, TraceScalar } from '../problems/trace';
import { UNNAMED } from './ast';
import { mapViewSources } from './builtinCollectionSupport';
import { navigableViews, traceEntriesOf } from './builtinNavigable';
import { getBuiltins } from './builtins';
import { type CompiledProgram, compileProgram } from './compiler';
import { runProgram } from './execute';
import { parseJava } from './parse';
import { type Frame, Runtime, UNASSIGNED } from './runtime';
import { isSubclass, type JavaType } from './types';
import {
  charToString,
  defaultValue,
  floatToShortestDouble,
  JavaArray,
  JavaObject,
  JavaString,
  type Value,
} from './values';

export function traceJavaProgram(program: string, trace: TraceOptions, input?: ProgramInput): ProgramRecording {
  const compiled = compileProgram(parseJava(program), { trace });
  const runtime = new Runtime(compiled.builtins, input);
  const snapshotter = new Snapshotter(runtime, compiled);
  return recordTrace(runtime, {
    isAtomic: (frame) => frame.method?.isAtomic === true,
    variablesOf: (frame) => snapshotter.variablesOf(frame, true),
    run: (keepFinalVars) =>
      runProgram(runtime, compiled, (frame) => keepFinalVars(snapshotter.variablesOf(frame, false).vars)),
  });
}

class Snapshotter {
  constructor(
    private readonly runtime: Runtime,
    private readonly program: CompiledProgram
  ) {}

  /** The variables a frame shows: its locals, then static fields and the fields of `this` when `withContext`. */
  variablesOf(frame: Frame, withContext: boolean): Variables {
    const variables: Variables = { vars: {}, referenceVars: {} };
    const hidesArgs = frame.method === this.program.mainMethod && frame.method.parameterTypes.length === 1;
    for (const [slot, local] of frame.localInfos.entries()) {
      const value = frame.locals[slot];
      // `main`'s parameter only receives the launcher's arguments, which these programs never use.
      // Unnamed variables and the compiler's own locals, whose names start with NUL, are no variables of the program.
      if (value === UNASSIGNED || (hidesArgs && slot === 0) || local.name === UNNAMED || local.name.startsWith('\0')) {
        continue;
      }
      addVariable(variables, local.name, value, local.type, frame);
    }
    if (!withContext) return variables;
    this.addStatics(variables, frame);
    if (frame.thisObject) addThis(variables, frame.thisObject, frame);
    return variables;
  }

  /** Static fields exist from the start for learners, so a class not yet initialized shows its defaults. */
  private addStatics(variables: Variables, frame: Frame): void {
    for (const cls of this.program.classes) {
      const statics = this.runtime.staticValues.get(cls);
      for (const field of cls.staticFields) {
        // Constants never change, so they would only crowd the table learners fill in.
        if (field.enumConstant || this.program.constantOf(field) !== undefined) continue;
        const value = statics
          ? statics[field.slot]
          : (this.program.initialConstantOf(field) ?? defaultValue(field.type));
        addVariable(variables, `${cls.name}.${field.name}`, value, field.type, frame);
      }
    }
  }
}

type Variables = TraceVariables;

function addVariable(variables: Variables, name: string, value: Value, type: JavaType, frame: Frame): void {
  const scalar = scalarOf(value, type);
  if (scalar !== NOT_SCALAR) variables.vars[name] = scalar;
  // Arrays also appear as references so that learners can expand their elements.
  if (scalar !== NOT_SCALAR && !(value instanceof JavaArray)) return;
  const node = displayNodeOf(value, type, new Set(), frame);
  if (node) variables.referenceVars[name] = node;
}

function addThis(variables: Variables, self: JavaObject, frame: Frame): void {
  for (const field of self.cls.instanceFields) {
    const scalar = scalarOf(self.fields[field.slot], field.type);
    if (scalar !== NOT_SCALAR) variables.vars[`this.${field.name}`] = scalar;
  }
  const node = displayNodeOf(self, self.cls.type, new Set(), frame);
  if (node) variables.referenceVars.this = node;
}

const NOT_SCALAR = Symbol('notScalar');
type Scalar = TraceItemVariable[string];

// code-gauge-allow functionNcss -- One case per kind of type.
function scalarOf(value: Value, type: JavaType): Scalar | typeof NOT_SCALAR {
  switch (type.kind) {
    case 'byte':
    case 'short':
    case 'int':
    case 'double': {
      return value as number;
    }
    case 'long': {
      const number = Number(value as bigint);
      return Number.isSafeInteger(number) ? number : (value as bigint);
    }
    case 'float': {
      return floatToShortestDouble(value as number);
    }
    case 'char': {
      return charToString(value as number);
    }
    case 'boolean': {
      return value as boolean;
    }
    case 'class':
    case 'typeVar':
    case 'wildcard': {
      if (value instanceof JavaString) return value.value;
      // Learners write a boxed value as the primitive value it holds.
      if (value instanceof JavaObject && value.boxed !== undefined) {
        return scalarOf(value.boxed, value.cls.unboxedType as JavaType);
      }
      return NOT_SCALAR;
    }
    case 'array': {
      if (!(value instanceof JavaArray) || !hasScalarElements(type)) return NOT_SCALAR;
      const element = type.element;
      return value.values.map((item) => {
        const scalar = scalarOf(item, element);
        // oxlint-disable-next-line unicorn/no-null -- The trace format shows Java null as null.
        return scalar === NOT_SCALAR ? null : scalar;
      }) as Scalar;
    }
    default: {
      return NOT_SCALAR;
    }
  }
}

function hasScalarElements(type: JavaType): boolean {
  if (type.kind === 'array') return hasScalarElements(type.element);
  if (type.kind === 'typeVar' || type.kind === 'wildcard') return false;
  return type.kind !== 'class' || type.cls.name === 'String' || type.cls.unboxedType !== undefined;
}

// oxlint-disable-next-line unicorn/no-null -- The trace format shows Java null as null.
const NULL_NODE: DisplayNode = { kind: 'value', value: null };

function displayNodeOf(value: Value, type: JavaType, seen: Set<unknown>, frame?: Frame): DisplayNode | undefined {
  if (value === undefined) return NULL_NODE;
  if (typeof value === 'number' || typeof value === 'bigint') {
    return { kind: 'value', value: scalarOf(value, type) as TraceScalar };
  }
  if (typeof value === 'boolean') return { kind: 'value', value };
  if (value instanceof JavaString) return { kind: 'value', value: value.value };
  if (seen.has(value)) return undefined;
  if (value instanceof JavaObject && value.turtle) return turtleNodeOf(value.turtle);
  if (value instanceof JavaObject && value.boxed !== undefined) {
    return { kind: 'value', value: scalarOf(value, value.cls.type) as TraceScalar };
  }
  // An enum constant shows as its name, which is what learners write for it.
  if (value instanceof JavaObject && value.enumConstant) return { kind: 'value', value: value.enumConstant.name.value };
  if (value instanceof JavaObject && value.builder !== undefined) return { kind: 'value', value: value.builder };
  seen.add(value);
  const node =
    value instanceof JavaArray
      ? { kind: 'array' as const, entries: arrayEntriesOf(value, seen, frame) }
      : objectDisplayNodeOf(value, seen, frame);
  seen.delete(value);
  return node;
}

function objectDisplayNodeOf(object: JavaObject, seen: Set<unknown>, frame?: Frame): DisplayNode | undefined {
  const collection = collectionNodeOf(object, seen, frame);
  if (collection) return collection;
  if (navigableViews.has(object) || mapViewSources.has(object)) return undefined;
  return { kind: 'object', entries: objectEntriesOf(object, seen, frame) };
}

/** Lists and sets show as arrays of their elements, and maps as objects keyed by their keys. */
// code-gauge-allow duplicateLines -- Mirrors src/kotlin/trace.ts collection display formatting for Java.
function collectionNodeOf(object: JavaObject, seen: Set<unknown>, frame?: Frame): DisplayNode | undefined {
  const view = mapViewSources.get(object);
  const items =
    object.elements ??
    (view
      ? traceEntriesOf(view.map, frame)?.map(view.elementOf)
      : !isMap(object)
        ? traceEntriesOf(object, frame)?.map((entry) => entry.key)
        : undefined);
  if (items && !object.cls.name.endsWith('Itr')) {
    const entries: DisplayEntry[] = items.map((item, index) => [
      String(index),
      displayNodeOf(item, OBJECT, seen, frame) ?? NULL_NODE,
    ]);
    return { kind: 'array', entries };
  }
  const ordered = traceEntriesOf(object, frame);
  if (!ordered) return;
  const entries = new Map<string, DisplayNode>();
  for (const entry of ordered) {
    entries.set(keyText(entry.key, frame), displayNodeOf(entry.value, OBJECT, seen, frame) ?? NULL_NODE);
  }
  return { kind: 'object', entries: [...entries] };
}

function isMap(object: JavaObject): boolean {
  return isSubclass(object.cls, getBuiltins().collections.mapClass);
}

/** The text a map's key shows as, which is what learners write for it. */
function keyText(key: Value, frame?: Frame): string {
  if (key === undefined) return 'null';
  const node = displayNodeOf(key, OBJECT, new Set(), frame);
  return node?.kind === 'value' ? String(node.value) : `#${(key as JavaObject | JavaArray).identity}`;
}

/** Elements of collections are references, whose own values decide how they show. */
const OBJECT: JavaType = { kind: 'null' };

function turtleNodeOf(turtle: TurtleState): DisplayNode | undefined {
  if (!turtle.isAlive) return undefined;
  return {
    kind: 'object',
    entries: [
      ['x', { kind: 'value', value: turtle.x }],
      ['y', { kind: 'value', value: turtle.y }],
    ],
  };
}

function arrayEntriesOf(array: JavaArray, seen: Set<unknown>, frame?: Frame): DisplayEntry[] {
  return array.values.map((item, index) => [
    String(index),
    displayNodeOf(item, array.elementType, seen, frame) ?? NULL_NODE,
  ]);
}

function objectEntriesOf(object: JavaObject, seen: Set<unknown>, frame?: Frame): DisplayEntry[] {
  const entries = new Map<string, DisplayNode>();
  // Throwable keeps its message outside the declared fields.
  if (object.message) entries.set('message', { kind: 'value', value: object.message.value });
  for (const field of object.cls.instanceFields) {
    const node = displayNodeOf(object.fields[field.slot], field.type, seen, frame);
    if (node) entries.set(field.name, node);
  }
  return [...entries];
}
