import { CppRuntimeError } from './errors';
import type { Frame } from './runtime';
import { sameType, sizeOf, type Type, typeName, unqualified } from './types';
import { Ptr, Store, type Value } from './values';

/** An argument of the `...` of a C variadic function, with its type after the default argument promotions. */
export interface VariadicArgument {
  value: Value;
  type: Type;
}

class VariadicStore extends Store {
  readonly length: number;
  constructor(readonly args: readonly VariadicArgument[]) {
    super();
    this.length = args.length;
  }
  get = (): never => {
    throw new CppRuntimeError('custom', 'va_list の中身を直接読み書きすることはできません。');
  };
  set = this.get;
  children = (): Value[] => this.args.map((arg) => arg.value);
}

export function startVariadicArguments(frame: Frame): Ptr {
  return new Ptr(new VariadicStore([...((frame.variadicArguments ?? []) as VariadicArgument[])]), 0);
}

export function remainingArguments(list: Ptr): VariadicArgument[] {
  return variadicStore(list).args.slice(list.index);
}

/**
 * `va_arg(ap, T)`: the next variadic argument, which must have been passed as a `T` (or as an integer type of the same
 * size, a pointer, or a `double`), and the `va_list` moved past it.
 */
export function nextVariadicArgument(list: Ptr, type: Type): { value: Value; next: Ptr } {
  const argument = variadicStore(list).args[list.index];
  if (!argument) throw new CppRuntimeError('custom', 'va_arg で、渡された数より多くの可変長引数を取り出しました。');
  if (!passesAs(argument.type, type))
    throw new CppRuntimeError(
      'custom',
      `va_arg で取り出す型（${typeName(type)}）が、可変長引数として渡した値の型（${typeName(argument.type)}）と合いません。`
    );
  return { value: argument.value, next: list.offset(1) };
}

function variadicStore(list: Ptr): VariadicStore {
  if (!(list.store instanceof VariadicStore))
    throw new CppRuntimeError('custom', 'va_start していない va_list を使いました。');
  return list.store;
}

function passesAs(passed: Type, read: Type): boolean {
  if (passed.kind === 'int' && read.kind === 'int') return sizeOf(passed) === sizeOf(read);
  if (passed.kind === 'float' && read.kind === 'float') return passed.name === read.name;
  if (read.kind !== 'pointer') return false;
  if (passed.kind === 'nullptr') return true;
  if (passed.kind !== 'pointer') return false;
  if (passed.to.kind === 'function' || read.to.kind === 'function') return sameType(passed.to, read.to, false);
  return read.to.kind === 'void' || sameType(unqualified(passed.to), unqualified(read.to));
}
