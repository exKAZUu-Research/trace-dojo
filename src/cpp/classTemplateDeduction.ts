import type { Compiler } from './compiler';
import { bestOf, compareSequences, implicitConversion } from './conversions';
import type { Expr } from './expr';
import {
  type ClassTemplateInfo,
  Deduction,
  isSubstitutionFailure,
  type ProgramTemplate,
  type TemplateArgument,
  type TemplateParameter,
  templateParameters,
} from './programTemplates';
import type { Scope } from './scopes';
import { fieldOf, type Syntax } from './syntax';
import { functionDeclarator, parameterListSpecificity } from './templateCompiler';
import { classType, nonReference, type Type, typeName, unqualified, VOID } from './types';

export interface DeductionGuide {
  readonly parameters: TemplateParameter[];
  readonly node: Syntax;
  readonly enclosing: Scope[];
}

interface Candidate {
  readonly parameters: TemplateParameter[];
  readonly declarations: readonly Syntax[];
  /** The template whose instance the candidate's parameter types are written in, with the candidate's parameters. */
  readonly template?: ProgramTemplate;
  readonly isGuide?: boolean;
  /**
   * The deduced class, given as a function that instantiates it: only the chosen candidate's class is instantiated,
   * since overload resolution forms a losing candidate's class without instantiating it (C++20 [over.match.class.deduct]).
   */
  readonly result: (bindings: Deduction) => (() => Type) | undefined;
}

/**
 * The instance of a program's class template that an initializer's arguments deduce, as the implicit guides of its
 * constructors, the guides the program declares, the copy deduction candidate, and an aggregate's members do (C++20
 * [over.match.class.deduct]). Overload resolution chooses among the guides and the constructors that deduce, and the
 * aggregate candidate is tried when none does. A braced list's elements try the initializer-list constructors and guides
 * first.
 */
export function deduceProgramClass(
  compiler: Compiler,
  info: ClassTemplateInfo,
  args: readonly Expr[],
  row: number,
  isList: boolean
): Type {
  const [only] = args;
  // The copy deduction candidate: a single argument of an instance of the template deduces that instance.
  if (args.length === 1 && only.type.kind === 'class' && only.type.cls.templateOrigin === info)
    return classType(only.type.cls);
  const constructors = constructorCandidates(compiler, info);
  const guides = guideCandidates(compiler, info);
  if (isList && args.length > 0) {
    const listViable = [...guides, ...constructors].flatMap((candidate) => {
      const resolve = tryListCandidate(compiler, candidate, args);
      return resolve ? [{ resolve, candidate, params: undefined }] : [];
    });
    const bestList = bestOf(listViable, (a, b) => compareViable(compiler, args, a, b));
    if (bestList) return bestList.resolve();
    if (listViable.length > 1) return ambiguous(compiler, info, row);
  }
  const viable = [...guides, ...constructors].flatMap((candidate) => {
    const deduced = tryCandidate(compiler, candidate, args);
    if (!deduced) return [];
    const params = parameterTypes(compiler, candidate, deduced.deduction);
    // As in overload resolution, a candidate is viable only when every argument converts to its parameter.
    const converts = args.every((arg, index) => {
      const param = params?.[index];
      return arg.braced !== undefined || !param || implicitConversion(compiler, arg, param) !== undefined;
    });
    return converts ? [{ ...deduced, candidate, params }] : [];
  });
  const best = bestOf(viable, (a, b) => compareViable(compiler, args, a, b));
  if (best) return best.resolve();
  if (viable.length > 1) return ambiguous(compiler, info, row);
  const aggregate = constructors.length === 0 ? aggregateCandidate(compiler, info) : undefined;
  const deduced = aggregate && tryCandidate(compiler, aggregate, args);
  if (deduced) return deduced.resolve();
  return compiler.error(
    row,
    `クラステンプレート ${info.name} のテンプレート引数を、初期値（${args.map((arg) => (arg.braced ? '{...}' : typeName(arg.type))).join(', ')}）から推論できません。`
  );
}

function ambiguous(compiler: Compiler, info: ClassTemplateInfo, row: number): never {
  return compiler.error(
    row,
    `クラステンプレート ${info.name} のテンプレート引数を推論できる候補が複数あり、どれを使うのか決まりません。`
  );
}

interface Viable {
  readonly resolve: () => Type;
  readonly candidate: Candidate;
  readonly params: readonly Type[] | undefined;
}

/**
 * Compares two viable candidates as overload resolution does (C++20 [over.match.best]): by the conversions of the
 * arguments, then the more specialized parameter types, then the parameter list without a trailing pack, then a guide
 * the program declares over a constructor.
 */
function compareViable(compiler: Compiler, args: readonly Expr[], a: Viable, b: Viable): number {
  let aBetter = false;
  let bBetter = false;
  for (const [index, arg] of args.entries()) {
    const left = a.params?.[index];
    const right = b.params?.[index];
    if (arg.braced || !left || !right) continue;
    const leftSequence = implicitConversion(compiler, arg, left);
    const rightSequence = implicitConversion(compiler, arg, right);
    if (!leftSequence || !rightSequence) continue;
    const order = compareSequences(leftSequence, rightSequence);
    if (order > 0) aBetter = true;
    if (order < 0) bBetter = true;
  }
  if (aBetter !== bBetter) return aBetter ? 1 : -1;
  if (aBetter) return 0;
  const specificity =
    parameterListSpecificity(a.candidate.declarations) - parameterListSpecificity(b.candidate.declarations);
  if (specificity !== 0) return Math.sign(specificity);
  const aPack = a.candidate.declarations.at(-1)?.type === 'variadic_parameter_declaration';
  const bPack = b.candidate.declarations.at(-1)?.type === 'variadic_parameter_declaration';
  if (aPack !== bPack) return aPack ? -1 : 1;
  if (a.candidate.isGuide !== b.candidate.isGuide) return a.candidate.isGuide ? 1 : -1;
  return 0;
}

function parameterTypes(compiler: Compiler, candidate: Candidate, deduction: Deduction): Type[] | undefined {
  const { template } = candidate;
  if (!template) return undefined;
  try {
    const bindings = compiler.completeTemplateBindings(template, deduction);
    return bindings && compiler.inTemplate(template, bindings, () => compiler.parameterTypesOf(candidate.declarations));
  } catch (error) {
    if (isSubstitutionFailure(error)) return undefined;
    throw error;
  }
}

function tryCandidate(
  compiler: Compiler,
  candidate: Candidate,
  args: readonly Expr[]
): { resolve: () => Type; deduction: Deduction } | undefined {
  const deduction = new Deduction(compiler, candidate.parameters);
  try {
    let index = 0;
    for (const declaration of candidate.declarations) {
      const pattern = deduction.pattern(declaration, fieldOf(declaration, 'declarator'));
      if (declaration.type === 'variadic_parameter_declaration') {
        for (; index < args.length; index++) if (!deduction.matchArgument(pattern, args[index])) return undefined;
        break;
      }
      const arg = args[index];
      if (!arg) {
        if (declaration.type === 'optional_parameter_declaration') continue;
        return undefined;
      }
      index++;
      if (!deduction.matchArgument(pattern, arg)) return undefined;
    }
    if (index < args.length) return undefined;
    const resolve = candidate.result(deduction);
    return resolve && { resolve, deduction };
  } catch (error) {
    if (isSubstitutionFailure(error)) return undefined;
    throw error;
  }
}

/**
 * The class an initializer-list constructor (`V(std::initializer_list<T>)`, its other parameters defaulted) deduces
 * from all of a braced list's elements, or undefined when the candidate is no such constructor or deduces none.
 */
function tryListCandidate(compiler: Compiler, candidate: Candidate, args: readonly Expr[]): (() => Type) | undefined {
  const [first, ...rest] = candidate.declarations;
  if (!first || rest.some((declaration) => declaration.type !== 'optional_parameter_declaration')) return undefined;
  const deduction = new Deduction(compiler, candidate.parameters);
  try {
    const pattern = deduction.pattern(first, fieldOf(first, 'declarator'));
    if (args.some((arg) => arg.braced)) return undefined;
    const matched = deduction.matchInitializerList(pattern, () => args.map((arg) => arg.type));
    if (matched === undefined && pattern.kind !== 'instance') {
      // A guide's std::initializer_list of a written type deduces nothing and takes elements that convert to it.
      const list = nonReference(parameterTypes(compiler, candidate, deduction)?.[0] ?? VOID);
      if (list.kind !== 'class' || !compiler.isInitializerList(list.cls)) return undefined;
      const element = unqualified(list.cls.templateArgs?.[0] as Type);
      if (!args.every((arg) => implicitConversion(compiler, arg, element))) return undefined;
    } else if (!matched) return undefined;
    return candidate.result(deduction);
  } catch (error) {
    if (isSubstitutionFailure(error)) return undefined;
    throw error;
  }
}

function guideCandidates(compiler: Compiler, info: ClassTemplateInfo): Candidate[] {
  return info.guides.map((guide) => {
    const declarator = functionDeclarator(fieldOf(guide.node, 'declarator') as Syntax) as Syntax;
    const resultNode = declarator.children.find((child) => child.type === 'trailing_return_type')?.children[0];
    return {
      parameters: guide.parameters,
      declarations: fieldOf(declarator, 'parameters')?.children ?? [],
      template: { ...info, parameters: guide.parameters, enclosing: guide.enclosing },
      isGuide: true,
      result: (deduction) => {
        const bindings = compiler.completeTemplateBindings({ ...info, parameters: guide.parameters }, deduction);
        if (!bindings || !resultNode) return;
        const type = compiler.typeInTemplate({ ...info, enclosing: guide.enclosing }, bindings, resultNode);
        return () => type;
      },
    };
  });
}

function constructorCandidates(compiler: Compiler, info: ClassTemplateInfo): Candidate[] {
  const body = info.node && fieldOf(info.node, 'body');
  const candidates: Candidate[] = [];
  for (const member of body?.children ?? []) {
    const isTemplate = member.type === 'template_declaration';
    const declaration = isTemplate
      ? member.children.find((child) => child.field !== 'parameters' && child.type !== 'requires_clause')
      : member;
    const written = declaration && fieldOf(declaration, 'declarator');
    const declarator = written && functionDeclarator(written);
    const name = declarator && fieldOf(declarator, 'declarator');
    if (!declarator || name?.text !== info.name || fieldOf(declaration, 'type')) continue;
    const own = isTemplate ? templateParameters(fieldOf(member, 'parameters') as Syntax) : [];
    candidates.push({
      parameters: [...info.parameters, ...own],
      declarations: fieldOf(declarator, 'parameters')?.children ?? [],
      template: { ...info, parameters: [...info.parameters, ...own] },
      result: (deduction) => instanceOf(compiler, info, deduction),
    });
  }
  return candidates;
}

/**
 * The aggregate deduction candidate, whose parameters are an aggregate's elements: its direct bases, a base pack
 * (`struct overloaded : Ts...`) taking the arguments left over, then its members (C++20 [over.match.class.deduct]).
 * Only the elements the initializer gives are parameters, so the trailing ones are optional.
 */
function aggregateCandidate(compiler: Compiler, info: ClassTemplateInfo): Candidate | undefined {
  const body = info.node && fieldOf(info.node, 'body');
  if (!body) return undefined;
  const declarations: Syntax[] = [];
  const bases = info.node?.children.find((child) => child.type === 'base_class_clause')?.all ?? [];
  for (const [index, base] of bases.entries()) {
    if (!base.isNamed || base.type === 'access_specifier' || base.type === 'virtual') continue;
    const type = { ...base, field: 'type' };
    const isPack = bases[index + 1]?.type === '...';
    declarations.push({
      ...base,
      type: isPack ? 'variadic_parameter_declaration' : 'optional_parameter_declaration',
      field: undefined,
      all: [type],
      children: [type],
    });
  }
  for (const member of body.children) {
    // A static data member is no element of the aggregate.
    if (member.type !== 'field_declaration' || compiler.hasSpecifier(member, 'static')) continue;
    for (const declarator of member.children.filter((child) => child.field === 'declarator')) {
      if (functionDeclarator(declarator)) continue;
      declarations.push({
        ...member,
        type: 'optional_parameter_declaration',
        all: [fieldOf(member, 'type') as Syntax, declarator],
        children: [],
      });
    }
  }
  return {
    parameters: info.parameters,
    declarations,
    result: (deduction) => instanceOf(compiler, info, deduction),
  };
}

function instanceOf(compiler: Compiler, info: ClassTemplateInfo, deduction: Deduction): (() => Type) | undefined {
  const bindings = compiler.completeTemplateBindings(info, deduction);
  // The implicit guide carries the class's constraints, so a class that violates them makes no candidate.
  if (!bindings || !compiler.satisfies(info, bindings)) return undefined;
  return () => compiler.instantiateClassTemplate(info, bindings.args as TemplateArgument[], info.node?.row ?? 0);
}
