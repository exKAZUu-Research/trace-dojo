import { LIMITS } from '../interpreter/limits';
import { traitBoundTypes } from './boundLifetimes';
import { isPseudo, normalize } from './infer';
import { typeIdentity, typeShapeKey } from './runtimeTypes';
import { type AdtDef, childTypes, type ClosureType, type ImplDef, shallow, substitute, type Type } from './types';

/**
 * The parts of a value whose drop uses what they borrow: an `impl Trait`, a `dyn` in a `Box`, and what runs a `Drop`
 * impl of the program (`dropImpls`), itself or in a field.
 */
export function dropSlots(type: Type, dropImpls: ReadonlySet<AdtDef>, proj: string[] = []): string[][] {
  const t = normalize(shallow(type));
  const slots = (part: Type, at: string[] = []): string[][] => dropSlots(part, dropImpls, at);
  if (t.kind === 'tuple') return t.elems.flatMap((elem, index) => slots(elem, [...proj, String(index)]));
  if (t.kind === 'array' && t.len > 0 && slots(t.elem).length > 0) return [proj];
  // An `impl Trait` value may have drop glue, so rustc counts its drop as a use of what it borrows.
  if (t.kind === 'opaque') return [proj];
  if (t.kind === 'closure') return valueCaptures(t.closure).some((part) => slots(part).length > 0) ? [proj] : [];
  if (t.kind !== 'adt') return [];
  if (t.def.builtin === 'Box') {
    const target = normalize(shallow(t.args[0]));
    return target.kind === 'dyn' ? [proj] : slots(target, [...proj, '#']);
  }
  return new DropLiveness(dropImpls, 'liveness').owns(t) ? [proj] : [];
}

/** The types of what a closure owns: the variables (or their parts) it captures by value. */
function valueCaptures(closure: ClosureType): Type[] {
  return (closure.captures ?? []).filter(({ mode }) => mode === 'value').map(({ type }) => type);
}

class DropLiveness {
  private remaining = 4096;
  private readonly typeIds = new Map<string, number>();
  private cycleVisits = 0;
  private readonly states = new Map<AdtDef, Map<string, boolean | 'active'>>();

  constructor(
    private readonly dropImpls: ReadonlySet<AdtDef>,
    private readonly mode: 'liveness' | 'glue'
  ) {}

  owns(type: Type, depth = 0): boolean {
    if (--this.remaining < 0 || depth >= LIMITS.maxCallDepth) return true;
    const raw = shallow(type);
    if (raw.kind === 'adt' && isPseudo(raw.def) && !this.fitsTraversal(raw, depth)) return true;
    const t = normalize(raw);
    if (t.kind === 'ref' || t.kind === 'fn') return false;
    if (t.kind === 'opaque' || t.kind === 'dyn') return true;
    const inner = (part: Type): boolean => this.owns(part, depth + 1);
    if (t.kind === 'closure') return valueCaptures(t.closure).some(inner);
    if (t.kind === 'array' && t.len === 0 && this.mode === 'liveness') return false;
    if (t.kind === 'slice' && this.mode === 'glue') return false;
    if (t.kind !== 'adt') return childTypes(t).some(inner);
    return this.ownsAdt(t, depth);
  }

  private ownsAdt(t: Type & { kind: 'adt' }, depth: number): boolean {
    // An unresolved associated type can own a destructor even if its type arguments only borrow.
    if (t.def.projection || this.dropImpls.has(t.def)) return true;
    if (t.def.builtin) {
      const owning = this.mode === 'glue' ? OWNING : GUARDS;
      return owning.has(t.def.builtin) || t.args.some((part) => this.owns(part, depth + 1));
    }
    return this.ownsField(t.def, t.args, depth + 1);
  }

  private fitsTraversal(type: Type, depth: number): boolean {
    if (--this.remaining < 0 || depth >= LIMITS.maxCallDepth) return false;
    const t = shallow(type);
    const fits = (child: Type): boolean => this.fitsTraversal(child, depth + 1);
    this.remaining -= keyMetadataLength(t);
    if (this.remaining < 0) return false;
    const children = t.kind === 'dyn' ? traitBoundTypes(t.trait) : childTypes(t);
    return children.length <= this.remaining && children.every(fits);
  }

  private ownsField(def: AdtDef, args: Type[], depth: number): boolean {
    const key = this.argumentsKey(args, depth);
    if (key === undefined) return true;
    const states = this.states.get(def) ?? new Map<string, boolean | 'active'>();
    const previous = states.get(key);
    if (previous === 'active') {
      this.cycleVisits++;
      return false;
    }
    if (previous !== undefined) return previous;
    states.set(key, 'active');
    this.states.set(def, states);
    const cycleVisits = this.cycleVisits;
    const params = new Map(def.params.map((param, index) => [param, args[index]]));
    const live = def.variants.some((variant) =>
      variant.fields.some(({ type }) => {
        if (params.size > 0 && !this.fitsTraversal(type, depth)) return true;
        return this.owns(substitute(type, params), depth);
      })
    );
    // A cycle may lead back to an ancestor whose other fields have yet to be visited.
    if (live || cycleVisits === this.cycleVisits) states.set(key, live);
    else states.delete(key);
    return live;
  }

  private argumentsKey(args: Type[], depth: number): string | undefined {
    if (args.length > this.remaining) return undefined;
    this.remaining -= args.length;
    if (!args.every((arg) => this.fitsTraversal(arg, depth))) return undefined;
    return args.map((arg) => this.typeId(arg)).join(',');
  }

  private typeId(type: Type): string {
    const child = (part: Type): string => this.typeId(part);
    const key = exactShapeKey(shallow(type), child);
    const id = this.typeIds.get(key) ?? this.typeIds.size;
    this.typeIds.set(key, id);
    return String(id);
  }
}

function keyMetadataLength(t: Type): number {
  if (t.kind === 'fn') return t.boundLifetimes?.length ?? 0;
  if (t.kind === 'adt') return t.lifetimes?.length ?? 0;
  if (t.kind === 'opaque') return t.opaque.outlives.length;
  if (t.kind === 'dyn') return (t.autoTraits?.length ?? 0) + (t.trait.boundLifetimes?.length ?? 0);
  return 0;
}

/** Adds the distinctions erased by runtime dispatch, using child IDs to keep each key to one level. */
function exactShapeKey(t: Type, child: (type: Type) => string): string {
  if (t.kind === 'opaque') return JSON.stringify(['opaque', t.opaque.id, t.opaque.outlives, t.opaque.args.map(child)]);
  if (t.kind === 'var') return `var#${t.v.id}`;
  const shape = typeShapeKey(t, child);
  switch (t.kind) {
    case 'array': {
      return t.lenType ? JSON.stringify([shape, child(t.lenType)]) : shape;
    }
    case 'adt': {
      return JSON.stringify([shape, t.lifetimes]);
    }
    case 'ref': {
      return JSON.stringify([shape, t.lifetime]);
    }
    case 'fn': {
      return JSON.stringify([shape, t.isUnsafe ?? false, t.boundLifetimes]);
    }
    case 'dyn': {
      return JSON.stringify([
        shape,
        t.lifetime,
        t.objectLifetime,
        t.trait.boundLifetimes,
        t.autoTraits?.map(typeIdentity).toSorted((a, b) => a - b),
        Array.from(t.trait.assoc ?? [], ([name, value]) => [name, child(value)]).toSorted(([a], [b]) =>
          a.localeCompare(b)
        ),
      ]);
    }
    case 'closure': {
      return JSON.stringify([
        shape,
        t.closure.kind,
        t.closure.params.map(child),
        child(t.closure.ret),
        t.closure.captures?.map(({ type, mode }) => [mode, child(type)]),
      ]);
    }
    default: {
      return shape;
    }
  }
}

/** The types a program's `Drop` impls are for. */
export function dropImplTypes(impls: readonly ImplDef[]): Set<AdtDef> {
  const types = new Set<AdtDef>();
  for (const impl of impls) {
    const self = shallow(impl.selfType);
    if (impl.trait?.trait.builtin === 'Drop' && self.kind === 'adt') types.add(self.def);
  }
  return types;
}

/**
 * Whether a value of a type owns something its drop frees or has a `Drop` impl (`dropImpls`), so that rustc drops it
 * with a `Drop` terminator.
 */
export function hasDropGlue(type: Type, dropImpls: ReadonlySet<AdtDef>): boolean {
  return new DropLiveness(dropImpls, 'glue').owns(type);
}

/**
 * std's types whose `Drop` uses what they hold: the guards, which give back the borrow of their cell or lock, a
 * channel's ends, which free the values still in the channel, and a `BufWriter`, which flushes into its writer.
 */
const GUARDS = new Set([
  'Ref',
  'RefMut',
  'MutexGuard',
  'RwLockReadGuard',
  'RwLockWriteGuard',
  'Sender',
  'SyncSender',
  'Receiver',
  'BufWriter',
]);

const OWNING = new Set([
  ...GUARDS,
  'String',
  'Vec',
  'HashMap',
  'HashSet',
  'BTreeMap',
  'BTreeSet',
  'VecDeque',
  'BinaryHeap',
  'Box',
  'Rc',
  'Arc',
  'Weak',
]);
