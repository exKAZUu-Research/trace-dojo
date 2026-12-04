import type { NativeCall } from '../natives';
import type { MethodSymbol } from '../types';
import type { CsArray, Value } from '../values';
import { charBufferRange } from './nativesCore';
import { callImplementation } from './support';

/**
 * TextReader's own members on a program's subclass, which read through the `Read()` and `Peek()` it may override, as
 * .NET's do: those two find no character themselves, `ReadLine()` reads up to a line break, and `ReadToEnd()` and
 * `ReadBlock()` read until `Read()` finds no more.
 */
export function readThroughOverrides(call: NativeCall, receiver: Value, args: Value[]): Value {
  const read = (): number => callImplementation(call, textReaderMethod(call, 'Read'), receiver, []) as number;
  switch (call.method.name) {
    case 'ReadLine': {
      return readLine(call, receiver, read);
    }
    case 'ReadToEnd': {
      let text = '';
      for (let char = read(); char !== -1; char = read()) text += charText(char);
      return text;
    }
    case 'ReadBlock': {
      const [buffer, index, count] = charBufferRange(call, args);
      return readInto(buffer, index, count, read);
    }
    default: {
      // `Read()` and `Peek()`.
      return -1;
    }
  }
}

function readLine(call: NativeCall, receiver: Value, read: () => number): string | undefined {
  let line = '';
  for (let char = read(); char !== -1; char = read()) {
    if (char === 0x0a) return line;
    if (char === 0x0d) {
      if (callImplementation(call, textReaderMethod(call, 'Peek'), receiver, []) === 0x0a) read();
      return line;
    }
    line += charText(char);
  }
  return line === '' ? undefined : line;
}

function readInto(buffer: CsArray, index: number, count: number, read: () => number): number {
  let length = 0;
  for (let char = length < count ? read() : -1; char !== -1; char = length < count ? read() : -1)
    buffer.values[index + length++] = char;
  return length;
}

function charText(char: number): string {
  // oxlint-disable-next-line unicorn/prefer-code-point -- A char is a UTF-16 code unit.
  return String.fromCharCode(char);
}

function textReaderMethod(call: NativeCall, name: string): MethodSymbol {
  return call.frame.runtime.library
    .typeNamed('System.IO.TextReader')
    .methods.find((method) => method.name === name && method.parameters.length === 0) as MethodSymbol;
}
