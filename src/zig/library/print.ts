import type { Expression, Span } from '../ast';
import { enumLookup } from '../enumLookup';
import {
  checkFormat,
  FormatError,
  type FormatTemplate,
  type Options,
  parseFormat,
  parseFormatTemplate,
  printValue,
  type Segment,
  type Specifier,
  type TypeInfo,
} from '../fmt';
import { type Frame, withHeldValues } from '../runtime';
import { copyForFrame, known, runtime, type SemaApi, staticResultOf, type TExpr } from '../semaBase';
import {
  arrayOf,
  CONST_U8_SLICE,
  errorSetOf,
  errorUnionOf,
  optionalOf,
  pointerTo,
  type StructField,
  type Type,
  typeName,
  U8,
  U64,
  USIZE,
  VOID,
} from '../types';
import {
  compileTimeReadable,
  ErrorValue,
  isUndefinedMemory,
  NULL,
  Pointer,
  Slice,
  Some,
  storageLocation,
  type Value,
  type ZStruct,
} from '../values';
import {
  bufferedBytes,
  bufferingWriter,
  WRITER,
  WriterFormatOutput,
  writerPointer,
  type WriterState,
  WriterWriteError,
  writeTo,
} from './writer';

export interface PreparedPrint {
  args: ZStruct;
  type: Type;
  write: (destination?: WriterState) => number[];
}

export interface CompiledPrint {
  (frame: Frame, destination?: WriterState): number[];
  prepare: (frame: Frame) => PreparedPrint;
  formatLength: number;
  argumentEffects?: TExpr['eval'];
}

const templates = new WeakMap<SemaApi, WeakMap<object, Map<string, FormatTemplate>>>();

// code-gauge-allow functionCognitiveComplexity -- Checks the complete format against its argument types.
// code-gauge-allow functionNcss -- Keeps format checking and the resulting formatter together.
export function compilePrint(
  sema: SemaApi,
  formatArg: Expression,
  argsArg: Expression,
  span: Span,
  comptimeArgs = false
): CompiledPrint | TExpr {
  const formatBytes = compileFormatBytes(sema, formatArg, comptimeArgs);
  if (!(formatBytes instanceof Slice)) return formatBytes;
  const args = comptimeArgs ? sema.compileNativeComptimeArgument(argsArg) : sema.compile(argsArg);
  if (args.type.kind === 'noreturn') return args;
  const deferred = comptimeArgs && !sema.runsAtCompileTime(argsArg);
  const fact = deferred ? staticResultOf(args) : undefined;
  if (deferred && !fact) sema.error(argsArg, '書式の引数は、コンパイルのときに決まっていなければなりません。');
  const type = args.type;
  if (type.kind !== 'struct') {
    return sema.error(argsArg, `書式の引数は .{ ... } で渡してください（${typeName(type)} 型です）。`);
  }
  const fields = sema.structFields(type, argsArg);
  const names = fields.map((field) => field.name);
  let segments: Segment[];
  let template: FormatTemplate;
  try {
    template = templateOf(sema, formatBytes, formatArg);
    segments = parseFormat(template, names, (cost) => sema.spendCompilation(cost));
  } catch (error) {
    if (error instanceof FormatError) return sema.error(span, `書式の文字列に誤りがあります: ${error.message}`);
    throw error;
  }
  const info = { ...typeInfo(sema, span), runtime: !comptimeArgs && !sema.runsAtCompileTime(span) };
  const formatMethods = new Map<number, FormatMethod>();
  for (const segment of segments) {
    if (segment.kind !== 'placeholder') continue;
    try {
      if (segment.spec === 'f') formatMethods.set(segment.arg, formatMethod(sema, fields[segment.arg].type, span));
      else checkFormat(segment.spec, fields[segment.arg].type, info);
      checkKnownArguments(sema, segment, fields, span);
    } catch (error) {
      if (error instanceof FormatError) return sema.error(span, `書式に誤りがあります: ${error.message}`);
      throw error;
    }
  }
  const evaluate = fact ? () => fact.value : args.eval;
  const prepare = (frame: Frame): PreparedPrint => {
    const args = copyForFrame(frame, evaluate(frame), type) as ZStruct;
    return {
      args,
      type,
      write: (suppliedDestination) => {
        const destination = suppliedDestination ?? bufferingWriter();
        return withHeldValues(
          frame,
          [args],
          () => {
            appendSegments(frame, destination, segments, fields, args, info, (arg, value) =>
              (formatMethods.get(arg) as FormatMethod)(frame, value, destination)
            );
            return suppliedDestination ? [] : bufferedBytes(frame, destination);
          },
          [type]
        );
      },
    };
  };
  return Object.assign((frame: Frame, destination?: WriterState) => prepare(frame).write(destination), {
    prepare,
    formatLength: template.length,
    argumentEffects: fact && !args.known ? args.eval : undefined,
  });
}

function compileFormatBytes(sema: SemaApi, span: Expression, comptimeArgs: boolean): Slice | TExpr {
  const compiled = sema.comptimeValue(() => sema.compileValueOperand(span, CONST_U8_SLICE), span);
  if (compiled.type.kind === 'noreturn') return compiled;
  if (!comptimeArgs) sema.refuseComptimeVarReference(compiled, span);
  if (!compiled.known)
    sema.error(
      span,
      '書式の文字列は、コンパイルのときに決まっていなければなりません（文字列のリテラルを書いてください）。'
    );
  const bytes = compiled.value as Slice;
  if (bytes.undefinedHeader || (bytes.lengthValue !== 0n && isUndefinedMemory(bytes)))
    sema.error(span, 'undefined の書式の文字列は参照できません。');
  return bytes;
}

function templateOf(sema: SemaApi, value: Slice, span: Span): FormatTemplate {
  const parse = (): FormatTemplate => {
    sema.reserveStorage(arrayOf(value.lengthValue, U8), span);
    const spend = (cost?: number): void => sema.spendCompilation(cost);
    return parseFormatTemplate(value.readBytes(spend), spend);
  };
  if (!compileTimeReadable(value)) return sema.runComptimeFrame(span, parse);
  let storage = templates.get(sema);
  if (!storage) {
    storage = new WeakMap();
    templates.set(sema, storage);
  }
  const location = storageLocation(value.target.slots, value.start);
  let views = storage.get(location.storage);
  if (!views) {
    views = new Map();
    storage.set(location.storage, views);
  }
  const key = `${location.index}:${value.lengthValue}`;
  let template = views.get(key);
  if (!template) {
    template = parse();
    views.set(key, template);
  }
  return template;
}

export function printInto(frame: Frame, destination: WriterState, print: CompiledPrint): Value {
  try {
    print(frame, destination);
    return undefined;
  } catch (error) {
    if (error instanceof WriterWriteError) return error.value;
    throw error;
  }
}

type FormatMethod = (frame: Frame, value: Value, destination: WriterState) => void;

function checkKnownArguments(
  sema: SemaApi,
  segment: Extract<Segment, { kind: 'placeholder' }>,
  fields: readonly StructField[],
  span: Span
): void {
  for (const option of [segment.width, segment.precision]) {
    if (option.kind !== 'arg') continue;
    checkFieldCoercion(sema, fields[option.index], optionalOf(USIZE), span);
  }
  if (segment.spec === 'B' || segment.spec === 'Bi') checkFieldCoercion(sema, fields[segment.arg], U64, span, true);
  const value = fields[segment.arg].comptimeValue?.value;
  const limit = segment.spec === 'c' ? 0xffn : segment.spec === 'u' ? 0x1f_ff_ffn : undefined;
  if (limit !== undefined && typeof value === 'bigint' && (value < 0n || value > limit)) {
    throw new FormatError(`type '${segment.spec === 'c' ? 'u8' : 'u21'}' cannot represent integer value '${value}'`);
  }
}

function checkFieldCoercion(sema: SemaApi, field: StructField, target: Type, span: Span, parameter = false): void {
  const source =
    field.comptimeValue && (!parameter || field.type.kind === 'comptime_int')
      ? known(field.type, field.comptimeValue.value, span)
      : runtime(field.type, () => {}, span);
  sema.coerce(source, target, span);
}

function formatOption(specifier: Specifier, readArgument: (index: number) => Value): bigint | undefined {
  if (specifier.kind === 'none') return undefined;
  if (specifier.kind === 'number') return specifier.value;
  const value = readArgument(specifier.index);
  return value === NULL ? undefined : ((value instanceof Some ? value.value : value) as bigint);
}

function formatMethod(sema: SemaApi, type: Type, span: Span): FormatMethod {
  const invalid = new FormatError(`invalid format string 'f' for type '${typeName(type)}'`);
  if (type.kind !== 'struct' && type.kind !== 'union' && type.kind !== 'enum') throw invalid;
  const decl = sema.findDecl(type, 'format');
  if (!decl || (decl.kind !== 'native' && !decl.syntax.isPub)) throw invalid;
  const fn = sema.functionOf(sema.resolveDecl(decl, span), span);
  const [selfType, writerType] = fn.params;
  if (
    fn.params.length !== 2 ||
    writerType !== pointerTo(WRITER, false) ||
    (selfType !== type && selfType !== pointerTo(type, true))
  ) {
    throw new FormatError(`format には (self: ${typeName(type)}, w: *std.Io.Writer) を受け取らせてください`);
  }
  sema.coerce(
    runtime(fn.returnType, () => {}, span),
    errorUnionOf(errorSetOf(['WriteFailed']), VOID),
    span
  );
  const byPointer = selfType.kind === 'pointer';
  return (frame, value, state) => {
    const writer = writerPointer(state);
    const result = fn.call(frame, [byPointer ? new Pointer({ slots: [value] }, 0) : value, writer]);
    if (result instanceof ErrorValue) throw new WriterWriteError(result);
  };
}

export function typeInfo(sema: SemaApi, span: Span): TypeInfo {
  return {
    structFields: (type) => sema.structFields(type, span),
    enumFields: (type) => enumLookup(sema.enumFields(type), () => sema.spendCompilation()).byValue,
    unionFields: (type) => sema.unionFields(type),
  };
}

// code-gauge-allow functionParameterCount -- The formatter shares one writer, its frame, and the parsed argument context.
function appendSegments(
  frame: Frame,
  destination: WriterState,
  segments: readonly Segment[],
  fields: readonly StructField[],
  args: ZStruct,
  info: TypeInfo,
  formatWithMethod: (arg: number, value: Value) => void
): void {
  const argValue = (index: number): Value =>
    fields[index].comptimeValue ? fields[index].comptimeValue.value : args.slots[index];
  for (const segment of segments) {
    if (segment.kind === 'literal') {
      writeFormatted(frame, destination, segment.bytes);
      continue;
    }
    const options: Options = {
      fill: segment.fill,
      alignment: segment.alignment,
      width: formatOption(segment.width, argValue),
      precision: formatOption(segment.precision, argValue),
    };
    if (segment.spec === 'f') {
      formatWithMethod(segment.arg, argValue(segment.arg));
    } else {
      const output = new WriterFormatOutput(frame, destination);
      printValue(output, segment.spec, options, argValue(segment.arg), fields[segment.arg].type as Type, info);
    }
  }
}

function writeFormatted(frame: Frame, destination: WriterState, bytes: readonly number[]): void {
  const result = writeTo(frame, destination, bytes);
  if (result instanceof ErrorValue) throw new WriterWriteError(result);
}
