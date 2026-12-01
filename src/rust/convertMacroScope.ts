import type { Node } from '@willbooster/web-tree-sitter';

import type { UseItem } from './ast';
import { PatternConverter } from './convertPatterns';
import { splitAttributes, syntaxError } from './convertSyntax';
import { macroPath } from './macroChecks';
import { ExpansionRows } from './macroExpansions';
import { MacroError, type MacroRule, parseParts, tokensOf } from './macroRules';
import { isStdMacroPath } from './stdNames';

interface MacroImports {
  names: Map<string, string | MacroRule[]>;
  rootGlob: boolean;
}

export abstract class MacroScopeConverter extends PatternConverter {
  /** The `macro_rules!` macros defined so far, which later code may invoke, by name. */
  private userMacros = new Map<string, MacroRule[]>();
  /** The macros `#[macro_export]` puts at the crate's root, where any later code may invoke them. */
  protected readonly exportedMacros = new Map<string, MacroRule[]>();
  protected readonly expansionRows = new ExpansionRows();

  private macroImports: MacroImports = { names: new Map(), rootGlob: false };
  private moduleImports = this.macroImports;
  private readonly predeclared = new Map<number, MacroRule[]>();

  protected collectMacroImports(scope: Node): void {
    for (const child of scope.namedChildren) {
      const { attributes, target } = splitAttributes(child);
      if (target?.type !== 'use_declaration' || !this.attributes.read(attributes, 'item')) continue;
      const item = this.item(target);
      if (item?.kind === 'use') this.registerMacroImports(item);
    }
  }

  private registerMacroImports(item: UseItem): void {
    for (const { alias, path, glob } of item.entries) {
      if (glob) {
        this.macroImports.rootGlob ||= this.isRootPath(path);
        continue;
      }
      const name = path.at(-1)!;
      const target = isStdMacroPath(path) ? name : this.exportAtRoot(path);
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
    this.exportedMacros.set(this.identifier(this.field(node, 'name')), rules);
  }

  protected defineMacro(node: Node, macroExport = false): void {
    const name = this.identifier(this.field(node, 'name'));
    const rules = this.predeclared.get(node.id) ?? this.readMacroRules(node);
    if (macroExport) this.exportedMacros.set(name, rules);
    this.userMacros.set(name, rules);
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
    if (imported) return typeof imported === 'string' ? undefined : imported;
    return this.exportAtRoot(path);
  }

  protected importedMacro(path: string[]): string | MacroRule[] | undefined {
    if (path.length === 1) return this.lookupImport(this.macroImports, path[0]);
    if (path.length === 2 && path[0] === 'self') return this.lookupImport(this.moduleImports, path[1]);
    return undefined;
  }

  private lookupImport(imports: MacroImports, name: string): string | MacroRule[] | undefined {
    return imports.names.get(name) ?? (imports.rootGlob ? this.exportedMacros.get(name) : undefined);
  }

  private exportAtRoot(path: string[]): MacroRule[] | undefined {
    return this.isRootPath(path.slice(0, -1)) ? this.exportedMacros.get(path.at(-1)!) : undefined;
  }

  private isRootPath(path: string[]): boolean {
    if (path[0] === 'crate') return path.length === 1;
    const parts = path[0] === 'self' ? path.slice(1) : path;
    return parts.length === this.modulePath.length && parts.every((part) => part === 'super');
  }
}
