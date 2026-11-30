import { defineNatives, type NativeCall, type NativeMethod } from '../natives';
import { ProgramExit, type Runtime } from '../runtime';
import { type Value } from '../values';
import { compositeFormat } from './nativesCore';
import { arrayValues, libraryType, unsupportedCall } from './support';

/**
 * Debug and Trace as `dotnet run` has them: the Debug configuration defines both, and their output goes to the trace
 * listeners, which a console program without a debugger shows nowhere. A failed assertion ends the process with its
 * message on standard error, without the stack trace that this grader never prints.
 */

/**
 * The runtimes whose program has used Trace, whose static constructor makes .NET report a failed assertion through the
 * trace listeners, with their own heading and layout, instead of through the debug provider.
 */
const usesTrace = new WeakSet<Runtime>();

/** The process's end on a failed assertion: the heading, then the message and the detail, as each provider writes them. */
function failAssertion(call: NativeCall, message: string | undefined, detail: string | undefined): never {
  const runtime = call.frame.runtime;
  const lines = usesTrace.has(runtime)
    ? ['Assertion Failed', message ?? '', detail ?? '']
    : ['Assertion failed.', ...[message, detail].filter((line) => line !== undefined && line !== '')];
  runtime.io.stderr.write(`Process terminated.\n${lines.join('\n')}\n`);
  // .NET ends the process with SIGABRT, whose exit code is 134.
  throw new ProgramExit(134);
}

/** The detail of `Assert(condition, message, format, args)`, formatted as `string.Format` formats its arguments. */
function formattedDetail(call: NativeCall, format: Value, args: Value): string {
  const object = libraryType(call, 'System.Object');
  return compositeFormat(
    call,
    format as string | undefined,
    arrayValues(args).map((value) => ({ value, type: object }))
  );
}

const nothing: NativeMethod = () => {};

const assertNative: NativeMethod = (call, _receiver, [condition, message, detail, args]) => {
  if (condition) return;
  const detailText =
    args === undefined ? (detail as string | undefined) : formattedDetail(call, detail as Value, args as Value);
  failAssertion(call, message as string | undefined, detailText);
};

const failNative: NativeMethod = (call, _receiver, [message, detail]) =>
  failAssertion(call, message as string | undefined, detail as string | undefined);

/** The natives of Debug or Trace: writes that show nowhere, the indentation settings they keep, and assertions. */
function diagnosticsNatives(type: string, marksTrace: boolean): Record<string, NativeMethod> {
  const settings = new WeakMap<Runtime, { indentLevel: number; indentSize: number; autoFlush: boolean }>();
  const settingsOf = (call: NativeCall): { indentLevel: number; indentSize: number; autoFlush: boolean } => {
    const runtime = call.frame.runtime;
    if (marksTrace) usesTrace.add(runtime);
    let state = settings.get(runtime);
    if (!state) {
      state = { indentLevel: 0, indentSize: 4, autoFlush: false };
      settings.set(runtime, state);
    }
    return state;
  };
  const symbol = marksTrace ? 'TRACE' : 'DEBUG';
  const marked =
    (native: NativeMethod): NativeMethod =>
    (call, receiver, args) => {
      // .NET removes the calls, arguments and all, of these `[Conditional]` methods where the symbol is undefined.
      if (!call.frame.runtime.evaluator.program.definedSymbols.has(symbol))
        unsupportedCall(
          call,
          `${symbol} を定義していないプログラムからの ${type.slice(type.lastIndexOf('.') + 1)} の呼び出し`
        );
      settingsOf(call);
      return native(call, receiver, args);
    };
  const natives: Record<string, NativeMethod> = {
    [`${type}.Assert`]: marked(assertNative),
    [`${type}.Fail`]: marked(failNative),
    [`${type}.get_IndentLevel`]: (call) => settingsOf(call).indentLevel,
    [`${type}.set_IndentLevel`]: (call, _receiver, [value]) => {
      settingsOf(call).indentLevel = Math.max(0, value as number);
      return;
    },
    [`${type}.get_IndentSize`]: (call) => settingsOf(call).indentSize,
    [`${type}.set_IndentSize`]: (call, _receiver, [value]) => {
      settingsOf(call).indentSize = Math.max(0, value as number);
      return;
    },
    [`${type}.get_AutoFlush`]: (call) => settingsOf(call).autoFlush,
    [`${type}.set_AutoFlush`]: (call, _receiver, [value]) => {
      settingsOf(call).autoFlush = value as boolean;
      return;
    },
    [`${type}.Indent`]: (call) => {
      settingsOf(call).indentLevel++;
      return;
    },
    [`${type}.Unindent`]: (call) => {
      const state = settingsOf(call);
      state.indentLevel = Math.max(0, state.indentLevel - 1);
      return;
    },
  };
  for (const name of ['Write', 'WriteLine', 'WriteIf', 'WriteLineIf', 'Print', 'Flush', 'Close', 'Refresh'])
    natives[`${type}.${name}`] = marked(nothing);
  for (const name of ['TraceInformation', 'TraceWarning', 'TraceError']) natives[`${type}.${name}`] = marked(nothing);
  return natives;
}

defineNatives({
  ...diagnosticsNatives('System.Diagnostics.Debug', false),
  ...diagnosticsNatives('System.Diagnostics.Trace', true),
});
