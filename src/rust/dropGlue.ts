import { LIMITS } from '../interpreter/limits';
import { normalize } from './infer';
import { type AdtDef, childTypes, type ClosureType, type ImplDef, shallow, type Type, type TypeParam } from './types';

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
  return new DropLiveness(dropImpls).owns(t) ? [proj] : [];
}

/** The types of what a closure owns: the variables (or their parts) it captures by value. */
function valueCaptures(closure: ClosureType): Type[] {
  return (closure.captures ?? []).filter(({ mode }) => mode === 'value').map(({ type }) => type);
}

class DropLiveness {
  private remaining = 4096;
  private cycleVisits = 0;
  private readonly states = new Map<AdtDef, Map<string, boolean | 'active'>>();

  constructor(private readonly dropImpls: ReadonlySet<AdtDef>) {}

  owns(type: Type, params: ReadonlyMap<TypeParam, boolean> = new Map(), depth = 0): boolean {
    if (--this.remaining < 0 || depth >= LIMITS.maxCallDepth) return true;
    const t = normalize(shallow(type));
    if (t.kind === 'param') return params.get(t.param) ?? false;
    if (t.kind === 'ref' || t.kind === 'fn') return false;
    if (t.kind === 'opaque' || t.kind === 'dyn') return true;
    const inner = (part: Type): boolean => this.owns(part, params, depth + 1);
    if (t.kind === 'closure') return valueCaptures(t.closure).some(inner);
    if (t.kind === 'array' && t.len === 0) return false;
    if (t.kind !== 'adt') return childTypes(t).some(inner);
    // An unresolved associated type can own a destructor even if its type arguments only borrow.
    if (t.def.projection || this.dropImpls.has(t.def)) return true;
    if (t.def.builtin) return GUARDS.has(t.def.builtin) || t.args.some(inner);
    return this.ownsField(t.def, t.args.map(inner), depth + 1);
  }

  private ownsField(def: AdtDef, args: boolean[], depth: number): boolean {
    // Equal argument liveness gives the same answer, even when recursive fields nest their concrete types differently.
    const key = args.map(Number).join('');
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
    const live = def.variants.some((variant) => variant.fields.some((field) => this.owns(field.type, params, depth)));
    // A cycle may lead back to an ancestor whose other fields have yet to be visited.
    if (live || cycleVisits === this.cycleVisits) states.set(key, live);
    else states.delete(key);
    return live;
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
export function hasDropGlue(type: Type, dropImpls: ReadonlySet<AdtDef>, visited = new Set<AdtDef>()): boolean {
  const t = normalize(shallow(type));
  if (t.kind === 'dyn' || t.kind === 'opaque') return true;
  const inner = (part: Type): boolean => hasDropGlue(part, dropImpls, visited);
  if (t.kind === 'tuple' || t.kind === 'array') return childTypes(t).some(inner);
  if (t.kind === 'closure') return valueCaptures(t.closure).some(inner);
  if (t.kind !== 'adt') return false;
  if (t.def.projection || OWNING.has(t.def.builtin ?? '') || dropImpls.has(t.def)) return true;
  if (t.args.some(inner)) return true;
  // Only a program's type can hold itself through its fields; std's (`Option<Option<String>>`) are walked each time.
  if (t.def.builtin || visited.has(t.def)) return false;
  visited.add(t.def);
  return t.def.variants.some((variant) => variant.fields.some((field) => inner(field.type)));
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
