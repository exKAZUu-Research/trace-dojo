import { CompileError } from '../interpreter/diagnostics';
import { ExecutionBudget, ExecutionLimitError, LIMITS } from '../interpreter/limits';
import { NESTING_TOO_DEEP } from '../interpreter/treeSitter';
import { boundAssocType } from './assocTypes';
import type { Item } from './ast';
import { Checker } from './checker';
import { evaluateConstants } from './constantEvaluation';
import { Converter } from './convert';
import { deepNormalize, normalize, setPseudoTypes, Unifier } from './infer';
import { ItemCollector, Program, resolveImports } from './items';
import { boundedType, intoIterItem, intoIterShape, iterationBound } from './iterTypes';
import { MacroNames } from './macroNames';
import { boundsOf } from './methods';
import { turtleImplSource } from './natives/core';
import { parseRust, parseWith } from './parse';
import { STD_SOURCE } from './stdSource';
import { indexesByBorrowedKey } from './traitBuiltins';
import { arrayTryFrom, intoConversion } from './traitConversions';
import { RANGE_TYPES, TraitSolver } from './traits';
import {
  adt,
  allSupertraits,
  F64,
  hasVars,
  intType,
  REF_STR,
  resolve,
  sameTraitInputs,
  sameType,
  shallow,
  substitute,
  type TraitDef,
  type Type,
} from './types';

let stdItems: Item[] | undefined;

/** The standard library's declarations, parsed once per process. */
function stdDeclarations(): Item[] {
  stdItems ??= parseWith(
    `${STD_SOURCE}\npub mod dojo_impl { use super::dojo::Turtle; ${turtleImplSource()} }\n`,
    (root, reparse, source) => new Converter(source, reparse, true).convertCrate(root)
  ).items;
  return stdItems;
}

export interface BuiltProgram {
  program: Program;
  checker: Checker;
  macroNames: MacroNames;
}

/** Parses, resolves, and type-checks a program with the standard library, throwing a `CompileError` for errors. */
export function buildProgram(source: string, atomicRows: ReadonlySet<number> = new Set()): BuiltProgram {
  const macroNames = new MacroNames(source);
  try {
    // A loan check can visit a loan at each CFG point, so it has a separate budget from the learner's run.
    return typeCheck(
      source,
      macroNames,
      atomicRows,
      new ExecutionBudget(LIMITS.maxMilliseconds, 32 * LIMITS.maxOperations)
    );
  } catch (error) {
    if (error instanceof ExecutionLimitError) {
      throw new CompileError([{ row: 0, message: 'このプログラムは、Rust のコンパイル処理の上限を超えました。' }]);
    }
    if (error instanceof RangeError && /maximum call stack/i.test(error.message)) {
      throw new CompileError([{ row: 0, message: NESTING_TOO_DEEP }]);
    }
    // A diagnostic names a macro's own variable as the rule wrote it.
    if (error instanceof CompileError) {
      throw new CompileError(
        error.diagnostics.map((each) => ({ ...each, message: macroNames.diagnostic(each.message) }))
      );
    }
    throw error;
  }
}

function typeCheck(
  source: string,
  macroNames: MacroNames,
  atomicRows: ReadonlySet<number>,
  budget: ExecutionBudget
): BuiltProgram {
  budget.spend(Math.ceil(source.length / 64));
  const program = new Program(budget);
  const collector = new ItemCollector(program);
  // Declaring the standard library is the same work for every program, so its time is not the program's.
  budget.excludingTime(() => declareStd(program, collector));
  const crate = parseRust(source, budget, macroNames);
  collector.collectModule(crate, program.root);
  collector.finish();
  resolveImports(program.root);
  const checker = new Checker(program, atomicRows, budget, macroNames);
  checker.checkProgram();
  evaluateConstants(checker, budget);
  checker.checkPanicLints();
  budget.spend(0);
  return { program, checker, macroNames };
}

function declareStd(program: Program, collector: ItemCollector): void {
  collector.collectItems(stdDeclarations(), program.std);
  collector.finish();
  setupPrelude(program);
  const conversionSolver = new TraitSolver(program, new Unifier());
  setPseudoTypes({
    parseError: (target) => parseErrorType(program, target),
    // A type known by its bounds keeps `IntoItem<T>` unless a bound sets it.
    intoItem: (type) => (boundedType(type) ? iterationBound(type)?.item : intoIterItem(type)),
    intoShape: (type) => (boundedType(type) ? undefined : intoIterShape(program, type)),
    tryFromError: (source, target) => tryFromErrorType(conversionSolver, source, target),
    projection: (type) => projectionType(conversionSolver, type),
  });
}

/**
 * The type `<Self as Trait>::Name` stands for: what a bound of `Self` sets, an iterator's item, or the type the impl
 * of the trait for `Self` gives, once `Self` is known.
 */
function projectionType(solver: TraitSolver, type: Type & { kind: 'adt' }): Type | undefined {
  const projection = type.def.projection;
  if (!projection) return undefined;
  const { trait, name } = projection;
  const self = normalize(shallow(type.args[0]));
  const traitArgs = type.args.slice(1, 1 + trait.params.length).map(deepNormalize);
  const assocArgs = type.args.slice(1 + trait.params.length);
  if (self.kind === 'var') return literalOperatorOutput(trait, name, self, traitArgs);
  const bounds = boundsOf(self);
  const iteration = name === 'Item' && (trait.builtin === 'Iterator' || trait.builtin === 'IntoIterator');
  if (bounds) {
    // An iterator parameter whose bound leaves its item open has the item `IntoItem<I>`, as its adapters name it.
    const requested = { trait, args: traitArgs };
    const candidates = allSupertraits(bounds, self);
    const set =
      boundAssocType(candidates, self, requested, name) ??
      (iteration ? adt(solver.program.adtDef('IntoItem'), [self]) : undefined);
    // A bound on the trait itself keeps the type abstract, as rustc prefers it to any impl.
    if (set || candidates.some((bound) => sameTraitInputs(bound, requested))) return set;
    if (traitArgs.some(hasVars) && candidates.some((bound) => bound.trait === trait)) return undefined;
  }
  return (
    (iteration ? intoIterItem(self) : undefined) ??
    builtinAssocType(solver, trait, name, self, traitArgs) ??
    implAssocType(solver, { trait, name, self, traitArgs, assocArgs })
  );
}

/** An untyped number on the left of an operator trait's method (`Add::add(2, x)`) still has std's impls. */
function literalOperatorOutput(
  trait: TraitDef,
  name: string,
  self: Type & { kind: 'var' },
  traitArgs: Type[]
): Type | undefined {
  const operator = name === 'Output' && self.v.literal && OPERATOR_OUTPUTS.has(trait.builtin as string);
  return operator ? operatorOutput(trait.builtin as string, self, traitArgs) : undefined;
}

/**
 * The associated type the program's impl for `self` gives; a type not fully known yet (`MyBox<{integer}>`) settles it
 * only when one impl can be its.
 */
function implAssocType(
  solver: TraitSolver,
  {
    trait,
    name,
    self,
    traitArgs,
    assocArgs,
  }: { trait: TraitDef; name: string; self: Type; traitArgs: Type[]; assocArgs: Type[] }
): Type | undefined {
  const { unifier } = solver;
  const open = hasVars(self) || traitArgs.some(hasVars);
  let found: Type | undefined;
  for (const impl of solver.program.impls) {
    const assoc = impl.trait?.trait === trait ? impl.assocTypes.get(name) : undefined;
    if (!assoc) continue;
    const snapshot = unifier.snapshot();
    const subst = solver.matchImpl(impl, self, traitArgs);
    for (const [index, param] of (impl.assocTypeGenerics?.get(name)?.params ?? []).entries())
      subst?.set(param, assocArgs[index]);
    const result = subst && resolve(substitute(assoc, subst));
    unifier.rollback(snapshot);
    if (!result) continue;
    if (!open) return result;
    if (found) return undefined;
    found = result;
  }
  return found;
}

function builtinAssocType(
  solver: TraitSolver,
  trait: TraitDef,
  name: string,
  self: Type,
  args: Type[]
): Type | undefined {
  const builtin = trait.builtin;
  if (!builtin) return undefined;
  if (name === 'Output' && OPERATOR_OUTPUTS.has(builtin)) return operatorOutput(builtin, self, args);
  if (name === 'Target' && (builtin === 'Deref' || builtin === 'DerefMut')) return derefTarget(solver.program, self);
  if (name === 'Output' && (builtin === 'Index' || builtin === 'IndexMut')) return indexOutput(solver, self, args);
  return undefined;
}

function operatorOutput(builtin: string, self: Type, args: Type[]): Type | undefined {
  const left = primitiveOperand(self);
  // std's impls for numbers take numbers (`i32 + &i32`); one with another type on the right is the program's.
  if (left && (args.length === 0 || primitiveOperand(args[0]) || untypedNumber(args[0], left))) return left;
  // An untyped number on the left takes the type of the number on the right (`Add::add(2, x)`), but a shift does not.
  const right = args[0] && primitiveOperand(args[0]);
  if (right && untypedNumber(self, right) && builtin !== 'Shl' && builtin !== 'Shr') return right;
  if (builtin === 'Add' && self.kind === 'adt' && self.def.builtin === 'String') {
    return args[0] && sameType(args[0], REF_STR) ? self : undefined;
  }
  return defaultLiteralOutput(builtin, self, args[0]);
}

function defaultLiteralOutput(builtin: string, self: Type, right: Type | undefined): Type | undefined {
  // Two untyped numbers of one kind (`Add::add(4, 1)`), or one of a unary operator (`Neg::neg(5)`), select no impl, so
  // they fall back to `i32` or `f64` before the result meets the type expected of it, as rustc's fallback does.
  const lhs = normalize(shallow(self));
  const unary = builtin === 'Neg' || builtin === 'Not';
  if (lhs.kind === 'var' && lhs.v.literal && (unary || (right && literalKind(right) === lhs.v.literal))) {
    return lhs.v.literal === 'int' ? intType('i32') : F64;
  }
  return undefined;
}

/** Whether an operand is a number literal whose type is not known yet, of the kind of the number on the left. */
function untypedNumber(type: Type, left: Type): boolean {
  const literal = literalKind(type);
  return literal !== undefined && literal === left.kind;
}

function literalKind(type: Type): 'int' | 'float' | undefined {
  const t = normalize(shallow(type));
  if (t.kind === 'ref') return literalKind(t.target);
  return t.kind === 'var' ? t.v.literal : undefined;
}

function primitiveOperand(type: Type | undefined): Type | undefined {
  const t = type && normalize(shallow(type));
  if (t?.kind === 'ref') return primitiveOperand(t.target);
  return t?.kind === 'int' || t?.kind === 'float' || t?.kind === 'bool' ? t : undefined;
}

const DEREF_POINTERS = new Set([
  'Box',
  'Rc',
  'Ref',
  'RefMut',
  'Arc',
  'MutexGuard',
  'RwLockReadGuard',
  'RwLockWriteGuard',
]);

function derefTarget(program: Program, self: Type): Type | undefined {
  if (self.kind === 'ref') return self.target;
  if (self.kind !== 'adt') return undefined;
  if (self.def.builtin === 'Pin') return derefTarget(program, normalize(shallow(self.args[0])));
  if (DEREF_POINTERS.has(self.def.builtin ?? '')) return self.args[0];
  if (self.def.builtin === 'String') return { kind: 'str' };
  if (self.def.builtin === 'PathBuf') return program.builtinType('Path');
  return self.def.builtin === 'Vec' ? { kind: 'slice', elem: self.args[0] } : undefined;
}

function indexOutput(solver: TraitSolver, self: Type, args: Type[]): Type | undefined {
  const index = args[0] && normalize(shallow(args[0]));
  const sequence = self.kind === 'adt' && (self.def.builtin === 'Vec' || self.def.builtin === 'VecDeque');
  const elem = self.kind === 'array' || self.kind === 'slice' ? self.elem : sequence ? self.args[0] : undefined;
  if (elem && index && isIntegerIndex(index)) return elem;
  if (index && isRange(index)) return rangeIndexOutput(self, elem);
  const map = self.kind === 'adt' && (self.def.builtin === 'HashMap' || self.def.builtin === 'BTreeMap');
  return map && index?.kind === 'ref' && indexesByBorrowedKey(solver, self, index) !== 'no' ? self.args[1] : undefined;
}

/** An integer, or an untyped integer literal (`Index::index(&v, 1)`), which is the `usize` a sequence takes. */
function isIntegerIndex(index: Type): boolean {
  return index.kind === 'int' || (index.kind === 'var' && index.v.literal === 'int');
}

function isRange(index: Type): boolean {
  return index.kind === 'adt' && (RANGE_TYPES.has(index.def.builtin ?? '') || index.def.builtin === 'RangeFull');
}

/** A range index gives a slice of the elements (not of a `VecDeque`'s), or of a string's text. */
function rangeIndexOutput(self: Type, elem: Type | undefined): Type | undefined {
  if (elem) return self.kind === 'adt' && self.def.builtin === 'VecDeque' ? undefined : { kind: 'slice', elem };
  return self.kind === 'str' || (self.kind === 'adt' && self.def.builtin === 'String') ? { kind: 'str' } : undefined;
}

const OPERATOR_OUTPUTS = new Set([
  'Add',
  'Sub',
  'Mul',
  'Div',
  'Rem',
  'Neg',
  'Not',
  'BitAnd',
  'BitOr',
  'BitXor',
  'Shl',
  'Shr',
]);

function setupPrelude(program: Program): void {
  const prelude = program.std.types.get('prelude');
  if (prelude?.binding.kind !== 'mod') throw new Error('The standard library has no prelude');
  for (const name of prelude.binding.module.imports.keys()) program.prelude.set(name, ['std', 'prelude', name]);
}

function parseErrorType(program: Program, target: Type): Type | undefined {
  const t = shallow(target);
  switch (t.kind) {
    case 'int': {
      return program.builtinType('ParseIntError');
    }
    case 'float': {
      return program.builtinType('ParseFloatError');
    }
    case 'bool': {
      return program.builtinType('ParseBoolError');
    }
    case 'char': {
      return program.builtinType('ParseCharError');
    }
    case 'adt': {
      return t.def.builtin === 'String' ? program.builtinType('Infallible') : undefined;
    }
    default: {
      return undefined;
    }
  }
}

/** The error of `TryFrom<source>` for `target`: none for a conversion that `From` also makes, else by the types. */
function tryFromErrorType(solver: TraitSolver, source: Type, target: Type): Type | undefined {
  const s = shallow(source);
  const t = shallow(target);
  if (hasVars(s) || hasVars(t)) return undefined;
  const { program } = solver;
  if (intoConversion(solver, s, t) === 'yes') return program.builtinType('Infallible');
  if (isAbstract(s) || isAbstract(t)) return undefined;
  const array = arrayTryFrom(s, t);
  if (array) return array.mode === 'move' ? s : program.builtinType('TryFromSliceError');
  if (t.kind === 'char') return program.builtinType('CharTryFromError');
  if (s.kind === 'char') return program.builtinType('TryFromCharError');
  return program.builtinType('TryFromIntError');
}

function isAbstract(type: Type): boolean {
  return type.kind === 'param' || type.kind === 'opaque';
}
