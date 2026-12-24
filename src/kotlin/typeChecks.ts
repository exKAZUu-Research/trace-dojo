import { matchesArrayType } from './arrayTypes';
import { convertRepr, type Core, type Eval, reprOf } from './compilerBase';
import { callFunction, runtimeClassOf } from './dispatch';
import { jvmFunctionArity } from './jvmSignatures';
import type { Frame } from './runtime';
import type { ClassSymbol } from './symbols';
import { functionInterfaceForArity } from './typeRelations';
import { type ClassType, type FunctionType, isPlatform, type KType, nullable, resolved } from './types';
import { KObject, type Value } from './values';

/** A test of whether a value is an instance of a type, as `is` checks it with type arguments erased. */
export function instanceTest(core: Core, type: KType): (value: Value) => boolean {
  const actual = resolved(type);
  const acceptsNull = actual.nullable;
  switch (actual.kind) {
    case 'nothing': {
      return (value) => value === undefined && acceptsNull;
    }
    case 'function': {
      const arity = actual.params.length + (actual.receiver ? 1 : 0);
      const iface = actual.isSuspend ? undefined : core.functionInterfaces[arity];
      return (value) => (value === undefined ? acceptsNull : hasFunctionArity(value, actual, iface));
    }
    case 'class': {
      const test = nonNullClassTest(core, actual);
      return (value) => (value === undefined ? acceptsNull : test(value));
    }
    default: {
      // A type parameter's type is erased; only its bound can be checked, which the checker allows for reified ones.
      return (value) => value !== undefined || acceptsNull;
    }
  }
}

function nonNullClassTest(core: Core, type: ClassType): (value: Value) => boolean {
  const target = type.cls;
  if (target === core.any) return () => true;
  if (target === core.array) return (value) => matchesArrayType(core, type, value);
  if (target === core.function)
    return (value) =>
      value instanceof KObject &&
      (value.function !== undefined || value.suspendFunction !== undefined || value.cls.isSubclassOf(target));
  const arity = core.functionInterfaces.indexOf(target);
  if (arity !== -1) return (value) => matchesJvmArity(value, arity);
  const checksMutability = isMutableCollectionType(target);
  return (value) => {
    if (checksMutability && value instanceof KObject && value.readOnlyCollection) return false;
    return runtimeClassOf(value).isSubclassOf(target);
  };
}

export function hasFunctionArity(value: Value, type: FunctionType, iface: ClassSymbol | undefined): boolean {
  const arity = type.params.length + Number(type.receiver !== undefined);
  return (
    value instanceof KObject &&
    ((type.isSuspend ? value.suspendFunction : value.function)?.arity === arity ||
      (iface !== undefined && value.cls.isSubclassOf(iface)))
  );
}

export function hasJvmFunctionArity(value: Value, type: FunctionType): boolean {
  return matchesJvmArity(value, jvmFunctionArity(type));
}

function matchesJvmArity(value: Value, arity: number): boolean {
  if (!(value instanceof KObject)) return false;
  if (value.function?.arity === arity || value.suspendFunction?.arity === arity - 1) return true;
  const iface = functionInterfaceForArity(arity);
  return iface !== undefined && value.cls.isSubclassOf(iface);
}

function isMutableCollectionType(cls: ClassSymbol): boolean {
  return cls.isLibrary && cls.kotlinName.startsWith('kotlin.collections.Mutable');
}

/** The binary names of the JDK's classes, which a `ClassCastException` names; arrays, as `[I`, are the JDK's too. */
const JAVA_BASE_PREFIXES = ['java.', '['];

function moduleOf(cls: ClassSymbol): string {
  return JAVA_BASE_PREFIXES.some((prefix) => cls.qualifiedName.startsWith(prefix))
    ? "module java.base of loader 'bootstrap'"
    : "unnamed module of loader 'app'";
}

/** The message of the `ClassCastException` that casting `value` to `target` throws, as the JVM words it. */
export function castFailureMessage(value: Value, target: ClassSymbol): string {
  const source = runtimeClassOf(value);
  if (value instanceof KObject && value.readOnlyCollection && isMutableCollectionType(target)) {
    return `${source.qualifiedName} cannot be cast to ${target.kotlinName}`;
  }
  const sourceModule = moduleOf(source);
  const targetModule = moduleOf(target);
  const where =
    sourceModule === targetModule
      ? `${source.qualifiedName} and ${target.qualifiedName} are in ${sourceModule}`
      : `${source.qualifiedName} is in ${sourceModule}; ${target.qualifiedName} is in ${targetModule}`;
  return `class ${source.qualifiedName} cannot be cast to class ${target.qualifiedName} (${where})`;
}

export function throwCastFailure(frame: Frame, value: Value, type: KType): never {
  const actual = resolved(type);
  if (value === undefined) {
    return frame.runtime.throwError(
      frame,
      'java.lang.NullPointerException',
      `null cannot be cast to non-null type ${kotlinTypeName(actual)}`
    );
  }
  const target = actual.kind === 'class' ? actual.cls : runtimeClassOf(undefined);
  return frame.runtime.throwError(frame, 'java.lang.ClassCastException', castFailureMessage(value, target));
}

/** A type's name as Kotlin's runtime names it in messages, such as `kotlin.String`. */
function kotlinTypeName(type: KType): string {
  if (type.kind === 'class') return type.cls.kotlinName;
  return 'kotlin.Any';
}

/**
 * Reads a local that a smart cast narrowed, which a write inside the expression that tested it may have changed since;
 * a value no longer of the narrowed type throws as a failed cast does, instead of flowing on as that type.
 */
export function checkedRead(core: Core, read: (frame: Frame) => Value, narrowed: KType): (frame: Frame) => Value {
  const kind = resolved(narrowed).kind;
  if (kind !== 'class' && kind !== 'function') return read;
  const target = isPlatform(narrowed) ? nullable(narrowed) : narrowed;
  const test = instanceTest(core, target);
  return (frame) => {
    const value = read(frame);
    if (!test(value)) throwCastFailure(frame, value, target);
    return value;
  };
}

export function convertErasedResult(core: Core, read: Eval, target: KType): Eval {
  const repr = reprOf(core, target);
  const numberMethod = core.number.members.get(`to${repr}`)?.[0];
  if (numberMethod?.kind === 'function') {
    const readNumber = checkedRead(core, read, nullable(core.number.type));
    return (frame) => callFunction(numberMethod, frame, readNumber(frame), [], undefined);
  }
  return convertRepr(checkedRead(core, read, nullable(target)), 'ref', repr);
}
