import type { PackageScope } from './compilerBase';
import type { MemberRef } from './compilerCore';
import type { FunctionSymbol, MemberSymbol, PropertySymbol, TypeParameterSymbol } from './symbols';
import { anyType, fixVariable, isSubtype } from './typeRelations';
import {
  childTypes,
  hasOpenVariables,
  type InferenceVariable,
  isNullable,
  type KType,
  nonNull,
  NOTHING,
  resolved,
  substitute,
  withTemporaryInference,
} from './types';

export interface ReceiverSpecificity {
  type: KType;
  isGeneric: boolean;
}

export function extensionPropertySpecificity({ symbol, substitution }: MemberRef<PropertySymbol>): ReceiverSpecificity {
  return {
    type: substitute(symbol.extensionReceiver as KType, substitution),
    isGeneric: symbol.typeParameters.length > 0,
  };
}

export function mostSpecificReceivers<T>(
  candidates: T[],
  specificity: (candidate: T) => ReceiverSpecificity | undefined
): T[] {
  const ranked = candidates.map((candidate) => ({ candidate, receiver: specificity(candidate) }));
  return ranked
    .filter(
      ({ receiver }) => !receiver || !ranked.some((other) => other.receiver && isMoreSpecific(other.receiver, receiver))
    )
    .map(({ candidate }) => candidate);
}

function isMoreSpecific(left: ReceiverSpecificity, right: ReceiverSpecificity): boolean {
  if (!isSubtype(left.type, right.type)) return false;
  return !isSubtype(right.type, left.type) || (!left.isGeneric && right.isGeneric);
}

export function matchExtensionReceiver(
  typeParameters: TypeParameterSymbol[],
  declared: KType,
  receiverType: KType,
  boundsInSource: (param: TypeParameterSymbol) => KType[],
  { compareDeclarations = false } = {}
): Map<TypeParameterSymbol, KType> | undefined {
  const receiverVariables = new Set<InferenceVariable>();
  const collect = (type: KType): void => {
    if (type.kind === 'variable') {
      const { variable } = type;
      if (receiverVariables.has(variable)) return;
      receiverVariables.add(variable);
      for (const bound of [...variable.lower, ...variable.upper]) collect(bound);
      if (variable.fixed) collect(variable.fixed);
    } else {
      for (const child of childTypes(type)) collect(child);
    }
  };
  collect(receiverType);
  return withTemporaryInference(receiverVariables, () =>
    inferExtensionReceiver(typeParameters, declared, receiverType, boundsInSource, compareDeclarations)
  );
}

function inferExtensionReceiver(
  typeParameters: TypeParameterSymbol[],
  declared: KType,
  receiverType: KType,
  boundsInSource: (param: TypeParameterSymbol) => KType[],
  compareDeclarations: boolean
): Map<TypeParameterSymbol, KType> | undefined {
  const variables = typeParameters.map((param) => ({
    param,
    lower: [] as KType[],
    upper: [] as KType[],
    fixed: undefined as KType | undefined,
  }));
  const substitution = new Map<TypeParameterSymbol, KType>();
  for (const variable of variables) substitution.set(variable.param, { kind: 'variable', variable, nullable: false });
  if (!isSubtype(receiverType, substitute(declared, substitution))) return undefined;
  const propagated = new Set<TypeParameterSymbol>();
  for (;;) {
    const next = variables.find(
      ({ param, lower, upper }) =>
        !propagated.has(param) && (lower.length > 0 ? lower : upper).some((type) => !hasOpenVariables(type))
    );
    if (!next) break;
    propagated.add(next.param);
    const declaredBounds = boundsInSource(next.param);
    if (next.lower.length === 0 && declaredBounds.some((bound) => !isNullable(bound))) {
      next.upper = next.upper.map(nonNull);
    }
    const candidate = fixVariable({
      ...next,
      lower: next.lower.filter((type) => !hasOpenVariables(type)),
      upper: next.upper.filter((type) => !hasOpenVariables(type)),
    });
    if (!candidate) continue;
    for (const bound of declaredBounds) {
      const target = substitute(bound, substitution);
      if (hasOpenVariables(target) && (next.lower.length > 0 || target.kind !== 'variable'))
        isSubtype(candidate, target);
    }
  }
  const constrained = variables.filter((variable) => variable.lower.length > 0 || variable.upper.length > 0);
  const pending = new Map(variables.map((variable) => [variable.param, variable]));
  const fixDependencies = (type: KType): void => {
    if (type.kind === 'param') fix(type.param);
    else for (const child of childTypes(type)) fixDependencies(child);
  };
  const fix = (param: TypeParameterSymbol): void => {
    const variable = pending.get(param);
    if (!variable) return;
    pending.delete(param);
    if (compareDeclarations && variable.upper.length > 0 && variable.lower.length === 0) {
      // A comparison needs only a witness for the upper bounds. Call inference still needs an inferred type.
      variable.fixed = NOTHING;
      substitution.set(variable.param, NOTHING);
      return;
    }
    if (variable.upper.length > 0 && variable.lower.length === 0) {
      for (const bound of boundsInSource(param)) fixDependencies(bound);
      const bounds = boundsInSource(variable.param).map((type) => substitute(type, substitution));
      variable.upper.push(...bounds.filter((bound) => !hasOpenVariables(bound)));
    }
    variable.fixed = fixVariable(variable) ?? anyType(true);
    substitution.set(variable.param, variable.fixed);
  };
  for (const param of typeParameters) fix(param);
  // A receiver must meet the bounds of the type parameter it gives, as `C : Collection<*>` of a collection's ifEmpty.
  for (const variable of constrained) {
    const fixed = variable.fixed as KType;
    if (boundsInSource(variable.param).some((bound) => !isSubtype(fixed, substitute(bound, substitution))))
      return undefined;
  }
  return substitution;
}

/**
 * The path a program imports to reach the prelude's extension `name` for a receiver of `type`, outside the default
 * imports: a package, as `kotlin.math` for `Double.roundToInt`, or an object, as `kotlin.time.Duration.Companion` for
 * `Int.seconds`.
 */
export function importableExtension(
  packages: ReadonlyMap<string, PackageScope>,
  defaultImports: readonly string[],
  type: KType,
  name: string
): string | undefined {
  const actual = resolved(type);
  const receiver = actual.nullable ? { ...actual, nullable: false } : actual;
  const declares = (symbols: readonly (MemberSymbol | FunctionSymbol | PropertySymbol)[]): boolean =>
    symbols.some((symbol) => symbol.isLibrary && acceptsReceiver(symbol.extensionReceiver, receiver));
  for (const [packageName, scope] of packages) {
    const topLevel = [...(scope.functions.get(name) ?? []), ...(scope.properties.get(name) ?? [])];
    if (!defaultImports.includes(packageName) && declares(topLevel)) return packageName;
    const object = objectDeclaring(scope, name, declares);
    if (object) return `${packageName}.${object}`;
  }
  return undefined;
}

/** The library object or companion of a package that declares a matching member `name`, as `Duration.Companion`. */
function objectDeclaring(
  scope: PackageScope,
  name: string,
  declares: (symbols: readonly MemberSymbol[]) => boolean
): string | undefined {
  for (const cls of scope.classes.values()) {
    if (cls.isObject && declares(cls.members.get(name) ?? [])) return cls.name;
    const { companion } = cls;
    if (companion && declares(companion.members.get(name) ?? [])) return `${cls.name}.Companion`;
  }
  return undefined;
}

/** Whether an extension declared for `declared` applies to a receiver of `receiver`, whatever its type arguments. */
function acceptsReceiver(declared: KType | undefined, receiver: KType): boolean {
  if (!declared) return false;
  const actual = resolved(declared);
  if (actual.kind !== 'class') return true;
  return isSubtype(receiver, {
    ...actual,
    args: actual.args.map(() => ({ variance: 'star' as const })),
    nullable: true,
  });
}
