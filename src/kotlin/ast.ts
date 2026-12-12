/** The syntax tree of a Kotlin file, as the converter builds it from tree-sitter's tree. Rows are 0-based. */

export interface KotlinFile {
  sourceSet?: KotlinSourceSet;
  packageName: string | undefined;
  /** The annotations of the file itself, written as `@file:Name`. */
  annotations: Annotation[];
  imports: Import[];
  declarations: Declaration[];
}

export type KotlinSourceSet = 'common' | 'jvm';

export interface Import {
  row: number;
  path: string[];
  isWildcard: boolean;
  alias: string | undefined;
}

export interface Annotation {
  row: number;
  /** The last part of the written name, as `Deprecated` of `kotlin.Deprecated`. */
  name: string;
  /** The parts of the written name. */
  path: string[];
  writtenType: NamedTypeRef;
  /** What the annotation applies to when it says so, as `get` of `@get:JvmName("x")`. */
  useSiteTarget: string | undefined;
  /** The arguments, or `undefined` when the annotation has no parentheses. */
  args: Argument[] | undefined;
}

export const VISIBILITY_KEYWORDS = ['private', 'protected', 'internal', 'public'] as const;

/** The visibility a declaration's modifiers explicitly specify, if any. */
export function writtenVisibility(keywords: ReadonlySet<string>): (typeof VISIBILITY_KEYWORDS)[number] | undefined {
  return VISIBILITY_KEYWORDS.find((keyword) => keywords.has(keyword));
}

/** The visibility of a declaration, public unless its modifiers write another. */
export function visibilityOfKeywords(keywords: ReadonlySet<string>): (typeof VISIBILITY_KEYWORDS)[number] {
  return writtenVisibility(keywords) ?? 'public';
}

export interface Modifiers {
  keywords: ReadonlySet<string>;
  annotations: Annotation[];
}

export type TypeRef = (NamedTypeRef | FunctionTypeRef) & { isExtensionReceiver?: boolean };

export interface NamedTypeRef {
  kind: 'named';
  row: number;
  annotations?: Annotation[];
  /** The segments of a qualified name such as `Map.Entry<K, V>`, each with its own type arguments. */
  parts: { name: string; args: TypeProjectionRef[] }[];
  nullable: boolean;
  /** The right-hand type written in a definitely non-null intersection. */
  nonNullIntersection?: TypeRef;
}

export interface FunctionTypeRef {
  kind: 'function';
  row: number;
  annotations?: Annotation[];
  receiver: TypeRef | undefined;
  params: TypeRef[];
  returnType: TypeRef;
  nullable: boolean;
  isSuspend: boolean;
}

/** A type argument: `*`, or a type with an optional use-site variance. */
export type TypeProjectionRef = { star: true } | { star: false; variance: 'in' | 'out' | undefined; type: TypeRef };

export interface TypeParameterDecl {
  row: number;
  name: string;
  bounds: TypeRef[];
  variance: 'in' | 'out' | undefined;
  isReified: boolean;
  onlyInputTypes: boolean;
  annotations: Annotation[];
}

export type Declaration = FunctionDecl | ClassDecl | PropertyDecl | DestructuringDecl | TypeAliasDecl;

export interface TypeAliasDecl {
  kind: 'typeAlias';
  row: number;
  name: string;
  modifiers: Modifiers;
  typeParameters: TypeParameterDecl[];
  type: TypeRef;
}

export interface ParameterDecl {
  row: number;
  name: string;
  type: TypeRef | undefined;
  defaultValue: Expression | undefined;
  modifiers: Modifiers;
}

export type FunctionBody = { kind: 'block'; block: Block } | { kind: 'expression'; expression: Expression };

export interface FunctionDecl {
  kind: 'function';
  row: number;
  /** The row where the body starts, up to which an `// atomic` annotation marks the function. */
  headerEndRow: number;
  name: string;
  modifiers: Modifiers;
  typeParameters: TypeParameterDecl[];
  receiver: TypeRef | undefined;
  params: ParameterDecl[];
  returnType: TypeRef | undefined;
  body: FunctionBody | undefined;
}

export type ClassKind = 'class' | 'interface' | 'object' | 'companion' | 'enum';

export function memberOwnerModifierError(
  keywords: ReadonlySet<string>,
  ownerIsInterface: boolean | undefined
): string | undefined {
  if (ownerIsInterface) {
    const invalid = ['final', 'protected'].find((keyword) => keywords.has(keyword));
    if (invalid) return `インターフェースのメンバーには ${invalid} を付けられません。`;
  }
  if (ownerIsInterface === undefined) {
    const memberOnly = ['open', 'abstract', 'final', 'override', 'protected'].find((keyword) => keywords.has(keyword));
    if (memberOnly) return `${memberOnly} 修飾子は、クラスのメンバーにだけ書けます。`;
  }
  return undefined;
}

export interface ClassParameterDecl extends ParameterDecl {
  /** Whether the parameter also declares a property. */
  binding: 'val' | 'var' | undefined;
}

export type SuperSpec =
  | { kind: 'constructorCall'; row: number; type: NamedTypeRef; args: Argument[] }
  | { kind: 'type'; row: number; type: TypeRef }
  | { kind: 'delegated'; row: number; type: TypeRef; delegate: Expression };

export interface EnumEntryDecl {
  row: number;
  name: string;
  modifiers: Modifiers;
  args: Argument[];
  members: MemberDecl[] | undefined;
}

export interface ClassDecl {
  kind: 'class';
  row: number;
  headerEndRow: number;
  /** The row of the closing brace, after which an object's members no longer run. */
  endRow: number;
  classKind: ClassKind;
  name: string;
  /** Whether the declaration is a `fun interface`, which lambdas convert to. */
  isFunInterface: boolean;
  modifiers: Modifiers;
  typeParameters: TypeParameterDecl[];
  primaryConstructor: { row: number; params: ClassParameterDecl[]; modifiers: Modifiers } | undefined;
  supers: SuperSpec[];
  members: MemberDecl[];
  enumEntries: EnumEntryDecl[];
}

export interface InitBlock {
  kind: 'init';
  row: number;
  block: Block;
}

export interface SecondaryConstructorDecl {
  kind: 'constructor';
  row: number;
  headerEndRow: number;
  modifiers: Modifiers;
  params: ParameterDecl[];
  delegation: { kind: 'this' | 'super'; row: number; args: Argument[] } | undefined;
  body: Block | undefined;
}

export type MemberDecl = FunctionDecl | PropertyDecl | ClassDecl | InitBlock | SecondaryConstructorDecl;

export interface Accessor {
  row: number;
  modifiers: Modifiers;
  /** The name of a setter's parameter. */
  parameterName: string | undefined;
  parameterAnnotations: Annotation[];
  type: TypeRef | undefined;
  body: FunctionBody | undefined;
}

export interface PropertyDecl {
  kind: 'property';
  isWhenSubject?: true;
  isSynthetic?: true;
  row: number;
  modifiers: Modifiers;
  isVar: boolean;
  name: string;
  type: TypeRef | undefined;
  receiver: TypeRef | undefined;
  typeParameters: TypeParameterDecl[];
  initializer: Expression | undefined;
  delegate: Expression | undefined;
  getter: Accessor | undefined;
  setter: Accessor | undefined;
}

export interface VariableBinding {
  row: number;
  name: string | undefined;
  type: TypeRef | undefined;
  annotations?: Annotation[];
}

export interface DestructuringDecl {
  kind: 'destructuring';
  row: number;
  modifiers: Modifiers;
  /** Whether the declaration destructures a lambda's parameter, which is part of the lambda's call, not a step. */
  isParameter?: boolean;
  isVar: boolean;
  names: VariableBinding[];
  initializer: Expression;
}

export interface Block {
  row: number;
  endRow: number;
  statements: Statement[];
  /** Whether the block was written with braces, rather than as a single statement of a control structure. */
  isBraced: boolean;
}

export type Statement =
  | Declaration
  | { kind: 'expressionStatement'; row: number; expression: Expression; isSynthetic?: true }
  | AssignmentStatement
  | ForStatement
  | WhileStatement
  | DoWhileStatement;

export type AssignmentOperator = '=' | '+=' | '-=' | '*=' | '/=' | '%=';

export interface AssignmentStatement {
  kind: 'assignment';
  isSynthetic?: true;
  row: number;
  operator: AssignmentOperator;
  target: Expression;
  value: Expression;
  isReferenceSetter?: true;
}

export interface ForStatement {
  kind: 'for';
  row: number;
  annotations?: Annotation[];
  label: string | undefined;
  variable: (VariableBinding & { name: string }) | { row: number; names: VariableBinding[] };
  iterable: Expression;
  body: Block;
}

export interface WhileStatement {
  kind: 'while';
  row: number;
  annotations?: Annotation[];
  label: string | undefined;
  condition: Expression;
  body: Block;
}

export interface DoWhileStatement {
  kind: 'doWhile';
  row: number;
  annotations?: Annotation[];
  label: string | undefined;
  /** The row of `while`, where the condition is evaluated. */
  conditionRow: number;
  condition: Expression;
  body: Block;
}

export interface Argument {
  row: number;
  name: string | undefined;
  value: Expression;
  isSpread: boolean;
  preparedSpread?: true;
}

export interface LambdaParameter {
  row: number;
  /** `undefined` for `_`. */
  name: string | undefined;
  type: TypeRef | undefined;
}

export interface LambdaExpression {
  kind: 'lambda';
  annotations?: Annotation[];
  row: number;
  endRow: number;
  /** The label that `return@label` and `this@label` name: written as `label@`, or else the function it is passed to. */
  label: string | undefined;
  /** `undefined` when the lambda declares no parameters, so that a single one is `it`. */
  params: LambdaParameter[] | undefined;
  statements: Statement[];
}

export type WhenCondition =
  | { kind: 'expression'; row: number; expression: Expression }
  | { kind: 'in'; row: number; negated: boolean; expression: Expression }
  | { kind: 'is'; row: number; negated: boolean; type: TypeRef };

export interface WhenEntry {
  row: number;
  /** Empty for `else`. */
  conditions: WhenCondition[];
  /** The condition after `if` that the entry also requires. */
  guard: Expression | undefined;
  body: Block;
}

export type BinaryOperator =
  | '+'
  | '-'
  | '*'
  | '/'
  | '%'
  | '=='
  | '!='
  | '==='
  | '!=='
  | '<'
  | '<='
  | '>'
  | '>='
  | '&&'
  | '||'
  | '?:'
  | '..'
  | '..<';

export type Expression = ExpressionKind & { annotations?: Annotation[] };

type ExpressionKind =
  | { kind: 'integer'; row: number; text: string; value: bigint; suffix: '' | 'L' | 'u' | 'uL' }
  | { kind: 'real'; row: number; text: string; value: number; isFloat: boolean }
  | { kind: 'char'; row: number; value: number }
  | { kind: 'string'; row: number; parts: (string | Expression)[] }
  | { kind: 'boolean'; row: number; value: boolean }
  | { kind: 'null'; row: number }
  | { kind: 'unit'; row: number }
  | { kind: 'name'; row: number; name: string }
  | { kind: 'this'; row: number; label: string | undefined }
  | { kind: 'super'; row: number; type: NamedTypeRef | undefined; label: string | undefined }
  | { kind: 'member'; row: number; receiver: Expression; name: string; isSafe: boolean }
  | CallExpression
  | { kind: 'index'; row: number; receiver: Expression; indices: Expression[] }
  | { kind: 'prefix'; row: number; operator: '-' | '+' | '!' | '++' | '--'; operand: Expression }
  | { kind: 'postfix'; row: number; operator: '++' | '--' | '!!'; operand: Expression }
  | { kind: 'binary'; row: number; operator: BinaryOperator; left: Expression; right: Expression }
  | { kind: 'infix'; row: number; name: string; left: Expression; right: Expression }
  | { kind: 'in'; row: number; negated: boolean; left: Expression; right: Expression }
  | { kind: 'is'; row: number; negated: boolean; operand: Expression; type: TypeRef }
  | { kind: 'as'; row: number; isSafe: boolean; operand: Expression; type: TypeRef }
  | { kind: 'parenthesized'; row: number; expression: Expression }
  | { kind: 'spreadSnapshot'; row: number; expression: Expression }
  | {
      kind: 'if';
      row: number;
      condition: Expression;
      thenBranch: Block;
      elseBranch: Block | undefined;
      elseIsUnreachable?: true;
    }
  | {
      kind: 'when';
      row: number;
      subject: Expression | undefined;
      /** The variable of `when (val x = ...)`, which holds the subject. */
      subjectVariable: (VariableBinding & { name: string }) | undefined;
      entries: WhenEntry[];
    }
  | {
      kind: 'try';
      row: number;
      body: Block;
      catches: (VariableBinding & { name: string; type: TypeRef; body: Block })[];
      finally: Block | undefined;
    }
  | LambdaExpression
  | AnonymousFunctionExpression
  | ObjectExpression
  | {
      kind: 'reference';
      row: number;
      /**
       * What is written before `::`: a type such as `List<Int>`, or an expression, which may name a class as `String` or
       * `A.B` does, or a value as `p` does; `undefined` for `::f`.
       */
      receiver: { kind: 'type'; type: NamedTypeRef } | { kind: 'expression'; expression: Expression } | undefined;
      isClassLiteral: boolean;
      name: string;
    }
  /** `[a, b]`, which only an annotation's argument may be. */
  | { kind: 'collectionLiteral'; row: number; elements: Expression[] }
  | { kind: 'throw'; row: number; value: Expression }
  | { kind: 'return'; row: number; label: string | undefined; value: Expression | undefined }
  | { kind: 'break'; row: number; label: string | undefined }
  | { kind: 'continue'; row: number; label: string | undefined };

/** `fun(x: Int): Int { ... }`, a function value whose `return` leaves the function itself. */
export interface AnonymousFunctionExpression {
  kind: 'anonymousFunction';
  label?: string;
  implicitReturnLabel?: string;
  row: number;
  endRow: number;
  decl: FunctionDecl;
}

/** `object : Base(args), I { ... }`, an instance of a class that the expression declares. */
export interface ObjectExpression {
  kind: 'object';
  row: number;
  decl: ClassDecl;
}

export interface ReferenceCall {
  typed: boolean;
  source?: Extract<Expression, { kind: 'reference' }>;
  forwardsVarargArray?: true;
}

export interface CallExpression {
  kind: 'call';
  row: number;
  callee: Expression;
  operatorSyntax?: 'loop' | 'indexedWrite';
  referenceCall?: ReferenceCall;
  typeArgs: TypeRef[];
  args: Argument[];
  /** A lambda written after the parentheses, which is the last argument. */
  trailingLambda: LambdaExpression | undefined;
}

export function isNullLiteral(expression: Expression): boolean {
  return expression.kind === 'null';
}

export function isShortCircuit(expression: Expression): expression is Extract<Expression, { kind: 'binary' }> {
  return expression.kind === 'binary' && ['&&', '||', '?:'].includes(expression.operator);
}
