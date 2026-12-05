import type { Node } from '@willbooster/web-tree-sitter';

import type {
  Accessor,
  Annotation,
  AssignmentOperator,
  ClassDecl,
  ClassKind,
  ClassParameterDecl,
  Declaration,
  DestructuringDecl,
  EnumEntryDecl,
  FunctionBody,
  FunctionDecl,
  Import,
  KotlinFile,
  MemberDecl,
  Modifiers,
  NamedTypeRef,
  ParameterDecl,
  PropertyDecl,
  Statement,
  SuperSpec,
  TypeAliasDecl,
  TypeParameterDecl,
  TypeRef,
} from './ast';
import { ExpressionConverter } from './convertExpression';
import {
  firstOfType,
  hasToken,
  identifierName,
  named,
  namedOfType,
  qualifiedIdentifierNames,
  required,
  rowOf,
  syntaxError,
  unavailable,
} from './convertSupport';

const NO_MODIFIERS = new Set<string>();

/**
 * Rejects a setter on the getter's line after an expression body without `;`, as kotlinc reads `get() = c set(v) {}`
 * as the getter `c set(v) {}`, an infix call of `set`.
 */
function checkAccessorsSeparated(property: Node, getter: Node, setter: Node): void {
  const [first, second] = getter.startIndex < setter.startIndex ? [getter, setter] : [setter, getter];
  if (first !== getter || !hasToken(firstOfType(getter, 'function_body') ?? getter, '=')) return;
  const between = property.text.slice(first.endIndex - property.startIndex, second.startIndex - property.startIndex);
  if (!/[\n;]/.test(between)) throw syntaxError(second, 'get と set を同じ行に書くときは、間に ; を書いてください。');
}

/** Converts tree-sitter's tree into the AST, rejecting syntax that this environment does not run. */
export class Converter extends ExpressionConverter {
  // code-gauge-allow functionNcss -- the parts of the construct this function compiles follow one another, and splitting them would only rename them.
  convertFile(root: Node): KotlinFile {
    // `dynamic` is a type of Kotlin/JS alone, which kotlinc rejects on the JVM.
    const dynamic = root.descendantsOfType('dynamic')[0];
    if (dynamic) throw syntaxError(dynamic, 'dynamic 型は Kotlin/JS でだけ使えます。');
    let packageName: string | undefined;
    const annotations: Annotation[] = [];
    const imports: Import[] = [];
    const declarations: Declaration[] = [];
    for (const child of named(root)) {
      switch (child.type) {
        case 'shebang': {
          break;
        }
        case 'file_annotation': {
          for (const entry of named(child)) annotations.push(this.convertAnnotationEntry(entry, 'file'));
          break;
        }
        case 'package_header': {
          packageName = qualifiedIdentifierNames(named(child)[0]).join('.');
          break;
        }
        case 'import': {
          imports.push(this.convertImport(child));
          break;
        }
        case 'class_declaration':
        case 'object_declaration':
        case 'function_declaration':
        case 'property_declaration':
        case 'type_alias': {
          declarations.push(this.convertDeclaration(child, true));
          break;
        }
        default: {
          throw syntaxError(child, '関数やクラス、変数の宣言の外に文は書けません。');
        }
      }
    }
    return { packageName, annotations, imports, declarations };
  }

  private convertImport(node: Node): Import {
    const parts = named(node);
    const path = qualifiedIdentifierNames(parts[0]);
    const isWildcard = hasToken(node, '*');
    const aliasNode = parts[1];
    if (aliasNode && isWildcard) throw syntaxError(aliasNode, '* の import には別名を付けられません。');
    return { row: rowOf(node), path, isWildcard, alias: aliasNode ? identifierName(aliasNode) : undefined };
  }

  private convertDeclaration(node: Node, isTopLevel: boolean): Declaration {
    switch (node.type) {
      case 'class_declaration':
      case 'object_declaration': {
        const declaration = this.convertClass(node);
        if (isTopLevel && declaration.modifiers.keywords.has('protected'))
          throw syntaxError(node, 'トップレベルのクラスや object に protected は付けられません。');
        return declaration;
      }
      case 'function_declaration': {
        return this.convertFunction(node);
      }
      case 'property_declaration': {
        const multi = firstOfType(node, 'multi_variable_declaration');
        if (!multi) return this.convertProperty(node, isTopLevel);
        if (!this.isLocal) throw syntaxError(node, '分解宣言は、関数の中の変数にだけ使えます。');
        return this.convertDestructuring(node, multi);
      }
      case 'type_alias': {
        if (this.isLocal) throw syntaxError(node, '型の別名（typealias）は、関数の中には書けません。');
        return this.convertTypeAlias(node);
      }
      default: {
        throw syntaxError(node, '書き方に誤りがあります。');
      }
    }
  }

  private convertTypeAlias(node: Node): TypeAliasDecl {
    const parts = named(node);
    const typeNode = required(parts.findLast((part) => isTypeNode(part)));
    return {
      kind: 'typeAlias',
      row: rowOf(node),
      name: identifierName(required(node.childForFieldName('type'))),
      modifiers: this.convertModifiers(firstOfType(node, 'modifiers'), 'typeAlias'),
      typeParameters: this.convertTypeParameterList(firstOfType(node, 'type_parameters')),
      type: this.convertType(typeNode),
    };
  }

  private convertTypeParameters(node: Node | undefined, constraints?: Node): TypeParameterDecl[] {
    const declared = this.convertTypeParameterList(node);
    // `where T : A` adds bounds to the type parameters it names.
    for (const constraint of constraints ? namedOfType(constraints, 'type_constraint') : []) {
      const [nameNode, typeNode] = named(constraint);
      const param = declared.find((candidate) => candidate.name === identifierName(nameNode));
      if (!param) throw syntaxError(constraint, `型引数 ${nameNode.text} がありません。`);
      param.bounds.push(this.convertType(required(typeNode)));
    }
    return declared;
  }

  // code-gauge-allow functionCognitiveComplexity -- each branch is one case of the Kotlin rule this function implements, and they read best side by side.
  private convertTypeParameterList(node: Node | undefined): TypeParameterDecl[] {
    if (!node) return [];
    return namedOfType(node, 'type_parameter').map((parameter) => {
      const parts = named(parameter);
      const modifiers = parts.find((part) => part.type === 'type_parameter_modifiers');
      const modifierNodes = modifiers ? named(modifiers) : [];
      const annotations = modifierNodes
        .filter((modifier) => modifier.type === 'annotation')
        .flatMap((annotation) => this.convertAnnotationGroup(annotation));
      const keywords = modifierNodes.filter((modifier) => modifier.type !== 'annotation').map(({ text }) => text);
      for (const keyword of new Set(keywords))
        if (keywords.indexOf(keyword) !== keywords.lastIndexOf(keyword))
          throw syntaxError(parameter, `${keyword} 修飾子が2回書かれています。`);
      if (keywords.includes('in') && keywords.includes('out'))
        throw syntaxError(parameter, '型引数に in と out は同時に書けません。');
      const bound = parts.find((part) => part.type !== 'identifier' && part.type !== 'type_parameter_modifiers');
      return {
        row: rowOf(parameter),
        name: identifierName(required(parts.find((part) => part.type === 'identifier'))),
        bounds: bound ? [this.convertType(bound)] : [],
        variance: keywords.includes('in') ? 'in' : keywords.includes('out') ? 'out' : undefined,
        isReified: keywords.includes('reified'),
        onlyInputTypes: this.isLibrary && annotations.some(({ name }) => name === 'OnlyInputTypes'),
        annotations,
      };
    });
  }

  private convertParameters(node: Node | undefined): ParameterDecl[] {
    if (!node) return [];
    const parameters: ParameterDecl[] = [];
    let modifiers: Modifiers = { keywords: NO_MODIFIERS, annotations: [] };
    for (const child of named(node)) {
      if (child.type === 'parameter_modifiers') {
        modifiers = this.convertModifiers(child, 'parameter');
        continue;
      }
      if (child.type === 'parameter') {
        const parts = named(child);
        parameters.push({
          row: rowOf(child),
          name: identifierName(parts[0]),
          type: parts[1] ? this.convertType(parts[1]) : undefined,
          defaultValue: undefined,
          modifiers,
        });
        modifiers = { keywords: NO_MODIFIERS, annotations: [] };
        continue;
      }
      // An expression after a parameter is its default value.
      const last = required(parameters.at(-1));
      last.defaultValue = this.convertExpression(child);
    }
    return parameters;
  }

  // code-gauge-allow duplicateLines -- Named and anonymous function syntax produce the same declaration fields from different grammar nodes.
  private convertFunction(node: Node): FunctionDecl {
    const parts = named(node);
    const modifiers = this.convertModifiers(firstOfType(node, 'modifiers'), 'function');
    const nameNode = required(node.childForFieldName('name'));
    const parametersNode = required(firstOfType(node, 'function_value_parameters'));
    const bodyNode = firstOfType(node, 'function_body');
    // A type before the name is the receiver of an extension function; the one after the parameters is the result.
    const typeNodes = parts.filter((part) => isTypeNode(part));
    const receiverNode = typeNodes.find((part) => part.startIndex < nameNode.startIndex);
    const returnNode = typeNodes.find((part) => part.startIndex > parametersNode.startIndex);
    const name = identifierName(nameNode);
    return {
      kind: 'function',
      row: rowOf(node),
      headerEndRow: rowOf(bodyNode ?? node),
      name,
      modifiers,
      typeParameters: this.convertTypeParameters(
        firstOfType(node, 'type_parameters'),
        firstOfType(node, 'type_constraints')
      ),
      receiver: this.convertExtensionReceiver(receiverNode),
      params: this.convertParameters(parametersNode),
      returnType: returnNode ? this.convertType(returnNode) : undefined,
      body: bodyNode ? this.convertFunctionBody(bodyNode) : undefined,
    };
  }

  private convertExtensionReceiver(node: Node | undefined): TypeRef | undefined {
    return node && { ...this.convertType(node), isExtensionReceiver: true };
  }

  private convertFunctionBody(node: Node): FunctionBody {
    const inner = named(node)[0];
    if (inner.type === 'block') return { kind: 'block', block: this.convertBody(inner, node) };
    return { kind: 'expression', expression: this.convertExpression(inner) };
  }

  /** Whether the converter is inside a function body, where declarations are local. */
  private isLocal = false;

  private withLocal<T>(isLocal: boolean, convert: () => T): T {
    const outer = this.isLocal;
    this.isLocal = isLocal;
    try {
      return convert();
    } finally {
      this.isLocal = outer;
    }
  }

  private convertProperty(node: Node, isTopLevel: boolean): PropertyDecl {
    const parts = named(node);
    const modifiers = this.convertModifiers(firstOfType(node, 'modifiers'), 'property');
    const variable = required(firstOfType(node, 'variable_declaration'));
    const declared = this.convertVariableDeclaration(variable);
    if (declared.name === undefined) throw syntaxError(variable, '_ は変数の名前に使えません。');
    if (declared.annotations) modifiers.annotations.push(...declared.annotations);
    const receiverNode = parts.find((part) => isTypeNode(part) && part.startIndex < variable.startIndex);
    const delegateNode = firstOfType(node, 'property_delegate');
    const initializerNode = parts.find(
      (part) =>
        part !== receiverNode &&
        part.startIndex > variable.startIndex &&
        !['getter', 'setter', 'property_delegate', 'modifiers', 'type_constraints'].includes(part.type)
    );
    const getterNode = firstOfType(node, 'getter');
    const setterNode = firstOfType(node, 'setter');
    if (getterNode && setterNode) checkAccessorsSeparated(node, getterNode, setterNode);
    if (!isTopLevel && this.isLocal && (getterNode || setterNode))
      throw syntaxError(node, 'ローカル変数には get・set を書けません。');
    const isVar = hasToken(node, 'var');
    if (!isVar && setterNode) throw syntaxError(setterNode, 'val には set を書けません。');
    return {
      kind: 'property',
      row: rowOf(node),
      modifiers,
      isVar,
      name: declared.name,
      type: declared.type,
      receiver: this.convertExtensionReceiver(receiverNode),
      typeParameters: this.convertTypeParameters(
        firstOfType(node, 'type_parameters'),
        firstOfType(node, 'type_constraints')
      ),
      initializer: initializerNode ? this.convertExpression(initializerNode) : undefined,
      delegate: delegateNode ? this.convertExpression(named(delegateNode)[0]) : undefined,
      getter: getterNode ? this.convertAccessor(getterNode) : undefined,
      setter: setterNode ? this.convertAccessor(setterNode) : undefined,
    };
  }

  private convertAccessor(node: Node): Accessor {
    const parts = named(node);
    const modifiersNode = firstOfType(node, 'modifiers');
    const parameterModifiers = firstOfType(node, 'parameter_modifiers');
    const parameterNode = parts.find((part) => part.type === 'identifier');
    const typeNode = parts.find((part) => isTypeNode(part));
    const bodyNode = firstOfType(node, 'function_body');
    return {
      row: rowOf(node),
      modifiers: this.convertModifiers(modifiersNode, 'accessor'),
      parameterName: parameterNode ? identifierName(parameterNode) : undefined,
      parameterAnnotations: parameterModifiers
        ? namedOfType(parameterModifiers, 'annotation').flatMap((annotation) => this.convertAnnotationGroup(annotation))
        : [],
      type: typeNode ? this.convertType(typeNode) : undefined,
      body: bodyNode ? this.withLocal(true, () => this.convertFunctionBody(bodyNode)) : undefined,
    };
  }

  private convertClass(node: Node): ClassDecl {
    const modifiersNode = firstOfType(node, 'modifiers');
    const modifiers = this.convertModifiers(
      modifiersNode,
      node.type === 'object_declaration' ? 'object' : 'class',
      node.type === 'class_declaration' && !hasToken(node, 'interface')
    );
    const classKind: ClassKind =
      node.type === 'object_declaration'
        ? 'object'
        : hasToken(node, 'interface')
          ? 'interface'
          : modifiers.keywords.has('enum')
            ? 'enum'
            : 'class';
    const invalidModifiers: string[] = [];
    if (classKind === 'enum') invalidModifiers.push('open', 'abstract', 'sealed', 'final');
    if (classKind === 'interface') invalidModifiers.push('enum', 'final');
    if (modifiers.keywords.has('value') || modifiers.keywords.has('inline'))
      invalidModifiers.push('open', 'abstract', 'sealed', 'data');
    if (modifiers.keywords.has('value')) invalidModifiers.push('inline');
    if (this.isLocal) invalidModifiers.push('final');
    const invalid = invalidModifiers.find((modifier) => modifiers.keywords.has(modifier));
    if (invalid) throw syntaxError(node, `このクラスには ${invalid} 修飾子を付けられません。`);
    const isFunInterface = classKind === 'interface' && hasToken(node, 'fun');
    if (isFunInterface && modifiers.keywords.has('sealed'))
      throw syntaxError(node, 'fun interface には sealed を付けられません。');
    const isInlineClass = modifiers.keywords.has('inline');
    if (isInlineClass && classKind !== 'class') throw syntaxError(node, 'inline は通常のクラスにだけ付けられます。');
    const primaryNode = firstOfType(node, 'primary_constructor');
    const primaryConstructor = primaryNode ? this.convertPrimaryConstructor(primaryNode) : undefined;
    if (isInlineClass || modifiers.keywords.has('value')) {
      if (primaryConstructor?.params.length !== 1 || !primaryConstructor.params[0].binding)
        throw syntaxError(node, 'value class には、プロパティを1つだけ持つコンストラクタが要ります。');
      if (primaryConstructor.params[0].binding !== 'val')
        throw syntaxError(primaryNode ?? node, 'value class のプロパティは val にしてください。');
    }
    const bodyNode = firstOfType(node, 'class_body') ?? firstOfType(node, 'enum_class_body');
    return {
      kind: 'class',
      row: rowOf(node),
      headerEndRow: bodyNode?.startPosition.row ?? node.endPosition.row,
      endRow: node.endPosition.row,
      classKind,
      name: identifierName(required(node.childForFieldName('name'))),
      isFunInterface,
      modifiers: isInlineClass ? { ...modifiers, keywords: new Set([...modifiers.keywords, 'value']) } : modifiers,
      typeParameters: this.convertTypeParameters(
        firstOfType(node, 'type_parameters'),
        firstOfType(node, 'type_constraints')
      ),
      primaryConstructor,
      supers: this.convertSupers(firstOfType(node, 'delegation_specifiers')),
      ...this.withLocal(false, () => this.convertClassBody(bodyNode)),
    };
  }

  // code-gauge-allow duplicateLines -- the copies compile the same Kotlin construct in different contexts, whose differences sit between the shared lines.
  protected convertObjectLiteral(node: Node): ClassDecl {
    const bodyNode = firstOfType(node, 'class_body');
    return {
      kind: 'class',
      row: rowOf(node),
      headerEndRow: bodyNode?.startPosition.row ?? node.endPosition.row,
      endRow: node.endPosition.row,
      classKind: 'class',
      name: '<anonymous>',
      isFunInterface: false,
      modifiers: { keywords: NO_MODIFIERS, annotations: [] },
      typeParameters: [],
      primaryConstructor: undefined,
      supers: this.convertSupers(firstOfType(node, 'delegation_specifiers')),
      ...this.withLocal(false, () => this.convertClassBody(bodyNode)),
    };
  }

  // code-gauge-allow duplicateLines -- Named and anonymous function syntax produce the same declaration fields from different grammar nodes.
  protected convertAnonymousFunction(node: Node): FunctionDecl {
    const parts = named(node);
    const context = firstOfType(node, 'context_parameters');
    if (context) throw unavailable(context, 'コンテキスト引数の宣言');
    const parametersNode = required(firstOfType(node, 'function_value_parameters'));
    const bodyNode = firstOfType(node, 'function_body');
    const typeNodes = parts.filter((part) => isTypeNode(part));
    const receiverNode = typeNodes.find((part) => part.startIndex < parametersNode.startIndex);
    const returnNode = typeNodes.find((part) => part.startIndex > parametersNode.startIndex);
    return {
      kind: 'function',
      row: rowOf(node),
      headerEndRow: rowOf(bodyNode ?? node),
      name: '',
      modifiers: { keywords: NO_MODIFIERS, annotations: [] },
      typeParameters: this.convertTypeParameters(undefined, firstOfType(node, 'type_constraints')),
      receiver: this.convertExtensionReceiver(receiverNode),
      params: this.convertParameters(parametersNode),
      returnType: returnNode ? this.convertType(returnNode) : undefined,
      body: bodyNode ? this.withLocal(true, () => this.convertFunctionBody(bodyNode)) : undefined,
    };
  }

  private convertPrimaryConstructor(node: Node): NonNullable<ClassDecl['primaryConstructor']> {
    const modifiersNode = firstOfType(node, 'modifiers');
    if (modifiersNode && !hasToken(node, 'constructor'))
      throw syntaxError(node, '主コンストラクタに修飾子を付けるときは、constructor キーワードを書いてください。');
    const parametersNode = firstOfType(node, 'class_parameters');
    const params = (parametersNode ? namedOfType(parametersNode, 'class_parameter') : []).map(
      (parameter): ClassParameterDecl => {
        const parts = named(parameter);
        const binding = hasToken(parameter, 'val') ? 'val' : hasToken(parameter, 'var') ? 'var' : undefined;
        const parameterModifiers = this.convertModifiers(
          firstOfType(parameter, 'modifiers'),
          binding ? 'classParameter' : 'parameter'
        );
        const nameNode = required(parts.find((part) => part.type === 'identifier'));
        const typeNode = parts.find((part) => isTypeNode(part));
        const defaultNode = parts.find((part) => part !== nameNode && part !== typeNode && part.type !== 'modifiers');
        return {
          row: rowOf(parameter),
          name: identifierName(nameNode),
          type: typeNode ? this.convertType(typeNode) : undefined,
          defaultValue: defaultNode ? this.convertExpression(defaultNode) : undefined,
          modifiers: parameterModifiers,
          binding,
        };
      }
    );
    return { row: rowOf(node), params, modifiers: this.convertModifiers(modifiersNode, 'constructor') };
  }

  private convertSupers(node: Node | undefined): SuperSpec[] {
    if (!node) return [];
    return namedOfType(node, 'delegation_specifier').map((specifier): SuperSpec => {
      const inner = named(specifier)[0];
      const row = rowOf(specifier);
      switch (inner.type) {
        case 'constructor_invocation': {
          const [typeNode, argumentsNode] = named(inner);
          return {
            kind: 'constructorCall',
            row,
            type: this.constructorSupertype(typeNode),
            args: namedOfType(argumentsNode, 'value_argument').map((argument) => this.convertArgument(argument)),
          };
        }
        case 'explicit_delegation': {
          const [typeNode, delegateNode] = named(inner);
          return {
            kind: 'delegated',
            row,
            type: this.convertType(typeNode),
            delegate: this.convertExpression(delegateNode),
          };
        }
        default: {
          return { kind: 'type', row, type: this.convertType(inner) };
        }
      }
    });
  }

  private constructorSupertype(node: Node): NamedTypeRef {
    const type = this.convertType(node);
    if (type.kind !== 'named' || type.nullable)
      throw syntaxError(node, '親にはクラスかインターフェースを書いてください。');
    return type;
  }

  private convertClassBody(node: Node | undefined): Pick<ClassDecl, 'members' | 'enumEntries'> {
    const members: MemberDecl[] = [];
    const enumEntries: EnumEntryDecl[] = [];
    const entryNames = new Set<string>();
    for (const child of node ? named(node) : []) {
      if (child.type === 'enum_entry') {
        const entry = this.convertEnumEntry(child);
        if (entryNames.has(entry.name)) throw syntaxError(child, `${entry.name} が2回宣言されています。`);
        entryNames.add(entry.name);
        enumEntries.push(entry);
        continue;
      }
      members.push(this.convertMember(child));
    }
    return { members, enumEntries };
  }

  private convertEnumEntry(node: Node): EnumEntryDecl {
    const parts = named(node);
    const argumentsNode = firstOfType(node, 'value_arguments');
    const bodyNode = firstOfType(node, 'class_body');
    return {
      row: rowOf(node),
      modifiers: this.convertModifiers(firstOfType(node, 'modifiers'), 'enumEntry'),
      name: identifierName(required(parts.find((part) => part.type === 'identifier'))),
      args: argumentsNode
        ? namedOfType(argumentsNode, 'value_argument').map((argument) => this.convertArgument(argument))
        : [],
      members: bodyNode ? this.withLocal(false, () => this.convertClassBody(bodyNode).members) : undefined,
    };
  }

  private convertMember(node: Node): MemberDecl {
    switch (node.type) {
      case 'anonymous_initializer': {
        return {
          kind: 'init',
          row: rowOf(node),
          block: this.withLocal(true, () => this.convertBody(named(node)[0], node)),
        };
      }
      case 'secondary_constructor': {
        return this.convertSecondaryConstructor(node);
      }
      case 'companion_object': {
        return this.convertCompanion(node);
      }
      case 'type_alias': {
        throw unavailable(node, 'クラス内の型の別名（typealias）');
      }
      case 'class_declaration':
      case 'object_declaration':
      case 'function_declaration':
      case 'property_declaration': {
        return this.withLocal(false, () => this.convertDeclaration(node, false)) as MemberDecl;
      }
      default: {
        throw syntaxError(node, 'クラスの本体に書けるのは、プロパティや関数などの宣言だけです。');
      }
    }
  }

  // code-gauge-allow duplicateLines -- the copies compile the same Kotlin construct in different contexts, whose differences sit between the shared lines.
  private convertCompanion(node: Node): ClassDecl {
    const nameNode = node.childForFieldName('name');
    const bodyNode = firstOfType(node, 'class_body');
    return {
      kind: 'class',
      row: rowOf(node),
      headerEndRow: rowOf(bodyNode ?? node),
      endRow: node.endPosition.row,
      classKind: 'companion',
      name: nameNode ? identifierName(nameNode) : 'Companion',
      isFunInterface: false,
      modifiers: this.convertModifiers(firstOfType(node, 'modifiers'), 'companion'),
      typeParameters: [],
      primaryConstructor: undefined,
      supers: this.convertSupers(firstOfType(node, 'delegation_specifiers')),
      ...this.withLocal(false, () => this.convertClassBody(bodyNode)),
    };
  }

  private convertSecondaryConstructor(node: Node): MemberDecl {
    const delegationNode = firstOfType(node, 'constructor_delegation_call');
    const bodyNode = firstOfType(node, 'block');
    return {
      kind: 'constructor',
      row: rowOf(node),
      headerEndRow: rowOf(bodyNode ?? node),
      modifiers: this.convertModifiers(firstOfType(node, 'modifiers'), 'constructor'),
      params: this.convertParameters(firstOfType(node, 'function_value_parameters')),
      delegation: delegationNode
        ? {
            kind: hasToken(delegationNode, 'this') ? 'this' : 'super',
            row: rowOf(delegationNode),
            args: namedOfType(required(firstOfType(delegationNode, 'value_arguments')), 'value_argument').map(
              (argument) => this.convertArgument(argument)
            ),
          }
        : undefined,
      body: bodyNode ? this.withLocal(true, () => this.convertBody(bodyNode, node)) : undefined,
    };
  }

  protected convertStatement(node: Node): Statement {
    const row = rowOf(node);
    switch (node.type) {
      case 'class_declaration':
      case 'object_declaration':
      case 'function_declaration':
      case 'property_declaration':
      case 'type_alias': {
        return this.withLocal(true, () => this.convertDeclaration(node, false));
      }
      case 'destructuring_declaration': {
        return this.convertDestructuring(node, required(firstOfType(node, 'multi_variable_declaration')));
      }
      case 'assignment': {
        return {
          kind: 'assignment',
          row,
          operator: required(node.childForFieldName('operator')).type as AssignmentOperator,
          target: this.convertExpression(required(node.childForFieldName('left'))),
          value: this.convertExpression(required(node.childForFieldName('right'))),
        };
      }
      case 'for_statement': {
        return this.convertFor(node);
      }
      case 'while_statement': {
        return {
          kind: 'while',
          row,
          annotations: this.loopAnnotations(node),
          label: labelOf(node),
          condition: this.convertExpression(required(node.childForFieldName('condition'))),
          body: this.withLocal(true, () => this.convertBody(node.childForFieldName('body'), node)),
        };
      }
      case 'do_while_statement': {
        const condition = required(node.childForFieldName('condition'));
        return {
          kind: 'doWhile',
          row,
          annotations: this.loopAnnotations(node),
          label: labelOf(node),
          conditionRow: rowOf(condition),
          condition: this.convertExpression(condition),
          body: this.withLocal(true, () => this.convertBody(node.childForFieldName('body'), node)),
        };
      }
      default: {
        return {
          kind: 'expressionStatement',
          row,
          expression: this.withLocal(true, () => this.convertExpression(node)),
        };
      }
    }
  }

  private loopAnnotations(node: Node): Annotation[] | undefined {
    const nodes = namedOfType(node, 'annotation');
    return nodes.length > 0 ? nodes.flatMap((annotation) => this.convertAnnotationGroup(annotation)) : undefined;
  }

  private convertFor(node: Node): Statement {
    const parts = named(node).filter((part) => part.type !== 'label' && part.type !== 'annotation');
    const body = node.childForFieldName('body');
    const variableNode = required(
      parts.find((part) => part.type === 'variable_declaration' || part.type === 'multi_variable_declaration')
    );
    const iterableNode = required(parts.find((part) => part !== variableNode && part !== body));
    let variable: Extract<Statement, { kind: 'for' }>['variable'];
    if (variableNode.type === 'multi_variable_declaration') {
      if (variableNode.childForFieldName('type')) throw syntaxError(variableNode, '分解宣言の全体には型を書けません。');
      variable = { row: rowOf(variableNode), names: this.destructuredNames(variableNode) };
    } else {
      const declared = this.convertVariableDeclaration(variableNode);
      if (declared.name === undefined) throw syntaxError(variableNode, '_ は for の変数の名前に使えません。');
      variable = { ...declared, name: declared.name };
    }
    return {
      kind: 'for',
      row: rowOf(node),
      annotations: this.loopAnnotations(node),
      label: labelOf(node),
      variable,
      iterable: this.convertExpression(iterableNode),
      body: this.withLocal(true, () => this.convertBody(body, node)),
    };
  }

  private convertDestructuring(node: Node, multi: Node): DestructuringDecl {
    const modifiers = this.convertModifiers(firstOfType(node, 'modifiers'));
    const [keyword] = modifiers.keywords;
    if (keyword) throw syntaxError(node, `分解宣言には ${keyword} 修飾子を付けられません。`);
    if (multi.childForFieldName('type')) throw syntaxError(multi, '分解宣言の全体には型を書けません。');
    const initializer = named(node).find((part) => part.startIndex > multi.startIndex);
    if (!initializer) throw syntaxError(node, '分解宣言には = で値を書いてください。');
    return {
      kind: 'destructuring',
      row: rowOf(node),
      modifiers,
      isVar: hasToken(node, 'var'),
      names: this.destructuredNames(multi),
      initializer: this.convertExpression(initializer),
    };
  }

  private destructuredNames(node: Node): DestructuringDecl['names'] {
    return namedOfType(node, 'variable_declaration').map((variable) => this.convertVariableDeclaration(variable));
  }
}

/** The label written before a loop, as `outer` of `outer@ for (...)`. */
function labelOf(node: Node): string | undefined {
  const [label, extra] = namedOfType(node, 'label');
  if (extra) throw syntaxError(extra, '同じループに複数のラベルは付けられません。');
  return label ? label.text.slice(0, -1).replaceAll(/^`|`$/g, '') : undefined;
}

const TYPE_NODES = new Set(['user_type', 'nullable_type', 'function_type', 'parenthesized_type', 'non_nullable_type']);

function isTypeNode(node: Node): boolean {
  return TYPE_NODES.has(node.type);
}
