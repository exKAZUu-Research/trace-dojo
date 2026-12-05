import { annotationDeclarationIssue } from './annotationSites';
import type {
  ClassDecl,
  ClassParameterDecl,
  Declaration,
  FunctionDecl,
  MemberDecl,
  Modifiers,
  ParameterDecl,
  PropertyDecl,
  TypeParameterDecl,
  TypeRef,
} from './ast';
import { memberOwnerModifierError, visibilityOfKeywords, writtenVisibility } from './ast';
import { compileError, type PackageScope, Scope } from './compilerBase';
import type { MemberRef } from './compilerCore';
import { unavailableMessage } from './convertSupport';
import type {
  ClassSymbol,
  FunctionSymbol,
  PropertySymbol,
  TypeAliasSymbol,
  TypeParameterSymbol,
  Visibility,
} from './symbols';
import { asSuper, isSameType, substitutionOf } from './typeRelations';
import { type ClassType, type KType, physicalType, resolved, substitute, type Substitution } from './types';

export type ActualDeclaration = ClassSymbol | FunctionSymbol | PropertySymbol | TypeAliasSymbol;

export interface ExpectedDeclarationBindings {
  classifier: (declaration: ClassDecl, symbol: ClassSymbol | TypeAliasSymbol, type: ClassType, scope: Scope) => void;
  supertype: (type: ClassType, scope: Scope) => void;
  function: (declaration: FunctionDecl, symbol: FunctionSymbol, scope: Scope) => void;
  property: (
    declaration: PropertyDecl,
    symbol: PropertySymbol,
    scope: Scope,
    expectedType?: KType,
    primaryParameter?: ClassParameterDecl
  ) => void;
  constructor: (
    declaration: { params: ParameterDecl[]; modifiers: Modifiers },
    symbol: FunctionSymbol,
    scope: Scope
  ) => void;
}

interface ContractResolver {
  isActual: (declaration: ActualDeclaration) => boolean;
  commonClassType: (type: ClassType, classifier: ClassSymbol | TypeAliasSymbol) => ClassType;
  resolveType: (scope: Scope, type: TypeRef) => KType;
  varargType: (element: KType) => KType;
  expandAlias: (alias: TypeAliasSymbol, row: number) => KType;
  unit: KType;
  defaultBound: KType;
  beforeLinking: boolean;
  members: (type: ClassType, name: string, kind: 'function' | 'property') => MemberRef[];
  bind?: ExpectedDeclarationBindings;
}

export function matchExpectedDeclarations(
  expected: Declaration[],
  declarations: PackageScope,
  matched: Set<ActualDeclaration>,
  resolver: ContractResolver
): void {
  const scope = new Scope(undefined, undefined);
  for (const declaration of expected) {
    validateExpectedModifiers(declaration);
    switch (declaration.kind) {
      case 'function': {
        const functions = declarations.functions.get(declaration.name) ?? [];
        matchFunction(declaration, functions, scope, new Map(), matched, resolver);
        break;
      }
      case 'property': {
        const properties = declarations.properties.get(declaration.name) ?? [];
        matchProperty(declaration, properties, scope, new Map(), matched, resolver);
        break;
      }
      case 'class': {
        matchClass(
          declaration,
          declarations.classes.get(declaration.name),
          declarations.typeAliases.get(declaration.name),
          scope,
          matched,
          resolver
        );
        break;
      }
      default: {
        throw compileError(declaration.row, 'この宣言には expect を付けられません。');
      }
    }
  }
}

function validateExpectedModifiers(declaration: Declaration | MemberDecl, owner?: ClassDecl): void {
  if (!('modifiers' in declaration)) return;
  const { keywords } = declaration.modifiers;
  if (declaration.kind === 'function' || declaration.kind === 'property') {
    const error = memberOwnerModifierError(keywords, owner && owner.classKind === 'interface');
    if (error) throw compileError(declaration.row, error);
  }
  if (declaration.kind !== 'constructor' && keywords.has('private'))
    throw compileError(declaration.row, 'expect 宣言には private を付けられません。');
  if (declaration.kind === 'property') {
    for (const modifier of ['lateinit', 'const'])
      if (keywords.has(modifier))
        throw compileError(declaration.row, `expect プロパティには ${modifier} を付けられません。`);
  }
  if (declaration.kind === 'class' && keywords.has('annotation')) {
    const issue = annotationDeclarationIssue(declaration);
    if (issue) throw compileError(issue.row, issue.message);
  }
  if (declaration.kind === 'class' && keywords.has('expect') && keywords.has('data'))
    throw compileError(declaration.row, 'expect と data は一緒に使えません。');
}

// code-gauge-allow functionParameterCount -- Matching needs the expected syntax, actual classifier, and the two scopes and their binding state.
function matchClass(
  declaration: ClassDecl,
  cls: ClassSymbol | undefined,
  alias: TypeAliasSymbol | undefined,
  parent: Scope,
  matched: Set<ActualDeclaration>,
  resolver: ContractResolver,
  implicitlyActual = false
): void {
  const expansion =
    alias && resolver.isActual(alias) ? resolved(resolver.expandAlias(alias, declaration.row)) : undefined;
  const type = expansion?.kind === 'class' ? expansion : cls?.selfType;
  const actual = expansion ? alias : cls;
  const scope = new Scope(parent, undefined);
  scope.hidesOuterTypeParameters = parent.staticClass !== undefined && !declaration.modifiers.keywords.has('inner');
  const parameters = expansion ? alias?.typeParameters : cls?.typeParameters;
  if (
    !type ||
    !actual ||
    (!implicitlyActual && !resolver.isActual(actual)) ||
    !matchesClassKind(declaration, type.cls) ||
    !matchesVisibility(visibilityOfKeywords(declaration.modifiers.keywords), actual.visibility) ||
    !matchesModality(declaration.modifiers, type.cls, declaration.classKind === 'interface') ||
    (declaration.isFunInterface && !type.cls.isFunInterface) ||
    !parameters ||
    (expansion && !forwardsAliasParameters(type, parameters)) ||
    !matchTypeParameters(
      declaration.typeParameters,
      type.cls.typeParameters,
      scope,
      resolver,
      substitutionOf(type),
      parameters
    ) ||
    ((declaration.primaryConstructor || declaration.members.some((member) => member.kind === 'constructor')) &&
      declaration.typeParameters.some((parameter, index) => parameter.name !== type.cls.typeParameters[index]?.name))
  )
    noActual(declaration);
  scope.staticClass = type.cls;
  if (!implicitlyActual) markMatched(declaration, actual, matched);
  resolver.bind?.classifier(declaration, actual, type, scope);
  matchClassContract(declaration, type, scope, matched, resolver, !expansion && !implicitlyActual);
  if (!resolver.beforeLinking && type.cls.isInterface)
    checkInterfaceMemberModalities(resolver.commonClassType(type, actual), resolver, declaration.row);
}

function checkInterfaceMemberModalities(type: ClassType, resolver: ContractResolver, row: number): void {
  for (const implementation of new Set(type.cls.vtable.values())) {
    const contracts = resolver.members(type, implementation.name, implementation.kind);
    for (const { symbol } of contracts) {
      if (type.cls.dispatch(symbol) === implementation && symbol.isAbstract !== implementation.isAbstract)
        noActual({ row, name: symbol.name });
    }
  }
}

function forwardsAliasParameters(type: ClassType, parameters: TypeParameterSymbol[]): boolean {
  return (
    !type.nullable &&
    type.args.length === parameters.length &&
    type.args.every(
      (argument, index) =>
        argument.variance === 'inv' &&
        argument.type.kind === 'param' &&
        !argument.type.nullable &&
        argument.type.param === parameters[index]
    )
  );
}

function matchesClassKind(declaration: ClassDecl, symbol: ClassSymbol): boolean {
  const { keywords } = declaration.modifiers;
  return (
    symbol.kind === declaration.classKind &&
    symbol.isAnnotation === keywords.has('annotation') &&
    symbol.isInner === keywords.has('inner') &&
    symbol.isValue === keywords.has('value')
  );
}

// code-gauge-allow functionCognitiveComplexity -- Methods, nested members, and supertypes share the matched classifier and alias substitution.
// code-gauge-allow functionNcss -- Methods, nested members, and supertypes share the matched classifier and alias substitution.
function matchClassContract(
  declaration: ClassDecl,
  type: ClassType,
  scope: Scope,
  matched: Set<ActualDeclaration>,
  resolver: ContractResolver,
  markerRequired: boolean
): void {
  const substitution = substitutionOf(type);
  for (const spec of declaration.supers) {
    if (spec.kind === 'delegated' || spec.kind === 'constructorCall')
      throw compileError(spec.row, 'expect 宣言の継承先には、型だけを書いてください。');
    const expectedSupertype = resolver.resolveType(scope, spec.type);
    if (expectedSupertype.kind !== 'class')
      throw compileError(spec.row, unavailableMessage('expect クラスでの関数型の継承'));
    const inherited = asSuper(type, expectedSupertype.cls);
    if (!inherited || type.cls === expectedSupertype.cls || !samePhysicalType(inherited, expectedSupertype))
      noActual(declaration);
    resolver.bind?.supertype(expectedSupertype, scope);
  }
  if (declaration.primaryConstructor) {
    if (type.cls.isAnnotation || type.cls.isValue) {
      for (const parameter of declaration.primaryConstructor.params) {
        if (parameter.binding !== 'val')
          throw compileError(parameter.row, 'アノテーションクラスの引数には val を書いてください。');
        const properties = (type.cls.members.get(parameter.name) ?? []).filter(
          (member): member is PropertySymbol => member.kind === 'property'
        );
        matchProperty(
          {
            kind: 'property',
            name: parameter.name,
            row: parameter.row,
            modifiers: {
              ...parameter.modifiers,
              keywords: new Set([...parameter.modifiers.keywords].filter((keyword) => keyword !== 'vararg')),
            },
            isVar: false,
            type: parameter.type,
            receiver: undefined,
            typeParameters: [],
            initializer: undefined,
            delegate: undefined,
            getter: undefined,
            setter: undefined,
          },
          properties,
          scope,
          substitution,
          matched,
          resolver,
          markerRequired,
          [],
          parameter.type && parameter.modifiers.keywords.has('vararg')
            ? resolver.varargType(resolver.resolveType(scope, parameter.type))
            : undefined,
          parameter
        );
      }
    } else if (declaration.primaryConstructor.params.some((parameter) => parameter.binding))
      throw compileError(declaration.primaryConstructor.row, 'expect の主コンストラクタには val・var を書けません。');
    matchConstructor(declaration.primaryConstructor, type, scope, substitution, matched, resolver, markerRequired);
  }
  for (const member of declaration.members) {
    validateExpectedModifiers(member, declaration);
    if ('modifiers' in member && member.modifiers.keywords.has('expect'))
      throw compileError(member.row, 'expect 修飾子はトップレベルにだけ書けます。');
    switch (member.kind) {
      case 'class': {
        matchClass(member, type.cls.nested.get(member.name), undefined, scope, matched, resolver, !markerRequired);
        break;
      }
      case 'function': {
        const functions = (type.cls.members.get(member.name) ?? []).filter(
          (symbol): symbol is FunctionSymbol => symbol.kind === 'function'
        );
        const inherited = resolver
          .members(type, member.name, 'function')
          .filter(
            (candidate): candidate is MemberRef<FunctionSymbol> =>
              candidate.symbol.kind === 'function' && candidate.symbol.owner !== type.cls
          );
        matchFunction(member, functions, scope, substitution, matched, resolver, markerRequired, inherited);
        break;
      }
      case 'property': {
        const properties = (type.cls.members.get(member.name) ?? []).filter(
          (symbol): symbol is PropertySymbol => symbol.kind === 'property'
        );
        const inherited = resolver
          .members(type, member.name, 'property')
          .filter(
            (candidate): candidate is MemberRef<PropertySymbol> =>
              candidate.symbol.kind === 'property' && candidate.symbol.owner !== type.cls
          );
        matchProperty(member, properties, scope, substitution, matched, resolver, markerRequired, inherited);
        break;
      }
      case 'constructor': {
        if (member.body || member.delegation)
          throw compileError(member.row, 'expect コンストラクタには本体や委譲を書けません。');
        matchConstructor(member, type, scope, substitution, matched, resolver, markerRequired);
        break;
      }
      default: {
        throw compileError(member.row, 'expect クラスの中には、宣言の型だけを書いてください。');
      }
    }
  }
  for (const entry of declaration.enumEntries) {
    if (entry.args.length > 0 || entry.members?.length)
      throw compileError(entry.row, 'expect の enum エントリーには引数や本体を書けません。');
    if (!type.cls.enumEntries.some((actualEntry) => actualEntry.name === entry.name)) noActual(entry);
  }
}

// code-gauge-allow functionCognitiveComplexity -- Candidate selection compares one signature across the expected and implementation contexts.
// code-gauge-allow functionParameterCount -- Candidate selection compares one signature across the expected and implementation contexts.
// code-gauge-allow duplicateLines -- Function and property matches validate different signatures and bind different declarations.
function matchFunction(
  declaration: FunctionDecl,
  functions: FunctionSymbol[],
  parent: Scope,
  substitution: Substitution,
  matched: Set<ActualDeclaration>,
  resolver: ContractResolver,
  markerRequired = true,
  inherited: MemberRef<FunctionSymbol>[] = []
): void {
  if (declaration.body) throw compileError(declaration.row, 'expect 関数には本体を書けません。');
  rejectExpectedDefaults(declaration.params);
  for (const candidate of [
    ...functions.map((symbol) => ({ symbol, substitution, inherited: false })),
    ...inherited.map((ref) => ({ ...ref, inherited: true })),
  ]) {
    const { symbol } = candidate;
    const substitution = candidate.substitution;
    if (
      (markerRequired && !candidate.inherited && !resolver.isActual(symbol)) ||
      !matchesMemberModifiers(declaration.modifiers, symbol, parent.staticClass?.isInterface)
    )
      continue;
    const scope = new Scope(parent, undefined);
    if (
      matchesFunctionModifiers(declaration.modifiers, symbol, resolver.beforeLinking) &&
      matchTypeParameters(declaration.typeParameters, symbol.typeParameters, scope, resolver, substitution) &&
      matchesType(declaration.receiver, symbol.extensionReceiver, scope, substitution, resolver) &&
      matchParameters(declaration, symbol, scope, substitution, resolver) &&
      ((!symbol.returnType && resolver.beforeLinking) ||
        (declaration.returnType
          ? matchesType(declaration.returnType, symbol.returnType, scope, substitution, resolver)
          : symbol.returnType !== undefined &&
            samePhysicalType(resolver.unit, substitute(symbol.returnType, substitution))))
    ) {
      if (markerRequired && !candidate.inherited) markMatched(declaration, symbol, matched);
      resolver.bind?.function(declaration, symbol, scope);
      return;
    }
  }
  noActual(declaration);
}

function matchesFunctionModifiers({ keywords }: Modifiers, symbol: FunctionSymbol, beforeLinking: boolean): boolean {
  const canInheritModifiers = beforeLinking && symbol.isOverride;
  return (
    symbol.isSuspend === keywords.has('suspend') &&
    (!keywords.has('operator') || symbol.isOperator || canInheritModifiers) &&
    (!keywords.has('infix') || symbol.isInfix || canInheritModifiers) &&
    (!keywords.has('inline') || symbol.isInline)
  );
}

// code-gauge-allow functionCognitiveComplexity -- Candidate selection compares property type, receiver, and access in the expected and implementation contexts.
// code-gauge-allow functionParameterCount -- Candidate selection compares property type, receiver, and access in the expected and implementation contexts.
// code-gauge-allow duplicateLines -- Function and property matches validate different signatures and bind different declarations.
function matchProperty(
  declaration: PropertyDecl,
  properties: PropertySymbol[],
  parent: Scope,
  substitution: Substitution,
  matched: Set<ActualDeclaration>,
  resolver: ContractResolver,
  markerRequired = true,
  inherited: MemberRef<PropertySymbol>[] = [],
  expectedType?: KType,
  primaryParameter?: ClassParameterDecl
): void {
  if (
    !declaration.type ||
    declaration.initializer ||
    declaration.delegate ||
    declaration.getter?.body ||
    declaration.setter?.body
  )
    throw compileError(
      declaration.row,
      'expect プロパティには型を書き、初期値・委譲・アクセサの本体は書かないでください。'
    );
  for (const candidate of [
    ...properties.map((symbol) => ({ symbol, substitution, inherited: false })),
    ...inherited.map((ref) => ({ ...ref, inherited: true })),
  ]) {
    const { symbol } = candidate;
    const substitution = candidate.substitution;
    if (
      (markerRequired && !candidate.inherited && !resolver.isActual(symbol)) ||
      !matchesMemberModifiers(declaration.modifiers, symbol, parent.staticClass?.isInterface)
    )
      continue;
    const scope = new Scope(parent, undefined);
    if (
      matchesPropertyModifiers(declaration, symbol) &&
      (!declaration.isVar || matchesSetterVisibility(declaration, symbol)) &&
      matchTypeParameters(declaration.typeParameters, symbol.typeParameters, scope, resolver, substitution) &&
      matchesType(declaration.receiver, symbol.extensionReceiver, scope, substitution, resolver) &&
      ((!symbol.type && resolver.beforeLinking) ||
        (expectedType && symbol.type
          ? samePhysicalType(expectedType, substitute(symbol.type, substitution))
          : matchesType(declaration.type, symbol.type, scope, substitution, resolver)))
    ) {
      if (markerRequired && !candidate.inherited) markMatched(declaration, symbol, matched);
      resolver.bind?.property(declaration, symbol, scope, expectedType, primaryParameter);
      return;
    }
  }
  noActual(declaration);
}

function matchesPropertyModifiers(declaration: PropertyDecl, symbol: PropertySymbol): boolean {
  const { keywords } = declaration.modifiers;
  return declaration.isVar === symbol.isVar && symbol.isLateinit === keywords.has('lateinit');
}

// code-gauge-allow functionParameterCount -- Expected parameters and the actual candidate list are resolved in their separate scopes.
function matchConstructor(
  declaration: { row: number; params: ParameterDecl[]; modifiers: Modifiers },
  type: ClassType,
  scope: Scope,
  substitution: Substitution,
  matched: Set<ActualDeclaration>,
  resolver: ContractResolver,
  markerRequired: boolean
): void {
  rejectExpectedDefaults(declaration.params);
  const match = type.cls.constructors.find(
    (symbol) =>
      (!markerRequired || symbol.isImplicitPrimaryConstructor || resolver.isActual(symbol)) &&
      matchesVisibility(visibilityOfKeywords(declaration.modifiers.keywords), symbol.visibility) &&
      matchParameters(declaration, symbol, scope, substitution, resolver)
  );
  const named = { name: type.cls.name, row: declaration.row };
  if (!match) noActual(named);
  if (markerRequired) markMatched(named, match, matched);
  resolver.bind?.constructor(declaration, match, scope);
}

function matchesMemberModifiers(
  modifiers: Modifiers,
  symbol: FunctionSymbol | PropertySymbol,
  expectedInterfaceMember = false
): boolean {
  const expected = visibilityOfKeywords(modifiers.keywords);
  return (
    matchesVisibility(expected, symbol.visibility) &&
    matchesModality(
      modifiers,
      symbol,
      expectedInterfaceMember && expected !== 'private' && !modifiers.keywords.has('open')
    )
  );
}

function matchesSetterVisibility(declaration: PropertyDecl, symbol: PropertySymbol): boolean {
  const explicit = declaration.setter && writtenVisibility(declaration.setter.modifiers.keywords);
  return matchesVisibility(explicit ?? visibilityOfKeywords(declaration.modifiers.keywords), symbol.setterVisibility);
}

function matchesVisibility(expected: Visibility, actual: Visibility): boolean {
  return expected === actual || actual === 'public' || expected === 'private';
}

function matchesModality(
  modifiers: Modifiers,
  symbol: ClassSymbol | FunctionSymbol | PropertySymbol,
  isImplicitlyAbstract: boolean
): boolean {
  const { keywords } = modifiers;
  const expected = modality(
    keywords.has('sealed'),
    isImplicitlyAbstract || keywords.has('abstract'),
    keywords.has('open')
  );
  const actual = modality('isSealed' in symbol && symbol.isSealed, symbol.isAbstract, symbol.isOpen);
  return actual === expected || (actual === 'open' && expected === 'final');
}

function modality(sealed: boolean, abstract: boolean, open: boolean): 'sealed' | 'abstract' | 'open' | 'final' {
  if (sealed) return 'sealed';
  if (abstract) return 'abstract';
  return open ? 'open' : 'final';
}

function matchParameters(
  { params, modifiers }: Pick<FunctionDecl, 'params' | 'modifiers'>,
  symbol: FunctionSymbol,
  scope: Scope,
  substitution: Substitution,
  resolver: ContractResolver
): boolean {
  const isInline = modifiers.keywords.has('inline');
  return (
    params.length === symbol.params.length &&
    params.every((parameter, index) => {
      const actual = symbol.params[index];
      return (
        (!isInline ||
          !actual.blocksNonlocalControl ||
          parameter.modifiers.keywords.has(actual.inlineMode === 'crossinline' ? 'crossinline' : 'noinline')) &&
        parameter.name === actual.name &&
        parameter.modifiers.keywords.has('vararg') === actual.isVararg &&
        matchesType(parameter.type, actual.type, scope, substitution, resolver)
      );
    })
  );
}

function matchTypeParameters(
  expected: TypeParameterDecl[],
  actual: TypeParameterSymbol[],
  scope: Scope,
  resolver: ContractResolver,
  substitution: Substitution,
  classParameters?: TypeParameterSymbol[]
): boolean {
  const bindings = classParameters ?? actual;
  if (expected.length !== actual.length || expected.length !== bindings.length) return false;
  for (const [index, parameter] of expected.entries()) scope.typeParameters.set(parameter.name, bindings[index]);
  return expected.every((parameter, index) => {
    const found = actual[index];
    const expectedBounds =
      parameter.bounds.length > 0
        ? parameter.bounds.map((bound) => resolver.resolveType(scope, bound))
        : [resolver.defaultBound];
    const actualBounds = found.bounds.length > 0 ? found.bounds : [resolver.defaultBound];
    return (
      (classParameters !== undefined || parameter.name === found.name) &&
      (parameter.variance ?? 'inv') === found.variance &&
      parameter.isReified === found.isReified &&
      expectedBounds.length === actualBounds.length &&
      expectedBounds.every((bound, index) => samePhysicalType(bound, substitute(actualBounds[index], substitution)))
    );
  });
}

function matchesType(
  expected: TypeRef | undefined,
  actual: KType | undefined,
  scope: Scope,
  substitution: Substitution,
  resolver: ContractResolver
): boolean {
  if (!expected || !actual) return expected === undefined && actual === undefined;
  return samePhysicalType(resolver.resolveType(scope, expected), substitute(actual, substitution));
}

function samePhysicalType(left: KType, right: KType): boolean {
  return isSameType(physicalType(left), physicalType(right));
}

function rejectExpectedDefaults(params: ParameterDecl[]): void {
  const parameter = params.find(({ defaultValue }) => defaultValue !== undefined);
  if (parameter) throw compileError(parameter.row, unavailableMessage('expect 宣言のデフォルト引数'));
}

function markMatched(
  expected: { name: string; row: number },
  actual: ActualDeclaration,
  matched: Set<ActualDeclaration>
): void {
  if ('params' in actual && actual.params.some((parameter) => parameter.hasDefault && !parameter.defaultOwner))
    throw compileError(actual.row, 'actual 宣言にはデフォルト引数を書けません。');
  if (matched.has(actual)) throw compileError(expected.row, `expect ${expected.name} が2回宣言されています。`);
  matched.add(actual);
}

function noActual({ row, name }: { row: number; name: string }): never {
  throw compileError(row, `expect ${name} と一致する actual 宣言がありません。`);
}
