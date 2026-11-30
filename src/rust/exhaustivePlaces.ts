import type { Annotations } from './annotations';
import type { Expr } from './ast';
import { behindReference } from './exhaustiveness';
import { normalize } from './infer';
import { shallow, type Type } from './types';

/**
 * The type a match or `let` checks its patterns against: a place behind a reference (`*r`, a field or an index reached
 * through one, a `Box`'s contents) is checked as a reference to its type, which keeps every variant as rustc does;
 * a place of a type declared with no values (`*e` of `e: &Infallible`, an enum without variants or `!`) stays empty.
 */
export function placeType(type: Type, place: Expr | undefined, annotations: Annotations): Type {
  if (!place || !isBehindReference(place, annotations) || declaredEmpty(type)) return type;
  return behindReference(type);
}

function isBehindReference(place: Expr, annotations: Annotations): boolean {
  if (place.kind === 'unary') return place.op === '*';
  if (place.kind !== 'field' && place.kind !== 'index') return false;
  const derefs = place.kind === 'field' ? (annotations.fields.get(place)?.derefs ?? []) : [];
  const operand = place.operand.ty && normalize(shallow(place.operand.ty));
  return derefs.length > 0 || operand?.kind === 'ref' || isBehindReference(place.operand, annotations);
}

function declaredEmpty(type: Type): boolean {
  const t = normalize(shallow(type));
  return t.kind === 'never' || (t.kind === 'adt' && t.def.kind === 'enum' && t.def.variants.length === 0);
}
