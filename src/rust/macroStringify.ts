import type { ExecutionBudget } from '../interpreter/limits';
import { leafText } from './macroHygiene';
import { PATH_BODY_MARK } from './macroItems';
import type { Token } from './macroRules';

/**
 * Replaces each `stringify!(...)` in a transcription with the string literal of its tokens as written, so that an
 * `expr` variable shows without the parentheses its expansion keeps it in.
 */
export function stringified(tokens: Token[], budget?: ExecutionBudget): Token[] {
  const out: Token[] = [];
  for (let index = 0; index < tokens.length; index++) {
    const token = tokens[index];
    const bang = tokens[index + 1];
    const args = tokens[index + 2];
    if (
      token.kind !== 'leaf' ||
      token.text !== 'stringify' ||
      bang?.kind !== 'leaf' ||
      bang.text !== '!' ||
      args?.kind !== 'group'
    ) {
      out.push(token);
      continue;
    }
    // A `std::` or `core::` before the macro's name goes with it.
    const path =
      out.at(-1)?.kind === 'leaf' &&
      (out.at(-1) as Token & { kind: 'leaf' }).text === '::' &&
      ['std', 'core'].includes((out.at(-2) as { text?: string } | undefined)?.text ?? '');
    const first = path ? (out.splice(-2)[0] as Token) : token;
    chargeTokens(args.tokens, budget);
    const text = writtenText(args.tokens)
      .replaceAll('\\', String.raw`\\`)
      .replaceAll('"', String.raw`\"`);
    out.push({ kind: 'leaf', text: `"${text}"`, type: 'string_literal', spaced: first.spaced });
    index += 2;
  }
  return out;
}

/**
 * The text of tokens as `stringify!` gives it: with the spaces the source has between them where `spacedAfter` keeps
 * them, and none inside `( )` and `[ ]`, as rustc prints tokens.
 */
function writtenText(tokens: Token[], top = true, tight = false): string {
  return tokens
    .filter((token) => token.kind !== 'leaf' || token.text !== PATH_BODY_MARK)
    .map((token, index, shown) => {
      const glued = (index === 0 && tight) || !spacedAfter(shown[index - 1], token);
      const space = (index > 0 || !top) && token.spaced && !glued ? ' ' : '';
      return `${space}${token.kind === 'leaf' ? token.text : groupText(token, top && index === 0, tight && index === 0)}`;
    })
    .join('');
}

/** A group's text: its brackets and what is in them, which a variable's invisible group shows bare. */
function groupText(group: Token & { kind: 'group' }, first: boolean, tight: boolean): string {
  const bracket = group.open === '(' || group.open === '[';
  const inner = writtenText(group.tokens, group.invisible ? first : false, bracket || tight);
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
