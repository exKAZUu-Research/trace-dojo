import { CompletionContext, type CompletionSource } from '@codemirror/autocomplete';
import { EditorState } from '@codemirror/state';
import { expect, test } from 'vitest';

import { rustEditor } from '../../src/problems/fillInBlank/rustEditor';

const turtleMethods = ['前に進む', '後に戻る', '右を向く', '左を向く', '前に進めるか', '前のマスが塗られているか'];
const walker = 'struct Walker {\n    t: Turtle,\n    speed: i32,\n}\n';

test.each([
  ['a turtle', 'fn main() {\n    let mut 亀 = Turtle::new(1, 2);\n    亀.', turtleMethods],
  ['a borrowed turtle', 'fn walk(t: &mut Turtle, count: i32) {\n    t.', turtleMethods],
  ['a turtle field', `${walker}impl Walker {\n    fn walk(&mut self) {\n        self.t.`, turtleMethods],
  ['a field of another type', `${walker}impl Walker {\n    fn walk(&mut self) {\n        self.speed.`, undefined],
  [
    'a struct whose name is a turtle in another function',
    `fn walk(t: &mut Turtle) {}\nfn main() {\n    let mut t = Walker::new(1);\n    t.`,
    undefined,
  ],
  [
    'a name declared as a turtle only in a comment',
    'fn main() {\n    // let t = Turtle::new(1, 2);\n    t.',
    undefined,
  ],
  ['a name rebound to a number', 'fn main() {\n    let t = Turtle::new(1, 2);\n    let t = 3;\n    t.', undefined],
])('completes turtle methods only after %s', async (_, doc, expected) => {
  expect(await completionsAfter(doc)).toEqual(expected);
});

test('completes keywords and the names of the program', async () => {
  const labels = await completionsAfter('fn 線を描く(size: i32) {\n    // hidden\n    l');
  expect(labels).toEqual(expect.arrayContaining(['let', 'loop', 'Turtle', '線を描く', 'size']));
  expect(labels).not.toContain('hidden');
});

async function completionsAfter(doc: string): Promise<string[] | undefined> {
  const state = EditorState.create({ doc, extensions: rustEditor.extensions });
  const [complete] = state.languageDataAt<CompletionSource>('autocomplete', doc.length);
  const result = await complete?.(new CompletionContext(state, doc.length, false));
  return result?.options.map(({ label }) => label);
}
