import { normalize } from './infer';
import type { Program } from './items';
import { type Frame, isProgramPanic, MOVED, type RustPanic, UNASSIGNED } from './runtime';
import { concreteType, typeKey } from './runtimeTypes';
import { type FnDef, type ImplDef, shallow, substitute, type Type, type TypeParam } from './types';
import {
  type BorrowGuard,
  type BufferedWriter,
  type CellBox,
  CellPlace,
  type ChannelEnd,
  DONE,
  DynValue,
  EnumValue,
  FnValue,
  type FutureValue,
  isPlace,
  IterValue,
  type MapValue,
  type SetValue,
  type SharedBox,
  StructValue,
  type ThreadHandle,
  type Value,
  type WeakRef,
} from './values';

type Call = (fn: FnDef, typeArgs: Type[], args: Value[]) => Value;

/**
 * Drops values as Rust does when their owner goes away: runs the program's `Drop` impls, then drops the parts of the
 * value in order. Only types that hold a value with a `Drop` impl need it, so programs without one pay nothing.
 */
export class Dropper {
  private readonly impls: ImplDef[];
  private readonly needs = new Map<string, boolean>();
  private readonly dropFn: FnDef | undefined;

  constructor(
    private readonly program: Program,
    private readonly call: Call,
    /** The type an `impl Trait` stands for, which is what drops. */
    private readonly reveal: (type: Type) => Type = (type) => type
  ) {
    this.impls = program.impls.filter((impl) => impl.trait?.trait.builtin === 'Drop' && !isStdImpl(impl));
    this.dropFn = program.builtinTraits.get('Drop')?.methods.get('drop');
  }

  private counted = false;

  get active(): boolean {
    return this.counted || this.impls.length > 0;
  }

  /** Starts dropping values, once the program makes a value whose drop counts (an `Rc`, a `RefCell`'s guard). */
  activate(): void {
    this.counted = true;
  }

  /**
   * Whether a value of a concrete type holds something whose drop does something: whether a type that drops by
   * itself is reachable through its parts. A search that reaches none tells the same of every type it went through,
   * so each type of a recursive group is searched once.
   */
  needsDrop(type: Type): boolean {
    if (!this.active) return false;
    const root = this.concrete(type);
    const rootKey = typeKey(root);
    const known = this.needs.get(rootKey);
    if (known !== undefined) return known;
    const visited = new Set([rootKey]);
    const pending = [root];
    for (let t = pending.pop(); t; t = pending.pop()) {
      const answer = this.needs.get(typeKey(t));
      if (answer === false) continue;
      if (answer === true || this.dropsItself(t)) {
        this.needs.set(rootKey, true);
        return true;
      }
      for (const part of partsOf(t)) {
        const next = this.concrete(part);
        const key = typeKey(next);
        if (visited.has(key)) continue;
        visited.add(key);
        pending.push(next);
      }
    }
    for (const key of visited) this.needs.set(key, false);
    return false;
  }

  private concrete(type: Type): Type {
    const t = normalize(shallow(type));
    return t.kind === 'opaque' ? normalize(shallow(this.reveal(t))) : t;
  }

  /** Whether dropping a value of a type does something itself, whatever its parts hold. */
  private dropsItself(t: Type): boolean {
    if (t.kind === 'dyn' || t.kind === 'closure') return true;
    return t.kind === 'adt' && (COUNTED.has(t.def.builtin ?? '') || this.implFor(t) !== undefined);
  }

  /** Drops a value of a concrete type: its `Drop` impl first, then its fields, elements, or contents in order. */
  // code-gauge-allow functionCognitiveComplexity -- One case per kind of owning type.
  drop(value: Value, type: Type): void {
    if (value === MOVED || (value as unknown) === UNASSIGNED || !this.needsDrop(type)) return;
    const t = this.concrete(type);
    if (t.kind === 'adt') {
      const impl = this.implFor(t);
      const dropFn = this.dropFn;
      if (impl && dropFn) {
        dropEach([() => this.call(dropFn, [t], [new CellPlace(value)]), () => this.dropAdt(value, t)], (run) => run());
      } else {
        this.dropAdt(value, t);
      }
      return;
    }
    if (t.kind === 'closure') {
      const target = isPlace(value) ? value.get() : value;
      if (target instanceof FnValue) target.dropCaptures?.();
      return;
    }
    if (t.kind === 'dyn') {
      const target = isPlace(value) ? value.get() : value;
      if (target instanceof DynValue) this.drop(target.value, target.type);
      return;
    }
    if (t.kind === 'tuple' || t.kind === 'array') {
      const items = value as Value[];
      dropEach(items.entries(), ([index, item]) => this.drop(item, t.kind === 'tuple' ? t.elems[index] : t.elem));
    }
  }

  /** An `Rc`, an `Arc`, or a `Weak` going: one count less, and the value goes with its last strong count. */
  private dropCounted(target: Value, t: Type & { kind: 'adt' }): void {
    if (t.def.builtin === 'Weak') {
      const { box } = target as WeakRef;
      if (box && box.weak > 0) box.weak--;
      return;
    }
    const box = target as SharedBox;
    if (box.strong === 0) return;
    box.strong--;
    if (box.strong === 0) this.drop(box.value, t.args[0]);
  }

  /**
   * Drops the elements an iterator that owns them has not yielded, then a `Peekable`'s peeked one, as its fields stand;
   * an adapter drops its source and the iterators its state holds.
   */
  dropRest(iter: IterValue): void {
    const { ownedRest, ownedItemType, peeked, peekedType, adapterSource, adapterState } = iter;
    iter.rest = undefined;
    iter.ownedRest = undefined;
    iter.peeked = undefined;
    iter.adapterSource = undefined;
    iter.adapterState = undefined;
    const drops = [
      () => {
        if (ownedRest && ownedItemType && this.needsDrop(ownedItemType)) {
          dropEach(ownedRest(), (item) => this.drop(item, ownedItemType));
        }
      },
      () => {
        if (adapterSource) this.dropRest(adapterSource);
      },
      () => {
        if (peeked && peekedType)
          dropEach(peeked, (item) => {
            if (item !== DONE) this.drop(item, peekedType);
          });
      },
      () =>
        dropEach(Object.values(adapterState ?? {}), (part) => {
          if (part instanceof IterValue) this.dropRest(part);
        }),
      () => iter.release(),
    ];
    dropEach(drops, (drop) => drop());
  }

  // code-gauge-allow functionNcss -- One case per kind of owning type.
  private dropAdt(value: Value, t: Type & { kind: 'adt' }): void {
    const target = isPlace(value) ? value.get() : value;
    switch (t.def.builtin) {
      case 'Rc':
      case 'Arc':
      case 'Weak': {
        this.dropCounted(target, t);
        return;
      }
      case 'Ref':
      case 'RefMut':
      case 'MutexGuard':
      case 'RwLockReadGuard':
      case 'RwLockWriteGuard':
      case 'AsyncFuture':
      case 'Ready': {
        (target as BorrowGuard | FutureValue).release();
        return;
      }
      case 'JoinHandle':
      case 'ScopedJoinHandle': {
        (target as ThreadHandle).detach((result) => this.drop(result, t.args[0]));
        return;
      }
      case 'Receiver': {
        this.dropReceiver(target as ChannelEnd, t.args[0]);
        return;
      }
      case 'Sender':
      case 'BufWriter': {
        dropHandle(target, t.def.builtin);
        return;
      }
      case 'RefCell':
      case 'Cell':
      case 'Mutex':
      case 'RwLock': {
        this.drop((target as CellBox).value, t.args[0]);
        return;
      }
      case 'Pin':
      case 'Box': {
        this.drop(value, t.args[0]);
        return;
      }
      case 'Iter': {
        this.dropRest(target as IterValue);
        return;
      }
      case 'Vec':
      case 'VecDeque':
      case 'BinaryHeap': {
        dropEach(value as Value[], (item) => this.drop(item, t.args[0]));
        return;
      }
      case 'HashMap':
      case 'BTreeMap': {
        dropEach((value as MapValue).entries.snapshot(), (entry) => {
          dropEach(entry.entries(), ([index, part]) => this.drop(part, t.args[index]));
        });
        return;
      }
      case 'HashSet':
      case 'BTreeSet': {
        dropEach((value as SetValue).entries.snapshot(), (item) => this.drop(item, t.args[0]));
        return;
      }
      default: {
        this.dropFields(target, t);
      }
    }
  }

  private dropFields(target: Value, t: Type & { kind: 'adt' }): void {
    if (!(target instanceof StructValue) && !(target instanceof EnumValue)) return;
    const variant = t.def.variants[target instanceof EnumValue ? target.variant : 0];
    const subst = argsOf(t);
    dropEach((variant?.fields ?? []).entries(), ([index, field]) => {
      this.drop(target.fields[index], substitute(field.type, subst));
    });
  }

  /** Drops the variables of a frame's slots, the last declared first. */
  dropSlots(frame: Frame, slots: readonly number[]): void {
    if (!this.active) return;
    dropInTurn(
      frame,
      slots.toReversed().flatMap((slot) => {
        // The temporaries a `let` extended go after its variable, the last made first.
        const held = frame.extendedTemporaries.get(slot) ?? [];
        frame.extendedTemporaries.delete(slot);
        return [() => this.dropSlot(frame, slot), ...held.toReversed()];
      })
    );
  }

  private dropSlot(frame: Frame, slot: number): void {
    const local = frame.info.locals.find((info) => info.slot === slot);
    const value = frame.locals[slot];
    if (!local || value === UNASSIGNED || value === MOVED) return;
    const type = concreteType(local.type, frame.typeArgs);
    if (!this.needsDrop(type)) return;
    frame.locals[slot] = MOVED;
    this.drop(value, type);
  }

  /** The messages a channel holds and no one received go with its `Receiver`, in the order sent. */
  private dropReceiver(channel: ChannelEnd, messageType: Type): void {
    channel.receiverDropped = true;
    for (const [index, message] of channel.queue.splice(0).entries()) {
      if (!channel.waitingSends.has(channel.received + index + 1)) this.drop(message, messageType);
    }
  }

  private implFor(t: Type & { kind: 'adt' }): ImplDef | undefined {
    return this.impls.find((impl) => {
      const self = normalize(shallow(impl.selfType));
      return self.kind === 'adt' && self.def === t.def;
    });
  }
}

/** Runs `drops` in order, going on past a panic as unwinding does, then passes the first panic on. */
export function dropInTurn(frame: Frame, drops: readonly (() => void)[]): void {
  dropEach(drops, (drop) => drop(), frame);
}

export function dropEach<T>(items: Iterable<T>, drop: (item: T) => void, frame?: Frame): void {
  let panic: RustPanic | undefined;
  for (const item of items) {
    try {
      drop(item);
    } catch (error) {
      if (!isProgramPanic(error)) throw error;
      frame?.runtime.noteLeaving(error);
      panic ??= error;
    }
  }
  if (panic) throw panic;
}

/** A `Sender`, or a `BufWriter`, going: which passes on what the buffer holds, ignoring a failure as std. */
function dropHandle(target: Value, builtin: 'Sender' | 'BufWriter'): void {
  if (builtin === 'Sender') (target as ChannelEnd).senders--;
  else (target as BufferedWriter).flush();
}

/** The types whose drop counts (an `Rc`'s strong count) or ends a borrow (a `RefCell`'s guard). */
const COUNTED = new Set([
  'Rc',
  'AsyncFuture',
  'JoinHandle',
  'ScopedJoinHandle',
  'Weak',
  'Ref',
  'RefMut',
  'Arc',
  'MutexGuard',
  'RwLockReadGuard',
  'RwLockWriteGuard',
  'Receiver',
  'Sender',
  'BufWriter',
]);

function partsOf(t: Type): Type[] {
  switch (t.kind) {
    case 'adt': {
      const fields = t.def.variants.flatMap((variant) =>
        variant.fields.map((field) => substitute(field.type, argsOf(t)))
      );
      return [...t.args, ...fields];
    }
    case 'tuple': {
      return t.elems;
    }
    case 'array':
    case 'slice': {
      return [t.elem];
    }
    default: {
      return [];
    }
  }
}

function argsOf(t: Type & { kind: 'adt' }): Map<TypeParam, Type> {
  return new Map(t.def.params.map((param, index) => [param, t.args[index]]));
}

function isStdImpl(impl: ImplDef): boolean {
  return (impl.module as { isStd?: boolean }).isStd === true;
}
