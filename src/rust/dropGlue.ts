import { normalize } from './infer';
import { type AdtDef, childTypes, type ClosureType, type ImplDef, shallow, type Type } from './types';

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
  const runsDrop = t.def.builtin ? GUARDS.has(t.def.builtin) : runsDropImpl(t, dropImpls, new Set());
  return runsDrop || t.args.some((arg) => slots(arg).length > 0) ? [proj] : [];
}

/** The types of what a closure owns: the variables (or their parts) it captures by value. */
function valueCaptures(closure: ClosureType): Type[] {
  return (closure.captures ?? []).filter(({ mode }) => mode === 'value').map(({ type }) => type);
}

/** Whether dropping a program's ADT runs a `Drop` impl of the program: its own or one its fields hold, however deep. */
function runsDropImpl(t: Type & { kind: 'adt' }, dropImpls: ReadonlySet<AdtDef>, visited: Set<AdtDef>): boolean {
  if (dropImpls.has(t.def)) return true;
  if (visited.has(t.def)) return false;
  visited.add(t.def);
  return t.def.variants.some((variant) => variant.fields.some(({ type }) => holdsDropImpl(type, dropImpls, visited)));
}

/** Whether a field's type holds a value that runs a `Drop` impl of the program, through std's types (`Vec<D>`). */
function holdsDropImpl(type: Type, dropImpls: ReadonlySet<AdtDef>, visited: Set<AdtDef>): boolean {
  const t = normalize(shallow(type));
  if (t.kind === 'ref') return false;
  if (t.kind === 'adt' && !t.def.builtin) return runsDropImpl(t, dropImpls, visited);
  if (t.kind === 'adt' && GUARDS.has(t.def.builtin!)) return true;
  return childTypes(t).some((child) => holdsDropImpl(child, dropImpls, visited));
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
  if (OWNING.has(t.def.builtin ?? '') || dropImpls.has(t.def)) return true;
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
