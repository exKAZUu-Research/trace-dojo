import { CompileError } from '../interpreter/diagnostics';
import { isBaseAccessible } from './access';
import { type Compiler, isNarrowing } from './compiler';
import { implicitConversion } from './conversions';
import { unsupported } from './errors';
import type { Expr } from './expr';
import { isNothrowMoveConstructible } from './library/elements';
import { isSubstitutionFailure } from './programTemplates';
import {
  type ClassInfo,
  classType,
  type FunctionInfo,
  isArithmetic,
  isConstType,
  isSigned,
  nonReference,
  type Type,
  typeName,
  unqualified,
} from './types';

type Trait = (compiler: Compiler, types: Type[], row: number) => boolean;

/**
 * The type-trait builtins of clang (`__is_class(T)`) that the library's `<type_traits>` is written with, by name.
 * They ask the compiler what C++ code cannot tell, such as whether a class is a union or derives from another.
 */
export const TYPE_TRAITS: Readonly<Record<string, Trait>> = {
  __is_void: (_, [type]) => unqualified(type).kind === 'void',
  __is_null_pointer: (_, [type]) => unqualified(type).kind === 'nullptr',
  __is_integral: (_, [type]) => type.kind === 'int' && !type.enumeration,
  __is_floating_point: (_, [type]) => type.kind === 'float',
  __is_arithmetic: (_, [type]) => isArithmetic(type) && !(type.kind === 'int' && type.enumeration),
  __is_pointer: (_, [type]) => type.kind === 'pointer',
  __is_lvalue_reference: (_, [type]) => type.kind === 'reference' && !type.isRvalue,
  __is_rvalue_reference: (_, [type]) => type.kind === 'reference' && type.isRvalue === true,
  __is_reference: (_, [type]) => type.kind === 'reference',
  __is_const: (_, [type]) => type.kind !== 'reference' && isConstType(type),
  __is_array: (_, [type]) => type.kind === 'array',
  __is_bounded_array: (_, [type]) => type.kind === 'array' && type.length !== undefined,
  __is_unbounded_array: (_, [type]) => type.kind === 'array' && type.length === undefined,
  __is_function: (_, [type]) => type.kind === 'function',
  __is_member_pointer: (_, [type]) => type.kind === 'memberPointer',
  __is_member_function_pointer: (_, [type]) => type.kind === 'memberPointer' && type.to.kind === 'function',
  __is_member_object_pointer: (_, [type]) => type.kind === 'memberPointer' && type.to.kind !== 'function',
  __is_enum: (_, [type]) => type.kind === 'int' && type.enumeration !== undefined,
  __is_scoped_enum: (_, [type]) => type.kind === 'int' && type.enumeration?.isScoped === true,
  __is_class: (_, [type]) => type.kind === 'class' && !type.cls.isUnion,
  __is_union: (_, [type]) => type.kind === 'class' && type.cls.isUnion,
  __is_signed: (_, [type]) =>
    type.kind === 'float' || (type.kind === 'int' && !type.enumeration && type.name !== 'bool' && isSigned(type)),
  __is_unsigned: (_, [type]) => type.kind === 'int' && !type.enumeration && (type.name === 'bool' || !isSigned(type)),
  __is_base_of: (_, [base, derived]) =>
    base.kind === 'class' && derived.kind === 'class' && derived.cls.isDerivedFrom(base.cls),
  __is_convertible: (compiler, [from, to], row) =>
    rejectNonPublicBaseConversion(from, to, row) ||
    (to.kind === 'void' && from.kind === 'void') ||
    (from.kind !== 'void' &&
      to.kind !== 'void' &&
      compiles(compiler, () => implicitConversion(compiler, valueOf(from, row), to) ?? fail(row))),
  __is_constructible: (compiler, [type, ...args], row) =>
    type.kind !== 'void' &&
    // No object of an abstract class is made, whatever the arguments ([class.abstract]p3).
    !(type.kind === 'class' && type.cls.isAbstract) &&
    compiles(compiler, () =>
      compiler.directInitialization(
        type,
        args.map((arg) => valueOf(arg, row)),
        row
      )
    ),
  __is_assignable: (compiler, [target, source], row) =>
    compiles(compiler, () => compiler.assign('=', valueOf(target, row), valueOf(source, row), row)),
  __is_destructible: (compiler, [type], row) =>
    type.kind === 'reference' ||
    (type.kind !== 'void' &&
      type.kind !== 'function' &&
      !(type.kind === 'array' && type.length === undefined) &&
      compiles(compiler, () => compiler.requireObjectUse(type, 'destroy', row))),
  __is_polymorphic: (_, [type]) => type.kind === 'class' && type.cls.isPolymorphic,
  __is_abstract: (_, [type]) => type.kind === 'class' && type.cls.isAbstract,
  __is_final: (_, [type]) => type.kind === 'class' && type.cls.isFinal === true,
  __is_empty: (_, [type]) => type.kind === 'class' && isEmpty(type.cls),
  __is_aggregate: (compiler, [type]) =>
    type.kind === 'array' || (type.kind === 'class' && compiler.isAggregate(type.cls)),
  __is_trivially_copyable: (_, [type], row) => isTriviallyCopyable(type, row),
  // std::function's choice of its own storage, which classes of the library's C++ source may also answer.
  __is_trivially_copyable_storage: (_, [type], row) => isTriviallyCopyable(type, row, true),
  // Answers false, after reporting a member pointer, which is_scalar, is_object and is_compound leave out.
  __rejects_member_pointer: (_, [type], row) =>
    unqualified(type).kind === 'memberPointer' && unsupported(row, 'メンバへのポインタ型についての型特性'),
  // std::optional's exception specification of its move, which a container's reallocation reads.
  __is_nothrow_move_constructible: (_, [type]) => isNothrowMoveConstructible(unqualified(nonReference(type))),
  __is_library_source_class: (_, [type]) => type.kind === 'class' && type.cls.isLibrarySource,
};

/** The builtins the library's code asks the compiler for a number with, by name. */
export const TYPE_QUERIES: Readonly<Record<string, (compiler: Compiler, types: Type[], row: number) => number>> = {
  /**
   * The alternative of a `std::variant` that a value of the first type initializes: the one whose imaginary function
   * `F(T_i)` overload resolution picks, without narrowing conversions or conversions to bool (C++20 [variant.ctor]),
   * or the number of alternatives when there is no unique one.
   */
  __best_alternative: (compiler, [source, ...alternatives], row) => {
    const argument = valueOf(source, row);
    const from = unqualified(nonReference(source));
    let best: { index: number; rank: number } | undefined;
    let isAmbiguous = false;
    for (const [index, alternative] of alternatives.entries()) {
      const to = unqualified(nonReference(alternative));
      if (to.kind === 'int' && to.name === 'bool' && !(from.kind === 'int' && from.name === 'bool')) continue;
      if (isArithmetic(from) && isArithmetic(to) && isNarrowing(from, to, undefined)) continue;
      const sequence = implicitConversion(compiler, argument, alternative);
      if (!sequence) continue;
      if (!best || sequence.rank < best.rank) {
        best = { index, rank: sequence.rank };
        isAmbiguous = false;
      } else if (sequence.rank === best.rank) isAmbiguous = true;
    }
    return best && !isAmbiguous ? best.index : alternatives.length;
  },
};

/** An lvalue of a type, or an rvalue of it when the type is an rvalue reference, as `std::declval<T>()` gives. */
function valueOf(type: Type, row: number): Expr {
  return {
    type: nonReference(type),
    isLvalue: type.kind === 'reference' && !type.isRvalue,
    row,
    run: () => {},
  };
}

function fail(row: number): never {
  throw new CompileError([{ row, message: '' }]);
}

function compiles(compiler: Compiler, compile: () => unknown): boolean {
  return compiler.unevaluated(() => {
    try {
      compile();
      return true;
    } catch (error) {
      if (isSubstitutionFailure(error)) return false;
      throw error;
    }
  });
}

function isEmpty(cls: ClassInfo): boolean {
  return (
    !cls.library &&
    !cls.isUnion &&
    !cls.isPolymorphic &&
    cls.virtualBases.length === 0 &&
    cls.ownFields.every((field) => field.isBase && field.type.kind === 'class' && isEmpty(field.type.cls)) &&
    (!cls.base || isEmpty(cls.base))
  );
}

function isTriviallyCopyable(type: Type, row: number, answersLibrarySource = false): boolean {
  if (type.kind === 'array') return isTriviallyCopyable(type.of, row, answersLibrarySource);
  if (type.kind === 'reference' || type.kind === 'void' || type.kind === 'function') return false;
  if (type.kind !== 'class') return true;
  const { cls } = type;
  if (cls.library)
    return cls.library.kind === 'array' && isTriviallyCopyable(cls.library.args[0], row, answersLibrarySource);
  // The library's C++ source writes its classes' copies by hand where libc++ makes them trivial for some arguments.
  if (cls.isLibrarySource && !answersLibrarySource)
    return unsupported(row, `${typeName(type)} のトリビアルなコピーの判定`);
  return (
    !cls.isPolymorphic &&
    // A class with a virtual base has no trivial copy or move constructor (C++20 [class.copy.ctor]p12).
    cls.virtualBases.length === 0 &&
    (!cls.hasUserDestructor || cls.destructor?.isDefaulted === true) &&
    !cls.constructors.some((fn) => !fn.native && isUserProvided(fn) && copiesOrMoves(fn.params[0]?.type, cls)) &&
    !(cls.methods.get('operator=') ?? []).some((fn) => isUserProvided(fn) && copiesOrMoves(fn.params[0]?.type, cls)) &&
    (!cls.base || isTriviallyCopyable(classType(cls.base), row, answersLibrarySource)) &&
    cls.secondaryBases.every(({ cls: base }) => isTriviallyCopyable(classType(base), row, answersLibrarySource)) &&
    cls.ownFields.every((field) => isTriviallyCopyable(field.type, row, answersLibrarySource))
  );
}

function isUserProvided(fn: FunctionInfo): boolean {
  return !fn.isDefaulted && !fn.isDeleted;
}

function copiesOrMoves(type: Type | undefined, cls: ClassInfo): boolean {
  const target = type?.kind === 'reference' ? type.to : type;
  return target?.kind === 'class' && target.cls === cls;
}

/**
 * Reports a conversion between classes, or pointers or references to them, that reaches the target through a
 * non-public base, whose answer the traits leave out; answers false otherwise.
 */
export function rejectNonPublicBaseConversion(from: Type, to: Type, row: number): false {
  const [derived, base] = [pointedClass(from), pointedClass(to)];
  if (derived && base && derived !== base && derived.isDerivedFrom(base) && !isBaseAccessible(derived, base, undefined))
    unsupported(row, '非公開の基底クラスへの変換についての型特性');
  return false;
}

/** The class a type, a reference to it or a pointer to it names. */
function pointedClass(type: Type): ClassInfo | undefined {
  const plain = unqualified(nonReference(type));
  const target = plain.kind === 'pointer' ? unqualified(plain.to) : plain;
  return target.kind === 'class' ? target.cls : undefined;
}
