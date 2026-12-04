import { byteArray } from './bytes';
import { enumeratorEntity, enumSpecifierType } from './enums';
import { compileError, unsupported, unsupportedMessage } from './errors';
import type { Expr } from './expr';
import { isSdkMemberDeclared } from './library/libcGlobals';
import type { Library, LibraryTemplate } from './library/registry';
import { literalBytes } from './literals';
import { expandPacks, PACK_ELEMENT, withPackElement } from './packs';
import { argumentTemplate, templateArgument, templateValue } from './programTemplates';
import type { Eval } from './runtime';
import { combineEntities, type Entity, FunctionContext, type NamespaceInfo, Scope } from './scopes';
import { fieldOf, fieldsOf, hasToken, namespaceParts, type Syntax } from './syntax';
import {
  CHARACTER_TYPES,
  type CharacterTypeName,
  classDisplayName,
  ClassInfo,
  classType,
  type EnumInfo,
  type GlobalInfo,
  type IntName,
  isArithmetic,
  LONG,
  pointerTo,
  referenceTo,
  sameType,
  type Type,
  typeName,
  unqualified,
  VOID,
  withConst,
} from './types';

export interface Declared {
  name: string | undefined;
  /** The syntax of the name, which may be qualified (`MyTurtle::move`). */
  nameNode: Syntax | undefined;
  type: Type;
  function?: Syntax;
}

/** A `using namespace` directive in effect, with the namespace in which its nominated namespace's members appear. */
interface Directive {
  nominated: NamespaceInfo;
  level: NamespaceInfo | undefined;
}

/** The parts of the compiler that every other part uses: messages, scopes, names, and types. */
export abstract class CompilerBase {
  readonly rootScope = new Scope();
  /** The namespace whose declarations are compiled now, or undefined for the global namespace. */
  namespace: NamespaceInfo | undefined;
  /** The bindings of the parameters of the template instances whose declarations are compiled now. */
  templateScopes: Scope[] = [];

  get globalScope(): Scope {
    return this.namespace?.scope ?? this.rootScope;
  }
  /** The names `using namespace std;` makes visible, in effect after it appears. */
  usesStd = false;
  /** Whether a `using namespace` directive has made the library's literal operators (`"abc"s`) visible. */
  usesStdLiterals = false;
  readonly globals: GlobalInfo[] = [];
  context: FunctionContext = new FunctionContext(undefined, undefined, VOID);
  /** The class whose member declarations are being compiled, whose members are in scope. */
  memberClass: ClassInfo | undefined;
  /**
   * Whether an array declarator may have a length that is no constant, as a local variable's may (a clang extension),
   * or undefined outside the declarator of a variable.
   */
  protected allowsVariableLength: boolean | undefined;
  /** The row of the program's statement or declaration compiled last, where errors in the library's code show. */
  protected userRow = 0;
  /** The class that a class template's name without arguments, at the type node, denotes after deduction. */
  private deducedClass?: { node: Syntax; type: Type };
  /**
   * The lambda expressions of the declaration compiled now whose closure types deduced a class template's arguments,
   * which the declaration's initialization uses as they are, since each compilation of a lambda makes a new type.
   */
  protected deducingLambdas?: Map<Syntax, Expr>;

  constructor(protected readonly library: Library) {}

  error(row: number, message: string): never {
    return compileError(row, message);
  }

  protected checkHeaderMacro(name: string, row: number): void {
    if (this.library.isHeaderMacro(name)) this.error(row, `${name} はヘッダーにあるマクロなので名前に使えません。`);
  }

  unsupported(row: number, feature: string): never {
    return unsupported(row, feature);
  }

  /**
   * Reports a standard name the library's C++ source leaves out with the unavailable diagnostic, as an ordinary error,
   * so that a requires-expression or SFINAE that tests for the name finds it missing instead of stopping the program.
   */
  libraryGap(row: number, feature: string): never {
    return this.error(row, unsupportedMessage(feature));
  }

  /** Stops at an anonymous union outside a class (`union { int i; long l; };`), whose members would be variables. */
  protected rejectAnonymousUnion(node: Syntax): void {
    if (node.type === 'union_specifier' && !fieldOf(node, 'name') && fieldOf(node, 'body'))
      this.unsupported(node.row, 'クラスの外の無名共用体');
  }

  // Names ----------------------------------------------------------------------------------------------------------

  /** The class whose members an unqualified name may name: the class of the member function being compiled. */
  get enclosingClass(): ClassInfo | undefined {
    return this.context.cls ?? this.memberClass;
  }

  /** The class whose access the code compiled now has: a lambda's body has the access of the code around it. */
  get accessingClass(): ClassInfo | undefined {
    const cls = this.enclosingClass;
    return cls?.isLambda ? cls.outer : cls;
  }

  findName(name: string, typeOnly = false): Entity | undefined {
    const local = this.context.lookupLocal(name, typeOnly ? isTypeName : undefined);
    if (local) return local;
    const captured = this.context.captures?.lookup(name);
    if (captured && (!typeOnly || isTypeName(captured))) return captured;
    for (let index = this.templateScopes.length - 1; index >= 0; index--) {
      const bound = this.templateScopes[index].names.get(name);
      if (bound && (!typeOnly || isTypeName(bound))) return bound;
    }
    // A nested class's members see its own members, then those of the classes it is nested in, whose non-static
    // members need an object of that class, which a nested class's `this` is not (C++20 [class.nest]p2).
    // A lambda's closure sees the members of the class its lambda is written in through the captured `this`.
    let own = this.enclosingClass;
    while (own?.isLambda) own = own.outer;
    let isOuter = false;
    for (let outer = this.enclosingClass; outer; outer = outer.outer) {
      const member = this.inheritedMember(outer, name, typeOnly);
      if (member && isOuter && needsObject(member))
        return this.error(
          this.userRow,
          `${name} は ${outer.name} の static でないメンバなので、入れ子のクラスの中からは使えません。`
        );
      if (member) return member;
      if (outer === own) isOuter = true;
    }
    if (!typeOnly && this.context.namesEnclosingAutomatic(name))
      return this.unsupported(this.userRow, `ローカルクラスの中での、外側の関数の変数 ${name} の使用`);
    const inNamespace = this.findInNamespaces(name);
    if (inNamespace && (!typeOnly || isTypeName(inNamespace))) return inNamespace;
    if (typeOnly) {
      const global = this.typeOnlyGlobalName(name, this.directives());
      if (global) return global;
      const candidate = this.hasUsingStd ? this.findStdName(name) : undefined;
      return candidate && isTypeName(candidate) ? candidate : undefined;
    }
    return this.findGlobalName(name);
  }

  /** What a name denotes in the namespaces around the code compiled now, short of the global namespace. */
  private findInNamespaces(name: string): Entity | undefined {
    const directives = this.directives();
    for (let ns = this.namespace; ns; ns = ns.parent) {
      const found =
        this.namespaceLevelName(ns, name, directives) ?? (this.isProgramStd(ns) ? this.findStdName(name) : undefined);
      if (found) return found;
    }
    return undefined;
  }

  /**
   * What unqualified lookup finds for a name in one namespace (the global one when `level` is undefined): its
   * declarations together with those of the namespaces whose directives make their members appear there.
   */
  private namespaceLevelName(
    level: NamespaceInfo | undefined,
    name: string,
    directives: readonly Directive[]
  ): Entity | undefined {
    const declared = level ? level.declared(name) : this.rootScope.names.get(name);
    return combineEntities(name, [
      [declared, level?.qualifiedName ?? ''],
      ...directives
        .filter((directive) => directive.level === level)
        .map((directive) => [directive.nominated.member(name), directive.nominated.qualifiedName] as const),
    ]);
  }

  /**
   * The `using namespace` directives in effect here, each with the namespace its nominated namespace's members appear
   * in to unqualified lookup: the nearest one enclosing both the directive and the nominated namespace (C++20
   * [namespace.udir]p2).
   */
  private directives(): Directive[] {
    const directives = this.context.scopes.flatMap((scope) => directivesIn(scope, this.namespace));
    for (let ns = this.namespace; ns; ns = ns.parent) directives.push(...directivesIn(ns.scope, ns));
    directives.push(...directivesIn(this.rootScope, undefined));
    return directives;
  }

  /** Whether a namespace is `std` as the program reopens it (`namespace std { template <> struct hash<P> ... }`). */
  private isProgramStd(ns: NamespaceInfo): boolean {
    const entity = ns.parent ? undefined : this.rootScope.names.get('std');
    return entity?.kind === 'namespace' && entity.ns === ns;
  }

  /** What a name denotes outside every class: in the blocks, the namespaces, and the global namespace. */
  findNonMemberName(name: string): Entity | undefined {
    return this.context.lookupLocal(name) ?? this.findInNamespaces(name) ?? this.findGlobalName(name);
  }

  private get hasUsingStd(): boolean {
    return this.usesStd || this.context.scopes.some((scope) => scope.usesStd);
  }

  /** The using-directives for `std` and its literals in effect here, which a template defined here sees. */
  get stdNamesInEffect(): { usesStd: boolean; usesStdLiterals: boolean } {
    return { usesStd: this.hasUsingStd, usesStdLiterals: this.hasStdLiterals };
  }

  /** Whether `"abc"s` and the other library literal suffixes may be used here, as their namespace is nominated. */
  protected get hasStdLiterals(): boolean {
    return this.hasUsingStd || this.usesStdLiterals || this.context.scopes.some((scope) => scope.usesStdLiterals);
  }

  /** Looks a name up in the global namespace, including the names `using` brought in. */
  findGlobalName(name: string): Entity | undefined {
    const found = this.ordinaryGlobalName(name, this.directives());
    const own = found === this.rootScope.names.get(name) ? found : undefined;
    const usesStd = this.hasUsingStd;
    if (own && usesStd && this.library.conflictsWithStdName(name, own.kind === 'functions')) {
      return { kind: 'ambiguous', name };
    }
    const std = usesStd ? this.findStdName(name) : undefined;
    if (found && std && found !== std) {
      if (found.kind === 'functions' && std.kind === 'functions') {
        return { kind: 'functions', functions: [...new Set([...found.functions, ...std.functions])] };
      }
      if (own && std.kind !== 'unsupported' && !(found.kind === 'class' && std.kind === 'class')) {
        return { kind: 'ambiguous', name };
      }
    }
    return found ?? std;
  }

  /** What a name denotes in the global namespace, with the members of the namespaces `directives` nominate there. */
  private ordinaryGlobalName(name: string, directives: readonly Directive[]): Entity | undefined {
    const own = this.namespaceLevelName(undefined, name, directives);
    const library = this.library.global(name);
    if (own?.kind === 'class' && this.library.hasGlobalDeclaration(name)) {
      return library ?? { kind: 'hiddenClass', cls: own.cls };
    }
    if (own?.kind === 'functions' && library?.kind === 'functions' && this.library.hasGlobalDeclaration(name)) {
      return { kind: 'functions', functions: this.library.mergeCOverloads(name, library.functions, own.functions) };
    }
    return own ?? library;
  }

  private typeOnlyGlobalName(name: string, directives: readonly Directive[]): Entity | undefined {
    const own = this.namespaceLevelName(undefined, name, directives);
    if (own && isTypeName(own)) return own;
    const library = this.library.global(name);
    return library && isTypeName(library) ? library : undefined;
  }

  protected findStdName(name: string): Entity | undefined {
    let std = this.library.std(name);
    const isNative = std !== undefined && std.kind !== 'unsupported';
    if ((!isNative || std?.kind === 'functions') && this.library.declaresStd(name)) {
      const written = this.librarySourceEntity(name);
      // The library's C++ source adds overloads to the natives' of the same name.
      if (written?.kind === 'functions' && std?.kind === 'functions')
        std = { kind: 'functions', functions: [...std.functions, ...written.functions] };
      else if (written && !isNative) return written;
    }
    const local = this.rootScope.names.get(name);
    if (std?.kind === 'functions' && local?.kind === 'functions') {
      return { kind: 'functions', functions: this.library.rebindCOverloads(name, std.functions, local.functions) };
    }
    return std;
  }

  /**
   * Resolves a type with a class template's name without arguments at `node` (`std::vector v{1, 2};`) as the class an
   * initializer's arguments deduce, which `deduce` gives (C++20 [over.match.class.deduct]). `isList` tells a braced
   * initializer's elements, which list-initialization gives the initializer-list constructors first.
   */
  protected withDeducedClass<T>(node: Syntax, args: Expr[], resolve: () => T, isList = false): T {
    const template = this.namedClassTemplate(node);
    if (!template) return resolve();
    const saved = this.deducedClass;
    this.deducedClass = { node, type: this.deduceClassTemplate(template, args, node.row, isList) };
    try {
      return resolve();
    } finally {
      this.deducedClass = saved;
    }
  }

  protected namedClassTemplate(node: Syntax): LibraryTemplate | undefined {
    const template = this.namedTemplate(node);
    return !template?.program || template.program.kind === 'class' ? template : undefined;
  }

  /** The template a name (`Box`, `std::vector`) names without template arguments, or undefined when it names none. */
  private namedTemplate(node: Syntax): LibraryTemplate | undefined {
    if (node.type !== 'type_identifier' && node.type !== 'identifier' && node.type !== 'qualified_identifier')
      return undefined;
    const inner = node.type === 'qualified_identifier' ? innermostName(node).type : undefined;
    if (inner !== undefined && inner !== 'type_identifier' && inner !== 'identifier') return undefined;
    let entity: Entity | undefined;
    try {
      entity = node.type === 'qualified_identifier' ? this.lookupQualified(node, true) : this.findName(node.text, true);
    } catch {
      return undefined;
    }
    return entity?.kind === 'template' ? entity.template : undefined;
  }

  /** The string literal of the current function's unqualified name, as `__func__` gives it. */
  protected abstract functionNameLiteral(row: number): Expr;

  protected abstract deduceClassTemplate(template: LibraryTemplate, args: Expr[], row: number, isList: boolean): Type;

  /** What `std::name` denotes when the library defines it in C++ source, which is compiled on its first use. */
  protected librarySourceEntity(_name: string): Entity | undefined {
    return undefined;
  }

  lookupName(name: string, row: number, typeOnly = false): Entity {
    const entity = this.findName(name, typeOnly);
    if (!entity && this.context.fn && !typeOnly) {
      // A function body's predefined variable holds the function's name (C++20 [dcl.fct.def.general]p8).
      if (name === '__func__' || name === '__FUNCTION__')
        return { kind: 'value', make: (at) => this.functionNameLiteral(at) };
      if (name === '__PRETTY_FUNCTION__') return this.unsupported(row, '__PRETTY_FUNCTION__');
    }
    if (!entity) {
      this.checkUnimplementedSdkName(name, row, 'global');
      if (this.hasUsingStd) this.checkUnimplementedSdkName(name, row, 'std');
      const header = this.library.missingHeader(name);
      if (header)
        return this.error(row, `${name} は宣言されていません（使うには #include <${header}> を書いてください）。`);
      return this.error(row, `${name} は宣言されていません。`);
    }
    if (entity.kind === 'ambiguous') return this.ambiguityError(entity, row);
    if (entity.kind === 'unsupported') return this.unsupported(row, entity.feature);
    return entity;
  }

  protected ambiguityError(entity: Extract<Entity, { kind: 'ambiguous' }>, row: number): never {
    const { name, candidates } = entity;
    if (!candidates)
      return this.error(row, `${name} が、自分で宣言したものと std::${name} のどちらを指すのか決まりません。`);
    const choices = candidates.length === 2 ? `${candidates.join(' と ')} のどちら` : `${candidates.join('・')} のどれ`;
    return this.error(row, `${name} が、${choices}を指すのか決まりません。`);
  }

  private checkUnimplementedSdkName(name: string, row: number, scope: 'global' | 'std'): void {
    const feature = this.library.unimplementedSdkName(name, scope);
    if (feature) this.unsupported(row, feature);
  }

  /** The member named `name` that a class itself declares, as an entity. */
  memberEntity(cls: ClassInfo, name: string): Entity | undefined {
    const field =
      cls.ownFields.find((candidate) => candidate.name === name) ??
      cls.anonymousFields.find((candidate) => candidate.name === name);
    if (field) return { kind: 'field', field };
    const methods = cls.methods.get(name);
    if (methods) return { kind: 'functions', functions: methods };
    const used = cls.usingMembers.get(name);
    if (used) return used;
    const staticField = cls.staticFields.get(name);
    if (staticField) return { kind: 'staticField', field: staticField };
    const memberType = cls.memberTypes.get(name) ?? this.iteratorMemberType(cls, name);
    if (memberType) return { kind: 'type', type: memberType };
    const constant = cls.constants.get(name);
    if (constant) return { kind: 'value', make: constant };
    return cls.memberTemplates.get(name);
  }

  /** A member type `std::iterator_traits` reads of a library container's iterator (C++20 [iterator.traits]). */
  private iteratorMemberType(cls: ClassInfo, name: string): Type | undefined {
    const iterator = cls.library;
    if (iterator?.kind !== 'iterator') return undefined;
    const element = iterator.args[0] as Type;
    switch (name) {
      case 'value_type': {
        return unqualified(element);
      }
      case 'difference_type': {
        return LONG;
      }
      case 'pointer': {
        return pointerTo(element);
      }
      case 'reference': {
        return referenceTo(element);
      }
      case 'iterator_category': {
        const tag = ITERATOR_TAGS[iterator.iteratorCategory ?? 'randomAccess'];
        const entity = this.findStdName(tag);
        return entity?.kind === 'class' ? classType(entity.cls) : undefined;
      }
    }
    return undefined;
  }

  /** Whether a class has the member types `std::iterator_traits` needs of an iterator without `iterator_category`. */
  hasIteratorTraits(cls: ClassInfo): boolean {
    return ['value_type', 'difference_type'].every((name) => this.inheritedMember(cls, name, true) !== undefined);
  }

  /** A member of a class or of its bases, a class's own name naming the class (C++20 [class.member.lookup]). */
  private inheritedMember(cls: ClassInfo, name: string, typeOnly: boolean): Entity | undefined {
    return this.lookupMember(cls, name, (current) => {
      const member =
        this.memberEntity(current, name) ?? (name === current.name ? { kind: 'class', cls: current } : undefined);
      return member && (!typeOnly || isTypeName(member)) ? member : undefined;
    });
  }

  /**
   * What lookup of a member name in a class finds (C++20 [class.member.lookup]): the class's own member, or else what
   * lookup in its bases finds, where a member hides those of the bases of its class, and members of different classes
   * are ambiguous.
   */
  protected lookupMember(
    cls: ClassInfo,
    name: string,
    declared: (cls: ClassInfo) => Entity | undefined = (current) => this.memberEntity(current, name)
  ): Entity | undefined {
    const found = declaringClasses(cls, declared);
    if (found.length > 1)
      return { kind: 'ambiguous', name, candidates: found.map((owner) => `${owner.name}::${name}`) };
    return found.length === 1 ? declared(found[0]) : undefined;
  }

  lookupQualified(node: Syntax, typeOnly = false): Entity {
    const scopeNode = fieldOf(node, 'scope');
    const written = fieldOf(node, 'name') as Syntax;
    // `T::template f<int>` marks a dependent name, which an instance resolves as any other.
    const nameNode = written.type === 'dependent_name' ? { ...written.children[0], field: 'name' } : written;
    if (!scopeNode) return this.lookupInGlobal(nameNode, typeOnly);
    const scope = this.resolveScope(scopeNode);
    if (scope.kind === 'namespace' && scope.ns) return this.lookupInProgramNamespace(scope.ns, nameNode, node.row);
    if (scope.kind === 'namespace') return this.lookupInNamespace(nameNode, node.row);
    if (scope.kind === 'enum') {
      const enumerator = enumeratorEntity(scope.info, nameNode.text);
      return (
        enumerator ?? this.error(node.row, `列挙 ${scope.info.name} に ${nameNode.text} という列挙子はありません。`)
      );
    }
    return this.lookupInClass(scope.cls, nameNode, node.row);
  }

  /** Looks up a name, which may be qualified further, as a member of a namespace the program defines. */
  private lookupInProgramNamespace(ns: NamespaceInfo, nameNode: Syntax, row: number): Entity {
    if (nameNode.type === 'qualified_identifier') {
      const scopeNode = fieldOf(nameNode, 'scope') as Syntax;
      const inner = ns.member(this.plainName(scopeNode));
      const rest = fieldOf(nameNode, 'name') as Syntax;
      if (inner?.kind === 'namespace' && inner.ns) return this.lookupInProgramNamespace(inner.ns, rest, row);
      const cls =
        inner?.kind === 'class'
          ? inner.cls
          : inner?.kind === 'type' && inner.type.kind === 'class'
            ? inner.type.cls
            : undefined;
      if (cls) return this.lookupInClass(cls, rest, row);
      if (inner?.kind === 'type' && inner.type.kind === 'int' && inner.type.enumeration) {
        const info = inner.type.enumeration;
        return (
          enumeratorEntity(info, rest.text) ??
          this.error(row, `列挙 ${info.name} に ${rest.text} という列挙子はありません。`)
        );
      }
      return this.error(row, `${ns.qualifiedName}::${scopeNode.text} はクラスでも名前空間でもありません。`);
    }
    const name = this.plainName(nameNode);
    const member = ns.member(name);
    if (member) return member;
    // The namespaces nested in std (std::numbers, std::placeholders, ...) are the library's, which leaves names out.
    if (ns.qualifiedName.startsWith('std::')) return this.libraryGap(row, `${ns.qualifiedName}::${name}`);
    return this.error(row, `${ns.qualifiedName}::${name} は宣言されていません。`);
  }

  private lookupInGlobal(nameNode: Syntax, typeOnly: boolean): Entity {
    // `::a::x` names a member of a namespace from the global one.
    if (nameNode.type === 'qualified_identifier') {
      const saved = this.namespace;
      this.namespace = undefined;
      try {
        return this.lookupQualified(nameNode, typeOnly);
      } finally {
        this.namespace = saved;
      }
    }
    const name = this.plainName(nameNode);
    // A qualified name sees the global namespace's own directives, not those of the blocks around it.
    const directives = this.rootScope.usings.map((nominated) => ({ nominated, level: undefined }));
    const entity = typeOnly ? this.typeOnlyGlobalName(name, directives) : this.ordinaryGlobalName(name, directives);
    if (!entity) {
      this.checkUnimplementedSdkName(name, nameNode.row, 'global');
      return this.error(nameNode.row, `::${name} は宣言されていません。`);
    }
    return entity;
  }

  private lookupInNamespace(nameNode: Syntax, row: number): Entity {
    if (nameNode.type === 'qualified_identifier') {
      // `std::string::npos` and `std::numeric_limits<int>::max`: a member of a class of std.
      const scope = fieldOf(nameNode, 'scope') as Syntax;
      const scopeName = scope.type === 'template_type' ? (fieldOf(scope, 'name') as Syntax) : scope;
      const entity = this.lookupInNamespace(scopeName, row);
      // `std::numbers::pi` names a member of a namespace of the library's C++ source.
      if (entity.kind === 'namespace' && entity.ns)
        return this.lookupInProgramNamespace(entity.ns, fieldOf(nameNode, 'name') as Syntax, row);
      let type: Type | undefined;
      if (entity.kind === 'class') type = classType(entity.cls);
      else if (entity.kind === 'type') type = entity.type;
      else if (entity.kind === 'template' && scope.type === 'template_type') {
        type = this.instantiateTemplate(entity.template, fieldOf(scope, 'arguments') as Syntax, row);
      }
      const member = fieldOf(nameNode, 'name') as Syntax;
      // `std::endian::little` names an enumerator of an enumeration of std.
      if (type?.kind === 'int' && type.enumeration)
        return (
          enumeratorEntity(type.enumeration, member.text) ??
          this.error(row, `列挙 ${type.enumeration.name} に ${member.text} という列挙子はありません。`)
        );
      if (type?.kind !== 'class') return this.unsupported(row, '入れ子の名前空間');
      return this.lookupInClass(type.cls, member, row);
    }
    const name = this.plainName(nameNode);
    const entity = this.findStdName(name);
    if (!entity) {
      this.checkUnimplementedSdkName(name, row, 'std');
      const header = this.library.missingHeader(name);
      if (header) return this.error(row, `std::${name} を使うには #include <${header}> を書いてください。`);
      return this.error(row, `std::${name} はありません（または、この採点環境にはありません）。`);
    }
    if (entity.kind === 'unsupported') return this.unsupported(row, entity.feature);
    return entity;
  }

  protected lookupInClass(cls: ClassInfo, nameNode: Syntax, row: number): Entity {
    if (!cls.isComplete && cls.library) return this.error(row, `クラス ${cls.name} はまだ定義されていません。`);
    this.checkLibraryLayout(classType(cls), row);
    if (nameNode.type === 'qualified_identifier') {
      const scope = withoutTemplateKeyword(fieldOf(nameNode, 'scope') as Syntax);
      const found = this.lookupInClass(cls, scope, row);
      // `Outer::Inner<int>::f` names a member of an instance of a member class template.
      const inner =
        found.kind === 'template' && scope.type === 'template_type'
          ? { kind: 'type' as const, type: this.templateType(scope, found) }
          : found;
      const innerName = fieldOf(nameNode, 'name') as Syntax;
      if (inner.kind === 'type' && inner.type.kind === 'int' && inner.type.enumeration) {
        const info = inner.type.enumeration;
        return (
          enumeratorEntity(info, innerName.text) ??
          this.error(row, `列挙 ${info.name} に ${innerName.text} という列挙子はありません。`)
        );
      }
      if (inner.kind !== 'class' && !(inner.kind === 'type' && inner.type.kind === 'class')) {
        return this.error(row, `${nameNode.text} はクラスの中にありません。`);
      }
      const innerClass = inner.kind === 'class' ? inner.cls : (inner.type as Extract<Type, { kind: 'class' }>).cls;
      return this.lookupInClass(innerClass, withoutTemplateKeyword(innerName), row);
    }
    const name =
      nameNode.type === 'destructor_name' ? `~${this.plainName(nameNode.children[0])}` : this.plainName(nameNode);
    const member = this.lookupMember(cls, name);
    if (member?.kind === 'ambiguous') return this.ambiguityError(member, row);
    if (member) return member;
    if (name === cls.name || name === cls.name.replace(/^std::/, '')) return { kind: 'class', cls };
    return this.missingMember(cls, name, row);
  }

  /**
   * Reports a name a class lacks. Only a member an object is asked for counts as a standard member the library's C++
   * source leaves out, since a qualified name such as `std::enable_if<false>::type` is missing by design (SFINAE).
   */
  protected missingMember(cls: ClassInfo, name: string, row: number, isObjectMember = false): never {
    if (isSdkMemberDeclared(cls, name)) this.unsupported(row, `${cls.name}::${name}`);
    if (isObjectMember && cls.isLibrarySource) this.libraryGap(row, `${classDisplayName(cls)}::${name}`);
    return this.error(row, `${cls.name} に ${name} というメンバはありません。`);
  }

  protected checkLibraryLayout(type: Type, row: number, isElement = false): void {
    while (type.kind === 'array') type = type.of;
    if (type.kind !== 'class') return;
    if (isElement) this.requireConcreteElement(type.cls, row);
    const library = type.cls.library;
    if (library?.aggregateArray) this.checkLibraryLayout(library.aggregateArray.type.of, row, true);
    if (library?.layoutFromFields)
      for (const { type: field } of type.cls.ownFields) this.checkLibraryLayout(field, row, true);
  }

  protected requireConcreteElement(cls: ClassInfo, row: number): void {
    if (!cls.isComplete) this.error(row, `クラス ${cls.name} はまだ定義されていません。`);
    if (cls.isAbstract)
      this.error(row, `${cls.name} は抽象クラス（純粋仮想関数があるクラス）なので、要素として格納できません。`);
  }

  /**
   * The namespace or class a qualified declarator's name is declared in, walked through every component (the grammar
   * nests `x::S::f` as `x::(S::f)`), with the innermost qualified name, whose own name is the declared one.
   */
  qualifiedDeclaratorScope(qualified: Syntax): { scope: ReturnType<CompilerBase['resolveScope']>; innermost: Syntax } {
    let scope = this.resolveScope(fieldOf(qualified, 'scope') as Syntax);
    let innermost = qualified;
    for (let rest = fieldOf(qualified, 'name'); rest?.type === 'qualified_identifier'; rest = fieldOf(rest, 'name')) {
      const component = fieldOf(rest, 'scope') as Syntax;
      let next: Entity | undefined;
      if (scope.kind === 'namespace' && scope.ns) next = scope.ns.member(component.text);
      else if (scope.kind === 'class' && component.type !== 'template_type')
        next = this.lookupInClass(scope.cls, component, component.row);
      const cls =
        next?.kind === 'class'
          ? next.cls
          : next?.kind === 'type' && next.type.kind === 'class'
            ? next.type.cls
            : undefined;
      if (next?.kind === 'namespace' && next.ns) scope = { kind: 'namespace', ns: next.ns };
      else if (cls) scope = { kind: 'class', cls };
      else if (component.type === 'template_type') break;
      else return this.error(component.row, `${component.text} はクラスでも名前空間でもありません。`);
      innermost = rest;
    }
    return { scope, innermost };
  }

  resolveScope(
    node: Syntax
  ): { kind: 'namespace'; ns?: NamespaceInfo } | { kind: 'class'; cls: ClassInfo } | { kind: 'enum'; info: EnumInfo } {
    if (
      (node.type === 'namespace_identifier' || node.type === 'identifier') &&
      node.text === 'std' &&
      !this.findInNamespaces('std')
    )
      return { kind: 'namespace' };
    if (node.type === 'qualified_identifier' || node.type === 'nested_namespace_specifier') {
      const entity =
        node.type === 'qualified_identifier' ? this.lookupQualified(node, true) : this.nestedNamespace(node);
      if (entity.kind === 'namespace') return { kind: 'namespace', ns: entity.ns };
      if (entity.kind === 'class') return { kind: 'class', cls: entity.cls };
      if (entity.kind === 'type' && entity.type.kind === 'class') return { kind: 'class', cls: entity.type.cls };
      if (entity.kind === 'type' && entity.type.kind === 'int' && entity.type.enumeration)
        return { kind: 'enum', info: entity.type.enumeration };
      return this.error(node.row, `${node.text} はクラスでも名前空間でもありません。`);
    }
    if (node.type === 'namespace_identifier' || node.type === 'type_identifier' || node.type === 'identifier') {
      const entity = this.findName(node.text, true);
      if (entity?.kind === 'namespace') return { kind: 'namespace', ns: entity.ns };
      if (entity?.kind === 'class') return { kind: 'class', cls: entity.cls };
      if (entity?.kind === 'type' && entity.type.kind === 'class') return { kind: 'class', cls: entity.type.cls };
      if (entity?.kind === 'type' && entity.type.kind === 'int' && entity.type.enumeration)
        return { kind: 'enum', info: entity.type.enumeration };
      if (!entity) {
        this.checkUnimplementedSdkName(node.text, node.row, 'global');
        if (this.hasUsingStd) this.checkUnimplementedSdkName(node.text, node.row, 'std');
        return this.error(node.row, `${node.text} は宣言されていません。`);
      }
      return this.error(node.row, `${node.text} はクラスでも名前空間でもありません。`);
    }
    const type = this.resolveTypeSpecifier(node, false, true);
    if (type.kind === 'class') return { kind: 'class', cls: type.cls };
    return this.error(node.row, `${node.text} はクラスでも名前空間でもありません。`);
  }

  nestedNamespace(node: Syntax): Entity {
    let entity: Entity | undefined;
    const parts = namespaceParts(node);
    for (const part of parts) {
      const found = this.namespacePart(entity, part.text);
      if (found?.kind === 'unsupported') return this.unsupported(part.row, found.feature);
      if (found?.kind !== 'namespace' || (!found.ns && (part === parts.at(-1) || entity)))
        return this.error(part.row, `${part.text} は名前空間ではありません。`);
      entity = found;
    }
    return entity ?? this.error(node.row, '名前空間の名前を書いてください。');
  }

  /** What a part of a nested namespace specifier names in the namespace the parts before it name. */
  private namespacePart(outer: Entity | undefined, name: string): Entity | undefined {
    // `std::numbers` names a namespace of the library's C++ source.
    if (outer?.kind === 'namespace') return outer.ns ? outer.ns.member(name) : this.findStdName(name);
    if (outer) return undefined;
    return name === 'std' && !this.findInNamespaces('std')
      ? { kind: 'namespace', name: 'std' }
      : this.findName(name, true);
  }

  plainName(node: Syntax): string {
    if (node.type === 'operator_name') return operatorName(node);
    if (node.type === 'operator_cast') return this.conversionName(node);
    if (node.type === 'template_function' || node.type === 'template_type') {
      return (fieldOf(node, 'name') as Syntax).text;
    }
    return node.text;
  }

  /** What a name declared in the innermost scope (a block, a class, or the global scope) denotes, if anything. */
  findDeclaredHere(name: string): Entity | undefined {
    if (this.context.fn) return this.context.scope.names.get(name);
    if (this.memberClass) return this.memberEntity(this.memberClass, name);
    return this.globalScope.names.get(name);
  }

  /** Declares a type or a constant in the innermost scope: a block, a class, or the global scope. */
  declareHere(name: string, entity: Entity, row: number): void {
    this.checkHeaderMacro(name, row);
    if (this.findDeclaredHere(name)) this.error(row, `${name} はすでに宣言されています。`);
    if (this.context.fn) {
      this.context.scope.names.set(name, entity);
      return;
    }
    const cls = this.memberClass;
    if (cls) {
      if (entity.kind === 'type') cls.memberTypes.set(name, entity.type);
      else if (entity.kind === 'class') cls.memberTypes.set(name, classType(entity.cls));
      else if (entity.kind === 'value') cls.constants.set(name, entity.make);
      else if (entity.kind === 'template') cls.memberTemplates.set(name, entity);
      else this.error(row, `${name} はクラスの中では宣言できません。`);
      return;
    }
    this.globalScope.names.set(name, entity);
  }

  /** Runs `run` where some names denote the given entities, as a pack expansion's element binds its packs. */
  withBindings<T>(bindings: ReadonlyMap<string, Entity>, run: () => T): T {
    const scope = new Scope();
    for (const [name, entity] of bindings) scope.names.set(name, entity);
    this.context.scopes.push(scope);
    try {
      return run();
    } finally {
      this.context.scopes.pop();
    }
  }

  /** The element of a pack that `xs...[i]` or `Ts...[i]` names, its index being a constant expression. */
  packElement(node: Syntax): Entity {
    const packNode = fieldOf(node, 'pack') as Syntax;
    const pack = this.findName(packNode.text);
    if (pack?.kind !== 'pack') return this.error(node.row, `${packNode.text} はパラメータパックではありません。`);
    const index = this.constantValueOf(this.compileExpression(fieldOf(node, 'index') as Syntax));
    if (index === undefined) return this.error(node.row, 'パックの添字には整数の定数式を書いてください。');
    const element = pack.items[Number(index)];
    if (!element || Number(index) < 0)
      return this.error(node.row, `パック ${packNode.text} の添字 ${index} が範囲を超えています。`);
    return element;
  }

  /** Runs `compile` with a scope of names it declares, which only it sees. */
  withNames(compile: (declare: (name: string, entity: Entity) => void) => void): void {
    const scope = new Scope();
    this.context.scopes.push(scope);
    try {
      compile((name, entity) => scope.names.set(name, entity));
    } finally {
      this.context.scopes.pop();
    }
  }

  /**
   * Compiles a declaration that only declares names or checks constants: `typedef`, `using`, a namespace alias, or
   * `static_assert`.
   */
  declarationOnly(node: Syntax): void {
    switch (node.type) {
      case 'type_definition': {
        const base = this.specifiedType(node);
        for (const declarator of fieldsOf(node, 'declarator')) {
          const { name, type, function: fn } = this.applyDeclarator(base, declarator);
          if (name === undefined) this.error(declarator.row, 'typedef する名前を書いてください。');
          // `typedef int F(int);` names a function type.
          this.declareTypeName(name, fn ? this.functionType(type, fn) : type, declarator.row);
        }
        return;
      }
      case 'alias_declaration': {
        const name = (fieldOf(node, 'name') as Syntax).text;
        this.declareTypeName(name, this.typeDescriptor(fieldOf(node, 'type') as Syntax), node.row);
        return;
      }
      case 'static_assert_declaration': {
        this.staticAssert(node);
        return;
      }
      case 'namespace_alias_definition': {
        const name = (fieldOf(node, 'name') as Syntax).text;
        const target = node.children.find((child) => child.field !== 'name') as Syntax;
        const scope = this.resolveScope(target);
        if (scope.kind !== 'namespace') return this.error(node.row, `${target.text} は名前空間ではありません。`);
        if (!scope.ns) return this.unsupported(node.row, `名前空間 ${target.text} の別名`);
        this.declareHere(name, { kind: 'namespace', name, ns: scope.ns }, node.row);
        return;
      }
      default: {
        this.error(node.row, `${node.text.split('\n')[0]} は宣言として書けません。`);
      }
    }
  }

  private declareTypeName(name: string, type: Type, row: number): void {
    const existing = this.findDeclaredHere(name);
    // A typedef may declare a name again for the same type (C++20 [dcl.typedef]).
    if (existing?.kind === 'type' && sameType(existing.type, type)) return;
    if (type.kind === 'class' && type.cls.isUnnamed) type.cls.name = name;
    this.declareHere(name, { kind: 'type', type }, row);
  }

  private staticAssert(node: Syntax): void {
    const conditionNode = fieldOf(node, 'condition') as Syntax;
    const condition = this.rvalue(this.compileExpression(conditionNode));
    const value = this.constantValueOf(condition);
    if (value === undefined || !isArithmetic(condition.type))
      this.error(node.row, `static_assert の条件（${conditionNode.text}）は定数式でなければなりません。`);
    if (Number(value) !== 0) return;
    const message = fieldOf(node, 'message');
    // The library's C++ source names with a static_assert's message the use of it the interpreter leaves out.
    if (node.row < 0 && message)
      this.unsupported(node.row, new TextDecoder().decode(byteArray(literalBytes(message.children))));
    const detail = message ? `: ${message.text}` : '';
    this.error(node.row, `static_assert の条件 ${conditionNode.text} が成り立ちません${detail}`);
  }

  // Types ----------------------------------------------------------------------------------------------------------

  /** The type a declaration's specifiers name: its type specifier and its `const`. */
  specifiedType(declaration: Syntax, allowAuto = false): Type {
    const typeNode = fieldOf(declaration, 'type');
    if (!typeNode) return this.error(declaration.row, '型を書いてください。');
    const type = this.resolveTypeSpecifier(typeNode, allowAuto);
    // `constexpr` makes a variable const, but not the type a function returns.
    const isConst =
      this.hasSpecifier(declaration, 'const') ||
      (this.isConstexpr(declaration) && !declaresFunction(declaration)) ||
      (typeNode.type === 'sized_type_specifier' && this.hasSpecifier(typeNode, 'const'));
    return isConst ? withConst(type) : type;
  }

  protected isConstexpr(declaration: Syntax): boolean {
    const type = fieldOf(declaration, 'type');
    return (
      this.hasSpecifier(declaration, 'constexpr') ||
      (type?.type === 'sized_type_specifier' && this.hasSpecifier(type, 'constexpr'))
    );
  }

  hasSpecifier(declaration: Syntax, word: string): boolean {
    return declaration.all.some(
      (child) =>
        (child.type === 'storage_class_specifier' || child.type === 'type_qualifier' || child.type === word) &&
        child.text === word
    );
  }

  resolveTypeSpecifier(node: Syntax, allowAuto = false, typeOnly = false): Type {
    switch (node.type) {
      case 'primitive_type': {
        if (Object.hasOwn(CHARACTER_TYPES, node.text)) {
          const character = node.text as CharacterTypeName;
          return { kind: 'int', name: CHARACTER_TYPES[character], character };
        }
        return primitiveType(node.text) ?? this.typeOfEntity(this.lookupName(node.text, node.row), node);
      }
      case 'sized_type_specifier': {
        return this.sizedType(node);
      }
      case 'placeholder_type_specifier': {
        if (!allowAuto) return this.error(node.row, 'auto は、この場所では型として使えません。');
        return node.children.some((child) => child.type === 'decltype') ? DECLTYPE_AUTO : AUTO;
      }
      case 'decltype': {
        const operand = node.children[0];
        if (operand?.type === 'auto') {
          if (!allowAuto) return this.error(node.row, 'decltype(auto) は、この場所では型として使えません。');
          return DECLTYPE_AUTO;
        }
        return this.decltypeOf(operand as Syntax);
      }
      case 'type_identifier':
      case 'identifier':
      case 'namespace_identifier': {
        return this.typeOfEntity(this.lookupName(node.text, node.row, typeOnly), node);
      }
      case 'qualified_identifier': {
        return this.typeOfEntity(this.lookupQualified(node, typeOnly), node);
      }
      case 'template_type': {
        return this.templateType(node, this.lookupName((fieldOf(node, 'name') as Syntax).text, node.row, typeOnly));
      }
      case 'class_specifier':
      case 'struct_specifier':
      case 'union_specifier': {
        return this.classSpecifierType(node);
      }
      case 'enum_specifier': {
        return enumSpecifierType(this, node);
      }
      case 'pack_index_type': {
        const element = this.packElement(node);
        return this.typeOfEntity(element, fieldOf(node, 'pack') as Syntax);
      }
      case 'typeof_specifier': {
        // `__typeof__(e)` (a GNU extension) names the type of an expression or a type.
        const operand = node.children[0];
        if (operand.type === 'type_descriptor') return this.typeDescriptor(operand);
        return this.typeOfExpression(operand);
      }
      case 'dependent_type': {
        return this.resolveTypeSpecifier(node.children[0], allowAuto, true);
      }
      case 'type_descriptor': {
        return this.typeDescriptor(node);
      }
      default: {
        return this.error(node.row, `${node.text} は型として使えません。`);
      }
    }
  }

  /** Compiles a class definition or names a declared class, for a class specifier in a declaration. */
  protected abstract classSpecifierType(node: Syntax): Type;

  /** The type a name denotes; `node` is the name's syntax, which may carry template arguments. */
  typeOfEntity(entity: Entity, node: Syntax): Type {
    const nameNode = innermostName(node);
    if (nameNode.type === 'template_type') return this.templateType(nameNode, entity);
    switch (entity.kind) {
      case 'hiddenClass': {
        return this.error(node.row, `型 ${entity.cls.name} には class または struct を付けてください。`);
      }
      case 'class': {
        return classType(entity.cls);
      }
      case 'type': {
        return entity.type;
      }
      case 'template': {
        const deduced = this.deducedClass;
        if (deduced && deduced.node.start === node.start && deduced.node.end === node.end) return deduced.type;
        return this.error(node.row, `${entity.template.name} には <...> でテンプレート引数を書いてください。`);
      }
      default: {
        return this.error(node.row, `${node.text} は型ではありません。`);
      }
    }
  }

  protected templateType(node: Syntax, written: Entity): Type {
    const entity = asTemplate(written);
    if (entity.kind !== 'template') return this.error(node.row, `${node.text} はテンプレートではありません。`);
    return this.instantiateTemplate(entity.template, fieldOf(node, 'arguments') as Syntax, node.row);
  }

  protected instantiateTemplate(template: LibraryTemplate, list: Syntax, row: number): Type {
    if (!template.takesArrayBound && template.program) return template.instantiate(this.templateArguments(list), row);
    if (!template.takesArrayBound) {
      const args = this.templateArguments(list);
      if (args.some((arg) => templateValue(arg) !== undefined || argumentTemplate(arg)))
        return this.error(row, `std::${template.name} のテンプレート引数には型を書いてください。`);
      return this.library.trackDefinition(template.name, template.instantiate(args, row));
    }
    const args = list.children;
    if (args.length !== 2) return this.error(row, `std::${template.name} のテンプレート引数は 2 個です。`);
    const [element, bound] = args;
    const expression =
      bound.type === 'type_descriptor' && !fieldOf(bound, 'declarator') ? (fieldOf(bound, 'type') ?? bound) : bound;
    return this.library.trackDefinition(
      template.name,
      template.instantiate(this.templateTypeArgument(element), this.arrayLength(expression))
    );
  }

  /** The arguments of a template argument list: types, or the values of constant expressions. */
  templateArguments(list: Syntax): Type[] {
    return expandPacks(this, list.children).map((argument) =>
      argument.type === PACK_ELEMENT
        ? withPackElement(this, argument, (pattern) => this.templateTypeArgument(pattern))
        : this.templateTypeArgument(argument)
    );
  }

  private templateTypeArgument(argument: Syntax): Type {
    if (argument.type === 'type_descriptor') {
      // `Box<N>` gives a name the grammar reads as a type, which may name a value.
      const named = fieldOf(argument, 'type');
      if (!fieldOf(argument, 'declarator') && named?.type === 'type_identifier') {
        const entity = this.findName(named.text);
        if (entity?.kind === 'value' || entity?.kind === 'local' || entity?.kind === 'global')
          return this.valueArgument(named);
      }
      // `S<f<int>()>` calls a function template, which the grammar reads as the type of a function.
      const declarator = fieldOf(argument, 'declarator');
      if (
        named?.type === 'template_type' &&
        declarator?.type === 'abstract_function_declarator' &&
        !fieldOf(declarator, 'declarator') &&
        fieldOf(declarator, 'parameters')?.children.length === 0 &&
        this.findName((fieldOf(named, 'name') as Syntax).text)?.kind === 'functions'
      ) {
        const parameters = fieldOf(declarator, 'parameters') as Syntax;
        return this.valueArgument({
          ...argument,
          type: 'call_expression',
          all: [
            { ...named, type: 'template_function', field: 'function' },
            { ...parameters, type: 'argument_list', field: 'arguments' },
          ],
          children: [],
        });
      }
      // `S<is_small_v<T>>` and `S<C<T>>` name a variable template's instance and a concept's satisfaction, which the
      // grammar reads as types.
      if (!fieldOf(argument, 'declarator') && named?.type === 'template_type') {
        const entity = this.findName((fieldOf(named, 'name') as Syntax).text);
        const kind = entity?.kind === 'template' ? entity.template.program?.kind : undefined;
        if (kind === 'variable' || kind === 'concept')
          return this.valueArgument({ ...named, type: 'template_function' });
      }
      // `S<std::is_integral<T>::value>` names a static member, which the grammar reads as a type.
      if (!fieldOf(argument, 'declarator') && named?.type === 'qualified_identifier') {
        const entity = this.lookupQualified(named);
        if (
          entity.kind === 'value' ||
          entity.kind === 'staticField' ||
          entity.kind === 'global' ||
          (entity.kind === 'template' && entity.template.program?.kind === 'variable')
        )
          return this.valueArgument(named);
      }
      return this.templateNameArgument(argument) ?? this.typeDescriptor(argument);
    }
    return this.expressionAsType(argument) ?? this.valueArgument(argument);
  }

  /** The template a template argument names (`Wrap<std::vector>`), or undefined when it names none. */
  templateNameArgument(node: Syntax): Type | undefined {
    const name = node.type === 'type_descriptor' && !fieldOf(node, 'declarator') ? fieldOf(node, 'type') : node;
    const template = name && this.namedTemplate(name);
    if (!template) return undefined;
    if (template.takesArrayBound) return this.unsupported(node.row, `テンプレート引数としての std::${template.name}`);
    const kind = template.program?.kind;
    if (kind === 'variable' || kind === 'concept')
      return this.error(node.row, `${node.text} はクラステンプレートではありません。`);
    return templateArgument(template);
  }

  private valueArgument(node: Syntax): Type {
    const expr = this.rvalue(this.compileExpression(node));
    const constant = this.constantValueOf(expr);
    if (expr.type.kind !== 'int' || constant === undefined)
      return this.error(node.row, `テンプレート引数 ${node.text} には、型か整数の定数式を書いてください。`);
    const { enumeration: _, ...type } = expr.type;
    return { ...unqualifiedInt(type), templateValue: constant };
  }

  /** The type an expression-shaped template argument names, or undefined when it names no type. */
  protected expressionAsType(node: Syntax): Type | undefined {
    if (node.type === 'identifier' || node.type === 'type_identifier') {
      const entity = this.findName(node.text);
      if (entity?.kind === 'class') return classType(entity.cls);
      return entity?.kind === 'type' ? entity.type : undefined;
    }
    if (node.type === 'template_function') {
      const nameNode = fieldOf(node, 'name') as Syntax;
      const entity =
        nameNode.type === 'qualified_identifier' ? this.lookupQualified(nameNode) : this.findName(nameNode.text);
      if (entity?.kind !== 'template') return undefined;
      return this.instantiateTemplate(entity.template, fieldOf(node, 'arguments') as Syntax, node.row);
    }
    if (node.type !== 'qualified_identifier') return undefined;
    const name = fieldOf(node, 'name') as Syntax;
    if (name.type === 'template_function') {
      const entity = this.lookupQualified({
        ...node,
        all: node.all.map((child) => (child === name ? (fieldOf(name, 'name') as Syntax) : child)),
      });
      if (entity.kind !== 'template') return undefined;
      return this.instantiateTemplate(entity.template, fieldOf(name, 'arguments') as Syntax, node.row);
    }
    const entity = this.lookupQualified(node);
    if (entity.kind === 'class') return classType(entity.cls);
    return entity.kind === 'type' ? entity.type : undefined;
  }

  typeDescriptor(node: Syntax, allowAuto = false): Type {
    const base = this.specifiedType(node, allowAuto);
    const declarator = fieldOf(node, 'declarator');
    if (!declarator) return base;
    return this.applyDeclarator(base, declarator).type;
  }

  private sizedType(node: Syntax): Type {
    // The grammar gives the specifier of a functional cast (`short(1)`) as one token without children.
    const words =
      node.all.length === 0
        ? node.text.split(/\s+/)
        : node.all.filter((child) => !child.isNamed).map((child) => child.type);
    const inner = fieldOf(node, 'type');
    if (inner) {
      if (inner.type !== 'primitive_type') return this.error(node.row, `${node.text} という型はありません。`);
      words.push(inner.text);
    }
    return sizedIntType(words) ?? this.error(node.row, `${node.text} という型はありません。`);
  }

  /** A declarator that names a function through a function type an alias or decltype gives (`F f;`). */
  rejectFunctionTypedName(declared: Pick<Declared, 'type' | 'function'>, row: number): void {
    if (!declared.function && declared.type.kind === 'function')
      this.unsupported(row, '型の別名や decltype で関数の型を書いた宣言');
  }

  /**
   * Applies a declarator to the type of a declaration's specifiers, from the outside in, as C++ reads declarators:
   * `int *a[3]` declares an array of three pointers.
   */
  applyDeclarator(base: Type, declarator: Syntax): Declared {
    // `int P::*p` declares a pointer to a member of `P`.
    let memberPointer = declarator.type === 'qualified_identifier' ? fieldOf(declarator, 'name') : undefined;
    while (memberPointer?.type === 'qualified_identifier') memberPointer = fieldOf(memberPointer, 'name');
    if (memberPointer?.type === 'pointer_declarator' || memberPointer?.type === 'abstract_pointer_declarator') {
      const { scope } = this.qualifiedDeclaratorScope(declarator);
      if (scope.kind !== 'class')
        return this.error(declarator.row, `${declarator.text} の :: の前にはクラスを書いてください。`);
      if (base.kind === 'reference') return this.error(declarator.row, '参照のメンバへのポインタは作れません。');
      const isConst = memberPointer.children.some((child) => child.type === 'type_qualifier' && child.text === 'const');
      return this.applyInner(withConst({ kind: 'memberPointer', cls: scope.cls, to: base }, isConst), memberPointer);
    }
    switch (declarator.type) {
      case 'identifier':
      case 'field_identifier':
      case 'type_identifier':
      case 'qualified_identifier':
      case 'destructor_name':
      case 'operator_name':
      case 'template_function': {
        const name = this.declaredName(declarator);
        if (name !== undefined) this.checkHeaderMacro(name.split('::').at(-1) ?? name, declarator.row);
        return { name, nameNode: declarator, type: base };
      }
      case 'parenthesized_declarator':
      case 'abstract_parenthesized_declarator': {
        const inner = declarator.children[0];
        return inner ? this.applyDeclarator(base, inner) : { name: undefined, nameNode: undefined, type: base };
      }
      case 'abstract_function_declarator': {
        this.rejectParenthesizedParameterName(declarator);
        const type = this.functionType(base, declarator);
        const inner = fieldOf(declarator, 'declarator');
        return inner ? this.applyDeclarator(type, inner) : { name: undefined, nameNode: undefined, type };
      }
      case 'pointer_declarator':
      case 'abstract_pointer_declarator': {
        const isConst = declarator.children.some((child) => child.type === 'type_qualifier' && child.text === 'const');
        if (base.kind === 'reference') return this.error(declarator.row, '参照へのポインタは作れません。');
        return this.applyInner(pointerTo(base, isConst), declarator);
      }
      case 'reference_declarator':
      case 'abstract_reference_declarator': {
        const isRvalue = hasToken(declarator, '&&');
        // A reference to a reference that a template argument or an alias names collapses (C++20 [dcl.ref]p6).
        if (base.kind === 'reference')
          return this.applyInner(referenceTo(base.to, base.isRvalue === true && isRvalue), declarator);
        if (base.kind === 'void') return this.error(declarator.row, 'void への参照は作れません。');
        if (base.kind === 'function') return this.unsupported(declarator.row, '関数への参照');
        return this.applyInner(referenceTo(base, isRvalue), declarator);
      }
      case 'array_declarator':
      case 'abstract_array_declarator': {
        if (base.kind === 'reference') return this.error(declarator.row, '参照の配列は作れません。');
        if (base.kind === 'void') return this.error(declarator.row, 'void の配列は作れません。');
        if (base.kind === 'array' && base.variableLength)
          return this.unsupported(declarator.row, '内側の大きさが定数でない多次元配列');
        if (base.kind === 'array' && base.length === undefined)
          return this.error(declarator.row, '多次元配列の内側の大きさを書いてください。');
        if (hasAuto(base)) return this.error(declarator.row, '配列の要素の型を auto で書くことはできません。');
        const size = fieldOf(declarator, 'size');
        const variableLength = size && this.allowsVariableLength ? this.variableLengthOf(size) : undefined;
        if (variableLength) return this.applyInner({ kind: 'array', of: base, variableLength }, declarator);
        const length = size ? this.arrayLength(size) : undefined;
        return this.applyInner({ kind: 'array', of: base, length }, declarator);
      }
      case 'operator_cast': {
        // A conversion function (`operator int() const`) returns the type it names.
        const type = this.conversionType(declarator);
        const { parameters } = conversionDeclarators(fieldOf(declarator, 'declarator') as Syntax);
        return { name: this.conversionName(declarator), nameNode: declarator, type, function: parameters };
      }
      case 'function_declarator': {
        // `auto f() -> int` writes the return type after the parameters.
        const trailing = declarator.children.find((child) => child.type === 'trailing_return_type');
        if (trailing) {
          if (!isAuto(base))
            this.error(declarator.row, '後置の戻り値の型（-> 型）を書くときは、前の型を auto にしてください。');
          // The parameters are in scope in the trailing return type (`auto f(int a) -> decltype(a)`).
          const parameters = fieldOf(declarator, 'parameters');
          let trailingType: Type = base;
          this.withNames((declare) => {
            if (parameters) this.declareParameterNames(parameters, declare);
            trailingType = this.typeDescriptor(trailing.children[0], true);
          });
          base = trailingType;
        }
        let inner = fieldOf(declarator, 'declarator');
        // `int (h)(int)` declares the function h, its name only parenthesized.
        while (inner?.type === 'parenthesized_declarator' && isParenthesizedName(inner))
          inner = inner.children.find((child) => child.isNamed);
        // `int (*fp)(int)` declares a pointer to a function type rather than a function.
        if (inner?.type === 'parenthesized_declarator' || inner?.type === 'abstract_parenthesized_declarator')
          return this.applyDeclarator(this.functionType(base, declarator), inner);
        const declared = inner
          ? this.applyDeclarator(base, inner)
          : { name: undefined, nameNode: undefined, type: base };
        return { ...declared, function: declarator };
      }
      case 'init_declarator': {
        return this.applyDeclarator(base, fieldOf(declarator, 'declarator') as Syntax);
      }
      default: {
        return this.error(declarator.row, `${declarator.text} は、この書き方では宣言できません。`);
      }
    }
  }

  /**
   * `int (g)(int)` as a parameter: the grammar reads the parenthesized name `(g)` as a parameter list. A name that
   * `isType` or lookup finds as a type makes it a function type (`int (T)`).
   */
  rejectParenthesizedParameterName(declarator: Syntax, isType = (_name: string) => false): void {
    const onlyName = namesOneParameterOnly(declarator);
    if (onlyName !== undefined && !isType(onlyName) && this.findName(onlyName, true) === undefined)
      this.unsupported(declarator.row, '括弧で囲んだ引数の名前');
  }

  private applyInner(type: Type, declarator: Syntax): Declared {
    const inner =
      fieldOf(declarator, 'declarator') ??
      declarator.children.find((child) => child.type !== 'type_qualifier' && child.field !== 'size');
    if (!inner) return { name: undefined, nameNode: undefined, type };
    return this.applyDeclarator(type, inner);
  }

  protected functionType(ret: Type, declarator: Syntax): Type {
    if (ret.kind === 'array') this.error(declarator.row, '関数は配列を返せません。');
    if (ret.kind === 'function') this.error(declarator.row, '関数は関数を返せません。');
    const parameters = fieldOf(declarator, 'parameters');
    const isConstMember = declarator.children.some(
      (child) => child.type === 'type_qualifier' && child.text === 'const'
    );
    return {
      kind: 'function',
      ret,
      params: parameters ? this.parameterTypes(parameters) : [],
      ...(isConstMember ? { isConstMember } : {}),
      ...(parameters?.children.some((param) => param.type === 'variadic_parameter') ? { isVariadic: true } : {}),
    };
  }

  /** The type of an unevaluated expression, without a reference. */
  protected abstract typeOfExpression(operand: Syntax): Type;

  /** The type `decltype(e)` names (C++20 [dcl.type.decltype]). */
  protected abstract decltypeOf(operand: Syntax): Type;

  /** Declares a parameter list's names, for the unevaluated operands of a trailing return type. */
  protected abstract declareParameterNames(list: Syntax, declare: (name: string, entity: Entity) => void): void;

  /** The types of a parameter list's parameters, after arrays and functions decay to pointers. */
  protected abstract parameterTypes(list: Syntax): Type[];

  conversionType(node: Syntax): Type {
    const base = this.specifiedType(node);
    const { type } = conversionDeclarators(fieldOf(node, 'declarator') as Syntax);
    return type ? this.applyDeclarator(base, type).type : base;
  }

  conversionName(node: Syntax): string {
    return `operator ${typeName(this.conversionType(node))}`;
  }

  private declaredName(node: Syntax): string {
    if (node.type === 'qualified_identifier') return this.declaredName(fieldOf(node, 'name') as Syntax);
    if (node.type === 'destructor_name') return `~${node.children[0]?.text ?? ''}`;
    if (node.type === 'operator_name') return operatorName(node);
    if (node.type === 'operator_cast') return this.conversionName(node);
    if (node.type === 'template_function') return this.unsupported(node.row, 'テンプレートの特殊化');
    return node.text;
  }

  /** The length of an array, which must be a constant expression. */
  protected abstract arrayLength(size: Syntax): number;

  /** The length of a variable-length array (`int a[n];`), evaluated where it is declared, or undefined for a constant. */
  protected abstract variableLengthOf(size: Syntax): Eval<unknown> | undefined;

  abstract compileExpression(node: Syntax): Expr;

  abstract rvalue(expr: Expr): Expr;

  /** The value of a constant expression of arithmetic type, or undefined when the expression is none. */
  abstract constantValueOf(expr: Expr): number | bigint | undefined;

  describeType(type: Type): string {
    return typeName(type);
  }
}

function declaringClasses(cls: ClassInfo, declared: (cls: ClassInfo) => unknown): ClassInfo[] {
  if (declared(cls)) return [cls];
  const bases = [cls.base, ...[...cls.secondaryBases, ...cls.directVirtualBases].map((base) => base.cls)];
  const found = new Set(bases.flatMap((base) => (base ? declaringClasses(base, declared) : [])));
  // A member of a virtual base is hidden by a member of a class derived from it on another path.
  return [...found].filter((owner) => ![...found].some((other) => other !== owner && other.isDerivedFrom(owner)));
}

function directivesIn(scope: Scope, at: NamespaceInfo | undefined): Directive[] {
  return scope.usings.map((nominated) => ({ nominated, level: enclosingBoth(at, nominated) }));
}

/** The nearest namespace (undefined for the global one) that encloses or is both `at` and `nominated`. */
function enclosingBoth(at: NamespaceInfo | undefined, nominated: NamespaceInfo): NamespaceInfo | undefined {
  for (let ns = at; ns; ns = ns.parent) {
    for (let outer: NamespaceInfo | undefined = nominated; outer; outer = outer.parent) if (outer === ns) return ns;
  }
  return undefined;
}

/**
 * The name of an operator function, with no spaces in its symbol: `operator+`, `operator()`, `operator[]`, or with a
 * space before a word: `operator new[]`, `operator co_await`, and `operator""_km` for a literal operator.
 */
export function operatorName(node: Syntax): string {
  const symbol = node.text.replace(/^operator/, '').replaceAll(/\s+/g, '');
  return /^[a-z_]/i.test(symbol) ? `operator ${symbol}` : `operator${symbol}`;
}

function unqualifiedInt<T extends { isConst?: boolean }>(type: T): T {
  const { isConst: _, ...rest } = type;
  return rest as T;
}

/** The type that `auto` stands for until an initializer decides it. */
export const AUTO: Extract<Type, { kind: 'class' }> = classType(new ClassInfo('auto', 'class'));
/** `decltype(auto)`, which deduces what `decltype` gives for its initializer. */
export const DECLTYPE_AUTO: Extract<Type, { kind: 'class' }> = classType(new ClassInfo('decltype(auto)', 'class'));

export function isDecltypeAuto(type: Type): boolean {
  return type.kind === 'class' && type.cls === DECLTYPE_AUTO.cls;
}

export function isAuto(type: Type): boolean {
  return type.kind === 'class' && (type.cls === AUTO.cls || type.cls === DECLTYPE_AUTO.cls);
}

/** A template a name denotes, which the name of a class template's instance in its own scope also denotes. */
export function asTemplate(entity: Entity): Entity {
  return entity.kind === 'class' && entity.cls.templateEntity ? entity.cls.templateEntity : entity;
}

/** The last component of a name, qualified or not: `Inner<U>` of `ns::Outer<T>::template Inner<U>`. */
function innermostName(node: Syntax): Syntax {
  let current = withoutTemplateKeyword(node);
  while (current.type === 'qualified_identifier') current = withoutTemplateKeyword(fieldOf(current, 'name') as Syntax);
  return current;
}

/** The name `template Inner<U>` marks as a dependent name. */
function withoutTemplateKeyword(node: Syntax): Syntax {
  return node.type === 'dependent_name' ? (node.children[0] as Syntax) : node;
}

function isTypeName(entity: Entity): boolean {
  return entity.kind === 'class' || entity.kind === 'type' || entity.kind === 'template' || entity.kind === 'namespace';
}

export function hasAuto(type: Type): boolean {
  if (type.kind === 'pointer' || type.kind === 'reference') return hasAuto(type.to);
  return isAuto(type);
}

const PRIMITIVE_TYPES: Record<string, Type> = {
  void: VOID,
  bool: { kind: 'int', name: 'bool' },
  char: { kind: 'int', name: 'char' },
  int: { kind: 'int', name: 'int' },
  short: { kind: 'int', name: 'short' },
  long: { kind: 'int', name: 'long' },
  unsigned: { kind: 'int', name: 'uint' },
  signed: { kind: 'int', name: 'int' },
  float: { kind: 'float', name: 'float' },
  double: { kind: 'float', name: 'double' },
};

function primitiveType(text: string): Type | undefined {
  return PRIMITIVE_TYPES[text];
}

/** The integer type that a combination of `signed`, `unsigned`, `short`, `long`, `char`, `int`, `double` names. */
function sizedIntType(words: string[]): Type | undefined {
  const count = (word: string): number => words.filter((candidate) => candidate === word).length;
  const isUnsigned = count('unsigned') > 0;
  const isSigned = count('signed') > 0;
  const longs = count('long');
  const shorts = count('short');
  if (isUnsigned && isSigned) return;
  if (count('double') > 0)
    return longs === 1 && !isUnsigned && !isSigned && shorts === 0 ? { kind: 'float', name: 'ldouble' } : undefined;
  if (count('char') > 0) {
    if (longs > 0 || shorts > 0) return;
    if (isUnsigned) return { kind: 'int', name: 'uchar' };
    return { kind: 'int', name: isSigned ? 'schar' : 'char' };
  }
  const others = words.filter((word) => !['unsigned', 'signed', 'long', 'short', 'int'].includes(word));
  if (others.length > 0 || count('int') > 1 || longs > 2 || (shorts > 0 && longs > 0) || shorts > 1) return;
  let name: IntName = 'int';
  if (shorts === 1) name = 'short';
  if (longs === 1) name = 'long';
  if (longs === 2) name = 'llong';
  if (isUnsigned) name = unsignedName(name);
  return { kind: 'int', name };
}

function unsignedName(name: IntName): IntName {
  const names: Partial<Record<IntName, IntName>> = { short: 'ushort', int: 'uint', long: 'ulong', llong: 'ullong' };
  return names[name] ?? name;
}

/** Whether a declaration declares a function: its declarator ends in a parameter list. */
function declaresFunction(declaration: Syntax): boolean {
  let current = fieldOf(declaration, 'declarator');
  while (current) {
    if (current.type === 'function_declarator') return true;
    if (current.type === 'init_declarator' || current.type === 'parenthesized_declarator') return false;
    current = fieldOf(current, 'declarator') ?? current.children.find((child) => child.type.endsWith('declarator'));
  }
  return false;
}

/**
 * The declarators of a conversion function (`operator int*() const`): those of the type it converts to, without the
 * innermost one, which declares the function's parameters.
 */
function conversionDeclarators(declarator: Syntax): { type: Syntax | undefined; parameters: Syntax | undefined } {
  if (declarator.type === 'abstract_function_declarator') return { type: undefined, parameters: declarator };
  const inner = declarator.children.find((child) => child.type.endsWith('declarator'));
  if (!inner) return { type: declarator, parameters: undefined };
  const split = conversionDeclarators(inner);
  const all = declarator.all.flatMap((child) => (child === inner ? (split.type ? [split.type] : []) : [child]));
  return { type: { ...declarator, all, children: all.filter((child) => child.isNamed) }, parameters: split.parameters };
}

const ITERATOR_TAGS = {
  forward: 'forward_iterator_tag',
  bidirectional: 'bidirectional_iterator_tag',
  randomAccess: 'random_access_iterator_tag',
} as const;

/** Whether a member is used through an object: a non-static data member or a set of only non-static functions. */
function needsObject(member: Entity): boolean {
  if (member.kind === 'field') return true;
  return member.kind === 'functions' && member.functions.every((fn) => fn.owner !== undefined && !fn.isStatic);
}

/** Whether a parenthesized declarator holds only a name, possibly in more parentheses (`(h)`, `((h))`). */
function isParenthesizedName(declarator: Syntax): boolean {
  const named = declarator.children.filter((child) => child.isNamed);
  const [only] = named;
  if (named.length !== 1 || !only) return false;
  if (only.type === 'parenthesized_declarator') return isParenthesizedName(only);
  // `(C::*p)` is a pointer to a member, which the grammar reads as a qualified name.
  const isName = ['identifier', 'field_identifier', 'qualified_identifier', 'operator_name', 'destructor_name'];
  return isName.includes(only.type) && !only.text.includes('*');
}

/** The identifier an abstract function declarator's parameter list holds alone (`(g)`), if that is all it holds. */
function namesOneParameterOnly(declarator: Syntax): string | undefined {
  const parameters = (fieldOf(declarator, 'parameters')?.children ?? []).filter((child) => child.isNamed);
  const [only] = parameters;
  if (parameters.length !== 1 || only?.type !== 'parameter_declaration' || fieldOf(only, 'declarator'))
    return undefined;
  const type = fieldOf(only, 'type');
  return type?.type === 'type_identifier' && only.text === type.text ? type.text : undefined;
}
