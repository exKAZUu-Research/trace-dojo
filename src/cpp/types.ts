import { type FloatName, INT_PROPERTIES, type IntName } from '../c/types';
import type { ConstantLocation, Expr, LibraryConstant } from './expr';
import type { ClassOperations, LibraryClass } from './library/libraryClass';
import type { LibraryTemplate } from './library/registry';
import type { CompiledFunction, Eval, Frame } from './runtime';
import type { Entity, NamespaceInfo, Scope } from './scopes';
import type { Syntax } from './syntax';
import type { Ptr } from './values';

export type { FloatName, IntName } from '../c/types';

interface Qualified {
  isConst?: boolean;
}

/** A C++ type; a reference type appears only where a variable, parameter, or function result is declared. */
export type Type =
  /** Void, or a template template argument (`Wrap<std::vector>`) carrying the template it names. */
  | ({ kind: 'void'; template?: LibraryTemplate } & Qualified)
  /** An integer type, or an enumeration whose values have the type `name` underlies. */
  | ({
      kind: 'int';
      name: IntName;
      enumeration?: EnumInfo;
      templateValue?: number | bigint;
      /** The character type whose values the integer type `name` holds (`wchar_t` holds `int`'s on arm64 macOS). */
      character?: CharacterTypeName;
    } & Qualified)
  | ({ kind: 'float'; name: FloatName } & Qualified)
  | ({ kind: 'nullptr' } & Qualified)
  | ({ kind: 'pointer'; to: Type } & Qualified)
  | { kind: 'reference'; to: Type; isRvalue?: boolean }
  /** An array, whose length is undefined while it is incomplete (`int a[]` before its initializer). */
  | ({ kind: 'array'; of: Type; length?: number; variableLength?: Eval<unknown> } & Qualified)
  | ({ kind: 'class'; cls: ClassInfo } & Qualified)
  | ({ kind: 'memberPointer'; cls: ClassInfo; to: Type } & Qualified)
  /**
   * The type of a function's name, which only a call or a library algorithm's argument may use; a member function's
   * type, which a pointer to a member has, says whether the function is const.
   */
  | { kind: 'function'; ret: Type; params: Type[]; isConstMember?: boolean; isVariadic?: boolean };

export type CharacterTypeName = 'wchar_t' | 'char8_t' | 'char16_t' | 'char32_t';

export const CHARACTER_TYPES: Readonly<Record<CharacterTypeName, IntName>> = {
  wchar_t: 'int',
  char8_t: 'uchar',
  char16_t: 'ushort',
  char32_t: 'uint',
};

export type IntType = Extract<Type, { kind: 'int' }>;
export type FloatType = Extract<Type, { kind: 'float' }>;
export type ArithmeticType = IntType | FloatType;
export type PointerType = Extract<Type, { kind: 'pointer' }>;
export type ArrayType = Extract<Type, { kind: 'array' }>;
export type ClassType = Extract<Type, { kind: 'class' }>;
export type ReferenceType = Extract<Type, { kind: 'reference' }>;

export const VOID: Type = { kind: 'void' };
export const BOOL: IntType = { kind: 'int', name: 'bool' };
export const CHAR: IntType = { kind: 'int', name: 'char' };
export const SCHAR: IntType = { kind: 'int', name: 'schar' };
export const UCHAR: IntType = { kind: 'int', name: 'uchar' };
export const SHORT: IntType = { kind: 'int', name: 'short' };
export const USHORT: IntType = { kind: 'int', name: 'ushort' };
export const INT: IntType = { kind: 'int', name: 'int' };
export const UINT: IntType = { kind: 'int', name: 'uint' };
export const LONG: IntType = { kind: 'int', name: 'long' };
export const ULONG: IntType = { kind: 'int', name: 'ulong' };
export const LLONG: IntType = { kind: 'int', name: 'llong' };
export const ULLONG: IntType = { kind: 'int', name: 'ullong' };
export const FLOAT: FloatType = { kind: 'float', name: 'float' };
export const DOUBLE: FloatType = { kind: 'float', name: 'double' };
export const LDOUBLE: FloatType = { kind: 'float', name: 'ldouble' };
export const NULLPTR: Type = { kind: 'nullptr' };
export const SIZE_T = ULONG;
export const PTRDIFF_T = LONG;
export const CONST_CHAR: IntType = { kind: 'int', name: 'char', isConst: true };
export const CHAR_POINTER: PointerType = { kind: 'pointer', to: CHAR };

export type Access = 'public' | 'protected' | 'private';

export class EnumInfo {
  readonly enumerators = new Map<string, number | bigint>();
  isDefined = false;
  /** The namespace the enumeration is declared in, undefined for the global one. */
  namespace?: NamespaceInfo;

  constructor(
    readonly name: string,
    readonly isScoped: boolean,
    public underlying: IntName,
    readonly hasFixedType: boolean
  ) {}
}

export function isScopedEnum(type: Type): boolean {
  return type.kind === 'int' && type.enumeration?.isScoped === true;
}

export interface FieldInfo {
  name: string;
  type: Type;
  /** The position of the member in the objects of its class and of every class derived from it. */
  index: number;
  access: Access;
  owner: ClassInfo;
  row: number;
  /** The default member initializer (`int speed = 2;`, `Turtle t{1, 2};`), compiled with the class. */
  initializer?: Syntax;
  isMutable?: boolean;
  alignment?: number;
  directInitializer?: boolean;
  /** The anonymous union or struct members through which a member of one of them is reached from the class. */
  path?: readonly FieldInfo[];
  bitWidth?: number;
  /** Whether the member holds the subobject of a base after the first or of a virtual base. */
  isBase?: boolean;
}

/** A base that the objects of a class hold in a member: a base after the first, or a virtual base. */
export interface SecondaryBase {
  cls: ClassInfo;
  access: Access;
  field: FieldInfo;
  isVirtual?: boolean;
}

export type UsingMember =
  | { kind: 'field'; field: FieldInfo }
  | { kind: 'staticField'; field: StaticFieldInfo }
  | { kind: 'type'; type: Type };

export interface StaticFieldInfo {
  name: string;
  type: Type;
  access: Access;
  owner: ClassInfo;
  row: number;
  /** The variable's storage, which its definition (in the class with `inline`, or outside it) creates. */
  global?: GlobalInfo;
  /** The value of a `const` integral member initialized with a constant expression. */
  constant?: number | bigint;
}

export interface GlobalInfo {
  /** The name the trace shows, such as `count` or `Controller::stepCount`. */
  name: string;
  type: Type;
  index: number;
  row: number;
  isDefined: boolean;
  isConstexpr?: boolean;
  hasStaticReferenceBinding?: boolean;
  referentConstant?: number | bigint;
  foldedValue?: number | bigint;
  isConstexprPointer?: boolean;
  hasConstantObjectValue?: boolean;
  constantLocation?: ConstantLocation;
  constantPointee?: ConstantLocation;
  /** Whether learners see the variable: constants never change, so they would only crowd the variable table. */
  isShown: boolean;
}

export interface ParamInfo {
  name: string | undefined;
  type: Type;
  defaultValue?: {
    node: Syntax;
    use?: () => Eval<unknown>;
  };
  /** Whether a call to a library function may leave the argument out, which the library then supplies. */
  isOptional?: boolean;
  pack?: string;
  row: number;
}

export interface FunctionInfo {
  name: string;
  /** The name in messages, such as `MyTurtle::move` or `std::max`. */
  displayName: string;
  params: ParamInfo[];
  ret: Type;
  owner?: ClassInfo;
  isStatic: boolean;
  isVirtual: boolean;
  isInline?: boolean;
  isConst: boolean;
  isPure: boolean;
  isConstructor: boolean;
  isDestructor: boolean;
  isOverride: boolean;
  isFinal: boolean;
  isNoexcept?: boolean;
  access: Access;
  row: number;
  /** Whether a call counts as one step of the caller, as `// atomic` on its header marks. */
  isAtomic: boolean;
  isDefined: boolean;
  /** The compiled body, set when the compiler reaches the definition. */
  compiled?: CompiledFunction;
  /** The library's implementation, which runs instead of a body. */
  native?: NativeFunction;
  nativeUses?: (row: number) => void;
  /** The result of a call with constant arguments, or undefined when the call is no constant expression. */
  evaluateConstant?: (args: readonly (number | bigint)[]) => number | bigint | undefined;
  libraryConstant?: (args: readonly Expr[]) => LibraryConstant | undefined;
  constantAccess?: (object: Expr, args: readonly Expr[]) => ConstantLocation | undefined;
  /** A result known at compile time from the object and argument expressions, such as a fixed array's length. */
  constantValue?: (object: Expr | undefined, args: readonly Expr[]) => number | bigint | undefined;
  streamManipulator?: 'both' | 'output';
  mathIntrinsic?: boolean;
  libcGlobal?: boolean;
  /** The syntax of the definition, which the compiler compiles once the declarations it may use are known. */
  definition?: Syntax;
  /** Whether the function takes any number of further arguments, as `printf` does. */
  isVariadic?: boolean;
  /** Whether the function is constexpr (or consteval), which constant expressions may call. */
  isConstexpr?: boolean;
  isConsteval?: boolean;
  refQualifier?: '&' | '&&';
  isExplicit?: boolean;
  /**
   * Deduces a library function template's parameter types from the arguments of a call, giving the function the call
   * uses, or undefined when deduction fails.
   */
  instantiate?: (args: Expr[], templateArgs: Type[] | undefined, isAddress?: boolean) => FunctionInfo | undefined;
  /** Whether the function is an instance of a template, which overload resolution likes less than a function. */
  isTemplate?: boolean;
  templatePattern?: { node: Syntax | undefined };
  /** What partial ordering compares a function template's instance by (C++20 [temp.func.order]). */
  templateOrder?: {
    /** How specialized the parameter types are, which partial ordering prefers more of. */
    readonly specificity: number;
    readonly hasTrailingPack: boolean;
    /** How each reference parameter orders against another's, which breaks ties between reference parameters. */
    readonly references: readonly (number | undefined)[];
    /** The parameter types as written, with the template's parameters named by position. */
    readonly signature: string;
    /** The constraints as written, with the template's parameters named by position, or empty when there are none. */
    readonly constraints: string;
  };
  /** Compiles a template instance's body the first time the program uses it. */
  lazyCompile?: () => void;
  templateScopes?: Scope[];
  namespace?: NamespaceInfo;
  isConversion?: boolean;
  /** Whether the function is deleted (`= delete`), which overload resolution may choose but no call may use. */
  isDeleted?: boolean;
  /** Whether the function is defaulted on its first declaration (`= default`), which leaves it not user-provided. */
  isDefaulted?: boolean;
  /** Whether `using Base::Base;` gives the constructor, which a declared one with the same parameters hides. */
  isInherited?: boolean;
}

/** The library's implementation of a function: it receives the arguments as the parameters declare them. */
export type NativeFunction = (args: unknown[], context: NativeContext) => unknown;

export interface NativeContext {
  self: unknown;
  readonly selfLocation?: Ptr;
  readonly frame: Frame;
  readonly row: number;
}

let nextClassId = 0;

export class ClassInfo {
  readonly id = nextClassId++;
  base?: ClassInfo;
  baseAccess: Access = 'public';
  /** Every non-static data member, the base's first, in the order objects hold them. */
  fields: FieldInfo[] = [];
  staticFields = new Map<string, StaticFieldInfo>();
  /** The member functions declared in this class, by name. */
  methods = new Map<string, FunctionInfo[]>();
  constructors: FunctionInfo[] = [];
  destructor?: FunctionInfo;
  hasUserDestructor = false;
  isComplete = false;
  /** The final overrider of each virtual function, by its signature. */
  virtuals = new Map<string, FunctionInfo>();
  library?: LibraryClass;
  /** How objects are copied, assigned, and destroyed, set once the class is complete. */
  operations?: ClassOperations;
  /** The classes nested in a library class, such as `std::vector<int>::iterator`. */
  memberTypes = new Map<string, Type>();
  /** The static constants of a library class, such as `std::string::npos`. */
  constants = new Map<string, (row: number) => Expr>();
  memberTemplates = new Map<string, Extract<Entity, { kind: 'template' }>>();
  isTurtle = false;
  /** Whether copying is deleted, as for `Turtle`. */
  isNoncopyable = false;
  implicitCopyFromConst = true;
  /**
   * Whether the class's implicit copy constructor, or copy assignment, is deleted because the class declares a move
   * (C++20 [class.copy.ctor]p6); unlike `isNoncopyable` and `isAssignmentDeleted`, its moves stay usable.
   */
  isCopyDeletedByMove = false;
  isCopyAssignmentDeletedByMove = false;
  /**
   * Whether an object of the class can be move-assigned: by a written or defaulted move assignment, by its copy
   * assignment when it declares no move, or member by member when it declares neither.
   */
  movesByAssignment = true;
  hasDefaultedCopyConstructor = false;
  hasDefaultedCopyAssignment = false;
  hasDefaultedMoveConstructor = false;
  hasDefaultedMoveAssignment = false;
  /** Whether the implicit copy assignment is deleted, as for a class with a const or reference member. */
  isAssignmentDeleted = false;
  /** Whether the implicit default constructor is deleted, as for a class with an uninitialized reference member. */
  isDefaultConstructorDeleted = false;
  isFinal = false;
  row = -1;

  templateOrigin?: object;
  templateArgs?: readonly Type[];
  /** The explicit or partial specialization of the template the class is defined from; undefined for the primary. */
  templatePattern?: object;
  templateScopes?: Scope[];
  /** The template the class's name denotes with template arguments in its own scope (`Box<T>` in `Box`). */
  templateEntity?: Entity;
  namespace?: NamespaceInfo;
  /**
   * The namespace whose names the member functions see, when the class is declared in another one than it is a member
   * of: the program's specialization of a library template in its reopened `std`.
   */
  declaredIn?: NamespaceInfo;
  alignment?: number;
  isLambda = false;
  /** Whether a closure's lambda has a capture list that is not empty, which leaves it no function pointer. */
  hasLambdaCapture = false;
  isLibrarySource = false;
  outer?: ClassInfo;
  localScopes?: Scope[];
  readonly friendClasses = new Set<ClassInfo>();
  readonly friendFunctions = new Set<FunctionInfo>();
  readonly friendClassTemplates = new Set<object>();
  readonly friendTemplateNames = new Set<string>();
  /** Whether the class declares a constructor that `constructors` leaves out (a defaulted copy constructor). */
  declaresConstructor = false;
  /** Whether the class has no name, which a typedef that names it gives it (`typedef struct { ... } P;`). */
  isUnnamed = false;
  /**
   * The bases after the first (`class C : A, B`), each of which an object holds as a subobject in a member of its
   * own, which conversions to the base and the base's members reach.
   */
  secondaryBases: SecondaryBase[] = [];
  usingAccess = new Map<string, Access>();
  usingMembers = new Map<string, UsingMember>();
  /** The virtual bases the class's base clause names, whose members the class adds once its members are declared. */
  directVirtualBases: { cls: ClassInfo; access: Access }[] = [];

  /**
   * The virtual bases of the class and of its bases (`class B : virtual public A`), each of which only the complete
   * object holds, in a member of the class whose objects are complete.
   */
  get virtualBases(): ClassInfo[] {
    const found = new Set<ClassInfo>();
    // A class reached along several paths of a lattice of bases is walked once.
    const walked = new Set<ClassInfo>();
    const walk = (cls: ClassInfo): void => {
      if (walked.has(cls)) return;
      walked.add(cls);
      for (const current of firstBaseChain(cls)) {
        for (const { cls: base } of current.directVirtualBases) {
          walk(base);
          found.add(base);
        }
        for (const secondary of current.secondaryBases) {
          walk(secondary.cls);
          if (secondary.isVirtual) found.add(secondary.cls);
        }
      }
    };
    walk(this);
    return [...found];
  }

  virtualBaseField(base: ClassInfo): FieldInfo | undefined {
    for (const current of firstBaseChain(this)) {
      const secondary = current.secondaryBases.find((candidate) => candidate.isVirtual && candidate.cls === base);
      if (secondary) return secondary.field;
    }
    return undefined;
  }

  anonymousFields: FieldInfo[] = [];

  constructor(
    public name: string,
    readonly key: 'class' | 'struct' | 'union'
  ) {}

  get isUnion(): boolean {
    return this.key === 'union';
  }

  get ownFields(): FieldInfo[] {
    return this.fields.filter((field) => field.owner === this);
  }

  get isPolymorphic(): boolean {
    return this.virtuals.size > 0;
  }

  get isAbstract(): boolean {
    return [...this.virtuals.values()].some((fn) => fn.isPure);
  }

  isDerivedFrom(other: ClassInfo): boolean {
    return this.distanceToBase(other) !== undefined;
  }

  distanceToBase(
    other: ClassInfo,
    // A class reached along several paths of a lattice of bases is searched once.
    searched = new Map<ClassInfo, number | undefined>()
  ): number | undefined {
    if (this === other) return 0;
    if (searched.has(this)) return searched.get(this);
    let distance: number | undefined;
    const bases = [
      ...this.directVirtualBases.map(({ cls }) => cls),
      ...(this.base ? [this.base] : []),
      ...this.secondaryBases.map(({ cls }) => cls),
      ...(this.library?.additionalPublicBases ?? []),
    ];
    for (const base of bases) {
      const through = base.distanceToBase(other, searched);
      if (through !== undefined) {
        distance = through + 1;
        break;
      }
    }
    searched.set(this, distance);
    return distance;
  }
}

export function isCopyConstructor(fn: FunctionInfo, cls: ClassInfo): boolean {
  if (fn.params.length === 0) return false;
  const [first, ...rest] = fn.params;
  return (
    first.type.kind === 'reference' &&
    first.type.to.kind === 'class' &&
    first.type.to.cls === cls &&
    rest.every((param) => param.defaultValue !== undefined)
  );
}

export function sameSignature(a: FunctionInfo, b: FunctionInfo): boolean {
  return a.refQualifier === b.refQualifier && sameParameters(a, b);
}

export function sameParameters(a: FunctionInfo, b: FunctionInfo): boolean {
  return (
    a.params.length === b.params.length &&
    a.params.every((param, index) => sameType(unqualified(param.type), unqualified(b.params[index].type))) &&
    (!a.owner || a.isConst === b.isConst)
  );
}

export function pointerTo(type: Type, isConst = false): PointerType {
  return isConst ? { kind: 'pointer', to: type, isConst } : { kind: 'pointer', to: type };
}

export function referenceTo(type: Type, isRvalue = false): ReferenceType {
  return isRvalue ? { kind: 'reference', to: type, isRvalue } : { kind: 'reference', to: type };
}

export function classType(cls: ClassInfo, isConst = false): ClassType {
  return isConst ? { kind: 'class', cls, isConst } : { kind: 'class', cls };
}

export function allowsConstantCopy(type: Type): boolean {
  if (type.kind === 'class') {
    const { cls } = type;
    if (cls.library) return cls.library.allowsConstantCopy === true;
    return (
      !cls.isNoncopyable &&
      !cls.constructors.some((constructor) => isCopyConstructor(constructor, cls)) &&
      (!cls.base || allowsConstantCopy(classType(cls.base))) &&
      cls.ownFields.every((field) => allowsConstantCopy(field.type))
    );
  }
  if (type.kind === 'array') return allowsConstantCopy(type.of);
  return isArithmetic(type) || type.kind === 'pointer' || type.kind === 'nullptr' || type.kind === 'reference';
}

export function allowsMemberAssignment(type: Type): boolean {
  if (type.kind === 'reference' || isConstType(type)) return false;
  if (type.kind === 'array') return allowsMemberAssignment(type.of);
  return type.kind !== 'class' || !(type.cls.isAssignmentDeleted || type.cls.isCopyAssignmentDeletedByMove);
}

export function allowsMemberMoveAssignment(type: Type): boolean {
  if (type.kind === 'reference' || isConstType(type)) return false;
  if (type.kind === 'array') return allowsMemberMoveAssignment(type.of);
  return type.kind !== 'class' || type.cls.movesByAssignment;
}

export function isConstType(type: Type): boolean {
  if (type.kind === 'reference' || type.kind === 'function') return false;
  if (type.kind === 'array') return type.isConst === true || isConstType(type.of);
  return type.isConst === true;
}

export function isReferenceRelated(source: Type, target: Type): boolean {
  if (source.kind === 'class' && target.kind === 'class') return source.cls.isDerivedFrom(target.cls);
  return sameType(unqualified(source), unqualified(target), false);
}

export function unqualified<T extends Type>(type: T): T {
  if (!('isConst' in type) || !type.isConst) return type;
  const { isConst: _, ...rest } = type;
  return rest as T;
}

export function withConst<T extends Type>(type: T, isConst = true): T {
  if (type.kind === 'reference' || type.kind === 'function') return type;
  if (type.kind === 'array') return { ...type, of: withConst(type.of, isConst) };
  return isConst ? { ...type, isConst: true } : unqualified(type);
}

export function nonReference(type: Type): Type {
  return type.kind === 'reference' ? type.to : type;
}

export function isInteger(type: Type): type is IntType {
  return type.kind === 'int';
}

export function isArithmetic(type: Type): type is ArithmeticType {
  return type.kind === 'int' || type.kind === 'float';
}

export function isScalar(type: Type): boolean {
  return isArithmetic(type) || type.kind === 'pointer' || type.kind === 'nullptr';
}

export function isLibraryClass(type: Type, name?: string): type is ClassType {
  return type.kind === 'class' && type.cls.library !== undefined && (!name || type.cls.library.kind === name);
}

export function hasVacuousInitialization(type: Type): boolean {
  if (type.kind === 'array') return hasVacuousInitialization(type.of);
  if (type.kind !== 'class') return true;
  const { cls } = type;
  if (cls.library) {
    const array = cls.library.aggregateArray?.type;
    return array ? array.length === 0 || hasVacuousInitialization(array.of) : cls.library.kind === 'functor';
  }
  return (
    cls.constructors.length === 0 &&
    !cls.isPolymorphic &&
    !cls.hasUserDestructor &&
    (!cls.base || hasVacuousInitialization(classType(cls.base))) &&
    cls.ownFields.every((field) => !field.initializer && hasVacuousInitialization(field.type))
  );
}

export function isCharType(type: Type): boolean {
  return type.kind === 'int' && (type.name === 'char' || type.name === 'schar' || type.name === 'uchar');
}

export function intMax(name: IntName): bigint {
  return INT_PROPERTIES[name].max;
}

export function intMin(name: IntName): bigint {
  return INT_PROPERTIES[name].min;
}

export function intRank(name: IntName): number {
  return INT_PROPERTIES[name].rank;
}

export function isWide(type: IntType): boolean {
  return INT_PROPERTIES[type.name].size === 8;
}

export function isSigned(type: IntType): boolean {
  return INT_PROPERTIES[type.name].signed;
}

export function decay(type: Type): Type {
  if (type.kind === 'array') return pointerTo(type.of);
  return type;
}

/** Whether two types are the same, comparing qualifiers only when `withQualifiers`. */
export function sameType(a: Type, b: Type, withQualifiers = true): boolean {
  if (a.kind !== b.kind) return false;
  if (withQualifiers && isConstType(a) !== isConstType(b) && a.kind !== 'array') return false;
  switch (a.kind) {
    case 'int': {
      const other = b as typeof a;
      return a.name === other.name && a.enumeration === other.enumeration && a.character === other.character;
    }
    case 'float': {
      return a.name === (b as typeof a).name;
    }
    case 'pointer': {
      return sameType(a.to, (b as typeof a).to, true);
    }
    case 'reference': {
      const other = b as typeof a;
      return a.isRvalue === other.isRvalue && sameType(a.to, other.to, true);
    }
    case 'array': {
      const other = b as typeof a;
      return a.length === other.length && sameType(a.of, other.of, withQualifiers);
    }
    case 'class': {
      return a.cls === (b as typeof a).cls;
    }
    case 'memberPointer': {
      const other = b as typeof a;
      return a.cls === other.cls && sameType(a.to, other.to);
    }
    case 'function': {
      const other = b as typeof a;
      if ((a.isConstMember === true) !== (other.isConstMember === true)) return false;
      if ((a.isVariadic === true) !== (other.isVariadic === true)) return false;
      return (
        sameType(a.ret, other.ret) &&
        a.params.length === other.params.length &&
        a.params.every((param, index) => sameType(param, other.params[index]))
      );
    }
    default: {
      return true;
    }
  }
}

const INT_NAMES: Record<IntName, string> = {
  bool: 'bool',
  char: 'char',
  schar: 'signed char',
  uchar: 'unsigned char',
  short: 'short',
  ushort: 'unsigned short',
  int: 'int',
  uint: 'unsigned int',
  long: 'long',
  ulong: 'unsigned long',
  llong: 'long long',
  ullong: 'unsigned long long',
};

/** The type as C++ writes it, such as `const std::string &` or `int[3]`, for messages. */
export function typeName(type: Type, inner = ''): string {
  const constText = 'isConst' in type && type.isConst ? 'const ' : '';
  switch (type.kind) {
    case 'void':
    case 'int':
    case 'float':
    case 'nullptr':
    case 'class': {
      const base = `${constText}${baseName(type)}`;
      return inner ? `${base} ${inner.trimStart()}` : base;
    }
    case 'pointer': {
      const star = `*${constText ? ' const' : ''}${inner}`;
      if (type.to.kind === 'array' || type.to.kind === 'function') return typeName(type.to, `(${star})`);
      return typeName(type.to, star);
    }
    case 'reference': {
      const ampersands = type.isRvalue ? '&&' : '&';
      if (type.to.kind === 'array') return typeName(type.to, `(${ampersands}${inner})`);
      return typeName(type.to, `${ampersands}${inner}`);
    }
    case 'array': {
      return typeName(type.of, `${inner}[${type.length ?? ''}]`);
    }
    case 'function': {
      const qualifier = type.isConstMember ? ' const' : '';
      const params = type.params.map((param) => typeName(param));
      if (type.isVariadic) params.push('...');
      return typeName(type.ret, `${inner}(${params.join(', ')})${qualifier}`);
    }
    case 'memberPointer': {
      const pointer = `${classDisplayName(type.cls)}::*${constText ? ' const' : ''}${inner}`;
      return typeName(type.to, type.to.kind === 'function' ? `(${pointer})` : ` ${pointer}`);
    }
  }
}

function baseName(type: Type): string {
  switch (type.kind) {
    case 'int': {
      return type.enumeration?.name ?? type.character ?? INT_NAMES[type.name];
    }
    case 'float': {
      return type.name === 'ldouble' ? 'long double' : type.name;
    }
    case 'nullptr': {
      return 'std::nullptr_t';
    }
    case 'class': {
      return classDisplayName(type.cls);
    }
    case 'void': {
      return type.template ? templateDisplayName(type.template) : 'void';
    }
    default: {
      return 'void';
    }
  }
}

export function classDisplayName(cls: ClassInfo): string {
  const args = cls.templateArgs ? `<${cls.templateArgs.map(templateArgumentName).join(', ')}>` : '';
  if (cls.outer) return `${classDisplayName(cls.outer)}::${cls.name}${args}`;
  return cls.namespace ? `${cls.namespace.qualifiedName}::${cls.name}${args}` : `${cls.name}${args}`;
}

function templateDisplayName(template: LibraryTemplate): string {
  const { program } = template;
  if (!program) return `std::${template.name}`;
  if (program.owner) return `${classDisplayName(program.owner)}::${program.name}`;
  return program.namespace ? `${program.namespace.qualifiedName}::${program.name}` : program.name;
}

function templateArgumentName(type: Type): string {
  return type.kind === 'int' && type.templateValue !== undefined ? String(type.templateValue) : typeName(type);
}

/** The size in bytes, as `sizeof` gives on arm64 macOS with libc++. */
export function sizeOf(type: Type): number {
  switch (type.kind) {
    case 'int': {
      return INT_PROPERTIES[type.name].size;
    }
    case 'float': {
      return type.name === 'float' ? 4 : 8;
    }
    case 'pointer':
    case 'nullptr': {
      return 8;
    }
    case 'reference': {
      return sizeOf(type.to);
    }
    case 'array': {
      return sizeOf(type.of) * (type.length ?? 0);
    }
    case 'class': {
      return classLayout(type.cls).size;
    }
    case 'memberPointer': {
      // The Itanium C++ ABI's pointer to a member function holds the function and an adjustment of `this`.
      return type.to.kind === 'function' ? 16 : 8;
    }
    default: {
      return 1;
    }
  }
}

export function alignOf(type: Type): number {
  switch (type.kind) {
    case 'array': {
      return alignOf(type.of);
    }
    case 'class': {
      return classLayout(type.cls).align;
    }
    case 'reference': {
      return alignOf(type.to);
    }
    default: {
      return Math.max(1, Math.min(sizeOf(type), 8));
    }
  }
}

export function isStandardLayout(cls: ClassInfo): boolean {
  if (!cls.isComplete || cls.isPolymorphic) return false;
  if (cls.library?.aggregateArray) return isStandardLayoutType(cls.library.aggregateArray.type);
  if (cls.library && cls.library.kind !== 'pair') return false;
  const first = cls.fields[0];
  if (
    cls.fields.some(
      (field) => field.owner !== first.owner || field.access !== first.access || !isStandardLayoutType(field.type)
    )
  )
    return false;
  const firstTypes = first && typesAtOrigin(first.type);
  for (let base = cls.base; base; base = base.base) {
    if (firstTypes?.has(base)) return false;
  }
  return !cls.base || isStandardLayout(cls.base);
}

export function isStandardLayoutType(type: Type): boolean {
  if (type.kind === 'reference' || type.kind === 'void' || type.kind === 'function') return false;
  if (type.kind === 'array') return isStandardLayoutType(type.of);
  return type.kind !== 'class' || isStandardLayout(type.cls);
}

export function baseSubobjectOffset(derived: ClassInfo, base: ClassInfo): number {
  let offset = 0;
  for (let cls: ClassInfo | undefined = derived; cls && cls !== base; cls = cls.base) {
    offset += classLayout(cls).baseOffset;
  }
  return offset;
}

export function fieldSubobjectOffset(derived: ClassInfo, field: FieldInfo): number {
  const own = classLayout(field.owner).fieldOffsets?.[field.index] ?? field.index;
  return baseSubobjectOffset(derived, field.owner) + own;
}

/**
 * Whether an object of a type holds a subobject of a class with virtual bases, whose Itanium layout (a vtable pointer
 * and the virtual bases placed once at the end of the complete object) `classLayout` does not follow.
 */
export function holdsVirtualBases(type: Type): boolean {
  while (type.kind === 'array') type = type.of;
  if (type.kind !== 'class' || type.cls.library) return false;
  const { cls } = type;
  if (cls.virtualBases.length > 0) return true;
  if (cls.base && holdsVirtualBases(classType(cls.base))) return true;
  if (cls.secondaryBases.some((secondary) => holdsVirtualBases(classType(secondary.cls)))) return true;
  return cls.ownFields.some((field) => field.type.kind !== 'reference' && holdsVirtualBases(field.type));
}

/**
 * Whether an object of the type holds a `std::tuple`, whose element layout follows its leaf bases rather than libc++'s
 * (padding differs, `sizeof(std::tuple<char, char, int>)` among them).
 */
export function holdsTuple(type: Type): boolean {
  while (type.kind === 'array') type = type.of;
  if (type.kind !== 'class' || type.cls.library) return false;
  const { cls } = type;
  if (cls.isLibrarySource) return typeName(type).startsWith('std::tuple<');
  if (cls.base && holdsTuple(classType(cls.base))) return true;
  return cls.ownFields.some((field) => field.type.kind !== 'reference' && holdsTuple(field.type));
}

/**
 * Whether an object of a type holds a class with an empty base after the first, which the Itanium ABI places at the
 * start of the object while `classLayout` gives it a byte of its own.
 */
export function holdsEmptySecondaryBase(type: Type): boolean {
  while (type.kind === 'array') type = type.of;
  if (type.kind !== 'class' || type.cls.library) return false;
  const { cls } = type;
  if (cls.secondaryBases.some(({ cls: base }) => !base.library && !base.isPolymorphic && base.fields.length === 0))
    return true;
  if (cls.base && holdsEmptySecondaryBase(classType(cls.base))) return true;
  if (cls.secondaryBases.some((secondary) => holdsEmptySecondaryBase(classType(secondary.cls)))) return true;
  return cls.ownFields.some((field) => field.type.kind !== 'reference' && holdsEmptySecondaryBase(field.type));
}

/**
 * A base class an object of the class holds more than one subobject of, counting a virtual base once, if any
 * (`struct C : A, B {}` with `struct B : A {}`).
 */
export function repeatedBase(cls: ClassInfo): ClassInfo | undefined {
  const subobjects: ClassInfo[] = [];
  const addNonVirtual = (current: ClassInfo): void => {
    for (const base of [current.base, ...current.secondaryBases.filter((s) => !s.isVirtual).map((s) => s.cls)]) {
      if (!base || base.library) continue;
      subobjects.push(base);
      addNonVirtual(base);
    }
  };
  addNonVirtual(cls);
  for (const base of cls.virtualBases) {
    subobjects.push(base);
    addNonVirtual(base);
  }
  return subobjects.find((base, index) => subobjects.indexOf(base) !== index);
}

interface ClassLayout {
  size: number;
  align: number;
  dataSize: number;
  baseOffset: number;
  fieldOffsets?: readonly number[];
  atOrigin: ReadonlySet<ClassInfo>;
}

const completedLayouts = new WeakMap<ClassInfo, ClassLayout>();

/** The size and alignment of a class's objects, laid out as the Itanium C++ ABI lays them out. */
function classLayout(cls: ClassInfo): ClassLayout {
  const cached = completedLayouts.get(cls);
  if (cached) return cached;
  const atOrigin = new Set([cls]);
  if (cls.library && !cls.library.layoutFromFields) {
    const { size, align, fieldOffsets } = cls.library;
    return { size, align, dataSize: size, baseOffset: 0, fieldOffsets, atOrigin };
  }
  let offset = cls.isPolymorphic && !cls.base?.isPolymorphic ? 8 : 0;
  let align = Math.max(offset > 0 ? 8 : 1, cls.alignment ?? 1);
  let baseOffset = 0;
  let emptyBase: ReadonlySet<ClassInfo> | undefined;
  if (cls.base) {
    const base = classLayout(cls.base);
    // An empty base takes no room (the empty base optimization).
    if (base.dataSize > 0) {
      // The members of a derived class reuse the tail padding of a base that is not POD.
      baseOffset = Math.ceil(offset / base.align) * base.align;
      if (baseOffset === 0) for (const type of base.atOrigin) atOrigin.add(type);
      offset = baseOffset + (isPodForLayout(cls.base) ? base.size : base.dataSize);
    } else {
      emptyBase = base.atOrigin;
      for (const type of emptyBase) atOrigin.add(type);
    }
    align = Math.max(align, base.align);
  }
  const fieldOffsets: number[] = [];
  // The bit at which the next bit-field may start while bit-fields follow one another.
  let bits: number | undefined;
  const placeBits = (type: Type, width: number): number => {
    const unit = sizeOf(type) * 8;
    let at = bits ?? offset * 8;
    // A bit-field starts a new unit of its type when it would straddle one.
    if (Math.floor(at / unit) !== Math.floor((at + width - 1) / unit)) at = Math.ceil(at / unit) * unit;
    bits = at + width;
    return at;
  };
  const ownFields = cls.ownFields;
  for (const field of ownFields) {
    // A reference member takes the room of a pointer, though `sizeof` of a reference type is that of its referent.
    const type = field.type.kind === 'reference' ? pointerTo(field.type.to) : field.type;
    const fieldAlign = Math.max(alignOf(type), field.alignment ?? 1);
    // Every member of a union starts at its beginning.
    if (cls.isUnion) {
      fieldOffsets[field.index] = 0;
      offset = Math.max(offset, field.bitWidth === undefined ? sizeOf(type) : Math.ceil(field.bitWidth / 8));
      align = Math.max(align, fieldAlign);
      continue;
    }
    if (field.bitWidth !== undefined) {
      fieldOffsets[field.index] = Math.floor(placeBits(type, field.bitWidth) / 8);
      align = Math.max(align, fieldAlign);
      continue;
    }
    if (bits !== undefined) offset = Math.ceil(bits / 8);
    bits = undefined;
    const at = Math.ceil(offset / fieldAlign) * fieldAlign;
    const members = at === 0 ? typesAtOrigin(type) : undefined;
    const hasConflict = members && emptyBase && [...members].some((member) => emptyBase.has(member));
    if (members && !hasConflict) for (const member of members) atOrigin.add(member);
    const fieldOffset = at + (hasConflict ? fieldAlign : 0);
    fieldOffsets[field.index] = fieldOffset;
    offset = fieldOffset + sizeOf(type);
    align = Math.max(align, fieldAlign);
  }
  if (bits !== undefined) offset = Math.ceil(bits / 8);
  const size = Math.ceil(offset / align) * align;
  const layout = { size: size === 0 ? 1 : size, align, dataSize: offset, baseOffset, fieldOffsets, atOrigin };
  if (cls.isComplete && !cls.library) completedLayouts.set(cls, layout);
  return layout;
}

function typesAtOrigin(type: Type): ReadonlySet<ClassInfo> | undefined {
  if (type.kind === 'class') return classLayout(type.cls).atOrigin;
  if (type.kind === 'array' && (type.length ?? 0) > 0) return typesAtOrigin(type.of);
}

/** Whether the ABI lays out a class as POD, which arm64 macOS decides by the C++11 definition ([class]p10). */
function isPodForLayout(cls: ClassInfo): boolean {
  if (cls.library) return cls.library.kind === 'array' && isPodType(cls.library.args[0]);
  if (cls.isPolymorphic || cls.constructors.length > 0 || cls.destructor) return false;
  // A standard-layout class declares all its data members in one class of its hierarchy, with the same access.
  if (cls.base && (!isPodForLayout(cls.base) || (cls.base.fields.length > 0 && cls.ownFields.length > 0))) return false;
  const [first] = cls.fields;
  return cls.fields.every((field) => field.access === first.access && !field.initializer && isPodType(field.type));
}

function isPodType(type: Type): boolean {
  if (type.kind === 'array') return isPodType(type.of);
  if (type.kind === 'class') return isPodForLayout(type.cls);
  return type.kind !== 'reference';
}

/**
 * A class and every class it derives from, each once, in the order a lookup through the bases visits them: the class
 * and its first bases, then the bases after the first, each with its own bases, and the virtual bases.
 */
export function selfAndBases(cls: ClassInfo): ClassInfo[] {
  const found: ClassInfo[] = [];
  const visit = (start: ClassInfo): void => {
    const chain = firstBaseChain(start).filter((current) => !found.includes(current));
    found.push(...chain);
    for (const current of chain) {
      for (const { cls: base } of [...current.secondaryBases, ...current.directVirtualBases]) visit(base);
    }
  };
  visit(cls);
  return found;
}

export function firstBaseChain(cls: ClassInfo): ClassInfo[] {
  const chain: ClassInfo[] = [];
  for (let current: ClassInfo | undefined = cls; current; current = current.base) chain.push(current);
  return chain;
}
