import type { ArrayComponent } from '../arrayTypes';
import { stringHash } from '../format';
import { jvmClassName } from '../jvmSignatures';
import type { ClassSymbol } from '../symbols';
import { KObject, NULL, type Value } from '../values';
import { defineNative, defineNativeProperty, libraryClass } from './registry';

/** The classes that Kotlin maps to JVM classes of its own, whose `KClass` tells their Kotlin names. */
const MAPPED_CLASSES = new Set([
  'kotlin.Any',
  'kotlin.String',
  'kotlin.CharSequence',
  'kotlin.Number',
  'kotlin.Int',
  'kotlin.Long',
  'kotlin.Short',
  'kotlin.Byte',
  'kotlin.Double',
  'kotlin.Float',
  'kotlin.Char',
  'kotlin.Boolean',
  'kotlin.Unit',
  'kotlin.Comparable',
  'kotlin.Throwable',
  'kotlin.Enum',
  'kotlin.Annotation',
  'kotlin.Array',
  'kotlin.IntArray',
  'kotlin.LongArray',
  'kotlin.ShortArray',
  'kotlin.ByteArray',
  'kotlin.DoubleArray',
  'kotlin.FloatArray',
  'kotlin.CharArray',
  'kotlin.BooleanArray',
  'kotlin.collections.Iterable',
  'kotlin.collections.Collection',
  'kotlin.collections.List',
  'kotlin.collections.Set',
  'kotlin.collections.Map',
  'kotlin.collections.Map.Entry',
  'kotlin.collections.Iterator',
  'kotlin.collections.ListIterator',
]);

const COLLECTION_CLASS_ALIASES: Readonly<Record<string, string>> = {
  'kotlin.collections.MutableIterable': 'kotlin.collections.Iterable',
  'kotlin.collections.MutableCollection': 'kotlin.collections.Collection',
  'kotlin.collections.MutableList': 'kotlin.collections.List',
  'kotlin.collections.MutableSet': 'kotlin.collections.Set',
  'kotlin.collections.MutableMap': 'kotlin.collections.Map',
  'kotlin.collections.MutableMap.MutableEntry': 'kotlin.collections.Map.Entry',
  'kotlin.collections.MutableIterator': 'kotlin.collections.Iterator',
  'kotlin.collections.MutableListIterator': 'kotlin.collections.ListIterator',
};

type ClassReference = ClassSymbol | 'java.lang.Void' | 'kotlin.jvm.functions.FunctionN';

export function classReference(reference: ArrayComponent): KObject {
  const value = new KObject(libraryClass('kotlin.reflect.KClass'), 0);
  if (typeof reference !== 'string' && 'arrayOf' in reference) {
    value.native = { reference: libraryClass('kotlin.Array'), arrayClassName: componentClassName(reference) };
    return value;
  }
  const alias = typeof reference !== 'string' && reference.isLibrary && COLLECTION_CLASS_ALIASES[reference.kotlinName];
  value.native = { reference: alias ? libraryClass(alias) : reference };
  return value;
}

function componentClassName(component: ArrayComponent): string {
  if (typeof component !== 'string' && 'arrayOf' in component) return `[${componentClassName(component.arrayOf)}`;
  const name = typeof component === 'string' ? component : jvmClassName(component);
  return name.startsWith('[') ? name : `L${name};`;
}

function referenceOf(value: Value): ClassReference {
  return (value as KObject).native?.reference as ClassReference;
}

function classIdentity(value: Value): ClassSymbol | string {
  return ((value as KObject).native?.arrayClassName as string | undefined) ?? referenceOf(value);
}

function simpleName(reference: ClassReference): string | undefined {
  if (typeof reference === 'string') return reference.slice(reference.lastIndexOf('.') + 1);
  return reference.isAnonymous ? undefined : reference.name;
}

function qualifiedName(cls: ClassReference): string | undefined {
  if (typeof cls === 'string') return cls;
  if (cls.isAnonymous || cls.isLocal) return undefined;
  return mappedName(cls) ?? cls.qualifiedName.replaceAll('$', '.');
}

/** The name `toString` of a `KClass` tells, which is the JVM's binary name for a class that Kotlin does not map. */
function binaryName(cls: ClassSymbol | string): string {
  if (typeof cls === 'string') return cls;
  return (cls.isLibrary ? mappedName(cls) : undefined) ?? cls.qualifiedName;
}

function mappedName(cls: ClassSymbol): string | undefined {
  if (!cls.isLibrary || MAPPED_CLASSES.has(cls.kotlinName)) return cls.kotlinName;
  if (/^kotlin\.jvm\.functions\.Function[0-9]+$/.test(cls.kotlinName)) return `kotlin.${cls.name}`;
  return undefined;
}

defineNativeProperty(
  'kotlin.reflect.KClass.simpleName',
  (_frame, receiver) => simpleName(referenceOf(receiver)) ?? NULL
);
defineNativeProperty(
  'kotlin.reflect.KClass.qualifiedName',
  (_frame, receiver) => qualifiedName(referenceOf(receiver)) ?? NULL
);
defineNative('kotlin.reflect.KClass.equals(Any?)', (_frame, receiver, [other]) => {
  if (!(other instanceof KObject) || other.cls !== libraryClass('kotlin.reflect.KClass')) return false;
  return classIdentity(receiver) === classIdentity(other);
});
defineNative('kotlin.reflect.KClass.hashCode()', (frame, receiver) =>
  stringHash(binaryName(classIdentity(receiver)), frame)
);
defineNative('kotlin.reflect.KClass.toString()', (_frame, receiver) => `class ${binaryName(referenceOf(receiver))}`);
