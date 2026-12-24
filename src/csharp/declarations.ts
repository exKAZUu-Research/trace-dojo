// code-gauge-allow-file fileNcss -- The declarations module keeps one stage of the C# interpreter together.
import type {
  Accessor,
  AttributeNode,
  CompilationUnit,
  ConstraintClause,
  ConstructorDeclaration,
  DestructorDeclaration,
  EventAccessorDeclaration,
  EventFieldDeclaration,
  Expression,
  ExtensionMember,
  FieldDeclaration,
  IndexerDeclaration,
  MemberDeclaration,
  MethodDeclaration,
  Modifier,
  Modifiers,
  NamespaceDeclaration,
  Parameter,
  Position,
  PropertyDeclaration,
  TypeDeclaration,
  TypeNode,
  TypeParameterDeclaration,
  UsingDirective,
  VariableDeclarator,
} from './ast';
import type { AttributeOwner, AttributeTarget, PendingAttributes } from './attributeBinder';
import { BinderBase, namespacePathOf, SPECIAL_TYPE_NAMES, type TypeContext } from './binderBase';
import { fieldEventAccessor } from './fieldEvents';
import { typeObjectOf } from './library/nativesCore';
import type { NamespaceSymbol } from './namespaces';
import {
  ASSIGNMENT_OPERATOR_NAMES,
  checkedOperatorName,
  nativeOf,
  OPERATOR_NAMES,
  UNARY_OPERATOR_NAMES,
} from './natives';
import { paramsCollectionOf } from './paramsCollections';
import {
  conflictingConstraints,
  constraintsKey,
  joinPartialMembers,
  joinPartialType,
  typeNodeKey,
  writtenDeclarationOf,
} from './partials';
import {
  type Accessibility,
  baseTypeOf,
  displayMethod,
  displayType,
  displayTypeSymbol,
  ERROR_TYPE,
  FieldSymbol,
  interfacesOf,
  isDynamicType,
  isReferenceType,
  isRefLikeType,
  isRestrictedType,
  isSpecial,
  isValueType,
  MethodSymbol,
  type NamedType,
  namedType,
  operatorSignature,
  type ParameterSymbol,
  PropertySymbol,
  refKeyword,
  sameType,
  sameUpToDynamic,
  specialOf,
  substitute,
  type Substitution,
  substitutionOf,
  type Type,
  typeKey,
  TypeParameterSymbol,
  TypeSymbol,
  VOID_TYPE,
  withoutNullable,
} from './types';
import { isKnownLibraryMember } from './unavailable';

/** The `using` directives of a namespace declaration, with the namespace their targets resolve in. */
interface UsingLevel {
  usings: readonly UsingDirective[];
  namespace: NamespaceSymbol[];
}

/** A type declared in source, with where its names resolve. */
export interface DeclaredType {
  symbol: TypeSymbol;
  declaration: TypeDeclaration;
  context: TypeContext;
}

/** The element types a fixed-size buffer may have. */
const FIXED_BUFFER_ELEMENTS = new Set([
  'bool',
  'byte',
  'short',
  'int',
  'long',
  'char',
  'sbyte',
  'ushort',
  'uint',
  'ulong',
  'float',
  'double',
]);

/** Declares the types and members of compilation units: the library's, then a program's. */
export class DeclarationBinder extends BinderBase {
  readonly declaredTypes: DeclaredType[] = [];
  /** The contexts of the methods' signatures and bodies, which include their type parameters. */
  readonly methodContexts = new Map<MethodSymbol, TypeContext>();
  /** The context of the part of a partial type that declares each field, whose initializer reads its usings. */
  readonly fieldContexts = new Map<FieldSymbol, TypeContext>();
  protected isLibraryUnit = false;
  /** The attributes of the declarations, which the compiler binds once every type is declared. */
  readonly pendingAttributes: PendingAttributes[] = [];

  /** Keeps a declaration's attributes for binding, with the targets their specifiers may name instead. */
  protected collectAttributes(
    attributes: AttributeNode[] | undefined,
    target: AttributeTarget,
    owner: AttributeOwner | undefined,
    context: TypeContext,
    specifiers: PendingAttributes['specifiers'],
    parameters?: readonly ParameterSymbol[]
  ): void {
    if (attributes && attributes.length > 0)
      this.pendingAttributes.push({ attributes, target, owner, context, specifiers, parameters });
  }

  /** Declares every type of a unit and its members, in the order that inheritance needs. */
  // code-gauge-allow functionCognitiveComplexity -- Each branch handles one case of the C# rule that the function applies.
  // code-gauge-allow functionNcss -- Each branch handles one case of the C# rule that the function applies.
  declareUnit(unit: CompilationUnit, root: NamespaceSymbol, isLibrary: boolean): DeclaredType[] {
    this.isLibraryUnit = isLibrary;
    const start = this.declaredTypes.length;
    const rootContext: TypeContext = { namespace: [root], usings: [], type: undefined, methodTypeParameters: [] };
    this.collectMembers(unit.members, root, rootContext, []);
    const declared = this.declaredTypes.slice(start);
    // Usings resolve once every namespace exists, since a using may name a namespace declared later.
    if (!isLibrary && unit.options) this.implicitUsings = unit.options.implicitUsings;
    for (const type of declared) this.importInto(type.context, this.namespaceUsings.get(type) ?? [], unit.usings);
    for (const part of this.unimportedParts.splice(0)) this.importInto(part.context, part.usingChain, unit.usings);
    for (const type of declared) this.resolveBases(type);
    this.breakInheritanceCycles(declared);
    const ordered = this.orderByInheritance(declared);
    for (const type of ordered) this.resolveConstraints(type);
    for (const type of ordered) this.declareMembers(type);
    for (const type of ordered) this.assignSlots(type.symbol);
    if (isLibrary) {
      // The library's overrides need their links for virtual calls, though its declarations need no other checks.
      for (const type of ordered) for (const method of type.symbol.methods) this.resolveOverride(method, type.symbol);
      for (const type of ordered)
        for (const property of type.symbol.properties) this.resolvePropertyOverride(property, type.symbol);
      for (const type of ordered) this.checkLibraryInterfaces(type.symbol);
    } else {
      for (const type of ordered) this.checkInheritance(type);
      for (const type of ordered) this.checkAccessibility(type.symbol);
    }
    return ordered;
  }

  // code-gauge-allow functionCognitiveComplexity -- Each branch handles one case of the C# rule that the function applies.
  /** Checks that each member's types are at least as accessible as the member, as CS0050 to CS0061 require. */
  private checkAccessibility(symbol: TypeSymbol): void {
    const display = displayTypeSymbol(symbol);
    const check = (
      types: Type[],
      member: Accessibility,
      row: number,
      code: string,
      message: (type: string) => string
    ): void => {
      const limit = effectiveRank(member, symbol);
      const narrower = types.find((type) => typeRank(type) < limit);
      if (narrower) this.error(row, code, `アクセシビリティに一貫性がありません。${message(displayType(narrower))}`);
    };
    if (symbol.baseType && symbol.kind === 'class') {
      check(
        [symbol.baseType],
        symbol.access,
        symbol.row,
        'CS0060',
        (type) => `基底クラス '${type}' のアクセシビリティはクラス '${display}' よりも低く設定されています`
      );
    }
    for (const field of symbol.fields) {
      if (field.property || field.isEvent || field.name.startsWith('<')) continue;
      check(
        [field.type],
        field.access,
        field.row,
        'CS0052',
        (type) =>
          `フィールド型 '${type}' のアクセシビリティはフィールド '${display}.${field.name}' よりも低く設定されています`
      );
    }
    for (const property of symbol.properties) {
      if (property.isIndexer) continue;
      check(
        [property.type],
        property.access,
        property.row,
        'CS0053',
        (type) =>
          `プロパティ型 '${type}' のアクセシビリティはプロパティ '${display}.${property.name}' よりも低く設定されています`
      );
    }
    for (const method of [...symbol.methods, ...symbol.constructors]) {
      if (method.kind === 'operator') {
        this.checkOperatorAccessibility(method, check);
        continue;
      }
      if (method.isExtensionBlockMember) {
        this.checkExtensionMemberAccessibility(method, check);
        continue;
      }
      if (method.kind !== 'method' && method.kind !== 'constructor') continue;
      const name = displayMethodIn(method, symbol.declaredType);
      if (method.kind === 'method')
        check(
          [method.returnType],
          method.access,
          method.row,
          'CS0050',
          (type) => `戻り値の型 '${type}' のアクセシビリティはメソッド '${name}' よりも低く設定されています`
        );
      check(
        method.parameters.map((parameter) => parameter.type),
        method.access,
        method.row,
        'CS0051',
        (type) => `パラメーター型 '${type}' のアクセシビリティはメソッド '${name}' よりも低く設定されています`
      );
    }
  }

  /**
   * An extension block's member checked as Roslyn names it, with the block's receiver among its parameters: a method's
   * CS0050 and CS0051, and a property's CS0053 and CS0055, once, by its getter.
   */
  private checkExtensionMemberAccessibility(
    method: MethodSymbol,
    check: (types: Type[], member: Accessibility, row: number, code: string, message: (type: string) => string) => void
  ): void {
    const name = displayExtensionMember(method);
    const parameters = [
      ...(method.staticExtensionOf ? [method.staticExtensionOf] : []),
      ...method.parameters.map((parameter) => parameter.type),
    ];
    if (method.extensionProperty) {
      if (!method.name.startsWith('get_')) return;
      check(
        [method.returnType],
        method.access,
        method.row,
        'CS0053',
        (type) => `プロパティ型 '${type}' のアクセシビリティはプロパティ '${name}' よりも低く設定されています`
      );
      const limit = effectiveRank(method.access, method.owner);
      const narrower = parameters.find((type) => typeRank(type) < limit);
      if (narrower)
        this.error(
          method.row,
          'CS0055',
          `アクセシビリティに一貫性がありません: パラメーターの型 '${displayType(narrower)}' はインデクサーまたはプロパティ '${name}' よりもアクセス性が低くなっています`
        );
      return;
    }
    check(
      [method.returnType],
      method.access,
      method.row,
      'CS0050',
      (type) => `戻り値の型 '${type}' のアクセシビリティはメソッド '${name}' よりも低く設定されています`
    );
    check(
      parameters,
      method.access,
      method.row,
      'CS0051',
      (type) => `パラメーター型 '${type}' のアクセシビリティはメソッド '${name}' よりも低く設定されています`
    );
  }

  /** CS0056 and CS0057 for an operator, an extension block's included, whose types are less accessible than it. */
  private checkOperatorAccessibility(
    method: MethodSymbol,
    check: (types: Type[], member: Accessibility, row: number, code: string, message: (type: string) => string) => void
  ): void {
    const parameters = method.parameters.map((parameter) => displayType(parameter.type)).join(', ');
    const owner =
      method.isExtensionBlockMember || method.staticExtensionOf
        ? displayExtensionBlock(method)
        : displayTypeSymbol(method.owner);
    const name = operatorSignature(owner, method.operatorToken as string, method, parameters);
    check(
      [method.returnType],
      method.access,
      method.row,
      'CS0056',
      (type) => `戻り値の型 '${type}' のアクセシビリティは演算子 '${name}' よりも低く設定されています`
    );
    check(
      method.parameters.map((parameter) => parameter.type),
      method.access,
      method.row,
      'CS0057',
      (type) => `パラメーター型 '${type}' のアクセシビリティは演算子 '${name}' よりも低く設定されています`
    );
  }

  /** The `using` directives of the namespaces around each type, outermost first. */
  private readonly namespaceUsings = new Map<DeclaredType, UsingLevel[]>();
  /**
   * The context of each later part of a partial type, by its members and its base list, since each part's names resolve
   * with the usings of its own namespace declarations.
   */
  private readonly partContexts = new WeakMap<object, TypeContext>();
  /** The later parts' contexts that the unit being declared has yet to import its usings into. */
  private readonly unimportedParts: { context: TypeContext; usingChain: UsingLevel[] }[] = [];

  private collectMembers(
    members: (TypeDeclaration | NamespaceDeclaration)[],
    namespace: NamespaceSymbol,
    context: TypeContext,
    usingChain: UsingLevel[]
  ): void {
    for (const member of members) {
      if (member.kind === 'namespace') {
        for (const using of member.usings)
          if (using.isGlobal)
            this.error(using, 'CS8914', 'グローバル using ディレクティブを名前空間宣言で使用することはできません。');
        const inner = namespace.resolve(member.name, true) as NamespaceSymbol;
        const namespaces = [
          inner,
          ...this.namespacesAt(namespacePathOf(inner)).filter((candidate) => candidate !== inner),
        ];
        this.collectMembers(member.members, inner, { ...context, namespace: namespaces }, [
          ...usingChain,
          { usings: member.usings, namespace: namespaces },
        ]);
      } else {
        this.declareType(member, namespace, undefined, context, usingChain);
      }
    }
  }

  // code-gauge-allow functionNcss -- One case per kind of syntax or value that the function handles.
  // code-gauge-allow functionCognitiveComplexity -- Each branch handles one case of the C# rule that the function applies.
  private declareType(
    declaration: TypeDeclaration,
    namespace: NamespaceSymbol,
    containing: TypeSymbol | undefined,
    outer: TypeContext,
    usingChain: UsingLevel[]
  ): void {
    if (this.joinsPartialType(declaration, namespace, containing, usingChain)) return;
    const symbol = new TypeSymbol(
      declaration.name,
      declaration.typeKind,
      containing ? containing.namespace : namespace.fullName,
      containing
    );
    symbol.declaration = declaration;
    symbol.isLibrary = this.isLibraryUnit;
    symbol.isRecord = declaration.isRecord;
    symbol.row = declaration.row;
    applyTypeModifiers(symbol, declaration, containing);
    symbol.isRefLike = declaration.isRefStruct;
    symbol.typeParameters = declaration.typeParameters.map(
      (parameter, index) => new TypeParameterSymbol(parameter.name, symbol, index, parameter.variance)
    );
    this.checkTypeModifiers(declaration, containing);
    const fullName = symbol.containing
      ? undefined
      : `${symbol.namespace ? `${symbol.namespace}.` : ''}${symbol.metadataName}`;
    if (this.isLibraryUnit && fullName) {
      const special = SPECIAL_TYPE_NAMES[fullName];
      if (special) {
        symbol.special = special;
        this.library.specials.set(special, symbol);
      }
      if (fullName.startsWith('System.ValueTuple`')) {
        symbol.special = 'valueTuple';
        this.library.valueTuples.set(symbol.typeParameters.length, symbol);
      }
    }
    if (containing) {
      if (
        containing.nestedTypes.some(
          (other) => other.name === symbol.name && other.typeParameters.length === symbol.typeParameters.length
        )
      ) {
        this.error(
          declaration,
          'CS0102',
          `型 '${displayTypeSymbol(containing)}' は既に '${symbol.name}' の定義を含んでいます`
        );
      }
      containing.nestedTypes.push(symbol);
    } else {
      if (namespace.findType(symbol.name, symbol.typeParameters.length)) {
        this.error(
          declaration,
          'CS0101',
          `名前空間 '${namespace.fullName || '<global namespace>'}' は既に '${symbol.name}' の定義を含んでいます`
        );
      }
      namespace.addType(symbol);
    }
    const context: TypeContext = { namespace: outer.namespace, usings: [], type: symbol, methodTypeParameters: [] };
    const declared = { symbol, declaration, context };
    this.collectAttributes(declaration.attributes, typeTarget(declaration), symbol, context, { type: symbol });
    for (const [index, parameter] of declaration.typeParameters.entries())
      this.collectAttributes(parameter.attributes, 'genericParameter', symbol.typeParameters[index], context, {
        typevar: symbol.typeParameters[index],
      });
    this.declaredTypes.push(declared);
    this.namespaceUsings.set(declared, usingChain);
    for (const member of declaration.members) {
      if (member.kind === 'type') this.declareType(member, namespace, symbol, context, usingChain);
    }
  }

  /**
   * Adds a declaration to an earlier part of the same partial type, telling whether it did; a type declared twice
   * without `partial` on both or on one is left to the duplicate checks, which report CS0101 or CS0260.
   */
  private joinsPartialType(
    declaration: TypeDeclaration,
    namespace: NamespaceSymbol,
    containing: TypeSymbol | undefined,
    usingChain: UsingLevel[]
  ): boolean {
    if (this.isLibraryUnit) return false;
    const arity = declaration.typeParameters.length;
    const existing = containing
      ? containing.nestedTypes.find((other) => other.name === declaration.name && other.typeParameters.length === arity)
      : namespace.types
          .get(declaration.name)
          ?.find((other) => other.typeParameters.length === arity && !other.isLibrary);
    const first = existing && this.declaredTypes.find((type) => type.symbol === existing);
    if (!first) return false;
    const isPartial = declaration.modifiers.set.has('partial');
    const wasPartial = first.declaration.modifiers.set.has('partial');
    if (!isPartial && !wasPartial) return false;
    if (!isPartial || !wasPartial) {
      const lacking = isPartial ? first.declaration : declaration;
      this.error(
        lacking,
        'CS0260',
        `partial 修飾子が型 '${displayTypeSymbol(first.symbol)}' にありません。この型の別の部分宣言が存在します`
      );
      return true;
    }
    this.checkTypeModifiers(declaration, containing);
    joinPartialType(first.declaration, declaration, (position, code, message) => this.error(position, code, message));
    // The modifiers any part writes apply to the whole type (C# spec §15.2.2).
    applyTypeModifiers(first.symbol, first.declaration, containing);
    const context = this.partContext(first, declaration, usingChain);
    this.collectAttributes(declaration.attributes, typeTarget(declaration), first.symbol, context, {
      type: first.symbol,
    });
    for (const member of declaration.members) {
      if (member.kind === 'type') this.declareType(member, namespace, first.symbol, first.context, usingChain);
    }
    return true;
  }

  /**
   * Reports the modifiers that the kind of a member may not have, which other kinds may (CS0106, CS0267, CS1519), and
   * drops them, so that the member's other checks do not take it as having them.
   */
  // code-gauge-allow functionCognitiveComplexity -- The branches choose among the modifier errors Roslyn reports for a member kind (CS1519, CS0681, CS0106, CS0267).
  private dropInvalidModifiers(member: Exclude<MemberDeclaration, DestructorDeclaration>): void {
    // A type other than a class is its own kind, as `abstract`, `sealed`, and `static` are a class's alone.
    const kind =
      member.kind === 'field' && member.modifiers.set.has('const')
        ? 'const'
        : member.kind === 'type' && member.typeKind !== 'class'
          ? member.typeKind
          : member.kind;
    const invalid = invalidModifiers(member, kind);
    for (const modifier of invalid) {
      const position = member.modifiers.positions.get(modifier) ?? member;
      if (modifier === 'async' && kind === 'const')
        this.error(position, 'CS1519', "メンバー宣言のトークン 'const' が無効です");
      else if (modifier === 'abstract' && (kind === 'field' || kind === 'const'))
        this.error(
          position,
          'CS0681',
          "修飾子 'abstract' はフィールドで有効ではありません。プロパティを使用してください。"
        );
      else this.error(position, 'CS0106', `修飾子 '${modifier}' がこの項目に対して有効ではありません`);
    }
    if (kind === 'field' && member.modifiers.set.has('partial'))
      this.error(
        member.modifiers.positions.get('partial') ?? member,
        'CS0267',
        "'partial' 修飾子は、'class'、'record'、'struct'、'interface'、'event'、インスタンス コンストラクター名、またはメソッドまたはプロパティの戻り値の型の直前にのみ使用できます。"
      );
    if (invalid.size > 0)
      member.modifiers = {
        set: new Set([...member.modifiers.set].filter((modifier) => !invalid.has(modifier))),
        positions: member.modifiers.positions,
      };
  }

  /** The context of a later part of a partial type, whose usings its members, bases, and constraints resolve with. */
  private partContext(first: DeclaredType, part: TypeDeclaration, usingChain: UsingLevel[]): TypeContext {
    const context: TypeContext = { ...first.context, usings: [] };
    this.unimportedParts.push({ context, usingChain });
    for (const node of [part.bases, part.constraints, ...part.members]) this.partContexts.set(node, context);
    return context;
  }

  private checkTypeModifiers(declaration: TypeDeclaration, containing: TypeSymbol | undefined): void {
    this.dropInvalidModifiers(declaration);
    if (declaration.modifiers.set.has('file') && containing)
      this.error(
        declaration,
        'CS9054',
        `ファイル ローカル型 '${displayTypeSymbol(containing)}.${declaration.name}' は、最上位レベルの型で定義する必要があります。'${displayTypeSymbol(containing)}.${declaration.name}' は入れ子にされた型です。`
      );
    const modifiers = declaration.modifiers;
    if (!containing && (modifiers.set.has('private') || modifiers.set.has('protected'))) {
      this.error(
        declaration,
        'CS1527',
        '名前空間で定義された要素は明示的に private、protected、protected internal、または private protected に宣言することはできません'
      );
    }
    if (modifiers.set.has('abstract') && modifiers.set.has('sealed')) {
      this.error(
        declaration,
        'CS0418',
        `'${declaration.name}': 抽象型を sealed または static に指定することはできません`
      );
    }
  }

  private resolveBases(type: DeclaredType): void {
    const { symbol, declaration, context } = type;
    if (symbol.kind === 'enum') {
      this.resolveEnumUnderlying(type);
      return;
    }
    if (symbol.kind === 'delegate') {
      symbol.baseType = this.wellKnown.multicastDelegate;
      return;
    }
    // Each part's list is checked as written, and a base that another part names too is the same base.
    for (const [part, nodes] of [declaration.bases, ...(declaration.laterPartBases ?? [])].entries()) {
      const own: BaseListPart = { isLater: part > 0, interfaces: [], hasClass: false };
      const partContext = this.partContexts.get(nodes) ?? context;
      for (const [index, node] of nodes.entries())
        this.addBase(symbol, node, this.resolveType(node, partContext), index, own);
    }
    if (symbol.kind === 'struct') symbol.baseType = this.wellKnown.valueType;
    else if (symbol.kind === 'class' && !symbol.baseType && symbol !== this.library.specials.get('object'))
      symbol.baseType = this.objectType;
    if (
      symbol.kind === 'class' &&
      declaration.isRecord &&
      symbol.baseType &&
      !symbol.baseType.symbol.isRecord &&
      symbol.baseType.symbol !== this.objectType.symbol
    ) {
      symbol.baseType = this.objectType;
    }
  }

  private resolveEnumUnderlying({ symbol, declaration, context }: DeclaredType): void {
    symbol.baseType = this.wellKnown.enum;
    const underlying = declaration.enumUnderlyingType
      ? this.resolveType(declaration.enumUnderlyingType, context)
      : this.intType;
    const allowed = ['byte', 'sbyte', 'short', 'ushort', 'int', 'uint', 'long', 'ulong'];
    if (underlying.kind !== 'named' || !allowed.includes(underlying.symbol.special ?? '')) {
      this.error(
        declaration,
        'CS1008',
        'byte、sbyte、short、ushort、int、uint、long または ulong のいずれかの型を使用してください'
      );
      symbol.enumUnderlying = this.intType;
    } else {
      symbol.enumUnderlying = underlying;
    }
  }

  /** Adds one type of a declaration's base list as an interface or the base class, reporting an invalid one. */
  private addBase(symbol: TypeSymbol, node: TypeNode, baseType: Type, index: number, part: BaseListPart): void {
    if (baseType.kind === 'error') return;
    if (baseType.kind !== 'named') {
      this.error(
        node,
        'CS0527',
        `インターフェイス リストの型 '${displayType(baseType)}' はインターフェイスではありません`
      );
      return;
    }
    if (baseType.symbol.kind === 'interface') {
      const isRepeated = part.interfaces.some((existing) => sameType(existing, baseType));
      part.interfaces.push(baseType);
      if (isRepeated)
        this.error(node, 'CS0528', `'${displayType(baseType)}' は既にインターフェイス リストに存在します`);
      else if (symbol.interfaces.some((existing) => sameType(existing, baseType))) return;
      symbol.interfaces.push(baseType);
      return;
    }
    if (!symbol.isLibrary && isNativeStateClass(baseType.symbol))
      this.unsupported(node, `${baseType.symbol.name} を継承したクラス`);
    const repeatsBase = part.isLater && index === 0 && symbol.baseType && sameType(symbol.baseType, baseType);
    const isInvalid = !repeatsBase && this.reportsInvalidBaseClass(symbol, node, baseType, index, part);
    // A class in the list, even an invalid one, makes a later class in the same list a second base class (CS1721).
    part.hasClass = true;
    if (!repeatsBase && !isInvalid) symbol.baseType = baseType;
  }

  private reportsInvalidBaseClass(
    symbol: TypeSymbol,
    node: TypeNode,
    baseType: NamedType,
    index: number,
    part: BaseListPart
  ): boolean {
    if (symbol.kind === 'class' && index > 0 && part.hasClass) {
      this.error(
        node,
        'CS1721',
        `クラス '${displayTypeSymbol(symbol)}' は複数の基底クラス ('${displayType(symbol.baseType ?? this.objectType)}' と '${displayType(baseType)}') を持つことができません`
      );
      return true;
    }
    if (symbol.kind === 'class' && index > 0) {
      this.error(
        node,
        'CS1722',
        `基底クラス '${displayType(baseType)}' は、すべてのインターフェイスより前に指定する必要があります`
      );
      return true;
    }
    if (symbol.kind === 'class' && part.isLater && symbol.baseType) {
      // The parts of a partial class each name a base class of their own.
      this.error(
        symbol.row,
        'CS0263',
        `'${displayTypeSymbol(symbol)}' の partial 宣言では、異なる基底クラスを指定してはいけません`
      );
      return true;
    }
    if (symbol.kind !== 'class') {
      this.error(
        node,
        'CS0527',
        `インターフェイス リストの型 '${displayType(baseType)}' はインターフェイスではありません`
      );
      return true;
    }
    if (baseType.symbol.isStatic) {
      this.error(
        node,
        'CS0709',
        `'${displayTypeSymbol(symbol)}': 静的クラス '${displayType(baseType)}' から派生することはできません`
      );
      return true;
    }
    if (isDynamicType(baseType)) {
      this.error(node, 'CS1965', `'${displayTypeSymbol(symbol)}': 動的な型から派生することはできません`);
      return true;
    }
    if (baseType.symbol.isSealed) {
      this.error(
        node,
        'CS0509',
        `'${displayTypeSymbol(symbol)}': シール型 '${displayType(baseType)}' から派生することはできません`
      );
      return true;
    }
    if (
      !symbol.isLibrary &&
      ['valueType', 'enum', 'array', 'delegate', 'multicastDelegate'].includes(baseType.symbol.special ?? '')
    ) {
      this.error(
        node,
        'CS0644',
        `'${displayTypeSymbol(symbol)}' は特殊クラス '${displayType(baseType)}' から派生することはできません`
      );
      return true;
    }
    if (symbol.isRecord && !baseType.symbol.isRecord && baseType.symbol !== this.objectType.symbol) {
      this.error(node, 'CS8864', "レコードは、レコードまたは 'object' からのみ継承できます。");
      return true;
    }
    return false;
  }

  /**
   * Reports each class whose base class leads back to it (CS0146) and each interface that one of its base interfaces
   * leads back to (CS0529), as Roslyn does for every type in the cycle, and then cuts the cycles.
   */
  private breakInheritanceCycles(types: DeclaredType[]): void {
    const cyclicClasses: TypeSymbol[] = [];
    const cyclicInterfaces: [TypeSymbol, NamedType][] = [];
    for (const { symbol, declaration } of types) {
      if (symbol.kind === 'interface') {
        for (const face of symbol.interfaces) {
          if (!reachesInterface(face.symbol, symbol)) continue;
          this.error(
            declaration,
            'CS0529',
            `継承インターフェイス '${displayType(face)}' により、'${displayTypeSymbol(symbol)}' のインターフェイス階層内で循環参照が発生します`
          );
          cyclicInterfaces.push([symbol, face]);
        }
      } else if (symbol.baseType && reachesBase(symbol.baseType.symbol, symbol)) {
        this.error(
          declaration,
          'CS0146',
          `'${displayType(symbol.baseType)}' と '${displayTypeSymbol(symbol)}' を含む、循環する基本データ型の依存関係です`
        );
        cyclicClasses.push(symbol);
      }
    }
    for (const symbol of cyclicClasses) symbol.baseType = this.objectType;
    for (const [symbol, face] of cyclicInterfaces)
      symbol.interfaces = symbol.interfaces.filter((other) => other !== face);
  }

  /** Orders types so that every type follows its base class and its containing type, reporting cycles. */
  private orderByInheritance(types: DeclaredType[]): DeclaredType[] {
    const ordered: DeclaredType[] = [];
    const state = new Map<TypeSymbol, 'visiting' | 'done'>();
    const bySymbol = new Map(types.map((type) => [type.symbol, type]));
    const visit = (type: DeclaredType): void => {
      const current = state.get(type.symbol);
      if (current === 'done') return;
      if (current === 'visiting') {
        this.error(
          type.declaration,
          'CS0146',
          `'${displayTypeSymbol(type.symbol)}' と '${displayType(type.symbol.baseType ?? this.objectType)}' を含む、循環する基本データ型の依存関係です`
        );
        type.symbol.baseType = this.objectType;
        return;
      }
      state.set(type.symbol, 'visiting');
      const dependencies = [
        type.symbol.baseType?.symbol,
        type.symbol.containing,
        ...type.symbol.interfaces.map((face) => face.symbol),
      ];
      for (const dependency of dependencies) {
        const declared = dependency ? bySymbol.get(dependency) : undefined;
        if (declared) visit(declared);
      }
      state.set(type.symbol, 'done');
      ordered.push(type);
    };
    for (const type of types) visit(type);
    return ordered;
  }

  private resolveConstraints(type: DeclaredType): void {
    const { constraints, laterPartConstraints = [] } = type.declaration;
    // A later part's clauses, which the first part takes when it has none, resolve with that part's usings.
    this.applyConstraints(type.symbol.typeParameters, constraints, this.partContexts.get(constraints) ?? type.context);
    const conflicting = new Set<TypeParameterSymbol>();
    for (const clauses of laterPartConstraints) this.checkPartConstraints(type, clauses, conflicting);
  }

  /** Reports a later part's clauses, written as the first part's, that name other types in that part's usings. */
  private checkPartConstraints(
    type: DeclaredType,
    clauses: ConstraintClause[],
    conflicting: Set<TypeParameterSymbol>
  ): void {
    const context = this.partContexts.get(clauses) ?? type.context;
    const { typeParameters } = type.symbol;
    const generic = `${type.symbol.name}<${typeParameters.map((parameter) => parameter.name).join(', ')}>`;
    const firstClauses = type.declaration.constraints;
    const firstContext = this.partContexts.get(firstClauses) ?? type.context;
    // Each part's types as written, an unresolved one included, which the first part's checks may have left out.
    const typesOf = (written: ConstraintClause[], name: string, writtenContext: TypeContext): Type[] =>
      written
        .filter((clause) => clause.name === name)
        .flatMap((clause) => clause.constraints)
        .flatMap((constraint) =>
          constraint.kind === 'type' ? [this.resolveType(constraint.type, writtenContext)] : []
        );
    // Roslyn resolves the part's constraint types, reporting what it cannot, before it compares any parameter's.
    const writtenTypes = typeParameters.map((parameter) => typesOf(clauses, parameter.name, context));
    for (const [index, parameter] of typeParameters.entries()) {
      const firstTypes = this.quietly(() => typesOf(firstClauses, parameter.name, firstContext)) ?? [];
      const written = writtenTypes[index];
      const same =
        constraintsKey(firstClauses, parameter.name, false) === constraintsKey(clauses, parameter.name, false) &&
        written.length === firstTypes.length &&
        written.every((each) => firstTypes.some((constraint) => sameType(constraint, each)));
      // Roslyn reports a type parameter's conflict once, however many parts disagree.
      if (same || conflicting.has(parameter)) continue;
      conflicting.add(parameter);
      this.error(type.declaration, 'CS0265', conflictingConstraints(generic, parameter.name));
    }
  }

  /** A constraint by a type: an interface, a class that is not sealed, or a type parameter not leading back to this one. */
  private applyTypeConstraint(
    parameter: TypeParameterSymbol,
    constraint: Extract<ConstraintClause['constraints'][number], { kind: 'type' }>,
    context: TypeContext
  ): void {
    const constraintType = this.resolveType(constraint.type, context);
    if (isDynamicType(constraintType)) this.error(constraint, 'CS1967', '制約を動的な型にすることはできません');
    else if (
      constraintType.kind === 'named' &&
      constraintType.symbol.isSealed &&
      constraintType.symbol.kind !== 'interface' &&
      !this.isLibraryUnit &&
      constraintType.symbol.special !== 'enum'
    ) {
      this.error(
        constraint,
        'CS0701',
        `'${displayType(constraintType)}' は有効な制約ではありません。制約として使用された型はインターフェイス、非シール クラス、または型パラメーターでなければなりません。`
      );
    }
    // A constraint that leads back to its own parameter, as `where T : U where U : T`, is circular (CS0454).
    if (constraintType.kind === 'typeParameter' && constrainsBackTo(constraintType.symbol, parameter, new Set())) {
      this.error(
        constraint,
        'CS0454',
        `'${constraintType.symbol.name}' と '${parameter.name}' を含む、循環制約の依存関係です`
      );
      return;
    }
    if (constraintType.kind !== 'error') parameter.constraintTypes.push(constraintType);
  }

  // code-gauge-allow functionCognitiveComplexity -- Each branch handles one case of the C# rule that the function applies.
  // code-gauge-allow functionNcss -- One case per kind of syntax or value that the function handles.
  protected applyConstraints(
    parameters: TypeParameterSymbol[],
    clauses: ConstraintClause[],
    context: TypeContext,
    isExplicitImplementation = false
  ): void {
    for (const clause of clauses) {
      const parameter = parameters.find((candidate) => candidate.name === clause.name);
      if (!parameter) {
        this.error(
          clause,
          'CS0699',
          `'${context.type?.name ?? ''}' は、型のパラメーター '${clause.name}' を定義しません`
        );
        continue;
      }
      for (const [index, constraint] of clause.constraints.entries()) {
        if (index > 0 && ['class', 'struct', 'unmanaged', 'notnull', 'default'].includes(constraint.kind)) {
          this.error(
            constraint,
            'CS0449',
            "'class'、'struct'、'unmanaged'、'notnull'、'default' の制約を組み合わせたり、複製したりすることはできません。これらは制約リストの最初に指定する必要があります。"
          );
          continue;
        }
        switch (constraint.kind) {
          case 'class': {
            parameter.hasReferenceConstraint = true;
            break;
          }
          case 'struct': {
            parameter.hasValueConstraint = true;
            break;
          }
          case 'new': {
            parameter.hasConstructorConstraint = true;
            break;
          }
          case 'notnull': {
            parameter.hasNotNullConstraint = true;
            break;
          }
          case 'allowsRefStruct': {
            parameter.allowsRefStruct = true;
            break;
          }
          case 'unmanaged': {
            parameter.hasUnmanagedConstraint = true;
            parameter.hasValueConstraint = true;
            break;
          }
          case 'default': {
            // `default` only tells an override's `T?` from a nullable value type, which needs no check at run time.
            const owner = parameter.owner;
            parameter.hasDefaultConstraint = true;
            // An explicit implementation's interface is resolved after its constraints.
            if (!(owner instanceof MethodSymbol) || !(owner.isOverride || isExplicitImplementation))
              this.error(
                constraint,
                'CS8823',
                "'default' 制約は、オーバーライドおよび明示的なインターフェイスの実装メソッドでのみ有効です。"
              );
            break;
          }
          case 'type': {
            this.applyTypeConstraint(parameter, constraint, context);
            break;
          }
        }
      }
    }
  }

  private declareMembers(type: DeclaredType): void {
    const { symbol, declaration } = type;
    if (symbol.kind === 'enum') {
      this.declareEnumMembers(type);
      return;
    }
    if (symbol.kind === 'delegate') {
      this.declareDelegateInvoke(type);
      return;
    }
    if (!this.isLibraryUnit)
      joinPartialMembers(
        declaration,
        (position, code, message) => this.error(position, code, message),
        (member, node) => this.partialParameterKey(type, member, node)
      );
    if (declaration.primaryParameters) this.declarePrimaryParameters(type);
    for (const member of declaration.members) this.declareMember(this.partOf(type, member), member);
    if (!this.isLibraryUnit) {
      this.checkTruthOperators(symbol);
      this.checkOperatorPairs(symbol);
    }
    if (symbol.isRecord) this.declareRecordMembers(type);
    this.declareImplicitConstructors(type);
  }

  private checkReadonlyMember(
    type: DeclaredType,
    member: Exclude<MemberDeclaration, { kind: 'type' | 'destructor' | 'field' }>
  ): void {
    const accessors = member.kind === 'property' || member.kind === 'indexer' ? member.accessors : [];
    const position =
      member.modifiers.positions.get('readonly') ??
      accessors.find((accessor) => accessor.modifiers.set.has('readonly'));
    if (!position || type.symbol.isValueType) return;
    this.error(position, 'CS0106', "修飾子 'readonly' がこの項目に対して有効ではありません");
  }

  /** A type as the part that declares a member sees it, whose usings may be its own. */
  private partOf(type: DeclaredType, member: MemberDeclaration): DeclaredType {
    const context = this.partContexts.get(writtenDeclarationOf(member));
    return context ? { ...type, context } : type;
  }

  // code-gauge-allow functionNcss -- One case per kind of member declaration.
  private declareMember(type: DeclaredType, member: MemberDeclaration): void {
    const { symbol } = type;
    // A nested type's modifiers are checked with its declaration.
    if (member.kind !== 'type' && member.kind !== 'destructor') this.dropInvalidModifiers(member);
    if (member.kind !== 'type' && member.kind !== 'destructor' && member.kind !== 'field')
      this.checkReadonlyMember(type, member);
    switch (member.kind) {
      case 'field': {
        for (const declarator of member.declarators) this.declareField(type, member, declarator);
        break;
      }
      case 'event': {
        for (const declarator of member.declarators) this.declareEvent(type, member, declarator);
        break;
      }
      case 'eventAccessors': {
        this.declareEventAccessors(type, member);
        break;
      }
      case 'method': {
        this.declareMethodMember(type, member);
        break;
      }
      case 'constructor': {
        this.declareConstructor(type, member);
        break;
      }
      case 'destructor': {
        if (symbol.kind !== 'class') this.error(member, 'CS0575', 'クラスのみがデストラクターを含むことができます');
        break;
      }
      case 'property':
      case 'indexer': {
        this.declareProperty(type, member);
        break;
      }
      case 'operator': {
        this.declareOperator(type, member);
        break;
      }
      case 'type': {
        break;
      }
    }
  }

  /**
   * A partial method's parameter type as resolved, which tells its parts apart as Roslyn does: by the type, whatever
   * name, alias, or qualification spells it, and by a method type parameter's position, not its name. A type that does
   * not resolve here is reported where the member is declared, and goes by its spelling.
   */
  private partialParameterKey(
    type: DeclaredType,
    member: MethodDeclaration | PropertyDeclaration | IndexerDeclaration | ConstructorDeclaration,
    node: TypeNode | undefined
  ): string {
    if (!node) return '';
    const name = member.kind === 'indexer' ? 'this' : member.kind === 'constructor' ? '.ctor' : member.name;
    const method = new MethodSymbol(name, type.symbol, 'method');
    const own = (member.kind === 'method' ? member.typeParameters : []).map(
      (parameter, index) => new TypeParameterSymbol(parameter.name, method, index, undefined)
    );
    // Each part resolves the type with its own usings.
    const { context: partContext } = this.partOf(type, member);
    const context = { ...partContext, methodTypeParameters: [...partContext.methodTypeParameters, ...own] };
    const count = this.diagnostics.length;
    const resolved = this.quietly(() => {
      const result = this.resolveType(node, context);
      return this.diagnostics.length === count && result.kind !== 'error' ? result : undefined;
    });
    if (!resolved) return typeNodeKey(node);
    // A type parameter's key is its name, which the stand-ins make its position.
    const byPosition = new Map(
      own.map(
        (parameter, index) => [parameter, new TypeParameterSymbol(`#${index}`, method, index, undefined).type] as const
      )
    );
    return typeKey(substitute(resolved, byPosition));
  }

  /** Reports CS0215 for an `operator true` or `false` that returns another type than bool. */
  private checkTruthOperators(symbol: TypeSymbol): void {
    for (const method of symbol.methods)
      if (
        method.kind === 'operator' &&
        (method.operatorToken === 'true' || method.operatorToken === 'false') &&
        !isSpecial(method.returnType, 'bool')
      )
        this.error(method.row, 'CS0215', '演算子 true または false の戻り値の型はブール型でなければなりません');
  }

  /**
   * Reports CS0216 for an operator declared without its pair, as `==` without `!=` with the same operand and return
   * types.
   */
  private checkOperatorPairs(symbol: TypeSymbol): void {
    const operators = symbol.methods.filter((method) => method.kind === 'operator');
    for (const method of operators) {
      const pair = method.operatorToken ? OPERATOR_PAIRS[method.operatorToken] : undefined;
      // A pair already rejected for its parameter count is reported once, there.
      if (!pair || this.rejectedOperators.get(symbol)?.has(pair)) continue;
      // The operators of a generic extension block each take its type parameters as their own.
      const hasPair = operators.some((other) => {
        if (other.operatorToken !== pair || other.parameters.length !== method.parameters.length) return false;
        if (other.typeParameters.length !== method.typeParameters.length) return false;
        const substitution = this.methodSubstitution(other, method);
        // The pair returns the same type, as `bool` for both `==` and `!=`.
        return (
          sameType(substitute(other.returnType, substitution), method.returnType) &&
          other.parameters.every((parameter, index) =>
            sameType(substitute(parameter.type, substitution), method.parameters[index].type)
          )
        );
      });
      if (!hasPair)
        this.error(
          method.row ?? 0,
          'CS0216',
          `演算子 '${displayMethod(method)}' を定義するには、合致する演算子 '${pair}' が必要です`
        );
    }
    // A checked operator needs its unchecked version, of the same operands and, for a conversion, result (CS9025).
    for (const method of operators) {
      if (!method.name.startsWith('op_Checked')) continue;
      const unchecked = method.name.replace('op_Checked', 'op_');
      const hasUnchecked = operators.some(
        (other) =>
          other.name === unchecked &&
          other.parameters.length === method.parameters.length &&
          other.parameters.every((parameter, index) => sameType(parameter.type, method.parameters[index].type)) &&
          sameType(other.returnType, method.returnType)
      );
      if (!hasUnchecked) {
        const parameters = method.parameters.map((parameter) => displayType(parameter.type)).join(', ');
        const conversion =
          unchecked === 'op_Explicit' ? 'explicit' : unchecked === 'op_Implicit' ? 'implicit' : undefined;
        const shown = conversion
          ? `${conversion} operator checked ${displayType(method.returnType)}`
          : `operator checked ${method.operatorToken ?? ''}`;
        this.error(
          method.row ?? 0,
          'CS9025',
          `演算子 '${displayTypeSymbol(symbol)}.${shown}(${parameters})' を定義するには、チェックされていないバージョンの合致する演算子が必要です`
        );
      }
    }
  }

  private declareDelegateInvoke({ symbol, declaration, context }: DeclaredType): void {
    const invoke = new MethodSymbol('Invoke', symbol, 'delegateInvoke');
    invoke.access = 'public';
    invoke.parameters = this.resolveParameters(declaration.delegateParameters, context, invoke);
    invoke.returnType = declaration.delegateReturnType
      ? this.resolveReturnType(declaration.delegateReturnType, context, invoke)
      : VOID_TYPE;
    symbol.invoke = invoke;
    symbol.methods.push(invoke);
  }

  private declareField(type: DeclaredType, member: FieldDeclaration, declarator: VariableDeclarator): void {
    const { symbol, context } = type;
    const field = new FieldSymbol(declarator.name, ERROR_TYPE, symbol);
    this.fieldContexts.set(field, context);
    const declared = refTypeOf(member.type);
    const reported = this.diagnostics.length;
    field.type = this.resolveType(declared.type, context);
    // A `var` field is CS0825, which checkField reports, not an unknown type named `var`.
    if (member.type.kind === 'varType' && field.type.kind === 'error') this.diagnostics.length = reported;
    field.byRef = declared.returnsByRef;
    field.isStatic = member.modifiers.set.has('static') || member.modifiers.set.has('const');
    field.isConst = member.modifiers.set.has('const');
    field.isReadonly = member.modifiers.set.has('readonly');
    field.access = accessibilityOf(member.modifiers, symbol.kind === 'interface' ? 'public' : 'private');
    field.initializer = declarator.initializer;
    field.row = declarator.row;
    field.column = declarator.column;
    field.isRequired = member.modifiers.set.has('required');
    if (field.isRequired) this.checkRequiredAccess(field, declarator);
    this.collectAttributes(member.attributes, 'field', field, context, { field });
    if (declarator.fixedSize) this.declareFixedBuffer(type, member, declarator, field, declarator.fixedSize);
    this.checkField(type, member, declarator, field);
    this.addMember(symbol, field, declarator);
    symbol.fields.push(field);
  }

  /**
   * Declares a fixed-size buffer: its field holds a struct of the elements, which gets them once the members binding
   * knows the length.
   */
  private declareFixedBuffer(
    { symbol }: DeclaredType,
    member: FieldDeclaration,
    declarator: VariableDeclarator,
    field: FieldSymbol,
    size: Expression
  ): void {
    for (const modifier of ['static', 'readonly'] as const)
      if (member.modifiers.set.has(modifier))
        this.error(declarator, 'CS0106', `修飾子 '${modifier}' がこの項目に対して有効ではありません`);
    if (!member.fixedBuffer?.isUnsafe) this.reportOutsideUnsafe(declarator);
    if (symbol.kind !== 'struct')
      this.error(declarator, 'CS1642', '固定サイズ バッファー フィールドは、構造体のメンバーにしかなれません');
    const elementType = field.type;
    if (elementType.kind !== 'error' && !FIXED_BUFFER_ELEMENTS.has(specialOf(elementType) ?? ''))
      this.error(
        declarator,
        'CS1663',
        '固定サイズ バッファーの型は次のうちの 1 つでなければなりません: bool、byte、short、int、long、char、sbyte、ushort、uint、ulong、float または double'
      );
    field.isStatic = false;
    field.isReadonly = false;
    const buffer = new TypeSymbol(`<${field.name}>e__FixedBuffer`, 'struct', '', symbol);
    buffer.access = 'public';
    buffer.baseType = this.wellKnown.valueType;
    field.type = buffer.declaredType;
    field.fixedBuffer = { elementType, length: 0, size };
  }

  private checkField(
    { symbol, declaration }: DeclaredType,
    member: FieldDeclaration,
    declarator: VariableDeclarator,
    field: FieldSymbol
  ): void {
    if (member.type.kind === 'varType')
      this.error(
        member.type,
        'CS0825',
        "コンテキスト キーワード 'var' は、ローカル変数宣言内またはスクリプト コード内でのみ有効です"
      );
    if (symbol.kind === 'interface' && !field.isStatic)
      this.error(declarator, 'CS0525', 'インターフェイスにインスタンス フィールドを含めることはできません');
    if (symbol.isStatic && !field.isStatic)
      this.error(
        declarator,
        'CS0708',
        `'${displayTypeSymbol(symbol)}.${declarator.name}': 静的クラスでインスタンスのメンバーを宣言することはできません`
      );
    if (field.isConst && member.modifiers.set.has('static'))
      this.error(
        declarator,
        'CS0504',
        `定数 '${displayTypeSymbol(symbol)}.${declarator.name}' を static に設定することはできません`
      );
    if (member.modifiers.set.has('volatile')) this.checkVolatile(declarator, field);
    if (field.byRef) this.checkRefField(field, member.type);
    else this.checkStoredType(field, member.type);
    if (
      symbol.kind === 'struct' &&
      !field.isStatic &&
      declarator.initializer &&
      !declaration.primaryParameters &&
      !declaration.members.some((other) => other.kind === 'constructor')
    ) {
      this.error(
        declarator,
        'CS8983',
        "'struct' でフィールド初期化子を使用するには、明示的に宣言されたコンストラクターが必要です。"
      );
    }
  }

  /** Reports a ref field outside a ref struct, or one that refers to a ref struct. */
  private checkRefField(field: FieldSymbol, position: Position): void {
    // A ref field lives in an instance, so `static` and `const`, which `static` comes with, are no modifiers of one.
    if (field.isStatic) {
      this.error(position, 'CS0106', "修飾子 'static' がこの項目に対して有効ではありません");
      if (field.isConst) this.error(position, 'CS0106', "修飾子 'const' がこの項目に対して有効ではありません");
      // As for an instance ref field's initializer, a value is no variable for the field to refer to.
      if (field.isConst && field.initializer && field.initializer.kind !== 'refExpression') {
        this.error(position, 'CS8172', '値を使用して参照渡し変数を初期化することはできません');
        this.error(position, 'CS1510', 'ref または out 値は、割り当て可能な変数でなければなりません');
      }
    } else if (!field.owner.isRefLike)
      this.error(position, 'CS9059', 'ref フィールドは ref 構造体でのみ宣言できます。');
    else if (isRefLikeType(field.type)) this.error(position, 'CS9050', 'ref フィールドは ref 構造体を参照できません。');
  }

  /** Reports a field of a ref struct type, which only an instance of a ref struct, itself on the stack, may hold. */
  private checkStoredType(field: FieldSymbol, position: Position): void {
    if (isRestrictedType(field.type))
      this.error(
        position,
        'CS0610',
        `フィールドまたはプロパティに型 '${displayType(field.type)}' を指定することはできません`
      );
    else if (mayBeRefLike(field.type) && (field.isStatic || !field.owner.isRefLike))
      this.error(
        position,
        'CS8345',
        `フィールドまたは自動実装プロパティは、それが ref 構造体のインスタンス メンバーである場合を除いて、型 '${displayType(field.type)}' にすることができません。`
      );
  }

  /**
   * Reports a required member that code creating its type could not set: one without a setter (CS9034), or one, or its
   * setter, less visible than the type (CS9032); a field has no accessors.
   */
  private checkRequiredAccess(member: FieldSymbol | PropertySymbol, position: Position, accessors?: Accessor[]): void {
    const setter = accessors?.find((accessor) => accessor.kind === 'set' || accessor.kind === 'init');
    if (accessors && !setter) {
      this.error(
        position,
        'CS9034',
        `必要なメンバー '${displayTypeSymbol(member.owner)}.${member.name}' は設定可能である必要があります。`
      );
      return;
    }
    const setterAccess = setter ? accessibilityOf(setter.modifiers, member.access) : member.access;
    const lowest = Math.min(ACCESS_RANKS[member.access], ACCESS_RANKS[setterAccess]);
    if (lowest >= ACCESS_RANKS[member.owner.access]) return;
    this.error(
      position,
      'CS9032',
      `必要なメンバー '${displayTypeSymbol(member.owner)}.${member.name}' の表示を減らす、また含まれる型の '${displayTypeSymbol(member.owner)}' より小さいセッターの表示を設定することはできません。`
    );
  }

  /** Checks a volatile field's type, which must be read and written atomically (C# spec §15.5.4). */
  private checkVolatile(declarator: VariableDeclarator, field: FieldSymbol): void {
    const display = `${displayTypeSymbol(field.owner)}.${declarator.name}`;
    if (field.isReadonly)
      this.error(
        declarator,
        'CS0678',
        `'${display}': フィールドに volatile と readonly の両方を指定することはできません`
      );
    const { type } = field;
    const special = type.kind === 'named' ? (type.symbol.enumUnderlying ?? type).symbol.special : undefined;
    const allowed =
      isReferenceType(type) ||
      (type.kind === 'named' &&
        ['sbyte', 'byte', 'short', 'ushort', 'int', 'uint', 'char', 'float', 'bool'].includes(special ?? ''));
    if (!allowed && type.kind !== 'error')
      this.error(
        declarator,
        'CS0677',
        `'${display}': volatile フィールドの型を '${displayType(type)}' にすることはできません`
      );
  }

  private declareEvent(
    { symbol, context }: DeclaredType,
    member: EventFieldDeclaration,
    declarator: VariableDeclarator
  ): void {
    const field = new FieldSymbol(declarator.name, this.resolveType(member.type, context), symbol);
    field.isEvent = true;
    field.isStatic = member.modifiers.set.has('static');
    field.access = accessibilityOf(member.modifiers, symbol.kind === 'interface' ? 'public' : 'private');
    this.collectAttributes(member.attributes, 'event', field, context, { event: field, field, method: undefined });
    field.initializer = declarator.initializer;
    field.row = declarator.row;
    field.column = declarator.column;
    this.declareFieldEventAccessors(symbol, field, member.modifiers.set);
    this.checkEvent(field, member.modifiers.set, declarator);
    this.addMember(symbol, field, declarator);
    symbol.fields.push(field);
  }

  /**
   * Reports an event whose type is no delegate (CS0066), a private virtual or abstract one (CS0621), and a sealed one
   * that overrides nothing (CS0238), in either form.
   */
  // code-gauge-allow functionCognitiveComplexity -- The checks follow Roslyn's order for an event declaration's errors (CS0066, CS0112, CS0621, CS0238).
  private checkEvent(field: FieldSymbol, modifiers: ReadonlySet<Modifier>, position: Position): void {
    // A type parameter reaches no event, so an interface's static abstract or virtual one could not be raised through it.
    if (field.isStatic && field.owner.kind === 'interface' && (modifiers.has('abstract') || modifiers.has('virtual')))
      this.unsupported(position, 'インターフェイスの static abstract・static virtual イベント');
    const name = `${displayTypeSymbol(field.owner)}.${field.name}`;
    if (field.type.kind !== 'error' && !(field.type.kind === 'named' && field.type.symbol.kind === 'delegate'))
      this.error(position, 'CS0066', `'${name}': イベントはデリゲート型である必要があります`);
    if (this.isLibraryUnit || field.owner.kind === 'interface') return;
    const isVirtual = modifiers.has('virtual') || modifiers.has('abstract') || modifiers.has('override');
    // A static event can be none of these outside an interface, which Roslyn reports alone (CS0112).
    if (field.isStatic && isVirtual) {
      const keyword = modifiers.has('virtual') ? 'virtual' : modifiers.has('override') ? 'override' : 'abstract';
      this.error(position, 'CS0112', `静的なメンバーを '${keyword}' とマークすることはできません。`);
      return;
    }
    if (isVirtual && field.access === 'private')
      this.error(position, 'CS0621', `'${name}': 仮想または抽象メンバーには、private を指定できません`);
    if (modifiers.has('sealed') && !modifiers.has('override'))
      this.error(position, 'CS0238', `'override ではないため、'${name}' をシールすることはできません`);
  }

  /** Reports an explicit implementation of a member that its interface lacks (CS0539). */
  private checkExplicitImplementation(symbol: TypeSymbol, method: MethodSymbol): void {
    const face = method.explicitInterface;
    if (!face || method.property) return;
    if (method.isEventAccessor) {
      // An explicit event is checked once, by its `add` accessor, against the events of the interface.
      if (!method.name.startsWith('add_')) return;
      const name = method.name.slice('add_'.length);
      const hasEvent = [...this.allInterfaces(face), face].some((owner) =>
        owner.symbol.fields.some((field) => field.isEvent && field.name === name)
      );
      if (!hasEvent) this.reportMissingExplicitMember(face, name, method.row, `${displayTypeSymbol(symbol)}.${name}`);
      return;
    }
    const implemented = [...this.allInterfaces(face), face]
      .flatMap((owner) =>
        owner.symbol.methods.filter(
          (member) => member.name === method.name && this.sameParameters(member, method, owner, symbol.declaredType)
        )
      )
      .at(0);
    if (implemented) this.checkDefaultConstraints(method, implemented);
    else
      this.reportMissingExplicitMember(
        face,
        method.name,
        method.row,
        `${displayTypeSymbol(symbol)}.${method.name}(${method.parameters.map((parameter) => displayType(parameter.type)).join(', ')})`
      );
  }

  /**
   * Reports an explicit implementation of a member its interface lacks (CS0539), or, for a member .NET's library
   * interface has and this library declares under no signature, as `IList.Add`, rejects it as unavailable.
   */
  private reportMissingExplicitMember(face: NamedType, name: string, row: number, shown: string): void {
    // A member this library declares under the name is one the program wrote with a wrong signature.
    const isDeclared = [face, ...this.allInterfaces(face)].some(
      ({ symbol }) =>
        symbol.methods.some((method) => method.name === name) ||
        symbol.properties.some((property) => (property.isIndexer ? 'Item' : property.name) === name) ||
        symbol.fields.some((field) => field.isEvent && field.name === name)
    );
    if (face.symbol.isLibrary && !isDeclared && isKnownLibraryMember(face.symbol.fullName, name))
      this.unsupported(row, `${displayType(face)}.${name}`);
    this.error(
      row,
      'CS0539',
      `明示的なインターフェイス宣言内の '${shown}' が、実装可能なインターフェイスのメンバーの中に見つかりません`
    );
  }

  /**
   * Reports a `default` constraint whose counterpart in the overridden or implemented method is constrained to a
   * reference or value type (CS8822).
   */
  private checkDefaultConstraints(method: MethodSymbol, implemented: MethodSymbol): void {
    const owner = displayTypeSymbol(method.owner);
    // Roslyn names an explicit implementation with its interface, as `C.I.M<T>(T)`.
    const shown = method.explicitInterface
      ? displayMethod(method).replace(`${owner}.`, `${owner}.${displayType(method.explicitInterface)}.`)
      : displayMethod(method);
    for (const [index, parameter] of method.typeParameters.entries()) {
      const other = implemented.typeParameters[index];
      if (!parameter.hasDefaultConstraint || !other || !(other.hasReferenceConstraint || other.hasValueConstraint))
        continue;
      this.error(
        method.row,
        'CS8822',
        `メソッド '${shown}' は、型パラメーター '${parameter.name}' に対して 'default' 制約を指定していますが、オーバーライドされた、または明示的に実装されたメソッド '${displayMethod(implemented)}' の対応する型パラメーター '${other.name}' は、参照型または値の型に制約されています。`
      );
    }
  }

  /**
   * Reports an accessor of an explicit property implementation that the interface's property lacks (CS0550), and a
   * `set` that implements an `init` or the reverse (CS8855).
   */
  private checkExplicitAccessors(symbol: TypeSymbol, property: PropertySymbol): void {
    const face = property.explicitInterface;
    if (!face) return;
    const implemented = face.symbol.properties.find((member) =>
      isSameProperty(property, substitutionOf(symbol.declaredType), member, substitutionOf(face))
    );
    if (!implemented) {
      this.reportMissingExplicitMember(
        face,
        property.isIndexer ? 'Item' : property.name,
        property.row,
        propertyNameIn(displayTypeSymbol(symbol), property, substitutionOf(symbol.declaredType))
      );
      return;
    }
    const memberName = propertyNameIn(displayTypeSymbol(face.symbol, face.args), implemented, substitutionOf(face));
    const accessors = [
      [property.getter, implemented.getter, 'get'],
      [property.setter, implemented.setter, property.isInitOnly ? 'init' : 'set'],
    ] as const;
    const shown = propertyNameIn(
      `${displayTypeSymbol(symbol)}.${displayType(face)}`,
      property,
      substitutionOf(symbol.declaredType)
    );
    for (const [accessor, wanted, keyword] of accessors)
      if (accessor && !wanted)
        this.error(
          accessor.row,
          'CS0550',
          `'${shown}.${keyword}' はインターフェイス メンバー '${memberName}' にないアクセサーを追加します`
        );
    if (property.setter && implemented.setter && property.isInitOnly !== implemented.isInitOnly)
      this.error(
        property.setter.row,
        'CS8855',
        `アクセサー '${shown}.${property.isInitOnly ? 'init' : 'set'}' と '${memberName}.${implemented.isInitOnly ? 'init' : 'set'}' は、両方 init 専用か、両方そうでないかのいずれかでなければなりません`
      );
  }

  /**
   * Resolves the interface of an explicit implementation, reporting a type that is no interface (CS0538), one the
   * containing type does not implement (CS0540), and the access modifiers explicit implementations may not have (CS0106).
   */
  private explicitInterfaceOf(
    { symbol, context }: DeclaredType,
    member: MethodDeclaration | PropertyDeclaration | IndexerDeclaration | EventAccessorDeclaration,
    node: TypeNode,
    /** The member's name after the interface's, with its parameter types for a method. */
    describe: () => string
  ): NamedType | undefined {
    const face = this.resolveType(node, context);
    const modifier = (['public', 'private', 'protected', 'internal', 'virtual', 'override', 'abstract'] as const).find(
      (candidate) => member.modifiers.set.has(candidate)
    );
    if (modifier && symbol.kind !== 'interface')
      this.error(member, 'CS0106', `修飾子 '${modifier}' がこの項目に対して有効ではありません`);
    if (face.kind === 'error') return undefined;
    if (face.kind !== 'named' || face.symbol.kind !== 'interface') {
      this.error(
        node,
        'CS0538',
        `明示的なインターフェイス宣言内の '${displayType(face)}' はインターフェイスではありません`
      );
      return undefined;
    }
    if (!this.allInterfaces(symbol.declaredType).some((implemented) => sameType(implemented, face))) {
      this.error(
        member,
        'CS0540',
        `'${displayTypeSymbol(symbol)}.${displayType(face)}.${describe()}': 含む型は、インターフェイス '${displayType(face)}' を実装しません`
      );
      return undefined;
    }
    return face;
  }

  /**
   * Gives a field-like event its `add` and `remove` accessors: an interface's are abstract, which `+=` and `-=` call in
   * place of a delegate field, and a class's subscribe to its delegate field, which calls through an interface reach,
   * as do `+=` and `-=` of a virtual one, which an override's field then takes.
   */
  private declareFieldEventAccessors(symbol: TypeSymbol, field: FieldSymbol, modifiers: ReadonlySet<string>): void {
    if (field.isStatic) return;
    const isInterface = symbol.kind === 'interface';
    const accessor = (kind: 'add' | 'remove'): MethodSymbol => {
      const method = new MethodSymbol(`${kind}_${field.name}`, symbol, 'method');
      method.isEventAccessor = true;
      method.isAbstract = isInterface || modifiers.has('abstract');
      method.isVirtual = modifiers.has('virtual');
      method.isOverride = modifiers.has('override');
      method.isSealed = modifiers.has('sealed');
      method.access = field.access;
      method.row = field.row;
      method.parameters = [{ name: 'value', type: field.type, refKind: undefined, isParams: false }];
      if (!isInterface) method.native = fieldEventAccessor(field, kind === 'add');
      symbol.methods.push(method);
      return method;
    };
    const accessors = { add: accessor('add'), remove: accessor('remove') };
    if (isInterface) field.eventAccessors = accessors;
    else if (accessors.add.isAbstract || accessors.add.isVirtual || accessors.add.isOverride)
      field.virtualEventAccessors = accessors;
  }

  /** Declares an event with `add` and `remove` accessors, which `+=` and `-=` call in place of a delegate field. */
  // code-gauge-allow functionNcss -- One case per kind of syntax or value that the function handles.
  private declareEventAccessors(type: DeclaredType, member: EventAccessorDeclaration): void {
    const { symbol, context } = type;
    const field = new FieldSymbol(member.name, this.resolveType(member.type, context), symbol);
    field.isEvent = true;
    field.isStatic = member.modifiers.set.has('static');
    field.access = accessibilityOf(member.modifiers, symbol.kind === 'interface' ? 'public' : 'private');
    field.row = member.row;
    field.column = member.column;
    const explicitInterface = member.explicitInterface
      ? this.explicitInterfaceOf(type, member, member.explicitInterface, () => member.name)
      : undefined;
    if (explicitInterface) field.access = 'private';
    else this.checkEvent(field, member.modifiers.set, member);
    if (member.modifiers.set.has('abstract'))
      this.error(
        member,
        'CS8712',
        `'${displayTypeSymbol(symbol)}.${member.name}': 抽象イベントはイベント アクセサーの構文を使用できません`
      );
    else if (!member.add || !member.remove)
      this.error(
        member,
        'CS0065',
        `'${displayTypeSymbol(symbol)}.${member.name}': イベント プロパティには、add および remove アクセサーの両方を指定する必要があります`
      );
    const accessor = (kind: 'add' | 'remove', body: EventAccessorDeclaration['add']): MethodSymbol => {
      const method = new MethodSymbol(`${kind}_${member.name}`, symbol, 'method');
      method.isEventAccessor = true;
      method.isStatic = field.isStatic;
      const modifiers = member.modifiers.set;
      // An interface's event with bodies is its default implementation, which a class's own replaces.
      method.isVirtual =
        symbol.kind === 'interface'
          ? isDefaultVirtual(modifiers, field.isStatic, field.access)
          : modifiers.has('virtual');
      method.isOverride = modifiers.has('override');
      method.isAbstract = modifiers.has('abstract');
      method.isSealed = modifiers.has('sealed');
      method.access = field.access;
      method.explicitInterface = explicitInterface;
      method.row = member.row;
      method.parameters = [{ name: 'value', type: field.type, refKind: undefined, isParams: false }];
      method.declaration = body ? ({ kind: 'method', body, bodyRow: member.row, row: member.row } as never) : undefined;
      this.methodContexts.set(method, context);
      symbol.methods.push(method);
      return method;
    };
    field.eventAccessors = { add: accessor('add', member.add), remove: accessor('remove', member.remove) };
    this.collectAttributes(member.attributes, 'event', field, context, { event: field, method: undefined });
    this.addMember(symbol, field, member);
    symbol.fields.push(field);
  }

  private declareMethodMember(type: DeclaredType, member: MethodDeclaration): void {
    const { symbol, context } = type;
    const method = this.declareMethod(
      symbol,
      member.name,
      'method',
      member.modifiers,
      member,
      context,
      member.typeParameters,
      member.constraints,
      member.explicitInterface !== undefined
    );
    method.declaration = member;
    method.callsAreRemoved = member.isRemovedPartial === true;
    const methodContext = this.methodContexts.get(method) as TypeContext;
    // The receiver check of the signature tells an extension block's members by these.
    method.isExtensionBlockMember = member.extension?.blockArity !== undefined;
    method.extensionBlockArity = member.extension?.blockArity ?? 0;
    this.declareSignature(type.symbol, member, method, methodContext);
    method.isExtension = member.parameters[0]?.isThis === true;
    method.extensionProperty = member.extension?.property;
    if (member.extension?.staticReceiver)
      method.staticExtensionOf = this.resolveReceiverType(member.extension.staticReceiver, methodContext);
    if (member.extension?.accessor) this.declareExtensionAccessor(method, member, methodContext);
    this.collectAttributes(
      member.attributes,
      'method',
      method,
      methodContext,
      { method, return: undefined },
      method.parameters
    );
    for (const [index, parameter] of member.typeParameters.entries())
      this.collectAttributes(parameter.attributes, 'genericParameter', method.typeParameters[index], methodContext, {
        typevar: method.typeParameters[index],
      });
    if (member.explicitInterface) {
      method.explicitInterface = this.explicitInterfaceOf(
        type,
        member,
        member.explicitInterface,
        () => `${member.name}(${method.parameters.map((parameter) => displayType(parameter.type)).join(', ')})`
      );
      method.access = 'private';
      method.isAbstract = false;
      method.isVirtual = false;
    }
    this.attachNative(method, member.body === undefined);
    this.checkMethodBody(method, member.body !== undefined, member);
    if (method.name === symbol.name)
      this.error(member, 'CS0542', `'${member.name}': メンバー名をそれを囲む型の名前と同じにすることはできません`);
    this.addMethod(symbol, method, member);
  }

  /** The properties of extension blocks, by the position of their declarations. */
  private readonly extensionProperties = new Map<string, PropertySymbol>();

  /**
   * Joins an accessor of an extension block's property to the property, which the program assigns through its
   * setter, and reports the accessors and modifiers that an extension block's property may not have.
   */
  private declareExtensionAccessor(method: MethodSymbol, member: MethodDeclaration, context: TypeContext): void {
    const extension = member.extension as ExtensionMember;
    const name = extension.property as string;
    const block = this.extensionOwnerName(
      method.owner,
      this.resolveReceiverType(extension.receiver as TypeNode, context)
    );
    if (extension.accessor === 'init')
      this.error(member, 'CS9304', `'${block}.${name}': 拡張ブロックで init のみのアクセサーを宣言できません`);
    const key = extension.propertyKey as string;
    let property = this.extensionProperties.get(key);
    if (!property) {
      if (member.modifiers.set.has('required'))
        this.error(member, 'CS0106', "修飾子 'required' がこの項目に対して有効ではありません");
      const isGetter = extension.accessor === 'get';
      const type = isGetter ? method.returnType : (method.parameters.at(-1)?.type ?? ERROR_TYPE);
      property = new PropertySymbol(name, type, method.owner, false);
      property.isStatic = true;
      property.access = method.access;
      property.parameters = isGetter ? method.parameters : method.parameters.slice(0, -1);
      property.row = member.row;
      this.extensionProperties.set(key, property);
    }
    if (extension.accessor === 'get') property.getter = method;
    else property.setter = method;
    method.extensionAccessorOf = property;
  }

  /**
   * Resolves a method's parameters and then its return type, as Roslyn binds them, then checks its receiver and that a
   * static class's method is static.
   */
  private declareSignature(
    owner: TypeSymbol,
    member: MethodDeclaration,
    method: MethodSymbol,
    context: TypeContext
  ): void {
    method.parameters = this.resolveParameters(member.parameters, context, undefined);
    method.returnType = this.resolveReturnType(member.returnType, context, method);
    for (const [index, parameter] of member.parameters.entries())
      if (parameter.isThis) this.checkExtensionReceiver(parameter, method.parameters[index].type, method, index);
    if (owner.isStatic && !method.isStatic)
      this.error(member, 'CS0708', `'${member.name}': 静的クラスでインスタンスのメンバーを宣言することはできません`);
  }

  /** Checks where an extension method's `this` parameter may stand (C# spec §15.6.10). */
  private checkExtensionReceiver(parameter: Parameter, type: Type, method: MethodSymbol, index: number): void {
    const owner = method.owner;
    if (index > 0) {
      this.error(
        parameter,
        'CS1100',
        `メソッド '${method.name}' には、最初のパラメーターではないパラメーター修飾子 'this' が指定されています`
      );
    } else if (!owner.isStatic || owner.typeParameters.length > 0 || method.kind === 'localFunction') {
      this.error(owner.row, 'CS1106', '拡張メソッドは、非ジェネリック静的クラスで定義される必要があります');
    } else if (owner.containing) {
      this.error(
        parameter,
        'CS1109',
        `拡張メソッドは、トップ レベルの静的クラスで定義される必要があります。${owner.name} は入れ子にされたクラスです`
      );
    } else if (!method.isStatic) {
      this.error(parameter, 'CS1105', '拡張メソッドはスタティックでなければなりません');
    } else {
      this.checkReceiverPassing(parameter, type, method);
    }
  }

  private readonly checkedReceivers = new Set<Parameter>();
  private readonly resolvedReceiverTypes = new Set<TypeNode>();

  /** An extension receiver's type, which every member of an extension block resolves and Roslyn reports once. */
  private resolveReceiverType(node: TypeNode, context: TypeContext): Type {
    if (!this.resolvedReceiverTypes.has(node)) {
      this.resolvedReceiverTypes.add(node);
      return this.resolveType(node, context);
    }
    return this.quietly(() => this.resolveType(node, context)) ?? ERROR_TYPE;
  }

  /** How an extension method's or block's receiver may be passed, which an extension block reports with codes of its own. */
  private checkReceiverPassing(parameter: Parameter, type: Type, method: MethodSymbol): void {
    const isBlock = method.isExtensionBlockMember;
    // The members of an extension block share its receiver, which Roslyn reports once.
    if (isBlock && this.checkedReceivers.has(parameter)) return;
    this.checkedReceivers.add(parameter);
    const error = receiverPassingError(parameter.modifier, type, isBlock ? undefined : method.name);
    if (error) this.error(parameter, error[0], error[1]);
  }

  private declareEnumMembers(type: DeclaredType): void {
    const { symbol } = type;
    const enumType = symbol.declaredType;
    for (const member of type.declaration.enumMembers) {
      const field = new FieldSymbol(member.name, enumType, symbol);
      field.isStatic = true;
      field.isConst = true;
      field.access = 'public';
      field.initializer = member.value;
      field.row = member.row;
      field.column = member.column;
      this.collectAttributes(member.attributes, 'field', field, type.context, { field });
      this.addMember(symbol, field, member);
      symbol.fields.push(field);
    }
  }

  /** The parameters of a class's or struct's primary constructor, which its members read as captured fields. */
  private declarePrimaryParameters(type: DeclaredType): void {
    const { symbol, declaration, context } = type;
    const constructor = new MethodSymbol('.ctor', symbol, 'constructor');
    constructor.access = symbol.isAbstract ? 'protected' : 'public';
    constructor.row = declaration.row;
    const parameters = this.resolveParameters(declaration.primaryParameters ?? [], context, constructor);
    constructor.parameters = parameters;
    symbol.primaryParameters = parameters;
    symbol.constructors.push(constructor);
    this.methodContexts.set(constructor, context);
  }

  /** Reports an instance constructor in a type that cannot declare one as written. */
  private checkInstanceConstructorOwner(
    symbol: DeclaredType['symbol'],
    member: Extract<TypeDeclaration['members'][number], { kind: 'constructor' }>
  ): void {
    if (symbol.kind === 'interface')
      this.error(member, 'CS0526', 'インターフェイスにインスタンス コンストラクターを含めることはできません');
    if (symbol.isStatic) this.error(member, 'CS0710', '静的クラスにはコンストラクターを指定できません');
    if (symbol.primaryParameters && member.initializer?.kind !== 'this') {
      this.error(
        member,
        'CS8862',
        "パラメーター リストを持つ型で宣言されたコンストラクターには、'this' コンストラクター初期化子が必要です。"
      );
    }
  }

  /** Reports parameters or access modifiers on a static constructor. */
  private checkStaticConstructorShape(
    constructor: MethodSymbol,
    member: Extract<TypeDeclaration['members'][number], { kind: 'constructor' }>
  ): void {
    if (member.parameters.length > 0)
      this.error(
        member,
        'CS0132',
        `'${displayMethod(constructor)}': 静的コンストラクターにパラメーターがあってはなりません`
      );
    if (accessModifierCount(member.modifiers) > 0)
      this.error(
        member,
        'CS0515',
        `'${displayMethod(constructor)}': アクセス修飾子は静的コンストラクターでは許可されていません`
      );
  }

  private declareConstructor(
    type: DeclaredType,
    member: Extract<TypeDeclaration['members'][number], { kind: 'constructor' }>
  ): void {
    const { symbol, context } = type;
    const isStatic = member.modifiers.set.has('static');
    const constructor = new MethodSymbol(
      isStatic ? '.cctor' : '.ctor',
      symbol,
      isStatic ? 'staticConstructor' : 'constructor'
    );
    constructor.declaration = member;
    constructor.isStatic = isStatic;
    constructor.row = member.row;
    constructor.access = isStatic ? 'private' : accessibilityOf(member.modifiers, 'private');
    if (member.name !== symbol.name) {
      this.error(member, 'CS1520', 'メソッドは戻り値の型を持たなければなりません');
      return;
    }
    if (!isStatic) this.checkInstanceConstructorOwner(symbol, member);
    constructor.parameters = this.resolveParameters(member.parameters, context, constructor);
    this.collectAttributes(member.attributes, 'constructor', constructor, context, { method: constructor });
    if (isStatic) this.checkStaticConstructorShape(constructor, member);
    this.methodContexts.set(constructor, context);
    this.attachNative(constructor, member.body === undefined);
    if (isStatic) {
      symbol.staticConstructor = constructor;
      return;
    }
    if (symbol.constructors.some((other) => this.sameParameters(other, constructor))) {
      this.error(
        member,
        'CS0111',
        `型 '${displayTypeSymbol(symbol)}' は、'${symbol.name}' と呼ばれるメンバーを同じパラメーターの型で既に定義しています`
      );
    }
    symbol.constructors.push(constructor);
  }

  /** Reports a private virtual or abstract property (CS0621) and a sealed one that overrides nothing (CS0238). */
  private checkPropertyModifiers(
    property: PropertySymbol,
    member: Extract<TypeDeclaration['members'][number], { kind: 'property' | 'indexer' }>,
    shownName: string
  ): void {
    const symbol = property.owner;
    if (this.isLibraryUnit) return;
    if (property.isStatic) this.checkStaticPropertyModifiers(property, member);
    if (symbol.kind === 'interface') return;
    if ((property.isVirtual || property.isAbstract || property.isOverride) && property.access === 'private')
      this.error(
        member,
        'CS0621',
        `'${displayTypeSymbol(symbol)}.${shownName}': 仮想または抽象メンバーには、private を指定できません`
      );
    if (member.modifiers.set.has('sealed') && !property.isOverride)
      this.error(
        member,
        'CS0238',
        `'override ではないため、'${displayTypeSymbol(symbol)}.${shownName}' をシールすることはできません`
      );
  }

  /** Reports each accessor of an abstract property of a class that is not abstract, a private one's too (CS0513). */
  private reportAbstractAccessors(
    property: PropertySymbol,
    member: Extract<TypeDeclaration['members'][number], { kind: 'property' | 'indexer' }>,
    shownName: string
  ): void {
    const symbol = property.owner;
    if (!property.isAbstract || symbol.isAbstract || symbol.kind !== 'class') return;
    const name =
      member.kind === 'indexer'
        ? `this[${property.parameters.map((parameter) => displayType(parameter.type)).join(', ')}]`
        : shownName;
    for (const accessor of member.accessors)
      this.error(
        accessor,
        'CS0513',
        `'${displayTypeSymbol(symbol)}.${name}.${accessor.kind}' は抽象ですが、非抽象型の '${displayTypeSymbol(symbol)}' に含まれています`
      );
  }

  /**
   * A static property may be abstract or virtual only in an interface (C# 11), and overrides nothing there either,
   * which Roslyn reports as an invalid modifier.
   */
  private checkStaticPropertyModifiers(property: PropertySymbol, member: Position): void {
    if (property.owner.kind === 'interface') {
      if (property.isOverride) this.error(member, 'CS0106', "修飾子 'override' がこの項目に対して有効ではありません");
      return;
    }
    if (property.isVirtual || property.isOverride || property.isAbstract) {
      const keyword = property.isVirtual ? 'virtual' : property.isOverride ? 'override' : 'abstract';
      this.error(member, 'CS0112', `静的なメンバーを '${keyword}' とマークすることはできません。`);
    }
  }

  // code-gauge-allow functionNcss -- One case per kind of syntax or value that the function handles.
  // code-gauge-allow functionCognitiveComplexity -- Each branch handles one case of the C# rule that the function applies.
  private declareProperty(
    type: DeclaredType,
    member: Extract<TypeDeclaration['members'][number], { kind: 'property' | 'indexer' }>
  ): void {
    const { symbol, context } = type;
    const isIndexer = member.kind === 'indexer';
    const name = isIndexer ? 'Item' : member.name;
    const shownName = isIndexer ? 'this' : name;
    // The library declares `ref readonly` indexers, which read as values and refuse assignment as Roslyn does; the
    // program's ref properties return the variable, as its methods returning by reference do.
    const { type: valueType, returnsByRef } = refTypeOf(member.type);
    const property = new PropertySymbol(name, this.resolveType(valueType, context), symbol, isIndexer);
    property.isRefReadonly = returnsByRef === 'readonly';
    if (!this.isLibraryUnit) property.returnsByRef = returnsByRef;
    const modifiers = member.modifiers.set;
    property.isStatic = modifiers.has('static');
    property.access = accessibilityOf(member.modifiers, symbol.kind === 'interface' ? 'public' : 'private');
    property.isVirtual = modifiers.has('virtual');
    property.isAbstract = modifiers.has('abstract') || (symbol.kind === 'interface' && !modifiers.has('static'));
    property.isOverride = modifiers.has('override');
    property.isRequired = modifiers.has('required');
    if (member.explicitInterface) {
      property.explicitInterface = this.explicitInterfaceOf(type, member, member.explicitInterface, () => shownName);
      property.access = 'private';
      property.isAbstract = false;
    }
    if (property.isRequired) this.checkRequiredAccess(property, member, member.accessors);
    this.checkPropertyModifiers(property, member, shownName);
    property.row = member.row;
    property.column = member.column;
    if (member.kind === 'property') property.declaration = member;
    if (isIndexer) {
      if (property.isStatic) this.error(member, 'CS0106', "修飾子 'static' がこの項目に対して有効ではありません");
      property.parameters = this.resolveParameters(member.parameters, context, undefined);
    }
    if (!this.isLibraryUnit) this.reportAbstractAccessors(property, member, shownName);
    if (property.type.kind === 'void')
      this.error(
        member,
        'CS0547',
        `'${displayTypeSymbol(symbol)}.${member.kind === 'property' ? member.name : 'this'}': プロパティまたはインデクサーに void 型を指定することはできません`
      );
    const hasBodies = member.accessors.some((accessor) => accessor.body !== undefined);
    // A body makes an interface property its default implementation, which is virtual, not abstract.
    if (symbol.kind === 'interface' && hasBodies && !modifiers.has('abstract')) {
      property.isAbstract = false;
      property.isVirtual = isDefaultVirtual(modifiers, property.isStatic, property.access);
    }
    const isAuto =
      !this.isLibraryUnit &&
      member.kind === 'property' &&
      !member.isExpressionBodied &&
      !hasBodies &&
      !property.isAbstract &&
      (symbol.kind !== 'interface' || property.isStatic);
    const hasKeywordField = !isAuto && member.kind === 'property' && this.declareKeywordField(symbol, property, member);
    if (member.kind === 'property' && member.initializer && !isAuto && !hasKeywordField) {
      this.error(
        member,
        'CS8050',
        `自動実装プロパティ、または 'field' キーワードを使用するプロパティのみが初期化子を持つことができます。`
      );
    }
    if (isAuto) this.declareBackingField(symbol, property, member);
    this.collectAttributes(member.attributes, 'property', property, context, {
      property,
      field: property.backingField ?? property.keywordField,
    });
    for (const accessor of member.accessors) this.declareAccessor(type, property, accessor, member.modifiers);
    if (
      member.accessors.filter((accessor) => accessor.kind === 'get').length > 1 ||
      member.accessors.filter((accessor) => accessor.kind !== 'get').length > 1
    ) {
      this.error(member, 'CS1007', 'プロパティ アクセサーは既に定義されています');
    }
    if (isAuto && !property.getter)
      this.error(member, 'CS8051', '自動実装プロパティは get アクセサーを持つ必要があります。');
    this.checkRefProperty(property, member, isAuto);
    this.addMember(symbol, property, member);
    symbol.properties.push(property);
  }

  /**
   * Gives a backing field to a property whose accessors use `field`, or that mixes `get;` or `set;` with bodies (C#
   * 14), returning whether the property has one.
   */
  private declareKeywordField(
    symbol: TypeSymbol,
    property: PropertySymbol,
    member: Extract<TypeDeclaration['members'][number], { kind: 'property' }>
  ): boolean {
    if (this.isLibraryUnit || property.isAbstract) return false;
    const usesField = member.accessors.some((accessor) => accessor.usesField);
    const isSemiAuto =
      member.accessors.some((accessor) => accessor.body !== undefined) &&
      member.accessors.some((accessor) => accessor.body === undefined);
    if (!usesField && !isSemiAuto) return false;
    if (symbol.kind === 'interface' && !property.isStatic)
      this.error(member, 'CS0525', 'インターフェイスにインスタンス フィールドを含めることはできません');
    else this.declareBackingField(symbol, property, member, 'keyword');
    return true;
  }

  /** Reports the accessors that a property returning by reference may not have, as Roslyn does. */
  private checkRefProperty(
    property: PropertySymbol,
    member: Extract<TypeDeclaration['members'][number], { kind: 'property' | 'indexer' }>,
    isAuto: boolean
  ): void {
    if (!property.returnsByRef) return;
    if (isAuto) this.error(member, 'CS8145', '自動実装プロパティは参照渡しで返すことができません');
    if (!member.accessors.some((accessor) => accessor.kind === 'get')) {
      this.error(member, 'CS8146', '参照渡しで返すプロパティは get アクセサーを持たなければなりません');
      return;
    }
    for (const accessor of member.accessors)
      if (accessor.kind !== 'get')
        this.error(accessor, 'CS8147', '参照渡しで返すプロパティは set アクセサーを持つことができません');
  }

  /**
   * Declares the backing field of an auto-property, or of a property whose accessors use `field` (`keyword`), which
   * those accessors may assign even in a property without a setter.
   */
  private declareBackingField(
    symbol: TypeSymbol,
    property: PropertySymbol,
    member: Extract<TypeDeclaration['members'][number], { kind: 'property' }>,
    kind: 'auto' | 'keyword' = 'auto'
  ): void {
    const field = new FieldSymbol(`<${property.name}>k__BackingField`, property.type, symbol);
    field.isStatic = property.isStatic;
    field.isReadonly = kind === 'auto' && !member.accessors.some((accessor) => accessor.kind === 'set');
    field.property = property;
    field.initializer = member.initializer;
    field.row = member.row;
    field.column = member.column;
    if (kind === 'auto') property.backingField = field;
    else property.keywordField = field;
    symbol.fields.push(field);
    this.checkStoredType(field, member.type);
    if (symbol.isStatic && !property.isStatic)
      this.error(
        member,
        'CS0708',
        `'${displayTypeSymbol(symbol)}.${property.name}': 静的クラスでインスタンスのメンバーを宣言することはできません`
      );
  }

  private declareAccessor(
    type: DeclaredType,
    property: PropertySymbol,
    accessor: Accessor,
    propertyModifiers: Modifiers
  ): void {
    const { symbol, context } = type;
    const isGetter = accessor.kind === 'get';
    const method = new MethodSymbol(
      `${isGetter ? 'get' : 'set'}_${property.name}`,
      symbol,
      isGetter ? 'getter' : 'setter'
    );
    method.property = property;
    method.isStatic = property.isStatic;
    method.isVirtual = property.isVirtual;
    method.isAbstract = property.isAbstract;
    method.isOverride = property.isOverride;
    method.isSealed = propertyModifiers.set.has('sealed');
    method.isReadonlyMember =
      symbol.isValueType &&
      (propertyModifiers.set.has('readonly') ||
        accessor.modifiers.set.has('readonly') ||
        (isGetter && accessor.body === undefined && property.backingField !== undefined));
    method.explicitInterface = property.explicitInterface;
    if (accessModifierCount(accessor.modifiers) > 0) {
      method.access = accessibilityOf(accessor.modifiers, property.access);
      this.checkAccessorAccessibility(accessor, method, property, symbol);
    } else {
      method.access = property.access;
    }
    method.row = accessor.row;
    method.returnType = isGetter ? property.type : VOID_TYPE;
    method.returnsByRef = isGetter ? property.returnsByRef : undefined;
    method.parameters = isGetter
      ? [...property.parameters]
      : [...property.parameters, { name: 'value', type: property.type, refKind: undefined, isParams: false }];
    this.methodContexts.set(method, context);
    this.collectAttributes(accessor.attributes, 'method', method, context, {
      method,
      return: undefined,
      param: undefined,
    });
    method.declaration = accessor.body
      ? ({ kind: 'method', body: accessor.body, bodyRow: accessor.row, row: accessor.row } as never)
      : undefined;
    this.attachNative(method, accessor.body === undefined && !property.backingField);
    if (isGetter) property.getter = method;
    else {
      property.setter = method;
      property.isInitOnly = accessor.kind === 'init';
    }
  }

  private checkAccessorAccessibility(
    accessor: Accessor,
    method: MethodSymbol,
    property: PropertySymbol,
    symbol: TypeSymbol
  ): void {
    if (this.isLibraryUnit) return;
    if (method.access !== property.access && ACCESS_RANKS[method.access] <= ACCESS_RANKS[property.access]) return;
    const shown = `${displayTypeSymbol(symbol)}.${property.isIndexer ? 'this' : property.name}`;
    this.error(
      accessor,
      'CS0273',
      `'${shown}.${accessor.kind === 'get' ? 'get' : 'set'}' アクセサーのアクセシビリティ修飾子は、プロパティまたはインデクサー '${shown}' よりも制限されていなければなりません`
    );
  }

  /** The operator tokens of each type rejected for their parameter count, which still pair with their counterparts. */
  private readonly rejectedOperators = new Map<TypeSymbol, Set<string>>();

  // code-gauge-allow functionCognitiveComplexity -- Each branch handles one kind of operator declaration.
  // code-gauge-allow functionNcss -- One case per kind of syntax or value that the function handles.
  private declareOperator(
    type: DeclaredType,
    member: Extract<TypeDeclaration['members'][number], { kind: 'operator' }>
  ): void {
    const { symbol } = type;
    const isUnary = member.parameters.length === 1;
    const assignmentName = ASSIGNMENT_OPERATOR_NAMES[member.operator];
    // C# 14's compound assignment and `++`/`--` operators are instance methods that change the operand in place.
    const isInstanceAssignment =
      assignmentName !== undefined &&
      !member.modifiers.set.has('static') &&
      member.parameters.length === (member.operator === '++' || member.operator === '--' ? 0 : 1);
    if (!isInstanceAssignment && this.rejectsOperatorShape(symbol, member)) return;
    const regularName = isInstanceAssignment
      ? assignmentName
      : ((isUnary ? UNARY_OPERATOR_NAMES[member.operator] : undefined) ?? OPERATOR_NAMES[member.operator]);
    const name = member.isChecked ? checkedOperatorName(regularName) : regularName;
    const method = this.declareMethod(
      symbol,
      name,
      'operator',
      member.modifiers,
      member,
      type.context,
      member.typeParameters,
      member.constraints
    );
    const context = this.methodContexts.get(method) as TypeContext;
    method.operatorToken = member.operator;
    method.declaration = member;
    method.returnType = this.resolveType(member.returnType, context);
    method.parameters = this.resolveParameters(member.parameters, context, method);
    const parameterList = method.parameters.map((parameter) => displayType(parameter.type)).join(', ');
    const extended = this.declareExtensionOperator(method, member, context);
    this.collectAttributes(member.attributes, 'method', method, context, { method, return: undefined });
    const signature = operatorSignature(
      this.extensionOwnerName(symbol, extended),
      member.operator,
      method,
      parameterList
    );
    if (isInstanceAssignment) {
      if (!member.modifiers.set.has('public'))
        this.error(member, 'CS9308', `ユーザー定義演算子 '${signature}' は公開用として宣言する必要があります`);
      if (method.returnType.kind !== 'void')
        this.error(member.returnType, 'CS9310', 'この演算子の戻り値の型は void である必要があります');
    } else if (method.access !== 'public' || !method.isStatic) {
      this.error(
        member,
        'CS0558',
        `ユーザー定義の演算子 '${signature}' は static および public として宣言されなければなりません`
      );
    }
    const ownType = extended ?? symbol.declaredType;
    const isOwn = (candidate: Type): boolean =>
      isOwnOperand(symbol, ownType, candidate) || sameType(candidate, this.nullableOf(ownType));
    if (member.operator === 'implicit' || member.operator === 'explicit') {
      // A cast to or from a type parameter finds no conversion of its constraints.
      if (symbol.kind === 'interface' && (method.isAbstract || method.isVirtual))
        this.unsupported(member, 'インターフェイスの static abstract・static virtual 変換演算子');
      this.checkConversionOperator(symbol, method, member);
    } else if (!isInstanceAssignment && !method.parameters.some((parameter) => isOwn(parameter.type))) {
      if (extended) return this.reportForeignExtensionOperator(member, isUnary);
      if (isUnary) this.error(member, 'CS0562', '単項演算子のパラメーターは、それを含む型でなければなりません');
      else this.error(member, 'CS0563', 'バイナリ演算子のパラメーターの 1 つはそれを含む型でなければなりません');
    }
    this.attachNative(method, member.body === undefined);
    this.addMethod(symbol, method, member);
  }
  /**
   * Reports an operator that is no instance assignment operator and whose shape its token does not take, as Roslyn does
   * before declaring it: a compound assignment operator that is static or takes other than one parameter (CS1020,
   * CS9313), or another operator of a parameter count its token does not take, which stays known to its pair.
   */
  private rejectsOperatorShape(
    symbol: TypeSymbol,
    member: Extract<TypeDeclaration['members'][number], { kind: 'operator' }>
  ): boolean {
    if (member.operator.endsWith('=') && ASSIGNMENT_OPERATOR_NAMES[member.operator] !== undefined) {
      if (member.modifiers.set.has('static') || member.parameters.length > 0)
        this.error(member, 'CS1020', 'オーバーロード可能な 2 項演算子が必要です');
      else
        this.error(
          member,
          'CS9313',
          `オーバーロードされた複合代入演算子 '${member.operator}' は 1 つのパラメーターを受け取ります`
        );
      return true;
    }
    if (!this.reportsOperatorArity(member)) return false;
    const rejected = this.rejectedOperators.get(symbol) ?? new Set<string>();
    this.rejectedOperators.set(symbol, rejected.add(member.operator));
    return true;
  }

  /**
   * Reports an operator whose parameter count its token does not take, as Roslyn does before declaring it: a unary-only
   * token with two parameters (CS1020), a binary-only token with one (CS1019), a conversion with other than one
   * (CS1019), and any other token with none or three or more (CS1534 for a binary one, CS1535 for a unary one).
   */
  private reportsOperatorArity(member: Extract<TypeDeclaration['members'][number], { kind: 'operator' }>): boolean {
    const { operator } = member;
    const count = member.parameters.length;
    if (operator === 'implicit' || operator === 'explicit') {
      if (count === 1) return false;
      this.error(member, 'CS1019', 'オーバーロード可能な単項演算子が必要です');
      return true;
    }
    const isUnaryOnly = UNARY_ONLY_OPERATORS.has(operator);
    const isBinaryOnly = !isUnaryOnly && operator !== '+' && operator !== '-';
    if (count === 1 && isBinaryOnly) this.error(member, 'CS1019', 'オーバーロード可能な単項演算子が必要です');
    else if (count === 2 && isUnaryOnly) this.error(member, 'CS1020', 'オーバーロード可能な 2 項演算子が必要です');
    else if ((count === 0 || count > 2) && isUnaryOnly)
      this.error(member, 'CS1535', `オーバーロードされた単項演算子 '${operator}' に指定できるパラメーター数は 1 です`);
    else if (count === 0 || count > 2)
      this.error(member, 'CS1534', `オーバーロードされた 2 項演算子 '${operator}' に指定できるパラメーター数は 2 です`);
    else return false;
    return true;
  }

  /**
   * Makes an extension block's operator one of the type that the block extends, which it returns; an instance one
   * becomes a static method of the class that takes the receiver first.
   */
  private declareExtensionOperator(
    method: MethodSymbol,
    member: Extract<TypeDeclaration['members'][number], { kind: 'operator' }>,
    context: TypeContext
  ): Type | undefined {
    const { extension } = member;
    if (extension?.receiverParameter) {
      const [receiver] = this.resolveParameters([extension.receiverParameter], context, method);
      method.parameters = [receiver, ...method.parameters];
      method.isStatic = true;
      method.extensionAssignmentOf = receiver.type;
      return receiver.type;
    }
    if (extension?.staticReceiver)
      method.staticExtensionOf = this.resolveReceiverType(extension.staticReceiver, context);
    return method.staticExtensionOf;
  }

  /** How Roslyn names the type that declares a member, or for an extension block's, the block. */
  private extensionOwnerName(symbol: TypeSymbol, extended: Type | undefined): string {
    return extended ? `${displayTypeSymbol(symbol)}.extension(${displayType(extended)})` : displayTypeSymbol(symbol);
  }

  /** Reports an extension block's operator that takes none of the extended type, as Roslyn does. */
  private reportForeignExtensionOperator(member: Position & { operator: string }, isUnary: boolean): void {
    if (member.operator === '++' || member.operator === '--')
      this.error(member, 'CS9318', '++ または -- 演算子のパラメーター型は、拡張型である必要があります。');
    else if (isUnary) this.error(member, 'CS9317', '単項演算子のパラメーターは、拡張型である必要があります。');
    else this.error(member, 'CS9319', '2 項演算子のパラメーターの 1 つは、拡張型である必要があります。');
  }

  /** Checks a conversion operator's types (C# spec §15.10.4), and that the type declares no other between them. */
  private checkConversionOperator(symbol: TypeSymbol, method: MethodSymbol, position: Position): void {
    const ownType = symbol.declaredType;
    const source = withoutNullable(method.parameters[0]?.type ?? ERROR_TYPE);
    const target = withoutNullable(method.returnType);
    const signature = operatorSignature(
      displayTypeSymbol(symbol),
      method.name === 'op_Implicit' ? 'implicit' : 'explicit',
      method,
      method.parameters.map((parameter) => displayType(parameter.type)).join(', ')
    );
    if (!sameType(source, ownType) && !sameType(target, ownType)) {
      this.error(position, 'CS0556', 'ユーザー定義の変換では、それを囲む型に/から変換しなければなりません');
      return;
    }
    if (sameType(source, target)) {
      this.error(position, 'CS0555', 'ユーザー定義の演算子は、型をそれ自体に変換することはできません。');
      return;
    }
    const other = sameType(source, ownType) ? target : source;
    if (other.kind === 'named' && other.symbol.kind === 'interface') {
      this.error(
        position,
        'CS0552',
        `'${signature}': インターフェイスとの間におけるユーザー定義の変換は許可されていません`
      );
      return;
    }
    if (other.kind === 'named' && (derivesFromClass(symbol, other.symbol) || derivesFromClass(other.symbol, symbol))) {
      this.error(
        position,
        'CS0553',
        `'${signature}': 基本データ型との間におけるユーザー定義の変換は許可されていません`
      );
      return;
    }
    // A checked conversion pairs with its regular counterpart, so it duplicates only another checked one.
    const names = method.name === 'op_CheckedExplicit' ? ['op_CheckedExplicit'] : ['op_Implicit', 'op_Explicit'];
    const isConversion = (candidate: MethodSymbol): boolean =>
      names.includes(candidate.name) &&
      sameType(candidate.returnType, method.returnType) &&
      sameType(candidate.parameters[0]?.type ?? ERROR_TYPE, method.parameters[0]?.type ?? ERROR_TYPE);
    if (symbol.methods.some(isConversion))
      this.error(position, 'CS0557', `型 '${displayTypeSymbol(symbol)}' で重複するユーザー定義の変換です`);
  }

  // code-gauge-allow functionParameterCount -- The values that the operation needs, which share no object.
  private declareMethod(
    symbol: TypeSymbol,
    name: string,
    kind: 'method' | 'operator',
    modifiers: Modifiers,
    position: Position,
    context: TypeContext,
    typeParameters: TypeParameterDeclaration[] = [],
    constraints: ConstraintClause[] = [],
    isExplicitImplementation = false
  ): MethodSymbol {
    const method = new MethodSymbol(name, symbol, kind);
    const set = modifiers.set;
    method.isStatic = set.has('static');
    method.isVirtual = set.has('virtual');
    method.isAbstract =
      set.has('abstract') ||
      (symbol.kind === 'interface' && !set.has('static') && !set.has('sealed') && !set.has('private'));
    method.isOverride = set.has('override');
    method.isSealed = set.has('sealed');
    method.isReadonlyMember = set.has('readonly') && symbol.isValueType;
    method.isNew = set.has('new');
    method.isExtern = set.has('extern');
    method.isAsync = set.has('async');
    method.access = accessibilityOf(modifiers, symbol.kind === 'interface' ? 'public' : 'private');
    method.row = position.row;
    method.typeParameters = typeParameters.map(
      (parameter, index) => new TypeParameterSymbol(parameter.name, method, index, undefined)
    );
    const methodContext: TypeContext = {
      ...context,
      methodTypeParameters: [...context.methodTypeParameters, ...method.typeParameters],
    };
    this.methodContexts.set(method, methodContext);
    this.applyConstraints(method.typeParameters, constraints, methodContext, isExplicitImplementation);
    this.checkMethodModifiers(method, modifiers, position);
    return method;
  }

  // code-gauge-allow functionCognitiveComplexity -- Each branch handles one case of the C# rule that the function applies.
  private checkMethodModifiers(method: MethodSymbol, modifiers: Modifiers, position: Position): void {
    const display = (): string => displayMethod(method);
    // A private abstract method reports CS0621 alone.
    if (method.isAbstract && !method.owner.isAbstract && method.owner.kind === 'class' && method.access !== 'private') {
      this.error(
        position,
        'CS0513',
        `'${display()}' は抽象ですが、非抽象型の '${displayTypeSymbol(method.owner)}' に含まれています`
      );
    }
    if (
      (method.isVirtual || method.isAbstract || method.isOverride) &&
      method.access === 'private' &&
      method.owner.kind !== 'interface'
    ) {
      this.error(position, 'CS0621', `'${display()}': 仮想または抽象メンバーには、private を指定できません`);
    }
    if (
      method.isStatic &&
      method.owner.kind !== 'interface' &&
      (method.isVirtual || method.isOverride || modifiers.set.has('abstract'))
    ) {
      const keyword = method.isVirtual ? 'virtual' : method.isOverride ? 'override' : 'abstract';
      this.error(position, 'CS0112', `静的なメンバーを '${keyword}' とマークすることはできません。`);
    }
    // An interface's static members may be abstract or virtual (C# 11), but have no base member to override.
    if (method.isStatic && method.isOverride && method.owner.kind === 'interface')
      this.error(position, 'CS0106', "修飾子 'override' がこの項目に対して有効ではありません");
    if (method.isSealed && !method.isOverride && method.owner.kind !== 'interface')
      this.error(position, 'CS0238', `'override ではないため、'${display()}' をシールすることはできません`);
    if (method.isVirtual && method.isOverride)
      this.error(
        position,
        'CS0113',
        `override 型のメンバー '${display()}' を、new または virtual にすることはできません`
      );
    if (
      method.owner.kind === 'struct' &&
      (method.isVirtual || modifiers.set.has('abstract') || modifiers.set.has('protected'))
    ) {
      this.error(
        position,
        'CS0106',
        `修飾子 '${modifiers.set.has('protected') ? 'protected' : method.isVirtual ? 'virtual' : 'abstract'}' がこの項目に対して有効ではありません`
      );
    }
  }

  private checkMethodBody(method: MethodSymbol, hasBody: boolean, position: Position): void {
    if (this.isLibraryUnit) return;
    if (method.isAsync && !hasBody)
      this.error(position, 'CS1994', "async' 修飾子は、本体があるメソッドでのみ使用できます。");
    if (method.owner.kind === 'interface') {
      this.checkInterfaceMethodBody(method, hasBody, position);
      return;
    }
    if (!hasBody && !method.isAbstract && !method.isExtern && !method.callsAreRemoved) {
      this.error(
        position,
        'CS0501',
        `'${displayMethod(method)}' は abstract、extern、または partial に指定されていないため、本体を宣言する必要があります`
      );
    }
    if (hasBody && method.isAbstract)
      this.error(position, 'CS0500', `'${displayMethod(method)}' は abstract に指定されているため本体を宣言できません`);
  }

  private checkInterfaceMethodBody(method: MethodSymbol, hasBody: boolean, position: Position): void {
    // A body makes an interface member its default implementation (C# spec §19.4), which classes need not write.
    if (
      hasBody &&
      method.isAbstract &&
      !(method.declaration && 'modifiers' in method.declaration && method.declaration.modifiers.set.has('abstract'))
    ) {
      method.isAbstract = false;
      method.isVirtual = method.access !== 'private' && !method.isSealed && !method.isStatic;
    } else if (hasBody && method.isAbstract) {
      this.error(position, 'CS0500', `'${displayMethod(method)}' は abstract に指定されているため本体を宣言できません`);
    } else if (!hasBody && !method.isAbstract) {
      this.error(
        position,
        'CS0501',
        `'${displayMethod(method)}' は abstract、extern、または partial に指定されていないため、本体を宣言する必要があります`
      );
    }
  }

  /** Links a library method without a body to its TypeScript implementation. */
  private attachNative(method: MethodSymbol, lacksBody: boolean): void {
    if (!this.isLibraryUnit || !lacksBody || (method.isAbstract && method.owner.kind === 'interface')) return;
    // An abstract method of the library has a native only when the library's own objects of the abstract class
    // implement it, as `Comparer<T>.Default` does.
    method.native = nativeOf(method);
  }

  // code-gauge-allow functionCognitiveComplexity -- Each branch handles one case of the C# rule that the function applies.
  resolveParameters(
    parameters: Parameter[],
    context: TypeContext,
    method: MethodSymbol | undefined
  ): ParameterSymbol[] {
    const result: ParameterSymbol[] = [];
    for (const [index, parameter] of parameters.entries()) {
      const type = parameter.type
        ? parameter.isThis
          ? this.resolveReceiverType(parameter.type, context)
          : this.resolveType(parameter.type, context)
        : ERROR_TYPE;
      if (result.some((other) => other.name === parameter.name)) {
        this.error(parameter, 'CS0100', `パラメーター名 '${parameter.name}' が重複しています`);
      }
      if (!parameter.defaultValue && parameter.modifier !== 'params' && result.some((other) => other.defaultSyntax))
        this.error(parameter, 'CS1737', '省略可能なパラメーターはすべての必須パラメーターの後で指定する必要があります');
      if (parameter.modifier === 'params') {
        if (index !== parameters.length - 1)
          this.error(
            parameter,
            'CS0231',
            'params パラメーターは、パラメーター リストの最後のパラメーターでなければなりません'
          );
        if (type.kind !== 'error' && !paramsCollectionOf(type, this.objectType))
          this.error(parameter, 'CS0225', 'params パラメーターには有効なコレクションの種類が必要です');
      }
      if (parameter.isThis && method) this.checkExtensionReceiver(parameter, type, method, index);
      if (parameter.isScoped) this.checkScoped(parameter, type, parameter.modifier);
      const symbol: ParameterSymbol = {
        name: parameter.name,
        type,
        ...refKindOf(parameter),
        isParams: parameter.modifier === 'params',
        ...(parameter.isScoped ? { isScoped: true } : {}),
        defaultSyntax: parameter.defaultValue,
        defaultContext: parameter.defaultValue ? context : undefined,
        position: parameter,
      };
      // A record's or a primary constructor's parameter may also aim its attributes at the property or field it makes.
      this.collectAttributes(
        parameter.attributes,
        'parameter',
        symbol,
        context,
        { param: symbol, property: undefined, field: undefined },
        result
      );
      result.push(symbol);
    }
    return result;
  }

  /** Reports a `scoped` parameter that is passed by value and of no ref struct type, which refers to no variable. */
  checkScoped(position: Position, type: Type, refKind: string | undefined): void {
    if ((refKind === undefined || refKind === 'params') && type.kind !== 'error' && !isRefLikeType(type))
      this.error(position, 'CS9048', "'scoped' 修飾子は refs および ref 構造体の値にのみ使用できます。");
  }

  /** Declares the members that the compiler gives a record. */
  // code-gauge-allow functionNcss -- One case per kind of syntax or value that the function handles.
  // code-gauge-allow functionCognitiveComplexity -- Each branch handles one case of the C# rule that the function applies.
  private declareRecordMembers(type: DeclaredType): void {
    const { symbol } = type;
    for (const [index, parameter] of (symbol.primaryParameters ?? []).entries()) {
      const existing = this.ownMembers(symbol, parameter.name);
      if (existing.length > 0 || this.inheritsProperty(symbol, parameter.name)) continue;
      const property = new PropertySymbol(parameter.name, parameter.type, symbol, false);
      property.access = 'public';
      property.row = symbol.row;
      // The positional properties come before the body's members.
      property.column = index - (symbol.primaryParameters?.length ?? 0);
      const field = new FieldSymbol(`<${parameter.name}>k__BackingField`, parameter.type, symbol);
      field.property = property;
      field.isReadonly = symbol.kind === 'class';
      field.row = symbol.row;
      field.isPrimaryParameter = true;
      // A positional record's property starts with its parameter's value, as a field initializer gives it.
      field.initializer = { kind: 'name', name: parameter.name, typeArgs: undefined, row: symbol.row, column: 0 };
      property.backingField = field;
      symbol.fields.push(field);
      for (const kind of ['get', symbol.kind === 'class' ? 'init' : 'set'] as const) {
        this.declareAccessor(
          type,
          property,
          { kind, modifiers: { set: new Set(), positions: new Map() }, body: undefined, row: symbol.row, column: 0 },
          { set: new Set(), positions: new Map() }
        );
      }
      this.addMember(symbol, property, { row: symbol.row, column: 0 });
      symbol.properties.push(property);
    }
    // A record class that derives from another record overrides its base's EqualityContract and PrintMembers; one that
    // derives from object declares them virtual, or private when it is sealed, as a record struct does.
    const derivesFromRecord = symbol.kind === 'class' && symbol.baseType?.symbol.isRecord === true;
    const contractModifiers = derivesFromRecord
      ? { isOverride: true, access: 'protected' as const }
      : symbol.kind === 'struct' || symbol.isSealed
        ? { access: 'private' as const }
        : { isVirtual: true, access: 'protected' as const };
    if (symbol.kind === 'class') this.declareEqualityContract(symbol, contractModifiers);
    const synthesize = (
      name: string,
      parameters: ParameterSymbol[],
      returnType: Type,
      modifiers: { isOverride?: boolean; isVirtual?: boolean; isStatic?: boolean; access?: Accessibility },
      operatorToken?: string
    ): void => {
      if (
        this.ownMembers(symbol, name).some(
          (member) =>
            member instanceof MethodSymbol &&
            member.parameters.length === parameters.length &&
            member.parameters.every((parameter, index) => sameType(parameter.type, parameters[index].type))
        )
      )
        return;
      const method = new MethodSymbol(name, symbol, operatorToken ? 'operator' : 'method');
      method.access = modifiers.access ?? 'public';
      method.parameters = parameters;
      method.returnType = returnType;
      method.isOverride = modifiers.isOverride === true;
      method.isVirtual = modifiers.isVirtual === true && symbol.kind === 'class';
      method.isStatic = modifiers.isStatic === true;
      method.operatorToken = operatorToken;
      method.row = symbol.row;
      method.native = recordNative(name);
      this.addMethod(symbol, method, { row: symbol.row, column: 0 });
    };
    const own = symbol.declaredType;
    synthesize('ToString', [], this.stringType, { isOverride: true });
    synthesize('Equals', [parameter('obj', this.objectType)], this.boolType, { isOverride: true });
    synthesize('Equals', [parameter('other', own)], this.boolType, { isVirtual: true });
    synthesize('GetHashCode', [], this.intType, { isOverride: true });
    synthesize(
      'op_Equality',
      [parameter('left', own), parameter('right', own)],
      this.boolType,
      { isStatic: true },
      '=='
    );
    synthesize(
      'op_Inequality',
      [parameter('left', own), parameter('right', own)],
      this.boolType,
      { isStatic: true },
      '!='
    );
    synthesize(
      'PrintMembers',
      [parameter('builder', namedType(this.library.typeNamed('System.Text.StringBuilder')))],
      this.boolType,
      contractModifiers
    );
    if (symbol.primaryParameters && symbol.primaryParameters.length > 0) {
      synthesize(
        'Deconstruct',
        symbol.primaryParameters.map((primary) => parameter(primary.name, primary.type, 'out')),
        VOID_TYPE,
        {}
      );
    }
  }

  /**
   * A record class's `EqualityContract`, the type that its equality compares; its getter gives the object's own type, as
   * each record's override does in .NET.
   */
  private declareEqualityContract(
    symbol: TypeSymbol,
    modifiers: { isOverride?: boolean; isVirtual?: boolean; access: Accessibility }
  ): void {
    if (this.ownMembers(symbol, 'EqualityContract').length > 0) return;
    const typeType = namedType(this.library.typeNamed('System.Type'));
    const property = new PropertySymbol('EqualityContract', typeType, symbol, false);
    property.access = modifiers.access;
    property.isVirtual = modifiers.isVirtual === true;
    property.isOverride = modifiers.isOverride === true;
    property.row = symbol.row;
    const getter = new MethodSymbol('get_EqualityContract', symbol, 'getter');
    getter.property = property;
    getter.access = property.access;
    getter.isVirtual = property.isVirtual;
    getter.isOverride = property.isOverride;
    getter.returnType = typeType;
    getter.row = symbol.row;
    getter.native = (call, receiver) =>
      typeObjectOf(call.frame.runtime, call.frame.runtime.runtimeTypeOf(receiver) ?? symbol.declaredType);
    property.getter = getter;
    symbol.properties.push(property);
  }

  /** Gives a class without constructors a parameterless one, and a struct its implicit one. */
  private declareImplicitConstructors(type: DeclaredType): void {
    const { symbol } = type;
    if (symbol.kind === 'interface' || symbol.isStatic) return;
    const hasParameterless = symbol.constructors.some((constructor) => constructor.parameters.length === 0);
    if (symbol.kind === 'class' && symbol.constructors.length > 0) return;
    if (symbol.kind === 'struct' && hasParameterless) return;
    const constructor = new MethodSymbol('.ctor', symbol, 'constructor');
    constructor.access = symbol.isAbstract ? 'protected' : 'public';
    constructor.row = symbol.row;
    if (symbol.isLibrary) constructor.native = nativeOf(constructor);
    symbol.constructors.push(constructor);
    this.methodContexts.set(constructor, type.context);
  }

  /** Whether a record's base has an accessible property of a name, which a positional parameter then does not declare. */
  private inheritsProperty(symbol: TypeSymbol, name: string): boolean {
    for (let base = symbol.baseType; base; base = base.symbol.baseType) {
      if (base.symbol.properties.some((property) => property.name === name && property.access !== 'private'))
        return true;
    }
    return false;
  }

  private ownMembers(symbol: TypeSymbol, name: string): (FieldSymbol | MethodSymbol | PropertySymbol | TypeSymbol)[] {
    return [
      // An explicit event's storage is no member of the type, as its accessors are not.
      ...symbol.fields.filter((field) => field.name === name && !field.eventAccessors?.add.explicitInterface),
      ...symbol.methods.filter((method) => method.name === name && !method.explicitInterface),
      ...symbol.properties.filter(
        (property) => property.name === name && !property.isIndexer && !property.explicitInterface
      ),
      ...symbol.nestedTypes.filter((nested) => nested.name === name),
    ];
  }

  // code-gauge-allow functionCognitiveComplexity -- One branch per kind of member that clashes by its own rule: indexers (CS0111, CS8646), explicit properties and events, and the rest (CS0102, CS0542).
  private addMember(symbol: TypeSymbol, member: FieldSymbol | PropertySymbol, position: Position): void {
    if (member instanceof PropertySymbol && member.isIndexer) {
      const clashes = symbol.properties.filter(
        (other) =>
          other.isIndexer &&
          // An explicit implementation of an interface's indexer stands apart from the type's own indexer.
          sameInterface(other.explicitInterface, member.explicitInterface) &&
          sameParameters(other.parameters, member.parameters)
      );
      if (clashes.length === 0) return;
      const face = member.explicitInterface;
      // An interface's indexer implemented twice is reported once at the type, by the interface's own signature, as an
      // explicit property is.
      if (face && clashes.length === 1) {
        const substitution = substitutionOf(face);
        const declaredTypes = face.symbol.properties
          .filter((property) => property.isIndexer)
          .map((property) =>
            property.parameters.map((parameter) => ({ type: substitute(parameter.type, substitution) }))
          )
          .find((types) => sameParameters(types, member.parameters));
        // Only an indexer the named interface declares is one implemented twice; Roslyn names no other in CS8646.
        if (declaredTypes)
          this.error(
            symbol.row,
            'CS8646',
            `'${displayType(face)}.this[${declaredTypes.map((parameter) => displayType(parameter.type)).join(', ')}]' が複数回、明示的に実装されています。`
          );
      }
      this.error(
        position,
        'CS0111',
        `型 '${displayTypeSymbol(symbol)}' は、'this' と呼ばれるメンバーを同じパラメーターの型で既に定義しています`
      );
      return;
    }
    if (member instanceof PropertySymbol && member.explicitInterface) {
      this.checkExplicitPropertyDuplicate(symbol, member, member.explicitInterface, position);
      return;
    }
    const explicitEvent = member instanceof FieldSymbol ? member.eventAccessors?.add.explicitInterface : undefined;
    if (explicitEvent) {
      // Only another explicit implementation of the same interface's event takes its name.
      const isRepeated = symbol.fields.some((other) => {
        const face = other.eventAccessors?.add.explicitInterface;
        return other.name === member.name && face !== undefined && sameType(face, explicitEvent);
      });
      if (isRepeated)
        this.error(
          position,
          'CS0102',
          `型 '${displayTypeSymbol(symbol)}' は既に '${member.name}' の定義を含んでいます`
        );
      return;
    }
    if (this.ownMembers(symbol, member.name).length > 0) {
      this.error(position, 'CS0102', `型 '${displayTypeSymbol(symbol)}' は既に '${member.name}' の定義を含んでいます`);
    }
    if (member.name === symbol.name && !symbol.isLibrary)
      this.error(position, 'CS0542', `'${member.name}': メンバー名をそれを囲む型の名前と同じにすることはできません`);
  }

  /** An explicit implementation's name is its interface's member's, which only another one for that interface takes. */
  private checkExplicitPropertyDuplicate(
    symbol: TypeSymbol,
    property: PropertySymbol,
    face: NamedType,
    position: Position
  ): void {
    const duplicate = symbol.properties.some(
      (other) =>
        other.name === property.name &&
        !other.isIndexer &&
        other.explicitInterface !== undefined &&
        sameType(other.explicitInterface, face)
    );
    if (!duplicate) return;
    const display = `${displayType(face)}.${property.name}`;
    this.error(symbol.row, 'CS8646', `'${display}' が複数回、明示的に実装されています。`);
    this.error(position, 'CS0102', `型 '${displayTypeSymbol(symbol)}' は既に '${display}' の定義を含んでいます`);
  }

  private addMethod(symbol: TypeSymbol, method: MethodSymbol, position: Position): void {
    // An explicit implementation's name is its interface's member's, apart from the type's own members.
    if (method.explicitInterface) {
      const face = method.explicitInterface;
      const duplicate = symbol.methods.find(
        (other) =>
          other.name === method.name &&
          other.explicitInterface !== undefined &&
          sameType(other.explicitInterface, face) &&
          this.sameParameters(other, method)
      );
      if (duplicate) {
        const display = `${displayType(face)}.${method.name}(${method.parameters.map((parameter) => displayType(parameter.type)).join(', ')})`;
        this.error(symbol.row, 'CS8646', `'${display}' が複数回、明示的に実装されています。`);
        this.error(
          position,
          'CS0111',
          `型 '${displayTypeSymbol(symbol)}' は、'${displayType(face)}.${method.name}' と呼ばれるメンバーを同じパラメーターの型で既に定義しています`
        );
      }
      symbol.methods.push(method);
      return;
    }
    const others = this.ownMembers(symbol, method.name);
    if (others.some((other) => !(other instanceof MethodSymbol))) {
      this.error(position, 'CS0102', `型 '${displayTypeSymbol(symbol)}' は既に '${method.name}' の定義を含んでいます`);
    } else if (
      others.some(
        (other) =>
          other instanceof MethodSymbol && this.sameParameters(other, method) && clashesByParametersAlone(other, method)
      )
    ) {
      this.error(
        position,
        'CS0111',
        `型 '${displayTypeSymbol(symbol)}' は、'${method.name}' と呼ばれるメンバーを同じパラメーターの型で既に定義しています`
      );
    }
    symbol.methods.push(method);
  }

  /** Whether two methods have the same parameter types and passing modes, mapping their type parameters by position. */
  sameParameters(a: MethodSymbol, b: MethodSymbol, aOwner?: NamedType, bOwner?: NamedType): boolean {
    if (a.parameters.length !== b.parameters.length || a.typeParameters.length !== b.typeParameters.length)
      return false;
    const aSubstitution = this.methodSubstitution(a, b, aOwner);
    const bSubstitution = new Map(bOwner ? substitutionOf(bOwner) : []);
    return a.parameters.every((parameter, index) => {
      const other = b.parameters[index];
      return (
        (parameter.refKind === undefined) === (other.refKind === undefined) &&
        sameUpToDynamic(substitute(parameter.type, aSubstitution), substitute(other.type, bSubstitution))
      );
    });
  }

  /** The substitution that maps a method's owner's and its own type parameters onto those of a method it matches. */
  private methodSubstitution(
    method: MethodSymbol,
    matched: MethodSymbol,
    owner?: NamedType
  ): Map<TypeParameterSymbol, Type> {
    const substitution = new Map(owner ? substitutionOf(owner) : []);
    for (const [index, parameter] of method.typeParameters.entries())
      substitution.set(parameter, matched.typeParameters[index].type);
    return substitution;
  }

  /** Numbers the fields of each type after those of its bases, since an object keeps them in one array. */
  protected assignSlots(symbol: TypeSymbol): void {
    let instance = symbol.baseType?.symbol.instanceFieldCount ?? 0;
    let statics = 0;
    for (const field of symbol.fields) {
      if (field.isConst) continue;
      field.slot = field.isStatic ? statics++ : instance++;
    }
    symbol.instanceFieldCount = instance;
    symbol.staticFieldCount = statics;
  }

  private checkInheritance(type: DeclaredType): void {
    const { symbol } = type;
    if (symbol.kind !== 'class' && symbol.kind !== 'struct') return;
    for (const method of symbol.methods) this.resolveOverride(method, symbol);
    for (const property of symbol.properties) this.resolvePropertyOverride(property, symbol);
    for (const method of symbol.methods) this.checkExplicitImplementation(symbol, method);
    for (const property of symbol.properties) this.checkExplicitAccessors(symbol, property);
    if (symbol.kind === 'class' && !symbol.isAbstract) this.reportAbstractMembers(symbol);
    this.checkInterfaceImplementations(symbol);
  }

  /** Reports each member of a class's interfaces that the class does not implement, or implements ambiguously. */
  private checkInterfaceImplementations(symbol: TypeSymbol): void {
    // The library's classes implement their interfaces in .NET, which their declarations here do not all spell out.
    const libraryBase = this.libraryBaseOf(symbol);
    const inherited = libraryBase ? this.allInterfaces(libraryBase) : [];
    for (const face of this.allInterfaces(symbol.declaredType)) {
      if (inherited.some((other) => sameType(other, face))) continue;
      for (const member of face.symbol.methods) this.checkMethodImplementation(symbol, member, face);
      for (const property of face.symbol.properties) this.checkPropertyImplementation(symbol, property, face);
      for (const event of face.symbol.fields)
        if (event.eventAccessors?.add.isAbstract) this.checkEventImplementation(symbol, event, face);
    }
  }

  /** Reports an interface method that a class does not implement, or implements by an ambiguous default body. */
  private checkMethodImplementation(symbol: TypeSymbol, member: MethodSymbol, face: NamedType): void {
    if ((member.isStatic && !member.isAbstract) || member.property || member.isEventAccessor) return;
    const implementation = this.findImplementation(symbol.declaredType, member, face);
    if (!implementation) this.reportUnimplemented(symbol, member, face);
    else if (implementation.owner.kind === 'interface') this.reportAmbiguousDefault(symbol, member, face);
  }

  /** Reports an interface's event that a class implements neither by a public event nor explicitly. */
  // code-gauge-allow functionCognitiveComplexity -- Searches the base chain for an explicit or public implementation, reporting Roslyn's error for each mismatch (CS9333, CS0738, CS0737, CS0535).
  private checkEventImplementation(symbol: TypeSymbol, event: FieldSymbol, face: NamedType): void {
    const eventText = `${displayTypeSymbol(face.symbol, face.args)}.${event.name}`;
    const expected = substitute(event.type, substitutionOf(face));
    for (let current: NamedType | undefined = symbol.declaredType; current; current = baseTypeOf(current)) {
      const substitution = substitutionOf(current);
      const candidates = current.symbol.fields.filter((field) => field.isEvent && field.name === event.name);
      const explicit = candidates.find((field) => field.eventAccessors?.add.explicitInterface?.symbol === face.symbol);
      if (explicit) {
        if (!sameType(substitute(explicit.type, substitution), expected)) {
          this.error(
            symbol.row,
            'CS9333',
            `'${displayTypeSymbol(symbol)}.${event.name}': 実装されたメンバー '${eventText}' と一致させるには、型を '${displayType(expected, true)}' にする必要があります`
          );
          this.error(
            symbol.row,
            'CS0535',
            `'${displayTypeSymbol(symbol)}' はインターフェイス メンバー '${eventText}' を実装しません`
          );
        }
        return;
      }
      const close = candidates.find((field) => !field.isStatic && !field.eventAccessors?.add.explicitInterface);
      if (!close) continue;
      if (!sameType(substitute(close.type, substitution), expected)) {
        this.error(
          symbol.row,
          'CS0738',
          `'${displayTypeSymbol(symbol)}' は、インターフェイス メンバー '${eventText}' を実装していません。'${displayTypeSymbol(current.symbol, current.args)}.${close.name}' は一致する '${displayType(expected)}' の戻り値の型を持たないため、'${eventText}' を実装できません。`
        );
        return;
      }
      if (close.access !== 'public')
        this.error(
          symbol.row,
          'CS0737',
          `'${displayTypeSymbol(symbol)}' は、インターフェイス メンバー '${eventText}' を実装していません。'${displayTypeSymbol(current.symbol, current.args)}.${close.name}' は public ではないため、インターフェイス メンバーを実装できません。`
        );
      return;
    }
    // An interface the class implements may give the event a default body, as `event E I.E { add {} remove {} }` in J.
    const hasDefault = this.allInterfaces(symbol.declaredType).some((owner) =>
      owner.symbol.fields.some((field) => {
        const add = field.eventAccessors?.add;
        return (
          field.isEvent &&
          field.name === event.name &&
          add?.explicitInterface !== undefined &&
          !add.isAbstract &&
          sameType(substitute(add.explicitInterface, substitutionOf(owner)), face)
        );
      })
    );
    if (hasDefault) return;
    this.error(
      symbol.row,
      'CS0535',
      `'${displayTypeSymbol(symbol)}' はインターフェイス メンバー '${eventText}' を実装しません`
    );
  }

  /**
   * A library class implements each member of its interfaces by a method of the same name and parameter types, the
   * one the runtime dispatches an interface call to, so no call through an interface reaches an abstract member.
   */
  private checkLibraryInterfaces(symbol: TypeSymbol): void {
    if ((symbol.kind !== 'class' && symbol.kind !== 'struct') || symbol.isAbstract) return;
    for (const face of this.allInterfaces(symbol.declaredType)) {
      const accessors = face.symbol.properties.flatMap((property) => [property.getter, property.setter]);
      for (const member of [...face.symbol.methods, ...accessors]) {
        if (!member || member.isStatic || !member.isAbstract) continue;
        if (!this.libraryImplementation(symbol.declaredType, member, face))
          this.error(
            symbol.row,
            'CS0535',
            `'${displayTypeSymbol(symbol)}' does not implement '${displayTypeSymbol(face.symbol, face.args)}.${member.name}(${member.parameters.map((parameter) => displayType(parameter.type)).join(', ')})'`
          );
      }
    }
  }

  private libraryImplementation(type: NamedType, member: MethodSymbol, face: NamedType): MethodSymbol | undefined {
    const wanted = member.parameters.map((parameter) => substitute(parameter.type, substitutionOf(face)));
    for (let current: NamedType | undefined = type; current; current = baseTypeOf(current)) {
      const substitution = substitutionOf(current);
      const accessors = current.symbol.properties.flatMap((property) => [property.getter, property.setter]);
      const found = [...current.symbol.methods, ...accessors].find(
        (candidate): candidate is MethodSymbol =>
          candidate !== undefined &&
          candidate.name === member.name &&
          !candidate.isStatic &&
          candidate.typeParameters.length === member.typeParameters.length &&
          candidate.parameters.length === wanted.length &&
          candidate.parameters.every((parameter, index) =>
            sameType(substitute(parameter.type, substitution), wanted[index])
          )
      );
      if (found) return found.isAbstract || !found.native ? undefined : found;
    }
    return undefined;
  }

  private libraryBaseOf(symbol: TypeSymbol): NamedType | undefined {
    for (let base = symbol.baseType; base; base = baseTypeOf(base)) if (base.symbol.isLibrary) return base;
    return undefined;
  }

  protected allInterfaces(type: NamedType): NamedType[] {
    const result: NamedType[] = [];
    const add = (face: NamedType): void => {
      if (result.some((existing) => sameType(existing, face))) return;
      result.push(face);
      for (const parent of interfacesOf(face)) add(parent);
    };
    for (let current: NamedType | undefined = type; current; current = baseTypeOf(current)) {
      for (const face of interfacesOf(current)) add(face);
    }
    return result;
  }

  // code-gauge-allow functionCognitiveComplexity -- Each branch handles one case of the C# rule that the function applies.
  private resolveOverride(method: MethodSymbol, symbol: TypeSymbol): void {
    if (method.kind === 'operator' || method.isStatic) return;
    const base = symbol.baseType;
    if (!method.isOverride) return;
    // An event's accessors override together, and Roslyn reports the event once by its name.
    const isEventRemover = method.isEventAccessor && method.name.startsWith('remove_');
    const report = (code: string, message: string): void => {
      if (!isEventRemover) this.error(method.row, code, message);
    };
    const shown = method.isEventAccessor
      ? `${displayTypeSymbol(symbol)}.${eventNameOf(method)}`
      : displayMethod(method);
    const shownIn = (candidate: MethodSymbol, owner: NamedType): string =>
      candidate.isEventAccessor
        ? `${displayTypeSymbol(owner.symbol, owner.args)}.${eventNameOf(candidate)}`
        : displayMethodIn(candidate, owner);
    for (let current = base; current; current = baseTypeOf(current)) {
      // An explicit interface implementation has no name a derived class can override.
      const candidate = current.symbol.methods.find(
        (other) =>
          !other.explicitInterface &&
          other.name === method.name &&
          this.sameParameters(other, method, current, symbol.declaredType)
      );
      if (!candidate) continue;
      if (!candidate.isVirtual && !candidate.isAbstract && !candidate.isOverride) {
        report(
          'CS0506',
          `'${shown}': 継承されたメンバー '${shownIn(candidate, current)}' は virtual、abstract または override に設定されていないためオーバーライドできません`
        );
        return;
      }
      if (candidate.isSealed) {
        report(
          'CS0239',
          `'${shown}': 継承されたメンバー '${shownIn(candidate, current)}' はシールされているため、オーバーライドできません`
        );
        return;
      }
      const expectedReturn = substitute(candidate.returnType, this.methodSubstitution(candidate, method, current));
      // An override may return a type with an implicit reference conversion to the base's return type (C# 9).
      if (
        !sameUpToDynamic(expectedReturn, method.returnType) &&
        !(
          isReferenceType(method.returnType) &&
          this.conversions.isReferenceConvertible(method.returnType, expectedReturn)
        ) &&
        method.returnType.kind !== 'error' &&
        expectedReturn.kind !== 'error'
      ) {
        report(
          'CS0508',
          `'${shown}': オーバーライドされたメンバー '${shownIn(candidate, current)}' に対応するために戻り値の型は '${displayType(expectedReturn)}' でなければなりません`
        );
      }
      if (
        candidate.access !== method.access &&
        !(candidate.owner.isLibrary && candidate.access === 'protected' && method.access === 'protected')
      ) {
        report(
          'CS0507',
          `'${shown}': '${accessibilityText(candidate.access)}' の継承メンバー '${shownIn(candidate, current)}' をオーバーライドするときに、アクセス修飾子を変更できません`
        );
      }
      method.overridden = candidate;
      this.checkDefaultConstraints(method, candidate);
      return;
    }
    // A base event of the name whose accessors take another delegate type is an event of another type (CS1715).
    if (method.isEventAccessor)
      for (let current = base; current; current = baseTypeOf(current)) {
        const named = current.symbol.methods.find((other) => other.isEventAccessor && other.name === method.name);
        if (!named) continue;
        const baseType = substitute(named.parameters[0].type, substitutionOf(current));
        report(
          'CS1715',
          `'${shown}': オーバーライドされたメンバー '${shownIn(named, current)}' に対応するために、型は '${displayType(baseType)}' でなければなりません`
        );
        return;
      }
    report('CS0115', `'${shown}': オーバーライドする適切なメソッドが見つかりませんでした`);
  }

  // code-gauge-allow functionCognitiveComplexity -- Each branch handles one case of the C# rule that the function applies.
  private resolvePropertyOverride(property: PropertySymbol, symbol: TypeSymbol): void {
    if (!property.isOverride) return;
    for (let current = symbol.baseType; current; current = baseTypeOf(current)) {
      const substitution = substitutionOf(current);
      const candidate = current.symbol.properties.find(
        (other) => !other.explicitInterface && isSameProperty(other, substitution, property, new Map())
      );
      if (!candidate) continue;
      if (!candidate.isVirtual && !candidate.isAbstract && !candidate.isOverride) {
        this.error(
          property.row,
          'CS0506',
          `'${displayTypeSymbol(symbol)}.${property.name}': 継承されたメンバー '${displayTypeSymbol(current.symbol, current.args)}.${candidate.name}' は virtual、abstract または override に設定されていないためオーバーライドできません`
        );
        return;
      }
      const baseType = substitute(candidate.type, substitution);
      // A get-only property may override a get-only one with a more derived reference type (covariant return); any
      // other must match.
      const isCovariant =
        !property.setter &&
        !this.accessorOf(candidate, 'setter') &&
        isReferenceType(property.type) &&
        isReferenceType(baseType) &&
        this.conversions.isReferenceConvertible(property.type, baseType);
      if (!sameUpToDynamic(property.type, baseType) && !isCovariant && property.type.kind !== 'error') {
        this.error(
          property.row,
          'CS1715',
          `'${displayTypeSymbol(symbol)}.${property.name}': オーバーライドされたメンバー '${displayTypeSymbol(current.symbol, current.args)}.${candidate.name}' に対応するために、型は '${displayType(baseType)}' でなければなりません`
        );
        return;
      }
      property.overridden = candidate;
      const overriddenSetter = this.accessorOf(candidate, 'setter');
      if (property.setter && overriddenSetter && property.isInitOnly !== overriddenSetter.property?.isInitOnly)
        this.error(
          property.row,
          'CS8853',
          `'${displayTypeSymbol(symbol)}.${property.name}' は、オーバーライドされたメンバー '${displayTypeSymbol(current.symbol, current.args)}.${candidate.name}' の init 専用と一致する必要があります`
        );
      for (const [kind, keyword, code] of [
        ['getter', 'get', 'CS0545'],
        ['setter', 'set', 'CS0546'],
      ] as const) {
        const accessor = property[kind];
        if (!accessor) continue;
        accessor.overridden = this.accessorOf(candidate, kind);
        if (!accessor.overridden)
          this.error(
            property.row,
            code,
            `'${displayTypeSymbol(symbol)}.${property.name}.${keyword}': '${displayTypeSymbol(current.symbol, current.args)}.${candidate.name}' にオーバーライド可能な ${keyword} アクセサーがないため、オーバーライドできません`
          );
      }
      return;
    }
    this.error(
      property.row,
      'CS0115',
      `'${displayTypeSymbol(symbol)}.${property.name}': オーバーライドする適切なメソッドが見つかりませんでした`
    );
  }

  /** Reports the abstract members of a class that is not abstract: its own events (CS0513), inherited ones (CS0534). */
  private reportAbstractMembers(symbol: TypeSymbol): void {
    for (const field of symbol.fields.filter(
      (member) => member.virtualEventAccessors?.add.isAbstract && member.access !== 'private' && !member.isStatic
    ))
      this.error(
        field.row,
        'CS0513',
        `'${displayTypeSymbol(symbol)}.${field.name}' は抽象ですが、非抽象型の '${displayTypeSymbol(symbol)}' に含まれています`
      );
    for (const missing of this.unimplementedAbstracts(symbol)) {
      this.error(symbol.row, 'CS0534', `'${displayTypeSymbol(symbol)}' は継承抽象メンバー '${missing}' を実装しません`);
    }
  }

  private accessorOf(property: PropertySymbol, kind: 'getter' | 'setter'): MethodSymbol | undefined {
    for (let current: PropertySymbol | undefined = property; current; current = current.overridden) {
      const accessor = kind === 'getter' ? current.getter : current.setter;
      if (accessor) return accessor;
    }
    return undefined;
  }

  // code-gauge-allow functionCognitiveComplexity -- Each branch handles one case of the C# rule that the function applies.
  private unimplementedAbstracts(symbol: TypeSymbol): string[] {
    const missing: string[] = [];
    const implemented = new Set<MethodSymbol | PropertySymbol>();
    for (let current: NamedType | undefined = symbol.declaredType; current; current = baseTypeOf(current)) {
      // The class's own abstract members are CS0513 instead, as are those of a base class that is not abstract.
      const isOwn = current.symbol === symbol || !current.symbol.isAbstract;
      for (const method of current.symbol.methods) {
        if (method.isAbstract && !isOwn && !implemented.has(method))
          missing.push(
            method.isEventAccessor
              ? `${displayTypeSymbol(current.symbol, current.args)}.${eventNameOf(method)}.${method.name.slice(0, method.name.indexOf('_'))}`
              : displayMethodIn(method, current)
          );
        addOverriddenChain(method, implemented);
      }
      for (const property of current.symbol.properties) {
        // An override implements only the accessors it declares, so each abstract accessor is checked on its own.
        for (const accessor of [property.getter, property.setter]) {
          if (!accessor) continue;
          if (property.isAbstract && !isOwn && !implemented.has(accessor))
            missing.push(displayAccessorIn(property, accessor, current));
          addOverriddenChain(accessor, implemented);
        }
      }
    }
    return missing;
  }

  /** Reports a static member where an interface's instance member wants an implementation (CS0736). */
  private reportStaticImplementation(symbol: TypeSymbol, memberText: string, closeText: string): void {
    this.error(
      symbol.row,
      'CS0736',
      `'${displayTypeSymbol(symbol)}' は、インスタンス インターフェイス メンバー '${memberText}' を実装していません。'${closeText}' は静的であるため、インターフェイス メンバーを実装できません。`
    );
  }

  /**
   * Reports an interface method that a class does not implement: as CS0736, CS0737, or CS0738 when a method of the
   * same signature is static, is not public, or returns another type, and as CS0535 otherwise.
   */
  private reportUnimplemented(symbol: TypeSymbol, member: MethodSymbol, face: NamedType): void {
    const memberText = displayMethodIn(member, face);
    for (let current: NamedType | undefined = symbol.declaredType; current; current = baseTypeOf(current)) {
      const owner = current;
      const close = owner.symbol.methods.find(
        (method) =>
          method.name === member.name &&
          (method.isStatic === member.isStatic || !member.isStatic) &&
          !method.explicitInterface &&
          (method.kind === 'method' || method.kind === 'operator') &&
          this.sameParameters(method, member, owner, face)
      );
      if (!close) continue;
      const closeText = displayMethodIn(close, owner);
      if (close.isStatic !== member.isStatic) {
        this.reportStaticImplementation(symbol, memberText, closeText);
      } else if (close.access !== 'public') {
        this.error(
          symbol.row,
          'CS0737',
          `'${displayTypeSymbol(symbol)}' は、インターフェイス メンバー '${memberText}' を実装していません。'${closeText}' は public ではないため、インターフェイス メンバーを実装できません。`
        );
      } else {
        const expected = displayType(substitute(member.returnType, substitutionOf(face)));
        this.error(
          symbol.row,
          'CS0738',
          `'${displayTypeSymbol(symbol)}' は、インターフェイス メンバー '${memberText}' を実装していません。'${closeText}' は一致する '${expected}' の戻り値の型を持たないため、'${memberText}' を実装できません。`
        );
      }
      return;
    }
    this.error(
      symbol.row,
      'CS0535',
      `'${displayTypeSymbol(symbol)}' はインターフェイス メンバー '${memberText}' を実装しません`
    );
  }

  /**
   * The method of a class or its bases that implements an interface's method (C# spec §19.6.5): an explicit
   * implementation first, then a public method of the same signature, static for a static abstract member, and else the
   * interface's own default body.
   */
  findImplementation(type: NamedType, member: MethodSymbol, face: NamedType): MethodSymbol | undefined {
    const matches = this.implementationMatcher(member, face);
    for (let current: NamedType | undefined = type; current; current = baseTypeOf(current)) {
      const owner = current;
      const explicit = owner.symbol.methods.find(
        (method) =>
          method.explicitInterface !== undefined &&
          sameType(substitute(method.explicitInterface, substitutionOf(owner)), face) &&
          matches(method, owner)
      );
      if (explicit) return explicit;
      const candidate = owner.symbol.methods.find((method) => !method.explicitInterface && matches(method, owner));
      if (candidate) return candidate.access === 'public' || owner.symbol.isLibrary ? candidate : undefined;
    }
    return this.inheritedDefaultMethods(type, face, matches)[0] ?? (member.isAbstract ? undefined : member);
  }

  /** Whether a method of a type (or its bases) matches an interface method: its name, parameters, and return type. */
  private implementationMatcher(
    member: MethodSymbol,
    face: NamedType
  ): (method: MethodSymbol, current: NamedType) => boolean {
    return (method, current) =>
      method.name === member.name &&
      method.isStatic === member.isStatic &&
      (method.kind === 'method' || method.kind === 'operator') &&
      this.sameParameters(method, member, current, face) &&
      sameUpToDynamic(
        substitute(method.returnType, this.methodSubstitution(method, member, current)),
        substitute(member.returnType, substitutionOf(face))
      );
  }

  /**
   * The most specific default bodies that the interfaces a type implements give a member, as `string I.M() => ...` in
   * `J : I`: one an interface deriving from another's gives replaces that one's. Two or more are ambiguous (CS8705).
   */
  private inheritedDefaultMethods(
    type: NamedType,
    face: NamedType,
    matches: (method: MethodSymbol, owner: NamedType) => boolean
  ): MethodSymbol[] {
    const found: { method: MethodSymbol; owner: NamedType }[] = [];
    for (const owner of this.allInterfaces(type)) {
      const inherited = owner.symbol.methods.find(
        (method) =>
          !method.isAbstract &&
          method.explicitInterface !== undefined &&
          sameType(substitute(method.explicitInterface, substitutionOf(owner)), face) &&
          matches(method, owner)
      );
      if (inherited) found.push({ method: inherited, owner });
    }
    const derivesFrom = (derived: NamedType, base: NamedType): boolean =>
      derived.symbol !== base.symbol && this.allInterfaces(derived).some((other) => other.symbol === base.symbol);
    return found
      .filter(({ owner }) => !found.some((other) => derivesFrom(other.owner, owner)))
      .map(({ method }) => method);
  }

  /** Reports an interface member whose default bodies in a class's interfaces leave none most specific (CS8705). */
  private reportAmbiguousDefault(symbol: TypeSymbol, member: MethodSymbol, face: NamedType): void {
    const defaults = this.inheritedDefaultMethods(symbol.declaredType, face, this.implementationMatcher(member, face));
    if (defaults.length < 2) return;
    const parameters = `(${member.parameters.map((parameter) => displayType(substitute(parameter.type, substitutionOf(face)))).join(', ')})`;
    const [first, second] = defaults.map(
      (method) =>
        `${displayTypeSymbol(method.owner)}.${displayTypeSymbol(face.symbol, face.args)}.${member.name}${parameters}`
    );
    this.error(
      symbol.row,
      'CS8705',
      `インターフェイス メンバー '${displayTypeSymbol(face.symbol, face.args)}.${member.name}${parameters}' には最も固有な実装がありません。'${first}' と '${second}' のどちらも最も固有なものではありません。`
    );
  }

  /**
   * Reports an interface property that a class does not implement: as a whole when no property of its name and type
   * matches, else each accessor the match lacks (CS0535) or does not make public (CS0277), as Roslyn names them.
   */
  // code-gauge-allow functionCognitiveComplexity -- Searches the base chain for an explicit or public implementation, reporting Roslyn's error for each mismatch (CS0738, CS0737, CS0535).
  private checkPropertyImplementation(symbol: TypeSymbol, member: PropertySymbol, face: NamedType): void {
    const faceSubstitution = substitutionOf(face);
    const memberName = propertyNameIn(displayTypeSymbol(face.symbol, face.args), member, faceSubstitution);
    // A property with a default body, and a static one without `abstract`, need no implementation.
    if (!member.isAbstract) return;
    for (let current: NamedType | undefined = symbol.declaredType; current; current = baseTypeOf(current)) {
      const substitution = substitutionOf(current);
      const explicit = current.symbol.properties.find(
        (property) =>
          property.explicitInterface !== undefined &&
          sameType(substitute(property.explicitInterface, substitution), face) &&
          isSameProperty(property, substitution, member, faceSubstitution)
      );
      if (explicit) {
        this.checkExplicitProperty(symbol, member, explicit, substitution, face);
        return;
      }
      const candidate = current.symbol.properties.find(
        (property) =>
          (property.isStatic === member.isStatic || !member.isStatic) &&
          !property.explicitInterface &&
          isSameProperty(property, substitution, member, faceSubstitution)
      );
      if (!candidate) continue;
      const closeText = propertyNameIn(displayTypeSymbol(current.symbol, current.args), candidate, substitution);
      // An indexer cannot be static (CS0106), so it implements as the instance indexer it is taken for.
      if (candidate.isStatic !== member.isStatic && !candidate.isIndexer) {
        this.reportStaticImplementation(symbol, memberName, closeText);
        return;
      }
      const expected = substitute(member.type, faceSubstitution);
      if (!sameUpToDynamic(substitute(candidate.type, substitution), expected)) {
        this.error(
          symbol.row,
          'CS0738',
          `'${displayTypeSymbol(symbol)}' は、インターフェイス メンバー '${memberName}' を実装していません。'${closeText}' は一致する '${displayType(expected)}' の戻り値の型を持たないため、'${memberName}' を実装できません。`
        );
        return;
      }
      // A property that is not public implements nothing, which Roslyn reports for the property as a whole (CS0737).
      if (candidate.access !== 'public' && !current.symbol.isLibrary) {
        this.error(
          symbol.row,
          'CS0737',
          `'${displayTypeSymbol(symbol)}' は、インターフェイス メンバー '${memberName}' を実装していません。'${closeText}' は public ではないため、インターフェイス メンバーを実装できません。`
        );
        return;
      }
      this.checkAccessorImplementations(symbol, member, candidate, current, memberName);
      return;
    }
    if (!this.hasInheritedDefaultProperty(symbol, member, face))
      this.error(
        symbol.row,
        'CS0535',
        `'${displayTypeSymbol(symbol)}' はインターフェイス メンバー '${memberName}' を実装しません`
      );
  }

  /**
   * Reports an explicit property or indexer implementation of another type than the interface's (CS9333) or without
   * one of its accessors (CS0551), each of which also leaves the interface member unimplemented (CS0535).
   */
  private checkExplicitProperty(
    symbol: TypeSymbol,
    member: PropertySymbol,
    explicit: PropertySymbol,
    substitution: Substitution,
    face: NamedType
  ): void {
    const memberName = propertyNameIn(displayTypeSymbol(face.symbol, face.args), member, substitutionOf(face));
    const unimplemented = (name: string): void =>
      this.error(
        symbol.row,
        'CS0535',
        `'${displayTypeSymbol(symbol)}' はインターフェイス メンバー '${name}' を実装しません`
      );
    const expected = substitute(member.type, substitutionOf(face));
    if (!sameUpToDynamic(substitute(explicit.type, substitution), expected)) {
      const shown = propertyNameIn(displayTypeSymbol(symbol), explicit, substitution);
      this.error(
        symbol.row,
        'CS9333',
        `'${shown}': 実装されたメンバー '${memberName}' と一致させるには、型を '${displayType(expected)}' にする必要があります`
      );
      unimplemented(memberName);
      return;
    }
    for (const [accessor, has, suffix] of [
      [member.getter, explicit.getter, 'get'],
      [member.setter, explicit.setter, 'set'],
    ] as const) {
      if (!accessor || has) continue;
      unimplemented(`${memberName}.${suffix}`);
      this.error(
        symbol.row,
        'CS0551',
        `明示的なインターフェイスの実装 '${displayTypeSymbol(symbol)}.${memberName}' にアクセサー '${memberName}.${suffix}' はありません`
      );
    }
  }

  /** Whether an interface a class implements gives a property a default body, as `int I.P => 1;` in `J : I`. */
  private hasInheritedDefaultProperty(symbol: TypeSymbol, member: PropertySymbol, face: NamedType): boolean {
    return this.allInterfaces(symbol.declaredType).some((owner) =>
      owner.symbol.properties.some(
        (property) =>
          property.explicitInterface !== undefined &&
          !property.isAbstract &&
          sameType(substitute(property.explicitInterface, substitutionOf(owner)), face) &&
          isSameProperty(property, substitutionOf(owner), member, substitutionOf(face))
      )
    );
  }

  /** Reports an interface property's accessor that the implementing property lacks, or implements as `init` for `set`. */
  private checkAccessorImplementations(
    symbol: TypeSymbol,
    member: PropertySymbol,
    candidate: PropertySymbol,
    current: NamedType,
    memberName: string
  ): void {
    for (const [kind, keyword] of [
      ['getter', 'get'],
      ['setter', 'set'],
    ] as const) {
      if (!member[kind]) continue;
      const accessor = candidate[kind];
      const candidateName = propertyNameIn(
        displayTypeSymbol(current.symbol, current.args),
        candidate,
        substitutionOf(current)
      );
      if (!accessor)
        this.error(
          symbol.row,
          'CS0535',
          `'${displayTypeSymbol(symbol)}' はインターフェイス メンバー '${memberName}.${keyword}' を実装しません`
        );
      else if (kind === 'setter' && candidate.isInitOnly !== member.isInitOnly) {
        const [wanted, given] = member.isInitOnly ? ['init', 'set'] : ['set', 'init'];
        this.error(
          symbol.row,
          'CS8854',
          `'${displayTypeSymbol(symbol)}' はインターフェイス メンバー '${memberName}.${wanted}' を実装しません。'${candidateName}.${given}' は '${memberName}.${wanted}' を実装できません。`
        );
      } else if (accessor.access !== 'public')
        this.error(
          symbol.row,
          'CS0277',
          `'${displayTypeSymbol(symbol)}' はインターフェイス メンバー '${memberName}.${keyword}' を実装しません。'${propertyNameIn(displayTypeSymbol(current.symbol, current.args), candidate, substitutionOf(current))}.${keyword}' は public ではありません。`
        );
    }
  }
}

/** Synthesized record members run natively, comparing and printing the record's fields. */
function recordNative(name: string): MethodSymbol['native'] {
  return (call, receiver, args) => call.frame.runtime.recordMember(call, name, receiver, args);
}

export function accessibilityOf(modifiers: Modifiers, fallback: Accessibility): Accessibility {
  const set = modifiers.set;
  if (set.has('protected') && set.has('internal')) return 'protected internal';
  if (set.has('private') && set.has('protected')) return 'private protected';
  if (set.has('public')) return 'public';
  if (set.has('private')) return 'private';
  if (set.has('protected')) return 'protected';
  if (set.has('internal')) return 'internal';
  return fallback;
}

/** A property's name after its owner's, as `I.P` or `I.this[int]`, which Roslyn's diagnostics show. */
function propertyNameIn(owner: string, property: PropertySymbol, substitution: Substitution): string {
  if (!property.isIndexer) return `${owner}.${property.name}`;
  const parameters = property.parameters.map((parameter) => displayType(substitute(parameter.type, substitution)));
  return `${owner}.this[${parameters.join(', ')}]`;
}

/**
 * Whether two properties have the same name and parameter types, each under its substitution, as an indexer overrides
 * or implements the one of the same parameter types among the overloads.
 */
function isSameProperty(
  property: PropertySymbol,
  substitution: Substitution,
  other: PropertySymbol,
  otherSubstitution: Substitution
): boolean {
  return (
    property.name === other.name &&
    property.isIndexer === other.isIndexer &&
    property.parameters.length === other.parameters.length &&
    property.parameters.every((parameter, index) =>
      sameUpToDynamic(
        substitute(parameter.type, substitution),
        substitute(other.parameters[index].type, otherSubstitution)
      )
    )
  );
}

/** Whether two members implement the same interface explicitly, or neither implements one explicitly. */
function sameInterface(first: NamedType | undefined, second: NamedType | undefined): boolean {
  return first === undefined || second === undefined ? first === second : sameType(first, second);
}

/** Whether two parameter lists are one signature, `dynamic` and `object` alike, as indexers clash. */
function sameParameters(first: readonly { type: Type }[], second: readonly { type: Type }[]): boolean {
  return (
    first.length === second.length &&
    first.every((parameter, index) => sameUpToDynamic(parameter.type, second[index].type))
  );
}

function accessModifierCount(modifiers: Modifiers): number {
  return ['public', 'private', 'protected', 'internal'].filter((modifier) => modifiers.set.has(modifier as never))
    .length;
}

function accessibilityText(access: Accessibility): string {
  return access;
}

/** The name of the event whose `add_E` or `remove_E` accessor a method is. */
function eventNameOf(accessor: MethodSymbol): string {
  return accessor.name.slice(accessor.name.indexOf('_') + 1);
}

/**
 * A method as Roslyn's diagnostics name it, such as `A.M(int)`. With `isFull`, as its ambiguity errors do, the
 * parameters carry `params` and their types' namespaces.
 */
export function displayMethodIn(method: MethodSymbol, owner: NamedType, isFull = false): string {
  const substitution = substitutionOf(owner);
  const parameters = method.parameters
    .map(
      (parameter) =>
        `${parameter.refKind ? `${refKeyword(parameter)} ` : ''}${isFull && parameter.isParams ? 'params ' : ''}${displayType(substitute(parameter.type, substitution), isFull)}`
    )
    .join(', ');
  if (method.kind === 'getter' || method.kind === 'setter' || method.kind === 'localFunction')
    return displayMethod(method);
  if (method.kind === 'operator')
    return operatorSignature(
      displayTypeSymbol(owner.symbol, owner.args),
      method.operatorToken as string,
      method,
      parameters
    );
  // Roslyn names a constructor after its type, as `A.A(int)`.
  const name = method.kind === 'constructor' ? owner.symbol.name : method.name;
  return `${displayTypeSymbol(owner.symbol, owner.args)}.${name}${method.typeParameters.length > 0 ? `<${method.typeParameters.map((parameter) => parameter.name).join(', ')}>` : ''}(${parameters})`;
}

/**
 * How Roslyn names a member of an extension block, after the block (`E.extension<T>(List<T>).Create()`), with the
 * block's and the member's type parameters, or the type arguments that a call gives them.
 */
export function displayExtensionMember(method: MethodSymbol, typeArgs?: Type[]): string {
  const block = displayExtensionBlock(method, typeArgs);
  if (method.extensionProperty) return `${block}.${method.extensionProperty}`;
  const substitution = typeArgumentSubstitution(method, typeArgs);
  const parameters = method.parameters
    .slice(method.staticExtensionOf ? 0 : 1)
    .map((parameter) => displayType(substitute(parameter.type, substitution)));
  const own = typeArgumentList(method, typeArgs).slice(method.extensionBlockArity);
  return `${block}.${method.name}${own.length > 0 ? `<${own.join(', ')}>` : ''}(${parameters.join(', ')})`;
}

/** How Roslyn names the extension block that declares a member, as in a broken constraint of the block's. */
export function displayExtensionBlock(method: MethodSymbol, typeArgs?: Type[]): string {
  const blockArgs = typeArgumentList(method, typeArgs).slice(0, method.extensionBlockArity);
  // An instance member takes the block's receiver as its first parameter.
  const extended = method.staticExtensionOf ?? method.parameters[0].type;
  const receiver = substitute(extended, typeArgumentSubstitution(method, typeArgs));
  return `${displayTypeSymbol(method.owner)}.extension${blockArgs.length > 0 ? `<${blockArgs.join(', ')}>` : ''}(${displayType(receiver)})`;
}

function typeArgumentList(method: MethodSymbol, typeArgs: Type[] | undefined): string[] {
  return method.typeParameters.map((parameter, index) =>
    typeArgs?.[index] ? displayType(typeArgs[index]) : parameter.name
  );
}

function typeArgumentSubstitution(method: MethodSymbol, typeArgs: Type[] | undefined): Map<TypeParameterSymbol, Type> {
  return new Map(
    typeArgs ? method.typeParameters.map((parameter, index) => [parameter, typeArgs[index] ?? ERROR_TYPE]) : []
  );
}

export function isDelegateType(type: Type): type is NamedType {
  return type.kind === 'named' && type.symbol.kind === 'delegate';
}

export { isReferenceType };

function parameter(name: string, parameterType: Type, refKind?: 'out'): ParameterSymbol {
  return { name, type: parameterType, refKind, isParams: false };
}

function addOverriddenChain(
  member: MethodSymbol | PropertySymbol,
  implemented: Set<MethodSymbol | PropertySymbol>
): void {
  for (
    let overridden: MethodSymbol | PropertySymbol | undefined = member.overridden;
    overridden;
    overridden = overridden.overridden
  )
    implemented.add(overridden);
}

function displayAccessorIn(property: PropertySymbol, accessor: MethodSymbol, owner: NamedType): string {
  return `${displayTypeSymbol(owner.symbol, owner.args)}.${property.name}.${accessor === property.getter ? 'get' : 'set'}`;
}

/** The kind of declaration of a type, which its attributes' `[AttributeUsage]` must allow. */
function typeTarget(declaration: TypeDeclaration): AttributeTarget {
  return declaration.typeKind;
}

/** A type's static, abstract, sealed, readonly, and access, from the modifiers its declaration (all its parts) writes. */
function applyTypeModifiers(
  symbol: TypeSymbol,
  declaration: TypeDeclaration,
  containing: TypeSymbol | undefined
): void {
  const modifiers = declaration.modifiers.set;
  symbol.isStatic = modifiers.has('static');
  symbol.isAbstract = modifiers.has('abstract') || declaration.typeKind === 'interface';
  symbol.isSealed =
    modifiers.has('sealed') ||
    modifiers.has('static') ||
    declaration.typeKind === 'struct' ||
    declaration.typeKind === 'enum' ||
    declaration.typeKind === 'delegate';
  symbol.isReadonly = modifiers.has('readonly');
  symbol.access = accessibilityOf(declaration.modifiers, containing ? 'private' : 'internal');
}

/** Whether a type has a class among its bases, which the declarations know before the binders can tell. */
function derivesFromClass(type: TypeSymbol, base: TypeSymbol): boolean {
  for (let current = type.baseType; current; current = current.symbol.baseType)
    if (current.symbol === base) return true;
  return false;
}

/**
 * The kinds of declaration that may have each modifier that only some kinds may, apart from `file`, which a top-level
 * type alone may have and a nested one reports as CS9054.
 */
const MODIFIER_KINDS: ReadonlyMap<Modifier, ReadonlySet<string>> = new Map([
  ['async', new Set(['method'])],
  ['volatile', new Set(['field'])],
  ['required', new Set(['field', 'property'])],
  ['file', new Set(['type', 'struct', 'interface', 'enum', 'delegate'])],
  // An interface's static operators may be virtual or abstract (C# 11), so only their other uses are reported, later.
  ['virtual', new Set(['method', 'property', 'indexer', 'event', 'eventAccessors', 'operator'])],
  ['abstract', new Set(['method', 'property', 'indexer', 'event', 'eventAccessors', 'operator', 'type'])],
  ['override', new Set(['method', 'property', 'indexer', 'event', 'eventAccessors'])],
  ['sealed', new Set(['method', 'property', 'indexer', 'event', 'eventAccessors', 'type'])],
  // A const's and a static indexer's are reported apart (CS0504, CS0106).
  [
    'static',
    new Set([
      'method',
      'constructor',
      'field',
      'const',
      'property',
      'indexer',
      'event',
      'eventAccessors',
      'operator',
      'type',
    ]),
  ],
]);

/** The modifiers of a declaration that its kind may not have. */
function invalidModifiers(member: Exclude<MemberDeclaration, DestructorDeclaration>, kind: string): Set<Modifier> {
  // An extension property's accessors report `required` once for the property.
  const isExtensionAccessor = member.kind === 'method' && member.extension?.accessor !== undefined;
  const invalid = new Set<Modifier>();
  for (const [modifier, kinds] of MODIFIER_KINDS)
    if (member.modifiers.set.has(modifier) && !kinds.has(kind) && !(modifier === 'required' && isExtensionAccessor))
      invalid.add(modifier);
  return invalid;
}

/** The operator tokens C# overloads with one parameter only. */
const UNARY_ONLY_OPERATORS: ReadonlySet<string> = new Set(['~', '!', '++', '--', 'true', 'false']);

/** The operators C# requires to be declared together. */
const OPERATOR_PAIRS: Record<string, string> = {
  '==': '!=',
  '!=': '==',
  '<': '>',
  '>': '<',
  '<=': '>=',
  '>=': '<=',
  true: 'false',
  false: 'true',
};

const ACCESS_RANKS: Record<Accessibility, number> = {
  private: 0,
  'private protected': 1,
  protected: 2,
  internal: 2,
  'protected internal': 3,
  public: 4,
};

/** How widely code can reach a member of a type: no wider than the type and the types around it. */
function effectiveRank(access: Accessibility, owner: TypeSymbol | undefined): number {
  let rank = ACCESS_RANKS[access];
  for (let current = owner; current; current = current.containing) rank = Math.min(rank, ACCESS_RANKS[current.access]);
  return rank;
}

/** How widely code can reach a type, through its own accessibility and its type arguments' and elements'. */
function typeRank(type: Type): number {
  if (type.kind === 'array') return typeRank(type.element);
  if (type.kind !== 'named' || type.symbol.isLibrary)
    return type.kind === 'named' ? Math.min(4, ...type.args.map(typeRank)) : 4;
  return Math.min(effectiveRank(type.symbol.access, type.symbol.containing), ...type.args.map(typeRank));
}

/** Whether a class's chain of base classes from a type reaches a type. */
function reachesBase(start: TypeSymbol, target: TypeSymbol): boolean {
  const seen = new Set<TypeSymbol>();
  for (let current: TypeSymbol | undefined = start; current && !seen.has(current); current = current.baseType?.symbol) {
    if (current === target) return true;
    seen.add(current);
  }
  return false;
}

/** Whether an interface's base interfaces, directly or through others, reach an interface. */
function reachesInterface(start: TypeSymbol, target: TypeSymbol): boolean {
  const seen = new Set<TypeSymbol>();
  const pending = [start];
  while (pending.length > 0) {
    const current = pending.pop() as TypeSymbol;
    if (current === target) return true;
    if (seen.has(current)) continue;
    seen.add(current);
    pending.push(...current.interfaces.map((face) => face.symbol));
  }
  return false;
}

/** Whether a type parameter is, or is constrained through other type parameters to, the target. */
function constrainsBackTo(
  from: TypeParameterSymbol,
  target: TypeParameterSymbol,
  seen: Set<TypeParameterSymbol>
): boolean {
  if (from === target) return true;
  if (seen.has(from)) return false;
  seen.add(from);
  return from.constraintTypes.some(
    (constraint) => constraint.kind === 'typeParameter' && constrainsBackTo(constraint.symbol, target, seen)
  );
}

/** The type of a property's value, and how it returns by reference if its type is `ref T` or `ref readonly T`. */
function refTypeOf(type: TypeNode): { type: TypeNode; returnsByRef: 'ref' | 'readonly' | undefined } {
  if (type.kind !== 'refType') return { type, returnsByRef: undefined };
  return { type: type.type, returnsByRef: type.isReadonly ? 'readonly' : 'ref' };
}

/** How a declared parameter is passed by reference: by `ref`, `out`, or `in`, which `ref readonly` is written as. */
function refKindOf(parameter: Parameter): Pick<ParameterSymbol, 'refKind' | 'isRefReadonly'> {
  const { modifier } = parameter;
  const refKind = modifier === 'ref' || modifier === 'out' || modifier === 'in' ? modifier : undefined;
  return parameter.isRefReadonly ? { refKind, isRefReadonly: true } : { refKind };
}

/**
 * Whether an interface member with a body, its default implementation, is virtual: a static one only when declared so
 * (C# 11), which a type argument's own member may then replace, and an instance one unless private or sealed.
 */
function isDefaultVirtual(modifiers: ReadonlySet<string>, isStatic: boolean, access: Accessibility): boolean {
  return modifiers.has('virtual') || (!isStatic && access !== 'private' && !modifiers.has('sealed'));
}

function isConversionOperator(method: MethodSymbol): boolean {
  return method.name === 'op_Implicit' || method.name === 'op_Explicit' || method.name === 'op_CheckedExplicit';
}

/**
 * Whether two methods with the same parameters clash, which two conversion operators do not: they differ by the type
 * they convert to, and `checkConversionOperator` reports two that convert between the same types.
 */
function clashesByParametersAlone(a: MethodSymbol, b: MethodSymbol): boolean {
  return !isConversionOperator(a) || !isConversionOperator(b);
}

/** The base list of one part of a type as checked: whether it is a later part's, and what it named so far. */
interface BaseListPart {
  isLater: boolean;
  interfaces: Type[];
  hasClass: boolean;
}

/**
 * The error of a receiver passed in a way its type does not allow: an extension method's, with the method's name, or an
 * extension block's, with codes of its own.
 */
function receiverPassingError(
  modifier: Parameter['modifier'],
  type: Type,
  methodName: string | undefined
): [string, string] | undefined {
  if (modifier === 'out')
    return [
      'CS8328',
      ` パラメーター修飾子 'out' は '${methodName === undefined ? 'extension' : 'this'}' と一緒に使用することはできません`,
    ];
  // `in` and `ref readonly` receivers must be concrete value types, which a type parameter is not.
  if (modifier === 'in' && (type.kind === 'typeParameter' || !isValueType(type)))
    return methodName === undefined
      ? [
          'CS9301',
          "拡張の 'in' または 'ref readonly' レシーバー パラメーターは、具象 (非ジェネリック) 値型である必要があります。",
        ]
      : [
          'CS8338',
          `拡張メソッド '${methodName}' の最初の 'in' または 'ref readonly' パラメーターは、具象 (非ジェネリック) の値型である必要があります。`,
        ];
  if (modifier === 'ref' && !isValueType(type))
    return methodName === undefined
      ? [
          'CS9300',
          "拡張ブロックの 'ref' レシーバー パラメーターは、構造体に制約された値型またはジェネリック型である必要があります。",
        ]
      : [
          'CS8337',
          `ref' 拡張メソッド '${methodName}' の最初のパラメーターは、値型または構造体に制限されたジェネリック型でなければなりません。`,
        ];
  return undefined;
}

/** Whether a type is a ref struct or a type parameter that `allows ref struct` (C# 13), which only a ref struct holds. */
function mayBeRefLike(type: Type): boolean {
  return isRefLikeType(type) || (type.kind === 'typeParameter' && type.symbol.allowsRefStruct);
}

/**
 * Whether a library class keeps its state natively, as the I/O readers, writers, and streams do, whose members a
 * program's subclass would reach without that state; the I/O exceptions derive as other exceptions do.
 */
function isNativeStateClass(symbol: TypeSymbol): boolean {
  if (!symbol.isLibrary || !symbol.fullName.startsWith('System.IO.')) return false;
  for (let current: TypeSymbol | undefined = symbol; current; current = current.baseType?.symbol)
    if (current.fullName === 'System.Exception') return false;
  return true;
}

/**
 * Whether an operator's operand is the type declaring it, or, for an interface's static abstract operator, a type
 * parameter that the interface constrains to itself.
 */
function isOwnOperand(symbol: TypeSymbol, ownType: Type, candidate: Type): boolean {
  return (
    sameType(candidate, ownType) ||
    (symbol.kind === 'interface' &&
      candidate.kind === 'typeParameter' &&
      candidate.symbol.owner === symbol &&
      candidate.symbol.constraintTypes.some(
        (constraint) => constraint.kind === 'named' && constraint.symbol === symbol
      ))
  );
}
