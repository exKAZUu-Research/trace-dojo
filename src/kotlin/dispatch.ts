import { convertRepr, type Core, type Eval, type Repr, reprOf } from './compilerBase';
import { erasedArgumentType, jvmParameterDescriptor, overriddenMembers } from './jvmSignatures';
import { type Frame, MISSING, type Suspension } from './runtime';
import type { ClassSymbol, FunctionSymbol, ParameterSymbol, PropertySymbol } from './symbols';
import { convertErasedResult, hasJvmFunctionArity, instanceTest, throwCastFailure } from './typeChecks';
import { classType, isNullable, type KType } from './types';
import { Boxed, KObject, NULL, UNIT, type Value } from './values';

let core: Core | undefined;

export function setDispatchCore(classes: Core): void {
  core = classes;
}

function coreClasses(): Core {
  if (!core) throw new Error('The core classes are not loaded');
  return core;
}

/** The class of a value at run time, which virtual calls dispatch on. */
export function runtimeClassOf(value: Value): ClassSymbol {
  const classes = coreClasses();
  if (value instanceof KObject) return value.cls;
  if (value instanceof Boxed) return classes.primitiveClasses[value.kind];
  if (typeof value === 'string') return classes.string;
  if (typeof value === 'boolean') return classes.boolean;
  if (value === UNIT) return classes.unit;
  return classes.any;
}

function isFunctionInterface(cls: ClassSymbol | undefined): boolean {
  return cls !== undefined && coreClasses().functionInterfaces.includes(cls);
}

/** Whether calls of a member must look up the implementation in the receiver's class. */
export function isVirtual(member: FunctionSymbol | PropertySymbol): boolean {
  const { owner } = member;
  if (!owner) return false;
  // A final class's members have no overrides, and calling them directly works for an unboxed `Double` receiver,
  // whose class a raw number does not tell.
  if (!owner.isInheritable && owner.kind !== 'enum') return false;
  return member.isAbstract || member.isOpen || (member.isOverride && owner.isInheritable) || owner.isInterface;
}

/** The instance a member of a class runs on: the receiver, or for a member extension, the value its call passes. */
export function instanceOf(symbol: FunctionSymbol, receiver: Value, args: Value[]): Value {
  return symbol.dispatchReceiverIndex === undefined ? receiver : args[symbol.dispatchReceiverIndex];
}

/** How the arguments of a function are held, which a call converts them to. */
export function parameterReprs(symbol: FunctionSymbol): Repr[] {
  const classes = coreClasses();
  return symbol.params.map((param) => (param.isVararg ? 'ref' : reprOf(classes, param.type)));
}

export function receiverRepr(symbol: FunctionSymbol | PropertySymbol): Repr {
  const classes = coreClasses();
  if (symbol.extensionReceiver) return reprOf(classes, symbol.extensionReceiver);
  if (symbol.owner && classes.primitives.has(symbol.owner)) return reprOf(classes, symbol.owner.type);
  return 'ref';
}

export function returnRepr(symbol: FunctionSymbol): Repr {
  return reprOf(coreClasses(), symbol.returnType ?? coreClasses().unit.type);
}

export function propertyRepr(symbol: PropertySymbol): Repr {
  return reprOf(coreClasses(), symbol.type ?? coreClasses().any.type);
}

/** Converts one value between representations, outside a compiled expression. */
function convertValue(frame: Frame, value: Value, fromRepr: Repr, toRepr: Repr): Value {
  return fromRepr === toRepr ? value : convertRepr(() => value, fromRepr, toRepr)(frame);
}

interface InvocationBridge {
  collectionBarrier: { accepts: (value: Value) => boolean; fallback: Value } | undefined;
  receiver: (frame: Frame, value: Value) => Value;
  args: (frame: Frame, values: Value[]) => Value[];
  result: (frame: Frame, value: Value) => Value;
}

/**
 * The bridges by the overriding function, which belongs to one run, and then by the overridden one. Keyed the other
 * way, a library function such as `Any.toString` would keep every run's overrides alive for the life of the process.
 */
const bridges = new WeakMap<FunctionSymbol, Map<FunctionSymbol, InvocationBridge | undefined>>();

/**
 * Adapts the receiver, arguments, and result where the two declarations use different representations, as JVM bridge
 * methods do.
 */
function bridge(symbol: FunctionSymbol, target: FunctionSymbol): InvocationBridge | undefined {
  let bySymbol = bridges.get(target);
  if (!bySymbol) {
    bySymbol = new Map();
    bridges.set(target, bySymbol);
  }
  if (bySymbol.has(symbol)) return bySymbol.get(symbol);
  const from = parameterReprs(symbol);
  const to = parameterReprs(target);
  const fromReceiver = receiverRepr(symbol);
  const toReceiver = receiverRepr(target);
  const fromResult = returnRepr(target);
  const toResult = returnRepr(symbol);
  const checks = target.params.map((param, index) =>
    bridgeArgumentCheck(symbol.params[index], param, from[index], to[index])
  );
  const receiverCheck =
    symbol.extensionReceiver &&
    target.extensionReceiver &&
    bridgeArgumentCheck(
      { type: symbol.extensionReceiver, isVararg: false },
      { type: target.extensionReceiver, isVararg: false },
      fromReceiver,
      toReceiver
    );
  const same =
    !receiverCheck &&
    !checks.some(Boolean) &&
    fromReceiver === toReceiver &&
    fromResult === toResult &&
    from.every((repr, index) => repr === to[index]);
  const created: InvocationBridge | undefined = same
    ? undefined
    : {
        collectionBarrier: collectionBarrier(symbol, target),
        receiver: receiverCheck ?? ((frame, value) => convertValue(frame, value, fromReceiver, toReceiver)),
        args: (frame, values) =>
          values.map((value, index) => {
            const check = checks[index];
            return check ? check(frame, value) : convertValue(frame, value, from[index] ?? 'ref', to[index] ?? 'ref');
          }),
        result: (frame, value) => convertValue(frame, value, fromResult, toResult),
      };
  bySymbol.set(symbol, created);
  return created;
}

const collectionMissValues = new Map<string, Value>([
  ['kotlin.collections.Collection.contains', false],
  ['kotlin.collections.MutableCollection.remove', false],
  ['kotlin.collections.List.indexOf', -1],
  ['kotlin.collections.List.lastIndexOf', -1],
  ['kotlin.collections.Map.containsKey', false],
  ['kotlin.collections.Map.containsValue', false],
  ['kotlin.collections.Map.get', undefined],
  ['kotlin.collections.MutableMap.remove', undefined],
]);

function collectionBarrier(symbol: FunctionSymbol, target: FunctionSymbol): InvocationBridge['collectionBarrier'] {
  const param = target.params[0];
  if (!param || target.params.length !== 1) return undefined;
  for (const base of [symbol, ...overriddenMembers(symbol)]) {
    if (!base.owner?.isLibrary) continue;
    const key = `${base.owner.kotlinName}.${base.name}`;
    if (!collectionMissValues.has(key)) continue;
    const type = erasedArgumentType(param.type);
    return {
      accepts: (value) => (value === undefined ? isNullable(param.type) : acceptsJvmArgument(value, type)),
      fallback: collectionMissValues.get(key),
    };
  }
  return undefined;
}

function bridgeArgumentCheck(
  base: Pick<ParameterSymbol, 'type' | 'isVararg'> | undefined,
  param: Pick<ParameterSymbol, 'type' | 'isVararg'>,
  from: Repr,
  to: Repr
): InvocationBridge['receiver'] | undefined {
  const classes = coreClasses();
  if (!base || from !== 'ref') return;
  if (jvmParameterDescriptor(classes, base) === jvmParameterDescriptor(classes, param)) return;
  const target = param.isVararg ? classType(classes.array, [param.type]) : param.type;
  return erasedArgumentAdapter(target, to, isNullable(param.type));
}

export function erasedArgumentAdapter(type: KType, to: Repr, acceptsNull: boolean): InvocationBridge['receiver'] {
  const classes = coreClasses();
  if (to !== 'ref') return (frame, value) => convertErasedResult(classes, () => value, type)(frame);
  const target = erasedArgumentType(type);
  return (frame: Frame, value: Value) => {
    if (value === undefined ? !acceptsNull : !acceptsJvmArgument(value, target)) throwCastFailure(frame, value, target);
    return value;
  };
}

export function acceptsJvmArgument(value: Value, target: KType): boolean {
  if (target.kind === 'class') {
    if (target.cls === coreClasses().array) return instanceTest(coreClasses(), target)(value);
    return runtimeClassOf(value).isSubclassOf(target.cls);
  }
  if (target.kind === 'function') return hasJvmFunctionArity(value, target);
  return target.kind !== 'nothing';
}

function invokeFunction(
  symbol: FunctionSymbol,
  frame: Frame,
  receiver: Value,
  args: Value[],
  callRow: number | undefined
): Value {
  const { invoke } = symbol;
  if (!invoke) throw new Error(`The function ${symbol.owner?.name ?? ''}.${symbol.name} has no implementation`);
  return invoke(frame, receiver, args, callRow);
}

/** Calls a function, dispatching a virtual member on the receiver's class. */
export function callFunction(
  symbol: FunctionSymbol,
  frame: Frame,
  receiver: Value,
  args: Value[],
  callRow: number | undefined
): Value {
  const target = dispatchTarget(symbol, frame, receiver, args, true);
  // A lambda is an instance of every function interface of its arity, whose `invoke` calls the lambda.
  if (receiver instanceof KObject && receiver.function && symbol.name === 'invoke' && isFunctionInterface(symbol.owner))
    return receiver.function.call(frame, args);
  if (!needsDefaults(symbol, target, args)) return invokeTarget(symbol, target, frame, receiver, args, callRow);
  const { temporaries } = frame;
  const mark = temporaries.length;
  try {
    return invokeTarget(symbol, target, frame, receiver, withDefaults(symbol, frame, receiver, args), callRow);
  } finally {
    temporaries.length = mark;
  }
}

export function callSuspendFunction(
  symbol: FunctionSymbol,
  caller: Frame,
  receiver: Value,
  args: Value[],
  callRow: number | undefined,
  virtual = true
): Suspension {
  const target = dispatchTarget(symbol, caller, receiver, args, virtual);
  if (!needsDefaults(symbol, target, args)) return invokeSuspendTarget(symbol, target, caller, receiver, args, callRow);
  const mark = caller.temporaries.length;
  try {
    return invokeSuspendTarget(symbol, target, caller, receiver, withDefaults(symbol, caller, receiver, args), callRow);
  } finally {
    caller.temporaries.length = mark;
  }
}

function dispatchTarget(
  symbol: FunctionSymbol,
  frame: Frame,
  receiver: Value,
  args: Value[],
  virtual: boolean
): FunctionSymbol {
  const instance = instanceOf(symbol, receiver, args);
  if (!symbol.extensionReceiver || symbol.dispatchReceiverIndex !== undefined)
    requireMemberReceiver(symbol, frame, instance);
  return virtual && isVirtual(symbol) ? runtimeClassOf(instance).dispatch(symbol) : symbol;
}

function invokeSuspendTarget(
  symbol: FunctionSymbol,
  target: FunctionSymbol,
  frame: Frame,
  receiver: Value,
  args: Value[],
  callRow: number | undefined
): Suspension {
  const invoke = target.invokeSuspend;
  if (!invoke) throw new Error(`The suspend function ${symbol.name} has no implementation`);
  const adapt = target === symbol ? undefined : bridge(symbol, target);
  if (!adapt) return invoke(frame, receiver, args, callRow);
  const prepared = adapt.args(frame, args);
  const pending = invoke(frame, adapt.receiver(frame, receiver), prepared, callRow);
  return (function* () {
    return adapt.result(frame, yield* pending);
  })();
}

/**
 * Whether a call's omitted arguments need the defaults the resolved function declares, which an override that the call
 * dispatches to, or a function inheriting its defaults, does not fill itself.
 */
export function needsDefaults(symbol: FunctionSymbol, target: FunctionSymbol, args: Value[]): boolean {
  return (target !== symbol || symbol.params.some((parameter) => parameter.defaultOwner)) && args.includes(MISSING);
}

/** A call's arguments with each omitted one filled from the default the resolved function declares or inherits. */
export function withDefaults(symbol: FunctionSymbol, frame: Frame, receiver: Value, args: Value[]): Value[] {
  const filled = [...args];
  for (const [index, value] of args.entries()) {
    if (value !== MISSING) continue;
    const resolved = evaluateDefault(symbol, frame, receiver, filled, index);
    frame.temporaries.push(resolved);
    filled[index] = resolved;
  }
  return filled;
}

function invokeTarget(
  symbol: FunctionSymbol,
  target: FunctionSymbol,
  frame: Frame,
  receiver: Value,
  args: Value[],
  callRow: number | undefined
): Value {
  const adapt = target === symbol ? undefined : bridge(symbol, target);
  if (!adapt) return invokeFunction(target, frame, receiver, args, callRow);
  const barrier = adapt.collectionBarrier;
  if (barrier && !barrier.accepts(args[0])) return barrier.fallback;
  const prepared = adapt.args(frame, args);
  return adapt.result(frame, invokeFunction(target, frame, adapt.receiver(frame, receiver), prepared, callRow));
}

function evaluateDefault(symbol: FunctionSymbol, frame: Frame, receiver: Value, args: Value[], index: number): Value {
  const owner = symbol.params[index].defaultOwner ?? symbol;
  const evaluate = owner.params[index].defaultValue;
  const info = owner.defaultsInfo;
  if (!evaluate || !info) throw new Error(`Default value is unavailable for ${owner.name}`);
  const from = parameterReprs(symbol);
  const to = parameterReprs(owner);
  const prior = args.slice(0, index).map((value, position) => convertValue(frame, value, from[position], to[position]));
  for (let hidden = symbol.params.length; hidden < args.length; hidden++) {
    prior[owner.params.length + hidden - symbol.params.length] = args[hidden];
  }
  const target = convertValue(frame, receiver, receiverRepr(symbol), receiverRepr(owner));
  const resolved = frame.runtime.call(
    { ...info, isLibrary: true, isAtomic: false },
    frame,
    [],
    target,
    prior,
    undefined,
    evaluate
  );
  return convertValue(frame, resolved, to[index], from[index]);
}

export function getPropertyValue(
  symbol: PropertySymbol,
  frame: Frame,
  receiver: Value,
  virtual = true,
  callRow?: number
): Value {
  if (!symbol.extensionReceiver) requireMemberReceiver(symbol, frame, receiver);
  const target = virtual && isVirtual(symbol) ? runtimeClassOf(receiver).dispatch(symbol) : symbol;
  const { get } = target;
  if (!get && !virtual) return frame.runtime.throwError(frame, 'java.lang.AbstractMethodError', symbol.name);
  if (!get) throw new Error(`The property ${symbol.name} has no getter`);
  const value = get(frame, receiver, callRow);
  if (target === symbol) return value;
  return convertRepr(() => value, propertyRepr(target), propertyRepr(symbol))(frame);
}

export function setPropertyValue(
  symbol: PropertySymbol,
  frame: Frame,
  receiver: Value,
  value: Value,
  virtual = true,
  callRow?: number
): void {
  if (!symbol.extensionReceiver) requireMemberReceiver(symbol, frame, receiver);
  const target = virtual && isVirtual(symbol) ? runtimeClassOf(receiver).dispatch(symbol) : symbol;
  const { set } = target;
  if (!set) throw new Error(`The property ${symbol.name} has no setter`);
  set(
    frame,
    receiver,
    target === symbol ? value : convertRepr(() => value, propertyRepr(symbol), propertyRepr(target))(frame),
    callRow
  );
}

export type { Eval };

/**
 * A receiver of a non-null type is null only when a superclass's initializer reads a property that the subclass has yet
 * to initialize, where the JVM throws a NullPointerException.
 */
function requireMemberReceiver(symbol: FunctionSymbol | PropertySymbol, frame: Frame, receiver: Value): void {
  const isStatic = symbol.kind === 'function' && symbol.isConstructor;
  if (receiver === NULL && symbol.owner && !isStatic && !symbol.owner.isObject) {
    frame.runtime.throwError(frame, 'java.lang.NullPointerException');
  }
}
