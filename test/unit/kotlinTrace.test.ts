import { expect, test } from 'vitest';

import { traceProgram } from '../../src/interpreter/program';
import { misplacedAtomicMessage } from '../../src/interpreter/traceAnnotations';
import type { TraceItem } from '../../src/problems/trace';

test('traces writes that end a Kotlin branch whose grouped value is discarded', () => {
  const branches = [
    'if (ready()) {\n        n++\n    } else {\n        n--\n    }',
    'when {\n        ready() -> n++\n        else -> n--\n    }',
    'try {\n        n++\n    } finally {\n        println(ready())\n    }',
  ];
  for (const branch of branches) {
    for (const modifier of ['', 'suspend ']) {
      const source = `${modifier}fun ready() = true
${modifier}fun main() {
    var n = 0
    (${branch})
    println(n)
}`;
      const write = source.split('\n').findIndex((line) => line.includes('n++')) + 1;
      const result = traceProgram('kotlin', source, source);
      expect(result.traceItems.find(({ vars }) => vars.n === 1)?.line).toBe(write);
    }
  }
});

test('traces Kotlin expressions and object loop bindings alike when their calls suspend', () => {
  const source = `data class Box(val text: String)
fun show(value: String) = value.uppercase()
fun main() {
    for (box in listOf(Box("a"), Box("b"))) {
        println(show(box.text))
    }
    for ((box, value) in listOf(Box("c") to 1)) {
        println(show(box.text) + value.toString())
    }
}`;
  const paused = source.replaceAll(/^fun /gm, 'suspend fun ');
  const ordinary = traceProgram('kotlin', source, source);
  const suspended = traceProgram('kotlin', paused, paused);
  expect(suspended.stdout).toBe('A\nB\nC1\n');
  expect(suspended.traceItems.map(({ line }) => line)).toEqual(ordinary.traceItems.map(({ line }) => line));
});

test('records Kotlin safe assignments that skip a suspending operation', () => {
  const source = `class Child { init { println("child") } }
class Box(var n: Int) { var child: Child? = null }
fun next(): Int { println("next"); return 3 }
fun missing(): Box? = null
fun main() {
    val box: Box? = null
    box?.n = next()
    box?.n += next()
    missing()?.n = 1
    missing()?.child = Child()
    val present: Box? = Box(1)
    present?.n += next()
    println(present?.n)
}`;
  const ordinary = traceProgram('kotlin', source, source);
  const suspendedSource = source.replaceAll(/^fun /gm, 'suspend fun ');
  const suspended = traceProgram('kotlin', suspendedSource, suspendedSource);
  expect(suspended.stdout).toBe('next\n4\n');
  expect(suspended.traceItems.map(({ line, callLines }) => [line, callLines])).toEqual(
    ordinary.traceItems.map(({ line, callLines }) => [line, callLines])
  );
});

test('records one Kotlin safe-call completion across suspension', () => {
  const sources = [
    `fun word() = "there"
fun main() {
    val text: StringBuilder? = StringBuilder()
    text?.append(word())
    println(text)
}`,
    `fun value(): Int { println("argument"); return 1 }
fun main() {
    val seen: MutableList<Int>? = mutableListOf()
    seen?.add(value())
    println(seen)
}`,
  ];
  for (const source of [...sources, sources[1].replace('mutableListOf()', 'null')]) {
    const program = source.replaceAll(/^fun /gm, 'suspend fun ');
    const ordinary = traceProgram('kotlin', source, source);
    const suspended = traceProgram('kotlin', program, program);
    expect(suspended.stdout).toBe(ordinary.stdout);
    expect(suspended.traceItems.map(({ line, callLines }) => [line, callLines])).toEqual(
      ordinary.traceItems.map(({ line, callLines }) => [line, callLines])
    );
  }
});

test('traces Kotlin branch values at their enclosing write across suspension', () => {
  for (const branch of [
    'if (ready()) {\n        1\n    } else {\n        2\n    }',
    'when (ready()) {\n        true -> 1\n        false -> 2\n    }',
    'try {\n        ready(); 1\n    } finally {\n        println("cleanup")\n    }',
  ]) {
    const source = `fun ready() = true
fun main() {
    val value = ${branch}
    println(value)
}`;
    const program = source.replaceAll(/^fun /gm, 'suspend fun ');
    const ordinary = traceProgram('kotlin', source, source);
    const suspended = traceProgram('kotlin', program, program);
    expect(suspended.stdout).toBe(ordinary.stdout);
    expect(suspended.traceItems.map(({ line, vars }) => [line, vars.value])).toEqual(
      ordinary.traceItems.map(({ line, vars }) => [line, vars.value])
    );
  }
});

test('traces named Kotlin when subjects without a synthetic write step', () => {
  const source = `fun next() = 1
fun read(value: Int) = value
fun main() {
    when (val value = next()) {
        1 -> println(read(value))
        else -> println(0)
    }
}`;
  const ordinary = traceProgram('kotlin', source, source);
  const snapshot = ordinary.traceItems.map(({ line, vars }) => [line, vars.value]);
  for (const suspend of [/^fun /gm, /^fun (?=read|main)/gm]) {
    const program = source.replace(suspend, 'suspend fun ');
    const trace = traceProgram('kotlin', program, program);
    expect(trace.stdout).toBe('1\n');
    expect(trace.traceItems.map(({ line, vars }) => [line, vars.value])).toEqual(snapshot);
    expect(trace.traceItems.some(({ vars }) => vars.value === 1)).toBe(true);
  }
});

test('keeps Kotlin trace line numbers in the primary source when calling a JVM implementation', () => {
  const source = 'fun main() {\n    println(platform())\n}';
  const actual = `


actual fun platform(): Int {
    val value = 3
    return value
}`;
  const result = traceProgram('kotlin', source, source, {
    kotlinSources: { common: ['expect fun platform(): Int'], jvm: [actual] },
  });
  expect(result.stdout).toBe('3\n');
  expect(result.traceItems.map(({ line }) => line)).toEqual([0, 2]);
});

/** The programs of the two languages place their statements on different lines, so their steps compare without them. */
const withoutLines = (items: TraceItem[]): unknown[] =>
  items.map(({ line, callLines, ...item }) => ({ ...item, callDepth: callLines.length }));

/** Curriculum-style programs that behave alike in both languages, so Kotlin must reproduce the Java interpreter's trace. */
test.each([
  {
    name: 'primary-constructor properties',
    java: `public class Main {
  public static void main(String[] args) {
    Counter counter = new Counter(1);
    counter.count = 2;
  }
}
class Counter {
  int count;
  Counter(int count) {
    this.count = count;
  }
}`,
    kotlin: `fun main() {
    val counter = Counter(1)
    counter.count = 2
}
class Counter(var count: Int)`,
  },
  {
    name: 'sorted maps and sets',
    java: `import java.util.*;
public class Main {
  public static void main(String[] args) {
    TreeMap<Integer, String> m = new TreeMap<>();
    m.put(2, "b");
    m.put(1, "a");
    TreeSet<Integer> s = new TreeSet<>();
    s.add(3);
    s.add(1);
    Set<Integer> keys = m.keySet();
    Collection<String> values = m.values();
    Set<Map.Entry<Integer, String>> entries = m.entrySet();
  }
}`,
    kotlin: `fun main() {
    val m = sortedMapOf<Int, String>()
    m[2] = "b"
    m[1] = "a"
    val s = sortedSetOf<Int>()
    s.add(3)
    s.add(1)
    val keys = m.keys
    val values = m.values
    val entries = m.entries
}`,
  },
  {
    name: 'atomic constructors',
    java: `public class Main {
  public static void main(String[] args) {
    Counter counter = new Counter(1);
    int result = counter.n;
  }
}
class Counter {
  int n;
  Counter(int initial) { // atomic
    n = initial;
    n++;
    n++;
  }
}`,
    kotlin: `fun main() {
    val counter = Counter(1)
    val result = counter.n
}
class Counter(initial: Int) { // atomic
    var n = initial
    init {
        n++
        n++
    }
}`,
  },
  {
    name: 'value-producing branches count as part of their enclosing statement',
    java: `public class Main {
  public static void main(String[] args) {
    int n = 7;
    String size = n > 5 ? "big" : "small";
    int next = n == 7 ? 8 : 0;
    int total = n + next;
  }
}`,
    kotlin: `fun main() {
    val n = 7
    val size = if (n > 5) "big" else "small"
    val next = when (n) {
        7 -> 8
        else -> 0
    }
    val total = try { n + next } catch (e: Exception) { 0 }
}`,
  },
  {
    name: 'moves, turns, loops, and conditions',
    java: `public class Main {
  public static void main(String[] args) {
    Turtle t = new Turtle(2, 1, "R");
    int n = 0;
    while (t.前に進めるか() && n < 3) {
      if (n % 2 == 0) {
        t.前に進む();
      } else {
        t.右を向く();
      }
      n++;
    }
    int[] commands = { 1, 0, 1 };
    for (int command : commands) {
      if (command == 1) t.forward();
      else t.turnLeft();
    }
  }
}`,
    kotlin: `fun main() {
    val t = Turtle(2, 1, "R")
    var n = 0
    while (t.前に進めるか() && n < 3) {
        if (n % 2 == 0) {
            t.前に進む()
        } else {
            t.右を向く()
        }
        n++
    }
    val commands = intArrayOf(1, 0, 1)
    for (command in commands) {
        if (command == 1) t.forward()
        else t.turnLeft()
    }
}`,
  },
  {
    name: 'fields assigned in a constructor, which show their defaults before the assignments',
    java: `public class Main {
  public static void main(String[] args) {
    MyTurtle m = new MyTurtle(1, 2);
    m.moveForward();
  }
}
class MyTurtle {
  Turtle t;
  int speed;
  boolean moved = false;
  MyTurtle(int x, int speed) {
    this.t = new Turtle(x, 0);
    this.speed = speed;
  }
  void moveForward() {
    int i = 0;
    while (i < this.speed) {
      this.t.前に進む();
      i++;
    }
    this.moved = true;
  }
}`,
    kotlin: `fun main() {
    val m = MyTurtle(1, 2)
    m.moveForward()
}
class MyTurtle(x: Int, speed: Int) {
    var t: Turtle
    var speed: Int
    var moved = false
    init {
        this.t = Turtle(x, 0)
        this.speed = speed
    }
    fun moveForward() {
        var i = 0
        while (i < this.speed) {
            this.t.前に進む()
            i++
        }
        this.moved = true
    }
}`,
  },
  {
    name: 'a static field, as an object property',
    java: `public class Main {
  public static void main(String[] args) {
    Turtle t = new Turtle();
    Controller.step(t);
    Controller.step(t);
  }
}
class Controller {
  static int stepCount = 0;
  static void step(Turtle t) {
    t.前に進む();
    stepCount++;
  }
}`,
    kotlin: `fun main() {
    val t = Turtle()
    Controller.step(t)
    Controller.step(t)
}
object Controller {
    var stepCount = 0
    fun step(t: Turtle) {
        t.前に進む()
        stepCount++
    }
}`,
  },
  {
    name: 'inheritance, overriding, and calls of super',
    java: `public class Main {
  public static void main(String[] args) {
    FastTurtle f = new FastTurtle();
    f.move();
  }
}
class MyTurtle {
  Turtle t = new Turtle();
  void move() {
    t.前に進む();
  }
}
class FastTurtle extends MyTurtle {
  @Override
  void move() {
    super.move();
    super.move();
  }
}`,
    kotlin: `fun main() {
    val f = FastTurtle()
    f.move()
}
open class MyTurtle {
    var t = Turtle()
    open fun move() {
        t.前に進む()
    }
}
class FastTurtle : MyTurtle() {
    override fun move() {
        super.move()
        super.move()
    }
}`,
  },
  {
    name: 'secondary constructor running property initializers and init blocks',
    java: `public class Main {
  public static void main(String[] args) {
    new K(3);
  }
}
class K {
  int a = 0;
  { a = a + 2; }
  { int t = 40; a = t + 2; }
  K(int z) { a = z; }
}`,
    kotlin: `fun main() {
    K(3)
}
class K {
    var a = 0
    init { a = a + 2 }
    init { val t = 40; a = t + 2 }
    constructor(z: Int) { a = z }
}`,
  },
  {
    name: 'arrays of turtles and exceptions',
    java: `public class Main {
  public static void main(String[] args) {
    Turtle[] turtles = new Turtle[2];
    turtles[0] = new Turtle(0, 0);
    turtles[1] = new Turtle(2, 0);
    for (Turtle t : turtles) {
      try {
        move(t);
      } catch (RuntimeException e) {
        t.右を向く();
      }
    }
  }
  static void move(Turtle t) {
    if (!t.前に進めるか()) {
      throw new RuntimeException("前に進めない！");
    }
    t.前に進む();
  }
}`,
    kotlin: `fun main() {
    val turtles = arrayOfNulls<Turtle>(2)
    turtles[0] = Turtle(0, 0)
    turtles[1] = Turtle(2, 0)
    for (t in turtles) {
        try {
            move(t!!)
        } catch (e: RuntimeException) {
            t!!.右を向く()
        }
    }
}
fun move(t: Turtle) {
    if (!t.前に進めるか()) {
        throw RuntimeException("前に進めない！")
    }
    t.前に進む()
}`,
  },
])('traces $name as Java does', ({ java, kotlin }) => {
  const javaTrace = traceProgram('java', java, java);
  const kotlinTrace = traceProgram('kotlin', kotlin, kotlin);
  expect(withoutLines(kotlinTrace.traceItems)).toEqual(withoutLines(javaTrace.traceItems));
  expect(kotlinTrace.finalBoard).toBe(javaTrace.finalBoard);
});

test("shows the access that runs a custom property accessor as the caller of the accessor's steps", () => {
  const source = `fun main() {
    val c = Counter()
    c.limit = 9
    c.reset()
    val n = c.limit
}
class Counter {
    var limit = 3
        set(value) {
            field = value
        }
        get() {
            val doubled = field * 2
            return doubled
        }
    fun reset() {
        limit = 0
    }
}`;
  const trace = traceProgram('kotlin', source, source);
  expect(
    trace.traceItems.filter(({ line }) => [10, 13].includes(line)).map(({ line, callLines }) => ({ line, callLines }))
  ).toEqual([
    { line: 10, callLines: [3] },
    { line: 10, callLines: [4, 17] },
    { line: 13, callLines: [5] },
  ]);
});

test("records the step of a top-level property's initializer, as Java records a static field's", () => {
  const source = 'fun g() = 3\nval top = g()\nfun main() {\n    println(top)\n}';
  const trace = traceProgram('kotlin', source, source);
  expect(trace.traceItems.map(({ line, vars }) => ({ line, vars }))).toEqual([
    { line: 0, vars: {} },
    { line: 2, vars: { top: 3 } },
    { line: 4, vars: { top: 3 } },
  ]);
});

test.each([
  '// atomic\nfun helper() {}\nfun main() { helper() }',
  'fun main() {\n    val x = 1 // atomic\n    println(x)\n}',
  'fun main() {}\n// atomic',
  'fun main() {\r\n    val x = 1 // atomic\r\n    println(x)\r\n}',
])('reports a misplaced Kotlin atomic annotation in %s', (program) => {
  expect(() => traceProgram('kotlin', program, program)).toThrow(misplacedAtomicMessage);
});

test('keeps Kotlin atomic steps with CRLF line endings', () => {
  const source = [
    'fun main() {',
    '    val result = double(2)',
    '    println(result)',
    '}',
    'fun double(value: Int): Int { // atomic',
    '    val doubled = value * 2',
    '    return doubled',
    '}',
  ].join('\n');
  const crlf = source.replaceAll('\n', '\r\n');
  const trace = traceProgram('kotlin', source, source);
  expect(trace.traceItems.every(({ callLines }) => callLines.length === 0)).toBe(true);
  expect(traceProgram('kotlin', crlf, crlf).traceItems).toEqual(trace.traceItems);
});

test('records only the statements inside a value-returning lambda', () => {
  const source = `fun main() {
    val result = listOf(1, 2).map {
        val doubled = it * 2
        doubled
    }
    val grid = Array(2) { IntArray(3) }
}`;
  const trace = traceProgram('kotlin', source, source);
  expect(trace.traceItems.map(({ line }) => line)).toEqual([0, 3, 3, 2, 6]);
  expect(trace.traceItems.every(({ callLines }) => callLines.length === 0)).toBe(true);
});

test('lambda steps keep the enclosing user call in the trace', () => {
  const kotlin = `fun repeatTwice(action: () -> Unit) {
    action()
    action()
}
fun main() {
    var n = 0
    repeatTwice {
        n++
    }
}`;
  const java = `public class Main {
    static void repeatTwice(Runnable action) {
        action.run();
        action.run();
    }
    public static void main(String[] args) {
        int[] n = {0};
        repeatTwice(() -> {
            n[0]++;
        });
    }
}`;
  const kotlinSteps = traceProgram('kotlin', kotlin, kotlin).traceItems.filter(({ line }) => line === 8);
  const javaSteps = traceProgram('java', java, java).traceItems.filter(({ line }) => line === 9);
  expect(kotlinSteps.map(({ callLines }) => callLines)).toEqual([[7], [7]]);
  expect(kotlinSteps.map(({ callLines }) => callLines.length)).toEqual(
    javaSteps.map(({ callLines }) => callLines.length)
  );
});

test("lambda steps show the enclosing function's variables and this, which shadow top-level ones, as Java's loops do", () => {
  const source = `var size = 9
fun main() {
    val size = 3
    var count = 0
    repeat(2) {
        count++
    }
    Robot().charge()
}
class Robot {
    var energy = 0
    fun charge() {
        val step = 2
        listOf(1).forEach {
            energy += step
        }
    }
}`;
  const steps = traceProgram('kotlin', source, source).traceItems;
  expect(steps.filter(({ line }) => line === 6).map(({ vars }) => vars)).toEqual([
    { size: 3, count: 1, it: 0 },
    { size: 3, count: 2, it: 1 },
  ]);
  expect(steps.find(({ line }) => line === 15)?.vars).toEqual({ step: 2, it: 1, 'this.energy': 2, size: 9 });
});

test('a lambda called after its creator returned shows its own variables and the this it captured', () => {
  const source = `fun makeAdder(n: Int): (Int) -> Int {
    val label = "add"
    return { x ->
        val y = x + n
        y
    }
}
fun main() {
    val add5 = makeAdder(5)
    val r = add5(1)
}`;
  const step = traceProgram('kotlin', source, source).traceItems.find(({ line }) => line === 4);
  expect(step?.vars).toEqual({ x: 1, y: 6, n: 5 });
  const method = `class Counter {
    var n = 0
    fun incrementer(): () -> Int {
        return {
            n++
            val z = n * 2
            z
        }
    }
}
fun main() {
    val inc = Counter().incrementer()
    val a = inc()
}`;
  const methodStep = traceProgram('kotlin', method, method).traceItems.find(({ line }) => line === 6);
  expect(methodStep?.vars).toEqual({ z: 2, 'this.n': 1 });
});

test("a nested block's local shows over an outer one of the same name", () => {
  const source = `fun main() {
    val x = 8
    for (x in 1..2) println(x)
}`;
  const steps = traceProgram('kotlin', source, source).traceItems.filter(({ line }) => line === 3);
  expect(steps.map(({ vars }) => vars.x)).toEqual([1, 1, 2, 2]);
});

test('a deferred val appears in the trace after its scope lambda assigns it', () => {
  const source = `fun main() {
    val answer: Int
    println(0)
    run { answer = 3 }
    println(answer)
}`;
  const trace = traceProgram('kotlin', source, source);
  expect(trace.traceItems.find(({ line }) => line === 3)?.vars).toEqual({});
  expect(trace.traceItems.at(-1)?.vars.answer).toBe(3);
});

test('records narrow unsigned arrays including nested scalar arrays', () => {
  const program = `fun main() {
    val bytes = arrayOf(128u.toUByte(), 255u.toUByte())
    val shorts = arrayOf(32768u.toUShort(), 65535u.toUShort())
    val nested = arrayOf(bytes)
    println("done")
}`;
  const trace = traceProgram('kotlin', program, program);
  expect(trace.finalVars).toMatchObject({
    bytes: [128, 255],
    shorts: [32_768, 65_535],
    nested: [[128, 255]],
  });
  expect(trace.traceItems.at(-1)?.vars.nested).toEqual([[128, 255]]);
});

test('cyclic reference arrays remain inspectable and do not interrupt execution', () => {
  const program = `fun main() {
    val first = arrayOfNulls<Any>(1)
    val second = arrayOfNulls<Any>(1)
    first[0] = second
    second[0] = first
    println("done")
}`;
  const trace = traceProgram('kotlin', program, program);
  expect(trace.uncaughtException).toBeUndefined();
  expect(trace.stdout).toBe('done\n');
  expect(trace.traceItems.at(-1)?.referenceVars.first).toEqual({
    kind: 'array',
    // oxlint-disable-next-line unicorn/no-null -- The trace format represents absent references with null.
    entries: [['0', { kind: 'array', entries: [['0', { kind: 'value', value: null }]] }]],
  });
});

test('shows writes on their source lines after suspending calls return', () => {
  const program = `suspend fun readValue(): Int { println("read"); return 2 }
suspend fun main() {
    var value = readValue()
    value = value + readValue()
    println(value)
}`;
  const traces = traceProgram('kotlin', program, program).traceItems;
  expect(traces.filter(({ line }) => line === 3 || line === 4).map(({ line, vars }) => [line, vars.value])).toEqual([
    [3, 2],
    [4, 4],
  ]);
});

test('traces Kotlin sequence yields as their elements reach the consumer', () => {
  const program = `fun main() {
    val values = sequence {
        val local = 10
        yieldAll(listOf(local, local + 1))
        yield(local + 2)
    }.iterator()
    println(values.next())
    println(values.next())
    println(values.next())
    println(values.hasNext())
}`;
  const trace = traceProgram('kotlin', program, program);
  expect(trace.stdout).toBe('10\n11\n12\nfalse\n');
  expect(trace.traceItems.map(({ line, vars }) => [line, vars.local])).toEqual([
    [0, undefined],
    [2, undefined],
    [3, 10],
    [4, 10],
    [8, undefined],
    [5, 10],
    [10, undefined],
  ]);
});

test('traces a Kotlin yield within a write, return, or condition before the statement completes', () => {
  for (const statement of [
    'val yielded = yield(1)',
    'pending = yield(1)',
    'return@sequence yield(1)',
    'if (yield(1) == Unit) println("resumed")',
  ]) {
    const program = `fun main() {
    val values = sequence {
        var pending = Unit
        ${statement}
    }
    println(values.first())
}`;
    const trace = traceProgram('kotlin', program, program);
    expect(trace.stdout).toBe('1\n');
    expect(trace.traceItems.map(({ line }) => line)).toEqual([0, 2, 3, 4]);
  }
});

test('omits unchanged expression completion steps after Kotlin yields', () => {
  const program = `fun main() {
    val values = sequence {
        val item: Int? = null
        item?.let { yield(it) } ?: yieldAll(listOf(0, 1))
        yield(2) == Unit
        false || (yield(3) == Unit)
    }
    println(values.toList())
}`;
  const trace = traceProgram('kotlin', program, program);
  expect(trace.stdout).toBe('[0, 1, 2, 3]\n');
  expect(trace.traceItems.map(({ line }) => line)).toEqual([0, 2, 3, 4, 5, 6]);
});

test('keeps Kotlin atomic consumer steps outside the resumed sequence producer', () => {
  const program = `fun transform(value: Int): Int { // atomic
    return value * 2
}
fun main() {
    val items = sequence {
        yield(1) == Unit
    }
    println(items.map(::transform).toList())
}`;
  const trace = traceProgram('kotlin', program, program);
  expect(trace.stdout).toBe('[2]\n');
  expect(trace.traceItems.map(({ line }) => line)).toEqual([0, 5, 6, 8]);

  const binding = program.replace('yield(1) == Unit', 'val done = yield(1) == Unit');
  const bindingTrace = traceProgram('kotlin', binding, binding);
  expect(bindingTrace.traceItems.map(({ line, vars }) => [line, vars.done])).toEqual([
    [0, undefined],
    [5, undefined],
    [6, undefined],
    [6, true],
    [8, undefined],
  ]);
});

test('attributes atomic consumer movement to the consuming Kotlin statement', () => {
  const program = `val turtle = Turtle(2, 2)
fun transform(value: Int): Int { // atomic
    turtle.forward()
    return value * 2
}
fun main() {
    val items = sequence {
        yield(1) == Unit
    }
    println(items.map(::transform).toList())
}`;
  const trace = traceProgram('kotlin', program, program);
  expect(trace.stdout).toBe('[2]\n');
  expect(trace.traceItems.map(({ line, turtles }) => [line, turtles[0]?.y])).toEqual([
    [0, undefined],
    [1, 2],
    [7, 2],
    [8, 2],
    [10, 3],
  ]);

  const moved = program.replace('yield(1) == Unit', 'yield(1) == turtle.forward()');
  const movedTrace = traceProgram('kotlin', moved, moved);
  expect(movedTrace.traceItems.filter(({ line }) => line === 8).map(({ turtles }) => turtles[0]?.y)).toEqual([2, 4]);
});

test('attributes atomic consumer movement after a Kotlin suspend helper yields', () => {
  const program = `val turtle = Turtle(2, 2)
fun transform(value: Int): Int { // atomic
    turtle.forward()
    return value * 2
}
suspend fun SequenceScope<Int>.emitAgain() {
    yield(2)
}
fun main() {
    val items = sequence {
        yield(1).also { emitAgain() }
    }
    println(items.map(::transform).toList())
}`;
  const trace = traceProgram('kotlin', program, program);
  expect(trace.stdout).toBe('[2, 4]\n');
  expect(trace.traceItems.map(({ line, turtles }) => [line, turtles[0]?.y])).toEqual([
    [0, undefined],
    [1, 2],
    [10, 2],
    [11, 2],
    [7, 3],
    [13, 4],
  ]);

  const withStore = program.replace(
    'yield(1).also { emitAgain() }',
    'var count = 0\n        emitAgain() == count++.let { Unit }'
  );
  const stored = traceProgram('kotlin', withStore, withStore);
  expect(stored.traceItems.find(({ vars }) => vars.count === 1)?.line).toBe(12);

  const helper = 'suspend fun SequenceScope<Int>.emitAgain() {\n    yield(2)\n}\n';
  const primary = program.replace(helper, '');
  const acrossFiles = traceProgram('kotlin', primary, primary, { kotlinSources: { common: [], jvm: [helper] } });
  expect(acrossFiles.stdout).toBe(trace.stdout);
  expect(acrossFiles.traceItems.map(({ line, turtles }) => [line, turtles[0]?.y])).toEqual([
    [0, undefined],
    [1, 2],
    [7, 2],
    [8, 2],
    [8, 3],
    [10, 4],
  ]);
});

test('shows the active elements of an overlapping sequence window in logical order', () => {
  const source = `fun inspect(window: List<Int>): Int {
    val first = window[0]
    return first
}
fun main() {
    val values = (1..4).asSequence().windowed(3, partialWindows = true) { inspect(it) }
    println(values.toList())
}`;
  const [windows, snapshots] = [source, source.replace('true) {', 'true).map {')].map((program) =>
    traceProgram('kotlin', program, program).traceItems.flatMap(({ referenceVars }) => referenceVars.window ?? [])
  );
  expect(snapshots).toHaveLength(4);
  expect(windows).toEqual(snapshots);
});

test('shows a custom-ordered descending view in its iteration order', () => {
  const program = `fun main() {
    val all = sortedSetOf(compareBy<Int> { -it }, 1, 3, 2)
    val descending = all.descendingSet()
    descending.add(4)
    println(descending)
}`;
  const trace = traceProgram('kotlin', program, program);
  expect(trace.stdout).toBe('[1, 2, 3, 4]\n');
  expect(trace.traceItems.at(-1)?.referenceVars.descending).toEqual({
    kind: 'array',
    entries: [1, 2, 3, 4].map((value, index) => [String(index), { kind: 'value', value }]),
  });
});

test('shows secondary constructor parameters across init shadowing, delegation, lambdas, and local classes', () => {
  const shadowed = `class K {
    var a = 0
    init {
        val z = 40
        a = z + 2
    }
    constructor(z: Int) {
        a = z
    }
}
fun main() {
    K(3)
}`;
  const shadowedSteps = traceProgram('kotlin', shadowed, shadowed).traceItems;
  expect(shadowedSteps.find(({ line }) => line === 2)?.vars).toEqual({ z: 3, 'this.a': 0 });
  expect(shadowedSteps.find(({ line }) => line === 4)?.vars).toEqual({ z: 40, 'this.a': 0 });
  expect(shadowedSteps.find(({ line }) => line === 5)?.vars).toEqual({ z: 40, 'this.a': 42 });
  expect(shadowedSteps.find(({ line }) => line === 8)?.vars).toEqual({ z: 3, 'this.a': 3 });

  const delegated = `class K {
    var a = 0
    init {
        val t = 40
        repeat(1) {
            a = t + it
        }
    }
    constructor(x: String) : this(x.length * 2) {
        a += x.length
    }
    constructor(z: Int) {
        a += z
    }
}
fun main() {
    K("abc")
}`;
  const delegatedSteps = traceProgram('kotlin', delegated, delegated).traceItems;
  expect(delegatedSteps.find(({ line }) => line === 4)?.vars).toEqual({ z: 6, t: 40, 'this.a': 0 });
  expect(delegatedSteps.find(({ line }) => line === 6)?.vars).toEqual({ z: 6, t: 40, it: 0, 'this.a': 40 });
  expect(delegatedSteps.find(({ line }) => line === 13)?.vars).toEqual({ z: 6, 'this.a': 46 });
  expect(delegatedSteps.find(({ line }) => line === 10)?.vars).toEqual({ x: 'abc', 'this.a': 49 });

  const localClass = `fun make(outer: Int): Int {
    val unused = 99
    class K {
        var a = outer
        init {
            val t = outer + 1
            a = t + 2
        }
        constructor(z: Int) {
            a += z
        }
    }
    return K(3).a
}
fun main() {
    println(make(10))
}`;
  const localTrace = traceProgram('kotlin', localClass, localClass);
  expect(localTrace.stdout).toBe('16\n');
  expect(localTrace.traceItems.find(({ line }) => line === 4)?.vars).toEqual({ z: 3, outer: 10, 'this.a': 10 });
  expect(localTrace.traceItems.find(({ line }) => line === 7)?.vars).toEqual({ z: 3, t: 11, outer: 10, 'this.a': 13 });
  expect(localTrace.traceItems.find(({ line }) => line === 10)?.vars).toEqual({ z: 3, 'this.a': 16 });
});
