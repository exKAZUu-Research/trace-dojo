// oxlint-disable unicorn/prefer-code-point -- C# chars are UTF-16 code units, which code points would merge.
import { defineNatives, type NativeCall } from '../natives';
import { type CsPointer, readAt } from '../pointers';
import type { Value } from '../values';
import { failNegative, failOutOfRange, libraryType } from './support';

const CHAR_SIZE = 2;

defineNatives({
  // A null pointer makes the empty string, as .NET's does.
  'System.String..ctor(char*)': (call, _receiver, [value]) => {
    if (value === undefined) return '';
    const pointer = value as CsPointer;
    const units: number[] = [];
    for (let unit = charAt(call, pointer, 0); unit !== 0; unit = charAt(call, pointer, units.length)) units.push(unit);
    call.frame.runtime.allocateString(units.length);
    return String.fromCharCode(...units);
  },
  'System.String..ctor(char*, int, int)': (call, _receiver, [value, start, length]) => {
    if ((length as number) < 0) failNegative(call, 'length', length as number);
    if ((start as number) < 0) failNegative(call, 'startIndex', start as number);
    if (length === 0) return '';
    if (value === undefined)
      failOutOfRange(call, 'ptr', 'Pointer startIndex and length do not refer to a valid string.');
    const pointer = (value as CsPointer).moved((start as number) * CHAR_SIZE);
    call.frame.runtime.allocateString(length as number);
    return String.fromCharCode(...Array.from({ length: length as number }, (_, index) => charAt(call, pointer, index)));
  },
});

function charAt(call: NativeCall, pointer: CsPointer, index: number): number {
  return readAt(pointer.moved(index * CHAR_SIZE), libraryType(call, 'System.Char'), call.row ?? 0) as Value as number;
}
