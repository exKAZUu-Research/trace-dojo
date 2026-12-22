import { CompletionContext, type CompletionSource } from '@codemirror/autocomplete';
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
`;

test.each([
  ['a turtle', 'func main() {\n\t亀 := NewTurtle(1, 2)\n\t亀.', turtleMethods],
  ['a turtle parameter', 'func walk(亀 *Turtle, count int) {\n\t亀.', turtleMethods],
  ['a turtle in a group of parameters', 'func cross(first, second *Turtle) {\n\tfirst.', turtleMethods],
  ['a turtle field', `${myTurtle}\nfunc (m *MyTurtle) turn() {\n\tm.t.`, undefined],
  [
    'a struct holding a turtle',
    `${myTurtle}\nfunc main() {\n\tt := &MyTurtle{t: NewTurtle(1, 2), speed: 2}\n\tt.`,
    undefined,
  ],
  ['a name declared as a turtle in another function', `${myTurtle}\nfunc main() {\n\tt := Walker{}\n\tt.`, undefined],
  [
    'a name declared as a turtle only in a comment',
    'func main() {\n\tt := Walker{}\n\t// t := NewTurtle(1, 2)\n\tt.',
    undefined,
  ],
  [
    'a name declared as a turtle only in a string',
    'func main() {\n\tt := Walker{}\n\tlabel := "t := NewTurtle(1, 2)"\n\tt.',
    undefined,
  ],
  ['a name bound after another', 'func main() {\n\ta, 亀 := NewTurtle(1, 2), 3\n\t亀.', undefined],
  ['a turtle bound with another name', 'func main() {\n\t亀, n := NewTurtle(1, 2), 3\n\t亀.', turtleMethods],
  ['a turtle bound after another name', 'func main() {\n\tn, 亀 := 3, NewTurtle(1, 2)\n\t亀.', turtleMethods],
  [
    'a turtle bound beside a composite literal',
    'func main() {\n\tn, 亀 := []int{1, 2}, NewTurtle(1, 2)\n\t亀.',
    turtleMethods,
  ],
  ['a reassigned name', 'func main() {\n\t亀 := NewTurtle(1, 2)\n\t亀.前に進む()\n\t亀 = nil\n\t亀.', undefined],
])('completes turtle methods only after %s', async (_, doc, expected) => {
  expect(await completionsAfter(doc)).toEqual(expected);
});

test.each(
  [...sourcesById.values()]
    .filter(({ courseId }) => courseId.startsWith('go'))
    .map(({ sourceId, program }) => ({ sourceId, program: program.replaceAll(/<(\d+)-\d+>/g, '$1') }))
)('$sourceId offers turtle methods only where it calls one', async ({ program }) => {
  for (const selector of program.matchAll(/(?<=[\p{L}_\d])\.([\p{L}_][\p{L}_\d]*)/gu)) {
    const doc = program.slice(0, selector.index + 1);
    const offered = await completionsAfter(doc);
    if (offered) expect([doc, selector[1], offered]).toEqual([doc, expect.toBeOneOf(turtleMethods), turtleMethods]);
  }
});

async function completionsAfter(doc: string): Promise<string[] | undefined> {
  const state = EditorState.create({ doc, extensions: goEditor.extensions });
  const [complete] = state.languageDataAt<CompletionSource>('autocomplete', doc.length);
  const result = await complete?.(new CompletionContext(state, doc.length, false));
  return result?.options.map(({ label }) => label);
}
