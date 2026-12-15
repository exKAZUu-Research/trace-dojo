/* oxlint-disable unicorn/no-null -- CodeMirror completion sources and syntax-node parents use null. */
import {
  closeCompletion,
  type Completion,
  type CompletionContext,
  type CompletionResult,
  insertCompletionText,
  pickedCompletion,
  snippetCompletion,
} from '@codemirror/autocomplete';
import { ensureSyntaxTree } from '@codemirror/language';
import type { EditorState } from '@codemirror/state';
import type { EditorView } from '@codemirror/view';

import { isJavaComposing } from './javaEditorDiagnostics';
import { maskJavaNonCode } from './javaSource';

type SyntaxNode = NonNullable<ReturnType<typeof ensureSyntaxTree>>['topNode'];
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
  const masked = maskJavaNonCode(state.sliceDoc(0, pos) + 'x');
  if (!masked.endsWith('x')) return null;
  const tree = ensureSyntaxTree(state, pos, 20);
  const node = tree?.resolveInner(pos, -1);
  for (let current: SyntaxNode | null | undefined = node; current; current = current.parent) {
    if (/Comment|StringLiteral|CharacterLiteral|TextBlock/.test(current.name)) return null;
  }
  const word = context.matchBefore(identifier);
  const from = word?.from ?? pos;
  const before = state.sliceDoc(Math.max(0, from - 200), from);
  if (before.endsWith('.')) return memberCompletion(context, node, from, before);
  if (!context.explicit && !word?.text) return null;
  const keyword = /\bnew\s+$/.exec(masked.slice(0, from));
  const afterNew = keyword && tree?.resolveInner(keyword.index + 1).name === 'new';
  const variables = !node || node.name === 'Definition' ? [] : visibleVariables(context, node, from);
  const options: Completion[] = [
    ...variables.map(({ name }) => ({ label: name, type: 'variable' })),
    ...snippets,
    ...(afterNew ? [] : turtleDeclarations),
    ...keywords,
  ];
  if (word?.text) options.push(...documentOptions(context, from, options));
  return { from, options: afterNew ? constructorOptions(state, from, options) : options };
}

function constructorOptions(state: EditorState, from: number, options: Completion[]): Completion[] {
  const result = options.filter((option) => option.label !== turtleClass.label);
  if (turtleTarget(state, from, true)) result.unshift({ ...turtleClass, apply: insertTurtleCall });
  return result;
}

function memberCompletion(
  context: CompletionContext,
  node: SyntaxNode | undefined,
  from: number,
  before: string
): CompletionResult | null {
  const receiver = /([\p{L}_$][\p{L}\p{N}\p{M}_$]*)\.$/u.exec(before);
  if (!node || !receiver || /\.\s*$/.test(before.slice(0, receiver.index))) return null;
  const variable = visibleVariables(context, node, from).find((entry) => entry.name === receiver[1]);
  return variable?.turtle && turtleTarget(context.state, from, false) ? { from, options: methods } : null;
}

function insertTurtleCall(view: EditorView, completion: Completion, from: number): void {
  const { state } = view;
  const target = turtleTarget(state, from, completion.type === 'class');
  if (!target) return;
  const text = completion.label + target.suffix;
  if (text === target.name) {
    closeCompletion(view);
    return;
  }
  view.dispatch({
    ...insertCompletionText(state, text, from, from + target.name.length),
    annotations: pickedCompletion.of(completion),
  });
}

function turtleTarget(
  state: EditorState,
  from: number,
  constructorCall: boolean
): { name: string; suffix: string } | undefined {
  if (state.selection.ranges.length !== 1) return;
  const selection = state.selection.main;
  const line = state.doc.lineAt(from);
  const rest = line.text.slice(from - line.from);
  const name = /^【[1-9]\d*】/.exec(rest)?.[0] ?? identifier.exec(rest)![0];
  if (!selection.empty && (selection.from !== from || selection.to !== from + name.length)) return;
  const next = rest.slice(name.length).trimStart()[0];
  if (next === '(' || (constructorCall && next === '[')) return { name, suffix: '' };
  if (next && /[\p{L}\p{N}_$【]/u.test(next)) return;
  const following = state.sliceDoc(from + name.length).trimStart();
  if (/^(?:[(/[]|\+\+|[+&|^]=)/u.test(following)) return;
  return { name, suffix: '()' };
}

function documentOptions(context: CompletionContext, from: number, existing: Completion[]): Completion[] {
  const seen = new Set(existing.map(({ label }) => label));
  const seenMethods = new Set(existing.filter(({ type }) => type !== 'variable').map(({ label }) => label));
  const methodNames = declaredMethodNames(context, from);
  const source = maskJavaNonCode(context.state.doc.toString());
  const options: Completion[] = [];
  for (const match of source.matchAll(/[\p{L}_$][\p{L}\p{N}\p{M}_$]*/gu)) {
    if (match.index <= from && match.index + match[0].length >= context.pos) continue;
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

function declaredMethodNames(context: CompletionContext, from: number): Set<string> {
  const { state, pos } = context;
  const names = new Set<string>();
  const tree = ensureSyntaxTree(state, state.doc.length, 20);
  tree?.iterate({
    enter(candidate) {
      if (candidate.name !== 'MethodDeclaration') return;
      const declaration = candidate.node;
      const definition = declaration.getChild('Definition');
      const parameters = declaration.getChild('FormalParameters');
      if (!definition || !parameters?.getChild('(') || !parameters.getChild(')')) return;
      if (definition.from <= from && definition.to >= pos) return;
      const body = declaration.getChild('Block');
      let headerError = false;
      declaration.cursor().iterate((part) => {
        if (body && part.from >= body.from && part.name === 'Block') return false;
        if (body && part.from > body.from) return false;
        if (part.type.isError) headerError = true;
      });
      const name = state.sliceDoc(definition.from, definition.to);
      if (!headerError && /^[\p{L}_$][\p{L}\p{N}\p{M}_$]*$/u.test(name)) names.add(name);
    },
  });
  return names;
}

function visibleVariables(context: CompletionContext, node: SyntaxNode, from: number): VisibleVariable[] {
  const visible = new Map<string, VisibleVariable>();
  let method: SyntaxNode | undefined;
  const merge = (variables: VisibleVariable[]): void => {
    for (const variable of variables.toSorted((a, b) => b.position - a.position)) {
      if (!visible.has(variable.name)) visible.set(variable.name, variable);
    }
  };
  for (let scope: SyntaxNode | null = node; scope; scope = scope.parent) {
    if (scope.name === 'ClassBody') {
      if (method) {
        const staticOnly = Boolean(method.getChild('Modifiers')?.getChild('static'));
        for (const field of scope.getChildren('FieldDeclaration')) {
          if (staticOnly && !field.getChild('Modifiers')?.getChild('static')) continue;
          merge(declarationVariables(context, field, Number.POSITIVE_INFINITY));
        }
      }
      break;
    }
    if (!scopeNames.test(scope.name)) continue;
    if (/^(MethodDeclaration|ConstructorDeclaration)$/.test(scope.name)) method = scope;
    const variables: VisibleVariable[] = [];
    const root = scope;
    scope.cursor().iterate((candidate) => {
      if (candidate.from >= from) return false;
      if (
        (candidate.from !== root.from || candidate.to !== root.to || candidate.name !== root.name) &&
        (scopeNames.test(candidate.name) || /^(ClassBody|ClassDeclaration)$/.test(candidate.name))
      )
        return false;
      if (/^(InferredParameters|LambdaExpression)$/.test(candidate.name)) {
        variables.push(...declarationVariables(context, candidate.node, from));
        if (candidate.name === 'InferredParameters') return false;
      }
      if (
        !/^(LocalVariableDeclaration|FormalParameter|SpreadParameter|CatchFormalParameter|ForSpec)$/.test(
          candidate.name
        )
      )
        return;
      if (candidate.name === 'ForSpec') {
        if (candidate.node.parent?.name !== 'EnhancedForStatement') return;
        if (context.pos <= candidate.to) return false;
      }
      variables.push(...declarationVariables(context, candidate.node, from));
      return false;
    });
    merge(variables);
  }
  return [...visible.values()];
}

function declarationVariables(context: CompletionContext, declaration: SyntaxNode, before: number): VisibleVariable[] {
  const { state } = context;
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
