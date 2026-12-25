import { spawnSync } from 'node:child_process';

import { afterAll, beforeAll, describe, expect, test } from 'vitest';

import { LIMITS } from '../../src/interpreter/limits';
import { executeProgram } from '../../src/interpreter/program';

test('a program that draws reports its final board and the turtles still reachable', () => {
  const execution = executeProgram(
    'javascript',
    `const keep = new Turtle(1, 1, 'G');
function draw() {
  const temporary = new Turtle(4, 4, 'Y');
  temporary.forward();
}
draw();
keep.turnRight();
keep.forward();`
  );
  expect(execution).toEqual({
    kind: 'executed',
    finalBoard: ['.......', '.GG....', '.......', '.......', '....Y..', '....Y..', '.......'].join('\n'),
    finalTurtles: [{ x: 2, y: 1, color: 'G', dir: 'E' }],
    uncaughtException: undefined,
    stdout: '',
    stderr: '',
    finalFiles: {},
  });
});

test('inspection uses the prototype of boxed native values', () => {
  const result = executeProgram(
    'javascript',
    `for (const value of [new Date(0), Promise.resolve(7), new WeakSet(), new WeakMap()]) {
  Object.setPrototypeOf(value, {});
  console.log(value);
}
for (const value of [new Date(0), Promise.resolve(7), new WeakSet(), new WeakMap()]) {
  Object.setPrototypeOf(value, null);
  console.log(value);
}
const error = new Error('example');
Object.setPrototypeOf(error, {});
Object.defineProperty(error, 'message', {enumerable: true});
console.log(error);`
  );
  expect(result).toMatchObject({
    kind: 'executed',
    stdout: `{}
{}
{}
{}
[Date: null prototype] 1970-01-01T00:00:00.000Z
[Promise: null prototype] { 7 }
[WeakSet: null prototype] { <items unknown> }
[WeakMap: null prototype] { <items unknown> }
{ message: 'example' }
`,
  });
});

test('JavaScript can read and define legacy RegExp static names', () => {
  const result = executeProgram(
    'javascript',
    `console.log(RegExp.$1, RegExp.input, Object.hasOwn(RegExp, '$1'));
console.log(/(a)/.exec('a')[1], RegExp.$1);
RegExp.input = 'learner value';
console.log(RegExp.input, Object.hasOwn(RegExp, 'input'));`
  );
  expect(result).toMatchObject({
    kind: 'executed',
    stdout: 'undefined undefined false\na undefined\nlearner value true\n',
  });
});

test.each([
  ['a duplicate declaration', 'let a = 1;\nlet a = 2;', 1, 'a はすでに宣言されています。'],
  ['a let that redeclares a var in its block', '{\n  var a = 1;\n  let a = 2;\n}', 2, 'a はすでに宣言されています。'],
  ['a var that redeclares a let', 'let a = 1;\n{ var a = 2; }', 1, 'a はすでに宣言されています。'],
  [
    'an identifier escape beyond U+10FFFF',
    String.raw`let \u{110000} = 1;`,
    0,
    String.raw`\u{110000} は、この位置の名前に使える文字を表していません。`,
  ],
  [
    'an escaped reserved word as a label',
    String.raw`\u0069f: for (;;) break \u0069f;`,
    0,
    '予約語 if は、エスケープを含めて書けません。',
  ],
  [
    'a #name escape of a digit first',
    String.raw`class C { #\u0030a = 1; }`,
    0,
    String.raw`\u0030 は、この位置の名前に使える文字を表していません。`,
  ],
  [
    'a static method named prototype',
    'class A {\n  static prototype() {}\n}',
    1,
    'static メンバーに prototype という名前は使えません。',
  ],
  [
    'a field named constructor',
    'class A {\n  constructor = 1;\n}',
    1,
    'フィールドに constructor という名前は使えません。',
  ],
  ['a const without a value', 'const a;', 0, 'const で宣言する変数には初期値が必要です。'],
  ['break outside a loop', 'if (true) {\n  break;\n}', 1, 'break 文はループや switch 文の中にしか書けません。'],
  [
    'an unlabeled break in a labeled block',
    'block: {\n  break;\n}',
    1,
    'break 文はループや switch 文の中にしか書けません。',
  ],
  ['continue to a label of a block', 'block: {\n  continue block;\n}', 1, 'ラベル block はループに付いていません。'],
  ['return outside a function', 'return 1;', 0, 'return 文は関数の中にしか書けません。'],
  [
    'super() outside a derived constructor',
    'class A {\n  constructor() { super(); }\n}',
    1,
    'super(...) は継承したクラスのコンストラクタの中にしか書けません。',
  ],
  ['a declaration as the body of if', 'if (true) let a = 1;', 0, '宣言を書くには { } で囲んでください。'],
  [
    'a yield in a destructuring default',
    'function* f() {\n  const [a = yield] = [];\n}',
    1,
    '分割代入の初期値の yield や await は、この採点環境では使えません。',
  ],
  ['an invalid regular expression', 'const r = /(/;', 0, '正規表現の書き方に誤りがあります。'],
  ['invalid regular expression flags', 'const r = /a/gg;', 0, '正規表現の書き方に誤りがあります。'],
  [
    'arguments in a static block',
    'class A {\n  static { arguments; }\n}',
    1,
    'フィールドの初期値や static ブロックの中では arguments を使えません。',
  ],
  ['new.target outside functions', 'console.log(new.target);', 0, 'new.target は関数の中にしか書けません。'],
  [
    'unary bases of exponentiation',
    'let x = 2;\nconsole.log(-x ** 2);',
    1,
    '** の左辺に - 演算子を使った式を書くときは、括弧で囲んでください。',
  ],
  ['a legacy octal number', 'const n = 017;', 0, '数値「017」は、この採点環境では使えません。'],
  [
    'an async getter',
    'class C {\n  async get x() {\n    return 1;\n  }\n}',
    1,
    'get や set には async や * を付けられません。',
  ],
  [
    'an async class constructor',
    'class C {\n  async constructor() {}\n}',
    1,
    'constructor には async や * を付けられません。',
  ],
  [
    'await as a variable name in an async function',
    'async function f() {\n  let await = 1;\n}',
    1,
    'async 関数の中では await を変数名に使えません。',
  ],
  ['yield as a variable name', 'let yield = 1;', 0, 'yield は変数名に使えません。'],
  [
    'a generator declaration as an if body',
    'if (true) function* f() { yield 1; }',
    0,
    '宣言を書くには { } で囲んでください。',
  ],
  [
    'await in a static block of an async function',
    'async function f() {\n  class C {\n    static {\n      await 1;\n    }\n  }\n}',
    3,
    'await は async 関数の中にしか書けません。',
  ],
  [
    'yield in the key of a class declaration',
    'function* g() {\n  class C {\n    [yield 1]() {}\n  }\n}',
    1,
    'この位置の yield や await は、この採点環境では使えません。',
  ],
  [
    'await in the target of a for-of loop',
    'async function f(o) {\n  for (o[await 1] of [5]);\n}',
    1,
    'この位置の yield や await は、この採点環境では使えません。',
  ],
  ['a using declaration at the top level', 'using x = null;', 0, 'using 宣言はプログラムの一番外側には書けません。'],
  [
    'a using declaration directly in a case',
    'switch (1) {\n  case 1:\n    using x = null;\n}',
    2,
    'using 宣言は case の中に直接は書けません。{ } で囲んでください。',
  ],
  ['import', "import x from 'x';", 0, 'import や export は、この採点環境では使えません。'],
  [
    'a method decorator',
    'function dec() {}\nclass C {\n  @dec m() {}\n}',
    2,
    'デコレータは、この採点環境では使えません。',
  ],
  [
    'a constructor decorator',
    "function dec() {}\nclass C {\n  @dec 'constructor'() {}\n}",
    2,
    'デコレータは、この採点環境では使えません。',
  ],
  ['a syntax error', 'const t = new Turtle(;', 0, '「)」が足りません。'],
  ['try without catch or finally', 'try {\n  console.log(1);\n}', 0, '書き方に誤りがあります。'],
  ['a stray comma in arguments', 'function f(a, b) {}\nf(1,, 2);', 1, '書き方に誤りがあります。'],
  ['a stray comma in an object literal', 'const o = { a: 1,, b: 2 };', 0, '書き方に誤りがあります。'],
  ['a stray comma in an object pattern', 'const { a,, b } = { a: 1, b: 2 };', 0, '書き方に誤りがあります。'],
  ['a function statement without a name', 'function () {}', 0, '文として書く function や class には、名前が必要です。'],
  ['a property of a function statement', 'function f() {}\n// note\n<!-- note\n.name;', 3, '書き方に誤りがあります。'],
  ['a class statement without a name', 'class {}', 0, '文として書く function や class には、名前が必要です。'],
  ['let as the name of a variable', 'let let = 1;', 0, 'let は、let や const で宣言する変数の名前には使えません。'],
  ['a keyword in an object pattern', 'const { if } = {};', 0, 'if は変数名に使えません。'],
  ['an invalid escape in a template', '`a\n\\u{`;', 1, 'エスケープシーケンスの書き方に誤りがあります。'],
  [
    'an undeclared #name',
    'class A {\n  m(o) {\n    return #z in o;\n  }\n}',
    2,
    '#z は、それを宣言したクラスの中でしか使えません。',
  ],
  ['a #name declared twice', 'class A {\n  #a;\n  #a() {}\n}', 2, '#a は、このクラスの中ですでに宣言されています。'],
  [
    'a deleted #name',
    'class A {\n  #a;\n  m() {\n    delete this.#a;\n  }\n}',
    3,
    '# で始まる名前のフィールドは delete できません。',
  ],
])('%s is a compile error', (_, source, row, message) => {
  expect(executeProgram('javascript', source)).toEqual({ kind: 'compileError', diagnostics: [{ row, message }] });
});

test.each([
  [
    'reading before initialization',
    'console.log(a);\nlet a = 1;',
    "ReferenceError: Cannot access 'a' before initialization",
  ],
  ['an undeclared variable', 'missing = 1;', 'ReferenceError: missing is not defined'],
  ['assigning a constant', 'const a = 1;\na = 2;', 'TypeError: Assignment to constant variable.'],
  ['calling a misspelled method', 'const t = new Turtle();\nt.foward();', 'TypeError: t.foward is not a function'],
  ['reading a property of undefined', 'let o;\no.x;', "TypeError: Cannot read properties of undefined (reading 'x')"],
  ['calling a class without new', 'class A {}\nA();', "TypeError: Class constructor A cannot be invoked without 'new'"],
  ['a turtle at an invalid position', 'new Turtle(1.5, 0);', 'TypeError: Invalid position: (1.5, 0)'],
  ['a turtle with an invalid color', "new Turtle(0, 0, 'Z');", 'Error: Invalid color: Z'],
  ['a turtle leaving the board', 'const t = new Turtle(0, 6);\nt.forward();', 'Error: Out of bounds: (0, 7)'],
  ['a thrown value', "throw 'stop';", 'stop'],
  ['a thrown bigint, converted to a string', 'throw 5n;', '5'],
  ['a thrown negative zero, converted to a string', 'throw -0;', '0'],
  ['a thrown symbol, which cannot be converted to a string', "throw Symbol('s');", ''],
  [
    'a thrown error whose prototype is a plain object',
    "throw Object.setPrototypeOf(new Error('y'), { marker: 1 });",
    '{}',
  ],
  [
    'a thrown error without a prototype',
    "throw Object.setPrototypeOf(new Error('x'), null);",
    '[Error: null prototype]: x',
  ],
  ['a custom error', "class Oops extends Error {}\nthrow new Oops('bad');", 'Oops [Error]: bad'],
  [
    'a named TypeError subclass',
    "class MyTypeError extends TypeError {}\nthrow new MyTypeError('special');",
    'MyTypeError: special',
  ],
  [
    'an error with a custom error name',
    "const error = new Error('bad');\nerror.name = 'MyError';\nthrow error;",
    'Error [MyError]: bad',
  ],
  [
    'an error with a name that does not end in Error',
    "const error = new Error('bad');\nerror.name = 'Zed';\nthrow error;",
    'Zed: bad',
  ],
  [
    'an error with a numeric name',
    "const error = new Error('bad');\nerror.name = 42;\nthrow error;",
    '42 [Error]: bad',
  ],
  [
    'an error renamed after its first inspection',
    "const error = new Error('bad');\nconsole.log(error);\nerror.name = 'MyError';\nerror.message = 'new';\nthrow error;",
    'Error: bad',
  ],
  ['infinite recursion', 'function f() { return f(); }\nf();', 'RangeError: Maximum call stack size exceeded'],
  ['constructing a generator', 'function* f() {}\nnew f();', 'TypeError: f is not a constructor'],
  [
    'a rejected promise without a handler',
    "async function f() {\n  await null;\n  throw new Error('boom');\n}\nf();",
    'Error: boom',
  ],
  ['an exception in a timer', "setTimeout(() => {\n  throw new Error('late');\n}, 0);", 'Error: late'],
  [
    'resuming a running generator',
    'const g = (function* () { g.next(); yield 1; })();\ng.next();',
    'TypeError: Generator is already running',
  ],
  [
    'a turtle method called on another object',
    'const forward = new Turtle().forward;\nforward.call({});',
    'TypeError: Turtle.prototype.forward requires a turtle',
  ],
])('%s ends the program with an uncaught exception', (_, source, description) => {
  expect(executeProgram('javascript', source)).toMatchObject({ kind: 'executed', uncaughtException: description });
});

test('a recursion through loops reaches the depth it reaches in Node.js', () => {
  const source = `function f(n) {
  let s = 0;
  for (const i of [1]) {
    if (n > 0) s += f(n - 1) + 1;
  }
  return s;
}
console.log(f(150));`;
  expect(executeProgram('javascript', source)).toMatchObject({
    kind: 'executed',
    uncaughtException: undefined,
    stdout: '150\n',
  });
});

test('a caught exception lets the program continue', () => {
  expect(
    executeProgram(
      'javascript',
      `const t = new Turtle(0, 6);
try {
  t.forward();
} catch (error) {
  t.backward();
} finally {
  t.turnRight();
}`
    )
  ).toMatchObject({ kind: 'executed', finalTurtles: [{ x: 0, y: 6, dir: 'E' }], uncaughtException: undefined });
});

test('a turtle returned as a group key stays alive while later groups are computed', () => {
  expect(
    executeProgram(
      'javascript',
      `const observer = new Turtle(1, 0);
const groups = Map.groupBy([1, 2], (v) => {
  if (v === 1) return new Turtle(1, 1);
  console.log(observer.canMoveForward());
  return 'x';
});`
    )
  ).toMatchObject({ kind: 'executed', stdout: 'false\n', uncaughtException: undefined });
});

test.each([
  [
    'a wrapper keeps the next method it calls',
    `const t = { get next() { const t = new Turtle(1, 1); return () => { t; return { done: true }; }; } };
const wrapper = Iterator.from(t);
console.log(observer.canMoveForward());`,
    'false\n',
  ],
  [
    'a helper keeps the next method it calls until it is done',
    `const helper = { __proto__: Iterator.prototype, get next() { const t = new Turtle(1, 1); return () => { t; return { done: true }; }; } }.map((x) => x);
console.log(observer.canMoveForward());
helper.next();
console.log(observer.canMoveForward());`,
    'false\ntrue\n',
  ],
  [
    'Object.create keeps the descriptors it has read',
    `const props = { get a() { return { value: new Turtle(1, 1) }; }, get b() { console.log(observer.canMoveForward()); return { value: 2 }; } };
const result = Object.create(null, props);`,
    'false\n',
  ],
  [
    'Object.defineProperty keeps the descriptor fields it has read',
    `const other = Object.defineProperty({}, 'c', { get value() { return new Turtle(1, 1); }, get writable() { console.log(observer.canMoveForward()); return true; } });`,
    'false\n',
  ],
  [
    'for await keeps its iterator while reading next',
    `const source = { [Symbol.asyncIterator]() { return Object.defineProperty({ t: new Turtle(1, 1) }, 'next', { get: () => { console.log(observer.canMoveForward()); return () => Promise.resolve({ done: true }); } }); } };
(async () => { for await (const x of source); })();`,
    'false\n',
  ],
  [
    'Object.fromEntries keeps a generated entry while converting its key',
    `function* entries() { yield [{ toString() { console.log(observer.canMoveForward()); return 'a'; } }, new Turtle(1, 1)]; }
const o = Object.fromEntries(entries());`,
    'false\n',
  ],
  [
    'an awaited member keeps its object while converting its key',
    `(async () => { const t = (await { t: new Turtle(1, 1) })[{ toString() { console.log(observer.canMoveForward()); return 't'; } }]; })();`,
    'false\n',
  ],
  [
    'a Set method keeps what a bound getter returned',
    `function getHas() { const t = new Turtle(1, 1); return () => { t; return true; }; }
const other = { size: 1, get keys() { console.log(observer.canMoveForward()); return () => [][Symbol.iterator](); } };
Object.defineProperty(other, 'has', { get: getHas.bind(null) });
new Set([1]).isSubsetOf(other);`,
    'false\n',
  ],
  [
    'an eager iterator consumer keeps the next method it calls',
    `const it = { __proto__: Iterator.prototype, get next() { const t = new Turtle(1, 1); let i = 0; return () => { t; return { value: i++, done: i > 1 }; }; } };
it.forEach(() => console.log(observer.canMoveForward()));
console.log(observer.canMoveForward());`,
    'false\ntrue\n',
  ],
  [
    'a Set method keeps the methods it read from a set-like argument',
    `const other = { size: 1, get has() { const t = new Turtle(1, 1); return () => { t; return true; }; }, get keys() { console.log(observer.canMoveForward()); return () => [][Symbol.iterator](); } };
new Set([1]).isSubsetOf(other);`,
    'false\n',
  ],
  [
    'a spread keeps its iterable while reading its iterator method',
    `const out = [...Object.defineProperty({ t: new Turtle(1, 1) }, Symbol.iterator, { get: () => { console.log(observer.canMoveForward()); return () => [][Symbol.iterator](); } })];`,
    'false\n',
  ],
  [
    'a spread keeps its iterable while making its iterator',
    `const out = [...{ t: new Turtle(1, 1), [Symbol.iterator]: () => { console.log(observer.canMoveForward()); return [][Symbol.iterator](); } }];`,
    'false\n',
  ],
  [
    'flatMap releases an exhausted inner iterator once its step returns',
    `const it = Iterator.from([1]).flatMap(() => ({ t: new Turtle(1, 1), [Symbol.iterator]() { return this; }, next() { return { done: true }; } }));
it.next();
console.log(observer.canMoveForward());`,
    'true\n',
  ],
])('%s, keeping the turtles it holds on the board', (_, source, stdout) => {
  expect(executeProgram('javascript', `const observer = new Turtle(1, 0);\n${source}`)).toMatchObject({
    kind: 'executed',
    stdout,
    uncaughtException: undefined,
  });
});

test.each([
  ['an infinite loop', 'while (true) {}', { kind: 'limitExceeded', limit: 'operations' }],
  ['an infinite loop of empty statements', 'for (;;);', { kind: 'limitExceeded', limit: 'operations' }],
  ['endless output', "for (;;) console.log('x'.repeat(1000));", { kind: 'limitExceeded', limit: 'output' }],
  [
    'a huge array',
    'const a = new Array(2 ** 31);',
    { kind: 'executed', uncaughtException: 'RangeError: Out of memory' },
  ],
  [
    'growing an array by its length',
    'const a = [];\na.length = 4e9;',
    { kind: 'executed', uncaughtException: 'RangeError: Out of memory' },
  ],
  [
    'a huge string',
    "let s = 'x';\nwhile (true) s += s;",
    { kind: 'executed', uncaughtException: 'RangeError: Invalid string length' },
  ],
  [
    'a repeated huge string',
    "'x'.repeat(2 ** 28);",
    { kind: 'executed', uncaughtException: 'RangeError: Invalid string length' },
  ],
  [
    'a case conversion lengthening a string past the limit',
    "'ß'.repeat(600000).toLocaleUpperCase();",
    { kind: 'executed', uncaughtException: 'RangeError: Invalid string length' },
  ],
  ['many objects', 'const a = [];\nwhile (true) a.push({ x: 1 });', { kind: 'limitExceeded' }],
  [
    'concatenating an array with itself many times',
    'const a = new Array(100000).fill(0);\na.concat(...new Array(100000).fill(a));',
    { kind: 'executed', uncaughtException: 'RangeError: Out of memory' },
  ],
  [
    'replacing with many captures per match',
    'const s = "a".repeat(1000000).replace(new RegExp("a" + "()".repeat(1000), "g"), "");',
    { kind: 'executed', uncaughtException: 'RangeError: Out of memory' },
  ],
  [
    'splitting a long text with a regular expression',
    'const s = "word ".repeat(200000); console.log(s.split(/ /).length, s.split(" ").length);',
    { kind: 'executed', stdout: '200001 200001\n' },
  ],
  [
    'splitting with many captures per match',
    'const s = "a".repeat(1000000).split(new RegExp("a" + "()".repeat(1000)));',
    { kind: 'limitExceeded' },
  ],
  [
    'flatMap to a large array',
    'const a = new Array(10000).fill(0);\na.flatMap(() => a);',
    { kind: 'limitExceeded', limit: 'operations' },
  ],
  [
    'joining holes with a long separator',
    "new Array(100000).join('x'.repeat(100000));",
    { kind: 'executed', uncaughtException: 'RangeError: Invalid string length' },
  ],
  [
    'garbage collections over a large array',
    'const t = new Turtle();\nconst a = new Array(900000).fill(0);\nwhile (true) t.canMoveForward();',
    { kind: 'limitExceeded' },
  ],
  [
    'sorting with a slow comparison',
    'const a = new Array(100000).fill(0).map((_, i) => -i);\na.sort((x, y) => x - y);\nwhile (true) {}',
    { kind: 'limitExceeded' },
  ],
  [
    'concatenating a long string many times',
    "''.concat(...new Array(1000).fill('x'.repeat(1000000)));",
    { kind: 'executed', uncaughtException: 'RangeError: Invalid string length' },
  ],
  [
    'logging a long string many times',
    "console.log(new Array(1000).fill('x'.repeat(100000)));",
    { kind: 'limitExceeded', limit: 'output' },
  ],
  [
    'logging a nested long string once',
    "console.log(['x'.repeat(60000)]);\nconsole.log('done');",
    { kind: 'executed', uncaughtException: undefined },
  ],
  [
    'replacing with a long string',
    "'a'.repeat(600000).replace('a', 'b'.repeat(600000));",
    { kind: 'executed', uncaughtException: 'RangeError: Invalid string length' },
  ],
  [
    'scanning a large sparse array many times',
    'const a = new Array(900000);\nfor (let i = 0; i < 100; i++) a.some(() => false);',
    { kind: 'limitExceeded' },
  ],
  [
    'filling an empty range backward many times',
    'const a = new Array(100000);\nfor (let i = 0; i < 1000000; i++) a.fill(0, 100000, 0);',
    { kind: 'limitExceeded' },
  ],
  [
    'Array.from(null)',
    'Array.from(null);',
    {
      kind: 'executed',
      uncaughtException: 'TypeError: object null is not iterable (cannot read property Symbol(Symbol.iterator))',
    },
  ],
  ['deeply nested blocks', `${'{'.repeat(9000)}${'}'.repeat(9000)}`, { kind: 'compileError' }],
  ['deeply nested negations', `const b = ${'!'.repeat(19_000)}true;`, { kind: 'compileError' }],
  [
    'a deeply nested call stack',
    'function f(n) { if (n > 0) { { { { { { f(n - 1); } } } } } } }\nf(100000);',
    { kind: 'executed' },
  ],
])('%s ends within the limits', (_, source, expected) => {
  const startedAt = performance.now();
  expect(executeProgram('javascript', source)).toMatchObject(expected);
  expect(performance.now() - startedAt).toBeLessThan(5000);
});

test.each([
  ["'ab'.replaceAll('', '-')", '-a-b-'],
  ['String(new (class { constructor() { return 1; } })() instanceof Object)', 'true'],
  [
    '(() => { const a = [1, 2, 3]; delete a[0]; let n = 0; a.forEach(() => n++); return String([n, a.length, 0 in a]); })()',
    '2,3,false',
  ],
  ['String(new Array(3).map((_, i) => i).length + Object.keys([1, , 3]).length)', '5'],
  ['String(new Array(5000).fill(7).join().length)', '9999'],
  [
    '(() => { const holes = [1, , 2]; function f(a,) { return a; } const { a, } = { a: 1 }; const o = { b: 2, }; return String([holes.length, f(1,), a, o.b]); })()',
    '3,1,1,2',
  ],
  [
    'String((() => { function sum() { const all = () => arguments.length; return [arguments[0] + arguments[1], all()]; } return sum(1, 2); })())',
    '3,2',
  ],
  ['String((() => { function pack() { return { arguments }; } return pack(1, 2).arguments[1]; })())', '2'],
  [
    'String((() => { class Path extends Array { count() { return this.length; } } const a = new Path(2); return [a.count(), a instanceof Path, Array.isArray(a)]; })())',
    '2,true,true',
  ],
  ['String(Array.from([1, 2], function (v) { return v * this.step; }, { step: 2 }))', '2,4'],
  [
    'String((() => { class A { set x(v) { this.stored = v; } } class B extends A { set x(v) { super.x = v + 1; } } const b = new B(); b.x = 2; return b.stored; })())',
    '3',
  ],
  [
    '(() => { let x = [1, 2]; try { for (let x of x) {} return "ran"; } catch (e) { return e.name; } })()',
    'ReferenceError',
  ],
  [
    'String((() => { Array.prototype[0] = 7; const a = new Array(1); const values = [a.join(), a.some((x) => x === 7), [...a][0]]; delete Array.prototype[0]; return values; })())',
    '7,true,7',
  ],
  [
    'String((() => { const a = [1, 2, 3]; let calls = 0; a.some(() => { calls++; a.length = 0; return false; }); return calls; })())',
    '1',
  ],
  ['String((() => { const a = [3, 1, 2]; a.sort((x, y) => { a.length = 0; return x - y; }); return a; })())', '1,2,3'],
  ['String((() => { const a = [{ toString() { a.push(2); return "1"; } }]; return a.join(); })())', '1'],
  ['String((() => { const { 1: skip, ...rest } = "abc"; return [rest[0], rest[2], rest[1]]; })())', 'a,c,'],
  [
    'String((() => { const o = { v: 1, get() { return this?.v; } }; const x = null; let threw = false; try { (x?.get)(); } catch { threw = true; } return [((o.get))(), (o.get)(), threw, (x?.foo.bar)?.()]; })())',
    '1,1,true,',
  ],
  [
    'String((() => { const item = null; const box = { cached: 1 }; return [delete item?.cached, delete (item?.nested.cached), delete box?.cached, "cached" in box]; })())',
    'true,true,true,false',
  ],
  ['String((() => { const a = []; const [x = (a.push(8, 9), 1), y] = a; return [x, y === undefined]; })())', '1,true'],
  ["String(['B', 'a', 'C', 'é', 'e', 'z'].sort((a, b) => a.localeCompare(b)))", 'a,B,C,e,é,z'],
  [
    '(() => { const results = []; for (const change of [() => Object.freeze([]).reverse(), () => Object.freeze([1]).reverse(), () => Object.freeze([1]).fill(0, 1), () => Object.freeze([, ]).sort(), () => { delete Object.freeze([, ])[0]; }, () => Object.freeze([, , ]).reverse(), () => Object.freeze([, 1, , ]).reverse(), () => Object.freeze([1, 2]).reverse(), () => Object.freeze([]).push()]) { try { change(); results.push("ok"); } catch (e) { results.push(e.name); } } return String(results); })()',
    'ok,ok,ok,ok,ok,ok,ok,TypeError,TypeError',
  ],
  ['String((() => { const a = [undefined, 2]; const [x = (a[1] = 9), y] = a; return [x, y]; })())', '9,9'],
  [
    'String((() => { class A {} class B extends A { constructor() { const same = super() === this; this.same = same; } } return new B().same; })())',
    'true',
  ],
  [
    'String((() => { const a = [1, 2]; return Array.from(a, (x, i) => { if (i === 0) a[1] = 9; return x; }); })())',
    '1,9',
  ],
  [
    '(() => { const a = Object.freeze([1]); const errors = []; for (const change of [() => { a[0] = 2; }, () => a.push(2), () => { a.length = 0; }, () => delete a[0]]) { try { change(); } catch (e) { errors.push(e.name); } } return String([errors, a]); })()',
    'TypeError,TypeError,TypeError,TypeError,1',
  ],
  [
    '(() => { const a = [1, , 3]; const out = []; for (const x of a) { out.push(x); if (out.length === 1) a[2] = 4; } return String(out); })()',
    '1,,4',
  ],
  [
    'String((() => { const a = [1, , 3]; return a.reduce((s, v, i) => { if (i === 0) a[1] = 2; return s + v; }, 0); })())',
    '6',
  ],
  ["String('a'.repeat(8000).replaceAll('a', 'b').length)", '8000'],
  [
    '(() => { let b = 4; function f(a = b, b = 2) { return a; } try { f(); return "no error"; } catch (e) { return e.name; } })()',
    'ReferenceError',
  ],
  ['String((() => { const xs = [1, 2]; return xs.find((x, i) => { xs[i] = 9; return true; }); })())', '1'],
  [
    'String((() => { class A { #x = 1; get() { return this.#x; } } class B extends A { #x = 2; }; return new B().get(); })())',
    '1',
  ],
])('%s evaluates as JavaScript does', (expression, expected) => {
  const execution = executeProgram(
    'javascript',
    `const result = ${expression};\nif (result !== '${expected}') throw result;`
  );
  expect(execution).toMatchObject({ kind: 'executed', uncaughtException: undefined });
});

test.each([
  ['grouped arrays', "console.log([1, 22, 333, 4444, 5, 6, 7], ['a', 'bb', 'ccc', 'dddd', 'e', 'f', 'g', 'h']);"],
  ['long arrays', 'console.log(Array.from({ length: 150 }, (_, i) => i * i), [1, , , 4]);'],
  [
    'objects that do not fit on a line',
    "console.log({ name: 'Taro Yamada', age: 20, hobbies: ['reading', 'swimming'], address: { city: 'Tokyo', zip: '100-0001' } });",
  ],
  ['nested objects beyond the depth limit', 'console.log({ a: { b: { c: { d: 1 }, e: [] } } }, [[[[1]]]]);'],
  [
    'class instances and functions',
    'class A { x = 1; } class B extends A {} console.log(new B(), B, Object.create(null), () => 1);',
  ],
  [
    'instances after prototype changes',
    `function Example() { this.value = 1; }
const value = new Example();
Object.setPrototypeOf(value, null);
Object.defineProperty(Example, 'name', { value: 'Renamed' });
console.log(value);
const other = { __proto__: value };
console.log(value, Object.getPrototypeOf(other) === value);`,
  ],
  [
    'collection iterators and reflection',
    `function attempt(value, options) {
  try { console.dir(value, options); } catch (error) { console.log(error.name + ': ' + error.message); }
}
for (const value of [new Map([[1, 2], [3, 4]]), new Set([1, 2])]) {
  Object.setPrototypeOf(value, Object.create(Array.prototype));
  attempt(value, { showHidden: true });
  Object.defineProperty(value, Symbol.iterator, { configurable: true, value: undefined });
  attempt(value);
  Object.defineProperty(value, Symbol.iterator, { get() { throw new Error('iterator getter'); } });
  attempt(value);
  Object.setPrototypeOf(value, null);
  attempt(value, { maxArrayLength: 1, showHidden: true });
}
const set = new Set([1, 2, 3]);
set[Symbol.iterator] = function* () {
  try { yield 7; yield 8; yield 9; } finally { console.log('set iterator closed'); }
};
attempt(set, { maxArrayLength: 1 });
const map = new Map([[1, 2]]);
map[Symbol.iterator] = function* () {
  try { yield ['a', 1]; yield null; } finally { console.log('map iterator closed'); }
};
attempt(map, { maxArrayLength: 1 });
const entries = new Map([[1, 2], [3, 4]]).entries();
console.log(entries);
console.log(entries.next().value);`,
  ],
  ['quoted strings and keys', String.raw`console.log(["it's", 'say "hi"\n', '\x01'], { 'a-b': 1, 2: 'two', $c: 3 });`],
  ['circular references', 'const a = { b: {} }; a.b.a = a; a.self = a; console.log(a);'],
  ['format specifiers', "console.log('%s is %d%% %j', 'x', 50, { a: [1] }, 'rest', { b: 2 });"],
])('console.log prints %s as Node.js does', (_, source) => {
  expect(executeProgram('javascript', source)).toMatchObject({
    kind: 'executed',
    uncaughtException: undefined,
    ...runOnNode(source),
  });
});

test.each([
  [
    'regular expressions',
    `const re = /(\\w)(\\d)?/g;
let m;
while ((m = re.exec('a1b c3')) !== null) console.log(m[0], m[1], m[2], m.index, re.lastIndex);
console.log('x-y_z'.replace(/[-_](\\w)/g, (_, c, off, s) => c.toUpperCase() + off + s.length));
console.log('John Smith'.replace(/(?<first>\\w+)\\s(?<last>\\w+)/, '$<last>, $<first> $$ $&'));
console.log('aaa'.replace(/a/gy, 'b'), 'baaa'.replace(/a/y, 'b'));
console.log('a,b;c d'.split(/[,; ]/), 'a1b2c3'.split(/(\\d)/), 'abc'.split(/(?:)/u, 2));
console.log('Hello'.match(/l/g), 'Hello'.match(/z/), 'Hello'.match(/z/g), 'x'.search(/y/));
const sticky = /foo/y; sticky.lastIndex = 3; console.log(sticky.test('barfoo'), sticky.lastIndex, sticky.test('barfoo'), sticky.lastIndex);
console.log(/a/.source, /\\//.source, new RegExp('').source, new RegExp('a/b').toString(), RegExp(/x/g, 'i').flags);
console.log(/a/gimsuyd.flags, /x/.global, /x/g.global, typeof /x/, /x/ instanceof RegExp);
try { new RegExp('('); } catch (e) { console.log(e.name); }
try { 'a'.matchAll(/a/); } catch (e) { console.log(e.message); }
try { 'a'.replaceAll(/a/, 'b'); } catch (e) { console.log(e.message); }
console.log([...'a1b2'.matchAll(/\\d/g)].map((x) => x[0] + x.index));
const r2 = /b/g; r2.lastIndex = 2; console.log([...'abab'.matchAll(r2)].length, r2.lastIndex);
console.log('2020-01-02'.replace(/(\\d+)-(\\d+)-(\\d+)/, '$3/$2/$1'), 'abc'.replace(/(?<x>b)/, (...a) => typeof a.at(-1)));
console.log('CamelCaseString'.split(/(?=[A-Z])/).join(' '), /^\\d{3}-\\d{4}$/.test('123-4567'), 'ab'.match(/(?<n>a)|(?<m>z)/).groups.m);
const d = /(?<w>b)/d.exec('abc'); console.log(d.indices[0], d.indices.groups.w);
console.log(String(/a/g), \`\${/b/}\`, /a/ + '', /[/]/.source);
{
const m = /(?<y>\\d{4})-(?<m>\\d\\d)/.exec('on 2024-03!');
console.log(m.index, m[0], m.groups.y, m.groups.m);
console.log('abc'.replace(/b/, (s) => s.toUpperCase()));
console.log('a-b-c'.replaceAll('-', '+'));
console.log('xyz'.search(/z/));
for (const x of 'a1b2'.matchAll(/[a-z](\\d)/g)) console.log(x[1], x.index);
console.log(new RegExp('h.l', 'i').test('HAL'));
}`,
  ],
  [
    'tagged templates',
    `function tag(s, ...v) { return [s, s.raw, v, (() => { try { s.push(1); } catch (e) { return e.constructor.name; } })(), 0, s.length]; }
console.log(tag\`a\\n\${1}\\u{41}\${'x'}\\unicode\`);
const same = () => ((s) => s)\`x\`;
console.log(same() === same());
const o = { name: 'o', t(s, x) { return this.name + s[0] + x; } };
console.log(o.t\`[\${5}]\`, o['t']\`<\${6}>\`);
console.log(String.raw\`C:\\new\\table\${1 + 1}\\x\`, String.raw({ raw: ['a', 'b', 'c'] }, 1, 2, 3, 4));
console.log(\`plain \${[1, 2]}\`);
const nested = (s, ...v) => s.join('_') + v.join('+');
console.log(nested\`a\${nested\`b\${1}\`}c\`);`,
  ],
  [
    'static blocks, new.target, and #name in',
    `class Base { static greet() { return 'hi'; } }
class A extends Base {
  static a = 1;
  static { var v = this.a + 1; this.b = v; console.log(super.greet(), this === A); }
  static c = A.b * 10;
  static #p = 5;
  static { const f = () => this.#p; console.log(f(), new.target); }
}
console.log(A.a, A.b, A.c);
class B { #v = 3; static isB(o) { return #v in o; } static { console.log(B.isB(new B()), B.isB([])); } }
try { class C { #q; static t(o) { return #q in o; } } C.t(1); } catch (e) { console.log(e.message); }
function G() { if (!new.target) return new G(); this.ok = true; }
console.log(G().ok);
const arrow = function () { return (() => new.target)(); };
console.log(new arrow() instanceof Object, arrow());
debugger;`,
  ],
  [
    'generators',
    `function* fib() { let [a, b] = [0, 1]; for (;;) { yield a; [a, b] = [b, a + b]; } }
const out = []; for (const v of fib()) { if (v > 50) break; out.push(v); } console.log(out.join(' '));
function* take(it, n) { let i = 0; for (const v of it) { if (i++ >= n) return; yield v; } }
console.log([...take(fib(), 5)]);
const obj = { *items() { yield* [1, 2]; yield* 'ab'; const r = yield* (function* () { yield 'x'; return 'ret'; })(); yield r; } };
console.log([...obj.items()]);
class Tree { constructor(v, l, r) { this.v = v; this.l = l; this.r = r; } *walk() { if (this.l) yield* this.l.walk(); yield this.v; if (this.r) yield* this.r.walk(); } }
console.log([...new Tree(2, new Tree(1), new Tree(3)).walk()]);
function* g() { try { const x = yield 1; console.log('got', x); yield x * 2; } catch (e) { console.log('caught', e); yield 'after'; } finally { console.log('fin'); } }
let it = g(); console.log(it.next('ignored'), it.next(21), it.throw('boom'), it.next(), it.next());
it = g(); it.next(); console.log(it.return(7), it.next());
it = g(); console.log(it.return(8), it.next());
function* h() { try { yield 1; } finally { yield 'cleanup'; } }
it = h(); it.next(); console.log(it.return(3), it.next(), it.next());
try { it = g(); it.throw(new Error('early')); } catch (e) { console.log(e.message); }
const gen = function* (a, b = a + 1) { yield a + b; yield arguments.length; }; console.log([...gen(1)]);
console.log(typeof gen().next, Object.prototype.toString.call(gen()), gen().constructor === undefined);
function* nested() { const a = (yield 'q1') + (yield 'q2'); return a; }
it = nested(); console.log(it.next().value, it.next(10).value, it.next(5));
function* cond(x) { const v = x ? yield 'yes' : yield 'no'; console.log(\`v=\${v}\`); yield [yield 'arr', 0]; }
console.log([...cond(true)]);
const ys = function* () { let i = 0; while (i < 3) { const cmd = yield i++; if (cmd) i = 0; } }();
console.log(ys.next().value, ys.next().value, ys.next(true).value, ys.next().value);
function* deleg() { try { yield* inner(); } finally { console.log('outer fin'); } } function* inner() { try { yield 1; yield 2; } finally { console.log('inner fin'); } }
for (const v of deleg()) { console.log(v); break; }
const d = deleg(); d.next(); console.log(d.return(9));
console.log(Array.from(take(fib(), 3)), Math.max(...take(fib(), 6)));
const [p, q] = fib(); console.log(p, q);
{
function* counter() { let x = 0; while (true) { const cmd = yield x; if (cmd === 'reset') x = 0; else x++; } }
const c = counter();
console.log(c.next().value, c.next().value, c.next().value, c.next('reset').value, c.next().value);
function* t() { try { yield 1; yield 2; } finally { console.log('cleanup'); } }
for (const v of t()) { console.log(v); break; }
const it = t(); it.next(); console.log(it.return(5));
}`,
  ],
  [
    'regular expressions and generators in console.log',
    `console.log(/a+b/gi, [/x/], { r: /y/m });
function* g() { yield 1; }
console.log(g(), [g()], 'a'.matchAll(/a/g));
console.log('2024-03'.match(/(?<y>\\d+)-(?<m>\\d+)/));
console.log(String.raw, g);`,
  ],
  [
    'symbols and the iteration protocol',
    `const s = Symbol('id'), t = Symbol();
const o = { a: 1, [s]: 2, [Symbol.for('k')]: 3 };
console.log(o, Object.keys(o), o[s], typeof t, t.toString(), t.description, s.description, Symbol.for('k') === Symbol.for('k'), Symbol.keyFor(Symbol.for('k')));
console.log(String(s), [s], { [s]: { x: 1 } }, Symbol.iterator, Object.prototype.toString.call(s));
try { \`\${s}\`; } catch (e) { console.log(e.message); }
try { s + 1; } catch (e) { console.log(e.message); }
try { new Symbol(); } catch (e) { console.log(e.message); }
class Range { constructor(a, b) { this.a = a; this.b = b; } *[Symbol.iterator]() { for (let i = this.a; i < this.b; i++) yield i; } }
console.log([...new Range(1, 4)], Array.from(new Range(0, 2)), Math.max(...new Range(0, 5)));
const [x, , z] = new Range(5, 9); console.log(x, z);
const manual = { [Symbol.iterator]() { let n = 0; return { next() { n++; return n <= 3 ? { value: n * 10, done: false } : { value: undefined, done: true }; }, return() { console.log('closed'); return {}; } }; } };
for (const v of manual) { console.log(v); if (v === 20) break; }
console.log([...manual]);
const arr = ['a', 'b']; const it = arr[Symbol.iterator](); console.log(it.next(), it.next(), it.next(), it);
console.log([...arr.entries()], [...arr.keys()], [...'hé'[Symbol.iterator]()], 'x'[Symbol.iterator]());
function* g() { yield* manual; } console.log([...g()]);
const m = { [Symbol.toStringTag]: 'Custom' }; console.log(Object.prototype.toString.call(m), String(m));
class Tagged { get [Symbol.toStringTag]() { return 'T'; } } console.log(Object.prototype.toString.call(new Tagged()));
const fns = { [s]() {}, [Symbol()]: function () {} }; console.log(fns[s].name);
try { for (const q of {}) {} } catch (e) { console.log(e.constructor.name); }
console.log(arr[Symbol.iterator] === arr.values, typeof Symbol.asyncIterator);`,
  ],
  [
    'async functions, promises, and timers',
    `const log = (...a) => console.log(...a);
async function a1() { log('a1 start'); await a2(); log('a1 end'); }
async function a2() { log('a2'); }
log('script start');
setTimeout(() => log('timeout 0'), 0);
setTimeout(() => log('timeout 10'), 10);
setTimeout(() => log('timeout 5'), 5);
a1();
new Promise((resolve) => { log('p1'); resolve(); }).then(() => log('then1')).then(() => log('then2'));
queueMicrotask(() => log('micro'));
Promise.resolve().then(() => log('r1')).then(() => log('r2')).then(() => log('r3'));
(async () => { return Promise.resolve('x'); })().then((v) => log('return promise', v));
Promise.resolve(1).finally(() => log('fin')).then((v) => log('after fin', v));
Promise.reject(new Error('boom')).catch((e) => log('caught', e.message));
log('script end');
const sleep = (ms, v) => new Promise((r) => setTimeout(() => r(v), ms));
(async () => {
  const [x, y] = await Promise.all([sleep(30, 'x'), sleep(20, 'y'), 3]);
  log('all', x, y);
  log('race', await Promise.race([sleep(50, 'slow'), sleep(40, 'fast')]));
  log(await Promise.allSettled([Promise.reject(1), 2]));
  try { await Promise.any([Promise.reject(1)]); } catch (e) { log(e.constructor.name, e.message, e.errors); }
  for (const t of [3, 1, 2]) { await sleep(t * 10); log('loop', t); }
  try { await (async () => { throw new TypeError('inner'); })(); } catch (e) { log('caught', e.name); }
  const thenable = { then(res) { log('thenable then'); res(42); } };
  log('thenable', await thenable);
  const o = { async m(n) { await null; return n * 2; } };
  log('method', await o.m(4));
  class K { static async s() { return 'static'; } }
  log(await K.s(), typeof K.s, Object.prototype.toString.call(K.s()));
  log(Promise.resolve(5), new Promise(() => {}), (async () => {})(), async function named() {}, async () => {});
  const rejected = Promise.reject('r'); rejected.catch(() => {}); log(rejected, [Promise.resolve({ a: [1] })]);
})();`,
  ],
  [
    'timers that queue microtasks',
    `setTimeout(() => { console.log('t1'); Promise.resolve().then(() => console.log('m in t1')); }, 0);
setTimeout(() => console.log('t2'), 0);
const id = setTimeout(() => console.log('never'), 1); clearTimeout(id);`,
  ],
  [
    'BigInts',
    `let f = 1n; for (let i = 1n; i <= 25n; i++) f *= i; console.log(f, String(f), \`\${f}\`, f.toString(16));
console.log(7n / 2n, -7n / 2n, -7n % 3n, 2n ** 100n, 1n << 70n, -9n >> 2n, 5n & 3n, 5n | 3n, 5n ^ 3n, ~5n, -(-3n));
console.log(1n < 2, 2n > 1.5, 1n == 1, 1n === 1, 0n ? 'y' : 'n', !0n, typeof 1n, BigInt(42), BigInt('0x1f'), BigInt(true), Number(12n), parseInt('9n'));
console.log([1n, 22n, 333n, 4444n, 5n, 6n, 77777n], { big: 10n ** 20n }, 0x10n, 0b11n, 0o7n, 1_000n);
for (const bad of [() => 1n + 1, () => +1n, () => 1n / 0n, () => 2n ** -1n, () => 1n >>> 1n, () => BigInt(1.5), () => BigInt('x'), () => new BigInt(1), () => Math.max(1n), () => 1n < Symbol()]) {
  try { bad(); } catch (e) { console.log(e.name + ': ' + e.message); }
}
console.log(BigInt.asIntN(8, 255n), BigInt.asUintN(8, -1n), [3n, 1n, 2n].sort(), [10n, 9n].sort((a, b) => (a < b ? -1 : 1)), Object.prototype.toString.call(1n));
let n = 5n; n++; n += 2n; console.log(n, n-- , --n, 3n * -1n, (123n).toLocaleString(), 12345678901234567890n.toLocaleString());
console.log(1n + '1', '' + 2n, [1n].includes(1n), 1n.valueOf === BigInt.prototype.valueOf);`,
  ],
  [
    'the __proto__ accessor',
    `class A {} class B extends A {}
const o = { __proto__: { x: 1 } };
console.log(o.x, o.__proto__, B.__proto__ === A, [].__proto__ === Array.prototype, (1).__proto__ === Number.prototype);
const p = {}; p.__proto__ = { y: 2 }; p.__proto__ = 5; console.log(p.y, Object.keys(p));
const n = Object.create(null); n.__proto__ = 3; console.log(n.__proto__, Object.keys(n), JSON.parse('{"__proto__": 1}'));
for (const bad of [() => { p.__proto__ = p; }, () => { Object.freeze(p).__proto__ = {}; }]) {
  try { bad(); } catch (e) { console.log(e.name, e.message); }
}
console.log(Object.getOwnPropertyDescriptor(Object.prototype, '__proto__'));`,
  ],
  [
    'boxed primitives',
    `const b = Object(1n);
console.log(BigInt.prototype.toString.call(b), b.valueOf(), typeof b, b + 2n, b == 1n, Object(3).toFixed(1), Object(Symbol('q')).description);
console.log(b, Object(-0), Object(true), Object(Symbol('a')), [Object(3)], Object.assign(Object(5), { extra: 1 }));
console.log(Object.prototype.toString.call(Object(1)), Object.prototype.toString.call(Object(1n)), JSON.stringify([Object(1), Object(false)]));
console.log(Object.getPrototypeOf(1) === Number.prototype, Object(1n) instanceof BigInt, structuredClone([Object(2n), Object(1)]));
try { structuredClone(Object(Symbol('a'))); } catch (e) { console.log(e.name, e.message); }
const s = Object('ab'); s[5] = 'z';
console.log(s, Object.getOwnPropertyNames(s), Object.getOwnPropertyDescriptor(s, '0'), String(s), JSON.stringify([s]), s instanceof String, Array.isArray(s), [...s], { ...s });
console.log(Object.prototype.toString.call(s), structuredClone(Object('q')), Object.getPrototypeOf('a') === String.prototype, Object.entries('ab'));
const sym = Symbol('x'); console.log({ [Object(sym)]: 3 }[sym], Object.getOwnPropertyDescriptor(Symbol.prototype, Symbol.toPrimitive));
for (const f of [() => String(Object(sym)), () => Symbol.prototype.toString.call(1), () => String.prototype.valueOf.call({})]) {
  try { f(); } catch (e) { console.log(e.name, e.message); }
}`,
  ],
  [
    'splitting with regular expressions',
    `for (const [s, r] of [['abc', /(?:)/], ['a1b2c3', /(\\d)/], ['', /x/], ['', /(?:)/], ['😀a😀', /(?:)/u], ['😀a😀', /(?:)/], ['aaa', /a*?/], ['ab', /$/], ['abc', /(b)|(z)/]]) {
  console.log(JSON.stringify(s.split(r)), JSON.stringify(s.split(r, 2)), JSON.stringify(s.split(r, 0)));
}`,
  ],
  [
    'updating members whose key awaits or yields',
    `async function h() {
  const o = { k: 1, n: 5n }; ++o[await 'k'];
  console.log(o.k, o[await 'k']++, o.k, --o[await Promise.resolve('n')], (await Promise.resolve(o)).k--, o.k);
}
function* g() { const o = { a: 1 }; o[yield 'key']++; console.log(o.a); }
h().then(() => { const it = g(); it.next(); it.next('a'); });`,
  ],
  [
    'primitive wrapper constructors',
    `const n = new Number(1), s = new String('ab'), b = new Boolean(false);
console.log(typeof n, typeof s, n, s, b, n + 1, s + 'c', b ? 'truthy' : 'falsy', s.length, n instanceof Number, new Number(), new String());
class N extends Number { twice() { return this * 2; } } const x = new N(4); console.log(x, x.twice(), x instanceof N);
console.log(JSON.stringify({ a: 1, b: 2 }, [new String('a'), new Number(1)]), JSON.stringify({ a: 1 }, null, new Number(2)));
Object.defineProperty(s, '0', { value: 'a' }); Object.defineProperty(s, 'length', { value: 2 }); console.log(Object.keys(s), Object.getOwnPropertyNames(s));
for (const f of [() => new String(Symbol('q')), () => 'abc'.split(Symbol('x'), 0), () => new Symbol(), () => { class T extends String { length = 5; } new T('ab'); }]) {
  try { console.log(f()); } catch (e) { console.log(e.name, e.message); }
}`,
  ],
  [
    'identifiers and private names spelled with Unicode escapes',
    `let \\u0061 = 1; const o = { \\u0062: 2, \\u0069f: 3 }; const { \\u0062: q } = o; console.log(a, o.\\u0062, q, o.if);
class C { #\\u0061 = 4; \\u0063onstructor() { console.log('made'); } m() { return this.#a + (#\\u0061 in this); } } console.log(new C().m());
l\\u0061bel: for (;;) break label;`,
  ],
  [
    'for...in over objects whose prototype has a length',
    `const s = Object('ab'); Object.setPrototypeOf(s, { length: 4, extra: 1 }); for (const k in s) console.log(k);
const a = [7]; Object.setPrototypeOf(a, { length: 9, more: 2 }); for (const k in a) console.log(k);
const t = Object('a'); t[4294967295] = 2; t[3] = 1; console.log(Object.getOwnPropertyNames(t));`,
  ],
  [
    'Object.create with property descriptors',
    `const o = Object.create({ inh: 1 }, { x: { value: 1, enumerable: true }, y: { get() { return 2; }, enumerable: true }, z: { value: 3 } });
console.log(o.x, o.y, o.inh, Object.keys(o), o, Object.getOwnPropertyDescriptor(o, 'z'));
for (const f of [() => Object.create(1), () => Object.create(null, null), () => Object.setPrototypeOf({}, 'a')]) {
  try { f(); } catch (e) { console.log(e.name, e.message); }
}`,
  ],
  [
    'microtasks that clear and schedule timers between timers',
    `let b; setTimeout(() => { console.log('a'); Promise.resolve().then(() => { clearTimeout(b); setTimeout(() => console.log('d'), 0); }); }, 0);
b = setTimeout(() => console.log('b'), 0); setTimeout(() => console.log('c'), 0);`,
  ],
  [
    'async generators and for await',
    `const sleep = (ms, v) => new Promise((r) => setTimeout(() => r(v), ms));
async function* countdown(n) { try { while (n > 0) { await sleep(10); yield n--; } return 'liftoff'; } finally { console.log('cleanup'); } }
(async () => {
  for await (const v of countdown(3)) console.log('got', v);
  const g = countdown(2);
  console.log(await g.next(), await g.next(), await g.next(), await g.next());
  for await (const v of countdown(5)) { if (v < 4) break; console.log('early', v); }
  for await (const v of [sleep(5, 'a'), 'b', Promise.resolve('c')]) console.log(v);
  const custom = { [Symbol.asyncIterator]() { let i = 0; return { next: async () => (i < 2 ? { value: i++, done: false } : { done: true }) }; } };
  for await (const v of custom) console.log('custom', v);
  async function* fails() { yield 1; throw new Error('gen failed'); }
  try { for await (const v of fails()) console.log('f', v); } catch (e) { console.log('caught', e.message); }
  const r = countdown(9); await r.next(); console.log(await r.return('stop'), await r.next());
  console.log(countdown, countdown(1), Object.prototype.toString.call(countdown(1)), typeof countdown(1)[Symbol.asyncIterator]);
  async function* echo() { let received = 'start'; while (true) received = yield received; }
  const e = echo(); console.log((await e.next('x')).value, (await e.next('y')).value, (await e.next('z')).value);
  const order = []; const q = (async function* () { yield 'a'; yield 'b'; })();
  await Promise.all([q.next().then((x) => order.push(x.value)), q.next().then((x) => order.push(x.value)), q.next().then((x) => order.push(x.done))]);
  console.log(order);
})();`,
  ],
  [
    'object literal prototypes and intervals',
    `const o = { __proto__: { inherited: 1 }, own: 2, m() { return super.inherited; } };
console.log(o.inherited, o.m(), Object.getPrototypeOf(o).inherited);
let count = 0; const id = setInterval(() => { count++; console.log('tick', count); if (count === 3) clearInterval(id); }, 100);`,
  ],
  [
    'yield* in async generators',
    `async function* inner() { yield 1; yield 2; }
async function* outer() { yield* inner(); yield* [3, Promise.resolve(4)]; }
(async () => { for await (const v of outer()) console.log(v); })();
async function* src() { try { const got = yield 'a'; console.log('src got', got); yield 'b'; } finally { console.log('src fin'); } }
async function* wrap() { const r = yield* src(); console.log('r', r); }
(async () => {
  const w = wrap(); console.log(await w.next(), await w.next('hello'), await w.return('bye'), await w.next());
  const w2 = wrap(); await w2.next(); try { await w2.throw(new Error('t')); } catch (e) { console.log('thrown', e.message); }
})();`,
  ],
  [
    'using declarations',
    `try { { using a = 1; } } catch (e) { console.log(e.constructor.name, e.message); }
try { { using a = {}; } } catch (e) { console.log(e.constructor.name, e.message); }
const r = (n, fail) => ({ [Symbol.dispose]() { console.log('dispose', n); if (fail) throw new Error('d' + n); } });
try { { using a = r(1, true), b = r(2, true); throw new Error('body'); } } catch (e) { console.log(e.constructor.name, e.message, e.error?.message, e.suppressed?.message, e.suppressed?.error?.message, e.suppressed?.suppressed?.message); }
function f() { using x = r('f'); return 'ret'; } console.log(f());
for (using q of [r('q1'), r('q2')]) console.log('iter');
{ using n = null; console.log('null ok'); }
console.log(typeof Symbol.dispose, String(Symbol.asyncDispose), typeof SuppressedError);
(async () => {
  const ar = (n) => ({ async [Symbol.asyncDispose]() { console.log('async dispose', n); } });
  { await using a = ar(1), b = r(2); console.log('in async'); }
  for (await using c of [ar(3)]) console.log('iter async');
})();`,
  ],
  [
    'await and yield inside expressions',
    `const v = (x) => Promise.resolve(x);
(async () => {
  const obj = { a: await v(1), [await v('k')]: 2, ...(await v({ s: 3 })), m() { return 'm'; }, get g() { return 'g'; } };
  console.log(obj, obj.m(), obj.g);
  console.log((await v(null))?.x, (await v({ x: { y: 5 } }))?.x.y, (await v(undefined))?.x.y.z);
  for (const x of await v([1, 2])) console.log('for', x);
  let i = 0; while (await v(i < 2)) i++; console.log('while', i);
  switch (await v(2)) { case await v(1): console.log('one'); break; case await v(2): console.log('two'); }
  const arr = [0, 0]; arr[await v(1)] = await v(9); console.log(arr);
  let n = 1; n += await v(2); n *= await v(3); console.log(n);
  console.log(\`t\${await v('x')}y\${await v('z')}\`, [...(await v([1, 2])), await v(3)], new Array(await v(2)).length);
  if (await v(true)) console.log('if'); else console.log('else');
  try { throw await v(new Error('thrown')); } catch (e) { console.log(e.message); } finally { console.log(await v('fin')); }
  console.log(await v(1) + await v(2), (await v(false)) || (await v('or')), await v(true) ? await v('a') : 'b', typeof await v(1), -(await v(4)));
  const f = async () => (await v('arrow'));
  console.log(await f(), await (async function () { return await v('ret'); })());
  function* g() { const o = { a: yield 1, b: yield 2 }; return o; }
  const it = g(); it.next(); it.next('A'); console.log(it.next('B'));
})();
(async () => {
  const api = { name: 'api', hello(x) { return this.name + x; } };
  const v = (x) => Promise.resolve(x);
  console.log((await v(api)).hello('!'), (await v(api))['hello']('?'), (await v((x) => x * 2))(4), (await v(null))?.hello(1), api.missing?.(await v(1)));
  class K { constructor(a) { this.a = a; } }
  console.log(new (await v(K))(await v(7)));
})();`,
  ],
  [
    'private members of other objects',
    `class T { #f = 1; get #g() { return 1; } #m() {} static rf(o) { return o.#f; } static rg(o) { return o.#g; } static rm(o) { return o.#m(); } static wf(o) { o.#f = 1; } static wg(o) { o.#g = 1; } static wm(o) { o.#m = 1; } static sm(o) { return o.#m; } }
for (const k of ['rf', 'rg', 'rm', 'wf', 'wg', 'wm', 'sm']) try { T[k]({}); } catch (e) { console.log(k, e.message); }
class S { static #s = 1; static #sm() {} static r(o) { return o.#s; } static m(o) { return o.#sm(); } } for (const k of ['r', 'm']) try { S[k]({}); } catch (e) { console.log(k, e.message); }`,
  ],
  [
    'console.dir, group, count, and assert',
    `console.info('info', 1); console.debug('debug'); console.dir({ a: { b: { c: { d: 1 } } } }); console.dir([1], { depth: 0 });
console.group('G'); console.log('inside'); console.group(); console.log('deeper'); console.groupEnd(); console.groupEnd(); console.log('out');
console.count(); console.count('x'); console.count(); console.countReset(); console.count();
console.assert(1 === 2, 'assert msg'); console.assert(true, 'no');
console.group('Outer', 1); console.log({ a: [1, 2, 3, 4, 5, 6, 7], b: 'x'.repeat(70) }); console.error('err\\nline'); console.groupEnd(); console.groupEnd(); console.log('after');
console.dir('str'); console.dir({ deep: { a: { b: { c: {} } } } }, { depth: null });`,
  ],
  [
    'async delegation to sync iterators',
    `async function* f() { const r = yield* (function* () { const got = yield 1; console.log('got', got); return 42; })(); console.log('r', r); return r; }
(async () => {
  const g = f(); console.log(await g.next(), await g.next('sent'), await g.next());
  for await (const x of 'ab') console.log(x);
  try { for await (const x of 5) {} } catch (e) { console.log(e.constructor.name); }
  async function* h() { yield* (function* () { try { yield 1; } finally { console.log('inner fin'); } })(); }
  const k = h(); await k.next(); console.log(await k.return('R'));
})();`,
  ],
  [
    'iterator closing and delegation',
    `function* g() { try { yield 1; yield 2; } finally { console.log('cleanup'); } }
const [a] = g(); console.log(a); let b; [b] = g(); console.log(b);
const [c, d, e] = g(); console.log(c, d, e);
const it = { [Symbol.iterator]() { return { next() { return { value: 1, done: false }; }, return() { console.log('ret'); return {}; } }; } };
const [p] = it; console.log(p);
const iter = (nt, rt) => ({ [Symbol.iterator]() { return { next() { if (nt) throw new Error('next'); return { value: 1, done: false }; }, return() { console.log('return called'); if (rt) throw new Error('ret'); return {}; } }; } });
try { for (const x of iter(true, false)) {} } catch (e) { console.log(e.message); }
try { for (const x of iter(false, true)) { throw new Error('body'); } } catch (e) { console.log(e.message); }
try { for (const x of iter(false, true)) { break; } } catch (e) { console.log(e.message); }
const bad = { [Symbol.iterator]() { return { next() { return { value: 1, done: false }; }, return() { return 1; } }; } };
try { for (const x of bad) break; } catch (e) { console.log(e.constructor.name); }
try { const [z = (() => { throw new Error('default'); })()] = [undefined]; } catch (e) { console.log(e.message); }
function* outer() { const r = yield* { [Symbol.iterator]() { let n = 0; return { next(v) { n++; console.log('next got', v); return n > 2 ? { value: 42, done: true } : { value: n, done: false }; } }; } }; console.log('r', r); }
const o = outer(); console.log(o.next('a'), o.next('b'), o.next('c'));
function* noThrow() { yield* { [Symbol.iterator]() { return { next() { return { value: 1, done: false }; }, return() { console.log('closing'); return {}; } }; } }; }
const nt = noThrow(); nt.next(); try { nt.throw(new Error('x')); } catch (e) { console.log(e.constructor.name, e.message); }
(async () => {
  const x = { [Symbol.asyncIterator]() { return { next() { return Promise.resolve({ value: 1, done: false }); }, return() { return 1; } }; } };
  try { for await (const v of x) break; console.log('ok'); } catch (e) { console.log(e.name); }
  const y = { [Symbol.asyncIterator]() { return { next() { return Promise.reject(new Error('anext')); }, return() { console.log('should not'); return {}; } }; } };
  try { for await (const v of y) {} } catch (e) { console.log(e.message); }
})();`,
  ],
  [
    'promise combinators over failing iterables',
    `try { Promise.all(null).catch((e) => console.log('rejected', e.constructor.name)); console.log('after'); } catch (e) { console.log('thrown'); }
const it = { [Symbol.iterator]() { return { next() { throw new Error('boom'); } }; } };
Promise.race(it).catch((e) => console.log('race', e.message));
Promise.allSettled(5).catch((e) => console.log('settled', e.constructor.name));`,
  ],
  [
    'super, delete, and symbol copies with await',
    `class A { m() { return 1; } get n() { return 2; } }
class B extends A {
  m() { return 20; }
  get n() { return 30; }
  async f() {
    console.log(super[await Promise.resolve('m')](), super[await Promise.resolve('n')]);
    super[await Promise.resolve('x')] = 5; console.log(this.x);
  }
}
new B().f().then(async () => {
  const o = { x: 1, y: { z: 2 } };
  console.log(delete o[await Promise.resolve('x')], o, delete (await Promise.resolve(o)).y.z, o, delete (await Promise.resolve(null))?.q);
  const s = Symbol('s'); const src = { a: 1, [s]: 2 };
  const copy = { ...src }; const { a, ...rest } = src; console.log(copy[s], rest[s], Object.assign({}, src)[s]);
});`,
  ],
  [
    'Map and Set',
    `const m = new Map([[1, 'a'], ['k', 2]]);
m.set(NaN, { deep: { er: [1] } }).set(-0, 'zero');
console.log(m, m.get(NaN), m.get(0), m.size, m.keys(), m.entries(), new Map(), [m.values()]);
const s = new Set([3, 1, 3, 2]);
for (const v of s) { if (v === 3) { s.delete(1); s.add(4); } console.log(v); }
const it = s.values(); it.next(); console.log(it, s, [...s], new Set('hello'));
m.forEach((v, k) => { if (k === 1) m.delete('k'); console.log(k, v); });
const long = new Map(); for (let i = 0; i < 4; i++) long.set('a fairly long key number ' + i, { value: i });
console.log(long, new WeakMap(), new WeakSet(), Map.groupBy([1, 2, 3], (x) => x % 2));
const a = new Set([1, 2, 3]), b = new Set([2, 3, 4]);
console.log(a.union(b), a.intersection(b), a.difference(b), a.symmetricDifference(b), a.isSubsetOf(b), a.isDisjointFrom(new Set([9])));
const c = new Map(); c.set('self', c); console.log(c, Object.prototype.toString.call(c));
try { Map(); } catch (e) { console.log(e.message); }
try { new Map([1]); } catch (e) { console.log(e.message); }
try { Set.prototype.add.call({}, 1); } catch (e) { console.log(e.message); }`,
  ],
  [
    'JSON',
    `const value = { a: [1, 'x', null, undefined, () => 1], b: undefined, c: NaN, n: { toJSON(k) { return 'K' + k; } } };
console.log(JSON.stringify(value), JSON.stringify(value, null, 2), JSON.stringify(value, ['a', 'c'], '--'));
console.log(JSON.stringify({ a: 1, b: [2] }, (k, v) => (typeof v === 'number' ? v * 10 : v)), JSON.stringify(undefined));
const cycle = { list: [1, { inner: {} }] }; cycle.list[1].inner.back = cycle;
try { JSON.stringify(cycle); } catch (e) { console.log(e.message); }
console.log('%j %j', { a: [1] }, cycle);
console.log(JSON.parse('{"a":[1,{"b":2}],"c":"d"}', (k, v) => (typeof v === 'number' ? v + 1 : v)), JSON.parse(' -1.5e2 '));
for (const text of ['x', '', '{', '[1,]', '{"a":1,}', '{a:1}', '"abc', '1 2', 'undefined', '[1, 2, 3, 4, 5, 6, 7, x, 9, 10, 11, 12]', '01', '-']) {
  try { JSON.parse(text); } catch (e) { console.log(e.name, e.message); }
}
const copy = structuredClone({ m: new Map([[1, [2]]]), s: new Set([1]) }); console.log(copy);`,
  ],
  [
    'iterator helpers',
    `function* naturals() { let i = 0; while (true) yield i++; }
console.log(naturals().filter((x) => x % 2).map((x) => x * x).drop(1).take(3).toArray());
console.log(naturals().take(5).reduce((a, b) => a + b), naturals().some((x) => x > 3), naturals().find((x) => x > 10));
naturals().take(2).forEach((v, i) => console.log('each', v, i));
console.log([[1, 2], [3]].values().flatMap((x) => x).toArray(), new Map([[1, 'a']]).entries().map(([k, v]) => k + v).toArray());
console.log([1].values().map((x) => x), Iterator.from({ next() { return { value: 1, done: false }; } }).take(2).toArray(), Iterator.from('ab').toArray());
function* closing() { try { yield 1; yield 2; } finally { console.log('cleanup'); } }
for (const v of closing().map((x) => x * 10)) { console.log(v); break; }
const helper = [1, 2].values().map((x) => x); console.log(helper.next(), helper.return(), helper.next());
for (const f of [() => [1].values().map(1), () => [1].values().take(-1), () => [].values().reduce((a, b) => a + b), () => new Iterator()]) {
  try { f(); } catch (e) { console.log(e.name, e.message); }
}`,
  ],
  [
    'Promise.withResolvers, Promise.try, and Array.fromAsync',
    `const { promise, resolve } = Promise.withResolvers(); promise.then((v) => console.log('resolved', v)); resolve(5);
Promise.try((a, b) => a + b, 1, 2).then((v) => console.log('try', v));
Promise.try(() => { throw new Error('bad'); }).catch((e) => console.log('caught', e.message));
Array.fromAsync([1, Promise.resolve(2)]).then((a) => console.log('sync', a));
Array.fromAsync({ length: 1, 0: 'a' }, (x) => x + '!').then((a) => console.log('array-like', a));
Array.fromAsync([1, 2], (x) => { if (x === 2) throw new Error('m'); return x; }).catch((e) => console.log('mapper', e.message));
const ticks = (n) => n > 0 && Promise.resolve().then(() => { console.log('tick'); ticks(n - 1); });
ticks(6);
console.log(Array.fromAsync([]));`,
  ],
  [
    'Date with explicit times',
    `const d = new Date(Date.UTC(2024, 0, 31, 12, 30, 45, 678));
console.log(d, [d], { d }, d.getTime(), +d, d.toISOString(), JSON.stringify({ d }), d.getUTCFullYear(), d.getUTCMonth(), d.getUTCDate(), d.getUTCDay(), d.getUTCHours(), d.toUTCString());
console.log(new Date(0), new Date(NaN), new Date('2024-02-29T10:00:00Z'), new Date('2024-02-29'), new Date('x'), String(new Date(NaN)), new Date(8.64e15), new Date(-1e14));
try { new Date(NaN).toISOString(); } catch (e) { console.log(e.name, e.message); }
console.log(new Date(NaN).toJSON(), Date.UTC(2024, 1), Date.UTC(99, 0), Date.parse('2024-01-01T00:00:00+09:00'), Date.parse('bad'));
const e = new Date(Date.UTC(2020, 0, 1)); e.setUTCMonth(13); e.setUTCDate(0); e.setUTCHours(25, 61, 61, 1001);
console.log(e, e.setUTCFullYear(2000, 1, 29), e.setTime(5), e.setUTCMilliseconds(), e.getTime());
class MyDate extends Date {} const k = new Date(0); k.note = 'x';
console.log(new MyDate(0), k, new Date(5) - new Date(3), [new Date(0), new Date(1)].sort((a, b) => b - a), Object.prototype.toString.call(d), structuredClone(new Date(0)));
console.log(new Date(2024, 0, 31, 12).getHours(), new Date(2024, 1, 30).getDate(), new Date(99, 0).getFullYear(), typeof (d + 1), typeof Date());
const o = { [Symbol.toPrimitive](hint) { return hint === 'number' ? 42 : 'str:' + hint; } }; console.log(+o, \`\${o}\`, o + '');
try { Date.prototype.getTime.call({}); } catch (e) { console.log(e.message); }`,
  ],
  [
    'everyday Array, Object, Number, String, and Math members',
    `const a = [3, 1, 2];
console.log(a.toSorted(), a.toReversed(), a.toSpliced(1, 1, 'x', 'y'), a.with(-1, 9), a, [1, 2, 3, 4, 5].copyWithin(0, 3));
try { a.with(5, 0); } catch (e) { console.log(e.message); }
const o = Object.defineProperty({ shown: 1 }, 'hidden', { value: 2 });
Object.defineProperties(o, { twice: { get() { return this.shown * 2; }, enumerable: true } });
console.log(o, o.hidden, o.twice, Object.getOwnPropertyNames(o), Object.getOwnPropertyDescriptor(o, 'hidden'), Object.getOwnPropertyNames([1]));
try { Object.defineProperty(o, 'hidden', { value: 3 }); } catch (e) { console.log(e.message); }
console.log(Object.fromEntries([['a', 1], ['b', 2]]), Object.groupBy([1, 2, 3], (x) => (x > 1 ? 'big' : 'small')), Object.is(-0, 0), Object.isFrozen(Object.freeze({})));
console.log(Object.setPrototypeOf({ n: 'x' }, { hi() { return 'hi ' + this.n; } }).hi(), Object.isSealed(Object.seal({ a: 1 })));
console.log((123.456).toPrecision(4), (0.00012).toPrecision(1), (12345).toExponential(2), 'Å'.normalize('NFD').length);
console.log(Math.fround(5.5), Math.clz32(1), Math.imul(3, 4), Math.expm1(0), Math.log1p(0), Math.sinh(0), Math.cosh(0), Math.tanh(0));`,
  ],
  [
    'format placeholders with BigInts and symbols',
    `console.log('%i', 7n); console.log('%d items', 3n); console.log('%d|%i|%f|%s', Symbol('s'), Symbol('t'), Symbol('u'), Symbol('v'));
console.log('%s|%s', 5n, 0n, -0); console.log('%f', 5n, '%d', -0); console.log('%d|%i|%f|%s', {}, {}, {}, -0);`,
  ],
  [
    'optional chains, holes, and templates around await',
    `{
async function f(a) { return a?.b(await 1).c; }
async function g(a) { return [a?.b(await 2).c(), a?.b(await 3).c ?? 'fallback', a?.(await 4).x, (a?.b)?.(await 5)]; }
(async () => { console.log(await f(null), await g(null), await f({ b: (x) => ({ c: x }) })); })();
}
{
(async () => {
  const a = [, await 1]; console.log(0 in a, a);
  const o = { [Symbol.toPrimitive]() { console.log('coerce'); return 'A'; } };
  console.log(\`\${o}\${await (async () => { console.log('awaited'); return 'B'; })()}\`);
  function f(...args) { return args.length; } console.log(f(await 1, ...[2, 3]));
})();
}`,
  ],
  [
    'regular expression replacement callbacks and templates',
    `const re = /a/g; re.lastIndex = 1;
console.log('xaxa'.replace(re, (m) => { console.log(re.lastIndex); re.lastIndex = 20; return 'x'; }), re.lastIndex);
const y = /a/y; y.lastIndex = 1; console.log('aa'.replace(y, (m) => String(y.lastIndex)), y.lastIndex);
console.log('John Smith'.replace(/(\\w+)\\s(\\w+)/, '$2 $1 $$ $& $\` $\\' $3 $10 $01 $<x>'), 'abc'.replace(/(?<x>b)/, '[$<x>][$<y>][$<x]'));
console.log('a1b2c3d4e5f6g7h8i9j0k'.replace(/(a)(1)(b)(2)(c)(3)(d)(4)(e)(5)(f)/, '$11|$10|$1$0|$12'), 'aaa'.replace(/a*?/g, '-'), 'x'.replace(/(y)?x/, '[$1]'));
console.log('abc'.replace(/(?<n>b)/, (...args) => JSON.stringify(args)));
try { const s = 'a'.repeat(100000); console.log(s.replace(/a/g, s).length); } catch (e) { console.log(e.name, e.message); }`,
  ],
  [
    'overridden iterators and passed-through results',
    `{
const a = [1, 2]; a[Symbol.iterator] = function* () { yield 9; }; console.log([...a]); console.log([...[1, 2]]);
const b = [3, 4]; b[Symbol.iterator] = undefined; try { [...b]; } catch (e) { console.log(e.constructor.name); }
const g = (function* () { yield 1; yield 2; })(); g.next = () => ({ done: true }); console.log([...g]);
const it = [5, 6].values(); it.return = () => { console.log('ret'); return {}; }; for (const v of it) break;
}
{
const r={done:false,get value(){console.log("value");return 3}};const it={ [Symbol.iterator](){return {next(){return r}}}};function* f(){yield* it} let x=f().next();console.log(x===r);console.log("after");console.log(x.value); const y = { get [Symbol.asyncIterator]() { console.log("get"); return function(){ return {next(){return Promise.resolve({done:true})}}} } }; (async()=>{ for await (const v of y) {} })();
}`,
  ],
  [
    'promise combinators over lazy iterables',
    `const a = { get then() { console.log('then'); return undefined; } };
const it = { *[Symbol.iterator]() { yield a; console.log('next'); yield 2; } };
Promise.all(it).then((v) => console.log('all', v.length));
const twice = { then(resolve) { resolve(1); resolve(2); } };
Promise.all([twice, 3]).then((v) => console.log(v));
Promise.allSettled([]).then((v) => console.log('empty', v)); Promise.any([]).catch((e) => console.log(e.constructor.name, e.errors));
Promise.race([]).then(() => console.log('never'));`,
  ],
  [
    'await using with a sync disposer',
    `async function f(){ { await using x = { [Symbol.dispose](){ console.log("dispose"); return new Promise(()=>{}); } }; } console.log("after"); } f();`,
  ],
  [
    'methods with awaited keys and out-of-range template escapes',
    `(async () => {
  const proto = { greet() { return 'proto'; } };
  const o = { __proto__: proto, [await 'greet']() { return super.greet() + '!'; }, [await 'f']: function () {}, [await 'g']: () => {} };
  console.log(o.greet(), o.f.name, o.g.name);
})();
const t = (s) => [s[0] === undefined, s.raw[0]]; console.log(t\`\\u{FFFFFFFF}\`, t\`\\u{10FFFF}\`);`,
  ],
  [
    'iterator return getters, using bindings, chains, and match indices',
    `console.log('%o %O', 'x', 'y');
const it = [1, 2].values(); Object.defineProperty(it, 'return', { get() { console.log('get return'); return undefined; } }); console.log([...it]);
try { { using x = { get [Symbol.dispose]() { console.log(typeof x); return () => {}; } }; } } catch (e) { console.log(e.constructor.name); }
(async () => { let o; console.log(o?.a[await 1].b); })();
const m = /(?<x>a)/d.exec('a'); console.log(m.indices.groups.x === m.indices[1]);`,
  ],
  [
    'JSON revivers with source context, replacers that grow arrays, and structured clones of builtins',
    `console.log(JSON.parse('[9007199254740993, 1.50, "a", {"x": true}]', (k, v, c) => typeof v === 'number' ? c.source : k === '' ? v : [v, c]));
const a = [1, 2]; console.log(JSON.stringify(a, (k, v) => { if (k === '0') a.push(3); return v; }), a.length);
const re = /ab/gi; re.lastIndex = 2; const d = new Date(0);
const c = structuredClone({ re, d, again: d, m: new Map([[1, re]]) });
console.log(c.re.test('AB'), c.re.lastIndex, c.re !== re, c.d === c.again, c.m.get(1) === c.re);
class D extends Date {} class M extends Map {} class E extends RangeError {}
console.log(structuredClone(new D(0)) instanceof D, structuredClone(new M()) instanceof M, structuredClone(new E('x')) instanceof RangeError, structuredClone(new E('x')) instanceof E);`,
  ],
  [
    'Maps and Sets that churn under live iterators',
    `const m = new Map();
for (let i = 0; i < 20000; i++) { m.set(i, i); if (m.size > 10) m.delete(m.keys().next().value); }
console.log(m.size, [...m.keys()].join());
const s = new Set([1, 2, 3]); const it = s.values(); console.log(it.next().value);
for (let i = 4; i < 40; i++) { s.add(i); s.delete(i - 3); } console.log([...it]);
const t = new Set([1, 2, 3]); const it2 = t.values(); it2.next(); t.clear(); t.add(9); console.log([...it2]);
const u = new Set(); for (let i = 0; i < 30; i++) u.add(i); const seen = [];
u.forEach((x) => { seen.push(x); if (x < 25) { u.delete(x); u.delete(x + 1); } if (x === 5) u.add(100); }); console.log(seen.join(), [...u].join());
const a = new Set([1, 2]); console.log([...a.difference({ size: 10, has(x) { if (x === 1) a.delete(2); return x === 2; }, keys() { return [][Symbol.iterator](); } })]);
try { new Set([1, 3]).isSupersetOf({ size: 1, has() { return false; }, keys() { return { next() { return { done: false, value: 2 }; }, return() { return 1; } }; } }); } catch (e) { console.log(e.name); }
for (const key of [Symbol.for('x'), Symbol('y')]) { try { new WeakMap().set(key, 1); console.log('accepted'); } catch (e) { console.log(e.name); } }
console.log(Symbol.keyFor(Symbol.for('x')));`,
  ],
  [
    'locale lists and invalid locale options for dates',
    `console.log(new Date(0).toLocaleDateString(['ja-JP'], { timeZone: 'UTC', year: 'numeric', month: 'long', day: 'numeric' }));
console.log(new Date(0).toLocaleString(['de-DE'], { timeZone: 'UTC' }));
for (const args of [['bad_locale!'], ['en-US', { timeZone: 'Nowhere/X' }]]) { try { new Date(0).toLocaleString(...args); } catch (e) { console.log(e.name); } }`,
  ],
  [
    'sealed and non-extensible arrays',
    `'use strict';
const a = Object.seal([1, 2]); a[0] = 9;
for (const f of [() => a.push(3), () => { delete a[1]; }, () => { a.length = 0; }, () => a.pop()]) { try { f(); } catch (e) { console.log(e.message); } }
console.log(a, Object.isSealed(a), Object.isFrozen(a), Object.isSealed([1]));
const b = Object.preventExtensions([1, 2, 3]); b.pop(); b.length = 4;
for (const f of [() => { b[5] = 1; }, () => b.push(1)]) { try { f(); } catch (e) { console.log(e.message); } }
console.log(b);
const c = Object.freeze([1]); for (const f of [() => { c[0] = 2; }, () => c.push(2), () => { c.length = 0; }]) { try { f(); } catch (e) { console.log(e.message); } }`,
  ],
  [
    'iterator helpers and wrappers after failures, and entries whose access throws',
    `let i = 0; const it = Iterator.from({ next() { i++; if (i === 1) throw new Error('x'); return { value: i, done: false }; } }).map((x) => x);
try { it.next(); } catch (e) { console.log(e.message); } console.log(it.next());
const r = { value: 2, done: false, extra: 3 }; const w = Iterator.from({ next() { return r; }, return() { return r; } });
console.log(w.next() === r, w.return() === r, [...Iterator.from({ i: 0, next() { return { value: this.i, done: this.i++ > 2 }; } })]);
function* pairs() { try { yield { get 0() { throw new Error('bad'); }, 1: 2 }; } finally { console.log('cleanup'); } }
try { Object.fromEntries(pairs()); } catch (e) { console.log(e.message); }
const log = []; Object.defineProperty({}, 'x', { get enumerable() { log.push('e'); return true; }, get configurable() { log.push('c'); return true; }, get value() { log.push('v'); return 1; }, get writable() { log.push('w'); return true; } }); console.log(log.join(''));`,
  ],
  [
    'timer delay clamping, argument order before callee checks, and private brand tests with await',
    `setTimeout(() => console.log('later'), 5); setTimeout(() => console.log('zero'), 0);
try { structuredClone((async function* () {})()); console.log('cloned'); } catch (e) { console.log(e.name); }
try { undefinedThing(console.log('arg first')); } catch (e) { console.log(e.name); }
try { (1)(console.log('call arg')); } catch (e) { console.log(e.name); }
try { new (1)(console.log('new arg')); } catch (e) { console.log(e.name); }
(async () => {
  try { new (1)(await (async () => { console.log('awaited arg'); return 1; })()); } catch (e) { console.log(e.name); }
  class C { #x; static has(o) { return #x in o; } async f(o) { return #x in await o; } }
  console.log(await new C().f(new C()), await new C().f({}));
})();`,
  ],
  [
    'delegated next arguments, copies under changing getters, sparse locale lists, and deep clones',
    `function* outer() { yield* { [Symbol.iterator]() { return { next(...a) { console.log('next args', a.length); return { done: a.length === 1 && a[0] === undefined && this.n++ > 0, value: 1 }; }, n: 0 }; } }; }
const g = outer(); g.next(); g.next(undefined);
const s1 = Symbol('a'), s2 = Symbol('b');
const src = { get x() { delete src[s2]; return 1; }, [s1]: 1, [s2]: 2 };
console.log(Object.keys({ ...src }).length, Object.getOwnPropertySymbols({ ...src }).length);
console.log(new Date(0).toLocaleDateString([, 'ja-JP'], { timeZone: 'UTC', year: 'numeric', month: 'long', day: 'numeric' }));
let x = {}; for (let i = 0; i < 10000; i++) x = { x }; try { structuredClone(x); console.log('ok'); } catch (e) { console.log(e.name); }`,
  ],
  [
    'accessor names and duplicate JSON keys',
    `const k="x", s=Symbol("y"); const o={get [k](){return 1}, set [s](v){}}; console.log(Object.getOwnPropertyDescriptor(o,"x").get.name, Object.getOwnPropertyDescriptor(o,s).set.name); class C { get [k]() {} static set [s](v) {} } console.log(Object.getOwnPropertyDescriptor(C.prototype,"x").get.name, Object.getOwnPropertyDescriptor(C,s).set.name); (async()=>{ const p={get [await "x"](){return 1}, set [await s](v){}}; console.log(Object.getOwnPropertyDescriptor(p,"x").get.name, Object.getOwnPropertyDescriptor(p,s).set.name); })()
JSON.parse('{"b":0,"a":1,"a":{}}',function(k,v,c){if(k==='b')this.a=1;if(k==='a')console.log(c.source);return v});`,
  ],
  [
    'implicit iterator closing passes no arguments',
    `const it = () => ({ [Symbol.iterator]() { return { next() { return { value: 1, done: false }; }, return(...a) { console.log('return args', a.length); return {}; } }; } });
function* g() { yield* it(); } const x = g(); x.next(); try { x.throw(new Error('t')); } catch (e) { console.log(e.constructor.name); }
const y = g(); y.next(); console.log(y.return(5));
(async () => { for await (const v of it()) break; })();`,
  ],
  [
    'rejected values from sync iterators under await',
    `const x = () => ({ [Symbol.iterator]() { return { next() { return { value: Promise.reject('x'), done: false }; }, return() { console.log('closed'); return { done: true }; } }; } });
async function* f() { yield* x(); }
(async () => { try { await f().next(); } catch (e) { console.log(e); } try { for await (const v of x()) {} } catch (e) { console.log('loop', e); } })();`,
  ],
  [
    'sync iterators whose next throws under for await',
    `const x={[Symbol.iterator](){return{next(){throw "x"},return(){console.log("closed");return {}}}}};(async()=>{try{for await(const v of x){}}catch(e){console.log(e)}})()`,
  ],
  [
    'failing throw steps and value getters of sync iterators under await',
    `const x = { [Symbol.iterator]() { return { next() { return { done: false, value: 1 }; }, throw() { throw 'x'; }, return() { console.log('closed'); return {}; } }; } };
async function* g() { yield* x; }
const y = { [Symbol.iterator]() { return { next() { return { done: false, get value() { throw 'v'; } }; }, return() { console.log('closed y'); return {}; } }; } };
(async () => { let i = g(); await i.next(); try { await i.throw('z'); } catch (e) { console.log(e); } try { for await (const v of y) {} } catch (e) { console.log(e); } })();`,
  ],
  [
    'Symbol.hasInstance',
    `console.log(1 instanceof { [Symbol.hasInstance]: () => true });
class A { static [Symbol.hasInstance](x) { return x === 5; } } console.log(5 instanceof A, 4 instanceof A, [] instanceof Array, new A() instanceof Object);
for (const r of [2, {}, null]) { try { 1 instanceof r; } catch (e) { console.log(e.message); } }
console.log(Function.prototype[Symbol.hasInstance].call(Array, []), typeof Symbol.hasInstance);`,
  ],
  [
    'failing result getters and return lookups under for await',
    `async function f() { const it = { [Symbol.asyncIterator]() { return this; }, next() { return Promise.resolve({ value: 1, done: false }); }, get return() { throw Error('close'); } }; try { for await (const x of it) { throw Error('body'); } } catch (e) { console.log(e.message); } }
async function g() { const it = { [Symbol.asyncIterator]() { return this; }, next() { return Promise.resolve({ get done() { throw Error('next'); } }); }, return() { console.log('closed'); return Promise.resolve({}); } }; try { for await (const x of it) {} } catch (e) { console.log(e.message); } }
f().then(g);`,
  ],
  [
    'closing flatMap helpers whose inner iterator fails to close',
    `function* outer(){try {yield 1;} finally {console.log("outer close")}} function* inner(){try {yield 2;} finally {throw Error("inner close")}} const it=outer().flatMap(()=>inner()); console.log(it.next().value); try {it.return()} catch(e){console.log(e.message)}`,
  ],
  [
    'throwing disposers of await using',
    `async function f() { try { { await using x = { [Symbol.dispose]() { console.log('dispose'); throw 'err'; } }; } } catch (e) { console.log('caught', e); } }
async function g() { try { { await using x = { [Symbol.asyncDispose]() { console.log('adispose'); throw 'aerr'; } }; } } catch (e) { console.log('caught', e); } }
f(); g(); queueMicrotask(() => console.log('micro')); console.log('end');`,
  ],
  [
    'null resources of await using among other disposers',
    `const log = (s) => console.log(s);
const tick = (n) => { for (let i = 0; i < n; i++) queueMicrotask(() => log('tick ' + i)); };
async function a() { { await using x = null, y = undefined; } log('a done'); }
async function b() { { await using x = null; using s = { [Symbol.dispose]() { log('sync b'); } }; await using z = null; } log('b done'); }
async function c() { { await using x = { async [Symbol.asyncDispose]() { log('async c'); } }; await using n = null; } log('c done'); }
async function d() { { using s = { [Symbol.dispose]() { log('sync d'); } }; await using n = null; } log('d done'); }
async function main() { for (const f of [a, b, c, d]) { f(); tick(4); await new Promise((r) => setTimeout(r, 0)); } }
main();`,
  ],
  [
    'failing steps of Array.fromAsync',
    `const mk = (next) => ({ [Symbol.iterator]() { return { next, return() { console.log('close'); return {}; } }; } });
const amk = (next) => ({ [Symbol.asyncIterator]() { return { next, return() { console.log('aclose'); return {}; } }; } });
(async () => {
  for (const [name, it] of [
    ['sync throw', mk(() => { throw Error('bad'); })],
    ['sync nonobj', mk(() => 1)],
    ['sync reject value', mk(() => ({ done: false, value: Promise.reject(Error('rv')) }))],
    ['sync getter', mk(() => ({ get done() { throw Error('gd'); } }))],
    ['async throw', amk(() => { throw Error('abad'); })],
    ['async reject', amk(() => Promise.reject(Error('arej')))],
    ['async nonobj', amk(() => Promise.resolve(1))],
    ['map throw', mk(() => ({ done: false, value: 1 }))],
  ]) {
    console.log('--', name);
    await Array.fromAsync(it, name === 'map throw' ? () => { throw Error('m'); } : undefined).catch((e) => console.log(e.message));
  }
})();`,
  ],
  [
    'returning from async iteration of sync iterators without return',
    `const arr = { [Symbol.iterator]() { let i = 0; return { next() { return { done: i > 3, value: i++ }; } }; } };
async function* g() { const r = yield* arr; console.log('r', r); }
const tick = (n) => n > 0 && Promise.resolve().then(() => { console.log('tick'); tick(n - 1); });
(async () => { const it = g(); await it.next(); tick(5); console.log(await it.return(7)); for await (const x of arr) { if (x === 1) break; } console.log('after break'); })();`,
  ],
  [
    'return values passed to async generators delegating with yield*',
    `const it = { [Symbol.asyncIterator]() { return this; }, next() { return Promise.resolve({ value: 1, done: false }); }, return(v) { console.log('received', v instanceof Promise, v); return Promise.resolve({ value: v, done: true }); } };
async function* f() { yield* it; }
const s = { [Symbol.iterator]() { return { next: () => ({ value: 1, done: false }), return(v) { console.log('sync received', v); return { value: v, done: true }; } }; } };
async function* h() { try { yield* s; } finally { console.log('h finally'); } }
(async () => {
  let g = f(); await g.next(); console.log(await g.return(Promise.resolve(5)));
  g = h(); await g.next(); console.log(await g.return(Promise.resolve(6)));
})();`,
  ],
  [
    'regular expressions passed to literal string searches',
    `for (const m of ["includes","startsWith","endsWith"]) try { console.log("a/a/"[m](/a/)) } catch (e) { console.log(e.name, e.message) } console.log("abc".includes("b", 1), "abc".startsWith("b", 1), "abc".endsWith("b", 2), "abc".includes({ toString() { return "c" } }))`,
  ],
  [
    'async iteration of sync iterables without throw',
    `const it = { get [Symbol.asyncIterator]() { console.log('get async'); return undefined; }, *[Symbol.iterator]() { yield 7; } };
Array.fromAsync(it).then((a) => console.log(a));
async function* g() { yield* [1, 2]; }
const s = { [Symbol.iterator]() { return { next: () => ({ value: 1, done: false }), return() { console.log('sync close'); return {}; } }; } };
async function* h() { yield* s; }
(async () => {
  const it2 = g(); await it2.next(); it2.throw('x').catch((e) => console.log('error', e.message));
  let n = 0; function tick() { console.log('tick', ++n); if (n < 3) queueMicrotask(tick); } queueMicrotask(tick);
  await new Promise((r) => setTimeout(r, 0));
  const it3 = h(); await it3.next(); await it3.throw('y').catch((e) => console.log('error', e.message));
  console.log(await Array.fromAsync({ async *[Symbol.asyncIterator]() { yield 1; } }));
})();`,
  ],
  [
    'failing cleanup of Array.fromAsync',
    `async function* f() { try { yield 1; } finally { console.log('close'); throw Error('close'); } }
function* g() { try { yield 1; } finally { console.log('sclose'); throw Error('sclose'); } }
(async () => {
  for (const it of [f(), g()]) await Array.fromAsync(it, () => { throw Error('mapper'); }).then(() => console.log('ok'), (e) => console.log(e.message));
})();`,
  ],
  [
    'iterator helpers whose arguments are invalid and whose cleanup fails',
    `const mk = () => Iterator.from({ next() { return { done: false, value: 1 }; }, return() { console.log('close'); throw Error('close'); } });
try { mk().take(-1); } catch (e) { console.log(e.name, e.message); }
try { mk().map(2); } catch (e) { console.log(e.name, e.message); }
try { mk().drop(NaN); } catch (e) { console.log(e.name, e.message); }`,
  ],
  [
    'an iterator method getter read once by for await',
    `let n=0;const o={get [Symbol.iterator](){console.log("get",++n);return n===1?undefined:function*(){yield 1}}};(async()=>{try{for await(const x of o)console.log(x)}catch(e){console.log(e.name)}})()`,
  ],
  [
    'assignments to using bindings',
    `const d = () => ({ [Symbol.dispose]() {}, [Symbol.asyncDispose]() {} });
function f() { using x = d(); x = 1; }
async function g() { await using y = d(); y = 1; }
function h() { const z = 1; z = 2; }
for (const fn of [f, h]) { try { fn(); } catch (e) { console.log(e.name, e.message); } }
g().catch((e) => console.log(e.name, e.message));`,
  ],
  [
    'inherited and getter options of Date locale methods',
    `const d = new Date(Date.UTC(2020, 0, 15, 12));
const base = { year: 'numeric', month: 'long', timeZone: 'UTC' };
console.log(d.toLocaleDateString('en-US', Object.create(base)));
class Opts { get year() { return 'numeric'; } get month() { return 'long'; } get timeZone() { return 'UTC'; } }
console.log(d.toLocaleDateString('en-US', new Opts()));
console.log(d.toLocaleString('en-US', { timeZone: 'UTC', hour: '2-digit', minute: '2-digit' }));
try { d.toLocaleString('en-US', { get timeZone() { throw new Error('tz'); } }); } catch (e) { console.log(e.message); }`,
  ],
  [
    'BigInt toLocaleString with locales and options',
    `console.log((1234n).toLocaleString("de-DE"), (1234n).toLocaleString("en-US", { useGrouping: false }), (1234567n).toLocaleString(), (12n).toLocaleString("en-US", { style: "currency", currency: "JPY" }));`,
  ],
  [
    'invalid arguments of iterator helpers',
    `function* g() {}
for (const v of [Symbol.iterator, null, 1n, 123, undefined, {}, [1], 'has', true]) { try { g().map(v); } catch (e) { console.log(e.message); } }
for (const v of ['abc', undefined, NaN, -1, -0.5, Symbol()]) { try { g().take(v); } catch (e) { console.log(e.message); } try { g().drop(v); } catch (e) { console.log(e.message); } }`,
  ],
  [
    'null locales of toLocaleString',
    `try{console.log((123n).toLocaleString(null))}catch(e){console.log(e.name,e.message)} console.log((123n).toLocaleString(undefined)); try{console.log(new Date(0).toLocaleString(null))}catch(e){console.log(e.name,e.message)}`,
  ],
  [
    'console.dir layout options',
    `console.dir([1, 2, 3], { maxArrayLength: 1 });
console.dir({ a: 1, b: 2 }, { compact: false });
console.dir({ a: { b: { c: { d: 1 } } }, e: [1, 2] }, { compact: true });
console.dir({ a: { b: { c: { d: 1 } } } }, { depth: null, compact: 1 });
console.dir(Array.from({ length: 30 }, (_, i) => i * 7), { breakLength: 40 });
console.dir(new Map([[1, 'a'], [2, 'b'], [3, 'c']]), { maxArrayLength: 2 });
console.dir(new Set([1, 2, 3]), { maxArrayLength: 0 });
console.dir({ s: 'x'.repeat(30), t: [1, 2, 3] }, { breakLength: Infinity });
console.dir(Array.from({ length: 10 }, (_, i) => i), { compact: false });
console.dir([[1, 2, [3, 4]], { k: 'v' }], { compact: true, breakLength: 10 });
console.dir({ a: 1 }, { depth: -1 }); console.dir([1, 2], { depth: -1 }); console.dir([1, 2, 3], { maxArrayLength: -2 });
const o = { a: 1 }; o.self = o; console.dir(o, { compact: true }); console.dir(o, { compact: true, breakLength: 1 }); console.dir(o, { compact: false });
console.dir({ alpha: { beta: [1, 2, 3], gamma: 'a long string value here' }, delta: [ { x: 1 }, { y: 2 } ] }, { compact: true, breakLength: 20 });
console.dir({ a: [1, 2, 3, 4, 5, 6, 7, 8], b: new Map([[1, { z: 1 }]]) }, { compact: true });
console.dir({ a: { b: 1 } }, { compact: 0 });
console.dir({ text: "abcdefghijklmnop\\nnext" }, { compact: true, breakLength: 10 });
console.dir(["abcdefghijklmnop\\nnext"], { compact: true, breakLength: 10 });
console.dir({ text: "abcdefghijklmnop\\nnext" }, { breakLength: 10 });`,
  ],
  [
    'locale formatting of invalid dates',
    `for (const m of ['toLocaleString', 'toLocaleDateString', 'toLocaleTimeString']) {
  try { console.log(m, new Date(NaN)[m](null)); } catch (e) { console.log(m, e.name, e.message); }
  try { console.log(m, new Date(NaN)[m]('en-US', { get timeZone() { console.log('read'); return 'UTC'; } })); } catch (e) { console.log(m, e.name, e.message); }
  try { console.log(m, new Date(0)[m](null)); } catch (e) { console.log(m, e.name, e.message); }
}`,
  ],
  [
    'arrays of wide and emoji strings',
    `console.log(Array(7).fill('🦊'));
console.log(Array(10).fill('🇯🇵'));
console.log(['日本語', 'abc', 'ｱｲｳ', '한국어', '👨‍👩‍👧', '👍🏽', 'é', 'é', 'x', 'yy', 'zzz']);
console.log(Array.from({ length: 12 }, (_, i) => '★'.repeat(i % 3 + 1)));
console.log({ [Symbol()]: 1, [Symbol('k')]: [1], a: 2 }, [Object.assign([1], { [Symbol.iterator]: 0 })]);`,
  ],
  [
    'long nested strings and named generator expressions',
    `const o = { text: 'x'.repeat(12000) };
console.log(['a'.repeat(10001)].toString().length);
console.log([('ab\\n').repeat(4000)]);
console.log({ t: 'y'.repeat(10002) });
console.log('z'.repeat(10005).length);
console.log(['q'.repeat(10000)]);
const values = function* recur(n) { if (n > 0) yield* recur(n - 1); yield n; }; console.log([...values(2)]);
const g = function* inner() { yield inner === g; }; console.log(g().next());
const a = async function* ai() { yield typeof ai; }; a().next().then(console.log);`,
  ],
  [
    'Array.from reading iterator and length getters once before construction',
    `let reads = 0;
const iterable = { get [Symbol.iterator]() {
  console.log('iterator', ++reads);
  return reads === 1 ? function* () { yield 1; yield 2; } : undefined;
} };
console.log(Array.from(iterable), reads);
let lengths = 0;
const arrayLike = { 0: 'a', 1: 'b', get length() { return ++lengths; }, [Symbol.iterator]: null };
class List extends Array { constructor(...args) { super(...args); console.log('construct', args); } }
console.log(List.from(arrayLike), lengths);
let constructed = 0;
class Result extends Array { constructor(...args) { super(...args); constructed++; } }
try { Result.from({ [Symbol.iterator]: 1 }); } catch (e) { console.log(e.name, constructed); }`,
  ],
  [
    'lowered call spreads retain call and constructor names',
    `const f=(...args)=>args; const g=()=>5; const h=()=>null; const o={m(){}}; class C {}
for (const run of [()=>f(...g(),1),()=>f(1,...o.m(),2),()=>f(...g(),...g()),()=>Math.max(...g(),1),
  ()=>new C(...h(),1),()=>f(...g?.(),1),()=>f(...(g()),1),()=>f(...new Number(5),1),()=>f(...g())]) {
  try {run();} catch(e) {console.log(e.message);}
}
function* beforeYield(){f(...g(),yield 1);}
try{beforeYield().next();}catch(e){console.log(e.message);}
function* afterYield(){f(yield 1,...g());}
const iterator=afterYield();iterator.next();try{iterator.next(1);}catch(e){console.log(e.message);}`,
  ],
  [
    'legacy accessor definitions on frozen, sealed, and non-extensible objects',
    `const cases = [
  ['frozen get', () => { const x = Object.freeze({ a: 1 }); x.__defineGetter__('a', () => 42); return x.a; }],
  ['nonext set', () => { const x = Object.preventExtensions({}); x.__defineSetter__('a', (v) => {}); return Object.keys(x); }],
  ['plain', () => { const x = { a: 1 }; x.__defineGetter__('a', () => 42); return [x.a, Object.getOwnPropertyDescriptor(x, 'a').enumerable]; }],
  ['half kept', () => { const x = {}; x.__defineGetter__('a', () => 1); x.__defineSetter__('a', (v) => { console.log('set', v); }); x.a = 5; return x.a; }],
  ['sealed existing accessor', () => { const x = {}; x.__defineGetter__('a', () => 1); Object.seal(x); x.__defineSetter__('a', () => {}); return 'no'; }],
  ['not callable', () => ({}).__defineGetter__('a', 1)],
  ['array index', () => { const a = [1]; a.__defineGetter__('0', () => 9); return a[0]; }],
];
for (const [n, f] of cases) { try { console.log(n, f()); } catch (e) { console.log(n, e.name, e.message); } }`,
  ],
  [
    'array lengths converted twice, as ToUint32 and as ToNumber',
    `for (const [name, run] of [
  ['define ro', (v) => { const a = [1]; Object.defineProperty(a, 'length', { writable: false }); Object.defineProperty(a, 'length', { value: v }); return a.length; }],
  ['define', (v) => { const a = [1]; Object.defineProperty(a, 'length', { value: v }); return a.length; }],
  ['assign', (v) => { const a = [1]; a.length = v; return a.length; }],
]) {
  for (const make of [() => { let n = 0; return { valueOf() { return ++n; } }; }, () => ({ valueOf() { console.log('called'); return 1; } }), () => -0, () => 1.5, () => '2', () => 2 ** 32, () => NaN]) {
    try { console.log(name, run(make())); } catch (e) { console.log(name, e.name, e.message); }
  }
}`,
  ],
  [
    'operator expressions named in error messages and numeric separators in fractions',
    `const a = 1, b = 2, o = { x: 1 }; let c = 1, i = 0; const fns = [() => 1];
function main() {
  for (const run of [() => fns[i + 1](), () => fns[(i * 2) % 2 + 1](), () => fns[-i - 1](), () => fns[i++ + 1](), () => fns[a ? 1 : 2](),
    () => (1 + 2 * 3)(), () => ('s' + 't' + a)(), () => (a != b)(), () => (!!a)(), () => (typeof a === 'x')(), () => (a, b, c)(),
    () => (o.x = 1)(), () => (c += 1)(), () => (\`x\${a}\${b}\`)(), () => (a + 1 + 2)(), () => ((a + b) + c)(), () => (a && b || c)(),
    () => ((-a) ** 2)(), () => (~1 + a)(), () => fns[(\`plain\`)](),
    () => { for (const x of (a + b)); }, () => { for (const x of (a + b + c)); }, () => { for (const x of (a && b)); },
    () => { for (const x of (a ? b : c)); }, () => { for (const x of !(a + b)); }, () => { for (const x of !a); }, () => [...(a ? b : c)]]) {
    try { run(); } catch (e) { console.log(e.message); }
  }
}
main();
for (const n of [1234.123456789, -1234.5678, 0.0001234, 1e21, -0.12345, 1.123, 1234n]) console.dir({ n }, { numericSeparator: true });`,
  ],
  [
    'for-of over nullish coalescing with parenthesized and optional-chain operands',
    `const o = { a: 1, b: null, f: null }; let x = 5; let nul = null;
function main() {
  for (const run of [() => { for (const v of (x) ?? o.a); }, () => { for (const v of o.a ?? (x)); }, () => { for (const v of o.f?.() ?? x); }, () => { for (const v of o.f?.() ?? 3); }, () => { for (const v of (o.a) ?? x); }, () => { for (const v of o.a ?? o.b.c); }, () => { for (const v of (nul) ?? (x)); }]) {
    try { run(); } catch (e) { console.log(e.message); }
  }
}
main();`,
  ],
  [
    'callee member errors preserve temporary receivers and canonical regular expression flags',
    `class Point {}
const key = 'missing';
const cases = [
  () => new Point().missing(),
  () => ((x) => x).missing(),
  () => (function () {}).missing(),
  () => (class {}).missing(),
  () => (/a/gi).missing(),
  () => (/a/ig).missing(),
  () => (/a\\/b/gi).missing(),
  () => (123n).missing(),
  () => new Point()['missing'](),
  () => ((x) => x)[key](),
  () => (function () {})[0](),
  () => (class {})[123n](),
  () => (/a/gi)[key](),
  () => (123n)[key](),
  () => new Point()?.missing(),
  () => ((x) => x)?.missing(),
  () => (class {})?.['missing'](),
  () => (/a/ig)?.[key](),
  () => (123n)?.missing(),
  () => new Point().missing?.(),
];
for (const run of cases) { try { run(); } catch (e) { console.log(e.message); } }
`,
  ],
  [
    'callees with escaped names in errors',
    `const o = {};
for (const f of [() => o.a(), () => o.b(), () => o.\\u{63}(), () => o?.d(), () => o.e.f()]) {
  try { f(); } catch (e) { console.log(e.message); }
}`,
  ],
  [
    'collection tables ignore the selection',
    `console.table(new Map([["a", 1]]), [{ toString() { console.log("side effect"); return "x"; } }]);
console.table(new Set([1]), [{ toString() { console.log("side effect"); return "x"; } }]);
console.table(new Map([["a", 1]]).entries(), [{ toString() { console.log("side effect"); return "x"; } }]);`,
  ],
  [
    'console.table selections converted at each use',
    `const s = Symbol("x");
console.table([{ a: 1, [s]: 2 }], [s, "a"]);
console.table([{ a: 1 }], [{ [Symbol.toPrimitive]() { return s; } }, "a"]);
console.table([{ a: 1, b: 2 }], [1, "b"]);
console.table([{ a: 1 }], ["a", "a"]);
console.table([{ a: 1 }, 5, { a: 3 }], [{ toString() { console.log("conv"); return "a"; } }]);
try { console.table([{ a: 1 }], [{ toString() { throw new Error("boom"); } }]); } catch (e) { console.log("caught", e.message); }
console.table([{ b: 1, 2: 3, a: 4 }], ["b", "a", "2"]);
console.table({ r: { a: 1 } }, ["a", undefined]);`,
  ],
  [
    'bound functions inherit the target prototype and delegate custom instance checks',
    `class Base { static label = "base"; }
class Derived extends Base {
  static [Symbol.hasInstance](value) { return value === 7; }
}
const Bound = Derived.bind(null);
const Rebound = Bound.bind(null);
console.log(Object.getPrototypeOf(Bound) === Base, Bound.label, 7 instanceof Rebound, 8 instanceof Rebound);
Object.setPrototypeOf(Derived, null);
const Detached = Function.prototype.bind.call(Derived, null);
console.log(Object.getPrototypeOf(Detached), 7 instanceof Detached);`,
  ],
  [
    'string conversions stop at the first failure',
    `try { String.fromCodePoint(-1, { valueOf() { console.log("side effect"); return 0; } }); } catch (e) { console.log(e.message); }
try { String.fromCodePoint(65, 1.5, { valueOf() { throw new Error("later"); } }); } catch (e) { console.log(e.message); }
try { String.fromCodePoint(NaN); } catch (e) { console.log(e.message); }
try { String.fromCodePoint(-0, 0x10ffff + 1); } catch (e) { console.log(e.message); }
try { String.fromCodePoint(Infinity); } catch (e) { console.log(e.message); }
console.log(String.fromCodePoint(65, { valueOf() { return 66; } }));
console.log("abc".padStart(2, { toString() { console.log("side effect"); return "x"; } }));
console.log("abc".padEnd(3, { toString() { console.log("side effect"); return "x"; } }));
console.log("abc".padEnd(5, { toString() { console.log("converted"); return "xy"; } }));
console.log("abc".padStart(-1, Symbol()));`,
  ],
  [
    'parameter defaults do not see body declarations',
    `function lazy(read = () => helper()) { function helper() { return "inner"; } try { return read(); } catch (e) { return e.constructor.name; } }
console.log(lazy());
function helper() { return "outer"; }
function lazy2(read = () => helper()) { function helper() { return "inner"; } return read(); }
console.log(lazy2());
function v(a = 1, get = () => a) { var a; console.log(a); a = 2; console.log(a, get()); }
v();
function w(a = 1, get = () => a) { a = 3; var a = 5; return [a, get()]; }
console.log(w());
function x({ p }, q = p) { var p = 9; let r = q; return [p, q, r]; }
console.log(x({ p: 4 }));
function y(n = 1) { function n() {} return typeof n; }
console.log(y());
async function z(a = () => b) { var b = 2; try { return a(); } catch (e) { return e.constructor.name; } }
z().then(console.log);
function* g(a = 1) { var a; yield a; }
console.log([...g()]);`,
  ],
  [
    'callees with escaped string keys in errors',
    `const o = {};
for (const f of [() => o["a"](), () => o["a\\nb"](), () => o[\`\\x62\`](), () => o.c(), () => o.d(), () => o["\\u{1F600}"](), () => o['q"r'](), () => ("a" + "b")()]) {
  try { f(); } catch (e) { console.log(JSON.stringify(e.message)); }
}`,
  ],
  [
    'console.dir sorted with a comparator',
    `console.dir({ b: 2, a: 1 }, { sorted: (a, b) => b.localeCompare(a) });
console.dir(new Map([["a", 1], ["b", 2]]), { sorted: (a, b) => { console.log("cmp", a, b); return b.localeCompare(a); } });
console.dir([3, 1, 2], { sorted: () => 0 });
try { console.dir({ a: 1, b: 2 }, { sorted: () => { throw new Error("boom"); } }); } catch (e) { console.log("caught", e.message); }
try { console.dir({ b: 1, a: 2 }, { sorted: 1 }); } catch (e) { console.log(e.constructor.name, e.message); }
console.dir({ b: 1, a: 2 }, { sorted: true });
console.dir({ b: 1, a: 2 }, { sorted: () => "x" });`,
  ],
  [
    'inherited getters run on the inspected instance',
    `class C { #s = 7; v = 3; get double() { return this.v * 2; } get secret() { return this.#s; } }
console.dir(new C(), { showHidden: true, getters: true });
console.dir(new C(), { getters: true });`,
  ],
  [
    'inherited properties under showHidden and sorted collections',
    `const proto = {}; Object.defineProperty(proto, "hidden", { value: 3 });
console.dir(Object.create(proto), { showHidden: true });
console.log("%o", Object.create({ inherited: 4 }));
class C { get value() { return 1; } m() {} }
console.dir(new C(), { showHidden: true });
class D extends C { x = 1; get extra() { return 2; } }
console.dir(new D(), { showHidden: true });
console.dir({ a: 1 }, { showHidden: true });
console.dir(new Map([["b", 2], ["a", 1]]), { sorted: true });
console.dir(new Set([3, 1, 2]), { sorted: true });
console.dir([3, 1, 2], { sorted: true });
const s = new Set([2, 1]); s.z = 1; s.a = 2; console.dir(s, { sorted: true });`,
  ],
  [
    'console.table columns in the order an object lists its keys',
    `console.table([{ a: 1 }, { 0: 2 }]);
console.table({ x: { y: 1 }, z: [1, 2] });
console.table([{ b: 1, 10: 2, 2: 3, a: 4 }]);
console.table([{ a: 1, 1: 2 }], ["a", "1"]);
console.table([[1], [2]]);
console.table([{ a: 1 }, 5]);`,
  ],
  [
    'console.table of Set and Map iterators',
    `const s = new Set([1, 2, 3]);
console.table(s.entries());
console.table(new Set([{ a: 1 }, { b: 2 }]).entries());
console.table(s.values());
console.table(s);
const m = new Map([["a", 1]]);
console.table(m.entries()); console.table(m.keys()); console.table(m.values());`,
  ],
  [
    'apply checking its receiver first, and receivers named as V8 names them',
    `const apply = Function.prototype.apply;
for (const recv of [{}, 1, "s", null, undefined, [1], Symbol("q")]) {
  try { apply.call(recv, null, { get length() { console.log("read"); return 0; } }); } catch (e) { console.log(e.constructor.name, e.message); }
}
try { apply.call(() => 1, null, { get length() { throw "custom"; } }); } catch (e) { console.log("caught", e); }
try { Math.max.apply(null, 5); } catch (e) { console.log(e.message); }
for (const r of [new Map(), Object.create(null), new (class Foo {})(), new Date(0), /x/, 1n, true]) try { apply.call(r, null, []); } catch (e) { console.log(e.message); }
for (const r of [new Error("x"), new TypeError(""), new Boolean(true), new Number(1), new String("s"), Object(Symbol("z")), Object(2n)]) try { apply.call(r, null, []); } catch (e) { console.log(e.message); }
const m = new Map(); try { Map.prototype.get.call(new Date(0), 1); } catch (e) { console.log(e.message); }
try { Set.prototype.has.call(new Error("boom"), 1); } catch (e) { console.log(e.message); }`,
  ],
  [
    'iterator error receivers ignore accessors and retain their built-in identity',
    `'use strict';
const tag = Symbol.toStringTag;
function errors(receiver) {
  Object.defineProperty(receiver, 'locked', { value: 1 });
  Object.defineProperty(receiver, 'onlyGet', { get() { return 1; } });
  for (const operation of [
    () => { receiver.locked = 2; },
    () => { delete receiver.locked; },
    () => { receiver.onlyGet = 2; },
  ]) {
    try { operation(); } catch (error) { console.log(error.message); }
  }
}
const array = [1].values();
const string = 's'[Symbol.iterator]();
for (const iterator of [array, string, new Set().values()]) {
  Object.defineProperty(Object.getPrototypeOf(iterator), tag, {
    get() { console.log('unexpected getter'); throw 'tag'; },
  });
  errors(iterator);
}
errors(Object.setPrototypeOf(new Map().entries(), {}));
errors(Object.setPrototypeOf([1].values(), null));
errors(Object.defineProperty([1].values(), tag, { value: 'Custom' }));
errors(Object.defineProperty([1].values(), tag, { value: { toString() { throw 'coercion'; } } }));
const wrapped = Iterator.from({ next() { return { done: true }; } });
errors(wrapped);
const descendant = Object.create(Iterator.prototype);
descendant[tag] = 'Writable tag';
descendant.constructor = function Replacement() {};
console.log(descendant[tag], descendant.constructor.name);
class Stable {}
Object.defineProperty(Stable, 'name', { get() { throw 'name'; } });
errors(Object.setPrototypeOf([1].values(), Stable.prototype));`,
  ],
  [
    'locale options of objects converted only where the option is a string',
    `const numeric = { toString() { console.log("toString"); return ""; } };
console.log("2".localeCompare("10", undefined, { numeric }));
console.log("a".localeCompare("A", undefined, { sensitivity: { toString() { console.log("sens"); return "base"; } } }));
try { "2".localeCompare("10", undefined, { numeric: { toString() { throw "boom"; } } }); console.log("ok"); } catch (e) { console.log("caught", e); }
console.log(new Date(0).toLocaleString("en-US", { timeZone: { toString() { return "UTC"; } }, hour12: {} }));`,
  ],
  [
    'localeCompare with locales and options',
    `console.log(["file10", "file9", "File2"].sort((a, b) => a.localeCompare(b, undefined, { numeric: true, sensitivity: "base" })));
console.log("a".localeCompare("A", undefined, { sensitivity: "base" }), "10".localeCompare("9", undefined, { numeric: true }), "ä".localeCompare("z", "sv"), "ä".localeCompare("z"));
console.log("a".localeCompare("B"), "a".localeCompare("b", "en", { caseFirst: "upper" }), ["b", "a", "C"].sort((x, y) => x.localeCompare(y, ["de", "en"])));
try { "a".localeCompare("b", "not a locale!"); } catch (e) { console.log(e.name, e.message); }
try { "a".localeCompare("b", undefined, { sensitivity: "bogus" }); } catch (e) { console.log(e.name, e.message); }
try { "a".localeCompare("b", null); } catch (e) { console.log(e.name, e.message); }
const opts = { get numeric() { console.log("read numeric"); return true; } };
console.log("2".localeCompare("10", undefined, opts));`,
  ],
  [
    'integrity of arrays whose elements have their own descriptors',
    `function main() {
  const a = [0]; Object.defineProperty(a, "0", { get: () => 42, configurable: false }); Object.preventExtensions(a); Object.defineProperty(a, "length", { writable: false });
  console.log(Object.isFrozen(a), Object.isSealed(a));
  const b = [1]; Object.defineProperty(b, "0", { configurable: false, writable: false }); Object.preventExtensions(b); Object.defineProperty(b, "length", { writable: false });
  console.log(Object.isFrozen(b), Object.isSealed(b));
  const c = [1, 2]; Object.seal(c); console.log(Object.isFrozen(c), Object.isSealed(c));
  const d = [1, 2]; Object.freeze(d); console.log(Object.isFrozen(d), Object.isSealed(d));
  const e = []; Object.preventExtensions(e); console.log(Object.isFrozen(e), Object.isSealed(e));
  const f = [1]; Object.preventExtensions(f); console.log(Object.isFrozen(f), Object.isSealed(f));
  const g = [, 1]; Object.seal(g); console.log(Object.isFrozen(g), Object.isSealed(g));
  const h = [1]; Object.defineProperty(h, "0", { configurable: false }); Object.preventExtensions(h); console.log(Object.isFrozen(h), Object.isSealed(h));
  const o = { p: 1 }; Object.seal(o); console.log(Object.isFrozen(o), Object.isSealed(o), Object.isFrozen(Object.freeze({ q: 1 })), Object.isFrozen(1));
  const s = { [Symbol.iterator]: 1 }; Object.preventExtensions(s); console.log(Object.isSealed(s));
}
main();
function more() {
  const x = [1]; Object.defineProperty(x, "0", { writable: false, configurable: false }); Object.preventExtensions(x); console.log(Object.isFrozen(x));
  const y = [1]; Object.defineProperty(y, "0", { get() { return 1; }, configurable: false }); Object.preventExtensions(y); console.log(Object.isFrozen(y), Object.isSealed(y));
  const z = [, 1]; Object.defineProperty(z, "1", { writable: false, configurable: false }); Object.preventExtensions(z); console.log(Object.isFrozen(z));
  const e2 = [1]; e2.length = 0; Object.preventExtensions(e2); console.log(Object.isFrozen(e2));
  const e4 = []; e4.p = 1; Object.preventExtensions(e4); console.log(Object.isFrozen(e4));
}
more();`,
  ],
  [
    'Function.prototype as a callable function and functions printed with their constructors',
    `console.log(typeof Function.prototype, JSON.stringify(Function.prototype.name), Function.prototype.length, Function.prototype());
console.log(Function.prototype, [Function.prototype], Object.getPrototypeOf(() => 1) === Function.prototype);
console.log(Object.prototype.toString.call(Function.prototype), String(Object.getPrototypeOf(class {})));
try { new Function.prototype(); } catch (e) { console.log(e.message); }
console.log(Function.prototype.call(), Function.prototype.bind(null).name);
function f() {} Object.setPrototypeOf(f, Object.prototype); console.log(f);
const g = () => 1; Object.setPrototypeOf(g, null); console.log(g);
const h = function () {}; Object.setPrototypeOf(h, {}); console.log(h, [h]);
async function af() {} function* gf() {} console.log(af, gf, Math.max, class A {});`,
  ],
  [
    'object literals with accessors and spreads named in iteration errors',
    `const o = { a: 1 }, k = "z";
function main() {
  for (const run of [() => { for (const v of { get g() { return 1; } }); }, () => { for (const v of { get g() { return 1; }, set g(v) {} }); },
    () => { for (const v of { get 'g'() { return 1; }, p: 1 }); }, () => { for (const v of { ...o, get g() { return 1; } }); },
    () => { for (const v of { get g() { return 1; }, ...o }); }, () => { for (const v of { get g() { return 1; }, m() {} }); },
    () => { for (const v of { get [k]() { return 1; } }); }, () => { for (const v of { p: 1, ...o }); }, () => { for (const v of { ...o, p: 1 }); },
    () => { for (const v of { ...o }); }, () => { for (const v of { ...o, ...o }); }, () => { for (const v of { p: 1, q: 2, ...o }); },
    () => { for (const v of { set s(v) {} }); }, () => { for (const v of { p: 1, get g() { return 1; } }); }, () => { for (const v of { ...o, get g() { return 1; }, p: 1 }); },
    () => { for (const v of { 'p': 1, 2: 3 }); }, () => { for (const v of { __proto__: null }); }, () => { for (const v of { p: 1, __proto__: null }); }]) {
    try { run(); } catch (e) { console.log(e.message); }
  }
}
main();`,
  ],
  [
    'object literals and conditionals named in iteration and call errors',
    `const x = 5, o1 = { p: 1 }, k = "z";
function main() {
  for (const run of [() => { for (const v of { p: 1 }); }, () => { for (const v of { p: 1, q: 2, r: 3 }); }, () => { for (const v of {}); }, () => { for (const v of { [1]: 2 }); },
    () => { for (const v of { p: 1, [k]: 2 }); }, () => { for (const v of { x }); }, () => { for (const v of { ...o1 }); }, () => { for (const v of { m() {} }); },
    () => { for (const v of (true ? x : x)); }, () => { for (const v of (o1.p ? x : x)); }, () => { for (const v of (0 ? x : x)); }, () => { for (const v of ("s" ? x : x)); },
    () => ({ p: 1, q: 2 })(), () => [...{ p: 1, q: 2 }], () => { const [a] = { p: 1, q: 2 }; }, () => (true ? x : x)()]) {
    try { run(); } catch (e) { console.log(e.message); }
  }
}
main();`,
  ],
  [
    'for-of over every operand kind of nullish coalescing',
    `const o = { a: 1, b: null }; let x = 5; let n = null; const g = () => 1; const h = () => null;
function main() {
  try { for (const v of x ?? x); } catch (e) { console.log("id1      id1      ", e.message.includes("cannot read") ? "TYPED" : "PRINTED", e.message); }
  try { for (const v of x ?? n); } catch (e) { console.log("id1      idNull   ", e.message.includes("cannot read") ? "TYPED" : "PRINTED", e.message); }
  try { for (const v of x ?? 5); } catch (e) { console.log("id1      lit      ", e.message.includes("cannot read") ? "TYPED" : "PRINTED", e.message); }
  try { for (const v of x ?? null); } catch (e) { console.log("id1      litNull  ", e.message.includes("cannot read") ? "TYPED" : "PRINTED", e.message); }
  try { for (const v of x ?? o.a); } catch (e) { console.log("id1      mem      ", e.message.includes("cannot read") ? "TYPED" : "PRINTED", e.message); }
  try { for (const v of x ?? o.b); } catch (e) { console.log("id1      memNull  ", e.message.includes("cannot read") ? "TYPED" : "PRINTED", e.message); }
  try { for (const v of x ?? g()); } catch (e) { console.log("id1      call     ", e.message.includes("cannot read") ? "TYPED" : "PRINTED", e.message); }
  try { for (const v of x ?? h()); } catch (e) { console.log("id1      callNull ", e.message.includes("cannot read") ? "TYPED" : "PRINTED", e.message); }
  try { for (const v of n ?? x); } catch (e) { console.log("idNull   id1      ", e.message.includes("cannot read") ? "TYPED" : "PRINTED", e.message); }
  try { for (const v of n ?? n); } catch (e) { console.log("idNull   idNull   ", e.message.includes("cannot read") ? "TYPED" : "PRINTED", e.message); }
  try { for (const v of n ?? 5); } catch (e) { console.log("idNull   lit      ", e.message.includes("cannot read") ? "TYPED" : "PRINTED", e.message); }
  try { for (const v of n ?? null); } catch (e) { console.log("idNull   litNull  ", e.message.includes("cannot read") ? "TYPED" : "PRINTED", e.message); }
  try { for (const v of n ?? o.a); } catch (e) { console.log("idNull   mem      ", e.message.includes("cannot read") ? "TYPED" : "PRINTED", e.message); }
  try { for (const v of n ?? o.b); } catch (e) { console.log("idNull   memNull  ", e.message.includes("cannot read") ? "TYPED" : "PRINTED", e.message); }
  try { for (const v of n ?? g()); } catch (e) { console.log("idNull   call     ", e.message.includes("cannot read") ? "TYPED" : "PRINTED", e.message); }
  try { for (const v of n ?? h()); } catch (e) { console.log("idNull   callNull ", e.message.includes("cannot read") ? "TYPED" : "PRINTED", e.message); }
  try { for (const v of 5 ?? x); } catch (e) { console.log("lit      id1      ", e.message.includes("cannot read") ? "TYPED" : "PRINTED", e.message); }
  try { for (const v of 5 ?? n); } catch (e) { console.log("lit      idNull   ", e.message.includes("cannot read") ? "TYPED" : "PRINTED", e.message); }
  try { for (const v of 5 ?? 5); } catch (e) { console.log("lit      lit      ", e.message.includes("cannot read") ? "TYPED" : "PRINTED", e.message); }
  try { for (const v of 5 ?? null); } catch (e) { console.log("lit      litNull  ", e.message.includes("cannot read") ? "TYPED" : "PRINTED", e.message); }
  try { for (const v of 5 ?? o.a); } catch (e) { console.log("lit      mem      ", e.message.includes("cannot read") ? "TYPED" : "PRINTED", e.message); }
  try { for (const v of 5 ?? o.b); } catch (e) { console.log("lit      memNull  ", e.message.includes("cannot read") ? "TYPED" : "PRINTED", e.message); }
  try { for (const v of 5 ?? g()); } catch (e) { console.log("lit      call     ", e.message.includes("cannot read") ? "TYPED" : "PRINTED", e.message); }
  try { for (const v of 5 ?? h()); } catch (e) { console.log("lit      callNull ", e.message.includes("cannot read") ? "TYPED" : "PRINTED", e.message); }
  try { for (const v of null ?? x); } catch (e) { console.log("litNull  id1      ", e.message.includes("cannot read") ? "TYPED" : "PRINTED", e.message); }
  try { for (const v of null ?? n); } catch (e) { console.log("litNull  idNull   ", e.message.includes("cannot read") ? "TYPED" : "PRINTED", e.message); }
  try { for (const v of null ?? 5); } catch (e) { console.log("litNull  lit      ", e.message.includes("cannot read") ? "TYPED" : "PRINTED", e.message); }
  try { for (const v of null ?? null); } catch (e) { console.log("litNull  litNull  ", e.message.includes("cannot read") ? "TYPED" : "PRINTED", e.message); }
  try { for (const v of null ?? o.a); } catch (e) { console.log("litNull  mem      ", e.message.includes("cannot read") ? "TYPED" : "PRINTED", e.message); }
  try { for (const v of null ?? o.b); } catch (e) { console.log("litNull  memNull  ", e.message.includes("cannot read") ? "TYPED" : "PRINTED", e.message); }
  try { for (const v of null ?? g()); } catch (e) { console.log("litNull  call     ", e.message.includes("cannot read") ? "TYPED" : "PRINTED", e.message); }
  try { for (const v of null ?? h()); } catch (e) { console.log("litNull  callNull ", e.message.includes("cannot read") ? "TYPED" : "PRINTED", e.message); }
  try { for (const v of o.a ?? x); } catch (e) { console.log("mem      id1      ", e.message.includes("cannot read") ? "TYPED" : "PRINTED", e.message); }
  try { for (const v of o.a ?? n); } catch (e) { console.log("mem      idNull   ", e.message.includes("cannot read") ? "TYPED" : "PRINTED", e.message); }
  try { for (const v of o.a ?? 5); } catch (e) { console.log("mem      lit      ", e.message.includes("cannot read") ? "TYPED" : "PRINTED", e.message); }
  try { for (const v of o.a ?? null); } catch (e) { console.log("mem      litNull  ", e.message.includes("cannot read") ? "TYPED" : "PRINTED", e.message); }
  try { for (const v of o.a ?? o.a); } catch (e) { console.log("mem      mem      ", e.message.includes("cannot read") ? "TYPED" : "PRINTED", e.message); }
  try { for (const v of o.a ?? o.b); } catch (e) { console.log("mem      memNull  ", e.message.includes("cannot read") ? "TYPED" : "PRINTED", e.message); }
  try { for (const v of o.a ?? g()); } catch (e) { console.log("mem      call     ", e.message.includes("cannot read") ? "TYPED" : "PRINTED", e.message); }
  try { for (const v of o.a ?? h()); } catch (e) { console.log("mem      callNull ", e.message.includes("cannot read") ? "TYPED" : "PRINTED", e.message); }
  try { for (const v of o.b ?? x); } catch (e) { console.log("memNull  id1      ", e.message.includes("cannot read") ? "TYPED" : "PRINTED", e.message); }
  try { for (const v of o.b ?? n); } catch (e) { console.log("memNull  idNull   ", e.message.includes("cannot read") ? "TYPED" : "PRINTED", e.message); }
  try { for (const v of o.b ?? 5); } catch (e) { console.log("memNull  lit      ", e.message.includes("cannot read") ? "TYPED" : "PRINTED", e.message); }
  try { for (const v of o.b ?? null); } catch (e) { console.log("memNull  litNull  ", e.message.includes("cannot read") ? "TYPED" : "PRINTED", e.message); }
  try { for (const v of o.b ?? o.a); } catch (e) { console.log("memNull  mem      ", e.message.includes("cannot read") ? "TYPED" : "PRINTED", e.message); }
  try { for (const v of o.b ?? o.b); } catch (e) { console.log("memNull  memNull  ", e.message.includes("cannot read") ? "TYPED" : "PRINTED", e.message); }
  try { for (const v of o.b ?? g()); } catch (e) { console.log("memNull  call     ", e.message.includes("cannot read") ? "TYPED" : "PRINTED", e.message); }
  try { for (const v of o.b ?? h()); } catch (e) { console.log("memNull  callNull ", e.message.includes("cannot read") ? "TYPED" : "PRINTED", e.message); }
  try { for (const v of g() ?? x); } catch (e) { console.log("call     id1      ", e.message.includes("cannot read") ? "TYPED" : "PRINTED", e.message); }
  try { for (const v of g() ?? n); } catch (e) { console.log("call     idNull   ", e.message.includes("cannot read") ? "TYPED" : "PRINTED", e.message); }
  try { for (const v of g() ?? 5); } catch (e) { console.log("call     lit      ", e.message.includes("cannot read") ? "TYPED" : "PRINTED", e.message); }
  try { for (const v of g() ?? null); } catch (e) { console.log("call     litNull  ", e.message.includes("cannot read") ? "TYPED" : "PRINTED", e.message); }
  try { for (const v of g() ?? o.a); } catch (e) { console.log("call     mem      ", e.message.includes("cannot read") ? "TYPED" : "PRINTED", e.message); }
  try { for (const v of g() ?? o.b); } catch (e) { console.log("call     memNull  ", e.message.includes("cannot read") ? "TYPED" : "PRINTED", e.message); }
  try { for (const v of g() ?? g()); } catch (e) { console.log("call     call     ", e.message.includes("cannot read") ? "TYPED" : "PRINTED", e.message); }
  try { for (const v of g() ?? h()); } catch (e) { console.log("call     callNull ", e.message.includes("cannot read") ? "TYPED" : "PRINTED", e.message); }
  try { for (const v of h() ?? x); } catch (e) { console.log("callNull id1      ", e.message.includes("cannot read") ? "TYPED" : "PRINTED", e.message); }
  try { for (const v of h() ?? n); } catch (e) { console.log("callNull idNull   ", e.message.includes("cannot read") ? "TYPED" : "PRINTED", e.message); }
  try { for (const v of h() ?? 5); } catch (e) { console.log("callNull lit      ", e.message.includes("cannot read") ? "TYPED" : "PRINTED", e.message); }
  try { for (const v of h() ?? null); } catch (e) { console.log("callNull litNull  ", e.message.includes("cannot read") ? "TYPED" : "PRINTED", e.message); }
  try { for (const v of h() ?? o.a); } catch (e) { console.log("callNull mem      ", e.message.includes("cannot read") ? "TYPED" : "PRINTED", e.message); }
  try { for (const v of h() ?? o.b); } catch (e) { console.log("callNull memNull  ", e.message.includes("cannot read") ? "TYPED" : "PRINTED", e.message); }
  try { for (const v of h() ?? g()); } catch (e) { console.log("callNull call     ", e.message.includes("cannot read") ? "TYPED" : "PRINTED", e.message); }
  try { for (const v of h() ?? h()); } catch (e) { console.log("callNull callNull ", e.message.includes("cannot read") ? "TYPED" : "PRINTED", e.message); }
}
main();`,
  ],
  [
    'for-of over nullish coalescing named by value or by operand',
    `const o = { a: 1, b: null, c: 0 }; const a = 1, b = 2;
function main() {
  for (const run of [() => { for (const v of o.a ?? o.b); }, () => { for (const v of (o.b ?? o.a)); }, () => { for (const v of o.c ?? 2); },
    () => { for (const v of a ?? b); }, () => { for (const v of null ?? 1); }, () => [...(o.a ?? o.b)]]) {
    try { run(); } catch (e) { console.log(e.message); }
  }
}
main();`,
  ],
  [
    'definitions restating or changing a read-only array length',
    `for (const descriptor of [{writable:false},{value:1},{value:'1'},{value:2},{value:0},{writable:true},{enumerable:true},{},{value:-1}]) {
  const a = [1]; Object.defineProperty(a, 'length', { writable: false });
  try { Object.defineProperty(a, 'length', descriptor); console.log('ok', a.length); } catch (e) { console.log(e.name, e.message); }
}
const b = [1, 2]; Object.defineProperty(b, 1, { value: 2, configurable: false });
try { Object.defineProperty(b, 'length', { value: 0 }); } catch (e) { console.log(e.message, b.length); }`,
  ],
  [
    'iteration and destructuring errors naming optional chains, constructors, and hidden variables',
    `const g=()=>5; const h=()=>null; const o={g,h,x:5,n:null}; class C {} let a, b;
function p({a}) {} function q({a}={}) {} const v={a:5}, n={a:null};
function main() {
  for (const run of [()=>{for (const x of g?.());},()=>{for (const x of o?.x);},()=>{const [x]=h?.();},()=>{const {x}=o?.n;},
    ()=>[...new C()],()=>{for (const x of new C);},()=>{const [x]=new C();},()=>({a}=o.n),()=>({a}=h()),()=>p(null),()=>q(null),
    ()=>{try {throw null;} catch ({a}) {}},()=>{for (const {a} of [null]);},()=>{for (const [a] of [5]);},()=>{for ({a} of [null]);},
    ()=>{const {a:[b]}=v;},()=>{const {a:[b]}=n;},()=>{const {a:{b:[c]}}={a:{b:5}};},()=>{const [x]={x:1};},()=>(()=>1)()()]) {
    try {run();} catch(e) {console.log(e.message);}
  }
}
main();`,
  ],
  [
    'console.table validating properties before formatting primitive and function data',
    `function f() {} class Foo {}
for (const data of [undefined,null,1,'%s',f]) {
  for (const properties of [null,1,'x',{},f,Symbol('x'),new Foo(),Object.create(null)]) {
    try {console.table(data,properties);} catch(e) {console.log(e.name,e.message,e.code);}
  }
}
console.table(f); console.table('%s',[]);
const columns=[]; Object.defineProperty(columns,'0',{get(){throw 'not read';}});
console.table('data',columns);`,
  ],
  [
    'failed length truncation preserving requested writability',
    `for (const accessor of [false, true]) {
  const a = [0, 1, 2, 3];
  Object.defineProperty(a, '1', accessor ? {get() {return 1;}, configurable:false} : {value:1, configurable:false});
  try {Object.defineProperty(a, 'length', {value:0, writable:false});} catch(e) {console.log(e.message);}
  console.log(a.length, Object.getOwnPropertyDescriptor(a, 'length').writable, Object.hasOwn(a, '2'));
  try {a.push(4);} catch(e) {console.log(e.message);}
  console.log(a.length);
}
for (const length of [-1, 1.5, NaN, 2 ** 32]) {
  const a = [1, 2];
  try {Object.defineProperty(a, 'length', {value:length, writable:false});} catch(e) {console.log(e.name);}
  console.log(a.length, Object.getOwnPropertyDescriptor(a, 'length').writable);
}
for (const length of [0, 2, 4]) {
  const a = [1, 2]; Object.defineProperty(a, 'length', {value:length, writable:false});
  console.log(a.length, Object.getOwnPropertyDescriptor(a, 'length').writable);
}`,
  ],
  [
    'inspection of values thrown by indexed and named getters',
    `for (const value of ['boom', 17, null, undefined, {a:1}, {message:'m'}]) {
  for (const object of [[0], {}]) {
    Object.defineProperty(object, '0', {get() {throw value;}, enumerable:true});
    console.dir(object, {getters:true});
  }
}`,
  ],
  [
    'call spread errors determined by argument position in normal and suspended calls',
    `const o = {n:5, z:null, u:undefined, a:{b:1}, s:'ab'};
const f = (...args) => args; class C {constructor(...args) {this.args=args;}}
for (const value of [o.n, o.z, o.u, o.a]) {
  for (const run of [() => f(...value, 1), () => f(1,...value,2), () => f(...value,...o.s),
    () => new C(...value,1), () => Math.max(...value,1), () => f(1,...value)]) {
    try {run();} catch(e) {console.log(e.message);}
  }
  function* beforeYield() {f(...value, yield 1);}
  try {beforeYield().next();} catch(e) {console.log(e.message);}
  function* afterYield() {f(yield 1, ...value);}
  const iterator = afterYield(); iterator.next();
  try {iterator.next(1);} catch(e) {console.log(e.message);}
}
console.log(f(...o.s,1),f(1,...o.s));`,
  ],
  [
    'array species lookup and default constructors across result-producing methods',
    `class B extends Array {}
class A extends Array {static get [Symbol.species]() {console.log('species',this===A); return B;}}
for (const method of ['map','filter','flatMap','flat','slice','splice','concat']) {
  const a = new A(1,2);
  const args = method==='map'||method==='flatMap' ? [x=>x] : method==='filter' ? [()=>true] : method==='splice' ? [0,1] : [];
  console.log(method,a[method](...args));
}
for (const species of [undefined,null,1,()=>{}]) {
  const a = [1,2]; a.constructor = {[Symbol.species]:species};
  try {const result=a.map(x=>x); console.log(result,result.constructor===Array);} catch(e) {console.log(e.message);}
}
for (const constructor of [undefined,1,null,{},function Custom(){}]) {
  const a = [1,2]; a.constructor=constructor;
  try {console.log(a.filter(()=>true));} catch(e) {console.log(e.message);}
}
class Result {constructor(length) {console.log('construct',length); this.length=50;} set 0(value) {console.log('setter');}}
const source=[1,2]; source.constructor={[Symbol.species]:Result};
console.log(source.map(x=>x),source.filter(()=>true));
console.log(Array.prototype.map.call({0:1,length:1,get constructor(){throw 'not read';}},x=>x));
const modern=new A(2,1); console.log(modern.toReversed(),modern.toSorted(),modern.toSpliced(0,1),modern.with(0,3));`,
  ],
  [
    'constructed array results creating own elements and setting their final length',
    `class C { constructor() { this.length = 100; } set 0(value) { console.log('setter', value); } }
for (const source of [[7, 8], {0: 9, length: 1}]) {
  const result = Array.from.call(C, source);
  console.log(result.length, Object.hasOwn(result, '0'), result[0], result[1]);
}
console.log(Array.of.call(C, 4, 5));
class Protected { constructor() { Object.defineProperty(this, '0', {value: 1}); } }
try { Array.from.call(Protected, [2]); } catch(e) { console.log(e.message); }
class Seeded extends Array { constructor(...args) { super(...args); if (args[0] === 0) this.push(99, 98, 97); } }
const seeded = new Seeded(1, 2);
console.log(seeded.filter(() => true), seeded.flatMap(x => [x, x + 10]));
console.log(new Seeded([1], [2]).flat());
let active = false;
let input;
class Changing extends Array { constructor(...args) { super(...args); if (active) input.push(3); } }
for (const method of ['map', 'filter', 'flatMap', 'flat']) {
  active = false;
  input = new Changing(1, 2);
  active = true;
  const args = method === 'flat' ? [] : [method === 'filter' ? () => true : x => x];
  console.log(method, input[method](...args));
}`,
  ],
  [
    'saved iterator next methods surviving prototype changes',
    `for (const iterator of [[1, 2].values(), 'ab'[Symbol.iterator](), new Map([['a', 1]]).values()]) {
  const next = iterator.next;
  Object.setPrototypeOf(iterator, null);
  console.log(next.call(iterator), next.call(iterator));
}`,
  ],
  [
    'failing disposers after null await using resources',
    `async function f() { try { { await using a = null; await using b = { async [Symbol.asyncDispose]() { console.log('dispose'); throw 'err'; } }; } } catch (e) { console.log('caught', e); } }
async function g() { try { { await using a = null; await using b = { [Symbol.dispose]() { console.log('sdispose'); throw 'serr'; } }; } } catch (e) { console.log('caught', e); } }
f(); queueMicrotask(() => console.log('micro'));
setTimeout(() => { g(); queueMicrotask(() => console.log('micro2')); }, 0);`,
  ],
  [
    'array-like lengths read before callbacks are validated',
    `function run() {
  for (const name of ['forEach', 'map', 'filter', 'flatMap', 'find', 'findLastIndex', 'some', 'every', 'reduce', 'reduceRight']) {
    const log = [];
    const o = { get length() { log.push('length'); return { valueOf() { log.push('valueOf'); return 0; } }; } };
    try { Array.prototype[name].call(o, null); } catch (e) { log.push(e.name + ': ' + e.message); }
    console.log(name, log.join(' | '));
  }
  try { Array.prototype.map.call({ get length() { throw new RangeError('len'); } }, 3); } catch (e) { console.log(e.name, e.message); }
  for (const name of ['map', 'join', 'toString', 'concat', 'at']) {
    try { Array.prototype[name].call(null, () => 1); } catch (e) { console.log(name, e.name, e.message); }
  }
}
run();`,
  ],
  [
    'array toString dispatching to the receiver join and joins stopping on cycles',
    `function run() {
  const show = (f) => { try { console.log(JSON.stringify(f())); } catch (e) { console.log(e.name, e.message); } };
  show(() => Array.prototype.toString.call({ join() { return 'custom:' + arguments.length; } }));
  show(() => Array.prototype.toString.call({ join: 3 }));
  show(() => Array.prototype.toString.call({ get join() { console.log('get join'); return () => 'g'; } }));
  show(() => Array.prototype.toString.call({ [Symbol.toStringTag]: 'Tag', join: null }));
  show(() => Array.prototype.toString.call(5));
  const a = [1, 2];
  a.join = function () { return 'own:' + Array.prototype.join.call(this, '-'); };
  show(() => [String(a), \`\${[a, [3, 4]]}\`, [a, 5].join(';')]);
  const b = [1, [2, 3]];
  b[1].toString = () => 'inner';
  show(() => [String(b), b.join('+')]);
  const c = [1];
  c.join = 'x';
  show(() => String(c));
  const d = [];
  d.push({ toString() { return 'obj[' + d.join('-') + ']'; } }, 2);
  show(() => [d.join(), String(d)]);
  const e = [1, 2];
  e.push(e);
  show(() => [e.join('-'), String([e, e])]);
  let separators = 0;
  show(() => e.join({ toString() { separators++; return '|'; } }));
  console.log(separators);
}
run();`,
  ],
  [
    'array toLocaleString on cyclic arrays and its element calls',
    `function run() {
  const show = (f) => { try { console.log(JSON.stringify(f())); } catch (e) { console.log(e.name, e.message); } };
  const a = [];
  a.push(a);
  const b = [1, 2];
  b.push(b, 3);
  const x = [1];
  const y = [2, x];
  x.push(y);
  show(() => [a.toLocaleString(), b.toLocaleString(), x.toLocaleString(), y.toLocaleString(), [b, b].toLocaleString()]);
  const n = [];
  n.push({ toLocaleString() { return 'L' + n.toLocaleString() + n.join() + String(n); } });
  show(() => [n.toLocaleString(), n.join()]);
  const counts = [];
  const q = [{ toLocaleString() { counts.push(arguments.length); return 'q'; } }];
  q.toLocaleString();
  q.toLocaleString('en');
  q.toLocaleString('en', {});
  console.log(counts.join());
  show(() => [{ toLocaleString: 3 }].toLocaleString());
  show(() => [Object.create(null)].toLocaleString());
  show(() => [{ toLocaleString: {} }].toLocaleString());
  show(() => [1234.5, null, undefined, 'x', [6, 7]].toLocaleString());
  show(() => Array.prototype.toLocaleString.call({ length: 3, 0: 1, 2: [2, 3] }));
  const r = [1];
  r.push({ toLocaleString() { throw new Error('boom'); } });
  show(() => r.toLocaleString());
  show(() => r.join());
}
run();`,
  ],
  [
    'array element assignments meeting inherited setters and read-only elements',
    `function run() {
  'use strict';
  const log = [];
  const attempt = (label, f) => { try { f(); log.push(label + ' ok'); } catch (e) { log.push(label + ' ' + e.name + ': ' + e.message); } };
  let n = 0;
  const p = [];
  Object.defineProperty(p, '0', { set(v) { n = v; log.push('set this is a: ' + (this === a)); }, configurable: true });
  Object.defineProperty(p, '1', { get() { return 'g'; }, configurable: true });
  Object.defineProperty(p, '2', { value: 'ro', writable: false, configurable: true });
  p[3] = 'w';
  const a = [];
  Object.setPrototypeOf(a, p);
  attempt('setter', () => { a[0] = 4; });
  log.push(n + ' ' + a.length + ' ' + Object.keys(a));
  attempt('getter-only', () => { a[1] = 5; });
  attempt('read-only', () => { a[2] = 6; });
  attempt('writable', () => { a[3] = 7; });
  log.push(a.length + ' ' + JSON.stringify(Object.getOwnPropertyDescriptor(a, '3')));
  const holey = [, , , 9];
  Object.setPrototypeOf(holey, p);
  attempt('hole setter', () => { holey[0] = 1; });
  attempt('hole read-only', () => { holey[2] = 1; });
  log.push(holey.length + ' ' + Object.keys(holey));
  Object.defineProperty(Array.prototype, '5', { set(v) { log.push('proto set ' + v); }, configurable: true });
  const b = [1];
  attempt('Array.prototype setter', () => { b[5] = 'x'; });
  attempt('push past', () => { b.push(2, 3, 4, 5, 6); });
  log.push(b.length + ' ' + JSON.stringify(b));
  delete Array.prototype[5];
  Object.defineProperty(Object.prototype, '0', { value: 'op', writable: false, configurable: true });
  const c = [];
  attempt('Object.prototype read-only', () => { c[0] = 1; });
  attempt('unshift', () => { c.unshift(1); });
  log.push(c.length);
  delete Object.prototype[0];
  const ne = Object.preventExtensions(Object.setPrototypeOf([], p));
  attempt('non-extensible setter', () => { ne[0] = 8; });
  attempt('non-extensible writable', () => { ne[3] = 8; });
  const rl = Object.defineProperty(Object.setPrototypeOf([], p), 'length', { writable: false });
  attempt('read-only length setter', () => { rl[0] = 8; });
  attempt('read-only length writable', () => { rl[3] = 8; });
  attempt('object with an array prototype', () => { Object.create(a)[0] = 11; });
  class Stack extends Array {}
  Object.defineProperty(Stack.prototype, '0', { set(v) { log.push('class set ' + v); }, configurable: true });
  const s = new Stack();
  attempt('subclass', () => { s[0] = 1; });
  log.push(s.length);
  console.log(log.join('\\n'));
}
run();`,
  ],
  [
    'read-only array lengths refusing assignments before converting them',
    `function run() {
  'use strict';
  const log = [];
  const a = [1];
  Object.defineProperty(a, 'length', { writable: false });
  const v = { valueOf() { log.push('valueOf'); return 1; } };
  for (const value of [v, 5, -1, 1.5, 'x', { valueOf() { throw new Error('conv'); } }]) {
    try { a.length = value; } catch (e) { log.push(e.name + ': ' + e.message); }
  }
  try { Object.freeze([1, 2]).length = v; } catch (e) { log.push(e.name + ': ' + e.message); }
  const b = [1, 2, 3];
  try { b.length = v; log.push('b ' + b.length); } catch (e) { log.push(e.name + ': ' + e.message); }
  try { b.length = { valueOf() { return -1; } }; } catch (e) { log.push(e.name + ': ' + e.message); }
  try { Object.defineProperty(a, 'length', { value: v }); log.push('restated'); } catch (e) { log.push(e.name + ': ' + e.message); }
  console.log(log.join('\\n'));
}
run();`,
  ],
])('a program using %s runs as Node.js runs it', (_, source) => {
  expect(executeProgram('javascript', source)).toMatchObject({
    kind: 'executed',
    uncaughtException: undefined,
    ...runOnNode(source),
  });
});

describe('busy waits', () => {
  // A busy wait runs a quarter of the operation budget before it polls the clock, which under machine load can take
  // longer than the run's real-time limit; the simulated clock does not depend on that limit once modules are loaded.
  const { maxMilliseconds } = LIMITS;
  beforeAll(() => {
    LIMITS.maxMilliseconds = 60_000;
  });
  afterAll(() => {
    LIMITS.maxMilliseconds = maxMilliseconds;
  });

  test.each([
    [
      'busy-waiting on the clock',
      `const start = Date.now(); while (Date.now() - start < 50); console.log('waited');
  function sleep(ms) { const end = Date.now() + ms; while (Date.now() < end); } sleep(1000); console.log('slept');
  const s = new Date(); while (new Date() - s < 500); console.log('waited again');
  setTimeout(() => console.log('second'), 30); setTimeout(() => console.log('first'), 0);
  setTimeout(() => console.log('timeout 50'), 50); let sum = 0; for (let i = 0; i < 20000; i++) sum += i; setTimeout(() => console.log('timeout 0'), 0);
  setTimeout(() => console.log('long'), 50); for (let i = 0; i < 500; i++) new Date(0); setTimeout(() => console.log('short'), 0);
  const t = Date.now(); while (Date.now() - t < 1000) { for (let i = 0; i < 50; i++) sum += i; } console.log('waited with work');
  const u = Date.now(); while (Date.now() - u < 500) { for (let i = 0; i < 500; i++) sum += i; } console.log('waited with more work');
  setTimeout(() => console.log('timer 100'), 100); for (let i = 0; i < 5000; i++) sum += i; console.log(new Date().getFullYear() > 2000); setTimeout(() => console.log('timer 0'), 0);
  setTimeout(() => console.log('overdue 500'), 500); sleep(1000); setTimeout(() => console.log('after sleep'), 60);
  // Timers set after the busy waits fall due at least 50 ms apart, so Node.js waking late does not reorder them.
  let n = 0; const iv = setInterval(() => { console.log('iv', ++n); if (n === 3) clearInterval(iv); }, 100);
  setTimeout(() => { console.log('t150'); Promise.resolve().then(() => console.log('micro in t150')); setTimeout(() => console.log('nested 0'), 0); }, 150);
  setTimeout(() => { sleep(200); console.log('slow'); }, 250); setTimeout(() => console.log('after slow'), 350);
  `,
    ],
    [
      'blocking busy waits that delay timers',
      `let sum = 0;
  setTimeout(() => console.log('A 50'), 50); const t = Date.now(); while (Date.now() - t < 200) { for (let i = 0; i < 300; i++) sum += i; } setTimeout(() => console.log('B 0'), 0);
  setTimeout(() => { const s = Date.now(); while (Date.now() - s < 400) { for (let i = 0; i < 300; i++) sum += i; } setTimeout(() => console.log('C 0'), 0); }, 300); setTimeout(() => console.log('D 400'), 400);`,
    ],
    [
      'busy waits with costly bodies that end through a flag or a throw',
      `let sum = 0;
  let done = false; const g = Date.now(); while (!done) { for (let i = 0; i < 500; i++) sum += i; done = Date.now() - g >= 300; } console.log('flag set');
  try { const d = Date.now(); while (true) { for (let i = 0; i < 500; i++) sum += i; if (Date.now() - d >= 300) throw new Error('timeout'); } } catch (error) { console.log(error.message); }`,
    ],
    [
      'busy waits with costly bodies that end through a helper or an inner loop',
      `let sum = 0;
  let ticked = false; const q = Date.now(); function tick() { for (let i = 0; i < 500; i++) sum += i; if (Date.now() - q >= 300) ticked = true; }
  while (!ticked) tick(); console.log('ticked');
  function sleep(ms) { const start = Date.now(); while (Date.now() - start < ms) { for (let i = 0; i < 500; i++) sum += i; } }
  sleep(300); sleep(300); sleep(300); sleep(300); console.log('slept four times');
  function* items() { while (true) yield 0; } const k = Date.now();
  try { items().forEach(() => { for (let i = 0; i < 500; i++) sum += i; if (Date.now() - k >= 300) throw new Error('consumed'); }); } catch (error) { console.log(error.message); }
  let batched = false; const b = Date.now(); while (!batched) { for (let i = 0; i < 500; i++) { sum += i; if (i === 499) batched = Date.now() - b >= 300; } } console.log('batched');`,
    ],
  ])(
    'a program using %s runs as Node.js runs it',
    (_, source) => {
      expect(executeProgram('javascript', source)).toMatchObject({
        kind: 'executed',
        uncaughtException: undefined,
        ...runOnNode(source),
      });
    },
    // The busy waits run on Node.js in real time, seconds in all.
    60_000
  );

  test('timestamps around computation between timers keep the timers in the order Node.js runs them', () => {
    // Node.js prints this unless machine load delays its timers, so the check is on the interpreter alone.
    const source = `let sum = 0; const start = Date.now(); const log = (message) => console.log(message, Date.now() - start >= 0);
  setTimeout(() => console.log('E 50'), 50); log('begin'); for (let i = 0; i < 5000; i++) sum += i; log('end'); setTimeout(() => console.log('F 0'), 0);
  setTimeout(() => console.log('G 50'), 50);
  for (let k = 0; k < 3; k++) { const s = Date.now(); for (let i = 0; i < 5000; i++) sum += i; console.log('round', k, Date.now() - s >= 0); }
  for (const n of [1, 2]) log(n); setTimeout(() => console.log('H 0'), 0);
  setTimeout(() => console.log('I 50'), 50);
  let k = 0; while (true) { const s = Date.now(); for (let i = 0; i < 5000; i++) sum += i; console.log('pass', k, Date.now() - s >= 0); if (++k === 2) break; }
  setTimeout(() => console.log('J 0'), 0);
  setTimeout(() => console.log('K 50'), 50); const times = [];
  for (let k = 0; k < 3; k++) { const s = Date.now(); for (let i = 0; i < 5000; i++) sum += i; times.push(Date.now() - s); }
  console.log(times.length); setTimeout(() => console.log('L 0'), 0);
  function fib(n) { return n < 2 ? n : fib(n - 1) + fib(n - 2); }
  setTimeout(() => console.log('M 50'), 50); const fibTimes = [];
  for (let n = 1; n <= 15; n++) { const s = Date.now(); fib(n % 8); fibTimes.push(Date.now() - s); }
  console.log(fibTimes.length); setTimeout(() => console.log('N 0'), 0);
  setTimeout(() => console.log('Q 50'), 50); const ROUNDS = 15; const roundTimes = [];
  for (let n = 1; n <= ROUNDS; n++) { const s = Date.now(); fib(n % 8); roundTimes.push(Date.now() - s); }
  console.log(roundTimes.length); setTimeout(() => console.log('R 0'), 0);`;
    expect(executeProgram('javascript', source)).toMatchObject({
      kind: 'executed',
      uncaughtException: undefined,
      stdout: `begin true
end true
round 0 true
round 1 true
round 2 true
1 true
2 true
pass 0 true
pass 1 true
3
15
15
F 0
H 0
J 0
L 0
N 0
R 0
E 50
G 50
I 50
K 50
M 50
Q 50
`,
    });
  });

  test('an error keeps the first line it was first printed with, as V8 caches its stack', () => {
    // Node.js prints each error's stack trace after its first line, which the interpreter leaves out.
    const source = `const e = new Error("a"); e.message = "b"; console.log(String(e).length, e);
const f = new Error("a"); console.log(f); f.message = "b"; console.log(f);
const g = new Error("a"); console.log([g].length); g.name = "X"; console.log(g);
const p = new Error("p"); try { throw p; } catch {} p.message = "q"; console.log(p);
let n = 0; const k = new Error("z"); Object.defineProperty(k, "message", { get: () => "m" + ++n, configurable: true });
console.log(k); console.log(n); console.log(k); console.log(n);
let c = 0; const j = new Error("z"); Object.defineProperty(j, "name", { get: () => "N" + ++c, configurable: true });
console.log(j); console.log(c); console.log(j); console.log(c);`;
    expect(executeProgram('javascript', source)).toMatchObject({
      kind: 'executed',
      stdout: `8 Error: b
Error: a
Error: a
1
X: a
Error: q
Error: m1
2
Error: m1
3
N1: z
2
N1: z
3
`,
    });
  });

  test('an error whose name or message throws prints as [object Error] until they stop throwing', () => {
    // Node.js prints each error's stack trace after its first line, which the interpreter leaves out.
    const source = `function main() {
  const e = new Error("bad"); Object.defineProperty(e, "message", { get() { throw "oops"; } });
  try { console.log(e); } catch (x) { console.log("caught", x); }
  let n = 0; const f = new Error("bad"); Object.defineProperty(f, "name", { get() { n++; throw new Error("nm"); } });
  try { console.log(f); console.log(n); } catch (x) { console.log("caught", String(x)); }
  try { console.log([f]); console.log(n); } catch (x) { console.log("caught", String(x)); }
  let m = 0; const g = new Error("ok"); Object.defineProperty(g, "message", { get() { if (++m > 1) throw "late"; return "fine"; } });
  try { console.log(g); console.log(m); console.log(g); console.log(m); } catch (x) { console.log("caught", x); }
  const h = new Error("x"); Object.defineProperty(h, "message", { get() { return { toString() { throw "ts"; } }; } });
  try { console.log(h); } catch (x) { console.log("caught", x); }
  const k = new TypeError("t"); Object.defineProperty(k, "message", { get() { throw 1; } }); k.code = 5;
  try { console.log(k); } catch (x) { console.log("caught", x); }
}
main();`;
    expect(executeProgram('javascript', source)).toMatchObject({
      kind: 'executed',
      stdout: `[object Error]
[object Error]
2
[ [object Error] ]
4
Error: fine
2
Error: fine
3
[object Error]
[object Error] { code: 5 }
`,
    });
  });

  test('an error that cannot be formatted falls back to Error.prototype.toString, then to its object tag', () => {
    // Node.js prints each error's stack trace after its first line, which the interpreter leaves out.
    const source = `let m = 0; const g = new Error("bad"); Object.defineProperty(g, "name", { get() { m++; if (m === 1) throw 1; return "Custom"; } });
console.log(g); console.log(m);
const t = new TypeError("x"); Object.defineProperty(t, Symbol.toStringTag, { value: "Oops" }); Object.defineProperty(t, "name", { get() { throw 1; } });
console.log(t);
let n = 0; const f = new Error("bad"); Object.defineProperty(f, "name", { get() { n++; throw new Error("nm"); } });
console.log(f); console.log(n); console.log([f]); console.log(n);
const e = new Error("bad"); Object.defineProperty(e, "message", { get() { throw "oops"; } }); console.log(e);`;
    expect(executeProgram('javascript', source)).toMatchObject({
      kind: 'executed',
      stdout: `[Custom: bad]
3
[object Oops]
[object Error]
2
[ [object Error] ]
4
[object Error]
`,
    });
  });

  test('an error is formatted once per print, with the tag Node.js reads beside its class', () => {
    // Node.js prints each error's stack trace after its first line, which the interpreter leaves out.
    const source = `let n = 0; const e = new Error(); e.name = "Custom"; Object.defineProperty(e, "message", { get() { if (n++ === 0) throw 1; return "m" + n; } });
console.log(e); console.log(e); console.log(n);
let t = 0; const f = new Error(); Object.defineProperty(f, Symbol.toStringTag, { get() { return ++t === 1 ? "First" : "Second"; } }); Object.defineProperty(f, "message", { get() { throw 1; } });
console.log(f); console.log(t);
let u = 0; const g = new Error("ok"); Object.defineProperty(g, Symbol.toStringTag, { get() { u++; return "Tagged"; } });
console.log(g); console.log(u);`;
    expect(executeProgram('javascript', source)).toMatchObject({
      kind: 'executed',
      stdout: `[Custom: m2]
Custom: m4
5
[object Second]
2
Error [Tagged]: ok
1
`,
    });
  });

  test('an error tag getter that throws on the first read of a print is ignored, as Node.js ignores it', () => {
    const source = `let n = 0; const e = new Error(); Object.defineProperty(e, Symbol.toStringTag, { get() { if (n++ === 0) throw 7; return "Tag"; } }); Object.defineProperty(e, "message", { get() { throw 1; } });
try { console.log(e); } catch (x) { console.log("caught", x); } console.log(n);`;
    expect(executeProgram('javascript', source)).toMatchObject({ kind: 'executed', stdout: '[object Tag]\n2\n' });
  });

  test('errors without a prototype print as Node.js improves their stacks', () => {
    // Node.js prints each error's stack trace after its first line, which the interpreter leaves out.
    const source = `const a = Object.setPrototypeOf(new Error("x"), null); console.log(a);
const b = Object.setPrototypeOf(new TypeError("y"), null); console.log(b);
const c = new Error("z"); c.name = "Custom"; Object.setPrototypeOf(c, null); console.log(c);
const d = new Error(""); Object.setPrototypeOf(d, null); console.log(d);`;
    expect(executeProgram('javascript', source)).toMatchObject({
      kind: 'executed',
      stdout: `[Error: null prototype]: x
[Error: null prototype]: y
[Custom: null prototype]: z
[Error: null prototype]
`,
    });
  });

  test('a timer pending through a busy wait fires after its delay, not the wait plus its delay', () => {
    // Node.js prints about 101 here, but late under load, so the check is on the interpreter's clock alone.
    const source = `let sum = 0; const v = Date.now(); setTimeout(() => console.log(Date.now() - v), 100);
  while (Date.now() - v < 50) { for (let i = 0; i < 500; i++) sum += i; }`;
    expect(executeProgram('javascript', source)).toMatchObject({ kind: 'executed', stdout: '100\n' });
  });
});

/** What Node.js prints for a script, without the colors that a FORCE_COLOR in the environment (as on CI) adds. */
function runOnNode(source: string): { stdout: string; stderr: string } {
  const { FORCE_COLOR: _, ...env } = process.env;
  const { stdout, stderr } = spawnSync('node', ['-e', source], { encoding: 'utf8', env: { ...env, NO_COLOR: '1' } });
  return { stdout, stderr };
}
