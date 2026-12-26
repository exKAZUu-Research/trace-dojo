import type { Value } from '../arith';
import { CRuntimeError } from '../errors';
import { type Runtime, storerOf } from '../runtime';
import { CHAR, type CType, INT_PROPERTIES, typeName } from '../types';
import { FormatScanner } from './formatScanner';
import { writeBytes } from './support';

export class Scanner extends FormatScanner {
  private argument = 0;

  constructor(
    private readonly runtime: Runtime,
    input: Uint8Array,
    format: Uint8Array,
    private readonly args: Value[],
    private readonly types: CType[]
  ) {
    super(input, format, () => runtime.spend());
  }

  protected override storeNumber(target: CType, value: number | bigint): void {
    storerOf(target)(this.runtime, this.nextPointer(target), value);
  }

  protected override storeBytes(bytes: Uint8Array): void {
    writeBytes(this.runtime, this.nextPointer(CHAR), bytes);
  }

  protected override unsupported(conversion: string): never {
    throw new CRuntimeError('custom', `書式「%${conversion}」は、この採点環境の scanf では使えません。`);
  }

  private nextPointer(target: CType): number {
    if (this.argument >= this.args.length) throw new CRuntimeError('formatArgumentMissing');
    const type = this.types[this.argument];
    const value = this.args[this.argument++];
    if (type.kind !== 'pointer') throw new CRuntimeError('formatArgumentType');
    // `scanf("%s", &name)` passes a pointer to the whole array, which clang only warns about.
    const pointee = target === CHAR && type.to.kind === 'array' ? type.to.of : type.to;
    const sameSize =
      pointee.kind === target.kind &&
      (pointee.kind !== 'int' ||
        (target.kind === 'int' && INT_PROPERTIES[pointee.name].size === INT_PROPERTIES[target.name].size)) &&
      (pointee.kind !== 'float' ||
        (target.kind === 'float' && (pointee.name === 'float') === (target.name === 'float')));
    if (!sameSize && !(pointee.kind === 'void')) {
      throw new CRuntimeError('custom', `書式（%など）と引数の型（${typeName(type)}）が合いません。`);
    }
    return value as number;
  }
}
