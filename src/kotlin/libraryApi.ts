import { unavailableJavaFeature } from './convertSupport';
import { javaTypeAliases, libraryAnnotationNames, libraryDeclarationNames, libraryMemberNames } from './libraryApiData';
import type { ClassSymbol, TypeParameterSymbol } from './symbols';
import { type KType, resolved, typeToString } from './types';

export function unavailableLibraryMember(type: KType, name: string, isProperty: boolean): string | undefined {
  const getterName = isProperty && name ? `get${name[0].toUpperCase()}${name.slice(1)}` : undefined;
  if (hasLibraryMember(type, name, getterName, new Set())) return `${typeToString(type)} の ${name}`;
}

export function isKnownLibraryPackage(path: string): boolean {
  return Object.hasOwn(libraryDeclarationNames, path);
}

export function isKnownLibraryAnnotation(path: string): boolean {
  for (let split = path.lastIndexOf('.'); split > 0; split = path.lastIndexOf('.', split - 1)) {
    if (hasName(libraryAnnotationNames, path.slice(0, split), path.slice(split + 1))) return true;
  }
  return false;
}

export function isJavaTypeAlias(javaName: string, kotlinName: string): boolean {
  return hasName(javaTypeAliases, javaName, kotlinName);
}

export function knownLibraryDeclaration(path: string, visiblePackages: readonly string[][]): string | undefined {
  const separator = path.lastIndexOf('.');
  if (separator !== -1) {
    if (hasName(libraryDeclarationNames, path.slice(0, separator), path.slice(separator + 1))) return path;
    return undefined;
  }
  for (const packages of visiblePackages) {
    for (const pkg of packages) {
      if (hasName(libraryDeclarationNames, pkg, path)) return `${pkg}.${path}`;
    }
  }
}

export function unavailableQualifiedLibraryMember(
  cls: ClassSymbol,
  holder: ClassSymbol | undefined,
  name: string
): string | undefined {
  return (
    unavailableJavaFeature(`${cls.kotlinName}.${name}`) ??
    (holder && knownLibraryMember(holder, name) ? `${cls.name}.${name}` : undefined)
  );
}

function knownLibraryMember(cls: ClassSymbol, name: string): boolean {
  return cls.isLibrary && hasName(libraryMemberNames, cls.kotlinName, name);
}

function hasLibraryMember(
  type: KType,
  name: string,
  getterName: string | undefined,
  visited: Set<ClassSymbol | TypeParameterSymbol>
): boolean {
  const actual = resolved(type);
  if (actual.kind === 'param') {
    if (visited.has(actual.param)) return false;
    visited.add(actual.param);
    return actual.param.bounds.some((bound) => hasLibraryMember(bound, name, getterName, visited));
  }
  if (actual.kind !== 'class' || visited.has(actual.cls)) return false;
  const { cls } = actual;
  visited.add(cls);
  return (
    knownLibraryMember(cls, name) ||
    (getterName !== undefined && cls.kotlinName === 'java.io.File' && knownLibraryMember(cls, getterName)) ||
    cls.supertypes.some((parent) => hasLibraryMember(parent, name, getterName, visited))
  );
}

function hasName(index: Readonly<Record<string, string>>, owner: string, name: string): boolean {
  return Object.hasOwn(index, owner) && index[owner].split(' ').includes(name);
}
