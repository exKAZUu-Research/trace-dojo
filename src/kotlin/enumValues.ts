import type { Frame } from './runtime';
import type { ClassSymbol } from './symbols';
import { KObject, type Value } from './values';

export function enumValuesArray(frame: Frame, cls: ClassSymbol, arrayClass: ClassSymbol): Value {
  const state = cls.readEnumEntries?.(frame);
  // The JVM's array of the constants is null until the class has created them all.
  if (!state?.entries) return frame.runtime.throwError(frame, 'java.lang.NullPointerException');
  const values = state.values;
  frame.runtime.allocate(frame, values.length + 1);
  const array = new KObject(arrayClass, 0);
  array.items = [...values];
  array.arrayComponent = cls;
  return array;
}

export function enumEntryNamed(frame: Frame, cls: ClassSymbol, entryName: Value): Value {
  const state = cls.readEnumEntries?.(frame);
  if (entryName === undefined) return frame.runtime.throwError(frame, 'java.lang.NullPointerException');
  if (!state?.entries)
    return frame.runtime.throwError(
      frame,
      'java.lang.IllegalArgumentException',
      `${cls.qualifiedName} is not an enum class`
    );
  const found = state.values.find((entry) => (entry.native as { name: string }).name === entryName);
  return (
    found ??
    frame.runtime.throwError(
      frame,
      'java.lang.IllegalArgumentException',
      `No enum constant ${cls.kotlinName}.${entryName as string}`
    )
  );
}
