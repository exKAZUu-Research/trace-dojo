import { isPseudo, normalize } from './infer';
import type { Program } from './items';
import {
  dropEach,
  type Frame,
  isProgramPanic,
  MOVED,
  ProcessExit,
  type Runtime,
  type RustPanic,
  UNASSIGNED,
} from './runtime';
import { concreteType } from './runtimeTypes';
import { type AdtDef, type FnDef, type ImplDef, shallow, substitute, type Type, type TypeParam } from './types';
import {
  type BorrowGuard,
  type BufferedWriter,
  type CellBox,
  CellPlace,
  type ChannelEnd,
  DONE,
  DynValue,
  EntryValue,
  EnumValue,
  FnValue,
  type FutureValue,
  IoErrorValue,
  isPlace,
  IterValue,
  MapValue,
  SetValue,
  type SharedBox,
  sliceItems,
  StructValue,
  type ThreadHandle,
  type Value,
  type WeakRef,
} from './values';

type Call = (fn: FnDef, typeArgs: Type[], args: Value[]) => Value;

export class ThreadResultAbort extends ProcessExit {
  constructor(
    readonly panic: RustPanic,
    readonly thread: number
  ) {
    super(134);
  }
}

/**
 * Drops values as Rust does when their owner goes away: runs the program's `Drop` impls, then drops the parts of the
 * value in order. Only types that hold a value with a `Drop` impl need it, so programs without one pay nothing.
 */
export class Dropper {
  private readonly impls: ImplDef[];
  private readonly needs = new WeakMap<Type, boolean>();
  private readonly dropFn: FnDef | undefined;

  constructor(
    private readonly program: Program,
    private readonly call: Call,
    private readonly runtime: () => Runtime,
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

  needsDrop(type: Type): boolean {
    if (!this.active) return false;
    const known = this.needs.get(type);
    if (known !== undefined) return known;
    const answer = this.searchDrop(type);
    this.needs.set(type, answer);
    return answer;
  }

  private searchDrop(root: Type): boolean {
    const visited = new Set([root]);
    const definitions = new Set<AdtDef>();
    const pending = [root];
    let remaining = 4096;
    for (let t = pending.pop(); t; t = pending.pop()) {
      if (this.dropsItself(t)) return true;
      for (const part of partsOf(t, definitions)) {
        if (--remaining === 0) return true;
        if (visited.has(part)) continue;
        visited.add(part);
        pending.push(part);
      }
    }
    return false;
  }

  private concrete(type: Type): Type {
    const t = normalize(shallow(type));
    return t.kind === 'opaque' ? normalize(shallow(this.reveal(t))) : t;
  }

  /** Whether dropping a value of a type does something itself, whatever its parts hold. */
  private dropsItself(t: Type): boolean {
    if (t.kind === 'dyn' || t.kind === 'closure' || t.kind === 'opaque') return true;
    return t.kind === 'adt' && (isPseudo(t.def) || COUNTED.has(t.def.builtin ?? '') || this.implFor(t) !== undefined);
  }

  /** Drops a value of a concrete type: its `Drop` impl first, then its fields, elements, or contents in order. */
  // code-gauge-allow functionCognitiveComplexity -- One case per kind of owning type.
  drop(value: Value, type: Type): void {
    if (this.runtime().exiting || value === MOVED || (value as unknown) === UNASSIGNED || !this.needsDrop(type)) return;
    // A receiver an adapter takes becomes an iterator (`counter.take(n?)`), which owns the program's own value.
    if (value instanceof IterValue) {
      this.dropRest(value);
      return;
    }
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
    if (t.kind === 'tuple') {
      this.dropParts(value as Value[], (index) => t.elems[index]);
    } else if (t.kind === 'array') {
      this.dropParts(value as Value[], () => t.elem);
    }
  }

  /** An `Rc`, an `Arc`, or a `Weak` going: one count less, and the value goes with its last strong count. */
  private dropCounted(target: Value, t: Type & { kind: 'adt' }): void {
    if (t.def.builtin === 'Weak') {
      const { box } = target as WeakRef;
      if (box && box.weak > 0) box.weak--;
      return;
    }
    this.dropStrong(target as SharedBox, t.args[0]);
  }

  dropStrong(box: SharedBox, pointee: Type): void {
    if (box.strong === 0) return;
    box.strong--;
    if (box.strong === 0) this.dropPointee(box.value, pointee);
  }

  /**
   * Drops the elements an iterator that owns them has not yielded, then a `Peekable`'s peeked one, as its fields stand;
   * an adapter drops its source and the iterators its state holds.
   */
  dropRest(iter: IterValue): void {
    if (this.runtime().exiting) return;
    const { takeOwnedRest, ownedItemType, adapterSource, adapterState } = iter;
    iter.rest = undefined;
    iter.takeOwnedRest = undefined;
    iter.adapterSource = undefined;
    iter.adapterState = undefined;
    const drops = [
      () => {
        if (takeOwnedRest && ownedItemType) {
          const remaining = takeOwnedRest(this.needsDrop(ownedItemType));
          this.dropElements(remaining, ownedItemType);
        }
      },
      () => {
        if (adapterSource) this.dropRest(adapterSource);
      },
      () => this.dropPeeked(iter),
      () =>
        dropEach(Object.values(adapterState ?? {}), (part) => {
          if (part instanceof IterValue) this.dropRest(part);
        }),
      () => releaseIterator(iter),
    ];
    try {
      this.runtime().withRoots([iter], () => dropEach(drops, (drop) => drop()));
    } finally {
      iter.roots.length = 0;
      iter.stateRoots = undefined;
      iter.peeked = undefined;
    }
  }

  private dropPeeked(iter: IterValue): void {
    const { peeked, peekedType } = iter;
    if (!peeked || !peekedType) return;
    dropEach(peeked.entries(), ([index, item]) => {
      peeked[index] = DONE;
      if (item !== DONE) this.drop(item, peekedType);
    });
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
        (target as ThreadHandle).detach((result) => this.dropThreadResult(result, t.args[0]));
        return;
      }
      case 'Receiver':
      case 'Sender':
      case 'BufWriter': {
        this.dropHandle(target, t.def.builtin, t.args[0]);
        return;
      }
      case 'RefCell':
      case 'Cell':
      case 'Mutex':
      case 'RwLock': {
        this.dropPointee((target as CellBox).value, t.args[0]);
        return;
      }
      case 'Pin':
      case 'Box': {
        this.dropPointee(value, t.args[0]);
        return;
      }
      case 'Iter': {
        this.dropRest(target as IterValue);
        return;
      }
      case 'Vec':
      case 'VecDeque':
      case 'BinaryHeap':
      case 'HashMap':
      case 'BTreeMap':
      case 'HashSet':
      case 'BTreeSet': {
        this.dropCollection(target, t.args);
        return;
      }
      default: {
        this.dropFields(target, t);
      }
    }
  }

  private dropCollection(value: Value, args: Type[]): void {
    if (Array.isArray(value)) this.dropElements(value, args[0]);
    else if (value instanceof MapValue) {
      const item: Type = { kind: 'tuple', elems: args };
      this.dropElements(value.entries.snapshot(), item);
    } else if (value instanceof SetValue) this.dropElements(value.entries.snapshot(), args[0]);
  }

  private dropFields(target: Value, t: Type & { kind: 'adt' }): void {
    if (target instanceof EntryValue) {
      target.releaseKey((key) => this.drop(key, t.args[0]));
      return;
    }
    if (target instanceof IoErrorValue) {
      const { wrapped } = target.payload;
      if (wrapped) this.drop(wrapped.value, wrapped.type);
      return;
    }
    if (!(target instanceof StructValue) && !(target instanceof EnumValue)) return;
    const variant = t.def.variants[target instanceof EnumValue ? target.variant : 0];
    const subst = argsOf(t);
    if (variant) this.dropParts(target.fields, (index) => substitute(variant.fields[index].type, subst));
  }

  private dropPointee(value: Value, type: Type): void {
    const pointee = this.concrete(type);
    if (pointee.kind === 'slice') this.dropParts(sliceItems(value), () => pointee.elem);
    else this.drop(value, pointee);
  }

  dropElements(elements: Value[], type: Type): void {
    if (this.needsDrop(type)) this.dropParts(elements, () => type);
  }

  truncateElements(elements: Value[], length: number, type: Type): void {
    if (length >= elements.length) return;
    if (this.needsDrop(type)) this.dropParts(elements.splice(length), () => type);
    else elements.length = length;
  }

  private dropParts(parts: Value[], typeAt: (index: number) => Type): void {
    this.runtime().withRoots(parts, () => {
      dropEach(parts.entries(), ([index, part]) => {
        parts[index] = MOVED;
        this.drop(part, typeAt(index));
      });
    });
  }

  /** Drops the variables of a frame's slots, the last declared first. */
  dropSlots(frame: Frame, slots: readonly number[]): void {
    if (!this.active && frame.extendedTemporaries.size === 0) return;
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
    const value = frame.locals[slot];
    if (value === UNASSIGNED || value === MOVED) return;
    const local = frame.localsBySlot.get(slot);
    if (!local) return;
    const type = concreteType(local.type, frame.typeArgs);
    if (!this.needsDrop(type)) return;
    frame.locals[slot] = MOVED;
    this.drop(value, type);
  }

  private dropHandle(target: Value, builtin: 'Sender' | 'Receiver' | 'BufWriter', messageType: Type): void {
    if (builtin === 'BufWriter') {
      (target as BufferedWriter).flush();
      return;
    }
    const channel = target as ChannelEnd;
    if (builtin === 'Sender') {
      channel.senders--;
      return;
    }
    channel.receiverDropped = true;
    const messages = channel.queue.splice(0);
    for (let index = 0; index < messages.length; index++) {
      if (channel.waitingSends.has(channel.received + index + 1)) messages[index] = MOVED;
    }
    this.dropParts(messages, () => messageType);
  }

  private dropThreadResult(result: Value, type: Type): void {
    const runtime = this.runtime();
    runtime.withUnwindBoundary(() => {
      try {
        this.drop(result, type);
      } catch (error) {
        if (!isProgramPanic(error)) throw error;
        const abort = new ThreadResultAbort(error, runtime.scheduler?.running.at(-1) ?? 1);
        runtime.noteLeaving(abort);
        throw abort;
      }
    });
  }

  private implFor(t: Type & { kind: 'adt' }): ImplDef | undefined {
    return this.impls.find((impl) => {
      const self = normalize(shallow(impl.selfType));
      return self.kind === 'adt' && self.def === t.def;
    });
  }
}

export function releaseIterator(iter: IterValue): void {
  const releases = iter.releases;
  iter.releases = undefined;
  if (releases) dropEach(releases, (release) => release());
}

/** Runs `drops` in order, going on past a panic as unwinding does, then passes the first panic on. */
export function dropInTurn(frame: Frame, drops: readonly (() => void)[]): void {
  dropEach(drops, (drop) => drop(), frame);
}

/** The types whose drop counts (an `Rc`'s strong count) or ends a borrow (a `RefCell`'s guard). */
const COUNTED = new Set([
  'IoError',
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

// Type arguments and field declarations together cover every owning part without instantiating recursive definitions.
function* partsOf(t: Type, definitions: Set<AdtDef>): Generator<Type> {
  switch (t.kind) {
    case 'adt': {
      yield* t.args;
      if (definitions.has(t.def)) return;
      definitions.add(t.def);
      for (const variant of t.def.variants) {
        for (const field of variant.fields) yield field.type;
      }
      break;
    }
    case 'tuple': {
      yield* t.elems;
      break;
    }
    case 'array':
    case 'slice': {
      yield t.elem;
      break;
    }
    case 'var': {
      if (t.v.binding) yield t.v.binding;
      break;
    }
  }
}

function argsOf(t: Type & { kind: 'adt' }): Map<TypeParam, Type> {
  return new Map(t.def.params.map((param, index) => [param, t.args[index]]));
}

function isStdImpl(impl: ImplDef): boolean {
  return (impl.module as { isStd?: boolean }).isStd === true;
}
