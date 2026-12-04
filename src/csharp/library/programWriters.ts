import type { NativeCall } from '../natives';
import { displayType, type MethodSymbol } from '../types';
import type { CsArray, Value } from '../values';
import { charBufferRange, writeText } from './nativesCore';
import { valueText } from './nativesPath';
import { callImplementation, libraryType, newArray } from './support';

/**
 * TextWriter's own `Write` and `WriteLine` on a program's subclass, which pass what they write on to the overloads it
 * may override, as .NET's do: `WriteLine(string)` writes the string and then the new line as `Write(string)`, an object
 * or a format writes its text as `WriteLine(string)` (a null object only `WriteLine()`, and `Write` of one nothing), and
 * another value writes itself and then `WriteLine()`, which
 * writes the new line; other values are written as `Write(string)`, which writes its chars as `Write(char[])`,
 * `Write(char[], int, int)`, and at last `Write(char)`, whose own version writes nothing.
 */
export function writeThroughOverrides(call: NativeCall, receiver: Value, args: Value[], newline: boolean): void {
  const signature = signatureOf(call.method);
  if (newline) writeLine(call, receiver, args, signature);
  else write(call, receiver, args, signature);
}

function writeLine(call: NativeCall, receiver: Value, args: Value[], signature: string): void {
  if (signature === '') {
    callWrite(call, receiver, 'char[]', [chars(call, '\n')]);
    return;
  }
  if (signature === 'object' && args[0] === undefined) {
    callImplementation(call, textWriterMethod(call, 'WriteLine', ''), receiver, []);
    return;
  }
  if (signature === 'object' || signature.startsWith('string, ')) {
    callImplementation(call, textWriterMethod(call, 'WriteLine', 'string'), receiver, [writeText(call, args)]);
    return;
  }
  if (signature !== 'string' || args[0] !== undefined) callWrite(call, receiver, signature, args);
  if (signature === 'string') callWrite(call, receiver, 'string', ['\n']);
  else callImplementation(call, textWriterMethod(call, 'WriteLine', ''), receiver, []);
}

function write(call: NativeCall, receiver: Value, args: Value[], signature: string): void {
  switch (signature) {
    case 'char': {
      return;
    }
    case 'char[], int, int': {
      const [buffer, index, count] = charBufferRange(call, args);
      for (let offset = 0; offset < count; offset++) callWrite(call, receiver, 'char', [buffer.values[index + offset]]);
      return;
    }
    case 'char[]': {
      if (args[0] !== undefined)
        callWrite(call, receiver, 'char[], int, int', [args[0], 0, (args[0] as CsArray).values.length]);
      return;
    }
    case 'string': {
      if (args[0] !== undefined) callWrite(call, receiver, 'char[]', [chars(call, valueText(args[0]))]);
      return;
    }
    case 'object': {
      if (args[0] !== undefined) callWrite(call, receiver, 'string', [writeText(call, args)]);
      return;
    }
    default: {
      callWrite(call, receiver, 'string', [writeText(call, args)]);
    }
  }
}

function callWrite(call: NativeCall, receiver: Value, signature: string, values: Value[]): void {
  callImplementation(call, textWriterMethod(call, 'Write', signature), receiver, values);
}

function chars(call: NativeCall, text: string): Value {
  // oxlint-disable-next-line unicorn/prefer-code-point -- A char is a UTF-16 code unit.
  const units = Array.from({ length: text.length }, (_, index) => text.charCodeAt(index));
  return newArray(call, libraryType(call, 'System.Char'), units);
}

function textWriterMethod(call: NativeCall, name: string, signature: string): MethodSymbol {
  return call.frame.runtime.library
    .typeNamed('System.IO.TextWriter')
    .methods.find((method) => method.name === name && signatureOf(method) === signature) as MethodSymbol;
}

function signatureOf(method: MethodSymbol): string {
  return method.parameters.map((parameter) => displayType(parameter.type).replaceAll('?', '')).join(', ');
}
