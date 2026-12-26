import type { Entity, VarEntity } from '../entities';
import { newError } from '../errorValues';
import { Printer } from '../fmt';
import {
  addMethod,
  definePackage,
  fn,
  libraryCell,
  namedType,
  nativeFunc,
  nativeFunction,
  opaqueType,
  typeEntity,
} from '../native';
import { quote } from '../quote';
import { GoPanic, ProgramExit } from '../runtime';
import { nilPointerPanic } from '../runtimeErrors';
import { BASIC, ERROR_TYPE, type NamedType, pointerTo, sliceOf, type Type, typeString, underlying } from '../types';
import { Cell, GoStruct, Iface, Pointer, Slice, type Value } from '../values';
import { writeTo } from './fmt';
import * as goTime from './goTime';
import { parseDuration } from './goTimeFormat';
import { implementsInterface, IO_WRITER, libraryVariable, sameError } from './io';
import { currentArgs, currentStderr } from './os';
import { newVariable } from './reflection';
import { parseFloat, parseInt, parseUint } from './strconv';
import {
  BOOL,
  callFunction,
  callMethod,
  errorText,
  goString,
  INT,
  receiverStruct,
  sliceOfValues,
  sliceValues,
  spendFor,
  STRING,
  stringPanic,
} from './support';
import { DURATION } from './time';

const FLOAT64 = BASIC.float64;
const NO_ARGS = fn([], []);
const SET = fn([STRING], [ERROR_TYPE]);
const VALUE_METHODS = [
  { name: 'Set', type: SET },
  { name: 'String', type: fn([], [STRING]) },
];
const VALUE = namedType('flag', 'Value', { kind: 'interface', methods: VALUE_METHODS });
const GETTER = namedType('flag', 'Getter', {
  kind: 'interface',
  methods: [{ name: 'Get', type: fn([], [{ kind: 'interface', methods: [] }]) }, ...VALUE_METHODS],
});
const BOOL_FLAG = { kind: 'interface' as const, methods: [{ name: 'IsBoolFlag', type: fn([], [BOOL]) }] };

const ERR_HELP = newError('flag: help requested');
const ERR_PARSE = newError('parse error');
const ERR_RANGE = newError('value out of range');

// Values of flags -------------------------------------------------------------------------------------------------------

/** The kinds of flags the package defines: the variable's type, the name in usage texts, and the flag's text form. */
interface FlagKind {
  name: string;
  type: Type;
  usage: string;
  parse: (text: string) => [Value, Value];
  format: (value: Value) => string;
}

const numberResult = ([value, error]: [Value, Value]): [Value, Value] => {
  if (error === undefined) return [value, undefined];
  return [value, errorText(error).endsWith('value out of range') ? ERR_RANGE : ERR_PARSE];
};

const TRUE_TEXTS = new Set(['1', 't', 'T', 'true', 'TRUE', 'True']);
const FALSE_TEXTS = new Set(['0', 'f', 'F', 'false', 'FALSE', 'False']);

const KINDS: FlagKind[] = [
  {
    name: 'Bool',
    type: BOOL,
    usage: '',
    parse: (text) => [TRUE_TEXTS.has(text), TRUE_TEXTS.has(text) || FALSE_TEXTS.has(text) ? undefined : ERR_PARSE],
    format: String,
  },
  {
    name: 'Int',
    type: INT,
    usage: 'int',
    parse: (text) => numberResult(parseInt(text, 0, 64, 'ParseInt')),
    format: String,
  },
  {
    name: 'Int64',
    type: BASIC.int64,
    usage: 'int',
    parse: (text) => numberResult(parseInt(text, 0, 64, 'ParseInt')),
    format: String,
  },
  {
    name: 'Uint',
    type: BASIC.uint,
    usage: 'uint',
    parse: (text) => numberResult(parseUint(text, 0, 64, 'ParseUint')),
    format: String,
  },
  {
    name: 'Uint64',
    type: BASIC.uint64,
    usage: 'uint',
    parse: (text) => numberResult(parseUint(text, 0, 64, 'ParseUint')),
    format: String,
  },
  {
    name: 'String',
    type: STRING,
    usage: 'string',
    parse: (text) => [text, undefined],
    format: (value) => value as string,
  },
  {
    name: 'Float64',
    type: FLOAT64,
    usage: 'float',
    parse: (text) => numberResult(parseFloat(text, 64)),
    format: (value) => new Printer().printf('%g', [new Iface(FLOAT64, value)]),
  },
  {
    name: 'Duration',
    type: DURATION,
    usage: 'duration',
    parse: (text) => {
      const result = parseDuration(text);
      return 'duration' in result ? [result.duration, undefined] : [0n, ERR_PARSE];
    },
    format: (value) => goTime.durationString(value as bigint),
  },
];

/** `*stringValue` and the like, which are the flag's variable under a type with the methods of a flag's value. */
const kindTypes = new Map<FlagKind, NamedType>();
for (const kind of KINDS) {
  const type = namedType(
    'flag',
    `${kind.name.charAt(0).toLowerCase()}${kind.name.slice(1)}Value`,
    underlying(kind.type)
  );
  addMethod(
    type,
    'Set',
    SET,
    (receiver, [text]) => {
      const [value, error] = kind.parse(text as string);
      (receiver as Pointer).store(value);
      return error;
    },
    true
  );
  addMethod(type, 'String', fn([], [STRING]), (receiver) => kind.format((receiver as Pointer).load()), true);
  addMethod(
    type,
    'Get',
    fn([], [{ kind: 'interface', methods: [] }]),
    (receiver) => new Iface(kind.type, (receiver as Pointer).load()),
    true
  );
  if (kind.name === 'Bool') addMethod(type, 'IsBoolFlag', fn([], [BOOL]), () => true, true);
  kindTypes.set(kind, type);
}

const FUNC_VALUE = namedType('flag', 'funcValue', SET);
const BOOL_FUNC_VALUE = namedType('flag', 'boolFuncValue', SET);
for (const type of [FUNC_VALUE, BOOL_FUNC_VALUE]) {
  addMethod(type, 'Set', SET, (receiver, args) => callFunction(receiver, args));
  addMethod(type, 'String', fn([], [STRING]), () => '');
}
addMethod(BOOL_FUNC_VALUE, 'IsBoolFlag', fn([], [BOOL]), () => true);

// Flag sets -------------------------------------------------------------------------------------------------------------

const FLAG = namedType('flag', 'Flag', {
  kind: 'struct',
  fields: [
    { name: 'Name', type: STRING, embedded: false },
    { name: 'Usage', type: STRING, embedded: false },
    { name: 'Value', type: VALUE, embedded: false },
    { name: 'DefValue', type: STRING, embedded: false },
  ],
});
const FLAG_POINTER = pointerTo(FLAG);
const VISITOR = fn([FLAG_POINTER], []);
const ERROR_HANDLING = namedType('flag', 'ErrorHandling', INT);
const HANDLING = { ContinueOnError: 0n, ExitOnError: 1n, PanicOnError: 2n };

const FLAG_SET = opaqueType(
  namedType('flag', 'FlagSet', { kind: 'struct', fields: [{ name: 'Usage', type: NO_ARGS, embedded: false }] })
);

const flagFields = (flag: Value): [name: string, usage: string, value: Iface | undefined, defValue: string] =>
  receiverStruct(flag).fields as [string, string, Iface | undefined, string];

class FlagSetState {
  name = '';
  handling: bigint = HANDLING.ContinueOnError;
  output: Value;
  parsed = false;
  args: Slice | undefined;
  readonly formal = new Map<string, Pointer>();
  readonly actual = new Map<string, Pointer>();

  constructor(private readonly struct: GoStruct) {}

  roots(): unknown[] {
    // The flags stay one nested root, since the collector takes the listed roots as the arguments of one call.
    return [this.output, this.args, [...this.formal.values()]];
  }

  writer(): Value {
    return this.output ?? currentStderr();
  }

  define(value: Value, name: string, usage: string): undefined {
    if (name.startsWith('-')) stringPanic(this.report(`flag ${quote(name)} begins with -`));
    if (name.includes('=')) stringPanic(this.report(`flag ${quote(name)} contains =`));
    const flag = new GoStruct([name, usage, value, callMethod(value, 'String') as string]);
    if (this.formal.has(name)) {
      stringPanic(this.report(`${this.name === '' ? '' : `${this.name} `}flag redefined: ${name}`));
    }
    this.formal.set(name, new Pointer(new Cell(flag), 'v'));
    return;
  }

  set(name: string, value: string): Value {
    const flag = this.formal.get(name);
    if (!flag) return newError(`no such flag -${name}`);
    const error = callMethod(flagFields(flag)[2], 'Set', [value]) as Value;
    if (error === undefined) this.actual.set(name, flag);
    return error;
  }

  visit(flags: Map<string, Pointer>, visitor: Value): undefined {
    for (const flag of sorted(flags)) callFunction(visitor, [flag]);
    return;
  }

  printDefaults(): undefined {
    const errors: string[] = [];
    for (const flag of sorted(this.formal)) {
      const [name, , value, defValue] = flagFields(flag);
      const [valueName, usage] = unquoteUsage(flag);
      let text = `  -${name}${valueName === '' ? '' : ` ${valueName}`}`;
      text += text.length <= 4 ? '\t' : '\n    \t';
      text += usage.replaceAll('\n', '\n    \t');
      if (!value) nilPointerPanic();
      const zero = zeroText(value, name);
      if ('error' in zero) errors.push(zero.error);
      else if (zero.text !== defValue) {
        const isString = isOfKind(value, kindNamed('String'));
        text += ` (default ${isString ? quote(defValue) : defValue})`;
      }
      writeTo(this.writer(), `${text}\n`);
    }
    if (errors.length > 0) writeTo(this.writer(), `\n${errors.map((error) => `${error}\n`).join('')}`);
    return;
  }

  defaultUsage(): undefined {
    writeTo(this.writer(), this.name === '' ? 'Usage:\n' : `Usage of ${this.name}:\n`);
    return this.printDefaults();
  }

  parse(args: Slice | undefined): Value {
    this.parsed = true;
    this.args = args;
    for (;;) {
      const result = this.parseOne();
      if (result === true) continue;
      if (result === undefined || this.handling === HANDLING.ContinueOnError) return result;
      if (this.handling === HANDLING.ExitOnError) throw new ProgramExit(sameError(result, ERR_HELP) ? 0 : 2);
      throw new GoPanic(result);
    }
  }

  /** Reads one flag from the arguments: true, an error, or undefined when no flag remains. */
  private parseOne(): true | Iface | undefined {
    spendFor(1);
    const text = argumentAt(this.args, 0);
    if (text === undefined || text.length < 2 || !text.startsWith('-')) return undefined;
    if (text === '--') {
      this.takeArgument();
      return undefined;
    }
    let name = text.slice(text.startsWith('--') ? 2 : 1);
    if (/^[-=]/.test(name)) return this.fail(`bad flag syntax: ${text}`);
    this.takeArgument();
    let value: string | undefined;
    const equals = name.indexOf('=');
    if (equals !== -1) {
      value = name.slice(equals + 1);
      name = name.slice(0, equals);
    }
    const flag = this.formal.get(name);
    if (!flag) {
      if (name !== 'help' && name !== 'h') return this.fail(`flag provided but not defined: -${name}`);
      this.usage();
      return ERR_HELP as Iface;
    }
    const failure = this.assign(name, flagFields(flag)[2], value);
    if (failure !== undefined) return this.fail(failure);
    this.actual.set(name, flag);
    return true;
  }

  /** Sets a flag to the text after its `=` or to the next argument, and returns what went wrong. */
  private assign(name: string, target: Iface | undefined, inline: string | undefined): string | undefined {
    const isBool = isBoolFlag(target);
    const value = inline ?? (isBool ? 'true' : this.takeArgument());
    if (value === undefined) return `flag needs an argument: -${name}`;
    const error = callMethod(target, 'Set', [value]) as Value;
    if (error === undefined) return undefined;
    const reason = errorText(error);
    if (!isBool) return `invalid value ${quote(value)} for flag -${name}: ${reason}`;
    if (inline === undefined) return `invalid boolean flag ${name}: ${reason}`;
    return `invalid boolean value ${quote(value)} for -${name}: ${reason}`;
  }

  private takeArgument(): string | undefined {
    const { args } = this;
    if (!args || args.length === 0) return undefined;
    this.args = new Slice(args.array, args.offset + 1, args.length - 1, args.capacity - 1);
    return args.get(0) as string;
  }

  private fail(message: string): Iface {
    this.report(message);
    this.usage();
    return newError(message) as Iface;
  }

  private report(message: string): string {
    writeTo(this.writer(), `${message}\n`);
    return message;
  }

  private usage(): void {
    const [usage] = this.struct.fields;
    if (usage === undefined) this.defaultUsage();
    else callFunction(usage, []);
  }
}

function argumentAt(args: Slice | undefined, index: number): string | undefined {
  return args && index >= 0 && index < args.length ? (args.get(index) as string) : undefined;
}

function sorted(flags: Map<string, Pointer>): Pointer[] {
  return [...flags].toSorted(([a], [b]) => (a < b ? -1 : 1)).map(([, flag]) => flag);
}

function kindNamed(name: string): FlagKind {
  return KINDS.find((kind) => kind.name === name) as FlagKind;
}

function isOfKind(value: Iface | undefined, kind: FlagKind): boolean {
  return value?.type.kind === 'pointer' && value.type.element === kindTypes.get(kind);
}

function isBoolFlag(value: Iface | undefined): boolean {
  return implementsInterface(value, BOOL_FLAG) && callMethod(value, 'IsBoolFlag') === true;
}

/** The name of a flag's value and the usage text, where a back-quoted word of the text is the name. */
function unquoteUsage(flag: Value): [string, string] {
  const [, usage, value] = flagFields(flag);
  const quoted = /`([^`]*)`/.exec(usage);
  if (quoted) return [quoted[1], usage.replace(quoted[0], () => quoted[1])];
  if (isBoolFlag(value)) return ['', usage];
  const kind = KINDS.find((candidate) => isOfKind(value, candidate));
  return [kind?.usage ?? 'value', usage];
}

/** What the zero value of a flag's type prints, which a usage text does not show as the default. */
function zeroText(value: Iface, name: string): { text: string } | { error: string } {
  const type = value.type.kind === 'pointer' ? value.type.element : value.type;
  const variable = newVariable(type);
  try {
    const zero = new Iface(value.type, value.type.kind === 'pointer' ? variable : variable.load());
    return { text: callMethod(zero, 'String') as string };
  } catch (error) {
    if (!(error instanceof GoPanic)) throw error;
    const reason = new Printer().print([error.value]);
    return { error: `panic calling String method on zero ${goString(typeString(type))} for flag ${name}: ${reason}` };
  }
}

function stateOf(receiver: Value): FlagSetState {
  const struct = receiverStruct(receiver);
  if (!struct.native) {
    const state = new FlagSetState(struct);
    struct.native = { flags: state, roots: () => state.roots() };
  }
  return struct.native.flags as FlagSetState;
}

function newFlagSet(name: string, handling: bigint, usage: (state: FlagSetState) => void): Pointer {
  const pointer = new Pointer(new Cell(new GoStruct([undefined])), 'v');
  const state = stateOf(pointer);
  state.name = name;
  state.handling = handling;
  (pointer.load() as GoStruct).fields[0] = nativeFunc(() => {
    usage(state);
    return [];
  }, [pointer]);
  return pointer;
}

const programName = (): string => (sliceValues(currentArgs())[0] as string | undefined) ?? '';

const USAGE = libraryVariable('Usage', NO_ARGS, () =>
  nativeFunc(() => {
    const state = commandLine();
    writeTo(state.writer(), `Usage of ${programName()}:\n`);
    state.printDefaults();
    return [];
  })
) as VarEntity;
const COMMAND_LINE = libraryVariable('CommandLine', pointerTo(FLAG_SET), () =>
  newFlagSet(programName(), HANDLING.ExitOnError, () => callFunction(libraryCell(USAGE).v, []))
) as VarEntity;

function commandLine(): FlagSetState {
  return stateOf(libraryCell(COMMAND_LINE).v);
}

/** The operations that are both methods of a flag set and functions on the command line's. */
type Operation = [params: Type[], results: Type[], impl: (state: FlagSetState, args: Value[]) => Value | Value[]];

const OPERATIONS: Record<string, Operation> = {
  Arg: [[INT], [STRING], (state, [index]) => argumentAt(state.args, Number(index as bigint)) ?? ''],
  Args: [[], [sliceOf(STRING)], (state) => state.args],
  BoolFunc: [
    [STRING, STRING, SET],
    [],
    (state, [name, usage, set]) => state.define(new Iface(BOOL_FUNC_VALUE, set), name as string, usage as string),
  ],
  Func: [
    [STRING, STRING, SET],
    [],
    (state, [name, usage, set]) => state.define(new Iface(FUNC_VALUE, set), name as string, usage as string),
  ],
  Lookup: [[STRING], [FLAG_POINTER], (state, [name]) => state.formal.get(name as string)],
  NArg: [[], [INT], (state) => BigInt(state.args?.length ?? 0)],
  NFlag: [[], [INT], (state) => BigInt(state.actual.size)],
  Parsed: [[], [BOOL], (state) => state.parsed],
  PrintDefaults: [[], [], (state) => state.printDefaults()],
  Set: [[STRING, STRING], [ERROR_TYPE], (state, [name, value]) => state.set(name as string, value as string)],
  Var: [
    [VALUE, STRING, STRING],
    [],
    (state, [value, name, usage]) => state.define(value, name as string, usage as string),
  ],
  Visit: [[VISITOR], [], (state, [visitor]) => state.visit(state.actual, visitor)],
  VisitAll: [[VISITOR], [], (state, [visitor]) => state.visit(state.formal, visitor)],
};
for (const kind of KINDS) {
  const valueType = pointerTo(kindTypes.get(kind) as NamedType);
  const define = (state: FlagSetState, variable: Value, [name, value, usage]: Value[]): undefined => {
    if (!(variable instanceof Pointer)) nilPointerPanic();
    variable.store(value);
    return state.define(new Iface(valueType, variable), name as string, usage as string);
  };
  OPERATIONS[kind.name] = [
    [STRING, kind.type, STRING],
    [pointerTo(kind.type)],
    (state, args) => {
      const variable = newVariable(kind.type);
      define(state, variable, args);
      return variable;
    },
  ];
  OPERATIONS[`${kind.name}Var`] = [
    [pointerTo(kind.type), STRING, kind.type, STRING],
    [],
    (state, [variable, ...args]) => define(state, variable, args),
  ];
}

const members: Record<string, Entity> = {
  CommandLine: COMMAND_LINE,
  Usage: USAGE,
  ErrHelp: libraryVariable('ErrHelp', ERROR_TYPE, ERR_HELP),
  ErrorHandling: typeEntity(ERROR_HANDLING),
  Flag: typeEntity(FLAG),
  FlagSet: typeEntity(FLAG_SET),
  Getter: typeEntity(GETTER),
  Value: typeEntity(VALUE),
  NewFlagSet: nativeFunction('NewFlagSet', fn([STRING, ERROR_HANDLING], [pointerTo(FLAG_SET)]), ([name, handling]) =>
    newFlagSet(name as string, handling as bigint, (state) => state.defaultUsage())
  ),
  Parse: nativeFunction('Parse', NO_ARGS, () => {
    commandLine().parse(sliceOfValues(sliceValues(currentArgs()).slice(1)));
    return [];
  }),
  UnquoteUsage: nativeFunction('UnquoteUsage', fn([FLAG_POINTER], [STRING, STRING]), ([flag]) => unquoteUsage(flag)),
};
for (const [name, value] of Object.entries(HANDLING)) {
  members[name] = {
    kind: 'const',
    name,
    type: ERROR_HANDLING,
    value: { kind: 'int', value },
    span: { row: 0, column: 0 },
    used: true,
  };
}
for (const [name, [params, results, impl]] of Object.entries(OPERATIONS)) {
  addMethod(FLAG_SET, name, fn(params, results), (receiver, args) => impl(stateOf(receiver), args), true);
  members[name] = nativeFunction(name, fn(params, results), (args) => impl(commandLine(), args));
}

const FLAG_SET_METHODS: Record<string, Operation> = {
  ErrorHandling: [[], [ERROR_HANDLING], (state) => state.handling],
  Init: [
    [STRING, ERROR_HANDLING],
    [],
    (state, [name, handling]) => {
      state.name = name as string;
      state.handling = handling as bigint;
      return;
    },
  ],
  Name: [[], [STRING], (state) => state.name],
  Output: [[], [IO_WRITER], (state) => state.writer()],
  Parse: [[sliceOf(STRING)], [ERROR_TYPE], (state, [args]) => state.parse(args as Slice | undefined)],
  SetOutput: [
    [IO_WRITER],
    [],
    (state, [output]) => {
      state.output = output;
      return;
    },
  ],
};
for (const [name, [params, results, impl]] of Object.entries(FLAG_SET_METHODS)) {
  addMethod(FLAG_SET, name, fn(params, results), (receiver, args) => impl(stateOf(receiver), args), true);
}
FLAG_SET.unsupported = new Set(['TextVar']);

export const FLAG_PACKAGE = definePackage('flag', members, ['TextVar']);
