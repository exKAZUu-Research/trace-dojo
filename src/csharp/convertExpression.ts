// code-gauge-allow-file fileNcss -- The convertExpression module keeps one stage of the C# interpreter together.
// oxlint-disable unicorn/prefer-code-point -- C# characters are UTF-16 code units, which code points would merge.
import type { Node } from '@willbooster/web-tree-sitter';

import { CompileError } from '../interpreter/diagnostics';
import type {
  Argument,
  ArrayInitializer,
  Attributed,
  AttributeNode,
  Block,
  CollectionElement,
  Designation,
  Expression,
  Initializer,
  InterpolationPart,
  LambdaParameter,
  LiteralValue,
  MemberInitializer,
  Pattern,
  Position,
  QueryClause,
  Subpattern,
  TypeNode,
} from './ast';
import {
  childrenOf,
  field,
  fieldChildren,
  fieldKeywordNamed,
  hasToken,
  identifierText,
  inUnsafeContext,
  namedChildren,
  positionOf,
  requiredField,
  sameNode,
  unescape,
  unsupported,
  withoutVerbatimPrefix,
} from './convertBase';

/** The keywords that name types, which the grammar reads as names after `scoped`. */
const PREDEFINED_TYPE_NAMES = new Set([
  'bool',
  'byte',
  'char',
  'decimal',
  'double',
  'dynamic',
  'float',
  'int',
  'long',
  'nint',
  'nuint',
  'object',
  'sbyte',
  'short',
  'string',
  'uint',
  'ulong',
  'ushort',
]);

export class ExpressionConverter {
  /**
   * @param isLibrary Whether the source is this grader's own library declarations, which use more syntax.
   * @param source The text the converted tree was parsed from, before `parseCSharp` masked any token in it.
   * @param allowsUnsafe Whether the program is built with `AllowUnsafeBlocks`, without which `unsafe` is an error.
   */
  constructor(
    protected readonly isLibrary: boolean,
    private readonly source: string,
    protected readonly allowsUnsafe = false,
    private readonly inserted?: ReadonlySet<number>
  ) {}

  /** While a property's accessor is being converted, how many `field` keywords it uses; otherwise undefined. */
  protected fieldKeywordUses: number | undefined;

  /** Converts the body of a block, provided by the statement converter. */
  protected convertBlockNode(_node: Node): Block {
    throw new Error('convertBlockNode is provided by the statement converter');
  }

  // code-gauge-allow functionNcss -- One case per kind of syntax or value that the function handles.
  // code-gauge-allow functionCognitiveComplexity -- Each branch handles one case of the C# rule that the function applies.
  convertType(node: Node): TypeNode {
    const position = positionOf(node);
    switch (node.type) {
      case 'predefined_type': {
        return { kind: 'predefinedType', name: node.text, ...position };
      }
      case 'implicit_type': {
        return { kind: 'varType', ...position };
      }
      case 'identifier': {
        return { kind: 'namedType', name: identifierText(node), typeArgs: undefined, ...position };
      }
      case 'generic_name': {
        const [name, args] = this.genericParts(node);
        // `List<>` and `Dictionary<,>` leave their type arguments out, which only `typeof` allows.
        const unbound = unboundArityOf(node);
        if (unbound.unboundArity !== undefined)
          return { kind: 'namedType', name, typeArgs: undefined, ...unbound, ...position };
        return { kind: 'namedType', name, typeArgs: args, ...position };
      }
      case 'qualified_name': {
        const left = this.convertType(requiredField(node, 'qualifier'));
        const nameNode = requiredField(node, 'name');
        const [name, typeArgs] =
          nameNode.type === 'generic_name' ? this.genericParts(nameNode) : [identifierText(nameNode), undefined];
        return { kind: 'qualifiedType', left, name, ...unboundTypeArgs(nameNode, typeArgs), ...position };
      }
      case 'array_type': {
        // The grammar nests `int[][,]` with its last rank outermost, while C# reads the first one written as the
        // outermost array, as array creation does: a jagged array of 2D arrays.
        const ranks: Node[] = [];
        let base: Node = node;
        while (base.type === 'array_type') {
          ranks.unshift(requiredField(base, 'rank'));
          base = requiredField(base, 'type');
        }
        let type = this.convertType(base);
        for (const rank of ranks.toReversed()) {
          if (namedChildren(rank).length > 0) {
            throw new CompileError([
              {
                row: rank.startPosition.row,
                message: "CS0270: 配列のサイズは変数宣言の中で指定できません ('new' を使用して初期化してください)",
              },
            ]);
          }
          type = { kind: 'arrayType', element: type, rank: rankOf(rank), ...position };
        }
        return type;
      }
      case 'alias_qualified_name': {
        const parts = this.aliasQualifiedParts(node);
        const nameNode = requiredField(node, 'name');
        return { kind: 'aliasQualifiedType', ...parts, ...unboundTypeArgs(nameNode, parts.typeArgs), ...position };
      }
      case 'nullable_type': {
        return { kind: 'nullableType', inner: this.convertType(requiredField(node, 'type')), ...position };
      }
      case 'tuple_type': {
        const elements = namedChildren(node).map((element) => ({
          type: this.convertType(requiredField(element, 'type')),
          name: identifierText(field(element, 'name')),
        }));
        return { kind: 'tupleType', elements, ...position };
      }
      case 'ref_type': {
        return {
          kind: 'refType',
          type: this.convertType(requiredField(node, 'type')),
          isReadonly: hasToken(node, 'readonly'),
          ...position,
        };
      }
      case 'pointer_type': {
        return {
          kind: 'pointerType',
          element: this.convertType(requiredField(node, 'type')),
          isUnsafe: this.isLibrary || inUnsafeContext(node),
          ...position,
        };
      }
      case 'function_pointer_type': {
        return this.convertFunctionPointerType(node);
      }
      case 'scoped_type': {
        // A declaration reads its `scoped`. The grammar reads a keyword type after it, as `scoped int`, as a name.
        const inner = requiredField(node, 'type');
        if (inner.type === 'identifier' && inner.text === 'var') return { kind: 'varType', ...positionOf(inner) };
        if (inner.type === 'identifier' && PREDEFINED_TYPE_NAMES.has(inner.text))
          return { kind: 'predefinedType', name: inner.text, ...positionOf(inner) };
        return this.convertType(inner);
      }
      default: {
        throw new CompileError([{ row: node.startPosition.row, message: 'CS1031: 型が必要です' }]);
      }
    }
  }

  private convertFunctionPointerType(node: Node): TypeNode {
    const convention = namedChildren(node).find((child) => child.type === 'calling_convention');
    if (convention && convention.text !== 'managed') unsupported(node, 'アンマネージ関数ポインター');
    const parameters = namedChildren(node).filter((child) => child.type === 'function_pointer_parameter');
    const result = parameters.pop() as Node;
    return {
      kind: 'functionPointerType',
      parameters: parameters.map((child) => {
        const type = requiredField(child, 'type');
        return this.convertType(type.type === 'ref_type' ? requiredField(type, 'type') : type);
      }),
      refKinds: parameters.map((child) => {
        const keyword = child.child(0)?.type;
        if (keyword === 'ref_type') return 'ref';
        return keyword === 'in' || keyword === 'out' ? keyword : undefined;
      }),
      returnType: this.convertType(requiredField(result, 'type')),
      isUnsafe: inUnsafeContext(node),
      ...positionOf(node),
    };
  }

  protected aliasQualifiedParts(node: Node): { alias: string; name: string; typeArgs: TypeNode[] | undefined } {
    const nameNode = requiredField(node, 'name');
    const [name, typeArgs] =
      nameNode.type === 'generic_name' ? this.genericParts(nameNode) : [identifierText(nameNode), undefined];
    return { alias: identifierText(requiredField(node, 'alias')), name, typeArgs };
  }

  /** The attributes of a declaration's attribute lists, as a property to spread into its syntax, if it has any. */
  protected attributed(node: Node): Attributed {
    const attributes = namedChildren(node)
      .filter((child) => child.type === 'attribute_list')
      .flatMap((list) => this.convertAttributeList(list));
    return attributes.length > 0 ? { attributes } : {};
  }

  protected convertAttributeList(list: Node): AttributeNode[] {
    const target = namedChildren(list).find((child) => child.type === 'attribute_target_specifier');
    const targetName = target ? childrenOf(target)[0].text : undefined;
    return namedChildren(list)
      .filter((child) => child.type === 'attribute')
      .map((attribute) => this.convertAttribute(attribute, targetName));
  }

  protected convertAttribute(node: Node, target: string | undefined): AttributeNode {
    const args: Argument[] = [];
    const assignments: AttributeNode['assignments'] = [];
    const list = namedChildren(node).find((child) => child.type === 'attribute_argument_list');
    for (const arg of list ? namedChildren(list) : []) {
      const nameNode = field(arg, 'name');
      const valueNode = namedChildren(arg).find((child) => !sameNode(child, nameNode)) as Node;
      const value = this.convertExpression(valueNode);
      if (nameNode && hasToken(arg, '='))
        assignments.push({ name: identifierText(nameNode), value, ...positionOf(nameNode) });
      else
        args.push({
          name: identifierText(nameNode),
          modifier: undefined,
          value,
          text: this.expressionText(valueNode),
          ...positionOf(arg),
        });
    }
    return { name: this.convertType(requiredField(node, 'name')), args, assignments, target, ...positionOf(node) };
  }

  protected genericParts(node: Node): [string, TypeNode[]] {
    const [nameNode, argsNode] = namedChildren(node);
    return [identifierText(nameNode), namedChildren(argsNode).map((arg) => this.convertType(arg))];
  }

  convertExpression(node: Node): Expression {
    return (
      this.convertPrimaryExpression(node) ??
      this.convertAccessExpression(node) ??
      this.convertCreationExpression(node) ??
      this.convertOperatorExpression(node) ??
      this.convertOtherExpression(node)
    );
  }

  // code-gauge-allow functionNcss -- One case per kind of primary expression node in the grammar.
  private convertPrimaryExpression(node: Node): Expression | undefined {
    const position = positionOf(node);
    switch (node.type) {
      case 'parenthesized_expression': {
        const inner = this.convertExpression(namedChildren(node)[0]);
        return inner.kind === 'stackalloc' ? { ...inner, isParenthesized: true } : inner;
      }
      case 'integer_literal':
      case 'real_literal':
      case 'character_literal':
      case 'string_literal':
      case 'verbatim_string_literal':
      case 'raw_string_literal':
      case 'boolean_literal':
      case 'null_literal': {
        return { kind: 'literal', value: this.convertLiteral(node), ...position };
      }
      case 'interpolated_string_expression': {
        return { kind: 'interpolated', parts: this.convertInterpolated(node), ...position };
      }
      case 'identifier': {
        if (node.text === 'field' && this.fieldKeywordUses !== undefined) {
          this.fieldKeywordUses++;
          return { kind: 'name', name: node.text, typeArgs: undefined, isFieldKeyword: true, ...position };
        }
        // `await` with no operand, which the grammar reads as a name, is a missing operand in an async body.
        if (node.text === 'await' && isInAsyncBody(node))
          throw new CompileError([
            { row: node.startPosition.row, message: `CS1525: '${tokenAfter(node)?.text ?? ';'}' は無効です` },
          ]);
        return { kind: 'name', name: withoutVerbatimPrefix(this.sourceText(node)), typeArgs: undefined, ...position };
      }
      case 'generic_name': {
        const [name, typeArgs] = this.genericParts(node);
        return { kind: 'name', name, typeArgs, ...unboundArityOf(node), ...position };
      }
      case 'predefined_type': {
        return { kind: 'predefinedTypeName', name: node.text, ...position };
      }
      case 'alias_qualified_name': {
        return { kind: 'aliasQualified', ...this.aliasQualifiedParts(node), ...position };
      }
      case 'this': {
        return { kind: 'this', ...position };
      }
      case 'base': {
        return { kind: 'base', ...position };
      }
      case 'default_expression': {
        const typeNode = field(node, 'type');
        return { kind: 'default', type: typeNode ? this.convertType(typeNode) : undefined, ...position };
      }
      case 'declaration_expression': {
        const name = requiredField(node, 'name');
        // `out var _` and `(var _, var y) = ...` discard; only a local declaration `var _ = 1;` names a variable `_`.
        const designation: Designation =
          name.text === '_'
            ? { kind: 'discard', ...positionOf(name) }
            : { kind: 'single', name: this.declaredName(name), ...positionOf(name) };
        return { kind: 'declaration', type: this.convertType(requiredField(node, 'type')), designation, ...position };
      }
      case 'tuple_expression': {
        return { kind: 'tuple', elements: namedChildren(node).map((arg) => this.convertArgument(arg)), ...position };
      }
      case 'discard': {
        return { kind: 'name', name: '_', typeArgs: undefined, ...position };
      }
      default: {
        return undefined;
      }
    }
  }

  private convertAccessExpression(node: Node): Expression | undefined {
    const position = positionOf(node);
    switch (node.type) {
      case 'qualified_name': {
        // A qualified name in an expression is a member access on a namespace or type.
        const target = this.convertExpression(requiredField(node, 'qualifier'));
        return this.memberAccess(target, requiredField(node, 'name'), position);
      }
      case 'member_access_expression': {
        // `p->X` is `(*p).X`.
        const isArrow = childrenOf(node).some((child) => child.type === '->');
        return this.extendAccess(requiredField(node, 'expression'), (operand) =>
          this.memberAccess(
            isArrow ? { kind: 'deref', operand, isUnsafe: inUnsafeContext(node), ...position } : operand,
            requiredField(node, 'name'),
            position
          )
        );
      }
      case 'conditional_access_expression': {
        return this.extendAccess(requiredField(node, 'condition'), (target) => ({
          kind: 'conditionalAccess',
          target,
          access: this.convertConditionalBinding(namedChildren(node)[1]),
          ...position,
        }));
      }
      case 'invocation_expression': {
        const callee = requiredField(node, 'function');
        const receiver =
          callee.type === 'member_access_expression' ? callee.childForFieldName('expression') : undefined;
        return this.extendAccess(callee, (target) => ({
          kind: 'invocation',
          target,
          args: this.convertArguments(requiredField(node, 'arguments')),
          ...(receiver ? { receiverText: this.expressionText(receiver) } : {}),
          ...position,
        }));
      }
      case 'element_access_expression': {
        const subscript = requiredField(node, 'subscript');
        const target = requiredField(node, 'expression');
        // `new int[2][2]` reads as indexing a new array, which C# takes as a second rank with a size.
        if (
          target.type === 'array_creation_expression' &&
          !namedChildren(target).some((child) => child.type === 'initializer_expression')
        )
          throw new CompileError(
            namedChildren(subscript).map((size) => ({
              row: size.startPosition.row,
              message: "CS0178: 無効な次元指定子です: ',' または ']' を指定してください",
            }))
          );
        return this.extendAccess(target, (target) => ({
          kind: 'elementAccess',
          target,
          args: namedChildren(subscript).map((arg) => this.convertArgument(arg)),
          ...position,
        }));
      }
      default: {
        return undefined;
      }
    }
  }

  // code-gauge-allow functionNcss -- One case per kind of creation expression node in the grammar.
  private convertCreationExpression(node: Node): Expression | undefined {
    const position = positionOf(node);
    switch (node.type) {
      case 'object_creation_expression': {
        const argsNode = field(node, 'arguments');
        const initializerNode = field(node, 'initializer');
        const type = requiredField(node, 'type');
        if (!argsNode && initializerNode && type.type === 'array_type') return this.convertArrayCreation(node);
        return {
          kind: 'new',
          type: this.convertType(type),
          args: argsNode ? this.convertArguments(argsNode) : undefined,
          initializer: initializerNode ? this.convertInitializer(initializerNode) : undefined,
          ...position,
        };
      }
      case 'implicit_object_creation_expression': {
        let args: Argument[] = [];
        let initializer: Initializer | undefined;
        for (const child of namedChildren(node)) {
          if (child.type === 'argument_list') args = this.convertArguments(child);
          else initializer = this.convertInitializer(child);
        }
        return { kind: 'implicitNew', args, initializer, ...position };
      }
      case 'array_creation_expression': {
        return this.convertArrayCreation(node);
      }
      case 'implicit_array_creation_expression': {
        const [initializer] = namedChildren(node);
        // `new[,]` writes its rank as the commas between its brackets.
        const rank = childrenOf(node).filter((child) => child.type === ',').length + 1;
        return { kind: 'implicitNewArray', rank, initializer: this.convertArrayInitializer(initializer), ...position };
      }
      case 'initializer_expression': {
        return this.convertArrayInitializer(node);
      }
      case 'element_binding_expression':
      case 'collection_expression': {
        return {
          kind: 'collection',
          elements: namedChildren(node).map((element) => this.convertCollectionElement(element)),
          ...position,
        };
      }
      case 'anonymous_object_creation_expression': {
        return { kind: 'anonymousObject', members: this.convertAnonymousMembers(node), ...position };
      }
      case 'with_expression': {
        // The grammar gives each `Name = value` of the braces its own initializer node after the receiver.
        const [value, ...initializers] = namedChildren(node);
        return {
          kind: 'with',
          value: this.convertExpression(value),
          members: initializers.flatMap((initializer) => this.convertWithMembers(initializer)),
          ...position,
        };
      }
      default: {
        return undefined;
      }
    }
  }

  // code-gauge-allow functionNcss -- Each operator form maps directly to an expression variant.
  private convertOperatorExpression(node: Node): Expression | undefined {
    const position = positionOf(node);
    switch (node.type) {
      case 'prefix_unary_expression': {
        return this.convertPrefixUnary(node);
      }
      case 'postfix_unary_expression': {
        const [operand] = namedChildren(node);
        if (node.lastChild?.isMissing) return this.convertExpression(operand);
        const operator = childrenOf(node).at(-1)?.type;
        if (operator === '!')
          return this.extendAccess(operand, (value) => ({ kind: 'nullForgiving', operand: value, ...position }));
        return {
          kind: 'increment',
          operator: operator === '++' ? '++' : '--',
          prefix: false,
          operand: this.convertExpression(operand),
          ...position,
        };
      }
      case 'binary_expression': {
        const operatorNode = requiredField(node, 'operator');
        const left = requiredField(node, 'left');
        // The grammar reads `await -x` in an async body as a subtraction from a name `await`, where C# awaits `-x`.
        if (
          left.type === 'identifier' &&
          left.text === 'await' &&
          ['+', '-'].includes(operatorNode.type) &&
          isInAsyncBody(left)
        ) {
          // The await binds as a unary operator, so `await -a * 2` awaits `-a` and multiplies the result: the
          // multiplications that the grammar put under the subtraction go above the await.
          const awaited = (operand: Expression): Expression => ({
            kind: 'await',
            operand: { kind: 'unary', operator: operatorNode.type as '+' | '-', operand, ...positionOf(operatorNode) },
            ...position,
          });
          // The syntax decides, as a parenthesized product is one operand to await.
          const regroup = (syntax: Node, right: Expression): Expression =>
            syntax.type === 'binary_expression' &&
            ['*', '/', '%'].includes(requiredField(syntax, 'operator').type) &&
            right.kind === 'binary'
              ? { ...right, left: regroup(requiredField(syntax, 'left'), right.left), ...position }
              : awaited(right);
          const right = requiredField(node, 'right');
          return regroup(right, this.convertExpression(right));
        }
        return {
          kind: 'binary',
          operator: operatorNode.type,
          left: this.convertExpression(requiredField(node, 'left')),
          right: this.convertExpression(requiredField(node, 'right')),
          operatorRow: operatorNode.startPosition.row,
          ...position,
        };
      }
      case 'assignment_expression': {
        return this.convertAssignment(node);
      }
      case 'conditional_expression': {
        return {
          kind: 'conditional',
          condition: this.convertExpression(requiredField(node, 'condition')),
          whenTrue: this.convertExpression(requiredField(node, 'consequence')),
          whenFalse: this.convertExpression(requiredField(node, 'alternative')),
          ...position,
        };
      }
      case 'cast_expression': {
        return {
          kind: 'cast',
          type: this.convertType(requiredField(node, 'type')),
          operand: this.convertExpression(requiredField(node, 'value')),
          ...position,
        };
      }
      case 'as_expression': {
        return {
          kind: 'as',
          operand: this.convertExpression(requiredField(node, 'left')),
          type: this.convertType(requiredField(node, 'right')),
          ...position,
        };
      }
      case 'is_pattern_expression': {
        return {
          kind: 'is',
          operand: this.convertExpression(requiredField(node, 'expression')),
          pattern: this.convertPattern(requiredField(node, 'pattern')),
          ...position,
        };
      }
      default: {
        return undefined;
      }
    }
  }

  // code-gauge-allow functionNcss -- One case per kind of syntax or value that the function handles.
  // code-gauge-allow functionCognitiveComplexity -- Each branch handles one case of the C# rule that the function applies.
  private convertOtherExpression(node: Node): Expression {
    const position = positionOf(node);
    switch (node.type) {
      case 'lambda_expression': {
        return this.convertLambda(node);
      }
      case 'anonymous_method_expression': {
        return this.convertAnonymousMethod(node);
      }
      case 'await_expression': {
        return {
          kind: 'await',
          operand: this.convertExpression(namedChildren(node)[0]),
          ...(inUnsafeContext(node) ? { awaitsUnsafely: true as const } : {}),
          ...position,
        };
      }
      case 'typeof_expression': {
        return { kind: 'typeof', type: this.convertType(requiredField(node, 'type')), ...position };
      }
      case 'sizeof_expression': {
        return {
          kind: 'sizeof',
          type: this.convertType(requiredField(node, 'type')),
          isUnsafe: inUnsafeContext(node),
          ...position,
        };
      }
      case 'range_expression': {
        const dots = childrenOf(node).findIndex((child) => child.type === '..');
        const end = (children: Node[]): Expression | undefined => {
          const expression = children.find((child) => child.isNamed && child.type !== 'comment');
          return expression && this.convertExpression(expression);
        };
        const children = childrenOf(node);
        return {
          kind: 'range',
          start: end(children.slice(0, dots)),
          end: end(children.slice(dots + 1)),
          ...position,
        };
      }
      case 'checked_expression': {
        return {
          kind: 'checked',
          isChecked: hasToken(node, 'checked'),
          operand: this.convertExpression(namedChildren(node)[0]),
          ...position,
        };
      }
      case 'switch_expression': {
        return this.convertSwitchExpression(node);
      }
      case 'throw_expression': {
        const [value] = namedChildren(node);
        return { kind: 'throw', value: this.convertExpression(value), ...position };
      }
      case 'query_expression': {
        return { kind: 'query', clauses: this.convertQuery(node), ...position };
      }
      case 'stackalloc_expression':
      case 'implicit_stackalloc_expression': {
        const arrayType = field(node, 'type');
        const rank = arrayType ? field(arrayType, 'rank') : undefined;
        const lengthNode = rank ? namedChildren(rank)[0] : undefined;
        const initializer = namedChildren(node).find((child) => child.type === 'initializer_expression');
        const row = node.startPosition.row;
        if (rank?.text.includes(','))
          throw new CompileError([{ row, message: 'CS1575: stackalloc の式は型の後に角かっこ [] が必要です' }]);
        if (arrayType && !lengthNode && !initializer)
          throw new CompileError([
            { row, message: 'CS1586: 配列を作成するには、配列のサイズまたは配列の初期化子を指定する必要があります' },
          ]);
        return {
          kind: 'stackalloc',
          elementType: arrayType ? this.convertType(requiredField(arrayType, 'type')) : undefined,
          count: lengthNode ? this.convertExpression(lengthNode) : undefined,
          initializer: initializer
            ? namedChildren(initializer).map((value) => this.convertExpression(value))
            : undefined,
          isUnsafe: inUnsafeContext(node),
          ...position,
        };
      }
      case 'ref_expression': {
        const [operand] = namedChildren(node);
        return {
          kind: 'refExpression',
          operand: this.convertExpression(operand),
          operandText: this.expressionText(operand),
          ...position,
        };
      }
      case 'makeref_expression':
      case 'reftype_expression': {
        const [operand] = namedChildren(node);
        const kind = node.type === 'makeref_expression' ? 'makeRef' : 'refType';
        return { kind, operand: this.convertExpression(operand), ...position };
      }
      case 'refvalue_expression': {
        return {
          kind: 'refValue',
          operand: this.convertExpression(requiredField(node, 'value')),
          type: this.convertType(requiredField(node, 'type')),
          ...position,
        };
      }
      default: {
        throw new CompileError([{ row: node.startPosition.row, message: 'CS1733: 式が必要です' }]);
      }
    }
  }

  private convertAssignment(node: Node): Expression {
    const position = positionOf(node);
    const expression = this.extendAccess(requiredField(node, 'left'), (target) => ({
      kind: 'assign',
      operator: requiredField(node, 'operator').text,
      target,
      value: this.convertExpression(requiredField(node, 'right')),
      ...position,
    }));
    const parent = node.parent;
    if (
      expression.kind === 'assign' &&
      parent &&
      ['prefix_unary_expression', 'binary_expression', 'cast_expression'].includes(parent.type)
    )
      throw new CompileError([
        {
          row: parent.startPosition.row,
          message: 'CS0131: 代入式の左辺には変数、プロパティ、またはインデクサーを指定してください',
        },
      ]);
    return expression;
  }

  private convertConditionalBinding(node: Node): Expression {
    const position = positionOf(node);
    const target: Expression = { kind: 'conditionalReceiver', ...position };
    if (node.type === 'member_binding_expression')
      return this.memberAccess(target, requiredField(node, 'name'), position);
    return { kind: 'elementAccess', target, args: this.convertArguments(node), ...position };
  }

  private extendAccess(node: Node, extend: (target: Expression) => Expression): Expression {
    const target = this.convertExpression(node);
    if (node.type === 'parenthesized_expression' || target.kind !== 'conditionalAccess') return extend(target);
    let inner = target;
    while (inner.access.kind === 'conditionalAccess') inner = inner.access;
    const { row, column } = inner.access;
    inner.access = { ...extend(inner.access), row, column };
    return target;
  }

  private memberAccess(target: Expression, nameNode: Node, position: ReturnType<typeof positionOf>): Expression {
    const [name, typeArgs] =
      nameNode.type === 'generic_name' ? this.genericParts(nameNode) : [identifierText(nameNode), undefined];
    return {
      kind: 'memberAccess',
      target,
      name,
      typeArgs,
      ...(nameNode.type === 'generic_name' ? unboundArityOf(nameNode) : {}),
      nameRow: nameNode.startPosition.row,
      ...(inUnsafeContext(nameNode) ? { isUnsafe: true as const } : {}),
      ...position,
    };
  }

  private convertPrefixUnary(node: Node): Expression {
    const position = positionOf(node);
    const [operand] = namedChildren(node);
    const operator = childrenOf(node)[0].type;
    switch (operator) {
      case '++':
      case '--': {
        return { kind: 'increment', operator, prefix: true, operand: this.convertExpression(operand), ...position };
      }
      case '-':
      case '+':
      case '!':
      case '~': {
        return { kind: 'unary', operator, operand: this.convertExpression(operand), ...position };
      }
      case '^': {
        return { kind: 'fromEnd', operand: this.convertExpression(operand), ...position };
      }
      case '&':
      case '*': {
        return {
          kind: operator === '&' ? 'addressOf' : 'deref',
          operand: this.convertExpression(operand),
          isUnsafe: inUnsafeContext(node),
          ...position,
        };
      }
      default: {
        throw new CompileError([{ row: node.startPosition.row, message: 'CS1733: 式が必要です' }]);
      }
    }
  }

  protected convertArguments(node: Node): Argument[] {
    return namedChildren(node).map((arg) => this.convertArgument(arg));
  }

  protected convertArgument(node: Node): Argument {
    if (node.type !== 'argument') {
      return {
        name: undefined,
        modifier: undefined,
        value: this.convertExpression(node),
        text: this.sourceText(node),
        ...positionOf(node),
      };
    }
    const nameNode = field(node, 'name');
    const valueNode = namedChildren(node).find((child) => !sameNode(child, nameNode)) as Node;
    // In `(a,)` the missing _identifier_token is hidden, so the tuple reaches conversion with an empty identifier.
    if (valueNode.startIndex === valueNode.endIndex)
      throw new CompileError([
        { row: valueNode.startPosition.row, message: `CS1525: '${node.nextSibling?.text ?? ')'}' は無効です` },
      ]);
    const modifier = (['ref', 'out', 'in'] as const).find((token) => hasToken(node, token));
    return {
      name: identifierText(nameNode),
      modifier,
      value: this.convertExpression(valueNode),
      text: this.expressionText(valueNode),
      ...positionOf(node),
    };
  }

  /** An expression's source text as `[CallerArgumentExpression]` gives it, without the parentheses around it. */
  private expressionText(node: Node): string {
    let inner = node;
    while (inner.type === 'parenthesized_expression') inner = namedChildren(inner)[0];
    return this.sourceText(inner);
  }

  private sourceText(node: Node): string {
    const text = this.source.slice(node.startIndex, node.endIndex);
    const inserted = this.inserted;
    return inserted
      ? text.replaceAll(/[()]/g, (token, offset: number) => (inserted.has(node.startIndex + offset) ? '' : token))
      : text;
  }

  private convertArrayCreation(node: Node): Expression {
    const typeNode = requiredField(node, 'type');
    // The grammar nests `int[2][]` as an array of `int[2]`, while C# makes it an array of 2 `int[]`: the first rank
    // in the source is the created array's, and the later ranks make up its element type.
    const ranks: Node[] = [];
    let base = typeNode;
    while (base.type === 'array_type') {
      ranks.unshift(requiredField(base, 'rank'));
      base = requiredField(base, 'type');
    }
    const [rank, ...elementRanks] = ranks;
    const sizeNodes = namedChildren(rank);
    const rankCount = rankOf(rank);
    const sizes: (Expression | undefined)[] =
      sizeNodes.length > 0 ? sizeNodes.map((size) => this.convertExpression(size)) : Array.from({ length: rankCount });
    let elementType = this.convertType(base);
    for (const inner of elementRanks.toReversed()) {
      if (namedChildren(inner).length > 0) {
        throw new CompileError([
          { row: inner.startPosition.row, message: "CS0178: 無効な次元指定子です: ',' または ']' を指定してください" },
        ]);
      }
      elementType = { kind: 'arrayType', element: elementType, rank: rankOf(inner), ...positionOf(inner) };
    }
    const initializerNode = namedChildren(node).find((child) => child.type === 'initializer_expression');
    return {
      kind: 'newArray',
      type: { kind: 'arrayType', element: elementType, rank: rankCount, ...positionOf(typeNode) },
      sizes,
      initializer: initializerNode ? this.convertArrayInitializer(initializerNode) : undefined,
      ...positionOf(node),
    };
  }

  protected convertArrayInitializer(node: Node): ArrayInitializer {
    const elements = namedChildren(node).map((element) =>
      element.type === 'initializer_expression'
        ? this.convertArrayInitializer(element)
        : this.convertExpression(element)
    );
    return { kind: 'arrayInitializer', elements, ...positionOf(node) };
  }

  /** An object or collection initializer, told apart by whether its elements assign members. */
  private convertInitializer(node: Node): Initializer {
    const elements = namedChildren(node);
    // Empty braces initialize no member, which C# reads as an object initializer, so any type takes them.
    const isObject =
      elements.length === 0 ||
      elements.some(
        (element) =>
          element.type === 'assignment_expression' &&
          ['identifier', 'element_binding_expression'].includes(requiredField(element, 'left').type)
      );
    if (!isObject) {
      return {
        kind: 'collectionInitializer',
        elements: elements.map((element) =>
          element.type === 'initializer_expression'
            ? {
                kind: 'arrayInitializer',
                elements: namedChildren(element).map((item) => this.convertExpression(item)),
                ...positionOf(element),
              }
            : this.convertExpression(element)
        ),
        ...positionOf(node),
      };
    }
    return {
      kind: 'objectInitializer',
      members: elements.map((element) => this.convertMemberInitializer(element)),
      ...positionOf(node),
    };
  }

  private convertMemberInitializer(node: Node): MemberInitializer {
    if (node.type !== 'assignment_expression' || requiredField(node, 'operator').text !== '=') {
      throw new CompileError([{ row: node.startPosition.row, message: 'CS0747: 初期化子のメンバー宣言子が無効です' }]);
    }
    const left = requiredField(node, 'left');
    const right = requiredField(node, 'right');
    const value =
      right.type === 'initializer_expression' ? this.convertInitializer(right) : this.convertExpression(right);
    if (left.type === 'identifier')
      return { kind: 'memberAssign', name: identifierText(left), value, ...positionOf(node) };
    if (left.type === 'element_binding_expression') {
      return {
        kind: 'indexAssign',
        args: namedChildren(left).map((arg) => this.convertArgument(arg)),
        value,
        ...positionOf(node),
      };
    }
    throw new CompileError([{ row: node.startPosition.row, message: 'CS0747: 初期化子のメンバー宣言子が無効です' }]);
  }

  private convertWithMembers(node: Node): MemberInitializer[] {
    const members: MemberInitializer[] = [];
    const parts = namedChildren(node);
    for (let index = 0; index + 1 < parts.length; index += 2) {
      const value = this.convertExpression(parts[index + 1]);
      members.push({ kind: 'memberAssign', name: identifierText(parts[index]), value, ...positionOf(parts[index]) });
    }
    return members;
  }

  private convertCollectionElement(node: Node): CollectionElement {
    if (node.type === 'argument') {
      const { name, modifier, value } = this.convertArgument(node);
      if (name || modifier) throw new CompileError([{ row: node.startPosition.row, message: 'CS1733: 式が必要です' }]);
      return { spread: false, value, ...positionOf(node) };
    }
    const [element] = namedChildren(node);
    const value = element && namedChildren(element)[0];
    if (!value || (element.type !== 'expression_element' && element.type !== 'spread_element'))
      throw new CompileError([{ row: node.startPosition.row, message: 'CS1733: 式が必要です' }]);
    return { spread: element.type === 'spread_element', value: this.convertExpression(value), ...positionOf(node) };
  }

  private convertAnonymousMembers(node: Node): { name: string | undefined; value: Expression }[] {
    const members: { name: string | undefined; value: Expression }[] = [];
    const children = childrenOf(node).slice(1);
    for (let index = 0; index < children.length; index++) {
      const child = children[index];
      if (!child.isNamed) continue;
      if (children[index + 1]?.type === '=') {
        members.push({ name: identifierText(child), value: this.convertExpression(children[index + 2]) });
        index += 2;
      } else {
        members.push({ name: undefined, value: this.convertExpression(child) });
      }
    }
    return members;
  }

  private convertAnonymousMethod(node: Node): Expression {
    const modifiers = new Set(
      namedChildren(node)
        .filter((child) => child.type === 'modifier')
        .map((child) => child.text)
    );
    const parametersNode = field(node, 'parameters');
    const body = namedChildren(node).find((child) => child.type === 'block') as Node;
    const parameters = parametersNode ? this.convertLambdaParameters(parametersNode) : [];
    // An anonymous method's parameters take no `params`, unlike a lambda's (C# 12).
    const params = parameters.find((parameter) => parameter.isParams);
    if (params)
      throw new CompileError([{ row: params.row, message: 'CS1670: params はこのコンテキストでは有効ではありません' }]);
    return {
      kind: 'lambda',
      parameters,
      body: this.convertBlockNode(body),
      isStatic: modifiers.has('static'),
      returnType: undefined,
      isAnonymousMethod: true,
      ...(modifiers.has('async') ? { isAsync: true as const } : {}),
      ...(parametersNode ? {} : { omitsParameters: true as const }),
      ...positionOf(node),
    };
  }

  private convertLambdaParameters(node: Node): LambdaParameter[] {
    const parameters: LambdaParameter[] = [];
    const children = childrenOf(node);
    for (let index = 0; index < children.length; index++) {
      const child = children[index];
      if (child.type === 'parameter') parameters.push(this.convertLambdaParameter(child));
      else if (child.type === 'params') {
        // The grammar keeps a `params` parameter's parts directly in the list.
        const typeNode = children[index + 1];
        const nameNode = children[index + 2];
        parameters.push({
          name: this.declaredName(nameNode),
          type: this.convertType(typeNode),
          modifier: undefined,
          isParams: true,
          ...positionOf(nameNode),
        });
        index += 2;
      }
    }
    return parameters;
  }

  private convertLambdaParameter(parameter: Node): LambdaParameter {
    const typeNode = field(parameter, 'type');
    const nameNode = requiredField(parameter, 'name');
    const modifiers = namedChildren(parameter).filter((child) => child.type === 'modifier');
    const defaultNode = namedChildren(parameter).find(
      (child) =>
        !sameNode(child, typeNode) &&
        !sameNode(child, nameNode) &&
        child.type !== 'modifier' &&
        child.type !== 'attribute_list'
    );
    const written = this.lambdaParameterModifiers(parameter, modifiers);
    return {
      ...written,
      name: this.declaredName(nameNode),
      type: typeNode ? this.convertType(typeNode) : undefined,
      ...(typeNode?.type === 'scoped_type' ? { isScoped: true as const } : {}),
      ...(defaultNode ? { defaultValue: this.convertExpression(defaultNode) } : {}),
    };
  }

  /** A lambda parameter's position and what its modifiers say. */
  private lambdaParameterModifiers(
    parameter: Node,
    modifiers: Node[]
  ): Pick<LambdaParameter, 'modifier' | 'isRefReadonly' | 'isScoped' | 'row' | 'column'> {
    let modifier: LambdaParameter['modifier'];
    let isScoped = false;
    let isRefReadonly = false;
    for (const child of modifiers) {
      if (child.text === 'scoped') isScoped = true;
      else if (['ref', 'out', 'in'].includes(child.text)) modifier = child.text as LambdaParameter['modifier'];
      else if (child.text === 'readonly' && modifier === 'ref') isRefReadonly = true;
      else if (child.text === 'this')
        throw new CompileError([
          { row: child.startPosition.row, message: "CS1041: 識別子が必要です。'this' はキーワードです" },
        ]);
      else unsupported(parameter, `ラムダ式の引数の \`${child.text}\``);
    }
    return {
      // A `ref readonly` parameter is passed by reference and read only, as an `in` parameter is.
      modifier: isRefReadonly ? 'in' : modifier,
      ...(isRefReadonly ? { isRefReadonly: true as const } : {}),
      ...(isScoped ? { isScoped: true as const } : {}),
      ...positionOf(parameter),
    };
  }

  private convertLambda(node: Node): Expression {
    const modifiers = new Set(
      childrenOf(node)
        .filter((child) => child.type === 'modifier')
        .map((child) => child.text)
    );
    const parameters: LambdaParameter[] = [];
    // The grammar keeps the modifiers of implicitly typed parameters (C# 14), as `(ref a, out b)`, beside them.
    let written: Node[] = [];
    for (const parameterNode of fieldChildren(node, 'parameters')) {
      if (parameterNode.type === 'modifier') written.push(parameterNode);
      else if (parameterNode.type === 'implicit_parameter') {
        parameters.push({
          ...this.lambdaParameterModifiers(parameterNode, written),
          name: this.declaredName(parameterNode),
          type: undefined,
        });
        written = [];
      } else if (parameterNode.type === 'parameter_list') {
        parameters.push(...this.convertLambdaParameters(parameterNode));
      }
    }
    const hasAttributes = childrenOf(node).some((child) => child.type === 'attribute_list');
    if (hasAttributes && !fieldChildren(node, 'parameters').some((part) => part.type === 'parameter_list'))
      throw new CompileError([
        {
          row: parameters[0]?.row ?? node.startPosition.row,
          message: 'CS8916: ラムダ式での属性には、かっこで囲まれたパラメーター リストが必要です。',
        },
      ]);
    const mixed = parameters.find((parameter) => (parameter.type === undefined) !== (parameters[0].type === undefined));
    if (mixed) {
      throw new CompileError([
        {
          row: mixed.row,
          message:
            'CS0748: ラムダ パラメーターの使用方法に一貫性がありません。パラメーター型はすべて明示的であるか、またはすべて暗黙的である必要があります',
        },
      ]);
    }
    const bodyNode = requiredField(node, 'body');
    const returnTypeNode = field(node, 'type');
    return {
      kind: 'lambda',
      ...this.attributed(node),
      parameters,
      body: bodyNode.type === 'block' ? this.convertBlockNode(bodyNode) : this.convertExpression(bodyNode),
      isStatic: modifiers.has('static'),
      returnType: returnTypeNode ? this.convertType(returnTypeNode) : undefined,
      ...(modifiers.has('async') ? { isAsync: true as const } : {}),
      ...positionOf(node),
    };
  }

  private convertSwitchExpression(node: Node): Expression {
    const [valueNode, ...armNodes] = namedChildren(node);
    const arms = armNodes.map((arm) => {
      const parts = namedChildren(arm);
      const patternNode = parts[0];
      const guardNode = parts.find((part) => part.type === 'when_clause');
      const valuePart = parts.at(-1) as Node;
      return {
        pattern: this.convertPattern(patternNode),
        guard: guardNode ? this.convertExpression(namedChildren(guardNode)[0]) : undefined,
        value: this.convertExpression(valuePart),
        ...positionOf(arm),
      };
    });
    return { kind: 'switch', value: this.convertExpression(valueNode), arms, ...positionOf(node) };
  }

  // code-gauge-allow functionNcss -- One case per query clause.
  private convertQuery(node: Node): QueryClause[] {
    const clauses: QueryClause[] = [];
    const children = childrenOf(node);
    for (let index = 0; index < children.length; index++) {
      const child = children[index];
      const position = positionOf(child);
      const parts = namedChildren(child);
      switch (child.type) {
        case 'from_clause': {
          const typeNode = field(child, 'type');
          const nameNode = requiredField(child, 'name');
          const source = parts.find((part) => !sameNode(part, nameNode) && !sameNode(part, typeNode)) as Node;
          clauses.push({
            kind: 'from',
            name: identifierText(nameNode),
            type: typeNode ? this.convertType(typeNode) : undefined,
            source: this.convertExpression(source),
            ...position,
          });
          break;
        }
        case 'let_clause': {
          clauses.push({
            kind: 'let',
            name: identifierText(parts[0]),
            value: this.convertExpression(parts[1]),
            ...position,
          });
          break;
        }
        case 'where_clause': {
          clauses.push({ kind: 'where', condition: this.convertExpression(parts[0]), ...position });
          break;
        }
        case 'join_clause': {
          clauses.push(this.convertJoin(child));
          break;
        }
        case 'order_by_clause': {
          clauses.push({ kind: 'orderby', orderings: this.convertOrderings(child), ...position });
          break;
        }
        case 'select_clause': {
          clauses.push({ kind: 'select', value: this.convertExpression(parts[0]), ...position });
          break;
        }
        case 'group_clause': {
          clauses.push({
            kind: 'group',
            value: this.convertExpression(parts[0]),
            key: this.convertExpression(parts[1]),
            ...position,
          });
          break;
        }
        case 'into': {
          const nameNode = children[index + 1];
          clauses.push({ kind: 'into', name: identifierText(nameNode), ...positionOf(nameNode) });
          index++;
          break;
        }
        default: {
          if (child.type === 'identifier') break;
          throw new CompileError([
            { row: child.startPosition.row, message: 'クエリ本体の終わりは select 句か group 句でなければなりません' },
          ]);
        }
      }
    }
    return clauses;
  }

  private convertJoin(node: Node): QueryClause {
    const typeNode = field(node, 'type');
    const parts = namedChildren(node).filter((part) => !sameNode(part, typeNode));
    const intoNode = parts.find((part) => part.type === 'join_into_clause');
    const [nameNode, source, outerKey, innerKey] = parts.filter((part) => !sameNode(part, intoNode));
    return {
      kind: 'join',
      name: identifierText(nameNode),
      type: typeNode ? this.convertType(typeNode) : undefined,
      source: this.convertExpression(source),
      outerKey: this.convertExpression(outerKey),
      innerKey: this.convertExpression(innerKey),
      into: intoNode ? identifierText(namedChildren(intoNode)[0]) : undefined,
      ...positionOf(node),
    };
  }

  private convertOrderings(node: Node): { key: Expression; descending: boolean }[] {
    const orderings: { key: Expression; descending: boolean }[] = [];
    for (const child of childrenOf(node).slice(1)) {
      if (child.isNamed) orderings.push({ key: this.convertExpression(child), descending: false });
      else if (child.type === 'descending') (orderings.at(-1) as { descending: boolean }).descending = true;
    }
    return orderings;
  }

  // code-gauge-allow functionNcss -- One case per kind of pattern node in the grammar.
  convertPattern(node: Node): Pattern {
    const position = positionOf(node);
    const parts = namedChildren(node);
    switch (node.type) {
      case 'constant_pattern': {
        return { kind: 'constantPattern', value: this.convertExpression(parts[0]), ...position };
      }
      case 'declaration_pattern': {
        const typeNode = requiredField(node, 'type');
        const nameNode = field(node, 'name');
        const designation: Designation = nameNode
          ? { kind: 'single', name: identifierText(nameNode), ...positionOf(nameNode) }
          : { kind: 'discard', ...position };
        if (typeNode.type === 'implicit_type') return { kind: 'varPattern', designation, ...position };
        return { kind: 'declarationPattern', type: this.convertType(typeNode), designation, ...position };
      }
      case 'type_pattern': {
        return { kind: 'typePattern', type: this.convertType(requiredField(node, 'type')), ...position };
      }
      case 'var_pattern': {
        return { kind: 'varPattern', designation: this.convertDesignation(parts[0], true), ...position };
      }
      case 'discard': {
        return { kind: 'discardPattern', ...position };
      }
      case 'relational_pattern': {
        const operator = childrenOf(node)[0].type as '<' | '<=' | '>' | '>=';
        return { kind: 'relationalPattern', operator, value: this.convertExpression(parts[0]), ...position };
      }
      case 'negated_pattern': {
        return this.negatedPattern(parts[0], position);
      }
      case 'and_pattern':
      case 'or_pattern': {
        return {
          kind: node.type === 'and_pattern' ? 'andPattern' : 'orPattern',
          left: this.convertPattern(requiredField(node, 'left')),
          right: this.convertPattern(requiredField(node, 'right')),
          ...position,
        };
      }
      case 'parenthesized_pattern': {
        return this.convertPattern(parts[0]);
      }
      case 'recursive_pattern': {
        return this.convertRecursivePattern(node);
      }
      case 'list_pattern': {
        const nameNode = field(node, 'name');
        return {
          kind: 'listPattern',
          elements: parts.filter((part) => !sameNode(part, nameNode)).map((part) => this.convertPattern(part)),
          designation: nameNode
            ? { kind: 'single', name: identifierText(nameNode), ...positionOf(nameNode) }
            : undefined,
          ...position,
        };
      }
      case 'slice_pattern': {
        if (parts[0]) return unsupported(node, 'スライス パターンに続くパターン（`.. var rest`）');
        return { kind: 'slicePattern', ...position };
      }
      default: {
        // An expression in a pattern position, such as a constant without the constant_pattern wrapper.
        return { kind: 'constantPattern', value: this.convertExpression(node), ...position };
      }
    }
  }

  /**
   * `not` applied to a pattern. The grammar lets `not` take a whole `and` or `or` chain, as `not (a and b)`, where C#
   * binds `not` tighter than both, as `(not a) and b`, so the negation moves to the chain's leftmost operand.
   */
  private negatedPattern(operand: Node, position: Position): Pattern {
    if (operand.type === 'and_pattern' || operand.type === 'or_pattern') {
      return {
        kind: operand.type === 'and_pattern' ? 'andPattern' : 'orPattern',
        left: this.negatedPattern(requiredField(operand, 'left'), position),
        right: this.convertPattern(requiredField(operand, 'right')),
        ...positionOf(operand),
      };
    }
    return { kind: 'notPattern', pattern: this.convertPattern(operand), ...position };
  }

  private convertRecursivePattern(node: Node): Pattern {
    const typeNode = field(node, 'type');
    const nameNode = field(node, 'name');
    let positional: Subpattern[] | undefined;
    let properties: Subpattern[] | undefined;
    for (const child of namedChildren(node)) {
      if (child.type === 'positional_pattern_clause')
        positional = namedChildren(child).map((sub) => this.convertSubpattern(sub, false));
      if (child.type === 'property_pattern_clause')
        properties = namedChildren(child).map((sub) => this.convertSubpattern(sub, true));
    }
    return {
      kind: 'recursivePattern',
      type: typeNode ? this.convertType(typeNode) : undefined,
      positional,
      properties,
      designation: nameNode ? { kind: 'single', name: identifierText(nameNode), ...positionOf(nameNode) } : undefined,
      ...positionOf(node),
    };
  }

  private convertSubpattern(node: Node, isProperty: boolean): Subpattern {
    const parts = namedChildren(node);
    const patternNode = parts.at(-1) as Node;
    if (parts.length === 1) {
      if (isProperty)
        throw new CompileError([
          {
            row: node.startPosition.row,
            message:
              "プロパティのサブパターンには、照合するプロパティまたはフィールドへの参照が必要です。例: '{ Name: x }'",
          },
        ]);
      return { names: undefined, pattern: this.convertPattern(patternNode), ...positionOf(node) };
    }
    const names = parts[0].text.split('.').map((name) => withoutVerbatimPrefix(name.trim()));
    return { names, pattern: this.convertPattern(patternNode), ...positionOf(node) };
  }

  /**
   * The name a local or parameter declares, which in a property accessor may not be `field`, the keyword there (C# 14),
   * though `@field` may.
   */
  protected declaredName(node: Node): string {
    if (node.text === 'field' && this.fieldKeywordUses !== undefined) throw fieldKeywordNamed(node.startPosition.row);
    return identifierText(node);
  }

  /** A deconstruction's variables, or with `isPattern` a `var` pattern's, whose names Roslyn does not check for `field`. */
  protected convertDesignation(node: Node, isPattern = false): Designation {
    const position = positionOf(node);
    if (node.type === 'identifier')
      return { kind: 'single', name: isPattern ? identifierText(node) : this.declaredName(node), ...position };
    if (node.type === 'discard') return { kind: 'discard', ...position };
    if (node.type === 'parenthesized_variable_designation' || node.type === 'tuple_pattern') {
      return {
        kind: 'parenthesized',
        elements: namedChildren(node).map((child) => this.convertDesignation(child, isPattern)),
        ...position,
      };
    }
    throw new CompileError([{ row: node.startPosition.row, message: 'CS1001: 識別子がありません' }]);
  }

  // code-gauge-allow functionNcss -- One case per kind of literal.
  // code-gauge-allow functionCognitiveComplexity -- Each branch handles one case of the C# rule that the function applies.
  convertLiteral(node: Node): LiteralValue {
    switch (node.type) {
      case 'integer_literal': {
        return parseIntegerLiteral(node);
      }
      case 'real_literal': {
        const match = /^(.*?)([fFdDmM])?$/s.exec(node.text) as RegExpExecArray;
        return {
          type: 'real',
          text: match[1].replaceAll('_', ''),
          suffix: (match[2]?.toLowerCase() ?? '') as '' | 'f' | 'd' | 'm',
        };
      }
      case 'character_literal': {
        const [content] = namedChildren(node);
        const text = content.type === 'escape_sequence' ? unescape(content, content.text) : content.text;
        if (text.length !== 1)
          throw new CompileError([{ row: node.startPosition.row, message: 'CS1012: 文字リテラルに文字が多すぎます' }]);
        return { type: 'char', value: text.charCodeAt(0) };
      }
      case 'string_literal': {
        let value = '';
        const isUtf8 = /u8$/i.test(node.text);
        for (const part of namedChildren(node)) {
          value += part.type === 'escape_sequence' ? unescape(part, part.text) : part.text;
        }
        return { type: isUtf8 ? 'utf8' : 'string', value };
      }
      case 'verbatim_string_literal': {
        const isUtf8 = /u8$/i.test(node.text);
        const text = isUtf8 ? node.text.slice(0, -2) : node.text;
        return { type: isUtf8 ? 'utf8' : 'string', value: text.slice(2, -1).replaceAll('""', '"') };
      }
      case 'raw_string_literal': {
        const isUtf8 = /u8$/i.test(node.text);
        const text = isUtf8 ? node.text.slice(0, -2) : node.text;
        return { type: isUtf8 ? 'utf8' : 'string', value: rawStringValue(node, text) };
      }
      case 'boolean_literal': {
        return { type: 'bool', value: node.text === 'true' };
      }
      default: {
        return { type: 'null' };
      }
    }
  }

  private convertInterpolated(node: Node): InterpolationPart[] {
    const start = namedChildren(node).find((part) => part.type === 'interpolation_start')?.text ?? '$';
    const isVerbatim = start.includes('@');
    const dollarCount = (start.match(/\$/g) ?? []).length;
    const quoteChildren = childrenOf(node).filter((part) => part.type === '"' || part.type === 'interpolation_quote');
    const isRaw = quoteChildren.some((part) => part.text.startsWith('"""')) || dollarCount > 1;
    const parts: InterpolationPart[] = [];
    for (const part of namedChildren(node)) {
      if (part.type === 'string_content') {
        let text = part.text;
        if (!isRaw) text = text.replaceAll('{{', '{').replaceAll('}}', '}');
        if (isVerbatim) text = text.replaceAll('""', '"');
        parts.push({ text });
      } else if (part.type === 'escape_sequence') {
        parts.push({ text: unescape(part, part.text) });
      } else if (part.type === 'interpolation') {
        parts.push({ hole: this.convertInterpolation(part, !isVerbatim && !isRaw) });
      }
    }
    if (isRaw) return dedentRawParts(node, parts);
    return parts;
  }

  /** @param hasEscapes Whether the string reads escape sequences, which then apply to a hole's format too. */
  private convertInterpolation(node: Node, hasEscapes: boolean): NonNullable<InterpolationPart['hole']> {
    let expression: Expression | undefined;
    let alignment: Expression | undefined;
    let format: string | undefined;
    for (const part of namedChildren(node)) {
      if (part.type === 'interpolation_alignment_clause') alignment = this.convertExpression(namedChildren(part)[0]);
      else if (part.type === 'interpolation_format_clause') {
        format = part.text.slice(1);
        // The grammar marks an empty format as an error it hides, so the converter reports Roslyn's error for it.
        if (format === '')
          throw new CompileError([{ row: part.startPosition.row, message: 'CS8089: 書式指定子が空です。' }]);
        if (hasEscapes)
          format = format.replaceAll(/\\(u[\dA-Fa-f]{4}|U[\dA-Fa-f]{8}|x[\dA-Fa-f]{1,4}|.)/g, (escape) =>
            unescape(part, escape)
          );
      } else if (part.type !== 'interpolation_brace') expression = this.convertExpression(part);
    }
    if (!expression) throw new CompileError([{ row: node.startPosition.row, message: 'CS1733: 式が必要です' }]);
    return { expression, alignment, format };
  }
}

function rankOf(rank: Node): number {
  return childrenOf(rank).filter((child) => child.type === ',').length + 1;
}

function parseIntegerLiteral(node: Node): LiteralValue {
  const text = node.text;
  const match = /^(0[xX][\dA-Fa-f_]+|0[bB][01_]+|[\d_]+)([uUlL]*)$/.exec(text);
  if (!match) throw new CompileError([{ row: node.startPosition.row, message: 'CS1021: 整数定数が大きすぎます' }]);
  const digits = match[1].replaceAll('_', '');
  const value = BigInt(digits);
  const suffixText = match[2].toLowerCase();
  const suffix = suffixText === '' ? '' : suffixText === 'u' ? 'u' : suffixText === 'l' ? 'l' : 'ul';
  return { type: 'int', value, suffix, text };
}

/** The value of a raw string literal, whose lines lose the indentation of its closing quotes. */
function rawStringValue(node: Node, text: string): string {
  const quotes = /^"+/.exec(text)?.[0] ?? '"""';
  const inner = text.slice(quotes.length, text.length - quotes.length);
  if (!inner.includes('\n')) return inner;
  return dedentRaw(node, inner);
}

/**
 * The one dedenting of a multi-line raw string, plain or interpolated: the opening and closing lines are dropped, every
 * line loses the closing delimiter's indentation, a whitespace-only line may be shorter, and the line breaks stay as
 * the source has them, CRLF included, except the one before the closing delimiter.
 */
function dedentRaw(node: Node, inner: string): string {
  const lines = inner.split('\n');
  const last = lines.at(-1) as string;
  // Roslyn reports each error on the line it is about: the opening line, a content line, or the closing delimiter's.
  const fail = (index: number, message: string): never => {
    throw new CompileError([{ row: node.startPosition.row + index, message }]);
  };
  const delimiterMessage = 'CS9000: 生文字列リテラルの区切り記号は、独自の行に置かれる必要があります。';
  if (lines[0].trim() !== '') fail(0, delimiterMessage);
  if (!/^[ \t]*$/.test(last)) fail(lines.length - 1, delimiterMessage);
  if (lines.length === 2)
    fail(1, 'CS9002: 複数行の生文字列リテラルには、少なくとも 1 行のコンテンツが含まれている必要があります。');
  const indentation = last;
  const body = lines.slice(1, -1).map((line, index) => {
    // A whitespace-only line keeps what follows the delimiter's indentation, and may be shorter than it.
    if (line.trim() === '')
      return line.startsWith(indentation) ? line.slice(indentation.length) : line.replace(/^[ \t]*/, '');
    if (!line.startsWith(indentation))
      fail(index + 1, 'CS8999: 行の先頭が生文字列リテラルの終了行と同じ空白ではありません。');
    return line.slice(indentation.length);
  });
  // The value keeps the source's line breaks, CRLF included, except the one before the closing delimiter.
  const text = body.join('\n');
  return text.endsWith('\r') ? text.slice(0, -1) : text;
}

/** Removes the indentation of a multi-line raw interpolated string from its literal parts. */
function dedentRawParts(node: Node, parts: InterpolationPart[]): InterpolationPart[] {
  // The holes stand in the text as NUL characters, so the literal's lines dedent by the same rules as a plain raw
  // string's, with its error for a line less indented than the closing delimiter.
  const joined = parts.map((part) => part.text ?? '\0').join('');
  if (!joined.includes('\n')) return parts;
  const dedented = dedentRaw(node, joined);
  const holes = parts.filter((part) => part.hole);
  const result: InterpolationPart[] = [];
  let holeIndex = 0;
  for (const [index, piece] of dedented.split('\0').entries()) {
    if (piece !== '') result.push({ text: piece });
    if (index < holes.length) result.push(holes[holeIndex++]);
  }
  return result;
}

/** The type arguments of a qualified type's last name, or the arity of an unbound one, as `N.Dictionary<,>`. */
function unboundTypeArgs(
  nameNode: Node,
  typeArgs: TypeNode[] | undefined
): { typeArgs: TypeNode[] | undefined; unboundArity?: number } {
  const unbound = nameNode.type === 'generic_name' ? unboundArityOf(nameNode) : {};
  return unbound.unboundArity === undefined ? { typeArgs } : { typeArgs: undefined, ...unbound };
}

/** The arity of a generic name without type arguments, as `Dictionary<,>`, as a property to spread into its syntax. */
function unboundArityOf(node: Node): { unboundArity?: number } {
  const [, argsNode] = namedChildren(node);
  if (namedChildren(argsNode).length > 0) return {};
  return { unboundArity: childrenOf(argsNode).filter((child) => child.type === ',').length + 1 };
}

const FUNCTION_NODES = new Set([
  'method_declaration',
  'local_function_statement',
  'lambda_expression',
  'anonymous_method_expression',
  'constructor_declaration',
  'destructor_declaration',
  'operator_declaration',
  'conversion_operator_declaration',
  'accessor_declaration',
]);

/**
 * Whether `await` is a keyword where a node is, as Roslyn's parser decides it: in an async method or local function, in
 * top-level statements, and in any lambda or anonymous method inside one of them, which takes its context.
 */
function isInAsyncBody(node: Node): boolean {
  for (let current = node.parent; current; current = current.parent) {
    if (current.type === 'global_statement') return true;
    if (!FUNCTION_NODES.has(current.type)) continue;
    if (current.children.some((child) => child?.type === 'modifier' && child.text === 'async')) return true;
    if (current.type !== 'lambda_expression' && current.type !== 'anonymous_method_expression') return false;
  }
  return false;
}

function tokenAfter(node: Node): Node | undefined {
  let current: Node | undefined = node;
  while (current && !current.nextSibling) current = current.parent ?? undefined;
  let next = current?.nextSibling ?? undefined;
  while (next?.firstChild) next = next.firstChild;
  return next;
}
