import { expect, test } from 'vitest';

import { checkBlank, checkRepair, generate } from '../helpers/javascriptExercises';

test('a map lookup can use a different key from the same map', async () => {
  const source = `const distances = new Map();
distances.set("near", 1);
distances.set("far", 3);
const 亀 = new Turtle(distances.get("near"), 2);`;
  await checkBlank(source, 'literal', source.replace('get("near")', 'get(【1】)'));
  await checkRepair(source, 'literal', source.replace('get("near")', 'get("far")'));
  expect(await generate(source, 'call', 'bugFix')).toBeUndefined();
});

test('a membership test can use a known key but cannot mix key types or receivers', async () => {
  const source = `const names = new Set();
names.add("east");
names.add(3);
const other = new Set();
other.add("west");
const 亀 = new Turtle();
if (names.has("north")) 亀.前に進む();`;
  await checkRepair(source, 'literal', source.replace('has("north")', 'has("east")'));
  expect(await generate(source.replace('names.add("east");', ''), 'literal', 'bugFix')).toBeUndefined();
});

test('moving a deletion cannot invalidate a later lookup or revive a deleted replacement key', async () => {
  const source = `const values = new Map();
values.set("first", 1);
values.set("second", 2);
values.delete("first");
const 亀 = new Turtle();
if (values.get("second") === 2) 亀.前に進む();`;
  expect(await generate(source, 'literal', 'bugFix')).toBeUndefined();
});

test.each([
  { kind: 'Map', removed: 'steps.set("down", 1);', kept: 'steps.set("up", 2);' },
  { kind: 'Set', removed: 'steps.add("down");', kept: 'steps.add("up");' },
])('only a membership check can reuse a removed $kind key', async ({ kind, removed, kept }) => {
  const setup = `const steps = new ${kind}();
${removed}
steps.delete("down");
${kept}`;
  const source = `${setup}
const 亀 = new Turtle();
if (steps.has("up")) 亀.前に進む();`;
  await checkRepair(source, 'literal', source.replace('has("up")', 'has("down")'));
  const deletion = `${setup}
steps.delete("up");
const 亀 = new Turtle(steps.size, 1);`;
  expect(await generate(deletion, 'literal', 'bugFix')).toBeUndefined();
});

test('a deletion can target another present key when later updates expose the difference', async () => {
  const source = `const names = new Set();
names.add("north");
names.add("east");
names.delete("north");
names.add("north");
const 亀 = new Turtle(names.size, 1);`;
  await checkRepair(source, 'literal', source.replace('delete("north")', 'delete("east")'));
});

test('set membership changes affect size, and only the method name is swapped', async () => {
  const source = `const visited = new Set();
visited.add(2);
const 亀 = new Turtle(visited.size, 1);`;
  await checkBlank(source, 'call', source.replace('add', '【1】'));
  await checkBlank(source, 'member', source.replace('size', '【1】'));
  await checkRepair(source, 'call', source.replace('add', 'delete'));
});

test('a property can be confused with another numeric field of the same object', async () => {
  const source = `const size = { width: 3, height: 2 };
const 亀 = new Turtle(size.width, 1);`;
  await checkBlank(source, 'member', source.replace('size.width', 'size.【1】'));
  await checkRepair(source, 'member', source.replace('size.width', 'size.height'));
});

test('the property being assigned can move to another field', async () => {
  const source = `const size = { width: 3, height: 2 };
size.width = 4;
const 亀 = new Turtle(size["width"], 1);`;
  await checkRepair(source, 'member', source.replace('size.width', 'size.height'));
});

test.each(['original', '{ ...original }'])('copying and sharing differ after a write through %s', async (value) => {
  const source = `const original = { x: 2, y: 3 };
const point = ${value};
point.x += 1;
const 亀 = new Turtle(original.x, point.x);`;
  const replacement = value === 'original' ? '{ ...original }' : 'original';
  await checkBlank(source, 'assignment', source.replace(`= ${value};`, '= 【1】;'));
  await checkRepair(source, 'assignment', source.replace(`= ${value};`, `= ${replacement};`));
  expect(await generate(source.replace('point.x += 1;', ''), 'assignment', 'bugFix')).toBeUndefined();
});

test('a shadowing parameter cannot borrow fields from an unrelated outer object', async () => {
  const source = `const point = { x: 1, y: 2 };
function read(point) {
  return point.x;
}
const 亀 = new Turtle(read({ x: 3 }), 1);`;
  expect(await generate(source, 'member', 'fillInBlank')).toBeUndefined();
});

test('swapping two object arguments changes which point the function updates', async () => {
  const source = `function move(start, end) {
  start.x += end.x;
}
const left = { x: 1, y: 3 };
const right = { x: 2, y: 4 };
move(left, right);
const 亀 = new Turtle(left.x, right.x);`;
  await checkRepair(source, 'call', source.replace('move(left, right)', 'move(right, left)'));
});

test.each(['{ const point = { x: 4 }; distance = point.x; }', 'for (const point of [{ x: 4 }]) distance = point.x;'])(
  'does not apply outer numeric fields to a shadowing binding in %s',
  async (statement) => {
    const source = `const point = { x: 1, y: 2 };
let distance = 0;
${statement}
const 亀 = new Turtle(distance, 1);`;
    expect(await generate(source, 'member', 'fillInBlank')).toBeUndefined();
  }
);

test.each(['values.clear();', 'const key = "near"; values.delete(key);'])(
  'a lookup cannot use a key removed by %s',
  async (remove) => {
    const source = `const values = new Map();
values.set("past", 2);
values.delete("past");
values.set("near", 1);
${remove}
values.set("far", 3);
const 亀 = new Turtle();
if (values.get("far") === 3) 亀.前に進む();`;
    expect(await generate(source, 'literal', 'bugFix')).toBeUndefined();
    const membership = source.replace('values.get("far") === 3', 'values.has("far")');
    expect(await generate(membership, 'literal', 'bugFix')).toBeUndefined();
  }
);
