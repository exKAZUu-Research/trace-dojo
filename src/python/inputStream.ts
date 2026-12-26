import { newBytes, PyBytes } from './bytesValues';
import { strObject } from './conversions';
import { ownDict } from './descriptors';
import { callValue, getAttribute, getAttributeOrUndefined, setAttribute } from './objects';
import { standardInput } from './rawFile';
import type { Runtime } from './runtime';
import { currentRuntime } from './runtimeContext';
import { None, pyError, stringValue, typeError, unbox } from './types';
import { type PyClass, PyError, PyOpaque, type PyValue } from './values';

export function createInputStream(runtime: Runtime): PyValue {
  const io = runtime.importModule('io');
  const raw = new PyOpaque(io.dict.get('FileIO') as PyClass, '', standardInput(runtime));
  ownDict(raw)?.set('name', '<stdin>');
  const buffer = callValue(io.dict.get('BufferedReader') as PyValue, [raw]);
  const text = callValue(
    io.dict.get('TextIOWrapper') as PyValue,
    [buffer],
    new Map([
      // oxlint-disable-next-line unicorn/text-encoding-identifier-case -- CPython names the encoding 'utf-8'.
      ['encoding', 'utf-8'],
      ['errors', 'surrogateescape'],
      ['newline', '\n'],
    ])
  );
  setAttribute(text, 'mode', 'r');
  return text;
}

export function input(prompt: PyValue | undefined): PyValue {
  const runtime = currentRuntime();
  const sys = runtime.importModule('sys');
  const stdin = getAttributeOrUndefined(sys, 'stdin');
  const stdout = getAttributeOrUndefined(sys, 'stdout');
  if (stdin === undefined || stdin === None) throw pyError('RuntimeError', 'lost sys.stdin');
  if (stdout === undefined || stdout === None) throw pyError('RuntimeError', 'lost sys.stdout');
  const stderr = getAttributeOrUndefined(sys, 'stderr');
  if (stderr === undefined || stderr === None) throw pyError('RuntimeError', 'lost sys.stderr');
  flushQuietly(stderr);
  if (prompt !== undefined) callValue(getAttribute(stdout, 'write'), [strObject(prompt)]);
  flushQuietly(stdout);
  return inputResult(callValue(getAttribute(stdin, 'readline'), []));
}

function flushQuietly(stream: PyValue): void {
  try {
    callValue(getAttribute(stream, 'flush'), []);
  } catch (error) {
    if (!(error instanceof PyError)) throw error;
  }
}

function inputResult(line: PyValue): PyValue {
  const text = stringValue(line);
  if (text === undefined) {
    const bytes = unbox(line);
    if (!(bytes instanceof PyBytes) || bytes.isMutable) throw typeError('object.readline() returned non-string');
    if (bytes.length === 0) throw pyError('EOFError', 'EOF when reading a line');
    return bytes.data[bytes.length - 1] === 10 ? newBytes(bytes.data.slice(0, -1)) : line;
  }
  if (text.length === 0) throw pyError('EOFError', 'EOF when reading a line');
  return text.endsWith('\n') ? text.slice(0, -1) : line;
}
