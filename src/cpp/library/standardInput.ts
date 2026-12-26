import { FormatScanner } from '../../c/library/formatScanner';
import { byteArray, byteAt } from '../bytes';
import { CppRuntimeError, unsupportedMessage } from '../errors';
import { NEGATIVE_NAN } from '../floatSign';
import type { Runtime } from '../runtime';
import { CHAR, type FloatType, type FunctionInfo, INT, type IntType, sameType } from '../types';
import { type ArrayStore, Ptr } from '../values';
import type { FormatArgument } from './formatting';
import { checkByteWrite, CONST_CHAR_PTR, native, readCString, signedChar } from './support';

const inputBytes = new WeakMap<Runtime, Uint8Array>();

export function standardInputFunctions(): FunctionInfo[] {
  return [
    native('getchar', [], INT, (_args, { frame }) => {
      const stream = frame.runtime.standardInput();
      return stream.position < stream.buffer.length ? byteAt(stream.buffer, stream.position++) : -1;
    }),
    native(
      'scanf',
      [CONST_CHAR_PTR],
      INT,
      ([format, ...args], { frame }) => scan(frame.runtime, format as Ptr, args as FormatArgument[]),
      { isVariadic: true }
    ),
  ];
}

function scan(runtime: Runtime, format: Ptr, args: FormatArgument[]): number {
  const stream = runtime.standardInput();
  let bytes = inputBytes.get(runtime);
  if (!bytes) {
    bytes = byteArray(stream.buffer);
    inputBytes.set(runtime, bytes);
  }
  const scanner = new Scanner(runtime, bytes.subarray(stream.position), byteArray(readCString(format, runtime)), args);
  const assigned = scanner.scan();
  stream.position += scanner.position;
  return assigned;
}

class Scanner extends FormatScanner {
  private argument = 0;

  constructor(
    private readonly runtime: Runtime,
    input: Uint8Array,
    format: Uint8Array,
    private readonly args: FormatArgument[]
  ) {
    super(input, format, () => runtime.spend());
  }

  protected override validateConversion(conversion: string, length: string): void {
    if (length && 'cs['.includes(conversion)) this.unsupported(length + conversion);
  }

  protected override storeNumber(target: IntType | FloatType, value: number | bigint, negativeNaN?: boolean): void {
    this.nextPointer(target).write(negativeNaN ? NEGATIVE_NAN : value);
  }

  protected override storeBytes(bytes: Uint8Array): void {
    const target = this.nextPointer(CHAR);
    checkByteWrite(target, bytes.length);
    this.runtime.spend(Math.ceil(bytes.length / 64));
    for (const [index, byte] of bytes.entries()) target.offset(index).write(signedChar(byte));
  }

  protected override unsupported(conversion: string): never {
    throw new CppRuntimeError('custom', unsupportedMessage(`scanf の書式 %${conversion}`));
  }

  private nextPointer(target: IntType | FloatType): Ptr {
    const arg = this.args[this.argument++];
    if (!arg) throw new CppRuntimeError('formatArgumentMissing');
    if (arg.type.kind === 'pointer' && arg.value instanceof Ptr) {
      const { to } = arg.type;
      if (sameType(to, target)) return arg.value;
      // clang accepts scanf("%s", &array) with a warning. The bytes start at the first element.
      if (target === CHAR && to.kind === 'array' && sameType(to.of, CHAR))
        return new Ptr(arg.value.read() as ArrayStore, 0);
    }
    throw new CppRuntimeError('formatArgumentType');
  }
}
