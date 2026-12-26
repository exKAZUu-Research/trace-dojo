import { CppRuntimeError } from './errors';
import { sizeOf, type Type, unqualified } from './types';
import { ArrayStore, Liveness, type Ptr, type Value } from './values';

/** Makes the storage of one element, whose members are indeterminate or zero, without running a constructor. */
export type ElementStorage = (type: Type, location: Ptr, isZero: boolean) => Value;

/**
 * Storage from `malloc` or a related function, which knows its size only: the first conversion of its `void*` to a
 * pointer to an object type makes it an array of that type (C++20 [intro.object]p10).
 */
export class HeapBlock extends ArrayStore {
  private elementType?: Type;

  constructor(
    readonly byteLength: number,
    /** How many of the bytes, from the first, are zero, as `calloc` leaves them. */
    readonly zeroBytes: number,
    readonly createElement: ElementStorage
  ) {
    super([]);
    this.allocation = 'malloc';
  }

  get element(): Type | undefined {
    return this.elementType;
  }

  typeAs(target: Type, retained: readonly Value[] = []): Type {
    if (this.elementType) return this.elementType;
    this.checkAlive();
    const type = unqualified(target);
    const size = sizeOf(type);
    this.elementType = type;
    this.bindElementType(type);
    const count = Math.floor(this.byteLength / size);
    const kept = Math.min(retained.length, count);
    for (let index = 0; index < kept; index++) this.values.push(retained[index]);
    for (let index = kept; index < count; index++)
      this.values.push(this.createElement(type, this.location(index), (index + 1) * size <= this.zeroBytes));
    return type;
  }

  override checkAlive(): void {
    if (this.liveness === Liveness.Deleted)
      throw new CppRuntimeError('custom', 'free（または realloc）で解放した領域を読み書きしました。');
    super.checkAlive();
  }
}
