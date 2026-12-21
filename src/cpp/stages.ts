import { emptyListItem } from '../interpreter/emptyListItem';
import { compileError, unsupported } from './errors';
import { headerFeature } from './library/headers';
import { fieldOf, type Syntax } from './syntax';

/** The syntax the interpreter leaves out, by node type, with the name learners know it by. */
const UNSUPPORTED_NODES: Record<string, string> = {
  bit_int_specifier: '_BitInt',
  atomic_type_specifier: '_Atomic',
  gnu_asm_expression: 'インラインアセンブリ（asm）',
  builtin_available_expression: '__builtin_available',
  union_specifier: '共用体（union）',
  va_arg_expression: '可変長引数（va_arg）',
};

/**
 * The syntax of later standards that the grammar accepts and clang++ rejects in C++20, by node type, with the name
 * learners know it by and the standard that adds it.
 */
const LATER_STANDARD_NODES: Record<string, [string, string]> = {
  annotation: ['注釈（[[=...]]）', 'C++26'],
  explicit_object_parameter_declaration: ['明示的なオブジェクト引数（this を付けた引数）', 'C++23'],
  expansion_statement: ['template for', 'C++26'],
  consteval_block_declaration: ['consteval のブロック', 'C++26'],
  contract_specifier: ['契約（pre・post）', 'C++26'],
  reflect_expression: ['リフレクション（^^）', 'C++26'],
  splice_expression: ['リフレクション（[: :]）', 'C++26'],
  splice_type_specifier: ['リフレクション（[: :]）', 'C++26'],
  splice_specifier: ['リフレクション（[: :]）', 'C++26'],
};

/**
 * The module syntax, which clang++ -std=c++20 rejects in a program of one `.cpp` file, since it compiles such a file
 * as no module unit.
 */
const MODULE_NODES = new Set([
  'module_declaration',
  'export_declaration',
  'import_declaration',
  'global_module_fragment_declaration',
  'private_module_fragment_declaration',
]);

const MICROSOFT_PREFIXES = ['ms_', 'seh_'];

const UNSUPPORTED_SPECIFIERS: Record<string, string> = {
  _Noreturn: '_Noreturn',
  noreturn: '_Noreturn',
};

/**
 * Rejects the first use, in source order, of syntax the interpreter leaves out, and the syntax clang++ rejects that
 * the grammar accepts.
 */
export function rejectUnsupportedSyntax(root: Syntax): void {
  const visit = (node: Syntax): void => {
    const feature = UNSUPPORTED_NODES[node.type];
    if (feature) unsupported(node.row, feature);
    const later = LATER_STANDARD_NODES[node.type];
    if (later) compileError(node.row, `${later[0]} は ${later[1]} の書き方なので、C++20 では使えません。`);
    if (MODULE_NODES.has(node.type))
      compileError(
        node.row,
        'モジュール（module・import・export）は、1つのファイルのプログラムでは使えません（clang++ -std=c++20 は .cpp のファイルをモジュールとして読みません）。'
      );
    if (node.type === 'preproc_include') return checkInclude(node);
    if (node.type === 'preproc_call') return checkDirective(node);
    // The preprocessor expands every macro it knows, so the name here is undefined.
    if (node.type === 'macro_specifier')
      return compileError(node.row, `${fieldOf(node, 'name')?.text ?? node.text} は宣言されていません。`);
    if (node.type === 'parameter_list' || node.type === 'parameter_or_argument_list')
      return checkParameters(node, visit);
    // The grammar takes `A::::b` as a qualified name whose name is a qualified one without a scope, as `::b` is.
    const inner = node.type === 'qualified_identifier' ? fieldOf(node, 'name') : undefined;
    if (inner?.type === 'qualified_identifier' && !fieldOf(inner, 'scope'))
      compileError(node.row, `${inner.text} の :: の前に名前を書いてください。`);
    checkLocalSyntax(node);
    for (const child of node.children) visit(child);
  };
  visit(root);
}

function checkParameters(node: Syntax, visit: (child: Syntax) => void): void {
  const comma = emptyListItem(node.all);
  for (const child of node.all) {
    if (child === comma) compileError(child.row, 'コンマで区切った項目を空にすることはできません。');
    if (child.isNamed) visit(child);
  }
}

function checkLocalSyntax(node: Syntax): void {
  if (MICROSOFT_PREFIXES.some((prefix) => node.type.startsWith(prefix))) unsupported(node.row, 'Microsoft の拡張');
  switch (node.type) {
    case 'storage_class_specifier':
    case 'type_qualifier': {
      checkSpecifier(node);
      break;
    }
    default: {
      break;
    }
  }
}

function checkInclude(node: Syntax): void {
  const path = fieldOf(node, 'path');
  if (!path || path.type !== 'system_lib_string') unsupported(node.row, '別のファイルの読み込み（#include "..."）');
  const header = path.text.slice(1, -1).trim();
  const problem = headerFeature(header);
  if (problem) unsupported(node.row, problem);
}

function checkDirective(node: Syntax): void {
  const directive = fieldOf(node, 'directive')?.text ?? '';
  compileError(node.row, `プリプロセッサの指令 ${directive} はありません。`);
}

function checkSpecifier(node: Syntax): void {
  const word = node.text;
  if (word === 'register') {
    compileError(node.row, 'C++17 から register は使えなくなりました（ISO C++17 does not allow register）。');
  }
  const feature = UNSUPPORTED_SPECIFIERS[word];
  if (feature) unsupported(node.row, feature);
}
