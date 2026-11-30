import type { Annotations } from './annotations';
import type { Expr } from './ast';
import { behindReference, isEmptyType } from './exhaustiveness';
import { normalize } from './infer';
import { shallow, type Type } from './types';

/**
 * The type a match or `let` checks its patterns against: a place behind a reference (`*r`, a field or an index reached
 * through one, a `Box`'s contents) is checked as a reference to its type, which keeps every variant as rustc does;
 * a place of a type with no values (`*e` of `e: &Infallible`) stays empty.
 */
export function placeType(type: Type, place: Expr | undefined, annotations: Annotations): Type {
  if (!place || !isBehindReference(place, annotations) || isEmptyType(type)) return type;
  return behindReference(type);
}

function isBehindReference(place: Expr, annotations: Annotations): boolean {
  if (place.kind === 'unary') return place.op === '*';
  if (place.kind !== 'field' && place.kind !== 'index') return false;
  const derefs = place.kind === 'field' ? (annotations.fields.get(place)?.derefs ?? []) : [];
  const operand = place.operand.ty && normalize(shallow(place.operand.ty));
  return derefs.length > 0 || operand?.kind === 'ref' || isBehindReference(place.operand, annotations);
}
