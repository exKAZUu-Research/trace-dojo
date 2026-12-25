import { type CompiledRegExp, compileRegExp, execRegExp } from '../../interpreter/regexEngine';
import { CppRuntimeError, unsupportedMessage } from '../errors';
import type { Runtime } from '../runtime';
import { BOOL, type FunctionInfo, INT, LONG, pointerTo, type Type } from '../types';
import type { Ptr } from '../values';
import { RegexPatternError, translatePattern } from './regexPattern';
import { textOf } from './string';
import { asNumber, constRef, native } from './support';

/** The flags of `std::regex_constants::syntax_option_type` that change how a pattern matches. */
const SYNTAX = { icase: 1, otherGrammars: 0x1_f0, multiline: 0x4_00 } as const;

const NON_ASCII = /[\u0080-\u00FF]/;

const compiledPatterns = new WeakMap<Runtime, Map<string, CompiledRegExp>>();

/** What the library's C++ source of `<regex>` compiles and matches patterns with. */
export function regexFunctions(stringType: Type): Map<string, FunctionInfo[]> {
  const text = constRef(stringType);
  const functions = [
    // Gives the number of groups, or the negated error code of a pattern that libc++ rejects.
    native('__builtin_regex_compile', [text, INT], INT, ([pattern, flags], { frame }) => {
      try {
        return compiledPattern(frame.runtime, textOf(frame, pattern), asNumber(flags), false).groupCount;
      } catch (error) {
        if (error instanceof RegexPatternError) return -error.code;
        throw error;
      }
    }),
    // Writes where the match and each group start and end, -1 for a group that took no part in the match.
    native(
      '__builtin_regex_match',
      [text, INT, text, LONG, BOOL, BOOL, pointerTo(LONG)],
      BOOL,
      ([pattern, flags, subject, start, isWhole, isSticky, spans], { frame }) => {
        const { runtime } = frame;
        const input = textOf(frame, subject);
        const compiled = compiledPattern(runtime, textOf(frame, pattern), asNumber(flags), asNumber(isWhole) !== 0);
        if (asNumber(flags) & SYNTAX.icase && NON_ASCII.test(input)) return rejectFoldingBytes();
        const isAnchored = asNumber(isWhole) !== 0 || asNumber(isSticky) !== 0;
        const match = execRegExp(compiled, input, asNumber(start), isAnchored, () => runtime.spend());
        if (!match) return 0;
        for (const [group, span] of match.spans.entries()) {
          (spans as Ptr).offset(2 * group).write(BigInt(span?.[0] ?? -1));
          (spans as Ptr).offset(2 * group + 1).write(BigInt(span?.[1] ?? -1));
        }
        return 1;
      }
    ),
  ];
  return new Map(functions.map((fn) => [fn.name, [fn]]));
}

function compiledPattern(runtime: Runtime, pattern: string, flags: number, isWhole: boolean): CompiledRegExp {
  if (flags & SYNTAX.otherGrammars)
    throw new CppRuntimeError(
      'custom',
      unsupportedMessage('ECMAScript 以外の文法の正規表現（std::regex::extended など）')
    );
  if (flags & SYNTAX.icase && NON_ASCII.test(pattern)) return rejectFoldingBytes();
  let patterns = compiledPatterns.get(runtime);
  if (!patterns) {
    patterns = new Map();
    compiledPatterns.set(runtime, patterns);
  }
  const key = `${flags}:${isWhole}:${pattern}`;
  let compiled = patterns.get(key);
  if (!compiled) {
    runtime.spend(pattern.length + 1);
    const source = translatePattern(pattern);
    // Matching a whole text lets the pattern backtrack until it reaches the end.
    compiled = compileRegExp(isWhole ? String.raw`(?:${source})(?![\s\S])` : source, {
      unicode: false,
      ignoreCase: (flags & SYNTAX.icase) !== 0,
      multiLine: (flags & SYNTAX.multiline) !== 0,
      dotAll: false,
    });
    patterns.set(key, compiled);
  }
  return compiled;
}

/** libc++ folds the case of single bytes, which leaves the bytes of UTF-8 as they are, and JavaScript that of letters. */
function rejectFoldingBytes(): never {
  throw new CppRuntimeError(
    'custom',
    unsupportedMessage('大文字と小文字を区別しない正規表現（std::regex::icase）での、英数字と記号以外の文字')
  );
}
