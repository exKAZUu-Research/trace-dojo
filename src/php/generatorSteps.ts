// oxlint-disable unicorn/no-null -- PHP's null is a value of the language, which JavaScript's null represents.
// code-gauge-allow-file fileNcss -- The resumable expression evaluator keeps its shared hoisting rules together.
import { placeOf } from './assignment';
import type { Arg, ClassRef, Expr, ListItem } from './ast';
import { compiledBuiltinName, simpleSprintfFormat, specializedBuiltinCall } from './builtinCompiler';
import { lower } from './bytes';
import {
  callTargetOf,
  dynamicMethodName,
  evalArgs,
  methodArgumentSignature,
  prepareCompiledCallback,
  staticArgumentSignature,
} from './callables';
import { classMethodLabel, functionDisplayName } from './calls';
import { abandonInstantiation, beginInstantiation, finishInstantiation } from './classes';
import { toBool, valueName } from './conversions';
import { notice, throwError } from './errors';
import { completeDelegation, GeneratorState } from './generators';
import {
  anonymousClass,
  appendArrayLiteralItem,
  constructorArgs,
  ev,
  evQuiet,
  isCompiledVariable,
  prepareOperand,
  resolveClassRef,
  resolveStaticClass,
  SHORT,
  startArrayLiteral,
} from './interp';
import { acquireIterator, InnerIterator } from './iteratorAcquisition';
import { readMatchTemporary } from './match';
import { compiledOperandRow } from './opcodeRows';
import { strictEquals } from './operators';
import { share } from './places';
import { PhpThrow, rt } from './runtime';
import { suspends } from './suspension';
import { UnsupportedFeatureError } from './unsupported';
import {
  type Callable,
  deref,
  type NativeFunction,
  PhpArray,
  type PhpClass,
  PhpObject,
  type Ref,
  type Value,
} from './values';

/** What a `yield` yields: its key, which is undefined when the generator numbers it, and its value. */
export interface YieldRequest {
  key: Value | undefined;
  value: Value | Ref;
  /** Whether the value comes from `yield from`, whose keys leave the generator's own numbering alone. */
  delegated?: boolean;
  sourceGenerator?: PhpObject;
}

/** The evaluation of a generator's statement part that may suspend at a `yield` and resume with the sent value. */
export type Steps<T> = Generator<YieldRequest, T, Value>;

// Suspending expressions -------------------------------------------------------------------------------------------

/** Evaluates an expression of a generator, suspending at each `yield` it contains with what the `yield` yields. */
// code-gauge-allow functionCognitiveComplexity -- Suspending expression kinds share the same evaluator dispatch.
// code-gauge-allow functionNcss -- Suspending expression kinds share the same evaluator dispatch.
export function* evSteps(e: Expr, discardResult = false): Steps<Value> {
  if (!suspends(e)) return ev(e, discardResult);
  switch (e.k) {
    case 'yield': {
      return yield* yieldSteps(e);
    }
    case 'yieldFrom': {
      return yield* yieldFromSteps(e);
    }
    case 'silence': {
      const end = rt().beginSilence();
      try {
        return ev(yield* hoist(e.e, false), discardResult);
      } finally {
        end();
      }
    }
    case 'bin': {
      return yield* binarySteps(e);
    }
    case 'cond': {
      const test = yield* evSteps(e.test);
      if (e.consequent === undefined) return toBool(test) ? test : yield* evSteps(e.alternate);
      return toBool(test) ? yield* evSteps(e.consequent) : yield* evSteps(e.alternate);
    }
    case 'isset': {
      for (const item of e.items) {
        if (!ev({ ...e, items: [yield* hoist(item, true)] })) return false;
      }
      return true;
    }
    case 'match': {
      return yield* matchSteps(e);
    }
    case 'array': {
      const state = startArrayLiteral(e);
      for (const item of e.items) {
        const frame = rt().frame;
        const mark = frame.temporaries.length;
        const parts = yield* hoistAll(itemSlots(item.key, item.value, item.byRef));
        appendArrayLiteralItem(state, { ...item, key: item.key ? parts[0] : undefined, value: parts.at(-1)! });
        rt().dropTemporaries(frame, mark);
      }
      return state.array;
    }
    default: {
      return ev(yield* hoist(e, false), discardResult);
    }
  }
}

const SHORT_CIRCUITS = new Set(['&&', 'and', '||', 'or', '??']);

function* binarySteps(e: Extract<Expr, { k: 'bin' }>): Steps<Value> {
  switch (e.op) {
    case '&&':
    case 'and': {
      return toBool(yield* evSteps(e.l)) && toBool(yield* evSteps(e.r));
    }
    case '||':
    case 'or': {
      return toBool(yield* evSteps(e.l)) || toBool(yield* evSteps(e.r));
    }
    case '??': {
      return evQuiet(yield* hoist(e.l, true), 'coalesce') ?? (yield* evSteps(e.r));
    }
    default: {
      return ev(yield* hoist(e, false));
    }
  }
}

// code-gauge-allow functionCognitiveComplexity -- Keeps deferred subject reads and arm evaluation in order.
function* matchSteps(e: Extract<Expr, { k: 'match' }>): Steps<Value> {
  const armsSuspend = e.arms.some((arm) => suspends(arm.body) || arm.conditions?.some(suspends));
  if (!armsSuspend) return ev({ ...e, subject: yield* hoist(e.subject, false) });
  const variable = e.subject.k === 'var' && isCompiledVariable(e.subject) ? e.subject : undefined;
  const slot = variable ? null : suspends(e.subject) ? yield* evSteps(e.subject) : readMatchTemporary(rt(), e.subject);
  const readSubject = variable ? prepareOperand(variable) : () => deref(slot);
  const snapshot = e.jumpTable ? readSubject() : undefined;
  for (const arm of e.arms) {
    for (const condition of arm.conditions ?? []) {
      const value = yield* evSteps(condition);
      if (strictEquals(snapshot === undefined ? readSubject(condition.row) : snapshot, value))
        return yield* evSteps(arm.body);
    }
  }
  const fallback = e.arms.find((arm) => arm.conditions === undefined);
  if (fallback) return yield* evSteps(fallback.body);
  return ev({ ...e, subject: held(readSubject(), e.subject.row), arms: [], jumpTable: false });
}

/**
 * Evaluates the parts of an expression up to its last `yield`, returning the expression with those parts replaced by
 * their values, which no longer suspends. A variable stays to be read when the rest runs, as PHP reads compiled
 * variables when the instruction that uses them runs; a part that `place` marks as a target stays a target.
 */
export function* hoist(e: Expr, place: boolean): Steps<Expr> {
  if (!suspends(e)) return e;
  const hoister = HOISTERS[e.k] as Hoister<Expr> | undefined;
  return hoister ? yield* hoister(e, place) : held(yield* evSteps(e), e.row);
}

type Hoister<E extends Expr> = (e: E, place: boolean) => Steps<Expr>;

/** How each kind of expression that a `yield` may sit in evaluates its parts before the `yield`. */
const HOISTERS: { [K in Expr['k']]?: Hoister<Extract<Expr, { k: K }>> } = {
  *bin(e) {
    if (SHORT_CIRCUITS.has(e.op)) return held(yield* evSteps(e), e.row);
    const [l, r] = yield* hoistAll([
      [e.l, false],
      [e.r, false],
    ]);
    return { ...e, l, r };
  },
  *interp(e) {
    const expressions = e.parts.filter((part): part is Expr => typeof part !== 'string');
    const hoisted = yield* hoistAll(expressions.map((part) => [part, false]));
    let index = 0;
    return { ...e, parts: e.parts.map((part) => (typeof part === 'string' ? part : hoisted[index++])) };
  },
  *varvar(e) {
    return { ...e, name: yield* hoist(e.name, false) };
  },
  *array(e) {
    return held(yield* evSteps(e), e.row);
  },
  *list(e) {
    const hoisted = yield* hoistAll(e.items.flatMap((item) => (item ? itemSlots(item.key, item.target, true) : [])));
    let index = 0;
    const items = e.items.map((item): ListItem | undefined => {
      if (!item) return undefined;
      const key = item.key ? hoisted[index++] : undefined;
      return { ...item, key, target: hoisted[index++] };
    });
    return { ...e, items };
  },
  *idx(e, place) {
    rejectNullsafeSuspension(e, [e.index]);
    const [base, index] = yield* hoistAll([[e.base, place], ...optionalSlot(e.index)]);
    return { ...e, base, index };
  },
  *prop(e, place) {
    rejectNullsafeSuspension(e, [e.name]);
    const [obj, name] = yield* hoistAll([[e.obj, place], ...nameSlot(e.name)]);
    return { ...e, obj, name: typeof e.name === 'string' ? e.name : name };
  },
  *sprop(e) {
    const [cls, name] = yield* hoistClassAndName(e.cls, e.name);
    return { ...e, cls, name };
  },
  *cconst(e) {
    const [cls, name] = yield* hoistClassAndName(e.cls, e.name);
    return { ...e, cls, name };
  },
  // code-gauge-allow functionCognitiveComplexity -- Preserves native call selection while preparing arguments in order.
  *call(e) {
    if (!('k' in e.fn)) {
      const functions = rt().functions;
      const fn = functions.get(lower(e.fn.name)) ?? (e.fn.fallback && functions.get(lower(e.fn.fallback)));
      const specialized = callSpecialization(e);
      if (fn && fn.kind === 'native' && specialized === 'forwarding')
        return { ...e, args: yield* hoistForwardedArgs(e.args, fn) };
      if (fn && fn.kind === 'native' && specialized && specialized !== 'forwarding') {
        const args = yield* hoistAll(e.args.map((arg) => [arg.e, false]));
        return { ...e, args: withArgs(e.args, args) };
      }
      if (fn && !specialized) {
        return { ...e, args: yield* hoistCallArgs(e.args, fn), noSpecialization: fn.kind === 'native' };
      }
    } else {
      const fn = yield* hoist(e.fn, false);
      const callee = ev(fn);
      const target = callTargetOf(callee, 'direct');
      const specialized = target.fn.kind === 'native' && callSpecialization(e);
      if (target.fn.kind === 'native' && specialized === 'forwarding')
        return {
          ...e,
          fn: e.fn.k === 'lit' ? e.fn : held(callee, e.fn.row),
          args: yield* hoistForwardedArgs(e.args, target.fn),
        };
      if (specialized && specialized !== 'forwarding') {
        const args = yield* hoistAll(e.args.map((arg) => [arg.e, false]));
        return { ...e, fn: e.fn.k === 'lit' ? e.fn : held(callee, e.fn.row), args: withArgs(e.args, args) };
      }
      if (!specialized)
        return {
          ...e,
          fn: e.fn.k === 'lit' ? e.fn : held(callee, e.fn.row),
          args: yield* hoistCallArgs(e.args, target.magic ? undefined : target.fn, functionDisplayName(target, true)),
          noSpecialization: target.fn.kind === 'native',
        };
    }
    const fnSlots: [Expr, boolean][] = typeof e.fn === 'object' && 'k' in e.fn ? [[e.fn, false]] : [];
    const hoisted = yield* hoistAll([...fnSlots, ...argSlots(e.args)]);
    const fn = fnSlots.length > 0 ? hoisted[0] : e.fn;
    return { ...e, fn, args: withArgs(e.args, hoisted.slice(fnSlots.length)) };
  },
  *mcall(e) {
    rejectNullsafeSuspension(e, [e.name, ...e.args.map((arg) => arg.e)]);
    const nameSlots = nameSlot(e.name);
    const [obj, member] = yield* hoistAll([[e.obj, false], ...nameSlots]);
    const readObject = prepareOperand(obj);
    const earlyObject = e.nullsafe ? readObject(e.row) : undefined;
    if (e.nullsafe && earlyObject === null) return held(null, e.row);
    const name =
      typeof e.name === 'string' ? e.name : dynamicMethodName(prepareOperand(member)(), compiledOperandRow(member));
    const object = e.nullsafe ? earlyObject : readObject(e.row);
    if (!(object instanceof PhpObject) || object.isResource)
      throwError('Error', `Call to a member function ${name}() on ${valueName(object ?? null)}`);
    const { fn, label } = methodArgumentSignature(object, name);
    return {
      ...e,
      obj: held(object, e.obj.row),
      name: typeof e.name === 'string' ? name : held(name, e.name.row),
      args: yield* hoistCallArgs(e.args, fn, label),
    };
  },
  *scall(e) {
    let [cls, member] = yield* hoistClassAndName(e.cls, e.name);
    if (cls.k === 'expr') cls = { ...cls, e: held(ev(cls.e), cls.e.row) };
    const resolved = resolveStaticClass(cls);
    if (resolved === SHORT) return held(null, e.row);
    const name = typeof member === 'string' ? member : dynamicMethodName(ev(member), compiledOperandRow(member));
    const { fn, label } = staticArgumentSignature(resolved, name, typeof e.name === 'string');
    return {
      ...e,
      cls,
      name: typeof member === 'string' ? name : held(name, member.row),
      args: yield* hoistCallArgs(e.args, fn, label),
    };
  },
  *new(e) {
    const [cls] = yield* hoistClassAndName(e.cls, '');
    return held(yield* constructSteps(resolveClassRef(cls), e.args), e.row);
  },
  *newAnon(e) {
    return held(yield* constructSteps(anonymousClass(e.decl, e.row), e.args), e.row);
  },
  *assign(e) {
    const [target, value] = yield* hoistAll([
      [e.target, true],
      [e.value, false],
    ]);
    return { ...e, target, value };
  },
  *assignOp(e) {
    // `??=` evaluates its right side only for a null target, which these steps, evaluating it first, cannot keep.
    if (e.op === '??' && suspends(e.value)) throw new UnsupportedFeatureError('??= の右辺の yield');
    const [target, value] = yield* hoistAll([
      [e.target, true],
      [e.value, false],
    ]);
    return { ...e, target, value };
  },
  *assignRef(e) {
    const [target, source] = yield* hoistAll([
      [e.target, true],
      [e.source, true],
    ]);
    return { ...e, target, source };
  },
  *incdec(e) {
    return { ...e, target: yield* hoist(e.target, true) };
  },
  unary: hoistOperand,
  cast: hoistOperand,
  *silence(e) {
    const runtime = rt();
    const end = runtime.beginSilence();
    try {
      return held(ev(yield* hoist(e.e, false)), e.row);
    } finally {
      end();
    }
  },
  clone: hoistOperand,
  throw: hoistOperand,
  print: hoistOperand,
  *empty(e) {
    return { ...e, e: yield* hoist(e.e, true) };
  },
  *instanceof(e) {
    const [subject, classExpression] = yield* hoistAll([[e.e, false], ...classSlot(e.cls)]);
    const cls: ClassRef = e.cls.k === 'expr' ? { ...e.cls, e: classExpression } : e.cls;
    return { ...e, e: subject, cls };
  },
  *pipe(e) {
    const [l, r] = yield* hoistAll([
      [e.l, false],
      [e.r, false],
    ]);
    return { ...e, l, r };
  },
};

function callSpecialization(e: Extract<Expr, { k: 'call' }>): 'opcode' | 'frameless' | 'forwarding' | boolean {
  const builtin = compiledBuiltinName(e.fn);
  if (!builtin) return false;
  return (
    specializedBuiltinCall(builtin, e.args, rt().frame.decl !== undefined) ||
    (builtin === 'sprintf' && simpleSprintfFormat(e.args) !== undefined)
  );
}

function* constructSteps(cls: PhpClass, args: Arg[]): Steps<Value> {
  const runtime = rt();
  const callRow = runtime.instructionRow;
  const state = beginInstantiation(cls, runtime.frame.scope);
  let finished = false;
  try {
    const constructor = state.constructor;
    const prepared = yield* hoistCallArgs(
      args,
      constructor?.fn,
      constructor ? classMethodLabel(constructor.scope, '__construct') : undefined,
      false
    );
    const values = constructorArgs(cls, prepared, callRow);
    const object = finishInstantiation(state, values, callRow);
    finished = true;
    return object;
  } finally {
    if (!finished) abandonInstantiation(state.object);
  }
}

function* hoistCallArgs(
  args: Arg[],
  fn: Callable | undefined,
  label = fn?.name,
  allowUnresolvedNames = true
): Steps<Arg[]> {
  const last = args.findLastIndex((arg) => suspends(arg.e));
  let result: Arg[] = [];
  for (const [index, arg] of args.entries()) {
    const expression = yield* hoist(arg.e, VARIABLE_KINDS.has(arg.e.k));
    const next = { ...arg, e: expression };
    if (index >= last) result.push(next);
    else {
      const values = evalArgs([...result, next], fn, label, allowUnresolvedNames);
      result = values.map((value) => ({
        e: { k: 'held', v: value.v, row: arg.e.row },
        spread: false,
        name: value.name,
        prepared: value,
      }));
    }
  }
  return result;
}

function* hoistForwardedArgs(args: Arg[], fn: NativeFunction): Steps<Arg[]> {
  const [callback, ...rest] = args;
  const expression = yield* hoist(callback.e, false);
  const prepared = prepareCompiledCallback({ ...callback, e: expression }, fn);
  const first = { ...callback, e: expression.k === 'lit' ? expression : held(prepared.v, expression.row), prepared };
  return [first, ...(yield* hoistCallArgs(rest, undefined))];
}

function* hoistOperand<E extends Extract<Expr, { e: Expr }>>(e: E): Steps<Expr> {
  return { ...e, e: yield* hoist(e.e, false) };
}

/**
 * Rejects a yield in the parts of a nullsafe chain evaluated after its receiver (arguments, index, dynamic name), which
 * PHP skips when the chain short-circuits but hoisting them before the receiver cannot.
 */
function rejectNullsafeSuspension(e: Expr, parts: (Expr | string | undefined)[]): void {
  const suspending = parts.some((part) => typeof part === 'object' && suspends(part));
  if (suspending && inNullsafeChain(e)) throw new UnsupportedFeatureError('?-> の連鎖の中の yield');
}

function inNullsafeChain(e: Expr): boolean {
  if (e.k !== 'mcall' && e.k !== 'prop' && e.k !== 'idx') return false;
  if ((e.k === 'mcall' || e.k === 'prop') && e.nullsafe) return true;
  return inNullsafeChain(e.k === 'idx' ? e.base : e.obj);
}

function itemSlots(key: Expr | undefined, value: Expr, place: boolean): [Expr, boolean][] {
  return [...optionalSlot(key), [value, place]];
}

function optionalSlot(e: Expr | undefined): [Expr, boolean][] {
  return e ? [[e, false]] : [];
}

function nameSlot(name: string | Expr): [Expr, boolean][] {
  return typeof name === 'string' ? [] : [[name, false]];
}

function classSlot(cls: ClassRef): [Expr, boolean][] {
  return cls.k === 'expr' ? [[cls.e, false]] : [];
}

function* hoistClassAndName<N extends string | Expr>(cls: ClassRef, name: N): Steps<[ClassRef, N]> {
  const classSlots = classSlot(cls);
  const hoisted = yield* hoistAll([...classSlots, ...nameSlot(name)]);
  const hoistedClass: ClassRef = cls.k === 'expr' ? { ...cls, e: hoisted[0] } : cls;
  const hoistedName = (typeof name === 'string' ? name : hoisted[classSlots.length]) as N;
  return [hoistedClass, hoistedName];
}

const VARIABLE_KINDS = new Set(['var', 'varvar', 'idx', 'prop', 'sprop', 'list']);

function argSlots(args: Arg[]): [Expr, boolean][] {
  return args.map((arg) => [arg.e, VARIABLE_KINDS.has(arg.e.k)]);
}

function withArgs(args: Arg[], hoisted: Expr[]): Arg[] {
  return args.map((arg, index) => ({ ...arg, e: hoisted[index] }));
}

/** Hoists parts evaluated in order: those before the last that suspends are evaluated now, those after it stay. */
function* hoistAll(slots: [Expr, boolean][]): Steps<Expr[]> {
  let last = -1;
  for (const [index, [e]] of slots.entries()) if (suspends(e)) last = index;
  const result: Expr[] = [];
  for (const [index, [e, place]] of slots.entries()) {
    if (index > last) result.push(e);
    else if (suspends(e)) result.push(yield* hoist(e, place));
    else result.push(freeze(e, place));
  }
  return result;
}

/** Evaluates a part that comes before a `yield`, unless PHP reads it only when the instruction using it runs. */
function freeze(e: Expr, place: boolean): Expr {
  switch (e.k) {
    case 'lit':
    case 'var':
    case 'magic':
    case 'held':
    case 'closure':
    case 'arrow': {
      return e;
    }
    case 'idx': {
      if (!place) break;
      return { ...e, base: freeze(e.base, true), index: e.index && freeze(e.index, false) };
    }
    case 'prop': {
      if (!place) break;
      return { ...e, obj: freeze(e.obj, true), name: typeof e.name === 'string' ? e.name : freeze(e.name, false) };
    }
    case 'sprop':
    case 'list':
    case 'varvar': {
      if (place) return e;
      break;
    }
  }
  return held(ev(e), e.row);
}

/** A value evaluated before a `yield`, which the generator's frame holds until its statement ends. */
function held(v: Value, row: number): Expr {
  if (v instanceof PhpArray || v instanceof PhpObject) {
    const temporaries = rt().frame.temporaries;
    if (!temporaries.includes(v)) temporaries.push(v);
  }
  return { k: 'held', v, row };
}

// Yield ------------------------------------------------------------------------------------------------------------

function* yieldSteps(e: Extract<Expr, { k: 'yield' }>): Steps<Value> {
  const runtime = rt();
  const deferredKey = e.key && e.value && suspends(e.value) && !suspends(e.key) ? freeze(e.key, false) : undefined;
  let key = e.key && !deferredKey ? yield* evSteps(e.key) : undefined;
  let value: Value | Ref = null;
  if (e.value && e.byRef && VARIABLE_KINDS.has(e.value.k)) {
    const ref = placeOf(yield* hoist(e.value, true)).ref();
    ref.isRef = true;
    value = ref;
  } else if (e.value) {
    value = share(yield* evSteps(e.value));
    runtime.row = e.row;
    if (e.byRef) notice('Only variable references should be yielded by reference');
  }
  if (deferredKey) key = ev(deferredKey);
  runtime.row = e.row;
  const sent = yield { key, value };
  runtime.row = e.row;
  return sent;
}

function* yieldFromSteps(e: Extract<Expr, { k: 'yieldFrom' }>): Steps<Value> {
  const runtime = rt();
  const subject = yield* evSteps(e.e);
  runtime.row = e.row;
  if (subject instanceof PhpArray) {
    runtime.frame.temporaries.push(share(subject));
    for (const [key, slot] of subject.foreachEntries()) yield { key, value: deref(slot), delegated: true };
    return null;
  }
  if (subject instanceof PhpObject && subject.internal instanceof GeneratorState)
    return yield* delegateSteps(subject, e.row);
  if (subject instanceof PhpObject && !subject.isResource) {
    const traversable = runtime.classes.get('traversable') as PhpClass;
    if (subject.cls.isSubclassOf(traversable)) return yield* traverseSteps(subject);
  }
  throwError('Error', 'Can use "yield from" only with arrays and Traversables');
}

const ABORTED_DELEGATE = 'Generator passed to yield from was aborted without proper return and is unable to continue';

function* delegateSteps(subject: PhpObject, row: number): Steps<Value> {
  const inner = subject.internal as GeneratorState;
  if (inner.status === 'running') throwError('Error', 'Impossible to yield from the Generator being currently run');
  if (inner.status === 'finished') throwError('Error', ABORTED_DELEGATE);
  try {
    inner.startForDelegation();
    while (!inner.isFinished()) {
      let sent: Value;
      try {
        sent = yield { key: inner.key, value: inner.value, delegated: true, sourceGenerator: subject };
      } catch (error) {
        if (!(error instanceof PhpThrow)) throw error;
        rt().row = row;
        inner.resume({ k: 'throw', error });
        continue;
      }
      rt().row = row;
      inner.resume({ k: 'send', v: sent });
    }
    if (!inner.returned) throwError('Error', ABORTED_DELEGATE);
    return inner.returned.v;
  } finally {
    completeDelegation();
  }
}

function* traverseSteps(subject: PhpObject): Steps<Value> {
  const runtime = rt();
  const acquired = acquireIterator(subject);
  if (!acquired) return null;
  const iterator = new InnerIterator(acquired.iterator, acquired.handle);
  runtime.frame.temporaries.push(acquired.handle);
  iterator.rewind();
  while (iterator.valid()) {
    const value = iterator.current();
    const key = iterator.key();
    yield { key, value, delegated: true };
    iterator.next();
  }
  return null;
}
