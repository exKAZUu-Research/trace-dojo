// code-gauge-allow-file fileNcss -- Pattern lowering, specialization and witnesses share the private pattern representation.
import { type ExecutionBudget, ExecutionLimitError } from '../interpreter/limits';
import type { Annotations } from './annotations';
import type { Expr, Pattern } from './ast';
import type { Known } from './constLint';
import { escapeDebug } from './fmt';
import { normalize } from './infer';
import {
  type AdtDef,
  intMax,
  intMin,
  type IntName,
  isSigned,
  shallow,
  stripRefs,
  substitute,
  type Type,
} from './types';

/**
 * A pattern reduced to what decides matching: a constructor with subpatterns, or anything (a wildcard or binding).
 * Literals of types with infinitely many values are constructors that never cover their type.
 */
type Pat =
  | { kind: 'any' }
  | { kind: 'ctor'; ctor: string; args: Pat[] }
  | { kind: 'or'; alts: Pat[] }
  /** The integers or `char` code points from `lo` to `hi`, both included. */
  | { kind: 'range'; lo: bigint; hi: bigint }
  /** A slice pattern: its leading and trailing elements, with a `..` between them when `variable`. */
  | { kind: 'slice'; prefix: Pat[]; suffix: Pat[]; variable: boolean };

const ANY: Pat = { kind: 'any' };
const MAX_SEARCH_DEPTH = 1000;
const EMPTY_RANGE: Pat = { kind: 'ctor', ctor: 'empty', args: [] };

/** Lowers a checked pattern, using the paths the checker resolved to tell variants from bindings. */
// code-gauge-allow functionCognitiveComplexity -- One case per kind of pattern or type.
// code-gauge-allow functionNcss -- One case per kind of pattern or type.
export function lowerPattern(pattern: Pattern, annotations: Annotations, budget: ExecutionBudget): Pat {
  switch (pattern.kind) {
    case 'wild': {
      return ANY;
    }
    case 'binding': {
      const res = annotations.paths.get(pattern);
      if (res?.kind === 'ctor') return { kind: 'ctor', ctor: `v${res.variant}`, args: [] };
      if (res?.kind === 'const') return lowerConstPattern(pattern, annotations, budget);
      return pattern.sub ? lowerPattern(pattern.sub, annotations, budget) : ANY;
    }
    case 'lit': {
      return lowerLiteral(pattern.expr, budget);
    }
    case 'range': {
      return lowerRange(pattern, annotations);
    }
    case 'slice': {
      return lowerSlice(pattern, annotations, budget);
    }
    case 'rest': {
      return ANY;
    }
    case 'tuple': {
      return {
        kind: 'ctor',
        ctor: 'tuple',
        args: pattern.elems.map((elem) => lowerPattern(elem, annotations, budget)),
      };
    }
    case 'tupleStruct': {
      const res = annotations.paths.get(pattern);
      const variant = res?.kind === 'ctor' ? res.variant : 0;
      return {
        kind: 'ctor',
        ctor: `v${variant}`,
        args: pattern.elems.map((elem) => lowerPattern(elem, annotations, budget)),
      };
    }
    case 'struct': {
      const res = annotations.paths.get(pattern);
      if (res?.kind !== 'ctor') return ANY;
      const variant = res.def.variants[res.variant];
      const args = variant.fields.map((field) => {
        const sub = pattern.fields.find((f) => f.name === field.name);
        return sub ? lowerPattern(sub.pattern, annotations, budget) : ANY;
      });
      return { kind: 'ctor', ctor: `v${res.variant}`, args };
    }
    case 'path': {
      const res = annotations.paths.get(pattern);
      if (res?.kind === 'ctor') return { kind: 'ctor', ctor: `v${res.variant}`, args: [] };
      return res?.kind === 'const' || res?.kind === 'builtinConst'
        ? lowerConstPattern(pattern, annotations, budget)
        : ANY;
    }
    case 'ref': {
      // References are transparent: types are matched through them.
      return lowerPattern(pattern.pattern, annotations, budget);
    }
    case 'or': {
      return { kind: 'or', alts: pattern.alternatives.map((alt) => lowerPattern(alt, annotations, budget)) };
    }
  }
}

function lowerLiteral(expr: Expr, budget: ExecutionBudget): Pat {
  if (expr.kind === 'bool') return { kind: 'ctor', ctor: String(expr.value), args: [] };
  if (expr.kind === 'int') return { kind: 'range', lo: expr.value, hi: expr.value };
  if (expr.kind === 'char') return pointRange(expr.value);
  if (expr.kind === 'ref') {
    const bytes = expr.operand;
    if (bytes.kind === 'array') {
      budget.spend(bytes.elems.length);
      return {
        kind: 'slice',
        prefix: bytes.elems.map((byte) => lowerLiteral(byte, budget)),
        suffix: [],
        variable: false,
      };
    }
    if (bytes.kind === 'arrayRepeat' && bytes.count.kind === 'int' && bytes.count.value === 0n) {
      return { kind: 'slice', prefix: [], suffix: [], variable: false };
    }
  }
  const value = expr.kind === 'float' || expr.kind === 'str' ? String(expr.value) : '';
  return { kind: 'ctor', ctor: `lit:${value}`, args: [] };
}

/** A constant in a pattern (`MAX`, `u8::MAX`); a `char` one is a code point of the ranges a `char` match splits. */
function lowerConstPattern(pattern: Pattern, annotations: Annotations, budget: ExecutionBudget): Pat {
  return lowerConstantValue(annotations.constPatterns.get(pattern), pattern.ty, budget);
}

function pointRange(char: string): Pat {
  const code = BigInt(char.codePointAt(0) ?? 0);
  return { kind: 'range', lo: code, hi: code };
}

/** A range pattern over integers or `char`s, or the constructor of a float range, which never covers its type. */
function lowerRange(pattern: Extract<Pattern, { kind: 'range' }>, annotations: Annotations): Pat {
  const type = normalize(shallow(pattern.ty ?? { kind: 'tuple', elems: [] }));
  const domain = rangeDomain(type);
  if (!domain) return { kind: 'ctor', ctor: `range:${pattern.span.row}:${pattern.span.col}`, args: [] };
  const lo = pattern.start ? endValue(pattern.start, annotations) : domain[0][0];
  let hi = pattern.end ? endValue(pattern.end, annotations) : (domain.at(-1) as [bigint, bigint])[1];
  if (lo === undefined || hi === undefined) return { kind: 'ctor', ctor: 'const', args: [] };
  if (pattern.end && !pattern.inclusive) hi -= 1n;
  return lo > hi ? EMPTY_RANGE : { kind: 'range', lo, hi };
}

export function endValue(end: Pattern, annotations: Annotations): bigint | undefined {
  if (end.kind === 'lit') {
    if (end.expr.kind === 'int') return end.expr.value;
    if (end.expr.kind === 'char') return BigInt(end.expr.value.codePointAt(0) ?? 0);
    return undefined;
  }
  const value = annotations.constPatterns.get(end);
  if (typeof value === 'bigint') return value;
  if (typeof value === 'string' && /^.$/su.test(value)) return BigInt(value.codePointAt(0) ?? 0);
  return undefined;
}

function lowerSlice(
  pattern: Extract<Pattern, { kind: 'slice' }>,
  annotations: Annotations,
  budget: ExecutionBudget
): Pat {
  const elems = pattern.elems.map((elem) => lowerPattern(elem, annotations, budget));
  const rest = pattern.restIndex;
  if (rest === undefined) return { kind: 'slice', prefix: elems, suffix: [], variable: false };
  const prefix = elems.slice(0, rest);
  const suffix = elems.slice(rest + 1);
  return { kind: 'slice', prefix, suffix, variable: true };
}

/**
 * The values of an integer type or of `char`, as disjoint ranges in order, or undefined for other types. `usize` and
 * `isize` reach one past their `MAX` (and `isize` one below its `MIN`), as rustc treats their ends as open, so only a
 * range pattern without that end covers it.
 */
function rangeDomain(type: Type): [bigint, bigint][] | undefined {
  let t = normalize(shallow(type));
  while (t.kind === 'ref') t = normalize(shallow(t.target));
  if (t.kind === 'int') {
    const [min, max] = [intMin(t.name), intMax(t.name)];
    return [isPointerSized(t.name) ? [min === 0n ? 0n : min - 1n, max + 1n] : [min, max]];
  }
  if (t.kind === 'char') {
    return [
      [0n, 0xd7_ffn],
      [0xe0_00n, 0x10_ff_ffn],
    ];
  }
  return undefined;
}

function lowerConstantValue(value: Known | undefined, type: Type | undefined, budget: ExecutionBudget): Pat {
  const t = type && stripRefs(normalize(shallow(type)));
  if (t?.kind === 'char' && typeof value === 'string') return pointRange(value);
  if (typeof value === 'bigint') return { kind: 'range', lo: value, hi: value };
  if (typeof value === 'object' && value.ctor) {
    return lowerConstantFields(value.fields, value.ctor, t, budget);
  }
  const ctor =
    typeof value === 'boolean'
      ? String(value)
      : value === undefined || typeof value === 'object'
        ? 'const'
        : `lit:${value}`;
  return { kind: 'ctor', ctor, args: [] };
}

function lowerConstantFields(
  fields: Map<string, Known | undefined>,
  ctor: string,
  t: Type | undefined,
  budget: ExecutionBudget
): Pat {
  budget.spend(fields.size + 1);
  if (t?.kind === 'array' || t?.kind === 'slice') {
    const prefix = Array.from(fields.values(), (item) => lowerConstantValue(item, t.elem, budget));
    return { kind: 'slice', prefix, suffix: [], variable: false };
  }
  const types = constantFieldTypes(t, ctor);
  const args = Array.from(fields.values(), (item, index) => lowerConstantValue(item, types[index], budget));
  return { kind: 'ctor', ctor, args };
}

function constantFieldTypes(type: Type | undefined, ctor: string): Type[] {
  if (type?.kind === 'tuple') return type.elems;
  if (type?.kind !== 'adt') return [];
  const fields = type.def.variants[Number(ctor.slice(1))]?.fields ?? [];
  const subst = new Map(type.def.params.map((param, index) => [param, type.args[index]]));
  return fields.map((field) => substitute(field.type, subst));
}

/**
 * The constructors of a type and their arities, or undefined for types with infinitely many values. `behindRef` tells
 * that the place is reached through a reference, where rustc keeps every variant.
 */
function constructorsOf(
  type: Type,
  budget: ExecutionBudget,
  behindRef = false
): { ctor: string; types: Type[] }[] | undefined {
  budget.spend();
  const t = normalize(shallow(type));
  switch (t.kind) {
    case 'bool': {
      return [
        { ctor: 'true', types: [] },
        { ctor: 'false', types: [] },
      ];
    }
    case 'tuple': {
      return [{ ctor: 'tuple', types: t.elems }];
    }
    case 'ref': {
      // A reference is a value even when what it points to has none (`&Infallible`), as rustc treats it; the places
      // inside it are behind it too, which their types as references carry on.
      const target = constructorsOf(t.target, budget, true);
      if (target?.length === 0) return undefined;
      return target?.map(({ ctor, types }) => ({ ctor, types: types.map((elem) => behindReference(elem)) }));
    }
    case 'adt': {
      // std's enums are matched by their variants, but for the `#[non_exhaustive]` ones, which need a `_` arm; its
      // structs by their fields only when all are public (`Range { start, end }`, `Reverse(x)`).
      if (opaqueForPatterns(t.def, budget)) return undefined;
      budget.spend(t.def.params.length + t.def.variants.length);
      const subst = new Map(t.def.params.map((param, index) => [param, t.args[index]]));
      const variants = t.def.variants.map((variant) => {
        budget.spend(variant.fields.length);
        return { ctor: `v${variant.index}`, types: variant.fields.map((field) => substitute(field.type, subst)) };
      });
      if (behindRef) return variants;
      const empty = emptyTypeCheck(budget, t.def);
      return variants.filter(({ types }) => !types.some(empty));
    }
    default: {
      return undefined;
    }
  }
}

function expandRow(row: Pat[]): Pat[][] {
  const [head, ...rest] = row;
  if (head?.kind === 'or') return head.alts.flatMap((alt) => expandRow([alt, ...rest]));
  return [row];
}

/** Whether a vector of patterns matches some value that no row matches (Maranget's usefulness). */
// code-gauge-allow functionCognitiveComplexity -- One case per kind of pattern or type.
// code-gauge-allow functionNcss -- One case per kind of pattern or type.
function useful(rows: Pat[][], vector: Pat[], types: Type[], budget: ExecutionBudget, depth = 0): Pat[] | undefined {
  // Each column (such as each element of an array) nests one call, so a search too deep to finish on the stack stops
  // the compile at its limits instead of passing a match it has not checked.
  if (depth > MAX_SEARCH_DEPTH) throw new ExecutionLimitError('operations');
  // Or-patterns in several positions multiply the cases to try, so the search counts against the compile limits.
  budget.spend();
  if (vector.length === 0) return rows.length === 0 ? [] : undefined;
  const ignored = ignoredColumns(rows, vector, types, budget);
  if (ignored > 0) {
    const rowsAfter = rows.map((row) => row.slice(ignored));
    const witness = useful(rowsAfter, vector.slice(ignored), types.slice(ignored), budget, depth + 1);
    return witness && [...types.slice(0, ignored).map((type) => wildcardWitness(type, budget)), ...witness];
  }
  const expanded = rows.flatMap(expandRow);
  const [head, ...rest] = vector;
  const [type, ...restTypes] = types;
  if (head.kind === 'or') {
    for (const alt of head.alts) {
      const witness = useful(expanded, [alt, ...rest], types, budget, depth + 1);
      if (witness) return witness;
    }
    return undefined;
  }
  const domain = rangeDomain(type);
  if (domain && (head.kind === 'range' || head.kind === 'any')) {
    return usefulInRanges(expanded, head, domain, budget, (covered) =>
      useful(covered, rest, restTypes, budget, depth + 1)
    );
  }
  const sliceElem = sliceElementType(type);
  if (sliceElem && (head.kind === 'slice' || head.kind === 'any')) {
    return usefulInSlices(expanded, head, sliceElem, arrayLength(type), rest, restTypes, budget, depth);
  }
  const ctors = constructorsOf(type, budget);
  if (head.kind === 'ctor') {
    const arity = head.args.length;
    const subTypes = ctors?.find((c) => c.ctor === head.ctor)?.types ?? head.args.map(() => type);
    const specialized = specialize(expanded, head.ctor, arity);
    const witness = useful(specialized, [...head.args, ...rest], [...subTypes, ...restTypes], budget, depth + 1);
    return witness && [{ kind: 'ctor', ctor: head.ctor, args: witness.slice(0, arity) }, ...witness.slice(arity)];
  }
  // A wildcard: useful if some constructor is missing from the rows' heads, or useful under one constructor.
  const heads = new Set(expanded.flatMap((row) => (row[0]?.kind === 'ctor' ? [row[0].ctor] : [])));
  if (ctors && ctors.every((c) => heads.has(c.ctor)))
    return usefulUnderSome(expanded, ctors, rest, restTypes, budget, depth);
  const defaults = expanded.filter((row) => row[0]?.kind === 'any').map((row) => row.slice(1));
  const witness = useful(defaults, rest, restTypes, budget, depth + 1);
  if (!witness) return undefined;
  const missing = ctors?.find((c) => !heads.has(c.ctor));
  return [missing ? { kind: 'ctor', ctor: missing.ctor, args: missing.types.map(() => ANY) } : ANY, ...witness];
}

/**
 * How many leading columns are wildcards in the vector and every row, over types with values: they decide nothing, so
 * they are dropped at once rather than one nested call each (an array's elements are a column each).
 */
function ignoredColumns(rows: Pat[][], vector: Pat[], types: Type[], budget: ExecutionBudget): number {
  const empty = emptyTypeCheck(budget);
  let count = 0;
  while (
    count < vector.length &&
    vector[count].kind === 'any' &&
    rows.every((row) => row[count]?.kind === 'any') &&
    !empty(types[count])
  )
    count++;
  return count;
}

function emptyTypeCheck(budget: ExecutionBudget, owner?: AdtDef): (type: Type) => boolean {
  const active = new Set(owner ? [owner] : []);
  const completed = new Map<Type | AdtDef, boolean>();
  let cycles = 0;
  const empty = (type: Type): boolean => {
    const t = inhabitationElement(type, budget);
    if (t.kind !== 'adt') return false;
    if (active.has(t.def)) {
      cycles++;
      return false;
    }
    const key = t.args.length === 0 ? t.def : t;
    const known = completed.get(key);
    if (known !== undefined) return known;
    if (opaqueForPatterns(t.def, budget)) return false;
    if (active.size >= MAX_SEARCH_DEPTH) throw new ExecutionLimitError('operations');
    const before = cycles;
    active.add(t.def);
    const result = allVariantsEmpty(t, empty, budget);
    active.delete(t.def);
    // A recursive edge is provisionally inhabited. Reuse only answers independent of this query's ancestors.
    if (before === cycles) completed.set(key, result);
    return result;
  };
  return empty;
}

function inhabitationElement(type: Type, budget: ExecutionBudget): Type {
  budget.spend();
  let t = normalize(shallow(type));
  while (t.kind === 'array' && t.len > 0) {
    budget.spend();
    t = normalize(shallow(t.elem));
  }
  return t;
}

function allVariantsEmpty(
  t: Extract<Type, { kind: 'adt' }>,
  empty: (type: Type) => boolean,
  budget: ExecutionBudget
): boolean {
  budget.spend(t.def.params.length);
  const subst = new Map(t.def.params.map((param, index) => [param, t.args[index]]));
  return t.def.variants.every((variant) => {
    budget.spend();
    return variant.fields.some((field) => {
      budget.spend();
      return empty(substitute(field.type, subst));
    });
  });
}

/** The witness `useful` gives for a wildcard column that no row constrains. */
function wildcardWitness(type: Type, budget: ExecutionBudget): Pat {
  if (rangeDomain(type)) return ANY;
  const elem = sliceElementType(type);
  if (elem) {
    const length = arrayLength(type);
    if (length === undefined) return { kind: 'slice', prefix: [], suffix: [], variable: true };
    budget.spend(length);
    return {
      kind: 'slice',
      prefix: Array.from({ length }, () => wildcardWitness(elem, budget)),
      suffix: [],
      variable: false,
    };
  }
  const first = constructorsOf(type, budget)?.[0];
  return first ? { kind: 'ctor', ctor: first.ctor, args: first.types.map(() => ANY) } : ANY;
}

/** Whether a wildcard is useful under one of the constructors, all of which the rows' heads cover. */
function usefulUnderSome(
  rows: Pat[][],
  ctors: NonNullable<ReturnType<typeof constructorsOf>>,
  rest: Pat[],
  restTypes: Type[],
  budget: ExecutionBudget,
  depth: number
): Pat[] | undefined {
  for (const ctor of ctors) {
    const arity = ctor.types.length;
    const specialized = specialize(rows, ctor.ctor, arity);
    const vector = [...ctor.types.map(() => ANY), ...rest];
    const witness = useful(specialized, vector, [...ctor.types, ...restTypes], budget, depth + 1);
    if (witness) return [{ kind: 'ctor', ctor: ctor.ctor, args: witness.slice(0, arity) }, ...witness.slice(arity)];
  }
  return undefined;
}

/**
 * Usefulness over the values of an integer type or `char`: the ends of the rows' ranges split the values into segments
 * that each row covers whole or not at all, and each segment the head covers is a constructor of its own.
 */
function usefulInRanges(
  rows: Pat[][],
  head: Pat,
  domain: [bigint, bigint][],
  budget: ExecutionBudget,
  usefulRest: (rows: Pat[][]) => Pat[] | undefined
): Pat[] | undefined {
  const cuts = rangeCuts(rows);
  for (const [lo, hi] of segments(head, domain, cuts, budget)) {
    const covered = rows.filter(
      ([first]) => first?.kind === 'any' || (first?.kind === 'range' && first.lo <= lo && hi <= first.hi)
    );
    const witness = usefulRest(covered.map((row) => row.slice(1)));
    if (witness) return [head.kind === 'any' && cuts.length === 0 ? ANY : { kind: 'range', lo, hi }, ...witness];
  }
  return undefined;
}

/** Where the rows' ranges start and end (one past their last value), in order. */
function rangeCuts(rows: Pat[][]): bigint[] {
  const cuts = new Set<bigint>();
  for (const [first] of rows) {
    if (first?.kind !== 'range') continue;
    cuts.add(first.lo);
    cuts.add(first.hi + 1n);
  }
  return [...cuts].toSorted((a, b) => (a < b ? -1 : a > b ? 1 : 0));
}

function* segments(
  head: Pat,
  domain: [bigint, bigint][],
  cuts: bigint[],
  budget: ExecutionBudget
): Generator<[bigint, bigint]> {
  for (const [domainLo, domainHi] of domain) {
    let lo = head.kind === 'range' && head.lo > domainLo ? head.lo : domainLo;
    const hi = head.kind === 'range' && head.hi < domainHi ? head.hi : domainHi;
    while (lo <= hi) {
      budget.spend();
      const next = cuts.find((cut) => cut > lo && cut <= hi);
      const segmentHi = next === undefined ? hi : next - 1n;
      yield [lo, segmentHi];
      lo = segmentHi + 1n;
    }
  }
}

function arrayLength(type: Type): number | undefined {
  let t = normalize(shallow(type));
  while (t.kind === 'ref') t = normalize(shallow(t.target));
  return t.kind === 'array' && t.len >= 0 ? t.len : undefined;
}

function sliceElementType(type: Type): Type | undefined {
  let t = normalize(shallow(type));
  const throughRef = t.kind === 'ref';
  while (t.kind === 'ref') t = normalize(shallow(t.target));
  if (t.kind !== 'slice' && t.kind !== 'array') return undefined;
  return throughRef ? behindReference(t.elem) : t.elem;
}

/**
 * Above the exact lengths, once no prefix can overlap any suffix, inserting more elements in the middle cannot
 * change which arms match. Shorter lengths must each be checked separately.
 */
// code-gauge-allow functionCognitiveComplexity -- Enumerates the lengths that tell the slice patterns apart.
// code-gauge-allow functionNcss -- Splits slice patterns by length as rustc exhaustiveness does.
// code-gauge-allow functionParameterCount -- Splits slice patterns by length as rustc exhaustiveness does.
function usefulInSlices(
  rows: Pat[][],
  head: Pat,
  elem: Type,
  fixedLength: number | undefined,
  rest: Pat[],
  restTypes: Type[],
  budget: ExecutionBudget,
  depth: number
): Pat[] | undefined {
  const { longest, suffix } = sliceLengthBounds([head, ...rows.map((row) => row[0])]);
  const lengths: { length: number; orLonger: boolean }[] = [];
  if (fixedLength !== undefined) {
    lengths.push({ length: fixedLength, orLonger: false });
  } else if (head.kind === 'slice' && !head.variable) {
    lengths.push({ length: head.prefix.length, orLonger: false });
  } else {
    const first = head.kind === 'slice' ? head.prefix.length + head.suffix.length : 0;
    for (let length = first; length < longest; length++) lengths.push({ length, orLonger: false });
    lengths.push({ length: Math.max(longest, first), orLonger: true });
  }
  for (const { length, orLonger } of lengths) {
    const fits = (pattern: Extract<Pat, { kind: 'slice' }>): boolean =>
      pattern.variable
        ? pattern.prefix.length + pattern.suffix.length <= length
        : !orLonger && pattern.prefix.length === length;
    budget.spend(length * (rows.length + 2));
    const elements = (pattern: Pat): Pat[] => {
      if (pattern.kind !== 'slice') return Array.from({ length }, () => ANY);
      const fill = Array.from({ length: length - pattern.prefix.length - pattern.suffix.length }, () => ANY);
      return [...pattern.prefix, ...fill, ...pattern.suffix];
    };
    const specialized = rows.flatMap((row) => {
      const first = row[0];
      if (first?.kind === 'any' || (first?.kind === 'slice' && fits(first)))
        return [[...elements(first), ...row.slice(1)]];
      return [];
    });
    const elemTypes = Array.from({ length }, () => elem);
    const witness = useful(specialized, [...elements(head), ...rest], [...elemTypes, ...restTypes], budget, depth + 1);
    if (witness) {
      const args = witness.slice(0, length);
      const split = orLonger ? length - suffix : length;
      return [
        { kind: 'slice', prefix: args.slice(0, split), suffix: args.slice(split), variable: orLonger },
        ...witness.slice(length),
      ];
    }
  }
  return undefined;
}

function sliceLengthBounds(patterns: Pat[]): { longest: number; suffix: number } {
  let exact = -1;
  let prefix = 0;
  let suffix = 0;
  for (const pattern of patterns) {
    if (pattern?.kind !== 'slice') continue;
    if (!pattern.variable) exact = Math.max(exact, pattern.prefix.length);
    else {
      prefix = Math.max(prefix, pattern.prefix.length);
      suffix = Math.max(suffix, pattern.suffix.length);
    }
  }
  return { longest: Math.max(exact + 1, prefix + suffix), suffix };
}

function specialize(rows: Pat[][], ctor: string, arity: number): Pat[][] {
  const result: Pat[][] = [];
  for (const row of rows) {
    const [head, ...rest] = row;
    if (head.kind === 'any') result.push([...Array.from({ length: arity }, () => ANY), ...rest]);
    else if (head.kind === 'ctor' && head.ctor === ctor) result.push([...head.args, ...rest]);
  }
  return result;
}

export function missingPattern(patterns: Pat[], type: Type, budget: ExecutionBudget): string | undefined {
  const witness = useful(
    patterns.map((pattern) => [pattern]),
    [ANY],
    [type],
    budget
  );
  if (!witness) return undefined;
  return describe(witness[0], type, budget);
}

export function isIrrefutable(pattern: Pat, type: Type, budget: ExecutionBudget): boolean {
  return missingPattern([pattern], type, budget) === undefined;
}

// code-gauge-allow functionCognitiveComplexity -- One case per kind of pattern in a missing-pattern message.
function describe(pattern: Pat, type: Type, budget: ExecutionBudget): string {
  let t = normalize(shallow(type));
  while (t.kind === 'ref') t = normalize(shallow(t.target));
  if (pattern.kind === 'range') return describeRange(pattern, t);
  if (pattern.kind === 'slice') {
    return describeSlice(pattern, sliceElementType(t) ?? t, budget);
  }
  if (pattern.kind !== 'ctor') return '_';
  if (pattern.ctor === 'true' || pattern.ctor === 'false') return pattern.ctor;
  const ctors = constructorsOf(t, budget);
  const types = ctors?.find((c) => c.ctor === pattern.ctor)?.types ?? [];
  const args = pattern.args.map((arg, index) => describe(arg, types[index] ?? t, budget));
  if (pattern.ctor === 'tuple') return `(${args.join(', ')})`;
  if (pattern.ctor === 'ref') return `&${args[0]}`;
  if (t.kind === 'adt' && pattern.ctor.startsWith('v')) {
    const variant = t.def.variants[Number(pattern.ctor.slice(1))];
    const name =
      t.def.kind === 'enum' && !['Option', 'Result'].includes(t.def.builtin ?? '')
        ? `${t.def.name}::${variant.name}`
        : variant.name;
    if (variant.shape === 'tuple') return `${name}(${args.join(', ')})`;
    if (variant.shape === 'named') return `${name} { .. }`;
    return name;
  }
  return '_';
}

function describeSlice(pattern: Extract<Pat, { kind: 'slice' }>, elem: Type, budget: ExecutionBudget): string {
  const show = (part: Pat): string => describe(part, elem, budget);
  const parts = [...pattern.prefix.map(show), ...(pattern.variable ? ['..'] : []), ...pattern.suffix.map(show)];
  return `[${parts.join(', ')}]`;
}

function describeRange(pattern: Extract<Pat, { kind: 'range' }>, type: Type): string {
  const show = (value: bigint): string => {
    if (type.kind === 'char') return `'${escapeDebug(String.fromCodePoint(Number(value)), true)}'`;
    if (type.kind === 'int' && isSigned(type.name) && value === intMin(type.name)) return `${type.name}::MIN`;
    if (type.kind === 'int' && value === intMax(type.name)) return `${type.name}::MAX`;
    return `${value}_${type.kind === 'int' ? type.name : ''}`;
  };
  const open = type.kind === 'int' && isPointerSized(type.name) ? openEnded(pattern, type.name, show) : undefined;
  if (open) return open;
  if (pattern.lo === pattern.hi) return show(pattern.lo);
  return `${show(pattern.lo)}..=${show(pattern.hi)}`;
}

/** A range of `usize` or `isize` that reaches past `MAX` or below `MIN`, shown as open: `6_usize..`, `..isize::MIN`. */
function openEnded(
  pattern: Extract<Pat, { kind: 'range' }>,
  name: IntName,
  show: (value: bigint) => string
): string | undefined {
  const [min, max] = [intMin(name), intMax(name)];
  if (pattern.hi > max) return `${show(pattern.lo > max ? max : pattern.lo)}..`;
  if (pattern.lo < min) return pattern.hi < min ? `..${show(min)}` : `..=${show(pattern.hi)}`;
  return undefined;
}

function isPointerSized(name: string): boolean {
  return name === 'usize' || name === 'isize';
}

const NON_EXHAUSTIVE_STD_ENUMS = new Set(['IoErrorKind', 'IntErrorKind']);

function opaqueForPatterns(def: AdtDef, budget: ExecutionBudget): boolean {
  if (!def.builtin) return false;
  if (def.kind === 'enum') return NON_EXHAUSTIVE_STD_ENUMS.has(def.builtin);
  const fields = def.variants[0]?.fields ?? [];
  budget.spend(fields.length);
  return fields.length === 0 || fields.some((field) => field.visibleWithin !== undefined);
}

/** A type as reached through a shared reference, which keeps it as it is when it is a reference already. */
export function behindReference(type: Type): Type {
  const t = shallow(type);
  return t.kind === 'ref' ? t : { kind: 'ref', mutable: false, target: t };
}
