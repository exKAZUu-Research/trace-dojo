import type { ExecutionBudget } from '../interpreter/limits';
import { leafText } from './macroHygiene';
import { PATH_BODY_MARK } from './macroItems';
import type { MacroNames } from './macroNames';
import type { Token } from './macroRules';

/**
 * The text of tokens as `stringify!` gives it: with the spaces the source has between them where `spacedAfter` keeps
 * them, and none inside `( )` and `[ ]`, as rustc prints tokens.
 */
export function writtenText(tokens: Token[], names: MacroNames, top = true, tight = false): string {
  return tokens
    .filter((token) => token.kind !== 'leaf' || token.text !== PATH_BODY_MARK)
    .map((token, index, shown) => {
      const glued = (index === 0 && tight) || !spacedAfter(shown[index - 1], token);
      const space = (index > 0 || !top) && token.spaced && !glued ? ' ' : '';
      return `${space}${token.kind === 'leaf' ? names.written(token.text) : groupText(token, names, top && index === 0, tight && index === 0)}`;
    })
    .join('');
}

/** A group's text: its brackets and what is in them, which a variable's invisible group shows bare. */
function groupText(group: Token & { kind: 'group' }, names: MacroNames, first: boolean, tight: boolean): string {
  const bracket = group.open === '(' || group.open === '[';
  const inner = writtenText(group.tokens, names, group.invisible ? first : false, bracket || tight);
  if (group.invisible) return inner;
  return `${group.open}${inner}${group.closeSpaced && inner && !bracket ? ' ' : ''}${group.close}`;
}

/**
 * Whether rustc's token printing keeps a space that the source has between two tokens: not before `,` and `;`, not
 * around `.`, and not before the `(` of a name other than a keyword.
 */
function spacedAfter(previous: Token | undefined, token: Token): boolean {
  if (leafText(previous) === '.') return false;
  if (token.kind === 'leaf') return token.text !== ',' && token.text !== ';' && token.text !== '.';
  if (token.open !== '(' || previous?.kind !== 'leaf') return true;
  return spacedBeforeParen(previous.text);
}

/** Whether rustc's token printing keeps a source space between a token and a `(` after it. */
export function spacedBeforeParen(previous: string): boolean {
  return !/^[\p{L}_]/u.test(previous) || SPACED_BEFORE_PARENS.has(previous);
}

/** The keywords after which rustc keeps a space before `(`: all of edition 2024's but `fn`, `pub` and `Self`. */
const SPACED_BEFORE_PARENS = new Set(
  '_ abstract as async await become box break const continue crate do dyn else enum extern false final for gen if impl in let loop macro match mod move mut override priv ref return self static struct super trait true try type typeof unsafe unsized use virtual where while yield'.split(
    ' '
  )
);

export function chargeTokens(tokens: Token[], budget?: ExecutionBudget): void {
  if (!budget) return;
  for (const token of tokens) {
    budget.spend(token.kind === 'leaf' ? 1 + token.text.length : 3);
    if (token.kind === 'group') chargeTokens(token.tokens, budget);
  }
}
