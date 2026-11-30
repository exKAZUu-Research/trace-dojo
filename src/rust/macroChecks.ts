import type { Span } from './ast';
import { syntaxError, unavailable } from './convertSyntax';

/** The macros the standard library and the compiler give every crate, and those its modules give to `use`. */
const STD_MACROS = new Set([
  'addr_of',
  'addr_of_mut',
  'asm',
  'assert',
  'assert_eq',
  'assert_matches',
  'assert_ne',
  'cfg',
  'cfg_match',
  'cfg_select',
  'column',
  'compile_error',
  'concat',
  'concat_bytes',
  'concat_idents',
  'const_format_args',
  'dbg',
  'debug_assert',
  'debug_assert_eq',
  'debug_assert_matches',
  'debug_assert_ne',
  'env',
  'eprint',
  'eprintln',
  'file',
  'format',
  'format_args',
  'format_args_nl',
  'global_asm',
  'include',
  'include_bytes',
  'include_str',
  'is_x86_feature_detected',
  'join',
  'line',
  'log_syntax',
  'matches',
  'module_path',
  'naked_asm',
  'offset_of',
  'option_env',
  'panic',
  'pin',
  'print',
  'println',
  'ready',
  'stringify',
  'thread_local',
  'todo',
  'trace_macros',
  'try',
  'unimplemented',
  'unreachable',
  'vec',
  'write',
  'writeln',
]);

/** Reports a macro that no `macro_rules!` in scope defines: one of the standard library's is unavailable here. */
export function missingMacro(name: string, span: Span): never {
  if (name.includes('::') || STD_MACROS.has(name)) unavailable(span, `マクロ ${name}!`);
  return syntaxError(span, `マクロ ${name}! が見つかりません。`);
}

/** The code to reparse a user macro's expansion in an expression's place from, which may not end with a `;`. */
export function expressionExpansion(code: string, span: Span): string {
  if (code.trimEnd().endsWith(';')) {
    syntaxError(
      span,
      'このマクロは式の場所にあるので、展開を ; で終えられません（値を使わないなら、呼び出しの後に ; を書いてください）。'
    );
  }
  return `fn macro_expansion() { ${code} }`;
}
