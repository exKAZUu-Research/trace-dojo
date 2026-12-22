import { CompletionContext, type CompletionSource } from '@codemirror/autocomplete';
import { EditorState } from '@codemirror/state';
import { expect, test } from 'vitest';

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
  ['a turtle field', `${myTurtle}\nfunc (m *MyTurtle) turn() {\n\tm.t.`, turtleMethods],
  [
    'a struct holding a turtle',
    `${myTurtle}\nfunc main() {\n\tt := &MyTurtle{t: NewTurtle(1, 2), speed: 2}\n\tt.`,
    undefined,
  ],
  [
    'a turtle assigned from another',
    'func main() {\n\tt1 := NewTurtle(1, 1)\n\tt2 := NewTurtle(2, 4)\n\tt2 = t1\n\tt2.',
    turtleMethods,
  ],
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
  ['a reassigned name', 'func main() {\n\t亀 := NewTurtle(1, 2)\n\t亀.前に進む()\n\t亀 = nil\n\t亀.', undefined],
])('completes turtle methods only after %s', async (_, doc, expected) => {
  const state = EditorState.create({ doc, extensions: goEditor.extensions });
  const [complete] = state.languageDataAt<CompletionSource>('autocomplete', doc.length);
  const result = await complete?.(new CompletionContext(state, doc.length, false));
  expect(result?.options.map(({ label }) => label)).toEqual(expected);
});
