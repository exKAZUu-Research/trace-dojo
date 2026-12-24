import { completeFromList, type Completion, CompletionContext, type CompletionSource } from '@codemirror/autocomplete';
import { getIndentUnit, indentString } from '@codemirror/language';
import { EditorState } from '@codemirror/state';
import { expect, test } from 'vitest';

import { sourcesById } from '../../src/problems/courses/mainEntries';
import { goEditor } from '../../src/problems/fillInBlank/goEditor';

const turtleMethods = ['前に進む', '後に戻る', '右を向く', '左を向く', '前に進めるか', '前のマスが塗られているか'];
const myTurtle = `package main

type MyTurtle struct {
	t     *Turtle
	speed int
}

func (m *MyTurtle) moveForward() {
	m.t.前に進む()
}

type FastTurtle struct {
	*MyTurtle
	turbo bool
}

func newPair() (*Turtle, int) {
	return NewTurtle(1, 2), 3
}
`;
const members = ['t', 'speed', 'moveForward'];

test.each([
  ['a turtle', 'func main() {\n\t亀 := NewTurtle(1, 2)\n\t亀.', turtleMethods],
  ['a turtle parameter', 'func walk(亀 *Turtle, count int) {\n\t亀.', turtleMethods],
  ['a turtle in a group of parameters', 'func cross(first, second *Turtle) {\n\tfirst.', turtleMethods],
  ['a turtle field', 'func (m *MyTurtle) turn() {\n\tm.t.', turtleMethods],
  ['a field of an embedded type', 'func (f *FastTurtle) turn() {\n\tf.t.', turtleMethods],
  ['a slice element', 'func main() {\n\tts := make([]*Turtle, 3)\n\tts[0].', turtleMethods],
  [
    'a loop variable',
    'func main() {\n\tts := []*Turtle{NewTurtle(1, 2)}\n\tfor _, t := range ts {\n\t\tt.',
    turtleMethods,
  ],
  ['an alias', 'func main() {\n\tfirst := NewTurtle(1, 2)\n\talias := first\n\talias.', turtleMethods],
  ['one of several results', 'func main() {\n\t亀, n := newPair()\n\t亀.', turtleMethods],
  ['a turtle in a program with a blank', 'func main() {\n\tt := NewTurtle(1, 2)\n\t【1】\n\tt.', turtleMethods],
  ['a turtle after a block comment', 'func main() {\n\tt := NewTurtle(1, 2) /* t := 3\n*/\n\tt.', turtleMethods],
  ['a struct', 'func main() {\n\tt := &MyTurtle{t: NewTurtle(1, 2), speed: 2}\n\tt.', members],
  [
    'a struct whose name is a turtle in a closed block',
    'func main() {\n\tt := &MyTurtle{}\n\t{\n\t\tt := NewTurtle(1, 2)\n\t\tt.前に進む()\n\t}\n\tt.',
    members,
  ],
  ['an embedding struct', 'func main() {\n\tf := &FastTurtle{}\n\tf.', ['MyTurtle', 'turbo', ...members]],
  ['a package', 'func main() {\n\tn, _ := strconv.', ['Atoi', 'Itoa']],
  ['a number', 'func main() {\n\tn := 3\n\tn.', undefined],
  ['a comment', 'func main() {\n\tt := NewTurtle(1, 2)\n\t// t.', undefined],
  ['a string', 'func main() {\n\tt := NewTurtle(1, 2)\n\tlabel := "t.', undefined],
])('completes the members of %s', async (_, doc, expected) => {
  expect(labelsOf(await completionsAfter(`${myTurtle}\n${doc}`))).toEqual(expected);
});

test('completes keywords, the names of the program and the fields of a literal', async () => {
  const labels = labelsOf(
    await completionsAfter(`${myTurtle}\nfunc 線を描く(size int) {\n\t// hidden\n\tm := &MyTurtle{s`)
  );
  expect(labels).toEqual(expect.arrayContaining(['switch', 'NewTurtle', 'MyTurtle', '線を描く', 'size', 'speed']));
  expect(labels).not.toContain('hidden');
  expect(labels).not.toContain('s');
  expect(new Set(labels).size).toBe(labels?.length);
});

test.each([
  ['a statement', 't.|', '前に進む', '前に進む()'],
  ['a statement in parentheses', '(t.|)', '前に進む', '前に進む()'],
  ['a deferred call', 'defer t.|', '前に進む', '前に進む()'],
  ['an argument', 'act(1, t.|)', '前に進む', '前に進む'],
  ['an argument in parentheses', 'act(1, (t.|))', '前に進む', '前に進む'],
  ['an assigned value', 'f := t.|', '右を向く', '右を向く'],
  ['a condition', 'if t.| {\n\t}', '前に進めるか', '前に進めるか()'],
  ['an argument with a result', 'act(t.|)', '前に進めるか', '前に進めるか()'],
])('inserts a turtle method as %s needs it', async (_, statement, label, expected) => {
  const doc = `func main() {\n\tt := NewTurtle(1, 2)\n\t${statement}\n}`;
  const completions = await completionsAt(doc.replace('|', ''), doc.indexOf('|'));
  expect(completions?.find((completion) => completion.label === label)?.apply).toBe(expected);
});

test('indents with a tab', () => {
  const state = EditorState.create({ extensions: goEditor.extensions });
  expect(indentString(state, getIndentUnit(state))).toBe('\t');
});

test.each(
  [...sourcesById.values()]
    .filter(({ courseId }) => courseId.startsWith('go'))
    .map(({ sourceId, program }) => ({ sourceId, program: program.replaceAll(/<(\d+)-\d+>/g, '$1') }))
)('$sourceId is offered each of its names that a blank hides', async ({ program }) => {
  const code = program.replaceAll(/\/\/.*|"[^"]*"|^type [^}]*\}/gm, (text) => ' '.repeat(text.length));
  // A declaration introduces a name of the learner's choice.
  const declares = /\b(?:func|package)\s+$|\bfunc \((?:[^)]*\) )?$/u;
  for (const { 0: name, index } of code.matchAll(/(?<![\p{L}_\d])[\p{L}_][\p{L}_\d]*/gu)) {
    const line = code.slice(code.lastIndexOf('\n', index) + 1, index);
    if (name === '_' || declares.test(line) || /^(?:, [\p{L}_\d]+)* :=/u.test(code.slice(index + name.length)))
      continue;
    const end = index + name.length;
    const doc = program.slice(0, index) + name[0] + program.slice(end);
    expect([doc.slice(0, index + 1), labelsOf(await completionsAt(doc, index + 1))]).toEqual([
      doc.slice(0, index + 1),
      expect.arrayContaining([name]),
    ]);
  }
});

function completionsAfter(doc: string): Promise<readonly Completion[] | undefined> {
  return completionsAt(doc, doc.length);
}

/** What CodeMirror offers: a language may bring word lists beside the editor's own source. */
async function completionsAt(doc: string, position: number): Promise<readonly Completion[] | undefined> {
  const state = EditorState.create({ doc, extensions: goEditor.extensions });
  const context = new CompletionContext(state, position, false);
  const results = await Promise.all(
    state
      .languageDataAt<CompletionSource | string[]>('autocomplete', position)
      .map((source) => (Array.isArray(source) ? completeFromList(source) : source)(context))
  );
  const options = results.flatMap((result) => result?.options ?? []);
  return options.length > 0 ? options : undefined;
}

function labelsOf(completions: readonly Completion[] | undefined): string[] | undefined {
  return completions?.map(({ label }) => label);
}
