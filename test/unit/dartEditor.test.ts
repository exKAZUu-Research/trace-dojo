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
  [
    'a turtle that a block comment mentions',
    'void main() {\n  final t = Turtle(1, 2);\n  /* move t */\n  t.',
    turtleMethods,
  ],
  ['an object holding a turtle', 'void main() {\n  final t = MyTurtle(1, 2);\n  t.', undefined],
  [
    'a loop variable of another type',
    'void main() {\n  final t = Turtle(1, 2);\n  for (final t in movers) {\n    t.',
    undefined,
  ],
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

test('offers turtle methods exactly where the courses call one', async () => {
  for (const { courseId, program: template } of sourcesById.values()) {
    if (!courseId.startsWith('dart')) continue;
    const program = template.replaceAll(/<(\d+)-\d+>/g, '$1');
    for (const { 1: member, index } of program.matchAll(/(?<=[\w\]])\.([a-z]\w*)/g)) {
      // A class of the program can declare a method with a turtle method's name.
      if (new RegExp(`\\bvoid ${member}\\(`).test(program)) continue;
      const offered = await completionsAfter(program, index + 1);
      const expected = turtleMethods.includes(member) ? turtleMethods : undefined;
      expect(offered, `${program.slice(0, index)}<cursor>`).toEqual(expected);
    }
  }
});

async function completionsAfter(doc: string, position = doc.length): Promise<string[] | undefined> {
  const state = EditorState.create({ doc, extensions: dartEditor.extensions });
  const [complete] = state.languageDataAt<CompletionSource>('autocomplete', position);
  const result = await complete?.(new CompletionContext(state, position, false));
  return result?.options.map(({ label }) => label);
}
