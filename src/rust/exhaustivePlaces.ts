import type { Annotations } from './annotations';
import type { Expr } from './ast';
import { normalize } from './infer';
import { shallow, type Type } from './types';

/**
 * The type a match or `let` checks its patterns against: a place behind a reference (`*r`, a field or an index reached
 * through one, a `Box`'s contents) is checked as a reference to its type, which keeps every variant as rustc does.
 */
export function placeType(type: Type, place: Expr | undefined, annotations: Annotations): Type {
  return place && isBehindReference(place, annotations) ? behindReference(type) : type;
}

function isBehindReference(place: Expr, annotations: Annotations): boolean {
  if (place.kind === 'unary') return place.op === '*';
  if (place.kind !== 'field' && place.kind !== 'index') return false;
  const derefs = place.kind === 'field' ? (annotations.fields.get(place)?.derefs ?? []) : [];
  const operand = place.operand.ty && normalize(shallow(place.operand.ty));
  return derefs.length > 0 || operand?.kind === 'ref' || isBehindReference(place.operand, annotations);
}

/** A type as reached through a shared reference, which keeps it as it is when it is a reference already. */
export function behindReference(type: Type): Type {
  const t = shallow(type);
  return t.kind === 'ref' ? t : { kind: 'ref', mutable: false, target: t };
}
