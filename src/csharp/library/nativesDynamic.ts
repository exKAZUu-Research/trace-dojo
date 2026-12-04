import { Reference } from '../evaluatorBase';
import { defineNatives, type NativeCall, type NativeMethod } from '../natives';
import { environmentOf } from '../objects';
import { displayType, type MethodSymbol, type Type } from '../types';
import { CsDelegate, CsObject, type Value, type VariableReference } from '../values';
import { newList } from './nativesCollections';
import { typeObjectOf } from './nativesCore';
import { evaluatorOf, fail, libraryType, refOf, stateOf } from './support';

const DYNAMIC_OBJECT = 'System.Dynamic.DynamicObject';
const RUNTIME_BINDER_EXCEPTION = 'Microsoft.CSharp.RuntimeBinder.RuntimeBinderException';

// ---- DynamicObject ----

/** Throws the runtime binder's error for a member that an object neither has nor binds itself. */
function failMissingMember(call: NativeCall, receiver: Value, name: string): never {
  const type = call.frame.runtime.runtimeTypeOf(receiver) as Type;
  fail(RUNTIME_BINDER_EXCEPTION, `'${displayType(type, true)}' does not contain a definition for '${name}'`);
}

/** A binder that a DynamicObject's `Try` method receives, as the C# runtime binder creates it for an operation. */
function binderObject(call: NativeCall, kind: 'Get' | 'Set' | 'Invoke', name: string, argumentCount = 0): CsObject {
  const binder = new CsObject(libraryType(call, `Microsoft.CSharp.RuntimeBinder.CSharp${kind}MemberBinder`), []);
  const callInfo = new CsObject(libraryType(call, 'System.Dynamic.CallInfo'), []);
  callInfo.native = { argumentCount };
  binder.native = { name, callInfo };
  return binder;
}

/** Calls a DynamicObject's own `Try` method, or the base one that binds nothing. */
function callTry(call: NativeCall, receiver: Value, name: string, args: (Value | VariableReference)[]): boolean {
  const evaluator = evaluatorOf(call);
  const symbol = call.frame.runtime.library.typeNamed(DYNAMIC_OBJECT);
  const method = symbol.methods.find((candidate) => candidate.name === name) as MethodSymbol;
  const implementation = call.frame.runtime.dispatch(method, receiver);
  return evaluator.invoke(
    call.frame,
    implementation,
    receiver,
    args,
    call.row,
    environmentOf(evaluator, implementation, receiver)
  ) as boolean;
}

/** An `out object? result` argument, whose value the call leaves in it. */
function outArgument(): { reference: VariableReference; value: () => Value } {
  let value: Value;
  // A Reference, which a parameter's slot that holds it reads and writes through, as an `out` passed on does.
  const reference = new Reference(
    () => value,
    (assigned) => {
      value = assigned;
    }
  );
  return { reference, value: () => value };
}

function tryGetMember(call: NativeCall, receiver: Value, name: string): { isFound: boolean; value: Value } {
  const result = outArgument();
  const isFound = callTry(call, receiver, 'TryGetMember', [
    binderObject(call, 'Get', name),
    result.reference as unknown as Value,
  ]);
  return { isFound, value: result.value() };
}

const binderNatives = (kind: string): Record<string, NativeMethod> => ({
  [`System.Dynamic.${kind}MemberBinder.get_Name`]: (_call, receiver) => stateOf<{ name: string }>(receiver).name,
  [`System.Dynamic.${kind}MemberBinder.get_IgnoreCase`]: () => false,
  // The C# runtime binder's operations return `object`.
  [`System.Dynamic.${kind}MemberBinder.get_ReturnType`]: (call) =>
    typeObjectOf(call.frame.runtime, libraryType(call, 'System.Object')),
});

defineNatives({
  ...binderNatives('Get'),
  ...binderNatives('Set'),
  ...binderNatives('Invoke'),
  'System.Dynamic.InvokeMemberBinder.get_CallInfo': (_call, receiver) =>
    stateOf<{ callInfo: CsObject }>(receiver).callInfo,
  'System.Dynamic.CallInfo..ctor': (_call, receiver, [count]) => {
    (receiver as CsObject).native = { argumentCount: count };
    return;
  },
  'System.Dynamic.CallInfo.get_ArgumentCount': (_call, receiver) =>
    stateOf<{ argumentCount: number }>(receiver).argumentCount,
  [`${DYNAMIC_OBJECT}..ctor`]: () => {},
  [`${DYNAMIC_OBJECT}.TryGetMember`]: (_call, _receiver, [, result]) => {
    refOf(result).set(undefined);
    return false;
  },
  [`${DYNAMIC_OBJECT}.TrySetMember`]: () => false,
  [`${DYNAMIC_OBJECT}.TryInvokeMember`]: (_call, _receiver, args) => {
    refOf(args[2]).set(undefined);
    return false;
  },
  [`${DYNAMIC_OBJECT}.GetDynamicMemberNames`]: (call) => newList(call, libraryType(call, 'System.String'), []),
  // `d.Name` of `dynamic`, when the object's type has no such member: TryGetMember binds it.
  [`${DYNAMIC_OBJECT}.get_Item(string, bool)`]: (call, receiver, [name]) => {
    const { isFound, value } = tryGetMember(call, receiver, name as string);
    if (!isFound) failMissingMember(call, receiver, name as string);
    return value;
  },
  [`${DYNAMIC_OBJECT}.set_Item(string, bool, dynamic)`]: (call, receiver, [name, , value]) => {
    if (!callTry(call, receiver, 'TrySetMember', [binderObject(call, 'Set', name as string), value as Value]))
      failMissingMember(call, receiver, name as string);
    return;
  },
  // `d.Name(args)`: TryInvokeMember binds it, or else TryGetMember gives a delegate that the call invokes.
  [`${DYNAMIC_OBJECT}.InvokeMember`]: (call, receiver, [name, args]) => {
    const result = outArgument();
    const binder = binderObject(call, 'Invoke', name as string, (args as { values: Value[] }).values.length);
    if (callTry(call, receiver, 'TryInvokeMember', [binder, args as Value, result.reference as unknown as Value]))
      return result.value();
    const member = tryGetMember(call, receiver, name as string);
    if (!member.isFound) failMissingMember(call, receiver, name as string);
    if (!(member.value instanceof CsDelegate)) fail(RUNTIME_BINDER_EXCEPTION, 'Cannot invoke a non-delegate type');
    return invokeWithObjects(call, member.value, args as Value);
  },
});

/** Invokes a delegate with arguments that come as objects, as `Delegate.DynamicInvoke` does. */
function invokeWithObjects(call: NativeCall, target: CsDelegate, args: Value): Value {
  const dynamicInvoke = call.frame.runtime.library
    .typeNamed('System.Delegate')
    .methods.find((method) => method.name === 'DynamicInvoke') as MethodSymbol;
  const evaluator = evaluatorOf(call);
  return evaluator.invoke(call.frame, dynamicInvoke, target, [args], call.row, new Map());
}
