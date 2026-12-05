import { visibilityOfKeywords } from './ast';
import type { ClassDecl, ClassParameterDecl, FunctionDecl, Modifiers, ParameterDecl, PropertyDecl } from './ast';

/** Where an annotation is written, as the targets of `@Target` and the use-site targets such as `@get:` name it. */
export interface AnnotationSite {
  /** The `AnnotationTarget`s the element is, any of which an annotation without a use-site target may apply to. */
  targets: readonly string[];
  /** The use-site targets the element accepts, as `get` and `field` on a property. */
  useSites: ReadonlySet<string>;
  unavailableUseSites?: ReadonlySet<string>;
  defaultUseSite?: string;
  mutableProperty?: boolean;
  synchronizedRestriction?: string;
}

export function functionAnnotationSite(decl: FunctionDecl, interfaceMember = false): AnnotationSite {
  return {
    ...annotationSite(['FUNCTION']),
    synchronizedRestriction: synchronizedRestriction(decl.modifiers, interfaceMember),
  };
}

export function synchronizedRestriction(modifiers: Modifiers, interfaceMember = false): string | undefined {
  if (modifiers.keywords.has('suspend')) return 'suspend 関数';
  if (interfaceMember) return 'インターフェースのメンバー';
  if (modifiers.keywords.has('abstract')) return 'abstract メンバー';
  return undefined;
}

export function accessorAnnotationSite(kind: 'get' | 'set', restriction: string | undefined): AnnotationSite {
  return {
    ...annotationSite([kind === 'get' ? 'PROPERTY_GETTER' : 'PROPERTY_SETTER'], [], kind),
    synchronizedRestriction: restriction,
  };
}

export function propertyAnnotationSite(decl: PropertyDecl, hasBackingField: boolean): AnnotationSite {
  const site = annotationSite(hasBackingField ? ['PROPERTY', 'FIELD'] : ['PROPERTY'], [
    'property',
    'get',
    ...(hasBackingField ? ['field'] : []),
    ...(decl.isVar ? ['set', 'setparam'] : []),
    ...(decl.delegate ? ['delegate'] : []),
  ]);
  if (!hasBackingField) site.unavailableUseSites = new Set(['field']);
  site.mutableProperty = decl.isVar;
  return site;
}

export function parameterAnnotationSite(param: ParameterDecl): AnnotationSite {
  if (!('binding' in param)) return annotationSite(['VALUE_PARAMETER']);
  const { binding } = param as ClassParameterDecl;
  if (!binding) return annotationSite(['VALUE_PARAMETER'], ['param']);
  const site = annotationSite(
    ['VALUE_PARAMETER', 'PROPERTY', 'FIELD'],
    ['param', 'property', 'field', 'get', ...(binding === 'var' ? ['set', 'setparam'] : [])]
  );
  site.mutableProperty = binding === 'var';
  return site;
}

export function annotationSite(
  targets: readonly string[],
  useSites: readonly string[] = [],
  defaultUseSite?: string
): AnnotationSite {
  return { targets, useSites: new Set(useSites), defaultUseSite };
}

export function annotationDeclarationIssue(decl: ClassDecl): { row: number; message: string } | undefined {
  const modifier = ['abstract', 'open', 'final', 'sealed', 'data', 'inner', 'value'].find((keyword) =>
    decl.modifiers.keywords.has(keyword)
  );
  if (modifier) return { row: decl.row, message: `アノテーションクラスには ${modifier} 修飾子を付けられません。` };
  const secondary = decl.members.find((member) => member.kind === 'constructor');
  if (secondary) return { row: secondary.row, message: 'アノテーションクラスには副コンストラクタを書けません。' };
  const ctor = decl.primaryConstructor;
  if (ctor && visibilityOfKeywords(ctor.modifiers.keywords) !== 'public')
    return { row: ctor.row, message: 'アノテーションクラスのコンストラクタは public にしてください。' };
  const param = ctor?.params.find((param) => visibilityOfKeywords(param.modifiers.keywords) !== 'public');
  if (param) return { row: param.row, message: 'アノテーションの引数には public を付けてください。' };
  return undefined;
}
