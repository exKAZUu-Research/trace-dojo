/* oxlint-disable unicorn/no-null -- CodeMirror completion sources and syntax-node parents use null. */
import {
  closeCompletion,
  type Completion,
  type CompletionContext,
  type CompletionResult,
  pickedCompletion,
  snippetCompletion,
} from '@codemirror/autocomplete';
import { ensureSyntaxTree } from '@codemirror/language';
import { EditorSelection, type EditorState } from '@codemirror/state';
import type { EditorView } from '@codemirror/view';

import { isJavaComposing } from './javaEditorDiagnostics';
import { maskJavaNonCode } from './javaSource';
import {
  isAfterNewKeyword,
  isMemberAccessPrefix,
  isNonCodePosition,
  locateTargetSpan,
  resolveTurtleTargets,
  type SyntaxNode,
  type SyntaxTree,
  type TargetSpan,
} from './javaTurtleTarget';

interface VisibleVariable {
  name: string;
  turtle: boolean;
  position: number;
}
const scopeNames =
  /^(Block|ConstructorBody|SwitchBlock|ForStatement|EnhancedForStatement|MethodDeclaration|ConstructorDeclaration|LambdaExpression|CatchClause)$/;

const identifier = /[\p{L}\p{N}\p{M}_$]*/u;
const methods: Completion[] = [
  ['前に進む', 'void', '向いている方向に1マス進む'],
  ['後に戻る', 'void', '向きを変えずに後ろに1マス戻る'],
  ['右を向く', 'void', '右に90度向きを変える'],
  ['左を向く', 'void', '左に90度向きを変える'],
  ['前に進めるか', 'boolean', '盤面の外や別の亀のいるマスでなければtrue'],
  ['前のマスが塗られているか', 'boolean', '前のマスが塗られていればtrue'],
].map(([label, result, info]) => ({
  label,
  type: 'method',
  detail: `${result} ${label}()`,
  info,
  apply: insertTurtleCall,
}));
const methodLabels = methods.map(({ label }) => label);
const keywords: Completion[] = [
  'class',
  'public',
  'static',
  'void',
  'int',
  'boolean',
  'String',
  'return',
  'new',
  'else',
  'true',
  'false',
  'break',
  'continue',
].map((label) => ({ label, type: 'keyword', detail: 'Javaキーワード' }));
const snippets = [
  snippetCompletion('if (${condition}) {\n\t${}\n}', { label: 'if', detail: '条件分岐', type: 'keyword' }),
  snippetCompletion('for (int ${index} = 0; ${index} < ${bound}; ${index}++) {\n\t${}\n}', {
    label: 'for',
    detail: '回数を指定して繰り返す',
    type: 'keyword',
  }),
  snippetCompletion('while (${condition}) {\n\t${}\n}', {
    label: 'while',
    detail: '条件を満たす間繰り返す',
    type: 'keyword',
  }),
];
const turtleClass = { label: 'Turtle', detail: '亀を作る', type: 'class' };
const turtleDeclarations = [
  snippetCompletion('Turtle ${turtle} = new Turtle();', turtleClass),
  snippetCompletion('Turtle ${turtle} = new Turtle(${x}, ${y});', {
    label: 'Turtle(x, y)',
    detail: '位置を指定して亀を作る',
    type: 'class',
  }),
];

export function javaCompletion(context: CompletionContext): CompletionResult | null {
  const { state, pos } = context;
  if (state.readOnly || isJavaComposing(state) || state.doc.length > 20_000) return null;
  const maskedDoc = maskJavaNonCode(state.doc.toString());
  const tree = ensureSyntaxTree(state, state.doc.length, 20);
  if (isNonCodePosition(state, tree, pos)) return null;
  const mainSpan = locateTargetSpan(state, state.selection.main);
  if (isMemberAccessPrefix(maskedDoc.slice(0, mainSpan.from))) {
    return memberCompletion(state, maskedDoc, tree, mainSpan);
  }
  const afterNew = !isNonCodePosition(state, tree, mainSpan.from) && isAfterNewKeyword(maskedDoc, tree, mainSpan.from);
  const word = context.matchBefore(identifier);
  const from = afterNew ? mainSpan.from : (word?.from ?? pos);
  const filterTo = afterNew ? mainSpan.filterTo : pos;
  const typed = afterNew ? mainSpan.prefix : (word?.text ?? '');
  if (!context.explicit && !typed) return null;
  const node = tree?.resolveInner(from, -1);
  const variables = !node || node.name === 'Definition' ? [] : visibleVariables(state, node, from, pos);
  const options: Completion[] = [
    ...variables.map(({ name }) => ({ label: name, type: 'variable' })),
    ...snippets,
    ...(afterNew ? [] : turtleDeclarations),
    ...keywords,
  ];
  if (typed) options.push(...documentOptions(state, maskedDoc, tree, from, filterTo, options));
  if (!afterNew) return { from, options };
  return { from, to: filterTo, options: constructorOptions(state, maskedDoc, tree, options) };
}

function constructorOptions(
  state: EditorState,
  maskedDoc: string,
  tree: SyntaxTree | null,
  options: Completion[]
): Completion[] {
  const result = options.filter((option) => option.label !== turtleClass.label);
  if (
    resolveTurtleTargets({
      state,
      maskedDoc,
      tree,
      constructorCall: true,
      candidateLabels: [turtleClass.label],
      isTurtleVariable: hasTurtleVariable(state),
    })
  ) {
    result.unshift({ ...turtleClass, apply: insertTurtleCall });
  }
  return result;
}

function memberCompletion(
  state: EditorState,
  maskedDoc: string,
  tree: SyntaxTree | null,
  mainSpan: TargetSpan
): CompletionResult | null {
  const targets = resolveTurtleTargets({
    state,
    maskedDoc,
    tree,
    constructorCall: false,
    candidateLabels: methodLabels,
    isTurtleVariable: hasTurtleVariable(state),
  });
  return targets ? { from: mainSpan.from, to: mainSpan.filterTo, options: methods } : null;
}

function insertTurtleCall(view: EditorView, completion: Completion): void {
  const { state } = view;
  if (state.readOnly || isJavaComposing(state) || state.doc.length > 20_000) return;
  const maskedDoc = maskJavaNonCode(state.doc.toString());
  const tree = ensureSyntaxTree(state, state.doc.length, 20);
  const constructorCall = completion.type === 'class';
  const targets = resolveTurtleTargets({
    state,
    maskedDoc,
    tree,
    constructorCall,
    candidateLabels: constructorCall ? [turtleClass.label] : methodLabels,
    isTurtleVariable: hasTurtleVariable(state),
  });
  if (!targets) {
    closeCompletion(view);
    return;
  }
  const targetByRange = new Map(state.selection.ranges.map((range, index) => [range, targets[index]]));
  let changed = false;
  const spec = state.changeByRange((range) => {
    const target = targetByRange.get(range)!;
    const text = completion.label + target.suffix;
    if (text === target.name) return { range: EditorSelection.cursor(target.from + text.length) };
    changed = true;
    return {
      changes: { from: target.from, to: target.to, insert: text },
      range: EditorSelection.cursor(target.from + text.length),
    };
  });
  if (!changed) {
    closeCompletion(view);
    return;
  }
  view.dispatch({
    ...spec,
    scrollIntoView: true,
    userEvent: 'input.complete',
    annotations: pickedCompletion.of(completion),
  });
}

function hasTurtleVariable(state: EditorState): (node: SyntaxNode, from: number, pos: number, name: string) => boolean {
  return (node, from, pos, name) =>
    Boolean(visibleVariables(state, node, from, pos).find((entry) => entry.name === name)?.turtle);
}

function documentOptions(
  state: EditorState,
  source: string,
  tree: SyntaxTree | null,
  from: number,
  to: number,
  existing: Completion[]
): Completion[] {
  const seen = new Set(existing.map(({ label }) => label));
  const seenMethods = new Set(existing.filter(({ type }) => type !== 'variable').map(({ label }) => label));
  const methodNames = declaredMethodNames(state, tree, from, to);
  const options: Completion[] = [];
  for (const match of source.matchAll(/[\p{L}_$][\p{L}\p{N}\p{M}_$]*/gu)) {
    if (match.index <= from && match.index + match[0].length >= to) continue;
    const label = match[0];
    const method = methodNames.has(label);
    const labels = method ? seenMethods : seen;
    if (labels.has(label)) continue;
    labels.add(label);
    options.push(
      method
        ? { label, type: 'method', detail: 'コード内のメソッド' }
        : { label, type: 'text', detail: 'コード内の単語' }
    );
  }
  return options;
}

function declaredMethodNames(state: EditorState, tree: SyntaxTree | null, from: number, to: number): Set<string> {
  const names = new Set<string>();
  tree?.iterate({
    enter(candidate) {
      if (candidate.name !== 'MethodDeclaration') return;
      const name = declaredMethodName(state, candidate.node, from, to);
      if (name) names.add(name);
    },
  });
  return names;
}

function declaredMethodName(state: EditorState, declaration: SyntaxNode, from: number, to: number): string | undefined {
  const definition = declaration.getChild('Definition');
  const parameters = declaration.getChild('FormalParameters');
  if (!definition || !parameters?.getChild('(') || !parameters.getChild(')')) return undefined;
  if (definition.from <= from && definition.to >= to) return undefined;
  if (hasHeaderError(declaration)) return undefined;
  const name = state.sliceDoc(definition.from, definition.to);
  return /^[\p{L}_$][\p{L}\p{N}\p{M}_$]*$/u.test(name) ? name : undefined;
}

function hasHeaderError(declaration: SyntaxNode): boolean {
  const body = declaration.getChild('Block');
  let headerError = false;
  declaration.cursor().iterate((part) => {
    if (body && part.from >= body.from && (part.from > body.from || part.name === 'Block')) return false;
    if (part.type.isError) headerError = true;
  });
  return headerError;
}

function visibleVariables(state: EditorState, node: SyntaxNode, from: number, pos: number): VisibleVariable[] {
  const visible = new Map<string, VisibleVariable>();
  let method: SyntaxNode | undefined;
  for (let scope: SyntaxNode | null = node; scope; scope = scope.parent) {
    if (scope.name === 'ClassBody') {
      if (method) mergeVisibleVariables(visible, collectClassFields(state, scope, method));
      break;
    }
    if (!scopeNames.test(scope.name)) continue;
    if (/^(MethodDeclaration|ConstructorDeclaration)$/.test(scope.name)) method = scope;
    mergeVisibleVariables(visible, collectScopeVariables(state, scope, from, pos));
  }
  return [...visible.values()];
}

function mergeVisibleVariables(visible: Map<string, VisibleVariable>, variables: VisibleVariable[]): void {
  for (const variable of variables.toSorted((a, b) => b.position - a.position)) {
    if (!visible.has(variable.name)) visible.set(variable.name, variable);
  }
}

function collectClassFields(state: EditorState, classBody: SyntaxNode, method: SyntaxNode): VisibleVariable[] {
  const staticOnly = Boolean(method.getChild('Modifiers')?.getChild('static'));
  const fields: VisibleVariable[] = [];
  for (const field of classBody.getChildren('FieldDeclaration')) {
    if (staticOnly && !field.getChild('Modifiers')?.getChild('static')) continue;
    fields.push(...declarationVariables(state, field, Number.POSITIVE_INFINITY));
  }
  return fields;
}

const scopeDeclarationNames =
  /^(LocalVariableDeclaration|FormalParameter|SpreadParameter|CatchFormalParameter|ForSpec)$/;

function collectScopeVariables(state: EditorState, root: SyntaxNode, from: number, pos: number): VisibleVariable[] {
  const variables: VisibleVariable[] = [];
  root.cursor().iterate((candidate) => visitScopeCandidate(state, root, candidate, from, pos, variables));
  return variables;
}

function visitScopeCandidate(
  state: EditorState,
  root: SyntaxNode,
  candidate: { from: number; to: number; name: string; node: SyntaxNode },
  from: number,
  pos: number,
  variables: VisibleVariable[]
): false | undefined {
  if (candidate.from >= from || isNestedScope(root, candidate)) return false;
  if (candidate.name === 'InferredParameters' || candidate.name === 'LambdaExpression') {
    variables.push(...declarationVariables(state, candidate.node, from));
    if (candidate.name === 'InferredParameters') return false;
  }
  if (!scopeDeclarationNames.test(candidate.name)) return undefined;
  if (candidate.name === 'ForSpec') {
    if (candidate.node.parent?.name !== 'EnhancedForStatement') return undefined;
    if (pos <= candidate.to) return false;
  }
  variables.push(...declarationVariables(state, candidate.node, from));
  return false;
}

function isNestedScope(root: SyntaxNode, candidate: { from: number; to: number; name: string }): boolean {
  const isRoot = candidate.from === root.from && candidate.to === root.to && candidate.name === root.name;
  return !isRoot && (scopeNames.test(candidate.name) || /^(ClassBody|ClassDeclaration)$/.test(candidate.name));
}

function declarationVariables(state: EditorState, declaration: SyntaxNode, before: number): VisibleVariable[] {
  const type = declaration.getChild('TypeName');
  const scalarTurtle = Boolean(
    type &&
    state.sliceDoc(type.from, type.to) === 'Turtle' &&
    declaration.name !== 'SpreadParameter' &&
    !declaration.getChild('Dimension') &&
    !declaration.getChild('ArrayType')
  );
  const declarators = declaration.getChildren('VariableDeclarator');
  const definitions =
    declarators.length > 0
      ? declarators.map((variable) => ({
          definition: variable.getChild('Definition'),
          turtle: scalarTurtle && !variable.getChild('Dimension'),
        }))
      : declaration.getChildren('Definition').map((definition) => ({ definition, turtle: scalarTurtle }));
  return definitions.flatMap(({ definition, turtle }) =>
    definition && definition.to < before
      ? [
          {
            name: state.sliceDoc(definition.from, definition.to),
            turtle,
            position: definition.from,
          },
        ]
      : []
  );
}
