import {
  type Completion,
  CompletionContext,
  type CompletionResult,
  type CompletionSource,
} from '@codemirror/autocomplete';
import { EditorState, type TransactionSpec } from '@codemirror/state';
import type { EditorView } from '@codemirror/view';
import { expect, test } from 'vitest';

import { lecturesByCourse, sourcesById } from '../../src/problems/courses/mainEntries';
import { zigEditor } from '../../src/problems/fillInBlank/zigEditor';

const turtleMethods = [
  '@"前に進む"',
  '@"後に戻る"',
  '@"右を向く"',
  '@"左を向く"',
  '@"前に進めるか"',
  '@"前のマスが塗られているか"',
];
const walker = 'const Walker = struct {\n    t: Turtle,\n    speed: i32,\n';

test.each([
  ['a turtle', 'pub fn main() void {\n    const t = Turtle.init(1, 2);\n    t.', turtleMethods],
  ['a turtle whose quoted method is begun', 'fn walk(t: Turtle) void {\n    t.@"前', turtleMethods],
  [
    'a turtle after an optional was unwrapped',
    'pub fn main() void {\n    const o: ?i32 = 1;\n    const n = o.?;\n    const t = Turtle.init(n, 2);\n    t.',
    turtleMethods,
  ],
  ['a value of another type', 'pub fn main() void {\n    const n: i32 = 1;\n    n.', undefined],
  ['a struct', `${walker}\n    fn walk(self: *Walker) void {\n        self.`, ['t', 'speed', 'walk']],
  [
    'a name declared as a turtle only in a comment',
    'pub fn main() void {\n    // const t = Turtle.init(1, 2);\n    t.',
    undefined,
  ],
  ['a turtle in a comment', 'pub fn main() void {\n    const t = Turtle.init(1, 2);\n    // t.', undefined],
  ['a turtle in a string', 'pub fn main() void {\n    const t = Turtle.init(1, 2);\n    const s = "t.', undefined],
])('completes the members of %s', async (_, doc, expected) => {
  expect(await completionsAfter(doc)).toEqual(expected);
});

test('completes keywords and the names of the program', async () => {
  const labels = await completionsAfter('fn drawLine(size: i32) void {\n    // hidden\n    d');
  expect(labels).toEqual(expect.arrayContaining(['while', 'defer', 'Turtle', 'drawLine', 'size']));
  expect(labels).not.toContain('hidden');
});

test.each(
  ['zigTuBeginner1', 'zigTuBeginner2'].flatMap((courseId) =>
    lecturesByCourse.get(courseId)!.flatMap(({ challenge }) => challenge.regular)
  )
)('completes every turtle call of %s', async (id) => {
  const { program } = sourcesById.get(id)!;
  const calls = [...program.matchAll(/\.(?=@")/g)];
  expect(calls).not.toEqual([]);
  for (const { index } of calls)
    expect(await completionsAfter(program, index + 1), program.slice(0, index + 1)).toEqual(turtleMethods);
});

test.each([
  ['a parameter', 'fn walk(t: Tur', 'Turtle'],
  ['a struct', 'const Walker = struct {\n    t: Tur', 'Turtle'],
  ['an array type', 'pub fn main() void {\n    const turtles = [_]Tur', 'Turtle'],
  ['a field value', 'pub fn main() void {\n    const w = Walker{ .t = Tur', 'Turtle.init()'],
])('inserts what belongs in %s for a turtle', async (_, doc, expected) => {
  const options = await optionsAfter(doc);
  expect(options?.find(({ label }) => label === 'Turtle')?.apply).toBe(expected);
});

test.each([
  ['', '@"右を向く"();', '();'],
  ['左', '@"右を向く"();', '();'],
  ['@', '"右を向く"();', '();'],
  ['@"', '右を向く"();', '();'],
  ['@"右を', '向く"();', '();'],
  ['@"右を向く', '"();', '();'],
  ['@"右を', '向く();', '();'],
  ['@"右を', '向く', '()'],
  ['@"右', ' を向く"();', '();'],
  ['', '@"右を向く()"();', '();'],
  ['@"右を', '向く + "x";', '() + "x";'],
])('replaces a whole turtle call at `t.%s|%s`', async (typed, rest, left) => {
  const head = 'pub fn main() void {\n    const t = Turtle.init(1, 2);\n    t.';
  const doc = head + typed + rest;
  const pos = head.length + typed.length;
  const { from, to, options } = (await completeAt(doc, pos))!;
  // CodeMirror filters the options by the text up to `to`, which must not hold the name to be replaced.
  expect(to).toBeUndefined();
  const option = options.find(({ displayLabel }) => displayLabel === '@"左を向く"')!;
  let state = EditorState.create({ doc });
  const view = { state, dispatch: (spec: TransactionSpec) => (state = state.update(spec).state) };
  if (typeof option.apply === 'function') option.apply(view as unknown as EditorView, option, from, pos);
  expect(state.doc.toString()).toBe(`${head}@"左を向く"${left}`);
});

async function completionsAfter(doc: string, position?: number): Promise<string[] | undefined> {
  const options = await optionsAfter(doc, position);
  return options?.map(({ label, displayLabel }) => displayLabel ?? label);
}

async function optionsAfter(doc: string, position?: number): Promise<readonly Completion[] | undefined> {
  const result = await completeAt(doc, position);
  return result?.options;
}

async function completeAt(doc: string, position = doc.length): Promise<CompletionResult | undefined> {
  const state = EditorState.create({ doc, extensions: zigEditor.extensions });
  // The mode's own word list would be a second source, which also completes inside strings and comments.
  const [complete, ...others] = state.languageDataAt<CompletionSource>('autocomplete', position);
  expect(others).toEqual([]);
  return (await complete?.(new CompletionContext(state, position, false))) ?? undefined;
}
