import type { Node } from '@willbooster/web-tree-sitter';

import type { Attributes, FieldAst, Span, TypeAst } from './ast';
import { isComment, syntaxError, unavailable } from './convertSyntax';
import { INT_NAMES, type IntName } from './types';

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
  'macro_export',
  'macro_use',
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
  'target_has_atomic_equal_alignment',
  'target_has_atomic_load_store',
  'relocation_model',
  'fmt_debug',
  'emscripten_wasm_eh',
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
    if (part.type === 'token_tree' && parts[index - 1]?.text === 'align') checkAlignment(part, span);
    if (part.type === 'token_tree' && ['align', 'packed'].includes(parts[index - 1]?.text ?? '')) continue;
    if (!['identifier', 'primitive_type'].includes(part.type) || !REPR_NAMES.has(part.text)) {
      syntaxError(span, `#[repr] の ${part.text} は、表現の名前ではありません（E0539）。`);
    }
  }
}

/** `align(N)` takes a power of two up to 2^29 (E0589). */
function checkAlignment(args: Node, span: Span): void {
  const value = Number(args.text.slice(1, -1).trim().replaceAll('_', ''));
  if (!Number.isInteger(value) || value < 1 || value > 2 ** 29 || (value & (value - 1)) !== 0) {
    syntaxError(span, `#[repr(align)] には、2 の累乗（1, 2, 4, 8, ...）を書いてください（E0589）。`);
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

/**
 * Checks the representations of a struct: `packed` without `align` (E0587), and `transparent` with at most one field
 * that is not zero-sized (E0690), of which `PhantomData` and `()` are the ones this tells by their written types.
 */
export function checkStructRepr(attrs: Attributes, fields: readonly FieldAst[], span: Span): void {
  const hints = attrs.reprHints ?? [];
  if (hints.includes('packed') && hints.includes('align')) {
    syntaxError(span, '#[repr] の packed と align は、一緒に書けません（E0587）。');
  }
  if (hints.includes('transparent') && fields.filter((field) => !isZeroSized(field.type)).length > 1) {
    syntaxError(span, '#[repr(transparent)] の構造体には、大きさのあるフィールドを一つだけ書いてください（E0690）。');
  }
}

function isZeroSized(type: TypeAst): boolean {
  if (type.kind === 'tuple') return type.elems.length === 0;
  return type.kind === 'path' && type.path.segments.at(-1)?.name === 'PhantomData';
}

/**
 * The source range a lint attribute covers: an inner one's module, block or file, and an outer one's item, statement
 * or field after it.
 */
function lintScope(attribute: Node): { start: number; end: number } {
  const parent = attribute.parent;
  if (attribute.type === 'inner_attribute_item' || parent?.type.startsWith('attributed_')) {
    return {
      start: parent ? sourceOffset(parent.startPosition) : 0,
      end: parent ? sourceOffset(parent.endPosition) : Infinity,
    };
  }
  const end = attribute.nextNamedSibling ?? attribute;
  return { start: sourceOffset(attribute.startPosition), end: sourceOffset(end.endPosition) };
}

/**
 * A position comparable across the file and the code reparsed from it: a macro's arguments and expansion are parsed
 * again with padding that keeps the rows and columns of the source, not its byte offsets.
 */
export function sourceOffset(point: { row: number; column: number }): number {
  return point.row * 2 ** 24 + point.column;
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

export class AttributeReader {
  /** The source ranges whose `allow`, `deny` or `forbid` attribute sets the `unsafe_code` lint, each denying it or not. */
  private readonly unsafeCodeLevels: { start: number; end: number; denied: boolean; forbidden: boolean }[] = [];

  constructor(
    private readonly span: (node: Node) => Span,
    private readonly reparseAttributes: (text: string) => Node[]
  ) {}

  /**
   * The effects of outer attributes, or undefined when `#[cfg]` removes what they are on. Only an item (`on: 'item'`)
   * may carry `#[derive]` and `#[repr(u8)]`, which the item then checks it is a struct or an enum, and only an enum's
   * variant `#[default]`.
   */
  read(nodes: Node[], on: 'item' | 'variant' | 'other' = 'other'): Attributes | undefined {
    const attrs: Attributes = { derives: [] };
    // rustc removes what a `#[cfg]` leaves out before it reads the other attributes, wherever they stand.
    const [cfgs, others] = partition(nodes, (node) => attributeName(node) === 'cfg');
    if (!cfgs.every((node) => this.apply(node, attrs))) return undefined;
    for (const node of others) {
      if (isComment(node)) continue;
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

  /**
   * Checks an inner attribute (`#![...]`), which applies to the module or block it is in, telling whether that stays
   * (`#![cfg(test)]` removes it).
   */
  /** Rejects unsafe code where the crate's `#![deny(unsafe_code)]` or `#![forbid(unsafe_code)]` denies it. */
  checkUnsafeCode(node: Node, what: string): void {
    let innermost: { start: number; denied: boolean } | undefined;
    for (const level of this.unsafeCodeLevels) {
      const covers = level.start <= sourceOffset(node.startPosition) && sourceOffset(node.endPosition) <= level.end;
      if (covers && (!innermost || level.start >= innermost.start)) innermost = level;
    }
    if (innermost?.denied) syntaxError(this.span(node), `unsafe_code を禁じているので、${what}は書けません。`);
  }

  readInner(node: Node): boolean {
    if (isComment(node)) return true;
    return this.apply(node, { derives: [] });
  }

  // code-gauge-allow functionCognitiveComplexity -- One case per kind of attribute.
  // code-gauge-allow functionNcss -- One case per kind of attribute.
  private apply(node: Node, attrs: Attributes): boolean {
    const attribute = node.namedChildren.find((child) => child.type === 'attribute');
    if (!attribute) return true;
    const span = this.span(node);
    const pathNode = attribute.namedChildren[0];
    const path =
      pathNode.type === 'scoped_identifier' ? pathNode.text.split('::').map((part) => part.trim()) : [pathNode.text];
    const args = attribute.childForFieldName('arguments');
    // rustc passes a tool attribute's `( ... )` on as tokens, doc comments included, and parses the rest.
    const toolTokens = path.length > 1 && TOOL_NAMESPACES.has(path[0]) ? args : undefined;
    rejectDocComments(
      node
        .descendantsOfType(['line_comment', 'block_comment'])
        .filter(
          (comment) =>
            !toolTokens || comment.startIndex < toolTokens.startIndex || comment.endIndex > toolTokens.endIndex
        )
    );
    if (path.length > 1) {
      if (TOOL_NAMESPACES.has(path[0])) return true;
      syntaxError(span, `属性 #[${path.join('::')}] が見つかりません。`);
    }
    const [name] = path;
    switch (name) {
      case 'derive': {
        this.derive(node, args, attrs);
        return true;
      }
      case 'cfg': {
        if (!args) syntaxError(span, '#[cfg] には条件を書いてください（#[cfg(test)] など）。');
        return this.condition(cfgTokens(args), span);
      }
      case 'cfg_attr': {
        return this.cfgAttr(args, attrs, span);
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
        this.readLintLevel(node, name, args);
        return true;
      }
      case 'inline': {
        attrs.isInline = true;
        return true;
      }
      case 'feature': {
        return syntaxError(span, '#![feature] は、安定版の Rust では使えません（E0554）。');
      }
      default: {
        if (Object.hasOwn(UNAVAILABLE_ATTRIBUTES, name)) unavailable(span, UNAVAILABLE_ATTRIBUTES[name]);
        if (UNSAFE_ATTRIBUTES.has(name)) {
          syntaxError(span, `#[${name}] は unsafe な属性なので、#[unsafe(${name})] と書いてください。`);
        }
        if (INERT_ATTRIBUTES.has(name)) return true;
        return syntaxError(span, `属性 #[${name}] が見つかりません。`);
      }
    }
  }

  /** Records where a lint attribute sets `unsafe_code`, which this interpreter checks; it leaves other lints be. */
  private readLintLevel(node: Node, level: string, args: Node | null): void {
    const lints = argumentNodes(args?.namedChildren ?? []).map((part) => part.text);
    if (!lints.includes('unsafe_code')) return;
    const scope = lintScope(node);
    const forbidden = this.unsafeCodeLevels.some(
      (outer) => outer.forbidden && outer.start <= scope.start && scope.end <= outer.end
    );
    if (forbidden && level !== 'deny' && level !== 'forbid') {
      syntaxError(
        this.span(node),
        `#[${level}(unsafe_code)] は、その外側の forbid(unsafe_code) と矛盾します（E0453）。`
      );
    }
    this.unsafeCodeLevels.push({
      ...scope,
      denied: level === 'deny' || level === 'forbid',
      forbidden: level === 'forbid',
    });
  }

  private derive(node: Node, args: Node | null, attrs: Attributes): void {
    if (!args) unavailable(this.span(node), `属性（${node.text}）`);
    for (const token of argumentNodes(args.namedChildren)) {
      if (token.type !== 'identifier') unavailable(this.span(token), `#[derive] の中の ${token.text}`);
      if (!DERIVABLE.has(token.text)) unavailable(this.span(token), `#[derive(${token.text})]`);
      attrs.derives.push({ name: token.text, span: this.span(token) });
    }
  }

  private cfgAttr(args: Node | null, attrs: Attributes, span: Span): boolean {
    const tokens = args ? cfgTokens(args) : [];
    const comma = topLevelComma(tokens);
    if (comma === -1) syntaxError(span, '#[cfg_attr] には、条件と属性を書いてください。');
    if (!this.condition(tokens.slice(0, comma), span)) return true;
    // Each attribute after the condition applies, as its own `#[...]` (`#[cfg_attr(test, derive(Debug), allow(x))]`).
    for (const part of splitTopLevel(tokens.slice(comma + 1))) {
      const text = args!.text.slice(
        part[0].startIndex - args!.startIndex,
        (part.at(-1) as Node).endIndex - args!.startIndex
      );
      for (const attribute of this.reparseAttributes(`#[${text}]`)) {
        if (!this.apply(attribute, attrs)) return false;
      }
    }
    return true;
  }

  cfgMacro(tree: Node, span: Span): boolean {
    return this.condition(cfgTokens(tree), span);
  }

  /** Evaluates a `cfg` predicate as rustc does for a debug build without tests or features. */
  private condition(tokens: Node[], span: Span): boolean {
    const [head, second, third] = tokens;
    if (head?.type === 'boolean_literal' && tokens.length === 1) return head.text === 'true';
    if (head?.type !== 'identifier') syntaxError(span, '#[cfg] の条件の書き方に誤りがあります。');
    const name = head.text;
    if (TARGET_OPTIONS.has(name)) unavailable(span, `OS や CPU によって変わる条件（cfg(${name})）`);
    if (UNSTABLE_CFGS.has(name)) syntaxError(span, `cfg(${name}) は、不安定な機能なので使えません（E0658）。`);
    if (second?.type === 'token_tree') return this.combined(name, splitTopLevel(cfgTokens(second)), span);
    if (second?.type === '=') {
      if (third?.type !== 'string_literal') syntaxError(span, 'cfg の条件の値は文字列で書いてください。');
      return false;
    }
    return name === 'debug_assertions';
  }

  private combined(name: string, parts: Node[][], span: Span): boolean {
    if (name === 'not') {
      if (parts.length !== 1) syntaxError(span, 'cfg の not には、条件を1つ書いてください。');
      return !this.condition(parts[0], span);
    }
    if (name === 'all') return parts.every((part) => this.condition(part, span));
    if (name === 'any') return parts.some((part) => this.condition(part, span));
    return syntaxError(span, `cfg の条件 ${name}(...) はありません。`);
  }
}

function cfgTokens(tree: Node): Node[] {
  return argumentNodes(tree.children.slice(1, -1));
}

function topLevelComma(tokens: Node[]): number {
  return tokens.findIndex((token) => token.type === ',');
}

function splitTopLevel(tokens: Node[]): Node[][] {
  const parts: Node[][] = [[]];
  for (const token of tokens) {
    if (token.type === ',') parts.push([]);
    else parts.at(-1)!.push(token);
  }
  return parts.filter((part) => part.length > 0);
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
function isDocComment(node: Node): boolean {
  if (node.type === 'line_comment') return /^\/\/[/!](?!\/)/.test(node.text);
  return node.type === 'block_comment' && /^\/\*[*!](?![*/])/.test(node.text);
}
