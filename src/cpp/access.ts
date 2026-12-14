import type { Access, ClassInfo } from './types';

/**
 * Whether code in `here` (undefined outside every class) may name a member declared in `owner` with `access` through
 * the naming class `naming` (C++20 [class.access.base]p5), on an object of `objectClass` when the member is non-static
 * ([class.protected]). `name` is the member's name, which a using-declaration of a derived class may give another
 * access.
 */
export function isMemberAccessible(
  access: Access,
  owner: ClassInfo,
  naming: ClassInfo,
  here: ClassInfo | undefined,
  objectClass?: ClassInfo,
  name?: string
): boolean {
  // Lookup finds a using-declaration of the naming class as that class's member (C++20 [namespace.udecl]p19).
  const declared = name === undefined || naming === owner ? undefined : naming.usingAccess.get(name);
  if (declared) return isMemberAccessible(declared, naming, naming, here, objectClass);
  const asMember = accessAsMemberOf(access, owner, naming, name);
  if (asMember && here === naming) return true;
  if (asMember === 'public') return true;
  if (
    asMember === 'protected' &&
    here?.isDerivedFrom(naming) &&
    accessAsMemberOf(access, owner, here, name) !== undefined &&
    (!objectClass || objectClass.isDerivedFrom(here))
  ) {
    return true;
  }
  return [naming.base, ...naming.secondaryBases.map((secondary) => secondary.cls)].some(
    (base) =>
      base !== undefined &&
      base.isDerivedFrom(owner) &&
      isBaseAccessible(naming, base, here) &&
      isMemberAccessible(access, owner, base, here, objectClass, name)
  );
}

/** Whether `base` is an accessible base class of `derived` in `here` (C++20 [class.access.base]p4). */
export function isBaseAccessible(derived: ClassInfo, base: ClassInfo, here: ClassInfo | undefined): boolean {
  const asMember = accessAsMemberOf('public', base, derived);
  if (asMember === 'public' || (asMember && here === derived)) return true;
  if (here && here !== derived && here.isDerivedFrom(derived) && accessAsMemberOf('public', base, here)) return true;
  for (let middle = derived.base; middle && middle !== base; middle = middle.base) {
    if (isBaseAccessible(derived, middle, here) && isBaseAccessible(middle, base, here)) return true;
  }
  return false;
}

/**
 * The access a member declared in `owner` has as a member of the derived class `cls`, or undefined when none: the
 * access of the section a using-declaration of the member's `name` in `cls` stands in, if there is one.
 */
export function accessAsMemberOf(
  access: Access,
  owner: ClassInfo,
  cls: ClassInfo,
  name?: string,
  // A class reached along several paths of a lattice of bases is searched once.
  searched = new Map<ClassInfo, Access | undefined>()
): Access | undefined {
  if (cls === owner) return access;
  if (searched.has(cls)) return searched.get(cls);
  const result = mostAccessiblePath(access, owner, cls, name, searched);
  searched.set(cls, result);
  return result;
}

function mostAccessiblePath(
  access: Access,
  owner: ClassInfo,
  cls: ClassInfo,
  name: string | undefined,
  searched: Map<ClassInfo, Access | undefined>
): Access | undefined {
  const declared = name === undefined ? undefined : cls.usingAccess.get(name);
  if (declared) return declared;
  // A virtual base reaches `secondaryBases` only once the class's members are declared.
  const paths: { cls: ClassInfo; access: Access }[] = [
    ...(cls.base ? [{ cls: cls.base, access: cls.baseAccess }] : []),
    ...cls.secondaryBases,
    ...cls.directVirtualBases,
    ...(cls.library?.additionalPublicBases ?? []).map((base) => ({ cls: base, access: 'public' as const })),
  ];
  // Of several paths to the member, the most accessible one gives its access (C++20 [class.paths]).
  let found: Access | undefined;
  for (const path of paths) {
    const inherited = accessAsMemberOf(access, owner, path.cls, name, searched);
    if (!inherited || inherited === 'private') continue;
    const through = path.access === 'public' ? inherited : path.access;
    if (through === 'public') return through;
    if (found !== 'protected') found = through;
  }
  return found;
}
