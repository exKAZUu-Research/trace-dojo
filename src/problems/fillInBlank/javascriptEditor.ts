/* oxlint-disable unicorn/no-null -- CodeMirror uses null when a completion source has no suggestions. */
import {
  type Completion,
  CompletionContext,
  type CompletionResult,
  completionStatus,
  insertCompletionText,
  pickedCompletion,
  snippetCompletion,
  startCompletion,
} from '@codemirror/autocomplete';
import { completionPath, javascriptLanguage, typescriptLanguage } from '@codemirror/lang-javascript';
import { type LRLanguage, syntaxTree } from '@codemirror/language';
import type { EditorState, Extension } from '@codemirror/state';
import { EditorView } from '@codemirror/view';

import { turtleMethodHints } from './turtleMethodHints';

type SyntaxNode = ReturnType<typeof syntaxTree>['topNode'];
const methods: Completion[] = turtleMethodHints.map(([label, result, info]) => ({
  label,
  type: 'method',
  detail: `${result} ${label}()`,
  info,
}));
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
const typescriptKeywords: Completion[] = [
  ['class', 'クラスを定義する'],
  ['extends', 'クラスを継承する'],
  ['implements', 'インターフェースを実装する'],
  ['interface', 'インターフェースを定義する'],
  ['abstract', '抽象クラス・抽象メソッドにする'],
  ['constructor', 'コンストラクタを定義する'],
  ['super', '親クラスを使う'],
  ['this', 'このオブジェクト'],
  ['private', 'クラスの外から使えなくする'],
  ['public', 'クラスの外から使えるようにする'],
  ['readonly', '再代入できないプロパティにする'],
  ['static', 'クラスに属するようにする'],
  ['number', '数値の型'],
  ['string', '文字列の型'],
  ['boolean', '真偽値の型'],
  ['void', '値を返さない関数の型'],
  ['null', '値がないことを表す'],
  ['undefined', '値が設定されていないことを表す'],
  ['of', '配列・文字列の要素を順に取り出す'],
  ['switch', '値によって分岐する'],
  ['case', 'switch の分岐先'],
  ['default', 'どの case にも当てはまらないとき'],
  ['throw', '例外を投げる'],
  ['try', '例外が起きるかもしれない処理'],
  ['catch', '例外を受け止める'],
  ['finally', '例外の有無にかかわらず最後に実行する'],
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

export const javascriptEditor = scriptEditor({
  language: javascriptLanguage,
  keywords,
  completesProgramClassesAfterNew: false,
});
export const typescriptEditor = scriptEditor({
  language: typescriptLanguage,
  keywords: [...keywords, ...typescriptKeywords],
  completesProgramClassesAfterNew: true,
});

interface ScriptLanguage {
  language: LRLanguage;
  keywords: readonly Completion[];
  completesProgramClassesAfterNew: boolean;
}

interface ScriptEditor {
  extensions: Extension[];
  hasIncompletePlaceholders: (source: string) => boolean;
}

function scriptEditor(script: ScriptLanguage): ScriptEditor {
  const { language } = script;
  return {
    extensions: [
      language,
      language.data.of({ autocomplete: (context: CompletionContext) => scriptCompletion(context, script) }),
      EditorView.updateListener.of(({ transactions, view }) => {
        if (transactions.some((tr) => tr.docChanged && tr.isUserEvent('delete'))) resumeMethodCompletion(view);
      }),
      EditorView.domEventHandlers({
        compositionend: (_event, view) => resumeMethodCompletion(view),
      }),
    ],
    hasIncompletePlaceholders: (source: string) => hasIncompletePlaceholders(language, source),
  };
}

function resumeMethodCompletion(view: EditorView): void {
  const { doc, selection } = view.state;
  queueMicrotask(() => {
    const { state } = view;
    if (!view.hasFocus || !state.facet(EditorView.editable) || completionStatus(state)) return;
    if (!selection.main.empty || doc !== state.doc || !selection.eq(state.selection)) return;
    if (!canComplete(state, view)) return;
    const pos = selection.main.head;
    if (!hasArgumentList(syntaxTree(state).resolveInner(pos, -1))) return;
    const path = receiverPath(new CompletionContext(state, pos, true, view));
    if (path && isTurtleReceiver(state, path, pos)) startCompletion(view);
  });
}

function hasIncompletePlaceholders(language: LRLanguage, source: string): boolean {
  if (!source.includes('【')) return false;
  const tree = language.parser.parse(source);
  for (const marker of source.matchAll(/【[1-9]\d*】/g)) {
    const node = tree.resolveInner(marker.index + 1);
    if (!['String', 'TemplateString', 'RegExp', 'LineComment', 'BlockComment'].includes(node.name)) return true;
  }
  return false;
}

function scriptCompletion(context: CompletionContext, script: ScriptLanguage): CompletionResult | null {
  const { state, pos } = context;
  if (!canComplete(state, context.view)) return null;
  const path = receiverPath(context);
  if (!path) return null;
  const tree = syntaxTree(state);
  const from = context.matchBefore(/[\p{ID_Continue}$]*/u)?.from ?? pos;
  if (path.length > 0) {
    if (!isTurtleReceiver(state, path, from)) return null;
    const result = callOptions(methods, from);
    if (!hasArgumentList(tree.resolveInner(pos, -1))) return result;
    return repairOptions(result, from, state.sliceDoc(from, pos));
  }
  const keyword = /\bnew\s*$/.exec(state.sliceDoc(0, from));
  if (keyword && tree.resolveInner(keyword.index + 1).name === 'new') {
    return classCompletion(state, from, script.completesProgramClassesAfterNew);
  }
  return {
    from,
    options: nameOptions(state, from, pos, script.keywords).map((option) => replaceIdentifier(option)),
  };
}

function classCompletion(state: EditorState, from: number, completesProgramClasses: boolean): CompletionResult | null {
  const { bindings } = sourceNames(state, from);
  const classes = completesProgramClasses ? constructibleClasses(bindings) : [];
  if (!bindings.has('Turtle')) classes.push({ label: 'Turtle', type: 'class', detail: '亀を作る' });
  if (classes.length === 0) return null;
  // Without a class name, the parser does not take the parentheses after it for an argument list.
  const hasArguments = completesProgramClasses && /^[\p{ID_Continue}$]*\s*\(/u.test(state.sliceDoc(from));
  return callOptions(classes, from, !hasArguments);
}

function constructibleClasses(bindings: SourceNames['bindings']): Completion[] {
  return [...bindings]
    .filter(([, { binding }]) => {
      const declaration = binding.parent;
      return declaration?.name === 'ClassDeclaration' && !declaration.getChild('abstract');
    })
    .map(([label]) => ({ label, type: 'class' }));
}

function canComplete(state: EditorState, view: EditorView | undefined): boolean {
  return !state.readOnly && !view?.compositionStarted && state.doc.length <= 20_000;
}

function nameOptions(
  state: EditorState,
  from: number,
  pos: number,
  languageKeywords: readonly Completion[]
): Completion[] {
  const { bindings, words } = sourceNames(state, from, pos);
  const options = [...languageKeywords, ...statements];
  if (!bindings.has('Turtle')) options.push(...declarations);
  for (const [label, { binding }] of bindings) {
    if (binding.parent?.name === 'FunctionDeclaration') {
      options.push({ label, type: 'function', detail: 'コード内の関数' });
    } else if (binding.to <= from) {
      options.push({ label, type: binding.parent?.name === 'ClassDeclaration' ? 'class' : 'variable' });
    }
  }
  for (const option of options) words.delete(option.label);
  for (const label of words) options.push({ label, type: 'text', detail: 'コード内の単語' });
  return options;
}

function callOptions(options: Completion[], from: number, call = true): CompletionResult {
  return {
    from,
    validFor: /^[\p{ID_Continue}$]*$/u,
    options: options.map((option) => replaceIdentifier(option, call)),
  };
}

function repairOptions(result: CompletionResult, from: number, text: string): CompletionResult {
  return {
    from,
    options: result.options,
    filter: result.options.some(({ label }) => matchesMethod(label, text)),
    update: (current, start, end, context) => {
      const prefix = context.state.sliceDoc(start, end);
      return /^[\p{ID_Continue}$]*$/u.test(prefix) ? repairOptions(current, start, prefix) : null;
    },
  };
}

// CodeMirror filters Japanese labels by initial character, then substring, then ordered characters.
// Leave scoring to CodeMirror whenever it can show a match.
function matchesMethod(label: string, text: string): boolean {
  if (text.length <= 1) return label.startsWith(text);
  if (text.length === 2) return label.includes(text);
  let matched = 0;
  for (const character of label) {
    if (text[matched] === character) matched++;
  }
  return matched === text.length;
}

function replaceIdentifier(option: Completion, call = false): Completion {
  return {
    ...option,
    apply(view, completion, from, to) {
      const { state } = view;
      const suffix = /^[\p{ID_Continue}$]*/u.exec(state.sliceDoc(to))![0];
      const end = to + suffix.length;
      if (typeof option.apply === 'function') return option.apply(view, completion, from, end);
      const addParens = call && !hasArgumentList(syntaxTree(state).resolveInner(end, -1));
      const text = option.label + (addParens ? '()' : '');
      view.dispatch({ ...insertCompletionText(state, text, from, end), annotations: pickedCompletion.of(completion) });
    },
  };
}

function hasArgumentList(node: SyntaxNode): boolean {
  const callee = node.parent?.name === 'MemberExpression' ? node.parent : node;
  const parent = callee.parent;
  return (parent?.name === 'NewExpression' || parent?.name === 'CallExpression') && !!parent.getChild('ArgList');
}

/** `completionPath` finds no path through `this` or an index, whose last part `[]` stands for any index. */
function receiverPath(context: CompletionContext): readonly string[] | undefined {
  const path = completionPath(context)?.path;
  if (path) return path;
  const { state } = context;
  const node = syntaxTree(state).resolveInner(context.pos, -1);
  const receiver = ['.', 'PropertyName'].includes(node.name) ? node.parent?.firstChild : undefined;
  if (receiver?.name !== 'MemberExpression') return undefined;
  const field = receiver.getChild('PropertyName');
  if (field) return ['this', state.sliceDoc(field.from, field.to)];
  const array = receiver.firstChild;
  return array?.name === 'VariableName' ? [state.sliceDoc(array.from, array.to), '[]'] : undefined;
}

function isTurtleReceiver(state: EditorState, path: readonly string[], pos: number): boolean {
  if (path.length === 1) return isTurtleBinding(state, path[0], pos);
  if (path.length !== 2) return false;
  return path[1] === '[]' ? isTurtleArray(state, path[0], pos) : isTurtleField(state, path[1]);
}

function isTurtleArray(state: EditorState, name: string, pos: number): boolean {
  const annotation = nextCodeNode(sourceNames(state, pos).bindings.get(name)?.binding);
  const elements = annotation?.name === 'TypeAnnotation' && annotation.getChild('ArrayType');
  return !!elements && annotatesTurtle(state, elements);
}

function isTurtleBinding(state: EditorState, name: string, pos: number): boolean {
  const binding = sourceNames(state, pos).bindings.get(name)?.binding;
  let next = nextCodeNode(binding);
  if (next?.name === 'TypeAnnotation') {
    if (annotatesTurtle(state, next)) return true;
    next = nextCodeNode(next);
  }
  if (next?.name !== 'Equals') return false;
  const initializer = nextCodeNode(next);
  if (initializer?.name !== 'NewExpression' || initializer.to > pos) return false;
  return namesTurtle(state, initializer.getChild('VariableName'));
}

/** The receiver's class is not resolved, so every class that declares the field has to annotate it as a turtle. */
function isTurtleField(state: EditorState, name: string): boolean {
  const declarations: SyntaxNode[] = [];
  syntaxTree(state).iterate({
    enter({ name: type, node }) {
      const field = type === 'PropertyDeclaration' && node.getChild('PropertyDefinition');
      if (field && state.sliceDoc(field.from, field.to) === name) declarations.push(node);
    },
  });
  return (
    declarations.length > 0 &&
    declarations.every((declaration) => {
      const annotation = declaration.getChild('TypeAnnotation');
      return !!annotation && annotatesTurtle(state, annotation);
    })
  );
}

function annotatesTurtle(state: EditorState, annotation: SyntaxNode): boolean {
  const type = annotation.getChild('TypeName');
  return (
    !!type &&
    namesTurtle(state, type) &&
    !sourceNames(state, type.from, type.from, 'TypeDefinition').bindings.has('Turtle')
  );
}

function namesTurtle(state: EditorState, type: SyntaxNode | null): boolean {
  return (
    !!type && state.sliceDoc(type.from, type.to) === 'Turtle' && !sourceNames(state, type.from).bindings.has('Turtle')
  );
}

function nextCodeNode(node: SyntaxNode | undefined): SyntaxNode | undefined {
  let next = node?.nextSibling;
  while (next?.name === 'BlockComment' || next?.name === 'LineComment') next = next.nextSibling;
  return next ?? undefined;
}

interface SourceNames {
  bindings: Map<string, { binding: SyntaxNode; scopeSize: number }>;
  words: Set<string>;
}

function sourceNames(
  state: EditorState,
  from: number,
  pos = from,
  definition: 'VariableDefinition' | 'TypeDefinition' = 'VariableDefinition'
): SourceNames {
  const bindings: SourceNames['bindings'] = new Map();
  const words = new Set<string>();
  syntaxTree(state).iterate({
    enter(ref) {
      if (![definition, 'VariableName', 'PropertyName', 'PropertyDefinition'].includes(ref.name)) return;
      const name = state.sliceDoc(ref.from, ref.to);
      if (from < pos && (ref.from > from || ref.to < pos)) words.add(name);
      if (ref.name !== definition) return;
      const binding = ref.node;
      const scope = bindingScope(binding);
      if (!scope || from < scope.from || from > scope.to) return;
      const scopeSize = scope.to - scope.from;
      const prior = bindings.get(name);
      if (!prior || scopeSize < prior.scopeSize || (scopeSize === prior.scopeSize && ref.from <= from)) {
        bindings.set(name, { binding, scopeSize });
      }
    },
  });
  return { bindings, words };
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
