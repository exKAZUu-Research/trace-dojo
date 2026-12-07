import type {
  Accessor,
  ConstraintClause,
  ConstructorDeclaration,
  EventAccessorDeclaration,
  EventFieldDeclaration,
  IndexerDeclaration,
  MemberDeclaration,
  MethodDeclaration,
  Modifier,
  Parameter,
  Position,
  PropertyDeclaration,
  TypeDeclaration,
  TypeNode,
} from './ast';

type Report = (position: Position | number, code: string, message: string) => void;

const ACCESS_MODIFIERS: readonly Modifier[] = ['public', 'private', 'protected', 'internal'];

/**
 * Adds a later part of a partial type to the first part, as C# spec §15.2.7 joins them: the members and the base types
 * of every part, and the modifiers and constraints that any part writes. Each part's members and bases keep the usings
 * of the namespace block it sits in, which the declarations record per part.
 */
export function joinPartialType(first: TypeDeclaration, part: TypeDeclaration, report: Report): void {
  const display = first.name;
  if (first.typeKind !== part.typeKind || first.isRecord !== part.isRecord) {
    report(
      part,
      'CS0261',
      `'${display}' の部分宣言は、すべてのクラス、すべてのレコード クラス、すべての構造体、すべての共用体、すべてのレコード構造体、またはすべてのインターフェイスである必要があります`
    );
    return;
  }
  const firstAccess = ACCESS_MODIFIERS.filter((modifier) => first.modifiers.set.has(modifier)).join(' ');
  const partAccess = ACCESS_MODIFIERS.filter((modifier) => part.modifiers.set.has(modifier)).join(' ');
  if (firstAccess && partAccess && firstAccess !== partAccess)
    report(first, 'CS0262', `'${display}' の partial 宣言には競合するアクセシビリティ修飾子が含まれています`);
  const generic = `${display}${first.typeParameters.length > 0 ? `<${first.typeParameters.map((parameter) => parameter.name).join(', ')}>` : ''}`;
  if (
    first.typeParameters.length !== part.typeParameters.length ||
    first.typeParameters.some((parameter, index) => parameter.name !== part.typeParameters[index].name)
  )
    report(
      first,
      'CS0264',
      `'${generic}' の partial 宣言では、同じ型パラメーター名を同じ順序で指定しなければなりません`
    );
  // Parts that both constrain their type parameters must constrain each the same (C# spec §15.2.5); the types they
  // name, which each part's usings resolve, the declarations compare.
  else if (first.constraints.length > 0 && part.constraints.length > 0) {
    const conflicting = first.typeParameters.filter(
      ({ name }) => constraintsKey(first.constraints, name, false) !== constraintsKey(part.constraints, name, false)
    );
    for (const { name } of conflicting) report(first, 'CS0265', conflictingConstraints(generic, name));
    if (conflicting.length === 0) (first.laterPartConstraints ??= []).push(part.constraints);
  }
  addPart(first, part, report);
}

/** Adds what a later part declares to the first: its modifiers, bases, constraints, parameter list, and members. */
function addPart(first: TypeDeclaration, part: TypeDeclaration, report: Report): void {
  const set = new Set(first.modifiers.set);
  const positions = new Map(first.modifiers.positions);
  for (const modifier of part.modifiers.set) {
    set.add(modifier);
    if (!positions.has(modifier)) positions.set(modifier, part.modifiers.positions.get(modifier) as Position);
  }
  first.modifiers = { set, positions };
  (first.laterPartBases ??= []).push(part.bases);
  if (first.constraints.length === 0) first.constraints = part.constraints;
  if (first.primaryParameters && part.primaryParameters)
    report(part, 'CS8863', '単一の部分型宣言のみがパラメーター リストを持つことができます');
  first.primaryParameters ??= part.primaryParameters;
  first.baseArguments ??= part.baseArguments;
  first.members.push(...part.members);
}

/**
 * Joins the defining and the implementing declarations of a type's partial methods, properties, indexers, events, and
 * constructors into the implementing one (C# spec §15.6.9, C# 14). A partial method that only has its definition and
 * returns void without an access modifier stays, without a body, as one whose calls are removed.
 */
export function joinPartialMembers(
  owner: TypeDeclaration,
  report: Report,
  parameterKey: ParameterKey = (_member, type) => typeNodeKey(type)
): void {
  const isPartialType = owner.modifiers.set.has('partial');
  const groups = new Map<string, PartialMember[]>();
  const laterGroups = new Map<string, LaterPartialMember[]>();
  const joined: MemberDeclaration[] = [];
  for (const member of owner.members) {
    if (isLaterPartialMember(member)) {
      for (const part of splitEvents(member))
        addLaterPartial(owner, part, isPartialType, laterGroups, joined, report, parameterKey);
      continue;
    }
    if (
      (member.kind !== 'method' && member.kind !== 'property' && member.kind !== 'indexer') ||
      !member.modifiers.set.has('partial')
    ) {
      joined.push(member);
      continue;
    }
    if (isPartialType) addToGroup(groups, memberKey(member, parameterKey), member, joined);
    else {
      reportOutsidePartialType(owner, member, report);
      joined.push(member);
    }
  }
  for (const group of groups.values()) joined[joined.indexOf(group[0])] = joinGroup(owner, group, report, parameterKey);
  const duplicates: LaterPartialMember[] = [];
  for (const group of laterGroups.values())
    joined[joined.indexOf(group[0])] = joinLaterGroup(owner, group, duplicates, report);
  reportRepeatedParts(owner, duplicates, report);
  owner.members = joined;
}

/** Adds a member to the group of its key, keeping the first one of each group in the type's members. */
function addToGroup<T extends MemberDeclaration>(
  groups: Map<string, T[]>,
  key: string,
  member: T,
  joined: MemberDeclaration[]
): void {
  const group = groups.get(key);
  if (group) group.push(member);
  else {
    groups.set(key, [member]);
    joined.push(member);
  }
}

/** Roslyn reports a repeated part as a repeated member once it has checked every partial member's parts. */
function reportRepeatedParts(owner: TypeDeclaration, duplicates: LaterPartialMember[], report: Report): void {
  for (const duplicate of duplicates) {
    if (duplicate.kind === 'constructor')
      report(
        duplicate,
        'CS0111',
        `型 '${owner.name}' は、'${owner.name}' と呼ばれるメンバーを同じパラメーターの型で既に定義しています`
      );
    else report(duplicate, 'CS0102', `型 '${owner.name}' は既に '${laterName(duplicate)}' の定義を含んでいます`);
  }
}

/** A partial event (a field-like definition and an implementation with accessors) or constructor, which C# 14 adds. */
type LaterPartialMember = ConstructorDeclaration | EventFieldDeclaration | EventAccessorDeclaration;

function isLaterPartialMember(member: MemberDeclaration): member is LaterPartialMember {
  return (
    (member.kind === 'constructor' || member.kind === 'event' || member.kind === 'eventAccessors') &&
    member.modifiers.set.has('partial')
  );
}

/** The declaration that the join copied a member from, which the part that wrote it knows by. */
const writtenAs = new WeakMap<MemberDeclaration, MemberDeclaration>();

/** The declaration as its part wrote it, for a member the join made a copy of. */
export function writtenDeclarationOf(member: MemberDeclaration): MemberDeclaration {
  return writtenAs.get(member) ?? member;
}

function copyOf<T extends MemberDeclaration>(member: MemberDeclaration, copy: T): T {
  writtenAs.set(copy, writtenDeclarationOf(member));
  return copy;
}

/** A partial field-like event declares one partial event per name, `partial event Action A, B;` two. */
function splitEvents(member: LaterPartialMember): LaterPartialMember[] {
  if (member.kind !== 'event' || member.declarators.length === 1) return [member];
  return member.declarators.map((declarator) => copyOf(member, { ...member, declarators: [declarator] }));
}

function addLaterPartial(
  owner: TypeDeclaration,
  member: LaterPartialMember,
  isPartialType: boolean,
  groups: Map<string, LaterPartialMember[]>,
  joined: MemberDeclaration[],
  report: Report,
  parameterKey: ParameterKey
): void {
  const display = laterDisplay(owner, member);
  if (member.kind === 'event' && member.declarators[0].initializer)
    report(member, 'CS9279', `'${display}': 部分的イベントには初期化子を持たせることができません`);
  if (!isPartialType) {
    // Roslyn reports a constructor's missing part before, and an event's after, its partial type's absence.
    const isDefinition = !hasLaterBody(member);
    if (member.kind === 'constructor' && isDefinition) reportMissingImplementation(member, display, report);
    report(member, 'CS0751', '部分メンバーは、部分型内で宣言される必要があります');
    if (member.kind !== 'constructor' && isDefinition) reportMissingImplementation(member, display, report);
    joined.push(member);
    return;
  }
  // Constructors join by their parameters' types as each part's usings resolve them, as methods do.
  const key =
    member.kind === 'constructor'
      ? `constructor(${parametersKey(member, parameterKey)})`
      : `event ${laterName(member)}`;
  addToGroup(groups, key, member, joined);
}

/** The one member that a partial event's or constructor's declarations join into, reporting what is missing or repeated. */
function joinLaterGroup(
  owner: TypeDeclaration,
  group: LaterPartialMember[],
  duplicates: LaterPartialMember[],
  report: Report
): MemberDeclaration {
  const display = laterDisplay(owner, group[0]);
  const definitions = group.filter((member) => !hasLaterBody(member));
  const implementations = group.filter((member) => hasLaterBody(member));
  for (const duplicate of definitions.slice(1))
    report(duplicate, 'CS9277', `部分的メンバー '${display}' には、複数の定義宣言を指定することはできません。`);
  for (const duplicate of implementations.slice(1))
    report(duplicate, 'CS9278', `部分的メンバー '${display}' には、複数の実装宣言を含めないでください。`);
  duplicates.push(...definitions.slice(1), ...implementations.slice(1));
  const [definition] = definitions;
  const [implementation] = implementations;
  if (definition?.kind === 'constructor' && definition.initializer)
    report(definition, 'CS9280', `'${display}': 部分コンストラクターの実装宣言のみが初期化子を持つことができます`);
  if (!implementation) {
    reportMissingImplementation(definition as LaterPartialMember, display, report);
    return definition as LaterPartialMember;
  }
  if (!definition) {
    report(implementation, 'CS9276', `部分的メンバー '${display}' には定義パーツが必要です。`);
    return implementation;
  }
  return withCallerDefaults(definition, implementation);
}

function reportMissingImplementation(member: LaterPartialMember, display: string, report: Report): void {
  report(member, 'CS9275', `部分的メンバー '${display}' には実装部分が必要です。`);
}

function hasLaterBody(member: LaterPartialMember): boolean {
  if (member.kind === 'constructor') return member.body !== undefined;
  return member.kind === 'eventAccessors';
}

function laterName(member: LaterPartialMember): string {
  return member.kind === 'event' ? member.declarators[0].name : member.name;
}

function laterDisplay(owner: TypeDeclaration, member: LaterPartialMember): string {
  if (member.kind === 'constructor') return `${owner.name}.${owner.name}(${parameterText(member.parameters)})`;
  return `${owner.name}.${laterName(member)}`;
}

type PartialMember = MethodDeclaration | PropertyDeclaration | IndexerDeclaration;

/** A partial member of a type that is not partial (CS0751), which stays as it is written. */
function reportOutsidePartialType(owner: TypeDeclaration, member: PartialMember, report: Report): void {
  if (member.kind === 'property' && !hasBody(member))
    report(member, 'CS9248', `部分プロパティ '${owner.name}.${member.name}' には実装パーツが必要です。`);
  report(member, 'CS0751', '部分メンバーは、部分型内で宣言される必要があります');
  if (member.kind === 'method' && !member.body) member.isRemovedPartial = true;
}

/** The one member that the declarations of a partial member join into, reporting what is missing or repeated. */
// code-gauge-allow functionCognitiveComplexity -- Each branch handles one case of the C# rule that the function applies.
function joinGroup(
  owner: TypeDeclaration,
  group: PartialMember[],
  report: Report,
  typeKeyOf: ParameterKey
): MemberDeclaration {
  const [first] = group;
  const display = displayMember(owner, first);
  const definitions = group.filter((member) => !hasBody(member));
  const implementations = group.filter((member) => hasBody(member));
  if (definitions.length > 1 || implementations.length > 1)
    reportDuplicate(
      owner,
      first,
      (definitions.length > 1 ? definitions[1] : implementations[1]) as PartialMember,
      report
    );
  const [definition] = definitions;
  const [implementation] = implementations;
  if (!definition) {
    report(
      implementation as MemberDeclaration,
      'CS0759',
      `部分メソッド '${display}' の実装宣言に対する定義宣言が見つかりませんでした`
    );
    return implementation as MemberDeclaration;
  }
  const hasAccess = ACCESS_MODIFIERS.some((modifier) => definition.modifiers.set.has(modifier));
  if (!implementation) {
    if (definition.kind !== 'method' || hasAccess)
      report(
        definition,
        definition.kind !== 'method' ? 'CS9248' : 'CS8795',
        definition.kind !== 'method'
          ? `部分プロパティ '${display}' には実装パーツが必要です。`
          : `部分メソッド '${display}' にはアクセシビリティ修飾子が指定されているため、実装部分が必要です。`
      );
    else reportNonVoidWithoutAccess(definition, display, report);
    if (definition.kind === 'method') definition.isRemovedPartial = true;
    return definition;
  }
  if (!hasAccess) reportNonVoidWithoutAccess(definition, display, report);
  reportDisagreement(owner, definition, implementation, report, typeKeyOf);
  if (definition.kind !== 'method' && implementation.kind !== 'method')
    reportAccessorDisagreement(owner, definition, implementation, report);
  return withCallerDefaults(definition, implementation);
}

/**
 * The implementation as callers see it: calls bind to the defining declaration, whose optional parameters' values
 * the implementation's parameters take, and whose parameters without one stay required whatever the implementation
 * writes.
 */
function withCallerDefaults(
  definition: PartialMember | LaterPartialMember,
  implementation: PartialMember | LaterPartialMember
): MemberDeclaration {
  if (!('parameters' in definition) || !('parameters' in implementation)) return implementation;
  const parameters = implementation.parameters.map((parameter, index) => ({
    ...parameter,
    defaultValue: definition.parameters[index]?.defaultValue,
  }));
  return copyOf(implementation, { ...implementation, parameters } as MemberDeclaration);
}

/** The modifiers whose combination a partial member's two declarations must share (C# spec §15.6.9). */
const VIRTUALITY_MODIFIERS: readonly Modifier[] = ['virtual', 'override', 'sealed', 'new'];

/** Reports where a partial member's implementation does not agree with its definition, as Roslyn does. */
function reportDisagreement(
  owner: TypeDeclaration,
  definition: PartialMember,
  implementation: PartialMember,
  report: Report,
  typeKeyOf: ParameterKey
): void {
  const modifiersOf = (member: PartialMember, among: readonly Modifier[]): string =>
    among.filter((modifier) => member.modifiers.set.has(modifier)).join(' ');
  if (accessOf(definition) !== accessOf(implementation))
    report(
      implementation,
      'CS8799',
      '両方の部分メンバー宣言には、同じアクセシビリティ修飾子を指定する必要があります。'
    );
  if (definition.modifiers.set.has('static') !== implementation.modifiers.set.has('static'))
    report(
      implementation,
      'CS0763',
      '部分メンバー宣言は、両方とも static であるか、両方とも static でないかのいずれかである必要があります'
    );
  if (modifiersOf(definition, VIRTUALITY_MODIFIERS) !== modifiersOf(implementation, VIRTUALITY_MODIFIERS))
    report(
      implementation,
      'CS8800',
      "両方の部分メンバー宣言には、'virtual'、'override'、'sealed'、'new' 修飾子の同じ組み合わせを指定する必要があります。"
    );
  const definedType = definition.kind === 'method' ? definition.returnType : definition.type;
  const implementedType = implementation.kind === 'method' ? implementation.returnType : implementation.type;
  if (
    definition.kind !== 'property' &&
    implementation.kind !== 'property' &&
    paramsKey(definition) !== paramsKey(implementation)
  )
    report(
      implementation,
      'CS0758',
      '部分メンバー宣言は、両方とも params パラメーターを使用するか、両方とも params パラメーターを使用しないかのいずれかである必要があります'
    );
  if (definition.kind === 'method' && implementation.kind === 'method')
    reportConstraintDisagreement(owner, definition, implementation, report);
  // The types compare as resolved in each part, so `List<int>` and `System.Collections.Generic.List<int>` agree.
  if ((definedType.kind === 'refType') !== (implementedType.kind === 'refType'))
    report(implementation, 'CS8818', '部分メンバーの宣言には、一致する ref 戻り値が必要です。');
  else if (typeKeyOf(definition, valueType(definedType)) !== typeKeyOf(implementation, valueType(implementedType)))
    report(
      implementation,
      definition.kind === 'method' ? 'CS8817' : 'CS9255',
      definition.kind === 'method'
        ? '部分メソッドの両方の宣言には、同じ戻り値の型を指定しなければなりません。'
        : '部分的メンバー宣言はどちらも同じ型である必要があります。'
    );
}

/** The type a member returns or holds, without the `ref` of a ref return. */
function valueType(node: TypeNode): TypeNode {
  return node.kind === 'refType' ? node.type : node;
}

/** The access modifiers a declaration writes, which two parts of a partial member must write alike. */
function accessOf(declaration: { modifiers: { set: ReadonlySet<Modifier> } }): string {
  return ACCESS_MODIFIERS.filter((modifier) => declaration.modifiers.set.has(modifier)).join(' ');
}

function isSetter(kind: Accessor['kind']): boolean {
  return kind !== 'get';
}

/** Which parameters of a method or indexer are `params` ones. */
function paramsKey(member: MethodDeclaration | IndexerDeclaration): string {
  return member.parameters.map((parameter) => parameter.modifier === 'params').join(',');
}

/** Reports a type parameter that a partial method's two declarations constrain differently (CS0761). */
function reportConstraintDisagreement(
  owner: TypeDeclaration,
  definition: MethodDeclaration,
  implementation: MethodDeclaration,
  report: Report
): void {
  const conflicting = definition.typeParameters.find(
    (parameter, index) =>
      constraintsKey(definition.constraints, parameter.name) !==
      constraintsKey(implementation.constraints, implementation.typeParameters[index]?.name ?? parameter.name)
  );
  if (!conflicting) return;
  const generic = `${definition.name}<${definition.typeParameters.map((parameter) => parameter.name).join(', ')}>`;
  report(
    implementation,
    'CS0761',
    `'${owner.name}.${generic}(${parameterText(definition.parameters)})' の部分メソッド宣言には、型パラメーター '${conflicting.name}' に対して矛盾する制約が含まれています`
  );
}

/** Reports an accessor that a partial property's implementation adds, lacks, or writes as the other setter kind. */
function reportAccessorDisagreement(
  owner: TypeDeclaration,
  definition: PropertyDeclaration | IndexerDeclaration,
  implementation: PropertyDeclaration | IndexerDeclaration,
  report: Report
): void {
  const display = displayMember(owner, implementation);
  const definedOf = (accessor: Accessor): Accessor | undefined =>
    definition.accessors.find((defined) => isSetter(defined.kind) === isSetter(accessor.kind));
  for (const accessor of implementation.accessors) {
    const defined = definedOf(accessor);
    const name = `'${display}.${accessor.kind}'`;
    if (!defined)
      report(accessor, 'CS9253', `プロパティ アクセサー ${name} は、定義パーツで宣言されたアクセサーを実装しません`);
    else if (defined.kind !== accessor.kind)
      report(
        accessor,
        'CS9254',
        `プロパティ アクセサー ${name} は、定義パーツと一致するように '${defined.kind}' である必要があります`
      );
    else if (accessOf(defined) !== accessOf(accessor))
      report(accessor, 'CS8799', '両方の部分メンバー宣言には、同じアクセシビリティ修飾子を指定する必要があります。');
  }
  for (const defined of definition.accessors)
    if (!implementation.accessors.some((accessor) => isSetter(accessor.kind) === isSetter(defined.kind)))
      report(
        implementation,
        'CS9252',
        `プロパティ アクセサー '${display}.${defined.kind}' は定義パーツで宣言されているため、実装する必要があります`
      );
}

function reportDuplicate(owner: TypeDeclaration, first: PartialMember, duplicate: PartialMember, report: Report): void {
  if (first.kind !== 'method') {
    report(duplicate, 'CS0102', `型 '${owner.name}' は既に '${nameOf(first)}' の定義を含んでいます`);
    return;
  }
  if (hasBody(duplicate)) {
    report(duplicate, 'CS0757', '部分メソッドでは、複数の実装宣言を含むことができない場合があります');
    return;
  }
  report(duplicate, 'CS0756', '部分メソッドには、複数の定義宣言を指定することはできません');
  report(
    duplicate,
    'CS0111',
    `型 '${owner.name}' は、'${nameOf(first)}' と呼ばれるメンバーを同じパラメーターの型で既に定義しています`
  );
}

/** A partial method without an access modifier must return void (CS8796). */
function reportNonVoidWithoutAccess(definition: PartialMember, display: string, report: Report): void {
  if (definition.kind === 'method' && !isVoid(definition.returnType))
    report(
      definition,
      'CS8796',
      `部分メソッド '${display}' には、void 以外の戻り値の型が指定されているため、アクセシビリティ修飾子が必要です。`
    );
}

function hasBody(member: PartialMember): boolean {
  if (member.kind === 'method') return member.body !== undefined;
  return member.accessors.some((accessor) => accessor.body !== undefined);
}

function isVoid(type: TypeNode): boolean {
  return type.kind === 'predefinedType' && type.name === 'void';
}

/**
 * How a partial method's parameter type tells parts apart: by default as written; the declaration binder passes its
 * resolved type, so that parts spelling one type differently join and different types of one name do not.
 */
export type ParameterKey = (member: PartialMember | ConstructorDeclaration, type: TypeNode | undefined) => string;

/** What tells partial members apart: a property's name, or a method's or indexer's parameters, `params` aside. */
function memberKey(member: PartialMember, parameterKey: ParameterKey): string {
  if (member.kind === 'property') return `property ${member.name}`;
  const parameters = parametersKey(member, parameterKey);
  return member.kind === 'indexer'
    ? `indexer(${parameters})`
    : `method ${member.name}\`${member.typeParameters.length}(${parameters})`;
}

/** The parameters' types, resolved, and their ref kinds, which tell overloads apart. */
function parametersKey(
  member: MethodDeclaration | IndexerDeclaration | ConstructorDeclaration,
  parameterKey: ParameterKey
): string {
  return member.parameters
    .map(
      (parameter) =>
        `${parameter.modifier === 'params' ? '' : (parameter.modifier ?? '')} ${parameterKey(member, parameter.type)}`
    )
    .join(',');
}

/** A partial member's name as Roslyn shows it, `this` for an indexer. */
function nameOf(member: PartialMember): string {
  return member.kind === 'indexer' ? 'this' : member.name;
}

/** A partial member as Roslyn's diagnostics show it: `C.M(int)`, `C.this[int]`, or `C.P`. */
function displayMember(owner: TypeDeclaration, member: PartialMember): string {
  if (member.kind === 'method') return `${owner.name}.${member.name}(${parameterText(member.parameters)})`;
  if (member.kind === 'indexer') return `${owner.name}.this[${parameterText(member.parameters)}]`;
  return `${owner.name}.${member.name}`;
}

function parameterText(parameters: Parameter[]): string {
  return parameters.map((parameter) => typeNodeKey(parameter.type)).join(', ');
}

/**
 * A type parameter's constraints in one part, in an order of their own, which parts agree on when they are the same;
 * without `withTypes`, only the constraints other than types.
 */
function constraintsKey(clauses: readonly ConstraintClause[], name: string, withTypes = true): string {
  const constraints = clauses.find((clause) => clause.name === name)?.constraints ?? [];
  return constraints
    .filter((constraint) => withTypes || constraint.kind !== 'type')
    .map((constraint) => (constraint.kind === 'type' ? `type ${typeNodeKey(constraint.type)}` : constraint.kind))
    .toSorted()
    .join(', ');
}

/**
 * A type as written, without positions, which tells two declarations' types apart where they cannot be resolved: a
 * keyword and its System type's name are one, as `int` and `System.Int32`.
 */
export function typeNodeKey(node: TypeNode | undefined): string {
  if (!node) return '';
  switch (node.kind) {
    case 'predefinedType': {
      return node.name;
    }
    case 'refType': {
      return `ref ${node.isReadonly ? 'readonly ' : ''}${typeNodeKey(node.type)}`;
    }
    case 'pointerType': {
      return `${typeNodeKey(node.element)}*`;
    }
    case 'functionPointerType': {
      const parameters = node.parameters.map((part, index) => `${node.refKinds[index] ?? ''} ${typeNodeKey(part)}`);
      return `delegate*<${[...parameters, typeNodeKey(node.returnType)].join(',')}>`;
    }
    case 'namedType': {
      return (!node.typeArgs && SYSTEM_KEYWORDS[node.name]) || nameKey(node);
    }
    case 'qualifiedType': {
      const left = typeNodeKey(node.left);
      const isSystem = left === 'System' || left === 'global::System';
      return (isSystem && !node.typeArgs && SYSTEM_KEYWORDS[node.name]) || `${left}.${nameKey(node)}`;
    }
    case 'aliasQualifiedType': {
      return `${node.alias}::${nameKey(node)}`;
    }
    case 'arrayType': {
      return `${typeNodeKey(node.element)}[${','.repeat(node.rank - 1)}]`;
    }
    case 'nullableType': {
      return `${typeNodeKey(node.inner)}?`;
    }
    case 'tupleType': {
      return `(${node.elements.map((element) => typeNodeKey(element.type)).join(', ')})`;
    }
    case 'varType': {
      return 'var';
    }
  }
}

function nameKey(node: { name: string; typeArgs: TypeNode[] | undefined }): string {
  return node.typeArgs ? `${node.name}<${node.typeArgs.map(typeNodeKey).join(', ')}>` : node.name;
}

/** The keywords of the System types that have one. */
const SYSTEM_KEYWORDS: Record<string, string> = {
  Boolean: 'bool',
  Byte: 'byte',
  SByte: 'sbyte',
  Char: 'char',
  Decimal: 'decimal',
  Double: 'double',
  Single: 'float',
  Int16: 'short',
  UInt16: 'ushort',
  Int32: 'int',
  UInt32: 'uint',
  Int64: 'long',
  UInt64: 'ulong',
  Object: 'object',
  String: 'string',
};

/** Roslyn's CS0265 message for a type parameter that two parts of a partial type constrain differently. */
export function conflictingConstraints(generic: string, name: string): string {
  return `'${generic}' の partial 宣言には、型パラメーター '${name}' に対して矛盾する制約が含まれています`;
}
