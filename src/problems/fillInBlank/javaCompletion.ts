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

import { TURTLE_METHOD_NAMES } from '../../interpreter/turtleWorld';
import { isJavaComposing } from './javaEditorDiagnostics';
import { analyzeJavaNonCode, type JavaNonCodeSpan } from './javaSource';
import {
  isAfterNewKeyword,
  isMemberAccessPrefix,
  isNonCodePosition,
  locateTargetSpan,
  resolveTurtleTargets,
  type SyntaxNode,
  type SyntaxTree,
  type TargetSpan,
  type TurtleTarget,
} from './javaTurtleTarget';

interface VisibleVariable {
  name: string;
  turtle: boolean;
  position: number;
}

interface ScopeDeclaration extends VisibleVariable {
  end: number;
  enhancedForEnd?: number;
}

interface CompletionDocument {
  state: EditorState;
  source: string;
  maskedDoc: string;
  nonCodeSpans: readonly JavaNonCodeSpan[];
  tree: SyntaxTree | null;
}

interface ScopeCache {
  scopes: Map<string, ScopeDeclaration[]>;
  fields: Map<string, VisibleVariable[]>;
}
const scopeNames =
  /^(Block|ConstructorBody|SwitchBlock|ForStatement|EnhancedForStatement|MethodDeclaration|ConstructorDeclaration|LambdaExpression|CatchClause)$/;

const identifier = /[\p{L}\p{N}\p{M}\p{Pc}\p{Sc}]*/u;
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
const wrappedMemberNames = Object.values(TURTLE_METHOD_NAMES).flat();
const keywords: Completion[] = 'class public static void int boolean String return new else true false break continue'
  .split(' ')
  .map((label) => ({ label, type: 'keyword', detail: 'Javaキーワード' }));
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
  const doc = createCompletionDocument(state);
  if (isNonCodePosition(doc.nonCodeSpans, doc.tree, pos)) return null;
  const mainSpan = locateTargetSpan(state, state.selection.main);
  if (isMemberAccessPrefix(doc.maskedDoc, mainSpan.from)) return memberCompletion(doc, mainSpan);
  const afterNew =
    !isNonCodePosition(doc.nonCodeSpans, doc.tree, mainSpan.from) &&
    isAfterNewKeyword(doc.maskedDoc, doc.tree, mainSpan.from);
  const { from, filterTo, excludeTo, typed } = resolveNonMemberSpan(context, mainSpan, afterNew);
  if (!context.explicit && !typed) return null;
  const node = doc.tree?.resolveInner(from, -1);
  const cache: ScopeCache = { scopes: new Map(), fields: new Map() };
  const variables = !node || node.name === 'Definition' ? [] : visibleVariables(state, cache, node, from, pos);
  const options: Completion[] = [
    ...variables.map(({ name }) => ({ label: name, type: 'variable' })),
    ...snippets,
    ...(afterNew ? [] : turtleDeclarations),
    ...keywords,
  ];
  if (typed) options.push(...documentOptions(state, doc.maskedDoc, doc.tree, from, excludeTo, options));
  if (!afterNew) return { from, options };
  return { from, to: filterTo, options: constructorOptions(doc, cache, options) };
}

function createCompletionDocument(state: EditorState): CompletionDocument {
  const source = state.doc.toString();
  const { masked: maskedDoc, spans: nonCodeSpans } = analyzeJavaNonCode(source);
  const tree = ensureSyntaxTree(state, state.doc.length, 20);
  return { state, source, maskedDoc, nonCodeSpans, tree };
}

function resolveNonMemberSpan(
  context: CompletionContext,
  mainSpan: TargetSpan,
  afterNew: boolean
): { from: number; filterTo: number; excludeTo: number; typed: string } {
  if (afterNew) {
    return { from: mainSpan.from, filterTo: mainSpan.filterTo, excludeTo: mainSpan.to, typed: mainSpan.prefix };
  }
  const word = context.matchBefore(identifier);
  return { from: word?.from ?? context.pos, filterTo: context.pos, excludeTo: context.pos, typed: word?.text ?? '' };
}

function constructorOptions(doc: CompletionDocument, cache: ScopeCache, options: Completion[]): Completion[] {
  const result = options.filter((option) => option.label !== turtleClass.label).map(wrapAfterNewOption);
  if (resolveTargets(doc, true, cache)) result.unshift({ ...turtleClass, apply: insertTurtleCall });
  return result;
}

function wrapAfterNewOption(option: Completion): Completion {
  const orig = option.apply;
  return {
    ...option,
    apply: (view, completion) => {
      const { state } = view;
      const mainSpan = locateTargetSpan(state, state.selection.main);
      if (typeof orig === 'function') {
        orig(view, completion, mainSpan.from, mainSpan.to);
        return;
      }
      const text = orig ?? completion.label;
      const spec = state.changeByRange((range) => {
        const span = locateTargetSpan(state, range);
        if (range !== state.selection.main && span.prefix !== mainSpan.prefix) return { range };
        return {
          changes: { from: span.from, to: span.to, insert: text },
          range: EditorSelection.cursor(span.from + text.length),
        };
      });
      dispatchCompletion(view, completion, spec);
    },
  };
}

function memberCompletion(doc: CompletionDocument, mainSpan: TargetSpan): CompletionResult | null {
  return resolveTargets(doc, false) ? { from: mainSpan.from, to: mainSpan.filterTo, options: methods } : null;
}

function insertTurtleCall(view: EditorView, completion: Completion): void {
  const { state } = view;
  if (state.readOnly || isJavaComposing(state) || state.doc.length > 20_000) return;
  const targets = resolveTargets(createCompletionDocument(state), completion.type === 'class');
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
  dispatchCompletion(view, completion, spec);
}

function resolveTargets(
  doc: CompletionDocument,
  constructorCall: boolean,
  cache?: ScopeCache
): TurtleTarget[] | undefined {
  const activeCache: ScopeCache = cache ?? { scopes: new Map(), fields: new Map() };
  return resolveTurtleTargets({
    ...doc,
    constructorCall,
    candidateLabels: constructorCall ? [turtleClass.label] : wrappedMemberNames,
    isTurtleVariable: (node, from, pos, name) => isTurtleVariableAt(doc.state, activeCache, node, from, pos, name),
  });
}

function dispatchCompletion(
  view: EditorView,
  completion: Completion,
  spec: ReturnType<EditorState['changeByRange']>
): void {
  view.dispatch({
    ...spec,
    scrollIntoView: true,
    userEvent: 'input.complete',
    annotations: pickedCompletion.of(completion),
  });
}

function isTurtleVariableAt(
  state: EditorState,
  cache: ScopeCache,
  node: SyntaxNode,
  from: number,
  pos: number,
  name: string
): boolean {
  let method: SyntaxNode | undefined;
  for (let scope: SyntaxNode | null = node; scope; scope = scope.parent) {
    if (scope.name === 'ClassBody') {
      if (!method) return false;
      return Boolean(cachedClassFields(state, cache, scope, method).find((entry) => entry.name === name)?.turtle);
    }
    if (!scopeNames.test(scope.name)) continue;
    if (/^(MethodDeclaration|ConstructorDeclaration)$/.test(scope.name)) method = scope;
    const match = findVisibleScopeDeclaration(cachedScopeDeclarations(state, cache, scope), name, from, pos);
    if (match) return match.turtle;
  }
  return false;
}

function findVisibleScopeDeclaration(
  declarations: readonly ScopeDeclaration[],
  name: string,
  from: number,
  pos: number
): ScopeDeclaration | undefined {
  return declarations.find(
    (entry) =>
      entry.name === name && entry.end < from && (entry.enhancedForEnd === undefined || pos > entry.enhancedForEnd)
  );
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

function visibleVariables(
  state: EditorState,
  cache: ScopeCache,
  node: SyntaxNode,
  from: number,
  pos: number
): VisibleVariable[] {
  const visible = new Map<string, VisibleVariable>();
  let method: SyntaxNode | undefined;
  for (let scope: SyntaxNode | null = node; scope; scope = scope.parent) {
    if (scope.name === 'ClassBody') {
      if (method) mergeVisibleVariables(visible, cachedClassFields(state, cache, scope, method));
      break;
    }
    if (!scopeNames.test(scope.name)) continue;
    if (/^(MethodDeclaration|ConstructorDeclaration)$/.test(scope.name)) method = scope;
    const declarations = cachedScopeDeclarations(state, cache, scope).filter(
      (entry) => entry.end < from && (entry.enhancedForEnd === undefined || pos > entry.enhancedForEnd)
    );
    mergeVisibleVariables(visible, declarations);
  }
  return [...visible.values()];
}

function mergeVisibleVariables(visible: Map<string, VisibleVariable>, variables: readonly VisibleVariable[]): void {
  for (const variable of variables) {
    if (!visible.has(variable.name)) visible.set(variable.name, variable);
  }
}

function cachedClassFields(
  state: EditorState,
  cache: ScopeCache,
  classBody: SyntaxNode,
  method: SyntaxNode
): VisibleVariable[] {
  const staticOnly = Boolean(method.getChild('Modifiers')?.getChild('static'));
  const key = `${classBody.from}:${classBody.to}:${staticOnly}`;
  const cached = cache.fields.get(key);
  if (cached) return cached;
  const fields: VisibleVariable[] = [];
  for (const field of classBody.getChildren('FieldDeclaration')) {
    if (staticOnly && !field.getChild('Modifiers')?.getChild('static')) continue;
    fields.push(...declarationVariables(state, field));
  }
  const sorted = fields.toSorted((a, b) => b.position - a.position);
  cache.fields.set(key, sorted);
  return sorted;
}

const scopeDeclarationNames =
  /^(LocalVariableDeclaration|FormalParameter|SpreadParameter|CatchFormalParameter|ForSpec)$/;

function cachedScopeDeclarations(state: EditorState, cache: ScopeCache, root: SyntaxNode): ScopeDeclaration[] {
  const key = `${root.name}:${root.from}:${root.to}`;
  const cached = cache.scopes.get(key);
  if (cached) return cached;
  const declarations: ScopeDeclaration[] = [];
  root.cursor().iterate((candidate) => visitScopeCandidate(state, root, candidate, declarations));
  const sorted = declarations.toSorted((a, b) => b.position - a.position);
  cache.scopes.set(key, sorted);
  return sorted;
}

function visitScopeCandidate(
  state: EditorState,
  root: SyntaxNode,
  candidate: { from: number; to: number; name: string; node: SyntaxNode },
  declarations: ScopeDeclaration[]
): false | undefined {
  if (isNestedScope(root, candidate)) return false;
  if (candidate.name === 'InferredParameters' || candidate.name === 'LambdaExpression') {
    declarations.push(...declarationVariables(state, candidate.node));
    if (candidate.name === 'InferredParameters') return false;
  }
  if (!scopeDeclarationNames.test(candidate.name)) return undefined;
  if (candidate.name === 'ForSpec') {
    if (candidate.node.parent?.name !== 'EnhancedForStatement') return undefined;
    declarations.push(...declarationVariables(state, candidate.node, candidate.to));
    return false;
  }
  declarations.push(...declarationVariables(state, candidate.node));
  return false;
}

function isNestedScope(root: SyntaxNode, candidate: { from: number; to: number; name: string }): boolean {
  const isRoot = candidate.from === root.from && candidate.to === root.to && candidate.name === root.name;
  return !isRoot && (scopeNames.test(candidate.name) || /^(ClassBody|ClassDeclaration)$/.test(candidate.name));
}

function declarationVariables(
  state: EditorState,
  declaration: SyntaxNode,
  enhancedForEnd?: number
): ScopeDeclaration[] {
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
    definition
      ? [
          {
            name: state.sliceDoc(definition.from, definition.to),
            turtle,
            position: definition.from,
            end: definition.to,
            enhancedForEnd,
          },
        ]
      : []
  );
}
