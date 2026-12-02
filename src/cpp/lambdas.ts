import type { Compiler } from './compiler';
import { AUTO } from './compilerBase';
import { constrainedParameters } from './concepts';
import { CppRuntimeError } from './errors';
import type { Expr, Initializer } from './expr';
import { initializeAt, newObject } from './objectCompiler';
import { packElements, withPackElement } from './packs';
import { templateParameters } from './programTemplates';
import type { Eval, Frame } from './runtime';
import type { CaptureLookup, Entity, FunctionContext } from './scopes';
import { fieldOf, type Syntax } from './syntax';
import {
  ClassInfo,
  classType,
  type FieldInfo,
  type FunctionInfo,
  isConstType,
  nonReference,
  pointerTo,
  referenceTo,
  type Type,
  unqualified,
  withConst,
} from './types';
import type { Value } from './values';

/** How a lambda captures a variable: a copy, or a reference to it. */
interface Capture {
  name: string;
  field: FieldInfo;
  byReference: boolean;
  /** The initializer of an init-capture (`[x = 1]`), else the variable's name. */
  source: Syntax;
  /** The element of a pack the capture holds, which compiles in place of `source`. */
  element?: () => Expr;
}

/**
 * The captures of a lambda's body, which name lookup in the body consults before the enclosing scopes: the variables
 * it captures become members of its closure type (C++20 [expr.prim.lambda.capture]).
 */
class LambdaCaptures implements CaptureLookup {
  readonly captures: Capture[] = [];
  /** The member holding the enclosing object's `this` (`[this]`), or its copy (`[*this]`). */
  thisCapture: { field: FieldInfo; byCopy: boolean } | undefined;
  private readonly explicit = new Map<string, Capture>();

  constructor(
    private readonly compiler: Compiler,
    readonly closure: ClassInfo,
    private readonly enclosing: FunctionContext,
    readonly enclosingClass: ClassInfo | undefined,
    private readonly defaultCapture: '=' | '&' | undefined,
    private readonly thisAllowed: boolean,
    readonly callOperatorIsConst: boolean
  ) {}

  get enclosingFunction(): FunctionInfo | undefined {
    return this.enclosing.captures ? this.enclosing.captures.enclosingFunction : this.enclosing.fn;
  }

  /** Adds a capture the lambda names: `x`, `&x`, `x = e`, or `&x = e`. */
  addExplicit(name: string, type: Type, byReference: boolean, source: Syntax, row: number): void {
    if (this.explicit.has(name) || this.packs.has(name)) this.compiler.error(row, `${name} はすでに取り込んでいます。`);
    const capture = this.addField(name, type, byReference, source, row);
    this.explicit.set(name, capture);
  }

  /**
   * Adds the captures of a pack's elements (`[args...]`, `[...xs = f(args)]`), which the body names as a pack, each
   * initialized from its element expression in the enclosing scope.
   */
  addPack(name: string, elements: readonly (() => Expr)[], byReference: boolean, source: Syntax): void {
    if (this.explicit.has(name) || this.packs.has(name))
      this.compiler.error(source.row, `${name} はすでに取り込んでいます。`);
    this.packs.set(
      name,
      elements.map((element, index) => {
        const value = element();
        const type = byReference ? value.type : unqualified(this.compiler.deduceAuto(AUTO, value, source.row));
        return this.addPackElement(`${name}#${index}`, type, byReference, source, element);
      })
    );
  }

  private addPackElement(name: string, type: Type, byReference: boolean, source: Syntax, element: () => Expr): Capture {
    const capture = this.addField(name, type, byReference, source, source.row);
    capture.element = element;
    return capture;
  }

  private readonly packs = new Map<string, Capture[]>();

  captureThis(byCopy: boolean, row: number): void {
    const owner = this.enclosingClass;
    if (!owner || this.enclosing.isStaticContext)
      this.compiler.error(row, 'this は、static でないメンバ関数の中のラムダ式でしか取り込めません。');
    if (this.thisCapture) this.compiler.error(row, 'this はすでに取り込んでいます。');
    // In an enclosing lambda, the object is what that lambda captured, not its closure object.
    const isConst = this.enclosing.captures
      ? this.enclosing.captures.isThisConst(row) === true
      : this.enclosing.isConstMember;
    const type: Type = byCopy ? classType(owner, isConst) : pointerTo(classType(owner, isConst));
    const field = this.newField('\0this', type, row);
    this.thisCapture = { field, byCopy };
  }

  lookup(name: string): Entity | undefined {
    const capture = this.explicit.get(name);
    if (capture) return { kind: 'field', field: capture.field };
    const pack = this.packs.get(name);
    if (pack) return capturedPack(pack);
    const outer = this.enclosing.lookupLocal(name) ?? this.enclosing.captures?.lookup(name);
    if (outer?.kind === 'pack') return this.lookupPack(name, outer);
    const variableType = outer && capturableType(outer, this.enclosing.captures);
    if (!outer || !variableType) return outer;
    if (outer.kind === 'local' && outer.staticStorage) return outer;
    // Reading a constant variable of literal type uses no object, so it needs no capture, but binding a reference to
    // it or taking its address does (C++20 [basic.def.odr]).
    const folded = this.constantValue(outer, name);
    const implicit = this.implicitCaptures.get(name);
    if (implicit) return { kind: 'field', field: implicit.field, folded };
    if (!this.defaultCapture)
      return folded ? uncapturedConstant(variableType, folded, name) : uncaptured(this.compiler, name);
    const added = this.addField(
      name,
      variableType,
      this.defaultCapture === '&',
      this.implicitSource(name),
      this.closure.row
    );
    this.implicitCaptures.set(name, added);
    return { kind: 'field', field: added.field, folded };
  }

  private constantValue(outer: Entity, name: string): Pick<Expr, 'constant' | 'foldedValue'> | undefined {
    if (outer.kind === 'field') return outer.folded;
    if (outer.kind !== 'local' || outer.isReference || outer.constant === undefined || !isConstType(outer.local.type))
      return undefined;
    const { constant, foldedValue } = this.compiler.entityExpr(outer, this.implicitSource(name), false);
    return { constant, foldedValue };
  }

  private readonly implicitCaptures = new Map<string, Capture>();

  /** A pack of the enclosing function, whose elements a default capture captures as `[xs...]` or `[&xs...]` does. */
  private lookupPack(name: string, outer: Extract<Entity, { kind: 'pack' }>): Entity {
    const types = outer.items.map((item) =>
      item.kind === 'local' && item.staticStorage ? undefined : capturableType(item, this.enclosing.captures)
    );
    if (!types.every((type) => type !== undefined)) return outer;
    // `sizeof...(xs)` names the pack without using its elements, so it needs no capture.
    if (!this.defaultCapture) return { kind: 'pack', items: outer.items.map(() => uncaptured(this.compiler, name)) };
    const source = this.implicitSource(name);
    const byReference = this.defaultCapture === '&';
    const captures = outer.items.map((item, index) =>
      this.addPackElement(`${name}#${index}`, types[index] as Type, byReference, source, () =>
        this.compiler.entityExpr(item, source, false)
      )
    );
    this.packs.set(name, captures);
    return capturedPack(captures);
  }

  /** The name an implicit capture's initializer reads in the enclosing scope. */
  private implicitSource(name: string): Syntax {
    return {
      type: 'identifier',
      text: name,
      row: this.closure.row,
      endRow: this.closure.row,
      start: 0,
      end: 0,
      isNamed: true,
      field: undefined,
      all: [],
      children: [],
    };
  }

  /**
   * Captures every variable of the enclosing scopes that a lambda's parameters and body name, except where its own
   * declarations hide them, and the enclosing object if there is one.
   */
  captureNamed(lambda: Syntax): void {
    const scopes: Set<string>[] = [];
    const visit = (node: Syntax, parent: Syntax | undefined): void => {
      if (node.type === 'identifier') {
        // `S::x` names a member of S or of a namespace, never a variable of the enclosing scopes.
        if (parent?.type !== 'qualified_identifier' && !scopes.some((scope) => scope.has(node.text)))
          this.lookup(node.text);
        return;
      }
      if (node.type === 'lambda_capture_initializer') {
        visit(fieldOf(node, 'right') as Syntax, node);
        scopes.at(-1)?.add((fieldOf(node, 'left') as Syntax).text);
        return;
      }
      // A lambda's or a catch clause's parameters belong to the scope of its body.
      const opensScope =
        SCOPE_NODES.has(node.type) ||
        (node.type === 'parameter_list' && parent?.type !== 'lambda_declarator' && parent?.type !== 'catch_clause');
      if (opensScope) scopes.push(new Set());
      // The range of `for (x : range)` is evaluated before `x` is declared (C++20 [stmt.ranged]).
      const children =
        node.type === 'for_range_loop'
          ? node.children.toSorted((a, b) => rangeOrder(a) - rangeOrder(b))
          : node.children;
      for (const written of children) {
        if (node === lambda && written.field === 'captures') continue;
        // `T x(n);` declares a variable initialized with n, as the compiler reads it, not a function.
        const child =
          written.type === 'function_declarator' && node.type === 'declaration'
            ? (this.compiler.asDirectInitialization(written, written) ?? written)
            : written;
        if (child.field === 'declarator' && DECLARING_NODES.has(node.type)) {
          for (const name of declaredNames(child)) scopes.at(-1)?.add(name);
        }
        visit(child, node);
      }
      if (opensScope) scopes.pop();
    };
    visit(lambda, undefined);
    if (this.enclosingClass && !this.enclosing.isStaticContext && !this.thisCapture) this.thisObject(lambda.row);
  }

  /** The enclosing object, which the body's implicit member accesses and `this` use. */
  thisObject(row: number): Expr | undefined {
    const capture = this.capturedThis(row);
    return capture && this.compiler.capturedThisObject(capture, row);
  }

  isThisConst(row: number): boolean | undefined {
    const capture = this.capturedThis(row);
    if (!capture) return undefined;
    // A copy (`[*this]`) is a member of the closure, const unless the lambda is mutable.
    if (capture.byCopy) return this.callOperatorIsConst;
    return capture.field.type.kind === 'pointer' && isConstType(capture.field.type.to);
  }

  private capturedThis(row: number): { field: FieldInfo; byCopy: boolean } | undefined {
    if (!this.thisCapture) {
      if (!this.thisAllowed || !this.defaultCapture || !this.enclosingClass || this.enclosing.isStaticContext)
        return undefined;
      this.captureThis(false, row);
    }
    return this.thisCapture;
  }

  private addField(name: string, type: Type, byReference: boolean, source: Syntax, row: number): Capture {
    if (type.kind === 'void') this.compiler.error(row, `void の値は取り込めません（${name}）。`);
    const fieldType = byReference ? referenceTo(type) : type;
    const capture: Capture = { name, field: this.newField(name, fieldType, row), byReference, source };
    this.captures.push(capture);
    return capture;
  }

  private newField(name: string, type: Type, row: number): FieldInfo {
    const field: FieldInfo = {
      name: `\0capture ${name}`,
      type,
      index: this.closure.fields.length,
      access: 'private',
      owner: this.closure,
      row,
    };
    this.closure.fields.push(field);
    return field;
  }
}

function capturedPack(captures: readonly Capture[]): Entity {
  return { kind: 'pack', items: captures.map((element) => ({ kind: 'field', field: element.field })) };
}

/** A variable of the enclosing scopes that a lambda without a default capture names but did not capture. */
function uncaptured(compiler: Compiler, name: string): Entity {
  return {
    kind: 'value',
    make: (row) => compiler.error(row, uncapturedMessage(name)),
  };
}

/** A constant that a lambda without a default capture reads without capturing it, which only its value may use. */
function uncapturedConstant(type: Type, folded: Pick<Expr, 'constant' | 'foldedValue'>, name: string): Entity {
  return {
    kind: 'value',
    make: (row) => ({
      type,
      isLvalue: true,
      row,
      ...folded,
      run: () => {
        throw new CppRuntimeError('custom', uncapturedMessage(name));
      },
    }),
  };
}

function uncapturedMessage(name: string): string {
  return `ラムダ式の中では、取り込んでいない変数 ${name} は使えません（[${name}] や [&] で取り込んでください）。`;
}

/** The syntax that opens a block scope, whose declarations hide outer names until it ends. */
const SCOPE_NODES = new Set([
  'lambda_expression',
  'compound_statement',
  'for_statement',
  'for_range_loop',
  'if_statement',
  'while_statement',
  'switch_statement',
  'catch_clause',
]);

/** The syntax whose `declarator` children declare names. */
const DECLARING_NODES = new Set([
  'declaration',
  'parameter_declaration',
  'optional_parameter_declaration',
  'variadic_parameter_declaration',
  'for_range_loop',
]);

function rangeOrder(child: Syntax): number {
  return child.field === 'initializer' || child.field === 'right' ? 0 : 1;
}

function declaredNames(declarator: Syntax): string[] {
  if (declarator.type === 'identifier') return [declarator.text];
  if (declarator.type === 'structured_binding_declarator')
    return declarator.children.filter((child) => child.type === 'identifier').map((child) => child.text);
  // A reference or pack declarator (`T& t`, `auto&... t`) holds the name it declares without a `declarator` field.
  const inner =
    fieldOf(declarator, 'declarator') ??
    declarator.children.find((child) => child.type === 'identifier' || child.type.endsWith('declarator'));
  return inner ? declaredNames(inner) : [];
}

/**
 * The type of the variable a name denotes when a lambda can capture it: a local variable, or what an enclosing
 * lambda captured, whose copy is const in that lambda's const call operator.
 */
function capturableType(entity: Entity, enclosing: CaptureLookup | undefined): Type | undefined {
  if (entity.kind === 'local') return nonReference(entity.local.type);
  if (entity.kind !== 'field' || !entity.field.owner.isLambda || !entity.field.name.startsWith('\0capture '))
    return undefined;
  const { type, owner } = entity.field;
  const isConstCopy = type.kind !== 'reference' && owner === enclosing?.closure && enclosing.callOperatorIsConst;
  return isConstCopy ? withConst(type) : nonReference(type);
}

/**
 * Compiles a lambda expression: its closure type, a class whose function call operator runs the body, and the
 * closure object the expression creates (C++20 [expr.prim.lambda]).
 */
export function compileLambda(compiler: Compiler, node: Syntax): Expr {
  const { row } = node;
  const fn = compiler.context.fn;
  const shared = compiler.sharedClosures?.get(node);
  const { closure, captures } = shared?.fn === fn && shared ? shared : defineClosure(compiler, node);
  compiler.sharedClosures?.set(node, { fn, closure, captures });
  const initializers = captures.captures.map((capture) => ({
    field: capture.field,
    initialize: captureInitializer(compiler, capture),
  }));
  const thisInitializer = captures.thisCapture && thisValue(compiler, captures.thisCapture.byCopy, row);
  const thisField = captures.thisCapture?.field;
  return {
    type: classType(closure),
    isLvalue: false,
    row,
    isTemporaryObject: true,
    run: (frame, _zeroInitialize, destination) => {
      const object = newObject(frame, closure, false, destination);
      for (const { field, initialize } of initializers) {
        initializeAt(frame, field.type, object.location(field.index), object.values[field.index], (target) =>
          initialize(frame, target)
        );
      }
      if (thisField && thisInitializer) object.values[thisField.index] = thisInitializer(frame) as Value;
      object.needsConstruction = false;
      return object;
    },
  };
}

/** A closure type that every compilation of its lambda expression in one function denotes. */
export interface SharedClosure {
  fn: FunctionInfo | undefined;
  closure: ClassInfo;
  captures: LambdaCaptures;
}

function defineClosure(compiler: Compiler, node: Syntax): { closure: ClassInfo; captures: LambdaCaptures } {
  const { row } = node;
  const closure = new ClassInfo('(lambda)', 'class');
  closure.row = row;
  closure.isLambda = true;
  const enclosing = compiler.context;
  // In an enclosing lambda's body, `this` is the object that lambda captured, not its closure object.
  const enclosingClass = enclosing.captures ? enclosing.captures.enclosingClass : enclosing.cls;
  closure.outer = enclosingClass;
  const captureList = fieldOf(node, 'captures') as Syntax;
  closure.hasLambdaCapture = captureList.children.some((child) => child.isNamed);
  const defaultNode = captureList.children.find((child) => child.type === 'lambda_default_capture');
  const defaultCapture = defaultNode ? (defaultNode.text as '=' | '&') : undefined;
  const declarator = fieldOf(node, 'declarator');
  const isMutable = declarator?.children.some((child) => child.type === 'lambda_specifier' && child.text === 'mutable');
  const captures = new LambdaCaptures(
    compiler,
    closure,
    enclosing,
    enclosingClass,
    defaultCapture,
    true,
    isMutable !== true
  );
  readCaptureList(compiler, captures, captureList);
  const trailing = declarator?.children.find((child) => child.type === 'trailing_return_type');
  const parameters = declarator ? fieldOf(declarator, 'parameters') : undefined;
  const templateList = fieldOf(node, 'template_parameters');
  const isGeneric =
    templateList !== undefined ||
    (parameters?.children.some((parameter) => fieldOf(parameter, 'type')?.type === 'placeholder_type_specifier') ??
      false);
  if (isGeneric) {
    // A generic lambda's call operator is a template, whose instances compile after the closure object's captures
    // are known: a default capture captures every variable of the enclosing scopes the body names.
    if (defaultCapture) captures.captureNamed(node);
    const parameterList = templateList ? constrainedParameters(compiler, templateParameters(templateList)) : [];
    compiler.declareGenericLambda(
      closure,
      genericCallOperator(node, isMutable === true, trailing),
      parameterList,
      captures,
      fieldOf(node, 'constraint')
    );
  } else {
    const ret = trailing ? compiler.typeDescriptor(trailing.children[0], true) : AUTO;
    const call: FunctionInfo = {
      name: 'operator()',
      displayName: '(lambda)::operator()',
      params: parameters ? compiler.parameters(parameters) : [],
      ret,
      owner: closure,
      isStatic: false,
      isVirtual: false,
      isInline: false,
      isConst: !isMutable,
      isNoexcept: declarator !== undefined && compiler.exceptionSpecification(declarator),
      isPure: false,
      isConstructor: false,
      isDestructor: false,
      isOverride: false,
      isFinal: false,
      access: 'public',
      row,
      isAtomic: false,
      isDefined: true,
      templateScopes: [...compiler.templateScopes],
    };
    closure.methods.set('operator()', [call]);
    compiler.compileLambdaBody(call, node, captures);
  }
  // A closure type is no final class, so a class may derive from it (the `overloaded` idiom of `std::visit`).
  compiler.completeClass(closure, false);
  return { closure, captures };
}

/**
 * A function definition for a generic lambda's call operator: `auto operator()(params) const noexcept -> ret
 * requires C { body }`, as a member function template's pattern.
 */
function genericCallOperator(node: Syntax, isMutable: boolean, trailing: Syntax | undefined): Syntax {
  const token = (type: string, field?: string, isNamed = false): Syntax => ({
    ...node,
    type,
    text: type,
    field,
    isNamed,
    all: [],
    children: [],
  });
  const declarator = fieldOf(node, 'declarator');
  const parameters = (declarator && fieldOf(declarator, 'parameters')) ?? token('parameter_list', 'parameters', true);
  const name: Syntax = { ...token('field_identifier', 'declarator', true), text: 'operator()' };
  const qualifiers = isMutable ? [] : [{ ...token('type_qualifier', undefined, true), text: 'const' }];
  const specification = declarator?.children.find((child) => child.type === 'noexcept');
  const constraint = declarator?.children.find((child) => child.type === 'requires_clause');
  const parts = [
    name,
    { ...parameters, field: 'parameters' },
    ...qualifiers,
    ...[specification, trailing, constraint].filter((part): part is Syntax => part !== undefined),
  ];
  const functionDeclarator: Syntax = {
    ...token('function_declarator', 'declarator', true),
    all: parts,
    children: parts.filter((part) => part.isNamed),
  };
  const autoType: Syntax = { ...token('placeholder_type_specifier', 'type', true), text: 'auto' };
  const body = node.children.find((child) => child.field === 'body') as Syntax;
  const all = [autoType, functionDeclarator, body];
  return { ...node, type: 'function_definition', all, children: all };
}

function readCaptureList(compiler: Compiler, captures: LambdaCaptures, list: Syntax): void {
  let pending: string | undefined;
  for (const child of list.all) {
    if (!child.isNamed) {
      if (child.type === '&' || child.type === '*') pending = child.type;
      continue;
    }
    const byReference = pending === '&';
    const isDeref = pending === '*';
    pending = undefined;
    switch (child.type) {
      case 'lambda_default_capture': {
        break;
      }
      case 'this': {
        captures.captureThis(isDeref, child.row);
        break;
      }
      case 'identifier': {
        const entity = compiler.findName(child.text);
        const type = entity && capturableType(entity, compiler.context.captures);
        if (!type || (entity.kind === 'local' && entity.staticStorage))
          return compiler.error(child.row, `${child.text} は、取り込める変数（関数の中の変数）ではありません。`);
        captures.addExplicit(child.text, type, byReference, child, child.row);
        break;
      }
      case 'parameter_pack_expansion': {
        const pattern = fieldOf(child, 'pattern') as Syntax;
        const entity = compiler.findName(pattern.text);
        if (pattern.type !== 'identifier' || entity?.kind !== 'pack')
          return compiler.error(child.row, `${child.text} には、取り込む関数の引数のパックを書いてください。`);
        captures.addPack(
          pattern.text,
          entity.items.map((item) => () => compiler.entityExpr(item, pattern, false)),
          byReference,
          pattern
        );
        break;
      }
      case 'lambda_capture_initializer': {
        const left = fieldOf(child, 'left') as Syntax;
        const right = fieldOf(child, 'right') as Syntax;
        const isReference = child.all.some((token) => token.type === '&');
        // `[...xs = std::forward<Ts>(args)]` captures one element per element of the packs the initializer names.
        if (child.all.some((token) => token.type === '...')) {
          const elements = packElements(compiler, right, child.row).map(
            (element) => () => withPackElement(compiler, element, (pattern) => compiler.compileExpression(pattern))
          );
          if (isReference && elements.some((element) => !element().isLvalue))
            compiler.error(child.row, `参照で取り込む ${left.text} には、変数などの場所を持つ値を書いてください。`);
          captures.addPack(left.text, elements, isReference, right);
          break;
        }
        const expr = compiler.compileExpression(right);
        const type = isReference ? expr.type : compiler.deduceAuto(AUTO, expr, child.row);
        if (isReference && !expr.isLvalue)
          compiler.error(child.row, `参照で取り込む ${left.text} には、変数などの場所を持つ値を書いてください。`);
        captures.addExplicit(left.text, isReference ? type : unqualified(type), isReference, right, child.row);
        break;
      }
      default: {
        compiler.unsupported(child.row, `ラムダ式の取り込み ${child.text}`);
      }
    }
  }
}

/** Initializes a capture's member from the variable or the init-capture's expression, in the enclosing scope. */
function captureInitializer(compiler: Compiler, capture: Capture): Initializer {
  const expr = capture.element ? capture.element() : compiler.compileExpression(capture.source);
  const { type } = capture.field;
  if (type.kind === 'reference') return compiler.referenceInitializer(type, expr, capture.source.row);
  if (type.kind === 'array') return compiler.arrayCopy(type, expr, capture.source.row);
  return compiler.copyInitializer(type, expr, capture.source.row, false);
}

function thisValue(compiler: Compiler, byCopy: boolean, row: number): Eval<Value> {
  const pointer = compiler.compileThis(row);
  if (!byCopy) return pointer.run as Eval<Value>;
  const object = compiler.dereference(pointer, row);
  const copy = compiler.copyInitializer(unqualified(object.type), object, row, false);
  return (frame: Frame) => copy(frame) as Value;
}
