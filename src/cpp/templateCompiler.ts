// code-gauge-allow-file fileNcss -- Declaring, deducing, and instantiating templates share the bindings and the instances kept per template.
import type { Compiler } from './compiler';
import { asTemplate } from './compilerBase';
import { constrainedParameters } from './concepts';
import type { Expr } from './expr';
import {
  argumentKind,
  argumentsKey,
  type ClassTemplateInfo,
  Deduction,
  isSubstitutionFailure,
  positionalText,
  type ProgramTemplate,
  type TemplateArgument,
  TemplateBindings,
  templateHeadText,
  type TemplateParameter,
  templateParameters,
  templateValue,
} from './programTemplates';
import type { NamespaceInfo } from './scopes';
import { fieldOf, fieldsOf, type Syntax } from './syntax';
import {
  type Access,
  type ClassInfo,
  type FunctionInfo,
  type ParamInfo,
  sameType,
  type Type,
  typeName,
  unqualified,
  VOID,
} from './types';

interface FunctionTemplateInfo extends ProgramTemplate {
  readonly instances: Map<string, FunctionInfo | undefined>;
  readonly constraints: Syntax[];
  /**
   * The template head, the return type, the qualifiers of the object, and the constraints as written, which tell
   * overloads apart from redeclarations, as SFINAE on a template parameter or the return type (`std::enable_if_t<...>`)
   * and ref-qualifiers do.
   */
  readonly overloadText: string;
  readonly access: Access;
  /** Whether the first declaration is `static`, which a member's definition outside its class does not repeat. */
  readonly isStatic: boolean;
  readonly specializations: Syntax[];
  /** The default arguments of the declaration that the definition replacing `node` redeclares, by parameter. */
  declaredDefaults?: readonly (Syntax | undefined)[];
}

export function declareTemplate(compiler: Compiler, node: Syntax, owner?: ClassInfo, access: Access = 'public'): void {
  const parameters = constrainedParameters(compiler, templateParameters(fieldOf(node, 'parameters') as Syntax));
  const constraint = node.children.find((child) => child.type === 'requires_clause');
  let inner = node.children.find((child) => child.field !== 'parameters' && child.type !== 'requires_clause');
  if (!inner) return compiler.error(node.row, 'template の後に宣言を書いてください。');
  // `template <class T> template <class U> void Box<T>::put(U)` defines a member template of a class template.
  const outer: TemplateParameter[][] = [];
  while (inner.type === 'template_declaration') {
    outer.push(parameters.splice(0));
    parameters.push(...constrainedParameters(compiler, templateParameters(fieldOf(inner, 'parameters') as Syntax)));
    inner = inner.children.find((child) => child.field !== 'parameters' && child.type !== 'requires_clause') as Syntax;
  }
  switch (inner.type) {
    case 'function_definition':
    case 'declaration':
    case 'field_declaration': {
      if (isFunctionDeclaration(inner)) {
        if (declareDeductionGuide(compiler, inner, parameters, constraint)) return;
        declareFunctionTemplate(compiler, parameters, outer, inner, owner, access, constraint);
        return;
      }
      if (owner || outer.length > 0) return compiler.unsupported(inner.row, 'メンバの変数テンプレート');
      const declarator = fieldsOf(inner, 'declarator')[0];
      const nameNode = declarator && declaratorName(declarator);
      if (nameNode?.type === 'qualified_identifier') {
        if (fieldOf(nameNode, 'scope')?.type !== 'template_type')
          return compiler.unsupported(inner.row, `テンプレートでの ${nameNode.text} の定義`);
        defineTemplateMember(compiler, parameters, [], inner, nameNode);
        return;
      }
      declareVariableTemplate(compiler, parameters, inner, constraint);
      return;
    }
    case 'class_specifier':
    case 'struct_specifier':
    case 'union_specifier': {
      // `template <class T> template <class U> struct Outer<T>::Inner` defines a member class template outside.
      if (outer.length > 0)
        return compiler.unsupported(inner.row, `テンプレートでの ${fieldOf(inner, 'name')?.text ?? ''} の定義`);
      declareClassTemplate(compiler, parameters, inner, owner, constraint);
      return;
    }
    case 'alias_declaration': {
      const name = (fieldOf(inner, 'name') as Syntax).text;
      const info = classTemplate(compiler, name, 'alias', parameters, inner, owner);
      compiler.declareHere(name, compiler.templateEntity(info), inner.row);
      return;
    }
    case 'concept_definition': {
      compiler.declareConcept(parameters, inner);
      return;
    }
    case 'friend_declaration': {
      if (!owner) return compiler.error(inner.row, 'friend はクラスの中に書いてください。');
      const friend = inner.children[0];
      if (friend?.type === 'declaration' || friend?.type === 'function_definition') {
        // `template <class U> friend void show(Box<U>);` befriends every instance of a function template.
        const declarator = functionDeclarator(fieldOf(friend, 'declarator') as Syntax);
        const name = declarator && fieldOf(declarator, 'declarator');
        if (!name) return compiler.error(inner.row, 'friend にはクラスか関数を書いてください。');
        owner.friendTemplateNames.add(compiler.plainName(name));
        declareFunctionTemplate(compiler, parameters, outer, friend, undefined, 'public', constraint);
        return;
      }
      // `template <class U> friend class Box;` befriends every instance of a class template.
      const entity = friend && compiler.findName(friend.text, true);
      const template = entity && asTemplate(entity);
      const info = template?.kind === 'template' ? template.template.program : undefined;
      if (info?.kind !== 'class')
        return compiler.error(inner.row, `${friend?.text ?? ''} はクラステンプレートではありません。`);
      owner.friendClassTemplates.add(info);
      return;
    }
    default: {
      return compiler.error(inner.row, `${inner.text.split('\n')[0]} はテンプレートにできません。`);
    }
  }
}

export function declareAbbreviatedTemplate(
  compiler: Compiler,
  node: Syntax,
  owner?: ClassInfo,
  access: Access = 'public'
): boolean {
  const written = fieldOf(node, 'declarator');
  const declarator = written && functionDeclarator(written);
  const list = declarator && fieldOf(declarator, 'parameters');
  if (!list || !list.children.some(hasPlaceholder)) return false;
  const { node: rewritten, parameters } = inventParameters(node, list);
  declareFunctionTemplate(compiler, parameters, [], rewritten, owner, access, undefined);
  return true;
}

function hasPlaceholder(parameter: Syntax): boolean {
  const type = fieldOf(parameter, 'type');
  return type?.type === 'placeholder_type_specifier' && !type.children.some((child) => child.type === 'decltype');
}

export function inventParameters(
  node: Syntax,
  list: Syntax,
  parameters: TemplateParameter[] = []
): { node: Syntax; parameters: TemplateParameter[] } {
  const invented = [...parameters];
  const replace = (current: Syntax): Syntax => {
    if (current === list) {
      const all = current.all.map((parameter) => {
        if (!parameter.isNamed || !hasPlaceholder(parameter)) return parameter;
        const name = `\0auto${invented.length}`;
        const type = fieldOf(parameter, 'type') as Syntax;
        invented.push({
          name,
          kind: 'type',
          isPack: parameter.type === 'variadic_parameter_declaration',
          constraint: fieldOf(type, 'constraint'),
        });
        const named: Syntax = { ...type, type: 'type_identifier', text: name, all: [], children: [] };
        const parts = parameter.all.map((child) => (child === type ? named : child));
        return { ...parameter, all: parts, children: parts.filter((child) => child.isNamed) };
      });
      return { ...current, all, children: all.filter((child) => child.isNamed) };
    }
    if (!containsNode(current, list)) return current;
    const all = current.all.map(replace);
    return { ...current, all, children: all.filter((child) => child.isNamed) };
  };
  return { node: replace(node), parameters: invented };
}

function containsNode(node: Syntax, target: Syntax): boolean {
  return node === target || node.children.some((child) => containsNode(child, target));
}

function isFunctionDeclaration(node: Syntax): boolean {
  if (node.type === 'function_definition') return true;
  const declarator = fieldOf(node, 'declarator');
  return declarator !== undefined && functionDeclarator(declarator) !== undefined;
}

export function functionDeclarator(declarator: Syntax): Syntax | undefined {
  let current: Syntax | undefined = declarator;
  while (current && current.type !== 'function_declarator' && current.type !== 'operator_cast') {
    if (current.type === 'parenthesized_declarator' || current.type === 'init_declarator') return undefined;
    current = fieldOf(current, 'declarator') ?? current.children.find((child) => child.type.endsWith('declarator'));
  }
  return current;
}

function classTemplate(
  compiler: Compiler,
  name: string,
  kind: ClassTemplateInfo['kind'],
  parameters: TemplateParameter[],
  node: Syntax | undefined,
  owner: ClassInfo | undefined
): ClassTemplateInfo {
  return {
    kind,
    name,
    parameters,
    node,
    namespace: compiler.namespace,
    owner,
    enclosing: [...compiler.templateScopes],
    stdNames: compiler.stdNamesInEffect,
    instances: new Map(),
    failedInstances: new Map(),
    variables: new Map(),
    specializations: [],
    outOfClassMembers: [],
    deductionGuides: [],
  };
}

/** Declares a deduction guide (`template <class T> Box(T) -> Box<T>;`), telling whether the declaration is one. */
export function declareDeductionGuide(
  compiler: Compiler,
  node: Syntax,
  parameters: TemplateParameter[] = [],
  constraint?: Syntax
): boolean {
  if (node.type !== 'declaration' || fieldOf(node, 'type')) return false;
  const declarator = functionDeclarator(fieldOf(node, 'declarator') as Syntax);
  const name = declarator && fieldOf(declarator, 'declarator');
  const hasResult = declarator?.children.some((child) => child.type === 'trailing_return_type');
  if (!name || !hasResult || (name.type !== 'identifier' && name.type !== 'qualified_identifier')) return false;
  const entity =
    name.type === 'qualified_identifier' ? compiler.lookupQualified(name, true) : compiler.findName(name.text);
  const info = entity?.kind === 'template' ? entity.template.program : undefined;
  if (info?.kind !== 'class') return false;
  if (parameters.length === 0 || constraint || info.node === undefined || !inheritsItsParameters(info.node))
    return compiler.unsupported(node.row, 'クラステンプレートの推論ガイド');
  info.deductionGuides.push({
    name: info.name,
    parameters,
    node,
    namespace: compiler.namespace,
    owner: undefined,
    enclosing: [...compiler.templateScopes],
    stdNames: compiler.stdNamesInEffect,
  });
  return true;
}

/** Whether a class template has a pack of bases, as the `overloaded` of `std::visit` does. */
function inheritsItsParameters(node: Syntax): boolean {
  const bases = node.children.find((child) => child.type === 'base_class_clause');
  return bases?.all.some((child) => child.text === '...') === true;
}

/**
 * The class that the template's only deduction guide gives for the arguments, or undefined where the candidates that
 * C++ adds to the guides (those of constructors, of the members of an aggregate, and of a copy) might decide it.
 */
export function deduceClassByGuide(compiler: Compiler, info: ClassTemplateInfo, args: Expr[]): Type | undefined {
  const [guide] = info.deductionGuides;
  if (!guide || info.deductionGuides.length > 1 || info.specializations.length > 0 || args.length === 0)
    return undefined;
  const deduction = new Deduction(compiler, guide.parameters);
  if (!compiler.inTemplate(guide, undefined, () => deduceFromArguments(deduction, guide.node, args, undefined)))
    return undefined;
  const bindings = completeBindings(compiler, guide, deduction);
  if (!bindings) return undefined;
  const declarator = functionDeclarator(fieldOf(guide.node, 'declarator') as Syntax) as Syntax;
  const result = declarator.children.find((child) => child.type === 'trailing_return_type') as Syntax;
  const type = compiler.inTemplate(guide, bindings, () => compiler.typeDescriptor(result.children[0]));
  if (type.kind !== 'class' || !compiler.isAggregate(type.cls) || type.cls.ownFields.some((field) => !field.isBase))
    return undefined;
  const instances = new Set([...info.instances.values()].map(classOf));
  return args.some((arg) => arg.type.kind === 'class' && instances.has(arg.type.cls)) ? undefined : type;
}

function classOf(type: Type): ClassInfo | undefined {
  return type.kind === 'class' ? type.cls : undefined;
}

function declareVariableTemplate(
  compiler: Compiler,
  parameters: TemplateParameter[],
  node: Syntax,
  constraint: Syntax | undefined
): void {
  const declarators = fieldsOf(node, 'declarator');
  const declarator = declarators[0];
  if (declarators.length !== 1 || !declarator)
    return compiler.error(node.row, '変数テンプレートでは、変数を1つだけ宣言してください。');
  const nameNode = declaratorName(declarator);
  if (nameNode?.type === 'template_function') {
    // `template <class T> constexpr bool same<T, T> = true;` specializes a declared variable template.
    const name = fieldOf(nameNode, 'name') as Syntax;
    const entity = compiler.findName(name.text);
    const primary = entity?.kind === 'template' ? entity.template.program : undefined;
    if (primary?.kind !== 'variable')
      return compiler.error(node.row, `${name.text} は変数テンプレートではありません。`);
    const declaration = withPlainName(node, nameNode, name);
    primary.specializations.push({
      parameters,
      node: { ...declaration, all: [{ ...nameNode, field: 'name' }, ...declaration.all] },
      enclosing: [...compiler.templateScopes],
      namespace: compiler.namespace,
      constraints: constraint ? [constraint] : [],
    });
    return;
  }
  if (nameNode?.type !== 'identifier') return compiler.error(node.row, '変数テンプレートの名前を書いてください。');
  // A misspelled class key (`template <class T> clas Box;`) reads as a variable template of an undeclared type.
  const type = fieldOf(node, 'type');
  if (
    type?.type === 'type_identifier' &&
    !parameters.some((parameter) => parameter.name === type.text) &&
    !compiler.findName(type.text, true)
  )
    return compiler.error(type.row, `${type.text} は宣言されていません。`);
  const info = {
    ...classTemplate(compiler, nameNode.text, 'variable', parameters, node, undefined),
    constraints: constraint ? [constraint] : [],
  };
  compiler.declareHere(nameNode.text, compiler.templateEntity(info), node.row);
}

export function withDeclaredName(node: Syntax, name: string): Syntax {
  const written = declaratorName(fieldsOf(node, 'declarator')[0] as Syntax) as Syntax;
  return withPlainName(node, written, { ...written, text: name });
}

function withPlainName(node: Syntax, written: Syntax, plain: Syntax): Syntax {
  if (node === written) return { ...plain, field: written.field };
  const all = node.all.map((child) => withPlainName(child, written, plain));
  return { ...node, all, children: all.filter((child) => child.isNamed) };
}

function declaratorName(declarator: Syntax): Syntax | undefined {
  let current: Syntax | undefined = declarator;
  while (
    current &&
    current.type !== 'identifier' &&
    current.type !== 'template_function' &&
    current.type !== 'qualified_identifier'
  )
    current = fieldOf(current, 'declarator') ?? current.children[0];
  return current;
}

function declareClassTemplate(
  compiler: Compiler,
  parameters: TemplateParameter[],
  node: Syntax,
  owner: ClassInfo | undefined,
  constraint: Syntax | undefined
): void {
  const written = fieldOf(node, 'name');
  const body = fieldOf(node, 'body');
  if (!written) return compiler.error(node.row, 'クラステンプレートには名前を書いてください。');
  const qualifiedName = written.type === 'qualified_identifier' ? fieldOf(written, 'name') : undefined;
  if (qualifiedName?.type === 'template_type') {
    // `template <> struct std::hash<Point>` specializes a template of a namespace by its qualified name.
    const template = withPlainName(written, qualifiedName, fieldOf(qualifiedName, 'name') as Syntax);
    const info = compiler.classTemplateNamed(template);
    rejectUnspecializing(compiler, info, parameters, qualifiedName, constraint);
    if (!body) return;
    info.specializations.push({
      parameters,
      node: withPlainName(node, written, qualifiedName),
      enclosing: [...compiler.templateScopes],
      namespace: compiler.namespace,
      constraints: constraint ? [constraint] : [],
    });
    return;
  }
  if (written.type === 'qualified_identifier') {
    // `template <class T> struct List<T>::Node { ... };` defines a nested class of a class template.
    if (fieldOf(written, 'scope')?.type !== 'template_type')
      return compiler.unsupported(node.row, `テンプレートでの ${written.text} の定義`);
    defineTemplateMember(compiler, parameters, [], node, written);
    return;
  }
  const nameNode = written;
  if (nameNode.type === 'template_type') {
    // `template <class T> class Box<T*>` or `template <> class Box<int>` specializes a declared template.
    const info = compiler.classTemplateNamed(fieldOf(nameNode, 'name') as Syntax);
    rejectUnspecializing(compiler, info, parameters, nameNode, constraint);
    if (!body) return;
    info.specializations.push({
      parameters,
      node,
      enclosing: [...compiler.templateScopes],
      namespace: compiler.namespace,
      constraints: constraint ? [constraint] : [],
    });
    return;
  }
  const name = nameNode.text;
  const existing = compiler.findDeclaredHere(name);
  if (existing?.kind === 'template' && existing.template.program) {
    const info = existing.template.program;
    if (body && info.node && fieldOf(info.node, 'body'))
      return compiler.error(node.row, `クラステンプレート ${name} はすでに定義されています。`);
    if (!sameParameterList(compiler, parameters, info.parameters))
      return compiler.error(node.row, `クラステンプレート ${name} のテンプレート引数が、前の宣言と合いません。`);
    if (!body) return;
    // The definition may name the parameters differently, so the template takes its names, keeping earlier defaults.
    info.parameters.splice(
      0,
      Infinity,
      ...parameters.map((parameter, index) => ({
        ...parameter,
        defaultValue: parameter.defaultValue ?? info.parameters[index]?.defaultValue,
        constraint: parameter.constraint ?? info.parameters[index]?.constraint,
      }))
    );
    info.node = node;
    return;
  }
  const info = {
    ...classTemplate(compiler, name, 'class', parameters, body ? node : undefined, owner),
    constraints: constraint ? [constraint] : [],
  };
  compiler.declareHere(name, compiler.templateEntity(info), node.row);
}

function sameParameterList(compiler: Compiler, a: TemplateParameter[], b: TemplateParameter[]): boolean {
  return (
    a.length === b.length &&
    a.every((parameter, index) => {
      const other = b[index] as TemplateParameter;
      if (parameter.kind !== other.kind || parameter.isPack !== other.isPack) return false;
      if (parameter.kind === 'value') return valueShape(compiler, parameter, a) === valueShape(compiler, other, b);
      if (parameter.kind === 'template')
        return sameParameterList(compiler, innerParameters(parameter), innerParameters(other));
      return true;
    })
  );
}

function innerParameters(parameter: TemplateParameter): TemplateParameter[] {
  return parameter.templateParameters ? templateParameters(parameter.templateParameters) : [];
}

/**
 * A non-type parameter's type: the type itself, or for one naming the list's parameters, its text with each of them
 * replaced by its position.
 */
function valueShape(compiler: Compiler, parameter: TemplateParameter, list: TemplateParameter[]): string {
  const declaration = parameter.valueDeclaration as Syntax;
  const written = fieldOf(declaration, 'declarator');
  // A pack's declarator (`... Ns`) holds the declarator of each element.
  const declarator =
    written?.type === 'variadic_declarator' ? written.children.find((child) => child.isNamed) : written;
  // The declarator without the parameter's own name (`* N` gives `*`).
  let shape = `${parameter.valueType?.text ?? ''} ${declarator?.text.replace(/\w+\s*$/, '') ?? ''}`;
  let isDependent = false;
  for (const [index, other] of list.entries()) {
    if (other.name === undefined || other === parameter) continue;
    const replaced = shape.replaceAll(wordPattern(other.name), `#${index}`);
    isDependent ||= replaced !== shape;
    shape = replaced;
  }
  if (isDependent || parameter.valueType?.type === 'placeholder_type_specifier')
    return shape.replaceAll(/\s+/g, ' ').trim();
  const base = compiler.typeDescriptor({
    ...declaration,
    all: declaration.all.filter((child) => child.field !== 'declarator' && child.field !== 'default_value'),
  });
  // The parameter's top-level cv-qualifiers are not part of its type (C++20 [temp.param]p6).
  return typeName(unqualified(declarator ? compiler.applyDeclarator(base, declarator).type : base));
}

function wordPattern(word: string): RegExp {
  return new RegExp(`\\b${word}\\b`, 'g');
}

/**
 * Rejects a partial specialization whose arguments are its own parameters in order, which specializes nothing
 * (C++20 [temp.spec.partial.general]) unless constraints make it more specialized.
 */
function rejectUnspecializing(
  compiler: Compiler,
  primary: ClassTemplateInfo,
  parameters: readonly TemplateParameter[],
  written: Syntax,
  constraint: Syntax | undefined
): void {
  if (constraint || parameters.length === 0 || parameters.length !== primary.parameters.length) return;
  const args = fieldOf(written, 'arguments')?.children ?? [];
  const asWritten = args.map((arg) => arg.text.replaceAll(/\s+/g, ''));
  const own = parameters.map((parameter) => `${parameter.name}${parameter.isPack ? '...' : ''}`);
  const asPrimary = parameters.every(
    (parameter, index) =>
      !parameter.constraint &&
      parameter.kind === primary.parameters[index].kind &&
      parameter.isPack === primary.parameters[index].isPack
  );
  if (!asPrimary || asWritten.join(',') !== own.join(',')) return;
  compiler.error(written.row, `部分特殊化 ${written.text} は、どのテンプレート引数も特殊化していません。`);
}

export function declareFunctionTemplate(
  compiler: Compiler,
  parameters: TemplateParameter[],
  outer: TemplateParameter[][],
  node: Syntax,
  owner: ClassInfo | undefined,
  access: Access,
  constraint: Syntax | undefined
): void {
  const written = fieldOf(node, 'declarator') as Syntax;
  // `Box<T>::operator bool() const` nests its conversion declarator inside the qualified name.
  const isQualifiedConversion =
    written.type === 'qualified_identifier' && fieldOf(written, 'name')?.type === 'operator_cast';
  const declarator = functionDeclarator(written) ?? (isQualifiedConversion ? written : undefined);
  if (!declarator) return compiler.error(node.row, '関数の定義には (...) で引数を書いてください。');
  const nameNode = fieldOf(declarator, 'declarator') ?? declarator;
  const isConversionTemplate = isQualifiedConversion
    ? fieldOf(written, 'scope')?.type !== 'template_type' || outer.length > 0
    : declarator.type === 'operator_cast';
  if (isConversionTemplate)
    return compiler.unsupported(node.row, '変換関数のテンプレート（template <class U> operator U()）');
  if (nameNode.type === 'qualified_identifier') {
    defineTemplateMember(
      compiler,
      [...outer.flat(), ...parameters],
      outer.length > 0 ? parameters : [],
      node,
      nameNode,
      constraint
    );
    return;
  }
  const name = compiler.plainName(nameNode);
  if (parameters.length === 0 || nameNode.type === 'template_function') {
    const patterns = compiler.functionTemplates(name, owner).map((fn) => fn.templatePattern as FunctionTemplateInfo);
    specializeFunctionTemplate(compiler, patterns, name, name, node, nameNode);
    return;
  }
  const overloadText = positionalText(
    [
      templateHeadText(parameters),
      ...[
        fieldOf(node, 'type'),
        ...declarator.children.filter((child) => child.type === 'type_qualifier' || child.type === 'ref_qualifier'),
        constraint,
        declarator.children.find((child) => child.type === 'requires_clause'),
      ].map((clause) => clause?.text ?? ''),
    ].join('|'),
    parameters
  );
  // A trailing requires clause (`void f(T) requires C<T>`) constrains the template as the leading one does.
  const trailing = declarator.children.find((child) => child.type === 'requires_clause');
  const constraints = [constraint, trailing].filter((clause): clause is Syntax => clause !== undefined);
  const existing = compiler.functionTemplateIfAny(name, owner, parameters, node, overloadText);
  if (existing) {
    if (node.type !== 'function_definition') return;
    // The definition may name the parameters differently, so the template takes its names, keeping earlier defaults.
    existing.parameters.splice(
      0,
      Infinity,
      ...parameters.map((parameter, index) => ({
        ...parameter,
        defaultValue: parameter.defaultValue ?? existing.parameters[index]?.defaultValue,
      }))
    );
    existing.constraints.splice(0, Infinity, ...constraints);
    redefine(compiler, existing, node);
    return;
  }
  const info: FunctionTemplateInfo = {
    name,
    parameters,
    node,
    overloadText,
    namespace: compiler.namespace,
    owner,
    enclosing: [...compiler.templateScopes],
    stdNames: compiler.stdNamesInEffect,
    constraints,
    instances: new Map(),
    access,
    isStatic: compiler.hasSpecifier(node, 'static'),
    specializations: [],
  };
  const pattern: FunctionInfo = {
    name,
    displayName: owner ? `${owner.name}::${name}` : name,
    params: [],
    ret: VOID,
    owner,
    namespace: owner ? undefined : compiler.namespace,
    isStatic: info.isStatic,
    isVirtual: false,
    isConst: false,
    isPure: false,
    isConstructor: owner !== undefined && name === owner.name,
    isDestructor: false,
    isOverride: false,
    isFinal: false,
    access,
    row: node.row,
    isAtomic: false,
    isDefined: false,
    isTemplate: true,
    templatePattern: info,
    instantiate: (args, explicit, isAddress) => instantiateFunction(compiler, info, args, explicit, isAddress),
  };
  compiler.declareFunctionTemplate(pattern);
}

/**
 * The instance of a function template a call's arguments deduce, or undefined when deduction or substitution fails,
 * which leaves the template out of overload resolution (SFINAE).
 */
function instantiateFunction(
  compiler: Compiler,
  info: FunctionTemplateInfo,
  args: Expr[],
  explicit: Type[] | undefined,
  isAddress = false
): FunctionInfo | undefined {
  const node = info.node as Syntax;
  const deduction = new Deduction(compiler, info.parameters);
  if (explicit && !bindExplicit(deduction, info.parameters, explicit)) return undefined;
  deduction.compileBracedArguments(args);
  // The names in the parameters' types are those the template's declaration sees, not the call's.
  const deduced = compiler.inTemplate(info, undefined, () =>
    deduceFromArguments(deduction, node, args, info.declaredDefaults, isAddress)
  );
  if (!deduced) return undefined;
  const bindings = completeBindings(compiler, info, deduction);
  if (!bindings) return undefined;
  const key = argumentsKey(bindings.args);
  if (info.instances.has(key)) return info.instances.get(key);
  const specialization = info.specializations.find((spec) => specializationKey(compiler, info, spec) === key);
  let instance: FunctionInfo | undefined;
  try {
    if (!compiler.satisfies(info, bindings)) return undefined;
    if (!specialization) instance = compiler.declareTemplateFunction(info, bindings, node);
  } catch (error) {
    if (!isSubstitutionFailure(error)) throw error;
    info.instances.set(key, undefined);
    return undefined;
  }
  // The explicit specialization a call chooses is no substitution, so its errors are the program's.
  if (specialization)
    instance = compiler.declareTemplateFunction(info, new TemplateBindings(), withPlainFunctionName(specialization));
  else if (instance && node.type !== 'function_definition') {
    // An unevaluated operand (`decltype(std::declval<T>())`) needs no definition; the instance is not kept, so that a
    // use after the definition makes it with its body.
    if (compiler.isUnevaluated) return instance;
    return compiler.unsupported(args[0]?.row ?? node.row, `定義より前で使う関数テンプレート ${info.name}`);
  }
  info.instances.set(key, instance);
  return instance;
}

const CONSTRAINING_NODES = new Set([
  'pointer_declarator',
  'abstract_pointer_declarator',
  'array_declarator',
  'abstract_array_declarator',
  'template_type',
]);

/**
 * How much a parameter list's types constrain their arguments: pointers, arrays, and instances, and, given the
 * template's parameters, a pointer to const, a type naming none of them, and each repeat of one (`f(T, T)`).
 */
// code-gauge-allow functionCognitiveComplexity -- Each branch adds one of the constraints listed above.
export function parameterListSpecificity(
  parameters: readonly Syntax[],
  templateParameters?: readonly TemplateParameter[]
): number {
  const shapes = parameters.reduce((sum, parameter) => sum + countConstrainingNodes(parameter), 0);
  if (!templateParameters) return shapes;
  const names = new Set(templateParameters.flatMap((parameter) => (parameter.name ? [parameter.name] : [])));
  const seen = new Set<string>();
  let extra = 0;
  for (const parameter of parameters) {
    const named = new Set(identifiersIn(parameter).filter((name) => names.has(name)));
    if (named.size === 0 && parameter.type !== 'variadic_parameter_declaration') extra++;
    for (const name of named) {
      if (seen.has(name)) extra++;
      seen.add(name);
    }
    const declarator = fieldOf(parameter, 'declarator');
    const isConst = parameter.children.some((child) => child.type === 'type_qualifier' && child.text === 'const');
    if (isConst && declarator?.type.endsWith('pointer_declarator')) extra++;
  }
  return shapes + extra;
}

function countConstrainingNodes(syntax: Syntax): number {
  const own = CONSTRAINING_NODES.has(syntax.type) ? 1 : 0;
  return syntax.children.reduce((sum, child) => sum + countConstrainingNodes(child), own);
}

function identifiersIn(node: Syntax): string[] {
  if (node.type === 'type_identifier' || node.type === 'identifier') return [node.text];
  return node.children.flatMap(identifiersIn);
}

function withPlainFunctionName(spec: Syntax): Syntax {
  const nameNode = fieldOf(functionDeclarator(fieldOf(spec, 'declarator') as Syntax) as Syntax, 'declarator');
  let plain = nameNode;
  while (plain?.type === 'qualified_identifier') plain = fieldOf(plain, 'name');
  if (plain?.type === 'template_function') plain = fieldOf(plain, 'name');
  if (!nameNode || !plain || plain === nameNode) return spec;
  return withPlainName(spec, nameNode, plain);
}

function deduceFromArguments(
  deduction: Deduction,
  node: Syntax,
  args: Expr[],
  declaredDefaults: FunctionTemplateInfo['declaredDefaults'],
  isAddress = false
): boolean {
  const declarator = functionDeclarator(fieldOf(node, 'declarator') as Syntax) as Syntax;
  const declarations = fieldOf(declarator, 'parameters')?.children ?? [];
  // Explicit template arguments give a pack's leading elements, which their arguments convert to.
  const explicitLengths = new Map([...deduction.packs].map(([name, items]) => [name, items.length]));
  let index = 0;
  for (const [position, declaration] of declarations.entries()) {
    const pattern = deduction.pattern(declaration, fieldOf(declaration, 'declarator'));
    if (declaration.type === 'variadic_parameter_declaration') {
      const explicit = Math.max(0, ...identifiersIn(declaration).map((name) => explicitLengths.get(name) ?? 0));
      if (args.length - index < explicit) return false;
      if (explicit > 0 && args.length - index > explicit)
        return deduction.compiler.unsupported(
          (args[index + explicit] as Expr).row,
          '明示したテンプレート引数のパックを、関数の引数で延ばすこと'
        );
      if (!deduction.matchPackArguments(pattern, args.slice(index + explicit))) return false;
      index = args.length;
      break;
    }
    const arg = args[index];
    if (!arg) {
      // Taking a specialization's address (`&f<int>`) gives no arguments; its explicit arguments decide it.
      if (isAddress || declaration.type === 'optional_parameter_declaration' || declaredDefaults?.[position]) continue;
      return false;
    }
    index++;
    // A parameter whose type deduces nothing takes any argument that converts to it (C++20 [temp.deduct.call]p4).
    if (deduction.deduces(pattern) && !deduction.matchArgument(pattern, arg)) return false;
  }
  return index >= args.length;
}

/**
 * The key of the template arguments an explicit specialization specializes, deduced from its parameters' types, or
 * undefined when the template's parameter types under those arguments are not the ones the specialization declares.
 */
function specializationKey(compiler: Compiler, info: FunctionTemplateInfo, spec: Syntax): string | undefined {
  const declared = compiler.declaredParameterTypes(spec);
  if (!declared) return undefined;
  const declarator = functionDeclarator(fieldOf(info.node as Syntax, 'declarator') as Syntax) as Syntax;
  const deduction = new Deduction(compiler, info.parameters);
  let nameNode = fieldOf(functionDeclarator(fieldOf(spec, 'declarator') as Syntax) as Syntax, 'declarator');
  // A namespace-qualified specialization (`N::M::f<int>`) names its arguments on the innermost name.
  while (nameNode?.type === 'qualified_identifier') nameNode = fieldOf(nameNode, 'name');
  if (
    nameNode?.type === 'template_function' &&
    !bindExplicit(deduction, info.parameters, compiler.templateArgumentsOf(fieldOf(nameNode, 'arguments') as Syntax))
  )
    return undefined;
  const declarations = fieldOf(declarator, 'parameters')?.children ?? [];
  for (const [index, declaration] of declarations.entries()) {
    const type = declared[index];
    if (!type) break;
    const arg: Expr = {
      type: type.kind === 'reference' ? type.to : type,
      isLvalue: true,
      row: spec.row,
      run: () => {},
    };
    if (!deduction.matchArgument(deduction.pattern(declaration, fieldOf(declaration, 'declarator')), arg))
      return undefined;
  }
  const bindings = completeBindings(compiler, info, deduction);
  if (!bindings || !substitutesTo(compiler, info, bindings, declarations, declared)) return undefined;
  return argumentsKey(bindings.args);
}

function substitutesTo(
  compiler: Compiler,
  info: FunctionTemplateInfo,
  bindings: TemplateBindings,
  declarations: readonly Syntax[],
  types: readonly Type[]
): boolean {
  let substituted: Type[];
  try {
    substituted = compiler.inTemplate(info, bindings, () => compiler.parameterTypesOf(declarations));
  } catch (error) {
    if (!isSubstitutionFailure(error)) throw error;
    return false;
  }
  return (
    substituted.length === types.length &&
    substituted.every((type, index) => sameType(type, types[index] as Type, false))
  );
}

function bindExplicit(deduction: Deduction, parameters: readonly TemplateParameter[], explicit: Type[]): boolean {
  for (const [index, argument] of explicit.entries()) {
    const parameter = parameters[Math.min(index, parameters.length - 1)];
    if (!parameter?.name || argumentKind(argument) !== parameter.kind) return false;
    const value = templateValue(argument);
    if (parameter.kind === 'value' && parameter.isPack) {
      if (value === undefined) return false;
      deduction.packs.set(parameter.name, [...(deduction.packs.get(parameter.name) ?? []), argument]);
    } else if (parameter.kind === 'value') {
      if (value === undefined || !deduction.bindValue(parameter.name, value)) return false;
      deduction.valueTypes.set(parameter.name, argument);
    } else if (!deduction.bind(parameter.name, argument)) return false;
    // An explicit argument is no deduced one: the call's arguments convert to it.
    if (!parameter.isPack) deduction.fixed.add(parameter.name);
    if (!parameter.isPack && index >= parameters.length) return false;
  }
  return true;
}

/** Binds every parameter to its deduced argument or its default, or undefined when one has neither. */
export function completeBindings(
  compiler: Compiler,
  info: ProgramTemplate,
  deduction: Deduction
): TemplateBindings | undefined {
  const bindings = new TemplateBindings();
  for (const parameter of info.parameters) {
    const name = parameter.name ?? '';
    if (parameter.isPack) {
      const items = deduction.packs.get(name) ?? [];
      bindings.bind(
        parameter,
        parameter.kind === 'value'
          ? items.map((item) =>
              compiler.valueTemplateArgument(info, bindings, parameter, templateValue(item) ?? 0, item)
            )
          : items
      );
      continue;
    }
    let argument: TemplateArgument | undefined;
    if (parameter.kind === 'value') {
      const value = deduction.values.get(name);
      argument =
        value === undefined
          ? undefined
          : compiler.valueTemplateArgument(info, bindings, parameter, value, deduction.valueTypes.get(name));
    } else argument = deduction.types.get(name);
    if (!argument && parameter.defaultValue) {
      try {
        argument = compiler.defaultTemplateArgument(info, bindings, parameter);
      } catch (error) {
        if (!isSubstitutionFailure(error)) throw error;
        return undefined;
      }
    }
    if (!argument) return undefined;
    bindings.bind(parameter, argument);
  }
  return bindings;
}

function specializeNamespaceTemplate(
  compiler: Compiler,
  ns: NamespaceInfo,
  name: string,
  node: Syntax,
  nameNode: Syntax
): void {
  const entity = ns.member(name);
  const patterns =
    entity?.kind === 'functions'
      ? entity.functions.flatMap((fn) => (fn.templatePattern ? [fn.templatePattern as FunctionTemplateInfo] : []))
      : [];
  specializeFunctionTemplate(compiler, patterns, `${ns.qualifiedName}::${name}`, name, node, nameNode);
}

function specializeFunctionTemplate(
  compiler: Compiler,
  patterns: readonly FunctionTemplateInfo[],
  qualifiedName: string,
  name: string,
  node: Syntax,
  nameNode: Syntax
): void {
  if (patterns.length === 0) return compiler.error(node.row, `${qualifiedName} は関数テンプレートではありません。`);
  // Choosing which of several templates a specialization specializes (C++20 [temp.expl.spec]) is left out.
  if (patterns.length > 1)
    return compiler.unsupported(node.row, `複数ある関数テンプレート ${qualifiedName} の明示的特殊化`);
  // A specialization's arguments are matched against an instance's without binding a type pack's elements; an
  // empty argument list (`va<>`) and value packs bind.
  const explicit = nameNode.type === 'template_function' ? fieldOf(nameNode, 'arguments') : undefined;
  const isEmptyList = explicit !== undefined && !explicit.children.some((child) => child.isNamed);
  if (!isEmptyList && patterns.every(takesTypePack))
    return compiler.unsupported(node.row, `可変長の関数テンプレート ${name} の明示的特殊化`);
  const pattern = patterns.find((candidate) => specializationKey(compiler, candidate, node) !== undefined);
  if (!pattern) return compiler.error(node.row, `明示的特殊化に合う関数テンプレート ${qualifiedName} がありません。`);
  const key = specializationKey(compiler, pattern, node);
  const declared = pattern.specializations.findIndex((spec) => specializationKey(compiler, pattern, spec) === key);
  if (declared === -1) return void pattern.specializations.push(node);
  // Like a function, a specialization may be declared again, and defined once (C++20 [temp.expl.spec]).
  if (node.type !== 'function_definition') return;
  if (pattern.specializations[declared].type === 'function_definition')
    return compiler.error(node.row, `関数 ${qualifiedName} の明示的特殊化はすでに定義されています。`);
  pattern.specializations[declared] = node;
  const instance = pattern.instances.get(key as string);
  if (instance) compiler.defineTemplateSpecialization(pattern, instance, withPlainFunctionName(node));
}

function defineTemplateMember(
  compiler: Compiler,
  parameters: TemplateParameter[],
  memberParameters: TemplateParameter[],
  node: Syntax,
  qualified: Syntax,
  constraint?: Syntax
): void {
  const scope = fieldOf(qualified, 'scope') ?? compiler.qualifiedDeclaratorScope(qualified).innermost;
  if (scope.type !== 'template_type') {
    // A member template of an ordinary class, defined outside it.
    const { scope: cls, innermost } = compiler.qualifiedDeclaratorScope(qualified);
    // `template <> int N::f<int>(int)` specializes a namespace's function template as the unqualified form does, in
    // the innermost namespace of `N::M::f`.
    if (cls.kind === 'namespace' && cls.ns) {
      const ns = cls.ns;
      const rest = fieldOf(innermost, 'name') as Syntax;
      // `N::Box<T>::f` defines a member of a class template N declares, as `Box<T>::f` does inside N.
      if (rest.type === 'qualified_identifier' && fieldOf(rest, 'scope')?.type === 'template_type') {
        const saved = compiler.namespace;
        compiler.namespace = ns;
        try {
          defineTemplateMember(compiler, parameters, memberParameters, node, rest, constraint);
        } finally {
          compiler.namespace = saved;
        }
        return;
      }
      if (parameters.length === 0)
        return specializeNamespaceTemplate(compiler, ns, compiler.plainName(rest), node, rest);
      // `template <class T> void N::show(T)` defines a function template its namespace declares.
      const declared = ns.member(compiler.plainName(rest));
      if (declared?.kind !== 'functions' || !declared.functions.some((fn) => fn.templatePattern))
        return compiler.error(node.row, `${qualified.text} は名前空間 ${ns.qualifiedName} で宣言されていません。`);
      const saved = compiler.namespace;
      compiler.namespace = ns;
      try {
        declareFunctionTemplate(
          compiler,
          parameters,
          [],
          withPlainName(node, qualified, rest),
          undefined,
          'public',
          constraint
        );
      } finally {
        compiler.namespace = saved;
      }
      return;
    }
    const rest = fieldOf(innermost, 'name') as Syntax;
    // `Outer::Inner<U>::f` names a member of a member class template.
    if (rest.type === 'qualified_identifier')
      return compiler.unsupported(node.row, `テンプレートでの ${qualified.text} の定義`);
    const name = compiler.plainName(rest);
    if (cls.kind !== 'class') return compiler.error(node.row, `${scope.text} はクラスではありません。`);
    if (parameters.length === 0)
      return compiler.unsupported(node.row, `メンバ関数テンプレート ${cls.cls.name}::${name} の明示的特殊化`);
    const pattern = compiler.functionTemplateIfAny(name, cls.cls, parameters, node);
    if (!pattern)
      return compiler.error(node.row, `${cls.cls.name} にメンバ関数テンプレート ${name} は宣言されていません。`);
    for (const [index, parameter] of pattern.parameters.entries())
      parameter.name = parameters[index]?.name ?? parameter.name;
    redefine(compiler, pattern, node);
    return;
  }
  // `Outer<T>::Inner<U>::f` names a member of a member class template.
  const rest = fieldOf(qualified, 'name') as Syntax;
  if (rest.type === 'qualified_identifier' && fieldOf(rest, 'scope')?.type === 'template_type')
    return compiler.unsupported(node.row, `テンプレートでの ${qualified.text} の定義`);
  const info = compiler.classTemplateNamed(fieldOf(scope, 'name') as Syntax);
  let instanceKey: string | undefined;
  if (parameters.length === 0) {
    if (node.type !== 'function_definition')
      return compiler.unsupported(node.row, `クラステンプレートのメンバ ${qualified.text} の明示的特殊化`);
    instanceKey = argumentsKey(compiler.templateArguments(fieldOf(scope, 'arguments') as Syntax));
  }
  const member = { parameters, node, qualified, memberParameters, instanceKey };
  info.outOfClassMembers.push(member);
  for (const instance of info.instances.values()) {
    if (instance.kind === 'class' && instance.cls.isComplete) compiler.defineTemplateMember(instance.cls, member);
  }
}

/** Makes a definition the node of the function template it defines, keeping its declaration's default arguments. */
function redefine(compiler: Compiler, info: FunctionTemplateInfo, definition: Syntax): void {
  if (info.node?.type === 'function_definition') {
    const name = info.owner ? `${info.owner.name}::${info.name}` : info.name;
    compiler.error(definition.row, `関数テンプレート ${name} はすでに定義されています。`);
  }
  if (info.node) {
    const declarator = functionDeclarator(fieldOf(info.node, 'declarator') as Syntax);
    const parameters = (declarator && fieldOf(declarator, 'parameters')?.children) ?? [];
    info.declaredDefaults = parameters.map((parameter) =>
      parameter.type === 'optional_parameter_declaration' ? fieldOf(parameter, 'default_value') : undefined
    );
  }
  info.node = definition;
}

export function withDeclaredDefaults(info: FunctionTemplateInfo, params: ParamInfo[]): ParamInfo[] {
  const defaults = info.declaredDefaults;
  if (defaults?.length !== params.length) return params;
  return params.map((param, index) => {
    const node = defaults[index];
    return node && !param.defaultValue ? { ...param, defaultValue: { node } } : param;
  });
}

export type { FunctionTemplateInfo };

function takesTypePack(info: FunctionTemplateInfo): boolean {
  return info.parameters.some((parameter) => parameter.isPack && parameter.kind === 'type');
}
