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
    'a turtle taken from a slice',
    'func main() {\n\ta := NewTurtle(1, 2)\n\tpair := []*Turtle{a}\n\tselected := pair[0]\n\tselected.',
    turtleMethods,
  ],
  ['a turtle taken from a field', `${myTurtle}\nfunc (m *MyTurtle) turn() {\n\tt := m.t\n\tt.`, turtleMethods],
  ['a slice of turtles', 'func main() {\n\ta := NewTurtle(1, 2)\n\tpair := []*Turtle{a}\n\tpair.', undefined],
  ['a call result', 'func main() {\n\tparts := strings.Split("a,b", ",")\n\tparts.', undefined],
  ['an error value', 'func main() {\n\te := errors.New("x")\n\te.', undefined],
  ['a comma-ok value', 'func main() {\n\tn, ok := m["k"]\n\tn.', undefined],
  ['an undeclared field', `${myTurtle}\nfunc (m *MyTurtle) turn() {\n\tm.bogus.`, undefined],
  [
    'a turtle field that another struct declares with another type',
    `type Other struct {\n\tt Walker\n}\n${myTurtle}\nfunc (m *MyTurtle) turn() {\n\tm.t.`,
    turtleMethods,
  ],
  [
    'a turtle taken from a slice literal that spans lines',
    'func main() {\n\tts := []*Turtle{\n\t\tNewTurtle(1, 2),\n\t}\n\tt := ts[0]\n\tt.',
    turtleMethods,
  ],
  [
    'a turtle field promoted from an embedded struct',
    `${myTurtle}\ntype CurveTurtle struct {\n\t*MyTurtle\n}\n\nfunc (c *CurveTurtle) curve() {\n\tc.t.`,
    turtleMethods,
  ],
  ['a value from another constructor', 'func main() {\n\tw := NewWalker(1)\n\tw.', undefined],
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
  expect(await completionsAfter(doc)).toEqual(expected);
});

test.each(
  [...sourcesById.values()]
    .filter(({ courseId }) => courseId.startsWith('go'))
    .map(({ sourceId, program }) => ({ sourceId, program: program.replaceAll(/<(\d+)-\d+>/g, '$1') }))
)(
  '$sourceId offers turtle methods after exactly the receivers it calls them on, and after no other selector',
  async ({ program }) => {
    // Each dot of a chain such as `c.t.右を向く` is checked.
    for (const call of program.matchAll(/(?<=[\p{L}_\d])\.([\p{L}_][\p{L}_\d]*)/gu)) {
      const doc = program.slice(0, call.index + 1);
      expect([doc, await completionsAfter(doc)]).toEqual([
        doc,
        turtleMethods.includes(call[1]) ? turtleMethods : undefined,
      ]);
    }
  }
);

async function completionsAfter(doc: string): Promise<string[] | undefined> {
  const state = EditorState.create({ doc, extensions: goEditor.extensions });
  const [complete] = state.languageDataAt<CompletionSource>('autocomplete', doc.length);
  const result = await complete?.(new CompletionContext(state, doc.length, false));
  return result?.options.map(({ label }) => label);
}
