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

interface DiagnosticsSettings {
  indentLevel: number;
  indentSize: number;
  autoFlush: boolean;
}

/** The getters and setters of the settings that Debug or Trace keeps, which change nothing that a program shows. */
function settingNatives(
  type: string,
  settingsOf: (call: NativeCall) => DiagnosticsSettings
): Record<string, NativeMethod> {
  const natives: Record<string, NativeMethod> = {};
  for (const [name, key] of [
    ['IndentLevel', 'indentLevel'],
    ['IndentSize', 'indentSize'],
    ['AutoFlush', 'autoFlush'],
  ] as const) {
    natives[`${type}.get_${name}`] = (call) => settingsOf(call)[key];
    natives[`${type}.set_${name}`] = (call, _receiver, [value]) => {
      const settings = settingsOf(call);
      if (key === 'autoFlush') settings.autoFlush = value as boolean;
      else settings[key] = Math.max(0, value as number);
      return;
    };
  }
  natives[`${type}.Indent`] = (call) => {
    settingsOf(call).indentLevel++;
    return;
  };
  natives[`${type}.Unindent`] = (call) => {
    const settings = settingsOf(call);
    settings.indentLevel = Math.max(0, settings.indentLevel - 1);
    return;
  };
  return natives;
}

/** The indentation and flushing settings of a run, which Debug and Trace share as .NET's do. */
const sharedSettings = new WeakMap<Runtime, DiagnosticsSettings>();

/** The natives of Debug or Trace: writes that show nowhere, the indentation settings they keep, and assertions. */
function diagnosticsNatives(type: string, marksTrace: boolean): Record<string, NativeMethod> {
  const settings = sharedSettings;
  const symbol = marksTrace ? 'TRACE' : 'DEBUG';
  const settingsOf = (call: NativeCall): DiagnosticsSettings => {
    const runtime = call.frame.runtime;
    // .NET removes the calls, arguments and all, of these `[Conditional]` methods where the symbol is undefined.
    if (!runtime.evaluator.program.definedSymbols.has(symbol))
      unsupportedCall(
        call,
        `${symbol} を定義していないプログラムからの ${type.slice(type.lastIndexOf('.') + 1)} の呼び出し`
      );
    if (marksTrace) usesTrace.add(runtime);
    let state = settings.get(runtime);
    if (!state) {
      state = { indentLevel: 0, indentSize: 4, autoFlush: false };
      settings.set(runtime, state);
    }
    return state;
  };
  const marked =
    (native: NativeMethod): NativeMethod =>
    (call, receiver, args) => {
      settingsOf(call);
      return native(call, receiver, args);
    };
  const natives: Record<string, NativeMethod> = {
    [`${type}.Assert`]: marked(assertNative),
    [`${type}.Fail`]: marked(failNative),
    ...settingNatives(type, settingsOf),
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
