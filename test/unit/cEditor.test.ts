import { completeFromList, type Completion, CompletionContext, type CompletionSource } from '@codemirror/autocomplete';
import { ensureSyntaxTree, getIndentation, indentString } from '@codemirror/language';
import { EditorState, type Transaction } from '@codemirror/state';
import { assert, expect, test } from 'vitest';

import { sourcesById } from '../../src/problems/courses/mainEntries';
import { cEditor } from '../../src/problems/fillInBlank/cEditor';

const turtleFunctions = ['前に進む', '後に戻る', '右を向く', '左を向く', '前に進めるか', '前のマスが塗られているか'];
const walker = `typedef struct Walker Walker;

struct Walker {
  Turtle *t;
  int steps[2];
  int speed;
  void (*draw)(Walker *self);
};
`;

test('completes the turtle functions, keywords and names of the program', async () => {
  const labels = labelsOf(await completionsAfter(`${walker}\nint main(void) {\n  int 歩数 = 0x1F;\n  a`));
  expect(labels).toEqual(
    expect.arrayContaining([...turtleFunctions, 'new_turtle', 'strlen', 'while', 'Walker', '歩数'])
  );
  expect(new Set(labels).size).toBe(labels.length);
  expect(labels).not.toContain('a');
  expect(labels).not.toContain('x1F');
});

test.each([
  ['a struct', 'int main(void) {\n  Walker w = {new_turtle(1, 2), {1, 2}, 3, draw_line};\n  w.'],
  ['a pointer to a struct', 'void move(Walker *self) {\n  self->'],
])('completes only member names after %s', async (_, code) => {
  expect(labelsOf(await completionsAfter(`${walker}\n${code}`))).toEqual(['t', 'steps', 'speed', 'draw']);
});

test.each([
  ['a variable', 'int main(void) {\n  Turtle *t1 = new_turtle(1, 2);\n  ', 't1'],
  ['a parameter', 'void corner(Turtle *相棒) {\n  ', '相棒'],
  ['a member', 'void move(Walker *self) {\n  ', 'self->t'],
  ['a member of a variable', 'int main(void) {\n  Walker w = {new_turtle(1, 2), {1, 2}, 3, draw_line};\n  ', 'w.t'],
  [
    'a member of a nested struct',
    'typedef struct {\n  Walker base;\n  int size;\n} Curve;\n\nvoid draw_curve(Curve *self) {\n  ',
    'self->base.t',
  ],
  [
    'a member of a struct defined in another',
    'typedef struct {\n  int size;\n  struct { Turtle *t; } base;\n} Curve;\n\nvoid draw_curve(Curve *self) {\n  ',
    'self->base.t',
  ],
  ['an element', 'int main(void) {\n  Turtle *turtles[2];\n  ', 'turtles[0]'],
  ['an element of a row', 'int main(void) {\n  Turtle *grid[sizes[1]][3];\n  ', 'grid[0][0]'],
  ['a constant pointer', 'void move(const Walker *const *const self, Turtle *const * const *t1) {\n  ', '**t1'],
  ['the last of several declarators', 'int main(void) {\n  Turtle *t1, *t2;\n  ', 't2'],
  ['a program with a blank', 'int main(void) {\n  Turtle *t1 = new_turtle(1, 2);\n  【1】;\n  ', 't1'],
  ['a global variable', 'Turtle *shared;\n\nvoid corner(Turtle *t) {\n}\n\nint main(void) {\n  ', 'shared'],
  ['a variable named after a keyword', 'int main(void) {\n  Turtle *const亀 = new_turtle(1, 2);\n  ', 'const亀'],
  ['the function of the cursor', 'void corner(Turtle *t) {\n}\n\nint main(void) {\n  // Turtle *u\n  ', '亀'],
])('passes the turtle held in %s to a turtle function', async (_, code, turtle) => {
  const state = EditorState.create({ doc: `${walker}\n${code}前`, extensions: cEditor.extensions });
  const completions = await completionsIn(state);
  const forward = completions.find(({ label }) => label === '前に進む');
  assert(typeof forward?.apply === 'function');
  let completed = '';
  forward.apply(
    { state, dispatch: (transaction: Transaction) => (completed = transaction.newDoc.toString()) } as never,
    forward,
    state.doc.length - 1,
    state.doc.length
  );
  expect(completed).toBe(`${walker}\n${code}前に進む(${turtle})`);
});

test.each([
  ['a comment', 'int main(void) {\n  // wh'],
  ['a string', 'int main(void) {\n  char text[] = "wh'],
])('completes nothing in %s', async (_, code) => {
  expect(await completionsAfter(code)).toEqual([]);
});

test.each(
  [...sourcesById.values()]
    .filter(({ courseId }) => courseId.startsWith('cTu'))
    .map(({ sourceId, program }) => ({ sourceId, program: program.replaceAll(/<(\d+)-\d+>/g, '$1') }))
)('$sourceId indents as clang-format does', ({ program }) => {
  const lines = program.split('\n');
  const state = EditorState.create({ doc: program, extensions: cEditor.extensions });
  // The editor parses in short slices, which on a busy machine may end before the last line.
  ensureSyntaxTree(state, program.length, 10_000);
  for (const [index, line] of lines.entries()) {
    // Statements alone follow their block's depth; clang-format aligns the later lines of a list or an expression.
    const startsStatement = /[;{}:]$|^$/.test(lines[index - 1]?.replace(/\s*\/\/.*$/, '') ?? '');
    if (!line.trim() || !startsStatement || line.trimStart().startsWith('{')) continue;
    const position = state.doc.line(index + 1).from;
    const indentation = getIndentation(state, position) ?? 0;
    expect([index + 1, line]).toEqual([index + 1, indentString(state, indentation) + line.trimStart()]);
  }
});

async function completionsAfter(doc: string): Promise<readonly Completion[]> {
  return completionsIn(EditorState.create({ doc, extensions: cEditor.extensions }));
}

/** What CodeMirror offers at the end of the program: a language may bring word lists beside the editor's own source. */
async function completionsIn(state: EditorState): Promise<readonly Completion[]> {
  const position = state.doc.length;
  const sources = state.languageDataAt<CompletionSource | string[]>('autocomplete', position);
  const context = new CompletionContext(state, position, false);
  const results = await Promise.all(
    sources.map((source) => (Array.isArray(source) ? completeFromList(source) : source)(context))
  );
  return results.flatMap((result) => result?.options ?? []);
}

function labelsOf(completions: readonly Completion[]): string[] {
  return completions.map(({ label }) => label);
}
