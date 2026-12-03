import { ExecutionLimitError, LIMITS } from '../../interpreter/limits';
import type { Span } from '../ast';
import { DEFAULT_ENTRY_SIZE } from '../capacity';
import type { CallSupport } from '../compiler';
import { normalize } from '../infer';
import { fieldTypes } from '../interpreter';
import type { Module } from '../items';
import { UnsupportedAtRun, UnsupportedTypeLayout } from '../runtime';
import { type AdtDef, type IntName, type OpaqueType, shallow, type Type } from '../types';
import { type NativeContext, unsupportedAtRun } from './support';

/**
 * A type's size and alignment as rustc lays it out on a 64-bit target, with its largest niche: the invalid values of
 * one of its scalars, which an enum around it may use for its other variants instead of a tag (`Option<bool>` is one
 * byte). Fields go in the order rustc gives them: by descending alignment in a struct, so that only the end pads, and
 * by ascending alignment after an enum's tag.
 */
export interface Layout {
  size: number;
  align: number;
  niche?: Niche;
}

interface Niche {
  /** The size in bytes of the scalar that has the niche. */
  size: number;
  /** How many invalid values the scalar has. */
  available: bigint;
}

const POINTER: Layout = { size: 8, align: 8, niche: { size: 8, available: 1n } };
const BOOL_LAYOUT: Layout = { size: 1, align: 1, niche: { size: 1, available: 254n } };
const FAT_POINTER: Layout = { size: 16, align: 8, niche: { size: 8, available: 1n } };
/** `RawVec`'s capacity is at most `isize::MAX`, which leaves the values above it as a niche of `Vec` and `String`. */
const CAPACITY_NICHE: Niche = { size: 8, available: 2n ** 63n };

const POINTER_BUILTINS = new Set(['Box', 'Rc', 'Arc', 'Weak', 'ConstPtr', 'MutPtr']);

const VEC_LAYOUT: Layout = { size: 24, align: 8, niche: CAPACITY_NICHE };
const JOIN_HANDLE_LAYOUT: Layout = { size: 24, align: 8, niche: { size: 8, available: 1n } };

const COLLECTION_LAYOUTS: Partial<Record<string, Layout>> = {
  String: VEC_LAYOUT,
  Vec: VEC_LAYOUT,
  BinaryHeap: VEC_LAYOUT,
  VecDeque: { size: 32, align: 8, niche: CAPACITY_NICHE },
  HashMap: { size: 48, align: 8, niche: { size: 8, available: 1n } },
  HashSet: { size: 48, align: 8, niche: { size: 8, available: 1n } },
  BTreeMap: { size: 24, align: 8 },
  BTreeSet: { size: 24, align: 8 },
};

/**
 * The layouts of std types whose declarations hide their storage (`Duration { inner: () }`), as rustc 1.99.1 lays them
 * out on a 64-bit target; a size of 0 would make them zero-sized, which sorting and the like skip.
 */
const OPAQUE_LAYOUTS: Partial<Record<string, Layout>> = {
  // `secs: u64` and `nanos: u32`, whose values past 999_999_999 are a niche.
  Duration: { size: 16, align: 8, niche: { size: 4, available: 2n ** 32n - 1_000_000_000n } },
  PathBuf: VEC_LAYOUT,
  Stdin: POINTER,
  Stdout: POINTER,
  Stderr: POINTER,
  StdoutLock: POINTER,
  StderrLock: POINTER,
  StdinLock: structLayout([POINTER, BOOL_LAYOUT]),
  File: { size: 4, align: 4, niche: { size: 4, available: 1n } },
  JoinHandle: JOIN_HANDLE_LAYOUT,
  ScopedJoinHandle: JOIN_HANDLE_LAYOUT,
  // The channel's flavor (array, list, zero) is a tag, whose other values are a niche.
  Sender: { size: 16, align: 8, niche: { size: 8, available: 2n ** 64n - 3n } },
  Receiver: { size: 16, align: 8, niche: { size: 8, available: 2n ** 64n - 3n } },
  Thread: { size: 8, align: 8, niche: { size: 8, available: 1n } },
  // A lazily allocated condition variable and the address of its mutex.
  Condvar: { size: 16, align: 8 },
  Instant: { size: 16, align: 8 },
  Waker: structLayout([scalar(8), POINTER]),
};

export interface LayoutContext {
  span: Span;
  interp: Pick<CallSupport, 'resolveOpaqueImplementation'>;
  runtime: Pick<NativeContext['runtime'], 'spend'>;
}

export function sizeOf(type: Type, ctx?: LayoutContext): number {
  return layoutOf(type, undefined, ctx).size;
}

/**
 * The entry size an empty hash table needs, which decides only whether entries fit in a byte: an entry of a type whose
 * layout the interpreter does not model (`fs::Metadata`) is larger, as the table's default size is.
 */
export function emptyTableEntrySize(type: Type, ctx?: LayoutContext): number {
  try {
    return sizeOf(type, ctx);
  } catch (error) {
    if (error instanceof UnsupportedTypeLayout) return DEFAULT_ENTRY_SIZE;
    throw error;
  }
}

const NATIVE_WRAPPER_MODULES = new Set([
  'std::cell',
  'std::ffi',
  'std::fs',
  'std::future',
  'std::path',
  'std::pin',
  'std::rc',
  'std::sync',
  'std::sync::mpsc',
  'std::task',
  'std::thread',
  'std::time',
]);
const NATIVE_IO_WRAPPERS = new Set(['Stdin', 'StdinLock', 'BufReader', 'BufWriter']);
const UNMODELED_INLINE_LAYOUTS = new Set(['AsyncFuture', 'IoError', 'Metadata', 'OpenOptions']);

function hasPrivateNativeLayout(def: AdtDef): boolean {
  const module = def.module as Module | undefined;
  if (!module?.isStd || def.kind !== 'struct') return false;
  return NATIVE_WRAPPER_MODULES.has(module.path) || (module.path === 'std::io' && NATIVE_IO_WRAPPERS.has(def.name));
}

export function checkedSizeOf(type: Type, ctx: NativeContext): number {
  return layoutOf(
    type,
    (def) => {
      if (def && hasPrivateNativeLayout(def)) unsupportedAtRun(ctx, `${def.name} を含む型の大きさ（size_of）`);
      if (def?.isUnion) unsupportedAtRun(ctx, 'union を含む型の大きさ（size_of）');
      if (def?.explicitEnumTag) unsupportedAtRun(ctx, '#[repr] で配置を変えた型の大きさ（size_of）');
    },
    ctx
  ).size;
}

export function isZeroSized(type: Type, ctx: NativeContext): boolean {
  const layout = layoutOf(
    type,
    (def) => {
      // An explicit discriminant occupies storage even on a single fieldless variant. Its width cannot affect zero size.
      if (def?.explicitEnumTag || def?.builtin === 'AsyncFuture') return scalar(1);
    },
    ctx
  );
  return layout.size === 0;
}

export function layoutOf(type: Type, check?: (def?: AdtDef) => Layout | void, ctx?: LayoutContext): Layout {
  return readLayout(type, { check, ctx });
}

interface LayoutInquiry {
  check?: (def?: AdtDef) => Layout | void;
  ctx?: LayoutContext;
  revealing?: Set<OpaqueType>;
}

// code-gauge-allow functionNcss -- Each inline type representation has one case.
function readLayout(type: Type, inquiry: LayoutInquiry, depth = 0): Layout {
  if (depth >= LIMITS.maxCallDepth) throw new ExecutionLimitError('operations');
  inquiry.ctx?.runtime.spend();
  const fieldLayout = (field: Type): Layout => readLayout(field, inquiry, depth + 1);
  const t = normalize(shallow(type));
  const known = inquiry.check?.(t.kind === 'adt' ? t.def : undefined);
  if (known) return known;
  switch (t.kind) {
    case 'int': {
      return scalar(intBytes(t.name));
    }
    case 'float': {
      return scalar(t.name === 'f32' ? 4 : 8);
    }
    case 'bool': {
      return BOOL_LAYOUT;
    }
    case 'char': {
      return { size: 4, align: 4, niche: { size: 4, available: 2n ** 32n - 0x11_00_00n } };
    }
    case 'ref': {
      return pointerTo(t.target);
    }
    case 'fn': {
      return t.item ? { size: 0, align: 1 } : POINTER;
    }
    case 'closure': {
      return structLayout(
        (t.closure.captures ?? []).map(({ type, mode }) => (mode === 'value' ? fieldLayout(type) : pointerTo(type)))
      );
    }
    case 'array': {
      const elem = fieldLayout(t.elem);
      return { size: elem.size * t.len, align: elem.align, niche: t.len > 0 ? elem.niche : undefined };
    }
    case 'tuple': {
      return tupleLayout(t.elems.map(fieldLayout)).layout;
    }
    case 'adt': {
      return inlineAdtLayout(t.def, t.args, fieldLayout, inquiry.ctx?.span);
    }
    case 'opaque': {
      return opaqueLayout(t.opaque, inquiry, fieldLayout);
    }
    default: {
      return { size: 0, align: 1 };
    }
  }
}

function opaqueLayout(opaque: OpaqueType, inquiry: LayoutInquiry, fieldLayout: (type: Type) => Layout): Layout {
  const revealing = (inquiry.revealing ??= new Set());
  const hidden = revealing.has(opaque)
    ? undefined
    : (inquiry.ctx?.interp.resolveOpaqueImplementation(opaque) ?? opaque.hidden);
  if (!hidden) {
    throw new UnsupportedTypeLayout(
      'impl Trait で隠された型の大きさが必要な操作は、この採点環境では使えません。',
      inquiry.ctx?.span ?? { row: 0, col: 1 }
    );
  }
  revealing.add(opaque);
  try {
    return fieldLayout(hidden);
  } finally {
    revealing.delete(opaque);
  }
}

function inlineAdtLayout(def: AdtDef, args: Type[], fieldLayout: (type: Type) => Layout, span?: Span): Layout {
  if (UNMODELED_INLINE_LAYOUTS.has(def.builtin ?? '')) {
    const name = def.builtin === 'AsyncFuture' ? 'async ブロックや async 関数で作った Future' : def.name;
    throw new UnsupportedTypeLayout(`${name} の大きさが必要な操作は、この採点環境では使えません。`, span ?? def.span);
  }
  return builtinLayout(def.builtin, args, fieldLayout) ?? adtLayout(def, args, fieldLayout);
}

export function builtinLayout(
  builtin: string | undefined,
  args: Type[],
  fieldLayout: (type: Type) => Layout = layoutOf
): Layout | undefined {
  const fixed = COLLECTION_LAYOUTS[builtin as string] ?? OPAQUE_LAYOUTS[builtin as string];
  if (fixed) return fixed;
  if (builtin === 'Pin') return fieldLayout(args[0]);
  if (builtin === 'BufReader' || builtin === 'BufWriter') return bufferedLayout(builtin, fieldLayout(args[0]));
  if (POINTER_BUILTINS.has(builtin as string))
    return pointerTo(args[0], builtin === 'ConstPtr' || builtin === 'MutPtr');
  const guard = guardLayout(builtin, args[0], fieldLayout);
  if (guard) return guard;
  // A `Cell` is its value without the value's niche, a `RefCell` its borrow count (an `isize`) and then the value,
  // whose niche it hides too.
  if (builtin === 'Cell' || builtin === 'RefCell') {
    const { size, align } = fieldLayout(args[0]);
    return builtin === 'Cell' ? { size, align } : structLayout([scalar(8), { size, align }]);
  }
  // A `Mutex` or `RwLock` is its lock word, its poison flag and its value, none of which has a niche, as macOS has them.
  if (builtin === 'Mutex' || builtin === 'RwLock') {
    const { size, align } = fieldLayout(args[0]);
    return structLayout([scalar(8), scalar(1), { size, align }]);
  }
  // std's holds `start`, `end`, and `exhausted: bool`.
  if (builtin === 'RangeInclusive') {
    const bound = fieldLayout(args[0]);
    return structLayout([bound, bound, fieldLayout({ kind: 'bool' })]);
  }
  return undefined;
}

function bufferedLayout(builtin: 'BufReader' | 'BufWriter', inner: Layout): Layout {
  if (builtin === 'BufWriter') return structLayout([VEC_LAYOUT, BOOL_LAYOUT, inner]);
  const buffer = structLayout([FAT_POINTER, scalar(8), scalar(8), BOOL_LAYOUT]);
  return structLayout([buffer, inner]);
}

function guardLayout(
  builtin: string | undefined,
  target: Type,
  fieldLayout: (type: Type) => Layout
): Layout | undefined {
  if (builtin === 'Ref' || builtin === 'RefMut' || builtin === 'RwLockReadGuard')
    return structLayout([pointerTo(target), POINTER]);
  if (builtin === 'MutexGuard' || builtin === 'RwLockWriteGuard')
    return structLayout([pointerTo(target), fieldLayout({ kind: 'bool' })]);
  return undefined;
}

function intBytes(name: IntName): number {
  return name === 'isize' || name === 'usize' ? 8 : Number(name.slice(1)) / 8;
}

function scalar(size: number): Layout {
  return { size, align: size };
}

function pointerTo(target: Type, nullable = false): Layout {
  const t = metadataTail(target, 0, new Map());
  // Dynamic metadata is a non-null vtable even when a raw pointer's data address is null.
  if (t.kind === 'dyn') return FAT_POINTER;
  const layout = t.kind === 'str' || t.kind === 'slice' ? FAT_POINTER : POINTER;
  return nullable ? { size: layout.size, align: layout.align } : layout;
}

const UNSIZED_VALUE_WRAPPERS = new Set(['Cell', 'RefCell', 'Mutex', 'RwLock']);

function metadataTail(target: Type, depth: number, tails: Map<AdtDef, Type>): Type {
  if (depth >= LIMITS.maxCallDepth) throw new ExecutionLimitError('operations');
  const t = normalize(shallow(target));
  if (t.kind === 'tuple') {
    const tail = t.elems.at(-1);
    return tail ? metadataTail(tail, depth + 1, tails) : t;
  }
  if (t.kind !== 'adt' || t.def.kind !== 'struct') return t;
  if (UNSIZED_VALUE_WRAPPERS.has(t.def.builtin ?? '')) return metadataTail(t.args[0], depth + 1, tails);
  const field = t.def.variants[0]?.fields.at(-1);
  if (!field) return t;
  let tail = tails.get(t.def);
  if (!tail) {
    tail = metadataTail(field.type, depth + 1, tails);
    tails.set(t.def, tail);
  }
  if (tail.kind !== 'param') return tail;
  const argument = t.args[t.def.params.indexOf(tail.param)];
  return argument ? metadataTail(argument, depth + 1, tails) : tail;
}

function adtLayout(def: AdtDef, args: Type[], fieldLayout: (type: Type) => Layout): Layout {
  if (def.explicitEnumTag) {
    if (def.explicitEnumTag !== 'C' && def.variants.every((variant) => variant.fields.length === 0))
      return taggedLayout(def, [], intBytes(def.explicitEnumTag));
    throw new UnsupportedAtRun(
      `#[repr] で配置を変えた ${def.name} の大きさが必要な操作は、この採点環境では使えません。`,
      def.span
    );
  }
  const variants = def.variants.map((_, index) => fieldTypes(def, args, index).map(fieldLayout));
  if (def.isUnion) return unionLayout(variants[0] ?? []);
  if (def.kind === 'struct' && def.isReprC) return reprCLayout(variants[0] ?? []).layout;
  if (def.kind === 'struct' || variants.length === 1) return structLayout(variants[0] ?? []);
  if (variants.length === 0) return { size: 0, align: 1 };
  const tagged = taggedLayout(def, variants);
  const nicheFilling = nicheFillingLayout(variants.map((fields) => structLayout(fields)));
  if (!nicheFilling) return tagged;
  // rustc keeps the tag unless the niche makes the enum smaller, or as small with more invalid values left.
  const nicheIsLarger = (nicheFilling.niche?.available ?? 0n) > (tagged.niche?.available ?? 0n);
  return nicheFilling.size < tagged.size || (nicheFilling.size === tagged.size && nicheIsLarger)
    ? nicheFilling
    : tagged;
}

function unionLayout(fields: Layout[]): Layout {
  let size = 0;
  let align = 1;
  for (const field of fields) {
    size = Math.max(size, field.size);
    align = Math.max(align, field.align);
  }
  return { size: alignUp(size, align), align };
}

/** Fields in descending alignment: none pads but the end, and the struct's niche is its fields' largest. */
function structLayout(fields: Layout[]): Layout {
  const align = Math.max(1, ...fields.map((field) => field.align));
  const size = alignUp(
    fields.reduce((sum, field) => sum + field.size, 0),
    align
  );
  return { size, align, niche: largestNiche(fields.map((field) => field.niche)) };
}

/**
 * A tuple's elements by descending alignment, except the last, which rustc keeps last because a tuple's last element
 * may be unsized: `(u8, u16)` has its `u8` at 0 and its `u16` at 2.
 */
export function tupleLayout(fields: Layout[]): { layout: Layout; offsets: number[] } {
  const order = [...fields.keys()];
  const last = order.pop();
  order.sort((a, b) => fields[b].align - fields[a].align);
  if (last !== undefined) order.push(last);
  const { layout, offsets } = reprCLayout(order.map((index) => fields[index]));
  return { layout, offsets: fields.map((_, index) => offsets[order.indexOf(index)]) };
}

/** Fields in declaration order, each at the next offset its alignment allows, as `#[repr(C)]` lays them out. */
export function reprCLayout(fields: Layout[]): { layout: Layout; offsets: number[] } {
  const align = Math.max(1, ...fields.map((field) => field.align));
  const offsets: number[] = [];
  let offset = 0;
  for (const field of fields) {
    offset = alignUp(offset, field.align);
    offsets.push(offset);
    offset += field.size;
  }
  const niche = largestNiche(fields.map((field) => field.niche));
  return { layout: { size: alignUp(offset, align), align, niche }, offsets };
}

/** A tag of the smallest integer that holds the discriminants, then each variant's fields by ascending alignment. */
function taggedLayout(def: AdtDef, variants: Layout[][], explicitSize?: number): Layout {
  let min = def.variants[0]?.discriminant ?? 0n;
  let max = min;
  for (const { discriminant } of def.variants) {
    if (discriminant < min) min = discriminant;
    if (discriminant > max) max = discriminant;
  }
  const tagSize = explicitSize ?? [1, 2, 4, 8].find((bytes) => fitsInt(min, max, bytes)) ?? 16;
  let align = tagSize;
  let size = tagSize;
  for (const fields of variants) {
    let offset = tagSize;
    for (const field of fields.toSorted((a, b) => a.align - b.align))
      offset = alignUp(offset, field.align) + field.size;
    size = Math.max(size, offset);
    align = Math.max(align, ...fields.map((field) => field.align));
  }
  const tagValues = 2n ** BigInt(8 * tagSize);
  const available = unusedTagRange(def, tagValues, min, max);
  return { size: alignUp(size, align), align, niche: { size: tagSize, available } };
}

function unusedTagRange(def: AdtDef, tagValues: bigint, min: bigint, max: bigint): bigint {
  const span = max - min + 1n;
  let largest = tagValues - span;
  if (largest >= span - BigInt(def.variants.length)) return largest;
  const sorted = def.variants.map((v) => v.discriminant).toSorted((a, b) => (a < b ? -1 : a > b ? 1 : 0));
  for (let i = 1; i < sorted.length; i++) {
    const gap = sorted[i] - sorted[i - 1] - 1n;
    if (gap > largest) largest = gap;
  }
  return largest;
}

function fitsInt(min: bigint, max: bigint, bytes: number): boolean {
  const bits = BigInt(8 * bytes);
  return min < 0n ? min >= -(2n ** (bits - 1n)) && max < 2n ** (bits - 1n) : max < 2n ** bits;
}

/**
 * The other variants in the niche of the largest one (the last of the largest), as rustc places them when its niche
 * has values for all of them and each fits beside the niche: before it or after it.
 */
function nicheFillingLayout(variants: Layout[]): Layout | undefined {
  let largest = 0;
  for (const [index, variant] of variants.entries()) if (variant.size >= variants[largest].size) largest = index;
  const others = variants.flatMap((_, index) => (index === largest ? [] : [index]));
  const count = BigInt(Math.max(...others) - Math.min(...others) + 1);
  const { niche } = variants[largest];
  if (!niche || niche.available < count) return undefined;
  const align = Math.max(...variants.map((variant) => variant.align));
  const size = alignUp(variants[largest].size, align);
  const fits = others.every((index) => {
    const variant = variants[index];
    const fitsBefore = variant.size <= variants[largest].size - niche.size;
    return fitsBefore || alignUp(niche.size, variant.align) + variant.size <= size;
  });
  return fits ? { size, align, niche: { size: niche.size, available: niche.available - count } } : undefined;
}

function largestNiche(niches: (Niche | undefined)[]): Niche | undefined {
  let largest: Niche | undefined;
  for (const niche of niches) if (niche && (!largest || niche.available > largest.available)) largest = niche;
  return largest;
}

function alignUp(offset: number, align: number): number {
  return Math.ceil(offset / align) * align;
}
