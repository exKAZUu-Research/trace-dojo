import { CompileError } from '../interpreter/diagnostics';
import type { DeductionGuide } from './classTemplateDeduction';
import type { Compiler } from './compiler';
import { functionTypeOf, singleFunction } from './conversions';
import { UnsupportedFeatureError } from './errors';
import { constantExpr, type Expr } from './expr';
import type { LibraryTemplate } from './library/registry';
import { typeKey } from './library/templates';
import { type Entity, type NamespaceInfo, Scope } from './scopes';
import { fieldOf, hasToken, type Syntax } from './syntax';
import {
  type ClassInfo,
  classType,
  decay,
  type IntType,
  isConstType,
  nonReference,
  pointerTo,
  referenceTo,
  selfAndBases,
  type Type,
  typeName,
  unqualified,
} from './types';

export interface TemplateParameter {
  name: string | undefined;
  kind: 'type' | 'value' | 'template';
  isPack: boolean;
  /** The syntax of a value parameter's type, which may name the parameters before it. */
  valueType?: Syntax;
  valueDeclaration?: Syntax;
  defaultValue?: Syntax;
  /** The concept a constrained type parameter's argument must satisfy (`template <std::integral T>`). */
  constraint?: Syntax;
  /** A template template parameter's own parameter list. */
  templateParameters?: Syntax;
}

/**
 * A template argument, as `Compiler.templateArguments` gives it: a type, a value that the template argument list
 * names (`Array<int, 3>`), carried by an integer type with its value, or a template (`Wrap<std::vector>`), carried by
 * a void type with the template.
 */
export type TemplateArgument = Type;

export function templateValue(argument: TemplateArgument): number | bigint | undefined {
  return argument.kind === 'int' ? argument.templateValue : undefined;
}

export function argumentTemplate(argument: TemplateArgument): LibraryTemplate | undefined {
  return argument.kind === 'void' ? argument.template : undefined;
}

export function argumentKind(argument: TemplateArgument): TemplateParameter['kind'] {
  if (argumentTemplate(argument)) return 'template';
  return templateValue(argument) === undefined ? 'type' : 'value';
}

export function templateArgument(template: LibraryTemplate): TemplateArgument {
  return { kind: 'void', template };
}

export function valueArgument(type: IntType, value: number | bigint): TemplateArgument {
  return { ...unqualified(type), templateValue: value };
}

/** A key that tells template argument lists apart, for reusing an instance. */
export function argumentsKey(args: readonly TemplateArgument[]): string {
  return args
    .map((arg) => {
      const value = templateValue(arg);
      return value === undefined ? typeKey(arg) : `=${value}`;
    })
    .join(',');
}

/** The template argument list as C++ writes it, such as `<int, 3>`. */
export function argumentsText(args: readonly TemplateArgument[]): string {
  const text = args.map((arg) => {
    const value = templateValue(arg);
    return value === undefined ? typeName(arg) : String(value);
  });
  return `<${text.join(', ')}>`;
}

/** Reads a template parameter list (C++20 [temp.param]). */
export function templateParameters(list: Syntax): TemplateParameter[] {
  return list.children.map((node) => {
    switch (node.type) {
      case 'type_parameter_declaration':
      case 'variadic_type_parameter_declaration': {
        return {
          name: node.children.find((child) => child.type === 'type_identifier')?.text,
          kind: 'type',
          isPack: node.type === 'variadic_type_parameter_declaration',
        };
      }
      case 'optional_type_parameter_declaration': {
        return {
          name: fieldOf(node, 'name')?.text,
          kind: 'type',
          isPack: false,
          defaultValue: fieldOf(node, 'default_type'),
        };
      }
      case 'template_template_parameter_declaration': {
        const inner = node.children.find((child) => child.field !== 'parameters');
        const name = inner?.children.find((child) => child.type === 'type_identifier')?.text;
        return {
          name,
          kind: 'template',
          isPack: inner?.type === 'variadic_type_parameter_declaration',
          defaultValue: inner ? fieldOf(inner, 'default_type') : undefined,
          templateParameters: fieldOf(node, 'parameters'),
        };
      }
      default: {
        const declarator = fieldOf(node, 'declarator');
        const isPack = node.type === 'variadic_parameter_declaration';
        const nameNode = declarator?.type === 'variadic_declarator' ? declarator.children[0] : declarator;
        return {
          name: nameNode?.text,
          kind: 'value',
          isPack,
          valueType: fieldOf(node, 'type'),
          valueDeclaration: node,
          defaultValue: fieldOf(node, 'default_value'),
        };
      }
    }
  });
}

/** Declaration text with a template's parameters named by their positions, which redeclarations may rename. */
export function positionalText(text: string, parameters: readonly TemplateParameter[]): string {
  return text.replaceAll(/[\p{L}_][\p{L}\p{N}_]*/gu, (word) => {
    const index = parameters.findIndex((parameter) => parameter.name === word);
    return index === -1 ? word : `$${index}`;
  });
}

/**
 * The template head (C++20 [temp.over.link]) as redeclarations agree on it: each parameter's kind, pack, value type,
 * and constraint, without default arguments.
 */
export function templateHeadText(parameters: readonly TemplateParameter[]): string {
  return parameters
    .map(
      (parameter) =>
        `${parameter.kind}${parameter.isPack ? '...' : ''} ${parameter.valueType?.text ?? ''} ${parameter.constraint?.text ?? ''}`
    )
    .join(',');
}

/** What a template's parameters are bound to while one of its instances is compiled. */
export class TemplateBindings {
  readonly scope = new Scope();
  readonly args: TemplateArgument[] = [];

  bind(parameter: TemplateParameter, argument: TemplateArgument | TemplateArgument[]): void {
    if (Array.isArray(argument)) {
      this.args.push(...argument);
      if (parameter.name) this.scope.names.set(parameter.name, { kind: 'pack', items: argument.map(argumentEntity) });
      return;
    }
    this.args.push(argument);
    if (parameter.name) this.scope.names.set(parameter.name, argumentEntity(argument));
  }
}

function argumentEntity(argument: TemplateArgument): Entity {
  const template = argumentTemplate(argument);
  if (template) return { kind: 'template', template };
  const value = templateValue(argument);
  if (value === undefined) return { kind: 'type', type: argument };
  const { templateValue: _, ...plain } = unqualified(argument as IntType);
  return { kind: 'value', make: (row) => constantExpr(plain, value, row) };
}

/** A shape a function template's parameter type has, which deduction matches an argument's type against. */
type Pattern =
  | { kind: 'parameter'; name: string; isConst: boolean }
  | { kind: 'fixed'; node: Syntax; declarator: Syntax | undefined; isConst: boolean }
  | { kind: 'pointer'; to: Pattern; isConst: boolean }
  /** A pointer to a member (`T C::*`, `R (K::*)(A)`) of the class the scope names. */
  | { kind: 'memberPointer'; cls: Pattern; to: Pattern }
  | { kind: 'reference'; to: Pattern; isRvalue: boolean }
  | { kind: 'array'; of: Pattern; size: string | number | undefined }
  | {
      kind: 'instance';
      name: Syntax;
      args: (Pattern | { kind: 'valueName'; name: string })[];
      isConst: boolean;
      /** Whether the name is a template parameter's (`C<T>`), which the argument's class template deduces. */
      isParameter: boolean;
    }
  | { kind: 'function'; ret: Pattern; params: Pattern[] }
  | { kind: 'nondeduced' };

/**
 * Deduces template arguments from a call's arguments (C++20 [temp.deduct.call]), matching the shapes of the parameter
 * types against the arguments' types.
 */
export class Deduction {
  readonly types = new Map<string, Type>();
  readonly values = new Map<string, number | bigint>();
  readonly packs = new Map<string, Type[]>();
  /** The types of the values explicit template arguments give, which `auto` parameters take. */
  readonly valueTypes = new Map<string, Type>();
  /** The parameters explicit template arguments bind, which deduction leaves as they are. */
  readonly fixed = new Set<string>();
  /**
   * Whether patterns match types as a partial specialization's arguments do, where `T&&` matches only an rvalue
   * reference and `const T` only a const type, unlike a function parameter's type, which an argument's type adjusts.
   */
  private isExact = false;
  /** The packs lists of template arguments bind (`variant<T...>`), which every such list must agree on. */
  private readonly listPacks = new Map<string, Type[]>();
  private readonly bracedElementTypes = new Map<Syntax, readonly Type[]>();

  /** Matches a pattern against a template argument of a partial specialization. */
  matchSpecializationArgument(pattern: Pattern, type: Type): boolean {
    this.isExact = true;
    try {
      return this.match(pattern, type);
    } finally {
      this.isExact = false;
    }
  }

  constructor(
    readonly compiler: Compiler,
    private readonly parameters: readonly TemplateParameter[]
  ) {}

  private parameterNamed(name: string): TemplateParameter | undefined {
    return this.parameters.find((parameter) => parameter.name === name);
  }

  /** The pattern of a declaration's type: its specifiers and its declarator. */
  pattern(declaration: Syntax, declarator: Syntax | undefined): Pattern {
    const specifier = fieldOf(declaration, 'type');
    const isConst = declaration.children.some((child) => child.type === 'type_qualifier' && child.text === 'const');
    if (!specifier) return { kind: 'nondeduced' };
    return this.applyDeclarator(this.specifierPattern(specifier, isConst), declarator);
  }

  private specifierPattern(node: Syntax, isConst: boolean): Pattern {
    if (
      (node.type === 'type_identifier' || node.type === 'identifier') &&
      this.parameterNamed(node.text)?.kind === 'type'
    )
      return { kind: 'parameter', name: node.text, isConst };
    if (!this.mentionsParameter(node)) return { kind: 'fixed', node, declarator: undefined, isConst };
    const templateType = node.type === 'qualified_identifier' ? fieldOf(node, 'name') : node;
    const templateName = templateType?.type === 'template_type' ? (fieldOf(templateType, 'name') as Syntax) : undefined;
    const isParameter = templateName !== undefined && this.parameterNamed(templateName.text)?.kind === 'template';
    if (templateType?.type === 'template_type' && (isParameter || !this.mentionsParameter(templateName as Syntax))) {
      const name =
        node.type === 'qualified_identifier'
          ? {
              ...node,
              all: node.all.map((child) =>
                child === templateType ? (fieldOf(templateType, 'name') as Syntax) : child
              ),
            }
          : (fieldOf(templateType, 'name') as Syntax);
      const list = fieldOf(templateType, 'arguments') as Syntax;
      const args = list.children.map((written): Pattern | { kind: 'valueName'; name: string } => {
        // A pack expansion (`Seq<I...>`) deduces its pack from the arguments left over.
        const argument =
          written.type === 'parameter_pack_expansion' ? (fieldOf(written, 'pattern') as Syntax) : written;
        if (argument.type === 'type_descriptor') {
          const inner = fieldOf(argument, 'type') as Syntax;
          const parameter = this.parameterNamed(inner.text);
          if (parameter?.kind === 'value') return { kind: 'valueName', name: inner.text };
          return this.pattern(argument, fieldOf(argument, 'declarator'));
        }
        if (argument.type === 'identifier' && this.parameterNamed(argument.text)?.kind === 'value')
          return { kind: 'valueName', name: argument.text };
        return { kind: 'nondeduced' };
      });
      return { kind: 'instance', name, args, isConst, isParameter };
    }
    return { kind: 'nondeduced' };
  }

  private applyDeclarator(base: Pattern, declarator: Syntax | undefined): Pattern {
    if (!declarator) return base;
    switch (declarator.type) {
      case 'qualified_identifier': {
        // `T C::*p` parses as the scope `C` qualifying a pointer declarator.
        const pointer = fieldOf(declarator, 'name');
        const scope = fieldOf(declarator, 'scope');
        if (!scope || (pointer?.type !== 'pointer_declarator' && pointer?.type !== 'abstract_pointer_declarator'))
          return { kind: 'nondeduced' };
        const cls = this.specifierPattern(
          { ...scope, type: scope.type === 'namespace_identifier' ? 'type_identifier' : scope.type },
          false
        );
        return this.applyDeclarator({ kind: 'memberPointer', cls, to: base }, innerDeclarator(pointer));
      }
      case 'pointer_declarator':
      case 'abstract_pointer_declarator': {
        const isConst = declarator.children.some((child) => child.type === 'type_qualifier' && child.text === 'const');
        return this.applyDeclarator({ kind: 'pointer', to: base, isConst }, innerDeclarator(declarator));
      }
      case 'reference_declarator':
      case 'abstract_reference_declarator': {
        const reference: Pattern = { kind: 'reference', to: base, isRvalue: hasToken(declarator, '&&') };
        return this.applyDeclarator(reference, innerDeclarator(declarator));
      }
      case 'array_declarator':
      case 'abstract_array_declarator': {
        const size = fieldOf(declarator, 'size');
        const bound = size?.type === 'identifier' && this.parameterNamed(size.text) ? size.text : undefined;
        return this.applyDeclarator(
          { kind: 'array', of: base, size: bound ?? (size ? Number(size.text) : undefined) },
          innerDeclarator(declarator)
        );
      }
      case 'parenthesized_declarator':
      case 'abstract_parenthesized_declarator': {
        return this.applyDeclarator(base, declarator.children[0]);
      }
      case 'function_declarator':
      case 'abstract_function_declarator': {
        if (declarator.type === 'abstract_function_declarator')
          this.compiler.rejectParenthesizedParameterName(declarator, (name) => this.parameterNamed(name) !== undefined);
        const parameters = fieldOf(declarator, 'parameters')?.children ?? [];
        const params = parameters.map((parameter) => this.pattern(parameter, fieldOf(parameter, 'declarator')));
        return this.applyDeclarator({ kind: 'function', ret: base, params }, fieldOf(declarator, 'declarator'));
      }
      case 'variadic_declarator': {
        return this.applyDeclarator(base, declarator.children[0]);
      }
      default: {
        return base;
      }
    }
  }

  private mentionsParameter(node: Syntax): boolean {
    if ((node.type === 'type_identifier' || node.type === 'identifier') && this.parameterNamed(node.text)) return true;
    return node.children.some((child) => this.mentionsParameter(child));
  }

  /**
   * Compiles the elements of the call's braced arguments where the call is, before deduction moves to the scope of
   * the template's declaration, where the call's local names are not visible.
   */
  compileBracedArguments(args: readonly Expr[]): void {
    for (const { braced } of args) {
      if (!braced || braced.children.some((node) => node.type === 'initializer_list')) continue;
      try {
        this.bracedElementTypes.set(
          braced,
          braced.children.map((node) => this.compiler.compileExpression(node).type)
        );
      } catch (error) {
        // An element that is no expression on its own (a designator) deduces nothing, which matching reports.
        if (!isSubstitutionFailure(error)) throw error;
      }
    }
  }

  /**
   * Matches the arguments a function parameter pack (`As... xs`) takes, which must agree with the types a list
   * (`void (*)(As...)`) gave its packs before.
   */
  matchPackArguments(pattern: Pattern, args: readonly Expr[]): boolean {
    const listed = new Map([...this.listPacks.keys()].map((name) => [name, this.packs.get(name)?.length ?? 0]));
    if (!args.every((arg) => this.matchArgument(pattern, arg))) return false;
    return [...listed].every(([name, length]) => {
      const added = this.packs.get(name)?.splice(length) ?? [];
      return added.length === 0 || this.bindPack(name, added);
    });
  }

  /** Whether matching a pattern deduces a template parameter that no explicit template argument fixes. */
  deduces(pattern: Pattern | { kind: 'valueName'; name: string }): boolean {
    switch (pattern.kind) {
      case 'parameter':
      case 'valueName': {
        return !this.fixed.has(pattern.name);
      }
      case 'pointer':
      case 'reference': {
        return this.deduces(pattern.to);
      }
      case 'memberPointer': {
        return this.deduces(pattern.cls) || this.deduces(pattern.to);
      }
      case 'array': {
        return (typeof pattern.size === 'string' && !this.fixed.has(pattern.size)) || this.deduces(pattern.of);
      }
      case 'instance': {
        return (
          (pattern.isParameter && !this.fixed.has(pattern.name.text)) || pattern.args.some((arg) => this.deduces(arg))
        );
      }
      case 'function': {
        return this.deduces(pattern.ret) || pattern.params.some((param) => this.deduces(param));
      }
      default: {
        return false;
      }
    }
  }

  /** Matches a call argument against a parameter's pattern, after the adjustments a call makes (C++20 [temp.deduct.call]). */
  matchArgument(pattern: Pattern, arg: Expr): boolean {
    if (arg.braced) {
      const { braced } = arg;
      if (braced.children.some((node) => node.type === 'initializer_list'))
        return this.matchInitializerList(pattern, () => []) === undefined;
      return (
        this.matchInitializerList(
          pattern,
          () =>
            this.bracedElementTypes.get(braced) ??
            braced.children.map((node) => this.compiler.compileExpression(node).type)
        ) ?? true
      );
    }
    let type = arg.type;
    if (arg.functions) {
      const fn = singleFunction(arg);
      if (!fn) return pattern.kind === 'nondeduced';
      type = functionTypeOf(fn);
    }
    if (pattern.kind === 'reference') {
      // A function's name passed to a forwarding reference deduces a pointer to the function, which the interpreter
      // calls as the reference to the function the language deduces.
      if (arg.functions && pattern.isRvalue && pattern.to.kind === 'parameter' && type.kind === 'function')
        return this.bind(pattern.to.name, pointerTo(type));
      // A forwarding reference (`T&&`) deduces `T&` from an lvalue.
      if (pattern.isRvalue && pattern.to.kind === 'parameter' && !pattern.to.isConst) {
        const isLvalue = arg.isLvalue && !arg.isXvalue;
        if (!isLvalue && isConstType(type) && (arg.isXvalue || type.kind === 'class'))
          return this.compiler.unsupported(
            arg.row,
            'const の右辺値（std::move した const の変数など）を転送参照に渡すこと'
          );
        return this.bind(pattern.to.name, isLvalue ? referenceTo(type) : unqualified(type));
      }
      return this.match(pattern.to, type);
    }
    if (type.kind === 'array') type = pointerTo(type.of);
    else if (type.kind === 'function') type = pointerTo(type);
    return this.match(pattern, unqualified(type));
  }

  /**
   * Deduces the element type of a `std::initializer_list<T>` or array (`T[N]`) parameter from the types of a braced
   * list's elements (and an array's bound from their count), telling whether they match, or undefined when the
   * parameter is neither, which a braced list deduces nothing from (C++20 [temp.deduct.call]p1).
   */
  matchInitializerList(pattern: Pattern, elements: () => readonly Type[]): boolean | undefined {
    const list = pattern.kind === 'reference' ? pattern.to : pattern;
    if (list.kind === 'array') {
      const types = elements();
      const fitsBound =
        typeof list.size === 'string'
          ? this.bindValue(list.size, types.length)
          : list.size === undefined || types.length <= list.size;
      return fitsBound && types.every((type) => this.match(list.of, unqualified(decay(nonReference(type)))));
    }
    if (
      list.kind !== 'instance' ||
      list.args.length !== 1 ||
      list.name.text.replace(/^std::/, '').replace(/<.*$/s, '') !== 'initializer_list'
    )
      return undefined;
    const [element] = list.args;
    if (element.kind === 'valueName') return false;
    return elements().every((type) => this.match(element, unqualified(decay(nonReference(type)))));
  }

  match(pattern: Pattern, type: Type): boolean {
    switch (pattern.kind) {
      case 'parameter': {
        let bound = type;
        if (pattern.isConst) {
          if (this.isExact && !isConstType(type)) return false;
          bound = unqualified(bound);
        }
        return this.bind(pattern.name, bound);
      }
      case 'pointer': {
        if (type.kind !== 'pointer') return false;
        if (this.isExact && pattern.isConst !== isConstType(type)) return false;
        return this.match(pattern.to, type.to);
      }
      case 'memberPointer': {
        return (
          type.kind === 'memberPointer' &&
          this.match(pattern.cls, classType(type.cls)) &&
          this.match(pattern.to, type.to)
        );
      }
      case 'reference': {
        if (this.isExact && (type.kind !== 'reference' || (type.isRvalue === true) !== pattern.isRvalue)) return false;
        return this.match(pattern.to, type.kind === 'reference' ? type.to : type);
      }
      case 'array': {
        if (type.kind !== 'array') return false;
        if (this.isExact && (pattern.size === undefined) !== (type.length === undefined)) return false;
        if (typeof pattern.size === 'string' && type.length !== undefined && !this.bindValue(pattern.size, type.length))
          return false;
        return this.match(pattern.of, type.of);
      }
      case 'instance': {
        return this.matchInstance(pattern, type);
      }
      case 'function': {
        if (type.kind !== 'function' || !this.match(pattern.ret, type.ret)) return false;
        return this.matchList(
          pattern.params,
          type.params.map((param) => unqualified(param))
        );
      }
      default: {
        return true;
      }
    }
  }

  private matchInstance(pattern: Extract<Pattern, { kind: 'instance' }>, type: Type): boolean {
    const parameter = pattern.isParameter ? pattern.name.text : undefined;
    const named = parameter === undefined ? this.compiler.templateOfName(pattern.name) : this.boundTemplate(parameter);
    if (named instanceof Object && (named as ClassTemplateInfo).kind === 'alias')
      return this.matchAlias(pattern, named as ClassTemplateInfo, type);
    if (type.kind !== 'class') return false;
    // A derived class's base that is an instance of the template matches too.
    for (const cls of selfAndBases(type.cls)) {
      const deduced =
        named === undefined && parameter !== undefined ? this.compiler.classTemplateArgument(cls) : undefined;
      const template = deduced ? templateIdentity(deduced) : named;
      const args = this.compiler.instanceArguments(cls, template);
      if (!args) continue;
      if (deduced && !this.bind(parameter as string, deduced)) return false;
      return this.matchInstanceArguments(pattern, template, args);
    }
    return false;
  }

  /** Matches the arguments of an instance of `template` against the ones a pattern writes. */
  private matchInstanceArguments(
    pattern: Extract<Pattern, { kind: 'instance' }>,
    template: object | string | undefined,
    args: readonly Type[]
  ): boolean {
    const packName = this.trailingPack(pattern.args);
    const fixed = packName === undefined ? pattern.args : pattern.args.slice(0, -1);
    // The library's containers keep no defaulted arguments, such as `std::set`'s comparator, to deduce from, which
    // a pack (`C<T...>`) would deduce too.
    if (typeof template === 'string' && (args.length < fixed.length || packName !== undefined))
      return this.compiler.unsupported(pattern.name.row, `std::${template} の既定のテンプレート引数の推論`);
    if (args.length < fixed.length) return false;
    // A pattern may leave out defaulted arguments (`std::unique_ptr<T>` for `unique_ptr<int, default_delete<int>>`),
    // which the instance's parameter types then check in overload resolution.
    const omitsDefaults =
      typeof template === 'string' ||
      (template as ProgramTemplate).parameters
        .slice(fixed.length)
        .every((parameter) => parameter.defaultValue !== undefined || parameter.isPack);
    if (packName === undefined && args.length > fixed.length && !omitsDefaults) return false;
    for (const [index, argPattern] of fixed.entries()) {
      const argument = args[index];
      if (argPattern.kind === 'valueName') {
        const value = templateValue(argument);
        if (value === undefined || !this.bindValue(argPattern.name, value)) return false;
      } else if (!this.match(argPattern, argument)) return false;
    }
    return packName === undefined || this.bindPack(packName, args.slice(fixed.length));
  }

  /**
   * Matches an instance of an alias template (`index_sequence<I...>`) as the type it aliases: the alias's parameters
   * deduced from the type deduce the arguments the pattern writes.
   */
  private matchAlias(pattern: Extract<Pattern, { kind: 'instance' }>, alias: ClassTemplateInfo, type: Type): boolean {
    const node = fieldOf(alias.node as Syntax, 'type') as Syntax;
    const inner = new Deduction(this.compiler, alias.parameters);
    const target = this.compiler.inTemplate(alias, undefined, () => inner.pattern(node, fieldOf(node, 'declarator')));
    if (!this.compiler.inTemplate(alias, undefined, () => inner.match(target, type))) return false;
    for (const [index, parameter] of alias.parameters.entries()) {
      const name = parameter.name ?? '';
      const argPattern = pattern.args[index];
      if (!argPattern) return parameter.isPack === true || parameter.defaultValue !== undefined;
      if (parameter.isPack) {
        const packName = this.trailingPack(pattern.args.slice(index));
        return packName === undefined || this.bindPack(packName, inner.packs.get(name) ?? []);
      }
      if (argPattern.kind === 'valueName') {
        const value = inner.values.get(name);
        if (value === undefined || !this.bindValue(argPattern.name, value)) return false;
      } else if (argPattern.kind !== 'nondeduced' && parameter.kind !== 'value') {
        const argument = inner.types.get(name);
        // A parameter the aliased type uses only in non-deduced contexts (`enable_if_t`'s `T`) deduces nothing.
        if (argument && !this.match(argPattern, argument)) return false;
      }
    }
    return true;
  }

  /** The template a template parameter is bound to, as `Compiler.templateOfName` gives it, if it is bound. */
  private boundTemplate(name: string): object | string | undefined {
    const bound = this.types.get(name);
    return bound && templateIdentity(bound);
  }

  /** Matches patterns against types one by one, where a trailing pack (`Args...`) takes the types left over. */
  private matchList(patterns: readonly Pattern[], types: readonly Type[]): boolean {
    const packName = this.trailingPack(patterns);
    const fixed = packName === undefined ? patterns : patterns.slice(0, -1);
    if (packName === undefined ? types.length !== fixed.length : types.length < fixed.length) return false;
    if (!fixed.every((pattern, index) => this.match(pattern as Pattern, types[index]))) return false;
    return packName === undefined || this.bindPack(packName, types.slice(fixed.length));
  }

  private trailingPack(patterns: readonly (Pattern | { kind: 'valueName'; name: string })[]): string | undefined {
    const last = patterns.at(-1);
    const isNamed = last?.kind === 'parameter' || last?.kind === 'valueName';
    return isNamed && this.parameterNamed(last.name)?.isPack ? last.name : undefined;
  }

  /** Binds a pack to the types a list gives it, or checks them against the ones another list gave it. */
  bindPack(name: string, types: readonly Type[]): boolean {
    if (this.fixed.has(name)) return true;
    const bound = this.listPacks.get(name);
    if (bound)
      return bound.length === types.length && bound.every((type, index) => typeKey(type) === typeKey(types[index]));
    this.listPacks.set(name, [...types]);
    if (!this.packs.has(name)) this.packs.set(name, []);
    for (const type of types) this.bind(name, type);
    return true;
  }

  bind(name: string, type: Type): boolean {
    if (this.fixed.has(name)) return true;
    const parameter = this.parameterNamed(name);
    if (parameter?.isPack) {
      const items = this.packs.get(name) ?? [];
      items.push(type);
      this.packs.set(name, items);
      return true;
    }
    const previous = this.types.get(name);
    if (previous) return typeKey(previous) === typeKey(type);
    this.types.set(name, type);
    return true;
  }

  bindValue(name: string, value: number | bigint): boolean {
    if (this.fixed.has(name)) return true;
    const previous = this.values.get(name);
    if (previous !== undefined) return BigInt(previous) === BigInt(value);
    this.values.set(name, value);
    return true;
  }
}

/** A template argument's template as `Compiler.templateOfName` gives it: the program's template or a library name. */
function templateIdentity(argument: TemplateArgument): object | string | undefined {
  const template = argumentTemplate(argument);
  return template && (template.program ?? template.name);
}

function innerDeclarator(declarator: Syntax): Syntax | undefined {
  return (
    fieldOf(declarator, 'declarator') ??
    declarator.children.find((child) => child.type !== 'type_qualifier' && child.field !== 'size')
  );
}

/** A function template, a class template, or an alias template the program declares. */
export interface ProgramTemplate {
  readonly name: string;
  readonly parameters: TemplateParameter[];
  /** The declaration the template declares: a function, a class, or an alias. */
  node: Syntax | undefined;
  readonly namespace: NamespaceInfo | undefined;
  readonly owner: ClassInfo | undefined;
  /** The bindings of the templates the template is declared in, such as a class template's for a member template. */
  enclosing: Scope[];
  /** The `requires` clauses the declaration's arguments must satisfy. */
  readonly constraints?: readonly Syntax[];
  /** The using-directives for `std` where the template is defined, which its instances see wherever they are made. */
  readonly stdNames?: { usesStd: boolean; usesStdLiterals: boolean };
}

export interface ClassSpecialization {
  parameters: TemplateParameter[];
  node: Syntax;
  enclosing: Scope[];
  namespace: NamespaceInfo | undefined;
  /** The `requires` clause of a partial specialization, which, with its constrained parameters, selects it. */
  constraints: readonly Syntax[];
}

export interface ClassTemplateInfo extends ProgramTemplate {
  readonly kind: 'class' | 'alias' | 'variable';
  readonly instances: Map<string, Type>;
  /** The variables of a variable template's instances, by their arguments' key. */
  readonly variables: Map<string, Entity>;
  readonly guides: DeductionGuide[];
  /**
   * The explicit and partial specializations (`template <class T> class Box<T*>`), with the namespace each is declared
   * in, whose names it sees (`namespace std { template <> struct hash<P> { ... }; }`).
   */
  readonly specializations: ClassSpecialization[];
  /** The members the program defines outside the class (`template <class T> T Box<T>::get() const`). */
  readonly outOfClassMembers: {
    parameters: TemplateParameter[];
    memberParameters: TemplateParameter[];
    node: Syntax;
    qualified: Syntax;
    /** The arguments' key of the one instance whose member an explicit specialization (`template <> void Box<int>::f()`) defines. */
    instanceKey?: string;
  }[];
}

/** Whether an error is one that makes a template's substitution fail rather than the program. */
export function isSubstitutionFailure(error: unknown): boolean {
  return error instanceof CompileError && !(error instanceof UnsupportedFeatureError);
}
