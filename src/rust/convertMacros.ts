import type { Node } from '@willbooster/web-tree-sitter';

import { CompileError } from '../interpreter/diagnostics';
import type { Block, Condition, Expr, FormatArgs, Item, MacroCall, MatchArm, Pattern, Span, TypeAst } from './ast';
import { PatternConverter } from './convertPatterns';
import { isComment, splitAttributes, syntaxError, unavailable } from './convertSyntax';
import { parseFormatString } from './formatString';
import { parseRawStringLiteral, parseStringLiteral } from './literals';
import {
  checkFragment,
  expressionExpansion,
  firstExpression,
  macroInvocationOf,
  missingMacro,
  userMacroName,
} from './macroChecks';
import { ExpansionRows, expansionText } from './macroExpansions';
import { expand, MacroError, type MacroRule, parseParts, tokensOf } from './macroRules';
import { concatPiece, fragmentLiteral, stringifyInput, tokenText } from './macroText';
import { isStdMacroPath } from './stdNames';

const MAX_MACRO_DEPTH = 128;

/** Converts macro invocations, whose arguments it reparses as Rust code. */
export abstract class MacroConverter extends PatternConverter {
  /** The `macro_rules!` macros defined so far, which later code may invoke, by name. */
  private userMacros = new Map<string, MacroRule[]>();
  /** The macros `#[macro_export]` puts at the crate's root, where any later code may invoke them. */
  private readonly exportedMacros = new Map<string, MacroRule[]>();
  /** How deep the expansion being converted is, and how many expansions the program has made. */
  private readonly macros = { depth: 0, expansions: 0 };

  private stdMacroAliases = new Map<string, string>();

  protected collectMacroImports(scope: Node): void {
    for (const child of scope.namedChildren) {
      const { attributes, target } = splitAttributes(child);
      if (target?.type !== 'use_declaration' || !this.attributes.read(attributes, 'item')) continue;
      const item = this.item(target);
      if (item?.kind !== 'use') continue;
      for (const { alias, path } of item.entries) {
        if (alias && isStdMacroPath(path)) this.stdMacroAliases.set(alias, path.at(-1) as string);
      }
    }
  }

  /**
   * Runs the conversion of a module or a block, after which the macros defined in it are out of scope, as rustc scopes
   * `macro_rules!` by the text that contains it; `#[macro_use]` on a module keeps them.
   */
  protected inMacroScope<T>(node: Node, run: () => T, macroUse = false): T {
    const outer = this.userMacros;
    const aliases = this.stdMacroAliases;
    const body = node.childForFieldName('body');
    this.stdMacroAliases = new Map(body ? [] : aliases);
    if (!macroUse) this.userMacros = new Map(outer);
    try {
      this.collectMacroImports(body ?? node);
      return run();
    } finally {
      this.userMacros = outer;
      this.stdMacroAliases = aliases;
    }
  }

  protected defineMacro(node: Node, macroExport = false): void {
    const name = this.identifier(this.field(node, 'name'));
    const rules = node.namedChildren
      .filter((child) => child.type === 'macro_rule')
      .map((rule) => {
        try {
          return {
            matcher: parseParts(tokensOf(this.field(rule, 'left')), true),
            transcriber: parseParts(
              tokensOf(this.field(rule, 'right'), (token) => this.expansionRows.tokenOrigin(token, this.span(token))),
              false
            ),
          };
        } catch (error) {
          if (error instanceof MacroError) syntaxError(this.span(rule), error.message);
          throw error;
        }
      });
    if (macroExport) this.exportedMacros.set(name, rules);
    this.userMacros.set(name, rules);
  }

  protected isUserMacro(node: Node): boolean {
    const path = this.field(node, 'macro').text;
    const name = userMacroName(path);
    if (path === name) return this.unqualifiedMacro(name) !== undefined;
    return this.userMacros.has(name) || this.exportedMacros.has(name);
  }

  private unqualifiedMacro(name: string): MacroRule[] | undefined {
    return this.userMacros.get(name) ?? (this.modulePath.length === 0 ? this.exportedMacros.get(name) : undefined);
  }

  /**
   * The outermost macro invocation whose expansion is being converted: `column!` gives its column, and a panic in the
   * expansion reports its place, as rustc reports the place that caused the expansion.
   */
  private expansionSite: Span | undefined;
  private readonly expansionRows = new ExpansionRows();

  override span(node: Node): Span {
    const span = super.span(node);
    const site = this.expansionSite;
    return site ? { ...span, displayCol: site.displayCol ?? site.col, errorRow: this.expansionRows.row(node) } : span;
  }

  /**
   * Expands an invocation of a `macro_rules!` macro and converts the code it makes with `convert`, which gets the
   * syntax tree of `wrap(code)`: the expansion stands on the invocation's row, and its tokens' compile errors name the
   * rows where the program has them.
   */
  protected expandUserMacro<T>(node: Node, wrap: (code: string) => string, convert: (root: Node) => T): T {
    const span = this.span(node);
    const path = this.field(node, 'macro').text;
    const name = userMacroName(path);
    const atRoot = this.modulePath.length === 0;
    if (path !== name && !(this.exportedMacros.has(name) && (atRoot || path.startsWith('crate::')))) {
      syntaxError(
        span,
        `マクロ ${path}! が見つかりません（パスで呼び出せるのは、#[macro_export] でクレートのルートに置いたマクロだけです）。`
      );
    }
    const tree = node.namedChildren.find((child) => child.type === 'token_tree');
    const rules =
      (name === path ? this.unqualifiedMacro(name) : this.exportedMacros.get(name)) ?? missingMacro(path, span);
    if (this.macros.depth >= MAX_MACRO_DEPTH)
      syntaxError(span, `マクロ ${name}! の展開が深すぎます（再帰の上限を超えました）。`);
    const number = ++this.macros.expansions;
    let expansion: ReturnType<typeof expansionText>;
    try {
      expansion = expansionText(
        expand(rules, tree ? tokensOf(tree, (token) => this.expansionRows.tokenOrigin(token, this.span(token))) : [], {
          name,
          alias: (local) => this.macroNames.alias(local, number),
          check: (fragment, tokens) => checkFragment(this.reparse, fragment, tokens),
          budget: this.budget,
        }),
        this.budget
      );
    } catch (error) {
      if (error instanceof MacroError) syntaxError(span, error.message);
      throw error;
    }
    this.macros.depth++;
    const enclosing = this.expansionSite;
    this.expansionSite ??= span;
    try {
      return this.reparse(
        `${'\n'.repeat(span.row)}${wrap(expansion.code)}`,
        this.expansionRows.converting(expansion.places, span, wrap, convert)
      ) as T;
    } finally {
      this.macros.depth--;
      this.expansionSite = enclosing;
    }
  }

  /** A user macro in an expression's place, which must make one expression (`{ ... }` for statements). */
  protected userMacroExpr(node: Node): Expr {
    return this.expandUserMacro(
      node,
      (code) => expressionExpansion(code, this.span(node)),
      (root) => this.singleExpression(this.macroBody(root, node), node).tail!
    );
  }

  /** The expansion of a macro in an expression's place, which rustc parses as one expression. */
  private singleExpression(block: Block, node: Node): Block {
    if (block.stmts.length > 0 || block.items.length > 0 || !block.tail) {
      syntaxError(this.span(node), 'このマクロは式になりません（式の場所のマクロは、1つの式に展開してください）。');
    }
    return block;
  }

  /**
   * A user macro in a statement's place, whose statements and items join the block around it. rustc reads an
   * invocation that ends a block without a `;` as the block's value, unless it is in braces.
   */
  protected userMacroStatements(node: Node, endsBlock: boolean): Block {
    const asExpression = endsBlock && node.namedChildren.find((child) => child.type === 'token_tree')?.text[0] !== '{';
    return this.expandUserMacro(
      node,
      (code) => (asExpression ? expressionExpansion(code, this.span(node)) : `fn macro_expansion() { ${code} }`),
      (root) => (asExpression ? this.singleExpression(this.macroBody(root, node), node) : this.macroBody(root, node))
    );
  }

  private macroBody(root: Node, node: Node): Block {
    const fn = root.namedChildren.find((child) => child.type === 'function_item');
    const body = fn?.childForFieldName('body');
    if (!body) syntaxError(this.span(node), 'マクロの展開の書き方に誤りがあります。');
    // The wrapper block is not the caller's text, so the macros the expansion defines stay in the caller's scope.
    return this.blockIn(body);
  }

  /** A user macro in an item's place, whose items join the module around it. */
  protected userMacroItems(node: Node): Item[] {
    return this.expandUserMacro(
      node,
      (code) => code,
      (root) =>
        root.namedChildren.flatMap((child) => {
          if (isComment(child)) return [];
          if (
            (child.type === 'expression_statement' && macroInvocationOf(child) === undefined) ||
            child.type === 'let_declaration'
          ) {
            syntaxError(this.span(node), 'このマクロは項目になりません（関数の外では、項目に展開してください）。');
          }
          return this.itemsOf(child);
        })
    );
  }

  protected itemsOf(node: Node): Item[] {
    const invocation = node.type === 'expression_statement' ? macroInvocationOf(node) : node;
    if (invocation?.type === 'macro_invocation' && this.isUserMacro(invocation)) return this.userMacroItems(invocation);
    const item = this.item(node);
    return item ? [item] : [];
  }

  protected userMacroType(node: Node): TypeAst {
    return this.expandUserMacro(
      node,
      (code) => `type MacroExpansion = ${code};`,
      (root) => this.type(this.field(root.namedChildren.find((child) => child.type === 'type_item') as Node, 'type'))
    );
  }

  protected userMacroPattern(node: Node): Pattern {
    return this.expandUserMacro(
      node,
      (code) => `fn macro_expansion() { match x { ${code} => {} } }`,
      (root) => {
        const arm = root.descendantsOfType('match_arm')[0];
        const pattern = arm && this.field(arm, 'pattern').namedChildren.find((child) => !isComment(child));
        if (!pattern) syntaxError(this.span(node), 'このマクロはパターンになりません。');
        return this.pattern(pattern);
      }
    );
  }
  protected macro(node: Node): MacroCall {
    const span = this.span(node);
    const name = this.builtinMacroName(node);
    const tree = node.namedChildren.find((child) => child.type === 'token_tree');
    if (!tree) syntaxError(span, `${name}! の引数が足りません。`);
    return this.macroCall(name, tree, span);
  }

  private builtinMacroName(node: Node): string {
    const path = this.field(node, 'macro').text.replace(/^r#/, '');
    return this.stdMacroAliases.get(path) ?? path.replace(/^(?:::)?(?:std|core|alloc)::/, '');
  }

  // code-gauge-allow functionNcss -- One case per macro.
  protected literalMacro(node: Node): Expr | undefined {
    const span = this.span(node);
    const name = this.builtinMacroName(node);
    const tree = node.namedChildren.find((child) => child.type === 'token_tree');
    switch (name) {
      case 'cfg': {
        if (!tree) syntaxError(span, 'cfg! には条件を書いてください。');
        return { kind: 'bool', value: this.attributes.cfgMacro(tree, span), span };
      }
      case 'pin':
      case 'pin::pin': {
        return this.pinMacro(tree, span);
      }
      case 'matches': {
        return tree && this.guardedMatches(tree, span);
      }
      case 'line': {
        return { kind: 'int', value: BigInt(span.row + 1), suffix: 'u32', span };
      }
      case 'column': {
        // In a macro's expansion, rustc gives the column of the outermost invocation, as `line!` its row.
        return { kind: 'int', value: BigInt(this.expansionSite?.col ?? span.col), suffix: 'u32', span };
      }
      case 'file': {
        return { kind: 'str', value: 'src/main.rs', span };
      }
      case 'module_path': {
        return { kind: 'str', value: ['main', ...this.modulePath].join('::'), span };
      }
      case 'stringify': {
        return { kind: 'str', value: stringifyInput(tree, this.macroNames, !!this.expansionSite, this.budget), span };
      }
      case 'concat': {
        return { kind: 'str', value: this.concatMacro(tree), span };
      }
      case 'compile_error': {
        const [message] = tree ? this.macroArgs(tree) : [];
        return syntaxError(span, this.compileErrorText(message) ?? 'compile_error! には、文字列を書いてください。');
      }
      case 'include':
      case 'include_str':
      case 'include_bytes': {
        return unavailable(span, `別のファイルを読み込むマクロ ${name}!`);
      }
      case 'env':
      case 'option_env': {
        return unavailable(span, `コンパイルするときの環境変数を読むマクロ ${name}!`);
      }
      case 'asm':
      case 'global_asm':
      case 'naked_asm': {
        return unavailable(span, `CPU によって結果が変わるインラインアセンブリ（${name}!）`);
      }
      case 'concat_idents':
      case 'log_syntax':
      case 'trace_macros':
      case 'format_args_nl':
      case 'concat_bytes': {
        return syntaxError(span, `${name}! は、不安定な機能なので使えません（E0658）。`);
      }
      case 'try': {
        return syntaxError(span, 'try は予約語なので、try! は使えません（? 演算子を使ってください）。');
      }
      default: {
        return undefined;
      }
    }
  }

  /** The message `compile_error!` reports: a string, a raw string, or what `concat!(..)` makes of its arguments. */
  private compileErrorText(message: Node | undefined): string | undefined {
    if (message?.type === 'string_literal') return parseStringLiteral(message.text);
    if (message?.type === 'raw_string_literal') return parseRawStringLiteral(message.text)?.body;
    const name = message?.type === 'macro_invocation' ? message.childForFieldName('macro')?.text : undefined;
    if (name !== 'concat') return undefined;
    return this.concatMacro(message?.namedChildren.find((child) => child.type === 'token_tree'));
  }

  private concatMacro(tree: Node | undefined): string {
    let text = '';
    for (const arg of tree ? this.macroArgs(tree) : []) {
      const piece = concatPiece(this.expr(arg), arg.text);
      if (piece === undefined) syntaxError(this.span(arg), 'concat! には、リテラルだけを書いてください。');
      text += piece;
    }
    return text;
  }

  // code-gauge-allow functionNcss -- One case per macro.
  private macroCall(name: string, tree: Node, span: Span): MacroCall {
    switch (name) {
      case 'println':
      case 'print':
      case 'eprintln':
      case 'eprint': {
        return this.printMacro(name, tree, span);
      }
      case 'format': {
        const args = this.macroArgs(tree);
        if (args.length === 0) syntaxError(span, 'format! には、書式の文字列が要ります。');
        return { kind: 'format', format: this.formatArgs(args, span, name) };
      }
      case 'write':
      case 'writeln': {
        return this.writeMacro(name, tree, span);
      }
      case 'panic':
      case 'unreachable':
      case 'todo':
      case 'unimplemented': {
        const args = this.macroArgs(tree);
        return { kind: 'panic', name, format: this.optionalFormatArgs(args, span, name) };
      }
      case 'assert':
      case 'debug_assert': {
        return this.assertMacro(name, tree, span);
      }
      case 'assert_eq':
      case 'assert_ne':
      case 'debug_assert_eq':
      case 'debug_assert_ne': {
        return this.assertEqMacro(name, tree, span);
      }
      case 'vec': {
        return this.vecMacro(tree, span);
      }
      case 'matches': {
        return this.matchesMacro(tree, span);
      }
      case 'dbg': {
        const args = this.macroArgs(tree);
        return {
          kind: 'dbg',
          args: args.map((arg) => this.expr(arg)),
          texts: args.map((arg) => tokenText([arg], this.macroNames)),
        };
      }
      default: {
        return missingMacro(name, span);
      }
    }
  }

  private printMacro(name: string, tree: Node, span: Span): MacroCall {
    const args = this.macroArgs(tree);
    const newline = name.endsWith('ln');
    const stream = name.startsWith('e') ? 'stderr' : 'stdout';
    if (args.length === 0) {
      if (!newline) syntaxError(span, `${name}! には、書式の文字列が要ります。`);
      return { kind: 'print', stream, newline, format: undefined };
    }
    return { kind: 'print', stream, newline, format: this.formatArgs(args, span, name) };
  }

  private writeMacro(name: string, tree: Node, span: Span): MacroCall {
    const args = this.macroArgs(tree);
    if (args.length === 0) syntaxError(span, `${name}! には、書き込む先が要ります。`);
    const [target, ...rest] = args;
    if (rest.length === 0 && name === 'write') syntaxError(span, 'write! には、書式の文字列が要ります。');
    return {
      kind: 'write',
      target: this.expr(target),
      newline: name === 'writeln',
      format: this.optionalFormatArgs(rest, span, name),
    };
  }

  private assertMacro(name: string, tree: Node, span: Span): MacroCall {
    const args = this.macroArgs(tree);
    if (args.length === 0) syntaxError(span, `${name}! には、条件が要ります。`);
    const [cond, ...rest] = args;
    return {
      kind: 'assert',
      cond: this.expr(cond),
      text: tokenText([cond], this.macroNames, true),
      format: this.optionalFormatArgs(rest, span, name),
    };
  }

  private assertEqMacro(name: string, tree: Node, span: Span): MacroCall {
    const args = this.macroArgs(tree);
    if (args.length < 2) syntaxError(span, `${name}! には、比べる2つの値が要ります。`);
    const [left, right, ...rest] = args;
    return {
      kind: 'assertEq',
      equal: name.endsWith('eq'),
      left: this.expr(left),
      right: this.expr(right),
      format: this.optionalFormatArgs(rest, span, name),
    };
  }

  /** The comma-separated arguments of a macro, reparsed as expressions at their places in the source. */
  protected macroArgs(tree: Node): Node[] {
    const open = tree.text[0];
    if (open !== '(' && open !== '[' && open !== '{') syntaxError(this.span(tree), '書き方に誤りがあります。');
    const inner = tree.text.slice(1, -1);
    const prefix = this.prefixFor(tree);
    return this.reparse(
      `${prefix}(${inner}${inner.trim() === '' || inner.trimEnd().endsWith(',') ? '' : ','});`,
      this.expansionRows.convertingFrom(tree, (root) => {
        const expression = firstExpression(root);
        if (!expression) return [];
        if (expression.type === 'unit_expression') return [];
        if (expression.type === 'tuple_expression') return expression.namedChildren.filter((c) => !isComment(c));
        if (expression.type === 'parenthesized_expression') return [this.onlyChild(expression)];
        syntaxError(this.span(tree), '書き方に誤りがあります。');
      })
    ) as Node[];
  }

  /** Spaces and newlines that place reparsed text where the token tree starts. */
  private prefixFor(tree: Node): string {
    const { row, column } = tree.startPosition;
    return '\n'.repeat(row) + ' '.repeat(column);
  }

  private vecMacro(tree: Node, span: Span): MacroCall {
    const inner = tree.text.slice(1, -1);
    return this.reparse(
      `${this.prefixFor(tree)}[${inner}];`,
      this.expansionRows.convertingFrom(tree, (root): MacroCall => {
        const array = firstExpression(root);
        if (array?.type !== 'array_expression') syntaxError(span, 'vec! の書き方に誤りがあります。');
        const expr = this.expr(array);
        if (expr.kind === 'arrayRepeat') return { kind: 'vecRepeat', value: expr.value, count: expr.count };
        if (expr.kind !== 'array') syntaxError(span, 'vec! の書き方に誤りがあります。');
        return { kind: 'vec', elems: expr.elems };
      })
    ) as MacroCall;
  }

  /** `pin!(value)`, which pins the value in a place of its own that lives as long as the reference to it. */
  private pinMacro(tree: Node | undefined, span: Span): Expr {
    const args = tree ? this.macroArgs(tree) : [];
    if (args.length !== 1) syntaxError(span, 'pin! には値を1つ書いてください。');
    const segments = ['std', 'pin', 'pin_value'].map((part) => ({
      name: part,
      args: undefined,
      span,
      internal: true as const,
    }));
    const storage: Block = { kind: 'block', stmts: [], items: [], tail: this.expr(args[0]), endRow: span.row, span };
    const borrow: Expr = { kind: 'ref', mutable: true, operand: storage, span };
    return { kind: 'call', callee: { kind: 'path', path: { segments, span }, span }, args: [borrow], span };
  }

  /** `matches!(v, p if g)` as the `match` it expands to; undefined without a guard, which the `matches` call takes. */
  private guardedMatches(tree: Node, span: Span): Expr | undefined {
    const { value, pattern, guard } = this.matchesParts(tree, span);
    if (!guard) return undefined;
    const arms: MatchArm[] = [
      { pattern, guard, body: { kind: 'bool', value: true, span }, span },
      { pattern: { kind: 'wild', span }, guard: undefined, body: { kind: 'bool', value: false, span }, span },
    ];
    return { kind: 'match', scrutinee: value, arms, endRow: span.row, span };
  }

  private matchesMacro(tree: Node, span: Span): MacroCall {
    const { value, pattern } = this.matchesParts(tree, span);
    return { kind: 'matches', value, pattern };
  }

  private matchesParts(tree: Node, span: Span): { value: Expr; pattern: Pattern; guard: Condition[] | undefined } {
    const tokens = tree.children.slice(1, -1).filter((child) => !isComment(child));
    const last = tokens.at(-1);
    const end = last?.type === ',' ? last.startIndex - tree.startIndex : tree.text.length - 1;
    const { comma, expression } = this.matchValue(tree, tokens, end, span);
    const value = this.expr(expression);
    const patternText = tree.text.slice(comma + 1, end);
    const pattern = this.reparse(`${this.matchHeadBefore(tree, comma + 1)}${patternText}\n => {} } }`, (root) => {
      const arm = root.descendantsOfType('match_arm')[0];
      if (!arm) syntaxError(span, 'matches! の書き方に誤りがあります。');
      const matchPattern = this.field(arm, 'pattern');
      const condition = matchPattern.childForFieldName('condition');
      const patternNode = matchPattern.namedChildren.find((child) => !isComment(child) && child.id !== condition?.id);
      return {
        pattern: patternNode ? this.pattern(patternNode) : ({ kind: 'wild', span } as Pattern),
        guard: condition ? [{ kind: 'expr', expr: this.expr(condition) }] : undefined,
      };
    }) as { pattern: Pattern; guard: Condition[] | undefined };
    return { value, ...pattern };
  }

  /**
   * The start of a `match` to reparse a pattern in, which leaves the pattern where it is in the source so that errors
   * in any part of it are reported there: on the line above it when there is one.
   */
  private matchHeadBefore(tree: Node, offset: number): string {
    const before = tree.text.slice(0, offset);
    const lineStart = before.lastIndexOf('\n') + 1;
    const row = tree.startPosition.row + (before.match(/\n/g)?.length ?? 0);
    const column = lineStart === 0 ? tree.startPosition.column + offset : offset - lineStart;
    const head = 'fn f() { match x {';
    return row === 0 ? `${head} ` : `${'\n'.repeat(row - 1)}${head}\n${' '.repeat(column)}`;
  }

  private matchValue(tree: Node, tokens: Node[], end: number, span: Span): { comma: number; expression: Node } {
    const text = tree.text;
    const prefix = this.prefixFor(tree);
    for (const token of tokens) {
      const comma = token.startIndex - tree.startIndex;
      if (token.type !== ',' || comma >= end) continue;
      try {
        // A comma can still be inside a turbofish or a closure's parameters, which token trees leave ungrouped.
        const expression = this.reparse(
          `${prefix} ${text.slice(1, comma)};`,
          this.expansionRows.convertingFrom(tree, firstExpression)
        ) as Node | undefined;
        if (expression) return { comma, expression };
      } catch (error) {
        if (!(error instanceof CompileError)) throw error;
      }
    }
    return syntaxError(span, 'matches! には、値とパターンが要ります。');
  }

  private optionalFormatArgs(args: Node[], span: Span, macroName: string): FormatArgs | undefined {
    return args.length > 0 ? this.formatArgs(args, span, macroName) : undefined;
  }

  /** The format string and arguments of a formatting macro, with implicit named arguments (`{x}`) captured. */
  private formatArgs(args: Node[], span: Span, macroName: string): FormatArgs {
    const [written, ...rest] = args;
    const formatNode = fragmentLiteral(written);
    const text = this.formatString(formatNode, args.length, span, macroName);
    const positional: Expr[] = [];
    const named = new Map<string, number>();
    const exprs: Expr[] = [];
    for (const arg of rest) {
      if (arg.type === 'assignment_expression' && this.field(arg, 'left').type === 'identifier') {
        const name = this.identifier(this.field(arg, 'left'));
        if (named.has(name)) syntaxError(this.span(arg), `名前付きの引数 ${name} が2回あります。`);
        named.set(name, exprs.length);
        exprs.push(this.expr(this.field(arg, 'right')));
      } else {
        if (named.size > 0) syntaxError(this.span(arg), '名前のない引数は、名前付きの引数より前に書いてください。');
        positional.push(this.expr(arg));
        exprs.push(positional.at(-1) as Expr);
      }
    }
    // Named arguments follow the positional ones, and `{}` may take them in turn too.
    return parseFormatString(text, exprs, exprs.length, named, span, this.span(formatNode));
  }

  private formatString(formatNode: Node, argCount: number, span: Span, macroName: string): string {
    const literal = this.expansionRows.formatText(formatNode) ?? formatNode.text;
    if (formatNode.type === 'raw_string_literal') {
      const raw = parseRawStringLiteral(literal);
      if (raw && !raw.prefix) return raw.body;
    }
    // A macro that makes a string literal (`concat!("a", "{}")`, a program's own `wrap!("{}")`) gives the format string.
    if (formatNode.type === 'macro_invocation') {
      const made = this.expr(formatNode);
      if (made.kind === 'str') return made.value;
    }
    if (formatNode.type !== 'string_literal' || formatNode.text.startsWith('b')) {
      if (macroName === 'panic' && argCount === 1) {
        syntaxError(span, 'panic! の引数は、書式の文字列にしてください。');
      }
      syntaxError(this.span(formatNode), `${macroName}! の最初の引数は、書式の文字列（"..."）にしてください。`);
    }
    const text = parseStringLiteral(literal);
    if (text === undefined) syntaxError(this.span(formatNode), '文字列の書き方に誤りがあります。');
    return text;
  }
}
