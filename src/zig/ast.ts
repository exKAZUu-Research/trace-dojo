import type { TExpr } from './semaBase';

/** Where a construct starts and ends in the source, by 0-based rows and columns. */
export interface Span {
  row: number;
  col: number;
  endRow: number;
}

export interface NamedSpan extends Span {
  quotedName?: boolean;
}

export type AssignOperator =
  | '='
  | '*='
  | '*%='
  | '*|='
  | '/='
  | '%='
  | '+='
  | '+%='
  | '+|='
  | '-='
  | '-%='
  | '-|='
  | '<<='
  | '<<|='
  | '>>='
  | '&='
  | '^='
  | '|=';

export type BinaryOperator =
  | 'or'
  | 'and'
  | '=='
  | '!='
  | '<'
  | '>'
  | '<='
  | '>='
  | '&'
  | '^'
  | '|'
  | 'orelse'
  | '<<'
  | '>>'
  | '<<|'
  | '+'
  | '-'
  | '++'
  | '+%'
  | '-%'
  | '+|'
  | '-|'
  | '*'
  | '/'
  | '%'
  | '**'
  | '*%'
  | '*|'
  | '||';

export type UnaryOperator = '!' | '~' | '-' | '-%' | '&';

/** A capture between bars, such as `|x|`, `|*p|`, or one of the names in `|x, i|`. */
export interface Capture extends NamedSpan {
  name: string;
  byPointer: boolean;
}

export interface Label extends NamedSpan {
  name: string;
}

export interface ContainerField extends NamedSpan {
  /** Undefined for a field of a tuple type, which has a type only. */
  name?: string;
  type?: Expression;
  value?: Expression;
  /** Whether the field is written `comptime x: T = v`, whose value every instance shares and none stores. */
  isComptime?: boolean;
  alignment?: Expression;
}

export interface FunctionDeclaration extends NamedSpan {
  kind: 'fn';
  name: string;
  isPub: boolean;
  inlineMode?: 'inline' | 'noinline';
  params: Parameter[];
  returnType: Expression;
  /** Whether the return type is written `!T`, an error union whose error set the compiler infers. */
  inferredErrorSet: boolean;
  body: Block;
  /** The row of the body's `{`, the last row of the header, where `// atomic` may stand. */
  bodyRow: number;
  alignment?: Expression;
  addressSpace?: Expression;
}

export interface Parameter extends NamedSpan {
  name: string;
  /** Undefined for `anytype`. */
  type?: Expression;
  isComptime: boolean;
  isNoalias: boolean;
  /** `...`, which Zig rejects in a function that does not use the C calling convention. */
  isVarargs?: boolean;
}

export interface VariableDeclaration extends NamedSpan {
  kind: 'var';
  name: string;
  isConst: boolean;
  isPub: boolean;
  /** Whether a local is written `comptime var x = v;`, whose value the compiler keeps and changes as it analyzes. */
  isComptime?: boolean;
  type?: Expression;
  value?: Expression;
  alignment?: Expression;
  addressSpace?: Expression;
}

export type ContainerMember = FunctionDeclaration | VariableDeclaration;

/** A `test` declaration, which `zig run` does not analyze, though its body must pass AstGen's checks. */
export interface TestDeclaration extends Span {
  /** The declaration that `test name {}` documents. */
  decl?: { name: string } & Span;
  /** The name that `test "name" {}` gives, as its bytes joined into a key. */
  title?: string;
  body: Block;
}

export interface Container extends Span {
  capturedNames?: Set<string>;
  projectedCaptures?: Set<string>;
  kind: 'container';
  containerKind: 'struct' | 'enum' | 'union' | 'opaque';
  layout: 'auto' | 'extern' | 'packed';
  /** The tag type of `enum(u8)` or `union(Tag)`, or the backing integer of `packed struct(u8)`. */
  argument?: Expression;
  /** Whether a union is written `union(enum)`. */
  taggedByEnum: boolean;
  fields: ContainerField[];
  members: ContainerMember[];
  tests: TestDeclaration[];
  /** The bodies of `comptime { ... }` declarations, which run when the container's type is analyzed. */
  comptimeBlocks: Block[];
}

/** The qualifiers of a pointer or slice type, after `*` or `[]`. */
export interface PointerQualifiers {
  isConst: boolean;
  isVolatile: boolean;
  allowZero: boolean;
  alignment?: Expression;
  /** The bit offset and host size of `align(a:b:h)`, a pointer to a field of a packed struct. */
  bitRange?: [Expression, Expression];
  addressSpace?: Expression;
}

export type Expression = Span &
  (
    | { kind: 'compiled'; expression: TExpr }
    | { kind: 'integer'; value: bigint }
    | { kind: 'float'; text: string }
    | { kind: 'character'; value: bigint }
    | { kind: 'string'; bytes: number[] }
    | { kind: 'bool'; value: boolean }
    | { kind: 'null' }
    | { kind: 'undefined' }
    | { kind: 'unreachable' }
    | { kind: 'identifier'; name: string; quotedName?: boolean }
    | { kind: 'enumLiteral'; name: string }
    | { kind: 'errorValue'; name: string }
    | { kind: 'field'; object: Expression; name: string }
    | { kind: 'index'; object: Expression; index: Expression }
    | {
        kind: 'slice';
        object: Expression;
        start: Expression;
        end?: Expression;
        sentinel?: Expression;
      }
    | { kind: 'deref'; operand: Expression }
    | { kind: 'unwrap'; operand: Expression }
    | { kind: 'call'; callee: Expression; args: Expression[] }
    | { kind: 'builtinCall'; name: string; args: Expression[]; byteColumn?: number }
    | { kind: 'unary'; operator: UnaryOperator; operand: Expression }
    | { kind: 'binary'; operator: BinaryOperator; left: Expression; right: Expression }
    | { kind: 'try'; operand: Expression }
    | { kind: 'catch'; operand: Expression; capture?: Capture; handler: Expression }
    | {
        kind: 'if';
        condition: Expression;
        capture?: Capture;
        consequent: Expression;
        elseCapture?: Capture;
        otherwise?: Expression;
      }
    | {
        kind: 'while';
        label?: Label;
        isInline: boolean;
        condition: Expression;
        capture?: Capture;
        continueExpression?: Expression;
        body: Expression;
        elseCapture?: Capture;
        otherwise?: Expression;
      }
    | {
        kind: 'for';
        label?: Label;
        isInline: boolean;
        operands: ForOperand[];
        captures: Capture[];
        body: Expression;
        otherwise?: Expression;
      }
    | { kind: 'switch'; label?: Label; operand: Expression; cases: SwitchCase[] }
    | { kind: 'block'; label?: Label; statements: Statement[] }
    | { kind: 'break'; label?: Label; value?: Expression }
    | { kind: 'continue'; label?: Label; value?: Expression }
    | { kind: 'return'; value?: Expression }
    | { kind: 'structInit'; type?: Expression; fields: FieldInit[] }
    | { kind: 'arrayInit'; type?: Expression; elements: Expression[] }
    | { kind: 'builtinType'; name: string }
    | { kind: 'optionalType'; child: Expression }
    | ({
        kind: 'pointerType';
        size: 'one' | 'many' | 'c';
        sentinel?: Expression;
        child: Expression;
      } & PointerQualifiers)
    | ({ kind: 'sliceType'; sentinel?: Expression; child: Expression } & PointerQualifiers)
    | { kind: 'arrayType'; count?: Expression; sentinel?: Expression; child: Expression }
    | { kind: 'errorUnionType'; errorSet: Expression; payload: Expression }
    | { kind: 'errorSetType'; names: string[] }
    | { kind: 'fnType'; params: Parameter[]; returnType: Expression }
    | Container
    | { kind: 'paren'; operand: Expression }
    | { kind: 'comptime'; operand: Expression }
    | { kind: 'nosuspend'; operand: Expression }
    /** `suspend`, `resume`, and `anyframe`, which Zig 0.17 rejects when it analyzes them. */
    | { kind: 'async'; operand?: Expression }
    | { kind: 'assign'; operator: AssignOperator; targets: Expression[]; value: Expression }
  );

export type ExpressionOf<K extends Expression['kind']> = Extract<Expression, { kind: K }>;

export type Block = ExpressionOf<'block'>;

export interface ForOperand extends Span {
  value: Expression;
  /** The end of a range `start..end`, or undefined for an open range `start..` and for other operands. */
  rangeEnd?: Expression;
  isRange: boolean;
}

export interface SwitchItem extends Span {
  value: Expression;
  /** The last value of a range `first...last`. */
  last?: Expression;
}

export interface SwitchCase extends Span {
  /** Empty for `else`. */
  items: SwitchItem[];
  isElse: boolean;
  isInline: boolean;
  capture?: Capture;
  /** The tag of a union's case, as in `|payload, tag|`. */
  tagCapture?: Capture;
  body: Expression;
}

export interface FieldInit extends Span {
  name: string;
  value: Expression;
}

export interface DestructureTarget extends Span {
  /** A declaration such as `const x` or `var y: i32`, or else an expression to assign to. */
  declaration?: { name: string; quotedName?: boolean; isConst: boolean; type?: Expression };
  target?: Expression;
}

export type Statement = Span &
  (
    | VariableDeclaration
    | { kind: 'destructure'; targets: DestructureTarget[]; value: Expression; isComptime?: boolean }
    | { kind: 'expression'; expression: Expression }
    | { kind: 'defer'; isErrdefer: boolean; body: Expression }
    /** `comptime { ... }` or `comptime expr;` in a block, which runs while the compiler analyzes the function. */
    | { kind: 'comptime'; body: Expression }
  );

export interface SourceFile {
  functions: FunctionDeclaration[];
  members: ContainerMember[];
  fields: ContainerField[];
  tests: TestDeclaration[];
  comptimeBlocks: Block[];
}

export function isDiscardName(node: { name?: string; quotedName?: boolean }): boolean {
  return node.name === '_' && !node.quotedName;
}
