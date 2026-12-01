import type { StepMeter } from './budget';

/** A pattern element that matches one character, as the plain matcher of `pattern.ts` reads it. */
export interface CharacterMatcher {
  matches(ch: string): boolean;
}

/** An element of an extended pattern: one character, `*`, or a group such as `+(a|b)` holding alternatives. */
export type ExtendedNode =
  | { readonly kind: 'character'; readonly matcher: CharacterMatcher }
  | { readonly kind: 'star' }
  | { readonly kind: 'group'; readonly operator: '?' | '*' | '+' | '@' | '!'; readonly alternatives: ExtendedNode[][] };

/**
 * A pattern with `extglob` groups, matched by computing the positions where each element can end, which handles
 * nested groups and `!(...)`, whose match is any text that none of its alternatives matches.
 */
export class ExtendedPattern {
  constructor(readonly nodes: readonly ExtendedNode[]) {}

  /** The positions where a match of the whole pattern starting at `start` in `chars[..limit]` can end. */
  endsFrom(chars: readonly string[], start: number, limit: number, spend: StepMeter): Set<number> {
    return new ExtendedMatch(chars, limit, spend).sequenceEnds(this.nodes, start);
  }
}

class ExtendedMatch {
  /** The ends of an `!(...)` group's alternatives by start position, which later starts revisit. */
  private readonly groupEnds = new Map<ExtendedNode, Map<number, Set<number>>>();

  constructor(
    private readonly chars: readonly string[],
    private readonly limit: number,
    private readonly spend: StepMeter
  ) {}

  sequenceEnds(nodes: readonly ExtendedNode[], start: number): Set<number> {
    return this.sequenceEndsFrom(nodes, new Set([start]));
  }

  /** The positions where `nodes` can end, starting from any of `positions`, each element handled for all at once. */
  private sequenceEndsFrom(nodes: readonly ExtendedNode[], starts: Set<number>): Set<number> {
    let positions = starts;
    for (const node of nodes) {
      positions = this.elementEndsFrom(node, positions);
      if (positions.size === 0) break;
    }
    return positions;
  }

  private elementEndsFrom(node: ExtendedNode, positions: Set<number>): Set<number> {
    // A `*` from any of the positions reaches every position from the earliest of them on, listed once.
    if (node.kind === 'star') {
      this.spend();
      let earliest = this.limit;
      for (const position of positions) earliest = Math.min(earliest, position);
      return new Set(this.positionsFrom(earliest));
    }
    if (node.kind === 'group' && node.operator !== '!') return this.groupEndsFrom(node, positions);
    const next = new Set<number>();
    for (const position of positions) {
      for (const end of this.nodeEnds(node, position)) next.add(end);
    }
    return next;
  }

  /**
   * Where a group other than `!(...)` ends from any of the positions: where its alternatives do, which each works out
   * for all of them at once, and for `*(...)` and `+(...)` repeated from the positions newly reached.
   */
  private groupEndsFrom(node: Extract<ExtendedNode, { kind: 'group' }>, positions: Set<number>): Set<number> {
    this.spend();
    // `*(...)` repeats from the positions themselves, whose first pass the repetition makes.
    if (node.operator === '*') return this.repeatedFrom(node, new Set(positions));
    const once = this.alternativesEndFrom(node, positions);
    if (node.operator === '@') return once;
    if (node.operator === '?') return new Set([...positions, ...once]);
    return this.repeatedFrom(node, once);
  }

  private alternativesEndFrom(node: Extract<ExtendedNode, { kind: 'group' }>, positions: Set<number>): Set<number> {
    const ends = new Set<number>();
    for (const alternative of node.alternatives) {
      for (const end of this.sequenceEndsFrom(alternative, positions)) ends.add(end);
    }
    return ends;
  }

  /** The positions `reached` and every one further repetitions of the group's alternatives reach from them. */
  private repeatedFrom(node: Extract<ExtendedNode, { kind: 'group' }>, reached: Set<number>): Set<number> {
    let frontier = reached;
    while (frontier.size > 0) {
      const next = new Set<number>();
      for (const end of this.alternativesEndFrom(node, frontier)) {
        if (!reached.has(end)) {
          reached.add(end);
          next.add(end);
        }
      }
      frontier = next;
    }
    return reached;
  }

  /** Where a character or an `!(...)` group starting at `start` can end; the other elements are matched by sets. */
  private nodeEnds(node: Exclude<ExtendedNode, { kind: 'star' }>, start: number): Iterable<number> {
    this.spend();
    if (node.kind === 'character') {
      return start < this.limit && node.matcher.matches(this.chars[start]) ? [start + 1] : [];
    }
    // `!(...)` matches any text that none of its alternatives matches.
    const once = this.alternativeEnds(node, start);
    return this.positionsFrom(start).filter((end) => !once.has(end));
  }

  private positionsFrom(start: number): number[] {
    return Array.from({ length: this.limit - start + 1 }, (_, offset) => start + offset);
  }

  private alternativeEnds(node: ExtendedNode & { kind: 'group' }, start: number): Set<number> {
    let byStart = this.groupEnds.get(node);
    if (!byStart) {
      byStart = new Map();
      this.groupEnds.set(node, byStart);
    }
    const known = byStart.get(start);
    if (known) return known;
    const ends = new Set<number>();
    for (const alternative of node.alternatives) {
      for (const end of this.sequenceEnds(alternative, start)) ends.add(end);
    }
    byStart.set(start, ends);
    return ends;
  }
}
