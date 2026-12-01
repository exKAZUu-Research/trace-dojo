import type { Node } from '@willbooster/web-tree-sitter';

import type { Span, UseItem, Visibility } from './ast';
import { PatternConverter } from './convertPatterns';
import { splitAttributes, syntaxError } from './convertSyntax';
import { macroPath } from './macroChecks';
import { ExpansionRows } from './macroExpansions';
import { MacroError, type MacroRule, parseParts, tokensOf } from './macroRules';
import { isStdMacroPath } from './stdNames';

type MacroTarget = string | MacroRule[];

interface MacroAlias {
  standard: boolean;
  source: string;
  crateVisible: boolean;
}

interface MacroImports {
  names: Map<string, MacroTarget>;
  globs: Set<string>;
}

export abstract class MacroScopeConverter extends PatternConverter {
  /** The `macro_rules!` macros defined so far, which later code may invoke, by name. */
  private userMacros = new Map<string, MacroRule[]>();
  /** The macros `#[macro_export]` puts at the crate's root, where any later code may invoke them. */
  protected readonly exportedMacros = new Map<string, MacroRule[]>();
  protected readonly expansionRows = new ExpansionRows();

  private macroImports: MacroImports = { names: new Map(), globs: new Set() };
  private moduleImports = this.macroImports;
  private readonly reexports = new Map<string, Map<string, MacroAlias>>();
  private readonly predeclared = new Map<number, MacroRule[]>();

  protected collectMacroImports(scope: Node): void {
    for (const item of this.importDeclarations(scope)) this.registerMacroImports(item);
  }

  protected collectReexports(module: string, scope: Node): void {
    const names = new Map<string, MacroAlias>();
    for (const item of this.importDeclarations(scope)) collectRootAliases(item, names);
    if (names.size > 0) this.reexports.set(module, names);
  }

  protected exportedModuleNames(module: string): ReadonlySet<string> | undefined {
    const names = this.reexports.get(module);
    if (!names) return undefined;
    return new Set([...names].filter(([, alias]) => this.aliasTarget(alias)).map(([name]) => name));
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
        const module = this.globModule(path);
        if (module !== undefined) this.macroImports.globs.add(module);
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
    this.macroImports = { names: new Map(body ? [] : aliases.names), globs: new Set(body ? [] : aliases.globs) };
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
    return this.userMacro(macroPath(this.field(node, 'macro'), this.budget), this.span(node)) !== undefined;
  }

  protected userMacro(path: string[], span: Span): MacroRule[] | undefined {
    const name = path.at(-1)!;
    if (path.length === 1) {
      const textual = this.userMacros.get(name);
      if (textual) return textual;
    }
    const imported = this.importedMacro(path, span);
    return typeof imported === 'string' ? undefined : imported;
  }

  protected importedMacro(path: string[], span: Span): MacroTarget | undefined {
    if (isStdMacroPath(path)) return path.at(-1);
    const imports =
      path.length === 1 ? this.macroImports : path.length === 2 && path[0] === 'self' ? this.moduleImports : undefined;
    return (imports && this.lookupImport(imports, path.at(-1)!, span)) ?? this.exportedMacro(path);
  }

  private lookupImport(imports: MacroImports, name: string, span: Span): MacroTarget | undefined {
    const explicit = imports.names.get(name);
    if (explicit) return explicit;
    let candidate: MacroTarget | undefined;
    for (const module of imports.globs) {
      this.budget?.spend();
      const found = this.macroInModule(module, name);
      if (!found) continue;
      if (candidate && candidate !== found)
        syntaxError(span, `マクロ ${name}! は複数の use ...::* で取り込まれています。`);
      candidate = found;
    }
    return candidate;
  }

  private macroInModule(module: string, name: string): MacroTarget | undefined {
    if (module === '') return this.exportedMacros.get(name);
    const alias = this.reexports.get(module)?.get(name);
    if (alias && (alias.crateVisible || this.modulePath[0] === module)) return this.aliasTarget(alias);
    return undefined;
  }

  private aliasTarget(alias: MacroAlias): MacroTarget | undefined {
    return alias.standard ? alias.source : this.exportedMacros.get(alias.source);
  }

  private exportedMacro(path: string[]): MacroTarget | undefined {
    const module = this.globModule(path.slice(0, -1));
    return module === undefined ? undefined : this.macroInModule(module, path.at(-1)!);
  }

  private globModule(path: string[]): string | undefined {
    if (this.isRootPath(path)) return '';
    const ancestors = path[0] === 'self' ? path.slice(1) : path;
    if (path.length > 0 && ancestors.length + 1 === this.modulePath.length && ancestors.every((p) => p === 'super'))
      return this.modulePath[0];
    const module = path.at(-1);
    if (module && this.isRootPath(path.slice(0, -1)) && this.reexports.has(module)) return module;
    return undefined;
  }

  private isRootPath(path: string[]): boolean {
    if (path[0] === 'crate') return path.length === 1;
    const parts = path[0] === 'self' ? path.slice(1) : path;
    return parts.length === this.modulePath.length && parts.every((part) => part === 'super');
  }
}

/** For a direct child module, its parent and the crate are the same visibility scope. */
function visibleThroughoutCrate(vis: Visibility): boolean {
  if (vis === 'pub' || vis === 'super') return true;
  return typeof vis === 'object' && vis.in.length === 1 && (vis.in[0] === 'crate' || vis.in[0] === 'super');
}

function collectRootAliases(item: UseItem, names: Map<string, MacroAlias>): void {
  for (const { alias, path, glob } of item.entries) {
    if (glob) continue;
    const standard = isStdMacroPath(path);
    if (!standard && !(path.length === 2 && (path[0] === 'crate' || path[0] === 'super'))) continue;
    const source = path.at(-1)!;
    names.set(alias ?? source, { source, standard, crateVisible: visibleThroughoutCrate(item.vis) });
  }
}
