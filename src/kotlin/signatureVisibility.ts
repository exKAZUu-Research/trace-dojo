import type { ClassSymbol, MemberSymbol, Visibility } from './symbols';
import { childTypes, type KType, resolved } from './types';

type ClassVisibility = (cls: ClassSymbol) => Visibility;

interface Restriction {
  visibility: Visibility;
  owner?: ClassSymbol;
}

export function exposedSignatureType(
  symbol: ClassSymbol | MemberSymbol,
  visibilityOf: ClassVisibility
): ClassSymbol | undefined {
  const member = symbol.kind === 'function' || symbol.kind === 'property';
  const owner = member ? symbol.owner : symbol.outer;
  const access = restrictions(member ? symbol.visibility : visibilityOf(symbol), owner, visibilityOf);
  if (access.some(({ owner: cls }) => cls?.isLocal || cls?.isAnonymous)) return undefined;
  const types = symbol.typeParameters.flatMap((parameter) => parameter.bounds);
  if (member) {
    if (symbol.extensionReceiver) types.push(symbol.extensionReceiver);
    if (symbol.kind === 'property') {
      if (symbol.type) types.push(symbol.type);
    } else {
      types.push(...symbol.params.map((param) => param.type));
      if (symbol.returnType) types.push(symbol.returnType);
    }
  } else {
    if (symbol.isLocal || symbol.isAnonymous) return undefined;
    if (symbol.kind === 'interface') types.push(...symbol.interfaces);
    else if (symbol.superclass) types.push(symbol.superclass);
  }
  for (const type of types) {
    const exposed = exposedType(type, access, visibilityOf);
    if (exposed) return exposed;
  }
  return undefined;
}

export function exposedAliasType(
  expansion: KType,
  visibility: Visibility,
  visibilityOf: ClassVisibility
): ClassSymbol | undefined {
  return exposedType(expansion, [{ visibility }], visibilityOf);
}

function exposedType(type: KType, access: Restriction[], visibilityOf: ClassVisibility): ClassSymbol | undefined {
  const actual = resolved(type);
  if (actual.kind === 'class') {
    for (const restriction of restrictions(
      actual.commonContract?.visibility ?? visibilityOf(actual.cls),
      actual.cls.outer,
      visibilityOf
    )) {
      if (restriction.visibility !== 'public' && !access.some((limit) => covers(restriction, limit))) return actual.cls;
    }
  }
  for (const child of childTypes(actual)) {
    const exposed = exposedType(child, access, visibilityOf);
    if (exposed) return exposed;
  }
  return undefined;
}

function restrictions(
  visibility: Visibility,
  owner: ClassSymbol | undefined,
  visibilityOf: ClassVisibility
): Restriction[] {
  const result: Restriction[] = [{ visibility, owner }];
  for (let cls = owner; cls; cls = cls.outer) result.push({ visibility: visibilityOf(cls), owner: cls.outer });
  return result;
}

function covers(type: Restriction, declaration: Restriction): boolean {
  if (declaration.visibility === 'private') return true;
  if (type.visibility === 'internal') return declaration.visibility === 'internal';
  if (type.visibility !== 'protected' || declaration.visibility !== 'protected' || !type.owner) return false;
  for (let cls = declaration.owner; cls; cls = cls.outer) {
    if (cls.isSubclassOf(type.owner)) return true;
  }
  return false;
}
