/* oxlint-disable unicorn/no-null -- CodeMirror uses null when a completion source has no suggestions. */
import {
  type Completion,
  type CompletionContext,
  type CompletionResult,
  snippetCompletion,
} from '@codemirror/autocomplete';
import { completionPath, javascriptLanguage, localCompletionSource } from '@codemirror/lang-javascript';
import { syntaxTree } from '@codemirror/language';
import type { EditorState } from '@codemirror/state';

import { turtleMethodHints } from './turtleMethodHints';

type SyntaxNode = ReturnType<typeof syntaxTree>['topNode'];
const methods: Completion[] = turtleMethodHints.map(([label, , detail]) => ({ label, type: 'method', detail }));
const keywords: Completion[] = [
  ['let', '値を変更できる変数を宣言する'],
  ['const', '再代入できない変数を宣言する'],
  ['new', 'オブジェクトを作る'],
  ['else', '条件に当てはまらないとき'],
  ['true', '真'],
  ['false', '偽'],
  ['break', '繰り返しを終了する'],
  ['continue', '次の繰り返しに進む'],
  ['return', '関数から戻る'],
].map(([label, detail]) => ({ label, detail, type: 'keyword' }));
const statements = [
  snippetCompletion('if (${condition}) {\n\t${}\n}', { label: 'if', detail: '条件分岐', type: 'keyword' }),
  snippetCompletion('for (let ${index} = 0; ${index} < ${bound}; ${index}++) {\n\t${}\n}', {
    label: 'for',
    detail: '回数を指定して繰り返す',
    type: 'keyword',
  }),
  snippetCompletion('while (${condition}) {\n\t${}\n}', {
    label: 'while',
    detail: '条件を満たす間、繰り返す',
    type: 'keyword',
  }),
  snippetCompletion('function ${name}(${params}) {\n\t${}\n}', {
    label: 'function',
    detail: '関数を定義する',
    type: 'keyword',
  }),
];
const declarations = [
  snippetCompletion('const ${turtle} = new Turtle();', { label: 'Turtle', detail: '亀を作る', type: 'class' }),
  snippetCompletion('const ${turtle} = new Turtle(${x}, ${y});', {
    label: 'Turtle(x, y)',
    detail: '位置を指定して亀を作る',
    type: 'class',
  }),
];

export const javascriptEditor = {
  extensions: [javascriptLanguage, javascriptLanguage.data.of({ autocomplete: javascriptCompletion })],
  hasIncompletePlaceholders,
};

function hasIncompletePlaceholders(source: string): boolean {
  if (!source.includes('【')) return false;
  const tree = javascriptLanguage.parser.parse(source);
  for (const marker of source.matchAll(/【[1-9]\d*】/g)) {
    const node = tree.resolveInner(marker.index + 1);
    if (!['String', 'TemplateString', 'RegExp', 'LineComment', 'BlockComment'].includes(node.name)) return true;
  }
  return false;
}

function javascriptCompletion(context: CompletionContext): CompletionResult | null {
  const { state, pos } = context;
  if (state.readOnly || context.view?.compositionStarted || state.doc.length > 20_000) return null;
  const path = completionPath(context);
  if (!path) return null;
  const tree = syntaxTree(state);
  const node = tree.resolveInner(pos, -1);
  const from = context.matchBefore(/[\p{ID_Continue}$]*/u)?.from ?? pos;
  const to = ['PropertyName', 'VariableName'].includes(node.name) ? node.to : pos;
  const existingCall = hasArgumentList(node);
  if (path.path.length === 1) {
    return isTurtleBinding(state, path.path[0], from) ? callOptions(methods, from, to, existingCall) : null;
  }
  if (path.path.length > 0) return null;
  const keyword = /\bnew\s*$/.exec(state.sliceDoc(0, from));
  if (keyword && tree.resolveInner(keyword.index + 1).name === 'new') {
    if (visibleDefinition(state, 'Turtle', from)) return null;
    return callOptions([{ label: 'Turtle', type: 'class', detail: '亀を作る' }], from, to, existingCall);
  }
  const locals = localCompletionSource(context);
  if (!locals) return null;
  return { from, to, options: nameOptions(state, node, from, locals.options) };
}

function nameOptions(state: EditorState, node: SyntaxNode, from: number, locals: readonly Completion[]): Completion[] {
  const options = [...locals.map(describeLocal), ...keywords];
  if (node.parent?.name === 'ExpressionStatement' || ['Script', 'Block', ';', '{', '}'].includes(node.name)) {
    options.push(...statements);
    if (!visibleDefinition(state, 'Turtle', from)) options.push(...declarations);
  } else {
    options.push(...statements.filter((snippet) => snippet.label === node.name));
  }
  return options;
}

function describeLocal(option: Completion): Completion {
  switch (option.type) {
    case 'variable': {
      return { ...option, detail: '変数' };
    }
    case 'function': {
      return { ...option, detail: '関数' };
    }
    case 'class': {
      return { ...option, detail: 'クラス' };
    }
    default: {
      return option;
    }
  }
}

function hasArgumentList(node: SyntaxNode): boolean {
  const callee = node.parent?.name === 'MemberExpression' ? node.parent : node;
  const parent = callee.parent;
  return (parent?.name === 'NewExpression' || parent?.name === 'CallExpression') && !!parent.getChild('ArgList');
}

function isTurtleBinding(state: EditorState, name: string, pos: number): boolean {
  const binding = visibleDefinition(state, name, pos);
  const initializer = binding?.nextSibling?.nextSibling;
  if (initializer?.name !== 'NewExpression' || initializer.to > pos) return false;
  const type = initializer.getChild('VariableName');
  return !!type && state.sliceDoc(type.from, type.to) === 'Turtle' && !visibleDefinition(state, 'Turtle', type.from);
}

function callOptions(options: Completion[], from: number, to: number, existingCall: boolean): CompletionResult {
  return {
    from,
    to,
    validFor: /^[\p{ID_Continue}$]*$/u,
    options: options.map((option) => ({ ...option, apply: option.label + (existingCall ? '' : '()') })),
  };
}

function visibleDefinition(state: EditorState, name: string, pos: number): SyntaxNode | undefined {
  let found: SyntaxNode | undefined;
  let scopeSize = Infinity;
  syntaxTree(state).iterate({
    enter(ref) {
      if (ref.name !== 'VariableDefinition' || state.sliceDoc(ref.from, ref.to) !== name) return;
      const binding = ref.node;
      const scope = bindingScope(binding);
      if (!scope || pos < scope.from || pos > scope.to) return;
      const size = scope.to - scope.from;
      if (size < scopeSize || (size === scopeSize && ref.from <= pos)) {
        found = binding;
        scopeSize = size;
      }
    },
  });
  return found;
}

function bindingScope(binding: SyntaxNode): SyntaxNode | undefined {
  const owner = binding.parent;
  const functionScoped = owner?.firstChild?.name === 'var';
  const declaresName = owner?.name === 'FunctionDeclaration' || owner?.name === 'ClassDeclaration';
  for (let scope = declaresName ? owner.parent : owner; scope; scope = scope.parent) {
    if (scope.name === 'Script' || /Function|MethodDeclaration|CatchClause/.test(scope.name)) return scope;
    if (!functionScoped && /^(Block|ForStatement|SwitchBody|ClassBody)$/.test(scope.name)) return scope;
  }
  return undefined;
}
