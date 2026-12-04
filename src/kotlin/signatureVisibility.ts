import type { ClassSymbol, MemberSymbol, Visibility } from './symbols';
import { childTypes, type KType, resolved } from './types';

interface Restriction {
  visibility: Visibility;
  owner?: ClassSymbol;
}

export function exposedSignatureType(symbol: ClassSymbol | MemberSymbol): ClassSymbol | undefined {
  const member = symbol.kind === 'function' || symbol.kind === 'property';
  const owner = member ? symbol.owner : symbol.outer;
  const access = restrictions(symbol.visibility, owner);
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
    const exposed = exposedType(type, access);
    if (exposed) return exposed;
  }
  return undefined;
}

export function exposedAliasType(
  expansion: KType,
  visibility: Visibility,
  owner: ClassSymbol | undefined
): ClassSymbol | undefined {
  return exposedType(expansion, restrictions(visibility, owner));
}

function exposedType(type: KType, access: Restriction[]): ClassSymbol | undefined {
  const actual = resolved(type);
  if (actual.kind === 'class') {
    for (const restriction of restrictions(actual.cls.visibility, actual.cls.outer)) {
      if (restriction.visibility !== 'public' && !access.some((limit) => covers(restriction, limit))) return actual.cls;
    }
  }
  for (const child of childTypes(actual)) {
    const exposed = exposedType(child, access);
    if (exposed) return exposed;
  }
  return undefined;
}

function restrictions(visibility: Visibility, owner: ClassSymbol | undefined): Restriction[] {
  const result: Restriction[] = [{ visibility, owner }];
  for (let cls = owner; cls; cls = cls.outer) result.push({ visibility: cls.visibility, owner: cls.outer });
  return result;
}

function covers(type: Restriction, declaration: Restriction): boolean {
  if (declaration.visibility === 'public') return false;
  if (declaration.visibility === 'private' && !declaration.owner) return true;
  if (type.visibility === 'internal') return declaration.visibility !== 'protected';
  if (type.visibility === 'private' && !type.owner) return declaration.visibility === 'private';
  if (!type.owner || !declaration.owner) return false;
  if (
    declaration.visibility !== 'private' &&
    !(declaration.visibility === 'protected' && type.visibility === 'protected')
  )
    return false;
  for (let cls: ClassSymbol | undefined = declaration.owner; cls; cls = cls.outer) {
    if (cls === type.owner || (type.visibility === 'protected' && cls.isSubclassOf(type.owner))) return true;
  }
  return false;
}
