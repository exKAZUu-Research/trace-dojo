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
import type { isTurtleReceiver } from './typescriptReceiver';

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

const turtleType: Completion = { label: 'Turtle', detail: '亀の型', type: 'class' };
let checkerFilesDownloaded = false;

export const javascriptEditor = scriptEditor({
  language: javascriptLanguage,
  keywords,
  isTurtleReceiver: isConstructedTurtle,
  completesClassesAfterNew: false,
});
export const typescriptEditor = scriptEditor({
  language: typescriptLanguage,
  keywords: [...keywords, ...typescriptKeywords],
  isTurtleReceiver: isTypedTurtle,
  completesClassesAfterNew: true,
});

interface ScriptLanguage {
  language: LRLanguage;
  keywords: readonly Completion[];
  /** @param from Where the member name being completed starts. */
  isTurtleReceiver: (context: CompletionContext, from: number) => boolean | Promise<boolean>;
  completesClassesAfterNew: boolean;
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
    const context = new CompletionContext(state, pos, true, view);
    if (followsDot(state, nameStart(context))) startCompletion(view);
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

async function scriptCompletion(context: CompletionContext, script: ScriptLanguage): Promise<CompletionResult | null> {
  const { state, pos } = context;
  if (!canComplete(state, context.view)) return null;
  const tree = syntaxTree(state);
  const from = nameStart(context);
  if (await script.isTurtleReceiver(context, from)) {
    const result = callOptions(methods, from);
    if (!hasArgumentList(tree.resolveInner(pos, -1))) return result;
    return repairOptions(result, from, state.sliceDoc(from, pos));
  }
  if (completionPath(context)?.path.length !== 0) return null;
  const keyword = /\bnew\s*$/.exec(state.sliceDoc(0, from));
  if (keyword && tree.resolveInner(keyword.index + 1).name === 'new') {
    return classCompletion(state, from, script.completesClassesAfterNew);
  }
  return {
    from,
    options: nameOptions(state, from, pos, script.keywords).map((option) => replaceIdentifier(option)),
  };
}

function nameStart(context: CompletionContext): number {
  return context.matchBefore(/[\p{ID_Continue}$]*/u)?.from ?? context.pos;
}

function followsDot(state: EditorState, from: number): boolean {
  return /\.\s*$/.test(state.sliceDoc(0, from));
}

function classCompletion(state: EditorState, from: number, completesClasses: boolean): CompletionResult | null {
  const { bindings } = sourceNames(state, from);
  const classes = completesClasses ? constructibleClasses(bindings) : [];
  if (!bindings.has('Turtle')) classes.push({ label: 'Turtle', type: 'class', detail: '亀を作る' });
  if (completesClasses && !bindings.has('Error')) classes.push({ label: 'Error', type: 'class', detail: '例外を作る' });
  if (classes.length === 0) return null;
  // Without a class name, the parser does not take the parentheses after it for an argument list.
  const hasArguments = completesClasses && /^[\p{ID_Continue}$]*\s*\(/u.test(state.sliceDoc(from));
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
  if (!bindings.has('Turtle')) options.push(...(isInTypeAnnotation(state, pos) ? [turtleType] : declarations));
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

function isInTypeAnnotation(state: EditorState, pos: number): boolean {
  let node: SyntaxNode | null = syntaxTree(state).resolveInner(pos, -1);
  while (node && node.name !== 'TypeAnnotation') node = node.parent;
  return node !== null;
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

function isConstructedTurtle(context: CompletionContext, from: number): boolean {
  const path = completionPath(context)?.path;
  return path?.length === 1 && isTurtleBinding(context.state, path[0], from);
}

async function isTypedTurtle({ state, view }: CompletionContext, from: number): Promise<boolean> {
  if (!followsDot(state, from)) return false;
  const isTurtle = await loadReceiverCheck();
  // CodeMirror closes the list on blur, but not one that a slow load opens afterwards.
  if (!isTurtle || (view && !view.hasFocus)) return false;
  return isTurtle(state.doc.toString(), from);
}

/** Loads the type checker, which only the TypeScript editor needs and the server, which renders it too, must not load. */
async function loadReceiverCheck(): Promise<typeof isTurtleReceiver | undefined> {
  try {
    if (!checkerFilesDownloaded) {
      // The checker's modules download these files while they are evaluated, and a module that failed stays failed until
      // the page reloads. Filling the HTTP cache first lets a later completion retry after a lost connection.
      const { readWasm } = await import('#interpreterWasm');
      await Promise.all([
        readWasm('@willbooster/web-tree-sitter/web-tree-sitter.wasm'),
        readWasm('@willbooster/tree-sitter-typescript/tree-sitter-typescript.wasm'),
      ]);
      checkerFilesDownloaded = true;
    }
    const module = await import('./typescriptReceiver');
    return module.isTurtleReceiver;
  } catch {
    return;
  }
}

function isTurtleBinding(state: EditorState, name: string, pos: number): boolean {
  const binding = sourceNames(state, pos).bindings.get(name)?.binding;
  const assignment = nextCodeNode(binding);
  if (assignment?.name !== 'Equals') return false;
  const initializer = nextCodeNode(assignment);
  if (initializer?.name !== 'NewExpression' || initializer.to > pos) return false;
  const type = initializer.getChild('VariableName');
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

function sourceNames(state: EditorState, from: number, pos = from): SourceNames {
  const bindings: SourceNames['bindings'] = new Map();
  const words = new Set<string>();
  syntaxTree(state).iterate({
    enter(ref) {
      if (!['VariableDefinition', 'VariableName', 'PropertyName', 'PropertyDefinition'].includes(ref.name)) return;
      const name = state.sliceDoc(ref.from, ref.to);
      if (from < pos && (ref.from > from || ref.to < pos)) words.add(name);
      if (ref.name !== 'VariableDefinition') return;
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
