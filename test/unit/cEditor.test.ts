import { type Completion, CompletionContext, type CompletionSource } from '@codemirror/autocomplete';
import { ensureSyntaxTree, getIndentation, indentString } from '@codemirror/language';
import { EditorState } from '@codemirror/state';
import { expect, test } from 'vitest';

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
  const labels = labelsOf(await completionsAfter(`${walker}\nint main(void) {\n  int 歩数 = 3;\n  a`));
  expect(labels).toEqual(expect.arrayContaining([...turtleFunctions, 'new_turtle', 'while', 'Walker', '歩数']));
  expect(new Set(labels).size).toBe(labels.length);
  expect(labels).not.toContain('a');
});

test.each([
  ['a struct', 'int main(void) {\n  Walker w = {new_turtle(1, 2), {1, 2}, 3, draw_line};\n  w.'],
  ['a pointer to a struct', 'void move(Walker *self) {\n  self->'],
])('completes only member names after %s', async (_, code) => {
  expect(labelsOf(await completionsAfter(`${walker}\n${code}`))).toEqual(['t', 'steps', 'speed', 'draw']);
});

test.each([
  ['a comment', 'int main(void) {\n  // 前'],
  ['a string', 'int main(void) {\n  char text[] = "前'],
])('completes nothing in %s', async (_, code) => {
  expect(await completionsAfter(code)).toBeUndefined();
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

async function completionsAfter(doc: string): Promise<readonly Completion[] | undefined> {
  const state = EditorState.create({ doc, extensions: cEditor.extensions });
  const [complete] = state.languageDataAt<CompletionSource>('autocomplete', doc.length);
  const result = await complete?.(new CompletionContext(state, doc.length, false));
  return result?.options;
}

function labelsOf(completions: readonly Completion[] | undefined): string[] {
  return (completions ?? []).map(({ label }) => label);
}
