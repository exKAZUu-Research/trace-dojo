import type { Core } from './compilerBase';
import { jvmClassName, jvmErasureBound, jvmFunctionArity } from './jvmSignatures';
import type { ClassSymbol, TypeParameterSymbol } from './symbols';
import { functionInterfaceForArity } from './typeRelations';
import { type ClassType, type KType, resolved } from './types';
import { KObject, type Value } from './values';

export type ArrayComponent =
  | ClassSymbol
  | { arrayOf: ArrayComponent }
  | 'java.lang.Void'
  | 'kotlin.jvm.functions.FunctionN';

type ArrayCore = Pick<Core, 'any' | 'array'>;

export function matchesArrayType(core: ArrayCore, type: ClassType, value: Value): boolean {
  return (
    value instanceof KObject &&
    value.cls === core.array &&
    acceptsComponent(core, elementOf(core, type), value.arrayComponent ?? core.any)
  );
}

function acceptsComponent(core: ArrayCore, expected: ArrayComponent, actual: ArrayComponent): boolean {
  if (expected === core.any || expected === actual) return true;
  if (typeof expected === 'string' || typeof actual === 'string') return false;
  if ('arrayOf' in expected) return 'arrayOf' in actual && acceptsComponent(core, expected.arrayOf, actual.arrayOf);
  if ('arrayOf' in actual) return false;
  return (
    (actual.isLibrary && expected.isLibrary && jvmClassName(actual) === jvmClassName(expected)) ||
    actual.isSubclassOf(expected)
  );
}

export function arrayComponentOf(core: ArrayCore, type: KType): ArrayComponent {
  const actual = erasedArrayElement(type);
  if (!actual) return core.any;
  if (actual.kind === 'class') return actual.cls === core.array ? { arrayOf: elementOf(core, actual) } : actual.cls;
  if (actual.kind === 'function')
    return functionInterfaceForArity(jvmFunctionArity(actual)) ?? 'kotlin.jvm.functions.FunctionN';
  return actual.kind === 'nothing' ? 'java.lang.Void' : core.any;
}

function elementOf(core: ArrayCore, array: ClassType): ArrayComponent {
  const element = array.args[0];
  return element && (element.variance === 'inv' || element.variance === 'out')
    ? arrayComponentOf(core, element.type)
    : core.any;
}

function erasedArrayElement(type: KType): KType | undefined {
  let actual = resolved(type);
  if (actual.kind !== 'param') return actual;
  const visited = new Set<TypeParameterSymbol>();
  while (actual.kind === 'param' && !visited.has(actual.param)) {
    visited.add(actual.param);
    const bound = jvmErasureBound(actual.param);
    if (!bound) return undefined;
    actual = resolved(bound);
  }
  return actual;
}
