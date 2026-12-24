import { type Completion, CompletionContext, type CompletionSource } from '@codemirror/autocomplete';
import { EditorState } from '@codemirror/state';
import { expect, test } from 'vitest';

import { lecturesByCourse, sourcesById } from '../../src/problems/courses/mainEntries';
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

test.each(
  ['rustTuBeginner1', 'rustTuBeginner2'].flatMap((courseId) =>
    lecturesByCourse.get(courseId)!.flatMap(({ challenge }) => challenge.regular)
  )
)('completes every turtle call of %s', async (id) => {
  const { program } = sourcesById.get(id)!;
  const calls = [...program.matchAll(new RegExp(String.raw`\.(?=(?:${turtleMethods.join('|')})\()`, 'g'))];
  expect(calls).not.toEqual([]);
  for (const { index } of calls)
    expect(await completionsAfter(program, index + 1), program.slice(0, index + 1)).toEqual(turtleMethods);
});

test.each([
  ['a parameter', 'fn walk(t: &mut Tur', 'Turtle'],
  ['a struct', 'struct Walker {\n    t: Tur', 'Turtle'],
  ['a return type', 'fn make() -> Tur', 'Turtle'],
  ['a field value', 'fn main() {\n    let w = Walker {\n        t: Tur', 'Turtle::new()'],
])('inserts what belongs in %s for a turtle', async (_, doc, expected) => {
  const options = await optionsAfter(doc);
  expect(options?.find(({ label }) => label === 'Turtle')?.apply).toBe(expected);
});

async function completionsAfter(doc: string, position?: number): Promise<string[] | undefined> {
  const options = await optionsAfter(doc, position);
  return options?.map(({ label }) => label);
}

async function optionsAfter(doc: string, position = doc.length): Promise<readonly Completion[] | undefined> {
  const state = EditorState.create({ doc, extensions: rustEditor.extensions });
  const [complete] = state.languageDataAt<CompletionSource>('autocomplete', position);
  const result = await complete?.(new CompletionContext(state, position, false));
  return result?.options;
}
