import type { Node } from '@willbooster/web-tree-sitter';
import { eastAsianWidth } from 'get-east-asian-width';

import { CompileError, diagnosticIndex } from '../interpreter/diagnostics';
import type { ExecutionBudget } from '../interpreter/limits';
import type { Attributes, Block, Expr, Item, PathAst, Pattern, Span, TypeAst } from './ast';
import { AttributeReader } from './convertAttributes';
import { ExpansionRows } from './macroExpansions';
import { MacroNames } from './macroNames';

/** Reparses the tokens of a macro's arguments as Rust code, keeping their rows and columns. */
export type Reparse = (text: string, convert: (root: Node) => unknown, mode?: 'probe') => unknown;

export function unavailable(span: Span, what: string): never {
  syntaxError(span, `${what}は、この採点環境では使えません。`);
}

export function syntaxError(span: Span, message: string): never {
  throw new CompileError([{ row: span.errorRow ?? span.row, message }]);
}

export abstract class SyntaxConverter {
  protected readonly expansionRows = new ExpansionRows();
  private readonly columns = new Map<number, SourceColumns>();
  /** The names of the modules around the code being converted, which `module_path!` gives. */
  protected readonly modulePath: string[] = [];
  protected readonly attributes = new AttributeReader(
    (node) => this.span(node),
    (text, first) => this.reparseAttribute(text, first)
  );

  constructor(
    source: string,
    protected readonly reparse: Reparse,
    /** Whether the source is the standard library's declarations, which may leave out bodies and values. */
    protected readonly isStd = false,
    protected readonly budget?: ExecutionBudget,
    protected readonly macroNames = new MacroNames(source)
  ) {
    for (const [row, line] of source.split('\n').entries()) {
      if (/[\t\u0080-\uFFFF]/.test(line)) this.columns.set(row, measureColumns(line));
    }
  }

  abstract expr(node: Node): Expr;
  abstract pattern(node: Node): Pattern;
  abstract block(node: Node): Block;
  /** A block whose `macro_rules!` definitions stay in scope after it. */
  protected abstract blockIn(node: Node): Block;
  abstract type(node: Node): TypeAst;
  abstract typePath(node: Node): PathAst;
  abstract exprPath(node: Node): PathAst;
  protected abstract typeArgs(node: Node, allowBindings?: boolean): TypeAst[];
  protected abstract item(node: Node, attrs?: Attributes): Item | undefined;

  span(node: Node): Span {
    const { row, column } = node.startPosition;
    const columns = this.columns.get(row);
    if (!columns) return { row, col: column + 1 };
    return { row, col: columns.scalars[column] + 1, displayCol: columns.display[column] + 1 };
  }

  private reparseAttribute(text: string, first: Node): Node[] {
    const at = this.span(first);
    const row = at.errorRow ?? at.row;
    const placing = '\n'.repeat(row) + ' '.repeat(Math.max(0, first.startPosition.column - 2));
    const tokenOffset = placing.length + 2;
    try {
      return this.reparse(
        `${placing}${text}\nstruct CfgAttr;`,
        this.expansionRows.convertingFrom(first, attributeItems, tokenOffset)
      ) as Node[];
    } catch (error) {
      if (!(error instanceof CompileError)) throw error;
      throw new CompileError(
        error.diagnostics.map((diagnostic) => {
          const offset = (diagnosticIndex(diagnostic) ?? -1) - tokenOffset;
          const original =
            offset >= 0 && offset < text.length - 3
              ? this.expansionRows.row(first, first.startIndex + offset)
              : undefined;
          return { ...diagnostic, row: original ?? diagnostic.row };
        })
      );
    }
  }

  protected onlyChild(node: Node): Node {
    const child = node.namedChildren.find((c) => !isComment(c));
    if (!child) syntaxError(this.span(node), '書き方に誤りがあります。');
    return child;
  }

  protected writtenIdentifier(node: Node): string {
    return this.macroNames.written(this.identifier(node));
  }

  protected identifier(node: Node): string {
    const { text } = node;
    if (!text.startsWith('r#')) {
      checkNotReserved(text, this.span(node));
      return text;
    }
    const name = text.slice(2);
    if (['self', 'Self', 'super', 'crate', '_'].includes(name)) {
      syntaxError(this.span(node), `${text} は名前に使えません。`);
    }
    return name;
  }

  /**
   * The children of a list whose elements outer attributes may precede (fields, variants, parameters), each with its
   * attributes, leaving out the elements that `#[cfg]` removes.
   */
  protected withAttributes(children: Node[], on: 'variant' | 'other' = 'other'): { node: Node; attrs: Attributes }[] {
    const result: { node: Node; attrs: Attributes }[] = [];
    let pending: Node[] = [];
    for (const child of children) {
      if (isComment(child)) continue;
      if (child.type === 'attribute_item') {
        pending.push(child);
        continue;
      }
      const attrs = this.attributes.read(pending, on);
      pending = [];
      if (attrs) result.push({ node: child, attrs });
    }
    return result;
  }

  protected label(node: Node): string | undefined {
    const label = node.namedChildren.find((child) => child.type === 'label');
    return label?.text.slice(1);
  }

  protected field(node: Node, name: string): Node {
    const child = node.childForFieldName(name);
    if (!child) syntaxError(this.span(node), '書き方に誤りがあります。');
    return child;
  }
}

interface SourceColumns {
  scalars: Uint32Array;
  display: Uint32Array;
}

function measureColumns(line: string): SourceColumns {
  const scalars = new Uint32Array(line.length + 1);
  const display = new Uint32Array(line.length + 1);
  let offset = 0;
  let count = 0;
  let width = 0;
  for (const char of line) {
    offset += char.length;
    scalars[offset] = ++count;
    width += displayWidth(char);
    display[offset] = width;
  }
  return { scalars, display };
}

// rustc makes bidi controls visible and counts each scalar using unicode-width's non-CJK rules.
const VISIBLE_CONTROLS = /[\u202A-\u202E\u2066-\u2069]/u;
const ZERO_WIDTH =
  /[\p{Default_Ignorable_Code_Point}\p{Grapheme_Extend}\u0605\u070F\u0890-\u0891\u08E2\u0D4E\u1160-\u11FF\uA8FA\uD7B0-\uD7C6\uD7CB-\uD7FB\u{111C2}-\u{111C3}\u{113D1}\u{1193F}\u{11941}\u{11A84}-\u{11A89}\u{11D46}\u{11F02}]/u;

function displayWidth(char: string): number {
  if (char === '\t') return 4;
  if (char === '\u17D8') return 3;
  if (char === '\u115F' || char === '\u17A4') return 2;
  if (char === '\u2D7F' || VISIBLE_CONTROLS.test(char)) return 1;
  if (ZERO_WIDTH.test(char)) return 0;
  return eastAsianWidth(char.codePointAt(0)!);
}

/** Words that edition 2024 reserves, which tree-sitter's grammar still reads as names. */
const RESERVED_WORDS = new Set([
  'abstract',
  'async',
  'await',
  'become',
  'box',
  'do',
  'dyn',
  'final',
  'gen',
  'macro',
  'override',
  'priv',
  'try',
  'typeof',
  'unsized',
  'virtual',
  'yield',
]);

function checkNotReserved(name: string, span: Span): void {
  if (RESERVED_WORDS.has(name))
    syntaxError(span, `${name} は予約語なので、名前に使えません（r#${name} と書くか、名前を変えてください）。`);
}

export function isComment(node: Node): boolean {
  const type = node.type;
  if (type === 'line_comment' || type === 'block_comment') return true;
  if (type !== 'attribute_item' && type !== 'inner_attribute_item') return false;
  // An attribute with a comment before its path (`#[/// d allow(x)]`) is an attribute, not a comment.
  if (node.namedChildren.some((child) => child.type === 'attribute')) return false;
  const comment = node.firstNamedChild;
  return comment !== null && (comment.type === 'line_comment' || comment.type === 'block_comment');
}

/**
 * Splits an `attributed_declaration` or `attributed_expression` into the attributes and what they are on, which is the
 * node itself when it has none.
 */
export function splitAttributes(node: Node): { attributes: Node[]; target: Node | undefined } {
  if (node.type !== 'attributed_declaration' && node.type !== 'attributed_expression') {
    return { attributes: [], target: node };
  }
  const parts = node.namedChildren.filter((part) => !isComment(part));
  const attributes = parts.filter((part) => part.type === 'attribute_item');
  const target = parts.find((part) => part.type !== 'attribute_item');
  const inner = target ? splitAttributes(target) : { attributes: [], target: undefined };
  return { attributes: [...attributes, ...inner.attributes], target: inner.target };
}

function attributeItems(root: Node): Node[] {
  return root.namedChildren.flatMap((child) =>
    child.type === 'attributed_declaration' ? child.namedChildren.filter((part) => part.type === 'attribute_item') : []
  );
}
