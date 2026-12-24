import { CompletionContext, type CompletionSource } from '@codemirror/autocomplete';
import { EditorState } from '@codemirror/state';
import { expect, test } from 'vitest';

import { sourcesById } from '../../src/problems/courses/mainEntries';
import { dartEditor } from '../../src/problems/fillInBlank/dartEditor';

const turtleMethods = ['forward', 'backward', 'turnRight', 'turnLeft', 'canMoveForward', 'isFrontPainted'];
const myTurtle = `class MyTurtle {
  final Turtle _t;
  int speed = 1;

  MyTurtle(int x, int y) : _t = Turtle(x, y);

  void moveForward() {
    _t.forward();
  }
`;

test.each([
  ['a turtle', 'void main() {\n  final t = Turtle(1, 2);\n  t.', turtleMethods],
  ['a reassigned turtle', 'void main() {\n  var t = Turtle(1, 2);\n  t = Turtle(3, 4);\n  t.', turtleMethods],
  ['a turtle parameter', 'void walk(Turtle t, int count) {\n  t.', turtleMethods],
  ['a second turtle parameter', 'void cross(Turtle first, Turtle second) {\n  second.', turtleMethods],
  ['a turtle field used without this', `${myTurtle}\n  void turn() {\n    _t.`, turtleMethods],
  [
    'a turtle the constructor receives',
    'class Mover {\n  Turtle t;\n\n  Mover(this.t);\n\n  void go() {\n    t.',
    turtleMethods,
  ],
  ['an object holding a turtle', 'void main() {\n  final t = MyTurtle(1, 2);\n  t.', undefined],
  ['a member of an object', 'void main() {\n  final t = Turtle(1, 2);\n  final m = MyTurtle(1, 2);\n  m.t.', undefined],
  ['a list element', 'void main() {\n  final t = Turtle(1, 2);\n  for (final t in movers) {\n    t.', undefined],
  ['a turtle only in a comment', 'void main() {\n  final t = Walker();\n  // t = Turtle(1, 2)\n  t.', undefined],
  [
    'a turtle only in a string',
    "void main() {\n  final t = Walker();\n  final s = 't = Turtle(1, 2)';\n  t.",
    undefined,
  ],
  ['a function parameter of another type', 'void walk(Turtle t) {}\n\nvoid run(MyTurtle t) {\n  t.', undefined],
])('completes turtle methods only after %s', async (_, doc, expected) => {
  expect(await completionsAfter(doc)).toEqual(expected);
});

test('completes keywords and the names the program uses', async () => {
  const labels = await completionsAfter("void main() {\n  final steps = 3; // unusedWord\n  print('text');\n  s");
  expect(labels).toEqual(expect.arrayContaining(['switch', 'Turtle', 'steps', 'print']));
  expect(labels).not.toContain('unusedWord');
  expect(labels).not.toContain('text');
});

test.each(
  [...sourcesById.values()]
    .filter(({ courseId }) => courseId.startsWith('dart'))
    .map(({ sourceId, program }) => ({ sourceId, program: program.replaceAll(/<(\d+)-\d+>/g, '$1') }))
)('$sourceId offers turtle methods only where it calls one', async ({ program }) => {
  for (const selector of program.matchAll(/(?<=\w)\.([a-z]\w*)/g)) {
    const doc = program.slice(0, selector.index + 1);
    const offered = await completionsAfter(doc);
    if (offered) expect([doc, selector[1], offered]).toEqual([doc, expect.toBeOneOf(turtleMethods), turtleMethods]);
  }
});

async function completionsAfter(doc: string): Promise<string[] | undefined> {
  const state = EditorState.create({ doc, extensions: dartEditor.extensions });
  const [complete] = state.languageDataAt<CompletionSource>('autocomplete', doc.length);
  const result = await complete?.(new CompletionContext(state, doc.length, false));
  return result?.options.map(({ label }) => label);
}
