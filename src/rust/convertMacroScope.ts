import type { Node } from '@willbooster/web-tree-sitter';

import type { UseItem, Visibility } from './ast';
import { PatternConverter } from './convertPatterns';
import { splitAttributes, syntaxError, unavailable } from './convertSyntax';
import { macroPath } from './macroChecks';
import { MacroError, type MacroRule, parseParts, tokensOf } from './macroRules';
import { isStdMacroPath, stdMacroNames } from './stdNames';

type MacroTarget = string | MacroRule[];

interface MacroImports {
  names: Map<string, MacroTarget>;
  rootGlob: boolean;
}

export abstract class MacroScopeConverter extends PatternConverter {
  /** The `macro_rules!` macros defined so far, which later code may invoke, by name. */
  private userMacros = new Map<string, MacroRule[]>();
  /** The macros `#[macro_export]` puts at the crate's root, where any later code may invoke them. */
  protected readonly exportedMacros = new Map<string, MacroRule[]>();

  private macroImports: MacroImports = { names: new Map(), rootGlob: false };
  private moduleImports = this.macroImports;
  private readonly predeclared = new Map<number, MacroRule[]>();

  protected collectMacroImports(scope: Node): void {
    for (const item of this.importDeclarations(scope)) this.registerMacroImports(item);
  }

  protected rejectMacroReexport(item: UseItem, depth: number): void {
    for (const { path, glob, span } of item.entries) {
      this.budget?.spend();
      const root = isRootPath(glob ? path : path.slice(0, -1), depth);
      const exported = glob ? this.exportedMacros.size > 0 : this.exportedMacros.has(path.at(-1)!);
      const standard = glob ? stdMacroNames(path) !== undefined : isStdMacroPath(path);
      if (standard || (root && exported))
        unavailable(span, `pub use によるマクロの再公開（${path.join('::')}${glob ? '::*' : ''}）`);
    }
  }

  protected checkImportedMacros(item: UseItem): UseItem {
    if (crossModule(item.vis)) {
      for (const { path, glob, span } of item.entries) {
        if (!glob && (this.importedMacro(path) || (path.length === 1 && this.userMacros.has(path[0]))))
          unavailable(span, `pub use によるマクロの再公開（${path.join('::')}）`);
      }
    }
    return item;
  }

  private *importDeclarations(scope: Node): Iterable<UseItem> {
    for (const child of scope.namedChildren) {
      this.budget?.spend();
      const { attributes, target } = splitAttributes(child);
      if (target?.type !== 'use_declaration' || !this.attributes.read(attributes, 'item')) continue;
      const item = this.item(target);
      if (item?.kind === 'use') yield item;
    }
  }

  private registerMacroImports(item: UseItem): void {
    for (const { alias, path, glob } of item.entries) {
      if (glob) {
        if (isRootPath(path, this.modulePath.length)) this.macroImports.rootGlob = true;
        continue;
      }
      const name = path.at(-1)!;
      const target = isStdMacroPath(path) ? name : this.exportedMacro(path);
      if (target) this.macroImports.names.set(alias ?? name, target);
    }
  }

  /**
   * Runs the conversion of a module or a block, after which the macros defined in it are out of scope, as rustc scopes
   * `macro_rules!` by the text that contains it; `#[macro_use]` on a module keeps them.
   */
  protected inMacroScope<T>(node: Node, run: () => T, macroUse = false): T {
    const outer = this.userMacros;
    const aliases = this.macroImports;
    const outerModule = this.moduleImports;
    const body = node.childForFieldName('body');
    this.macroImports = { names: new Map(body ? [] : aliases.names), rootGlob: !body && aliases.rootGlob };
    if (body) this.moduleImports = this.macroImports;
    if (!macroUse) this.userMacros = new Map(outer);
    try {
      this.collectMacroImports(body ?? node);
      return run();
    } finally {
      this.userMacros = outer;
      this.macroImports = aliases;
      this.moduleImports = outerModule;
    }
  }

  protected predeclareExport(node: Node): void {
    const rules = this.readMacroRules(node);
    this.predeclared.set(node.id, rules);
    this.exportMacro(this.identifier(this.field(node, 'name')), rules, node);
  }

  protected defineMacro(node: Node, macroExport = false): void {
    const name = this.identifier(this.field(node, 'name'));
    const rules = this.predeclared.get(node.id) ?? this.readMacroRules(node);
    if (macroExport) this.exportMacro(name, rules, node);
    this.userMacros.set(name, rules);
  }

  private exportMacro(name: string, rules: MacroRule[], node: Node): void {
    const previous = this.exportedMacros.get(name);
    if (previous && previous !== rules) syntaxError(this.span(node), `マクロ ${name} が2回定義されています（E0428）。`);
    this.exportedMacros.set(name, rules);
  }

  private readMacroRules(node: Node): MacroRule[] {
    return node.namedChildren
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
  }

  protected isUserMacro(node: Node): boolean {
    return this.userMacro(macroPath(this.field(node, 'macro'), this.budget)) !== undefined;
  }

  protected userMacro(path: string[]): MacroRule[] | undefined {
    const name = path.at(-1)!;
    if (path.length === 1) {
      const textual = this.userMacros.get(name);
      if (textual) return textual;
    }
    const imported = this.importedMacro(path);
    return typeof imported === 'string' ? undefined : imported;
  }

  protected importedMacro(path: string[]): MacroTarget | undefined {
    if (isStdMacroPath(path)) return path.at(-1);
    const imports =
      path.length === 1 ? this.macroImports : path.length === 2 && path[0] === 'self' ? this.moduleImports : undefined;
    const name = path.at(-1)!;
    return (
      imports?.names.get(name) ??
      (imports?.rootGlob ? this.exportedMacros.get(name) : undefined) ??
      this.exportedMacro(path)
    );
  }

  private exportedMacro(path: string[]): MacroRule[] | undefined {
    return isRootPath(path.slice(0, -1), this.modulePath.length) ? this.exportedMacros.get(path.at(-1)!) : undefined;
  }
}

function isRootPath(path: string[], depth: number): boolean {
  if (path[0] === 'crate') return path.length === 1;
  const parts = path[0] === 'self' ? path.slice(1) : path;
  return parts.length === depth && parts.every((part) => part === 'super');
}

export function crossModule(vis: Visibility): boolean {
  return vis !== 'private' && !(typeof vis === 'object' && vis.in.length === 1 && vis.in[0] === 'self');
}
