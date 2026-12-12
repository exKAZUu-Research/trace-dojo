import type {
  Block,
  ClassMember,
  ClassNode,
  DeclarationKind,
  Expression,
  FunctionKind,
  FunctionNode,
  IterationSource,
  Pattern,
  Program,
  PropertyName,
  Statement,
  VariableDeclaration,
} from './ast';
import { initializerContext, newContext } from './converterBase';
import {
  accessorOf,
  calleeText,
  fail,
  field,
  firstUndecoratedChild,
  hasChild,
  hasUseStrictDirective,
  isOptionalChain,
  iterationSource,
  keyName,
  namedChildren,
  namedField,
  nameOf,
  type Node,
  optionalNameOf,
  rowOf,
  unsupported,
  unsupportedFeatures,
  unwrapParentheses,
} from './convertNodes';
import { ExpressionConverter, nameDestructuring, patternSuspends } from './expressionConverter';
import { decodeStringLiteral } from './literals';
import { chain } from './operatorPrinter';
import { isConstantExpression } from './stepRules';

export type StatementConverter = (node: Node) => Statement;

const loopTypes = new Set(['for_statement', 'for_in_statement', 'while_statement', 'do_statement']);
const declarationTypes = new Set([
  'lexical_declaration',
  'using_declaration',
  'class_declaration',
  'function_declaration',
  'generator_function_declaration',
]);

/** Converts a tree-sitter tree to the AST, settling scopes, steps, and early errors. */
export class ProgramConverter extends ExpressionConverter {
  /** Whether the class being converted extends another, which lets its constructor call `super()`. */
  private derivedConstructor = false;
  /** Whether a program without a `"use strict"` directive is strict mode code, as a module or a JavaScript file is. */
  protected readonly isStrictByDefault: boolean = true;

  protected readonly statementConverters: Record<string, StatementConverter> = {
    expression_statement: (node) =>
      this.steppable(node, {
        kind: 'expression',
        expression: this.expression(namedChildren(node)[0]),
        row: rowOf(node),
      }),
    lexical_declaration: (node) => this.declaration(node, true),
    using_declaration: (node) => this.declaration(node, true),
    variable_declaration: (node) => this.declaration(node, true),
    function_declaration: (node) => this.functionDeclaration(node),
    generator_function_declaration: (node) => this.functionDeclaration(node),
    class_declaration: (node) => {
      const name = nameOf(field(node, 'name'));
      this.declareLexical(node, name);
      const suspensionsBefore = this.context.suspensionCount;
      const cls = this.classNode(node, name);
      // A class evaluates its heritage and keys in one go, as a class expression does.
      if (this.context.suspensionCount !== suspensionsBefore) unsupported(node, 'この位置の yield や await ');
      return { kind: 'class', cls, row: rowOf(node) };
    },
    return_statement: (node) => this.returnStatement(node),
    if_statement: (node) => {
      const alternative = node.childForFieldName('alternative');
      return {
        kind: 'if',
        test: this.parenthesized(field(node, 'condition')),
        consequent: this.substatement(field(node, 'consequence')),
        alternate: alternative ? this.substatement(namedChildren(alternative)[0]) : undefined,
        row: rowOf(node),
      };
    },
    statement_block: (node) => this.block(node),
    for_statement: (node) => this.forStatement(node),
    for_in_statement: (node) => this.forInStatement(node),
    while_statement: (node) =>
      this.inBreakable(true, () => ({
        kind: 'while',
        test: this.parenthesized(field(node, 'condition')),
        body: this.substatement(field(node, 'body')),
        row: rowOf(node),
      })),
    do_statement: (node) =>
      this.inBreakable(true, () => ({
        kind: 'doWhile',
        body: this.substatement(field(node, 'body')),
        test: this.parenthesized(field(node, 'condition')),
        row: rowOf(node),
      })),
    break_statement: (node) => this.jump(node, 'break'),
    continue_statement: (node) => this.jump(node, 'continue'),
    labeled_statement: (node) => this.labeled(node),
    switch_statement: (node) => this.switchStatement(node),
    throw_statement: (node) => ({
      kind: 'throw',
      argument: this.expression(namedChildren(node)[0]),
      row: rowOf(node),
    }),
    try_statement: (node) => this.tryStatement(node),
    empty_statement: (node) => ({ kind: 'empty', row: rowOf(node) }),
    debugger_statement: (node) => ({ kind: 'empty', row: rowOf(node) }),
  };

  convert(root: Node): Program {
    const scope = this.pushScope(true);
    const statements = namedChildren(root).filter((child) => child.type !== 'hash_bang_line');
    this.isStrict = this.isStrictByDefault || hasUseStrictDirective(statements);
    rejectUsingIn(statements, 'using 宣言はプログラムの一番外側には書けません。');
    const body = this.statementList(statements);
    this.popScope();
    this.assignAtomicAnnotations();
    const program = { body, scope, isStrict: this.isStrict };
    return program;
  }

  // Statements ------------------------------------------------------------------------------------------------------

  private statementList(nodes: Node[]): Statement[] {
    return nodes.map((node) => this.statement(node));
  }

  private statement(node: Node): Statement {
    const convert = this.statementConverters[node.type] as StatementConverter | undefined;
    if (!convert) return unsupported(node, unsupportedFeatures[node.type] ?? `構文「${node.type}」`);
    return convert(node);
  }

  /** Lets a statement record the step of its row. */
  private steppable<T extends Statement | ClassMember>(node: Node, statement: T): T {
    (statement as { stepRow?: number }).stepRow = this.stepRowOf(node);
    return statement;
  }

  /** A statement in a position that only allows a single statement, where a declaration needs braces. */
  private substatement(node: Node): Statement {
    if (declarationTypes.has(node.type)) fail(node, '宣言を書くには { } で囲んでください。');
    return this.statement(node);
  }

  private block(node: Node): Block {
    return this.withScope((scope) => ({
      kind: 'block',
      body: this.statementList(namedChildren(node)),
      scope,
      row: rowOf(node),
    }));
  }

  private functionDeclaration(node: Node): Statement {
    this.declareFunction(node, this.functionNode(node, 'normal'));
    return { kind: 'function', row: rowOf(node) };
  }

  private returnStatement(node: Node): Statement {
    if (!this.context.canReturn) fail(node, 'return 文は関数の中にしか書けません。');
    const valueNode = namedChildren(node).at(0);
    return {
      kind: 'return',
      value: valueNode ? this.expression(valueNode) : undefined,
      awaitsValue: this.context.isAsyncGenerator,
      row: rowOf(node),
    };
  }

  private declaration(node: Node, recordsStep: boolean): VariableDeclaration {
    const declarationKind = declarationKindOf(node);
    const declarators = namedChildren(node).map((declarator) => {
      const valueNode = declarator.childForFieldName('value');
      const target = this.bindingPattern(field(declarator, 'name'), (identifier, name) =>
        this.declareVariable(identifier, name, declarationKind)
      );
      if (!valueNode && declarationKind === 'const') fail(declarator, 'const で宣言する変数には初期値が必要です。');
      if (!valueNode && target.kind !== 'identifier') fail(declarator, '分割代入には初期値が必要です。');
      if (valueNode) {
        const source =
          target.kind === 'arrayPattern' ? this.arrayDestructuringSource(valueNode) : iterationSource(valueNode);
        nameDestructuring(target, { source });
      }
      return { target, init: valueNode ? this.namedValue(valueNode, target) : undefined };
    });
    const declaration: VariableDeclaration = {
      kind: 'declaration',
      declarationKind,
      declarators,
      row: rowOf(node),
    };
    // A declaration without an initializer assigns nothing that learners could answer, so it records no step.
    if (recordsStep && declarators.some((declarator) => declarator.init)) this.steppable(node, declaration);
    return declaration;
  }

  protected arrayDestructuringSource(node: Node): IterationSource | undefined {
    if (isOptionalChain(node)) return undefined;
    if (node.type === 'call_expression' && field(node, 'function').type !== 'identifier') return undefined;
    return [
      'identifier',
      'call_expression',
      'new_expression',
      'number',
      'null',
      'undefined',
      'true',
      'false',
      'object',
    ].includes(node.type)
      ? iterationSource(node)
      : undefined;
  }

  private forStatement(node: Node): Statement {
    const header = node.childForFieldName('header') ?? node;
    return this.withScope((scope) => {
      const initNode = header.childForFieldName('initializer');
      const incrementNode = namedField(header, 'increment');
      const init = this.forInit(initNode);
      const conditionNode = namedField(header, 'condition');
      const isLexical = init?.kind === 'declaration' && init.declarationKind !== 'var';
      const test = conditionNode ? this.expression(conditionNode) : undefined;
      const update = incrementNode ? this.expression(incrementNode) : undefined;
      const perIterationNames = isLexical ? scope.lexical.map(({ name }) => name) : [];
      return {
        kind: 'for',
        init,
        test,
        update,
        body: this.inBreakable(true, () => this.substatement(field(node, 'body'))),
        perIterationNames,
        scope,
        stepRow: recordsHeaderStep(init, update) ? this.stepRowOf(node) : undefined,
        row: rowOf(node),
      };
    });
  }

  private forInit(initNode: Node | null): VariableDeclaration | Expression | undefined {
    if (!initNode?.isNamed || initNode.type === 'empty_statement') return undefined;
    if (['lexical_declaration', 'variable_declaration', 'using_declaration'].includes(initNode.type)) {
      return this.declaration(initNode, false);
    }
    return this.expression(initNode.type === 'expression_statement' ? namedChildren(initNode)[0] : initNode);
  }

  private forInStatement(node: Node): Statement {
    const header = node.childForFieldName('header') ?? node;
    const isAwait = hasChild(node, 'await');
    const isOf = field(header, 'operator').text === 'of';
    if (isAwait && !isOf) fail(field(header, 'operator'), 'for await には in ではなく of を書きます。');
    if (header.childForFieldName('value')) fail(node, 'for-in 文の変数には初期値を書けません。');
    const declarationKind = header.childForFieldName('kind') ? declarationKindOf(header) : undefined;
    return this.withScope((scope) => {
      const leftNode = field(header, 'left');
      const target = declarationKind
        ? this.bindingPattern(leftNode, (identifier, name) => this.declareVariable(identifier, name, declarationKind))
        : this.assignmentTarget(leftNode);
      // A loop binds its target in one go, as a destructuring assignment does.
      if (patternSuspends(target)) unsupported(leftNode, 'この位置の yield や await ');
      // V8 takes apart a declared target from its hidden variable `.for`, but reads an assigned object pattern's
      // properties directly from the value.
      if (isOf)
        nameDestructuring(
          target,
          declarationKind ? { source: { text: '.for' } } : { isNested: target.kind === 'objectPattern' }
        );
      return {
        kind: isOf ? 'forOf' : 'forIn',
        isAwait,
        declarationKind,
        target,
        iterable: this.expression(field(header, 'right')),
        iterableSource: forOfIterationSource(field(header, 'right')),
        body: this.inBreakable(true, () => this.substatement(field(node, 'body'))),
        scope,
        stepRow: this.stepRowOf(node),
        row: rowOf(node),
      };
    });
  }

  /** Converts a statement that `break` can leave, and `continue` too when it is a loop. */
  private inBreakable<T>(isLoop: boolean, convert: () => T): T {
    const { context } = this;
    context.breakableDepth++;
    if (isLoop) context.loopDepth++;
    try {
      return convert();
    } finally {
      context.breakableDepth--;
      if (isLoop) context.loopDepth--;
    }
  }

  private jump(node: Node, kind: 'break' | 'continue'): Statement {
    const labelNode = node.childForFieldName('label');
    const label = labelNode ? nameOf(labelNode) : undefined;
    const { context } = this;
    if (label !== undefined) {
      const isLoop = context.labels.get(label);
      if (isLoop === undefined) fail(node, `ラベル ${label} が見つかりません。`);
      if (kind === 'continue' && !isLoop) fail(node, `ラベル ${label} はループに付いていません。`);
    } else if (kind === 'break' && context.breakableDepth === 0) {
      fail(node, 'break 文はループや switch 文の中にしか書けません。');
    } else if (kind === 'continue' && context.loopDepth === 0) {
      fail(node, 'continue 文はループの中にしか書けません。');
    }
    return { kind, label, row: rowOf(node) };
  }

  private labeled(node: Node): Statement {
    const labels: string[] = [];
    let current = node;
    while (current.type === 'labeled_statement') {
      const label = nameOf(field(current, 'label'));
      if (this.context.labels.has(label) || labels.includes(label))
        fail(current, `ラベル ${label} はすでに使われています。`);
      labels.push(label);
      current = field(current, 'body');
    }
    const isLoop = loopTypes.has(current.type);
    for (const label of labels) this.context.labels.set(label, isLoop);
    try {
      // `break label` leaves any labeled statement, which context.labels validates; a plain `break` needs a loop or switch.
      let body = this.substatement(current);
      for (const label of labels.toReversed()) body = { kind: 'labeled', label, body, row: rowOf(node) };
      return body;
    } finally {
      for (const label of labels) this.context.labels.delete(label);
    }
  }

  private switchStatement(node: Node): Statement {
    const discriminant = this.parenthesized(field(node, 'value'));
    return this.withScope((scope) =>
      this.inBreakable(false, () => {
        const caseNodes = namedChildren(field(node, 'body'));
        const defaults = caseNodes.filter((caseNode) => caseNode.type === 'switch_default');
        if (defaults.length > 1) fail(defaults[1], 'default は1つしか書けません。');
        const cases = caseNodes.map((caseNode) => {
          const valueNode = caseNode.childForFieldName('value');
          return {
            test: valueNode ? this.expression(valueNode) : undefined,
            body: this.caseBody(caseNode.childrenForFieldName('body').filter((child) => child.type !== 'comment')),
          };
        });
        return { kind: 'switch', discriminant, cases, scope, row: rowOf(node) };
      })
    );
  }

  private caseBody(statements: Node[]): Statement[] {
    rejectUsingIn(statements, 'using 宣言は case の中に直接は書けません。{ } で囲んでください。');
    return this.statementList(statements);
  }

  private tryStatement(node: Node): Statement {
    const handlerNode = node.childForFieldName('handler');
    const finalizerNode = node.childForFieldName('finalizer');
    const block = this.block(field(node, 'body'));
    const handler = handlerNode
      ? this.withScope((scope) => {
          const parameterNode = handlerNode.childForFieldName('parameter');
          const param = parameterNode
            ? this.bindingPattern(parameterNode, (identifier, name) => this.declareLexical(identifier, name))
            : undefined;
          // V8 takes apart an object from its hidden variable `.catch`, and an iterable by its value.
          if (param?.kind === 'objectPattern') nameDestructuring(param, { source: { text: '.catch' } });
          return { param, body: this.block(field(handlerNode, 'body')), scope };
        })
      : undefined;
    const finalizer = finalizerNode ? this.block(field(finalizerNode, 'body')) : undefined;
    return { kind: 'try', block, handler, finalizer, row: rowOf(node) };
  }

  // Functions and classes -------------------------------------------------------------------------------------------

  functionNode(node: Node, kind: FunctionKind, name = optionalNameOf(node.childForFieldName('name'))): FunctionNode {
    const isGenerator = hasChild(node, '*');
    const isAsync = hasChild(node, 'async');
    if (isAsync || isGenerator) checkCanSuspend(node, kind);
    const bodyNode = field(node, 'body');
    const outer = this.context;
    const isArrow = kind === 'arrow';
    const context = newContext(
      true,
      isArrow ? outer.canCallSuper : kind === 'classConstructor' && this.derivedConstructor,
      isArrow ? outer.canReferenceSuper : kind !== 'normal'
    );
    if (isArrow) {
      context.argumentsUse = outer.argumentsUse;
      context.canUseNewTarget = outer.canUseNewTarget;
    }
    context.isAsync = isAsync;
    context.isAsyncGenerator = isAsync && isGenerator;
    context.isGenerator = isGenerator;
    const outerStrict = this.isStrict;
    this.isStrict ||= bodyNode.type === 'statement_block' && hasUseStrictDirective(namedChildren(bodyNode));
    return this.withContext(context, () => {
      const scope = this.pushScope(true);
      try {
        const { params, rest } = this.parameters(node, kind);
        const body =
          bodyNode.type === 'statement_block' ? this.statementList(namedChildren(bodyNode)) : this.expression(bodyNode);
        const bindsOwnName =
          (node.type === 'function_expression' || node.type === 'generator_function') &&
          node.childForFieldName('name') !== null;
        // Only an arrow function's own uses are its enclosing function's; a function's own uses get its arguments.
        const usesArguments = !isArrow && context.argumentsUse.isUsed;
        const fn: FunctionNode = {
          name,
          kind,
          params,
          rest,
          bindsOwnName,
          isGenerator,
          isAsync,
          usesArguments,
          body,
          scope,
          isAtomic: false,
          source: this.sourceOf(node),
          isStrict: this.isStrict,
          row: rowOf(node),
        };
        this.addFunction(node, bodyNode, fn);
        return fn;
      } finally {
        this.popScope();
        this.isStrict = outerStrict;
      }
    });
  }

  private parameters(node: Node, kind: FunctionKind): { params: Pattern[]; rest?: Pattern } {
    const parameterNode = node.childForFieldName('parameters');
    const parameterNodes = parameterNode ? namedChildren(parameterNode) : [field(node, 'parameter')];
    const declare = (identifier: Node, name: string): void => this.declareParameter(identifier, name);
    const params: Pattern[] = [];
    let rest: Pattern | undefined;
    for (const parameter of parameterNodes) {
      if (rest) fail(parameter, '残余引数は最後の引数にしか書けません。');
      if (parameter.type === 'rest_pattern') rest = this.bindingPattern(namedChildren(parameter)[0], declare);
      else params.push(namedParameter(this.bindingPattern(parameter, declare)));
    }
    if (kind === 'getter' && (params.length > 0 || rest)) fail(node, 'getter には引数を書けません。');
    if (kind === 'setter' && (params.length !== 1 || rest)) fail(node, 'setter には引数を1つだけ書いてください。');
    return { params, rest };
  }

  /** Converts a class, all of whose code is strict mode code. */
  classNode(node: Node, name: string): ClassNode {
    const outerStrict = this.isStrict;
    this.isStrict = true;
    try {
      return this.strictClassNode(node, name);
    } finally {
      this.isStrict = outerStrict;
    }
  }

  /** The decorators of a class or a class member, which JavaScript as Node.js runs it does not have. */
  protected decoratorsOf(node: Node): Expression[] | undefined {
    return namedChildren(node).some((child) => child.type === 'decorator')
      ? unsupported(node, 'デコレータ')
      : undefined;
  }

  /** Whether `accessor x` declares an auto-accessor, which TypeScript has and JavaScript as Node.js runs it does not. */
  protected readonly hasAutoAccessors: boolean = false;

  private strictClassNode(node: Node, name: string): ClassNode {
    const decorators = this.decoratorsOf(node);
    const heritage = namedChildren(node).find((child) => child.type === 'class_heritage');
    const superClass = heritage ? this.expression(namedChildren(heritage)[0]) : undefined;
    const members: ClassMember[] = [];
    let ctor: FunctionNode | undefined;
    const outerDerived = this.derivedConstructor;
    this.derivedConstructor = superClass !== undefined;
    const body = namedChildren(field(node, 'body'));
    // Members may use a #name declared after them, so the whole body's names are known before any is converted.
    this.privateNames.push(declaredPrivateNames(body));
    try {
      for (const member of body) {
        if (!isConstructorDefinition(member)) {
          members.push(this.classMember(member));
          continue;
        }
        if (accessorOf(member)) fail(member, 'constructor を getter や setter にはできません。');
        if (ctor) fail(member, 'constructor は1つしか書けません。');
        // A constructor's decorators are rejected as any member's are; TypeScript's checker reports them misplaced.
        this.decoratorsOf(member);
        ctor = this.functionNode(member, 'classConstructor', name);
      }
    } finally {
      this.derivedConstructor = outerDerived;
      this.privateNames.pop();
    }
    return { name, superClass, ctor, members, source: this.sourceOf(node), row: rowOf(node), decorators };
  }

  private classMember(member: Node): ClassMember {
    const isStatic = hasChild(member, 'static');
    if (member.type === 'method_definition') {
      const key = this.propertyName(field(member, 'name'));
      checkMemberName(member, key, isStatic, false);
      const kind = accessorOf(member) ?? 'method';
      return {
        kind,
        isStatic,
        key,
        fn: this.functionNode(member, kind, keyName(key)),
        decorators: this.decoratorsOf(member),
      };
    }
    if (member.type === 'field_definition') return this.fieldMember(member, isStatic);
    if (member.type === 'class_static_block') return this.staticBlock(member);
    return unsupported(member, `クラスの中の「${member.type}」`);
  }

  private fieldMember(member: Node, isStatic: boolean): ClassMember {
    const nameNode = field(member, 'name');
    const key = this.propertyName(nameNode);
    checkMemberName(member, key, isStatic, true);
    const valueNode = member.childForFieldName('value');
    // Field initializers run like method bodies, where `this` is the instance and `super.x` works.
    const value = valueNode ? this.withContext(initializerContext(), () => this.expression(valueNode)) : undefined;
    const constant = value !== undefined && isStatic && isConstantExpression(value);
    const fieldMember: ClassMember = {
      kind: 'field',
      isStatic,
      isTraceConstant: constant && hasChild(member, 'readonly') ? true : undefined,
      key,
      value,
      // The name's row, since the member node starts at its decorators, which may be on earlier rows.
      row: rowOf(nameNode),
      decorators: this.decoratorsOf(member),
      isAutoAccessor: this.hasAutoAccessors && hasChild(member, 'accessor') ? true : undefined,
    };
    const stepNode = firstUndecoratedChild(member) ?? nameNode;
    return value !== undefined && !constant ? this.steppable(stepNode, fieldMember) : fieldMember;
  }

  /** Converts a static block, whose body runs like a method's with the class as `this` and keeps its `var`s. */
  private staticBlock(member: Node): ClassMember {
    return this.withContext(initializerContext(), () => {
      const scope = this.pushScope(true);
      try {
        return {
          kind: 'staticBlock',
          body: this.statementList(namedChildren(field(member, 'body'))),
          scope,
          row: rowOf(member),
        };
      } finally {
        this.popScope();
      }
    });
  }
}

/** Rejects a `using` declaration among statements that JavaScript does not let one appear in directly. */
function rejectUsingIn(statements: Node[], message: string): void {
  const usingDeclaration = statements.find((statement) => statement.type === 'using_declaration');
  if (usingDeclaration) fail(usingDeclaration, message);
}

/** The kind of a declaration, or of the declaration in a `for...of` header. */
function declarationKindOf(node: Node): DeclarationKind {
  if (node.type === 'variable_declaration') return 'var';
  if (hasChild(node, 'using')) return hasChild(node, 'await') ? 'await using' : 'using';
  return field(node, 'kind').text as DeclarationKind;
}

/** Whether a `for` header assigns something, which its step shows: an init with a value or an update. */
function recordsHeaderStep(
  init: VariableDeclaration | Expression | undefined,
  update: Expression | undefined
): boolean {
  if (update) return true;
  if (!init) return false;
  return init.kind !== 'declaration' || init.declarators.some((declarator) => declarator.init);
}

/** Rejects `async` or `*` on a function kind that cannot take them. */
function checkCanSuspend(node: Node, kind: FunctionKind): void {
  if (kind === 'classConstructor') fail(node, 'constructor には async や * を付けられません。');
  if (kind === 'getter' || kind === 'setter') fail(node, 'get や set には async や * を付けられません。');
}

/**
 * The `#name`s a class body declares, which it may declare once each, or twice as a getter and a setter that are both
 * static or both not.
 */
function declaredPrivateNames(members: Node[]): Set<string> {
  // What each name declares so far: `static getter`, `instance pair`, and so on.
  const declared = new Map<string, string>();
  for (const member of members) {
    const nameNode = privateNameNode(member);
    if (nameNode) declared.set(nameOf(nameNode), privateDeclaration(member, nameNode, declared.get(nameOf(nameNode))));
  }
  return new Set(declared.keys());
}

function privateNameNode(member: Node): Node | undefined {
  const nameNode = member.childForFieldName('name');
  return nameNode?.type === 'private_property_identifier' ? nameNode : undefined;
}

/** What a `#name` declares once `member` declares it again after `previous`, rejecting what JavaScript rejects. */
function privateDeclaration(member: Node, nameNode: Node, previous: string | undefined): string {
  const name = nameOf(nameNode);
  if (name === '#constructor') fail(nameNode, '#constructor という名前は使えません。');
  const placement = hasChild(member, 'static') ? 'static' : 'instance';
  const accessor = member.type === 'method_definition' ? accessorOf(member) : undefined;
  const pairs = accessor !== undefined && previous === `${placement} ${accessor === 'getter' ? 'setter' : 'getter'}`;
  if (previous !== undefined && !pairs) fail(nameNode, `${name} は、このクラスの中ですでに宣言されています。`);
  return pairs ? `${placement} pair` : `${placement} ${accessor ?? 'member'}`;
}

/** Rejects the class member names JavaScript reserves: a static `prototype`, and a field named `constructor`. */
function checkMemberName(member: Node, key: PropertyName, isStatic: boolean, isField: boolean): void {
  if (key.kind !== 'key') return;
  if (isStatic && key.key === 'prototype') fail(member, 'static メンバーに prototype という名前は使えません。');
  if (isField && key.key === 'constructor') fail(member, 'フィールドに constructor という名前は使えません。');
}

/** Whether a class member is the constructor, whose name is `constructor` written as a name or as a string. */
export function isConstructorDefinition(member: Node): boolean {
  if (member.type !== 'method_definition' || hasChild(member, 'static')) return false;
  const name = member.childForFieldName('name');
  if (name?.type === 'string') return decodeStringLiteral(name.text) === 'constructor';
  return name?.type === 'property_identifier' && nameOf(name) === 'constructor';
}

/**
 * Records how V8 names an object a parameter takes apart: by the value's type, or with a default value, by the
 * conditional V8 desugars the default to.
 */
function namedParameter(param: Pattern): Pattern {
  if (param.kind === 'objectPattern') nameDestructuring(param, { namesType: true });
  if (param.kind === 'default' && param.target.kind === 'objectPattern') {
    nameDestructuring(param.target, {
      source: { text: '(intermediate value)(intermediate value)(intermediate value)' },
    });
  }
  return param;
}

/**
 * How V8 names the iterable of a `for...of` loop, which it names by its value instead when it is a conditional, an
 * object literal, a logical `&&` or `||` after a name, a `!` of an operation or a property, or a chain of more than
 * two operands of one operator or of commas; and `??` as `coalescingIterationSource` names it.
 */
function forOfIterationSource(node: Node): IterationSource | undefined {
  const operand = unwrapParentheses(node);
  const operator = operand.type === 'binary_expression' ? field(operand, 'operator').text : undefined;
  const isLogical = operator === '&&' || operator === '||';
  const isNegation = operand.type === 'unary_expression' && field(operand, 'operator').text === '!';
  if (operator === '??') return coalescingIterationSource(operand);
  if (operand.type === 'object') return objectIterationSource(operand);
  if (operand.type === 'ternary_expression') {
    // A conditional on a literal is printed by its parts; one on anything else is named by its value.
    return isLiteral(unwrapParentheses(field(operand, 'condition'))) ? iterationSource(node) : undefined;
  }
  if (
    (isLogical && !LITERAL_TYPES.has(unwrapParentheses(field(operand, 'left')).type)) ||
    (isNegation && NEGATED_BY_VALUE.has(unwrapParentheses(field(operand, 'argument')).type)) ||
    (operator !== undefined && !isLogical && chain(operand, operator).length > 2) ||
    (operand.type === 'sequence_expression' && namedChildren(operand).flatMap(sequenceParts).length > 2)
  )
    return undefined;
  return iterationSource(node);
}

/**
 * How V8 names a `for...of` iterable written as `a ?? b`, which it prints with a call as its callee, by what the right
 * operand is: a call as a callee that returns no iterable, a name always, a literal after a name or a literal (after a
 * call, by that call's callee), and a property only after a literal other than `null`; otherwise by its value.
 */
function coalescingIterationSource(operand: Node): IterationSource | undefined {
  const left = unwrapParentheses(field(operand, 'left'));
  // V8 tells a parenthesized right operand apart from a bare one.
  const written = field(operand, 'right');
  const right = unwrapParentheses(written);
  const text = `(${printed(left)} ?? ${printed(right)})`;
  if (right.type === 'call_expression') return { text, callee: text };
  if (left.type === 'call_expression' && isLiteral(right))
    return { text, unreadName: calleeText(field(left, 'function')) };
  const named =
    written.type === 'identifier' ||
    (isLiteral(right) && (left.type === 'identifier' || isLiteral(left))) ||
    ((right.type === 'member_expression' || right.type === 'subscript_expression') &&
      isLiteral(left) &&
      left.type !== 'null');
  return named ? { text } : undefined;
}

/**
 * How V8 names a `for...of` iterable written as an object literal: by a part for each member when every member is a
 * `key: value` pair or an accessor with a written key, or when only accessors follow a leading spread; and otherwise,
 * as with a computed key, a shorthand, a method, or a later spread, by its value.
 */
function objectIterationSource(operand: Node): IterationSource | undefined {
  const members = namedChildren(operand).filter((member) => member.type !== 'comment');
  const [first, ...rest] = members;
  const printable =
    first?.type === 'spread_element'
      ? rest.every((member) => isAccessor(member) && !hasComputedKey(member))
      : members.every((member) => (member.type === 'pair' || isAccessor(member)) && !hasComputedKey(member));
  return printable ? { text: `{${'(intermediate value)'.repeat(members.length)}}` } : undefined;
}

function isAccessor(member: Node): boolean {
  return (
    member.type === 'method_definition' && member.children.some((child) => child.type === 'get' || child.type === 'set')
  );
}

function hasComputedKey(member: Node): boolean {
  return (member.childForFieldName('key') ?? member.childForFieldName('name'))?.type === 'computed_property_name';
}

/** How V8 prints an operand of `??` in a loop's error, a call as its callee and an optional chain as a value. */
function printed(side: Node): string {
  if (isOptionalChain(side)) return '(intermediate value)';
  return side.type === 'call_expression' ? calleeText(field(side, 'function')) : calleeText(side);
}

function isLiteral(side: Node): boolean {
  return LITERAL_TYPES.has(side.type);
}

const LITERAL_TYPES = new Set(['number', 'string', 'true', 'false', 'null']);
const NEGATED_BY_VALUE = new Set(['binary_expression', 'member_expression', 'subscript_expression']);

function sequenceParts(node: Node): Node[] {
  return node.type === 'sequence_expression' ? namedChildren(node).flatMap(sequenceParts) : [node];
}
