import { ExecutionLimitError } from '../../interpreter/limits';
import { type CompiledRegExp, compileRegExp, execRegExp } from '../../interpreter/regexEngine';
import { patternSyntaxMessage } from '../../java/builtinText';
import {
  RegexTranslationError,
  type TranslatedRegex,
  translateJavaRegex,
  UnsupportedRegexError,
} from '../../java/javaRegex';
import { javaReplacer, ReplacementError } from '../../java/javaReplacement';
import { unavailableMessage } from '../convertSupport';
import type { Frame } from '../runtime';
import { indexedItems, KObject, NULL, type Value } from '../values';
import { defineNative, defineNativeProperty, newItems, throwError } from './registry';

interface CompiledRegex {
  pattern: string;
  optionNames: string;
  search: CompiledRegExp;
  whole: CompiledRegExp;
}

/** The embedded flags of `java.util.regex.Pattern` that each `RegexOption` sets. */
const OPTION_FLAGS: Record<string, string> = {
  // Kotlin/JVM's Regex adds UNICODE_CASE to IGNORE_CASE, so that case folds beyond ASCII.
  IGNORE_CASE: 'iu',
  MULTILINE: 'm',
  UNIX_LINES: 'd',
  COMMENTS: 'x',
  DOT_MATCHES_ALL: 's',
};

/** The options a Regex was given: none, one, or the array its constructor makes of a set of them. */
function optionValues(options: Value): Value[] {
  if (options === NULL) return [];
  if (options instanceof KObject && options.native?.name !== undefined) return [options];
  const items = indexedItems(options as KObject);
  if (!items) throw new Error('Regex options that are not an array of options');
  return items;
}

function optionNames(options: Value): string[] {
  return optionValues(options).map((option) => ((option as KObject).native?.name as string) ?? '');
}

function compile(frame: Frame, pattern: string, options: Value): CompiledRegex {
  chargeCompilation(frame, pattern);
  const names = optionNames(options);
  if (names.includes('CANON_EQ'))
    throwError(frame, 'java.lang.UnsupportedOperationException', unavailableMessage('RegexOption.CANON_EQ '));
  const flags = names.map((name) => OPTION_FLAGS[name] ?? '').join('');
  const isLiteral = names.includes('LITERAL');
  const text = isLiteral ? `\\Q${pattern.replaceAll(String.raw`\E`, String.raw`\E\\E\Q`)}\\E` : pattern;
  const prefix = flags ? `(?${flags})` : '';
  const source = prefix + text;
  try {
    const search = translateJavaRegex(source, false);
    const effectiveOptions = Object.entries(OPTION_FLAGS)
      .filter(([, optionFlags]) => search.patternFlags.includes(optionFlags[0]))
      .map(([name]) => name);
    if (isLiteral) effectiveOptions.push('LITERAL');
    const searchProgram = compileTranslated(frame, search);
    const whole = compileTranslated(frame, translateJavaRegex(source, true));
    frame.runtime.spend(0);
    return {
      pattern,
      optionNames: effectiveOptions.join(' '),
      search: searchProgram,
      whole,
    };
  } catch (error) {
    if (error instanceof UnsupportedRegexError)
      return throwError(
        frame,
        'java.lang.UnsupportedOperationException',
        unavailableMessage(`正規表現の機能（${error.description}）`)
      );
    if (!(error instanceof SyntaxError || error instanceof RegexTranslationError)) throw error;
    const { description, index } =
      error instanceof RegexTranslationError ? error : { description: 'Invalid regular expression', index: -1 };
    return throwError(
      frame,
      'java.util.regex.PatternSyntaxException',
      patternSyntaxMessage(description, index < 0 ? index : Math.max(0, index - prefix.length), pattern)
    );
  }
}

// The host parser runs synchronously and cannot check the learner's execution budget mid-parse.
function chargeCompilation(frame: Frame, source: string): void {
  if (source.length > 32_768) throw new ExecutionLimitError('operations');
  frame.runtime.spend(source.length + 1);
}

function compileTranslated(
  frame: Frame,
  { source, flags, searchCodePoints, asciiBackreferences, lookbehindCodePoints }: TranslatedRegex
): CompiledRegExp {
  chargeCompilation(frame, source);
  return compileRegExp(source, {
    unicode: true,
    unicodeSets: true,
    javaPattern: true,
    asciiBackreferences,
    lookbehindCodePoints,
    searchCodePoints,
    ignoreCase: flags.includes('i'),
    multiLine: false,
    dotAll: false,
  });
}

function regexOf(value: Value): CompiledRegex {
  return (value as KObject).native?.regex as CompiledRegex;
}

function initialize(frame: Frame, receiver: Value, pattern: Value, options: Value): void {
  (receiver as KObject).native = { regex: compile(frame, pattern as string, options) };
}

defineNative('kotlin.text.Regex.<init>(String)', (frame, receiver, [pattern]) => {
  initialize(frame, receiver, pattern, NULL);
});
defineNative('kotlin.text.Regex.<init>(String, RegexOption)', (frame, receiver, [pattern, option]) => {
  initialize(frame, receiver, pattern, option);
});
defineNative('kotlin.text.Regex.<init>(String, Array<RegexOption>)', (frame, receiver, [pattern, options]) => {
  initialize(frame, receiver, pattern, options);
});
defineNativeProperty('kotlin.text.Regex.pattern', (_frame, receiver) => regexOf(receiver).pattern);
defineNative('kotlin.text.Regex.optionNames()', (_frame, receiver) => regexOf(receiver).optionNames);

defineNative('kotlin.text.regexInputRevision(CharSequence)', (_frame, _receiver, [input]) =>
  typeof input === 'string' ? 0 : ((input as KObject).builder?.revision ?? -1)
);

defineNative(
  'kotlin.text.Regex.matchData(String, Int, Boolean, Boolean)',
  (frame, receiver, [input, startIndex, isWhole, isSticky]) => {
    const regex = regexOf(receiver);
    const compiled = isWhole ? regex.whole : regex.search;
    const match = execRegExp(compiled, input as string, startIndex as number, !!isWhole || !!isSticky, () =>
      frame.runtime.spend()
    );
    if (!match) return NULL;
    return newItems(
      frame,
      'kotlin.IntArray',
      match.spans.flatMap((range) => range ?? [-1, -1])
    );
  }
);

defineNative(
  'kotlin.text.Regex.groupIndex(String)',
  (_frame, receiver, [name]) => regexOf(receiver).search.names.get(name as string)?.[0] ?? -1
);

defineNative(
  'kotlin.text.Regex.replaceText(String, String, Boolean)',
  (frame, receiver, [input, replacement, isGlobal]) =>
    replaceText(frame, regexOf(receiver).search, input as string, replacement as string, isGlobal === true)
);

function replaceText(
  frame: Frame,
  pattern: CompiledRegExp,
  input: string,
  replacement: string,
  global: boolean
): string {
  const parts: string[] = [];
  let previousEnd = 0;
  let length = 0;
  const expand = javaReplacer(replacement, (size) => frame.runtime.checkStringLength(frame, length + size));
  let position = 0;
  try {
    while (position <= input.length) {
      const match = execRegExp(pattern, input, position, false, () => frame.runtime.spend());
      if (!match) break;
      const [start, end] = match.spans[0] as [number, number];
      const captures = match.spans.map((span) => (span ? input.slice(...span) : undefined));
      const groups = Object.fromEntries([...pattern.names].map(([name, indexes]) => [name, captures[indexes[0]]]));
      length += start - previousEnd;
      const replaced = expand(...captures, start, input, groups);
      length += replaced.length;
      parts.push(input.slice(previousEnd, start), replaced);
      previousEnd = end;
      if (!global) break;
      position = start === end ? end + 1 : end;
    }
  } catch (error) {
    if (!(error instanceof ReplacementError)) throw error;
    return throwError(frame, `java.lang.${error.exception}`, error.message);
  }
  frame.runtime.allocateString(frame, length + input.length - previousEnd);
  parts.push(input.slice(previousEnd));
  return parts.join('');
}

defineNative('kotlin.text.Regex.Companion.escapeReplacement(String)', (_frame, _receiver, [literal]) =>
  (literal as string).replaceAll(/[\\$]/g, (char) => `\\${char}`)
);
