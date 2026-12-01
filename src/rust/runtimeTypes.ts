import { ExecutionLimitError, LIMITS } from '../interpreter/limits';
import { deepNormalize } from './infer';
import type { Frame } from './runtime';
import {
  constValueType,
  hasParams,
  isUnsafeFn,
  resolve,
  sameAutoTraits,
  shallow,
  type Subst,
  substitute,
  type TraitRef,
  type Type,
  type TypeParam,
} from './types';

/** A type that the compiler resolved, which the running frame completes when it mentions type parameters. */
export type RuntimeType = (frame: Frame) => Type;

/** Finalizes a type the checker inferred, applying literal defaults, and returns how to make it concrete when run. */
export function runtimeType(type: Type): RuntimeType {
  const resolved = deepNormalize(resolve(type, true));
  if (!hasParams(resolved)) return () => resolved;
  return (frame) => concreteType(resolved, frame.typeArgs);
}

export function concreteType(type: Type, typeArgs: ReadonlyMap<TypeParam, Type>): Type {
  if (typeArgs.size === 0) return type;
  return deepNormalize(substitute(type, typeArgs as Subst));
}

const typeIdentities = new WeakMap<object, number>();
let nextTypeIdentity = 0;

export function typeIdentity(definition: object): number {
  const existing = typeIdentities.get(definition);
  if (existing !== undefined) return existing;
  const identity = nextTypeIdentity++;
  typeIdentities.set(definition, identity);
  return identity;
}

/** A key that equal concrete types share, for caches of impl lookups. */
export function typeKey(type: Type): string {
  return typeShapeKey(type, typeKey);
}

/** Interns one level at a time so dispatch keys contain child IDs even for nested associated bindings. */
export class DispatchTypeIds {
  private readonly byType = new WeakMap<Type, string>();
  private readonly shapes = new Map<string, string>();

  constructor(private readonly spend: () => void) {}

  id(type: Type, depth = 0): string {
    const t = shallow(type);
    const existing = this.byType.get(t);
    if (depth > 0 || existing === undefined) this.spend();
    if (existing !== undefined) return existing;
    if (depth >= LIMITS.maxCallDepth) throw new ExecutionLimitError('operations');
    const childId = (child: Type): string => this.id(child, depth + 1);
    const hidden = t.kind === 'opaque' ? t.opaque.hidden : undefined;
    const id = hidden ? childId(hidden) : this.intern(typeShapeKey(t, childId));
    this.byType.set(t, id);
    return id;
  }

  private intern(shape: string): string {
    const known = this.shapes.get(shape);
    if (known !== undefined) return known;
    const id = String(this.shapes.size);
    this.shapes.set(shape, id);
    return id;
  }
}

export function typeShapeKey(type: Type, child: (type: Type) => string): string {
  const t = shallow(type);
  switch (t.kind) {
    case 'int':
    case 'float': {
      return t.name;
    }
    case 'tuple': {
      return `(${t.elems.map(child).join(',')})`;
    }
    case 'array': {
      return `[${child(t.elem)};${t.len}]`;
    }
    case 'slice': {
      return `[${child(t.elem)}]`;
    }
    case 'ref': {
      return `&${t.mutable ? 'mut ' : ''}${child(t.target)}`;
    }
    case 'adt': {
      return `${t.def.path}#${typeIdentity(t.def)}<${t.args.map(child).join(',')}>`;
    }
    case 'param': {
      return `P${t.param.id}`;
    }
    case 'dyn': {
      return dynTypeKey(t, child);
    }
    case 'fn': {
      return functionTypeKey(t, child);
    }
    case 'closure': {
      return `closure${t.closure.id}`;
    }
    case 'opaque': {
      return t.opaque.hidden ? child(t.opaque.hidden) : `opaque${t.opaque.id}`;
    }
    case 'var': {
      return '_';
    }
    default: {
      return t.kind;
    }
  }
}

function functionTypeKey(t: Type & { kind: 'fn' }, child: (type: Type) => string): string {
  const item = t.item ? `item${typeIdentity(t.item)}:` : '';
  return item + (isUnsafeFn(t) ? 'unsafe ' : '') + signatureKey(t, child);
}

function dynTypeKey(t: Type & { kind: 'dyn' }, child: (type: Type) => string): string {
  const ref = t.trait;
  const auto = (t.autoTraits ?? []).map(typeIdentity).toSorted((a, b) => a - b);
  const item = ref.item ? `Item=${child(ref.item)}` : '';
  const signature = ref.fnSig ? signatureKey(ref.fnSig, child) : '';
  const bindings = [...(ref.assoc ?? [])]
    .toSorted(([a], [b]) => a.localeCompare(b))
    .map(([name, type]) => {
      const value = child(type);
      return `${name.length}:${name}${value.length}:${value}`;
    })
    .join('');
  return `dyn ${ref.trait.path}#${typeIdentity(ref.trait)}<${ref.args.map(child).join(',')}|${item}|${signature}|${bindings}>+${auto.join(',')}`;
}

function signatureKey(signature: { params: Type[]; ret: Type }, child: (type: Type) => string): string {
  return `fn(${signature.params.map(child).join(',')})->${child(signature.ret)}`;
}

// code-gauge-allow functionNcss -- One case per kind of type.
export function matchConcrete(
  pattern: Type,
  concrete: Type,
  params: ReadonlySet<TypeParam>,
  subst: Map<TypeParam, Type>
): boolean {
  const p = shallow(pattern);
  const c = shallow(concrete);
  if (p.kind === 'param' && params.has(p.param)) {
    const bound = subst.get(p.param);
    if (bound) return typeKey(bound) === typeKey(c);
    subst.set(p.param, c);
    return true;
  }
  if (c.kind === 'opaque' && c.opaque.hidden) return matchConcrete(p, c.opaque.hidden, params, subst);
  if (p.kind !== c.kind) return false;
  const match = (a: Type, b: Type): boolean => matchConcrete(a, b, params, subst);
  switch (p.kind) {
    case 'int':
    case 'float': {
      return p.name === (c as typeof p).name;
    }
    case 'tuple': {
      return matchTypeList(p.elems, (c as typeof p).elems, match);
    }
    case 'array': {
      return matchArray(p, c as typeof p, match);
    }
    case 'slice': {
      return matchConcrete(p.elem, (c as typeof p).elem, params, subst);
    }
    case 'ref': {
      const other = c as typeof p;
      return p.mutable === other.mutable && matchConcrete(p.target, other.target, params, subst);
    }
    case 'adt': {
      const other = c as typeof p;
      return p.def === other.def && matchTypeList(p.args, other.args, match);
    }
    case 'param': {
      return p.param === (c as typeof p).param;
    }
    case 'dyn': {
      const other = c as typeof p;
      return sameAutoTraits(p, other) && matchTraitRef(p.trait, other.trait, match);
    }
    case 'fn': {
      const other = c as typeof p;
      return p.item === other.item && isUnsafeFn(p) === isUnsafeFn(other) && matchSignature(p, other, match);
    }
    case 'closure': {
      return p.closure.id === (c as typeof p).closure.id;
    }
    default: {
      return true;
    }
  }
}

function matchArray(
  a: Type & { kind: 'array' },
  b: Type & { kind: 'array' },
  match: (a: Type, b: Type) => boolean
): boolean {
  const lengthMatches =
    a.lenType || b.lenType
      ? match(a.lenType ?? constValueType(a.len), b.lenType ?? constValueType(b.len))
      : a.len === b.len;
  return lengthMatches && match(a.elem, b.elem);
}

function matchTraitRef(a: TraitRef, b: TraitRef, match: (a: Type, b: Type) => boolean): boolean {
  if (a.trait !== b.trait || !matchTypeList(a.args, b.args, match)) return false;
  if ((a.assoc?.size ?? 0) !== (b.assoc?.size ?? 0)) return false;
  for (const [name, type] of a.assoc ?? []) {
    const other = b.assoc?.get(name);
    if (!other || !match(type, other)) return false;
  }
  if (a.item && b.item ? !match(a.item, b.item) : a.item !== b.item) return false;
  return a.fnSig && b.fnSig ? matchSignature(a.fnSig, b.fnSig, match) : a.fnSig === b.fnSig;
}

function matchSignature(
  a: { params: Type[]; ret: Type },
  b: { params: Type[]; ret: Type },
  match: (a: Type, b: Type) => boolean
): boolean {
  return matchTypeList(a.params, b.params, match) && match(a.ret, b.ret);
}

function matchTypeList(a: Type[], b: Type[], match: (a: Type, b: Type) => boolean): boolean {
  return a.length === b.length && a.every((type, index) => match(type, b[index]));
}
