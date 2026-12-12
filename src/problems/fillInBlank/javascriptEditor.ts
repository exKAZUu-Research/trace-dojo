/* oxlint-disable unicorn/no-null -- CodeMirror uses null when a completion source has no suggestions. */
import {
  type Completion,
  type CompletionContext,
  type CompletionResult,
  snippetCompletion,
} from '@codemirror/autocomplete';
import { completionPath, javascriptLanguage } from '@codemirror/lang-javascript';
import { syntaxTree } from '@codemirror/language';
import type { EditorState } from '@codemirror/state';

import { javascriptTurtleCommands } from '../javascriptTurtleCommands';

type SyntaxNode = ReturnType<typeof syntaxTree>['topNode'];
const methods: Completion[] = javascriptTurtleCommands.map((label) => ({ label, type: 'method' }));
const declarations = [
  snippetCompletion('const ${turtle} = new Turtle();', { label: 'Turtle', detail: '亀を作る', type: 'class' }),
  snippetCompletion('const ${turtle} = new Turtle(${x}, ${y});', {
    label: 'Turtle(x, y)',
    detail: '位置を指定して亀を作る',
    type: 'class',
  }),
];

export const javascriptEditor = {
  extensions: [javascriptLanguage, javascriptLanguage.data.of({ autocomplete: javascriptTurtleCompletion })],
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

function javascriptTurtleCompletion(context: CompletionContext): CompletionResult | null {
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
  if (path.path.length > 0 || visibleDefinition(state, 'Turtle', from)) return null;
  const before = state.sliceDoc(0, from);
  const keyword = /\bnew\s*$/.exec(before);
  if (keyword && tree.resolveInner(keyword.index + 1).name === 'new') {
    return callOptions([{ label: 'Turtle', type: 'class', detail: '亀を作る' }], from, to, existingCall);
  }
  if (node.parent?.name === 'ExpressionStatement' || (context.explicit && ['Script', 'Block'].includes(node.name)))
    return { from, to, options: declarations };
  return null;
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
