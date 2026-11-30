import type { Pattern } from './ast';
import type { Access, Loan, Place } from './loanGraph';
import type { RVar } from './regions';

/**
 * The borrows that an arm's guard sees, as rustc takes them: of the places the pattern's bindings take by value
 * (`reads`, the accesses of binding them), shared, and of the matched place, shallowly, when the pattern tests it. The
 * guard may then neither assign them nor borrow them mutably.
 */
export function guardLoans(pattern: Pattern, source: Place, reads: readonly Access[], fresh: () => RVar): Loan[] {
  const loans = reads
    .filter((access) => access.kind === 'read' || access.kind === 'move')
    .map(({ place, span }): Loan => ({ place, mutable: false, region: fresh(), span, point: -1 }));
  if (pattern.kind !== 'wild' && (pattern.kind !== 'binding' || pattern.sub)) {
    loans.push({ place: source, mutable: false, region: fresh(), span: pattern.span, point: -1, shallow: true });
  }
  return loans;
}
