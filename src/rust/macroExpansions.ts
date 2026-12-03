import type { Node, Tree } from '@willbooster/web-tree-sitter';

import type { ExecutionBudget } from '../interpreter/limits';
import type { Span } from './ast';
import { type Token, type TokenOrigin, type TokenPlace, tokenText } from './macroRules';
import { chargeTokens } from './macroStringify';

/**
 * A macro's expansion as reparsed: its text starts at `base`, `places` tells where its tokens are in the program, and
 * `errorRow` is the invocation's row for what starts after them all.
 */
interface Expansion {
  base: number;
  places: TokenPlace[];
  errorRow: number;
}

/** The text of an expansion's tokens, and where those written in the program are in it. */
export function expansionText(tokens: Token[], budget?: ExecutionBudget): { code: string; places: TokenPlace[] } {
  chargeTokens(tokens, budget);
  const places: TokenPlace[] = [];
  return { code: tokenText(tokens, false, places), places };
}

/** The rows that compile errors in macros' expansions name: those where the program has the tokens. */
export class ExpansionRows {
  private readonly expansions = new Map<Tree, Expansion>();

  /**
   * The `convert` of a reparsed expansion, which `wrap` puts its code in, and which stands on the invocation's row: on
   * one line, where the index of a token is its row and column.
   */
  converting<T>(
    places: TokenPlace[],
    site: Span,
    wrap: (code: string) => string,
    convert: (root: Node) => T
  ): (root: Node) => T {
    const base = site.row + wrap('\0').indexOf('\0');
    return this.convertingIn({ base, places, errorRow: site.errorRow ?? site.row }, convert);
  }

  /**
   * The `convert` of text that places a token tree's tokens at the same row and column, which keeps their places in
   * an expansion the tree is in.
   */
  convertingFrom<T>(tree: Node, convert: (root: Node) => T, tokenOffset?: number): (root: Node) => T {
    const expansion = this.expansions.get(tree.tree);
    if (!expansion) return convert;
    const { row, column } = tree.startPosition;
    return this.convertingIn(
      { ...expansion, base: expansion.base + (tokenOffset ?? row + column) - tree.startIndex },
      convert
    );
  }

  /** The row that a compile error at a node of an expansion names, if the node is in one. */
  row(node: Node, index = node.startIndex): number | undefined {
    const expansion = this.expansions.get(node.tree);
    if (!expansion) return undefined;
    const at = placeAt(expansion, index)?.at;
    return at?.errorRow ?? at?.row ?? expansion.errorRow;
  }

  tokenOrigin(node: Node, at: Span): TokenOrigin {
    const origin = this.exactOrigin(node);
    return origin
      ? {
          ...at,
          marker: origin.marker,
          fragment: origin.fragment,
          formatText: origin.formatText,
          fromRule: origin.fromRule,
        }
      : at;
  }

  fromRule(node: Node): boolean {
    return this.exactOrigin(node)?.fromRule === true;
  }

  formatText(node: Node): string | undefined {
    return this.exactOrigin(node)?.formatText;
  }

  marked(node: Node | null | undefined, marker: string): boolean {
    return node?.text === marker && this.exactOrigin(node)?.marker === true;
  }

  exactOrigin(node: Node): TokenOrigin | undefined {
    const expansion = this.expansions.get(node.tree);
    if (!expansion) return undefined;
    const place = placeAt(expansion, node.startIndex);
    return place?.offset === node.startIndex - expansion.base ? place.at : undefined;
  }

  private convertingIn<T>(expansion: Expansion | undefined, convert: (root: Node) => T): (root: Node) => T {
    return (root) => {
      if (expansion) this.expansions.set(root.tree, expansion);
      return convert(root);
    };
  }
}

/**
 * The row that a compile error at `index` of an expansion names: that of the first token from there, as a node that
 * starts at delimiters the expansion adds starts with the token after them.
 */
function placeAt(expansion: Expansion, index: number): TokenPlace | undefined {
  const offset = index - expansion.base;
  const { places } = expansion;
  let low = 0;
  let high = places.length;
  while (low < high) {
    const middle = (low + high) >> 1;
    if (places[middle].offset < offset) low = middle + 1;
    else high = middle;
  }
  return places[low];
}
