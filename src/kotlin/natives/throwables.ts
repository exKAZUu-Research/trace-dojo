import { runtimeClassOf } from '../dispatch';
import { stringOf } from '../format';
import { EXCEPTIONS } from '../prelude/runtimeTypes';
import type { Frame } from '../runtime';
import type { PropertySymbol } from '../symbols';
import { type KObject, UNIT, type Value } from '../values';
import { newList } from './collections';
import { defineNative, defineNativeProperty, libraryClass } from './registry';

function defineThrowables(): void {
  const declarations = [
    ['kotlin', 'Throwable', undefined] as const,
    ...EXCEPTIONS.map((exception) => [exception[0], exception[1], exception[4]] as const),
  ];
  for (const [packageName, name, constructors] of declarations) {
    const key = `${packageName}.${name}.<init>`;
    if (constructors === 'inputLength') {
      defineNative(`${key}(Int)`, (_frame, instance, [length]) =>
        setThrowable(instance, `Input length = ${length as number}`, undefined)
      );
      continue;
    }
    defineNative(`${key}()`, (_frame, instance) => setThrowable(instance, undefined, undefined));
    if (constructors === 'empty') continue;
    defineNative(`${key}(String?)`, (_frame, instance, [message]) => setThrowable(instance, message, undefined));
    defineNative(`${key}(String?, Throwable?)`, (_frame, instance, [message, cause]) =>
      setThrowable(instance, message, cause)
    );
    defineNative(`${key}(Throwable?)`, (frame, instance, [cause]) =>
      setThrowable(instance, cause === undefined ? undefined : stringOf(frame, cause), cause)
    );
  }
  defineNativeProperty('kotlin.Throwable.message', (_frame, receiver) => throwableState(receiver).message);
  defineNativeProperty('kotlin.Throwable.cause', (_frame, receiver) => throwableState(receiver).cause);
  defineNative('kotlin.Throwable.toString()', (frame, receiver) => describeThrowable(frame, receiver));
  defineNative('kotlin.Throwable.addSuppressed(Throwable)', (frame, receiver, [exception]) => {
    if (receiver !== exception) {
      frame.runtime.allocate(frame, 1);
      const state = throwableState(receiver);
      (state.suppressed ??= []).push(exception);
    }
    return UNIT;
  });
  defineNative('kotlin.Throwable.suppressedSnapshot()', (frame, receiver) =>
    newList(frame, 'ArraysList', [...(throwableState(receiver).suppressed ?? [])])
  );
  defineNative('kotlin.Throwable.printStackTrace()', printStackTrace);
}

function printStackTrace(frame: Frame, receiver: Value): Value {
  const seen = new Set<Value>();
  const causeProperty = libraryClass('kotlin.Throwable').members.get('cause')?.[0];
  const pending: { value: Value; depth: number; label: string }[] = [{ value: receiver, depth: 0, label: '' }];
  while (pending.length > 0) {
    const { value, depth, label } = pending.pop()!;
    const text = stringOf(frame, value);
    const circular = seen.has(value);
    const prefix = '\t'.repeat(depth) + label;
    frame.runtime.io.stderr.write(`${prefix}${circular ? `[CIRCULAR REFERENCE: ${text}]` : text}\n`);
    if (circular) continue;
    seen.add(value);
    const state = throwableState(value);
    const cause = causeProperty?.kind === 'property' ? readProperty(frame, causeProperty, value) : state.cause;
    if (cause !== undefined) pending.push({ value: cause, depth, label: 'Caused by: ' });
    const suppressed = state.suppressed ?? [];
    for (let i = suppressed.length - 1; i >= 0; i--)
      pending.push({ value: suppressed[i], depth: depth + 1, label: 'Suppressed: ' });
  }
  return UNIT;
}

function setThrowable(instance: Value, message: Value, cause: Value): Value {
  (instance as KObject).native = { message, cause };
  return UNIT;
}

function throwableState(value: Value): { message?: Value; cause?: Value; suppressed?: Value[] } {
  return ((value as KObject).native ??= {});
}

/** `Throwable.toString()`: the class's binary name and the message, which may come from an overriding property. */
function describeThrowable(frame: Frame, value: Value): string {
  const name = runtimeClassOf(value).qualifiedName;
  const messageProperty = libraryClass('kotlin.Throwable').members.get('message')?.[0];
  const message =
    messageProperty?.kind === 'property' ? readProperty(frame, messageProperty, value) : throwableState(value).message;
  const text = message === undefined ? name : `${name}: ${stringOf(frame, message)}`;
  frame.runtime.allocateString(frame, text.length);
  return text;
}

function readProperty(frame: Frame, property: PropertySymbol, receiver: Value): Value {
  const target = runtimeClassOf(receiver).dispatch(property);
  return (target.get as NonNullable<typeof target.get>)(frame, receiver);
}

defineThrowables();
