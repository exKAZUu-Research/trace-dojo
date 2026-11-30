// code-gauge-allow-file fileNcss -- dart:convert's JSON, UTF-8, and Base64 codecs, each transcribed from the SDK.
import { LIMITS } from '../../interpreter/limits';
import { UTF8_ENCODER } from '../../interpreter/programIo';
import { formatDouble } from '../format';
import { HashStore } from '../hashStore';
import { DartThrow, type Runtime } from '../runtime';
import { coreTypes, DYNAMIC, interfaceType } from '../types';
import { DartList, DartObject, DartPackedList, type NativeState, type Value } from '../values';
import { appendJsonQuoted, StringParts, stringSlice } from './boundedStringParts';
import { forEachEntry, newMap } from './nativeCollections';
import {
  callFunction,
  define,
  defineConstructor,
  index,
  intArg,
  listElement,
  listLength,
  newList,
  registerPackedList,
  stringArg,
  throwUnavailable,
} from './nativeSupport';

define(
  'Converter._hasChunkedConversion',
  (runtime, receiver) => runtime.instanceMember(runtime.classOf(receiver), 'startChunkedConversion')?.kind === 'method'
);

function isMap(value: Value): value is DartObject {
  return value instanceof DartObject && value.native instanceof HashStore && value.native.isMap;
}

function encodeJson(runtime: Runtime, value: Value, toEncodable: Value, indent: string | undefined): string {
  const text = new StringParts();
  new JsonStringifier(runtime, toEncodable, indent, {
    append: (part) => text.append(part),
    partialResult: () => text.text(),
  }).encode(value);
  return text.text();
}

const JSON_OUTPUT_LIMIT = Symbol('JSON output limit');

interface JsonOutput {
  append(text: string): void;
  partialResult?(): string;
}

/** Writes JSON as Dart's _JsonStringifier does: one case per kind of value, and toEncodable or toJson for the rest. */
class JsonStringifier {
  private readonly visiting: Value[] = [];
  private outputLength = 0;

  constructor(
    private readonly runtime: Runtime,
    private readonly toEncodable: Value,
    private readonly indent: string | undefined,
    private readonly output: JsonOutput
  ) {}

  encode(value: Value): void {
    const roots = (): Iterable<Value> => this.visiting;
    this.runtime.roots.add(roots);
    try {
      this.write(value, 0);
    } catch (error) {
      if (error === JSON_OUTPUT_LIMIT) this.runtime.throwError('OutOfMemoryError', '', []);
      throw error;
    } finally {
      this.runtime.roots.delete(roots);
    }
  }

  private write(current: Value, depth: number): void {
    const { runtime } = this;
    runtime.spend();
    if (this.writeJsonValue(current, depth)) return;
    if (this.visiting.includes(current)) runtime.throwError('JsonCyclicError', '', [current]);
    this.visiting.push(current);
    try {
      if (!this.writeJsonValue(this.convert(current), depth)) this.throwUnsupported(current);
    } catch (error) {
      if (error instanceof DartThrow) this.throwUnsupported(current, error.value);
      throw error;
    } finally {
      this.visiting.pop();
    }
  }

  private throwUnsupported(current: Value, cause?: Value): never {
    return this.runtime.throwError('JsonUnsupportedObjectError', '', [current], {
      cause,
      partialResult: this.output.partialResult?.(),
    });
  }

  private writeJsonValue(current: Value, depth: number): boolean {
    if (current === undefined) return this.append('null');
    if (typeof current === 'boolean') return this.append(current ? 'true' : 'false');
    if (typeof current === 'bigint') return this.append(current.toString());
    if (typeof current === 'number') return Number.isFinite(current) && this.append(formatDouble(current));
    if (typeof current === 'string') return this.writeString(current);
    if (this.visiting.includes(current)) this.runtime.throwError('JsonCyclicError', '', [current]);
    if (current instanceof DartList || this.isA(current, 'List')) {
      this.writeList(current, depth);
      return true;
    }
    if (isMap(current) || this.isA(current, 'Map')) return this.writeMap(current, depth);
    return false;
  }

  private writeString(text: string): true {
    this.runtime.spend(Math.ceil(text.length / 1024));
    // oxlint-disable-next-line eslint/no-control-regex -- JSON escapes control characters.
    if (!/["\\\u0000-\u001F\uD800-\uDFFF]/u.test(text)) {
      this.checkCapacity(text.length + 2);
      return this.append('"' + text + '"');
    }
    appendJsonQuoted(text, (part) => this.append(part));
    return true;
  }

  private append(text: string): true {
    this.checkCapacity(text.length);
    this.runtime.spendString(text.length);
    this.outputLength += text.length;
    this.output.append(text);
    return true;
  }

  private checkCapacity(additionalLength: number): void {
    if (this.outputLength + additionalLength > LIMITS.maxStringLength) throw JSON_OUTPUT_LIMIT;
  }

  private lineBreak(depth: number): void {
    if (this.indent === undefined) return;
    const count = this.indent.length * depth;
    this.checkCapacity(count + 1);
    this.append('\n');
    this.append(this.indent.repeat(depth));
  }

  private isA(value: Value, className: 'List' | 'Map'): boolean {
    const cls = this.runtime.links.classNamed(className);
    const type = interfaceType(
      cls,
      cls.typeParams.map(() => DYNAMIC)
    );
    return value instanceof DartObject && this.runtime.links.isValueOf(this.runtime, value, type);
  }

  private writeList(list: Value, depth: number): void {
    const { runtime } = this;
    const frame = runtime.currentFrame;
    const mark = frame?.temporaries.length ?? 0;
    frame?.temporaries.push(list);
    this.visiting.push(list);
    try {
      const empty =
        this.indent === undefined
          ? runtime.getProperty(list, 'isNotEmpty', undefined) !== true
          : runtime.getProperty(list, 'isEmpty', undefined) === true;
      if (empty) {
        this.append('[]');
        return;
      }
      this.append('[');
      this.lineBreak(depth + 1);
      this.write(listElement(runtime, list, 0n), depth + 1);
      for (let index = 1n; index < listLength(runtime, list); index++) {
        this.append(',');
        this.lineBreak(depth + 1);
        this.write(listElement(runtime, list, index), depth + 1);
      }
      this.lineBreak(depth);
      this.append(']');
    } finally {
      this.visiting.pop();
      if (frame) frame.temporaries.length = mark;
    }
  }

  private writeMap(map: Value, depth: number): boolean {
    const { runtime } = this;
    const frame = runtime.currentFrame;
    const mark = frame?.temporaries.length ?? 0;
    frame?.temporaries.push(map);
    try {
      if (runtime.getProperty(map, 'isEmpty', undefined) === true) return this.append('{}');
      runtime.getProperty(map, 'length', undefined);
      const entries: [Value, Value][] = [];
      forEachEntry(runtime, map, (key, value) => {
        runtime.allocate(2);
        entries.push([key, value]);
        frame?.temporaries.push(key, value);
      });
      if (entries.some(([key]) => typeof key !== 'string')) return false;
      return this.writeMapEntries(map, entries, depth);
    } finally {
      if (frame) frame.temporaries.length = mark;
    }
  }

  private writeMapEntries(map: Value, entries: [Value, Value][], depth: number): true {
    this.visiting.push(map);
    try {
      this.append('{');
      for (const [index, [key, value]] of entries.entries()) {
        if (index > 0) this.append(',');
        this.lineBreak(depth + 1);
        this.writeString(key as string);
        this.append(this.indent === undefined ? ':' : ': ');
        this.write(value, depth + 1);
      }
      this.lineBreak(depth);
      return this.append('}');
    } finally {
      this.visiting.pop();
    }
  }

  /** The encodable value of another object, from toEncodable or the object's toJson. */
  private convert(current: Value): Value {
    const { runtime } = this;
    return this.toEncodable === undefined
      ? runtime.invoke(current, 'toJson', { positional: [], named: undefined, invocation: 'dynamic' }, [], undefined)
      : runtime.callValue(this.toEncodable, { positional: [current], named: undefined }, [], runtime.userCallRow);
  }
}

define('_jsonEncode', (runtime, _receiver, [value, toEncodable, indent]) =>
  encodeJson(runtime, value, toEncodable, indent === undefined ? undefined : stringArg(runtime, indent, 'indent'))
);

define('_writeJsonStringContent', (runtime, _receiver, [value, write]) => {
  const text = stringArg(runtime, value, 'text');
  runtime.spend(Math.ceil(text.length / 1024));
  const emit = (chunk: string): Value => callFunction(runtime, write, chunk);
  // The Unicode flag leaves valid surrogate pairs in ordinary runs.
  // oxlint-disable-next-line eslint/no-control-regex -- JSON escapes control characters.
  const escaped = /["\\\u0000-\u001F\uD800-\uDFFF]/gu;
  let offset = 0;
  let buffer = '';
  for (const match of text.matchAll(escaped)) {
    if (offset < match.index) {
      if (buffer) emit(buffer);
      buffer = '';
      emit(stringSlice(runtime, text, offset, match.index));
    }
    buffer += JSON.stringify(match[0]).slice(1, -1);
    // The SDK adapter flushes after the seventeenth code unit, even within an escape.
    if (buffer.length >= 17) {
      emit(buffer.slice(0, 17));
      buffer = buffer.slice(17);
    }
    offset = match.index + 1;
  }
  if (buffer) emit(buffer);
  if (offset === 0 || offset < text.length) emit(stringSlice(runtime, text, offset));
  return;
});

define('_jsonEncodeUtf8', (runtime, _receiver, args) => {
  const buffers: Uint8Array[] = [];
  encodeJsonUtf8(runtime, args, (chunk) => buffers.push(chunk));
  const size = buffers.reduce((length, chunk) => length + chunk.length, 0);
  runtime.allocate(size + 1);
  const bytes = new Uint8Array(size);
  let position = 0;
  for (const chunk of buffers) {
    bytes.set(chunk, position);
    position += chunk.length;
  }
  return new DartPackedList(runtime.links.classNamed('_Uint8List'), bytes);
});

define('_jsonEncodeUtf8Chunks', (runtime, _receiver, args) => {
  encodeJsonUtf8(runtime, args, (chunk) => {
    runtime.allocate(chunk.length + 1);
    const bytes = new DartPackedList(runtime.links.classNamed('_Uint8List'), chunk);
    runtime.callValue(args[4], { positional: [bytes], named: undefined }, [], undefined);
  });
  return;
});

function encodeJsonUtf8(runtime: Runtime, args: Value[], emit: (chunk: Uint8Array) => void): void {
  const [value, toEncodable, indent, bufferSize] = args;
  const length = intArg(runtime, bufferSize, 'bufferSize');
  const maxLength = 4_611_686_018_427_387_903n;
  if (length < 0n || length > maxLength) runtime.throwError('RangeError', 'range', [length, 0n, maxLength, 'length']);
  const writer = new JsonUtf8Writer(runtime, Math.min(Number(length), LIMITS.maxStringLength * 3), emit);
  new JsonStringifier(
    runtime,
    toEncodable,
    indent === undefined ? undefined : stringArg(runtime, indent, 'indent'),
    writer
  ).encode(value);
  writer.finish();
}

class JsonUtf8Writer implements JsonOutput {
  private buffer: Uint8Array;
  private position = 0;

  constructor(
    private readonly runtime: Runtime,
    size: number,
    private readonly emit: (chunk: Uint8Array) => void
  ) {
    this.buffer = new Uint8Array(size);
  }

  append(text: string): void {
    const bytes = UTF8_ENCODER.encode(text);
    for (let offset = 0; offset < bytes.length;) {
      if (this.position === this.buffer.length) {
        this.runtime.spend();
        this.emit(this.buffer);
        if (this.buffer.length === 0) {
          const empty = new DartPackedList(this.runtime.links.classNamed('_Uint8List'), this.buffer);
          this.runtime.throwError('IndexError', '', [0n, empty, 'index', undefined, 0n]);
        }
        this.buffer = new Uint8Array(this.buffer.length);
        this.position = 0;
      }
      const count = Math.min(bytes.length - offset, this.buffer.length - this.position);
      this.buffer.set(bytes.subarray(offset, offset + count), this.position);
      this.position += count;
      offset += count;
    }
  }

  finish(): void {
    if (this.position > 0) this.emit(this.buffer.subarray(0, this.position));
  }
}

// oxlint-disable-next-line eslint/no-control-regex -- JSON requires control characters to be escaped.
const ORDINARY_JSON_STRING = /[^"\\\u0000-\u001F]{1,1024}/y;
const JSON_STRING_ESCAPES: Readonly<Record<string, string | undefined>> = {
  '"': '"',
  '\\': '\\',
  '/': '/',
  b: '\b',
  f: '\f',
  n: '\n',
  r: '\r',
  t: '\t',
};

type JsonRead<T> = Generator<void, T, void>;

/** Parses Dart JSON values or checks a stream incrementally without building a duplicate value. */
class JsonParser {
  private position = 0;
  private validation: JsonRead<Value> | undefined;

  constructor(
    private readonly runtime: Runtime,
    private text: string,
    private readonly reviver: Value,
    private readonly validatingStream = false
  ) {}

  parse(): Value {
    return this.complete(this.read());
  }

  checkChunk(chunk: string): void {
    this.runtime.spendString(chunk.length);
    this.text = chunk;
    this.position = 0;
    this.validation ??= this.read();
    this.validation.next();
  }

  private complete<T>(read: JsonRead<T>): T {
    const result = read.next();
    if (!result.done) throw new Error('JSON parsing suspended with complete input.');
    return result.value;
  }

  private *read(): JsonRead<Value> {
    yield* this.skipSpace();
    const value = yield* this.value();
    yield* this.skipSpace();
    if (this.position < this.text.length) this.fail('Unexpected character');
    return this.revive(undefined, value);
  }

  private fail(message: string, offset = this.position): never {
    if (this.validatingStream) {
      return throwUnavailable(
        this.runtime,
        '途中に JSON として読めない部分があるテキストを流す json.decoder のストリーム'
      );
    }
    return this.runtime.throwError('FormatException', '', [message, this.text, BigInt(offset)]);
  }

  /** Input can be replaced once the parser has reached its end. Only validation can suspend. */
  private *hasInput(): JsonRead<boolean> {
    while (this.position >= this.text.length) {
      if (!this.validatingStream) return false;
      yield;
    }
    return true;
  }

  private *skipSpace(): JsonRead<void> {
    do {
      while (this.position < this.text.length && ' \t\n\r'.includes(this.text[this.position])) this.position++;
    } while (this.position >= this.text.length && (yield* this.hasInput()));
  }

  // code-gauge-allow duplicateLines -- Both runtimes dispatch the same JSON tokens. Dart's parser supports suspension.
  private *value(): JsonRead<Value> {
    this.runtime.spend();
    if (!(yield* this.hasInput())) this.fail('Unexpected end of input');
    const char = this.text[this.position];
    if (char === '{') return yield* this.object();
    if (char === '[') return yield* this.array();
    if (char === '"') return yield* this.string();
    if (char === '-' || (char >= '0' && char <= '9')) return yield* this.number();
    for (const [word, result] of [
      ['true', true],
      ['false', false],
      ['null', undefined],
    ] as const) {
      if (char === word[0]) return yield* this.keyword(word, result);
    }
    return this.fail('Unexpected character');
  }

  private *keyword(word: string, result: Value): JsonRead<Value> {
    const start = this.position;
    for (const char of word) {
      if (!(yield* this.hasInput())) this.fail('Unexpected end of input', this.text.length);
      if (this.text[this.position] !== char) this.fail('Unexpected character', start);
      this.position++;
    }
    return result;
  }

  private *object(): JsonRead<Value> {
    this.position++;
    const map = this.validatingStream ? undefined : newMap(this.runtime, interfaceType(coreTypes.string), DYNAMIC);
    const store = map?.native as HashStore | undefined;
    return yield* this.readContainer(map, '}', () => this.objectEntry(store));
  }

  private *objectEntry(store: HashStore | undefined): JsonRead<(() => void) | undefined> {
    if (this.position >= this.text.length) this.fail('Unexpected end of input');
    if (this.text[this.position] !== '"') this.fail('Unexpected character');
    const key = yield* this.string();
    yield* this.skipSpace();
    if (this.position >= this.text.length) this.fail('Unexpected end of input');
    if (this.text[this.position] !== ':') this.fail('Unexpected character');
    this.position++;
    yield* this.skipSpace();
    const value = yield* this.value();
    return store && (() => store.set(key, this.revive(key, value)));
  }

  private *array(): JsonRead<Value> {
    this.position++;
    const list = this.validatingStream ? undefined : newList(this.runtime, DYNAMIC, []);
    return yield* this.readContainer(list, ']', () => this.arrayEntry(list));
  }

  private *arrayEntry(list: DartList | undefined): JsonRead<(() => void) | undefined> {
    const value = yield* this.value();
    return (
      list &&
      (() => {
        const element = this.revive(BigInt(list.elements.length), value);
        this.runtime.allocate(1);
        list.elements.push(element);
      })
    );
  }

  private *readContainer(
    container: DartObject | undefined,
    close: string,
    read: () => JsonRead<(() => void) | undefined>
  ): JsonRead<Value> {
    const parts = this.containerParts(close, read);
    if (this.validatingStream) yield* parts;
    else this.runtime.withCallRoots(container, { positional: [], named: undefined }, () => this.complete(parts));
    return container;
  }

  private *containerParts(close: string, read: () => JsonRead<(() => void) | undefined>): JsonRead<void> {
    yield* this.skipSpace();
    if (this.text[this.position] === close) {
      this.position++;
      return;
    }
    for (;;) {
      yield* this.skipSpace();
      const commit = yield* read();
      yield* this.skipSpace();
      if (this.position >= this.text.length) this.fail('Unexpected end of input');
      const delimiter = this.text[this.position++];
      if (delimiter !== close && delimiter !== ',') this.fail('Unexpected character', this.position - 1);
      commit?.();
      if (delimiter === close) return;
    }
  }

  private revive(key: Value, value: Value): Value {
    if (this.reviver === undefined) return value;
    const args = { positional: [key, value], named: undefined };
    return this.runtime.withCallRoots(this.reviver, args, () =>
      this.runtime.callValue(this.reviver, args, [], this.runtime.userCallRow)
    );
  }

  private *string(): JsonRead<string> {
    this.position++;
    const result = this.validatingStream ? undefined : new StringParts();
    while (yield* this.hasInput()) {
      this.runtime.spend();
      ORDINARY_JSON_STRING.lastIndex = this.position;
      const run = ORDINARY_JSON_STRING.exec(this.text);
      if (run) {
        this.runtime.spendString(run[0].length);
        result?.append(run[0]);
        this.position = ORDINARY_JSON_STRING.lastIndex;
        continue;
      }
      const char = this.text[this.position++];
      if (char === '"') return result?.text() ?? '';
      if (char !== '\\') this.fail('Control character in string', this.position - 1);
      const escape = yield* this.stringEscape();
      result?.append(escape);
    }
    return this.fail('Unterminated string', this.text.length);
  }

  private *stringEscape(): JsonRead<string> {
    if (!(yield* this.hasInput())) this.fail('Unterminated string', this.text.length);
    const escape = this.text[this.position++];
    const simple = JSON_STRING_ESCAPES[escape];
    if (simple !== undefined) return simple;
    if (escape !== 'u') this.fail('Unrecognized string escape', this.position);
    const start = this.position - 1;
    let hex = '';
    while (hex.length < 4) {
      if (!(yield* this.hasInput())) this.fail('Unterminated string', this.text.length);
      const digit = this.text[this.position++];
      if (!/^[\da-fA-F]$/.test(digit)) this.fail('Invalid unicode escape', start);
      hex += digit;
    }
    return String.fromCodePoint(Number.parseInt(hex, 16));
  }

  private *number(): JsonRead<Value> {
    const start = this.position;
    if (this.text[this.position] === '-') {
      this.position++;
      yield* this.requireMore();
      if (!this.isDigit()) this.fail('Missing expected digit', this.position);
    }
    yield* this.integerPart();
    const hasFraction = yield* this.fractionPart();
    const hasExponent = yield* this.exponentPart();
    if (this.validatingStream) return;
    const literal = this.text.slice(start, this.position);
    if (!hasFraction && !hasExponent) {
      const value = BigInt(literal);
      if (value <= 9_223_372_036_854_775_807n && value >= -9_223_372_036_854_775_808n) return value;
    }
    return Number(literal);
  }

  private *integerPart(): JsonRead<void> {
    if (this.text[this.position] === '0') {
      this.position++;
      if ((yield* this.hasInput()) && this.isDigit()) this.fail('Unexpected character', this.position);
      return;
    }
    yield* this.skipDigits();
  }

  private *fractionPart(): JsonRead<boolean> {
    if (this.text[this.position] !== '.') return false;
    this.position++;
    yield* this.requireMore();
    if (!this.isDigit()) this.fail('Unexpected character', this.position);
    yield* this.skipDigits();
    return true;
  }

  private *exponentPart(): JsonRead<boolean> {
    const char = this.text[this.position];
    if (char !== 'e' && char !== 'E') return false;
    this.position++;
    yield* this.requireMore();
    if (this.text[this.position] === '+' || this.text[this.position] === '-') {
      this.position++;
      yield* this.requireMore();
    }
    if (!this.isDigit()) this.fail('Missing expected digit', this.position);
    yield* this.skipDigits();
    return true;
  }

  private *requireMore(): JsonRead<void> {
    if (!(yield* this.hasInput())) this.fail('Unterminated number literal', this.text.length);
  }

  private isDigit(): boolean {
    const char = this.text[this.position];
    return this.position < this.text.length && char >= '0' && char <= '9';
  }

  private *skipDigits(): JsonRead<void> {
    do {
      while (this.isDigit()) this.position++;
    } while (this.position >= this.text.length && (yield* this.hasInput()));
  }
}

define('_jsonDecode', (runtime, _receiver, [source, reviver]) =>
  new JsonParser(runtime, stringArg(runtime, source, 'source'), reviver).parse()
);

interface JsonStreamState extends NativeState {
  validator: JsonParser;
}

define('_JsonStringDecoderSink._checkChunk', (runtime, receiver, [chunk]) => {
  const sink = receiver as DartObject;
  const state = (sink.native as JsonStreamState | undefined) ?? {
    validator: new JsonParser(runtime, '', undefined, true),
    values: () => [],
  };
  sink.native = state;
  state.validator.checkChunk(stringArg(runtime, chunk, 'chunk'));
  return;
});

// UTF-8 and Base64

registerPackedList('_Uint8List');
defineConstructor('_Uint8List.new', (runtime, _instance, args) => {
  const size = intArg(runtime, args.positional[0], 'length');
  if (size < 0n) runtime.throwError('RangeError', 'range', [size, 0n, undefined, 'length']);
  runtime.allocate(Number(size) + 1);
  return new DartPackedList(runtime.links.classNamed('_Uint8List'), new Uint8Array(Number(size)));
});
define('_Uint8List.[]=', (runtime, receiver, [position, value]) => {
  const list = receiver as DartPackedList;
  const at = intArg(runtime, position, 'index');
  if (at < 0n || at >= BigInt(list.length)) {
    runtime.throwError('IndexError', '', [at, list, 'index', undefined, BigInt(list.length)]);
  }
  (list.contents as Uint8Array)[index(at)] = Number(BigInt.asUintN(8, intArg(runtime, value, 'value')));
  return;
});

define('_Uint8List.sublist', (runtime, receiver, [start, end]) => {
  const list = receiver as DartPackedList;
  const [from, to] = conversionRange(runtime, BigInt(list.length), start, end);
  runtime.allocate(to - from + 1);
  const view = (list.contents as Uint8Array).subarray(from, to);
  return new DartPackedList(list.cls, Uint8Array.from(view));
});

define('_tryDecodeUnicodeSubset', (runtime, _receiver, [list, start, end, mask, onInvalid]) =>
  decodeUnicodeSubset(runtime, [list, start, end, mask], { onInvalid })
);

define(
  '_tryDecodeUnicodeSubsetChunks',
  (runtime, _receiver, [list, start, end, mask, emit]) =>
    decodeUnicodeSubset(runtime, [list, start, end, mask], { emit }) !== undefined
);

function decodeUnicodeSubset(
  runtime: Runtime,
  [list, start, end, mask]: Value[],
  { onInvalid, emit }: { onInvalid?: Value; emit?: Value }
): string | undefined {
  // Custom lists keep the SDK loops and their observable length, indexing, and iterator calls.
  if (!(list instanceof DartList || list instanceof DartPackedList)) return;
  const from = Number(start);
  const length = (end === undefined ? list.length : Number(end)) - from;
  const read =
    list instanceof DartList
      ? (at: number) => intArg(runtime, list.elements[at], 'value')
      : (at: number) => list.at(at);
  chargeCodecString(runtime, length);
  runtime.spend(Math.ceil(length / 64));
  const output = new CodeUnitParts(length);
  for (let at = from; at < from + length; at++) {
    const value = read(at);
    if (value >= 0n && value <= (mask as bigint)) output.append(Number(value));
    else if (onInvalid !== undefined) callFunction(runtime, onInvalid, value, BigInt(at));
    else if (emit === undefined) output.append(0xff_fd);
    else {
      emitText(output.finish());
      emitText('\uFFFD');
    }
  }
  const decoded = output.finish();
  if (emit === undefined) return decoded;
  emitText(decoded);
  return '';

  function emitText(chunk: string): void {
    if (chunk.length > 0) callFunction(runtime, emit, chunk);
  }
}

class CodeUnitParts {
  private parts = new StringParts();
  private readonly codes: Uint16Array;
  private length = 0;

  constructor(maximum: number) {
    this.codes = new Uint16Array(Math.min(0x20_00, maximum));
  }

  append(code: number): void {
    this.codes[this.length++] = code;
    if (this.length === this.codes.length) this.flush();
  }

  finish(): string {
    this.flush();
    const text = this.parts.text();
    this.parts = new StringParts();
    return text;
  }

  private flush(): void {
    if (this.length === 0) return;
    this.parts.append(String.fromCodePoint(...this.codes.subarray(0, this.length)));
    this.length = 0;
  }
}

define('_encodeUnicodeSubset', (runtime, _receiver, [source, start, end, mask, stream]) => {
  const text = stringArg(runtime, source, 'source');
  const from = Number(start);
  const length = Number(end) - from;
  const maximum = Number(mask);
  runtime.spend(Math.ceil(length / 64));
  const bytes = new Uint8Array(length);
  for (let offset = 0; offset < length; offset++) {
    // oxlint-disable-next-line unicorn/prefer-code-point -- Errors name the first UTF-16 code unit outside the subset.
    const code = text.charCodeAt(from + offset);
    if (code > maximum) {
      if (stream === true)
        runtime.throwError('ArgumentError', '', [`Source contains invalid character with code point: ${code}.`]);
      runtime.throwError('ArgumentError', 'value', [text, 'string', 'Contains invalid characters.']);
    }
    bytes[offset] = code;
  }
  if (stream === true) return newList(runtime, interfaceType(coreTypes.int), Array.from(bytes, BigInt));
  runtime.allocate(length + 1);
  return new DartPackedList(runtime.links.classNamed('_Uint8List'), bytes);
});

define('_utf8Encode', (runtime, _receiver, [input, start = 0n, end]) => {
  const source = stringArg(runtime, input, 'input');
  const [from, to] = conversionRange(runtime, BigInt(source.length), start, end);
  const text = source.slice(from, to);
  runtime.spend(Math.ceil(text.length / 64));
  let size = 0;
  for (const char of text) {
    const code = char.codePointAt(0) as number;
    size += code < 0x80 ? 1 : code < 0x8_00 ? 2 : code < 0x1_00_00 ? 3 : 4;
  }
  runtime.allocate(size + 1);
  return new DartPackedList(runtime.links.classNamed('_Uint8List'), new TextEncoder().encode(text));
});
/* oxlint-disable unicorn/prefer-code-point -- The SDK's encoder reads UTF-16 code units. */
const isLeadSurrogate = (unit: number): boolean => (unit & 0xfc_00) === 0xd8_00;
const isTailSurrogate = (unit: number): boolean => (unit & 0xfc_00) === 0xdc_00;

/** The SDK's _Utf8Encoder buffer of a stream's chunk, filled as _fillBuffer fills it. */
class Utf8ChunkBuffer {
  bytes: number[] = [];

  constructor(private readonly size: number) {}

  /** _writeSurrogate: a pair writes its four bytes; a lead alone writes U+FFFD. */
  surrogate(lead: number, next: number): boolean {
    if (!isTailSurrogate(next)) {
      this.bytes.push(0xef, 0xbf, 0xbd);
      return false;
    }
    const rune = 0x1_00_00 + ((lead & 0x3_ff) << 10) + (next & 0x3_ff);
    this.bytes.push(
      0xf0 | (rune >> 18),
      0x80 | ((rune >> 12) & 0x3f),
      0x80 | ((rune >> 6) & 0x3f),
      0x80 | (rune & 0x3f)
    );
    return true;
  }

  /** _fillBuffer: writes characters while the buffer has room for each, giving where it stopped. */
  fill(text: string, start: number, stringEnd: number): number {
    const end = start !== stringEnd && isLeadSurrogate(text.charCodeAt(stringEnd - 1)) ? stringEnd - 1 : stringEnd;
    let index = start;
    while (index < end) {
      const next = this.write(text, index);
      if (next === undefined) break;
      index = next;
    }
    return index;
  }

  /**
   * Writes the character at `index` when it fits, as the SDK checks each kind's room (a lead surrogate needs four
   * bytes whether or not a pair follows), giving the next index.
   */
  private write(text: string, index: number): number | undefined {
    const unit = text.charCodeAt(index);
    const need = unit <= 0x7f ? 1 : isLeadSurrogate(unit) ? 4 : isTailSurrogate(unit) || unit > 0x7_ff ? 3 : 2;
    if (this.bytes.length + need > this.size) return undefined;
    if (need === 4) return this.surrogate(unit, text.charCodeAt(index + 1)) ? index + 2 : index + 1;
    if (isTailSurrogate(unit)) this.bytes.push(0xef, 0xbf, 0xbd);
    else if (need === 1) this.bytes.push(unit);
    else if (need === 2) this.bytes.push(0xc0 | (unit >> 6), 0x80 | (unit & 0x3f));
    else this.bytes.push(0xe0 | (unit >> 12), 0x80 | ((unit >> 6) & 0x3f), 0x80 | (unit & 0x3f));
    return index + 1;
  }
}

/**
 * A stream chunk's UTF-8 bytes as the SDK's _Utf8EncoderSink.addSlice gives them: in buffers of 1024 bytes, each
 * filled as _Utf8Encoder._fillBuffer fills it (a character that does not fit the rest of a buffer starts the next),
 * with a lead surrogate a chunk ends in carried to the next chunk. Returns the new carry followed by the chunks.
 */
define('_Utf8EncoderSink._utf8EncodeChunks', (runtime, _receiver, [input, carryValue]) => {
  const text = stringArg(runtime, input, 'input');
  runtime.spend(Math.ceil(text.length / 64));
  const chunks: Value[] = [];
  let carry = Number(carryValue as bigint);
  let start = 0;
  if (text.length === 0) return newList(runtime, DYNAMIC, [BigInt(carry)]);
  let buffer = new Utf8ChunkBuffer(1024);
  if (carry !== 0 && buffer.surrogate(carry, text.charCodeAt(0))) start++;
  carry = 0;
  do {
    start = buffer.fill(text, start, text.length);
    if (start === text.length - 1 && isLeadSurrogate(text.charCodeAt(start))) {
      carry = text.charCodeAt(start);
      start++;
    }
    runtime.allocate(buffer.bytes.length + 1);
    chunks.push(new DartPackedList(runtime.links.classNamed('_Uint8List'), Uint8Array.from(buffer.bytes)));
    buffer = new Utf8ChunkBuffer(1024);
  } while (start < text.length);
  return newList(runtime, DYNAMIC, [BigInt(carry), ...chunks]);
});
/* oxlint-enable unicorn/prefer-code-point */

/* oxlint-disable unicorn/prefer-code-point -- The SDK's tables are strings of byte-sized code units. */
const UTF8_TYPES =
  'AAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAA'.repeat(4) +
  'FFFFFFFFFFFFFFFFGGGGGGGGGGGGGGGG' +
  'HHHHHHHHHHHHHHHHHHHHHHHHHHHIHHHJ' +
  'EEBBBBBBBBBBBBBBBBBBBBBBBBBBBBBB' +
  'KCCCCCCCCCCCCDCLONNNMEEEEEEEEEEE';
const [IA, X1, X2, X3, TO, TS, QO, QR, B1, B2, E1, E2, E3, E4, E5, E6, E7] = [
  0x00, 0x30, 0x3a, 0x44, 0x4e, 0x58, 0x62, 0x6c, 0x76, 0x80, 0x41, 0x43, 0x45, 0x47, 0x49, 0x4b, 0x4d,
];
const AB = 0x20;
const UTF8_TRANSITIONS: number[] = [
  0x20,
  // IA, BB, AB: the states before and between characters.
  IA,
  X1,
  X2,
  TS,
  E3,
  E2,
  E2,
  E2,
  E2,
  E2,
  TO,
  X2,
  QR,
  X3,
  QO,
  0x20,
  IA,
  X1,
  X2,
  TS,
  E3,
  E2,
  E2,
  E2,
  E2,
  E2,
  TO,
  B1,
  QR,
  X3,
  QO,
  0x20,
  IA,
  X1,
  X2,
  TS,
  E3,
  E2,
  E2,
  E2,
  E2,
  E2,
  TO,
  X2,
  QR,
  X3,
  QO,
  0x20,
  // X1, X2, X3, TO, TS, QO, QR, B1, B2: inside a character, each overlapping the next by five E1s.
  E1,
  E1,
  E1,
  E1,
  E1,
  IA,
  IA,
  IA,
  IA,
  IA,
  E1,
  E1,
  E1,
  E1,
  E1,
  X1,
  X1,
  X1,
  X1,
  X1,
  E1,
  E1,
  E1,
  E1,
  E1,
  X2,
  X2,
  X2,
  X2,
  X2,
  E1,
  E1,
  E1,
  E1,
  E1,
  E4,
  E4,
  X1,
  X1,
  X1,
  E1,
  E1,
  E1,
  E1,
  E1,
  X1,
  X1,
  E6,
  E6,
  E6,
  E1,
  E1,
  E1,
  E1,
  E1,
  E4,
  X2,
  X2,
  X2,
  X2,
  E1,
  E1,
  E1,
  E1,
  E1,
  X2,
  E5,
  E5,
  E5,
  E5,
  E1,
  E1,
  E1,
  E1,
  E1,
  X1,
  X1,
  X1,
  B2,
  X1,
  E1,
  E1,
  E1,
  E1,
  E1,
  IA,
  IA,
  IA,
  IA,
  AB,
  E1,
  E1,
  E1,
  E1,
  E1,
];
const UTF8_ERRORS: Record<number, string> = {
  [E1]: 'Missing extension byte',
  [E2]: 'Unexpected extension byte',
  [E3]: 'Invalid UTF-8 byte',
  [E4]: 'Overlong encoding',
  [E5]: 'Out of unicode range',
  [E6]: 'Encoded surrogate',
  [E7]: 'Unfinished UTF-8 octet sequence',
};

/** The state of a Dart `_Utf8Decoder`, kept in its fields, which `flush` and `expectsContinuation` read in Dart. */
interface DecoderState {
  allowMalformed: boolean;
  state: number;
  charOrIndex: number;
  bomIndex: number;
}

const DECODER_FIELDS = ['allowMalformed', '_state', '_charOrIndex', '_bomIndex'] as const;

function decoderSlots(decoder: DartObject): number[] {
  return DECODER_FIELDS.map((name) => {
    const field = decoder.cls.fields.find((member) => member.name === name);
    if (!field) throw new Error(`_Utf8Decoder has no field ${name}.`);
    return field.slot;
  });
}

function readDecoder(decoder: DartObject, slots: number[]): DecoderState {
  const [allowMalformed, state, charOrIndex, bomIndex] = slots.map((slot) => decoder.fields[slot]);
  return {
    allowMalformed: allowMalformed === true,
    state: Number(state),
    charOrIndex: Number(charOrIndex),
    bomIndex: Number(bomIndex),
  };
}

function writeDecoder(decoder: DartObject, slots: number[], { state, charOrIndex, bomIndex }: DecoderState): void {
  decoder.fields[slots[1] as number] = BigInt(state);
  decoder.fields[slots[2] as number] = BigInt(charOrIndex);
  decoder.fields[slots[3] as number] = BigInt(bomIndex);
}

const isErrorState = (state: number): boolean => (state & 1) !== 0;

/**
 * Decodes bytes from the decoder's state as the SDK's `_Utf8Decoder.decodeGeneral` does (utf.dart), leaving the
 * state after them, or the error state and the error's index when it does not allow malformed input.
 */
function decodeGeneral(decoder: DecoderState, bytes: Uint8Array, start: number, end: number, single: boolean): string {
  let { state, charOrIndex: char } = decoder;
  const units: number[] = [];
  for (let index = start; index < end;) {
    const byte = bytes[index++] as number;
    const type = UTF8_TYPES.charCodeAt(byte) & 0x1f;
    char = state <= AB ? byte & (0xf0_fe >> type) : (byte & 0x3f) | (char << 6);
    state = UTF8_TRANSITIONS[state + type] as number;
    if (state === IA) {
      units.push(char);
      continue;
    }
    if (!isErrorState(state)) continue;
    if (!decoder.allowMalformed) {
      Object.assign(decoder, { state, charOrIndex: index - 1 });
      return '';
    }
    index -= replaceMalformed(state, units);
    state = IA;
  }
  if (single && state > AB) {
    if (!decoder.allowMalformed) {
      Object.assign(decoder, { state: E7, charOrIndex: end });
      return '';
    }
    units.push(0xff_fd);
  }
  Object.assign(decoder, { state, charOrIndex: char });
  return fromCodePoints(units);
}

/** The text of code points, built a bounded number at a time, as a call takes only so many arguments. */
function fromCodePoints(units: readonly number[]): string {
  let text = '';
  for (let start = 0; start < units.length; start += 0x20_00) {
    text += String.fromCodePoint(...units.slice(start, start + 0x20_00));
  }
  return text;
}

/**
 * Writes the replacement of malformed input that ended in an error state, giving how many bytes to read again: a byte
 * that cannot start a sequence is replaced; an unfinished sequence before a byte that can start one is replaced and
 * that byte read again; one before a byte that cannot is replaced with the byte.
 */
function replaceMalformed(state: number, units: number[]): number {
  units.push(0xff_fd);
  if (state === E1) return 1;
  if (state !== E3 && state !== E2) units.push(0xff_fd);
  return 0;
}

/** The bytes the VM's decoder reads, a value that is not a byte being replaced with 0xFF, which is invalid. */
function decoderBytes(runtime: Runtime, codeUnits: Value, start: Value, end: Value): [Uint8Array, number] {
  const length = listLength(runtime, codeUnits);
  const to = end === undefined || end === null ? length : (end as bigint);
  if ((start as bigint) < 0n || (start as bigint) > length) {
    runtime.throwError('RangeError', 'range', [start, 0n, length, 'start']);
  }
  if (to < (start as bigint) || to > length) runtime.throwError('RangeError', 'range', [to, start, length, 'end']);
  const bytes = readByteList(
    runtime,
    codeUnits,
    'codeUnits',
    (value) => (value >= 0n && value <= 0xffn ? Number(value) : 0xff),
    [start, to]
  );
  return [bytes, Number(start)];
}

function failDecoding(runtime: Runtime, codeUnits: Value, state: DecoderState, errorOffset: number): never {
  return runtime.throwError('FormatException', '', [
    UTF8_ERRORS[state.state] as string,
    codeUnits,
    BigInt(errorOffset + state.charOrIndex),
  ]);
}

/**
 * The VM's patch of _Utf8Decoder (convert_patch.dart): a single conversion skips a BOM and fails an unfinished
 * sequence at the end; a chunked one skips a BOM split across chunks and keeps an unfinished sequence for the next.
 */
function convertUtf8(
  runtime: Runtime,
  receiver: Value,
  [codeUnits, start, maybeEnd]: Value[],
  single: boolean
): string {
  const decoder = receiver as DartObject;
  const slots = decoderSlots(decoder);
  const state = readDecoder(decoder, slots);
  const [bytes, errorOffset] = decoderBytes(runtime, codeUnits, start, maybeEnd);
  const from = single ? skipBomSingle(bytes) : skipBomChunked(state, bytes);
  if (from === bytes.length) {
    writeDecoder(decoder, slots, state);
    return '';
  }
  chargeCodecString(runtime, bytes.length);
  const fast = { ...state, allowMalformed: false };
  const result = decodeGeneral(fast, bytes, from, bytes.length, false);
  if (single ? fast.state === IA : !isErrorState(fast.state)) {
    writeDecoder(decoder, slots, fast);
    return result;
  }
  if (!state.allowMalformed) {
    if (single && !isErrorState(fast.state)) Object.assign(fast, { state: E7, charOrIndex: bytes.length });
    // A chunked decoder is ready for more input after an error.
    writeDecoder(decoder, slots, single ? fast : { ...fast, state: IA });
    return failDecoding(runtime, codeUnits, fast, errorOffset);
  }
  // Start over on the slow path, which replaces malformed input.
  const slow = single ? { ...state, state: IA } : { ...state };
  const replaced = decodeGeneral(slow, bytes, from, bytes.length, single);
  writeDecoder(decoder, slots, slow);
  return replaced;
}

define('_Utf8Decoder.convertSingle', (runtime, receiver, args) => convertUtf8(runtime, receiver, args, true));
define('_Utf8Decoder.convertChunked', (runtime, receiver, args) => convertUtf8(runtime, receiver, args, false));

function skipBomSingle(bytes: Uint8Array): number {
  return bytes.length >= 3 && bytes[0] === 0xef && bytes[1] === 0xbb && bytes[2] === 0xbf ? 3 : 0;
}

/** Skips a BOM that may be split across chunks, as the VM's `skipBomChunked` does, giving where decoding starts. */
function skipBomChunked(state: DecoderState, bytes: Uint8Array): number {
  if (state.bomIndex === -1) return 0;
  const bom = [0xef, 0xbb, 0xbf];
  let index = 0;
  while (state.bomIndex < 3) {
    if (index === bytes.length) return 0;
    if (bytes[index++] !== bom[state.bomIndex++]) {
      state.bomIndex = -1;
      return 0;
    }
  }
  state.bomIndex = -1;
  state.state = IA;
  return index;
}
/* oxlint-enable unicorn/prefer-code-point */

define('_base64Encode', (runtime, _receiver, [bytes, urlSafe]) => {
  if (runtime.getProperty(bytes, 'isEmpty', undefined) === true) return '';
  let hasInvalid = false;
  const data = readByteList(runtime, bytes, 'bytes', (value) => {
    if (value < 0n || value > 0xffn) hasInvalid = true;
    return Number(value & 0xffn);
  });
  if (hasInvalid) invalidBase64Byte(runtime, bytes, data.length);
  chargeCodecString(runtime, Math.ceil(data.length / 3) * 4);
  let binary = '';
  for (let start = 0; start < data.length; start += 0x20_00) {
    // oxlint-disable-next-line unicorn/prefer-code-point -- Each byte becomes one code unit for btoa.
    binary += String.fromCharCode(...data.subarray(start, start + 0x20_00));
  }
  const text = btoa(binary);
  return urlSafe === true ? text.replaceAll('+', '-').replaceAll('/', '_') : text;
});

export const STRICT_UTF8 = new TextDecoder('utf-8', { fatal: true, ignoreBOM: true });

export function textOfWrittenPart(runtime: Runtime, pending: number[], bytes: Value): string {
  const read = readWriteBuffer(runtime, bytes);
  let all = read;
  if (pending.length > 0) {
    all = new Uint8Array(pending.length + read.length);
    all.set(pending);
    all.set(read, pending.length);
  }
  const cut = all.length - unfinishedTail(all);
  pending.splice(0, pending.length, ...all.subarray(cut));
  return decodeWrittenBytes(runtime, all.subarray(0, cut));
}

/** The length of the character a UTF-8 lead byte begins; 0 for one no valid character begins with, as 0xFF. */
function leadLength(byte: number): number {
  if (byte >= 0xf5) return 0;
  if (byte >= 0xf0) return 4;
  if (byte >= 0xe0) return 3;
  return byte >= 0xc2 ? 2 : 1;
}

/** How many bytes at the end begin a character that needs more of them. */
function unfinishedTail(bytes: Uint8Array): number {
  for (let back = 1; back <= Math.min(3, bytes.length); back++) {
    const byte = bytes[bytes.length - back] as number;
    if ((byte & 0xc0) === 0x80) continue;
    const length = leadLength(byte);
    return length > back ? back : 0;
  }
  return 0;
}

/** A byte order mark is preserved because Dart file writes store the supplied bytes. */
export function textOfWrittenBytes(runtime: Runtime, bytes: Value): string {
  return decodeWrittenBytes(runtime, readWriteBuffer(runtime, bytes));
}

function readWriteBuffer(runtime: Runtime, bytes: Value): Uint8Array {
  return readByteList(runtime, bytes, 'buffer', (value) => Number(BigInt.asUintN(8, value)));
}

function decodeWrittenBytes(runtime: Runtime, bytes: Uint8Array): string {
  try {
    return STRICT_UTF8.decode(bytes);
  } catch {
    return throwUnavailable(runtime, 'UTF-8 でないバイト列の書き込み');
  }
}

function readByteList(
  runtime: Runtime,
  list: Value,
  parameter: string,
  convert: (value: bigint) => number,
  range?: readonly [Value, Value]
): Uint8Array {
  const length = listLength(runtime, list);
  if (length < 0n) runtime.throwError('RangeError', 'range', [length, 0n, undefined, 'length']);
  const [start, end] = range ? conversionRange(runtime, length, ...range) : [0, Number(length)];
  runtime.spend(1 + end - start);
  const bytes = new Uint8Array(end - start);
  for (let position = 0; position < bytes.length; position++) {
    bytes[position] = convert(intArg(runtime, listElement(runtime, list, BigInt(start + position)), parameter));
  }
  return bytes;
}

function invalidBase64Byte(runtime: Runtime, bytes: Value, length: number): never {
  let position = 0n;
  for (; position < BigInt(length); position++) {
    const value = intArg(runtime, listElement(runtime, bytes, position), 'bytes');
    runtime.spend();
    if (value < 0n || value > 0xffn) break;
  }
  const offending = intArg(runtime, listElement(runtime, bytes, position), 'bytes');
  runtime.throwError('ArgumentError', 'value', [
    bytes,
    `Not a byte value at index ${position}: 0x${offending.toString(16)}`,
  ]);
}
define('_base64Decode', (runtime, _receiver, [source, start, end]) => {
  const input = stringArg(runtime, source, 'source');
  const [from, to] = conversionRange(runtime, BigInt(input.length), start, end);
  const fail = (message: string, offset: number): never =>
    runtime.throwError('FormatException', '', [message, input, BigInt(from + offset)]);
  runtime.spend(1 + (to - from) / 64);
  const encodedLength = validatedBase64Length(input.slice(from, to), fail);
  runtime.allocate(Math.floor((encodedLength * 3) / 4) + 1);
  const binary = atob(
    input
      .slice(from, from + encodedLength)
      .replaceAll('-', '+')
      .replaceAll('_', '/')
  );
  // oxlint-disable-next-line unicorn/prefer-code-point -- atob returns each byte as one code unit.
  const bytes = Uint8Array.from(binary, (character) => character.charCodeAt(0));
  return new DartPackedList(runtime.links.classNamed('_Uint8List'), bytes);
});

define('_base64Normalize', (runtime, _receiver, [source, start, end]) => {
  const input = stringArg(runtime, source, 'source');
  const [from, to] = conversionRange(runtime, BigInt(input.length), start, end);
  return normalizeBase64(runtime, input, from, to);
});

function conversionRange(runtime: Runtime, length: bigint, start: Value, end: Value): [number, number] {
  const from = intArg(runtime, start, 'start');
  const to = end === undefined ? length : intArg(runtime, end, 'end');
  if (from < 0n || from > length) runtime.throwError('RangeError', 'range', [from, 0n, length, 'start']);
  if (to < from || to > length) runtime.throwError('RangeError', 'range', [to, from, length, 'end']);
  return [Number(from), Number(to)];
}

function chargeCodecString(runtime: Runtime, length: number): void {
  if (length > LIMITS.maxStringLength) runtime.throwError('OutOfMemoryError', '', []);
  runtime.spendString(length);
}

// code-gauge-allow functionCognitiveComplexity -- Preserve the SDK order of Base64 normalization and validation.
// code-gauge-allow functionNcss -- The selected range and original offsets belong to the same scan.
function normalizeBase64(runtime: Runtime, input: string, start: number, end: number): string {
  const fail = (message: string, offset: number): never =>
    runtime.throwError('FormatException', '', [message, input, BigInt(offset)]);
  runtime.spend(1 + (end - start) / 64);
  const normalized = new StringParts();
  let length = 0;
  let padOffset = end;
  let firstPad = -1;
  let padding = 0;
  for (let i = start; i < end; i++) {
    const offset = i;
    let char = input[i];
    if (char === '%') {
      const hex = input.slice(i + 1, Math.min(i + 3, end));
      if (!/^[\da-f]{2}$/i.test(hex)) fail('Invalid base64 data', offset);
      char = String.fromCodePoint(Number.parseInt(hex, 16));
      i += 2;
    }
    if (char === '=') {
      if (firstPad < 0) {
        padOffset = offset;
        firstPad = length;
      }
      padding++;
      normalized.append(char);
    } else {
      const value = BASE64_VALUES[char.codePointAt(0) ?? 128] ?? -2;
      if (value < 0) fail('Invalid base64 data', offset);
      normalized.append(BASE64_ALPHABET[value]);
    }
    length++;
  }
  if (firstPad >= 0) {
    if (length % 4 !== 0) fail(`Invalid base64 padding, padded length must be multiple of four, is ${length}`, end);
    if (firstPad + padding !== length) fail("Invalid base64 padding, '=' not at the end", padOffset);
    if (padding > 2) fail("Invalid base64 padding, more than two '=' characters", padOffset);
  } else {
    if (length % 4 === 1) fail('Invalid base64 encoding length ', end);
  }
  const addedPadding = firstPad < 0 ? (4 - (length % 4)) % 4 : 0;
  chargeCodecString(runtime, input.length - (end - start) + length + addedPadding);
  return input.slice(0, start) + normalized.text() + '='.repeat(addedPadding) + input.slice(end);
}

/** The inverse of the Base64 alphabets, both the standard and the URL-safe one: -1 for padding, -2 for others. */
const BASE64_ALPHABET = 'ABCDEFGHIJKLMNOPQRSTUVWXYZabcdefghijklmnopqrstuvwxyz0123456789+/';
const BASE64_VALUES: readonly number[] = Array.from({ length: 128 }, (_, code) => {
  const char = String.fromCodePoint(code);
  if (char === '=' || char === '%') return -1;
  if (char === '-' || char === '+') return 62;
  if (char === '_' || char === '/') return 63;
  const index = BASE64_ALPHABET.indexOf(char);
  return index === -1 ? -2 : index;
});

/** The complete valid data before padding, validating even the discarded bits in the last sextet. */
// code-gauge-allow functionCognitiveComplexity -- Validate the final quantum and source-aware padding in one scan.
function validatedBase64Length(input: string, fail: (message: string, offset: number) => never): number {
  let last = 0;
  let count = 0;
  // As the SDK's decodeChunk, a code unit is looked up by its low seven bits, and one beyond ASCII is reported
  // only when no character before the end, or before padding, is invalid by that lookup.
  let firstNonAscii = -1;
  for (let position = 0; position < input.length; position++) {
    // oxlint-disable-next-line unicorn/prefer-code-point -- Base64 reads UTF-16 code units.
    const code = input.charCodeAt(position);
    if (code > 127 && firstNonAscii < 0) firstNonAscii = position;
    const value = BASE64_VALUES[code & 0x7f] as number;
    if (value >= 0) {
      last = value;
      count = (count + 1) & 3;
      continue;
    }
    if (value !== -1 || count <= 1) fail('Invalid character', position);
    if (firstNonAscii >= 0) break;
    if ((last & (count === 3 ? 0x03 : 0x0f)) !== 0) fail('Invalid encoding before padding', position);
    const expected = (3 - count) * 3 + (input[position] === '%' ? 2 : 0);
    const remaining = checkBase64Padding(input, position + 1, expected, fail);
    if (remaining > 0) fail('Missing padding character', input.length);
    return position;
  }
  if (firstNonAscii >= 0) fail('Invalid character', firstNonAscii);
  if (count > 0) fail('Invalid length, must be multiple of four', input.length);
  return input.length;
}

/** Checks the padding after the first `=` or `%3D`, returning how many padding characters are still missing. */
// code-gauge-allow functionNcss -- A transcription of the SDK's _Base64Decoder._checkPadding, case by case.
// code-gauge-allow functionCognitiveComplexity -- A transcription of the SDK's _Base64Decoder._checkPadding, case by case.
function checkBase64Padding(
  input: string,
  start: number,
  expectedPadding: number,
  fail: (message: string, offset: number) => never
): number {
  let position = start;
  let expected = expectedPadding;
  const end = input.length;
  if (position === end) return expected;
  while (expected > 0) {
    let char = input[position];
    if (expected === 3) {
      if (char === '=') {
        expected -= 3;
        position++;
        break;
      }
      if (char !== '%') break;
      expected--;
      position++;
      if (position === end) break;
      char = input[position];
    }
    const partial = expected > 3 ? expected - 3 : expected;
    if (partial === 2) {
      if (char !== '3') break;
      position++;
      expected--;
      if (position === end) break;
      char = input[position];
    }
    if (char.toLowerCase() !== 'd') break;
    position++;
    expected--;
    if (position === end) break;
  }
  if (position !== end) fail('Invalid padding character', position);
  return expected;
}
