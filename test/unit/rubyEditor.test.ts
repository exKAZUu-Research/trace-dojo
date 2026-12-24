import { type Completion, CompletionContext, type CompletionSource } from '@codemirror/autocomplete';
import { getIndentation } from '@codemirror/language';
import { EditorState } from '@codemirror/state';
import { expect, test } from 'vitest';

import { lecturesByCourse, sourcesById } from '../../src/problems/courses/mainEntries';
import { rubyEditor } from '../../src/problems/fillInBlank/rubyEditor';

const turtleMethods = ['前に進む', '後に戻る', '右を向く', '左を向く', '前に進めるか', '前のマスが塗られているか'];
const challengePrograms = ['rubyTuBeginner1', 'rubyTuBeginner2'].flatMap((courseId) =>
  lecturesByCourse
    .get(courseId)!
    .flatMap(({ challenge }) => challenge.regular)
    .map((id) => ({ id, program: sourcesById.get(id)!.program.replaceAll(/<(\d+)-\d+>/g, '$1') }))
);

test.each(challengePrograms)('completes every turtle call of $id', async ({ program }) => {
  const calls = [...program.matchAll(new RegExp(String.raw`\.(?=${turtleMethods.join('|')})`, 'g'))];
  expect(calls).not.toEqual([]);
  for (const { index } of calls)
    expect(await completionsAfter(program, index + 1), program.slice(0, index + 1)).toEqual(turtleMethods);
});

// A learner has to be able to complete what a blank hides, which is never a name in a `def` or a symbol.
test.each(challengePrograms)('completes the other words of $id', async ({ program }) => {
  const code = program.replaceAll(/"[^"]*"|'[^']*'/g, (text) => ' '.repeat(text.length));
  for (const { 0: word, index } of code.matchAll(/(?<!\bdef (?:self\.)?)(?<![\p{L}_\d:])@{0,2}[\p{L}_][\p{L}_\d]*/gu)) {
    const isOnlyUse = code.split(new RegExp(String.raw`(?<![\p{L}_\d@])${word}(?![\p{L}_\d])`, 'u')).length <= 2;
    const labels = (await completionsAfter(program, index + 1)) ?? [];
    if (!labels.includes(word) && !isOnlyUse) expect.fail(`${word} in ${program.slice(0, index)}`);
  }
});

test.each([
  ['a string', 't = Turtle.new\nx = "t.'],
  ['a comment', 't = Turtle.new\n# t.'],
])('completes nothing in %s', async (_, doc) => {
  expect(await completionsAfter(doc)).toBeUndefined();
});

test.each([
  ['a number', 't = Turtle.new\nn = 3\nn.'],
  ['an array of turtles', 'turtles = [Turtle.new(1, 2)]\nturtles.'],
  ['an object of the program', 'class Walker\n  def walk\n  end\nend\nw = Walker.new\nw.'],
])('completes no turtle method after %s', async (_, doc) => {
  const labels = await completionsAfter(doc);
  expect(labels).toEqual(expect.arrayContaining(['times', 'each']));
  expect(labels).not.toEqual(expect.arrayContaining([turtleMethods[0]]));
});

test('completes instance variables with their sigil once', async () => {
  const doc = 'class Walker\n  def initialize\n    @t = Turtle.new\n    @speed = 1\n  end\n\n  def walk\n    @s';
  const options = await optionsAfter(doc);
  expect(options?.from).toBe(doc.length - 2);
  expect(options?.options.map(({ label }) => label)).toEqual(['@t', '@speed']);
});

test.each([
  ['the end of a block', '3.times do\n  t.前に進む\n  end', 0],
  ['a when clause', 'case x\nwhen 1\n  t.前に進む\n  when', 0],
  ['an ensure clause', 'def 進む(t)\n  t.前に進む\n  ensure', 0],
  ['the body of a block', '3.times do\nt.前に進む', 2],
])('indents %s', (_, doc, expected) => {
  const state = createState(doc);
  expect(getIndentation(state, state.doc.line(state.doc.lines).from)).toBe(expected);
});

async function completionsAfter(doc: string, position?: number): Promise<string[] | undefined> {
  const result = await optionsAfter(doc, position);
  return result?.options.map(({ label }) => label);
}

async function optionsAfter(
  doc: string,
  position = doc.length
): Promise<{ from: number; options: readonly Completion[] } | undefined> {
  const state = createState(doc);
  const [complete] = state.languageDataAt<CompletionSource>('autocomplete', position);
  return (await complete?.(new CompletionContext(state, position, false))) ?? undefined;
}

const createState = (doc: string): EditorState => EditorState.create({ doc, extensions: rubyEditor.extensions });
