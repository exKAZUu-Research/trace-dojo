import type { Node } from '@willbooster/web-tree-sitter';

import type { Attributes, Span } from './ast';
import { isComment, syntaxError, unavailable } from './convertSyntax';
import { INT_NAMES, type IntName } from './types';

const DENIED_CONST_LINTS = new Set(['unconditional_panic', 'arithmetic_overflow', 'overflowing_literals']);

const DERIVABLE = new Set(['Debug', 'Clone', 'Copy', 'PartialEq', 'Eq', 'PartialOrd', 'Ord', 'Hash', 'Default']);

/** Attributes that only tune lints, documentation, code generation, or other tools, which change no behavior here. */
const INERT_ATTRIBUTES = new Set([
  'cold',
  'must_use',
  'doc',
  'deprecated',
  'non_exhaustive',
  'automatically_derived',
  'used',
  'should_panic',
  'ignore',
  'collapse_debuginfo',
  'crate_name',
  'crate_type',
  'recursion_limit',
  'type_length_limit',
  'windows_subsystem',
  'debugger_visualizer',
]);

/** The `cfg` names rustc reserves for unstable features (E0658). */
const UNSTABLE_CFGS = new Set([
  'target_has_reliable_f16',
  'target_has_reliable_f16_math',
  'target_has_reliable_f128',
  'target_has_reliable_f128_math',
  'overflow_checks',
  'ub_checks',
  'contract_checks',
  'sanitize',
  'sanitizer_cfi_generalize_pointers',
  'sanitizer_cfi_normalize_integers',
  'target_thread_local',
  'target_has_atomic_load_store',
  'relocation_model',
  'fmt_debug',
]);

/** The namespaces of the attributes of tools (`#[rustfmt::skip]`), which the compiler leaves to them. */
const TOOL_NAMESPACES = new Set(['rustfmt', 'clippy', 'rustdoc', 'rust_analyzer', 'diagnostic']);

/** Attributes that need `unsafe(...)` since edition 2024. */
const UNSAFE_ATTRIBUTES = new Set(['no_mangle', 'export_name', 'link_section']);

const TARGET_OPTIONS = new Set([
  'unix',
  'windows',
  'target_os',
  'target_family',
  'target_arch',
  'target_env',
  'target_vendor',
  'target_endian',
  'target_pointer_width',
  'target_has_atomic',
  'target_has_atomic_equal_alignment',
  'target_feature',
  'target_abi',
  'panic',
]);

/** The attributes that need what a single file run cannot give: other crates or files, a linker, or a target. */
const UNAVAILABLE_ATTRIBUTES: Record<string, string> = {
  proc_macro: '手続きマクロの定義（別のクレートが要ります）',
  no_implicit_prelude: '標準の名前を取り込まない属性（#[no_implicit_prelude]）',
  proc_macro_derive: '手続きマクロの定義（別のクレートが要ります）',
  proc_macro_attribute: '手続きマクロの定義（別のクレートが要ります）',
  path: '別のファイルのモジュール（#[path]）',
  link: '外部のライブラリとのリンク',
  link_name: '外部のライブラリとのリンク',
  link_ordinal: '外部のライブラリとのリンク',
  target_feature: 'CPU によって結果が変わる属性（#[target_feature]）',
  instruction_set: 'CPU によって結果が変わる属性（#[instruction_set]）',
  naked: 'CPU によって結果が変わる属性（#[naked]）',
  no_std: '#[no_std]',
  no_main: '#[no_main]',
  global_allocator: '#[global_allocator]',
  panic_handler: '#[panic_handler]',
  track_caller: '呼び出し元の位置で panic を報告する属性（#[track_caller]）',
};

const REPR_NAMES = new Set(['C', 'Rust', 'transparent', 'packed', 'align', ...INT_NAMES]);

/** Requires `#[repr(..)]` to name known representations, `align` and `packed` alone taking `(N)` (E0539, E0565). */
function checkReprArgs(args: Node | null, span: Span): void {
  // A bare `#[repr]` is malformed; an empty `#[repr()]` asks for nothing, which rustc accepts.
  if (!args) syntaxError(span, '#[repr] には、表現（C や u8 など）を書いてください（E0539）。');
  const parts = argumentNodes(args.namedChildren);
  for (const [index, part] of parts.entries()) {
    const before = parts[index - 1]?.text ?? '';
    if (part.type === 'token_tree' && (before === 'align' || before === 'packed')) {
      checkAlignment(part, before, span);
      continue;
    }
    if (!['identifier', 'primitive_type'].includes(part.type) || !REPR_NAMES.has(part.text)) {
      syntaxError(span, `#[repr] の ${part.text} は、表現の名前ではありません（E0539）。`);
    }
  }
}

/** `align(N)` and `packed(N)` take a power of two up to 2^29 (E0589). */
function checkAlignment(args: Node, hint: string, span: Span): void {
  const tokens = argumentTokens(args);
  if (tokens.at(-1)?.type === ',') tokens.pop();
  const [first, extra] = tokens;
  const literal = first?.type === 'integer_literal' && !extra ? first.text : '';
  // An unsuffixed integer literal, which `Number` would also read from a float (`2.0`, `2e0`).
  const integer = /^(?:0x[\da-fA-F_]+|0o[0-7_]+|0b[01_]+|\d[\d_]*)$/.test(literal);
  const value = integer ? Number(literal.replaceAll('_', '')) : Number.NaN;
  if (!Number.isInteger(value) || value < 1 || value > 2 ** 29 || (value & (value - 1)) !== 0) {
    syntaxError(span, `#[repr(${hint})] には、2 の累乗（1, 2, 4, 8, ...）を書いてください（E0589）。`);
  }
}

/** Records the representations of `#[repr(..)]`, of which an item takes at most one integer (E0566). */
function readRepr(args: Node | null, attrs: Attributes, span: Span): void {
  attrs.reprHints ??= [];
  for (const child of argumentNodes(args?.namedChildren ?? [])) {
    if (child.type === 'token_tree') continue;
    attrs.reprHints.push(child.text);
    if (!INT_NAMES.includes(child.text as IntName)) continue;
    if (attrs.repr) syntaxError(span, '#[repr] に、整数の表現が二つあり、矛盾しています（E0566）。');
    attrs.repr = child.text as IntName;
  }
}

/**
 * Checks the representations of an enum: never `packed` (E0517), `transparent` with one variant (E0731), nor `C` with
 * an integer when no variant has fields (E0566).
 */
export function checkEnumRepr(attrs: Attributes, isFieldless: boolean, variants: number, span: Span): void {
  if (attrs.reprHints?.includes('packed')) syntaxError(span, '#[repr(packed)] は、列挙型には付けられません（E0517）。');
  if (attrs.reprHints?.includes('transparent') && variants !== 1) {
    syntaxError(span, '#[repr(transparent)] の列挙型には、列挙子を一つだけ書いてください（E0731）。');
  }
  if (isFieldless && attrs.repr && attrs.reprHints?.includes('C')) {
    syntaxError(span, '#[repr] の C と整数の表現は、フィールドのない列挙型には一緒に書けません（E0566）。');
  }
}

/** Checks the representations of a struct: `packed` and `align` are not written together (E0587). */
export function checkStructRepr(attrs: Attributes, span: Span): void {
  const hints = attrs.reprHints ?? [];
  if (hints.includes('packed') && hints.includes('align')) {
    syntaxError(span, '#[repr] の packed と align は、一緒に書けません（E0587）。');
  }
}

/** `#[unsafe(...)]` wraps an attribute that needs it (`no_mangle`, ...). */
function checkUnsafeWrapper(args: Node | null, span: Span): void {
  const wrapped = args?.namedChildren.find((child) => child.type === 'identifier')?.text;
  if (!wrapped || !UNSAFE_ATTRIBUTES.has(wrapped)) {
    syntaxError(span, `#[unsafe(...)] には、unsafe の要る属性（no_mangle など）を書いてください。`);
  }
}

function partition<T>(items: T[], test: (item: T) => boolean): [T[], T[]] {
  return [items.filter(test), items.filter((item) => !test(item))];
}

function attributeName(node: Node): string | undefined {
  return node.namedChildren.find((child) => child.type === 'attribute')?.namedChildren[0]?.text;
}

function checkOtherAttribute(name: string, span: Span): boolean {
  if (Object.hasOwn(UNAVAILABLE_ATTRIBUTES, name)) unavailable(span, UNAVAILABLE_ATTRIBUTES[name]);
  if (UNSAFE_ATTRIBUTES.has(name)) {
    syntaxError(span, `#[${name}] は unsafe な属性なので、#[unsafe(${name})] と書いてください。`);
  }
  if (INERT_ATTRIBUTES.has(name)) return true;
  return syntaxError(span, `属性 #[${name}] が見つかりません。`);
}

function checkedAttributePath(node: Node, attribute: Node, args: Node | null): string[] {
  const pathNode = attribute.namedChildren[0];
  const path =
    pathNode.type === 'scoped_identifier' ? pathNode.text.split('::').map((part) => part.trim()) : [pathNode.text];
  // rustc passes a tool attribute's `( ... )` on as tokens, doc comments included, and parses the rest.
  const toolTokens = path.length > 1 && TOOL_NAMESPACES.has(path[0]) ? args : undefined;
  rejectDocComments(
    node
      .descendantsOfType(['line_comment', 'block_comment'])
      .filter(
        (comment) => !toolTokens || comment.startIndex < toolTokens.startIndex || comment.endIndex > toolTokens.endIndex
      )
  );
  return path;
}

export class AttributeReader {
  /** Whether the attribute being read is an inner one (`#![..]`), of which a tool's (`#![rustfmt::skip]`) is unstable. */
  private inner = false;

  constructor(
    private readonly span: (node: Node) => Span,
    private readonly reparseAttributes: (text: string, first: Node) => Node[]
  ) {}

  /**
   * The effects of outer attributes, or undefined when `#[cfg]` removes what they are on. Only an item (`on: 'item'`)
   * may carry `#[derive]` and `#[repr(u8)]`, which the item then checks it is a struct or an enum, and only an enum's
   * variant `#[default]`.
   */
  read(nodes: Node[], on: 'item' | 'variant' | 'other' = 'other'): Attributes | undefined {
    const attrs: Attributes = { derives: [] };
    if (nodes.length === 0) return attrs;
    const active = this.activeAttributes(nodes, attrs);
    if (!active) return undefined;
    for (const node of active) {
      if (!this.apply(node, attrs)) return undefined;
      if (on !== 'item' && attrs.derives.length > 0) {
        syntaxError(this.span(node), '#[derive] は、構造体と列挙型にだけ付けられます。');
      }
      if (on !== 'item' && attrs.reprHints)
        syntaxError(this.span(node), '#[repr] は、構造体と列挙型と共用体にだけ付けられます。');
      if (on !== 'variant' && attrs.isDefault) {
        syntaxError(this.span(node), '#[default] は、列挙型の選択肢にだけ付けられます。');
      }
    }
    return attrs;
  }

  private activeAttributes(nodes: Node[], attrs: Attributes): Node[] | undefined {
    const [cfgs, pending] = partition(nodes, (node) => attributeName(node) === 'cfg');
    if (!cfgs.every((node) => this.apply(node, attrs))) return undefined;
    pending.reverse();
    const active: Node[] = [];
    while (pending.length > 0) {
      const node = pending.pop()!;
      if (isComment(node)) continue;
      const name = attributeName(node);
      if (name === 'cfg_attr') {
        for (const child of this.expandCfgAttr(node).toReversed()) pending.push(child);
      } else if (name === 'cfg') {
        if (!this.apply(node, attrs)) return undefined;
      } else active.push(node);
    }
    return active;
  }

  /**
   * Checks an inner attribute (`#![...]`), which applies to the module or block it is in, telling whether that stays
   * (`#![cfg(test)]` removes it).
   */
  readInner(nodes: Node[], place: 'module' | 'function' | 'block'): boolean {
    // An inner attribute applies to a module or a block, which `#[derive]` and `#[repr]` never fit; `#[inline]` fits a
    // function's own body only.
    this.inner = true;
    try {
      const attrs = this.read(nodes, 'other');
      if (attrs?.inlineSpan && place !== 'function')
        syntaxError(attrs.inlineSpan, '#[inline] は、関数にだけ付けられます。');
      return attrs !== undefined;
    } finally {
      this.inner = false;
    }
  }

  /** Whether a path names a tool's attribute (`rustfmt::skip`), which stands outside a module or a block only. */
  private toolAttribute(path: string[], span: Span): boolean {
    if (!TOOL_NAMESPACES.has(path[0])) return false;
    if (this.inner) syntaxError(span, `内側の属性 #![${path.join('::')}] は、安定版の Rust では使えません（E0658）。`);
    return true;
  }

  // code-gauge-allow functionNcss -- One case per kind of attribute.
  private apply(node: Node, attrs: Attributes): boolean {
    const attribute = node.namedChildren.find((child) => child.type === 'attribute');
    if (!attribute) return true;
    const span = this.span(attribute.namedChildren[0]);
    const args = attribute.childForFieldName('arguments');
    const path = checkedAttributePath(node, attribute, args);
    if (path.length > 1) {
      if (this.toolAttribute(path, span)) return true;
      syntaxError(span, `属性 #[${path.join('::')}] が見つかりません。`);
    }
    const [name] = path;
    switch (name) {
      case 'derive': {
        this.derive(node, args, attrs);
        return true;
      }
      case 'cfg': {
        if (args?.firstChild?.type !== '(')
          syntaxError(span, '#[cfg] には条件を丸括弧の中に書いてください（#[cfg(test)] など）。');
        return this.cfgMacro(args, span);
      }
      case 'test': {
        // A program built without `--test` leaves out its tests.
        return false;
      }
      case 'bench': {
        return syntaxError(span, '#[bench] は、不安定な機能なので使えません（E0658）。');
      }
      case 'default': {
        attrs.isDefault = true;
        return true;
      }
      case 'repr': {
        checkReprArgs(args, span);
        readRepr(args, attrs, span);
        return true;
      }
      case 'unsafe': {
        checkUnsafeWrapper(args, span);
        return true;
      }
      case 'allow':
      case 'warn':
      case 'expect':
      case 'deny':
      case 'forbid': {
        this.readLintLevel(name, args);
        return true;
      }
      case 'macro_export':
      case 'macro_use': {
        if (args?.namedChildCount) unavailable(span, `引数を指定した #[${name}${args.text}]`);
        attrs[name === 'macro_export' ? 'macroExport' : 'macroUse'] = true;
        return true;
      }
      case 'inline': {
        attrs.inlineSpan ??= span;
        return true;
      }
      case 'feature': {
        return syntaxError(span, '#![feature] は、安定版の Rust では使えません（E0554）。');
      }
      default: {
        return checkOtherAttribute(name, span);
      }
    }
  }

  private readLintLevel(level: string, args: Node | null): void {
    const deny = level === 'deny' || level === 'forbid';
    const tokens = args ? argumentTokens(args) : [];
    for (const [index, lint] of tokens.entries()) {
      if (lint.type !== 'identifier' || tokens[index - 1]?.type === '::') continue;
      const next = tokens[index + 1]?.type;
      if (next === '::' || next === '=') continue;
      if (deny !== DENIED_CONST_LINTS.has(lint.text)) {
        unavailable(this.span(lint), `lint の検査レベルを変更する属性（#[${level}(${lint.text})]）`);
      }
    }
  }

  private derive(node: Node, args: Node | null, attrs: Attributes): void {
    if (!args) unavailable(this.span(node), `属性（${node.text}）`);
    for (const token of argumentNodes(args.namedChildren)) {
      if (token.type !== 'identifier') unavailable(this.span(token), `#[derive] の中の ${token.text}`);
      if (!DERIVABLE.has(token.text)) unavailable(this.span(token), `#[derive(${token.text})]`);
      attrs.derives.push({ name: token.text, span: this.span(token) });
    }
  }

  private expandCfgAttr(node: Node): Node[] {
    const attribute = node.namedChildren.find((child) => child.type === 'attribute')!;
    const args = attribute.childForFieldName('arguments');
    const span = this.span(attribute.namedChildren[0]);
    checkedAttributePath(node, attribute, args);
    if (args?.firstChild?.type !== '(') syntaxError(span, '#[cfg_attr] には、条件と属性を丸括弧の中に書いてください。');
    const tokens = argumentTokens(args);
    const comma = topLevelComma(tokens);
    if (comma === -1) syntaxError(span, '#[cfg_attr] には、条件と属性を書いてください。');
    const parts = splitTopLevel(tokens.slice(comma + 1), span);
    if (!cfgCondition(tokens.slice(0, comma), span)) return [];
    // Each attribute after the condition applies, as its own `#[...]` (`#[cfg_attr(test, derive(Debug), allow(x))]`).
    return parts.flatMap((part) => {
      const text = args.text.slice(
        part[0].startIndex - args.startIndex,
        (part.at(-1) as Node).endIndex - args.startIndex
      );
      return this.reparseAttributes(`#[${text}]`, part[0]);
    });
  }

  cfgMacro(tree: Node, span: Span): boolean {
    const parts = cfgParts(tree, span);
    if (parts.length !== 1) invalidCfg(span);
    return cfgCondition(parts[0], span);
  }
}

function cfgParts(tree: Node, span: Span): Node[][] {
  const nodes = tree.children.slice(1, -1);
  if (nodes.some(isDocComment)) invalidCfg(span);
  return splitTopLevel(argumentNodes(nodes), span);
}

function cfgCondition(tokens: Node[], span: Span): boolean {
  const [head, second, third] = tokens;
  if (head?.type === 'boolean_literal' && tokens.length === 1) return head.text === 'true';
  if (head?.type !== 'identifier') invalidCfg(span);
  const name = head.text;
  if (UNSTABLE_CFGS.has(name)) syntaxError(span, `cfg(${name}) は、不安定な機能なので使えません（E0658）。`);
  if (TARGET_OPTIONS.has(name)) unavailable(span, `OS や CPU によって変わる条件（cfg(${name})）`);
  if (tokens.length === 1) return name === 'debug_assertions';
  if (tokens.length === 2 && second.type === 'token_tree' && second.firstChild?.type === '(') {
    return combinedCfg(name, cfgParts(second, span), span);
  }
  if (second.type !== '=' || tokens.length !== 3) invalidCfg(span);
  if (!isCfgString(third)) syntaxError(span, 'cfg の条件の値は文字列で書いてください。');
  return false;
}

function combinedCfg(name: string, parts: Node[][], span: Span): boolean {
  // rustc validates every operand, including those after the result of all() or any() is known.
  const values = parts.map((part) => cfgCondition(part, span));
  if (name === 'not') {
    if (values.length !== 1) syntaxError(span, 'cfg の not には、条件を1つ書いてください。');
    return !values[0];
  }
  if (name === 'all') return values.every(Boolean);
  if (name === 'any') return values.some(Boolean);
  return syntaxError(span, `cfg の条件 ${name}(...) はありません。`);
}

function invalidCfg(span: Span): never {
  return syntaxError(span, '#[cfg] の条件の書き方に誤りがあります。');
}

function isCfgString(value: Node | undefined): boolean {
  return (
    (value?.type === 'string_literal' && value.text.startsWith('"')) ||
    (value?.type === 'raw_string_literal' && value.text.startsWith('r'))
  );
}

function argumentTokens(tree: Node): Node[] {
  return argumentNodes(tree.children.slice(1, -1));
}

function topLevelComma(tokens: Node[]): number {
  return tokens.findIndex((token) => token.type === ',');
}

function splitTopLevel(tokens: Node[], span: Span): Node[][] {
  const parts: Node[][] = [[]];
  for (const token of tokens) {
    const part = parts.at(-1)!;
    if (token.type === ',') {
      if (part.length === 0) invalidCfg(span);
      parts.push([]);
    } else part.push(token);
  }
  if (parts.at(-1)!.length === 0) parts.pop();
  return parts;
}

/** An attribute's argument tokens without comments, which the attribute's reader has checked for doc comments. */
function argumentNodes(nodes: Node[]): Node[] {
  return nodes.filter((node) => !isComment(node));
}

/**
 * Rejects a doc comment in a token tree's attribute (after its `#` or `#!`, or inside its brackets), which a macro's
 * tokens otherwise leave out with the other comments.
 */
export function rejectAttributeDocComments(tree: Node): void {
  let previous: string[] = [];
  const visit = (node: Node, inAttribute: boolean): void => {
    if (node.type === 'line_comment' || node.type === 'block_comment') {
      if (inAttribute || attributeStarts(previous)) rejectDocComments([node]);
      return;
    }
    if (node.childCount === 0) {
      previous = [previous.at(-1) ?? '', node.type];
      return;
    }
    const inChild = childInAttribute(node, inAttribute, attributeStarts(previous));
    for (const child of node.children) visit(child, inChild(child));
  };
  visit(tree, false);
}

/**
 * Whether each child of a token tree is inside an attribute: all of them when the tree is in one, and those of an
 * attribute's brackets the tree opens, except the parenthesized tokens of a tool's attribute (`rustfmt::skip(...)`),
 * which rustc passes on unparsed, doc comments included.
 */
function childInAttribute(node: Node, inAttribute: boolean, afterHash: boolean): (child: Node) => boolean {
  if (node.type !== 'token_tree' || node.firstChild?.type !== '[' || !afterHash) return () => inAttribute;
  const isTool = TOOL_NAMESPACES.has(node.child(1)?.text ?? '') && node.child(2)?.type === '::';
  return (child) => !isTool || child.type !== 'token_tree';
}

function attributeStarts(previous: string[]): boolean {
  return previous.at(-1) === '#' || (previous[0] === '#' && previous[1] === '!');
}

/** Rejects a doc comment inside an attribute (around its path, in its arguments or its `= value`), as rustc reports. */
function rejectDocComments(comments: Node[]): void {
  const doc = comments.find(isDocComment);
  if (!doc) return;
  const { row, column } = doc.startPosition;
  syntaxError({ row, col: column + 1 }, '属性の中には、doc コメント（/// や //!）を書けません。');
}

export const INNER_ATTRIBUTE_PLACE =
  '内側の属性（#![...]）と内側の doc コメント（//! や /*! */）は、ファイルやモジュールやブロックの先頭にだけ書けます。';

/**
 * Rejects an inner attribute or inner doc comment among the children of a file, module or block that follows an item,
 * a statement or an outer doc comment.
 */
export function rejectLateInnerAttributes(children: Node[]): void {
  let started = false;
  for (const child of children) {
    const isInner = child.type === 'inner_attribute_item' || innerDocText(child) !== undefined;
    if (isInner && started)
      syntaxError({ row: child.startPosition.row, col: child.startPosition.column + 1 }, INNER_ATTRIBUTE_PLACE);
    if (!isInner && !['shebang', 'frontmatter'].includes(child.type) && (!isComment(child) || isDocComment(child))) {
      started = true;
    }
  }
}

/** The text of an inner doc comment (`//! d`, or a block comment opened with `/*!`), or undefined for another node. */
export function innerDocText(node: Node): string | undefined {
  if (node.type === 'line_comment' && node.text.startsWith('//!')) return node.text.slice(3).replace(/\r?\n$/, '');
  if (node.type === 'block_comment' && node.text.startsWith('/*!')) return node.text.slice(3, -2);
  return undefined;
}

/** Whether a comment is a doc comment (`///`, `//!`, or a block comment opened with `/**` or `/*!`). */
export function isDocComment(node: Node): boolean {
  if (node.type === 'line_comment') return /^\/\/(?:!|\/(?!\/))/.test(node.text);
  return node.type === 'block_comment' && /^\/\*(?:!|\*(?![*/]))/.test(node.text);
}
