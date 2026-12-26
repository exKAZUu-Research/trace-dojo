import { expect, test, vi } from 'vitest';

import { executeProgram } from '../../src/interpreter/program';

test('checks explicitly written Kotlin super qualifier arguments against the direct parent', () => {
  const source = `open class A<T> { open fun f() = "ok" }
class B : A<String>() { override fun f() = super<QUALIFIER>.f() }
fun main() { println(B().f()) }`;
  for (const qualifier of ['A', 'A<String>']) {
    expect(executeProgram('kotlin', source.replace('QUALIFIER', qualifier))).toMatchObject({
      kind: 'executed',
      stdout: 'ok\n',
    });
  }
  for (const qualifier of ['A<Int>', 'A<*>']) {
    expect(executeProgram('kotlin', source.replace('QUALIFIER', qualifier))).toMatchObject({ kind: 'compileError' });
  }
  const safeCall = source.replace('super<QUALIFIER>.', 'super<A>?.');
  expect(executeProgram('kotlin', safeCall)).toMatchObject({ kind: 'compileError' });
});

test('retains explicit and implicit call labels for parenthesized Kotlin lambda arguments', () => {
  const source = `fun main() {
    run(({ println("start"); return@run }))
    run((done@{ println("explicit"); return@done }))
    listOf(1, 2).forEach(({ if (it == 1) return@forEach; println(it) }))
    println("after")
}`;
  expect(executeProgram('kotlin', source)).toMatchObject({ kind: 'executed', stdout: 'start\nexplicit\n2\nafter\n' });
});

test('checks assignment across labeled returns from Kotlin exactly-once lambdas', () => {
  const source = `fun verify(skip: Boolean) {
    val value: Int
    run {
        if (skip) return@run
        value = 3
    }
    println(value)
}
fun main() { verify(true) }`;
  expect(executeProgram('kotlin', source)).toMatchObject({ kind: 'compileError' });
  const reassign = source
    .replace('if (skip) return@run\n        value = 3', 'if (skip) { value = 1; return@run }')
    .replace('println(value)', 'value = 2');
  expect(executeProgram('kotlin', reassign)).toMatchObject({ kind: 'compileError' });
  const finalized = source.replace(
    'if (skip) return@run\n        value = 3',
    'try { if (skip) return@run } finally { value = 3 }'
  );
  expect(executeProgram('kotlin', finalized)).toMatchObject({ kind: 'executed', stdout: '3\n' });
  const suspended = `suspend fun ready(skip: Boolean) = skip
suspend fun verify(skip: Boolean) {
    val value: Int
    run out@ { TRY }
    println(value)
}
suspend fun main() { verify(true); verify(false) }`;
  const tail = 'try { if (ready(skip)) return@out } finally { value = 3 }';
  for (const expression of [tail, `run { ${tail} }`]) {
    expect(executeProgram('kotlin', suspended.replace('TRY', expression))).toMatchObject({
      kind: 'executed',
      stdout: '3\n3\n',
    });
  }
  const statement = suspended.replace(
    'TRY',
    `when (ready(skip)) {
        true -> { value = 3; return@out }
        else -> { value = 4 }
    }; println("fallthrough")`
  );
  expect(executeProgram('kotlin', statement)).toMatchObject({
    kind: 'executed',
    stdout: '3\nfallthrough\n4\n',
  });
  const exhaustive = statement.replace('}; println("fallthrough")', '}').replace('else ->', 'false ->');
  const enumSubject = exhaustive
    .replace(
      'suspend fun ready(skip: Boolean) = skip',
      'enum class Choice { YES, NO }\nsuspend fun ready(skip: Boolean) = if (skip) Choice.YES else Choice.NO'
    )
    .replace('true ->', 'Choice.YES ->')
    .replace('false ->', 'Choice.NO ->');
  for (const program of [exhaustive, enumSubject]) {
    expect(executeProgram('kotlin', program)).toMatchObject({ kind: 'executed', stdout: '3\n4\n' });
  }
});

test('checks Kotlin catch assignments after a suspend call can throw', () => {
  const source = `suspend fun fail(): Nothing = error("stop")
suspend fun verify(skip: Boolean) {
    val value: Int
    try {
        if (skip) { value = 1; return fail() }
    } catch (e: IllegalStateException) {
        value = 2
        println(value)
    }
}
suspend fun main() { verify(true) }`;
  for (const program of [source, source.replace('return fail()', 'fail()')]) {
    expect(executeProgram('kotlin', program)).toMatchObject({ kind: 'compileError' });
  }
  const unassigned = source.replace('value = 1; return ', '');
  expect(executeProgram('kotlin', unassigned)).toMatchObject({ kind: 'executed', stdout: '2\n' });
  const nested = source.replace(
    'if (skip) { value = 1; return fail() }',
    `
        try { if (skip) { value = 1; fail() } }
        finally { println("cleanup") }`
  );
  expect(executeProgram('kotlin', nested)).toMatchObject({ kind: 'executed', stdout: 'cleanup\n2\n' });
});

test('resolves inline suspend callbacks after captured immutable variables are initialized', () => {
  const source = `suspend fun main() {
    val x: Int
    val result = run {
        x = 3
        val callback: suspend () -> Int = { println("called"); 4 }
        callback()
    }
    println(result)
    println(x)
}`;
  const expected = { kind: 'executed', stdout: 'called\n4\n3\n' };
  expect(executeProgram('kotlin', source)).toMatchObject(expected);
  expect(executeProgram('kotlin', source.replace('callback()', 'callback.invoke()'))).toMatchObject(expected);
  const argument = `suspend fun main() {
    val callback: suspend () -> Int = { println("called"); 4 }
    val x: Int
    println(callback.let { x = 3; it() })
    println(x)
}`;
  expect(executeProgram('kotlin', argument)).toMatchObject(expected);
});

test('checks Kotlin initialization through the resolved labeled receiver', () => {
  const early = `class C {
    val first = this@C.second
    val second = "ready"
}
fun main() { println(C().first) }`;
  expect(executeProgram('kotlin', early)).toMatchObject({ kind: 'compileError' });
  expect(
    executeProgram(
      'kotlin',
      early.replace('val first = this@C.second', 'init { println(this@C.second) }').replace('println(C().first)', 'C()')
    )
  ).toMatchObject({ kind: 'compileError' });
  const valid = `class Outer(val value: String) {
    inner class Inner {
        val own: String
        init { this@Inner.own = this@Outer.value }
    }
}
fun main() { println(Outer("ready").Inner().own) }`;
  expect(executeProgram('kotlin', valid)).toMatchObject({ kind: 'executed', stdout: 'ready\n' });
});

test('requires an explicit exposed Kotlin type for anonymous objects with multiple supertypes', () => {
  const header = `interface Named { val name: String }
interface Sized
`;
  const object = 'object : Named, Sized { override val name = "tag" }';
  const main = 'fun main() { println(item().name); println(value.name) }';
  const valid = `${header}fun item(): Named = ${object}\nval value: Named = ${object}\n${main}`;
  expect(executeProgram('kotlin', valid)).toMatchObject({ kind: 'executed', stdout: 'tag\ntag\n' });
  for (const declaration of ['item(): Named', 'value: Named']) {
    expect(executeProgram('kotlin', valid.replace(declaration, declaration.replace(': Named', '')))).toMatchObject({
      kind: 'compileError',
    });
  }
  const privateTypes = `${header}private fun item() = ${object}\nprivate val value = ${object}\n${main}`;
  expect(executeProgram('kotlin', privateTypes)).toMatchObject({ kind: 'executed', stdout: 'tag\ntag\n' });

  const delegate = `class Delegate<T>(private val value: T) {
    operator fun getValue(owner: Any?, property: kotlin.reflect.KProperty<*>): T = value
}`;
  for (const declaration of [`val item get() = ${object}`, `val item by Delegate(${object})`]) {
    expect(executeProgram('kotlin', `${header}${delegate}\n${declaration}\nfun main() {}`).kind).toBe('compileError');
  }
  const inferred = `${header}${delegate}
val exposed get() = object : Named { override val name = "tag" }
private val hidden get() = ${object}
val delegated by Delegate(object : Named { override val name = "delegate" })
fun main() { println(exposed.name); println(hidden.name); println(delegated.name) }`;
  expect(executeProgram('kotlin', inferred)).toMatchObject({ kind: 'executed', stdout: 'tag\ntag\ndelegate\n' });
});

test('approximates anonymous Kotlin objects inside inferred public types', () => {
  const declarations = `interface Named { val name: String }
class Box<T>(var item: T)
val items = listOf(object { val extra = 1 })
fun boxed() = Box(object : Named { override val name = "box" })
val producer = { object : Named { override val name = "function" } }
private val hidden = listOf(object { val extra = 2 })`;
  const source = `${declarations}
fun main() { println(boxed().item.name + producer().name + hidden[0].extra) }`;
  expect(executeProgram('kotlin', source)).toMatchObject({ kind: 'executed', stdout: 'boxfunction2\n' });
  for (const expression of [
    'println(items[0].extra)',
    'boxed().item = object : Named { override val name = "replacement" }',
  ]) {
    expect(executeProgram('kotlin', `${declarations}\nfun main() { ${expression} }`)).toMatchObject({
      kind: 'compileError',
    });
  }
});

test('checks Kotlin suspend expression body result types after inference', () => {
  const anonymous = `suspend fun f() = object { val x = 1 }
suspend fun main() { println(f().x) }`;
  for (const visibility of ['', 'internal ']) {
    expect(executeProgram('kotlin', `${visibility}${anonymous}`)).toMatchObject({ kind: 'compileError' });
  }
  expect(executeProgram('kotlin', `private ${anonymous}`)).toMatchObject({ kind: 'executed', stdout: '1\n' });
  for (const value of ['x', 'listOf(x)']) {
    const source = `class C<in T>(private val x: T) { suspend fun get() = ${value} }
suspend fun main() { println(C("ok").get()) }`;
    expect(executeProgram('kotlin', source)).toMatchObject({ kind: 'compileError' });
  }
});

test('requires else when a Kotlin suspend if must supply a value', () => {
  const header = 'suspend fun ready() = true\n';
  for (const source of [
    'suspend fun main() { val value = if (ready()) 1; println(value) }',
    'suspend fun value(): Unit = if (ready()) println("called")\nsuspend fun main() { value() }',
    'suspend fun main() { (if (ready()) println("called")); println("after") }',
    'suspend fun main() { val body: suspend () -> Unit = { (if (ready()) println("called")) }; body() }',
    'suspend fun main() { val value = run { (if (ready()) println("called")) }; println(value) }',
  ]) {
    expect(executeProgram('kotlin', header + source)).toMatchObject({ kind: 'compileError' });
  }
  const allowed = `${header}suspend fun main() {
    if (ready()) println("statement")
    val typed: suspend () -> Unit = { if (ready()) println("typed") }
    typed()
    val inferred = run { if (ready()) println("inferred") }
    println(inferred == Unit)
    println(if (ready()) 1 else 2)
}`;
  expect(executeProgram('kotlin', allowed)).toMatchObject({
    kind: 'executed',
    stdout: 'statement\ntyped\ninferred\ntrue\n1\n',
  });
});

test('requires a declared result type for direct Kotlin suspend expression-body returns', () => {
  const source = `suspend fun value() = 3
suspend fun result() = if (true) return value() else 2
suspend fun main() { println(result()) }`;
  expect(executeProgram('kotlin', source)).toMatchObject({ kind: 'compileError' });
  expect(executeProgram('kotlin', source.replace('return value()', 'return 3'))).toMatchObject({
    kind: 'compileError',
  });
  const declared = source.replace('result() =', 'result(): Int =');
  expect(executeProgram('kotlin', declared.replace('return value()', 'return@result value()'))).toMatchObject({
    kind: 'executed',
    stdout: '3\n',
  });
  expect(executeProgram('kotlin', declared.replace('value() = 3', 'value() = "wrong"'))).toMatchObject({
    kind: 'compileError',
  });
  const labeled = source.replace('if (true) return value() else 2', 'run { return@run value() }');
  expect(executeProgram('kotlin', labeled)).toMatchObject({ kind: 'executed', stdout: '3\n' });
});

test('requires an explicit result type for recursive local Kotlin suspend functions', () => {
  const source = `suspend fun main() {
    suspend fun count(n: Int) = if (n == 0) 0 else count(n - 1) + 1
    println(count(3))
}`;
  expect(executeProgram('kotlin', source)).toMatchObject({ kind: 'compileError' });
  expect(executeProgram('kotlin', source.replace('n: Int) =', 'n: Int): Int ='))).toMatchObject({
    kind: 'executed',
    stdout: '3\n',
  });
});

test('uses a Kotlin lambda result type inside labeled returns that suspend', () => {
  const source = `suspend fun ready() = true
suspend fun first(): Byte = run { return@run if (ready()) 1 else 2 }
suspend fun second(): Byte = run<Byte> { return@run run { ready(); 3 } }
suspend fun main() { println(first()); println(second()) }`;
  expect(executeProgram('kotlin', source)).toMatchObject({ kind: 'executed', stdout: '1\n3\n' });
  expect(executeProgram('kotlin', source.replace('ready(); 3', 'ready(); 128'))).toMatchObject({
    kind: 'compileError',
  });
});

test('executes inferred Kotlin suspend properties in calls and earlier initializers', () => {
  const source = `suspend fun step() = 3
fun make(): suspend () -> Int = { step() }
fun deferred(block: suspend () -> Int) = block
val first = deferred { H().f() }
class H { val f = make() }
object O { val f = make() }
val f = make()
suspend fun main() {
    println(first())
    println(H().f())
    println(O.f())
    println(f())
}`;
  expect(executeProgram('kotlin', source)).toMatchObject({ kind: 'executed', stdout: '3\n3\n3\n3\n' });
});

test('compiles bare local and non-local returns after a suspend call in a Kotlin inline block', () => {
  const source = `suspend fun tick() { println("tick") }
suspend fun main() {
    run { tick(); return }
    println("after")
}`;
  expect(executeProgram('kotlin', source)).toMatchObject({ kind: 'executed', stdout: 'tick\n' });
  expect(executeProgram('kotlin', source.replace('return }', 'return@run }'))).toMatchObject({
    kind: 'executed',
    stdout: 'tick\nafter\n',
  });
});

test('runs Kotlin suspend callbacks reached through generic bounds before consuming their values', () => {
  const source = `open class Callback {
    open suspend operator fun invoke(): Int { print("called "); return 3 }
}
suspend fun <T : Callback> invokeClass(action: T) = action() + 1
suspend fun <F : suspend () -> Int> invokeFunction(action: F) = action.invoke() + 1
suspend fun main() {
    val callback: suspend () -> Int = { invokeClass(Callback()) }
    println(invokeFunction(callback))
}`;
  expect(executeProgram('kotlin', source)).toMatchObject({ kind: 'executed', stdout: 'called 5\n' });
});

test('supports non-local returns through inline Kotlin suspend parameters', () => {
  const source = `suspend inline fun <T> evaluate(block: suspend () -> T): T = block()
suspend fun tick() { println("tick") }
suspend fun compute(): Int {
    evaluate { tick(); return 7 }
    return 3
}
suspend fun main() { println(compute()) }`;
  expect(executeProgram('kotlin', source)).toMatchObject({ kind: 'executed', stdout: 'tick\n7\n' });
  for (const modifier of ['crossinline', 'noinline']) {
    expect(executeProgram('kotlin', source.replace('(block:', `(${modifier} block:`))).toMatchObject({
      kind: 'compileError',
      diagnostics: [expect.objectContaining({ message: expect.stringContaining('return') })],
    });
  }
});

test('uses nullability for Kotlin Elvis conditions with a suspending fallback', () => {
  const source = `suspend fun fallback(): Boolean { println("fallback"); return true }
suspend fun main() {
    var flag: Boolean? = null
    if (flag ?: fallback()) println("if")
    while (flag ?: fallback()) {
        println("while")
        flag = false
    }
    do { println("do") } while (flag ?: fallback())
}`;
  expect(executeProgram('kotlin', source)).toMatchObject({
    kind: 'executed',
    stdout: 'fallback\nif\nfallback\nwhile\ndo\n',
  });
});

test('requires returns after Kotlin loops whose full conditions can suspend', () => {
  const source = `suspend fun SequenceScope<Int>.step(): Boolean { yield(3); return false }
suspend fun SequenceScope<Int>.pump(): Int { while (true) { yield(2) } }
fun main() { println(sequence<Int> { yield(pump()) }.take(3).toList()) }`;
  expect(executeProgram('kotlin', source)).toMatchObject({ kind: 'executed', stdout: '[2, 2, 2]\n' });
  for (const loop of [
    'while (true || step()) { yield(2) }',
    'while (step() || true) { yield(2) }',
    'while (!(false && step())) { yield(2) }',
    'do { yield(2) } while (true || step())',
  ]) {
    expect(executeProgram('kotlin', source.replace('while (true) { yield(2) }', loop))).toMatchObject({
      kind: 'compileError',
      diagnostics: [expect.objectContaining({ message: expect.stringContaining('return') })],
    });
  }
});

test('compares Kotlin generic overload signatures independently of type parameter names', () => {
  const source = `fun main() {
    fun <T : Number> choose(value: T) = "number"
    fun <S : CharSequence> choose(value: S) = "text"
    println(choose(4))
    println(choose("x"))
}`;
  const result = executeProgram('kotlin', source);
  expect(result, JSON.stringify(result)).toMatchObject({ kind: 'executed', stdout: 'number\ntext\n' });
  for (const declarations of [
    'fun <T> choose(value: T) = 1\nfun <R> choose(value: R) = 2',
    'fun <T> T?.choose() = 1\nfun <R> R?.choose() = 2',
    'fun <T : Number> choose(value: List<T>) = 1\nfun <R : Number> choose(value: List<R>) = 2',
  ]) {
    expect(executeProgram('kotlin', `fun main() {\n${declarations}\n}`)).toMatchObject({
      kind: 'compileError',
      diagnostics: [{ message: '同じ引数の型の関数 choose が2回宣言されています。' }],
    });
  }
});

test('keeps declared generic bounds when comparing applicable Kotlin overloads', () => {
  const source = `fun <T : Number> select(x: T) = "number"
fun select(x: Any?) = "any"
fun <T : Comparable<T>> describe(x: T) = "comparable"
fun <T> describe(x: T) = "generic"
fun main() {
    val number = 1
    println(listOf(select(number), select("x"), select(null)))
    println(listOf(describe(number), describe("x"), describe(Any())))
}`;
  expect(executeProgram('kotlin', source)).toMatchObject({
    kind: 'executed',
    stdout: '[number, any, any]\n[comparable, comparable, generic]\n',
  });
});

test('rejects cyclic Kotlin type-parameter bounds before compiling calls', () => {
  const source = `fun <T : Comparable<T>> identity(value: T) = value
fun main() { println(identity(42)) }`;
  expect(executeProgram('kotlin', source)).toMatchObject({ kind: 'executed', stdout: '42\n' });
  for (const bounds of ['T : T', 'T : U, U : T']) {
    const invalid = source.replace('T : Comparable<T>', bounds).replace('println(identity(42))', '');
    expect(executeProgram('kotlin', invalid)).toMatchObject({ kind: 'compileError' });
  }
});

test('rejects outer type arguments on static Kotlin nested types', () => {
  const source = `package sample
class Outer<T> {
    class Nested<U>(val value: U)
    inner class Inner(val value: T)
}
fun main() {
    val nested: Outer.Nested<Int> = Outer.Nested(4)
    val inner: Outer<String>.Inner = Outer<String>().Inner("x")
    println(nested.value to inner.value)
}`;
  expect(executeProgram('kotlin', source)).toMatchObject({ kind: 'executed', stdout: '(4, x)\n' });
  for (const type of ['Outer<String>.Nested<Int>', 'sample.Outer<String>.Nested<Int>']) {
    expect(executeProgram('kotlin', source.replace('Outer.Nested<Int>', type))).toMatchObject({ kind: 'compileError' });
  }
});

test('retains the type arguments of Kotlin inner classes and their outer instances', () => {
  const source = `package sample
class Outer<A>(val first: A) {
    inner class Middle<B>(val second: B) {
        inner class Inner<C>(val third: C) {
            fun one(): A = this@Outer.first
            fun two(): B = this@Middle.second
        }
        fun make() = Inner(true)
    }
    inner class Copy(val copy: A)
}
fun main() {
    val outer = Outer("word")
    val inner: sample.Outer<String>.Middle<Int>.Inner<Boolean> = outer.Middle(5).make()
    println(listOf(inner.one().length, inner.two() + 1, inner.third, outer.Copy("x").copy))
}`;
  expect(executeProgram('kotlin', source)).toMatchObject({ kind: 'executed', stdout: '[4, 6, true, x]\n' });
  expect(executeProgram('kotlin', source.replace('outer.Copy("x")', 'outer.Copy(1)'))).toMatchObject({
    kind: 'compileError',
  });
  expect(executeProgram('kotlin', source.replace('Outer<String>.Middle', 'Outer<Int>.Middle'))).toMatchObject({
    kind: 'compileError',
  });
});

test('preserves captured Kotlin bounds through generic extension receivers', () => {
  const source = `typealias WriteOnly = MutableList<in String>
fun <T> MutableList<T>.firstItem(): T = this[0]
fun main() {
    val source = mutableListOf("one")
    val readable: MutableList<out String> = source
    val writable: WriteOnly = mutableListOf<Any>()
    writable.addAll(listOf("two"))
    println(readable.firstItem().length)
    val view: MutableList<out Any?> = writable
    println(view[0])
}`;
  expect(executeProgram('kotlin', source)).toMatchObject({ kind: 'executed', stdout: '3\ntwo\n' });
  for (const write of ['readable.addAll(listOf("x"))', 'readable.addAll(arrayOf("x"))', 'readable += "x"']) {
    expect(executeProgram('kotlin', source.replace('writable.addAll(listOf("two"))', write))).toMatchObject({
      kind: 'compileError',
    });
  }
});

test('runs Kotlin sequence predicates and extrema selectors while pulling elements', () => {
  const source = `fun main() {
    val source = sequenceOf(1, 2).onEach { print("s$it ") }
    val key: (Int) -> Int = { print("k$it "); it }
    println(source.partition { print("p$it "); it % 2 == 0 })
    println(source.maxBy(key))
    println(source.minBy(key))
    println(source.maxByOrNull(key))
    println(source.minByOrNull(key))
    println(sequenceOf(3).maxBy(key))
    println(emptySequence<Int>().minByOrNull(key))
}`;
  expect(executeProgram('kotlin', source)).toMatchObject({
    kind: 'executed',
    stdout: 's1 p1 s2 p2 ([2], [1])\ns1 k1 s2 k2 2\ns1 k1 s2 k2 1\ns1 k1 s2 k2 2\ns1 k1 s2 k2 1\n3\nnull\n',
  });
});

test.each(['source', 'source.iterator()'])('checks Kotlin yieldAll(%s) without pulling a child value', (argument) => {
  const source = `fun main() {
    val source = sequenceOf(1, 2).onEach { println("read $it") }
    val outer = sequence { yieldAll(${argument}); yield(3) }.iterator()
    println(outer.hasNext())
    println(outer.next())
    println(outer.next())
    println(outer.next())
    println(outer.hasNext())
}`;
  expect(executeProgram('kotlin', source)).toMatchObject({
    kind: 'executed',
    stdout: 'true\nread 1\n1\nread 2\n2\n3\nfalse\n',
  });
});

test.each([
  ['sequence { println(marker.canMoveForward()); yield(1) }.constrainOnce()', 'true\n1\nfalse\ntrue\n'],
  ['generateSequence<Int> { println(marker.canMoveForward()); null }', 'true\nfalse\ntrue\n'],
])('releases captures held only by an exhausted one-shot Kotlin sequence from %s', (creation, stdout) => {
  const source = `fun make(): Sequence<Int> {
    val marker = Turtle(0, 1)
    return ${creation}
}
fun main() {
    val sequence = make()
    val iterator = sequence.iterator()
    if (iterator.hasNext()) println(iterator.next())
    println(iterator.hasNext())
    val probe = Turtle(0, 0)
    println(probe.canMoveForward())
}`;
  const result = executeProgram('kotlin', source);
  expect(result).toMatchObject({ kind: 'executed', stdout });
  if (result.kind === 'executed') expect(result.finalTurtles).toHaveLength(1);
});

test('releases turtles captured only by a completed Kotlin sequence builder', () => {
  const source = `fun make(): Iterator<Int> {
    val turtle = Turtle(0, 1)
    return iterator { println(turtle.canMoveForward()); yield(1) }
}
fun main() {
    val held = make()
    println(held.next())
    println(held.hasNext())
    val turtle = Turtle(0, 0)
    println(turtle.canMoveForward())
}`;
  expect(executeProgram('kotlin', source)).toMatchObject({
    kind: 'executed',
    stdout: 'true\n1\nfalse\ntrue\n',
    finalTurtles: [{ x: 0, y: 0 }],
  });
});

test('compares Kotlin sequence extrema before pulling the next element', () => {
  const source = `class Rank(val n: Int) : Comparable<Rank> {
    override fun compareTo(other: Rank): Int { println("compare"); return n.compareTo(other.n) }
}
fun main() {
    println(sequenceOf(1, 2, 3).onEach { println(it) }.map { Rank(it) }.max().n)
}`;
  expect(executeProgram('kotlin', source)).toMatchObject({
    kind: 'executed',
    stdout: '1\n2\ncompare\n3\ncompare\n3\n',
  });
});

test('checks the inherited type arguments of a Kotlin interface reached through two parents', () => {
  const program = `interface Shelf<T>
interface CountShelf : Shelf<Int>
interface OtherShelf<T> : Shelf<T>
class Library : CountShelf, OtherShelf<String>
fun main() { println("ready") }`;
  expect(executeProgram('kotlin', program)).toMatchObject({ kind: 'compileError' });
  expect(executeProgram('kotlin', program.replace('OtherShelf<String>', 'OtherShelf<Int>'))).toMatchObject({
    kind: 'executed',
    stdout: 'ready\n',
  });
});

test('uses contextual upper bounds when passing star-projected Kotlin values', () => {
  const source = `class Box<T : Number>(val n: T)
class Covariant<out T : Number>(val n: T)
class Dependent<P, T : P>(val n: T)
fun read(box: Box<out Number>): Int = box.n.toInt()
fun read(box: Covariant<Number>): Int = box.n.toInt()
fun read(box: Dependent<Number, out Number>): Int = box.n.toInt()
fun main() {
    val first: Box<*> = Box(40)
    val second: Covariant<*> = Covariant(41)
    val third: Dependent<Number, *> = Dependent<Number, Int>(42)
    println(listOf(read(first), read(second), read(third)))
}`;
  expect(executeProgram('kotlin', source)).toMatchObject({ kind: 'executed', stdout: '[40, 41, 42]\n' });
  expect(executeProgram('kotlin', source.replace('Box<out Number>', 'Box<out Int>'))).toMatchObject({
    kind: 'compileError',
  });
});

test('infers Kotlin covariant star projections with dependent and intersection bounds', () => {
  const source = `class Box<out A : Number, out B : A>(val n: B)
fun <T : Number> read(box: Box<Number, T>): Int = box.n.toInt()
interface Text { fun text(): String }
interface Count { fun count(): Int }
class Both : Text, Count { override fun text() = "a"; override fun count() = 42 }
class Bounded<out T>(val n: T) where T : Text, T : Count
fun <T> readBoth(box: Bounded<T>): Int where T : Text, T : Count = box.n.count()
fun main() {
    val star: Box<*, *> = Box<Int, Int>(42)
    val bounded: Bounded<*> = Bounded(Both())
    println(read(star))
    println(readBoth(bounded))
}`;
  expect(executeProgram('kotlin', source)).toMatchObject({ kind: 'executed', stdout: '42\n42\n' });
});

test('counts leading zeros in integer batches within the Kotlin execution budget', () => {
  const source = `fun main() {
    var intTotal = 0
    var longTotal = 0
    for (value in 1..18000) intTotal += value.countLeadingZeroBits()
    for (value in 1..8000) longTotal += value.toLong().countLeadingZeroBits()
    println(intTotal)
    println(longTotal)
    println(listOf(0.countLeadingZeroBits(), (-1).countLeadingZeroBits(), Int.MIN_VALUE.countLeadingZeroBits()))
    println(listOf(0L.countLeadingZeroBits(), (-1L).countLeadingZeroBits(), (1L shl 32).countLeadingZeroBits(), 4294967295L.countLeadingZeroBits()))
}`;
  expect(executeProgram('kotlin', source)).toMatchObject({
    kind: 'executed',
    stdout: '338752\n416178\n[32, 0, 0]\n[64, 0, 31, 32]\n',
  });
});

test.each([
  ['(-value).countOneBits()', '(-value).countOneBits()', '451360\n575392\n'],
  ['(value shl 20).countTrailingZeroBits()', '(value shl 52).countTrailingZeroBits()', '377992\n529994\n'],
])('counts integer bits in Kotlin batches within the operation budget using %s', (intCall, longCall, stdout) => {
  const source = `fun main() {
    var ints = 0
    var longs = 0
    for (value in 1..18000) ints += ${intCall}
    for (value in 1L..10000L) longs += ${longCall}
    println(ints)
    println(longs)
}`;
  expect(executeProgram('kotlin', source)).toMatchObject({ kind: 'executed', stdout });
});

test('keeps empty slices from consuming their Kotlin sequence source', () => {
  const source = `fun main() {
    val source = (1..10).iterator().asSequence().onEach { println(it) }
    println(source.take(3).drop(3).toList())
    println(source.take(3).drop(4).toList())
    println(source.drop(1).take(3).drop(3).toList())
    println(source.drop(1).take(3).drop(1).take(1).toList())
}`;
  expect(executeProgram('kotlin', source)).toMatchObject({ kind: 'executed', stdout: '[]\n[]\n[]\n1\n2\n3\n[3]\n' });
});

test('shares the Kotlin empty sequence across factories and known-empty slices', () => {
  const source = `fun main() {
    val empty = emptySequence<Int>()
    val seen = hashSetOf(empty)
    println(emptySequence<Int>() in seen)
    println(sequenceOf<Int>() in seen)
    println(sequenceOf(1).take(0) in seen)
    println(sequenceOf(1).take(1).drop(1) in seen)
    println(empty.take(2).drop(1) in seen)
    println(emptyArray<Int>().asSequence() in seen)
    println(intArrayOf().asSequence() in seen)
    println("".asSequence() === emptySequence<Char>())
    val list = mutableListOf<Int>()
    val lazy = list.asSequence()
    list.add(9)
    println(lazy.toList())
}`;
  expect(executeProgram('kotlin', source)).toMatchObject({
    kind: 'executed',
    stdout: 'true\ntrue\ntrue\ntrue\ntrue\ntrue\ntrue\ntrue\n[9]\n',
  });
});

test('uses the searched value as the receiver of Kotlin sequence equality', () => {
  const source = `class Match {
    override fun equals(other: Any?) = other == 42
    override fun hashCode() = 42
}
fun main() {
    val values = sequenceOf<Any>(42)
    println(values.indexOf(Match()))
    println(Match() in values)
}`;
  expect(executeProgram('kotlin', source)).toMatchObject({ kind: 'executed', stdout: '0\ntrue\n' });
});

test('keeps Kotlin sequence lookahead lazy when no elements are excluded', () => {
  const source = `fun main() {
    val source = sequenceOf(1).map { println("map"); it }
    val empty = source - emptyArray<Int>()
    println(empty === source)
    val exclusions = sequence<Int> { println("scan") }
    val difference = source - exclusions
    println("planned")
    for (value in listOf(empty, difference)) {
        val iterator = value.iterator()
        println(iterator.hasNext())
        println("after")
        println(iterator.next())
    }
}`;
  expect(executeProgram('kotlin', source)).toMatchObject({
    kind: 'executed',
    stdout: 'true\nplanned\ntrue\nafter\nmap\n1\nscan\ntrue\nafter\nmap\n1\n',
  });
});

test('allows only next to retry a failed Kotlin distinct iterator', () => {
  const source = `fun inspect(rows: Iterator<Int>) {
    repeat(2) {
        try { println(rows.hasNext()) }
        catch (failure: Exception) { println(failure::class.simpleName + ": " + failure.message) }
    }
    println(rows.next())
    println(rows.hasNext())
}
fun main() {
    val rows = sequenceOf("oops", "7", "7")
    inspect(rows.distinctBy { it.toInt() }.map { it.toInt() }.iterator())
    inspect(rows.map { it.toInt() }.distinct().iterator())
}`;
  expect(executeProgram('kotlin', source)).toMatchObject({
    kind: 'executed',
    stdout: (
      'NumberFormatException: For input string: "oops"\n' +
      'IllegalArgumentException: hasNext called when the iterator is in the FAILED state.\n7\nfalse\n'
    ).repeat(2),
  });
});

test('wraps Kotlin primitive arrays as lazy sequences through the collections import', () => {
  const source = `import kotlin.collections.asSequence
fun main() {
    val array = longArrayOf(2L, 5L)
    val sequence = array.asSequence().filter { it > 2 }
    array[1] = 7L
    println(sequence.sum())
    println(charArrayOf('a').asSequence().toList())
    println(longArrayOf().asSequence() === emptySequence<Long>())
}`;
  expect(executeProgram('kotlin', source)).toMatchObject({ kind: 'executed', stdout: '7\n[a]\ntrue\n' });
});

test('flattens Kotlin sequences of iterables only as their elements are requested', () => {
  const source = `fun main() {
    println(sequenceOf(listOf(1, 2), listOf(3)).flatten().toList())
    val parts = sequence {
        println("start")
        yield(emptySet<Int>())
        yield(setOf(7))
        println("later")
        yield(setOf(8))
    }
    println(parts.flatten().first())
}`;
  expect(executeProgram('kotlin', source)).toMatchObject({
    kind: 'executed',
    stdout: '[1, 2, 3]\nstart\n7\n',
  });
});

test('reduces a Kotlin sequence with a nullable result without consuming its elements twice', () => {
  const source = `fun main() {
    println(listOf(1, 2, 3).iterator().asSequence().reduceOrNull { a, b -> a + b })
    println(emptySequence<Int>().reduceOrNull { a, b -> a + b })
    println(sequenceOf<String?>(null, "a", "b").reduceOrNull { a, b -> (a ?: "_") + (b ?: "_") })
}`;
  expect(executeProgram('kotlin', source)).toMatchObject({ kind: 'executed', stdout: '6\nnull\n_ab\n' });
});

test('maps Kotlin sequence indices before discarding null results', () => {
  const source = `fun main() {
    val values = sequenceOf("a", "b", "c").mapIndexedNotNull { index, value ->
        println("map " + index)
        (value + index).takeIf { index != 0 }
    }
    println(values.first())
    println(values.toList())
}`;
  expect(executeProgram('kotlin', source)).toMatchObject({
    kind: 'executed',
    stdout: 'map 0\nmap 1\nb1\nmap 0\nmap 1\nmap 2\n[b1, c2]\n',
  });
});

test('stops Kotlin nullable sequence queries at a second element or match', () => {
  const source = `fun main() {
    val lines = "user=1\\nuser=2\\nadmin=7".lineSequence()
    println(lines.filter { it.startsWith("admin=") }.singleOrNull())
    println(lines.singleOrNull { it.startsWith("user=") })
    val multiple = sequence { yield(1); yield(2); error("past second") }
    println(multiple.singleOrNull())
    println(multiple.singleOrNull { it > 0 })
}`;
  expect(executeProgram('kotlin', source)).toMatchObject({
    kind: 'executed',
    stdout: 'admin=7\nnull\nnull\nnull\n',
  });
});

test('selects Kotlin sequence extrema with the matching floating-point overload', () => {
  const source = `fun main() {
    println(sequenceOf("a", "kotlin").maxOf { it.length })
    println(emptySequence<Int>().minOfOrNull { it.toDouble() })
    println(sequenceOf(1f, Float.NaN, 2f).minOf { it })
    println(sequenceOf(0.0, -0.0).minOfOrNull { it })
    println(sequenceOf("b", "a").maxOfOrNull { it })
}`;
  expect(executeProgram('kotlin', source)).toMatchObject({
    kind: 'executed',
    stdout: '6\nnull\nNaN\n-0.0\nb\n',
  });
});

test('finds Kotlin sequence indices by predicate with early exit for the first match', () => {
  const source = `fun main() {
    val values = sequenceOf(5, 8, 11)
    println(values.indexOfFirst { if (it == 11) error("past match") else it > 6 })
    println(values.indexOfLast { it > 6 })
    println(values.indexOfLast { it < 0 })
}`;
  expect(executeProgram('kotlin', source)).toMatchObject({ kind: 'executed', stdout: '1\n2\n-1\n' });
});

test('imports Kotlin sequence producers from their standard library packages', () => {
  const source = `import kotlin.collections.asSequence as entries
import kotlin.text.asSequence as characters
import kotlin.text.lineSequence as lines
import kotlin.text.splitToSequence as tokens
fun main() {
    println(listOf(1, 2).entries().toList())
    println(mapOf("a" to 3).entries().map { it.value }.toList())
    println("hi".characters().toList())
    println("a\\nb".lines().toList())
    println("a,b".tokens(',').toList())
    println("a::b".tokens("::").toList())
}`;
  expect(executeProgram('kotlin', source)).toMatchObject({
    kind: 'executed',
    stdout: '[1, 2]\n[3]\n[h, i]\n[a, b]\n[a, b]\n[a, b]\n',
  });
});

test('keeps Kotlin sequence searches and running reductions lazy', () => {
  const source = `fun main() {
    val values = sequence { yield("bad"); yield("42"); error("past match") }
    println(values.firstNotNullOfOrNull { it.toIntOrNull() })
    try { println(sequenceOf("bad").firstNotNullOf { it.toIntOrNull() }) }
    catch (e: NoSuchElementException) { println(e.message) }
    val totals = sequenceOf(1, 2, 3).runningReduce { a, b -> println("add"); a + b }
    println(totals.first())
    println(totals.toList())
    println(sequenceOf(1, 2, 3).findLast { it % 2 == 1 })
}`;
  expect(executeProgram('kotlin', source)).toMatchObject({
    kind: 'executed',
    stdout: '42\nNo element of the sequence was transformed to a non-null value.\n1\nadd\nadd\n[1, 3, 6]\n3\n',
  });
});

test('advances Kotlin sequence indices before an upstream read can fail', () => {
  const source = `fun readings() = sequenceOf("bad", "10", "20").map { it.toInt() }
fun recover(rows: Iterator<*>) {
    try { rows.next() } catch (e: NumberFormatException) { println("bad") }
    println(rows.next())
}
fun main() {
    recover(readings().mapIndexed { index, value -> index.toString() + ":" + value }.iterator())
    recover(readings().withIndex().map { it.index }.iterator())
    recover(readings().mapIndexedNotNull { index, value -> value.takeIf { index == 1 } }.iterator())
    val filtered = readings().filterIndexed { index, _ -> index == 1 }.iterator()
    try { filtered.hasNext() } catch (e: NumberFormatException) { println("bad") }
    println(filtered.hasNext())
    println(filtered.next())
}`;
  expect(executeProgram('kotlin', source)).toMatchObject({
    kind: 'executed',
    stdout: 'bad\n1:10\nbad\n1\nbad\n10\nbad\ntrue\n10\n',
  });
});

test('releases discarded components of consumed Kotlin sequence windows', () => {
  const source = `fun main() {
    val windows = sequence { yield(Turtle(0, 1)); yield(Turtle(2, 0)); yield(Turtle(3, 0)) }.OPERATION.iterator()
    println(windows.hasNext())
    println(windows.next())
    val probe = Turtle(0, 0)
    println(probe.canMoveForward())
    println(windows.next())
}`;
  for (const operation of ['windowed(2).map', 'windowed(2)']) {
    const counted = source.replace('OPERATION', `${operation} { print("count "); it.size }`);
    expect(executeProgram('kotlin', counted)).toMatchObject({
      kind: 'executed',
      stdout: 'true\ncount 2\ntrue\ncount 2\n',
    });
  }
  const overlapping = source
    .replace('OPERATION', 'windowed(2) { it.size }')
    .replace('yield(Turtle(0, 1)); yield(Turtle(2, 0))', 'yield(Turtle(2, 0)); yield(Turtle(0, 1))');
  expect(executeProgram('kotlin', overlapping)).toMatchObject({ kind: 'executed', stdout: 'true\n2\nfalse\n2\n' });
});

test.each([
  ['3', 2, '2, 3, 4'],
  ['3, 2, true', 3, '3, 4'],
])('looks ahead from a Kotlin sequence window transform with arguments %s', (args, last, nextView) => {
  const source = `fun main() {
    lateinit var windows: Iterator<Int>
    windows = (1..4).asSequence().windowed(${args}) {
        val first = it.first()
        println(windows.hasNext())
        println(it.joinToString())
        first
    }.iterator()
    repeat(2) { println(windows.next()) }
    println(windows.hasNext())
}`;
  expect(executeProgram('kotlin', source)).toMatchObject({
    kind: 'executed',
    stdout: `true\n${nextView}\n1\nfalse\n3, 4\n${last}\nfalse\n`,
  });
});

test('keeps a Kotlin sequence window readable after a nested transform consumes the last window', () => {
  const source = `fun main() {
    lateinit var windows: Iterator<Int>
    var outer = true
    windows = (1..5).asSequence().windowed(3, 2, true) { window ->
        val first = window.first()
        if (outer) {
            outer = false
            repeat(2) { println(windows.next()) }
            println(windows.hasNext())
            println(window.joinToString())
        }
        first
    }.iterator()
    println(windows.next())
}`;
  expect(executeProgram('kotlin', source)).toMatchObject({ kind: 'executed', stdout: '3\n5\nfalse\n5\n1\n' });
});

test('releases a Kotlin sequence window when its upstream iterator throws during lookahead', () => {
  const source = `fun main() {
    lateinit var windows: Iterator<Int>
    val source = Sequence {
        object : Iterator<Turtle> {
            var count = 0
            override fun hasNext() = true
            override fun next(): Turtle = when (count++) {
                0 -> Turtle(2, 1)
                1 -> Turtle(0, 1)
                else -> error("upstream")
            }
        }
    }
    windows = source.windowed(2) { window ->
        println(windows.hasNext())
        window.size
    }.iterator()
    try { windows.next() } catch (e: IllegalStateException) { println(e.message) }
    try { windows.hasNext() } catch (e: IllegalStateException) { println(e.message) }
    println(Turtle(0, 0).canMoveForward())
}`;
  expect(executeProgram('kotlin', source)).toMatchObject({
    kind: 'executed',
    stdout: 'upstream\nIterator has failed.\ntrue\n',
  });
});

test('releases the abandoned lookahead buffer while a Kotlin chunk transform reads its snapshot', () => {
  const source = `fun main() {
    lateinit var chunks: Iterator<Int>
    val source = Sequence {
        object : Iterator<Turtle> {
            var count = 0
            override fun hasNext() = true
            override fun next(): Turtle = when (count++) {
                0 -> Turtle(2, 1)
                1 -> Turtle(3, 1)
                2 -> Turtle(0, 1)
                else -> error("upstream")
            }
        }
    }
    chunks = source.chunked(2) { snapshot ->
        try { chunks.hasNext() } catch (e: IllegalStateException) { println(e.message) }
        println(Turtle(0, 0).canMoveForward())
        snapshot.size
    }.iterator()
    println(chunks.next())
}`;
  expect(executeProgram('kotlin', source)).toMatchObject({ kind: 'executed', stdout: 'upstream\ntrue\n2\n' });
});

test.each(['List', 'Set'])('constructs short read-only Kotlin sequence %ss and keeps mutable conversion', (kind) => {
  const source = `fun main() {
    for (count in 0..2) {
        val sequence = (1..count).asSequence()
        val result = sequence.to${kind}()
        try { (result as Mutable${kind}<Int>).add(3); println(result) }
        catch (e: Exception) { println(e::class.simpleName) }
        val mutable = sequence.toMutable${kind}()
        mutable.add(3)
        println(mutable)
    }
}`;
  expect(executeProgram('kotlin', source)).toMatchObject({
    kind: 'executed',
    stdout: 'ClassCastException\n[3]\nUnsupportedOperationException\n[1, 3]\n[1, 2, 3]\n[1, 2, 3]\n',
  });
});

test.each(['List', 'Set'])('checks iterator availability before collecting a Kotlin sequence into a %s', (kind) => {
  const source = `fun main() {
    val source = Sequence { object : Iterator<Int> {
        var n = 0
        override fun hasNext(): Boolean { print("h$n "); return n < 2 }
        override fun next(): Int { print("n$n "); return n++ }
    } }
    println(source.to${kind}())
}`;
  expect(executeProgram('kotlin', source)).toMatchObject({ kind: 'executed', stdout: 'h0 n0 h1 h1 n1 h2 [0, 1]\n' });
});

test('keeps a linked set when a Kotlin sequence has duplicate elements', () => {
  const source = `fun main() {
    val result = listOf(1, 1).iterator().asSequence().toSet()
    println(result is LinkedHashSet<Int>)
    (result as MutableSet<Int>).add(2)
    println(result)
}`;
  expect(executeProgram('kotlin', source)).toMatchObject({ kind: 'executed', stdout: 'true\n[1, 2]\n' });
});

test('probes filtered Kotlin windows and chunks when opening their iterators', () => {
  const source = `fun main() {
    for (chunked in listOf(false, true)) {
        val source = sequenceOf(1, 2, 3).filter { println("checked $it"); true }
        val batches = if (chunked) source.chunked(2) else source.windowed(2)
        val iterator = batches.iterator()
        println("opened")
        println(iterator.next())
    }
}`;
  expect(executeProgram('kotlin', source)).toMatchObject({
    kind: 'executed',
    stdout: 'checked 1\nopened\nchecked 2\n[1, 2]\n'.repeat(2),
  });
});

test('keeps failed Kotlin sequence folds and adjacent-pair transforms terminal', () => {
  const source = `fun main() {
    val adjacent = sequenceOf(1, 2, 3).zipWithNext { a, b ->
        require(b != 2) { "invalid pair" }
        a + b
    }.iterator()
    val folded = sequenceOf(1, 2).runningFold(0) { acc, value ->
        require(value != 1) { "invalid value" }
        acc + value
    }.iterator()
    println(folded.next())
    for (iterator in listOf(adjacent, folded)) {
        try { println(iterator.hasNext()) } catch (e: Exception) { println(e.message) }
        try { println(iterator.next()) } catch (e: Exception) { println(e.message) }
    }
    val filtered = sequenceOf(1, 2).filter { require(it != 1); true }.iterator()
    try { filtered.hasNext() } catch (e: IllegalArgumentException) { println(filtered.next()) }
}`;
  expect(executeProgram('kotlin', source)).toMatchObject({
    kind: 'executed',
    stdout: '0\ninvalid pair\nIterator has failed.\ninvalid value\nIterator has failed.\n2\n',
  });
});

test('joins Kotlin collections, sequences, and arrays into standard streams and a buffered file', () => {
  const source = `import java.io.File
fun main() {
    val output = listOf(1, 2).joinTo(System.out)
    println()
    println(output === System.out)
    intArrayOf(5, 6).joinTo(System.out, separator = "-")
    println()
    sequenceOf(3, 4).joinTo(System.err, separator = "/")
    val file = File("output.txt")
    file.bufferedWriter().use { arrayOf("a", "b").joinTo(it, separator = "|") }
    println(file.readText())
}`;
  expect(executeProgram('kotlin', source)).toMatchObject({
    kind: 'executed',
    stdout: '1, 2\ntrue\n5-6\na|b\n',
    stderr: '3/4',
  });
});

test('passes null values through Kotlin joinTo to a custom Appendable', () => {
  const source = `class Sink : Appendable {
    override fun append(value: CharSequence?): Appendable {
        print(if (value == null) "NULL;" else "TEXT($value);")
        return this
    }
    override fun append(value: CharSequence?, startIndex: Int, endIndex: Int): Appendable =
        append(value?.subSequence(startIndex, endIndex))
    override fun append(value: Char): Appendable = append(value.toString())
}
fun main() {
    listOf(null).joinTo(Sink(), prefix = "[", postfix = "]")
    println()
    sequenceOf(null).joinTo(Sink(), prefix = "(", postfix = ")")
}`;
  expect(executeProgram('kotlin', source)).toMatchObject({
    kind: 'executed',
    stdout: 'TEXT([);NULL;TEXT(]);\nTEXT(();NULL;TEXT());',
  });
});

test('decodes Kotlin PrintStream bytes across writes and keeps text in byte order', () => {
  const source = `fun main() {
    System.out.write(0xC3)
    System.out.write(0xA9)
    println()
    System.err.write(0xE3)
    System.err.write(0x81)
    System.err.write(0x82)
    System.err.write(0xC3)
    System.err.print("!")
    System.err.write(0xA9)
    System.out.write(0xE3)
}`;
  expect(executeProgram('kotlin', source)).toMatchObject({
    kind: 'executed',
    stdout: 'é\n�',
    stderr: 'あ�!�',
  });
});

test('opens a Kotlin zipWithNext source on the first request for a pair', () => {
  const source = `fun main() {
    val once = listOf(1, 2, 3).iterator().asSequence()
    once.zipWithNext().iterator()
    println(once.first())
    val traced = Sequence {
        println("opened")
        listOf(2, 3, 4).iterator()
    }
    val pairs = traced.zipWithNext { a, b -> a + b }.iterator()
    println("ready")
    println(pairs.hasNext())
    println(pairs.next())
    println(pairs.next())
    println(pairs.hasNext())
}`;
  expect(executeProgram('kotlin', source)).toMatchObject({
    kind: 'executed',
    uncaughtException: undefined,
    stdout: '1\nready\nopened\ntrue\n5\n7\nfalse\n',
  });
});

test('uses Kotlin numeric sequence aggregation overloads and floating-point extrema', () => {
  const source = `fun main() {
    val shorts: Int = sequenceOf(1.toShort(), 2.toShort()).sum()
    val bytes: Int = sequenceOf(1.toByte(), 2.toByte()).sum()
    println(sequenceOf(1L, 2L).average())
    println(sequenceOf(1f, 2f).average())
    println(sequenceOf(1f, 2f).sum())
    println(shorts + bytes)
    println(sequenceOf(1.0, Double.NaN, 0.0).min())
    println(sequenceOf(1f, Float.NaN, 0f).minOrNull())
    println(1.0 / sequenceOf(0.0, -0.0).min())
    println(emptySequence<Double>().maxOrNull())
}`;
  expect(executeProgram('kotlin', source)).toMatchObject({
    kind: 'executed',
    stdout: '1.5\n1.5\n3.0\n6\nNaN\nNaN\n-Infinity\nnull\n',
  });
});

test('keeps Kotlin sequence availability checks from pulling retained elements', () => {
  const source = `fun main() {
    val base = sequenceOf(1, 2, 3).onEach { print("read $it ") }
    val dropped = base.drop(1).iterator()
    println(dropped.hasNext())
    println(dropped.next())
    val conditional = base.dropWhile { it < 2 }.iterator()
    println(conditional.hasNext())
    println(conditional.next())
    println(conditional.hasNext())
    println(conditional.next())
    val joined = sequenceOf(base).flatten().iterator()
    println(joined.hasNext())
    println(joined.next())
}`;
  expect(executeProgram('kotlin', source)).toMatchObject({
    kind: 'executed',
    stdout: 'read 1 true\nread 2 2\nread 1 read 2 true\n2\ntrue\nread 3 3\ntrue\nread 1 1\n',
  });
});

test('defers both Kotlin sequence zip overloads until next', () => {
  const source = `fun main() {
    val first = sequenceOf(1).onEach { print("a$it ") }
    val second = sequenceOf(2).onEach { print("b$it ") }
    val combined = first.zip(second) { a, b -> print("transform "); a + b }.iterator()
    println(combined.hasNext())
    println(combined.next())
    println(combined.hasNext())
    val pairs = first.zip(second).iterator()
    println(pairs.hasNext())
    println(pairs.next())
}`;
  expect(executeProgram('kotlin', source)).toMatchObject({
    kind: 'executed',
    stdout: 'true\na1 b2 transform 3\nfalse\ntrue\na1 b2 (1, 2)\n',
  });
});

test('keeps a filtered sequence turtle until the iterator hands it out', () => {
  const source = `fun main() {
    val it = sequence { yield(Turtle(0, 1)) }.filter { true }.iterator()
    val probe = Turtle(0, 0)
    println(probe.canMoveForward())
    println(it.hasNext())
    println(probe.canMoveForward())
    it.next()
    println(probe.canMoveForward())
    println(it.hasNext())
    println(probe.canMoveForward())
}`;
  expect(executeProgram('kotlin', source)).toMatchObject({
    kind: 'executed',
    stdout: 'true\ntrue\nfalse\ntrue\nfalse\ntrue\n',
    finalTurtles: [{ x: 0, y: 0 }],
  });
});

test('keeps an inline Kotlin lambda synchronous when its resolved invoke is ordinary', () => {
  const source = `suspend fun main() {
    run {
        val callback = { println("called") }
        callback.invoke()
        return
    }
    println("unreachable")
}`;
  expect(executeProgram('kotlin', source)).toMatchObject({ kind: 'executed', stdout: 'called\n' });
});

test('resolves a suspend invoke declared inside an inline Kotlin lambda', () => {
  const source = `suspend fun main() {
    val result = run {
        val callback: suspend () -> Int = { println("called"); 4 }
        callback.invoke()
    }
    println(result)
}`;
  expect(executeProgram('kotlin', source)).toMatchObject({ kind: 'executed', stdout: 'called\n4\n' });
});

test.each([
  'if (true) { tick(); return 1 }',
  'if (!false) { tick(); return 1 }',
  'when { true -> { tick(); return 1 } }',
])('requires an explicit return after a Kotlin suspend branch in %s', (branch) => {
  const source = `suspend fun tick() {}\nsuspend fun value(): Int { ${branch} }\nfun main() {}`;
  expect(executeProgram('kotlin', source)).toMatchObject({ kind: 'compileError' });
});

test('preserves constructor spreads in Kotlin enum entries and superclass calls', () => {
  const source = `enum class Entry {
    SUM(*intArrayOf(1, 2));
    val sum: Int
    constructor(vararg values: Int) { sum = values.sum() }
}
open class Base(vararg values: Int) { val sum = values.sum() }
class Child : Base(*intArrayOf(3, 4))
class Generic<T>(val value: T?) { constructor() : this(null) }
fun main() { println(listOf(Entry.SUM.sum, Child().sum, Generic<String>().value)) }`;
  expect(executeProgram('kotlin', source)).toMatchObject({ kind: 'executed', stdout: '[3, 7, null]\n' });
});

test('uses the delegate returned by provideDelegate for Kotlin property reads and writes', () => {
  const source = `import kotlin.reflect.KProperty
class Provider(val initial: Int) {
    operator fun provideDelegate(thisRef: Host?, property: KProperty<*>): Delegate {
        println("provide $initial for \${thisRef?.base ?: -1}")
        return Delegate(initial)
    }
}
class Delegate(var stored: Int) {
    operator fun getValue(thisRef: Host?, property: KProperty<*>): Int = stored + (thisRef?.base ?: 0)
    operator fun setValue(thisRef: Host?, property: KProperty<*>, next: Int) {
        stored = next - (thisRef?.base ?: 0)
    }
}
class Host(val base: Int) { var member by Provider(3) }
val top by Provider(1)
val Host.extra by Provider(2)
fun main() {
    val host = Host(10)
    var local by Provider(4)
    println(listOf(top, host.extra, host.member, local))
    host.member = 5
    local = 6
    println(listOf(host.member, local))
}`;
  expect(executeProgram('kotlin', source)).toMatchObject({
    kind: 'executed',
    stdout: 'provide 1 for -1\nprovide 2 for -1\nprovide 3 for 10\nprovide 4 for -1\n[1, 12, 13, 4]\n[5, 6]\n',
  });
});

test('uses an ordinary Kotlin delegate when its provider does not apply', () => {
  const source = `import kotlin.reflect.KProperty
class Delegate {
    operator fun provideDelegate(thisRef: String, property: KProperty<*>): Delegate = error("wrong provider")
    operator fun getValue(thisRef: Any?, property: KProperty<*>) = 5
}
fun main() { val local by Delegate(); println(local) }`;
  expect(executeProgram('kotlin', source)).toMatchObject({ kind: 'executed', stdout: '5\n' });
});

test('checks erased Kotlin delegate results when they become concrete values', () => {
  const source = `val size: Int by mapOf<String, Any>("size" to 3L)
class Profile(entries: Map<String, Any>) { val name: String by entries }
fun main() {
    println(size + 1)
    val age: Int by mapOf<String, Any>("age" to "text")
    try { println(age + 1) } catch (error: ClassCastException) { println("local cast") }
    try { println(Profile(mapOf("name" to 1)).name.length) }
    catch (error: ClassCastException) { println("member cast") }
}`;
  expect(executeProgram('kotlin', source)).toMatchObject({ kind: 'executed', stdout: '4\nlocal cast\nmember cast\n' });
});

test('rejects Kotlin properties incompatible with the delegated map value type', () => {
  const source = `fun main() { val data = mapOf("age" to "twenty"); val age: Int by data; println(age) }`;
  expect(executeProgram('kotlin', source).kind).toBe('compileError');
});

test('checks an erased Kotlin function result stored as a concrete type', () => {
  const source = `fun <T> unchecked(value: Any): T = value as T
fun main() {
    val text: String = unchecked(1)
    println(text.length)
}`;
  expect(executeProgram('kotlin', source)).toMatchObject({
    kind: 'executed',
    uncaughtException: expect.stringContaining('java.lang.ClassCastException'),
  });
});

test('casts Kotlin objects implementing a function type by their arity', () => {
  const source = `class Twice : (Int) -> Int { override fun invoke(value: Int) = value * 2 }
fun main() {
    val value: Any = Twice()
    val callable = value as (Int) -> Int
    println(callable(3))
    println(value is Function<*>)
    println(value as? () -> Int)
}`;
  expect(executeProgram('kotlin', source)).toMatchObject({ kind: 'executed', stdout: '6\ntrue\nnull\n' });
});

test('retains Kotlin smart casts through short-circuit conditions that suspend', () => {
  const source = `suspend fun SequenceScope<Int>.tick(n: Int): Boolean {
    yield(n)
    return true
}

fun main() {
    val s: String? = "word"
    val missing: String? = null
    println(sequence<Int> {
        if (s != null && tick(1)) yield(s.length)
        if (!(s == null || !tick(2))) yield(s.length)
        var once = true
        while (once && s != null && tick(3)) { yield(s.length); once = false }
        when {
            missing != null && tick(100) -> yield(missing.length)
            s != null && tick(4) -> yield(s.length)
        }
    }.toList())
}`;
  expect(executeProgram('kotlin', source)).toMatchObject({ kind: 'executed', stdout: '[1, 4, 2, 4, 3, 4, 4, 4]\n' });
});

test.each([
  'fun builder(flag: Boolean) = sequence<Int> { when (flag) { true -> yield(1) } }',
  `sealed interface Flag
object Yes : Flag
object No : Flag
fun builder(flag: Flag) = sequence<Int> { when (flag) { Yes -> yield(1) } }`,
])('checks exhaustiveness of a Kotlin when statement with a suspending branch in %s', (builder) => {
  expect(executeProgram('kotlin', `${builder}\nfun main() {}`)).toMatchObject({ kind: 'compileError' });
});

test('settles explicit suspend invocations and safe primitive calls in Kotlin', () => {
  const source = `val callback: suspend () -> Int get() = { println("callback"); 42 }
val nullable: (suspend () -> Int)? = callback
class Receiver {
    val callback: suspend () -> Int = { 1 }
    suspend fun count(): Int { println("member"); return 2 }
    suspend fun use() = callback.invoke()
}
suspend fun main() {
    val receiver: Receiver? = Receiver()
    val missing: Receiver? = null
    println(callback.invoke())
    println((callback).invoke())
    println(nullable?.invoke())
    println(receiver?.count())
    println(receiver?.use())
    println(missing?.count())
}`;
  expect(executeProgram('kotlin', source)).toMatchObject({
    kind: 'executed',
    stdout: 'callback\n42\ncallback\n42\ncallback\n42\nmember\n2\n1\nnull\n',
  });
});

test('reads a Kotlin callback before evaluating arguments that suspend', () => {
  const source = `var global: (Int) -> Int = { it + 1 }
class Holder {
    val callback: suspend (Int) -> Int
        get() { println("getter"); return { it } }
}
suspend fun arg(): Int { global = { it + 10 }; println("arg"); return 7 }
suspend fun main() {
    println(Holder().callback(arg()))
    global = { it + 1 }
    println(global(arg()))
    var local: (Int) -> Int = { it * 2 }
    suspend fun change(): Int { local = { it * 3 }; return 7 }
    println(local(change()))
}`;
  expect(executeProgram('kotlin', source)).toMatchObject({ kind: 'executed', stdout: 'getter\narg\n7\narg\n8\n14\n' });
});

test('checks Kotlin class deprecation after resolving a factory or a constructor', () => {
  const source = `@Deprecated("old", level = DeprecationLevel.ERROR) class Old
fun Old(n: Int) = n * 2

@Deprecated("old", level = DeprecationLevel.ERROR) class WithFactory {
    companion object { operator fun invoke(n: Int) = n * 3 }
}

@Deprecated("old", level = DeprecationLevel.ERROR) fun interface Action { fun run(): Int }

fun main() {
    println(Old(5))
    println(WithFactory(2))
    println(Action { 3 }.run())
}`;
  expect(executeProgram('kotlin', source)).toMatchObject({ kind: 'executed', stdout: '10\n6\n3\n' });
  expect(executeProgram('kotlin', source.replace('println(Old(5))', 'Old()'))).toMatchObject({ kind: 'compileError' });
});

test.each(['out CharSequence', 'in String', '*'])(
  'reports an explicit projection %s supplied to a Kotlin type alias as unavailable',
  (projection) => {
    const source = `typealias Items<T> = MutableList<T>
fun main() { val items: Items<${projection}> = mutableListOf("one") }`;
    expect(executeProgram('kotlin', source)).toMatchObject({
      kind: 'compileError',
      diagnostics: [expect.objectContaining({ message: expect.stringContaining('この採点環境では使えません。') })],
    });
  }
);

test('infers a Kotlin comparator input from mixed types, a single candidate and spread arguments', () => {
  const source = `open class Animal(val name: String)
class Dog(n: String) : Animal(n)
fun <T> pick(c: Comparator<T>, a: T, b: T): T = if (c.compare(a, b) >= 0) a else b
fun <T> choose(c: Comparator<in T>, vararg xs: T): T = xs[0]

fun main() {
    println(sortedSetOf(compareBy { it.name }, Dog("d"), Animal("c")).map { it.name })
    val maybe: String? = "aa"
    println(sortedSetOf(compareBy { it?.length ?: 0 }, "b", maybe, null))
    println(pick(compareBy { it.length }, "aa", "b"))
    println(choose(compareBy { it.length }, "aa"))
    val words = arrayOf("aa", "b", "ccc")
    println(sortedSetOf(compareBy { it.length }, *words))
    println(sortedSetOf(compareBy { it % 3 }, 1, 2, 3))
    println(sortedSetOf(compareBy { it.toDouble() }, 1, 2.5))
    println(sortedSetOf(compareBy { val n: Long = it; n }, 1, 2L))
}`;
  expect(executeProgram('kotlin', source)).toMatchObject({
    kind: 'executed',
    stdout: '[c, d]\n[null, b, aa]\naa\naa\n[b, aa, ccc]\n[3, 1, 2]\n[1, 2.5]\n[1, 2]\n',
  });
});

test('keeps expression-local Kotlin opt-ins around hoisted suspend calls', () => {
  const source = `@RequiresOptIn annotation class Experimental
@Experimental fun greet() = "hi"
@Experimental suspend fun later() = "bye"
fun show(value: String, n: Int) { println(value + n) }
suspend fun count() = 1
suspend fun main() {
    show(@OptIn(Experimental::class) (later() + greet()), count())
    println(@OptIn(Experimental::class) (later() + greet()) + count())
    println("value=\${@OptIn(Experimental::class) (later() + greet())}")
    println((@OptIn(Experimental::class) (later() + greet())) as CharSequence)
}`;
  expect(executeProgram('kotlin', source)).toMatchObject({
    kind: 'executed',
    stdout: 'byehi1\nbyehi1\nvalue=byehi\nbyehi\n',
  });
});

test('validates Kotlin annotations on trailing lambda expressions', () => {
  const source = `@Target(AnnotationTarget.CLASS) annotation class OnlyClass
fun main() { run @Missing { println("ran") } }`;
  for (const annotation of ['Missing', 'OnlyClass']) {
    expect(executeProgram('kotlin', source.replace('@Missing', '@' + annotation))).toMatchObject({
      kind: 'compileError',
    });
  }
});

test('resolves Kotlin expression and lambda annotations in the enclosing class', () => {
  const source = `@Target(AnnotationTarget.CLASS) annotation class Mark
class Owner {
    @Target(AnnotationTarget.EXPRESSION)
    @Retention(AnnotationRetention.SOURCE)
    annotation class Mark(val n: Int)
    @RequiresOptIn annotation class Experimental
    @Experimental suspend fun later() = "bye"

    fun plain() = @Mark(2) "ok"
    fun trailing() = run @Mark(1) { "hi" }
    suspend fun optedIn() = run @OptIn(Experimental::class) { later() }
}
suspend fun main() { val owner = Owner(); println(owner.plain() + owner.trailing() + owner.optedIn()) }`;
  expect(executeProgram('kotlin', source)).toMatchObject({ kind: 'executed', stdout: 'okhibye\n' });
  expect(executeProgram('kotlin', source.replace('@Mark(1)', '@Mark("wrong")'))).toMatchObject({
    kind: 'compileError',
  });
});

test('applies Kotlin opt-ins only inside the annotated expression or trailing lambda', () => {
  const source = `@RequiresOptIn annotation class Experimental
@Experimental fun greet() = "hi"
@Experimental suspend fun later() = "bye"
suspend fun main() {
    val plain = @OptIn(Experimental::class) greet()
    val lambda = run @OptIn(Experimental::class) { greet() }
    val suspended = @OptIn(Experimental::class) later()
    println(plain + lambda + suspended)
}`;
  expect(executeProgram('kotlin', source)).toMatchObject({ kind: 'executed', stdout: 'hihibye\n' });
  expect(executeProgram('kotlin', source.replace('println(plain', 'greet(); println(plain'))).toMatchObject({
    kind: 'compileError',
  });
});

test('requires opt-in when Kotlin functions and properties override experimental members', () => {
  const source = `@RequiresOptIn annotation class Experimental
interface Library {
    @Experimental fun process(): Int
    @Experimental val count: Int
}
class Adapter : Library {
    override fun process() = count
    override val count = 42
}
fun main() { println(Adapter().process()) }`;
  expect(executeProgram('kotlin', source)).toMatchObject({ kind: 'compileError' });
  const acknowledgedFunction = source.replace('override fun', '@OptIn(Experimental::class) override fun');
  expect(executeProgram('kotlin', acknowledgedFunction)).toMatchObject({ kind: 'compileError' });
  const acknowledgedClass = source.replace('class Adapter', '@OptIn(Experimental::class) class Adapter');
  expect(executeProgram('kotlin', acknowledgedClass)).toMatchObject({ kind: 'executed', stdout: '42\n' });
  const acknowledgedMembers = acknowledgedFunction.replace('override val', '@OptIn(Experimental::class) override val');
  expect(executeProgram('kotlin', acknowledgedMembers)).toMatchObject({ kind: 'executed', stdout: '42\n' });
  const specialized = acknowledgedMembers
    .replace('class Adapter', 'open class Adapter')
    .replace('fun main()', 'class Specialized : Adapter() { override fun process() = 43 }\nfun main()')
    .replace('println(Adapter()', 'println(Specialized()');
  expect(executeProgram('kotlin', specialized)).toMatchObject({ kind: 'executed', stdout: '43\n' });
});

test('honors a warning-level Kotlin opt-in marker through its scoped enum name', () => {
  const source = `@RequiresOptIn(level = RequiresOptIn.Level.WARNING) annotation class Experimental
@Experimental fun greeting() = "hi"
fun main() { println(greeting()) }`;
  expect(executeProgram('kotlin', source)).toMatchObject({ kind: 'executed', stdout: 'hi\n' });
  expect(executeProgram('kotlin', source.replace('Level.WARNING', 'Level.ERROR'))).toMatchObject({
    kind: 'compileError',
  });
});

test('requires Kotlin opt-in for exposed experimental types and initialization checks', () => {
  const declarations = `@RequiresOptIn annotation class Experimental
@Experimental class Model
@Experimental lateinit var setting: String
@OptIn(Experimental::class) fun model() = Model()
@OptIn(Experimental::class) fun models() = listOf(Model())
@OptIn(Experimental::class) fun internalUse(): Int { Model(); return 7 }`;
  for (const use of ['model()', 'models()', 'println(::setting.isInitialized)']) {
    expect(executeProgram('kotlin', `${declarations}\nfun main() { ${use} }`)).toMatchObject({ kind: 'compileError' });
  }
  const source = `${declarations}
fun main() { println(internalUse()); @OptIn(Experimental::class) println(::setting.isInitialized) }`;
  expect(executeProgram('kotlin', source)).toMatchObject({ kind: 'executed', stdout: '7\nfalse\n' });
});

test('applies Kotlin opt-ins in accessor and constructor declarations', () => {
  const source = `@RequiresOptIn annotation class Experimental
@Experimental class Model
@Experimental fun experimental() = 7
val inferred @OptIn(Experimental::class) get() = experimental()
var setting: Int
    @OptIn(Experimental::class) get() { return experimental() }
    @OptIn(Experimental::class) set(value) { println(experimental() + value) }
class Primary @OptIn(Experimental::class) constructor(model: Model)
class Secondary {
    @OptIn(Experimental::class) constructor(value: Int = experimental()) { println(value + experimental()) }
    @OptIn(Experimental::class) constructor(model: Model) : this(2)
}
fun main() { println(inferred); println(setting); setting = 3; Secondary() }`;
  expect(executeProgram('kotlin', source)).toMatchObject({ kind: 'executed', stdout: '7\n7\n10\n14\n' });
  expect(executeProgram('kotlin', source.replace('@OptIn(Experimental::class) set', 'set'))).toMatchObject({
    kind: 'compileError',
  });
});

test('keeps property use-site opt-ins in the targeted Kotlin accessor', () => {
  const source = `@RequiresOptIn annotation class Risk
@Risk fun risky() = 4
@get:OptIn(Risk::class) @set:OptIn(Risk::class)
var answer: Int
    get() { return risky() }
    set(value) { println(risky() + value) }
fun main() { println(answer); answer = 3 }`;
  expect(executeProgram('kotlin', source)).toMatchObject({ kind: 'executed', stdout: '4\n7\n' });
  for (const target of ['get', 'set']) {
    expect(executeProgram('kotlin', source.replace(`@${target}:OptIn(Risk::class)`, ''))).toMatchObject({
      kind: 'compileError',
    });
  }
});

test('requires Kotlin setter opt-in for direct and compound writes', () => {
  const declarations = `@RequiresOptIn annotation class Risk
@set:Risk var value = 1`;
  expect(executeProgram('kotlin', `${declarations}\nfun main() { println(value) }`)).toMatchObject({
    kind: 'executed',
    stdout: '1\n',
  });
  for (const write of ['value = 2', 'value += 1', 'value++']) {
    expect(executeProgram('kotlin', `${declarations}\nfun main() { ${write} }`)).toMatchObject({
      kind: 'compileError',
    });
  }
  expect(
    executeProgram('kotlin', `${declarations}\n@OptIn(Risk::class) fun main() { value += 1; println(value) }`)
  ).toMatchObject({ kind: 'executed', stdout: '2\n' });
});

test('keeps Kotlin setter parameter opt-ins out of the property initializer and accessor bodies', () => {
  const declarations = `@RequiresOptIn annotation class Risk
@Risk fun risky() = 4`;
  for (const property of [
    'var value = risky()',
    'var value: Int\n    get() { return risky() }\n    set(x) { println(x) }',
    'var value: Int = 1\n    set(x) { field = risky() + x }',
  ]) {
    const source = `${declarations}\n@setparam:OptIn(Risk::class)\n${property}\nfun main() { println(value) }`;
    expect(executeProgram('kotlin', source)).toMatchObject({ kind: 'compileError' });
  }
});

test('checks Kotlin annotation defaults and confines collection literals to annotation values', () => {
  const source = `const val DEFAULT = "load"
enum class Color { RED }
annotation class Part(val label: String = DEFAULT)
annotation class Tag(
    val nested: Part = Part(),
    val labels: Array<String> = ["a", "b"],
    val colors: Array<Color> = arrayOf(Color.RED),
    val type: kotlin.reflect.KClass<*> = String::class
)
fun main() {
    val tag = Tag()
    println(tag.nested.label)
    println(tag.labels.joinToString("-"))
    println(tag.colors[0])
    println(tag.type.simpleName)
}`;
  expect(executeProgram('kotlin', source)).toMatchObject({ kind: 'executed', stdout: 'load\na-b\nRED\nString\n' });
  for (const declaration of [
    'fun load() = "runtime"\nannotation class Tag(val label: String = load())',
    'annotation class Tag(val first: String, val second: String = first)',
    'annotation class Tag { companion object { val labels: Array<String> = ["outside"] } }',
    'annotation class Tag { companion object { fun labels(): Array<String> = ["outside"] } }',
  ]) {
    expect(executeProgram('kotlin', `${declaration}\nfun main() {}`)).toMatchObject({ kind: 'compileError' });
  }
});

test('checks that nested Kotlin annotation calls resolve to constructors', () => {
  const declarations = `annotation class Part(vararg val labels: String)
fun Part(label: String): Part = Part(*arrayOf(label))`;
  for (const tag of [
    'annotation class Tag(val part: Part = Part("runtime"))',
    'annotation class Tag(val part: Part)\n@Tag(Part("runtime"))',
  ]) {
    const source = `${declarations}\n${tag}\nfun main() {}`;
    expect(executeProgram('kotlin', source)).toMatchObject({
      kind: 'compileError',
      diagnostics: [{ message: 'アノテーションの引数には、定数を書いてください。' }],
    });
  }
  const source = `${declarations}
annotation class Tag(val part: Part = Part(labels = ["constant"]))
@Tag(Part(labels = ["annotation"]))
fun main() { println(Tag().part.labels[0]) }`;
  expect(executeProgram('kotlin', source)).toMatchObject({ kind: 'executed', stdout: 'constant\n' });
});

test('resolves Kotlin annotation array arguments across constructor and function overloads', () => {
  const source = `annotation class Part(val labels: Array<String>)
fun Part(labels: IntArray): Part = Part(arrayOf("runtime"))
annotation class Tag(val part: Part = Part(["constant"]))
@Tag(Part(labels = ["annotation"]))
fun main() { println(Tag().part.labels[0]) }`;
  expect(executeProgram('kotlin', source)).toMatchObject({ kind: 'executed', stdout: 'constant\n' });
});

test('resolves Kotlin annotation array literals using the entire call', () => {
  const source = `annotation class Part(val numbers: LongArray, val labels: Array<String>, val title: String)
fun Part(numbers: IntArray, labels: Array<out String>, title: Boolean): Part = Part(longArrayOf(), arrayOf("wrong"), "wrong")
fun Part(numbers: IntArray, labels: IntArray, title: String): Part = Part(longArrayOf(), arrayOf("wrong"), "wrong")
fun Part(numbers: IntArray, labels: Array<String>, title: String): Part = Part(longArrayOf(), arrayOf("wrong"), "wrong")
annotation class Tag(val part: Part = Part([1], ["label"], "title"))
@Tag(Part(numbers = [], labels = ["annotation"], title = "tag"))
fun main() {
    val part = Tag().part
    println(part.numbers[0])
    println(part.labels[0])
    println(part.title)
}`;
  expect(executeProgram('kotlin', source)).toMatchObject({ kind: 'executed', stdout: '1\nlabel\ntitle\n' });
  expect(executeProgram('kotlin', source.replace('Part([1]', 'Part(intArrayOf(1)'))).toMatchObject({
    kind: 'compileError',
    diagnostics: [{ message: 'アノテーションの引数には、定数を書いてください。' }],
  });
});

test('keeps Kotlin annotation overloads that accept the contextual array through a supertype', () => {
  const declarations = `import kotlin.reflect.KClass
annotation class Part(val numbers: LongArray, val kind: KClass<*>)
fun Part(numbers: Any, kind: KClass<String>): Part = error("function")`;
  for (const tag of [
    'annotation class Tag(val part: Part = Part([1], String::class))',
    'annotation class Tag(val part: Part)\n@Tag(Part(numbers = [1], kind = String::class))',
  ]) {
    expect(executeProgram('kotlin', `${declarations}\n${tag}\nfun main() {}`)).toMatchObject({
      kind: 'compileError',
      diagnostics: [{ message: 'Part の呼び出しが、どの関数のことか決められません。' }],
    });
  }
});

test('prefers the nongeneric Kotlin annotation constructor over a generic fallback', () => {
  const source = `import kotlin.reflect.KClass
annotation class Part(vararg val numbers: Long, val kind: KClass<*>)
fun <T> Part(numbers: T, kind: KClass<String>): Part = error("function")
annotation class Tag(val part: Part = Part(numbers = [1], kind = String::class))
@Tag(Part(kind = String::class, numbers = []))
fun main() { println(Tag().part.numbers[0]) }`;
  expect(executeProgram('kotlin', source)).toMatchObject({ kind: 'executed', stdout: '1\n' });
});

test('ranks Kotlin named varargs as packed arrays in annotation calls', () => {
  const source = `annotation class Part(val labels: Array<String>)
fun Part(vararg labels: String): Part = Part(arrayOf("runtime"))
annotation class Tag(val part: Part = Part(labels = ["constant"]))
@Tag(Part(labels = arrayOf("annotation")))
fun main() { println(Tag().part.labels[0]) }`;
  expect(executeProgram('kotlin', source)).toMatchObject({ kind: 'executed', stdout: 'constant\n' });
});

test('uses Kotlin primitive array literal context at annotation constructors', () => {
  const declarations = `annotation class Part(vararg val values: Long)
annotation class Tag(val part: Part = Part(*[1]), val words: Array<String> = arrayOf(*["hello"]))`;
  const source = `${declarations}\nfun main() { println(Tag().part.values[0]); println(Tag().words[0]) }`;
  expect(executeProgram('kotlin', source)).toMatchObject({ kind: 'executed', stdout: '1\nhello\n' });
  for (const argument of ['*[1]', 'elements = [1L]', '*[]']) {
    const invalid = `annotation class Tag(val values: LongArray = longArrayOf(${argument}))\nfun main() {}`;
    expect(executeProgram('kotlin', invalid)).toMatchObject({ kind: 'compileError' });
  }
});

test('keeps nested Kotlin annotation array literals in their enclosing context', () => {
  const part = 'annotation class Part(vararg val values: Long)';
  for (const value of ['arrayOf(*[Part(*[1])])', 'arrayOf(elements = [Part(values = [1])])']) {
    const invalid = `${part}\nannotation class Tag(val parts: Array<Part> = ${value})\nfun main() {}`;
    expect(executeProgram('kotlin', invalid)).toMatchObject({ kind: 'compileError' });
  }
  const source = `${part}
annotation class Tag(
    val literal: Array<Part> = [Part(*[1])],
    val factory: Array<Part> = arrayOf(Part(*[2]))
)
fun main() {
    println(Tag().literal[0].values[0])
    println(Tag().factory[0].values[0])
}`;
  expect(executeProgram('kotlin', source)).toMatchObject({ kind: 'executed', stdout: '1\n2\n' });
  const overloaded = `import kotlin.reflect.KClass
annotation class Leaf(val numbers: LongArray, val kind: KClass<*>)
fun Leaf(numbers: LongArray, kind: KClass<String>): Leaf = error("factory")
annotation class Outer(val value: Array<Leaf> = arrayOf(*[Leaf([1], Int::class)]))
fun main() { println(Outer().value[0].numbers[0]) }`;
  for (const candidate of [
    overloaded,
    overloaded.replace('Leaf([1], Int::class)', 'Leaf(numbers = [1], kind = Int::class)'),
  ]) {
    expect(executeProgram('kotlin', candidate)).toMatchObject({ kind: 'compileError' });
  }
  expect(
    executeProgram('kotlin', overloaded.replace('arrayOf(*[Leaf([1], Int::class)])', '[Leaf([1], Int::class)]'))
  ).toMatchObject({ kind: 'executed', stdout: '1\n' });
});

test('prefers an equally specific Kotlin fixed overload before counting omitted defaults', () => {
  const source = `fun pick(vararg words: String): String = "variadic"
fun pick(words: Array<out String>, first: Int = 0, second: Int = 1): String = "fixed"
fun narrow(vararg words: String): String = "narrow"
fun narrow(words: Array<out CharSequence>, first: Int = 0): String = "wide"
fun main() {
    val words = arrayOf("yes")
    println(pick(words = words))
    println(narrow(words = words))
}`;
  expect(executeProgram('kotlin', source)).toMatchObject({ kind: 'executed', stdout: 'fixed\nnarrow\n' });
});

test('validates the retention and targets of Kotlin opt-in marker declarations', () => {
  const source = `import kotlin.annotation.AnnotationRetention.SOURCE as SourceRetention
@RequiresOptIn(level = RequiresOptIn.Level.WARNING)
@Retention(value = SourceRetention)
annotation class Risk
fun main() { println("ran") }`;
  expect(executeProgram('kotlin', source)).toMatchObject({
    kind: 'compileError',
    diagnostics: [expect.objectContaining({ message: expect.stringContaining('SOURCE') })],
  });
  const binary = source.replace('value = SourceRetention', 'AnnotationRetention.BINARY');
  for (const target of ['TYPE', 'TYPE_PARAMETER', 'EXPRESSION', 'FILE']) {
    const invalidTarget = binary.replace(
      'annotation class Risk',
      `@Target(AnnotationTarget.${target}) annotation class Risk`
    );
    expect(executeProgram('kotlin', invalidTarget)).toMatchObject({
      kind: 'compileError',
      diagnostics: [expect.objectContaining({ message: expect.stringContaining(target) })],
    });
  }
  expect(
    executeProgram(
      'kotlin',
      binary.replace('annotation class Risk', '@Target(AnnotationTarget.FUNCTION) annotation class Risk')
    )
  ).toMatchObject({ kind: 'executed', stdout: 'ran\n' });
});

test('requires source retention for Kotlin expression annotations', () => {
  const source = `import kotlin.annotation.AnnotationRetention.SOURCE as SourceRetention
@Target(AnnotationTarget.EXPRESSION)
annotation class Mark(val label: String)
fun main() { println(@Mark("sample") 1 + 2) }`;
  for (const retention of ['', '@Retention(AnnotationRetention.BINARY) ']) {
    expect(executeProgram('kotlin', source.replace('annotation class', `${retention}annotation class`))).toMatchObject({
      kind: 'compileError',
      diagnostics: [expect.objectContaining({ message: expect.stringContaining('SOURCE') })],
    });
  }
  expect(
    executeProgram('kotlin', source.replace('annotation class', '@Retention(SourceRetention) annotation class'))
  ).toMatchObject({ kind: 'executed', stdout: '3\n' });
});

test('requires mutable properties for Kotlin Volatile annotations', () => {
  const source = `import kotlin.concurrent.Volatile as ConcurrentVolatile
class Counter(@field:Volatile var a: Int) {
    @ConcurrentVolatile var b = 2
}
fun main() { val counter = Counter(1); println(counter.a + counter.b) }`;
  expect(executeProgram('kotlin', source)).toMatchObject({ kind: 'executed', stdout: '3\n' });
  for (const declaration of ['var a', 'var b']) {
    expect(executeProgram('kotlin', source.replace(declaration, declaration.replace('var', 'val')))).toMatchObject({
      kind: 'compileError',
      diagnostics: [expect.objectContaining({ message: expect.stringContaining('@Volatile') })],
    });
  }
  const custom = `@Target(AnnotationTarget.FIELD) annotation class Volatile
class Counter(@field:Volatile val value: Int)
fun main() { println(Counter(1).value) }`;
  expect(executeProgram('kotlin', custom)).toMatchObject({ kind: 'executed', stdout: '1\n' });
});

test('rejects Kotlin opt-in requirement markers on a getter', () => {
  for (const requirement of ['@RequiresOptIn', '@RequiresOptIn(level = RequiresOptIn.Level.WARNING)']) {
    for (const property of ['@get:Risk val value = 1', 'val value: Int\n    @Risk get() = 1']) {
      const source = `${requirement} annotation class Risk\n${property}\nfun main() { println(value) }`;
      expect(executeProgram('kotlin', source)).toMatchObject({ kind: 'compileError' });
    }
  }
});

test('rejects Kotlin opt-in requirement markers on fields and value parameters', () => {
  const marker = '@RequiresOptIn annotation class Risk';
  for (const declaration of [
    '@field:Risk var value = 1',
    '@setparam:Risk var value = 1',
    'class Box(@param:Risk var value: Int = 1)',
    'class Box(@Risk var value: Int = 1)',
    'class Box(@field:Risk var value: Int = 1)',
    'class Box(@setparam:Risk var value: Int = 1)',
  ]) {
    expect(executeProgram('kotlin', `${marker}\n${declaration}\nfun main() { println("ran") }`)).toMatchObject({
      kind: 'compileError',
    });
  }
  const properties = `${marker}
@RequiresOptIn @Target(AnnotationTarget.PROPERTY) annotation class PropertyRisk
class Box(@property:Risk var a: Int = 1, @PropertyRisk val b: Int = 2)
@OptIn(Risk::class, PropertyRisk::class)
fun main() { val box = Box(); println(box.a + box.b) }`;
  expect(executeProgram('kotlin', properties)).toMatchObject({ kind: 'executed', stdout: '3\n' });
});

test('checks Kotlin declaration opt-ins in the declaration scope during inference', () => {
  const marker = `@RequiresOptIn annotation class Risk
@Risk fun risky() = 1`;
  for (const [caller, helper, output] of [
    ['fun caller() = helper()', 'fun helper() = risky()', 'caller()'],
    ['val caller = Box().helper', 'class Box { val helper = risky() }', 'caller'],
  ]) {
    const source = `${marker}\n@OptIn(Risk::class) ${caller}\n${helper}\nfun main() { println(${output}) }`;
    expect(executeProgram('kotlin', source)).toMatchObject({
      kind: 'compileError',
      diagnostics: [expect.objectContaining({ message: expect.stringContaining('Risk へのオプトイン') })],
    });
    expect(executeProgram('kotlin', source.replace(helper, `@OptIn(Risk::class) ${helper}`))).toMatchObject({
      kind: 'executed',
      stdout: '1\n',
    });
  }
  const lexical = `${marker}
@OptIn(Risk::class)
fun main() {
    class Local {
        fun method() = risky()
        val value = risky()
    }
    println(Local().method() + Local().value)
}`;
  expect(executeProgram('kotlin', lexical)).toMatchObject({ kind: 'executed', stdout: '2\n' });
});

test('reports the resolved nested Kotlin opt-in marker at the call site', () => {
  const input = {
    kotlinSources: {
      common: [],
      jvm: [
        `package \`lesson plans\`
class \`Outer API\` { @RequiresOptIn annotation class \`when\` }
@\`Outer API\`.\`when\` fun greeting() = "hi"`,
      ],
    },
  };
  const imports = 'import `lesson plans`.greeting\nimport `lesson plans`.`Outer API`.`when` as Risk';
  const main = 'fun main() { println(greeting()) }';
  expect(executeProgram('kotlin', `${imports}\n${main}`, input)).toMatchObject({
    kind: 'compileError',
    diagnostics: [expect.objectContaining({ row: 2, message: expect.stringContaining('lesson plans.Outer API.when') })],
  });
  expect(executeProgram('kotlin', `${imports}\n@OptIn(Risk::class) ${main}`, input)).toMatchObject({
    kind: 'executed',
    stdout: 'hi\n',
  });
});

test('keeps Kotlin loop opt-ins scoped across suspension', () => {
  const source = `@RequiresOptIn annotation class Risk
@Risk fun step() = 1
@Risk fun choices() = listOf(1)
@Risk suspend fun suspendedChoices() = listOf(2)
suspend fun main() {
    @OptIn(Risk::class) for (choice in choices()) println(choice + step())
    var first = 0
    @OptIn(Risk::class) while (first < step()) println(++first)
    var second = 0
    @OptIn(Risk::class) do { println(++second) } while (second < step())
    @OptIn(Risk::class) for (choice in suspendedChoices()) println(choice + step())
}`;
  expect(executeProgram('kotlin', source)).toMatchObject({ kind: 'executed', stdout: '2\n1\n1\n3\n' });
  expect(executeProgram('kotlin', source.replace(/}$/, '    println(step())\n}'))).toMatchObject({
    kind: 'compileError',
    diagnostics: [expect.objectContaining({ message: expect.stringContaining('Risk へのオプトイン') })],
  });
});

test('requires each Kotlin opt-in marker at the annotated source site', () => {
  const definitions = `@RequiresOptIn annotation class First
@RequiresOptIn annotation class Second
@First fun first() = "first"
@Second fun second() = "second"
`;
  const suspended = definitions.replace('fun second()', 'suspend fun second()');
  const cases = [
    `${definitions}
class Example { val text @OptIn(First::class) get() = first() + second() }
fun main() { println(Example().text) }`,
    `import kotlin.OptIn as Permit
${definitions}
@Permit(markerClass = [First::class])
fun main() { println(first() + second()) }`,
    `${definitions}fun main() { println(@OptIn(First::class) (first() + second())) }`,
    `${definitions}class Example {
    @OptIn(First::class) constructor() { println(first() + second()) }
}
fun main() { Example() }`,
    `${suspended}suspend fun main() {
    @OptIn(First::class) val text = first() + second()
    println(text)
}`,
    `${suspended}suspend fun main() { println(@OptIn(First::class) (first() + second())) }`,
    `${definitions}class PairLike {
    @Second operator fun component1() = "first"
    @Second operator fun component2() = "second"
}
@Second suspend fun two() = PairLike()
suspend fun main() {
    @OptIn(First::class) val (a, b) = two()
    println(a + b)
}`,
  ];
  for (const source of cases) {
    expect(executeProgram('kotlin', source)).toMatchObject({
      kind: 'compileError',
      diagnostics: [expect.objectContaining({ message: expect.stringContaining('Second へのオプトイン') })],
    });
    expect(executeProgram('kotlin', source.replace('First::class', 'First::class, Second::class'))).toMatchObject({
      kind: 'executed',
      stdout: 'firstsecond\n',
    });
  }
});

test('requires property-level Kotlin opt-in for overriding constructor properties', () => {
  const definitions = `@RequiresOptIn annotation class First
@RequiresOptIn annotation class Second
interface Base { @Second val text: String }
`;
  const declaration = 'class Child(@param:OptIn(First::class) override val text: String) : Base';
  const source = `${definitions}${declaration}\nfun main() { println(Child("ok").text) }`;
  expect(executeProgram('kotlin', source)).toMatchObject({
    kind: 'compileError',
    diagnostics: [expect.objectContaining({ message: expect.stringContaining('Second へのオプトイン') })],
  });
  const opted = source.replace('override val', '@property:OptIn(Second::class) override val');
  expect(executeProgram('kotlin', opted)).toMatchObject({ kind: 'executed', stdout: 'ok\n' });
});

test('checks Kotlin classifier opt-ins when using members, types, and annotations', () => {
  const definitions = `@RequiresOptIn annotation class Risk
@Risk object Experimental {
    var score = 6
    fun value() = 7
}
@Risk class Model {
    class Nested(val value: Int)
    annotation class Tag
    companion object { fun size() = 8 }
}
@Risk enum class Color { RED }
`;
  for (const [importPath, body, stdout] of [
    ['', 'println(Experimental.value())', '7\n'],
    ['', 'println(lesson.Experimental.score)', '6\n'],
    ['', 'println(Color.RED.name)', 'RED\n'],
    ['', 'println(Experimental === lesson.Experimental)', 'true\n'],
    ['Experimental.value', 'println(value())', '7\n'],
    ['Experimental.score', 'println(score)', '6\n'],
    ['Experimental.score', 'score += 2; println("wrote")', 'wrote\n'],
    ['Model.Companion.size', 'println(size())', '8\n'],
    ['Model.Nested', 'println(Nested(42).value)', '42\n'],
    ['Model.Nested as Item', 'println(Item(42).value)', '42\n'],
    ['Model.Nested', 'val factory = ::Nested; println(factory(42).value)', '42\n'],
    ['', 'val nested: Model.Nested? = null; println(nested)', 'null\n'],
    ['', '@Model.Tag fun tag() = "annotation"\nprintln(tag())', 'annotation\n'],
    ['Color.RED', 'println(RED.name)', 'RED\n'],
    ['Color.*', 'println(RED.name)', 'RED\n'],
  ]) {
    const imports = importPath ? `import lesson.${importPath}\n` : '';
    const source = `package lesson\n${imports}${definitions}`;
    const main = `fun main() { ${body} }`;
    expect(executeProgram('kotlin', source + main)).toMatchObject({
      kind: 'compileError',
      diagnostics: [expect.objectContaining({ message: expect.stringContaining('lesson.Risk へのオプトイン') })],
    });
    expect(executeProgram('kotlin', `${source}@OptIn(Risk::class) ${main}`)).toMatchObject({
      kind: 'executed',
      stdout,
    });
  }
});

test('checks enclosing Kotlin classifier opt-ins in signatures', () => {
  const declarations = `@RequiresOptIn annotation class Experimental
@Experimental class API { class Result(val code: Int) }
@OptIn(Experimental::class)
fun result(): API.Result = API.Result(42)
@OptIn(Experimental::class)
fun use(value: API.Result? = null) = value == null`;
  for (const [call, stdout] of [
    ['result().code', '42\n'],
    ['use()', 'true\n'],
  ]) {
    const main = `fun main() { println(${call}) }`;
    expect(executeProgram('kotlin', `${declarations}\n${main}`)).toMatchObject({
      kind: 'compileError',
      diagnostics: [expect.objectContaining({ message: expect.stringContaining('Experimental へのオプトイン') })],
    });
    expect(executeProgram('kotlin', `${declarations}\n@OptIn(Experimental::class) ${main}`)).toMatchObject({
      kind: 'executed',
      stdout,
    });
  }
});

test('identifies private Kotlin opt-in markers at their use sites', () => {
  const sources = [
    {
      source: `class Library {
    @RequiresOptIn private annotation class Internal
    @Internal fun unstable() = "ok"
}
fun main() { println(Library().unstable()) }`,
      input: undefined,
      marker: 'Library.Internal',
    },
    {
      source: 'import lesson.unstable\nfun main() { println(unstable()) }',
      input: {
        kotlinSources: {
          common: [],
          jvm: [
            `package lesson
@RequiresOptIn private annotation class Internal
@Internal fun unstable() = "ok"`,
          ],
        },
      },
      marker: 'lesson.Internal',
    },
  ];
  for (const { source, input, marker } of sources) {
    expect(executeProgram('kotlin', source, input)).toMatchObject({
      kind: 'compileError',
      diagnostics: [expect.objectContaining({ message: expect.stringContaining(`${marker} へのオプトイン`) })],
    });
  }
});

test('checks Kotlin setter opt-in only when a resolved source operation writes a property', () => {
  const marker = '@RequiresOptIn annotation class Risk';
  const reference = `${marker}
@set:Risk var value = 1
fun main() { val p = ::value; p.set(2); println(p.get()) }`;
  expect(executeProgram('kotlin', reference)).toMatchObject({ kind: 'executed', stdout: '2\n' });
  const initializers = ['init { v = 1; this.v = 2 }', 'constructor() { v = 1 }'];
  for (const initializer of initializers) {
    const source = `${marker}\nclass Box { @set:Risk var v: Int; ${initializer} }\nfun main() { println(Box().v) }`;
    expect(executeProgram('kotlin', source)).toMatchObject({ kind: 'compileError' });
  }
  const operators = `${marker}
class Bag(var n: Int) {
    operator fun plusAssign(other: Int) { n += other }
    operator fun plus(other: Int) = Bag(n + other)
}
@set:Risk var value = Bag(1)
fun main() { value += 2; println(value.n) }`;
  expect(executeProgram('kotlin', operators)).toMatchObject({ kind: 'compileError' });
  expect(
    executeProgram('kotlin', operators.replace('operator fun plus(other: Int) = Bag(n + other)', ''))
  ).toMatchObject({
    kind: 'executed',
    stdout: '3\n',
  });
  for (const name of ['plus', 'plusAssign']) {
    const experimentalOperator = operators.replace(`operator fun ${name}(`, `@Risk operator fun ${name}(`);
    expect(executeProgram('kotlin', experimentalOperator)).toMatchObject({
      kind: 'compileError',
      diagnostics: [expect.objectContaining({ message: expect.stringContaining('plusAssign と plus') })],
    });
  }
  const loneExperimentalOperator = operators
    .replace('operator fun plus(other: Int) = Bag(n + other)', '')
    .replace('operator fun plusAssign', '@Risk operator fun plusAssign');
  expect(executeProgram('kotlin', loneExperimentalOperator)).toMatchObject({
    kind: 'compileError',
    diagnostics: [expect.objectContaining({ message: expect.stringContaining('Risk へのオプトイン') })],
  });
});

test('preserves Kotlin compound assignment candidates when an operand lambda needs opt-in', () => {
  const source = `@RequiresOptIn annotation class Risk
class A { @Risk operator fun unaryPlus() = 1 }
class B { operator fun unaryPlus() = 2 }
class Bag(var n: Int) {
    operator fun plus(f: (A) -> Int) = Bag(f(A()))
    operator fun plusAssign(f: (B) -> Int) { n = f(B()) }
}
fun main() { var value = Bag(0); value += { +it }; println(value.n) }`;
  const markB = source.replace('A { @Risk operator', 'A { operator').replace('B { operator', 'B { @Risk operator');
  for (const program of [source, markB]) {
    expect(executeProgram('kotlin', program)).toMatchObject({
      kind: 'compileError',
      diagnostics: [expect.objectContaining({ message: expect.stringContaining('plusAssign と plus') })],
    });
  }
  const mutationOnly = markB.replace('operator fun plus(f: (A) -> Int) = Bag(f(A()))', '');
  expect(executeProgram('kotlin', mutationOnly)).toMatchObject({
    kind: 'compileError',
    diagnostics: [expect.objectContaining({ message: expect.stringContaining('Risk へのオプトイン') })],
  });
  const separateDeclaration = `${mutationOnly.replace('B { @Risk operator', 'B { operator').replace('{ +it }', '{ later() }')}
@Risk fun risky() = 1
fun later() = risky()`;
  expect(executeProgram('kotlin', separateDeclaration)).toMatchObject({ kind: 'compileError' });
});

test('applies Kotlin nested opt-in markers and the annotations of local functions', () => {
  const source = `class Outer { @RequiresOptIn annotation class Experimental }
@Outer.Experimental fun greeting() = "hi"
fun main() {
    @OptIn(Outer.Experimental::class) fun helper() = greeting()
    println(helper())
}`;
  expect(executeProgram('kotlin', source)).toMatchObject({ kind: 'executed', stdout: 'hi\n' });
  expect(
    executeProgram('kotlin', source.replace('@OptIn(Outer.Experimental::class)', '@Outer.Experimental'))
  ).toMatchObject({
    kind: 'compileError',
  });
});

test('requires type literals for Kotlin class-valued annotation arguments', () => {
  const source = `import kotlin.reflect.KClass
annotation class Mark(val type: KClass<*>)
class Cat
@Mark(Cat::class) fun main() { println("ok") }`;
  expect(executeProgram('kotlin', source)).toMatchObject({ kind: 'executed', stdout: 'ok\n' });
  for (const expression of ['Cat()::class', '"x"::class']) {
    expect(executeProgram('kotlin', source.replace('Cat::class', expression))).toMatchObject({
      kind: 'compileError',
    });
  }
});

test('requires a non-null generic value for a Kotlin class reference', () => {
  const source = `fun <T : Any> className(value: T) = value::class.simpleName
fun main() { println(className("value")) }`;
  expect(executeProgram('kotlin', source)).toMatchObject({ kind: 'executed', stdout: 'String\n' });
  expect(executeProgram('kotlin', source.replace('T : Any', 'T'))).toMatchObject({ kind: 'compileError' });
});

test('binds Kotlin annotation arguments in declaration order and checks spreads', () => {
  const source = `annotation class Mark(val n: Int, val text: String, vararg val rest: String)
@Mark(n = 1, "ok", *arrayOf("a", "b"))
fun main() { println("ok") }`;
  expect(executeProgram('kotlin', source)).toMatchObject({ kind: 'executed', stdout: 'ok\n' });
  expect(executeProgram('kotlin', source.replace('n = 1, "ok"', 'text = "ok", 1'))).toMatchObject({
    kind: 'compileError',
  });
  for (const [type, value] of [
    ['String', '"x"'],
    ['Array<String>', 'arrayOf("x")'],
  ]) {
    const ordinary = `annotation class Mark(val text: ${type})\n@Mark(${value}) fun main() {}`;
    expect(executeProgram('kotlin', ordinary)).toMatchObject({ kind: 'executed' });
    expect(executeProgram('kotlin', ordinary.replace('@Mark(', '@Mark(*'))).toMatchObject({ kind: 'compileError' });
  }
});

test('treats explicit and implicit enum field annotations as the same Kotlin use site', () => {
  const source = `@Target(AnnotationTarget.FIELD) annotation class Rank(val n: Int)
enum class Color { @field:Rank(1) @Rank(2) RED }
fun main() { println(Color.RED) }`;
  for (const input of [source, source.replace('@field:Rank(1) @Rank(2)', '@Rank(2) @field:Rank(1)')]) {
    expect(executeProgram('kotlin', input)).toMatchObject({
      kind: 'compileError',
      diagnostics: [expect.objectContaining({ message: expect.stringContaining('2回') })],
    });
  }
  expect(executeProgram('kotlin', '@Repeatable ' + source)).toMatchObject({ kind: 'executed', stdout: 'RED\n' });
});

test.each([
  '@get:Deprecated("old") val value = 1',
  '@set:Deprecated("old") var value = 1',
  'val value: Int @Deprecated("old") get() = 1',
])('reports Kotlin accessor deprecation as unavailable in %s', (declaration) => {
  expect(executeProgram('kotlin', `${declaration}\nfun main() {}`)).toMatchObject({
    kind: 'compileError',
    diagnostics: [expect.objectContaining({ message: expect.stringContaining('この採点環境では使えません。') })],
  });
});

test.each([
  '@Suppress("DEPRECATION_ERROR") fun main() {}',
  '@Suppress("deprecation_error") fun main() {}',
  '@Suppress("Deprecation_Error") fun main() {}',
  'const val IGNORE = "DEPRECATION_ERROR"\n@Suppress(IGNORE) fun main() {}',
  '@Suppress("DEPRECATION_" + "ERROR") fun main() {}',
  '@Suppress(*arrayOf("DEPRECATION_ERROR")) fun main() {}',
  '@file:Suppress("DEPRECATION_ERROR")\nfun main() {}',
  'fun main() { @Suppress("DEPRECATION_ERROR") val value = 1 }',
  'suspend fun one(): Int = 1\nsuspend fun main() { @Suppress("DEPRECATION_ERROR") val value = one() }',
])('reports unsupported Kotlin suppression arguments in %s', (source) => {
  expect(executeProgram('kotlin', source)).toMatchObject({
    kind: 'compileError',
    diagnostics: [expect.objectContaining({ message: expect.stringContaining('この採点環境では使えません。') })],
  });
});

test('resolves Kotlin Suppress before interpreting its arguments', () => {
  const source = `package sample
annotation class Suppress(val name: String)
@Suppress("DEPRECATION_ERROR") fun main() { println("ok") }`;
  expect(executeProgram('kotlin', source)).toMatchObject({ kind: 'executed', stdout: 'ok\n' });
  expect(executeProgram('kotlin', '@Suppress("UNCHECKED_CAST") fun main() {}')).toMatchObject({ kind: 'executed' });
});

test('checks a deprecated Kotlin lateinit property before reading its initialization state', () => {
  const source = `@Deprecated("old", level = DeprecationLevel.ERROR) lateinit var old: String
fun main() { println(::old.isInitialized) }`;
  expect(executeProgram('kotlin', source)).toMatchObject({ kind: 'compileError' });
});

test.each([
  'inline val count: Int get() = 1',
  'val count: Int inline get() = 1',
  'var count: Int = 1 inline set(value) { field = value }',
])('reports a Kotlin inline property form as unavailable in %s', (declaration) => {
  expect(executeProgram('kotlin', `${declaration}\nfun main() {}`)).toMatchObject({
    kind: 'compileError',
    diagnostics: [expect.objectContaining({ message: expect.stringContaining('この採点環境では使えません。') })],
  });
});

test('binds spread and named array arguments of Kotlin OptIn', () => {
  const source = `import kotlin.contracts.ExperimentalExtendedContracts
@RequiresOptIn annotation class Experiments
@Experiments fun experimental() = 3

@OptIn(*arrayOf(*arrayOf(Experiments::class, ExperimentalExtendedContracts::class)))
fun spread() = experimental()

@OptIn(markerClass = arrayOf(Experiments::class))
fun named() = experimental()

fun main() { println(spread() + named()) }`;
  expect(executeProgram('kotlin', source)).toMatchObject({ kind: 'executed', stdout: '6\n' });
});

test('validates the elements of named Kotlin varargs passed to annotation array factories', () => {
  const definitions = `annotation class Values(val numbers: IntArray, val words: Array<String>)
fun number() = 2
fun word() = "b"`;
  const source = `${definitions}
@Values(intArrayOf(elements = intArrayOf(1, 2)), arrayOf(elements = arrayOf("a", "b")))
fun main() { println("ran") }`;
  expect(executeProgram('kotlin', source)).toMatchObject({ kind: 'executed', stdout: 'ran\n' });
  for (const invalid of [source.replace('1, 2', '1, number()'), source.replace('"a", "b"', '"a", word()')]) {
    expect(executeProgram('kotlin', invalid)).toMatchObject({ kind: 'compileError' });
  }
});

test.each([
  'elements = arrayOf(A::class), elements = arrayOf(B::class)',
  'A::class, elements = arrayOf(B::class)',
  'elements = arrayOf(A::class), B::class',
])('rejects multiple Kotlin annotation array bindings with %s', (args) => {
  const source = `@RequiresOptIn annotation class A
@RequiresOptIn annotation class B
@OptIn(markerClass = arrayOf(${args})) fun main() { println("ran") }`;
  expect(executeProgram('kotlin', source)).toMatchObject({ kind: 'compileError' });
});

test.each([
  '@Target(AnnotationTarget.FUNCTION) annotation class Note(val x: Int)\n@Note(ExperimentalExtendedContracts::class)',
  '@OptIn(*arrayOf<Int>(ExperimentalExtendedContracts::class))',
])('checks the parameter type of an undeclared Kotlin library marker in %s', (annotation) => {
  const source = `import kotlin.contracts.ExperimentalExtendedContracts\n${annotation}\nfun main() {}`;
  expect(executeProgram('kotlin', source)).toMatchObject({ kind: 'compileError' });
});

test.each([
  'context(prefix: String)\nval title: String get() = prefix\nfun main() {}',
  'context(a: String) fun greet() = a\nfun main() {}',
  'fun title(block: context(String) () -> String) {}\nfun main() {}',
  'fun main() { println(contextOf<String>()) }',
])('reports Kotlin context syntax and context-only APIs as unavailable in %s', (source) => {
  const result = executeProgram('kotlin', source);
  expect(result).toMatchObject({
    kind: 'compileError',
    diagnostics: [expect.objectContaining({ message: expect.stringContaining('この採点環境では使えません') })],
  });
});

test('reuses Kotlin property initializers containing local classes and delegates with captured state', () => {
  const source = `import kotlin.reflect.KProperty
interface Readable { fun read(): Int }
private val create = { class Local(val value: Int); Local(4) }

class Holder(input: Int) {
    val values = listOf(input, input + 1).map { n -> object : Readable { override fun read() = n } }
    val later by lazy { object : Readable { override fun read() = values[0].read() } }
    val direct: Int by object {
        operator fun getValue(holder: Holder, property: KProperty<*>): Int = input
    }
}

fun main() {
    val holder = Holder(3)
    println(holder.values.map { it.read() })
    println(holder.later.read() + holder.direct + create().value)
}`;
  expect(executeProgram('kotlin', source)).toMatchObject({ kind: 'executed', stdout: '[3, 4]\n10\n' });
});

test('preserves definite assignment across an inferred Kotlin property initializer', () => {
  const source = `class Holder(flag: Boolean) {
    val before: Int
    init { before = 3 }
    val after: Int
    val field = if (flag) { after = before + 1; after } else { after = before; after }
    init { println(after) }
}
fun main() { println(Holder(true).field) }`;
  expect(executeProgram('kotlin', source)).toMatchObject({ kind: 'executed', stdout: '4\n4\n' });
});

test.each([
  'val first = second\nval second: Int = 3',
  'val earlier: Int\ninit { earlier = 1 }\nval repeated = if (true) { earlier = 2; 1 } else 0',
])('keeps initializer order checks for inferred Kotlin properties in %s', (members) => {
  const source = `class Order {\n${members}\n}\nfun main() {}`;
  expect(executeProgram('kotlin', source)).toMatchObject({ kind: 'compileError' });
});

test('compiles a Kotlin common source against JVM implementations in their packages and class scopes', () => {
  const source = `import sample.*
fun main() { println(common()) }`;
  const common = `package sample
import kotlin.String as Text
expect fun <T> pair(value: T): Pair<Text, T>
expect val platform: Text
expect class Box<T>(nominal: T) { fun value(): T }
expect class Token
fun common() = platform + pair(Box(3).value()).second`;
  const jvm = `package sample
actual fun <T> pair(value: T) = Pair("JVM", value)
actual val platform = "jvm-"
actual class Box<T> actual constructor(private val nominal: T) { actual fun value(): T = nominal }
class JvmToken
actual typealias Token = JvmToken`;
  const result = executeProgram('kotlin', source, { kotlinSources: { common: [common], jvm: [jvm] } });
  expect(result).toMatchObject({ kind: 'executed', stdout: 'jvm-3\n' });
});

test('uses Kotlin common inline functions with suspending lambdas from JVM source', () => {
  const common = `inline fun twice(block: () -> Unit) { block(); block() }
inline fun <T> evaluate(block: () -> T): T = block()`;
  const source = `suspend fun emit() { println("hello") }
suspend fun label() = "world"
suspend fun main() {
    twice { emit() }
    println(evaluate { label() })
}`;
  expect(executeProgram('kotlin', source, { kotlinSources: { common: [common] } })).toMatchObject({
    kind: 'executed',
    stdout: 'hello\nhello\nworld\n',
  });
});

test('applies annotations on Kotlin expect declarations in their common source', () => {
  const deprecated = '@Deprecated("Use new", level = DeprecationLevel.ERROR)';
  const expected = 'expect fun old(): Int';
  const actual = 'actual fun old(): Int = 1';
  const commonCall = 'fun readOld() = old()';
  const jvmCall = 'fun main() { println(old()) }';
  const sharedCall = 'fun main() { println(readOld()) }';
  const execute = (common: string, jvm = `${actual}\n${jvmCall}`): ReturnType<typeof executeProgram> =>
    executeProgram('kotlin', jvm, { kotlinSources: { common: [common] } });
  expect(execute(`${deprecated}\n${expected}\n${commonCall}`, `${actual}\n${sharedCall}`)).toMatchObject({
    kind: 'compileError',
  });
  expect(execute(`${deprecated}\n${expected}`)).toMatchObject({
    kind: 'executed',
    stdout: '1\n',
  });
  expect(execute(`${expected}\n${commonCall}`, `${deprecated}\n${actual}\n${sharedCall}`)).toMatchObject({
    kind: 'executed',
    stdout: '1\n',
  });
  expect(execute(`@Missing\n${expected}`)).toMatchObject({ kind: 'compileError' });
  expect(
    execute(`${deprecated}\nexpect class Old\nfun takesOld(value: Old) = Unit`, 'actual class Old\nfun main() {}')
  ).toMatchObject({ kind: 'compileError' });
});

test('checks nonlocal returns against the common Kotlin inline parameter declaration', () => {
  const common = `expect inline fun one(crossinline f: () -> Unit)
fun sample(): Int { one { return 2 }; return 1 }`;
  const actual = `actual inline fun one(f: () -> Unit) { f() }
fun main() { println(sample()) }`;
  const run = (source: string): ReturnType<typeof executeProgram> =>
    executeProgram('kotlin', actual, { kotlinSources: { common: [source] } });
  expect(run(common)).toMatchObject({ kind: 'compileError' });
  expect(run(common.replace('crossinline ', ''))).toMatchObject({ kind: 'executed', stdout: '2\n' });
});

test.each([
  ['operator', 'plus', 'Child() + 2'],
  ['infix', 'add', 'Child() add 2'],
])('matches Kotlin expect functions against inherited %s modifiers', (modifier, name, call) => {
  const common = `open class Base { open ${modifier} fun ${name}(n: Int): Int = n }
expect class Child : Base { override ${modifier} fun ${name}(n: Int): Int }`;
  const actual = `actual class Child : Base() { actual override fun ${name}(n: Int): Int = n + 1 }`;
  expect(
    executeProgram('kotlin', `${actual}\nfun main() { println(${call}) }`, { kotlinSources: { common: [common] } })
  ).toMatchObject({
    kind: 'executed',
    stdout: '3\n',
  });
  expect(
    executeProgram('kotlin', `${actual}\nfun main() {}`, {
      kotlinSources: { common: [common.replace(`open ${modifier} fun`, 'open fun')] },
    })
  ).toMatchObject({ kind: 'compileError' });
});

test.each([
  ['operator', 'plus', 'x + 3'],
  ['infix', 'add', 'x add 3'],
])('inherits %s modifiers through Kotlin common override chains', (modifier, name, call) => {
  const common = `open class Base { open ${modifier} fun ${name}(n: Int): Int = n }
open class Middle : Base() { override fun ${name}(n: Int): Int = n }
expect class C : Middle { override fun ${name}(n: Int): Int }
fun use(x: C) = ${call}`;
  const jvm = `actual class C : Middle() { actual override fun ${name}(n: Int): Int = n + 1 }
fun main() { println(use(C())) }`;
  expect(executeProgram('kotlin', jvm, { kotlinSources: { common: [common] } })).toMatchObject({
    kind: 'executed',
    stdout: '4\n',
  });
  const commonWithoutModifier = common.replace(`open ${modifier} fun`, 'open fun');
  const jvmWithModifier = jvm.replace('actual override fun', `actual override ${modifier} fun`);
  expect(
    executeProgram('kotlin', jvmWithModifier, { kotlinSources: { common: [commonWithoutModifier] } })
  ).toMatchObject({
    kind: 'compileError',
  });
});

test('applies Kotlin enum entry annotation effects in the declaration source set', () => {
  const expected = `@RequiresOptIn annotation class Experimental
expect enum class Legacy {
    @Deprecated("Use NEW", level = DeprecationLevel.ERROR) OLD,
    @Experimental BETA,
    NEW
}`;
  const actual = 'actual enum class Legacy { OLD, BETA, NEW }';
  for (const name of ['OLD', 'BETA']) {
    const common = `import Legacy.${name}\n${expected}\nfun read() = ${name}`;
    const jvm = `${actual}\nfun main() { println(read()) }`;
    expect(executeProgram('kotlin', jvm, { kotlinSources: { common: [common] } })).toMatchObject({
      kind: 'compileError',
    });
  }
  const common = `${expected}\n@OptIn(Experimental::class) fun read() = Legacy.BETA`;
  const jvm = `${actual}\nfun main() { println(Legacy.OLD); println(read()) }`;
  expect(executeProgram('kotlin', jvm, { kotlinSources: { common: [common] } })).toMatchObject({
    kind: 'executed',
    stdout: 'OLD\nBETA\n',
  });
});

test('accepts a Kotlin Suppress annotation on type parameters', () => {
  const source = `class Box<@Suppress("UNUSED") T>(val value: T)
fun <@Suppress("UNUSED") T> box(value: T) = Box(value)
fun main() { println(box(1).value) }`;
  expect(executeProgram('kotlin', source)).toMatchObject({ kind: 'executed', stdout: '1\n' });
});

test('validates every entry in a bracketed Kotlin use-site annotation group', () => {
  const source = `@Target(AnnotationTarget.FIELD) annotation class Mark
@Target(AnnotationTarget.FIELD) annotation class Extra(val value: Int)
class Member(@field:[Mark Extra(3)] val id: Int)
fun main() { println(Member(2).id) }`;
  expect(executeProgram('kotlin', source)).toMatchObject({ kind: 'executed', stdout: '2\n' });
  for (const entry of ['Missing', 'Mark', 'Extra("wrong")']) {
    expect(executeProgram('kotlin', source.replace('Extra(3)', entry))).toMatchObject({ kind: 'compileError' });
  }
});

test('checks Kotlin field annotation targets against the actual property storage', () => {
  const target = '@Target(AnnotationTarget.FIELD) annotation class Flag';
  const stored = `${target}
class Holder(@field:Flag val count: Int) {
    @field:Flag val physical = 3
    @field:Flag val custom = 4
        get() = field
    @delegate:Flag val computed by lazy { 5 }
}
fun main() { val holder = Holder(2); println(holder.count + holder.physical + holder.custom + holder.computed) }`;
  expect(executeProgram('kotlin', stored)).toMatchObject({ kind: 'executed', stdout: '14\n' });
  for (const declaration of [
    '@field:Flag val result: Int get() = 4',
    '@field:Flag val result: Int by lazy { 4 }',
    '@Flag val result: Int get() = 4',
  ]) {
    const source = `${target}\n${declaration}\nfun main() { println(result) }`;
    expect(executeProgram('kotlin', source)).toMatchObject({ kind: 'compileError' });
  }
});

test.each([
  ['DslMarker', '@DslMarker annotation class Domain'],
  ['JvmName', 'import kotlin.jvm.JvmName as Renamed\n@Renamed("renamed") fun learner() = 1'],
  ['JvmField', '@field:kotlin.jvm.JvmField val learner: Int get() = 1'],
  ['JvmOverloads', 'class Learner @JvmOverloads constructor(val n: Int = 0)'],
  ['JvmRecord', 'import kotlin.jvm.JvmRecord as Record\n@Record data class Learner(val value: Int)'],
  [
    'SubclassOptInRequired',
    '@RequiresOptIn annotation class Experimental\n@SubclassOptInRequired(Experimental::class) open class Learner',
  ],
])('reports a resolved Kotlin @%s annotation as unavailable', (name, declarations) => {
  const source = `${declarations}\nfun main() {}`;
  expect(executeProgram('kotlin', source)).toMatchObject({
    kind: 'compileError',
    diagnostics: [
      expect.objectContaining({ message: expect.stringContaining(`@${name} は、この採点環境では使えません。`) }),
    ],
  });
});

test('resolves user annotations with the same name as unavailable Kotlin annotations', () => {
  const source = `annotation class JvmName(val value: String)
@JvmName("learner") fun answer() = 1
fun main() { println(answer()) }`;
  expect(executeProgram('kotlin', source)).toMatchObject({ kind: 'executed', stdout: '1\n' });
});

test('checks Kotlin lambda and loop binding annotations at their declaration sites', () => {
  const definitions = `@Target(AnnotationTarget.VALUE_PARAMETER) annotation class Parameter
@Target(AnnotationTarget.LOCAL_VARIABLE) annotation class Local`;
  const source = `${definitions}
fun main() {
    for (@Parameter x in listOf(1)) println(x)
    for ((@Local x, y) in listOf(2 to 3)) println(x + y)
    println(listOf(3 to 4).map { (@Local x, y) -> x + y })
}`;
  expect(executeProgram('kotlin', source)).toMatchObject({ kind: 'executed', stdout: '1\n5\n[7]\n' });
  for (const invalid of [
    'for (@Local x in listOf(1)) println(x)',
    'for ((@Parameter x, y) in listOf(2 to 3)) println(x + y)',
    'println(listOf(1).map { @Local x -> x })',
    'listOf(1).forEach { @Parameter x -> println(x) }',
  ]) {
    expect(executeProgram('kotlin', `${definitions}\nfun main() { ${invalid} }`)).toMatchObject({
      kind: 'compileError',
    });
  }
});

test.each(['inline', 'private', 'const'])('rejects %s on a local Kotlin destructuring declaration', (modifier) => {
  const source = `fun main() { ${modifier} val (a, b) = Pair(1, 2); println(a + b) }`;
  expect(executeProgram('kotlin', source)).toMatchObject({ kind: 'compileError' });
});

test('requires a written result type for direct returns from Kotlin anonymous expression bodies', () => {
  const source = `fun main() {
    val f = fun() = if (true) return 1 else 2
    println(f())
}`;
  expect(executeProgram('kotlin', source)).toMatchObject({ kind: 'compileError' });
  expect(executeProgram('kotlin', source.replace('fun() =', 'fun(): Int ='))).toMatchObject({
    kind: 'executed',
    stdout: '1\n',
  });
});

test('rejects inline-only modifiers on Kotlin anonymous function parameters', () => {
  for (const modifier of ['noinline', 'crossinline']) {
    const source = `fun main() {
    val apply = fun(${modifier} action: () -> Unit) { action() }
    apply { println("unexpected") }
}`;
    expect(executeProgram('kotlin', source)).toMatchObject({ kind: 'compileError' });
  }
});

test('allows one scalar vararg modifier on a Kotlin anonymous function', () => {
  const source = `fun main() {
    val add = fun(vararg a: Int, b: Int) { println(a + b) }
    add(7, 8)
}`;
  expect(executeProgram('kotlin', source)).toMatchObject({ kind: 'executed', stdout: '15\n' });
  expect(executeProgram('kotlin', source.replace('b: Int', 'vararg b: Int'))).toMatchObject({ kind: 'compileError' });
});

test('validates annotations on Kotlin anonymous function parameters', () => {
  const source = `@Target(AnnotationTarget.VALUE_PARAMETER) annotation class Mark
fun main() {
    val f = fun(@Mark x: Int) = x + 1
    println(f(2))
}`;
  expect(executeProgram('kotlin', source)).toMatchObject({ kind: 'executed', stdout: '3\n' });
  expect(executeProgram('kotlin', source.replace('@Mark x', '@Missing x'))).toMatchObject({ kind: 'compileError' });
  expect(executeProgram('kotlin', source.replace('VALUE_PARAMETER', 'CLASS'))).toMatchObject({ kind: 'compileError' });
});

test.each([
  ['package sample', 'hidden()'],
  ['package sample', 'secret'],
  ['package sample', 'Hidden()'],
  ['', 'sample.hidden()'],
  ['import sample.hidden as other', 'other()'],
])('keeps Kotlin file-private declarations in their declaring file: %s %s', (header, expression) => {
  const jvm = 'package sample\nprivate fun hidden() = 1\nprivate val secret = 2\nprivate class Hidden';
  const input = { kotlinSources: { common: [], jvm: [jvm] } };
  expect(executeProgram('kotlin', `${header}\nfun main() { println(${expression}) }`, input)).toMatchObject({
    kind: 'compileError',
  });
});

test('lets different Kotlin files declare and use their own private functions', () => {
  const source = 'package sample\nprivate fun hidden() = 1\nfun main() { println(hidden() + value()) }';
  const jvm = 'package sample\nprivate fun hidden() = 2\nfun value() = hidden()';
  const input = { kotlinSources: { common: [], jvm: [jvm] } };
  expect(executeProgram('kotlin', source, input)).toMatchObject({ kind: 'executed', stdout: '3\n' });
});

test('selects the Kotlin main function from the primary file before additional files', () => {
  const source = 'package sample\nfun main() { println("primary") }';
  for (const parameters of ['', 'args: Array<String>']) {
    const jvm = [`package sample\nfun main(${parameters}) { println("additional") }`];
    expect(executeProgram('kotlin', source, { kotlinSources: { common: [], jvm } })).toMatchObject({
      kind: 'executed',
      stdout: 'primary\n',
    });
    expect(executeProgram('kotlin', 'package sample', { kotlinSources: { common: [], jvm } })).toMatchObject({
      kind: 'executed',
      stdout: 'additional\n',
    });
  }
  const conflicting = { kotlinSources: { common: [], jvm: ['package sample\nfun main() = 2'] } };
  expect(executeProgram('kotlin', 'package sample\nfun main() = 1', conflicting)).toMatchObject({
    kind: 'compileError',
  });
});

test.each(['class', 'interface'])('allows direct Kotlin sealed %s cases only in its package', (kind) => {
  const source = `package model\nsealed ${kind} Shape\nfun main() { println("ran") }`;
  const child = `class Circle : Shape${kind === 'class' ? '()' : ''}`;
  const jvm = [`package model\n${child}`];
  expect(executeProgram('kotlin', source, { kotlinSources: { common: [], jvm } })).toMatchObject({
    kind: 'executed',
    stdout: 'ran\n',
  });
  expect(
    executeProgram('kotlin', source, {
      kotlinSources: { common: [], jvm: [`package extra\nimport model.Shape\n${child}`] },
    })
  ).toMatchObject({ kind: 'compileError' });
  expect(executeProgram('kotlin', `sealed ${kind} Shape\nfun main() { ${child}; println(Circle()) }`)).toMatchObject({
    kind: 'compileError',
  });
});

test('keeps ordinary Kotlin sealed subclasses in the declaring source set', () => {
  const source = `package shapes\nobject Square : Shape\nfun main() { println(Square is Shape) }`;
  const common = ['package shapes\nsealed interface Shape\nobject Circle : Shape'];
  expect(executeProgram('kotlin', source, { kotlinSources: { common } })).toMatchObject({ kind: 'compileError' });
  const expected = ['package shapes\nexpect sealed interface Shape\nobject Circle : Shape'];
  const actual = source.replace('object Square', 'actual sealed interface Shape\nobject Square');
  expect(executeProgram('kotlin', actual, { kotlinSources: { common: expected } })).toMatchObject({
    kind: 'executed',
    stdout: 'true\n',
  });
});

test.each(['import Owner.Status.READY', 'import Owner.Status.*'])(
  'checks visibility of the Kotlin enum owning an imported entry through %s',
  (import_) => {
    const source = `${import_}
class Owner { enum class Status { READY } }
fun main() { println(READY) }`;
    expect(executeProgram('kotlin', source)).toMatchObject({ kind: 'executed', stdout: 'READY\n' });
    expect(executeProgram('kotlin', source.replace('enum class', 'private enum class'))).toMatchObject({
      kind: 'compileError',
    });
    const inside = `${import_}
class Owner {
    private enum class Status { READY }
    fun status() = READY.name
}
fun main() { println(Owner().status()) }`;
    expect(executeProgram('kotlin', inside)).toMatchObject({ kind: 'executed', stdout: 'READY\n' });
  }
);

test('rejects ambiguous imported Kotlin classifiers and keeps repeated and nearer imports', () => {
  const input = {
    kotlinSources: {
      common: [],
      jvm: [
        'package a\nclass Item { override fun toString() = "a" }',
        'package b\nclass Item { override fun toString() = "b" }',
      ],
    },
  };
  for (const imports of ['import a.*\nimport b.*', 'import a.Item\nimport b.Item', 'import a.Item\nimport a.Item']) {
    expect(executeProgram('kotlin', `${imports}\nfun main() { println(Item()) }`, input)).toMatchObject({
      kind: 'compileError',
    });
  }
  const aliases = 'import a.Item as Chosen\nimport b.Item as Chosen';
  expect(executeProgram('kotlin', `${aliases}\nfun main() {}`, input)).toMatchObject({ kind: 'compileError' });
  const explicit = 'import a.*\nimport a.*\nimport b.*\nimport b.Item';
  expect(executeProgram('kotlin', `${explicit}\nfun main() { println(Item()) }`, input)).toMatchObject({
    kind: 'executed',
    stdout: 'b\n',
  });
});

test('checks wildcard ambiguity across Kotlin classes and type aliases', () => {
  const source = 'import a.*\nimport b.*\nfun show(x: Item) = println(x)\nfun main() {}';
  for (const first of ['class Item', 'typealias Item = String']) {
    const input = { kotlinSources: { common: [], jvm: [`package a\n${first}`, 'package b\ntypealias Item = Int'] } };
    expect(executeProgram('kotlin', source, input)).toMatchObject({ kind: 'compileError' });
  }
});

test('prioritizes explicit Kotlin enum entry imports and rejects same-level ambiguity', () => {
  const declarations = `enum class A { X }
enum class B { X }
fun main() { println(X::class.simpleName) }`;
  for (const imports of ['import A.X\nimport B.*', 'import B.*\nimport A.X\nimport A.X']) {
    expect(executeProgram('kotlin', `${imports}\n${declarations}`)).toMatchObject({ kind: 'executed', stdout: 'A\n' });
  }
  for (const imports of ['import A.X\nimport B.X', 'import A.*\nimport B.*']) {
    expect(executeProgram('kotlin', `${imports}\n${declarations}`)).toMatchObject({ kind: 'compileError' });
  }
});

test('skips hidden Kotlin enum entries before choosing between explicit and wildcard imports', () => {
  const entry = '@Deprecated("old", level = DeprecationLevel.HIDDEN) X';
  const platform = `actual enum class Old { X }
fun main() { println(selected()) }`;
  for (const oldImport of ['Old.X', 'Old.*']) {
    const imports = `import ${oldImport}\nimport Current.*`;
    const selection = `enum class Current { X; override fun toString() = "current" }
fun selected() = X`;
    const common = `${imports}\nexpect enum class Old { ${entry} }\n${selection}`;
    const jvm = `${imports}\nenum class Old { ${entry} }\n${selection}\nfun main() { println(selected()) }`;
    const expected = { kind: 'executed', stdout: 'current\n' };
    expect(executeProgram('kotlin', jvm)).toMatchObject(expected);
    expect(executeProgram('kotlin', platform, { kotlinSources: { common: [common] } })).toMatchObject(expected);
  }
});

test('rejects defaults written on Kotlin actual functions and constructors', () => {
  const common = `expect fun platform(name: String): String
expect class Item(value: Int)`;
  const jvm = `actual fun platform(name: String) = name
actual class Item actual constructor(value: Int)
fun ordinary(value: Int = 7) = value
fun main() { Item(1); println(platform("ok")); println(ordinary()) }`;
  const input = { kotlinSources: { common: [common] } };
  expect(executeProgram('kotlin', jvm, input)).toMatchObject({ kind: 'executed', stdout: 'ok\n7\n' });
  for (const [before, after] of [
    ['name: String', 'name: String = "default"'],
    ['value: Int)', 'value: Int = 0)'],
  ]) {
    expect(executeProgram('kotlin', jvm.replace(before, after), input)).toMatchObject({ kind: 'compileError' });
  }
});

test('allows a visible import to replace a hidden entry inside an enclosing Kotlin enum', () => {
  const source = `import Visible.*
enum class Visible { X; override fun toString() = "visible" }
enum class Old {
    @Deprecated("old", level = DeprecationLevel.HIDDEN) X;
    class Reader { fun read() = X }
}
fun main() { println(Old.Reader().read()) }`;
  expect(executeProgram('kotlin', source)).toMatchObject({ kind: 'executed', stdout: 'visible\n' });
});

test('uses common Kotlin contracts for qualified object and companion assignments', () => {
  const common = `package demo
expect object Settings { var shared: Int }
expect class Config { companion object { var shared: Int } }
fun update() { ASSIGNMENT }`;
  const jvm = `package demo
actual object Settings { var secret = 0; actual var shared = 0 }
actual class Config { actual companion object { var secret = 0; actual var shared = 0 } }
fun main() { update(); println(Settings.shared); println(Config.shared) }`;
  const run = (assignment: string): ReturnType<typeof executeProgram> =>
    executeProgram('kotlin', jvm, { kotlinSources: { common: [common.replace('ASSIGNMENT', assignment)] } });
  expect(run('demo.Settings.shared = 3; Config.shared += 4')).toMatchObject({ kind: 'executed', stdout: '3\n4\n' });
  for (const assignment of ['demo.Settings.secret = 3', 'Config.secret += 4']) {
    expect(run(assignment)).toMatchObject({ kind: 'compileError' });
  }
});

test('resolves Kotlin nested annotations through package scope and classifier imports', () => {
  const source = `package sample
import sample.Markers as Alias
class Markers { annotation class Mark }
@sample.Markers.Mark fun first() = 1
@Alias.Mark fun second() = 2
fun main() { println(first() + second()) }`;
  expect(executeProgram('kotlin', source)).toMatchObject({ kind: 'executed', stdout: '3\n' });
});

test('checks duplicate Kotlin annotations on the elements selected by default targeting', () => {
  const source = `@Target(AnnotationTarget.VALUE_PARAMETER, AnnotationTarget.PROPERTY, AnnotationTarget.FIELD)
annotation class Tag
class Sample(@Tag @field:Tag val value: Int)
fun main() { println(Sample(42).value) }`;
  expect(executeProgram('kotlin', source)).toMatchObject({ kind: 'executed', stdout: '42\n' });
  for (const target of ['param', 'property']) {
    expect(executeProgram('kotlin', source.replace('@field:', `@${target}:`))).toMatchObject({ kind: 'compileError' });
  }
  const fieldOnly = `@Target(AnnotationTarget.FIELD)
annotation class Tag
class Sample { @Tag @field:Tag val value: Int = 42 }
fun main() { println(Sample().value) }`;
  expect(executeProgram('kotlin', fieldOnly)).toMatchObject({ kind: 'compileError' });
  expect(executeProgram('kotlin', fieldOnly.replace('annotation class', '@Repeatable annotation class'))).toMatchObject(
    {
      kind: 'executed',
      stdout: '42\n',
    }
  );
});

test('checks Kotlin accessor annotations alongside property use-site annotations', () => {
  const header = `@Target(AnnotationTarget.PROPERTY_GETTER, AnnotationTarget.PROPERTY_SETTER, AnnotationTarget.VALUE_PARAMETER)
annotation class Tag`;
  for (const property of [
    '@get:Tag val value: Int @Tag get() = 1',
    '@set:Tag var value: Int = 1; @Tag set',
    '@setparam:Tag var value: Int = 1; set(@Tag v) { field = v }',
  ]) {
    const source = `${header}\nclass C { ${property} }\nfun main() { println(C().value) }`;
    expect(executeProgram('kotlin', source)).toMatchObject({ kind: 'compileError' });
  }
  const distinct = `${header}
class C { @get:Tag var value: Int = 1; @Tag set }
fun main() { println(C().value) }`;
  expect(executeProgram('kotlin', distinct)).toMatchObject({ kind: 'executed', stdout: '1\n' });
});

test('checks JvmStatic on Kotlin object overrides, including property accessors', () => {
  const functionOverride = `import kotlin.jvm.JvmStatic as Static
interface Resettable { fun reset() }
object Counter : Resettable { @Static override fun reset() { println("reset") } }
fun main() { Counter.reset() }`;
  const propertyOverride = `interface Resettable { var count: Int }
object Counter : Resettable { @set:JvmStatic override var count = 4 }
fun main() { println(Counter.count) }`;
  for (const source of [functionOverride, propertyOverride, propertyOverride.replace('@set:', '@')]) {
    expect(executeProgram('kotlin', source)).toMatchObject({ kind: 'compileError' });
  }
  const companion = functionOverride
    .replace('object Counter :', 'class Counter { companion object :')
    .replace('\nfun main()', ' }\nfun main()');
  expect(executeProgram('kotlin', companion)).toMatchObject({ kind: 'executed', stdout: 'reset\n' });
});

test('ignores inaccessible Kotlin nested classifiers when resolving class wildcard imports', () => {
  const source = `import A.*
import B.*
class A {
    private class Item { override fun toString() = "private" }
    fun own(): String = Item().toString()
}
class B { class Item { override fun toString() = "visible" } }
fun main() {
    println(Item())
    println(A().own())
}`;
  expect(executeProgram('kotlin', source)).toMatchObject({ kind: 'executed', stdout: 'visible\nprivate\n' });
  expect(executeProgram('kotlin', source.replace('private class Item', 'class Item'))).toMatchObject({
    kind: 'compileError',
  });
});

test('rejects Kotlin data class primary constructor varargs', () => {
  const source = `class Bag(vararg val items: Int)
fun main() { println(Bag(1, 2).items.toList()) }`;
  expect(executeProgram('kotlin', source)).toMatchObject({ kind: 'executed', stdout: '[1, 2]\n' });
  expect(executeProgram('kotlin', `data ${source}`)).toMatchObject({ kind: 'compileError' });
  expect(executeProgram('kotlin', `data ${source.replace('vararg val', 'vararg var')}`)).toMatchObject({
    kind: 'compileError',
  });
});

test('honors Kotlin data class copy visibility annotations by their resolved symbol', () => {
  const declaration = `data class C private constructor(val x: Int) {
    companion object { fun make() = C(1) }
    fun copyInside() = copy(x = 3)
}`;
  const outside = `${declaration}\nfun main() { println(C.make().copy(x = 2)) }`;
  const inside = `${declaration}\nfun main() { println(C.make().copyInside()) }`;
  const imported = 'import kotlin.ConsistentCopyVisibility as Consistent\n@Consistent\n';
  expect(executeProgram('kotlin', imported + outside)).toMatchObject({ kind: 'compileError' });
  expect(executeProgram('kotlin', imported + inside)).toMatchObject({ kind: 'executed', stdout: 'C(x=3)\n' });
  expect(executeProgram('kotlin', '@ExposedCopyVisibility\n' + outside)).toMatchObject({
    kind: 'executed',
    stdout: 'C(x=2)\n',
  });
  for (const invalid of [
    '@ConsistentCopyVisibility class C\nfun main() {}',
    '@ExposedCopyVisibility class C\nfun main() {}',
    '@ConsistentCopyVisibility @ExposedCopyVisibility\n' + outside,
  ]) {
    expect(executeProgram('kotlin', invalid)).toMatchObject({ kind: 'compileError' });
  }
});

test('resolves Kotlin type and binding annotations in the scope where they are written', () => {
  const source = `@Target(AnnotationTarget.CLASS) annotation class Note
class Demo {
    @Target(AnnotationTarget.TYPE, AnnotationTarget.VALUE_PARAMETER, AnnotationTarget.LOCAL_VARIABLE)
    annotation class Note
    fun show() {
        val x: @Note Int = 1
        val next: @Note () -> Int = { x + 1 }
        for (@Note n in listOf(next())) println(n)
        try { throw IllegalArgumentException("caught") }
        catch (@Note error: IllegalArgumentException) { println(error.message) }
        println(when (@Note val n = x) { 1 -> n; else -> 0 })
    }
}
fun main() { Demo().show() }`;
  expect(executeProgram('kotlin', source)).toMatchObject({ kind: 'executed', stdout: '2\ncaught\n1\n' });
});

test.each([
  ['Mark', 'annotation class Mark'],
  ['Middle.Mark', 'class Middle { annotation class Mark }'],
])('looks past inaccessible Kotlin annotation qualifier Markers.%s', (path, declaration) => {
  const owner = `class Owner {
    class Markers { private ${declaration} }
    @Markers.${path} fun marked() = 1
}
fun main() { println(Owner().marked()) }`;
  const source = `package sample
class Markers { ${declaration} }
${owner}`;
  expect(executeProgram('kotlin', source)).toMatchObject({ kind: 'executed', stdout: '1\n' });
  expect(executeProgram('kotlin', owner)).toMatchObject({
    kind: 'compileError',
    diagnostics: [expect.objectContaining({ message: expect.stringContaining('private') })],
  });
});

test('looks past an inaccessible Kotlin annotation to an imported classifier alias', () => {
  const source = `package sample
import sample.Markers as Alias
class Markers { annotation class Mark }
class Owner {
    class Alias { private annotation class Mark }
    @Alias.Mark fun marked() = 2
}
fun main() { println(Owner().marked()) }`;
  expect(executeProgram('kotlin', source)).toMatchObject({ kind: 'executed', stdout: '2\n' });
});

test('looks up a complete Kotlin annotation qualifier before choosing its classifier', () => {
  const source = `package sample
class Markers { annotation class Mark }
class Owner {
    class sample
    class Markers

    @sample.Markers.Mark fun fullyQualified() = 1
    @Markers.Mark fun relative() = 2
}
fun main() { val owner = Owner(); println(owner.fullyQualified() + owner.relative()) }`;
  expect(executeProgram('kotlin', source)).toMatchObject({ kind: 'executed', stdout: '3\n' });
});

test('places Kotlin functional-interface constructors after applicable local functions', () => {
  const source = `fun interface Task { fun value(): Int }
fun fallback(): Int {
    fun Task(value: Int): String = "other " + value
    return Task { 5 }.value()
}
fun main() {
    fun Task(block: () -> Int): String = "local " + block()
    println(Task { 3 })
    println(fallback())
}`;
  expect(executeProgram('kotlin', source)).toMatchObject({ kind: 'executed', stdout: 'local 3\n5\n' });
});

test.each([
  ['fun Job(value: Any)', true],
  ['fun <T> Job(value: T)', true],
  ['fun Job(value: () -> Int)', false],
])('compares a Kotlin SAM constructor against the same-scope overload %s', (declaration, usesSam) => {
  const source = `fun interface Job { fun run(): Int }
${declaration}: String = "function"
fun main() { val result: Any = Job { 3 }; println(result is Job) }`;
  expect(executeProgram('kotlin', source)).toMatchObject({ kind: 'executed', stdout: `${usesSam}\n` });
});

test('calls Kotlin singleton invoke operators through simple, package and nested names', () => {
  const source = `package sample
object Square { operator fun invoke(value: Int) = value * value }
object Extension
operator fun Extension.invoke(value: Int) = value * 2
class Container { object Cube { operator fun invoke(value: Int) = value * value * value } }
fun main() {
    println(Square(4))
    println(sample.Square(5))
    println(Container.Cube(2))
    println(Extension(3))
}`;
  expect(executeProgram('kotlin', source)).toMatchObject({ kind: 'executed', stdout: '16\n25\n8\n6\n' });
});

test('reports nested Kotlin type aliases as unavailable', () => {
  const source = 'class Owner { typealias Hidden = String }\nfun main() {}';
  expect(executeProgram('kotlin', source)).toMatchObject({
    kind: 'compileError',
    diagnostics: [
      expect.objectContaining({ message: 'クラス内の型の別名（typealias）は、この採点環境では使えません。' }),
    ],
  });
});

test('calls matching Kotlin local functions even when their names also denote nonconstructible types', () => {
  const source = `interface Task
abstract class Job
enum class Token { NONE }
fun main() {
    fun Task() = 42
    fun Job() = 43
    fun Token() = 44
    println(Task())
    println(Job())
    println(Token())
}`;
  expect(executeProgram('kotlin', source)).toMatchObject({ kind: 'executed', stdout: '42\n43\n44\n' });
  expect(executeProgram('kotlin', source.replace('    fun Task() = 42\n', ''))).toMatchObject({
    kind: 'compileError',
    diagnostics: [expect.objectContaining({ message: expect.stringContaining('インターフェース') })],
  });
});

test('requires a value receiver in Kotlin safe navigation', () => {
  const declarations = `package school.exercise
class Outer { class Item(val n: Int) }
var number = 7
object Singleton { fun value() = 4 }
class Holder { companion object { var value = 2 } }
`;
  for (const body of [
    'println(Outer?.Item(3)?.n)',
    'println(school.exercise?.number)',
    'school.exercise?.number = 9',
  ]) {
    expect(executeProgram('kotlin', `${declarations}fun main() { ${body} }`).kind).toBe('compileError');
  }
  const valid = `${declarations}fun main() {
    Holder?.value = 5
    println(Outer.Item(3).n)
    println(school.exercise.number)
    println(Singleton?.value())
    println(Holder?.value)
}`;
  expect(executeProgram('kotlin', valid)).toMatchObject({ kind: 'executed', stdout: '3\n7\n4\n5\n' });
});

test('resolves qualified Kotlin companion invoke before an outer factory', () => {
  const source = `class Names {
    class Tag private constructor(val key: String) {
        companion object { operator fun invoke(key: Int) = "invoke: " + key }
    }
    companion object { fun Tag(key: Any) = "factory: " + key }
}
fun main() {
    println(Names.Tag(42))
    println(Names.Tag("outer"))
}`;
  expect(executeProgram('kotlin', source)).toMatchObject({
    kind: 'executed',
    stdout: 'invoke: 42\nfactory: outer\n',
  });
});

test('enforces Kotlin type alias deprecation and opt-in at use sites', () => {
  const deprecated = `class Box
@Deprecated("old", level = DeprecationLevel.ERROR) typealias Legacy = Box`;
  for (const use of ['val x: Legacy? = null', 'Legacy()', 'println(Legacy::class.simpleName)']) {
    expect(executeProgram('kotlin', `${deprecated}\nfun main() { ${use} }`)).toMatchObject({
      kind: 'compileError',
      diagnostics: [expect.objectContaining({ message: expect.stringContaining('@Deprecated') })],
    });
  }
  const definitions = `@Target(AnnotationTarget.TYPEALIAS) @RequiresOptIn annotation class Experimental
@Experimental typealias Word = String`;
  const main = 'fun main() { val word: Word = "hi"; println(word) }';
  expect(executeProgram('kotlin', `${definitions}\n${main}`)).toMatchObject({ kind: 'compileError' });
  expect(executeProgram('kotlin', `${definitions}\n@OptIn(Experimental::class) ${main}`)).toMatchObject({
    kind: 'executed',
    stdout: 'hi\n',
  });
});

test('checks Kotlin experimental alias types in their declaring and consuming files', () => {
  const file = `@file:OptIn(Experimental::class)
@RequiresOptIn annotation class Experimental
@Experimental class Item
typealias Entry = Item
typealias Entries = List<Item>`;
  const input = { kotlinSources: { common: [], jvm: [file] } };
  const main = 'fun main() { val entry: Entry? = null; println(entry) }';
  expect(executeProgram('kotlin', main, input)).toMatchObject({ kind: 'compileError' });
  expect(executeProgram('kotlin', `@OptIn(Experimental::class) ${main}`, input)).toMatchObject({
    kind: 'executed',
    stdout: 'null\n',
  });
  expect(executeProgram('kotlin', 'fun main() { val entries: Entries? = null }', input)).toMatchObject({
    kind: 'executed',
  });
  expect(
    executeProgram('kotlin', 'fun main() { val entries: Entries = emptyList(); println(entries.size) }', input)
  ).toMatchObject({ kind: 'compileError' });
});

test.each([
  'package other\nactual fun platform(): Int = 2',
  'package sample\nactual fun platform(): String = "wrong"',
  'package sample\nfun platform(): Int = 2',
])('requires a matching Kotlin actual declaration for %s', (implementation) => {
  const common = 'package sample\nexpect fun platform(): Int';
  const input = { kotlinSources: { common: [common], jvm: [implementation] } };
  expect(executeProgram('kotlin', 'fun main() {}', input)).toMatchObject({ kind: 'compileError' });
});

test.each([
  ['expect fun greet(): String', 'private actual fun greet() = "hi"'],
  ['expect val label: String', 'private actual val label = "hi"'],
  ['expect val label: String', 'actual var label = "hi"'],
  ['expect class Marker', 'internal actual class Marker'],
  ['expect open class Marker { open fun get(): Int }', 'actual class Marker { actual fun get() = 1 }'],
  [
    'expect abstract class Marker { abstract fun get(): Int }',
    'actual abstract class Marker { actual open fun get() = 1 }',
  ],
  ['expect interface Marker { fun get(): Int }', 'actual interface Marker { actual fun get() = 1 }'],
  ['expect class Marker { var value: Int }', 'actual class Marker { actual var value = 1; private set }'],
  ['expect class Marker { val value: Int }', 'actual class Marker { actual var value = 1 }'],
  ['expect class Marker()', 'actual class Marker private actual constructor()'],
  [
    'expect class Counter { operator fun plus(amount: Int): Int }',
    'actual class Counter { actual fun plus(amount: Int) = amount }',
  ],
  ['expect class Container { inner class Entry }', 'actual class Container { actual class Entry }'],
])('rejects a Kotlin actual declaration with incompatible attributes for %s', (expected, actual) => {
  const input = { kotlinSources: { common: [expected], jvm: [actual] } };
  expect(executeProgram('kotlin', 'fun main() {}', input)).toMatchObject({ kind: 'compileError' });
});

test('allows a matching Kotlin actual declaration to be public and open', () => {
  const common = 'internal expect class Marker() { fun get(): Int }';
  const jvm = 'actual open class Marker actual constructor() { actual open fun get() = 4 }';
  const input = { kotlinSources: { common: [common], jvm: [jvm] } };
  expect(executeProgram('kotlin', 'fun main() { println(Marker().get()) }', input)).toMatchObject({
    kind: 'executed',
    stdout: '4\n',
  });
});

test('binds common Kotlin calls to the matching expected declaration', () => {
  const contract = `package sample
expect fun platform(value: String): String
expect val prefix: String`;
  const jvm = `package sample
actual fun platform(value: String) = value.uppercase()
actual val prefix = "common"
fun platform(value: Int) = value.toString()
fun jvmOnly() = "jvm"`;
  const main = 'import sample.readCommon\nfun main() { println(readCommon()) }';
  const run = (body: string): ReturnType<typeof executeProgram> =>
    executeProgram('kotlin', main, {
      kotlinSources: { common: [`${contract}\nfun readCommon() = ${body}`], jvm: [jvm] },
    });
  expect(run('sample.platform(prefix)')).toMatchObject({ kind: 'executed', stdout: 'COMMON\n' });
  for (const body of ['prefix + jvmOnly()', 'sample.jvmOnly()', 'sample.platform(1)']) {
    expect(run(body)).toMatchObject({ kind: 'compileError' });
  }
});

test('restricts class imports in common Kotlin sources to the expected declarations', () => {
  const jvm = `package sample
actual object Library {
    actual fun shared() = "shared"
    fun platformOnly() = "jvm"
}
actual enum class Token { Visible, Hidden }
actual class Outer {
    actual class Shared actual constructor() { actual fun value() = "nested" }
    class Hidden { fun value() = "jvm" }
}
fun main() { println(readCommon()) }`;
  const contract = `expect object Library { fun shared(): String }
expect enum class Token { Visible }
expect class Outer {
    class Shared() { fun value(): String }
}`;
  const run = (imports: string, body: string): ReturnType<typeof executeProgram> =>
    executeProgram('kotlin', jvm, {
      kotlinSources: { common: [`package sample\n${imports}\n${contract}\nfun readCommon() = ${body}`] },
    });
  expect(
    run(
      'import sample.Library.shared\nimport sample.Token.Visible\nimport sample.Outer.*',
      'shared() + Visible + Shared().value()'
    )
  ).toMatchObject({ kind: 'executed', stdout: 'sharedVisiblenested\n' });
  for (const importer of ['Library.platformOnly', 'Token.Hidden', 'Outer.Hidden', 'Outer.Hidden.*']) {
    expect(run(`import sample.${importer}`, '"unused"')).toMatchObject({ kind: 'compileError' });
  }
  expect(run('import sample.Token.*', 'Hidden')).toMatchObject({ kind: 'compileError' });
  expect(run('import sample.Outer.*', 'Hidden().value()')).toMatchObject({ kind: 'compileError' });
});

test('preserves expected enum and nested classifier imports backed by Kotlin actual aliases', () => {
  const jvm = `package sample
enum class Host { Visible, Hidden }
actual typealias Token = Host
class Implementation<T> {
    class Nested { fun shared() = "nested"; fun platformOnly() = "jvm" }
}
actual typealias Outer<T> = Implementation<T>
fun main() { println(readCommon()) }`;
  const contract = `expect enum class Token { Visible }
expect class Outer<T> { class Nested() { fun shared(): String } }`;
  const run = (imports: string, body: string): ReturnType<typeof executeProgram> =>
    executeProgram('kotlin', jvm, {
      kotlinSources: { common: [`package sample\n${imports}\n${contract}\nfun readCommon() = ${body}`] },
    });
  for (const imports of [
    'import sample.Token.Visible\nimport sample.Outer.Nested',
    'import sample.Token.*\nimport sample.Outer.*',
  ]) {
    expect(run(imports, 'Visible.name + Visible.compareTo(Token.Visible) + Nested().shared()')).toMatchObject({
      kind: 'executed',
      stdout: 'Visible0nested\n',
    });
    expect(run(imports, 'Nested().platformOnly()')).toMatchObject({ kind: 'compileError' });
  }
  expect(run('import sample.Token.Hidden', '"unused"')).toMatchObject({ kind: 'compileError' });
});

test('rejects ordinary Kotlin aliases as qualifiers for importing nested classes and enum entries', () => {
  const declarations = `enum class Token { First }
typealias TokenAlias = Token
class Outer { class Nested }
typealias OuterAlias = Outer`;
  for (const [path, value] of [
    ['sample.TokenAlias.First', 'First.name'],
    ['sample.OuterAlias.Nested', 'Nested()'],
    ['sample.OuterAlias.Nested as Item', 'Item()'],
    ['sample.OuterAlias.*', 'Nested()'],
  ]) {
    const source = `package sample\nimport ${path}\n${declarations}\nfun main() { println(${value}) }`;
    expect(executeProgram('kotlin', source)).toMatchObject({
      kind: 'compileError',
    });
  }
});

test('validates qualified Kotlin annotation constructors inside annotation values', () => {
  const source = `package sample
class Holder { annotation class Nested(val value: String) }
annotation class Local(val value: String)
annotation class Mark(val nested: Holder.Nested, val local: Local)
@Mark(Holder.Nested("x"), sample.Local("y"))
fun main() { println("ok") }`;
  expect(executeProgram('kotlin', source)).toMatchObject({ kind: 'executed', stdout: 'ok\n' });
  expect(executeProgram('kotlin', source.replace('Holder.Nested("x")', 'Holder.Nested(1)'))).toMatchObject({
    kind: 'compileError',
  });
});

test('inherits the language-defined supertypes of expected Kotlin enums and annotations', () => {
  const common = `expect enum class Box { A }
expect annotation class Marker()
fun fromCommon() = Box.A.name + Box.A.ordinal + Box.A.compareTo(Box.A)
fun marker(): Annotation = Marker()`;
  const jvm = `actual enum class Box { A, B }
actual annotation class Marker actual constructor()
fun main() {
    println(fromCommon())
    println(marker() is Marker)
}`;
  expect(executeProgram('kotlin', jvm, { kotlinSources: { common: [common] } })).toMatchObject({
    kind: 'executed',
    stdout: 'A00\ntrue\n',
  });
  for (const declaration of [
    'actual class Marker actual constructor()',
    'class Host\nactual typealias Marker = Host',
  ]) {
    const mismatched = jvm.replace('actual annotation class Marker actual constructor()', declaration);
    expect(executeProgram('kotlin', mismatched, { kotlinSources: { common: [common] } })).toMatchObject({
      kind: 'compileError',
    });
  }
});

test('initializes additional Kotlin source files on first top-level access', () => {
  const used = `package used
const val MAGIC = 7
class Helper
fun start(): Int { println("init"); return 40 }
var current = start()
val later = run { println("later"); current + 2 }
fun next() = ++current`;
  const unused = 'package unused\nval ignored = run { println("unused"); 0 }';
  const main = `import used.*
fun main() {
    Helper()
    println(MAGIC)
    println("before")
    println(FIRST_ACCESS)
    println(later)
    println(current)
}`;
  const input = { kotlinSources: { common: [], jvm: [unused, used] } };
  expect(executeProgram('kotlin', main.replace('FIRST_ACCESS', 'current'), input)).toMatchObject({
    kind: 'executed',
    stdout: '7\nbefore\ninit\nlater\n40\n42\n40\n',
  });
  expect(executeProgram('kotlin', main.replace('FIRST_ACCESS', 'next()'), input)).toMatchObject({
    kind: 'executed',
    stdout: '7\nbefore\ninit\nlater\n41\n42\n41\n',
  });
});

test('initializes the primary Kotlin file on first use from an additional main', () => {
  const source = 'val value = run { println("init"); 42 }';
  const main = 'fun main() { println("main") }';
  const read = 'fun main() { println("before"); println(value) }';
  expect(executeProgram('kotlin', source, { kotlinSources: { common: [], jvm: [main] } })).toMatchObject({
    kind: 'executed',
    stdout: 'main\n',
  });
  expect(executeProgram('kotlin', source, { kotlinSources: { common: [], jvm: [read] } })).toMatchObject({
    kind: 'executed',
    stdout: 'before\ninit\n42\n',
  });
});

test('remembers a failed initialization of an additional Kotlin source file', () => {
  const jvm = `package failing
val failure: Int = error("init")
fun work() = failure`;
  const main = `import failing.work
fun main() {
    println("main")
    repeat(2) {
        try { println(work()) } catch (error: Throwable) { println(error::class.simpleName) }
    }
}`;
  expect(executeProgram('kotlin', main, { kotlinSources: { common: [], jvm: [jvm] } })).toMatchObject({
    kind: 'executed',
    stdout: 'main\nExceptionInInitializerError\nNoClassDefFoundError\n',
  });
});

test('keeps the common Kotlin APIs of actual aliases distinct', () => {
  const common = `package example
interface Shared
expect class A() { fun a(): Int }
expect class B() { fun b(): Int }
expect class NoCtor
fun value() = A().a() + B().b()
fun pass(value: A): A = value`;
  const jvm = `package example
class Token : Shared {
    fun a() = 1
    fun b() = 2
}
class ActualNoCtor
actual typealias A = Token
actual typealias B = Token
actual typealias NoCtor = ActualNoCtor`;
  const main = 'package example\nfun main() { println(value()); println(pass(Token()).b()) }';
  const run = (extra: string): ReturnType<typeof executeProgram> =>
    executeProgram('kotlin', main, { kotlinSources: { common: [`${common}\n${extra}`], jvm: [jvm] } });
  expect(run('')).toMatchObject({ kind: 'executed', stdout: '3\n2\n' });
  for (const declaration of [
    'fun extra() = A().b()',
    'fun extra(): Shared = A()',
    'fun extra() = NoCtor()',
    'fun extra() = Token()',
    'fun extra(): B = A()',
  ]) {
    expect(run(declaration)).toMatchObject({ kind: 'compileError' });
  }
});

test('preserves the common Kotlin types of contracts implemented by library aliases', () => {
  const common = `package example
expect class Word { val length: Int }
expect fun sample(): Word
fun passthrough(word: Word): Word = word
fun output(): Int = sample().length`;
  const jvm = 'package example\nactual typealias Word = String\nactual fun sample() = "word"';
  const main = 'package example\nfun main() { println(output()); println(passthrough("hi").first()) }';
  const run = (extra: string): ReturnType<typeof executeProgram> =>
    executeProgram('kotlin', main, { kotlinSources: { common: [`${common}\n${extra}`], jvm: [jvm] } });
  expect(run('')).toMatchObject({ kind: 'executed', stdout: '4\nh\n' });
  for (const declaration of [
    'fun extra(): String = sample()',
    'fun extra(): Word = "word"',
    'fun extra() = sample().first()',
  ]) {
    expect(run(declaration)).toMatchObject({ kind: 'compileError' });
  }
});

test('binds generic Kotlin expect constructors and members through an actual alias', () => {
  const common = `expect class Box<T>(value: T) { fun value(): T }
fun runBox(): Int = Box(12).value()`;
  const jvm = `class Token<T>(private val value: T) { fun value(): T = value }
actual typealias Box<T> = Token<T>`;
  expect(
    executeProgram('kotlin', 'fun main() { println(runBox()) }', { kotlinSources: { common: [common], jvm: [jvm] } })
  ).toMatchObject({ kind: 'executed', stdout: '12\n' });
});

test('preserves Kotlin expected superclass overrides and their JVM call sites', () => {
  const common = `expect open class Base() { open fun matched(): Int }
class Derived : Base() { override fun matched() = 7 }
fun show(): Int = Derived().matched()`;
  const jvm = `actual open class Base actual constructor() {
    actual open fun matched() = 2
    open fun jvmOnly() = 8
}`;
  const main = `fun main() {
    println(show())
    val base: Base = Derived()
    println(base.jvmOnly() + base.matched())
}`;
  const run = (extra: string): ReturnType<typeof executeProgram> =>
    executeProgram('kotlin', main, { kotlinSources: { common: [`${common}\n${extra}`], jvm: [jvm] } });
  expect(run('')).toMatchObject({ kind: 'executed', stdout: '7\n15\n' });
  expect(run('class Leaking : Base() { override fun jvmOnly() = 3 }')).toMatchObject({ kind: 'compileError' });
});

test('uses Kotlin expect contracts for singleton calls, callable references, and inner constructors', () => {
  const common = `expect object Service { fun normal(): String }
expect class Factory { companion object { operator fun invoke(n: Int): Int } }
expect class Box() { inner class Visible() { fun value(): Int } }
fun useCommon(): String = (Service::normal)() + Factory(2) + Box().Visible().value()`;
  const jvm = `actual object Service {
    actual fun normal() = "ok"
    fun hidden() = "jvm"
    operator fun invoke() = "jvm"
}
actual class Factory {
    actual companion object {
        actual operator fun invoke(n: Int) = n + 1
        fun hidden() = "jvm"
    }
}
actual class Box actual constructor() {
    actual inner class Visible actual constructor() { actual fun value() = 4 }
    inner class Hidden { fun value() = 5 }
}`;
  const main = 'fun main() { println(useCommon()) }';
  const run = (extra: string): ReturnType<typeof executeProgram> =>
    executeProgram('kotlin', main, { kotlinSources: { common: [`${common}\n${extra}`], jvm: [jvm] } });
  expect(run('')).toMatchObject({ kind: 'executed', stdout: 'ok34\n' });
  for (const call of ['(Service::hidden)()', '(Factory::hidden)()', 'Service()', 'Box().Hidden().value()']) {
    expect(run(`fun unsupported() = ${call}`)).toMatchObject({ kind: 'compileError' });
  }
});

test('resolves qualified Kotlin aliases and infers constructor arguments through their expansion', () => {
  const source = `package sample
typealias Items<T> = MutableList<T>
typealias Nested<T> = List<Items<T>>
typealias Entry<T> = Pair<String, T>
typealias Repeated<T> = Pair<List<T>, T>

fun main() {
    val items: sample.Items<Int> = mutableListOf(1, 2)
    val nested: Nested<Number> = listOf(mutableListOf<Number>(3))
    val entry: sample.Entry<Int>? = sample.Entry("mark", 4)
    val repeated: Repeated<String> = Repeated(listOf("a"), "b")
    println(items.size + nested.first().first().toInt() + (entry?.second ?: 0))
    println(repeated.first.single() + repeated.second)
}`;
  expect(executeProgram('kotlin', source)).toMatchObject({ kind: 'executed', stdout: '9\nab\n' });
});

test('checks Kotlin generic alias bounds at their uses in types and constructor calls', () => {
  const definitions = `class Box<T : Number>(val value: T)
typealias B<T> = Box<T>
typealias Nested<T> = List<B<T>>
typealias Factory<T> = () -> B<T>
enum class Color { RED }
typealias EnumType<T> = Enum<T>`;
  const main = `fun main() {
    val x: B<Int> = B(1)
    val y: Nested<Int> = listOf(B<Int>(2))
    val z: Factory<Int> = { B(3) }
    val color: EnumType<Color> = Color.RED
    println(listOf(x.value, y[0].value, z().value, color.name))
}`;
  expect(executeProgram('kotlin', `${definitions}\n${main}`)).toMatchObject({
    kind: 'executed',
    stdout: '[1, 2, 3, RED]\n',
  });
  for (const invalid of [
    'typealias Bad = Box<String>',
    'typealias Bad<T> = Pair<T, Box<String>>',
    'fun invalid(x: B<String>) = x',
    'fun invalid(x: Nested<String>) = x',
    'fun invalid(x: Factory<String>) = x',
    'fun invalid() = B("bad")',
    'fun invalid() = B<String>("bad")',
  ]) {
    expect(executeProgram('kotlin', `${definitions}\n${invalid}\nfun main() {}`)).toMatchObject({
      kind: 'compileError',
    });
  }
});

test('ranks package-qualified Kotlin constructors with visible functions', () => {
  const source = `package lesson.sample
class Choice(val value: String) {
    override fun toString() = "constructor"
}
fun Choice(value: Any) = "function"
class Defaulted(val value: String) {
    override fun toString() = "default constructor"
}
fun Defaulted(value: String, tail: String = "") = "default function"
class Inaccessible private constructor(val value: String)
fun Inaccessible(value: Any) = "visible function"
fun main() {
    println(Choice("text"))
    println(lesson.sample.Choice("text"))
    println(lesson.sample.Defaulted("text"))
    println(lesson.sample.Inaccessible("text"))
}`;
  expect(executeProgram('kotlin', source)).toMatchObject({
    kind: 'executed',
    stdout: 'constructor\nconstructor\ndefault constructor\nvisible function\n',
  });
});

test('compares a package-qualified Kotlin alias constructor with functions in the same package', () => {
  const source = `package demo
class Box(val value: Int)
typealias B = Box
fun B(value: Number) = "function"
fun main() { println(listOf(B(1).value, demo.B(2).value, demo.B(3.5))) }`;
  expect(executeProgram('kotlin', source)).toMatchObject({ kind: 'executed', stdout: '[1, 2, function]\n' });
});

test('uses the receiver arguments in Kotlin projected property and function return bounds', () => {
  const source = `class Picker<A, B : A>(val value: B) { fun pick(): B = value }
typealias Choice<T> = Picker<T, *>
fun main() {
    val text: Choice<String> = Picker<String, String>("text")
    val number: Choice<Int> = Picker<Int, Int>(2)
    val lower: Picker<String, in String> = Picker<String, String>("lower")
    println(text.value.length)
    println(text.pick().length)
    println(number.pick() + 1)
    println(lower.value.length)
}`;
  expect(executeProgram('kotlin', source)).toMatchObject({ kind: 'executed', stdout: '4\n4\n3\n5\n' });
});

test('smart-casts stable Kotlin type-parameter values after checking for null', () => {
  const source = `fun <T> unwrap(value: T): T & Any {
    if (value != null) return value
    error("null")
}
class Node<T>(val value: T) {
    fun valueOr(default: Any): Any = if (value != null) value else default
}
fun main() {
    println(unwrap<Int?>(3))
    println(Node<Int?>(4).valueOr("fallback"))
    println(Node<Int?>(null).valueOr("fallback"))
}`;
  expect(executeProgram('kotlin', source)).toMatchObject({ kind: 'executed', stdout: '3\n4\nfallback\n' });
});

test('resolves the right side of Kotlin definitely non-null types in scope', () => {
  const qualified = `fun <T> echo(value: T & kotlin.Any): T & kotlin.Any = value
fun main() { println(echo(42)) }`;
  for (const form of [
    qualified,
    'import kotlin.Any as NonNull\n' + qualified.replaceAll('kotlin.Any', 'NonNull'),
    'typealias NonNull = kotlin.Any\n' + qualified.replaceAll('kotlin.Any', 'NonNull'),
  ]) {
    expect(executeProgram('kotlin', form)).toMatchObject({ kind: 'executed', stdout: '42\n' });
  }
  for (const form of [
    'class Any\n' + qualified.replaceAll('kotlin.Any', 'Any'),
    qualified.replace('<T>', '<T : kotlin.Any>'),
    qualified.replaceAll('T &', 'T? &'),
  ]) {
    expect(executeProgram('kotlin', form)).toMatchObject({ kind: 'compileError' });
  }
});

test('keeps a fixed class argument when resolving a Kotlin alias constructor without type arguments', () => {
  const source = `typealias Entry<T> = Pair<String, T>
fun main() { println(Entry(7, 2)) }`;
  expect(executeProgram('kotlin', source)).toMatchObject({ kind: 'compileError' });
});

test('passes packed primitive and generic varargs to Kotlin SAM lambdas', () => {
  const source = `fun interface Sum { fun apply(vararg values: Int): Int }
fun interface Join<T> { fun apply(vararg values: T): String }
fun main() {
    val sum = Sum { values -> values.sum() }
    val join = Join<String> { values -> values.joinToString("-") }
    val plain = Join<Int> { values -> values.joinToString("+") }
    println(sum.apply(1, 2))
    println(join.apply("a", "b"))
    println(plain.apply(4, 5))
}`;
  expect(executeProgram('kotlin', source)).toMatchObject({ kind: 'executed', stdout: '3\na-b\n4+5\n' });
});

test('dispatches a Kotlin SAM lambda through both inherited abstract contracts', () => {
  const source = `interface Left<T> { fun value(x: T): Number }
interface Right { fun value(x: Int): Int }
interface WithDefault { fun value(x: Int = 2): Number }
fun interface First : Left<Int>, Right, WithDefault
fun interface Second : Right
fun left(x: Left<Int>): Number = x.value(4)
fun right(x: Right): Int = x.value(5)

fun main() {
    val first = First { it * 2 }
    val second = Second { it + 1 }
    println(first.value())
    println(left(first))
    println(right(first))
    println(right(second))
}`;
  expect(executeProgram('kotlin', source)).toMatchObject({ kind: 'executed', stdout: '4\n8\n10\n6\n' });
});

test.each([
  'fun interface F { fun first(); fun second() }',
  'fun interface F { val count: Int; fun first() }',
  'fun interface F {}',
  'fun interface F { fun <T> first(x: T): T }',
  'interface Base { fun first(x: Int = 1) }; fun interface F : Base',
])('rejects an invalid Kotlin functional interface declaration %s', (declaration) => {
  expect(executeProgram('kotlin', `${declaration}\nfun main() {}`)).toMatchObject({ kind: 'compileError' });
});

test('rejects immediate projections and nullable Kotlin supertypes after resolving aliases', () => {
  const declarations = `open class Box<T>(val value: T)
interface Printable
typealias MaybePrintable = Printable?
typealias Projected = Box<out String>
typealias ProjectedFunction<T> = Function1<T, out T>
`;
  for (const parent of ['Box<out String>("hi")', 'Box<*>(null)', 'Projected("hi")', 'MaybePrintable']) {
    const source = `${declarations}class Parcel : ${parent}\nfun main() {}`;
    expect(executeProgram('kotlin', source)).toMatchObject({ kind: 'compileError' });
  }
  const nested = `${declarations}class Parcel : Box<List<out String>>(listOf("hi"))
fun main() { println(Parcel().value) }`;
  expect(executeProgram('kotlin', nested)).toMatchObject({ kind: 'executed', stdout: '[hi]\n' });
  const functionParent = (parent: string): string => `${declarations}class Identity : ${parent} {
    override fun invoke(value: Int) = value
}
fun main() { println(Identity()(3)) }`;
  for (const parent of ['Function1<in Int, Int>', 'ProjectedFunction<Int>']) {
    expect(executeProgram('kotlin', functionParent(parent))).toMatchObject({
      kind: 'compileError',
      diagnostics: [expect.objectContaining({ message: expect.stringContaining('親の型引数') })],
    });
  }
  for (const parent of ['Function1<Int, Int>', '(((Int) -> Int))']) {
    expect(executeProgram('kotlin', functionParent(parent))).toMatchObject({ kind: 'executed', stdout: '3\n' });
  }
});

test('reports suspend function inheritance consistently through Kotlin type parentheses', () => {
  const declaration = `class Runner : (suspend () -> Unit) { override suspend fun invoke() {} }`;
  for (const source of [
    declaration,
    declaration.replace('(suspend () -> Unit)', 'suspend () -> Unit'),
    declaration.replace('(suspend () -> Unit)', '((suspend () -> Unit))'),
    'class Runner(task: suspend () -> Unit) : (suspend () -> Unit) by task',
  ]) {
    expect(executeProgram('kotlin', `${source}\nfun main() {}`)).toMatchObject({
      kind: 'compileError',
      diagnostics: [expect.objectContaining({ message: 'suspend 関数型の継承は、この採点環境では使えません。' })],
    });
  }
});

test('checks Kotlin function supertypes across delegation and type aliases', () => {
  const delegated = `typealias Task = () -> Unit
class Runner(task: Task) : Task by task
fun main() { Runner { println("ok") }() }`;
  for (const parent of ['Task', '() -> Unit', '(() -> Unit)']) {
    expect(executeProgram('kotlin', delegated.replace(': Task by', `: ${parent} by`))).toMatchObject({
      kind: 'executed',
      stdout: 'ok\n',
    });
    const invalid = `typealias Task = () -> Unit
val task: Task = {}
interface Runner : ${parent} by task
fun main() {}`;
    expect(executeProgram('kotlin', invalid)).toMatchObject({ kind: 'compileError' });
  }
  const extension = `typealias Repeat = String.(Int) -> String
class Runner : Repeat { override fun invoke(text: String, count: Int) = text.repeat(count) }
fun main() { println(Runner()("ok", 2)) }`;
  for (const parent of ['Repeat', '(String.(Int) -> String)', '((String.(Int) -> String))']) {
    expect(executeProgram('kotlin', extension.replace(': Repeat', `: ${parent}`))).toMatchObject({
      kind: 'compileError',
      diagnostics: [expect.objectContaining({ message: '拡張関数型は、親に書けません。' })],
    });
  }
});

test('infers parameters from Kotlin function types of delegated lambdas', () => {
  const source = `typealias Increment = (Int) -> Int
class Implicit : ((Int) -> Int) by ({ it + 1 })
class Named : Increment by ({ number -> number + 2 })
class Pairwise : ((Int, Int) -> Int) by ({ left, right -> left + right })
fun main() {
    println(Implicit()(2))
    println(Named()(3))
    println(Pairwise()(4, 5))
}`;
  expect(executeProgram('kotlin', source)).toMatchObject({ kind: 'executed', stdout: '3\n5\n9\n' });
});

test('rejects Kotlin type projections that conflict with declared variance', () => {
  const source = `fun show(names: List<out String>) = println(names.size)
fun compare(value: Comparable<in String>) = println(value.compareTo("hello"))
fun main() { show(listOf("hello")); compare("hello") }`;
  expect(executeProgram('kotlin', source)).toMatchObject({ kind: 'executed', stdout: '1\n0\n' });
  for (const [type, conflicting] of [
    ['List<out String>', 'List<in String>'],
    ['Comparable<in String>', 'Comparable<out String>'],
  ]) {
    expect(executeProgram('kotlin', source.replace(type, conflicting))).toMatchObject({ kind: 'compileError' });
  }
});

test('checks Kotlin variance through function types, while allowing private storage and UnsafeVariance', () => {
  const source = `import kotlin.UnsafeVariance as AllowVariance
class Producer<out T>(private var element: T) {
    fun read(): T = element
    fun visit(block: (T) -> Unit) { block(element) }
    fun replace(value: @AllowVariance T) { element = value }
}
fun main() {
    val words = Producer("first")
    words.replace("second")
    val values: Producer<Any> = words
    values.visit { println(it) }
}`;
  expect(executeProgram('kotlin', source)).toMatchObject({ kind: 'executed', stdout: 'second\n' });
});

test.each([
  'class Box<out T>(var value: T)',
  'interface Consumer<in T> { fun value(): T }',
  'interface Producer<out T> { fun set(value: Array<out T>) }',
  'class Producer<out T>(private val element: T) { fun expose() = arrayListOf(element) }',
])('rejects conflicting Kotlin declaration variance in %s', (declaration) => {
  expect(executeProgram('kotlin', `${declaration}\nfun main() {}`)).toMatchObject({ kind: 'compileError' });
});

test('resolves Kotlin calls past hidden top-level and member overloads', () => {
  const source = `package sample
@Deprecated("old", level = DeprecationLevel.HIDDEN)
fun show(x: Int) = "hidden"
fun show(x: Number) = "top-level"

class Printer {
    @Deprecated("old", level = DeprecationLevel.HIDDEN)
    fun show(x: Int) = "hidden"
    fun show(x: Number) = "member"
}

fun main() {
    println(show(1))
    println(sample.show(2))
    println(Printer().show(3))
}`;
  expect(executeProgram('kotlin', source)).toMatchObject({
    kind: 'executed',
    stdout: 'top-level\ntop-level\nmember\n',
  });
});

test.each([
  ['@Deprecated("old", level = DeprecationLevel.ERROR) var old = 1', 'old = 2'],
  ['@Deprecated("old", level = DeprecationLevel.ERROR) val old = 1', 'println(sample.old)'],
  ['class Box { @Deprecated("old", level = DeprecationLevel.ERROR) val old = 1 }', 'println(Box().old)'],
  ['@Deprecated("old", level = DeprecationLevel.ERROR) class Old', 'sample.Old()'],
  ['@Deprecated("old", level = DeprecationLevel.ERROR) class Old', 'val x: Old? = null'],
])('rejects use of error-deprecated Kotlin declarations in %s', (declaration, use) => {
  const source = `package sample\n${declaration}\nfun main() { ${use} }`;
  expect(executeProgram('kotlin', source)).toMatchObject({ kind: 'compileError' });
});

test('checks Kotlin property setter visibility in public inline functions', () => {
  const source = `class Counter {
    var count = 0
        private set
    inline fun read() = count
    inline fun change() { count++ }
}
fun main() { val counter = Counter(); counter.change(); println(counter.read()) }`;
  expect(executeProgram('kotlin', source)).toMatchObject({ kind: 'compileError' });
  const internal = source.replace('private set', 'internal set').replace('count++', 'count = 5');
  expect(executeProgram('kotlin', internal)).toMatchObject({ kind: 'compileError' });
  expect(executeProgram('kotlin', source.replace('inline fun change', 'fun change'))).toMatchObject({
    kind: 'executed',
    stdout: '1\n',
  });
  expect(executeProgram('kotlin', internal.replace('var count', '@PublishedApi internal var count'))).toMatchObject({
    kind: 'executed',
    stdout: '5\n',
  });
});

test('lets a public Kotlin inline function use an internal PublishedApi declaration', () => {
  const source = `import kotlin.PublishedApi as Share
@Share internal fun detail() = 3
inline fun result(): Int = detail()
fun main() { println(result()) }`;
  expect(executeProgram('kotlin', source)).toMatchObject({ kind: 'executed', stdout: '3\n' });
  for (const declaration of [
    '@PublishedApi fun label() = "sample"',
    '@PublishedApi private val label = "sample"',
    'internal class Box @PublishedApi constructor()',
    '@get:PublishedApi internal val label = "sample"',
  ]) {
    expect(executeProgram('kotlin', `${declaration}\nfun main() {}`)).toMatchObject({ kind: 'compileError' });
  }
  const custom = `annotation class PublishedApi
@PublishedApi fun label() = "sample"
fun main() { println(label()) }`;
  expect(executeProgram('kotlin', custom)).toMatchObject({ kind: 'executed', stdout: 'sample\n' });
});

test('accepts Nothing in labeled Kotlin returns from Unit callbacks', () => {
  const source = `suspend fun fail(): Nothing = error("suspend stop")
suspend fun main() {
    try {
        listOf(1).forEach { return@forEach error("stop") }
    } catch (e: IllegalStateException) {
        println(e.message)
    }
    val pause: suspend () -> Unit = block@ { return@block fail() }
    try {
        pause()
    } catch (e: IllegalStateException) {
        println(e.message)
    }
}`;
  expect(executeProgram('kotlin', source)).toMatchObject({ kind: 'executed', stdout: 'stop\nsuspend stop\n' });
  expect(executeProgram('kotlin', source.replace('return@forEach error("stop")', 'return@forEach 1'))).toMatchObject({
    kind: 'compileError',
  });
});

test('rejects Kotlin spreads for function values and permits vararg invoke operators', () => {
  const source = `class Head { operator fun invoke(vararg nums: Int) = nums[0] }
fun main() {
    val head: (IntArray) -> Int = { it[0] }
    println(head(intArrayOf(7)))
    println(Head()(*intArrayOf(9)))
}`;
  expect(executeProgram('kotlin', source)).toMatchObject({ kind: 'executed', stdout: '7\n9\n' });
  for (const call of ['head(*intArrayOf(7))', 'head.invoke(*intArrayOf(7))']) {
    expect(executeProgram('kotlin', source.replace('head(intArrayOf(7))', call))).toMatchObject({
      kind: 'compileError',
    });
  }
});

test('checks Kotlin getters against the visibility inherited by the property', () => {
  const declarations = `open class Parent {
    protected open val value: Int = 1
    internal open val count = 2
}
open class Child : Parent() {
    override val value: Int protected get() = 3
    @PublishedApi override val count: Int internal get() = 4
    fun show() = value + count
}
class Grandchild : Child() { override val value: Int get() = 5 }
class Exposed : Parent() { public override val value: Int get() = 6 }`;
  const source = `${declarations}\nfun main() { println(Child().show() + Grandchild().show() + Exposed().value) }`;
  expect(executeProgram('kotlin', source)).toMatchObject({ kind: 'executed', stdout: '22\n' });
  expect(executeProgram('kotlin', `${declarations}\nfun main() { println(Grandchild().value) }`)).toMatchObject({
    kind: 'compileError',
  });
  expect(executeProgram('kotlin', source.replace('protected get()', 'public get()'))).toMatchObject({
    kind: 'compileError',
  });
});

test('checks Kotlin protected receiver classes across generic arguments and bounds', () => {
  const source = `open class Base(protected val number: Int)
class Child<T>(number: Int) : Base(number) {
    fun read(other: Child<Int>) = other.number
    fun star(other: Child<*>) = other.number
    fun <U : Child<*>> bound(other: U) = other.number
}
fun main() {
    val reader = Child<String>(9)
    val value = Child<Int>(42)
    println(reader.read(value) + reader.star(value) + reader.bound(value))
}`;
  expect(executeProgram('kotlin', source)).toMatchObject({ kind: 'executed', stdout: '126\n' });
  expect(executeProgram('kotlin', source.replace('other: Child<Int>', 'other: Base'))).toMatchObject({
    kind: 'compileError',
  });
});

test('checks protected access from Kotlin inline declarations by effective visibility', () => {
  for (const expression of ['count', 'value()']) {
    const source = `open class Parent {
    protected val count = 42
    protected fun value() = count
    @PublishedApi internal inline fun wrapped() = ${expression}
    fun show() = wrapped()
}
fun main() { println(Parent().show()) }`;
    expect(executeProgram('kotlin', source)).toMatchObject({ kind: 'compileError' });
    for (const visibility of ['internal', 'protected']) {
      const permitted = source.replace('@PublishedApi internal inline', `${visibility} inline`);
      expect(executeProgram('kotlin', permitted)).toMatchObject({ kind: 'executed', stdout: '42\n' });
    }
  }
});

test.each([
  'class Box { private val item = 1; inline fun read() = item }',
  'private val item = 1\ninline fun read() = item',
  'inline fun repeat(n: Int): Int = if (n == 0) 0 else repeat(n - 1)',
  'inline fun a(): Int = b()\ninline fun b(): Int = a()',
  'open class Base { open inline fun read() = 3 }',
])('rejects invalid Kotlin inline declarations in %s', (declarations) => {
  expect(executeProgram('kotlin', `${declarations}\nfun main() {}`)).toMatchObject({ kind: 'compileError' });
});

test.each([
  ['list', 'val items = mutableListOf<Ranked>()\n    for (i in 0 until 40) items.add(ranked(i))'],
  ['array', 'val items = Array(40) { ranked(it) }'],
])('keeps turtles in the sort buffer of a Kotlin %s', (_kind, initialization) => {
  const source = `class Ranked(val rank: Int, val turtle: Turtle)
fun ranked(i: Int): Ranked = Ranked((i * 17) % 40, Turtle(i % 7, i / 7))
fun main() {
    ${initialization}
    items.sortWith(Comparator { a, b ->
        a.turtle.canMoveForward()
        a.rank.compareTo(b.rank)
    })
    println(items.size)
}`;
  const result = executeProgram('kotlin', source);
  expect(result).toMatchObject({ kind: 'executed', stdout: '40\n' });
  expect('finalTurtles' in result && result.finalTurtles).toHaveLength(40);
});

test.each(['ArrayList(source)', 'source.toTypedArray()'])(
  'keeps prior turtles during native copying with %s',
  (copy) => {
    const source = `class SpawnIterator : Iterator<Turtle> {
    var count = 0
    override fun hasNext(): Boolean = count < 3
    override fun next(): Turtle {
        val turtle = Turtle(count++, 0)
        turtle.canMoveForward()
        return turtle
    }
}
class Spawn : Collection<Turtle> by emptyList<Turtle>() {
    override val size: Int get() = 3
    override fun iterator(): Iterator<Turtle> = SpawnIterator()
}
fun main() {
    val source = Spawn()
    val turtles = ${copy}
    println(turtles.size)
}`;
    const result = executeProgram('kotlin', source);
    expect(result).toMatchObject({ kind: 'executed', stdout: '3\n' });
    expect('finalTurtles' in result && result.finalTurtles.map(({ x }) => x)).toEqual([0, 1, 2]);
  }
);

test.each(['contains', 'split'])('charges the execution budget during CharSequence %s', (operation) => {
  const source = `fun main() {
    val s: CharSequence = StringBuilder("a".repeat(100000))
    val delimiter = "a".repeat(1024) + "b"
    println(s.${operation}(delimiter))
}`;
  // A frozen clock keeps a slow host from stopping the run by time before the operation charge does.
  const now = vi.spyOn(performance, 'now').mockReturnValue(0);
  try {
    expect(executeProgram('kotlin', source)).toEqual({ kind: 'limitExceeded', limit: 'operations' });
  } finally {
    now.mockRestore();
  }
});

test('keeps temporary Kotlin assignment receivers on the board during operand evaluation', () => {
  const source = `class Holder {
    val turtle = Turtle(1, 0)
    var number = 0
        set(value) {
            field = value
            atNeighbor()
        }
}

fun atNeighbor(): Int {
    val t = Turtle(0, 0, "R")
    t.turnRight()
    println(t.canMoveForward())
    return 0
}

fun replacement(): Turtle {
    atNeighbor()
    return Turtle(2, 0)
}

fun main() {
    arrayOf(Turtle(1, 0))[atNeighbor()] = Turtle(2, 0)
    arrayOf(Turtle(1, 0))[0] = replacement()
    Holder().number += atNeighbor()
}`;
  expect(executeProgram('kotlin', source)).toMatchObject({
    kind: 'executed',
    stdout: 'false\nfalse\nfalse\nfalse\n',
  });
});

test.each(['==', '==='])('keeps both Kotlin %s operands reachable while evaluating equality', (operator) => {
  const source = `fun rhs(): Turtle {
    val probe = Turtle(0, 0)
    println(probe.canMoveForward())
    return probe
}
fun main() { println(Turtle(0, 1) ${operator} rhs()) }`;
  expect(executeProgram('kotlin', source)).toMatchObject({ kind: 'executed', stdout: 'false\nfalse\n' });
});

test('keeps a postfix result alive while its property setter runs', () => {
  const source = `class Piece(val turtle: Turtle) {
    operator fun inc() = Piece(Turtle(2, 1))
}
class Holder {
    var piece = Piece(Turtle(0, 1))
        set(value) {
            field = value
            val probe = Turtle(0, 0)
            println(probe.canMoveForward())
        }
}
fun main() {
    val holder = Holder()
    val old = holder.piece++
    println(old.turtle.canMoveForward())
}`;
  expect(executeProgram('kotlin', source)).toMatchObject({ kind: 'executed', stdout: 'false\ntrue\n' });
});

test('reads back the value stored by a Kotlin prefix update through an accessor', () => {
  const source = `class Counter {
    var n = 10
        get() { print("get "); return field }
        set(value) { print("set "); field = value * 2 }
}
class IndexedCounter {
    var n = 10
    operator fun get(i: Int): Int { print("get "); return n + i }
    operator fun set(i: Int, value: Int) { print("set "); n = value * 2 - i }
}
open class Count { operator fun inc(): Better = Better() }
class Better : Count()
class Box(var n: Count = Count())
fun classify(value: Count) = "Count"
fun classify(value: Better) = "Better"
fun index(): Int { print("index "); return 0 }
fun main() {
    val counter = Counter()
    println(++counter.n)
    println(counter.n++)
    println(counter.n)
    val indexed = IndexedCounter()
    println(++indexed[index()])
    val missing: Counter? = null
    println(--missing?.n)
    println(classify(++Box().n))
}`;
  expect(executeProgram('kotlin', source)).toMatchObject({
    kind: 'executed',
    stdout: 'get set get 22\nget set 22\nget 46\nindex get set get 22\nnull\nCount\n',
  });
});

test('smart-casts Kotlin locals to the value stored by overloaded increment and decrement', () => {
  const source = `open class Count(val number: Int = 0) {
    operator fun inc(): Better = Better(number + 1)
    operator fun dec(): Better = Better(number - 1)
}
class Better(number: Int) : Count(number) { fun announce() = "better" }
fun choose(value: Count) = "base"
fun choose(value: Better) = "subtype"
fun main() {
    var value: Count = Count()
    val previous = value++
    println(choose(previous))
    println(previous.number)
    println(value.announce())
    println(value.number)
    var other: Count = Count()
    println((--other).announce())
    println(other.announce())
    println(other.number)
}`;
  expect(executeProgram('kotlin', source)).toMatchObject({
    kind: 'executed',
    stdout: 'base\n0\nbetter\n1\nbetter\nbetter\n-1\n',
  });
});

test('selects a Kotlin indexed setter using the overloaded increment result', () => {
  const source = `open class Count(val n: Int) { operator fun inc(): Better = Better(n + 1) }
class Better(n: Int) : Count(n)
class Bag {
    private var v: Count = Count(10)
    operator fun get(i: Int): Count { print("get "); return v }
    operator fun set(i: Int, value: Better) { print("set "); v = Count(value.n * 2) }
    operator fun set(i: Int, value: Any) { print("wrong ") }
}
fun main() {
    val bag = Bag()
    println((++bag[0]).n)
    println((bag[0]++).n)
}`;
  for (const program of [
    source,
    source.replace('    operator fun set(i: Int, value: Any) { print("wrong ") }\n', ''),
  ]) {
    expect(executeProgram('kotlin', program)).toMatchObject({
      kind: 'executed',
      stdout: 'get set get 22\nget set 22\n',
    });
  }
});

test('allows overloaded increments to store a wider value in a smart-cast Kotlin local', () => {
  const source = `open class Count(val number: Int) {
    operator fun inc(): Count = Count(number + 1)
}
class Initial : Count(0) {
    fun announce() = "initial"
}
fun main() {
    var value: Count = Initial()
    value = Initial()
    val previous = value++
    println(previous.announce())
    println(value.number)
}`;
  expect(executeProgram('kotlin', source)).toMatchObject({ kind: 'executed', stdout: 'initial\n1\n' });
  const invalid = source.replace('println(value.number)', 'println(value.announce())');
  expect(executeProgram('kotlin', invalid)).toMatchObject({ kind: 'compileError' });
});

test('smart-casts values after a Kotlin when guard fails', () => {
  const source = `fun size(mode: String, text: String?): Int = when (mode) {
    "skip" -> 0
    else if text == null -> -1
    else -> text.length
}
fun main() { println(listOf(size("skip", null), size("count", null), size("count", "abc"))) }`;
  expect(executeProgram('kotlin', source)).toMatchObject({ kind: 'executed', stdout: '[0, -1, 3]\n' });
  const skippable = source.replace('else if text == null', '"count" if text == null');
  expect(executeProgram('kotlin', skippable)).toMatchObject({ kind: 'compileError' });
});

test('keeps earlier arguments of suspend function values alive while evaluating later ones', () => {
  const source = `fun probe(): Int {
    val turtle = Turtle(0, 0)
    println(turtle.canMoveForward())
    return 0
}
suspend fun main() {
    val visit: suspend (Turtle, Int) -> Unit = { turtle, _ -> println(turtle.canMoveForward()) }
    visit(Turtle(0, 1), probe())
}`;
  expect(executeProgram('kotlin', source)).toMatchObject({ kind: 'executed', stdout: 'false\ntrue\n' });
});

test('runs Kotlin suspend calls through function-valued and callable-object properties', () => {
  const source = `open class Holder<T>(val task: T)
class Runner(callback: suspend () -> Int) : Holder<suspend () -> Int>(callback) {
    suspend fun inherited() = task()
}
suspend fun Holder<suspend () -> Int>.extension() = task()

class Work(val value: Int) {
    suspend operator fun invoke() = value
}
suspend fun main() {
    val callback: suspend () -> Int = { println("called"); 4 }
    println(Holder(callback).task())
    println(Holder(Work(5)).task())
    val missing: Holder<suspend () -> Int>? = null
    println(missing?.task())
    println(Runner(callback).inherited())
    println(Holder(callback).extension())
}`;
  expect(executeProgram('kotlin', source)).toMatchObject({
    kind: 'executed',
    stdout: 'called\n4\n5\nnull\ncalled\n4\ncalled\n4\n',
  });
  const inheritedLibraryProperties = `suspend fun Pair<suspend () -> Int, Int>.runPair() { println(first()) }
suspend fun Map.Entry<String, suspend () -> Int>.runEntry() { println(value()) }
suspend fun Triple<Int, Int, suspend () -> Int>.runTriple() { println(third()) }
suspend fun main() {
    val callback: suspend () -> Int = { println("called"); 4 }
    (callback to 0).runPair()
    mapOf("job" to callback).entries.first().runEntry()
    Triple(1, 2, callback).runTriple()
}`;
  expect(executeProgram('kotlin', inheritedLibraryProperties)).toMatchObject({
    kind: 'executed',
    stdout: 'called\n4\ncalled\n4\ncalled\n4\n',
  });
});

test('runs Kotlin suspend calls through import aliases', () => {
  const primary = `import callbacks.remote as renamed
suspend fun main() { println(renamed()) }`;
  const callbacks = `package callbacks
suspend fun remote(): Int { println("called"); return 4 }`;
  expect(executeProgram('kotlin', primary, { kotlinSources: { common: [], jvm: [callbacks] } })).toMatchObject({
    kind: 'executed',
    stdout: 'called\n4\n',
  });
});

test('keeps pending exceptions alive through a suspending finally block', () => {
  const source = `class Stop(val turtle: Turtle) : RuntimeException()

suspend fun pause() {}

fun checkNeighbor() {
    val probe = Turtle(0, 0)
    println(probe.canMoveForward())
}

suspend fun stop() {
    try {
        throw Stop(Turtle(0, 1))
    } finally {
        pause()
        checkNeighbor()
    }
}

suspend fun main() {
    try { stop() } catch (error: Stop) { println(error.turtle.canMoveForward()) }
}`;
  expect(executeProgram('kotlin', source)).toMatchObject({ kind: 'executed', stdout: 'false\ntrue\n' });
});

test('keeps Kotlin try completions reachable while finally runs', () => {
  const source = `class Stop(val turtle: Turtle) : RuntimeException()

fun checkNeighbor() {
    val probe = Turtle(0, 0)
    println(probe.canMoveForward())
}

fun returned(): Turtle {
    try { return Turtle(0, 1) }
    finally { checkNeighbor() }
}

fun caught(): Turtle = try { throw Stop(Turtle(0, 1)) }
catch (e: Stop) { e.turtle }
finally { checkNeighbor() }

fun thrown() {
    try {
        try { throw Stop(Turtle(0, 1)) }
        finally { checkNeighbor() }
    } catch (e: Stop) {
        println(e.turtle.canMoveForward())
    }
}

fun main() {
    returned().turnRight()
    caught().turnRight()
    thrown()
}`;
  expect(executeProgram('kotlin', source)).toMatchObject({
    kind: 'executed',
    stdout: 'false\nfalse\nfalse\ntrue\n',
  });
});

test('reads Kotlin progression endpoints within the execution budget', () => {
  const source = `fun main() {
    val ascending = 1L..1000000L
    val descending = 2000000L downTo 0L step 3L
    val chars = 'z' downTo 'a' step 4
    println(ascending.lastOrNull())
    println(descending.lastOrNull())
    println(chars.firstOrNull())
    println(chars.lastOrNull())
    println((4L..1L).firstOrNull())
    println(('z'..'a').lastOrNull())
}`;
  expect(executeProgram('kotlin', source)).toMatchObject({
    kind: 'executed',
    stdout: '1000000\n2\nz\nb\nnull\nnull\n',
  });
});

test.each(['Token.values()', 'enumValues<Token>()'])('charges repeated %s array copies to the Kotlin heap', (call) => {
  const names = Array.from({ length: 200 }, (_, index) => `TOKEN${index}`).join(', ');
  const source = `enum class Token { ${names} }
fun main() {
    val kept = mutableListOf<Any>()
    repeat(6000) { kept.add(${call}) }
    println(kept.size)
}`;
  expect(executeProgram('kotlin', source)).toMatchObject({
    kind: 'executed',
    stdout: '',
    uncaughtException: 'java.lang.OutOfMemoryError: Java heap space',
  });
});

/** Programs with the output of Kotlin 2.4.21 on the JVM (Java 25), which the interpreter must reproduce exactly. */
test.each([
  {
    name: 'values assigned on every normal try or catch path remain initialized after finally',
    source: `fun read(trigger: Boolean): String {
    var text: String
    try {
        text = if (trigger) error("throw") else "body"
    } catch (e: IllegalStateException) {
        text = "handler"
    } finally {
        println("finally")
    }
    return text
}
fun bothBranches(test: Boolean): Int {
    if (test) return 1 else return 2
}
fun main() {
    println(read(false))
    println(read(true))
    println(bothBranches(true))
}`,
    stdout: `finally
body
finally
handler
1
`,
  },
  {
    name: 'uppercase format conversions use lowercase error letters and uppercase output',
    source: `fun main() {
    try { println(String.format("%X", 1.5)) } catch (e: Exception) { println(e.message) }
    try { println("%E".format(5)) } catch (e: Exception) { println(e.message) }
    try { println("%C".format("text")) } catch (e: Exception) { println(e.message) }
    println("%X".format(255))
}`,
    stdout: `x != java.lang.Double
e != java.lang.Integer
c != java.lang.String
FF
`,
  },
  {
    name: 'empty built lists reuse a singleton and close the original builder',
    source: `fun main() {
    val first = buildList<Int> {}
    val second = buildList<Int> {}
    println(first === second)
    var leaked: MutableList<Int>? = null
    val cleared = buildList<Int> {
        leaked = this
        add(1)
        clear()
    }
    println(first === cleared)
    println(first === emptyList<Int>())
    println(cleared === leaked)
    try {
        leaked!!.add(2)
    } catch (e: UnsupportedOperationException) {
        println("original closed")
    }
}`,
    stdout: `true
true
false
false
original closed
`,
  },
  {
    name: 'map builder equality reads the other map’s entries without calling get',
    source: `class ObservedMap : Map<Int, String> by mapOf(1 to "one", 2 to "two") {
    override fun get(key: Int): String? {
        error("get should not be called for key $key")
    }
    override val entries: Set<Map.Entry<Int, String>>
        get() { println("entries"); return mapOf(1 to "one", 2 to "two").entries }
}
fun main() {
    val built = buildMap<Int, String> { put(1, "one"); put(2, "two") }
    println(built == ObservedMap())
    println(buildMap<Int, String> { put(1, "one"); put(2, "two") } == ObservedMap())
}`,
    stdout: `entries
true
entries
true
`,
  },
  {
    name: 'map builders remove the last matching value using the stored value’s equality',
    source: `class Match(val id: Int) {
    override fun equals(other: Any?): Boolean {
        println("compare $id")
        return other is Match && other.id == 0
    }
    override fun hashCode(): Int = id
    override fun toString(): String = "Match($id)"
}

fun main() {
    val builder = buildMap {
        put(1, "same")
        put(2, "same")
        values.remove("same")
    }
    println(builder)
    val ordinary = mutableMapOf(1 to "same", 2 to "same")
    ordinary.values.remove("same")
    println(ordinary)
    println(buildMap {
        put(1, Match(1))
        put(2, Match(2))
        values.remove(Match(0))
    })
}`,
    stdout: `{1=same}
{2=same}
compare 2
{1=Match(1)}
`,
  },
  {
    name: 'floating point neighbors use the precision of each imported overload',
    source: `import kotlin.math.nextUp
import kotlin.math.nextDown

fun main() {
    println(1.0f.nextUp())
    println(1.0f.nextDown())
    println(1.0.nextUp())
    println(1.0.nextDown())
    println((-0.0f).nextUp())
    println(0.0f.nextDown())
    println((-Float.MIN_VALUE).nextUp())
    println(Float.MIN_VALUE.nextDown())
    println(Float.POSITIVE_INFINITY.nextDown())
    println(Double.NEGATIVE_INFINITY.nextUp())
    println(Float.POSITIVE_INFINITY.nextUp())
    println(Double.NaN.nextDown())
}`,
    stdout: `1.0000001
0.99999994
1.0000000000000002
0.9999999999999999
1.4E-45
-1.4E-45
-0.0
0.0
3.4028235E38
-1.7976931348623157E308
Infinity
NaN
`,
  },
  {
    name: 'map and set builder growth rehashes in insertion order and invalidates old cursors',
    source: `class Key(val n: Int, val failAt: Int = 0) {
    var calls = 0
    override fun hashCode(): Int {
        calls++
        println("hash $n")
        if (calls == failAt) error("rehash $n")
        return n
    }
    override fun equals(other: Any?): Boolean = other is Key && n == other.n
    override fun toString(): String = n.toString()
}

fun main() {
    println(buildMap<Key, Int>(1) {
        put(Key(1), 1)
        val entry = entries.first()
        put(Key(2), 2)
        try {
            println(entry.key)
        } catch (e: ConcurrentModificationException) {
            println(e.message)
        }
    })
    println(buildSet<Key>(1) { add(Key(1)); add(Key(2)) })

    println(buildMap<Key, Int>(1) {
        put(Key(3), 3)
        val extra = mapOf(Key(4) to 4, Key(5) to 5)
        putAll(extra)
    })

    println(buildSet<Key>(1) {
        add(Key(6, 2))
        val cursor = iterator()
        try {
            add(Key(7))
        } catch (e: IllegalStateException) {
            println(e.message)
        }
        try {
            cursor.next()
        } catch (e: ConcurrentModificationException) {
            println("iterator invalidated")
        }
        println(size)
    })
}`,
    stdout: `hash 1
hash 2
hash 1
hash 2
The backing map has been modified after this entry was obtained.
{1=1, 2=2}
hash 1
hash 2
hash 1
hash 2
[1, 2]
hash 3
hash 4
hash 5
hash 3
hash 4
hash 5
{3=3, 4=4, 5=5}
hash 6
hash 7
hash 6
rehash 6
iterator invalidated
1
[6]
`,
  },
  {
    name: 'two-argument map forEach checks structural changes after live traversal',
    source: `fun main() {
    for (map in listOf(hashMapOf(1 to "a", 2 to "b"), linkedMapOf(1 to "a", 2 to "b"))) {
        try {
            map.forEach { key, value ->
                println("$key=$value")
                if (key == 1) map[3] = "c"
            }
        } catch (e: ConcurrentModificationException) {
            println("modified")
        }
    }
    mapOf(7 to "one").forEach { key, value -> println("$key=$value") }
}`,
    stdout: '1=a\n2=b\n3=c\nmodified\n1=a\n2=b\n3=c\nmodified\n7=one\n',
  },
  {
    name: 'set intersection and subtraction preserve membership for custom and large collections',
    source: `class Membership(private val values: Collection<Int>) : Collection<Int> by values {
    override fun contains(element: Int): Boolean { println("contains $element"); return element == 1 }
}
fun main() {
    val a = (0 until 1000).toList()
    val b = (1000 until 2000).toSet()
    println((a intersect b).size)
    println((a subtract b).size)
    val receiver = listOf(1, 2, 3)
    val membership = Membership(listOf(2, 2, 2))
    println(receiver intersect membership)
    println(receiver subtract membership)
    println(receiver subtract Membership(listOf(2)))
}`,
    stdout:
      '0\n1000\ncontains 1\ncontains 2\ncontains 3\n[1]\ncontains 1\ncontains 2\ncontains 3\n[2, 3]\ncontains 1\ncontains 2\ncontains 3\n[2, 3]\n',
  },
  {
    name: 'collection bulk addition uses source sizes and iterators without indexed reads',
    source: `class Probe(private val items: List<Int>) : List<Int> by items {
    override val size: Int get() { println("size"); return items.size }
    override fun get(index: Int): Int { println("get $index"); return items[index] }
    override fun iterator(): Iterator<Int> { println("iterator"); return items.iterator() }
}
fun main() {
    println(listOf(1).flatMap { Probe(listOf(2)) })
    println(listOf(Probe(listOf(3))).flatten())
    println(mapOf(1 to 2).flatMap { Probe(listOf(4)) })
    println(listOf(1) + Probe(listOf(5)))
    println(listOf(1) union Probe(listOf(6)))
    println(listOf(1).flatMap { Probe(emptyList()) })
}`,
    stdout:
      'size\niterator\n[2]\nsize\niterator\n[3]\nsize\niterator\n[4]\nsize\nsize\niterator\n[1, 5]\niterator\n[1, 6]\nsize\n[]\n',
  },
  {
    name: 'builder copies validate backing ranges independently of toString padding',
    source: `class Source(val destination: StringBuilder) : CharSequence by "xy" {
    override fun get(index: Int): Char {
        if (index == 0) destination.append('λ')
        return "xy"[index]
    }
}
fun main() {
    for (capacity in listOf(2, 3, 16)) {
        val builder = StringBuilder(capacity).append("abc")
        builder.insert(1, Source(builder))
        println("capacity $capacity")
        println(builder.toString().map { it.code })
        try { println(builder.substring(0).map { it.code }) } catch(e: Exception) { println(e.toString()) }
        try { println(builder.subSequence(0, 5).toString().map { it.code }) } catch(e: Exception) { println(e.toString()) }
        try { println(StringBuilder().append(builder).toString().map { it.code }) } catch(e: Exception) { println(e.toString()) }
    }
}`,
    stdout:
      'capacity 2\n[30817, 25209, 99, 0, 0]\njava.lang.StringIndexOutOfBoundsException: Range [0, 0 + 5) out of bounds for length 3\njava.lang.StringIndexOutOfBoundsException: Range [0, 0 + 5) out of bounds for length 3\njava.lang.ArrayIndexOutOfBoundsException: arraycopy: last source index 10 out of bounds for byte[6]\ncapacity 3\n[30817, 25209, 99, 0, 0]\njava.lang.StringIndexOutOfBoundsException: Range [0, 0 + 5) out of bounds for length 4\njava.lang.StringIndexOutOfBoundsException: Range [0, 0 + 5) out of bounds for length 4\njava.lang.ArrayIndexOutOfBoundsException: arraycopy: last source index 10 out of bounds for byte[8]\ncapacity 16\n[30817, 25209, 99, 0, 0]\n[30817, 25209, 99, 0, 0]\n[30817, 25209, 99, 0, 0]\n[30817, 25209, 99, 0, 0]\n',
  },
  {
    name: 'map copies retain the entries inserted before a later getter fails',
    source: `class SuppliedEntry(val number: Int, val mode: Int) : Map.Entry<Int, Int> {
    override val key: Int get() {
        if (number == 2 && mode == 0) error("key")
        return number
    }
    override val value: Int get() {
        if (number == 2 && mode == 1) error("value")
        return number
    }
}
class Source(val mode: Int) : Map<Int, Int> by mapOf(1 to 1, 2 to 2) {
    override val entries: Set<Map.Entry<Int, Int>> get() = setOf(SuppliedEntry(1,mode),SuppliedEntry(2,mode))
}
fun main() {
    for(mode in 0..1) {
        val destination = linkedMapOf<Int, Int>()
        try { destination.putAll(Source(mode)) } catch(e: IllegalStateException) { println(e.message) }
        println(destination)
    }
}`,
    stdout: 'key\n{1=1}\nvalue\n{1=1}\n',
  },
  {
    name: 'map entry equality reads the value after a custom key getter',
    source: `class Candidate(private val change: () -> Unit) : Map.Entry<Int, Int> {
    override val key: Int get() { change(); return 1 }
    override val value: Int get() = 2
}
fun main() {
    for (map in listOf(hashMapOf(1 to 1), linkedMapOf(1 to 1))) {
        val entry = map.entries.first()
        println(entry == Candidate { map[1] = 2 })
        println(entry.value)
    }
}`,
    stdout: 'true\n2\ntrue\n2\n',
  },
  {
    name: 'inherited hash-map equality retains live entry advancement',
    source: `class Scores : HashMap<Int, Int>()
class OrderedScores : LinkedHashMap<Int, Int>()
class Other(val target: MutableMap<Int, Int>) : Map<Int, Int> by mapOf(1 to 1, 2 to 2) {
    override fun get(key: Int): Int? { if (key == 1) target.remove(2); return key }
}
fun main() {
    for (map in listOf<MutableMap<Int, Int>>(Scores(), OrderedScores(), HashMap<Int, Int>())) {
        map[1] = 1
        map[2] = 2
        try { println(map == Other(map)) } catch(e: Exception) { println(e.toString()) }
    }
}`,
    stdout:
      'java.util.ConcurrentModificationException\njava.util.ConcurrentModificationException\njava.util.ConcurrentModificationException\n',
  },
  {
    name: 'generic result inference projects mutable siblings and range supertypes',
    source: `fun main() {
    val ready = 3 > 2
    val names = mutableListOf("a", "b")
    val tags = mutableSetOf(1)
    val scores = mutableMapOf("a" to 1)
    val a = if (ready) emptyList() else names
    val b = if (ready) names else emptyList()
    val c = if (ready) emptySet() else tags
    val d = if (ready) emptyMap() else scores
    val e = when { ready -> emptyList(); else -> arrayListOf("x") }
    val f = if (ready) emptyList() else setOf(1)
    val g = try { emptyList() } catch (e: Exception) { names }
    val h = if (ready) emptyList() else 1..3
    println(a); println(b); println(c); println(d); println(e); println(f); println(g); println(h)
    println(if (ready) emptyList() else names)
    println(listOf(emptyList(), names))
}`,
    stdout: '[]\n[a, b]\n[]\n{}\n[]\n[]\n[]\n[]\n[]\n[[], [a, b]]\n',
  },
  {
    name: 'branch and argument result types infer from later or earlier siblings',
    source: `fun main() {
    val show = false
    val items = listOf(1, 2, 3)
    val fromIf = if (show) emptyList() else items
    val fromWhen = when (items.size) {
        1 -> mutableListOf()
        else -> mutableListOf("a")
    }
    val fromTry = try {
        if (!show) throw IllegalStateException()
        emptyList()
    } catch (error: IllegalStateException) {
        listOf(error.message ?: "caught")
    }
    println(fromIf.sum())
    println(fromWhen.first().length)
    println(fromTry)
    println(items.map { if (it == 1) emptyList() else listOf(it) })
    println(listOf(emptyList(), listOf("a")))
    val subject: Any = "smart"
    val fromGuard = when (subject) {
        is Int -> emptyList()
        is String -> listOf(subject.length)
        else -> emptyList()
    }
    println(fromGuard)
    val bothTypes = when (items.size) {
        1 -> emptyList()
        2 -> listOf(1)
        else -> listOf("a")
    }
    println(bothTypes)
}`,
    stdout: '6\n1\n[caught]\n[[], [2], [3]]\n[[], [a]]\n[5]\n[a]\n',
  },
  {
    name: 'extension resolution checks property specificity, arguments, and local function values',
    source: `val Any.label: String get() = "any"
val String.label: String get() = "string"
val Any.applyLocal: (Int) -> String get() = { "any $it" }
val String.applyLocal: (String) -> String get() = { "string $it" }
val arbitrary: String.(Int) -> String = { "top $it" }
fun String.take(): String = this
fun String.repeat(text: String): String = "$this$text"
class Member { fun repeat(n: Int): String = "member $n" }
fun main() {
    println("hello".label)
    println("hello".applyLocal(4))
    println("hello".applyLocal("a"))
    println("a".repeat(2))
    println("abc".take(2))
    println("a".repeat("b"))
    println("hello".take())
    println("a".arbitrary(3))
    val take: String.(Int) -> String = { "local $it" }
    val repeat: String.(Boolean) -> String = { "local $it" }
    println("abc".take(2))
    println("a".repeat(true))
    println("a".repeat(2))
    run {
        val repeat: Member.(Int) -> String = { "callback $it" }
        println(Member().repeat(5))
    }
    val arbitrary: Member.(Int) -> String = { "wrong receiver $it" }
    println("a".arbitrary(3))
}`,
    stdout: 'string\nany 4\nstring a\naa\nab\nab\nhello\ntop 3\nlocal 2\nlocal true\naa\nmember 5\ntop 3\n',
  },
  {
    name: 'seeded sampling handles inclusive endpoints and checks custom collections once',
    source: `import kotlin.random.Random
import kotlin.random.nextLong
class Once(private val values: Collection<Int>) : Collection<Int> by values {
    var checks = 0
    override fun isEmpty(): Boolean {
        if (++checks > 1) error("second emptiness check")
        println("check")
        return values.isEmpty()
    }
}
fun main() {
    val seeded = Random(1)
    println(seeded.nextLong(1L..1L))
    try { seeded.nextLong(5L..4L) } catch (e: IllegalArgumentException) { println(e.message) }
    println(seeded.nextLong(Long.MAX_VALUE..Long.MAX_VALUE))
    println(seeded.nextLong(Long.MIN_VALUE..Long.MAX_VALUE))
    println(Once(listOf(7)).randomOrNull())
    println(Once(listOf(8)).randomOrNull(Random(9)))
    println(Once(emptySet()).randomOrNull(Random(9)))
    println((1..1).randomOrNull())
    println((5L..4L).randomOrNull(seeded))
    println(('a'..'a').randomOrNull(seeded))
    println((Int.MAX_VALUE..Int.MAX_VALUE).randomOrNull(seeded))
}`,
    stdout:
      '1\nCannot get random in empty range: 5..4\n9223372036854775807\n-2264386607786871955\ncheck\n7\ncheck\n8\ncheck\nnull\n1\nnull\na\n2147483647\n',
  },
  {
    name: 'comparable extrema accept any number of operands',
    source: `fun main() {
    println(maxOf("b", "a", "d", "c"))
    println(minOf("b", "a", "d", "c"))
    println(maxOf("alone"))
}`,
    stdout: 'd\na\nalone\n',
  },
  {
    name: 'comparisons invoke user code for identical operands and reject empty selector lists',
    source: `class Score : Comparable<Score> {
    override fun compareTo(other: Score): Int {
        println("compare")
        return 0
    }
}
fun main() {
    val score = Score()
    println(compareValues(score, score))
    println(compareBy<Score> { it }.compare(score, score))
    try { compareValuesBy(1, 2) } catch (e: IllegalArgumentException) { println(e.message) }
}`,
    stdout: 'compare\n0\ncompare\n0\nFailed requirement.\n',
  },
  {
    name: 'nullable extension setters receive null on direct and compound writes',
    source: `var String?.count: Int
    get() = if (this == null) 0 else length
    set(value) { println(if (this == null) "null $value" else "$this $value") }
fun main() {
    val text: String? = null
    text.count = 2
    text.count += 1
    text?.count = 9
}`,
    stdout: 'null 2\nnull 1\n',
  },
  {
    name: 'primitive extension property writes share the receiver representation of reads',
    source: `var Int.score: Int
    get() { println("int get $this"); return this }
    set(value) { println("int set \${this + value}") }
var Long.score: Long
    get() { println("long get $this"); return this }
    set(value) { println("long set \${this + value}") }
fun main() {
    2.score = 3
    2.score += 3
    println(2.score++)
    2L.score = 3L
    2L.score += 3L
    println(2L.score++)
}`,
    stdout:
      'int set 5\nint get 2\nint set 7\nint get 2\nint set 5\n2\nlong set 5\nlong get 2\nlong set 7\nlong get 2\nlong set 5\n2\n',
  },
  {
    name: 'setter bodies can shadow their input parameters',
    source: `class Box {
    var first: Int = 0
        set(value) {
            val value = value.coerceAtLeast(0)
            field = value
        }
    var second: Int = 0
        set(newValue: Int) {
            val newValue = newValue.coerceAtLeast(0)
            field = newValue
        }
}
fun main() {
    val box = Box()
    box.first = -2
    box.second = 3
    println(box.first)
    println(box.second)
}`,
    stdout: '0\n3\n',
  },
  {
    name: 'when type tests cover sealed and nullable Boolean alternatives',
    source: `sealed interface Shape
class Circle : Shape
class Square : Shape
fun asNumber(shape: Shape): Int = when (shape) { !is Circle -> 1; is Circle -> 2 }
fun nullable(x: Boolean?): Int = when (x) { is Boolean -> if (x) 1 else 0; null -> 2 }
fun main() {
    println(asNumber(Circle()))
    println(asNumber(Square()))
    println(nullable(true))
    println(nullable(null))
}`,
    stdout: '2\n1\n1\n2\n',
  },
  {
    name: 'JVM distinguishes character mappings, sequence results, and array storage hashes',
    source: `fun main() {
    println('İ'.lowercaseChar())
    println('ß'.titlecase())
    println('ﬀ'.titlecase())
    println('ǳ'.titlecaseChar())
    val sequence: CharSequence = "abc"
    val reversed = sequence.reversed() as StringBuilder
    reversed.append('!')
    println(reversed)
    println(ubyteArrayOf(255u).contentHashCode())
    println(ushortArrayOf(65535u).contentHashCode())
    val empty: UByteArray? = null
    println(empty.contentHashCode())
    try { println("alpha".trimMargin(" ")) } catch (error: IllegalArgumentException) { println(error.message) }
}`,
    stdout: 'i\nSs\nFf\nǲ\ncba!\n30\n30\n0\nmarginPrefix must be non-blank string.\n',
  },
  {
    name: 'custom sequences and generic iterator overrides use the declared interfaces',
    source: `class Text(private val text: String) : CharSequence {
    override val length: Int get() = text.length
    override fun get(index: Int): Char = text[index]
    override fun subSequence(startIndex: Int, endIndex: Int): CharSequence = text.substring(startIndex, endIndex)
    override fun toString(): String = "description"
}
class OneIterator : Iterator<Int> {
    private var hasItem = true
    override fun hasNext(): Boolean = hasItem
    override fun next(): Int { hasItem = false; return 7 }
}
class Numbers : Collection<Int> by listOf(7) {
    override fun iterator(): Iterator<Int> = OneIterator()
}
fun main() {
    val item: CharSequence = Text("contents")
    println(StringBuilder(item))
    val copy = ArrayList(Numbers())
    val x: Any = copy[0]
    println(x is Int)
    println(x == 7)
    println(copy.hashCode())
}`,
    stdout: 'contents\ntrue\ntrue\n38\n',
  },
  {
    name: 'map and entry equality dispatch through their declared interfaces',
    source: `class Wrapped(private val map: Map<String, Int?>) : Map<String, Int?> by map
class Entry(override val key: String, override val value: Int?) : Map.Entry<String, Int?>
fun main() {
    val map = mapOf("a" to 3, "b" to null)
    println(map == Wrapped(mapOf("a" to 3, "b" to null)))
    println(map == Wrapped(mapOf("a" to 3, "c" to null)))
    val empty: Map<String, Int?> = emptyMap()
    println(empty == Wrapped(empty))
    println(map.entries.first() == Entry("a", 3))
    val mutable = mutableMapOf("a" to 1)
    val view = mutable.values
    val views = hashSetOf(view)
    mutable["b"] = 2
    println(view in views)
}`,
    stdout: 'true\nfalse\ntrue\ntrue\ntrue\n',
  },
  {
    name: 'a new hash key is hashed once for each insertion',
    source: `var hashes = 0
class Key {
    override fun hashCode(): Int { hashes++; return 42 }
}
fun main() {
    val key = Key()
    val map = HashMap<Key, Int>()
    map[key] = 5
    println(hashes)
    val set = HashSet<Key>()
    set.add(key)
    println(hashes)
    set.add(key)
    println(hashes)
}`,
    stdout: '1\n2\n3\n',
  },

  {
    name: 'comparators observe the JVM mutation order of arrays, lists, and sublists',
    source: `fun main() {
    val list = mutableListOf(3, 1, 2)
    list.sortWith(Comparator { a, b -> println(list); a.compareTo(b) })
    println(list)
    val values = arrayOf(3, 1, 2)
    values.sortWith(Comparator { a, b -> println(values.contentToString()); a.compareTo(b) })
    println(values.contentToString())
    val root = mutableListOf(0, 3, 1, 2, 4)
    val view = root.subList(1, 4)
    try {
        view.sortWith(Comparator { a, b ->
            println(view)
            if (view[0] == 1) throw IllegalArgumentException()
            a.compareTo(b)
        })
    } catch (error: IllegalArgumentException) {
        println(root)
    }
}`,
    stdout:
      '[3, 1, 2]\n[3, 1, 2]\n[1, 3, 2]\n[1, 3, 2]\n[1, 2, 3]\n[3, 1, 2]\n[3, 1, 2]\n[1, 3, 2]\n[1, 3, 2]\n[1, 2, 3]\n[3, 1, 2]\n[3, 1, 2]\n[1, 3, 2]\n[0, 1, 3, 2, 4]\n',
  },
  {
    name: 'nonnull captured writes preserve null-check refinements',
    source: `fun main() {
    var count: Int? = 3
    val setCount = { count = 5 }
    if (count != null) { count--; count += 5; println(count + 1) }
    setCount()
    while (count != null && count > 0) count--
    println(count)
    var name: String? = "hello"
    val setName = { name = "home" }
    if (name != null) println(name.length)
    setName()
}`,
    stdout: '8\n0\n5\n',
  },
  {
    name: 'Kotlin indentation and Unicode case properties use JVM predicates',
    source: String.raw`fun main() {
    println("\u3000first\n\u00a0second".trimIndent())
    println("\n\u3000first\n   \n\u00a0third\n".trimIndent().replace(' ', '.'))
    println("|\n|margin\n|".trimMargin().replace('\n', ':'))
    println('\u0085'.isWhitespace())
    println('Ⅳ'.isUpperCase())
    println('ⅳ'.isLowerCase())
    println('Ⓐ'.isUpperCase())
    println('ⓐ'.isLowerCase())
}`,
    stdout: 'first\nsecond\nfirst\n..\nthird\n:margin:\nfalse\ntrue\ntrue\ntrue\ntrue\n',
  },
  {
    name: 'ArrayList removeIf defers structural changes until callbacks finish',
    source: `fun main() {
    val values = mutableListOf("-1", "2", "bad", "-3")
    try { values.removeIf { it.toInt() < 0 } } catch (error: NumberFormatException) { println(values) }
    val list = mutableListOf(0, 1, 2, 3, 4, 5)
    list.subList(1, 5).removeIf { println(list); it % 2 == 0 }
    println(list)
    val set = linkedSetOf(1, 2, 3)
    set.removeIf { println(set); it % 2 == 1 }
    println(set)
}`,
    stdout:
      '[-1, 2, bad, -3]\n[0, 1, 2, 3, 4, 5]\n[0, 1, 2, 3, 4, 5]\n[0, 1, 2, 3, 4, 5]\n[0, 1, 2, 3, 4, 5]\n[0, 1, 3, 5]\n[1, 2, 3]\n[2, 3]\n[2, 3]\n[2]\n',
  },

  {
    name: 'delegate forwarders override inherited implementations through each interface',
    source: `interface Speaker { fun speak(): String }
open class Base : Speaker { override fun speak(): String = "base" }
class Impl : Speaker { override fun speak(): String = "delegate" }
class Both(d: Speaker) : Base(), Speaker by d
class Own(d: Speaker) : Base(), Speaker by d { override fun speak() = "own" }
interface A { fun f(): Any = 3 }
interface B { fun f(): String }
class BImpl : B { override fun f() = "jvm" }
class C(b: B) : A, B by b
fun main() {
    println(Both(Impl()).speak())
    println(Own(Impl()).speak())
    val c = C(BImpl())
    val a: A = c
    val b: B = c
    println(c.f().length)
    println(a.f())
    println(b.f())
}`,
    stdout: 'delegate\nown\n3\njvm\njvm\n',
  },
  {
    name: 'array clone copies the outer storage and keeps shared references',
    source: `fun main() {
    val values = intArrayOf(1, 2, 3)
    val copy = values.clone()
    copy[0] = 9
    println(values.contentToString())
    println(copy.contentToString())
    val rows = arrayOf(values)
    val cloned: Array<IntArray> = rows.clone()
    println(rows === cloned)
    println(rows[0] === cloned[0])
}`,
    stdout: '[1, 2, 3]\n[9, 2, 3]\nfalse\ntrue\n',
  },
  {
    name: 'captures remain stable when later writes target shadowed locals',
    source: `fun main() {
    var value: Any = "old"
    value = "home"
    val printLength = { if (value is String) value.length else 0 }
    val setOther = { var value = 1; value++ }
    setOther()
    println(printLength())
}`,
    stdout: '4\n',
  },

  {
    name: 'deep array formatting abbreviates cycles while expanding reused arrays',
    source: `fun main() {
    val root = arrayOfNulls<Any>(2)
    val nested = arrayOfNulls<Any>(1)
    root[0] = nested
    root[1] = nested
    nested[0] = root
    println(root.contentDeepToString())
    val shared = arrayOf(1, 2)
    println(arrayOf(shared, shared).contentDeepToString())
    val empty: Array<Int>? = null
    println(empty.contentDeepToString())
}`,
    stdout: '[[[...]], [[...]]]\n[[1, 2], [1, 2]]\nnull\n',
  },
  {
    name: 'function and constructor defaults can read earlier parameters',
    source: `fun total(a: Int = 2, b: Int = a + 3) = a + b
class Pairing(val text: String = "hi", val length: Int = text.length)
fun main() {
    println(total())
    println(total(a = 5))
    println(Pairing().length)
    println(Pairing("hello").length)
}`,
    stdout: '7\n13\n2\n5\n',
  },

  {
    name: 'in-order named arguments can precede positional arguments',
    source: `fun point(x: Int, y: Int, z: Int = 7) { println("$x,$y,$z") }
fun main() {
    point(x = 1, 2)
    point(1, y = 2, 3)
    point(z = 3, x = 1, y = 2)
    println(listOf(1, 2).joinToString(separator = ",", "[", "]"))
}`,
    stdout: '1,2,7\n1,2,3\n1,2,3\n[1,2]\n',
  },
  {
    name: 'String and CharSequence overloads preserve return types and delimiters',
    source: `fun main() {
    val text: CharSequence = StringBuilder(" hello ")
    println(text.startsWith(StringBuilder("he"), 1))
    println(text.endsWith("LO ", ignoreCase = true))
    println(text.trim().dropLast(1))
    println(text.trim().takeLast(2))
    println(text.removePrefix(" ").removeSuffix(" "))
    println(text.trim().filter { it != 'l' } is StringBuilder)
    println(text.trim().padEnd(8, '.') is StringBuilder)
    println(text.replaceRange(1..2, "HE"))
    println("report.2024.csv".substringAfterLast('.'))
    println("report.2024.csv".substringBeforeLast('.'))
    println("untitled".substringBefore(':', "none"))
    println("untitled".substringAfterLast(':', "none"))
    val narrowed: String = "hello".takeWhile { it != 'l' }
    println(narrowed)
}`,
    stdout: 'true\ntrue\nhell\nlo\nhello\ntrue\ntrue\n HEllo \ncsv\nreport.2024\nnone\nnone\nhe\n',
  },
  {
    name: 'floating-point literal overflow rounds to infinity',
    source: `fun main() { println(1e309); println(-1.0e400); println(1e39f) }`,
    stdout: 'Infinity\n-Infinity\nInfinity\n',
  },
  {
    name: 'each do-while iteration has its own captured cell',
    source: `fun main() {
    var i = 0
    val reads = mutableListOf<() -> Int>()
    do {
        var x = i++
        reads.add { x++ }
        if (x == 1) continue
    } while (x < 2)
    println(reads.map { it() })
    println(reads.map { it() })
}`,
    stdout: '[0, 1, 2]\n[1, 2, 3]\n',
  },
  {
    name: 'smart casts narrow mutable local reads while assignments retain the declared type',
    source: `fun main() {
    var first: Int? = 3
    if (first != null) println(first--)
    if (first != null) println(++first)
    var second: Int? = 5
    if (second != null) { second += 2; println(second) }
    var third: Int? = 7
    third = third!!
    third--
    println(third)
    var remaining: Int? = 2
    while (remaining != null && remaining > 0) remaining--
    println(remaining)
    second = null
    println(second)
}`,
    stdout: '3\n3\n7\n6\n0\nnull\n',
  },
  {
    name: 'primitive interface properties are boxed across delegated accessors',
    source: `class IntLazy(override val value: Int) : Lazy<Int> {
    override fun isInitialized(): Boolean = true
}
class Wrapper(private val holder: Lazy<Int>) : Lazy<Int> by holder
fun main() {
    val wildcard: Lazy<*> = Wrapper(IntLazy(7))
    val number = wildcard.value
    println(number is Int)
    println(number == 7)
    println(number.hashCode())
}`,
    stdout: 'true\ntrue\n7\n',
  },
  {
    name: 'random-access list predicates compact survivors before shrinking the list',
    source: `fun main() {
    val numbers = mutableListOf(1, 2, 3)
    numbers.removeAll { println(numbers.size); it % 2 == 1 }
    println(numbers)
    val text = mutableListOf("1", "bad", "2")
    try { text.retainAll { it.toInt() > 1 } } catch (e: NumberFormatException) { println(text) }
}`,
    stdout: '3\n3\n3\n[2]\n[1, bad, 2]\n',
  },

  {
    name: 'map copying dispatches the entries of a delegated map',
    source: `class Scores(private val backing: Map<String, Int>) : Map<String, Int> by backing
fun main() {
    val original = Scores(mapOf("a" to 1, "b" to 2))
    println(HashMap(original))
    println(LinkedHashMap(original))
    val copy = mutableMapOf<String, Int>()
    copy.putAll(original)
    println(copy)
}`,
    stdout: '{a=1, b=2}\n{a=1, b=2}\n{a=1, b=2}\n',
  },
  {
    name: 'data classes display and hash arrays by content while keeping reference equality',
    source: `data class Vector(val coords: IntArray?, val names: Array<String?>, val mask: UIntArray)
fun main() {
    val vector = Vector(intArrayOf(1, 2), arrayOf("foo", null), uintArrayOf(0xffffffffu))
    val withoutCoords = vector.copy(coords = null)
    println(vector)
    println(vector.hashCode())
    println(withoutCoords)
    println(withoutCoords.hashCode())
    println(vector == vector.copy(coords = intArrayOf(1, 2)))
}`,
    stdout:
      'Vector(coords=[1, 2], names=[foo, null], mask=UIntArray(storage=[-1]))\n98597669\nVector(coords=null, names=[foo, null], mask=UIntArray(storage=[-1]))\n97642435\nfalse\n',
  },
  {
    name: 'data objects hash their package and enclosing names',
    source: `package lesson
sealed class Status { data object Pending : Status(); data object Done : Status() }
fun main() {
    println(Status.Pending.hashCode())
    println(Status.Done.hashCode())
}`,
    stdout: '1169886993\n1804410952\n',
  },
  {
    name: 'object sorting detects natural runs across the entire input',
    source: `fun main() {
    var comparisons = 0
    val sorted = (128 downTo 1).toMutableList()
    sorted.sortWith(Comparator { a, b -> comparisons++; a.compareTo(b) })
    println(comparisons)
    println(sorted.first())
    println(sorted.last())
    val mixed = (0 until 128).map { if (it < 42) it + 128 else it }.toMutableList()
    comparisons = 0
    var digest = 0
    mixed.sortWith(Comparator { a, b ->
        comparisons++
        digest = digest * 31 + a * 313 + b
        a.compareTo(b)
    })
    println(comparisons)
    println(digest)
    println(mixed.hashCode())
}`,
    stdout: '127\n1\n128\n147\n1754895719\n-618020799\n',
  },

  {
    name: 'Kotlin collection types remain visible with a java.util wildcard import',
    source: `import java.util.*
fun main() {
    val list: List<Int> = ArrayList<Int>()
    val map: Map<String, Int> = HashMap<String, Int>()
    val set: Set<Int> = HashSet<Int>()
    val comparator = Comparator<Int> { a, b -> a - b }
    println(list)
    println(map)
    println(set)
    println(comparator.compare(1, 2))
    println(kotlin.collections.ArrayDeque(listOf(3)))
}`,
    stdout: '[]\n{}\n[]\n-1\n[3]\n',
  },
  {
    name: 'read-only runtime collection markers distinguish Kotlin and Java implementations',
    source: `enum class E { A }
fun main() {
    val empty: Any = emptyList<Int>()
    println(empty is MutableList<*>)
    try { println(empty as MutableList<Int>) } catch (error: ClassCastException) { println(error.message) }
    println(emptyList<Int>().iterator() is MutableIterator<*>)
    println(emptySet<Int>() is MutableSet<*>)
    println(emptyMap<Int, Int>() is MutableMap<*, *>)
    println(emptyMap<Int, Int>().keys is MutableSet<*>)
    println(E.entries is MutableList<*>)
    println(intArrayOf(1).asList().subList(0, 1) is MutableList<*>)
    println(listOf(1) is MutableList<*>)
    println(buildList { add(1) } is MutableList<*>)
}`,
    stdout:
      'false\nkotlin.collections.EmptyList cannot be cast to kotlin.collections.MutableList\nfalse\nfalse\nfalse\nfalse\nfalse\nfalse\ntrue\ntrue\n',
  },
  {
    name: 'Duration conversion ties, infinite arithmetic, and large finite values',
    source: `import kotlin.time.*
import kotlin.time.Duration.Companion.seconds
import kotlin.time.Duration.Companion.days
import kotlin.time.Duration.Companion.nanoseconds
fun main() {
    println(0.5.toDuration(DurationUnit.NANOSECONDS))
    println(2.5.toDuration(DurationUnit.NANOSECONDS))
    println((-1.5).toDuration(DurationUnit.NANOSECONDS))
    println(1.seconds / 0)
    println((-1).seconds / 0)
    println(Duration.INFINITE.inWholeNanoseconds)
    println((-Duration.INFINITE).toLong(DurationUnit.DAYS))
    println((Duration.INFINITE / -2).isNegative())
    println((Duration.INFINITE + 1.seconds).isFinite())
    println(365000L.days + 2.nanoseconds)
    try { println(Duration.ZERO / 0) } catch (error: IllegalArgumentException) { println(error.message) }
    try { println(Duration.INFINITE * 0) } catch (error: IllegalArgumentException) { println(error.message) }
    try { println(Duration.INFINITE - Duration.INFINITE) } catch (error: IllegalArgumentException) { println(error.message) }
}`,
    stdout:
      '1ns\n3ns\n-1ns\nInfinity\n-Infinity\n9223372036854775807\n-9223372036854775808\ntrue\nfalse\n365000d\nDividing zero duration by zero yields an undefined result.\nMultiplying infinite duration by zero yields an undefined result.\nSumming infinite durations of different signs yields an undefined result.\n',
  },
  {
    name: 'Duration scaling with fractional, integral, and non-finite Doubles',
    source: `import kotlin.time.*
import kotlin.time.Duration.Companion.days
import kotlin.time.Duration.Companion.nanoseconds
import kotlin.time.Duration.Companion.seconds
fun main() {
    println(2.seconds * 2.5)
    println(2.seconds / 2.5)
    println(2.5 * 2.seconds)
    println(3 * 2.seconds)
    println(1.nanoseconds * 0.5)
    println((-1).nanoseconds * 0.5)
    println(3.nanoseconds / 2.0)
    println(365000L.days * 0.5)
    println(365000L.days * Double.MAX_VALUE)
    println(1.seconds / -0.0)
    println(Duration.INFINITE / -2.5)
    try { println(Duration.ZERO * Double.POSITIVE_INFINITY) } catch (error: IllegalArgumentException) { println(error.message) }
    try { println(Duration.INFINITE / Double.POSITIVE_INFINITY) } catch (error: IllegalArgumentException) { println(error.message) }
    try { println(1.seconds * Double.NaN) } catch (error: IllegalArgumentException) { println(error.message) }
}`,
    stdout:
      '5s\n800ms\n5s\n6s\n1ns\n0s\n1ns\n182500d\nInfinity\n-Infinity\n-Infinity\nDuration value cannot be NaN.\nDuration value cannot be NaN.\nCannot round NaN value.\n',
  },
  {
    name: 'Float mathematical overloads retain Float precision and signed zero',
    source: `import kotlin.math.*
fun main() {
    val logarithm: Float = ln(2f)
    println(listOf(logarithm, log10(2f), log2(2f), log(27f, 3f), exp(0.5f)))
    println(listOf(sqrt(2f), cbrt(2f), hypot(3f, 4f), log(2f, 1f)))
    println(listOf(sin(1f), cos(1f), tan(1f), asin(0.5f), acos(0.5f), atan(1f), atan2(1f, -1f)))
    println(listOf(floor(-0.1f), ceil(-0.1f), round(-0.5f), truncate(-0.1f), (-0.0f).sign))
}`,
    stdout:
      '[0.6931472, 0.30103, 1.0, 3.0, 1.6487212]\n[1.4142135, 1.2599211, 5.0, NaN]\n[0.84147096, 0.5403023, 1.5574077, 0.5235988, 1.0471976, 0.7853982, 2.3561945]\n[-1.0, -0.0, -0.0, -0.0, -0.0]\n',
  },
  {
    name: 'ArrayList copies use the logical size after removing elements',
    source: `import kotlin.random.Random
fun main() {
    val list = mutableListOf<Int>()
    for (value in 10 downTo 1) list.add(value)
    repeat(7) { list.removeAt(list.lastIndex) }
    println(list.toList())
    println(list.toMutableList())
    println(list.toTypedArray().contentToString())
    println(list.reversed())
    println(list.sorted())
    println(list.distinct())
    println(list.shuffled(Random(7)))
    println(ArrayList(list))
}`,
    stdout: '[10, 9, 8]\n[10, 9, 8]\n[10, 9, 8]\n[8, 9, 10]\n[8, 9, 10]\n[10, 9, 8]\n[9, 10, 8]\n[10, 9, 8]\n',
  },
  {
    name: 'nullable Unit returns preserve null in functions and callbacks',
    source: `fun maybeUnit(take: Boolean): Unit? { if (!take) return null; return Unit }
fun receive(block: () -> Unit?): Unit? = block()
fun fail(): Unit { return error("unit") }
fun main() {
    val callback: () -> Unit? = { null }
    val nonNull: () -> Unit = { "discarded" }
    println(maybeUnit(false))
    println(maybeUnit(true))
    println(callback())
    println(receive { null })
    println(nonNull())
    try { fail() } catch (e: IllegalStateException) { println(e.message) }
}`,
    stdout: 'null\nkotlin.Unit\nnull\nnull\nkotlin.Unit\nunit\n',
  },
  {
    name: 'boxing an inherited primitive narrows the type without adding a default method',
    source: `interface Base {
    val token: Int?
    fun test(): Boolean?
}
interface Narrowed : Base {
    override val token: Int
    override fun test(): Boolean
    companion object { init { println("narrowed") } }
}
interface Child : Narrowed {
    override val token: Int
    override fun test(): Boolean
    companion object { init { println("child") } }
}
class Item : Child {
    override val token = 1
    override fun test() = true
}
interface Generic { fun value(): Any }
interface Specialized : Generic {
    override fun value(): Int
    companion object { init { println("specialized") } }
}
class NumberItem : Specialized { override fun value() = 2 }

fun main() {
    val item: Base = Item()
    println(item.token)
    println(item.test())
    println(NumberItem().value())
}`,
    stdout: '1\ntrue\nspecialized\n2\n',
  },
  {
    name: 'ArrayList subclasses inherit backed mutations, sorting, and list views',
    source: `open class Scores(initial: Collection<Int>) : ArrayList<Int>(initial) {
    override fun add(element: Int): Boolean = super.add(element * 2)
    fun total() = sum()
}
class MoreScores : Scores(listOf(3, 1))
fun main() {
    val scores = MoreScores()
    scores.add(2)
    println(scores)
    println(scores.total())
    val iterator = scores.iterator()
    scores.sortWith(compareBy { it })
    try { println(iterator.next()) } catch (error: ConcurrentModificationException) { println("modified") }
    val view = scores.subList(1, 3)
    view.removeIf { it % 2 == 0 }
    println(scores)
    println(view)
}`,
    stdout: '[3, 1, 4]\n8\nmodified\n[1, 3]\n[3]\n',
  },
  {
    name: 'enum methods can use JVM names absent from java.lang.Enum',
    source: `enum class Color {
    RED;
    fun getName(): String = "custom"
    fun getOrdinal(): Int = 7
}
fun main() {
    println(Color.RED.name)
    println(Color.RED.getName())
    println(Color.RED.ordinal)
    println(Color.RED.getOrdinal())
}`,
    stdout: 'RED\ncustom\n0\n7\n',
  },
  {
    name: 'formatting validates non-argument conversions and combines reuse with other flags',
    source: `import java.util.IllegalFormatException
fun main() {
    for (pattern in listOf(
        "%.2n", "%+n", "%5n", "%05%", "%.2%", "%-5%%5%", "%d %,<d", "%1\\$d %2\\$<d %d", "%d %<<d", "%2\\$<s"
    )) {
        try { println(pattern.format(1234, 5678)) }
        catch (error: IllegalFormatException) { println(error) }
    }
}`,
    stdout:
      "java.util.IllegalFormatPrecisionException: 2\njava.util.IllegalFormatFlagsException: Flags = '+'\njava.util.IllegalFormatWidthException: 5\njava.util.IllegalFormatFlagsException: Flags = '0'\njava.util.IllegalFormatPrecisionException: 2\n%        %\n1234 1,234\n1234 1234 1234\njava.util.DuplicateFormatFlagsException: Flags = '<'\njava.util.MissingFormatArgumentException: Format specifier '%<s'\n",
  },
  {
    name: 'Float formatting selects the nearest decimal and resolves ties to even',
    source: `fun main() {
    println(-3850040.25f)
    println(324442.125f)
    println(-403805.625f)
    println(Float.MIN_VALUE)
    println(Float.MAX_VALUE)
    println(-0f)
}`,
    stdout: '-3850040.2\n324442.12\n-403805.62\n1.4E-45\n3.4028235E38\n-0.0\n',
  },
  {
    name: 'set equality and map views use hash lookup with identity and exception handling',
    source: `var hashCalls = 0
var failHash = false
class Key(val index: Int) {
    override fun hashCode(): Int {
        hashCalls++
        if (failHash) throw NullPointerException("hash")
        return index
    }
    override fun equals(other: Any?): Boolean = other is Key && other.index == index
}
class Candidate(override val key: Key, override val value: String) : MutableMap.MutableEntry<Key, String> {
    override fun setValue(newValue: String): String = error("not writable")
}
class Observed(private val source: Set<Key>) : Set<Key> by source {
    override val size: Int get() { println("size"); return source.size }
    override fun iterator(): Iterator<Key> { println("iterator"); return source.iterator() }
}
fun main() {
    val a = hashSetOf(Key(3), Key(5))
    val b = hashSetOf(Key(3), Key(5))
    hashCalls = 0
    println(a == a)
    println(hashCalls)
    println(a == Observed(b))
    println(hashCalls)
    failHash = true
    println(a == b)
    failHash = false

    val map = mutableMapOf(Key(3) to "a", Key(5) to "b")
    hashCalls = 0
    println(Key(3) in map.keys)
    println(Candidate(Key(5), "b") in map.entries)
    println(map.entries.remove(Candidate(Key(5), "other")))
    println(map.entries.remove(Candidate(Key(5), "b")))
    println(map.keys.remove(Key(3)))
    println(map.isEmpty())
    println(hashCalls)
    val integers = (0 until 1500).toSet()
    println(integers == (0 until 1500).toSet())
    val keys = (0 until 1500).associateWith { it }.keys
    var hits = 0
    repeat(1000) { if (-1 in keys) hits++ }
    println(hits)
}`,
    stdout: 'true\n0\nsize\niterator\ntrue\n2\nfalse\ntrue\ntrue\nfalse\ntrue\ntrue\ntrue\n5\ntrue\n0\n',
  },
  {
    name: 'bulk filtering calls supplied membership and preserves partial ArrayList changes',
    source: `class Allowed : Collection<String> by listOf("a") {
    override fun contains(element: String): Boolean {
        if (element == "!") error("membership")
        return element.equals("a", ignoreCase = true)
    }
}
fun main() {
    val allowed = Allowed()
    val list = mutableListOf("A", "discard", "a", "!", "rest")
    try { list.retainAll(allowed) } catch (error: IllegalStateException) { println(error.message) }
    println(list)

    val root = mutableListOf("outside", "A", "discard", "a", "!", "rest")
    val view = root.subList(1, 5)
    try { view.retainAll(allowed) } catch (error: IllegalStateException) { println(error.message) }
    println(root)
    try { println(view.size) } catch (error: ConcurrentModificationException) { println("invalidated") }

    val set = mutableSetOf("A", "b")
    set.retainAll(allowed)
    println(set)
    val map = linkedMapOf("A" to 1, "b" to 2, "a" to 3)
    map.keys.retainAll(allowed)
    println(map)
    val removed = mutableSetOf("A", "b", "a")
    removed.removeAll(allowed)
    println(removed)
}`,
    stdout: 'membership\n[A, a, !, rest]\nmembership\n[outside, A, a, !, rest]\ninvalidated\n[A]\n{A=1, a=3}\n[A, b]\n',
  },
  {
    name: 'anonymous lambda parameters do not hide a named underscore or prevent local shadowing',
    source: `fun main() {
    val callback: (Int, Int, Int) -> Int = { \`_\`, _, _ -> \`_\` }
    println(callback(7, 2, 3))
    val shadows = { item: Int -> val item = item + 1; item }
    println(shadows(4))
}`,
    stdout: '7\n5\n',
  },
  {
    name: 'compound assignment chooses applicable mutations, writes, and safe accesses',
    source: `class Board(val numbers: MutableList<Int>)
fun value(): Int { println("rhs"); return 3 }
fun add(board: Board?) { board?.numbers += value() }
fun main() {
    var xs = mutableListOf(1)
    xs += 2
    xs += listOf(3, 4)
    println(xs)
    var readOnly: List<Int> = listOf(5)
    readOnly += 6
    println(readOnly)
    val indexed = arrayOf(mutableListOf(7))
    indexed[0] += 8
    println(indexed[0])
    add(null)
    val board = Board(mutableListOf(1))
    add(board)
    println(board.numbers)
}`,
    stdout: '[1, 2, 3, 4]\n[5, 6]\n[7, 8]\nrhs\n[1, 3]\n',
  },
  {
    name: 'signed numeric overloads preserve Kotlin promotions and return types',
    source: `import kotlin.math.*
fun main() {
    println((-5L).sign)
    println(0L.sign)
    println(Long.MAX_VALUE.sign)
    val intMod: Int = (-7L).mod(3)
    val byteMod: Byte = 7L.mod((-3).toByte())
    val shortMod: Short = 7.toByte().mod((-3).toShort())
    val longMod: Long = 7.mod(-3L)
    println(listOf(intMod, byteMod, shortMod, longMod))
    println(listOf((-7).floorDiv(2L), 7L.floorDiv(-2), 7.toByte().floorDiv((-2).toShort()), Long.MIN_VALUE.floorDiv(-1)))
    val single: Float = (-5.5f).mod(2f)
    val mixed: Double = (-5.5f).mod(2.0)
    println(listOf(single, mixed, 7.0.mod(-2f), (-0.0f).mod(3f)))
    println(listOf(2.5f.roundToLong(), (-2.5f).roundToLong(), Float.POSITIVE_INFINITY.roundToLong()))
    println(listOf(Byte.SIZE_BITS, Short.SIZE_BITS, Int.SIZE_BITS, Long.SIZE_BITS, Float.SIZE_BITS, Double.SIZE_BITS))
}`,
    stdout:
      '-1\n0\n1\n[2, -2, -2, -2]\n[-4, -4, -4, -9223372036854775808]\n[0.5, 0.5, -1.0, -0.0]\n[3, -2, 9223372036854775807]\n[8, 16, 32, 64, 32, 64]\n',
  },
  {
    name: 'package-qualified mutable variables support ordinary, compound, and increment assignments',
    source: `package demo
private var count = 1
var scores = mutableListOf(2)
fun main() {
    demo.count++
    demo.count += 3
    demo.count = demo.count + 4
    demo.scores += 3
    println(count)
    println(scores)
}`,
    stdout: '9\n[2, 3]\n',
  },
  {
    name: 'delegated boxed property getters can coexist with primitive helper methods',
    source: `class Wrapper(delegate: Lazy<Int>) : Lazy<Int> by delegate {
    fun getValue(): Int = 7
}
fun main() {
    val wrapper = Wrapper(lazy { 2 })
    println(wrapper.value)
    println(wrapper.getValue())
}`,
    stdout: '2\n7\n',
  },
  {
    name: 'character predicates follow JDK assignments and preserve surrogates',
    source: `fun main() {
    for (code in listOf(0x0378, 0xFFFF, 0xD800, 0xE000, 0x0041, 0x0661)) {
        val c = Char(code)
        println(listOf(c.isDefined(), c.isLetter(), c.isLetterOrDigit(), c.isDigit()))
    }
}`,
    stdout:
      '[false, false, false, false]\n[false, false, false, false]\n[true, false, false, false]\n[true, false, false, false]\n[true, true, true, false]\n[true, false, true, true]\n',
  },
  {
    name: 'interface delegation chooses the most specific inherited iterator',
    source: `class Tracked(val data: MutableList<Int>) : MutableList<Int> by data
class TrackedSet(val data: MutableSet<Int>) : MutableSet<Int> by data
fun main() {
    val list = Tracked(mutableListOf(1, 2, 3))
    val iterator: MutableIterator<Int> = list.iterator()
    println(iterator.next())
    iterator.remove()
    list.add(4)
    println(list.size)
    println(list.data)
    val set = TrackedSet(mutableSetOf(4, 5))
    val setIterator: MutableIterator<Int> = set.iterator()
    println(setIterator.next())
    setIterator.remove()
    println(set.data)
}`,
    stdout: '1\n3\n[2, 3, 4]\n4\n[5]\n',
  },
  {
    name: 'generic superclass constructors use their declared type arguments',
    source: `class Tracked : ArrayList<Int>()
class Sized : ArrayList<String>(4)
fun main() {
    val numbers = Tracked()
    numbers.add(1)
    println(numbers)
    val words = Sized()
    words.add("ready")
    println(words)
}`,
    stdout: '[1]\n[ready]\n',
  },
  {
    name: 'list reversal follows virtual index swaps or two list iterators',
    source: `class Observed : ArrayList<Int>() {
    override fun get(index: Int): Int {
        println("read " + index)
        return super.get(index)
    }
    override fun set(index: Int, element: Int): Int {
        println("write " + index + " " + element + " " + this)
        return super.set(index, element)
    }
}
class Sequential(private val data: MutableList<Int>) : MutableList<Int> by data {
    override fun listIterator(): MutableListIterator<Int> {
        println("forward iterator")
        return data.listIterator()
    }
    override fun listIterator(index: Int): MutableListIterator<Int> {
        println("backward iterator " + index)
        return data.listIterator(index)
    }
}
fun main() {
    val list = Observed()
    list.addAll(listOf(1, 2, 3))
    list.reverse()
    println(list)
    val backing = (1..20).toMutableList()
    val linked = Sequential(backing)
    linked.reverse()
    println(backing)
}`,
    stdout:
      'read 0\nwrite 2 1 [1, 2, 3]\nwrite 0 3 [1, 2, 1]\n[3, 2, 1]\nforward iterator\nbackward iterator 20\n[20, 19, 18, 17, 16, 15, 14, 13, 12, 11, 10, 9, 8, 7, 6, 5, 4, 3, 2, 1]\n',
  },
  {
    name: 'a delegated local can shadow a parameter and a local from an outer block',
    source: `fun check(value: Int) {
    val value by lazy { value + 1 }
    println(value)
    if (true) {
        val value by lazy { value + 1 }
        println(value)
    }
}
fun main() { check(4) }`,
    stdout: '5\n6\n',
  },
  {
    name: 'list equality uses each JVM list implementation’s access order',
    source: `class ObservedIterator(private val data: ListIterator<Int>) : ListIterator<Int> by data {
    override fun next(): Int {
        val value = data.next()
        println("next " + value)
        return value
    }
}
class Observed(private val data: List<Int>) : List<Int> by data {
    override val size: Int get() { println("size"); return data.size }
    override fun isEmpty(): Boolean { println("empty"); return data.isEmpty() }
    override fun iterator(): Iterator<Int> {
        println("iterator")
        return ObservedIterator(data.listIterator())
    }
    override fun listIterator(): ListIterator<Int> {
        println("listIterator")
        return ObservedIterator(data.listIterator())
    }
    override fun get(index: Int): Int {
        println("get " + index)
        return data[index]
    }
}
class Mutation(private val action: () -> Unit) {
    override fun equals(other: Any?): Boolean { action(); return false }
    override fun hashCode(): Int = 0
}
fun main() {
    val other: List<Int> = Observed(listOf(9, 2, 3))
    println(listOf(1, 2, 3) == other)
    println(mutableListOf(1, 2, 3) == other)
    println(mutableListOf(0, 1, 2, 3).subList(1, 4) == other)
    println(buildList { addAll(listOf(1, 2, 3)) } == other)
    println(intArrayOf(1, 2, 3).asList() == other)
    println(emptyList<Int>() == other)
    println(listOf(3, 2, 1).asReversed() == other)
    println(mutableListOf(3, 2, 1).asReversed() == other)
    val left = mutableListOf<Mutation>()
    left.add(Mutation { left.clear() })
    val right = mutableListOf(Mutation {})
    try { println(left == right) } catch (error: ConcurrentModificationException) { println("modified") }
}`,
    stdout:
      'listIterator\nnext 9\nfalse\niterator\nnext 9\nfalse\niterator\nnext 9\nfalse\nsize\nget 0\nfalse\nsize\niterator\nnext 9\nfalse\nempty\nfalse\nsize\niterator\nnext 9\nfalse\nlistIterator\nnext 9\nfalse\nmodified\n',
  },
  {
    name: 'map and collection operators use the array and iterable overloads',
    source: `fun main() {
    val map = mapOf("a" to 1, "b" to 2)
    println(map + listOf("c" to 3, "a" to 4))
    println(map + arrayOf("d" to 4))
    println(map - listOf("a"))
    println(map - arrayOf("b"))
    println(map - arrayOf("a", "b"))
    val mutable = mutableMapOf("a" to 1, "b" to 2)
    mutable += listOf("c" to 3)
    mutable += arrayOf("d" to 4)
    mutable += mapOf("e" to 5)
    mutable -= listOf("a", "b")
    mutable -= arrayOf("d")
    println(mutable)

    println(listOf(1, 2, 1) - arrayOf(1))
    println(setOf(1, 2) + arrayOf(3, 2))
    println(setOf(1, 2) - arrayOf(2))
    val list = mutableListOf(1, 2)
    list += arrayOf(3, 4)
    list -= arrayOf(2, 3)
    println(list)
    val set = mutableSetOf(1, 2)
    set += arrayOf(3, 4)
    set -= arrayOf(1, 4)
    println(set)
    println(list.removeAll(arrayOf(1)))
    println(list.retainAll(arrayOf(4, 5)))
    println(list)
    println(set.removeAll(arrayOf(2)))
    println(set.retainAll(arrayOf(7)))
    println(set)
    println(mutable.keys.removeAll(arrayOf("c")))
    println(mutable.values.retainAll(arrayOf(5)))
    println(mutable)
}`,
    stdout:
      '{a=4, b=2, c=3}\n{a=1, b=2, d=4}\n{b=2}\n{a=1}\n{}\n{c=3, e=5}\n[2]\n[1, 2, 3]\n[1]\n[1, 4]\n[2, 3]\ntrue\nfalse\n[4]\ntrue\ntrue\n[]\ntrue\nfalse\n{e=5}\n',
  },
  {
    name: 'hexadecimal floating parsing applies exponent scaling before rounding',
    source: `fun main() {
    for (text in listOf("0x2p-1075", "0x1.8p-1074", "-0x1p-1075", "0x1p-1074", "0x1.fffffffffffffp1023", "0x1.fffffffffffff8p1023")) {
        println(text.toDoubleOrNull())
    }
    println("0x1.000001p0".toFloat())
    println("0x1.0000010000001p0".toFloat())
    for (text in listOf("0x1p128", "0x1.ffffffp127", "-0x1p128", "0x1.fffffep127", "0x1p-150")) {
        val value = text.toFloat()
        println(value.isInfinite())
        println(value.toDouble())
    }
}`,
    stdout:
      '4.9E-324\n9.9E-324\n-0.0\n4.9E-324\n1.7976931348623157E308\nInfinity\n1.0\n1.0000001\ntrue\nInfinity\ntrue\nInfinity\ntrue\n-Infinity\nfalse\n3.4028234663852886E38\nfalse\n0.0\n',
  },
  {
    name: 'ArrayList subclass rendering interleaves its iterator and element callbacks',
    source: `class Item(private val label: String) {
    override fun toString(): String { println("render " + label); return label }
}
class ItemsIterator : MutableIterator<Item> {
    var index = 0
    override fun hasNext(): Boolean = index < 2
    override fun next(): Item {
        index++
        println("next " + index)
        return Item(index.toString())
    }
    override fun remove() {}
}
class Items : ArrayList<Item>() {
    override fun iterator(): MutableIterator<Item> {
        println("iterator")
        return ItemsIterator()
    }
}
fun main() { println(Items()) }`,
    stdout: 'iterator\nnext 1\nrender 1\nnext 2\nrender 2\n[1, 2]\n',
  },
  {
    name: 'ArrayLists and sublists use fail-fast iterators while rendering elements',
    source: `class Item(private val mutate: () -> Unit) {
    override fun toString(): String {
        mutate()
        return "item"
    }
}
fun main() {
    val list = mutableListOf<Any>()
    list.add(Item { list.add("new") })
    list.add("last")
    try { println(list) } catch (e: ConcurrentModificationException) { println("modified") }
    println(list.size)

    val cleared = mutableListOf<Any>()
    cleared.add(Item { cleared.clear() })
    cleared.add("last")
    try { println(cleared) } catch (e: ConcurrentModificationException) { println("cleared") }
    println(cleared.size)

    val backing = mutableListOf<Any>()
    backing.add(Item { backing.add("new") })
    backing.add("last")
    val view = backing.subList(0, 2)
    try { println(view) } catch (e: ConcurrentModificationException) { println("view modified") }
    println(backing.size)

    val self = mutableListOf<Any>()
    self.add(self)
    println(self)
}`,
    stdout: 'modified\n3\ncleared\n0\nview modified\n3\n[(this Collection)]\n',
  },
  {
    name: 'map value lookup follows live HashMap buckets and LinkedHashMap insertion order',
    source: `class EntryValue(val id: Int, private val visit: (Int) -> Unit = {}) {
    override fun equals(other: Any?): Boolean {
        if (other !is EntryValue) return false
        visit(other.id)
        return false
    }
    override fun hashCode(): Int = id
}
fun check(map: MutableMap<Int, EntryValue>, keyStep: Int) {
    map[keyStep] = EntryValue(1)
    map[2 * keyStep] = EntryValue(2)
    map[4 * keyStep] = EntryValue(4)
    val target = EntryValue(9) { id ->
        println(id)
        if (id == 1) {
            map.remove(2 * keyStep)
            map[3 * keyStep] = EntryValue(3)
        }
        if (id == 2) error("visited removed value")
    }
    println(map.values.contains(target))
}
fun removingCurrent(map: MutableMap<Int, EntryValue>, keyStep: Int) {
    map[keyStep] = EntryValue(1)
    map[2 * keyStep] = EntryValue(2)
    println(map.containsValue(EntryValue(9) { id ->
        println(id)
        if (id == 1) map.remove(keyStep)
    }))
}
fun main() {
    check(HashMap(32), 1)
    check(HashMap(32), 32)
    check(LinkedHashMap(), 1)
    removingCurrent(HashMap(32), 32)
    removingCurrent(LinkedHashMap(), 1)
    val view = linkedMapOf(1 to EntryValue(1), 2 to EntryValue(2))
    try {
        view.values.remove(EntryValue(9) { view.remove(2) })
    } catch (e: ConcurrentModificationException) { println("modified") }
}`,
    stdout: '1\n3\n4\nfalse\n1\n4\n3\nfalse\n1\n4\n3\nfalse\n1\n2\nfalse\n1\nfalse\nmodified\n',
  },
  {
    name: 'digits and character array ranges use Kotlin JVM values and bounds',
    source: `fun main() {
    println(0.digitToChar())
    println(9.digitToChar())
    println(10.digitToChar(11))
    println(35.digitToChar(36))
    for (digit in listOf(-1, 10)) {
        try { println(digit.digitToChar()) } catch (e: IllegalArgumentException) { println(e.message) }
    }
    for ((digit, radix) in listOf(0 to 1, -1 to 16, 16 to 16, 8 to 37)) {
        try { println(digit.digitToChar(radix)) } catch (e: IllegalArgumentException) { println(e.message) }
    }
    val chars = charArrayOf('a', 'b', 'c')
    println(String(chars, 1, 2))
    println(String(chars, 3, 0))
    for ((offset, length) in listOf(-1 to 0, 0 to -1, 2 to 2, Int.MAX_VALUE to 1)) {
        try { println(String(chars, offset, length)) } catch (e: Exception) { println(e) }
    }
}`,
    stdout:
      '0\n9\nA\nZ\nInt -1 is not a decimal digit\nInt 10 is not a decimal digit\nInvalid radix: 1. Valid radix values are in range 2..36\nDigit -1 does not represent a valid digit in radix 16\nDigit 16 does not represent a valid digit in radix 16\nInvalid radix: 37. Valid radix values are in range 2..36\nbc\n\njava.lang.StringIndexOutOfBoundsException: Range [-1, -1 + 0) out of bounds for length 3\njava.lang.StringIndexOutOfBoundsException: Range [0, 0 + -1) out of bounds for length 3\njava.lang.StringIndexOutOfBoundsException: Range [2, 2 + 2) out of bounds for length 3\njava.lang.StringIndexOutOfBoundsException: Range [2147483647, 2147483647 + 1) out of bounds for length 3\n',
  },
  {
    name: 'character array concatenation distinguishes an inverted range from an out-of-bounds range',
    source: `fun main() {
    val chars = charArrayOf('a', 'b', 'c')
    println(chars.concatToString(1, 3))
    for ((start, end) in listOf(-1 to 0, 0 to -1, 2 to 4, 2 to 1, 4 to 4)) {
        try { println(chars.concatToString(start, end)) } catch (e: Exception) { println(e) }
    }
}`,
    stdout:
      'bc\njava.lang.IndexOutOfBoundsException: startIndex: -1, endIndex: 0, size: 3\njava.lang.IllegalArgumentException: startIndex: 0 > endIndex: -1\njava.lang.IndexOutOfBoundsException: startIndex: 2, endIndex: 4, size: 3\njava.lang.IllegalArgumentException: startIndex: 2 > endIndex: 1\njava.lang.IndexOutOfBoundsException: startIndex: 4, endIndex: 4, size: 3\n',
  },
  {
    name: 'inherited implementations and later overrides dispatch through interface references',
    source: `open class Animal { fun speak() = "animal" }
interface Speaker { fun speak(): String }
class Dog : Animal(), Speaker
open class Cat { open fun purr() = "purr"; val lives = 9 }
interface Purrer { fun purr(): String; val lives: Int }
open class Tom : Cat(), Purrer
class Kitten : Tom() { override fun purr() = "kitten" }
interface NumberSource { val value: Number }
open class IntSource { val value: Int = 1 }
class Value : IntSource(), NumberSource
fun main() {
    println(Dog().speak())
    val speaker: Speaker = Dog()
    println(speaker.speak())
    val purrer: Purrer = Tom()
    println(purrer.purr() + purrer.lives)
    val kitten: Purrer = Kitten()
    println(kitten.purr())
    val number: NumberSource = Value()
    println(number.value)
}`,
    stdout: 'animal\nanimal\npurr9\nkitten\n1\n',
  },
  {
    name: 'assignment and increment through super call the parent accessors directly',
    source: `open class Parent {
    open var value = 1
    protected var counter = 2
}
class Child : Parent() {
    override var value: Int
        get() = super.value + 1
        set(value) { super.value = value * 2 }
    fun exercise() {
        value = 3
        println(value)
        super.value += 3
        println(value)
        println(super.value++)
        println(++super.value)
        super.counter += 2
        println(super.counter)
    }
}
interface DefaultState {
    var amount: Int
        get() = 1
        set(value) { println("interface " + value) }
}
class UsesInterface : DefaultState {
    override var amount: Int
        get() = super.amount + 1
        set(value) { super.amount = value }
}
fun main() {
    Child().exercise()
    val state = UsesInterface()
    state.amount = 5
    println(state.amount)
}`,
    stdout: '7\n10\n9\n11\n4\ninterface 5\n2\n',
  },
  {
    name: 'a shared interface root dispatches to the most specific default',
    source: `interface Base { fun move() = "base" }
interface First : Base { override fun move() = "first" }
interface Second : Base
class Diamond : First, Second
interface Walker { fun walk() = "walk" }
interface Swimmer { fun walk() = "swim" }
class Duck : Walker, Swimmer {
    override fun walk() = "both"
}
fun main() { println(Diamond().move()); println(Duck().walk()) }`,
    stdout: 'first\nboth\n',
  },
  {
    name: 'ArrayDeque rendering is fail-fast and ListBuilder rendering keeps its initial range',
    source: `class Rendered(private val mutate: () -> Unit) {
    override fun toString(): String { mutate(); return "item" }
}
fun main() {
    val deque = ArrayDeque<Any>()
    deque.add(Rendered { deque.add("new") })
    deque.add("last")
    try { println(deque) } catch (error: ConcurrentModificationException) { println("added") }
    println(deque.size)
    deque.clear()
    deque.add(Rendered { deque.clear() })
    deque.add("last")
    try { println(deque) } catch (error: ConcurrentModificationException) { println("cleared") }

    deque.add(Rendered { deque.add("new") })
    deque.add("last")
    val view = deque.subList(0, 2)
    try { println(view) } catch (error: ConcurrentModificationException) { println("view changed") }

    buildList<Any> {
        val builder = this
        add(Rendered { builder.add("new") })
        add("last")
        println(this)
        println(size)
    }
    buildList<Any> {
        val builder = this
        add(Rendered { builder.clear() })
        add("last")
        println(this)
        println(size)
    }
}`,
    stdout: 'added\n3\ncleared\nview changed\n[item, last]\n3\n[item, null]\n0\n',
  },
  {
    name: 'hash map equality checks live iterator versions only on advancement',
    source: `class Other(val target: MutableMap<Int, Int>, val at: Int) : Map<Int, Int> by mapOf(1 to 1, 2 to 2) {
    override fun get(key: Int): Int? {
        if (key == at) target.remove(2)
        return key
    }
}
fun main() {
    for (hash in listOf(true, false)) {
        for (at in listOf(1, 2)) {
            val map = if (hash) hashMapOf(1 to 1, 2 to 2) else linkedMapOf(1 to 1, 2 to 2)
            try { println(map == Other(map, at)) } catch (e: Exception) { println(e) }
            println(map)
        }
    }
}`,
    stdout:
      'java.util.ConcurrentModificationException\n{1=1}\ntrue\n{1=1}\njava.util.ConcurrentModificationException\n{1=1}\ntrue\n{1=1}\n',
  },
  {
    name: 'singleton lookup skips hashing and native getOrDefault looks up one key',
    source: `var hashes = 0
var equalities = 0
class Key(private val value: Int) {
    override fun equals(other: Any?): Boolean {
        equalities++
        return other is Key && value == other.value
    }
    override fun hashCode(): Int {
        hashes++
        return value
    }
}
class Observed : Map<Key, Int?> by emptyMap<Key, Int?>() {
    override fun get(key: Key): Int? { println("get"); return null }
    override fun containsKey(key: Key): Boolean {
        println("contains")
        return false
    }
}
fun main() {
    val key = Key(1)
    val set = setOf(key)
    val map = mapOf(key to 7)
    println(hashes)
    println(set.contains(key))
    println(map[key])
    println(map.getOrDefault(Key(2), 9))
    println(hashes)
    println(equalities)
    println(map.hashCode())
    println(hashes)

    val hashMap = hashMapOf<Key, Int?>(key to null)
    hashes = 0
    println(hashMap.getOrDefault(Key(1), 9))
    println(hashes)
    hashes = 0
    println(hashMap.getOrDefault(Key(2), 9))
    println(hashes)
    println(Observed().getOrDefault(key, 9))
}`,
    stdout: '0\ntrue\n7\n9\n0\n3\n6\n1\nnull\n1\n9\n1\nget\ncontains\n9\n',
  },
  {
    name: 'mixed signed range endpoints widen to the JVM range type',
    source: `fun main() {
    val byte: Byte = 1
    val short: Short = 2
    val int = 4
    val long = 5L
    println((byte..short).toList())
    println((byte..int).toList())
    println((byte..long).toList())
    println((short..<int).toList())
    println((short..<long).toList())
    println((int..<long).toList())
    println((1L..<int).toList())
    println((1L..<short).toList())
    println((byte..<Int.MIN_VALUE).toList())
    println((short..<Long.MIN_VALUE).toList())
}`,
    stdout: '[1, 2]\n[1, 2, 3, 4]\n[1, 2, 3, 4, 5]\n[2, 3]\n[2, 3, 4]\n[4]\n[1, 2, 3]\n[1]\n[]\n[]\n',
  },
  {
    name: 'star-projected collections can read, search, and remove elements',
    source: `fun main() {
    val values: MutableList<*> = mutableListOf(1, 2)
    println(values[0])
    println(values.contains("a"))
    println(values.remove("a"))
    println(values.indexOf("a"))
    println(values.addAll(emptyList()))
    val array: Array<*> = arrayOf(3)
    println(array[0])
    println(array.contains("a"))
    val map: MutableMap<*, *> = mutableMapOf("a" to 4)
    println(map["a"])
    println(map.containsKey("a"))
    println(map.containsValue(4))
    println(map.remove("x"))
}`,
    stdout: '1\nfalse\nfalse\n-1\nfalse\n3\nfalse\n4\ntrue\ntrue\nnull\n',
  },
  {
    name: 'text ranges use the JVM builder callbacks and bounds',
    source: `class Logged : CharSequence {
    override val length: Int
        get() { println("length"); return 3 }
    override fun get(index: Int): Char {
        println("get $index")
        return "abc"[index]
    }
    override fun subSequence(startIndex: Int, endIndex: Int): CharSequence {
        println("subSequence $startIndex $endIndex")
        return "abc".subSequence(startIndex, endIndex)
    }
}

fun main() {
    println("abc".replaceRange(1..1, "x"))
    println("abc".removeRange(100, 100))
    try { println("abc".replaceRange(5, 6, "x")) }
    catch (e: IndexOutOfBoundsException) { println(e.message) }
    try { println("abc".removeRange(1, 100)) }
    catch (e: NegativeArraySizeException) { println(e.message) }
    val s = Logged()
    println(s.replaceRange(1, 2, "X"))
    println(s.removeRange(1, 2))
    println(s.removeRange(12, 12))
}`,
    stdout:
      'axc\nabc\nRange [0, 5) out of bounds for length 3\n-96\nlength\nget 0\nlength\nlength\nget 2\naXc\nlength\nlength\nget 0\nlength\nlength\nget 2\nac\nlength\nsubSequence 0 3\nabc\n',
  },
  {
    name: 'collection subtraction, reverse traversal, and flattening use JVM callbacks',
    source: `class Sequential(private val items: List<Int> = listOf(1, 2, 3)) : List<Int> by items {
    override val size: Int get() = 3
    override fun get(index: Int): Int {
        println("get $index")
        return index + 1
    }
    override fun listIterator(index: Int): ListIterator<Int> {
        println("listIterator $index")
        return listOf(1, 2, 3).listIterator(index)
    }
    override fun iterator(): Iterator<Int> {
        println("iterator")
        return listOf(1, 2, 3).iterator()
    }
}
class Single(private val items: List<Int> = listOf(2)) : List<Int> by items {
    override val size: Int get() = 1
    override fun get(index: Int): Int { println("get $index"); return 2 }
    override fun iterator(): Iterator<Int> { println("iterator"); return listOf(2).iterator() }
}
class Membership(private val items: Set<Int> = setOf(2)) : Set<Int> by items {
    override val size: Int get() = 1
    override fun iterator(): Iterator<Int> { println("iteration"); return listOf(2).iterator() }
    override fun contains(element: Int): Boolean { println("contains $element"); return element == 2 }
}
fun main() {
    val m = Membership()
    println(listOf(1, 2, 3) - m)
    println(linkedSetOf(1, 2, 3) - m)
    println(Sequential().takeLast(2))
    println(Sequential().takeLastWhile { it > 1 })
    println(Sequential().dropLastWhile { it > 2 })
    for (take in listOf(true, false)) {
        val list = arrayListOf(1, 2, 3)
        try {
            if (take) list.takeLastWhile { list.clear(); true }
            else list.dropLastWhile { list.clear(); true }
        } catch (e: ConcurrentModificationException) { println("modified") }
    }
    val singleton = Single()
    println(listOf(1).flatMap { singleton })
    println(listOf(singleton).flatten())
    println(mapOf("key" to 1).flatMap { singleton })
}`,
    stdout:
      'contains 1\ncontains 2\ncontains 3\n[1, 3]\ncontains 1\ncontains 2\ncontains 3\n[1, 3]\nlistIterator 1\n[2, 3]\nlistIterator 3\n[2, 3]\nlistIterator 3\niterator\n[1, 2]\nmodified\nmodified\niterator\n[2]\niterator\n[2]\niterator\n[2]\n',
  },
  {
    name: 'array searches and seeded random sampling support primitive overloads',
    source: `import kotlin.random.Random

fun main() {
    val seed = Random(71)
    println(longArrayOf(1, 2, 3).random(seed))
    println(charArrayOf('a', 'b', 'c').randomOrNull(seed))
    println(arrayOf("x", "y", "z").random(seed))
    println(intArrayOf().randomOrNull())
    try { charArrayOf().random(seed) }
    catch (e: NoSuchElementException) { println(e.message) }
    val values = intArrayOf(1, 2, 3)
    println(values.lastOrNull { v ->
        println("visit $v")
        if (v == 2) values[1] = 9
        v < 3
    })
    println(arrayOf("abc", "def").findLast { it.startsWith("a") })
    println(booleanArrayOf(true, false).lastOrNull { it })
}`,
    stdout: '1\nc\ny\nnull\nArray is empty.\nvisit 3\nvisit 2\n2\nabc\ntrue\n',
  },
  {
    name: 'lambda control statements infer Unit and exhaustive branches retain their value',
    source: `fun main() {
    val n = 3
    val p = true
    println(5.let { if (it > 2) { println(it) } else if (it > 1) { println(-it) } })
    println(n.let { when (it) { 3 -> println("matched") } })
    println(listOf(1, 2).map { if (it > 1) println(it) })
    val fn = { x: Int -> if (x > 1) println(x) }
    println(fn(4))
    println(n.let { if (p) 2 else if (!p) 4 })
    println(n.let { when (it) { 3 -> 9 } })
    println(n.let { try { if (it > 1) 4 } finally { println("finally") } })
    println(p.let { when (it) { true -> 1; false -> 2 } })
}`,
    stdout:
      '5\nkotlin.Unit\nmatched\nkotlin.Unit\n2\n[kotlin.Unit, kotlin.Unit]\n4\nkotlin.Unit\nkotlin.Unit\nkotlin.Unit\nfinally\nkotlin.Unit\n1\n',
  },
  {
    name: 'list hashing and searches follow the backing list modification checks',
    source: `class Key(private val change: () -> Unit, private val number: Int = 1) {
    override fun hashCode(): Int { change(); return number }
    override fun equals(other: Any?): Boolean { change(); return true }
}
fun main() {
    for (kind in 0..2) {
        val root: MutableList<Key> = if (kind == 2) ArrayDeque<Key>() else ArrayList<Key>()
        root.add(Key({ root.clear() }))
        root.add(Key({}))
        val view = if (kind == 1) root.subList(0, 1) else root
        try { println(view.hashCode()) }
        catch (e: ConcurrentModificationException) { println("hash detected") }
    }
    for (kind in 0..3) {
        val root = arrayListOf(Key({}), Key({}))
        val view = if (kind == 3) root else root.subList(0, 2)
        val key = Key({ root.clear() })
        try {
            when (kind) {
                0 -> println(view.indexOf(key))
                1 -> println(view.lastIndexOf(key))
                else -> println(view.contains(key))
            }
        } catch (e: ConcurrentModificationException) { println("search detected") }
    }
    var list: MutableList<Key>? = null
    val built = buildList {
        list = this
        add(Key({ list!![1] = Key({}, 9) }))
        add(Key({}, 2))
        println(hashCode())
    }
    println(built.size)
}`,
    stdout:
      'hash detected\nhash detected\nhash detected\nsearch detected\nsearch detected\nsearch detected\ntrue\n1001\n2\n',
  },
  {
    name: 'array ranges use JVM sorting and bounds, and unsplit results preserve list mutability',
    source: `@OptIn(ExperimentalUnsignedTypes::class)
fun main() {
    val numbers = intArrayOf(3, 1, 2, 0)
    numbers.sort(toIndex = 3)
    println(numbers.toList())
    numbers.sortDescending(0, 3)
    println(numbers.toList())
    val letters = charArrayOf('d', 'a', 'b', 'c')
    letters.reverse(1, 4)
    println(letters.concatToString())
    letters.sort(1, 4)
    println(letters.concatToString())
    val unsigned = uintArrayOf(5u, 8u, 2u, 1u)
    unsigned.sortDescending(1, 4)
    println(unsigned.toList())
    val words = arrayOf("b", "A", "a", "c")
    words.sortWith(Comparator { a, b -> b.compareTo(a, ignoreCase = true) }, 0, 3)
    println(words.toList())
    words.sort(1, 4)
    println(words.toList())
    words.sortDescending(0, 3)
    println(words.toList())
    try { numbers.sort(0, 7) }
    catch (e: Exception) { println(e) }
    try { numbers.reverse(0, 7) }
    catch (e: Exception) { println(e) }
    try { numbers.sort(7, -1) }
    catch (e: Exception) { println(e) }
    for (parts in listOf("hello".split(','), "a,b".split(",", limit = 1), "ab".split(',', '.'), "a,b".split(','))) {
        try {
            (parts as MutableList<String>).add("x")
            println(parts)
        } catch (e: UnsupportedOperationException) { println("fixed") }
    }
}`,
    stdout:
      '[1, 2, 3, 0]\n[3, 2, 1, 0]\ndcba\ndabc\n[5, 8, 2, 1]\n[b, A, a, c]\n[b, A, a, c]\n[b, a, A, c]\njava.lang.ArrayIndexOutOfBoundsException: Array index out of range: 7\njava.lang.IndexOutOfBoundsException: fromIndex: 0, toIndex: 7, size: 4\njava.lang.IllegalArgumentException: fromIndex(7) > toIndex(-1)\nfixed\nfixed\n[ab, x]\n[a, b, x]\n',
  },
  {
    name: 'StringBuilder sequence reads observe the JVM backing storage and validation order',
    source: `class Observed(private val edit: () -> Unit) : CharSequence {
    override val length: Int get() { println("length"); return 2 }
    override fun get(index: Int): Char {
        println("read $index")
        if (index == 0) edit()
        return "bc"[index]
    }
    override fun subSequence(startIndex: Int, endIndex: Int): CharSequence = "bc".substring(startIndex, endIndex)
    override fun toString(): String = "label"
}
fun main() {
    for (position in 0..3) {
        val builder = StringBuilder("abc")
        builder.insert(position, builder as CharSequence)
        println(builder.toString())
    }
    val builder = StringBuilder("a")
    builder.append(Observed({ builder.append("x") }))
    println(builder.toString())
    builder.setLength(1)
    builder.append(Observed({ builder.setLength(0) }))
    println(builder.toString())

    val grown = StringBuilder(1).append("a")
    grown.append(Observed({ grown.setCharAt(0, 'X') }))
    println(grown.toString())
    val retained = StringBuilder(8).append("a")
    retained.append(Observed({ retained.setCharAt(0, 'X') }))
    println(retained.toString())
    for (offset in listOf(-1, 9)) {
        try { builder.insert(offset, Observed({ println("unexpected") })) }
        catch (e: IndexOutOfBoundsException) { println(e.message) }
    }
    println(Observed({}).padStart(4, '_').toString())
    println(Observed({}).padEnd(4, '_').toString())
}`,
    stdout:
      'abcabc\naaaabc\nababac\nabcabc\nlength\nlength\nread 0\nread 1\nabc\nlength\nlength\nread 0\nread 1\nabc\nlength\nlength\nread 0\nread 1\nabc\nlength\nlength\nread 0\nread 1\nXbc\nlength\nRange [-1, 3) out of bounds for length 3\nlength\nRange [9, 3) out of bounds for length 3\nlength\nlength\nlength\nlength\nread 0\nread 1\n__bc\nlength\nlength\nlength\nread 0\nread 1\nlength\nbc__\n',
  },
  {
    name: 'collection callbacks respect reference identity, live hashing, and builder capacity',
    source: `class Key(val value: Int, val callback: () -> Unit = {}) {
    override fun hashCode(): Int { callback(); return value }
    override fun equals(other: Any?): Boolean {
        println("equals")
        return other is Key && other.value == value
    }
}
fun describe(value: Key?) {
    when (value) {
        (null) -> println("null")
        else -> println("value")
    }
}
fun main() {
    val key = Key(1)
    println(arrayOf(key).contentEquals(arrayOf(key)))
    val a = hashMapOf(key to key).entries.first()
    println(a == a)
    println(a == hashMapOf(key to key).entries.first())
    describe(key)
    describe(null)
    for (linked in listOf(false, true)) {
        val map: MutableMap<Key, Int> = if (linked) LinkedHashMap<Key, Int>(4) else HashMap<Key, Int>(4)
        map[Key(1)] = 10
        map[Key(2)] = 20
        map[Key(3)] = 30
        println(map.getOrDefault(Key(1, { map[Key(4)] = 40 }), 7))
        println(map.size)
    }
    val set = linkedSetOf<Key>()
    var modify = false
    set.add(Key(1, { if (modify) set.clear() }))
    set.add(Key(2))
    modify = true
    try { println(set.hashCode()) }
    catch (e: ConcurrentModificationException) { println("set modified") }
    for (view in listOf(false, true)) {
        val map = linkedMapOf<Int, Key>()
        map[1] = Key(1, { map.clear() })
        map[2] = Key(2)
        try { println(if (view) map.entries.hashCode() else map.hashCode()) }
        catch (e: ConcurrentModificationException) { println("map modified") }
    }

    val captured: Int
    println(buildList(2) { captured = 4; add(1); add(2) })
    println(captured)
    println(buildSet(3) { add(2); add(1); add(2) })
    println(buildMap(4) { put(2, 3); put(1, 4) })
    try { buildList<Int>(-1) {} } catch (e: IllegalArgumentException) { println(e.message) }
    try { buildSet<Int>(-1) {} } catch (e: IllegalArgumentException) { println(e.message) }
    try { buildMap<Int, Int>(-1) {} } catch (e: IllegalArgumentException) { println(e.message) }
}`,
    stdout:
      'true\ntrue\ntrue\nvalue\nnull\n7\n4\n7\n4\nset modified\nmap modified\nmap modified\n[1, 2]\n4\n[2, 1]\n{2=3, 1=4}\ncapacity must be non-negative.\ncapacity must be non-negative.\ncapacity must be non-negative.\n',
  },
  {
    name: 'StringBuilder nullable character arrays use JVM member overloads',
    source: `fun main() {
    val empty: CharArray? = null
    try { println(StringBuilder("ab").append(empty)) } catch (e: Exception) { println(e) }
    try { println(StringBuilder("ab").insert(1, empty)) } catch (e: Exception) { println(e) }
    println(StringBuilder().appendLine(empty).append('!'))
}`,
    stdout:
      'java.lang.NullPointerException: Cannot read the array length because "str" is null\njava.lang.NullPointerException: Cannot read the array length because "str" is null\nnull\n!\n',
  },
  {
    name: 'Comparable clamps and conditional numeric selector overloads match Kotlin',
    source: `class Bound(private val n: Int) : Comparable<Bound> {
    override fun compareTo(other: Bound): Int = n.compareTo(other.n)
    override fun toString(): String = "Bound($n)"
}
fun main() {
    println("z".coerceIn("a".."m"))
    println("b".coerceIn("a", null))
    println("b".coerceAtLeast("c"))
    println("b".coerceAtMost("a"))
    println(Bound(5).coerceIn(Bound(1), Bound(3)))
    println(Bound(5).coerceIn(Bound(1)..Bound(3)))
    try { println("a".coerceIn("d".."b")) } catch (e: IllegalArgumentException) { println(e.message) }
    println(listOf(1, 2).sumOf { if (it == 1) 1 else 2L })
    println(listOf(1, 2).sumOf { when (it) { 1 -> 1; else -> 2L } })
    println(intArrayOf(1, 2).sumOf { if (it == 1) 1 else 2L })
    println(listOf(1, 2).sumOf { try { if (it == 1) 1 else 2L } finally { Unit } })
}`,
    stdout: 'm\nb\nc\na\nBound(3)\nBound(3)\nCannot coerce value to an empty range: d..b.\n3\n3\n3\n3\n',
  },
  {
    name: 'reversed and moving list views and map entries preserve JVM iteration',
    source: `class Checks(private val items: List<Int> = listOf(2)) : Collection<Int> by items {
    override fun contains(element: Int): Boolean { println("contains $element"); return element == 2 }
}
class WindowValue(private val label: String, private val change: () -> Unit = {}) {
    override fun toString(): String { change(); return label }
    override fun hashCode(): Int { change(); return label.length }
}
fun main() {
    for (indexed in listOf(false, true)) {
        val backing = mutableListOf(1, 2, 3)
        val reverse = backing.asReversed()
        try {
            if (indexed) reverse.addAll(1, reverse) else reverse.addAll(reverse)
        } catch (e: ConcurrentModificationException) { println("concurrent") }
        println(backing)
    }
    val origin = mutableListOf(1, 2, 3)
    val reverse = origin.asReversed()
    reverse.removeAll(Checks())
    println(origin)
    origin.add(2)
    reverse.retainAll(Checks())
    println(origin)

    for (hash in listOf(false, true)) {
        val values = mutableListOf<WindowValue>()
        values.add(WindowValue("first", { values[1] = WindowValue("longer") }))
        values.add(WindowValue("old"))
        values.windowed(2) { window ->
            if (hash) println(window.hashCode()) else println(window)
        }
    }
    val singleton = mapOf("key" to 4)
    val keys = singleton.keys as MutableSet<String>
    val vals = singleton.values as MutableCollection<Int>
    println(keys.remove("absent"))
    println(vals.remove(5))
    try { println(vals.remove(4)) } catch (e: UnsupportedOperationException) { println("immutable") }

    val map = mutableMapOf("key" to 4)
    val entry = map.entries.iterator().next()
    println(entry === map.iterator().next())
    println(entry === map.entries.iterator().next())
    map.remove("key")
    map["key"] = 5
    println(entry === map.entries.iterator().next())
    println(entry.value)
    val built = buildMap { put("key", 1); println(entries.first() === entries.first()) }
    println(built.entries.first() === built.entries.first())
}`,
    stdout:
      'concurrent\n[3, 1, 2, 3]\nconcurrent\n[1, 2, 3, 3]\ncontains 3\ncontains 2\ncontains 1\n[1, 3]\ncontains 2\ncontains 3\ncontains 1\n[2]\n[first, longer]\n1122\nfalse\nfalse\nimmutable\ntrue\ntrue\nfalse\n4\nfalse\nfalse\n',
  },
  {
    name: 'unsigned progressions, sums, bit operations and numeric parsing',
    source: `fun main() {
    for (i in 1u..3u) print(i)
    println()
    println((0u until 4u).toList())
    println((5u downTo 1u step 2).toList())
    println((1u..4u).first)
    println((1uL..3uL).sum())
    println(listOf(3u, 1u).sum())
    println(arrayOf(3uL, 1uL).sum())
    println((UInt.MAX_VALUE - 2u..UInt.MAX_VALUE).toList())
    println((ULong.MAX_VALUE downTo ULong.MAX_VALUE - 4uL step 2).toList())
    println((0u..<0u).firstOrNull())
    println((1uL..4uL).reversed().last())
    println(2uL in (1u..3u))
    println(ULong.MAX_VALUE in (1u..3u))
    println(5uL shl 2)
    println(5uL and 3uL)
    println(5u.inv())
    println(5u.floorDiv(2u))
    println("12".toULong())
    println("ff".toUByte(16))
    println("g".toUIntOrNull(16))
    println("18446744073709551616".toULongOrNull())
    try { println("-1".toULong()) } catch (e: Exception) { println(e) }
}`,
    stdout:
      "123\n[0, 1, 2, 3]\n[5, 3, 1]\n1\n6\n4\n4\n[4294967293, 4294967294, 4294967295]\n[18446744073709551615, 18446744073709551613, 18446744073709551611]\nnull\n1\ntrue\nfalse\n20\n1\n4294967290\n2\n12\n255\nnull\nnull\njava.lang.NumberFormatException: Invalid number format: '-1'\n",
  },
  {
    name: 'unsigned arithmetic and narrow radix parsing follow Kotlin numeric rules',
    source: `fun main() {
    println("7f".toByte(16))
    println("-80".toByte(16))
    println("80".toByteOrNull(16))
    println("100".toShortOrNull(2))
    println("-8000".toShort(16))
    println("8000".toShortOrNull(16))
    try { println("80".toByte(16)) } catch (e: Exception) { println(e) }
    try { println("g".toShort(16)) } catch (e: Exception) { println(e) }
    try { println("1".toByteOrNull(1)) } catch (e: Exception) { println(e) }
    for (word in listOf("ǳabc", "ǆabc", "ǅabc", "ßabc", "𐐨abc")) println(word.capitalize())
    val byte: UByte = 255u
    val short: UShort = 256u
    val int: UInt = 4_294_967_295u
    val long: ULong = 4_294_967_296uL
    println(byte.compareTo(short))
    println(int.compareTo(long))
    println(long.compareTo(int))
    println(int.plus(1u))
    println(byte.plus(short))
    println(0u.minus(1u))
    println(int.times(2u))
    println(long.div(short))
    println(long.rem(7u))
    println(byte.inc())
    println(0uL.dec())
    try { println(int.div(0u)) } catch (e: ArithmeticException) { println(e.message) }
}`,
    stdout:
      '127\n-128\nnull\n4\n-32768\nnull\njava.lang.NumberFormatException: Value out of range. Value:"80" Radix:16\njava.lang.NumberFormatException: For input string: "g" under radix 16\njava.lang.IllegalArgumentException: radix 1 was not in valid range 2..36\nǲabc\nǅabc\nǅabc\nSSabc\n𐐨abc\n-1\n-1\n1\n0\n511\n4294967295\n4294967294\n16777216\n4\n0\n18446744073709551615\n/ by zero\n',
  },
  {
    name: 'reentrant builder recoding and enum list identity match Kotlin JVM',
    source: `class EncodedInput(val destination: StringBuilder) : CharSequence by "xy" {
    override fun get(index: Int): Char {
        if (index == 0) destination.append('λ')
        return "xy"[index]
    }
}
enum class Direction { LEFT, RIGHT }
enum class NoEntries {}
fun main() {
    for (capacity in listOf(2, 3, 16)) {
        val builder = StringBuilder(capacity).append("abc")
        builder.insert(1, EncodedInput(builder))
        println(builder.toString().map { it.code })
        for (index in 3..4) {
            try { println(builder[index].code) } catch (e: Exception) { println(e) }
        }
        val sequence: CharSequence = builder
        try { println(sequence[4].code) } catch (e: Exception) { println(e) }
    }
    val list = Direction.entries
    println(list === Direction.entries)
    println(NoEntries.entries === NoEntries.entries)
    println(list)
    println(Direction.values() === Direction.values())
    val values = Direction.values()
    values[0] = Direction.RIGHT
    println(Direction.entries)
    println(Direction.valueOf("LEFT") === list[0])
}`,
    stdout:
      '[30817, 25209, 99, 0, 0]\njava.lang.StringIndexOutOfBoundsException: Index 3 out of bounds for length 3\njava.lang.StringIndexOutOfBoundsException: Index 4 out of bounds for length 3\njava.lang.StringIndexOutOfBoundsException: Index 4 out of bounds for length 3\n[30817, 25209, 99, 0, 0]\n0\njava.lang.StringIndexOutOfBoundsException: Index 4 out of bounds for length 4\njava.lang.StringIndexOutOfBoundsException: Index 4 out of bounds for length 4\n[30817, 25209, 99, 0, 0]\n0\n0\n0\ntrue\ntrue\n[LEFT, RIGHT]\nfalse\n[LEFT, RIGHT]\ntrue\n',
  },
  {
    name: 'explicit ArrayList capacities allocate storage and preserve JVM size errors',
    source: `fun main() {
    for (capacity in listOf(Int.MAX_VALUE, Int.MAX_VALUE - 1, Int.MAX_VALUE - 2, -1, 0, 12)) {
        try { println(ArrayList<Int>(capacity).size) } catch (e: Exception) { println(e) } catch (e: Error) { println(e) }
    }
}`,
    stdout:
      'java.lang.OutOfMemoryError: Requested array size exceeds VM limit\njava.lang.OutOfMemoryError: Requested array size exceeds VM limit\njava.lang.OutOfMemoryError: Java heap space\njava.lang.IllegalArgumentException: Illegal Capacity: -1\n0\n0\n',
  },
  {
    name: 'fixed JVM lists and their views read only the first element before rejecting insertion',
    source: `class Source : Collection<String> by listOf("new", "second") {
    override val size: Int get() { println("size"); return 2 }
    override fun iterator(): Iterator<String> = ReadingIterator()
}
class ReadingIterator : Iterator<String> {
    var visits = 0
    override fun hasNext(): Boolean { println("has"); return visits < 2 }
    override fun next(): String { visits++; println("next $visits"); return "new" }
}
fun main() {
    for (values in listOf(listOf("x"), listOf("x", "y"), arrayOf("x").asList())) {
        val list = values as MutableList<String>
        println(list.addAll(emptyList()))
        println(list.addAll(0, emptyList()))
        try { list.addAll(-1, emptyList()) } catch (e: Exception) { println(e) }
        try { list.addAll(Source()) } catch (e: Exception) { println(e) }
        try { list.addAll(0, Source()) } catch (e: Exception) { println(e) }
        val view = list.subList(0, list.size)
        println(view.addAll(0, emptyList()))
        try { view.addAll(Source()) } catch (e: Exception) { println(e) }
        try { view.addAll(0, Source()) } catch (e: Exception) { println(e) }
        println(list)
    }
    val fixed = buildList { add("z") } as MutableList<String>
    try { fixed.addAll(emptyList()) } catch (e: Exception) { println(e) }
}`,
    stdout:
      'false\nfalse\njava.lang.IndexOutOfBoundsException: Index: -1, Size: 1\nhas\nnext 1\njava.lang.UnsupportedOperationException\nhas\nnext 1\njava.lang.UnsupportedOperationException\nfalse\nsize\nhas\nnext 1\njava.lang.UnsupportedOperationException\nsize\nhas\nnext 1\njava.lang.UnsupportedOperationException\n[x]\nfalse\nfalse\njava.lang.IndexOutOfBoundsException: Index: -1, Size: 2\nhas\nnext 1\njava.lang.UnsupportedOperationException\nhas\nnext 1\njava.lang.UnsupportedOperationException\nfalse\nsize\nhas\nnext 1\njava.lang.UnsupportedOperationException\nsize\nhas\nnext 1\njava.lang.UnsupportedOperationException\n[x, y]\nfalse\nfalse\njava.lang.IndexOutOfBoundsException: Index: -1, Size: 1\nhas\nnext 1\njava.lang.UnsupportedOperationException\nhas\nnext 1\njava.lang.UnsupportedOperationException\nfalse\nsize\nhas\nnext 1\njava.lang.UnsupportedOperationException\nsize\nhas\nnext 1\njava.lang.UnsupportedOperationException\n[x]\njava.lang.UnsupportedOperationException\n',
  },
  {
    name: 'reversed searches and removals respect the iterator and singleton mutability',
    source: `class Search(private val edit: () -> Unit = {}, private val matches: Boolean = false) {
    override fun equals(other: Any?): Boolean { edit(); return matches }
}
fun main() {
    for (operation in 0..3) {
        val items = mutableListOf(Search(), Search())
        val reverse = items.asReversed()
        val query = Search({ items.add(Search()) }, operation == 3)
        try {
            when (operation) {
                0 -> println(reverse.indexOf(query))
                1 -> println(reverse.lastIndexOf(query))
                else -> println(reverse.remove(query))
            }
        } catch (e: ConcurrentModificationException) { println("concurrent") }
        println(items.size)
    }
    val singleton = listOf("only") as MutableList<String>
    println(singleton.remove("absent"))
    println(singleton.subList(0, 1).remove("absent"))
    try { singleton.remove("only") } catch (e: UnsupportedOperationException) { println("immutable") }
}`,
    stdout: 'concurrent\n3\nconcurrent\n3\nconcurrent\n3\nconcurrent\n3\nfalse\nfalse\nimmutable\n',
  },
  {
    name: 'top-level and qualified property calls fall through same-named function overloads',
    source: `package calls
val scale: (Int) -> Int = { it * 10 }
fun scale(a: Int, b: Int) = a + b
val twice: (Int) -> Int = { it * 2 }
fun twice(s: String) = s + s
val prefer: (Int) -> String = { "property $it" }
fun prefer(i: Int) = "function $i"
class K {
    fun scale(s: String) = s
    fun run() = scale(2)
}
fun main() {
    println(scale(2))
    println(scale(2, 5))
    println(twice(4))
    println(twice("a"))
    println(prefer(5))
    println(K().run())
    println(calls.scale(3))
    println(calls.scale(3, 4))
}`,
    stdout: '20\n7\n8\naa\nfunction 5\n20\n30\n7\n',
  },
  {
    name: 'function properties preserve member and extension levels on nullable and non-null receivers',
    source: `class Item {
    fun implicit() = format("inside")
}
val Item.format: (String) -> String
    get() = { "property $it" }
fun Item.format(value: String) = "function $value"

val Item?.label: (Int) -> String
    get() = { if (this == null) "null $it" else "item $it" }
fun Item?.label(value: String) = "function $value"

class Both {
    val choose: (Int) -> String = { "member $it" }
}
val Both.choose: (String) -> String
    get() = { "extension $it" }
fun main() {
    println(Item().format("outside"))
    println(Item().implicit())
    val missing: Item? = null
    println(missing.label(2))
    println(missing.label("word"))
    println(Both().choose(4))
    println(Both().choose("word"))
}`,
    stdout: 'function outside\nfunction inside\nnull 2\nfunction word\nmember 4\nextension word\n',
  },
  {
    name: 'function properties resolve by applicability among member and extension functions',
    source: `class D {
    val format: (String) -> String
        get() {
            print("get ")
            return { "<$it>" }
        }
    fun format(a: Int, b: Int) = "$a$b"
    fun run() = format("implicit")
    val same: (String) -> String = { "property $it" }
    fun same(s: String) = "method $s"
}
fun D.format(s: String) = "extension $s"
fun D.format(s: Boolean) = "extension $s"
class C {
    val go: (Int) -> Int = { it * 10 }
    fun go() = 1
    fun go(a: Int, b: Int) = a + b
    fun t() = go(2)
}
class Other {
    val same = same("getter")
    fun same(s: String) = "method $s"
}
fun main() {
    val d = D()
    println(d.format(1, 2))
    println(d.format("explicit"))
    println(d.format(true))
    println(d.run())
    println(d.same("priority"))
    println(C().t())
    println(Other().same)
    val missing: D? = null
    println(missing?.format("safe"))
}`,
    stdout: '12\nget <explicit>\nextension true\nget <implicit>\nmethod priority\n20\nmethod getter\nnull\n',
  },
  {
    name: 'local function calls fall through by applicability and unsigned values use JVM boxing',
    source: `fun add(x: Int): Int = 100 + x
fun display(x: Int): String = "number $x"
class Calls {
    fun go(x: Int): Int = x + 1
    fun run(): Int {
        val go: (Int, Int) -> Int = { a, b -> a * b }
        return go(4)
    }
}
fun main() {
    val add: (Int, Int) -> Int = { a, b -> a * b }
    println(add(2, 3))
    println(add(2))
    println(mutableListOf(1).apply { add(2) })
    println(Calls().run())
    val display: (String) -> String = { "text $it" }
    println(display(2))
    println(display("x"))
    println(display(x = 3))
    val byte: UByte = 255u
    val short: UShort = 65_535u
    val long = 18_446_744_073_709_551_615uL
    val a: Any = byte
    val b: Any = byte
    val c: Any = 1u.toUShort()
    val d: Any = 1u.toUShort()
    println(a === b)
    println(c === d)
    println(byte.hashCode())
    println(short.hashCode())
    println(long.toUByte())
    println(long.toUShort())
    println(long.toUInt())
    println(byte.toULong())
    println(0x1_FFFFu.toUShort())
    println(byte.toByte())
    println(short.toShort())
}`,
    stdout:
      '6\n102\n[1, 2]\n5\nnumber 2\ntext x\nnumber 3\nfalse\nfalse\n-1\n-1\n255\n65535\n4294967295\n255\n65535\n-1\n-1\n',
  },
  {
    name: 'exactly-once scope lambdas initialize deferred vals',
    source: `fun main() {
    val first: Int
    run { first = 3 }
    println(first)
    val second: String
    "hello".let { second = it }
    println(second)
    val nested: Int
    Unit.apply { Unit.also { run { nested = 5 } } }
    println(nested)
    val dependent: String
    val received = with("a") {
        dependent = this
        dependent + "b"
    }
    println(received + dependent)
}`,
    stdout: '3\nhello\n5\naba\n',
  },
  {
    name: 'builder resize restores encoded capacity after reentrant recoding',
    source: `class ResizeSource(val builder: StringBuilder) : CharSequence by "xy" {
    override fun get(index: Int): Char {
        if (index == 0) builder.setCharAt(0, 'λ')
        return "xy"[index]
    }
}
fun main() {
    for (size in listOf(4, 5, 6)) {
        val builder = StringBuilder(2).append("abc")
        builder.insert(1, ResizeSource(builder))
        builder.setLength(size)
        println(builder.toString().map { it.code })
    }
}`,
    stdout: '[30817, 25209, 99, 0]\n[30817, 25209, 99, 0, 0]\n[30817, 25209, 99, 0, 0, 0]\n',
  },
  {
    name: 'builder materialization checks recoded storage only when compaction is possible',
    source: `class RecodeSource(val builder: StringBuilder, val overwrite: Boolean) : CharSequence by "xy" {
    override fun get(index: Int): Char {
        if (index == 0) {
            if (overwrite) builder.setCharAt(0, 'λ')
            else builder.clear().append('λ')
        }
        return "xy"[index]
    }
}
fun main() {
    for (insert in listOf(false, true)) for (overwrite in listOf(false, true)) {
        val builder = StringBuilder(3).append("abc")
        val source = RecodeSource(builder, overwrite)
        if (insert) builder.insert(1, source) else builder.append(source)
        try { println(builder.toString()) } catch (e: Exception) { println(e) }
    }
}`,
    stdout:
      'java.lang.StringIndexOutOfBoundsException: Range [0, 0 + 5) out of bounds for length 4\njava.lang.StringIndexOutOfBoundsException: Range [0, 0 + 5) out of bounds for length 4\njava.lang.StringIndexOutOfBoundsException: Range [0, 0 + 5) out of bounds for length 4\njava.lang.StringIndexOutOfBoundsException: Range [0, 0 + 5) out of bounds for length 4\n',
  },
  {
    name: 'builder insert and appendLine honor their typed arguments and callbacks',
    source: `class Change(private val action: () -> Unit, private val label: String) {
    override fun toString(): String {
        action()
        return label
    }
}
class Letters : CharSequence {
    override val length: Int get() { print("length "); return 3 }
    override fun get(index: Int): Char = "abc"[index]
    override fun subSequence(startIndex: Int, endIndex: Int): CharSequence = "abc".substring(startIndex, endIndex)
    override fun toString(): String = "label"
}
fun main() {
    val append = StringBuilder("a")
    append.insert(0, Change({ append.append("b") }, "x"))
    println(append)
    val clear = StringBuilder("a")
    clear.insert(0, Change({ clear.clear() }, "y"))
    println(clear)
    val chars = charArrayOf('x', 'y')
    println(StringBuilder("ab").insert(1, chars))
    println(StringBuilder().appendLine(chars).append('!'))
    println(StringBuilder().appendLine(Letters()).append('!'))
    println(StringBuilder("xy").insert(1, Letters()))
}`,
    stdout: 'xab\ny\naxyb\nxy\n!\nlength length abc\n!\nlength length xabcy\n',
  },
  {
    name: 'PrintStream formatting publishes each field before formatting the next one',
    source: `import java.util.*

class Formatting {
    override fun toString(): String {
        print("inside ")
        return "value"
    }
}
fun main() {
    try { System.out.printf("before: %s; %d", "ok", "bad") }
    catch (error: IllegalFormatConversionException) { println("caught") }
    try { System.out.printf("missing %s %d", "argument") }
    catch (error: MissingFormatArgumentException) { println("caught") }
    try { System.out.printf("unknown %z", "argument") }
    catch (error: UnknownFormatConversionException) { println("caught") }
    System.out.printf("start %s end%n", Formatting())
    println("start %s end".format(Formatting()))
    System.err.printf("discarded %d", 1)
}`,
    stdout: 'before: ok; caught\nmissing argument caught\ncaught\nstart inside value end\ninside start value end\n',
  },
  {
    name: 'map set and map view rendering detects concurrent changes through iterators',
    source: `class EntryText(private val change: () -> Unit, private val name: String) {
    override fun toString(): String { change(); return name }
}
fun main() {
    val map = linkedMapOf<Int, Any>()
    map[1] = EntryText({ map.remove(2) }, "one")
    map[2] = "two"
    try { println(map) } catch (error: ConcurrentModificationException) { println("map modified") }

    val set = linkedSetOf<Any>()
    set.add(EntryText({ set.clear() }, "one"))
    set.add("two")
    try { println(set) } catch (error: ConcurrentModificationException) { println("set modified") }

    val backing = linkedMapOf<Int, Any>()
    backing[1] = EntryText({ backing.clear() }, "one")
    backing[2] = "two"
    try { println(backing.values) } catch (error: ConcurrentModificationException) { println("values modified") }

    val own = linkedMapOf<Int, Any>()
    own[1] = own
    println(own)
}`,
    stdout: 'map modified\nset modified\nvalues modified\n{1=(this Map)}\n',
  },
  {
    name: 'Comparable values use closed and half-open ranges',
    source: `class Score(val number: Int) : Comparable<Score> {
    override fun compareTo(other: Score): Int = number.compareTo(other.number)
    override fun toString(): String = number.toString()
}
fun main() {
    val letters = "a".."c"
    println(letters)
    println("b" in letters)
    println("c" in "a"..<"c")
    println(("w".."a") == ("z".."b"))
    println(("w"..<"a").hashCode())
    val ranks = Score(1)..Score(3)
    println(Score(2) in ranks)
    println(Score(3) in (Score(1)..<Score(3)))
    val letter = "b"
    when (letter) {
        in "a".."d" -> println("inside")
        else -> println("outside")
    }
}`,
    stdout: 'a..c\ntrue\nfalse\ntrue\n-1\ntrue\nfalse\ninside\n',
  },
  {
    name: 'null equality callbacks and floating point format precision match the JVM',
    source: `var comparisons = 0
class Key {
    override fun equals(other: Any?): Boolean { comparisons++; return false }
    override fun hashCode(): Int = 0
}
fun equal(first: Any?, second: Any?): Boolean = first == second
fun direct(first: Any?): Boolean = first == (null)
fun main() {
    val key = Key()
    println(listOf<Any?>(null, "x").contains(key))
    println(comparisons)
    comparisons = 0
    val map = hashMapOf<Any?, Int>(null to 1)
    println(map[key])
    println(comparisons)
    comparisons = 0
    println(equal(key, null))
    println(direct(key))
    println(comparisons)
    println("[%.2f] [%8.1f] [%-6.3E] [%.0g]".format(null as Any?, null, null, null))
}`,
    stdout: 'false\n2\nnull\n1\nfalse\nfalse\n1\n[nu] [       n] [NUL   ] []\n',
  },
  {
    name: 'rendering uses the original builder buffer and live fixed-size views',
    source: `class Element(private val mutate: () -> Unit) {
    override fun toString(): String { mutate(); return "item" }
}
fun main() {
    buildList<Any> {
        val list = this
        add(Element { repeat(20) { list.add(it) }; list[1] = "changed" })
        add("last")
        println(this)
        println(this[1])
    }
    buildList<Any> {
        val list = this
        add(Element { repeat(20) { list.add(it) }; list.clear() })
        add("last")
        println(this)
        println(size)
    }

    val array = arrayOf<Any>("before", "old", "after")
    array[0] = Element { array[1] = "changed" }
    println(array.asList().subList(0, 2))
    println(array[1])
    val fixed = listOf<Any>("before", "old", "after") as MutableList<Any>
    fixed[0] = Element { fixed[1] = "changed" }
    println(fixed.subList(0, 2))
    println(fixed[1])
}`,
    stdout: '[item, last]\nchanged\n[item, last]\n0\n[item, changed]\nchanged\n[item, changed]\nchanged\n',
  },
  {
    name: 'set insertion follows the source iterator and keeps partial changes',
    source: `class SourceIterator(private val target: Set<Int>) : Iterator<Int> {
    private var count = 0
    override fun hasNext(): Boolean = count < 3
    override fun next(): Int {
        println(target)
        if (count == 2) error("done")
        count++
        return count
    }
}
class Source(private val target: Set<Int>) : Collection<Int> by listOf(1, 2, 3) {
    override fun iterator(): Iterator<Int> = SourceIterator(target)
}

fun main() {
    val target = mutableSetOf<Int>()
    val earlier = target.iterator()
    try { target.addAll(Source(target)) } catch (error: IllegalStateException) { println(error.message) }
    println(target)
    try { earlier.next() } catch (error: ConcurrentModificationException) { println("modified") }
}`,
    stdout: '[]\n[1]\n[1, 2]\ndone\n[1, 2]\nmodified\n',
  },
  {
    name: 'delegated non-Int removes can coexist with nullable overloads',
    source: `class Floating(private val values: MutableList<Double>) : MutableList<Double> by values {
    fun remove(value: Double?): Boolean = value == null
}
class Wide(private val values: MutableSet<Long>) : MutableSet<Long> by values {
    fun remove(value: Long?): Boolean = value == null
}
fun main() {
    val doubles = Floating(mutableListOf(1.0))
    println(doubles.remove(null))
    val wide = Wide(mutableSetOf(1L))
    println(wide.remove(null))
    val doublesAsList: MutableList<Double> = doubles
    val wideAsSet: MutableSet<Long> = wide
    println(doublesAsList.remove(1.0))
    println(wideAsSet.remove(1L))
}`,
    stdout: 'true\ntrue\ntrue\ntrue\n',
  },
  {
    name: 'bounded types, generated data components, and signed Char progressions',
    source: `enum class Direction { NORTH, SOUTH }
data class Point(val row: Int, val column: Int) {
    fun component1(scale: Int): Int = row * scale
}
fun ordinal(value: Enum<Direction>): Int = value.ordinal
fun start(range: ClosedRange<Int>): Int = range.start
fun main() {
    println(ordinal(Direction.SOUTH))
    println(start(3..5))
    val point = Point(3, 4)
    val (row, column) = point
    println(listOf(row, column, point.component1(2)))
    try { println(CharProgression.fromClosedRange('z', 'a', Int.MIN_VALUE)) }
    catch (error: IllegalArgumentException) { println(error.message) }
    println(CharProgression.fromClosedRange('z', 'v', -2).toList())
}`,
    stdout: '1\n3\n[3, 4, 6]\nStep must be greater than Int.MIN_VALUE to avoid overflow on negation.\n[z, x, v]\n',
  },
  {
    name: 'collection value searches use JVM bucket order and live list slots',
    source: `class Item(val id: Int) {
    override fun equals(other: Any?): Boolean {
        if (other is Item && other.id == 2) error("second bucket")
        return other is Item && id == other.id
    }
    override fun hashCode(): Int = id
}
val values = mutableListOf<Cell>()
class Cell(val id: Int) {
    override fun equals(other: Any?): Boolean {
        if (other is Cell && other.id == 1) values[1] = Cell(9)
        return other is Cell && other.id == id
    }
    override fun hashCode(): Int = id
}
fun main() {
    val hashed = hashMapOf(2 to Item(2), 1 to Item(1))
    println(hashed.containsValue(Item(1)))
    println(Item(1) in hashed.values)
    val linked = linkedMapOf(2 to Item(2), 1 to Item(1))
    try { println(linked.containsValue(Item(1))) } catch (error: IllegalStateException) { println(error.message) }
    values.addAll(listOf(Cell(1), Cell(2), Cell(3)))
    values.removeAt(2)
    println(values.contains(Cell(9)))
    values[1] = Cell(2)
    val view = values.subList(0, 2)
    println(view.indexOf(Cell(9)))
}`,
    stdout: 'true\ntrue\nsecond bucket\ntrue\n1\n',
  },
  {
    name: 'zip transforms combine arrays, iterables, and character sequences',
    source: `fun main() {
    println("abc".zip("xy") { a, b -> "$a$b" })
    println(intArrayOf(1, 2).zip(intArrayOf(3, 4)) { a, b -> a + b })
    println(arrayOf(1, 2).zip(listOf(3, 4)) { a, b -> a + b })
    println(listOf(1, 2).zip(arrayOf(3, 4)))
    println(listOf(1, 2).zip(arrayOf(3, 4)) { a, b -> a + b })
}`,
    stdout: '[ax, by]\n[4, 6]\n[4, 6]\n[(1, 3), (2, 4)]\n[4, 6]\n',
  },
  {
    name: 'nullable string conversions and array content operations',
    source: `fun show(text: String?, values: IntArray?, other: Array<Int>?) {
    println(text.equals(null))
    println(text.equals("TRUE", ignoreCase = true))
    println(text.toBoolean())
    println(values.contentToString())
    println(values.contentEquals(null))
    println(other.contentToString())
    println(other.contentEquals(null))
}
fun main() {
    show(null, null, null)
    show("True", intArrayOf(1), arrayOf(2))
}`,
    stdout: 'true\nfalse\nfalse\nnull\ntrue\nnull\ntrue\nfalse\ntrue\ntrue\n[1]\nfalse\n[2]\nfalse\n',
  },
  {
    name: 'generic nested arguments use constraints from the receiver and earlier arguments',
    source: `fun show(action: () -> Any?) { println(action()) }
fun main() {
    println(mapOf("a" to listOf(1)).getOrDefault("b", emptyList()))
    println(listOf(1, 2) + listOf())
    println(setOf(1).union(emptySet()))
    println(mapOf(1 to 2) + emptyMap())
    println(listOf(1, 2, 3).toCollection(ArrayList()))
    println(listOf(1, 2, 3).toCollection(HashSet()))
    println(listOf(1, 2, 3).toCollection(mutableListOf()))
    println(maxOf(listOf(1), listOf(2), compareBy { it.size }))
    println(mutableListOf(1).ifEmpty { emptyList() })
    println(mutableSetOf(1).ifEmpty { emptySet() })
    println(arrayListOf(1).ifEmpty { emptyList() })
    show { listOf(1, 2).filter { it > 0 }.ifEmpty { emptyList() } }
    println(listOf(1, 2).ifEmpty { emptySet() })
    println(mutableListOf(1).ifEmpty { mutableSetOf() })
    println(setOf(1).ifEmpty { emptyList() })
    val mixed: Collection<Int> = emptyList<Int>().ifEmpty { emptySet() }
    println(mixed)
    println(linkedSetOf<Int>().ifEmpty { mutableListOf() })
    val nested = mutableListOf(listOf(1))
    nested += listOf(emptyList())
    println(nested)
    println(listOf(listOf(1)) + listOf(listOf()))
    println(mapOf(1 to emptyList<Int>()) + mapOf(2 to emptyList()))
    println(listOf(1).zip(listOf()) { a: Int, b: String -> a })
}`,
    stdout:
      '[]\n[1, 2]\n[1]\n{1=2}\n[1, 2, 3]\n[1, 2, 3]\n[1, 2, 3]\n[1]\n[1]\n[1]\n[1]\n[1, 2]\n[1, 2]\n[1]\n[1]\n[]\n[]\n[[1], []]\n[[1], []]\n{1=[], 2=[]}\n[]\n',
  },
  {
    name: 'ArrayDeque and list builder positional errors match Kotlin/JVM wording',
    source: `fun main() {
    val deque = ArrayDeque(listOf(1, 2, 3))
    try { deque.add(5, 0) } catch (error: IndexOutOfBoundsException) { println(error.message) }
    try { deque.addAll(7, listOf(0)) } catch (error: IndexOutOfBoundsException) { println(error.message) }
    val iterator = deque.listIterator(deque.size)
    try { iterator.next() } catch (error: NoSuchElementException) { println(error.message) }
    try { deque.listIterator().previous() } catch (error: NoSuchElementException) { println(error.message) }
    try { buildList { add(1); add(5, 0) } } catch (error: IndexOutOfBoundsException) { println(error.message) }
}`,
    stdout:
      'index: 5, size: 3\nindex: 7, size: 3\njava.lang.IndexOutOfBoundsException: index: 3, size: 3\njava.lang.IndexOutOfBoundsException: index: -1, size: 3\nindex: 5, size: 1\n',
  },
  {
    name: 'case-insensitive matches at surrogate boundaries',
    source: `fun main() {
    val s = "𐐀"
    val lead = s.substring(0, 1)
    val trail = s.substring(1)
    println(s.indexOf(trail, ignoreCase = true))
    println(s.lastIndexOf(trail, ignoreCase = true))
    println(s.contains(trail, ignoreCase = true))
    println(s.startsWith(lead, ignoreCase = true))
    println(s.endsWith(trail, ignoreCase = true))
    println(s.replace(trail, "X", ignoreCase = true)[1])
    println(s.split(trail, ignoreCase = true).size)
    println(s.contains("𐐨", ignoreCase = true))
}`,
    stdout: '1\n1\ntrue\ntrue\ntrue\nX\n2\ntrue\n',
  },
  {
    name: 'empty lastIndexOf uses Kotlin String and CharSequence search bounds',
    source: `fun main() {
    println("abc".lastIndexOf("", 99, true))
    println("abc".lastIndexOf("", 99, false))
    println("".lastIndexOf("", 99, true))
    val builder: CharSequence = StringBuilder("abc")
    println(builder.lastIndexOf("", 99, true))
    println(builder.lastIndexOf("", 99, false))
    println(builder.indexOf("", 99, false))
}`,
    stdout: '2\n3\n-1\n2\n2\n-1\n',
  },
  {
    name: 'direct floating range membership and explicit range contains use JVM rounding',
    source: `fun main() {
    val range = 0.1f..0.2f
    val value = 0.1
    println(value in (0.1f..0.2f))
    println(value in 0.1f.rangeTo(0.2f))
    println(value in range)
    println(range.contains(value))
    println(2.0000000001 !in (1.0f..2.0f))
}`,
    stdout: 'false\nfalse\ntrue\ntrue\ntrue\n',
  },
  {
    name: 'empty collection calls carry the enclosing inference constraints',
    source: `fun main() {
    println(listOf("ab", "c").flatMap { if (it.length > 1) listOf(it) else emptyList() })
    println(listOf("ab", "c").flatMap { if (it.length > 1) setOf(it) else emptySet() })
    println(listOf(1, 2).filter { it > 0 }.ifEmpty { emptyList() })
}`,
    stdout: '[ab]\n[ab]\n[1, 2]\n',
  },
  {
    name: 'collection renderers enforce the string length bound',
    source: `fun main() {
    val value = "a".repeat(400000)
    try { listOf(value, value, value).toString() } catch (error: OutOfMemoryError) { println("list") }
    try { mapOf(1 to value, 2 to value, 3 to value).toString() } catch (error: OutOfMemoryError) { println("map") }
    try { arrayOf(value, value, value).contentToString() } catch (error: OutOfMemoryError) { println("array") }
}`,
    stdout: 'list\nmap\narray\n',
  },
  {
    name: 'character digits respect their radix and unicode letter width',
    source: `fun main() {
    println('f'.digitToInt(16))
    println('Ａ'.digitToInt(16))
    println('٤'.digitToIntOrNull(16))
    println("Ｆ".toInt(16))
    println('g'.digitToIntOrNull(16))
    try { println('x'.digitToInt(16)) } catch (error: IllegalArgumentException) { println(error.message) }
    try { println('z'.digitToIntOrNull(37)) } catch (error: IllegalArgumentException) { println(error.message) }
}`,
    stdout: '15\n10\n4\n15\nnull\nChar x is not a digit in the given radix=16\nradix 37 was not in valid range 2..36\n',
  },
  {
    name: 'binary search over comparable values, comparator values, and derived keys',
    source: `fun main() {
    val values = listOf("a", "ccc", "dddd")
    println(values.binarySearch(0, 2) { it.compareTo("ccc") })
    println(values.binarySearch("bb", compareBy<String> { it.length }))
    println(values.binarySearchBy(4) { it.length })
    println(listOf(1, 3, 5).binarySearch(3))
}`,
    stdout: '1\n-2\n2\n1\n',
  },
  {
    name: 'iterable predicate search order and nullable matches',
    source: `fun main() {
    val values = setOf(1, 2, 3)
    println(values.last { it < 3 })
    println(values.lastOrNull { it > 3 })
    println(values.findLast { it % 2 == 1 })
    println(values.indexOfFirst { it % 2 == 0 })
    println(values.indexOfLast { it < 3 })
    println(setOf(1, null).last { it == null })
    val seen = mutableListOf<Int>()
    val list = listOf(1, 2, 3)
    list.last { seen.add(it); it == 2 }
    println(seen)
    seen.clear()
    val iterable: Iterable<Int> = list
    iterable.last { seen.add(it); it == 2 }
    println(seen)
}`,
    stdout: '2\nnull\n3\n1\n1\nnull\n[3, 2]\n[1, 2, 3]\n',
  },
  {
    name: 'derived property types and values see assignments in preceding init blocks',
    source: `class A(x: Int) {
    val n: Int
    init { n = x * 2 }
    val k = n + 1
    val values = listOf(n, k)
}
fun main() { println(A(3).values) }`,
    stdout: '[6, 7]\n',
  },
  {
    name: 'window transforms observe updates made before later windows',
    source: `fun main() {
    val values = mutableListOf(1, 2, 3, 4)
    println(values.windowed(2) { if (it[0] == 1) values[2] = 9; it.sum() })
    println(values.chunked(2) { if (it[0] == 1) values[2] = 8; it.sum() })
    println(setOf(1, 2, 3, 4, 5).windowed(3, 2, true) { it.toList() })
    val text = StringBuilder("abcd")
    println(text.chunked(2) { if (it[0] == 'a') text[2] = 'X'; it.toString() })
    println(text.windowed(2) { it.toString() })
}`,
    stdout: '[3, 11, 13]\n[3, 12]\n[[1, 2, 3], [3, 4, 5], [5]]\n[ab, Xd]\n[ab, bX, Xd]\n',
  },
  {
    name: 'collection builders freeze map entries, key views, and mutable aliases',
    source: `fun main() {
    val set = buildSet { add(1); add(2) } as MutableSet<Int>
    val map = buildMap { put(1, "a"); put(2, "b") } as MutableMap<Int, String>
    try { set.remove(4) } catch (error: UnsupportedOperationException) { println("set") }
    try { map[3] = "c" } catch (error: UnsupportedOperationException) { println("map") }
    try { map.keys.clear() } catch (error: UnsupportedOperationException) { println("keys") }
    try { map.entries.iterator().next().setValue("d") } catch (error: UnsupportedOperationException) { println("entry") }
    println(set)
    println(map)
}`,
    stdout: 'set\nmap\nkeys\nentry\n[1, 2]\n{1=a, 2=b}\n',
  },
  {
    name: 'drop skips whole collections and reads list suffixes in JVM order',
    source: `class DropProbe(private val values: List<Int>) : List<Int> by values {
    override val size: Int get() { println("size"); return values.size }
    override fun isEmpty(): Boolean { println("isEmpty"); return values.isEmpty() }
    override fun get(index: Int): Int { println("get $index"); return values[index] }
    override fun iterator(): Iterator<Int> { println("iterator"); return values.iterator() }
    override fun listIterator(index: Int): ListIterator<Int> { println("listIterator $index"); return values.listIterator(index) }
}
class RandomDrop(private val list: DropProbe) : List<Int> by list, RandomAccess
fun main() {
    val list = DropProbe(listOf(0, 1, 2, 3))
    println(list.drop(4))
    println(list.drop(3))
    println(list.drop(2))
    println(RandomDrop(list).drop(2))
    println((0..3).drop(2))
    val large = IntArray(150000).asList()
    println(large.drop(150000).size)
}`,
    stdout:
      'size\n[]\nsize\nisEmpty\nsize\nget 3\n[3]\nsize\nlistIterator 2\n[2, 3]\nsize\nsize\nget 2\nget 3\n[2, 3]\n[2, 3]\n0\n',
  },
  {
    name: 'zip sizes and traverses iterable and array operands in JVM order',
    source: `class ZipIterator(private val id: Int, private val values: Iterator<Int>) : Iterator<Int> {
    override fun hasNext(): Boolean = values.hasNext()
    override fun next(): Int { println("next $id"); return values.next() }
}
class ZipSource(val id: Int) : Collection<Int> by listOf(1, 2) {
    override val size: Int get() { println("size $id"); return 2 }
    override fun iterator(): Iterator<Int> {
        println("iterator $id")
        return ZipIterator(id, listOf(1, 2).iterator())
    }
}
fun main() {
    println(ZipSource(1).zip(ZipSource(2)))
    println(ZipSource(3).zip(ZipSource(4)) { a, b -> a + b })
    println(ZipSource(5).zip(arrayOf("a")))
    println(intArrayOf(10).zip(ZipSource(6)) { a, b -> a + b })
}`,
    stdout:
      'iterator 1\niterator 2\nsize 1\nsize 2\nnext 1\nnext 2\nnext 1\nnext 2\n[(1, 1), (2, 2)]\niterator 3\niterator 4\nsize 3\nsize 4\nnext 3\nnext 4\nnext 3\nnext 4\n[2, 4]\nsize 5\niterator 5\nnext 5\nnext 5\n[(1, a)]\nsize 6\niterator 6\nnext 6\nnext 6\n[11]\n',
  },
  {
    name: 'map predicates check emptiness before accessing entries',
    source: `class MapProbe(private val data: Map<Int, Int>) : Map<Int, Int> by data {
    override fun isEmpty(): Boolean { println("empty"); return data.isEmpty() }
    override val entries: Set<Map.Entry<Int, Int>>
        get() { println("entries"); return data.entries }
}
fun main() {
    for (map in listOf(MapProbe(emptyMap()), MapProbe(mapOf(1 to 2, 3 to 4)))) {
        println(map.any())
        println(map.none())
        println(map.any { it.value == 2 })
        println(map.all { it.value == 2 })
        println(map.none { it.value == 2 })
        println(map.count { it.value == 2 })
    }
}`,
    stdout:
      'empty\nfalse\nempty\ntrue\nempty\nfalse\nempty\ntrue\nempty\ntrue\nempty\n0\nempty\ntrue\nempty\nfalse\nempty\nentries\ntrue\nempty\nentries\nfalse\nempty\nentries\nfalse\nempty\nentries\n1\n',
  },
  {
    name: 'empty collection factories and empty map views share JVM singletons',
    source: `fun main() {
    val list = emptyList<Int>()
    val set = emptySet<Int>()
    val map = emptyMap<Int, Int>()
    println(list === emptyList<Int>())
    println(set === emptySet<Int>())
    println(map === emptyMap<Int, Int>())
    println(list === listOf<Int>())
    println(set === setOf<Int>())
    println(map === mapOf<Int, Int>())
    println(set === map.keys)
    println(map.values === list)
    println(map.entries === emptySet<Map.Entry<Int, Int>>())
    println(emptyList<Int>() === listOf(1).drop(1))
    println(mutableListOf<Int>() === mutableListOf<Int>())
    println(mutableSetOf<Int>() === mutableSetOf<Int>())
    println(mutableMapOf<Int, Int>() === mutableMapOf<Int, Int>())
}`,
    stdout: 'true\ntrue\ntrue\ntrue\ntrue\ntrue\ntrue\ntrue\ntrue\ntrue\nfalse\nfalse\nfalse\n',
  },
  {
    name: 'map toList selects its result from the actual entry iterator',
    source: `class ConversionMap(private val data: Map<Int, Int>, private val reportedSize: Int) : Map<Int, Int> by data {
    override val size: Int get() { println("size"); return reportedSize }
    override val entries: Set<Map.Entry<Int, Int>>
        get() { println("entries"); return data.entries }
}
fun main() {
    println(ConversionMap(emptyMap(), 0).toList())
    println(ConversionMap(emptyMap(), 1).toList())
    val fixed = ConversionMap(mutableMapOf(1 to 2), 2).toList() as MutableList<Pair<Int, Int>>
    try { fixed.add(3 to 4) } catch (error: UnsupportedOperationException) { println("fixed") }
    println(fixed)
    val copied = ConversionMap(mapOf(1 to 2, 3 to 4), 2).toList() as MutableList<Pair<Int, Int>>
    copied.add(5 to 6)
    println(copied)
}`,
    stdout:
      'size\n[]\nsize\nentries\n[]\nsize\nentries\nfixed\n[(1, 2)]\nsize\nentries\nsize\n[(1, 2), (3, 4), (5, 6)]\n',
  },
  {
    name: 'sibling inference fills nested generic arguments while preserving concrete components and evaluation order',
    source: `fun key(name: String): String {
    println(name)
    return name
}
fun main() {
    val plain = listOf("c")
    val names = mutableListOf("a", "b")
    println(mapOf("x" to emptyList(), "y" to plain))
    println(mapOf("y" to names, "x" to emptyList()))
    val mutable = mutableMapOf("x" to mutableListOf(), "y" to names)
    mutable["x"]?.add("z")
    println(mutable)
    println(listOf(Pair(1, emptyList()), Pair("y", plain)))
    println(listOf(Pair("y", plain), Pair(1, emptyList())))
    println(mapOf(1 to emptyList(), "y" to plain))
    println(mapOf("y" to plain, 1 to emptyList()))
    println(mapOf("k" to emptySet(), "j" to setOf(1)))
    println(mapOf(key("first") to emptyList(), key("second") to plain))
}`,
    stdout:
      '{x=[], y=[c]}\n{y=[a, b], x=[]}\n{x=[z], y=[a, b]}\n[(1, []), (y, [c])]\n[(y, [c]), (1, [])]\n{1=[], y=[c]}\n{y=[c], 1=[]}\n{k=[], j=[1]}\nfirst\nsecond\n{first=[], second=[c]}\n',
  },
  {
    name: 'type tests on primitive and boxed locals keep their smart casts',
    source: `fun main() {
    val n = 3
    if (n is Int) println(n)
    when (n) {
        is Int -> println(n + 1)
    }
    val a: Any = 5
    if (a is Int) println(a * 2)
}`,
    stdout: '3\n4\n10\n',
  },
  {
    name: 'enum constructor arguments leave the locals of the function that first reads the enum',
    source: `enum class Size(val n: Int) { S(when (1) { 1 -> 5; else -> 6 }) }

fun main() {
    val x = 42
    println(Size.S.n)
    println(x)
}`,
    stdout: '5\n42\n',
  },
  {
    name: 'explicit imports take priority over declarations of the same package',
    source: `import kotlin.math.PI
import kotlin.math.abs

fun abs(x: Int): Int = 42
val PI: Double = 1.0

fun main() {
    println(abs(-1))
    println(PI)
}`,
    stdout: '1\n3.141592653589793\n',
  },
  {
    name: 'floating sign copies handle Int, signed zero, and infinity',
    source: `import kotlin.math.withSign

fun signed(value: Double, sign: Double): Double = value.withSign(sign)
fun floatSigned(value: Float, sign: Float): Float = value.withSign(sign)

fun main() {
    println(3.0.withSign(-1))
    println(3.0f.withSign(-1))
    println(floatSigned(3.0f, -1.0f))
    println(signed(-3.0, 0.0))
    println(signed(0.0, -0.0))
    println(floatSigned(0.0f, -0.0f))
    println(signed(Double.POSITIVE_INFINITY, -1.0))
}`,
    stdout: '-3.0\n-3.0\n-3.0\n3.0\n-0.0\n-0.0\n-Infinity\n',
  },
  {
    name: 'String replacements use JVM character and case matching',
    source: `fun main() {
    println("aAa".replace('A', 'x', ignoreCase = true))
    println("aAa".replace('A', 'x'))
    println("aAa".replaceFirst("A", "x", ignoreCase = true))
    println("aAa".replaceFirst('a', 'x'))
    println("KkK".replaceFirst(oldChar = 'k', newChar = 'x', ignoreCase = true))
    println("𐐀𐐨".replaceFirst("𐐨", "x", ignoreCase = true))
    println("𐐀𐐨".replace("𐐨", "x", ignoreCase = true))
    println("abc".replaceFirst("", "x"))
    println("abc".replaceFirst("q", "x", ignoreCase = true))
}`,
    stdout: 'xxx\naxa\nxAa\nxAa\nxkK\nx𐐨\nxx\nxabc\nabc\n',
  },
  {
    name: 'character extrema check emptiness once and read the first character before the last index',
    source: `class ExtremaSequence(private val value: String) : CharSequence by value {
    override val length: Int get() { println("length"); return value.length }
    override fun get(index: Int): Char {
        println("get $index")
        return value[index]
    }
}
fun main() {
    val empty = ExtremaSequence("")
    println(empty.maxOrNull())
    println(empty.minOrNull())
    try { empty.max() } catch (error: NoSuchElementException) { println("empty max") }
    val text = ExtremaSequence("bac")
    println(text.maxOrNull())
    println(text.minOrNull())
    println(text.min())
}`,
    stdout:
      'length\nnull\nlength\nnull\nlength\nempty max\nlength\nget 0\nlength\nget 1\nget 2\nc\nlength\nget 0\nlength\nget 1\nget 2\na\nlength\nget 0\nlength\nget 1\nget 2\na\n',
  },
  {
    name: 'character sequence conversions use Kotlin length-based paths',
    source: `class CharProbe(private val value: String) : CharSequence by value {
    override val length: Int get() { println("length"); return value.length }
    override fun get(index: Int): Char { println("get $index"); return value[index] }
}
fun main() {
    for (value in listOf("", "x", "xyx")) {
        val sequence = CharProbe(value)
        println(sequence.toList())
        println(sequence.toSet())
    }
}`,
    stdout:
      'length\n[]\nlength\n[]\nlength\nget 0\n[x]\nlength\nget 0\n[x]\nlength\nlength\nlength\nget 0\nlength\nget 1\nlength\nget 2\nlength\n[x, y, x]\nlength\nlength\nlength\nget 0\nlength\nget 1\nlength\nget 2\nlength\n[x, y]\n',
  },
  {
    name: 'slicing calls index collections in JVM order and preserves array kinds',
    source: `class IndexSelection(private val data: List<Int>) : Collection<Int> by data {
    override val size: Int get() { println("size"); return data.size }
    override fun iterator(): Iterator<Int> { println("iterator"); return data.iterator() }
}
@OptIn(ExperimentalUnsignedTypes::class)
fun main() {
    val empty = IndexSelection(emptyList())
    val list = listOf(1, 2, 3)
    val sequence: CharSequence = "abc"
    println(list.slice(empty) is MutableList<*>)
    println(sequence.slice(empty) is String)
    println(arrayOf("a", "b").slice(empty) is MutableList<*>)
    println(intArrayOf(10, 20).sliceArray(empty).contentToString())
    val indices = IndexSelection(listOf(1, 0, 1))
    println(list.slice(indices))
    println(sequence.slice(indices))
    println(arrayOf("a", "b").slice(indices))
    println(arrayOf("a", null).sliceArray(indices).contentToString())
    println(intArrayOf(10, 20).slice(indices))
    println(uintArrayOf(10u, 20u).sliceArray(indices).contentToString())
    try {
        println(intArrayOf(1).slice(listOf(4)))
    } catch (error: ArrayIndexOutOfBoundsException) {
        println(error.message)
    }
}`,
    stdout:
      'size\nfalse\nsize\ntrue\nsize\nfalse\nsize\niterator\n[]\nsize\niterator\n[2, 1, 2]\nsize\niterator\nbab\nsize\niterator\n[b, a, b]\nsize\niterator\n[null, a, null]\nsize\niterator\n[20, 10, 20]\nsize\niterator\n[20, 10, 20]\nIndex 4 out of bounds for length 1\n',
  },
  {
    name: 'empty array slice ranges bypass endpoint bounds',
    source: `fun main() {
    println(intArrayOf(1, 2, 3).sliceArray(2..0).contentToString())
    println(arrayOf("a", "b").sliceArray(10..5).contentToString())
}`,
    stdout: '[]\n[]\n',
  },
  {
    name: 'PrintStream character array overload and standard error',
    source: `fun main() {
    System.out.print(charArrayOf('o', 'k'))
    System.out.println(charArrayOf('h', 'i'))
    System.err.println(charArrayOf('n', 'o'))
    val missing: CharArray? = null
    try { System.out.println(missing) } catch (error: NullPointerException) { println(error.message) }
}`,
    stdout: 'okhi\nCannot read the array length because "cbuf" is null\n',
  },
  {
    name: 'custom list sorting checks size and writes through its list iterator',
    source: `class LoggedListIterator(private val cursor: MutableListIterator<Int>) : MutableListIterator<Int> by cursor {
    override fun next(): Int {
        val value = cursor.next()
        println("advance $value")
        return value
    }
    override fun set(element: Int) {
        println("write $element")
        cursor.set(element)
    }
}
class SortProbe(private val items: MutableList<Int>) : MutableList<Int> by items {
    override val size: Int get() { println("size"); return items.size }
    override fun iterator(): MutableIterator<Int> { println("iterator"); return items.iterator() }
    override fun listIterator(): MutableListIterator<Int> {
        println("listIterator")
        return LoggedListIterator(items.listIterator())
    }
    override fun set(index: Int, element: Int): Int {
        println("indexed set")
        return items.set(index, element)
    }
}
fun main() {
    SortProbe(mutableListOf()).sort()
    SortProbe(mutableListOf(1)).sortWith(compareBy { it })
    val ascending = mutableListOf(3, 1, 2)
    SortProbe(ascending).sort()
    println(ascending)
    val descending = mutableListOf(1, 3, 2)
    SortProbe(descending).sortWith(compareByDescending { it })
    println(descending)
}`,
    stdout:
      'size\nsize\nsize\nsize\niterator\nlistIterator\nadvance 3\nwrite 1\nadvance 1\nwrite 2\nadvance 2\nwrite 3\n[1, 2, 3]\nsize\nsize\niterator\nlistIterator\nadvance 1\nwrite 3\nadvance 3\nwrite 2\nadvance 2\nwrite 1\n[3, 2, 1]\n',
  },
  {
    name: 'sorting and reversing respect finalized list mutability',
    source: `fun main() {
    val list = buildList { add(2); add(1) } as MutableList<Int>
    try { list.reverse() } catch (error: UnsupportedOperationException) { println("reverse") }
    try { list.sort() } catch (error: UnsupportedOperationException) { println("sort") }
    println(list)
}`,
    stdout: 'reverse\nsort\n[2, 1]\n',
  },
  {
    name: 'generic postfix syntax binds within operators',
    source: `fun main() {
    println(mapOf("a" to mutableListOf<Int>()))
    println(3 !in listOf<Int>())
    println(3 in listOf<Int>(3))
    println(-maxOf<Int>(1, 2))
    println(!listOf<Int>().isEmpty())
    println(1 until emptyList<Int>().size)
    println(1 to 2 to maxOf<Int>(1, 2))
    println("a" to listOf<Int>(7)[0])
    println((1 to 2).first)
}`,
    stdout: '{a=[]}\ntrue\ntrue\n-2\nfalse\n1..-1\n((1, 2), 2)\n(a, 7)\n1\n',
  },
  {
    name: 'Kotlin ArrayDeque supports both queue ends and indexed list edits',
    source: `fun main() {
    val queue = ArrayDeque(listOf(2, 3))
    queue.addFirst(1)
    queue.addLast(4)
    queue[1] = 9
    println(queue.removeLast())
    println(queue.removeFirst())
    println(queue)
    println(queue.first())
    val view = queue.subList(0, 1)
    view.add(8)
    println(queue.joinToString())
    val asAny: Any = queue
    println(asAny is RandomAccess)
    val empty = ArrayDeque<Int>(1)
    println(empty.lastOrNull())
    try {
        empty.removeFirst()
    } catch (error: NoSuchElementException) {
        println(error.message)
    }
}`,
    stdout: '4\n1\n[9, 3]\n9\n9, 8, 3\nfalse\nnull\nArrayDeque is empty.\n',
  },
  {
    name: 'empty sublist insertions preserve the root iterator',
    source: `fun main() {
    val root = mutableListOf(1, 2, 3)
    val view = root.subList(0, 2)
    val iterator = root.iterator()
    println(view.addAll(emptyList()))
    println(view.addAll(0, emptyList()))
    println(iterator.next())
    root.add(4)
    println(view.addAll(1, emptyList()))
    try {
        view.addAll(1, listOf(9))
    } catch (error: ConcurrentModificationException) {
        println("stale")
    }
}`,
    stdout: 'false\nfalse\n1\nfalse\nstale\n',
  },
  {
    name: 'sorting an ArrayList invalidates its iterator and backed sublist',
    source: `fun main() {
    val root = mutableListOf(3, 1, 2)
    val view = root.subList(0, 2)
    val iterator = root.iterator()
    root.sort()
    println(root)
    try {
        println(view.size)
    } catch (error: ConcurrentModificationException) {
        println("stale view")
    }
    try {
        println(iterator.next())
    } catch (error: ConcurrentModificationException) {
        println("stale iterator")
    }
}`,
    stdout: '[1, 2, 3]\nstale view\nstale iterator\n',
  },
  {
    name: 'negative source indices in array copies',
    source: `fun main() {
    try {
        intArrayOf(1, 2, 3).copyOfRange(-1, 2)
    } catch (error: IndexOutOfBoundsException) {
        println(error.message)
    }
    try {
        arrayOf("x").copyOfRange(-1, 0)
    } catch (error: IndexOutOfBoundsException) {
        println(error.message)
    }
}`,
    stdout:
      'arraycopy: source index -1 out of bounds for int[3]\narraycopy: source index -1 out of bounds for object array[1]\n',
  },
  {
    name: 'map putAll keeps iterators valid until it inserts a key',
    source: `fun main() {
    val map = linkedMapOf("a" to 1, "b" to 2)
    val iterator = map.entries.iterator()
    map.putAll(mapOf("a" to 3))
    map.putAll(emptyMap())
    println(iterator.next())
    map.putAll(mapOf("c" to 4))
    try {
        println(iterator.next())
    } catch (error: ConcurrentModificationException) {
        println("invalidated")
    }
}`,
    stdout: 'a=3\ninvalidated\n',
  },
  {
    name: 'mixed Float comparisons round integer operands to Float',
    source: `fun main() {
    val x = 16_777_216f
    val i = 16_777_217
    val high = 18014399583223809L
    val low = 18014398509481984f
    println(listOf((x < i), (i > x), (x >= i), (i.toLong() <= x), (high > low), (low < high), (high.toFloat() > low)))
}`,
    stdout: '[false, false, true, true, true, true, true]\n',
  },
  {
    name: 'Float literals and text parse directly to binary32',
    source: `fun main() {
    println("1.0000000596046448".toFloat())
    println(1.0000000596046448f)
    println("1.0000001788139343".toFloatOrNull())
    println(1.0000001788139343f)
    println("0x1.0000010000000000000000000001p0".toFloat())
    println("0x1.fffffep127".toFloat())
    println("0x1.ffffffp127".toFloat())
    println("-0x1p-150".toFloat())
    println("0x1.00000001p-150".toFloat())
}`,
    stdout: '1.0000001\n1.0000001\n1.0000001\n1.0000001\n1.0000001\n3.4028235E38\nInfinity\n-0.0\n1.4E-45\n',
  },
  {
    name: 'a semicolon before the first property accessor',
    source: `var age: Int = 0; set(value) { field = value + 1 }
val answer: Int; get() = 42
class Counter {
    var count = 1
        ; /* after initializer */ get() = field + 1; set(value) { field = value }
}
fun get(): Int = 6
fun main() {
    age = 2
    val counter = Counter()
    println(age)
    println(answer)
    println(counter.count)
    counter.count = 4
    println(counter.count)
    val local = 4; println(get())
    println(local)
}`,
    stdout: '3\n42\n2\n5\n6\n4\n',
  },
  {
    name: 'JVM entry selection and initialization order',
    source: `val indirect = readInt() + 1
val flag = readFlag()
val deferred = { later }
val later = 3
val enabled = true
fun readInt(): Int = later
fun readFlag(): Boolean = enabled
fun argument(): Int { println("argument"); return 4 }
open class Parent { companion object { init { println("parent") } } }
class Child(val n: Int) : Parent() { companion object { init { println("child") } } }
fun checkCallback(value: String?, stop: () -> Nothing): Int {
    if (value == null) stop()
    return value.length
}
fun callCallback(stop: () -> Nothing): Int { stop() }
fun main() { println("zero arguments") }
fun main(args: Array<String>) {
    println(args.size)
    println(indirect)
    println(flag)
    println(deferred())
    println(Child(argument()).n)
    println(Child(argument()).n)
    println(checkCallback("ok") { error("unused") })
    try { callCallback { error("no return") } } catch (e: IllegalStateException) { println(e.message) }
}`,
    stdout: '0\n1\nfalse\n3\nparent\nchild\nargument\n4\nargument\n4\n2\nno return\n',
  },
  {
    name: 'captured writes preserve only nullability on open receiver types',
    source: `interface Animal { fun sound(): String }
class Dog : Animal {
    override fun sound() = "woof"
    fun dogOnly() = "dog only"
}
class Cat : Animal { override fun sound() = "meow" }
fun main() {
    var animal: Animal? = Dog()
    val swap = { animal = Cat() }
    if (animal != null) {
        println(animal.sound())
    }
    swap()
    if (animal != null) {
        println(animal.sound())
    }
}`,
    stdout: 'woof\nmeow\n',
  },
  {
    name: 'private and protected nested imports use the referencing scope',
    source: `package demo
import demo.Outer.Hidden
import demo.Base.Visible
class Outer {
    private class Hidden(val n: Int)
    fun show() = Hidden(3).n
}
open class Base {
    protected class Visible(val n: Int)
}
class Derived : Base() {
    fun show() = Visible(4).n
}
fun main() { println(Outer().show()); println(Derived().show()) }`,
    stdout: '3\n4\n',
  },
  {
    name: 'custom CharSequence operations observe only the necessary reads',
    source: String.raw`class Chars(private val backing: CharSequence) : CharSequence by backing {
    override fun get(index: Int): Char {
        print("get $index;")
        return backing[index]
    }
    override fun subSequence(startIndex: Int, endIndex: Int): CharSequence {
        print("sub $startIndex-$endIndex;")
        return backing.subSequence(startIndex, endIndex)
    }
}
fun main() {
    val chars: CharSequence = Chars("abc")
    println(chars.indexOf("a"))
    println(chars.lastIndexOf('b'))
    println(chars.isBlank())
    println(chars.contains(Chars("bc")))
    println("xyabc".removeSuffix(Chars("bc")))
    println(chars.split("b"))
}`,
    stdout:
      'get 0;0\nget 2;get 1;1\nget 0;false\nget 0;get 0;get 0;get 1;get 1;get 2;true\n' +
      'get 0;get 1;xya\nget 0;get 1;sub 0-1;get 2;sub 2-3;[a, c]\n',
  },
  {
    name: 'captured writes of a single subtype preserve matching smart casts',
    source: `open class Shape
class Circle : Shape() { val radius: Int = 1 }
fun main() {
    var shape: Shape? = Circle()
    val replace = { shape = Circle() }
    if (shape != null && shape is Circle) println(shape.radius)
    replace()
    when (shape) {
        is Circle -> println(shape.radius)
        else -> println("unknown")
    }
}`,
    stdout: '1\n1\n',
  },
  {
    name: 'CharSequence collection overloads use the Kotlin signatures',
    source: String.raw`import kotlin.random.Random
fun main() {
    val chars: CharSequence = StringBuilder("aba")
    println(listOf(chars.none(), chars.any(), "".none(), "".any()))
    println(listOf(chars.lastOrNull { it.isLetter() }, chars.single { it == 'b' }, chars.findLast { it == 'a' }))
    println(listOf(chars.substring(1..2), chars.elementAtOrNull(9), chars.elementAtOrElse(9) { 'z' }))
    println(chars.associate { it to it.code })
    println(chars.associateBy({ it.code }, { it.toString() }))
    println(listOf(chars.maxByOrNull { it.code }, chars.minBy { it.code }))
    println(listOf(chars.reduceOrNull { acc, c -> if (c > acc) c else acc }, "".reduceOrNull { acc, _ -> acc }))
    println(chars.foldIndexed("") { index, acc, c -> "$acc$index$c" })
    println(chars.runningFold("") { acc, c -> acc + c })
    println(chars.scan(0) { acc, c -> acc + c.code })
    val builder: StringBuilder = StringBuilder("ab").onEach { print(it) }
    println(builder)
    println(listOf(chars.indexOfAny(charArrayOf('z', 'b')), chars.lastIndexOfAny(listOf("ab", "ba"))))
    println(listOf(chars.commonSuffixWith("xxA", true), chars.repeat(2), chars.contentEquals("ABA", true), chars.random(Random(42))))
}`,
    stdout:
      '[false, true, true, false]\n[a, b, a]\n[ba, null, z]\n{a=97, b=98}\n{97=a, 98=b}\n[b, a]\n[b, null]\n0a1b2a\n[, a, ab, aba]\n[0, 97, 195, 292]\nabab\n[1, 1]\n[a, abaaba, true, a]\n',
  },
  {
    name: 'CharSequence callbacks observe mutations before the next character read',
    source: String.raw`fun main() {
    val b = StringBuilder("ab")
    val chars: CharSequence = b
    println(chars.fold("") { result, c ->
        if (c == 'a') b.setCharAt(1, 'x')
        result + c
    })
    b.setCharAt(1, 'b')
    println(chars.flatMap { c ->
        if (c == 'a') b.setCharAt(1, 'x')
        listOf(c)
    })
    b.setCharAt(1, 'b')
    println(chars.associateWith { c ->
        if (c == 'a') b.setCharAt(1, 'x')
        c.code
    })
    b.setCharAt(1, 'b')
    println(chars.maxOf { c ->
        if (c == 'a') b.setCharAt(1, 'x')
        c.code
    })
    val long = StringBuilder("abc")
    val mutableChars: CharSequence = long
    println(mutableChars.zipWithNext { lhs, rhs ->
        long.setCharAt(1, 'x')
        "$lhs$rhs"
    })
}`,
    stdout: 'ax\n[a, x]\n{a=97, x=120}\n120\n[ab, xc]\n',
  },
  {
    name: 'unsigned array initializer overloads and boxed numeric accumulators',
    source: String.raw`@OptIn(ExperimentalUnsignedTypes::class)
fun main() {
    println(UByteArray(3) { (it + 255).toUByte() }.contentToString())
    println(UShortArray(3) { (it + 65535).toUShort() }.contentToString())
    println(UIntArray(3) { it.toUInt() }.contentToString())
    println(ULongArray(3) { it.toULong() + ULong.MAX_VALUE }.contentToString())
    val long = arrayOf(Long.MAX_VALUE, 2L)
    val float = arrayOf(100000000f, 1f, -100000000f)
    val short = arrayOf(32767.toShort(), 2.toShort())
    val byte = arrayOf(127.toByte(), 2.toByte())
    println(listOf(long.sum(), float.sum(), short.sum(), byte.sum()))
    println(listOf(long.average(), float.average(), short.average(), byte.average()))
    println(arrayOf<Long>().average())
}`,
    stdout:
      '[255, 0, 1]\n[65535, 0, 1]\n[0, 1, 2]\n[18446744073709551615, 0, 1]\n[-9223372036854775807, 0.0, 32769, 129]\n[4.611686018427388E18, 0.3333333333333333, 16384.5, 64.5]\nNaN\n',
  },
  {
    name: 'inline writes remain local to the enclosing function',
    source: String.raw`fun main() {
    var value: Any = "text"
    listOf(1).forEach { value = it }
    if (value is String) println(value.length) else println("not string")
    val check = { if (value is String) value.length else 0 }
    println(check())
}`,
    stdout: 'not string\n0\n',
  },
  {
    name: 'default-method interfaces initialize before the class and complementary tests cover open sealed branches',
    source: String.raw`interface Default {
    val number: Int get() = 1
    companion object { init { println("default") } }
}
interface Abstract : Default {
    fun name(): String
    companion object { init { println("abstract") } }
}
interface Also {
    fun also(): Int = 2
    companion object { init { println("also") } }
}
class Impl : Abstract, Also {
    override fun name(): String = "impl"
    companion object { init { println("impl") } }
}
sealed interface Shape
interface Tagged
open class Group : Shape
class Marked : Shape, Tagged
fun choose(s: Shape): Int = when (s) {
    is Tagged -> 1
    !is Tagged -> 2
}
fun main() {
    println("start")
    Impl()
    println(choose(Group()))
    println(choose(Marked()))
}`,
    stdout: 'start\ndefault\nalso\nimpl\n2\n1\n',
  },
  {
    name: 'a when over a nullable Nothing subject exhausts its null case',
    source: `fun isNull(value: Nothing?): Int = when (value) { is Nothing? -> 1 }
fun main() {
    val v = null
    println(when (v) { null -> 2 })
    println(isNull(v))
}`,
    stdout: '2\n1\n',
  },
  {
    name: 'upcasting a receiver preserves the original variable type',
    source: `fun main() {
    val builder = StringBuilder("abc")
    val sequence = builder as CharSequence
    builder.setCharAt(1, 'x')
    println(sequence)
    val text: String? = "abc"
    val general = text as CharSequence
    println(text.length)
    println(general)
}`,
    stdout: 'axc\n3\nabc\n',
  },
  {
    name: 'a Nothing-returning infix call terminates while safe calls can be skipped',
    source: String.raw`infix fun Int.abort(reason: String): Nothing = error(reason)
fun compute(): Int { 1 abort "stop" }
class Sink {
    fun drop(message: String) { println(message) }
}
fun check(sink: Sink?): Int {
    sink?.drop(error("must be skipped"))
    return 3
}
fun main() {
    try { println(compute()) } catch (e: IllegalStateException) { println(e.message) }
    println(check(null))
}`,
    stdout: 'stop\n3\n',
  },
  {
    name: 'covariant overrides coexist with inherited JVM bridges',
    source: String.raw`open class Base(open val value: Any) {
    open fun get(): Any = value
}
open class Parent : Base("parent") {
    override val value: String get() = "ok"
    override fun get(): String = "from " + value
}
class Child : Parent() {
    override val value: String = "child"
    override fun get(): String = super.get()
}
fun main() { println(Child().get()) }`,
    stdout: 'from child\n',
  },
  {
    name: 'text overloads preserve selector types, ranges, and destinations',
    source: String.raw`fun main() {
    val s = "abc"
    println(s.sumOf { it.code.toLong() })
    println(s.sumOf { it.code.toDouble() })
    println(s.sumOf { it.code.toUInt() })
    println(s.sumOf { it.code.toULong() })
    println(s.groupBy({ it }, { it.code }))
    println(s.toCharArray(0, 2).contentToString())
    val target = charArrayOf('-', '-', '-', '-')
    println(s.toCharArray(target, 1, 1, 3).contentToString())
    println(listOf(s.reduceIndexed { index, acc, char -> if (index == 2) char else acc },
        s.reduceIndexedOrNull { _, acc, _ -> acc }, s.reduceRight { _, acc -> acc },
        "".reduceRightOrNull { _, acc -> acc }, s.runningReduce { _, char -> char }))
    println(s.mapIndexedNotNull { index, char -> if (index == 1) null else char.toString() })
    println(s.mapTo(mutableListOf<Int>()) { it.code })
    println(s.filterTo(StringBuilder("prefix-")) { it != 'b' })
    println(s.firstNotNullOf { if (it == 'c') it.code else null })
    println(s.firstNotNullOfOrNull { if (it == 'q') it.code else null })
    println(s.findAnyOf(listOf("bc", "c")))
    println(s.findLastAnyOf(listOf("bc", "c")))
    println(s.minWithOrNull(compareBy<Char> { it.code }))
    println(s.maxWith(compareBy<Char> { it.code }))
    println(s.toCollection(mutableListOf('z')))
    println(s.toHashSet().size)
    println(s.regionMatches(1, StringBuilder("bC"), 0, 2, ignoreCase = true))
}`,
    stdout:
      '294\n294.0\n294\n294\n{a=[97], b=[98], c=[99]}\n[a, b]\n[-, b, c, -]\n[c, a, c, null, [a, b, c]]\n[a, c]\n[97, 98, 99]\nprefix-ac\n99\nnull\n(1, bc)\n(2, c)\na\nc\n[z, a, b, c]\n3\ntrue\n',
  },
  {
    name: 'library accessors permit Kotlin overrides without descriptor collisions',
    source: String.raw`class Valid : Exception() {
    override val message: String get() = "custom"
}
class Text(private val backing: CharSequence) : CharSequence by backing {
    override val length: Int get() = backing.length
}
fun main() { println(Valid().message); println(Text("abc").length) }`,
    stdout: 'custom\n3\n',
  },
  {
    name: 'ArrayList removeIf preserves JVM callback null checks',
    source: String.raw`fun main() {
    val a = mutableListOf(1, 2, 3)
    try {
        a.removeIf { if (it == 1) a.clear(); false }
    } catch (error: NullPointerException) {
        println("null check")
    }
    println(a)
    val nullable = mutableListOf<Int?>(1, 2, 3)
    try {
        nullable.removeIf { println(it); if (it == 1) nullable.clear(); false }
    } catch (error: Exception) {
        println(error)
    }
}`,
    stdout: 'null check\n[]\n1\nnull\nnull\njava.util.ConcurrentModificationException\n',
  },
  {
    name: 'generated interface bridges initialize their interface companions',
    source: String.raw`interface Named : Comparable<String> {
    override fun compareTo(other: String): Int
    companion object { init { println("comparison interface") } }
}
interface Base {
    val token: Any
}
interface Derived : Base {
    override val token: String
    companion object { init { println("property interface") } }
}
class Item : Named, Derived {
    override fun compareTo(other: String): Int = 0
    override val token: String = "item"
}
fun main() { println("start"); Item() }`,
    stdout: 'start\ncomparison interface\nproperty interface\n',
  },
  {
    name: 'ArrayList growth gives a running sort the previous element buffer',
    source: String.raw`fun sortAndGrow(list: MutableList<Int>, changeAt: Int) {
    var comparisons = 0
    try {
        list.sortWith(Comparator { a, b ->
            comparisons++
            if (comparisons == changeAt) list.add(4)
            a.compareTo(b)
        })
    } catch (error: ConcurrentModificationException) {
        println(list)
    }
}
fun main() {
    sortAndGrow(mutableListOf(3, 1, 2), 1)
    sortAndGrow(mutableListOf(3, 1, 2), 3)
    val roomy = ArrayList<Int>(10)
    roomy.addAll(listOf(3, 1, 2))
    sortAndGrow(roomy, 1)
    val empty = mutableListOf<Int>()
    empty.addAll(listOf(3, 1, 2))
    sortAndGrow(empty, 1)
}`,
    stdout: '[3, 1, 2, 4]\n[1, 3, 2, 4]\n[1, 2, 3, 4]\n[1, 2, 3, 4]\n',
  },
  {
    name: 'malformed JVM format specifiers fail before formatting any arguments',
    source: String.raw`class Noisy {
    override fun toString(): String {
        println("unexpected side effect")
        return "noise"
    }
}
fun main() {
    for (pattern in listOf("%.d", "%5", "%1$", "%08,3d", "%!", "%- ", "%", "%Q %5")) {
        try { println(pattern.format(1)) } catch (error: Exception) { println(error.message) }
    }
    try { println("%s %5".format(Noisy())) } catch (error: Exception) { println(error.message) }
}`,
    stdout:
      "Conversion = '.'\nConversion = '5'\nConversion = '1'\nConversion = '0'\nConversion = '!'\nConversion = '-'\nConversion = '%'\nConversion = 'Q'\nConversion = '5'\n",
  },
  {
    name: 'a data class equality overload preserves structural equals',
    source: String.raw`data class Point(val x: Int) {
    fun equals(other: Int): Boolean = x == other
}
data class Custom(val x: Int) {
    override fun equals(other: Any?): Boolean = false
    override fun hashCode(): Int = 0
}
fun main() {
    val a = Point(1)
    val b = Point(1)
    println(a == b)
    println(a.equals(1))
    println(setOf(a).contains(b))
    println(Custom(1) == Custom(1))
}`,
    stdout: 'true\ntrue\ntrue\nfalse\n',
  },
  {
    name: 'escaped infix names resolve like ordinary escaped calls',
    source: 'infix fun Int.`is`(n: Int) = this == n\nfun main() { println(1 `is` 1); println(1.`is`(1)) }',
    stdout: 'true\ntrue\n',
  },
  {
    name: 'mutable maps retain the same live views across reads and writes',
    source: `fun main() {
    val map = mutableMapOf("a" to 1)
    val values = map.values
    val views = hashSetOf(values)
    println(map.values in views)
    println(map.values === values)
    println(map.keys === map.keys)
    println(map.entries === map.entries)
    map["b"] = 2
    println(values)
}`,
    stdout: 'true\ntrue\ntrue\ntrue\n[1, 2]\n',
  },
  {
    name: 'a delegated local var shares its delegate across lambda calls',
    source: `import kotlin.properties.Delegates
fun main() {
    var score: Int by Delegates.notNull()
    score = 5
    val up = { score += 2; score }
    println(up())
    println(score)
}`,
    stdout: '7\n7\n',
  },
  {
    name: 'failed JVM class initialization cannot expose an object or enum entry',
    source: `object Broken { init { println("object"); error("object failure") }; val value = 7 }
enum class BrokenEnum {
    One;
    init { println("enum"); error("enum failure") }
    companion object { val value = 9 }
}
fun probe(action: () -> Unit) {
    try { action() } catch (e: Throwable) {
        println(e)
        println(e.cause)
    }
}
fun main() {
    probe { println(Broken.value) }
    probe { println(Broken.value) }
    probe { println(BrokenEnum.value) }
    probe { println(BrokenEnum.One) }
}`,
    stdout:
      'object\njava.lang.ExceptionInInitializerError\njava.lang.IllegalStateException: object failure\n' +
      'java.lang.NoClassDefFoundError: Could not initialize class Broken\n' +
      'java.lang.ExceptionInInitializerError: Exception java.lang.IllegalStateException: object failure [in thread "main"]\n' +
      'enum\njava.lang.ExceptionInInitializerError\njava.lang.IllegalStateException: enum failure\n' +
      'java.lang.NoClassDefFoundError: Could not initialize class BrokenEnum\n' +
      'java.lang.ExceptionInInitializerError: Exception java.lang.IllegalStateException: enum failure [in thread "main"]\n',
  },
  {
    name: 'the iteration order of hash maps and sets',
    source: `fun main() {
    val m = hashMapOf("banana" to 1, "apple" to 2, "cherry" to 3, "date" to 4, "elderberry" to 5)
    println(m)
    println(hashSetOf("zeta", "alpha", "mu", "beta", 100.toString()))
    println(mutableSetOf(3, 1, 2) + listOf(10, -1))
}`,
    stdout: '{banana=1, date=4, apple=2, cherry=3, elderberry=5}\n[zeta, mu, 100, beta, alpha]\n[3, 1, 2, 10, -1]\n',
  },
  {
    name: 'val initialization on a single write through loop exits',
    source: `class One {
    val n: Int
    init {
        do { n = 1 } while (false)
    }
}
class BreakPath {
    val n: Int
    init {
        while (true) {
            n = 2
            break
        }
    }
}
class FinallyPath(seed: Int) {
    val n: Int
    init {
        while (true) {
            try { this.n = if (seed > 0) seed + 1 else seed - 1 }
            finally { break }
        }
    }
}
class SuppressedException {
    val first: Int
    val n: Int
    init {
        while (true) {
            try {
                first = fail()
                n = when (first) {
                    0 -> fail()
                    else -> 4
                }
            }
            finally { break }
        }
    }
    private fun fail(): Int = throw IllegalStateException()
}
fun found(stops: Boolean) {
    val result: Int
    var remaining = 2
    while (true) {
        if (stops || remaining == 0) {
            result = remaining
            break
        }
        remaining--
    }
    println(result)
}
fun main() {
    println(One().n)
    println(BreakPath().n)
    println(FinallyPath(2).n)
    val suppressed = SuppressedException()
    println(suppressed.first)
    println(suppressed.n)
    found(false)
}`,
    stdout: '1\n2\n3\n0\n0\n0\n',
  },
  {
    name: 'sumOf and maxOf pick the Int overload for branches of integer literals',
    source: `fun main() {
    val scores = listOf(1, 2, 3)
    println(scores.sumOf { if (it > 1) 1 else 0 })
    println(scores.maxOf { when (it) { 1 -> 10; else -> 1 } })
    println(scores.sumOf { it.toLong() })
    val counts = mutableMapOf<String, Long>()
    counts["a"] = (counts["a"] ?: 0) + 1
    val total: Long = if (counts.isEmpty()) 0 else counts.getValue("a")
    println("$counts $total \${counts.getOrPut("b") { 0 } + 1L}")
    println(scores.map { if (it > 1) it.toLong() else 0 })
    val fallback: Long = counts.getOrElse("z") { if (scores.size > 1) 5 else 0 }
    println(fallback * 3000000000)
    println(if (scores.size > 5) 3L else { println("side"); 5 })
}`,
    stdout: '2\n10\n6\n{a=1} 1 1\n[0, 2, 3]\n15000000000\nside\n5\n',
  },
  {
    name: 'fun-interface constructors take their type arguments from the call or the expected type',
    source: `import kotlin.properties.ReadOnlyProperty
class A(val n: String) {
    val typed: String by ReadOnlyProperty<A, String> { owner, _ -> owner.n + "!" }
}
val declared: Int by ReadOnlyProperty<Any?, Int> { _, _ -> 1 }
fun main() {
    println(A("a").typed)
    println(declared + 1)
    println(listOf(3, 1, 2).sortedWith(Comparator { a, b -> a - b }))
    val byLength: Comparator<String> = Comparator { a, b -> a.length - b.length }
    println(byLength.compare("a", "bb"))
}`,
    stdout: 'a!\n2\n[1, 2, 3]\n-1\n',
  },
  {
    name: 'smart casts from try survive finally unless finally changes them',
    source: `class Box(val text: String?)
fun main() {
    var box = Box(null)
    try { println(0) } finally { box = Box("abc"); requireNotNull(box.text) }
    println(box.text.length)
    var x: Any = 0
    x = 1
    try { x = "a".repeat(2) } finally { if (x is String) println(x.length) }
    println(x.length)
    var items: Collection<Int> = listOf(1)
    try { items = mutableListOf(2) } finally {}
    items.add(3)
    println(items)
    var y: Any = 0
    try { y = "hello" } finally { y = 5 }
    println(y + 1)
}`,
    stdout: '0\n3\n2\n2\n[2, 3]\n6\n',
  },
  {
    name: 'finally sees assignments before a pending jump',
    source: `fun main() {
    var count = 0
    do {
        try {
            count = 7
            break
        } finally {
            println(count)
            if (true) continue
        }
    } while (count < 0)
    println(count)
}`,
    stdout: '7\n7\n',
  },
  {
    name: 'finally assignments on normal, break, and continue paths',
    source: `fun breakExit() {
    var value: Int
    do {
        try { break }
        finally { value = 2 }
    } while (false)
    println(value)
}
fun continueExit(fail: Boolean) {
    var value: Int
    do {
        try {
            try {
                if (fail) throw IllegalArgumentException()
                continue
            } catch (error: IllegalArgumentException) {
                continue
            } finally {
                value = 3
            }
        } finally {
            value = 4
        }
    } while (value < 0)
    println(value)
}
fun normalExit() {
    var value: Int
    try { println("try") }
    finally { value = 5 }
    println(value)
}
fun overridingExit() {
    var value: Int
    do {
        try { break }
        finally {
            value = 6
            continue
        }
    } while (value < 0)
    println(value)
}
fun main() {
    breakExit()
    continueExit(false)
    continueExit(true)
    normalExit()
    overridingExit()
}`,
    stdout: '2\n4\n4\ntry\n5\n6\n',
  },
  {
    name: 'local names take precedence over unavailable Java APIs',
    source: `import java.util.*
class Scanner {
    val io = "local"
}
fun main() {
    val java = Scanner()
    println(java.io)
}`,
    stdout: 'local\n',
  },
  {
    name: 'string content that resembles property accessors',
    source: 'fun main() { println(" get()=1; set(x)") }',
    stdout: ' get()=1; set(x)\n',
  },
  {
    name: 'case-insensitive matches keep JVM characters and UTF-16 indices',
    source: `fun main() {
    println("İabc".indexOf("ABC", ignoreCase = true))
    println("İ".equals("i", ignoreCase = true))
    println("i".contains("İ", ignoreCase = true))
    println("hello".contains('E', ignoreCase = true))
    println("İ".startsWith('i', ignoreCase = true))
    println(StringBuilder("hello").endsWith('O', ignoreCase = true))
    println("İaİ".lastIndexOf("i", ignoreCase = true))
    println("sſ".endsWith("SS", ignoreCase = true))
    println("Σσς".replace("σ", "x", ignoreCase = true))
    println("İ-a-i".split("i", ignoreCase = true))
    println("𐐀".equals("𐐨", ignoreCase = true))
    println(StringBuilder("𐐀").indexOf("𐐨", ignoreCase = true))
    println("𐐀".compareTo("a", ignoreCase = true))
    println("a".compareTo("𐐀", ignoreCase = true))
    println("𐐀".compareTo("字", ignoreCase = true))
    println("abc".replace("", "-", ignoreCase = true))
    println('İ'.equals('i', ignoreCase = true))
}`,
    stdout: '1\ntrue\ntrue\ntrue\ntrue\ntrue\n2\ntrue\nxxx\n[, -a-, ]\ntrue\n-1\n55200\n-55200\n43217\n-a-b-c-\ntrue\n',
  },
  {
    name: 'indentation trimming normalizes Windows and classic Mac line endings',
    source: `fun main() {
    println("  a\\r\\n  b\\r  c\\n  d".trimIndent())
    println(" |a\\r\\n |b\\r |c".trimMargin())
}`,
    stdout: 'a\nb\nc\nd\na\nb\nc\n',
  },
  {
    name: 'integer parsing bounds with long input and leading zeroes',
    source: `fun main() {
    val zeroes = "0".repeat(50000)
    println((zeroes + "9223372036854775807").toLongOrNull())
    println("-9223372036854775808".toLongOrNull())
    println("9223372036854775808".toLongOrNull())
    println("9".repeat(500000).toIntOrNull())
    println("ff".toIntOrNull(16))
}`,
    stdout: '9223372036854775807\n-9223372036854775808\nnull\nnull\n255\n',
  },
  {
    name: 'array single predicates preserve array-specific failures and the matched value',
    source: `fun report(action: () -> Unit) {
    try { action() } catch (e: Exception) { println(e) }
}
fun main() {
    report { arrayOf("a", "b").single { it == "z" } }
    report { intArrayOf(1, 2, 3).single { println(it); it > 0 } }
    println(arrayOf<String?>(null, "present").single { it == null })
    val elements = arrayOf("first", "second")
    println(elements.single {
        if (it == "second") elements[0] = "new"
        it == "first"
    })
}`,
    stdout:
      'java.util.NoSuchElementException: Array contains no element matching the predicate.\n1\n2\njava.lang.IllegalArgumentException: Array contains more than one matching element.\nnull\nfirst\n',
  },
  {
    name: 'array copying, searching, shuffling, and map operations',
    source: `import kotlin.random.Random
fun main() {
    val contents = intArrayOf(3, 1, 2)
    contents.shuffle(Random(42))
    println(contents.toList())
    println((contents + 9).toList())
    println((contents + intArrayOf(7, 8)).toList())
    println((longArrayOf(1) + listOf(2L, 3L)).toList())
    println((arrayOf("x") + arrayOf("y")).toList())
    println((arrayOf("x") + "z").toList())
    println(intArrayOf(1, 3, 5).binarySearch(3))
    println(intArrayOf(1, 3, 5).binarySearch(4))
    val target = IntArray(5)
    contents.copyInto(target, 1)
    println(target.toList())
    target.copyInto(target, 2, 1, 4)
    println(target.toList())
    val iterable = target.asIterable()
    target[0] = -1
    println(iterable.first())
    println(intArrayOf(2, 3).contentHashCode())
    println(arrayOf(2, 3).toIntArray().toList())
    val labels = mapOf(1 to "a")
    println(labels.none())
    println(emptyMap<Int, String>().ifEmpty { mapOf(0 to "empty") })
    println(labels.onEach { println(it.key) }.firstNotNullOf { it.value })
}`,
    stdout:
      '[1, 3, 2]\n[1, 3, 2, 9]\n[1, 3, 2, 7, 8]\n[1, 2, 3]\n[x, y]\n[x, z]\n1\n-3\n[0, 1, 3, 2, 0]\n[0, 1, 1, 3, 2]\n-1\n1026\n[2, 3]\nfalse\n{0=empty}\n1\na\n',
  },
  {
    name: 'floating ranges and mixed numeric progressions and membership',
    source: `import kotlin.random.Random
fun main() {
    val value = 2.5
    println(value in 0.0..3.0)
    println(when (value) { in 2.0..<3.0 -> "middle"; else -> "outside" })
    println(3.0 in 2.0..<3.0)
    println((1.0..2.0).toString())
    println((Float.NaN..3.0f).isEmpty())
    println(5.0.coerceIn(1.0..3.0))
    println(0.5f.coerceAtLeast(1.0f))
    println(8L.coerceIn(1L..3L))
    println((0 until 3L).toList())
    println((3L downTo 1).toList())
    val small = 1
    val big = 5L
    println(small in 1L..3L)
    println(big in 1..10)
    println(Long.MAX_VALUE in 1..10)
    println(when (small) { in 1L..3L -> "mixed"; else -> "outside" })
    val items: List<Any> = listOf("x", 1)
    println(1 in items)
    println((1L..20L).random(Random(4)))
}`,
    stdout:
      'true\nmiddle\nfalse\n1.0..2.0\ntrue\n3.0\n1.0\n3\n[0, 1, 2]\n[3, 2, 1]\ntrue\ntrue\nfalse\nmixed\ntrue\n3\n',
  },
  {
    name: 'split limits and delimiter order with empty delimiters',
    source: `fun main() {
    println("abc".split("", limit = 2))
    println("abc".split("b", ""))
    println("abc".split("", "b"))
    println("".split(""))
    println("abc".split("", limit = 1))
}`,
    stdout: '[, abc]\n[, a, , c, ]\n[, a, b, c, ]\n[, ]\n[abc]\n',
  },
  {
    name: 'mutable list iterators through nested reversed views',
    source: `fun main() {
    val source = mutableListOf(1, 2, 3)
    val view = source.asReversed().asReversed()
    val iterator: MutableListIterator<Int> = view.listIterator(1)
    println(iterator.next())
    iterator.set(9)
    iterator.add(8)
    println(iterator.previous())
    iterator.remove()
    println(source)
    val forward = view.iterator()
    println(forward.next())
    forward.remove()
    println(source)
    view.addFirst(0)
    view.addLast(7)
    println(source)
    val inserted = source.asReversed().listIterator()
    inserted.add(10)
    inserted.set(11)
    println(source)
    inserted.remove()
    println(source)
}`,
    stdout: '2\n8\n[1, 9, 3]\n1\n[9, 3]\n[0, 9, 3, 7]\n[0, 9, 3, 7, 11]\n[0, 9, 3, 7]\n',
  },
  {
    name: 'sublists share parent changes and compose with reversed views',
    source: `fun main() {
    val source = mutableListOf(8, 3, 2, 1, 7)
    val view = source.subList(1, 4)
    view.reverse()
    println(source)
    source[1] = 9
    println(view)
    val nested = view.subList(1, 3).asReversed()
    nested.add(0, 4)
    println(source)
    println(view)
    println(nested)
    view.sort()
    println(source)
    source.add(10)
    try {
        println(view.size)
    } catch (error: ConcurrentModificationException) {
        println("stale")
    }
}`,
    stdout: '[8, 1, 2, 3, 7]\n[9, 2, 3]\n[8, 9, 2, 3, 4, 7]\n[9, 2, 3, 4]\n[4, 3, 2]\n[8, 2, 3, 4, 9, 7]\nstale\n',
  },
  {
    name: 'character iterables and grouping traverse their sources on demand',
    source: `fun main() {
    val letters = StringBuilder()
    val iterable = letters.asIterable()
    val indexed = letters.withIndex()
    val groups = letters.groupingBy { it }
    letters.append("aba")
    println(iterable.toList())
    println(groups.eachCount())
    letters[0] = 'c'
    println(groups.eachCount())
    println(indexed.toList())

    val words = mutableListOf("a", "b")
    var calls = 0
    val byLength = words.groupingBy {
        calls++
        it.length
    }
    println(calls)
    words.add("cc")
    println(byLength.eachCount())
    words[0] = "ddd"
    println(byLength.eachCount())
    println(calls)
}`,
    stdout:
      '[a, b, a]\n{a=2, b=1}\n{c=1, b=1, a=1}\n[IndexedValue(index=0, value=c), IndexedValue(index=1, value=b), IndexedValue(index=2, value=a)]\n0\n{1=2, 2=1}\n{3=1, 1=1, 2=1}\n6\n',
  },
  {
    name: 'bulk mutations through a reversed view',
    source: `fun main() {
    val source = mutableListOf(1, 3, 2)
    val view = source.asReversed()
    view.sort()
    println(view)
    println(source)
    view.reverse()
    println(view)
    println(source)
}`,
    stdout: '[1, 2, 3]\n[3, 2, 1]\n[3, 2, 1]\n[1, 2, 3]\n',
  },
  {
    name: 'indexed and reversed collection views stay backed by their source',
    source: `fun main() {
    val values = mutableListOf(1, 2, 3)
    val indexed = values.withIndex()
    val readonly: List<Int> = values
    val reverse = readonly.asReversed()
    val mutableReverse = values.asReversed()
    values[0] = 9
    println(indexed.map { it.index + it.value })
    println(reverse)
    mutableReverse[0] = 5
    mutableReverse.add(1, 8)
    println(values)
    println(reverse)
    println(indexed.map { it.value })
}`,
    stdout: '[9, 3, 5]\n[3, 2, 9]\n[9, 2, 8, 5]\n[5, 8, 2, 9]\n[9, 2, 8, 5]\n',
  },
  {
    name: 'primary-constructor properties use virtual getters in initializers',
    source: `open class Base(open val x: Int, plain: Int) {
    val snapshot = x
    init { println("base $x plain $plain") }
}
class Child(override val x: Int) : Base(x, x)
fun main() {
    val child = Child(5)
    println("\${child.snapshot} \${child.x}")
}`,
    stdout: 'base 0 plain 5\n0 5\n',
  },
  {
    name: 'mutable primary-constructor properties in initializers and captures',
    source: `open class Base(val original: Int)
class Counter(var n: Int = 1, val next: Int = n + 1) : Base(n) {
    val read = { n }
    val label: String by lazy { "c" + n.toString() }
    init {
        n = next + 1
        println(n)
    }
    val after = n
}
fun main() {
    val counter = Counter()
    println(counter.original)
    println(counter.after)
    counter.n = 10
    println(counter.read())
    println(counter.label)
}`,
    stdout: '3\n1\n3\n10\nc10\n',
  },
  {
    name: 'typed properties infer their generic delegates',
    source: `import kotlin.properties.Delegates
class Count {
    var value: Int by Delegates.notNull()
}
var label: String? by Delegates.observable(null) { _, old, new ->
    println(old?.length.toString() + " -> " + new?.length.toString())
}
fun main() {
    val count = Count()
    count.value = 42
    println(count.value)
    label = "item"
    label = null
    val items: List<Int> by lazy { emptyList() }
    println(items)
}`,
    stdout: '42\nnull -> 4\n4 -> null\n[]\n',
  },
  {
    name: 'typed power extensions',
    source: `import kotlin.math.pow
fun main() {
    println(2.0.pow(3.0))
    println(2.0f.pow(3))
}`,
    stdout: '8.0\n8.0\n',
  },
  {
    name: 'rounding just below a half and at the double precision boundary',
    source: `import kotlin.math.roundToInt
import kotlin.math.roundToLong
fun main() {
    println(0.49999999999999994.roundToInt())
    println(0.5.roundToInt())
    println((-0.5).roundToInt().toDouble())
    println(4503599627370497.0.roundToLong())
}`,
    stdout: '0\n1\n0.0\n4503599627370497\n',
  },
  {
    name: 'JDK hash collection sizing when copying entries',
    source: `fun main() {
    val source = linkedMapOf(4 to "a", 0 to "b", 8 to "c")
    println(HashMap(source).keys)
    val destination = HashMap<Int, String>()
    destination.putAll(source)
    println(destination.keys)
    println(HashSet(listOf(0, 16, 1, 17, 2, 18, 3, 19, 4, 20, 5, 21)))
}`,
    stdout: '[4, 0, 8]\n[4, 0, 8]\n[0, 16, 1, 17, 2, 18, 3, 19, 4, 20, 5, 21]\n',
  },
  {
    name: 'library enum entries used directly before other library calls',
    source: `import kotlin.time.DurationUnit
import kotlin.time.toDuration
fun main() {
    println(DurationUnit.SECONDS)
    println(DurationUnit.entries)
    println(DurationUnit.values().size)
    println(5.toDuration(DurationUnit.valueOf("SECONDS")))
}`,
    stdout: 'SECONDS\n[NANOSECONDS, MICROSECONDS, MILLISECONDS, SECONDS, MINUTES, HOURS, DAYS]\n7\n5s\n',
  },
  {
    name: 'right reductions, comparator extrema, and adjacent characters',
    source: `fun main() {
    val numbers = listOf(1, 2, 3)
    println(numbers.foldRight(0) { element, acc -> element - acc })
    println(numbers.reduceRight { element, acc -> element - acc })
    println(numbers.maxWithOrNull(compareBy<Int> { -it }))
    println(emptyList<Int>().minWithOrNull(compareBy<Int> { it }))
    println("abc".zipWithNext { a, b -> a.toString() + b.toString() })
}`,
    stdout: '2\n2\n1\nnull\n[ab, bc]\n',
  },
  {
    name: 'floating-point selectors on arrays, maps, and text',
    source: `fun main() {
    println(intArrayOf(1, 2).minOf { if (it == 1) Double.NaN else 1.0 })
    println(arrayOf(1, 2).maxOfOrNull { if (it == 1) Float.NaN else 1.0f })
    println(mapOf(1 to 1, 2 to 2).minOf { if (it.key == 1) Double.NaN else 1.0 })
    println("ab".minOf { if (it == 'a') Double.NaN else 1.0 })
    println(emptyMap<Int, Int>().maxOfOrNull { it.value.toDouble() })
    println(arrayOf(3, 1).minOf { it.toString() })
}`,
    stdout: 'NaN\nNaN\nNaN\nNaN\nnull\n1\n',
  },
  {
    name: 'floating-point collection and selector extrema',
    source: `fun main() {
    println(listOf(1.0f, Float.NaN).min())
    println(listOf(1, 2).minOf { if (it == 1) Double.NaN else 1.0 })
    println(listOf(1, 2).maxOfOrNull { if (it == 1) -0.0f else 0.0f })
    println(listOf(2, 1).minOf { it.toString() })
    println(emptyList<Float>().minOrNull())
}`,
    stdout: 'NaN\nNaN\n0.0\n1\nnull\n',
  },
  {
    name: 'collection subtraction removes every matching occurrence',
    source: `fun main() {
    val values = mutableListOf(1, 1, 2, 3, 3, 4)
    values -= listOf(1, 3)
    println(values)
    values -= values
    println(values)
}`,
    stdout: '[2, 4]\n[]\n',
  },
  {
    name: 'formatted Java streams with chaining',
    source: `fun main() {
    System.out.printf("%s: %03d", "points", 7).println()
    System.out.format(null, "%.2f%n", 1.25)
    System.err.printf("hidden: %d", 2)
}`,
    stdout: 'points: 007\n1.25\n',
  },
  {
    name: 'explicit calls to Char and Boolean operators',
    source: `fun main() {
    println('a'.plus(2))
    println('c'.minus(1))
    println('a'.minus('c'))
    println(Char.MAX_VALUE.inc().code)
    println(Char.MIN_VALUE.dec().code)
    println(true.not())
}`,
    stdout: 'c\nb\n-2\n0\n65535\nfalse\n',
  },
  {
    name: 'smart casts under Boolean negation',
    source: `fun show(text: String?, value: Any) {
    if (!(text == null)) println(text.length)
    if (!(value !is String)) println(value.length)
    if (!(text == null || text.isEmpty())) println(text[0])
}
fun main() { show("abc", "do") }`,
    stdout: '3\n2\na\n',
  },
  {
    name: 'parentheses change no expression but a callee',
    source: `fun pick(f: (Number) -> Unit, n: Int = 0) { f(3) }
fun pick(f: (Int) -> Unit, s: String = "") { f(4) }
fun show(x: String?, flag: Boolean) {
    if (x?.isNotEmpty() ?: (false)) println(x.length)
    println(when (flag) { (true) -> 1; (false) -> 2 })
}
fun main() {
    show("ab", true)
    val empty = if (false) listOf(1) else (emptyList())
    println(empty)
    println(listOf("bb", "a").maxWithOrNull((compareBy { it.length })))
    pick(({ n: Number -> println(n) }))
    println((31 * 2L).toInt())
    var x = 1
    (x) = 2
    println(x)
    val f = { 5 }
    println((f)())
}`,
    stdout: '2\n1\n[]\nbb\n3\n62\n2\n5\n',
  },
  {
    name: 'conditions implying a non-null safe-call result smart-cast its receivers',
    source: `class Box(val text: String?)
fun show(x: String?, box: Box?, any: Any?) {
    val n = x?.length ?: return
    println(x.length + n)
    if (x?.length is Int) println(x.length)
    if (x?.isNotEmpty() ?: false) println(x.length)
    if (x?.isEmpty() == false) println(x.length)
    if (!box?.text.isNullOrEmpty()) println(box.text.length)
    when (box?.text?.length) { 3 -> println(box.text.length); else -> println(0) }
    requireNotNull(box?.text)
    println(box.text.length)
    val s = any as? String ?: return
    println(any.length + s.length)
}
fun main() { show("ab", Box("xyz"), "q") }`,
    stdout: '4\n2\n2\n2\n3\n3\n3\n2\n',
  },
  {
    name: 'resized copies of primitive and reference arrays',
    source: `fun main() {
    val source = intArrayOf(1, 2, 3)
    println(source.copyOf(2).contentToString())
    println(source.copyOf(4).contentToString())
    println(booleanArrayOf(true).copyOf(2).contentToString())
    val refs: Array<String?> = arrayOf("x").copyOf(2)
    println(refs.contentToString())
    println(source.contentToString())
    try { source.copyOf(-1) } catch (e: NegativeArraySizeException) { println(e.message) }
}`,
    stdout: '[1, 2]\n[1, 2, 3, 0]\n[true, false]\n[x, null]\n[1, 2, 3]\n-1\n',
  },
  {
    name: 'inherited defaults through base and derived receiver types',
    source: `open class Parent {
    open fun greet(name: String = "world", message: String = "Hi " + name): String = message
}
class Child : Parent() {
    override fun greet(name: String, message: String): String = message + "!"
}
fun main() {
    println(Child().greet())
    val parent: Parent = Child()
    println(parent.greet("Kotlin"))
    println(Child().greet(message = "Hello"))
}`,
    stdout: 'Hi world!\nHi Kotlin!\nHello!\n',
  },
  {
    name: 'growing a StringBuilder in a loop',
    source: `fun main() {
    val builder = StringBuilder()
    for (index in 0 until 10000) builder.append(index)
    println(builder.length)
    println(builder.substring(38880))
}`,
    stdout: '38890\n9799989999\n',
  },
  {
    name: 'NaN and signed zero in floating-point array extrema',
    source: `fun main() {
    println(doubleArrayOf(1.0, Double.NaN).max())
    println(floatArrayOf(0.0f, -0.0f).min())
    println(doubleArrayOf(-0.0, 0.0).maxOrNull())
    println(floatArrayOf(2.0f, Float.NaN).minOrNull())
}`,
    stdout: 'NaN\n-0.0\n0.0\nNaN\n',
  },
  {
    name: 'live primitive array iterators and list views',
    source: `fun main() {
    val values = intArrayOf(1, 2, 3)
    val view = values.asList()
    val sublist = view.subList(1, 3)
    val snapshot = view.toList()
    val iterator = sublist.listIterator()
    values[0] = 9
    for (value in values) {
        print(value)
        values[1] = 8
    }
    println()
    println(view)
    println(sublist)
    println(iterator.next())
    println(view is MutableList<*>)
    println(snapshot)
}`,
    stdout: '983\n[9, 8, 3]\n[8, 3]\n8\nfalse\n[1, 2, 3]\n',
  },
  {
    name: 'seeded random numbers',
    source: `import kotlin.random.Random
fun main() {
    val r = Random(42)
    println(List(5) { r.nextInt(100) })
    println(r.nextDouble())
    println(r.nextLong())
    println(listOf(1, 2, 3, 4, 5).shuffled(Random(7)))
}`,
    stdout: '[33, 40, 41, 2, 41]\n0.15133155838385304\n-412065243263358597\n[5, 3, 4, 1, 2]\n',
  },
  {
    name: 'numbers and formatted output',
    source: `import kotlin.math.pow
fun main() {
    println(1.0 / 3)
    println(100.0)
    println(1e20)
    println(1.0e-5)
    println(7.0f / 3)
    println(0.1 + 0.2)
    println(10000.0 * (1 + 0.05 / 4).pow(4 * 10))
    println(String.format("%5.2f|%-5d|%s|%,d|%08.3f|%x|%e", 3.14159, 42, "hi", 1234567, -3.5, 255, 12345.678))
    println(10.0.toString() + 1.toString() + 'c'.toString() + 3L.toString())
    println(Int.MAX_VALUE + 1)
    println(-7 / 2 + -7 % 2 + (-7).mod(3))
}`,
    stdout:
      '0.3333333333333333\n100.0\n1.0E20\n1.0E-5\n2.3333333\n0.30000000000000004\n16436.194634870102\n 3.14|42   |hi|1,234,567|-003.500|ff|1.234568e+04\n10.01c3\n-2147483648\n-2\n',
  },
  {
    name: 'data classes',
    source: `data class Point(val x: Int, val y: Int)
data class Named(val name: String, val tags: List<String>)
fun main() {
    val p = Point(1, 2)
    println(p)
    println(p == Point(1, 2))
    println(p.hashCode())
    println(p.copy(y = 5))
    val (x, y) = p
    println(x + y)
    println(Named("a", listOf("x", "y")))
    println(setOf(Point(1, 2), Point(1, 2)).size)
}`,
    stdout: 'Point(x=1, y=2)\ntrue\n33\nPoint(x=1, y=5)\n3\nNamed(name=a, tags=[x, y])\n1\n',
  },
  {
    name: 'sealed classes, data objects, and enums',
    source: `sealed class Shape {
    data class Circle(val r: Double) : Shape()
    data class Rect(val w: Double, val h: Double) : Shape()
    data object Empty : Shape()
}
enum class Dir { N, E, S, W; fun turn() = entries[(ordinal + 1) % entries.size] }
fun area(s: Shape): Double = when (s) {
    is Shape.Circle -> 3.0 * s.r * s.r
    is Shape.Rect -> s.w * s.h
    Shape.Empty -> 0.0
}
fun main() {
    println(listOf(Shape.Circle(1.0), Shape.Rect(2.0, 3.0), Shape.Empty).map { area(it) })
    println(Shape.Empty)
    println(Dir.W.turn())
}`,
    stdout: '[3.0, 6.0, 0.0]\nEmpty\nN\n',
  },
  {
    name: 'durations',
    source: `import kotlin.time.Duration.Companion.hours
import kotlin.time.Duration.Companion.minutes
fun main() {
    println(30.minutes == 0.5.hours)
    println(90.minutes)
    println(1.5.hours + 15.minutes)
    println(25.hours)
}`,
    stdout: 'true\n1h 30m\n1h 45m\n1d 1h\n',
  },
  {
    name: 'standard error, which the screen does not show',
    source: `fun main() {
    System.err.println("oops")
    System.out.println("ok")
    print(1)
    println()
}`,
    stdout: 'ok\n1\n',
  },
  {
    name: 'numbers: receivers of lambdas, mixed operands, constants, boxes, and rounding',
    source: `fun main() {
    println(5.run { this * 2 })
    println(1.5.run { this * 2 })
    println(10.0.div(4))
    println(3.times(2.5))
    val l: Long = 2147483647 + 1
    println(l)
    val a: Int? = 127; val b: Int? = 127; val c: Int? = 1000; val d: Int? = 1000
    println("\${a === b} \${c === d}")
    println(-9223372036854775807 - 1)
    println(kotlin.math.round(-0.5))
    println(listOf(3.0, Double.NaN, 1.0).min())
    println('٣'.digitToInt())
    println("a\\u0041b")
}`,
    stdout: '10\n3.0\n2.5\n7.5\n-2147483648\ntrue false\n-9223372036854775808\n-0.0\nNaN\n3\naAb\n',
  },
  {
    name: 'inference, smart casts of safe calls, and calls of function values',
    source: `val sq: Int.() -> Int = { this * this }
var hits = 0
    set(value) { field = value * 2 }
class Box(val v: Int) { infix fun plusB(o: Box) = Box(v + o.v) }
class B { var c = 1 }
fun main() {
    println(square(3) + 1)
    val m = mutableMapOf<String, MutableList<Int>>()
    m.getOrPut("a") { mutableListOf() }.add(1)
    println(m)
    val fs: List<(Int) -> Int> = listOf({ it + 1 })
    println(fs[0](1))
    val longs: List<Long> = listOf(1, 2)
    println(longs.sum())
    println(maxOf(1, 2L))
    val s: String? = "abc"
    if (s?.length != null) println(s.length)
    val n: String? = null
    println(n + "x")
    println('a' + "bc")
    println(5.sq())
    hits = 3
    println(hits)
    println((Box(1) plusB Box(2)).v)
    val b: B? = B()
    b?.c = 5
    println(b?.c)
    println(1 + listOf<Int>().size)
    println(if (s != null) listOf(1) else emptyList())
}
fun square(x: Int) = x * x`,
    stdout: '10\n{a=[1]}\n2\n3\n2\n3\nnullx\nabc\n25\n6\n3\n5\n1\n[1]\n',
  },
  {
    name: 'the standard library, with the JDK 25 wording of its exceptions',
    source: `fun main() {
    println(HashMap(mapOf(20 to 1, 10 to 2, 1000 to 3, 17 to 4)))
    println("abcabc".lastIndexOf("b", 3))
    println("a,b,c".split(",", limit = 2))
    println("xxaxx".trim('x'))
    println(arrayOf(1, 2, 3).reduce { a, b -> a + b })
    println(setOf(1).single())
    println(5 in 10 downTo 1)
    println(listOf("bb", "a").sortedWith(Comparator { x, y -> x.length - y.length }))
    println(StringBuilder().append(charArrayOf('a', 'b')))
    try { "%,x".format(1) } catch (e: Exception) { println(e) }
    try { "abc".substring(2, 1) } catch (e: Exception) { println(e) }
    try { (1..0).first() } catch (e: Exception) { println(e) }
}`,
    stdout:
      '{1000=3, 17=4, 10=2, 20=1}\n1\n[a, b,c]\na\n6\n1\ntrue\n[a, bb]\nab\njava.util.FormatFlagsConversionMismatchException: Conversion = x, Flags = ,\njava.lang.StringIndexOutOfBoundsException: Range [2, 1) out of bounds for length 3\njava.util.NoSuchElementException: Progression 1..0 is empty.\n',
  },
  {
    name: 'an instance of Any',
    source:
      'fun main() {\n    val a = Any()\n    println(a == a)\n    println(a.toString().startsWith("java.lang.Object@"))\n}',
    stdout: 'true\ntrue\n',
  },
  {
    name: 'the calls that kotlinc resolves among the JVM overloads of the library',
    source: `fun main() {
    val it = mutableListOf(1, 2, 3).listIterator(1)
    println("\${it.next()} \${it.previousIndex()}")
    val built = buildList { add(1) }
    try { built[1] } catch (e: Exception) { println(e) }
    try { (built as MutableList<Int>).add(2) } catch (e: Exception) { println(e) }
    try { "%d".format(null) } catch (e: Exception) { println(e) }
    println("%e".format(Double.MIN_VALUE))
    println(charArrayOf('a', 'b'))
    val long: Long = 1.plus(2).shl(1)
    println(long)
    println(arrayOf(1, 2L)[0] is Long)
    (1..3).onEach { print(it) }
    println()
    try { "ab".repeat(Int.MAX_VALUE) } catch (e: Throwable) { println(e) }
}`,
    stdout:
      "2 1\njava.lang.IndexOutOfBoundsException: index: 1, size: 1\njava.lang.UnsupportedOperationException\njava.util.MissingFormatArgumentException: Format specifier '%d'\n4.900000e-324\nab\n6\ntrue\n123\njava.lang.NegativeArraySizeException: -2\n",
  },
])('runs $name as Kotlin does', ({ source, stdout }) => {
  expect(executeProgram('kotlin', source)).toMatchObject({ kind: 'executed', stdout, uncaughtException: undefined });
});

test('requires a return after an indexed assignment ends a non-Unit function', () => {
  expect(
    executeProgram(
      'kotlin',
      'fun value(): Int {\n    val numbers = intArrayOf(0)\n    numbers[0] = 1\n}\nfun main() { println(value()) }'
    )
  ).toMatchObject({ kind: 'compileError', diagnostics: [{ row: 3 }] });
});

test.each(['listOf(1).sumOf { error("stop") }', 'intArrayOf(1).sumOf { throw IllegalArgumentException("stop") }'])(
  'rejects ambiguous selector overloads before running %s',
  (call) => {
    expect(executeProgram('kotlin', `fun main() { println("before"); ${call} }`)).toMatchObject({
      kind: 'compileError',
      diagnostics: [{ message: expect.stringContaining('sumOf') }],
    });
  }
);

test.each([
  {
    name: 'an index out of bounds',
    source: 'fun main() {\n    println("before")\n    println(listOf(1, 2)[5])\n}',
    stdout: 'before\n',
    uncaughtException: 'java.lang.ArrayIndexOutOfBoundsException: Index 5 out of bounds for length 2',
  },
  {
    name: 'an exhausted character sequence iterator',
    source: `fun main() {
    val chars: CharSequence = StringBuilder("ab")
    val iterator = chars.iterator()
    println(iterator.next())
    println(iterator.next())
    println(iterator.next())
}`,
    stdout: 'a\nb\n',
    uncaughtException: 'java.lang.StringIndexOutOfBoundsException: Index 2 out of bounds for length 2',
  },
  {
    name: 'a replacement whose expanded text exceeds the interpreter limit',
    source: `fun main() {
    val original = "a".repeat(2000)
    println(original.replace("A", "b".repeat(600), ignoreCase = true))
}`,
    stdout: '',
    uncaughtException: 'java.lang.OutOfMemoryError: Java heap space',
  },
  {
    name: 'a division by zero',
    source: 'fun main() {\n    val z = 0\n    println(1 / z)\n}',
    stdout: '',
    uncaughtException: 'java.lang.ArithmeticException: / by zero',
  },
  {
    name: 'endless recursion',
    source: 'fun f(n: Int): Int = f(n + 1) + 1\nfun main() {\n    println(f(0))\n}',
    stdout: '',
    uncaughtException: 'java.lang.StackOverflowError',
  },
  {
    name: 'a format conversion that does not fit its argument',
    source: 'fun main() {\n    println("before")\n    println("%d".format(1.5))\n}',
    stdout: 'before\n',
    uncaughtException: 'java.util.IllegalFormatConversionException: d != java.lang.Double',
  },
  {
    name: 'an array of a negative size',
    source: 'fun main() {\n    val a = IntArray(-1)\n    println(a.size)\n}',
    stdout: '',
    uncaughtException: 'java.lang.NegativeArraySizeException: -1',
  },
])('stops at $name as Kotlin does', ({ source, stdout, uncaughtException }) => {
  expect(executeProgram('kotlin', source)).toMatchObject({ kind: 'executed', stdout, uncaughtException });
});

test('encodes JVM stdout and stderr without splitting surrogate pairs across writes', () => {
  const source = `fun main() {
    val high = "😀".take(1)
    val low = "😀".drop(1)
    println(high)
    print(low)
    print(high)
    print(low)
    print(high)
    println("end")
    System.out.print(low)
    System.out.println(high)
    System.err.print(high)
    System.out.print("ignored stderr here")
    System.err.print(low)
    print(high)
}`;
  expect(executeProgram('kotlin', source)).toMatchObject({
    kind: 'executed',
    stdout: '?\n?😀?end\n??\nignored stderr here',
    stderr: '😀',
    uncaughtException: undefined,
  });
});

test('stops an endless loop at the execution limit', () => {
  expect(executeProgram('kotlin', 'fun main() {\n    var i = 0\n    while (true) i++\n}')).toMatchObject({
    kind: 'limitExceeded',
  });
});

/** Programs with whether kotlinc 2.4.21 compiles them, which decides whether the interpreter may run them. */
test.each([
  [
    'two unrelated interface default functions',
    false,
    'interface A { fun f() = 1 }\ninterface B { fun f() = 2 }\nclass C : A, B\nfun main() {}',
  ],
  [
    'two unrelated interface default properties on an abstract class',
    false,
    'interface A { val x: Int get() = 1 }\ninterface B { val x: Int get() = 2 }\nabstract class C : A, B\nfun main() {}',
  ],
  [
    'unrelated interface and class defaults',
    false,
    'open class A { fun f() = 1 }\ninterface B { fun f() = 2 }\nclass C : A(), B\nfun main() {}',
  ],
  [
    'two concrete overrides of a shared interface root',
    false,
    'interface Base { fun f() = 0 }\ninterface A : Base { override fun f() = 1 }\ninterface B : Base { override fun f() = 2 }\nclass C : A, B\nfun main() {}',
  ],
  [
    'an inherited return type incompatible with an interface contract',
    false,
    'open class A { fun f() = "text" }\ninterface B { fun f(): Int }\nclass C : A(), B\nfun main() {}',
  ],
  [
    'a val inherited as the implementation of an interface var',
    false,
    'open class A { val x = 1 }\ninterface B { var x: Int }\nclass C : A(), B\nfun main() {}',
  ],
  [
    'a write through super to a val',
    false,
    'open class A { val x = 1 }\nclass C : A() { fun change() { super.x = 2 } }\nfun main() {}',
  ],
  [
    'adding a value through a star-projected mutable list',
    false,
    'fun main() { val items: MutableList<*> = mutableListOf(1); items.add("wrong") }',
  ],
  [
    'adding null through a star-projected mutable list',
    false,
    'fun main() { val items: MutableList<*> = mutableListOf(1); items.add(null) }',
  ],
  [
    'writing a read value through a star-projected mutable list',
    false,
    'fun main() { val items: MutableList<*> = mutableListOf(1); items[0] = items[0] }',
  ],
  [
    'assigning through a star-projected Array',
    false,
    'fun main() { val items: Array<*> = arrayOf(1); items[0] = "wrong" }',
  ],
  [
    'writing through a star-projected MutableMap',
    false,
    'fun main() { val items: MutableMap<*, *> = mutableMapOf("key" to 1); items["key"] = "wrong" }',
  ],
  [
    'ambiguous user overloads whose lambda results differ',
    false,
    'fun choose(block: () -> Int, number: Int = 0) { println(block()) }\nfun choose(block: () -> String, text: String = "") { println(block()) }\nfun main() { choose({ 42 }) }',
  ],
  ['reassigning a val initialized in a scope function', false, 'fun main() { val n: Int; run { n = 3 }; n = 4 }'],
  [
    'initializing a val inside an unknown inline invocation',
    false,
    'fun main() { val n: Int; repeat(1) { n = 3 }; println(n) }',
  ],
  [
    'reading a val after a safe call can skip initialization',
    false,
    'fun main() { val text: String? = null; val n: Int; text?.let { n = 3 }; println(n) }',
  ],
  [
    'initializing a val inside a stored lambda',
    false,
    'fun main() { val n: Int; val store = { n = 3 }; store(); println(n) }',
  ],
  ['a cycle between open classes', false, 'open class A : B()\nopen class B : A()\nfun main() {}'],
  ['a cycle between interfaces', false, 'interface A : B\ninterface B : A\nfun main() {}'],
  [
    'a lambda with two parameters of the same name',
    false,
    'fun main() { val f = { x: Int, x: Int -> x }; println(f(1, 2)) }',
  ],
  ['a package-qualified val reassignment', false, 'package demo\nval score = 1\nfun main() { demo.score = 2 }'],
  [
    'a method that clashes with a specialized delegated getter',
    false,
    'class Wrapper(delegate: Lazy<Int>) : Lazy<Int> by delegate { fun getValue(): Int? = 7 }\nfun main() {}',
  ],
  [
    'a generic superclass constructor with incompatible elements',
    false,
    'class Tracked : ArrayList<Int>(listOf("wrong"))\nfun main() {}',
  ],
  [
    'a nullable Int method that clashes with delegated collection remove',
    false,
    'class Ints(private val values: MutableList<Int>) : MutableList<Int> by values {\n    fun remove(value: Int?): Boolean = value == null\n}\nfun main() {}',
  ],
  [
    'an invalid nested range type argument',
    false,
    'fun main() { val invalid: List<ClosedRange<Any>>? = null; println(invalid) }',
  ],
  [
    'an invalid recursive enum bound',
    false,
    'fun invalid(x: Enum<String>?) { println(x) }; fun main() { invalid(null) }',
  ],
  [
    'a function that collides with a generated data component',
    false,
    'data class Point(val x: Int) { fun component1(): String = "x" }; fun main() {}',
  ],
  ['a type mismatch', false, 'fun main() {\n    val x: Int = "a"\n    println(x)\n}'],
  ['a delegated local redeclaring a local', false, 'fun main() { val x = 1; val x by lazy { 2 }; println(x) }'],
  ['a delegated local redeclaring a delegated local', false, 'fun main() { val x by lazy { 1 }; val x by lazy { 2 } }'],
  [
    'a super call that omits an inherited default argument',
    false,
    `open class A { open fun f(x: Int, y: Int = 2): Int = x + y }
open class B : A() { override fun f(x: Int, y: Int): Int = x + y }
class C : B() { override fun f(x: Int, y: Int): Int = super.f(x) }
fun main() { println(C().f(1)) }`,
  ],
  ['a member of a nullable value', false, 'fun main() {\n    val s: String? = null\n    println(s.length)\n}'],
  ['a safe call on a nullable value', true, 'fun main() {\n    val s: String? = null\n    println(s?.length)\n}'],
  ['an assignment to a val', false, 'fun main() {\n    val x = 1\n    x = 2\n    println(x)\n}'],
  ['a missing parenthesis', false, 'fun main() {\n    println("a"\n}'],
  ['a top-level math power call', false, 'fun main() { println(kotlin.math.pow(2.0, 3.0)) }'],
  [
    'an unrelated element type in an array membership check',
    false,
    'fun main() { val n = 1; println(n in arrayOf("x")) }',
  ],
  [
    'an unrelated element type in an array index lookup',
    false,
    'fun main() { val n = 1; println(arrayOf("x").lastIndexOf(n)) }',
  ],
  ['an integer tested against a floating-point range', false, 'fun main() { val n = 1; println(n in 0.0..2.0) }'],
  ['a float array searched by equality', false, 'fun main() { println(floatArrayOf(1.0f).indexOf(1.0f)) }'],
  ['an error-deprecated char conversion', false, "fun main() { println('a'.toUpperCase()) }"],
  ['an error-deprecated Double conversion', false, 'fun main() { println(3.5.toShort()) }'],
  ['an error-deprecated Float conversion', false, 'fun main() { println(3.5f.toByte()) }'],
  ['a double array tested for element membership', false, 'fun main() { println(1.0 in doubleArrayOf(1.0)) }'],
  [
    'when comparing a string subject with a character',
    false,
    'fun main() { val grade = "A"; when (grade) { \'A\' -> println(1); else -> println(2) } }',
  ],
  [
    'when comparing an enum subject with a string',
    false,
    'enum class E { A }; fun main() { when (E.A) { "A" -> println(1); else -> println(2) } }',
  ],
  ['a floating-point value tested against an integer range', false, 'fun main() { val n = 1.5f; println(n in 0..2) }'],
  ['membership inferred from unrelated element types', false, 'fun main() { println(1 in listOf("x")) }'],
  ['a direct Grouping constructor call', false, 'fun main() { println(Grouping(listOf(1), listOf("a"))) }'],
  ['an unknown name', false, 'fun main() {\n    println(y)\n}'],
  ['a missing return', false, 'fun f(x: Int): Int {\n    if (x > 0) return 1\n}\nfun main() {\n    println(f(1))\n}'],
  ['an uninitialized val', false, 'fun main() {\n    val x: Int\n    println(x)\n}'],
  ['a local var read before its first assignment', false, 'fun main() { var n: Int; n = n + 1; println(n) }'],
  ['a local val read before its first assignment', false, 'fun main() { val n: Int; n = n + 1; println(n) }'],
  [
    'a field read before its first assignment',
    false,
    'class A { val n: Int; init { n = this.n + 1 } }; fun main() { println(A().n) }',
  ],
  [
    'an outer local val assignment whose RHS already writes the val',
    false,
    'fun main() { val x: Int; x = if (true) { x = 1; 2 } else 3; println(x) }',
  ],
  [
    'an outer property assignment whose RHS already writes the val',
    false,
    'class A { val n: Int; init { n = if (true) { n = 1; 2 } else 3 } }; fun main() { println(A().n) }',
  ],
  [
    'a finally block reading a field only assigned inside try',
    false,
    `class A {
    val n: Int
    init {
        while (true) {
            try { n = 3 }
            finally { println(n); break }
        }
    }
}
fun main() { println(A().n) }`,
  ],
  [
    'a local assignment whose RHS can throw before a finally break',
    false,
    `fun fail(): Int = throw IllegalStateException()
fun main() {
    var n: Int
    while (true) {
        try { n = fail() }
        finally { break }
    }
    println(n)
}`,
  ],
  [
    'a positional argument after an out-of-order named argument',
    false,
    'fun point(x: Int, y: Int) {}\nfun main() { point(y = 2, 1) }',
  ],
  [
    'noinline on an ordinary Kotlin parameter',
    false,
    'inline fun value(noinline x: Int) = x\nfun main() { println(value(1)) }',
  ],
  [
    'crossinline on an ordinary Kotlin parameter',
    false,
    'inline fun value(crossinline x: Int) = x\nfun main() { println(value(1)) }',
  ],
  [
    'crossinline on a nullable Kotlin function type',
    false,
    'typealias Action = (() -> Int)?\ninline fun value(crossinline x: Action) = x?.invoke() ?: 0\nfun main() {}',
  ],
  [
    'noinline on a nullable Kotlin function type',
    true,
    'typealias Action = (() -> Int)?\ninline fun value(noinline x: Action) = x?.invoke() ?: 0\nfun main() { println(value(null)) }',
  ],
  [
    'a Kotlin override that changes suspend status',
    false,
    'open class Base { open fun value(): Int = 1 }\nclass Child : Base() { override suspend fun value(): Int = 2 }\nfun main() {}',
  ],
  [
    'a Kotlin override with incompatible generic bounds',
    false,
    `open class Base { open fun <T : Number> value(x: T): String = "base" }
class Child : Base() { override fun <U : CharSequence> value(x: U): String = "child" }
fun main() { val value: Base = Child(); println(value.value(42)) }`,
  ],
  [
    'a Kotlin override with equivalent substituted generic bounds',
    true,
    `open class Base<T> { open fun <U : T> value(x: U): String = "base" }
class Child : Base<String>() { override fun <V : String> value(x: V): String = x }
fun main() { val value: Base<String> = Child(); println(value.value("child")) }`,
  ],
  [
    'a return from a crossinline comparator selector',
    false,
    'fun main() { listOf(3, 1).sortedBy { if (it == 3) return; it } }',
  ],
  [
    'a break from a crossinline comparator selector',
    false,
    'fun main() { while (true) { listOf(3, 1).sortedBy { if (it == 3) break; it } } }',
  ],
  [
    'a setter reading an uninitialized local after a block-bodied getter',
    false,
    `var property: Int = 1
    get() { return field }
    set(value) {
        val missing: Int
        field = missing
    }
fun main() { println("started"); property = 2 }`,
  ],
  [
    'a function default reading its own unassigned parameter',
    false,
    'fun invalid(x: Int = x + 1) = x\nfun main() { println(invalid()) }',
  ],
  [
    'a constructor default reading its own unassigned parameter',
    false,
    'class Invalid(val text: String = text)\nfun main() { println(Invalid().text) }',
  ],
  [
    'a constructor default reading a later unassigned parameter',
    false,
    'class Invalid(val a: Int = b, val b: Int = 1)\nfun main() { println(Invalid().a) }',
  ],
  [
    'a smart cast in a closure before a later write to its captured variable',
    false,
    'fun main() { var value: Any = "a"; val read = { if (value is String) value.length else 0 }; value = 1; println(read()) }',
  ],
  [
    'a smart cast in a closure before a sibling closure captures and writes the variable',
    false,
    'fun main() { var value: Any = "a"; val read = { if (value is String) value.length else 0 }; val set = { value = 1 }; println(read()) }',
  ],
  [
    'conflicting delegated members without an explicit override',
    false,
    'interface A { fun f(): String }; interface B { fun f(): String }; class C(a: A, b: B) : A by a, B by b; fun main() {}',
  ],
  [
    'a null check of a captured variable that a closure may set to null',
    false,
    'fun main() { var value: Int? = 1; val reset = { value = null }; if (value != null) println(value + 1); reset() }',
  ],
  [
    'a forward read in a direct top-level initializer',
    false,
    'val a: Int = b + 1\nval b = 3\nfun main() { println(a) }',
  ],
  [
    'a forward read in an inline top-level initializer',
    false,
    'val a = run { b }; val b = 3; fun main() { println(a) }',
  ],
  ['an invalid JVM main array element type', false, 'fun main(args: Array<Int>) { println(args.size) }'],
  ['an invalid JVM main return type', false, 'fun main() = 1'],
  [
    'a writable local property using a read-only delegate',
    false,
    'fun main() { var number: Int by lazy { 1 }; println(number) }',
  ],
  [
    'overloads with the same JVM signature after erasure',
    false,
    'fun total(values: List<Int>): Int = values.sum()\nfun total(values: List<String>): Int = values.size\nfun main() { println(total(listOf(1, 2))) }',
  ],
  [
    'a method with the JVM signature of a generated getter',
    false,
    'class Score(val value: Int) { fun getValue(): Int = value + 1 }; fun main() { println(Score(3).getValue()) }',
  ],
  ['an unnamed loop variable', false, 'fun main() { for (_ in 1..3) println("x") }'],
  ['an escaped underscore loop variable', true, 'fun main() { for (`_` in 1..3) println(`_`) }'],
  [
    'an uninitialized delegate read from a class initializer',
    false,
    'class A {\n    val first = second\n    val second by lazy { 4 }\n}\nfun main() { println(A().first) }',
  ],
  [
    'a smart cast invalidated by an inline write in a capturing lambda',
    false,
    'fun main() { var x: Any = "s"; val f = { run { x = 1 }; if (x is String) x.length else 0 }; println(f()) }',
  ],
  [
    'a declaration with the signature of an inherited getter',
    false,
    'open class Base(val value: Int)\nclass Child : Base(3) {\n    fun getValue(): Int = 7\n}\nfun main() { println(Child().getValue()) }',
  ],
  [
    'inherited methods with conflicting erased signatures',
    false,
    'interface X { fun get(values: List<Int>): Int }; interface Y { fun get(values: List<String>): Int }; abstract class Mixed : X, Y; fun main() {}',
  ],
  ['calling toTypedArray on an object array', false, 'fun main() { println(arrayOf(1, 2).toTypedArray()) }'],
  ['duplicate nested classes', false, 'class A { class B; class B }; fun main() { println(A.B()) }'],
  [
    'a nested class with the name of the companion',
    false,
    'class A { companion object; class Companion }; fun main() {}',
  ],
  [
    'a method that clashes with an inherited Throwable accessor',
    false,
    'class Problem : Exception() { fun getMessage(): String = "custom" }\nfun main() { println(Problem().getMessage()) }',
  ],
  [
    'a method that clashes with a delegated CharSequence accessor',
    false,
    'class Letters : CharSequence by "abc" { fun getLength(): Int = 7 }\nfun main() { println(Letters().getLength()) }',
  ],
  ['a zero-argument main returning Unit?', false, 'fun main(): Unit? = println("executed")'],
  ['an array-argument main returning Unit?', false, 'fun main(args: Array<String>): Unit? = println(args.size)'],
  ['fallthrough in a Unit? function', false, 'fun f(): Unit? {}; fun main() { println(f()) }'],
  ['a bare return from a Unit? function', false, 'fun f(): Unit? { return }; fun main() { println(f()) }'],
  [
    'a callback with an incompatible Unit? result',
    false,
    'fun f(block: () -> Unit?) = block(); fun main() { f { 1 } }',
  ],
  [
    'a missing return after a safe assignment with a terminal RHS',
    false,
    'class Box { var value = 0 }\nclass Stop { val never: Nothing get() = error("never") }\nfun compute(b: Box?, s: Stop): Int { b?.value = s.never }\nfun main() { println(compute(null, Stop())) }',
  ],
  [
    'complementary type tests without null coverage in a nullable sealed when',
    false,
    'sealed interface Shape\ninterface Tagged\nopen class Group:Shape\nclass Marked:Shape,Tagged\nfun choose(s:Shape?):Int=when(s){is Tagged->1;!is Tagged->2}\nfun main() { println(choose(null)) }',
  ],
  ['a class with conflicting visibility modifiers', false, 'private public class A\nfun main() {}'],
  ['a function with conflicting visibility modifiers', false, 'internal private fun f() = 1; fun main() {}'],
  ['a Nothing-returning function that falls through', false, 'fun bad(): Nothing { println("bad") }; fun main() {}'],
  ['a Nothing-returning function that always throws', true, 'fun abort(): Nothing { error("done") }; fun main() {}'],
  [
    'a nullable is test does not prove the subject nonnull',
    false,
    'fun size(value: Any?) { if (value is String?) println(value.length) }; fun main() {}',
  ],
  [
    'a nullable negated is test does not prove the subject nonnull',
    false,
    'fun size(value: Any?) { if (value !is String?) return; println(value.length) }; fun main() {}',
  ],
  [
    'a private nested type reached by its package',
    false,
    'package demo\nclass Outer { private class Hidden }; fun main() { val value: demo.Outer.Hidden? = null }',
  ],
  [
    'a private nested type used outside its owner after import',
    false,
    'package demo\nimport demo.Outer.Hidden\nclass Outer { private class Hidden }; fun main() { Hidden() }',
  ],
  [
    'a private superclass property read through super',
    false,
    'open class Parent { private val x = 1 }; class Child : Parent() { fun peek() = super.x }; fun main() {}',
  ],
  [
    'a private object member through its qualifier',
    false,
    'object Vault { private val secret = 7 }; fun main() { println(Vault.secret) }',
  ],
  [
    'a private companion member through its qualifier',
    false,
    'class Vault { companion object { private val secret = 7 } }; fun main() { println(Vault.secret) }',
  ],
  [
    'a private companion property from its enclosing class',
    true,
    'class Vault { companion object { private val secret = 7 }; fun reveal() = Vault.secret }; fun main() { println(Vault().reveal()) }',
  ],
  ['a private member from outside', false, 'class A {\n    private val x = 1\n}\nfun main() {\n    println(A().x)\n}'],
  [
    'a protected member from outside',
    false,
    'open class Base {\n    protected fun p() = 1\n}\nfun main() {\n    println(Base().p())\n}',
  ],
  [
    'private members from the class, its companion, and its nested classes',
    true,
    'class A {\n    private val q = 2\n    companion object {\n        private val secret = 3\n        fun peek(a: A) = a.q\n    }\n    fun useSecret() = secret\n    class Nested {\n        fun look(a: A) = a.q + secret\n    }\n}\nfun main() {\n    println(A.peek(A()) + A().useSecret() + A.Nested().look(A()))\n}',
  ],
  ['an instance of a sealed class', false, 'sealed class Shape\nfun main() {\n    println(Shape())\n}'],
  ['an assignment to a parameter', false, 'fun f(x: Int) {\n    x = 2\n    println(x)\n}\nfun main() { f(1) }'],
  ['a local declared twice', false, 'fun main() {\n    val a = 1\n    val a = 2\n    println(a)\n}'],
  [
    'a local that hides a parameter',
    true,
    'fun f(a: Int): Int {\n    val a = 2\n    return a\n}\nfun main() { println(f(1)) }',
  ],
  [
    'an override of another type',
    false,
    'open class A { open fun f(): Int = 1 }\nclass B : A() { override fun f(): String = "a" }\nfun main() { println(B().f()) }',
  ],
  [
    'a protected member through a receiver of the superclass',
    false,
    'open class A { protected fun f() = 1 }\nclass B : A() { fun g(a: A) = a.f() }\nfun main() { println(B().g(A())) }',
  ],
  [
    'a protected member through a receiver of the subclass',
    true,
    'open class A { protected fun f() = 1 }\nclass B : A() { fun g(b: B) = b.f() + f() }\nfun main() { println(B().g(B())) }',
  ],
  ['an is check that can never hold', false, 'fun main() {\n    val s = "x"\n    if (s is Int) println(1)\n}'],
  [
    'else before another branch of when',
    false,
    'fun main() {\n    val x = 1\n    when (x) {\n        else -> println(1)\n        1 -> println(2)\n    }\n}',
  ],
  [
    'an Int literal among the branches of a Long subject',
    false,
    'fun main() {\n    val l: Long = 5\n    println(when (l) { 5L -> "five"; 6 -> "six"; else -> "?" })\n}',
  ],
  ['a private nested class from outside', false, 'class O { private class N }\nfun main() { println(O.N()) }'],
  [
    'a property read before its initializer',
    false,
    'class A {\n    val y = x + 1\n    val x = 1\n}\nfun main() { println(A().y) }',
  ],
  [
    'a smart cast by require',
    true,
    'fun main() {\n    val x: String? = "a"\n    require(x != null)\n    println(x.length)\n}',
  ],
  ['a conversion of a Byte to a Char', false, 'fun main() {\n    val b: Byte = 1\n    println(b.toChar())\n}'],
  ['a superclass without a constructor call', false, 'open class A\nclass B : A\nfun main() { println(1) }'],
  ['a data class parameter without val', false, 'data class D(x: Int)\nfun main() { println(D(1)) }'],
  ['an assignment to a loop variable', false, 'fun main() {\n    for (i in 0..3) {\n        i = 5\n    }\n}'],
  ['open at the top level', false, 'open fun f() = 1\nfun main() { println(f()) }'],
  [
    'an is check of a function type',
    false,
    'fun main() {\n    val f: Any = { x: Int -> x }\n    println(f is (Int) -> Int)\n}',
  ],
  ['an unknown escape', false, 'fun main() {\n    println("\\q")\n}'],
  ['a variable of the type Nothing?', true, 'fun main() {\n    val n = null\n    println(n)\n}'],
  ['a class of the library that Kotlin does not have', false, 'fun main() {\n    println(EmptyList<Int>())\n}'],
  [
    'a var that a smart-cast value initializes, which keeps the declared type',
    true,
    'class Node(val v: Int, var next: Node?)\nfun main() {\n    var head: Node? = null\n    for (i in 1..3) head = Node(i, head)\n    var c = head\n    while (c != null) {\n        println(c.v)\n        c = c.next\n    }\n}',
  ],
  [
    'a smart cast from the body of a for loop, which may not run',
    false,
    'class Node(val v: Int, var next: Node?)\nfun main() {\n    var head: Node? = null\n    for (i in 1..3) head = Node(i, head)\n    println(head.v)\n}',
  ],
  [
    'a when that a smart cast leaves exhaustive',
    true,
    'enum class C { R, G, B }\nfun f(c: C): String {\n    if (c == C.R) return "first"\n    return when (c) { C.G -> "g"; C.B -> "b" }\n}\nfun main() { println(f(C.R)); println(f(C.B)) }',
  ],
  [
    'a when on a variable whose declared type keeps every case',
    false,
    'enum class C { R, G, B }\nfun main() {\n    val c: C = C.R\n    println(when (c) { C.R -> "r"; C.G -> "g" })\n}',
  ],
  [
    'arrayOf whose reified type argument is an intersection of types',
    false,
    'fun main() {\n    println(arrayOf(1, "s").size)\n}',
  ],
  ['println of a Nothing value, which every overload accepts', false, 'fun main() {\n    println(TODO())\n}'],
  [
    'an inferred override with an incompatible function result',
    false,
    'open class Base { open fun item(): Int = 1 }; class Child : Base() { override fun item() = "wrong" }; fun main() {}',
  ],
  [
    'an inferred override with an incompatible property type',
    false,
    'open class Base { open val item: Int = 1 }; class Child : Base() { override val item = "wrong" }; fun main() {}',
  ],
  [
    'an inferred mutable property overriding a read-only property covariantly',
    true,
    'open class Base { open val item: Any = 1 }; class Child : Base() { override var item = "right" }; fun main() {}',
  ],
  [
    'repeated writes to a class val in separate init blocks',
    false,
    'class A { val n: Int; init { n = 1 }; init { this.n = 2 } }\nfun main() { println(A().n) }',
  ],
  [
    'writes to a class val from a repeating loop',
    false,
    'class A { val n: Int; init { n = 1; for (i in 1..2) this.n = i } }\nfun main() { println(A().n) }',
  ],
  [
    'distinct branches initializing a class val once',
    true,
    'class A(flag: Boolean) { val n: Int; init { if (flag) n = 1 else this.n = 2 } }\nfun main() { println(A(true).n) }',
  ],
  [
    'a class val write that can repeat after continue',
    false,
    `class A {
    val n: Int
    init {
        var count = 0
        while (true) {
            n = count++
            if (count < 2) continue
            break
        }
    }
}
fun main() { println(A().n) }`,
  ],
  [
    'a class val reassigned in a secondary constructor after an init block',
    false,
    'class A { val n: Int; init { n = 1 }; constructor(start: Int) { n = start } }\nfun main() { println(A(2).n) }',
  ],
  [
    'a class val possibly assigned by an init block before a secondary constructor writes it',
    false,
    `fun matches() = true
class A {
    val n: Int
    init { if (matches()) n = 1 }
    constructor(start: Int) { n = start }
}
fun main() { println(A(2).n) }`,
  ],
  [
    'a class val reassigned after finally writes it',
    false,
    `class A {
    val n: Int
    init {
        try { println("try") } finally { n = 1 }
        n = 2
    }
}
fun main() { println(A().n) }`,
  ],
  [
    'a read after finally continues on an exceptional path before assignment',
    false,
    `fun mayThrow() {}
fun main() {
    var count: Int
    do {
        try {
            mayThrow()
            count = 7
            break
        } finally {
            if (true) continue
        }
    } while (count < 0)
    println(count)
}`,
  ],
  [
    'a read after a finally that only conditionally assigns',
    false,
    'fun run(set: Boolean) { var n: Int; do { try { break } finally { if (set) n = 1 } } while (false); println(n) }\nfun main() { run(false) }',
  ],
  [
    'a read after breaking from a do-while before assignment',
    false,
    'fun run(stop: Boolean) { var n: Int; do { if (stop) break; n = 1 } while (false); println(n) }\nfun main() { run(true) }',
  ],
  [
    'a condition reached by continue before assignment',
    false,
    'fun run(stop: Boolean) { var n: Int; do { if (stop) continue; n = 1 } while (n < 1) }\nfun main() { run(true) }',
  ],
  [
    'a read after all do-while exits assign the variable',
    true,
    'fun run(stop: Boolean) { var n: Int; do { if (stop) { n = 2; break }; n = 1 } while (false); println(n) }\nfun main() { run(true) }',
  ],
  [
    'a setter on the line of an expression getter without a semicolon',
    false,
    'class A {\n    var c = 1\n    var f: Int get() = c  set(v) { c = v }\n}\nfun main() { val a = A(); a.f = 2; println(a.f) }',
  ],
  [
    'a setter after a getter and a semicolon',
    true,
    'class A {\n    var c = 1\n    var f: Int get() = c; set(v) { c = v }\n}\nfun main() { val a = A(); a.f = 2; println(a.f) }',
  ],
  [
    'the list builder that buildList uses',
    false,
    'class ListBuilderUser\nfun main() {\n    println(ListBuilder<Int>())\n}',
  ],
  [
    'a top-level initializer with a computed getter',
    false,
    'val answer: Int = 1\n    get() = 2\nfun main() { println(answer) }',
  ],
  [
    'a top-level initializer whose getter calls a function named field',
    false,
    `fun field(): Int = 3
    val answer: Int = 0
        get() = field()
    fun main() { println(answer) }`,
  ],
  [
    'a member initializer whose getter calls a function named field',
    false,
    `class Sample {
        fun field(): Int = 4
        val value: Int = 0
            get() = field()
    }
    fun main() { println(Sample().value) }`,
  ],
  [
    'an initializer with computed getter and setter',
    false,
    `class Sample {
        var answer: Int = 0
            get() = 2
            set(value) { println(value) }
    }
    fun main() { println(Sample().answer) }`,
  ],
  [
    'an initializer where field is another object’s member',
    false,
    `class Other(val field: Int)
    class Sample(val other: Other) {
        val answer: Int = 0
            get() = other.field
    }
    fun main() { println(Sample(Other(2)).answer) }`,
  ],
  [
    'an initializer where field is a local variable',
    false,
    `val answer: Int = 0
        get() {
            val field = 3
            return field
        }
    fun main() { println(answer) }`,
  ],
  [
    'a nonlocal return from the two-argument map callback',
    false,
    `fun probe(): Int {
        mapOf(1 to 2).forEach { key, value -> return key + value }
        return 0
    }
    fun main() { println(probe()) }`,
  ],
  [
    'a break from outside the two-argument map callback',
    false,
    `fun main() {
        while (true) {
            mapOf(1 to 2).forEach { key, value -> break }
        }
    }`,
  ],
  [
    'an initializer where a do-while condition reads a loop local named field',
    false,
    `val answer: Int = 0
        get() {
            do { val field = 1 } while (field < 0)
            return 2
        }
    fun main() { println(answer) }`,
  ],
  [
    'an initializer where a do-while condition reads the backing field past a nested binding',
    true,
    `val answer: Int = 0
        get() {
            do { run { val field = 1; println(field) } } while (field < 0)
            return 2
        }
    fun main() { println(answer) }`,
  ],
  [
    'an initializer where field is a lambda parameter',
    false,
    `val answer: Int = 0
        get() = listOf(4).sumOf { field: Int -> field }
    fun main() { println(answer) }`,
  ],
  [
    'an explicit setter parameter that differs from the property type',
    false,
    'class Sample { var answer = 1\n    set(value: String) { println(value) } }\nfun main() { Sample() }',
  ],
  [
    'an initializer with a field reference in a nested lambda',
    true,
    'val answer: Int = 2\n    get() = run { field + 3 }\nfun main() { println(answer) }',
  ],
  [
    'an assignment completed by try alone when a catch can finish without it',
    false,
    'fun failure(): Int { throw IllegalStateException() }\nfun main() { var x: Int; try { x = failure() } catch (e: Exception) { println("caught") }; println(x) }',
  ],
  [
    'a smart cast invalidated by a catch branch',
    false,
    `fun main() {
        var text: String? = "ready"
        if (text != null) {
            try { "bad".toInt() } catch (e: NumberFormatException) { text = null }
            println(text.length)
        }
    }`,
  ],
  [
    'a non-Unit function whose sole return is in if (true)',
    false,
    'fun missing(): Int { if (true) return 1 }\nfun main() { println(missing()) }',
  ],
  [
    'a non-Unit function returning only in the constant-true arm of an if',
    false,
    'fun missing(): Int { if (!false) return 1 else println("missing") }\nfun main() { println(missing()) }',
  ],
  ['nextUp without its math import', false, 'fun main() { println(1.0.nextUp()) }'],
  ['Locale without its import', false, 'fun main() {\n    val l: Locale? = null\n}'],
])('decides whether %s compiles as kotlinc does', (_name, compiles, source) => {
  expect(executeProgram('kotlin', source).kind === 'compileError').toBe(!compiles);
});

test('resolves ordinary field calls and callable backing fields in accessors', () => {
  const source = `fun field(): Int = 3
val answer: Int
    get() = field()

class Sample {
    fun field(): Int = 4
    val value: Int
        get() = field()
    var callback: () -> Int = { 5 }
        get() = { field() + 1 }
        set(next) { field = next }
}

fun main() {
    val sample = Sample()
    println(answer)
    println(sample.value)
    println(sample.callback())
    sample.callback = { 7 }
    println(sample.callback())
}`;
  expect(executeProgram('kotlin', source)).toMatchObject({ kind: 'executed', stdout: '3\n4\n6\n8\n' });
});

test.each([
  [
    'an implicitly imported Java class',
    'fun main() { println(Math.abs(-3)) }',
    'Java のクラスの直接の利用（java.lang.Math）は、この採点環境では使えません。',
  ],
  [
    'a standard text extension outside the interpreter',
    'fun main() { println("abc".chunkedSequence(1)) }',
    'String の chunkedSequenceは、この採点環境では使えません。',
  ],
  [
    'a JVM class implicitly imported by Kotlin',
    'fun main() { println(StringBuffer()) }',
    'Java のクラスの直接の利用（java.lang.StringBuffer）は、この採点環境では使えません。',
  ],
  [
    'a Java method mapped to a mutable Kotlin collection',
    'fun main() { mutableListOf(1).parallelStream() }',
    'MutableList<Int> の parallelStreamは、この採点環境では使えません。',
  ],
  [
    'a Java method inherited by read-only Kotlin collections',
    'fun main() { listOf(1).stream() }',
    'List<Int> の streamは、この採点環境では使えません。',
  ],
  [
    'an instance method of a Java-backed Kotlin type alias',
    'fun main() { StringBuilder("abc").capacity() }',
    'StringBuilder の capacityは、この採点環境では使えません。',
  ],
  [
    'a standard-list member outside the interpreter',
    'fun main() { println(listOf(1, 2).foldRightIndexed(0) { i, v, acc -> acc + i * v }) }',
    'List<Int> の foldRightIndexedは、この採点環境では使えません。',
  ],
  [
    'a standard-map member outside the interpreter',
    'fun main() { println(mapOf(1 to "a").maxWithOrNull(compareBy { it.key })) }',
    'Map<Int, String> の maxWithOrNullは、この採点環境では使えません。',
  ],
  [
    'standard input through a wildcard import',
    'import java.util.*\nfun main() { println(Scanner(System.`in`).nextInt()) }',
    'Java の Scanner（readln() を使ってください）は、この採点環境では使えません。',
  ],
  [
    'a Java class through a wildcard import',
    'import java.util.*\nfun main() { println(LinkedList<Int>()) }',
    'Java のクラスの直接の利用（java.util.LinkedList）は、この採点環境では使えません。',
  ],
  [
    'a Java wildcard import before the implicit Kotlin class',
    'import java.util.*\nfun main() { println(ArrayDeque<Int>()) }',
    'Java のクラスの直接の利用（java.util.ArrayDeque）は、この採点環境では使えません。',
  ],
  [
    'standard input through a qualified class name',
    'fun main() { println(java.util.Scanner(System.`in`).nextInt()) }',
    'Java の Scanner（readln() を使ってください）は、この採点環境では使えません。',
  ],
  [
    'standard input through System',
    'fun main() { println(System.`in`.read()) }',
    'Java の System.in（readln() を使ってください）は、この採点環境では使えません。',
  ],
])('rejects %s as unavailable', (_name, source, message) => {
  expect(executeProgram('kotlin', source)).toMatchObject({ kind: 'compileError', diagnostics: [{ message }] });
});

test('resolves nested classes through the superclass and qualified interface names', () => {
  const source = `class Element(val value: Int = 3)
open class Parent { class Element(val value: Int = 4) }
open class Middle : Parent()
interface Contract {
    class Element(val value: Int = 5)
    fun readNested(): Int = Element().value
}
class Child : Parent() { fun read(): Int = Element().value }
class Grandchild : Middle() { fun read(): Int = Element().value }
class Implementation : Contract { fun read(): Int = Element().value }
fun main() {
    println(Child().read())
    println(Grandchild().read())
    println(Implementation().read())
    println(Implementation().readNested())
    println(Contract.Element().value)
}`;
  expect(executeProgram('kotlin', source)).toMatchObject({ kind: 'executed', stdout: '4\n4\n3\n5\n5\n' });
});

test('validates compile-time annotations and executes value classes and unsigned arrays', () => {
  const source = `import kotlin.ExperimentalUnsignedTypes

@kotlin.jvm.JvmInline()
value class Index(val value: Int)

@kotlin.OptIn(markerClass = [ExperimentalUnsignedTypes::class, kotlin.ExperimentalStdlibApi::class])
fun main() {
    @OptIn(*arrayOf(ExperimentalUnsignedTypes::class))
    val indices = uintArrayOf(1u, 2u)
    println(Index(indices.size))
}`;
  expect(executeProgram('kotlin', source)).toMatchObject({ kind: 'executed', stdout: 'Index(value=2)\n' });
});

test('resolves a custom OptIn annotation before checking its arguments', () => {
  const source = `package example
annotation class OptIn(val reason: String)

@OptIn("demo")
fun answer() = 42

@example.OptIn(reason = "demo")
fun main() { println(answer()) }`;
  expect(executeProgram('kotlin', source)).toMatchObject({ kind: 'executed', stdout: '42\n' });
});

test.each([
  '@OptIn(MissingMarker::class) fun main() {}',
  '@OptIn(123) fun main() {}',
  '@OptIn(String::class) fun main() {}',
  '@OptIn(markers = [ExperimentalUnsignedTypes::class]) fun main() {}',
  '@OptIn(markerClass = ExperimentalUnsignedTypes::class) fun main() {}',
  'class ExperimentalUnsignedTypes\n@OptIn(ExperimentalUnsignedTypes::class) fun main() {}',
  '@OptIn(markerClass = [kotlin.MissingMarker::class]) fun main() {}',
  'fun main() { @OptIn(MissingMarker::class) val answer = 42; println(answer) }',
  'annotation class Mark(val value: Int)\n@Mark(value = 1, value = 2) fun main() {}',
  'annotation class Mark(val value: Int)\n@Mark(1, value = 2) fun main() {}',
  `enum class Choice { A, B }
val choice = Choice.A
annotation class Mark(val value: Choice)
@Mark(choice)
fun main() {}`,
  `annotation class Mark(val values: IntArray)
fun calculate() = 42
@Mark(intArrayOf(1, *intArrayOf(calculate())))
fun main() {}`,
  'fun main() { @Missing val (a, b) = Pair(1, 2); println(a + b) }',
  'fun main() { @Missing for (i in 1..1) println(i) }',
  'fun main() { @Missing while (false) println(1) }',
  'fun main() { @Missing do { println(1) } while (false) }',
  '@JvmInline class Index(val value: Int)\nfun main() {}',
  '@JvmInline fun main() {}',
  '@JvmInline(1) value class Index(val value: Int)\nfun main() {}',
])('rejects invalid compile-time annotations in %s', (source) => {
  expect(executeProgram('kotlin', source)).toMatchObject({ kind: 'compileError' });
});

test.each([
  'fun <@Missing T> same(value: T) = value',
  'class Holder<@Missing T>(val value: T)',
  'typealias Holder<@Missing T> = List<T>',
  'var value = 0\n    set(@Missing next) { field = next }',
])('checks annotations on the parameters of %s', (declaration) => {
  const source = `${declaration}
fun main() { println("ran") }`;
  expect(executeProgram('kotlin', source)).toMatchObject({ kind: 'compileError' });
});

test('validates annotations once referenced signatures and constants are available', () => {
  const source = `@Mark(TITLE)
class Example @Mark("constructor") constructor(@Mark(TITLE) val value: Int) {
    @Mark(TITLE)
    fun read() = value
}
annotation class Mark(val text: String)
const val TITLE = "label"
fun main() { println(Example(42).read()) }`;
  expect(executeProgram('kotlin', source)).toMatchObject({ kind: 'executed', stdout: '42\n' });
});

test('resolves package-qualified constants in Kotlin annotations and constant initializers', () => {
  const source = `package lesson
const val length = "chapter"
const val TITLE = lesson.length + " one"
annotation class Heading(val name: String)
@Heading(lesson.TITLE)
fun main() { println(TITLE) }`;
  expect(executeProgram('kotlin', source)).toMatchObject({ kind: 'executed', stdout: 'chapter one\n' });
});

test('uses instance member precedence for Kotlin annotation arguments', () => {
  const source = `package lesson
const val NAME = "top-level"
annotation class Mark(val value: String)
@Mark(NAME)
class Owner(val NAME: String) {
    @Mark(NAME)
    fun show() = NAME
}
fun main() { println(Owner("instance").show()) }`;
  const qualified = source.replace('    @Mark(NAME)', '    @Mark(lesson.NAME)');
  expect(executeProgram('kotlin', qualified)).toMatchObject({ kind: 'executed', stdout: 'instance\n' });
  for (const declaration of ['class Owner(val NAME: String) {', 'class Owner(name: String) {\n    val NAME = name']) {
    const shadowed = source.replace('class Owner(val NAME: String) {', declaration);
    expect(executeProgram('kotlin', shadowed)).toMatchObject({ kind: 'compileError' });
  }
});

test('uses the Kotlin class header scope for class type-parameter annotations', () => {
  const source = `const val NAME = "top"
@Target(AnnotationTarget.TYPE_PARAMETER)
annotation class Mark(val value: String)
class Box<@Mark(NAME) T>(val NAME: T)
fun main() { println(Box("box").NAME) }`;
  expect(executeProgram('kotlin', source)).toMatchObject({ kind: 'executed', stdout: 'box\n' });
  const member = source.replace(
    '(val NAME: T)',
    '(val NAME: T) {\n    fun <@Mark(NAME) U> tagged(value: U) = value\n}'
  );
  expect(executeProgram('kotlin', member)).toMatchObject({ kind: 'compileError' });
});

test('validates enum-entry annotations against constructors declared later', () => {
  const source = `enum class Color {
    @Label("red") RED,
    @Label("blue") BLUE
}
annotation class Label(val name: String)
fun main() { println(Color.RED) }`;
  expect(executeProgram('kotlin', source)).toMatchObject({ kind: 'executed', stdout: 'RED\n' });
  for (const target of ['PROPERTY', 'FIELD']) {
    const targeted = source.replace(
      'annotation class Label',
      `@Target(AnnotationTarget.${target}) annotation class Label`
    );
    expect(executeProgram('kotlin', targeted)).toMatchObject({ kind: 'executed', stdout: 'RED\n' });
  }
  const classOnly = source.replace('annotation class Label', '@Target(AnnotationTarget.CLASS) annotation class Label');
  expect(executeProgram('kotlin', classOnly)).toMatchObject({ kind: 'compileError' });
  const explicit = source
    .replaceAll('@Label(', '@field:Label(')
    .replace('annotation class Label', '@Target(AnnotationTarget.FIELD) annotation class Label');
  expect(executeProgram('kotlin', explicit)).toMatchObject({ kind: 'executed', stdout: 'RED\n' });
});

test('only object arrays support mapNotNull', () => {
  const objectArray = 'fun main() { println(arrayOf(1, null, 2).mapNotNull { it }) }';
  expect(executeProgram('kotlin', objectArray)).toMatchObject({ kind: 'executed', stdout: '[1, 2]\n' });
  for (const array of ['intArrayOf(1, 2)', 'booleanArrayOf(true, false)', 'uintArrayOf(1u, 2u)']) {
    expect(executeProgram('kotlin', `fun main() { println(${array}.mapNotNull { it }) }`)).toMatchObject({
      kind: 'compileError',
    });
  }
});

test("prints the same identity hashes whatever ran before in the server's process", () => {
  const program = 'class A\nfun main() {\n    println(hashSetOf(A(), A(), A()).map { it.hashCode() })\n}';
  const first = executeProgram('kotlin', program);
  executeProgram('kotlin', 'class B\nfun main() {\n    repeat(100) { println(B()) }\n}');
  expect(executeProgram('kotlin', program)).toEqual(first);
});

test.each([
  ['class Counter\nfun main() { Counter().missing() }', 'Counter には missing がありません。'],
  ['fun main() { println("abc".lenght) }', 'String には lenght がありません。'],
  ['fun main() { println(listOf(1).sizee) }', 'List<Int> には sizee がありません。'],
  ['fun main() { "abc".substrin(1) }', 'String には substrin がありません。'],
  ['fun main() { "abc".toSortedMap() }', 'String には toSortedMap がありません。'],
  ['fun main() { "abc".getBytes() }', 'String には getBytes がありません。'],
  ['fun main() { mapOf("a" to 1).putIfAbsent("b", 2) }', 'Map<String, Int> には putIfAbsent がありません。'],
])('reports a missing member for %s', (program, message) => {
  expect(executeProgram('kotlin', program)).toMatchObject({
    kind: 'compileError',
    diagnostics: [{ message }],
  });
});

test('preserves a type parameter in inferred generic return types', () => {
  const source = `fun <T> wrap(value: T) = listOf(value)
fun <T> pick(first: Boolean, left: T, right: T) = if (first) left else right
fun main() {
    println(wrap("one")[0].length)
    println(pick(true, "four", "two").length)
    println(wrap<String?>(null)[0])
}`;
  expect(executeProgram('kotlin', source)).toMatchObject({ kind: 'executed', stdout: '3\n4\nnull\n' });
});

test('requires a nonnull merge operand for a nullable map value', () => {
  const source = `fun main() {
    val values = mutableMapOf<String, Int?>("key" to 5)
    println(values.merge("key", 1) { old, new -> old + new })
    values.merge("key", 1) { _, _ -> null }
    println(values.containsKey("key"))
}`;
  expect(executeProgram('kotlin', source)).toMatchObject({ kind: 'executed', stdout: '6\nfalse\n' });
  const nullableOperand = source.replace('merge("key", 1)', 'merge("key", null)');
  expect(executeProgram('kotlin', nullableOperand)).toMatchObject({ kind: 'compileError' });
});

test("runs Java's default map methods with its null rules, and a map's default for getValue", () => {
  const source = `fun main() {
    val counts = mutableMapOf<String, Int>()
    for (w in "a b a c".split(" ")) counts.merge(w, 1, Int::plus)
    println(counts.merge("c", 1) { _, _ -> null })
    val groups = mutableMapOf<Int, MutableList<String>>()
    for (s in listOf("aa", "b", "cc")) groups.computeIfAbsent(s.length) { mutableListOf() }.add(s)
    println(listOf(counts, groups, counts.putIfAbsent("a", 9), groups.computeIfPresent(9) { _, v -> v }))
    val nullableCounts = mutableMapOf<String, Int?>("red" to 2, "blue" to null)
    println(nullableCounts.computeIfPresent("red") { _, count -> count + 1 })
    println(nullableCounts.computeIfPresent("blue") { _, count -> count + 1 })
    val withDefault = mutableMapOf<String, Int>().withDefault { 0 }
    withDefault["k"] = withDefault.getValue("k") + 1
    println(listOf(withDefault, withDefault["q"], withDefault.getValue("q")))
}`;
  expect(executeProgram('kotlin', source)).toMatchObject({
    kind: 'executed',
    stdout: 'null\n[{a=2, b=1}, {2=[aa, cc], 1=[b]}, 2, null]\n3\nnull\n[{k=1}, null, 0]\n',
  });
});

test('checks structural Kotlin map changes before applying compute and merge results', () => {
  const source = `class Custom(private val contents: MutableMap<String, Int>) : MutableMap<String, Int> by contents
fun main() {
    val maps = listOf<MutableMap<String, Int>>(mutableMapOf(), sortedMapOf())
    for (map in maps) {
        map["a"] = 1
        try { map.compute("a") { _, _ -> map["b"] = 2; 3 } }
        catch (error: ConcurrentModificationException) { println(listOf(map["a"], map["b"])) }
        try { map.merge("a", 2) { _, _ -> map.remove("b"); 4 } }
        catch (error: ConcurrentModificationException) { println(listOf(map["a"], map["b"])) }
        try { map.computeIfAbsent("c") { map["d"] = 4; 5 } }
        catch (error: ConcurrentModificationException) { println(listOf(map["c"], map["d"])) }
        try { map.computeIfPresent("a") { _, _ -> map.remove("d"); null } }
        catch (error: ConcurrentModificationException) { println(listOf(map["a"], map["d"])) }
        println(map.compute("a") { _, old -> map["a"] = 9; return@compute old!! + 5 })
    }
    val custom = Custom(mutableMapOf("a" to 1))
    custom.compute("a") { _, _ -> custom["b"] = 2; 3 }
    println(listOf(custom["a"], custom["b"]))
}`;
  expect(executeProgram('kotlin', source)).toMatchObject({
    kind: 'executed',
    stdout: '[1, 2]\n[1, null]\n[null, 4]\n[1, null]\n6\n[1, 2]\n[1, null]\n[null, 4]\n[1, null]\n6\n[3, 2]\n',
  });
});

test.each([
  'map.computeIfAbsent("b") { return }',
  'map.merge("a", 2) { _, _ -> return }',
  'map.replaceAll { _, _ -> return }',
  'list.replaceAll { return }',
])('disallows non-local returns from the Java callback in %s', (call) => {
  const source = `fun main() {
    val map = mutableMapOf("a" to 1)
    val list = mutableListOf(1)
    ${call}
}`;
  expect(executeProgram('kotlin', source)).toMatchObject({ kind: 'compileError' });
});

test('detects structural changes in the last Kotlin map replacement callback', () => {
  const source = `fun main() {
    for (map in listOf(mutableMapOf(1 to 1), hashMapOf(1 to 1), sortedMapOf(1 to 1))) {
        map.replaceAll { key, value -> map[key] = 5; value + 1 }
        println(map[1])
        try {
            map.replaceAll { _, value -> map.clear(); value }
            println("missed")
        } catch (error: ConcurrentModificationException) {
            println(map.size)
        }
    }
}`;
  expect(executeProgram('kotlin', source)).toMatchObject({ kind: 'executed', stdout: '2\n0\n2\n0\n2\n0\n' });
});

test.each(['/dev/stdin', '/dev/fd/0'])('preserves Kotlin console read-ahead across readText on %s', (path) => {
  const source = `import java.io.File
fun main() {
    println(readln())
    println("file=" + File("${path}").readText())
    println(readlnOrNull())
}`;
  expect(executeProgram('kotlin', source, { stdin: 'head\ntail\n' })).toMatchObject({
    kind: 'executed',
    stdout: 'head\nfile=\ntail\n',
  });
});

test('preserves standalone carriage returns when reading Kotlin standard input', () => {
  const source = `fun main() {
    println(readln().map { it.code })
    println(readLine()?.map { it.code })
    println(readlnOrNull()?.map { it.code })
}`;
  expect(executeProgram('kotlin', source, { stdin: 'a\rb\rc\r\nd\r' })).toMatchObject({
    kind: 'executed',
    stdout: '[97, 13, 98, 13, 99]\n[100, 13]\nnull\n',
  });
});

test('reads standard input and the files of a run, and leaves the files it writes', () => {
  const source = `import java.io.File
fun main() {
    val count = readln().toInt()
    File("out.txt").writeText("x".repeat(count))
    File("out.txt").appendText("!")
    println(File("in.txt").readLines() + readlnOrNull())
}`;
  expect(executeProgram('kotlin', source, { stdin: '3\n', files: { 'in.txt': 'a\nb\n' } })).toMatchObject({
    kind: 'executed',
    stdout: '[a, b, null]\n',
    finalFiles: { 'in.txt': 'a\nb\n', 'out.txt': 'xxx!' },
  });
});

test('preserves Kotlin buffered file read-ahead across writes', () => {
  const source = String.raw`import java.io.File
fun main() {
    val file = File("scratch-file")
    file.writeText("a\nb")
    file.bufferedReader().use { reader ->
        println(reader.readLine())
        file.writeText("x\ny")
        println(reader.readLine())
    }
    file.writeText("a".repeat(8192) + "old")
    file.bufferedReader().use { reader ->
        println(reader.read().toChar())
        file.writeText("x".repeat(8192) + "new")
        val rest = reader.readText()
        println(rest.length)
        println(rest.take(3) + rest.takeLast(3))
        println(reader.read())
    }
    file.writeText("before")
    file.bufferedReader().use { reader ->
        println(reader.ready())
        file.writeText("after")
        println(reader.readText())
    }
}`;
  expect(executeProgram('kotlin', source)).toMatchObject({
    kind: 'executed',
    stdout: 'a\nb\na\n8194\naaanew\n-1\ntrue\nafter\n',
  });
});

test('reads remaining Kotlin buffered text within the operation budget', () => {
  const source = `import java.io.File
fun main() {
    File("input.txt").bufferedReader().use {
        println(it.read().toChar())
        println(it.readText().length)
        println(it.read())
    }
}`;
  expect(executeProgram('kotlin', source, { files: { 'input.txt': 'x'.repeat(500_000) } })).toMatchObject({
    kind: 'executed',
    stdout: 'x\n499999\n-1\n',
  });
});

test('keeps what writers write until they flush or close, and loses what an unclosed writer holds', () => {
  const source = `import java.io.File
fun main() {
    val printed = File("printed.txt")
    val writer = printed.printWriter()
    writer.print("x🙂".toCharArray())
    writer.println(charArrayOf('y', '!'))
    println(printed.readText().length)
    writer.close()
    writer.println("after close")
    val buffered = File("buffered.txt").bufferedWriter()
    buffered.write("hello")
    buffered.close()
    try { buffered.write("!") } catch (e: java.io.IOException) { println(e.message) }
    File("lost.txt").bufferedWriter().write("never flushed")
}`;
  expect(executeProgram('kotlin', source)).toMatchObject({
    kind: 'executed',
    stdout: '0\nStream closed\n',
    finalFiles: { 'printed.txt': 'x🙂y!\n', 'buffered.txt': 'hello', 'lost.txt': '' },
  });
});

test.each(['', 'suspend '])('ends a Kotlin run immediately from a %smain function', (modifier) => {
  const source = `import java.io.File
import kotlin.system.exitProcess
${modifier}fun beforeExit() { println("before") }
${modifier}fun main() {
    try {
        beforeExit()
        File("scratch-file").bufferedWriter().use {
            it.write("abc")
            exitProcess(0)
        }
    } finally {
        println("finally")
    }
}`;
  expect(executeProgram('kotlin', source)).toMatchObject({
    kind: 'executed',
    stdout: 'before\n',
    finalFiles: { 'scratch-file': '' },
  });
});

test('renders objects passed to a closed Kotlin PrintWriter without writing them', () => {
  const source = `import java.io.File
class Report(private val name: String) {
    override fun toString(): String {
        println("render " + name)
        return name
    }
}
class Broken {
    override fun toString(): String = error("broken report")
}
fun main() {
    val file = File("result.txt")
    val writer = file.printWriter()
    writer.print(Report("open"))
    writer.close()
    writer.print(Report("print"))
    writer.println(Report("println"))
    try { writer.println(Broken()) }
    catch (e: IllegalStateException) { println(e.message) }
    println(file.readText())
}`;
  expect(executeProgram('kotlin', source)).toMatchObject({
    kind: 'executed',
    stdout: 'render open\nrender print\nrender println\nbroken report\nopen\n',
    finalFiles: { 'result.txt': 'open' },
  });
});

test('prints nullable Kotlin character arrays through the PrintWriter array overloads', () => {
  const source = `import java.io.File
fun sample(): CharArray? = charArrayOf('x', 'y')
fun main() {
    val printed = File("chars.txt")
    val chars = sample()
    val noChars: CharArray? = null
    val noString: String? = null
    printed.printWriter().use { writer ->
        writer.print(chars)
        writer.println(chars)
        writer.println(noString)
        try { writer.print(noChars) } catch (error: NullPointerException) { println("print") }
        try { writer.println(noChars) } catch (error: NullPointerException) { println("println") }
    }
}`;
  expect(executeProgram('kotlin', source)).toMatchObject({
    kind: 'executed',
    stdout: 'print\nprintln\n',
    finalFiles: { 'chars.txt': 'xyxy\nnull\n' },
  });
});

test.each([
  ['a local function', 'fun main() {\n  fun local(x: Int) = x + 100; println(local(1))\n}', false],
  ['an anonymous function', 'fun main() {\n  val f = fun(x: Int) = x + 1; println(f(1))\n}', false],
  ['a block body', 'fun main() {\n  fun local(x: Int): Int { return x }; println(local(1))\n}', true],
  ['a semicolon at the end of the row', 'fun main() {\n  fun local(x: Int) = x;\n  println(local(1))\n}', true],
  ['top-level functions', 'fun top() = 1; fun main() { println(top()) }', true],
])('compiles a statement after %s on the row of its semicolon only when kotlinc does', (_name, source, compiles) => {
  expect(executeProgram('kotlin', source).kind === 'compileError').toBe(!compiles);
});

const SUSPEND_LOG = `var log = ""
suspend fun f(x: Int): Int { log += "f$x "; return x }
fun g(x: Int): Int { log += "g$x "; return x }
`;

test.each([
  ['an operand before a suspend call', 'println(g(1) + f(2))', '3\ng1 f2 \n'],
  ['a variable read before a suspend call changes it', 'println(log.length + f(1))', '1\nf1 \n'],
  ['a destructuring declaration', 'val (a, b) = Pair(f(1), f(2))\n    println(a + b)', '3\nf1 f2 \n'],
  [
    'indexed and compound assignments',
    'val a = intArrayOf(0, 0)\n    a[g(1)] = f(5)\n    a[0] += f(3)\n    println(a.toList())',
    '[3, 5]\ng1 f5 f3 \n',
  ],
  ['short-circuit operators', 'println(f(1) > 0 && f(2) > 5 || f(3) == 3)', 'true\nf1 f2 f3 \n'],
  [
    'when with a subject variable and a value',
    'when (val r = f(2)) { 2 -> println("two $r") else -> println("other") }\n    println(when (f(3)) { 3 -> f(30) else -> 0 })',
    'two 2\n30\nf2 f3 f30 \n',
  ],
  [
    'when whose type tests smart-cast its subject',
    'val v: Any = "abc"\n    println(when (v) { is Int -> f(v + 1); is String -> f(v.length); else -> 0 })',
    '3\nf3 \n',
  ],
  [
    'when whose every branch returns',
    'suspend fun sign(x: Int): Int { when (x) { 0 -> return f(0); else -> return f(x / kotlin.math.abs(x)) } }\n    println(sign(-3))',
    '-1\nf-1 \n',
  ],
  [
    'try as a value',
    'val x = try { f(1) / 0 } catch (e: ArithmeticException) { f(7) } finally { g(9) }\n    println(x)',
    '7\nf1 f7 g9 \n',
  ],
  [
    'loop conditions',
    'var i = 0\n    while (f(i) < 2) i++\n    do { i-- } while (f(i) > 0)\n    println(i)',
    '0\nf0 f1 f2 f1 f0 \n',
  ],
  [
    'inline lambdas with labeled returns',
    'println(listOf(1, 2, 3).map { if (it == 2) return@map 0; it + f(it) })',
    '[2, 0, 6]\nf1 f3 \n',
  ],
  [
    'inline lambdas chosen by their result type',
    'println(listOf(1, 2, 3).filter { f(it) % 2 == 1 }.sumOf { f(it * 10) })',
    '40\nf1 f2 f3 f10 f30 \n',
  ],
  [
    'safe calls and assignments',
    `val b: StringBuilder? = null
    println(b?.append(f(1)))
    val c: StringBuilder? = StringBuilder()
    println(c?.append(f(2)))
    class Counter(var count: Int)
    val absent: Counter? = null
    absent?.count = f(3)
    val present = if (g(4) == 4) Counter(0) else null
    present?.count = f(5)
    println(present?.count)`,
    'null\n2\n5\nf2 g4 f5 \n',
  ],
])("runs suspend calls in %s in kotlinc's order", (_name, body, stdout) => {
  const source = `${SUSPEND_LOG}suspend fun main() {
    ${body}
    print(log)
    println()
}`;
  expect(executeProgram('kotlin', source)).toMatchObject({ kind: 'executed', stdout });
});

test('releases skipped components of suspending Kotlin destructuring declarations', () => {
  const source = `suspend fun create() = Turtle(0, 1) to 4
suspend fun main() {
    val (_, n) = create()
    val probe = Turtle(0, 0)
    println(probe.canMoveForward())
    println(n)
}`;
  expect(executeProgram('kotlin', source)).toMatchObject({ kind: 'executed', stdout: 'true\n4\n' });
});

test("reads the variables of the enclosing function in local classes' initializers and constructors", () => {
  const source = `fun main() {
    val seed = 7
    val o = object { val v = seed }
    class C(val x: Int) { val v = seed + x; constructor() : this(seed) }
    println(listOf(o.v, C(1).v, C().v))
}`;
  expect(executeProgram('kotlin', source)).toMatchObject({ kind: 'executed', stdout: '[7, 8, 14]\n' });
});

test('chooses overloads and infers result types from the callable references calls pass', () => {
  const source = `fun len(s: String) = s.length
fun main() {
    println(listOf("a", "bb").map(String::length))
    println(listOf("a", "bb").map(::len))
    println(" x ".let(String::trim))
    println(listOf("ab", "c").sumOf(String::length))
    println(pick(String::length))
    println(doubled(4))
    val five = 5
    println(listOf((five::toString)(), (five::inc)()))
}
val doubled = ::twiceOf
fun twiceOf(x: Int) = x * 2
fun pick(f: (String) -> Int) = 1
fun pick(f: (String, Int) -> Int) = 2`;
  expect(executeProgram('kotlin', source)).toMatchObject({
    kind: 'executed',
    stdout: '[1, 2]\n[1, 2]\nx\n3\n1\n8\n[5, 6]\n',
  });
});

test('resolves Kotlin extensions when a same-name member is inaccessible', () => {
  const source = `class Payload {
    private fun label() = "private"
    fun inside(): String {
        fun Payload.label() = "inside extension"
        return this.label()
    }
}
class Formatting { fun Payload.label() = "member extension" }
fun viaMember() = with(Formatting()) { Payload().label() }
fun main() {
    fun Payload.label() = "local extension"
    println(Payload().label())
    println(Payload().inside())
    println(viaMember())
}`;
  expect(executeProgram('kotlin', source)).toMatchObject({
    kind: 'executed',
    stdout: 'local extension\nprivate\nmember extension\n',
  });
  expect(executeProgram('kotlin', source.replace('fun Payload.label() = "local extension"', ''))).toMatchObject({
    kind: 'compileError',
  });
});

test('releases a Kotlin callable reference receiver when the reference is discarded', () => {
  const source = `fun main() {
    var move: (() -> Boolean)? = Turtle(0, 1)::canMoveForward
    println(move?.invoke())
    move = null
    val probe = Turtle(0, 0)
    println(probe.canMoveForward())
}`;
  expect(executeProgram('kotlin', source)).toMatchObject({ kind: 'executed', stdout: 'true\ntrue\n' });
});

test('resolves bound and unbound Kotlin callable references to local extensions', () => {
  const source = `fun twice() = "top-level"
fun main() {
    fun Int.twice() = this * 2
    val unbound = Int::twice
    val bound = 3::twice
    val typed: (Int) -> Int = Int::twice
    println(listOf(unbound(2), bound(), typed(4), listOf(5, 6).map(Int::twice)))
}`;
  expect(executeProgram('kotlin', source)).toMatchObject({ kind: 'executed', stdout: '[4, 6, 8, [10, 12]]\n' });
});

test('compares Kotlin callable references by their declaration, receiver, and adaptation', () => {
  const source = `fun length(x: Int = 0) = x
fun length(x: String) = x.length
val label = "ready"
data class Owner(val n: Int) {
    fun add(x: Int) = n + x
    fun reference(): (Int) -> Int = ::add
}
fun main() {
    val first: (Int) -> Int = ::length
    val second: (Int) -> Int = ::length
    val other: (String) -> Int = ::length
    val adapted: () -> Int = ::length
    val receiver = Owner(2)
    val property: () -> String = ::label
    println(listOf(first == second, first.hashCode() == second.hashCode(), first == other, first == adapted))
    println(listOf(receiver::add == Owner(2)::add, receiver::add == Owner(3)::add, receiver.reference() == receiver::add))
    println(listOf(property == ::label, setOf(property, ::label).size, mapOf(receiver::add to "key")[Owner(2)::add]))
}`;
  expect(executeProgram('kotlin', source)).toMatchObject({
    kind: 'executed',
    stdout: '[true, true, false, false]\n[true, false, true]\n[true, 1, key]\n',
  });
});

test('prefers Kotlin reflection overloads applicable to function and property references', () => {
  const source = `import kotlin.reflect.KFunction
import kotlin.reflect.KProperty
val title = "ready"
fun size() = title.length
fun kind(ref: Any) = "any"
fun kind(ref: KProperty<*>) = "property"
fun kind(ref: KFunction<Int>) = "function"
fun main() { println(listOf(kind(::title), kind(::size))) }`;
  expect(executeProgram('kotlin', source)).toMatchObject({ kind: 'executed', stdout: '[property, function]\n' });
});

test('selects overloaded Kotlin function references using an expected reflective signature', () => {
  const source = `import kotlin.reflect.KFunction1
fun show(ref: KFunction1<Int, Int>) = ref(3)
fun show(other: Any) = -1
fun f(n: Int) = n + 1
fun f(n: String) = n.length
fun main() { println(show(::f)) }`;
  expect(executeProgram('kotlin', source)).toMatchObject({ kind: 'executed', stdout: '4\n' });
});

test('preserves Kotlin suspend callable identity and distinguishes adaptation', () => {
  const source = `suspend fun value() = 1
fun ordinary() = 2
data class Owner(val n: Int) { suspend fun read() = n }
suspend fun main() {
    val a: suspend () -> Int = ::value
    val b: suspend () -> Int = ::value
    val inferred = ::value
    val owner = Owner(3)
    val bound: suspend () -> Int = owner::read
    val other: suspend () -> Int = Owner(3)::read
    val adapted: suspend () -> Int = ::ordinary
    val adaptedAgain: suspend () -> Int = ::ordinary
    val plain = ::ordinary
    println(listOf(a == b, a == inferred, bound == other, adapted == adaptedAgain, adapted.equals(plain)))
    println(listOf(a(), b(), inferred(), bound(), adapted()))
}`;
  expect(executeProgram('kotlin', source)).toMatchObject({
    kind: 'executed',
    stdout: '[true, true, true, true, false]\n[1, 1, 1, 3, 2]\n',
  });
});

test('distinguishes whole-array and element adaptations of Kotlin vararg references', () => {
  const source = `fun count(vararg values: Any): Int = values.size
fun countInts(vararg values: Int): Int = values.size
fun main() {
    val inferred = ::count
    val array: (Array<out Any>) -> Int = ::count
    val item: (Any) -> Int = ::count
    val integers: (IntArray) -> Int = ::countInts
    println(listOf(inferred(arrayOf("a", "b")), array(arrayOf("a", "b")), item(arrayOf("a", "b")), integers(intArrayOf(1, 2))))
    println(listOf(array == inferred, array.equals(item)))
}`;
  expect(executeProgram('kotlin', source)).toMatchObject({ kind: 'executed', stdout: '[2, 2, 1, 2]\n[true, false]\n' });
});

test('keeps a Kotlin property reference bound when a local shadows the file property', () => {
  const source = `var value = "file"
fun readFileValue() = value
fun main() {
    var value = "local"
    val ref = ::value
    ref.set("changed")
    println(listOf(ref(), value, readFileValue()))
}`;
  expect(executeProgram('kotlin', source)).toMatchObject({ kind: 'executed', stdout: '[changed, local, changed]\n' });
});

test('lets Kotlin property references write through setters visible at their creation site', () => {
  const source = `import kotlin.reflect.KMutableProperty0
import kotlin.reflect.KMutableProperty1
open class Counter {
    var value = 0
        private set
    var count = 0
        protected set
    fun bound(): KMutableProperty0<Int> = this::value
    fun unbound(): KMutableProperty1<Counter, Int> = Counter::value
}
class Sub : Counter() {
    fun own(): KMutableProperty0<Int> = this::count
}
fun main() {
    val item = Sub()
    val another = Counter()
    item.bound().set(2)
    item.unbound().set(another, 3)
    item.own().set(4)
    val outside: Any = item::value
    val outsideProtected: Any = item::count
    println(listOf(item.value, another.value, item.count, outside is KMutableProperty0<*>, outsideProtected is KMutableProperty0<*>))
}`;
  expect(executeProgram('kotlin', source)).toMatchObject({ kind: 'executed', stdout: '[2, 3, 4, false, false]\n' });
  expect(executeProgram('kotlin', source.replace('item.own().set(4)', 'item.count = 4'))).toMatchObject({
    kind: 'compileError',
  });
});

test('initializes an enum entry with a body once, with the arguments it passes', () => {
  const source = `enum class P(val n: Int) {
    X(1) { override fun d() = "x$n" };
    init { println("init $n") }
    abstract fun d(): String
}
fun main() { println(P.X.d()) }`;
  expect(executeProgram('kotlin', source)).toMatchObject({ kind: 'executed', stdout: 'init 1\nx1\n' });
});

test.each([
  ['fun read() = 1', 'read()'],
  ['class Local { fun read() = 1 }', 'Local().read()'],
])('releases turtles unrelated to a captured Kotlin local declaration %s', (declaration, call) => {
  const source = `fun make(): () -> Int {
    val forgotten = Turtle(0, 1)
    ${declaration}
    return { ${call} }
}
fun main() {
    val read = make()
    val probe = Turtle(0, 0)
    println(probe.canMoveForward())
    println(read())
}`;
  expect(executeProgram('kotlin', source)).toMatchObject({ kind: 'executed', stdout: 'true\n1\n' });
});

test('retains turtles actually captured by a Kotlin local declaration', () => {
  const source = `fun make(): () -> Turtle {
    val saved = Turtle(0, 1)
    fun read() = saved
    return { read() }
}
fun main() {
    val read = make()
    val probe = Turtle(0, 0)
    println(probe.canMoveForward())
    println(read() === read())
}`;
  expect(executeProgram('kotlin', source)).toMatchObject({ kind: 'executed', stdout: 'false\ntrue\n' });
});

test('keeps what local functions and classes captured in lambdas that outlive the block declaring them', () => {
  const source = `fun main() {
    val xs = mutableListOf<() -> Int>()
    for (i in 1..2) {
        class K { fun v() = i }
        fun fact(k: Int): Int {
            return if (k <= 1) i else k * fact(k - 1)
        }
        xs.add { K().v() * 100 + fact(3) }
    }
    println(xs.map { it() })
}`;
  expect(executeProgram('kotlin', source)).toMatchObject({ kind: 'executed', stdout: '[106, 212]\n' });
});

test.each([
  ['String::length', true],
  ['String::uppercase', false],
])('checks the function type of %s passed for a fun interface', (reference, compiles) => {
  const source = `fun interface S { fun m(s: String): Int }
fun use(s: S) = s.m("abc")
fun main() { println(use(${reference})) }`;
  expect(executeProgram('kotlin', source).kind).toBe(compiles ? 'executed' : 'compileError');
});

test.each([
  'foo() = 1',
  'plus(a: Value, b: Value) = this',
  'get() = 1',
  'inc() = 1',
  'contains(value: Int) = 1',
  'compareTo(other: Value) = "wrong"',
])('rejects an invalid operator declaration %s before it can be used', (declaration) => {
  const source = `class Value { operator fun ${declaration} }
fun main() { println("ran") }`;
  expect(executeProgram('kotlin', source)).toMatchObject({ kind: 'compileError' });
});

test('uses only operator overloads for implicit invoke syntax', () => {
  const source = `class Format {
    operator fun invoke(text: String) = "text: " + text
    fun invoke(number: Int) = "number: " + number
}
fun main() {
    val format = Format()
    println(format("x"))
    println(format.invoke(3))
}`;
  expect(executeProgram('kotlin', source)).toMatchObject({ kind: 'executed', stdout: 'text: x\nnumber: 3\n' });
  expect(executeProgram('kotlin', source.replace('format.invoke(3)', 'format(3)'))).toMatchObject({
    kind: 'compileError',
  });
});

test('calls values through invoke operators declared as extensions', () => {
  const source = `class A(val n: Int)
operator fun A.invoke(x: Int): Int = n + x
operator fun String.invoke(k: Int) = repeat(k)
fun main() {
    val a = A(1)
    println(a(2))
    println("ab"(2))
}`;
  expect(executeProgram('kotlin', source)).toMatchObject({ kind: 'executed', stdout: '3\nabab\n' });
});

test('resolves implicit invoke on Kotlin nullable receivers through extensions', () => {
  const source = `data class Task(val result: String) { operator fun invoke() = result }
operator fun Task?.invoke(fallback: String = "none") = this?.result ?: fallback
fun main() {
    val task: Task? = null
    println(task())
    println(task("missing"))
    println(Task("ready")())
}`;
  expect(executeProgram('kotlin', source)).toMatchObject({ kind: 'executed', stdout: 'none\nmissing\nready\n' });
  expect(executeProgram('kotlin', source.replace(/^operator fun Task\?\.invoke[^\n]+\n/m, ''))).toMatchObject({
    kind: 'compileError',
  });
});

test('resolves Kotlin invoke extensions through nullable type parameter bounds', () => {
  const source = `open class Task(val n: Int)
class Holder<T>(val value: T)
operator fun Task?.invoke(fallback: Int = 4) = this?.n ?: fallback
fun <T : Task?> perform(task: T): List<Int> = listOf(task(), (task)(), Holder(task).value(), task(8))
fun main() { println(perform(null as Task?)); println(perform(Task(3))) }`;
  expect(executeProgram('kotlin', source)).toMatchObject({
    kind: 'executed',
    stdout: '[4, 4, 4, 8]\n[3, 3, 3, 3]\n',
  });
  expect(executeProgram('kotlin', source.replace('Task?.invoke', 'Task.invoke'))).toMatchObject({
    kind: 'compileError',
  });
});

test('finds and merges the elements of sorted sets and maps by their order, as java.util.TreeSet and TreeMap do', () => {
  const source = `fun main() {
    val t = sortedSetOf(5, 2, 9, 7)
    println(listOf(t.ceiling(3), t.floor(3), t.higher(7), t.lower(2)))
    println(t.descendingSet())
    println(listOf(t.pollFirst(), t.pollLast()))
    println(t)
    val parity = Comparator<Int> { a, b -> a % 2 - b % 2 }
    val odd = sortedSetOf(parity, 1, 3)
    println(listOf(odd, odd.add(5), odd.contains(7)))
    val m = sortedMapOf(parity, 1 to "a", 3 to "b")
    println(listOf(m, 5 in m.keys, odd == setOf(7)))
}`;
  expect(executeProgram('kotlin', source)).toMatchObject({
    kind: 'executed',
    stdout: '[5, 2, 9, null]\n[9, 7, 5, 2]\n[2, 9]\n[5, 7]\n[[1], false, true]\n[{1=b}, true, true]\n',
  });
});

test('keeps the descending set and map collection views live', () => {
  const source = `fun main() {
    val set = sortedSetOf(3, 1, 2)
    val descending = set.descendingSet()
    descending.add(7)
    set.add(0)
    descending.remove(2)
    println(listOf(descending, set))
    val map = sortedMapOf(1 to "a", 2 to "b")
    val keys = map.keys
    val values = map.values
    val entries = map.entries
    map[0] = "z"
    values.remove("a")
    println(listOf(keys, values, entries))
}`;
  expect(executeProgram('kotlin', source)).toMatchObject({
    kind: 'executed',
    stdout: '[[7, 3, 1, 0], [0, 1, 3, 7]]\n[[0, 2], [z, b], [0=z, 2=b]]\n',
  });
});

test.each([
  ['sortedSetOf(1, 2)', 'headSet(2)'],
  ['sortedSetOf(1, 2)', 'tailSet(1)'],
  ['sortedSetOf(1, 2)', 'subSet(1, false, 2, true)'],
  ['sortedMapOf(1 to 1, 2 to 2)', 'headMap(2)'],
  ['sortedMapOf(1 to 1, 2 to 2)', 'tailMap(1)'],
  ['sortedMapOf(1 to 1, 2 to 2)', 'subMap(1, 2)'],
])('reports bounded Kotlin sorted views as unavailable for %s.%s', (collection, view) => {
  const source = `fun main() { val collection = ${collection}; println(collection.${view}) }`;
  expect(executeProgram('kotlin', source)).toMatchObject({
    kind: 'compileError',
    diagnostics: [expect.objectContaining({ message: expect.stringContaining('この採点環境では使えません') })],
  });
});

test('inserts and removes thousands of Kotlin sorted entries within the operation limit', () => {
  const source = `fun main() {
    val sorted = sortedSetOf<Int>()
    for (i in 0 until 3001) sorted.add(i * 1669 % 3001)
    var sum = 0
    while (sorted.isNotEmpty()) sum += sorted.pollFirst() ?: -1
    println(sum)
}`;
  const clock = vi.spyOn(performance, 'now').mockReturnValue(0);
  try {
    expect(executeProgram('kotlin', source)).toMatchObject({ kind: 'executed', stdout: '4501500\n' });
  } finally {
    clock.mockRestore();
  }
});

test('removes elements of sorted sets by their order after their hash codes change', () => {
  const source = `data class P(val name: String, var score: Int)
fun main() {
    val s = sortedSetOf(compareBy<P> { it.name }, P("a", 1), P("b", 2))
    s.first().score = 9
    println(listOf(s.pollFirst(), s.size))
}`;
  expect(executeProgram('kotlin', source)).toMatchObject({ kind: 'executed', stdout: '[P(name=a, score=9), 1]\n' });
});

test('checks natural Kotlin sorted sets when elements are inserted and renders self references', () => {
  const source = `fun main() {
    println(sortedSetOf<Any>("b", "a"))
    println(sortedSetOf<Any>())
    try { println(sortedSetOf<Any>(Any())) }
    catch (error: ClassCastException) { println("not comparable") }
    val map = sortedMapOf<String, Any>()
    map["self"] = map
    println(map)
    val set = sortedSetOf<Any>(compareBy { 0 })
    set.add(set)
    println(set)
}`;
  expect(executeProgram('kotlin', source)).toMatchObject({
    kind: 'executed',
    stdout: '[a, b]\n[]\nnot comparable\n{self=(this Map)}\n[(this Collection)]\n',
  });
});

test('checks runtime Comparable argument types in natural Kotlin sorted collections', () => {
  const source = `class Rank(val n: Int) : Comparable<Rank> {
    override fun compareTo(other: Rank): Int = n.compareTo(other.n)
}
fun main() {
    println(sortedSetOf<Any>(Rank(2), Rank(1)).map { (it as Rank).n })
    for (mixed in listOf(arrayOf<Any>("a", 1), arrayOf<Any>(1, "a"), arrayOf<Any>(true, "a"), arrayOf<Any>(1, 2L), arrayOf<Any>(Rank(1), "a"), arrayOf<Any>(1, Any()))) {
        try { println(sortedSetOf<Any>(*mixed)) }
        catch (error: ClassCastException) { println("incompatible") }
    }
    try { println(sortedSetOf<Any?>(null)) }
    catch (error: NullPointerException) { println("null") }
}`;
  expect(executeProgram('kotlin', source)).toMatchObject({
    kind: 'executed',
    stdout: '[1, 2]\nincompatible\nincompatible\nincompatible\nincompatible\nincompatible\nincompatible\nnull\n',
  });
});

test('checks natural Kotlin comparisons against their implementation parameter erasure', () => {
  const source = `open class Rank<T> : Comparable<T> {
    override fun compareTo(other: T) = 1
    override fun toString() = "rank"
}
class Inherited : Rank<String>()
class Concrete : Rank<String>() { override fun compareTo(other: String) = 1 }
open class Bounded<T : CharSequence> : Comparable<T> {
    override fun compareTo(other: T) = 1
    override fun toString() = "bounded"
}
class InheritedBound : Bounded<StringBuilder>()
class NeedsFunction : Rank<() -> Int>() {
    override fun compareTo(other: () -> Int) = 0
}
class CallableRank : Rank<() -> Int>(), () -> Int {
    override fun invoke() = 1
    override fun compareTo(other: () -> Int) = 0
}
class SuspendRank : Comparable<suspend () -> Int>, (Any?) -> Any? {
    override fun invoke(value: Any?) = value
    override fun compareTo(other: suspend () -> Int) = 0
    override fun toString() = "suspend"
}
class SuspendRankWithArgument : Comparable<suspend (Int) -> Int>, (Any?, Any?) -> Any? {
    override fun invoke(first: Any?, second: Any?) = first
    override fun compareTo(other: suspend (Int) -> Int) = 0
    override fun toString() = "suspend with argument"
}
fun show(check: () -> Any) {
    try { println(check()) } catch (error: ClassCastException) { println("incompatible") }
}
fun main() {
    show { sortedSetOf<Any>(1, Inherited()) }
    show { sortedSetOf<Any>(1, Concrete()) }
    show { sortedSetOf<Any>("a", InheritedBound()) }
    show { sortedSetOf<Any>(1, InheritedBound()) }
    show { sortedSetOf(NeedsFunction()) }
    show { sortedSetOf(CallableRank()) }
    show { sortedSetOf(SuspendRank()) }
    show { sortedSetOf(SuspendRankWithArgument()) }
}`;
  expect(executeProgram('kotlin', source)).toMatchObject({
    kind: 'executed',
    stdout:
      '[1, rank]\nincompatible\n[a, bounded]\nincompatible\nincompatible\n[rank]\n[suspend]\n[suspend with argument]\n',
  });
});

test('checks natural-order keys before looking in an empty Kotlin sorted collection', () => {
  const source = `fun show(check: () -> Any?) {
    try { println(check()) } catch (error: Exception) { println(error::class.simpleName) }
}
fun main() {
    val set = sortedSetOf<Any?>()
    show { set.contains(Any()) }
    show { set.remove(Any()) }
    show { set.contains(null) }
    show { set.contains(1) }
    val map = sortedMapOf<Int, String>() as MutableMap<Any?, String>
    show { map[Any()] }
    show { map.remove(Any()) }
    val custom = sortedSetOf<Any?>(Comparator { _, _ -> error("unneeded") })
    show { custom.contains(Any()) }
    show { custom.remove(null) }
}`;
  expect(executeProgram('kotlin', source)).toMatchObject({
    kind: 'executed',
    stdout:
      'ClassCastException\nClassCastException\nNullPointerException\nfalse\nClassCastException\nClassCastException\nfalse\nfalse\n',
  });
});

test('treats incompatible Kotlin sorted map keys as unequal', () => {
  const source = `fun compare(left: Map<*, *>, right: Map<*, *>) { println(left == right) }
fun main() {
    compare(sortedMapOf("x" to 1), sortedMapOf(1 to 1))
    compare(sortedMapOf("x" to null), sortedMapOf(1 to null))
    compare(sortedMapOf(compareBy<String?> { it }, null to null), sortedMapOf(1 to null))
    compare(sortedMapOf("x" to null), sortedMapOf("x" to null))
    compare(sortedMapOf("x" to null), sortedMapOf("y" to null))
}`;
  expect(executeProgram('kotlin', source)).toMatchObject({
    kind: 'executed',
    stdout: 'false\nfalse\nfalse\ntrue\nfalse\n',
  });
});

test('preserves the identity and self references of Kotlin sorted map views', () => {
  const source = `fun main() {
    val map = sortedMapOf<String, Any>()
    val values = map.values
    map["self"] = values
    println(listOf(values === map.values, map.entries === map.entries))
    println(map.values)
    println(map)
    val other = sortedMapOf<Any, Int>(compareBy { 0 })
    val keys = other.keys
    other[keys] = 1
    println(listOf(keys === other.keys, other.keys.toString()))
}`;
  expect(executeProgram('kotlin', source)).toMatchObject({
    kind: 'executed',
    stdout: '[true, true]\n[(this Collection)]\n{self=[(this Collection)]}\n[true, [(this Collection)]]\n',
  });
});

test('uses the cached availability of Kotlin sorted iterators before checking for modification', () => {
  const source = `fun main() {
    val map = sortedMapOf(1 to "a")
    val exhausted = map.entries.iterator()
    exhausted.next()
    val invalidated = map.entries.iterator()
    map[2] = "b"
    println(listOf(exhausted.hasNext(), invalidated.hasNext()))
    for (iterator in listOf(exhausted, invalidated)) {
        try { iterator.next() }
        catch (error: Exception) { println(error::class.simpleName) }
    }
}`;
  expect(executeProgram('kotlin', source)).toMatchObject({
    kind: 'executed',
    stdout: '[false, true]\nNoSuchElementException\nConcurrentModificationException\n',
  });
});

test('looks keys up in sorted sets and maps within the operation limit', () => {
  const source = `fun main() {
    val s = sortedSetOf<Int>()
    val m = sortedMapOf<Int, Int>()
    for (i in 0 until 100) { s.add(i); m[i] = i }
    var count = 0
    for (i in 0 until 5000) if (i % 100 in s && m[i % 100] == i % 100) count++
    println(count)
}`;
  const clock = vi.spyOn(performance, 'now').mockReturnValue(0);
  try {
    expect(executeProgram('kotlin', source)).toMatchObject({ kind: 'executed', stdout: '5000\n' });
  } finally {
    clock.mockRestore();
  }
});

test.each([
  ['initializer', 'suspend fun main() { val n: Int = value(); println(n) }'],
  ['assignment', 'suspend fun main() { var n = 0; n = value(); println(n) }'],
  ['return', 'suspend fun result(): Int { return value() }\nsuspend fun main() { println(result()) }'],
])('checks the destination type of a suspend call in a %s', (_destination, program) => {
  const source = `suspend fun value() = "text"
${program}`;
  expect(executeProgram('kotlin', source)).toMatchObject({ kind: 'compileError' });
});

test.each([
  ['an invalid catch type', 'try { work() } catch (error: Int) { println(error) }'],
  ['an uninitialized val', 'val value: Int; try { work() } catch (error: Exception) { value = 5 }; println(value)'],
])('rejects %s in a suspending try statement', (_invalid, body) => {
  const source = `suspend fun work() {}
suspend fun main() { ${body} }`;
  expect(executeProgram('kotlin', source)).toMatchObject({ kind: 'compileError' });
});

test('reads compound assignment targets before evaluating suspending operands', () => {
  const source = `class Counter(var value: Int)
val counter = Counter(1)
val values = intArrayOf(2)

suspend fun change(): Int {
    counter.value = 100
    values[0] = 200
    return 3
}

suspend fun main() {
    counter.value += change()
    println(counter.value)
    values[0] = 2
    values[0] += change()
    println(values[0])
}`;
  expect(executeProgram('kotlin', source)).toMatchObject({ kind: 'executed', stdout: '4\n5\n' });
});

test.each([
  ['var held = Piece(Turtle(0, 1))', 'held'],
  ['val holder = Holder(Piece(Turtle(0, 1)))', 'holder.value'],
])('releases old Kotlin compound assignment values after updating %s', (declaration, place) => {
  const source = `class Piece(val turtle: Turtle) { operator fun plus(n: Int) = Piece(Turtle(2, 1)) }
class Holder(var value: Piece)
suspend fun zero() = 0
suspend fun main() {
    ${declaration}
    ${place} += zero()
    val probe = Turtle(0, 0)
    println(probe.canMoveForward())
}`;
  const suspended = executeProgram('kotlin', source);
  const ordinary = executeProgram('kotlin', source.replaceAll('suspend ', ''));
  expect(suspended).toMatchObject({ kind: 'executed', stdout: 'true\n' });
  expect(suspended).toEqual(ordinary);
});

test('uses the explicit Kotlin when-subject type to infer its initializer before and after suspension', () => {
  const source = `suspend fun pause() {}
suspend fun main() {
    when (val words: List<String> = emptyList()) { else -> println(words.size) }
    when (val counts: Map<String, Int> = emptyMap()) {
        else -> { pause(); println(counts.size) }
    }
}`;
  expect(executeProgram('kotlin', source)).toMatchObject({ kind: 'executed', stdout: '0\n0\n' });
});

test('keeps Kotlin sequence exclusions live and indexes safe snapshots within the operation budget', () => {
  const source = `class Match {
    override fun equals(other: Any?): Boolean = other == 1400
    override fun hashCode(): Int = error("unexpected hash")
}
fun main() {
    val set = mutableSetOf(1)
    val fromSet = (sequenceOf(1, 2, 3) - set).iterator()
    set.add(2)
    println(fromSet.asSequence().toList())
    val list = mutableListOf(1)
    val fromList = (sequenceOf(1, 2, 3) - list).iterator()
    list[0] = 2
    println(fromList.asSequence().toList())
    val empty = mutableSetOf<Int>()
    val fromEmpty = (sequenceOf(1, 2, 3) - empty).iterator()
    empty.add(2)
    println(fromEmpty.asSequence().toList())
    val large = (1..1500).toMutableList()
    val later = (sequenceOf(1499, 1500, 1501) - large).iterator()
    large[1499] = 1501
    println(later.asSequence().toList())
    val values = (1..3000).asSequence()
    println((values - large).count())
    println((values - (1..1500).asSequence()).count())
    println((values - (1..1500)).count())
    println((sequenceOf<Any>(Match()) - (1..1500).asSequence()).count())
}`;
  expect(executeProgram('kotlin', source)).toMatchObject({
    kind: 'executed',
    stdout: '[3]\n[1, 3]\n[1, 2, 3]\n[1500]\n1500\n1500\n1500\n0\n',
  });
});

test('slides overlapping Kotlin sequence windows within the operation budget', () => {
  const source = `fun main() {
    println((1..2000).asSequence().windowed(1000) { it.last() - it.first() }.take(1000).sum())
    println((1..6).asSequence().windowed(3, 2, true).toList())
    println((1..9).asSequence().windowed(2, 3, true).toList())
}`;
  expect(executeProgram('kotlin', source)).toMatchObject({
    kind: 'executed',
    stdout: '999000\n[[1, 2, 3], [3, 4, 5], [5, 6]]\n[[1, 2], [4, 5], [7, 8]]\n',
  });
});

test('reads the initial Kotlin runningFold value before opening its source', () => {
  const source = `fun main() {
    val values = listOf(2, 3).iterator().asSequence()
    println(values.runningFold(0) { sum, item -> sum + item }.first())
    println(values.toList())
    val scan = listOf(2, 3).iterator().asSequence().scan(10) { sum, item -> sum + item }
    println(scan.toList())
}`;
  expect(executeProgram('kotlin', source)).toMatchObject({
    kind: 'executed',
    stdout: '0\n[2, 3]\n[10, 12, 15]\n',
  });
});

test('defers Kotlin Sequence.ifEmpty source probing and fallback until consumption', () => {
  const source = `fun main() {
    val empty = emptySequence<Int>().ifEmpty { print("fallback "); sequenceOf(1) }
    val nonempty = sequenceOf(2).filter { print("filter "); true }.ifEmpty { error("unexpected fallback") }
    print("before ")
    val first = empty.iterator()
    val second = nonempty.iterator()
    print("after ")
    println(first.next())
    println(second.hasNext())
    println(second.next())
}`;
  expect(executeProgram('kotlin', source)).toMatchObject({
    kind: 'executed',
    stdout: 'before after fallback 1\nfilter true\n2\n',
  });
});

test.each([
  ['zipWithNext()', 'yield(Turtle(2, 1)); yield(Turtle(0, 1))', 'iter.next()'],
  ['windowed(2)', 'yield(Turtle(0, 1))', ''],
])('releases unowned turtles after a Kotlin sequence %s finishes', (adapter, body, consume) => {
  const source = `fun main() {
    val iter = sequence { ${body} }.${adapter}.iterator()
    ${consume}
    println(iter.hasNext())
    val probe = Turtle(0, 0)
    println(probe.canMoveForward())
}`;
  expect(executeProgram('kotlin', source)).toMatchObject({ kind: 'executed', stdout: 'false\ntrue\n' });
});

test('applies ordinary assignment rules to Kotlin locals whose value suspends', () => {
  const source = `suspend fun seed(): Int = 4
suspend fun main() {
    val values = mutableMapOf("answer" to 1)
    var answer: Int by values
    answer = seed()
    println(values["answer"])
}`;
  expect(executeProgram('kotlin', source)).toMatchObject({ kind: 'executed', stdout: '4\n' });
  const rejected = `suspend fun seed(): Int = 4
suspend fun main() {
    val value: Int
    val assign: suspend () -> Unit = { value = seed() }
    assign()
}`;
  expect(executeProgram('kotlin', rejected)).toMatchObject({ kind: 'compileError' });
});

test.each(['lateinit var value: String', 'const val value: String'])(
  'rejects %s with a suspending local initializer',
  (declaration) => {
    const source = `suspend fun seed() = "text"
suspend fun main() { ${declaration} = seed(); println(value) }`;
    expect(executeProgram('kotlin', source)).toMatchObject({ kind: 'compileError' });
  }
);

test('normalizes source line endings inside Kotlin raw string templates', () => {
  const source = 'fun main() { val n = 2; println("""one\r\n$n\\r""") }';
  expect(executeProgram('kotlin', source)).toMatchObject({ kind: 'executed', stdout: 'one\n2\\r\n' });
});

test('renders Kotlin string template fragments before evaluating the next suspending fragment', () => {
  const source = `class Thing(var name: String) {
    override fun toString(): String { println("render " + name); return name }
}
suspend fun change(thing: Thing): Int { println("change"); thing.name = "new"; return 2 }
suspend fun main() {
    val thing = Thing("old")
    println("\${thing} + \${change(thing)} + \${thing}")
}`;
  expect(executeProgram('kotlin', source)).toMatchObject({
    kind: 'executed',
    stdout: 'render old\nchange\nrender new\nold + 2 + new\n',
  });
});

test('settles a Kotlin suspend call selected over a same-named noncallable local', () => {
  const source = `suspend fun label(value: String) = value.uppercase()
suspend fun main() {
    val label = "text"
    println(label(label))
}`;
  expect(executeProgram('kotlin', source)).toMatchObject({ kind: 'executed', stdout: 'TEXT\n' });
});

test('releases Kotlin when subjects and suspending block locals at scope exit', () => {
  const source = `suspend fun pause() {}
suspend fun main() {
    when (val turtle = Turtle(0, 1)) { else -> println(turtle.canMoveForward()) }
    val probe = Turtle(0, 0)
    println(probe.canMoveForward())
    if (true) {
        val turtle = Turtle(0, 1)
        pause()
        println(turtle.canMoveForward())
    }
    println(probe.canMoveForward())
    try {
        val turtle = Turtle(0, 1)
        pause()
        println(probe.canMoveForward())
        error("exit")
    } catch (error: IllegalStateException) { println(probe.canMoveForward()) }
}`;
  expect(executeProgram('kotlin', source)).toMatchObject({
    kind: 'executed',
    stdout: 'true\ntrue\ntrue\ntrue\nfalse\ntrue\n',
  });
});

test('rejects reassigning an outer val on a suspending loop back edge', () => {
  const source = `suspend fun readValue() = 42
suspend fun main() {
    val value: Int
    for (i in 1..2) {
        value = readValue()
        if (i == 1) continue
        println(value)
    }
}`;
  expect(executeProgram('kotlin', source)).toMatchObject({ kind: 'compileError' });
});

test('reads mutable text at the time a split sequence is consumed', () => {
  const source = `fun main() {
    val text = StringBuilder("a,b")
    val parts = text.splitToSequence(",")
    text[0] = 'x'
    println(parts.first())
    val iterator = text.splitToSequence(',').iterator()
    println(iterator.hasNext())
    text[0] = 'y'
    println(iterator.next())
}`;
  expect(executeProgram('kotlin', source)).toMatchObject({ kind: 'executed', stdout: 'x\ntrue\ny\n' });
});

test('checks a mapped prefix for availability without consuming elements', () => {
  const source = `fun main() {
    val source = listOf(7).iterator().asSequence()
    val mapped = source.map { println("mapping"); it * 2 }
    println(mapped.take(0).toList())
    val items = mapped.take(1).iterator()
    println(items.hasNext())
    println(items.next())
    println(items.hasNext())
}`;
  expect(executeProgram('kotlin', source)).toMatchObject({
    kind: 'executed',
    stdout: '[]\ntrue\nmapping\n14\nfalse\n',
  });
});

test('applies sequence selectors in iteration order', () => {
  const source = `fun main() {
    val values = sequenceOf(1, 2, 3).onEach { print("s$it ") }
    println(values.associateBy({ it % 2 }, { print("t$it "); it * 2 }))
    println(values.groupBy({ it % 2 }, { print("t$it "); it * 2 }))
    println(values.lastOrNull { print("t$it "); it < 3 })
}`;
  expect(executeProgram('kotlin', source)).toMatchObject({
    kind: 'executed',
    stdout: 's1 t1 s2 t2 s3 t3 {1=6, 0=4}\ns1 t1 s2 t2 s3 t3 {1=[2, 6], 0=[4]}\ns1 t1 s2 t2 s3 t3 2\n',
  });
});

test('buffers encoded file writes by bytes without splitting a character', () => {
  const source = `import java.io.File

fun main() {
    val file = File("output.txt")
    val writer = file.bufferedWriter()
    writer.write("あ".repeat(8192))
    println(file.length())
    writer.close()
    println(file.length())
}`;
  expect(executeProgram('kotlin', source)).toMatchObject({ kind: 'executed', stdout: '24570\n24576\n' });
});

test('queries virtual file paths with the same rules as Java', () => {
  const source = `import java.io.File

fun main() {
    val directory = File("d")
    directory.mkdir()
    File(directory, "a").writeText("é")
    val absent = File("")
    println(listOf(absent.exists(), absent.isDirectory, absent.list() == null, absent.length()))
    println(listOf(directory.length(), File(directory, "a").length()))
}`;
  expect(executeProgram('kotlin', source)).toMatchObject({
    kind: 'executed',
    stdout: '[false, false, true, 0]\n[4096, 2]\n',
  });
});

test('queries Kotlin file byte lengths repeatedly and after changing the file', () => {
  const source = String.raw`import java.io.File

fun main() {
    val file = File("rows.txt")
    file.writeText(("x".repeat(499) + "\n").repeat(1000))
    var offset = 0L
    file.bufferedReader().use { reader ->
        while (offset < file.length()) offset += reader.readLine()!!.length + 1
    }
    println(offset)
    file.writeText("é")
    println(file.length())
    file.appendText("🙂")
    println(file.length())
}`;
  expect(executeProgram('kotlin', source)).toMatchObject({ kind: 'executed', stdout: '500000\n2\n6\n' });
});

test('checks byte quotas while appending to Kotlin files within the operation limit', () => {
  const source = String.raw`import java.io.File
fun main() {
    val file = File("rows.txt")
    file.writeText("")
    val row = "é".repeat(249) + "x\n"
    var written = 0
    repeat(900) {
        if (file.length() < 450000L) {
            file.appendText(row)
            written++
        }
    }
    println(written)
    println(file.length())
}`;
  expect(executeProgram('kotlin', source)).toMatchObject({ kind: 'executed', stdout: '900\n450000\n' });
});

test('keeps Kotlin buffered file offsets in bytes across rewrites', () => {
  const source = `import java.io.File
fun main() {
    val file = File("input.txt")
    file.bufferedWriter().use { writer ->
        writer.write("é")
        writer.flush()
        file.writeText("abc")
        writer.write("z")
    }
    println(file.readText())
    file.writeText("é".repeat(8192) + "old")
    file.bufferedReader().use { reader ->
        println(reader.read().toChar())
        file.writeText("a".repeat(16384) + "new")
        val remaining = reader.readText()
        println(remaining.length)
        println(remaining.takeLast(5))
    }
}`;
  expect(executeProgram('kotlin', source)).toMatchObject({ kind: 'executed', stdout: 'abz\né\n8194\néénew\n' });
});

test('consumes only requested lines from a virtual file', () => {
  const source = String.raw`import java.io.File

fun main() {
    val file = File("input.txt")
    file.writeText("first\n" + "line\n".repeat(150000))
    println(file.useLines { it.first() })
    try {
        file.forEachLine { error(it) }
    } catch (error: IllegalStateException) {
        println(error.message)
    }
}`;
  expect(executeProgram('kotlin', source)).toMatchObject({ kind: 'executed', stdout: 'first\nfirst\n' });
});

test('defers refilling a Kotlin buffered file after a carriage return ends the buffer', () => {
  const source = String.raw`import java.io.File

fun main() {
    val file = File("input.txt")
    for (poll in listOf(false, true)) {
        file.writeText("a".repeat(8191) + "\r\nold")
        file.bufferedReader().use { reader ->
            println(reader.readLine()?.length)
            if (poll) println(reader.ready())
            file.writeText("b".repeat(8191) + "\r\nnew")
            println(reader.read())
            println(reader.readText())
        }
    }
}`;
  expect(executeProgram('kotlin', source)).toMatchObject({
    kind: 'executed',
    stdout: '8191\n110\new\n8191\ntrue\n111\nld\n',
  });
});

test.each(['/dev/stdin', '/dev/fd/0'])('reads Kotlin stdin through a buffered reader opened at %s', (path) => {
  const source = `import java.io.File
fun main() {
    File("${path}").bufferedReader().use { reader ->
        println(reader.readLine())
        println(reader.readText())
    }
}`;
  expect(executeProgram('kotlin', source, { stdin: 'é\ntail' })).toMatchObject({
    kind: 'executed',
    stdout: 'é\ntail\n',
  });
});

test('keeps Kotlin console read-ahead separate from standard input file readers', () => {
  const source = `import java.io.File
fun main() {
    println(readln())
    File("/dev/stdin").bufferedReader().use { reader ->
        println(reader.readLine())
        println(reader.ready())
    }
    println("file=" + File("/dev/fd/0").readText())
    println(readlnOrNull())
    println(readlnOrNull())
}`;
  expect(executeProgram('kotlin', source, { stdin: 'first\nsecond\nthird\n' })).toMatchObject({
    kind: 'executed',
    stdout: 'first\nnull\nfalse\nfile=\nsecond\nthird\n',
  });
});

test('decodes Kotlin console lines spanning the input read-ahead boundary', () => {
  const source = `fun main() {
    val line = readln()
    println(line.length)
    println(line.last())
    println(readln())
}`;
  const stdin = 'x'.repeat(8191) + 'é\r\ntail';
  expect(executeProgram('kotlin', source, { stdin })).toMatchObject({ kind: 'executed', stdout: '8192\né\ntail\n' });
});

test('reserves partial UTF-8 bytes in the Kotlin buffered reader before refilling shared input', () => {
  const source = `import java.io.File
fun main() {
    val reader = File("/dev/stdin").bufferedReader()
    println(reader.readLine())
    val line = readlnOrNull()
    println(line?.length)
    println(line?.first()?.code)
    println(reader.readLine()?.length)
}`;
  const stdin = `a\n${'😀'.repeat(5000)}\ntail\n`;
  expect(executeProgram('kotlin', source, { stdin })).toMatchObject({
    kind: 'executed',
    stdout: 'a\n1810\n55357\n8190\n',
  });
});

test('reports malformed Kotlin console input when a file reader took the continuation bytes', () => {
  const source = `import java.io.File
import java.io.IOException
fun main() {
    println(readln().length)
    println(File("/dev/fd/0").readText().length)
    try { println(readlnOrNull()?.length) }
    catch (e: IOException) { println(e::class.simpleName) }
    println(readlnOrNull())
}`;
  const stdin = `a\n${'😀'.repeat(5000)}\ntail\n`;
  expect(executeProgram('kotlin', source, { stdin })).toMatchObject({
    kind: 'executed',
    stdout: '1\n5912\nMalformedInputException\nnull\n',
  });
});

test('reports the malformed UTF-8 prefix length after interleaved Kotlin console reads', () => {
  const source = `import java.io.File
import java.nio.charset.MalformedInputException
fun main() {
    println(readln())
    val reader = File("/dev/fd/0").bufferedReader()
    println(reader.read())
    try { println(readlnOrNull()?.length) }
    catch (e: MalformedInputException) { println(e.message) }
}`;
  const encode = new TextEncoder();
  for (const [padding, boundary, last] of [
    [8188, 24_575, 'z'],
    [8189, 24_574, 'ß'],
  ] as const) {
    let stdin = `h\n${'x'.repeat(padding)}🙂`;
    stdin += `${'x'.repeat(16_383 - encode.encode(stdin).length)}é`;
    stdin += `${'y'.repeat(boundary - encode.encode(stdin).length)}${last}\ntail\n`;
    expect(executeProgram('kotlin', source, { stdin })).toMatchObject({
      kind: 'executed',
      stdout: 'h\n65533\nInput length = 2\n',
    });
  }
});

test('uses JVM constructors for Kotlin charset decoding exceptions', () => {
  const source = `import java.nio.charset.MalformedInputException
import java.nio.charset.CharacterCodingException
fun main() {
    println(CharacterCodingException().message)
    println(MalformedInputException(3).message)
}`;
  expect(executeProgram('kotlin', source)).toMatchObject({ kind: 'executed', stdout: 'null\nInput length = 3\n' });
  for (const call of [
    'MalformedInputException()',
    'MalformedInputException("bad")',
    'MalformedInputException(inputLength = 3)',
    'CharacterCodingException("bad")',
  ]) {
    const program = source.replace('MalformedInputException(3).message', `${call}.message`);
    expect(executeProgram('kotlin', program)).toMatchObject({ kind: 'compileError' });
  }
});

test('retains unread Kotlin console data after malformed input', () => {
  const source = `import java.io.File
fun main() {
    val reader = File("/dev/stdin").bufferedReader()
    println(reader.readLine())
    try { println(readlnOrNull()?.length) } catch (e: Exception) { println("invalid") }
    try { println(readlnOrNull()) } catch (e: Exception) { println("invalid again") }
    println(reader.readLine()?.length)
}`;
  const stdin = `x\n${'あ'.repeat(10_000)}\ntail\n`;
  expect(executeProgram('kotlin', source, { stdin })).toMatchObject({
    kind: 'executed',
    stdout: 'x\ninvalid\ninvalid again\n8191\n',
  });
});

test('rejects reads after a buffered reader is closed by use', () => {
  const source = `import java.io.File
import java.io.IOException

fun main() {
    val file = File("input.txt")
    file.writeText("first\\nsecond")
    val reader = file.bufferedReader()
    reader.use { println(it.readLine()) }
    try {
        println(reader.readLine())
    } catch (error: IOException) {
        println("closed")
    }
}`;
  expect(executeProgram('kotlin', source)).toMatchObject({ kind: 'executed', stdout: 'first\nclosed\n' });
});

test.each([
  ['a++', /^java\.lang\.UnsupportedOperationException: .*は、この採点環境では使えません。$/],
  ['(?>a)', /^java\.lang\.UnsupportedOperationException: .*は、この採点環境では使えません。$/],
  [String.raw`\\X`, /^java\.lang\.UnsupportedOperationException: .*は、この採点環境では使えません。$/],
  [String.raw`\\G`, /^java\.lang\.UnsupportedOperationException: .*は、この採点環境では使えません。$/],
  [
    String.raw`\\N{LATIN CAPITAL LETTER A}`,
    /^java\.lang\.UnsupportedOperationException: .*は、この採点環境では使えません。$/,
  ],
  [String.raw`\\q`, /^java\.util\.regex\.PatternSyntaxException: Illegal\/unsupported escape sequence near index 1\n/],
  [
    String.raw`🙂\\q`,
    /^java\.util\.regex\.PatternSyntaxException: Illegal\/unsupported escape sequence near index 2\n/,
  ],
  [
    String.raw`[🙂\\j]`,
    /^java\.util\.regex\.PatternSyntaxException: Illegal\/unsupported escape sequence near index 3\n/,
  ],
  ['[', /^java\.util\.regex\.PatternSyntaxException: Unclosed character class/],
  ['🙂[', /^java\.util\.regex\.PatternSyntaxException: Unclosed character class near index 1\n🙂\[\n \^$/],
  [String.raw`[🙂\\`, /^java\.util\.regex\.PatternSyntaxException: Unclosed character class near index 3\n/],
  [String.raw`[a-\\`, /^java\.util\.regex\.PatternSyntaxException: Illegal character range near index 4\n/],
  [String.raw`\\Q[🙂]\\E[`, /^java\.util\.regex\.PatternSyntaxException: Unclosed character class near index 5\n/],
  [String.raw`\\Q12\\E[`, /^java\.util\.regex\.PatternSyntaxException: Unclosed character class near index 5\n/],
  [
    '(?<word>cat)|(?<word>dog)',
    /^java\.util\.regex\.PatternSyntaxException: Named capturing group <word> is already defined near index 20\n/,
  ],
  [
    '🙂(?<word>cat)|(?<word>dog)',
    /^java\.util\.regex\.PatternSyntaxException: Named capturing group <word> is already defined near index 21\n/,
  ],
])('distinguishes unsupported Kotlin regex constructs from malformed syntax for %s', (pattern, exception) => {
  expect(executeProgram('kotlin', `fun main() { Regex("${pattern}") }`)).toMatchObject({
    kind: 'executed',
    uncaughtException: expect.stringMatching(exception),
  });
});

test('folds dotted and dotless I with Kotlin regex Unicode case matching', () => {
  const source = String.raw`fun main() {
    val variants = listOf("i", "I", "ı", "İ")
    for (pattern in listOf("İ", "[^i]", "[a-z]", "[A-Z]", "[İ-İ]", "\\Qi\\E")) {
        val regex = Regex(pattern, RegexOption.IGNORE_CASE)
        println(variants.map { regex.matches(it) })
    }
    for (pattern in listOf("(i)\\1", "(?i-u)(i)\\1")) {
        val regex = Regex(pattern, RegexOption.IGNORE_CASE)
        println(variants.map { regex.matches("i" + it) })
    }
}`;
  expect(executeProgram('kotlin', source)).toMatchObject({
    kind: 'executed',
    stdout:
      '[true, true, true, true]\n[false, false, false, false]\n[true, true, true, true]\n' +
      '[true, true, true, false]\n[false, false, false, true]\n[true, true, true, true]\n' +
      '[true, true, true, true]\n[true, true, false, false]\n',
  });
});

test('uses ASCII word classes and boundaries in case-insensitive Kotlin regexes', () => {
  const source = String.raw`fun main() {
    val samples = listOf("K", "ſ", "K", "_", "-")
    for (pattern in listOf("\\w", "\\W", "[\\w-]", "[^\\w]", "[\\w&&[^K]]", "\\bK\\b", "\\BK\\B")) {
        val regex = Regex(pattern, RegexOption.IGNORE_CASE)
        println(samples.map { regex.matches(it) })
    }
}`;
  expect(executeProgram('kotlin', source)).toMatchObject({
    kind: 'executed',
    stdout:
      '[false, false, true, true, false]\n[true, true, false, false, true]\n[false, false, true, true, true]\n' +
      '[true, true, false, false, true]\n[false, false, false, true, false]\n' +
      '[false, false, true, false, false]\n[true, false, false, false, false]\n',
  });
});

test('keeps POSIX classes ASCII when Kotlin regexes fold Unicode case', () => {
  const source = String.raw`fun main() {
    val samples = listOf("K", "s", "K", "ſ", "é", "1")
    for (pattern in listOf("\\p{Lower}", "\\p{Alpha}", "\\P{ASCII}", "[\\p{Alpha}K]", "[\\p{Alpha}&&[^K]]", "[^\\P{Alpha}]", "[[\\p{Lower}]\\p{Nd}]", "\\p{IsASCII}", "\\P{IsASCII}", "[\\p{IsASCII}]")) {
        println(samples.filter { Regex(pattern, RegexOption.IGNORE_CASE).matches(it) }.joinToString(""))
    }
    println(Regex("(?<=[\\p{Alpha}K])!", RegexOption.IGNORE_CASE).findAll("K!K!ſ!s!").map { it.range.first }.toList())
    println(Regex("(?i)\\p{Upper}").matches("a"))
}`;
  expect(executeProgram('kotlin', source)).toMatchObject({
    kind: 'executed',
    stdout: 'Ks\nKs\nKſé\nKsK\ns\nKs\nKs1\nKs1\nKſé\nKs1\n[1, 3, 7]\ntrue\n',
  });
});

test('matches Java cased letter categories exactly in Kotlin regexes', () => {
  const source = String.raw`fun main() {
    val samples = listOf("a", "Α", "ǅ", "\u0345", "Ⅰ", "1")
    for (pattern in listOf(
        """(?i)\p{Lu}""",
        """(?i)\p{gc=Ll}""",
        """(?i)\p{IsLt}""",
        """(?i)[\p{Lu}\d]""",
        """(?iu)\P{Lu}""",
        """(?iu)[\p{Lu}\u0345]""",
        """(?iu)[\p{Lu}\p{IsASCII}]""",
        """\p{Lu}"""
    )) println(samples.filter { Regex(pattern).matches(it) }.joinToString(""))
    val iota = listOf("Ι", "ι", "ι", "\u0345", "A", "a")
    for (pattern in listOf(
        """(?iu)[\p{Lu}&&[^\p{M}]]""",
        """(?iu)[\p{Ll}&&\P{Mn}]""",
        """(?iu)[\p{Lt}\p{M}&&[^\p{M}]]"""
    )) println(iota.filter { Regex(pattern).matches(it) }.joinToString(""))
    println(Regex("""(?iu)[\p{Lu}&&\p{M}]""").matches("ι"))
    println(Regex("""(?iu)[\p{Lu}&&\p{sc=Inherited}]""").matches("Ι"))
    println(Regex("""(?iu)[\P{Lu}&&\p{IsGreek}]""").matches("\u0345"))
    println(Regex("""(?iu)[\P{Lu}&&\p{javaLetterOrDigit}]""").matches("\u0345"))
    println(Regex("""(?i)\p{javaLowerCase}""").matches("Ι"))
}`;
  expect(executeProgram('kotlin', source)).toMatchObject({
    kind: 'executed',
    stdout:
      'aΑǅ\naΑǅ\naΑǅ\naΑǅ1\n\u0345Ⅰ1\naΑǅ\u0345\naΑǅ1\nΑ\nΙιιAa\nΙιιAa\nΙιιAa\nfalse\nfalse\nfalse\nfalse\ntrue\n',
  });
});

test('matches Unicode POSIX aliases and complements in Kotlin regexes', () => {
  const source = String.raw`fun main() {
    println(Regex("\\p{IsAlpha}+").matches("日本é"))
    println(Regex("\\p{Alpha}+").matches("日本é"))
    println(Regex("[\\p{IsDigit}\\p{IsPunct}]+").matches("٣。"))
    println(Regex("\\P{IsAlpha}").matches("é"))
    println(Regex("(?i)\\p{IsLower}").matches("É"))
    println(Regex("\\p{IsXDigit}").matches("٣"))
}`;
  expect(executeProgram('kotlin', source)).toMatchObject({
    kind: 'executed',
    stdout: 'true\nfalse\ntrue\nfalse\ntrue\ntrue\n',
  });
});

test('treats an initial closing bracket as a member of a Kotlin regex class', () => {
  const source = `fun main() {
    val text = "x)]}a"
    for (pattern in listOf("[])}]", "[^])}]", "(?x)[^ ] ) }]", "[]-a]")) {
        println(Regex(pattern).findAll(text).map { it.value }.toList())
    }
}`;
  expect(executeProgram('kotlin', source)).toMatchObject({
    kind: 'executed',
    stdout: '[), ], }]\n[x, a]\n[x, a]\n[], a]\n',
  });
});

test('uses quoted characters as endpoints of Kotlin regex ranges', () => {
  const source = `fun main() {
    val a = Regex.escape("a")
    val z = Regex.escape("z")
    val literal = Regex.escape("a-z")
    for (pattern in listOf("[$a-z]", "[a-$z]", "[$literal]")) {
        val regex = Regex(pattern)
        println(listOf("m", "-").map { regex.matches(it) })
    }
}`;
  expect(executeProgram('kotlin', source)).toMatchObject({
    kind: 'executed',
    stdout: '[true, false]\n[true, false]\n[false, true]\n',
  });
});

test('keeps Unicode script membership exact inside case-insensitive Kotlin regex classes', () => {
  const source = String.raw`fun main() {
    val letters = listOf("µ", "μ", "Μ", "\u0345", "Ι", "a")
    for (pattern in listOf(
        """\p{IsGreek}""",
        """\P{sc=Greek}""",
        """[\p{IsGreek}µ]""",
        """[\p{IsGreek}&&[^Μ]]""",
        """[^\P{script=Greek}]""",
        """[\p{IsGreek}\p{sc=Inherited}]"""
    )) println(letters.filter { Regex(pattern, RegexOption.IGNORE_CASE).matches(it) }.joinToString(""))
    println(Regex("""(?<=[\p{IsGreek}&&[^Μ]])!""", RegexOption.IGNORE_CASE).findAll("µ!μ!Μ!Ι!a!").map { it.range.first }.toList())
}`;
  expect(executeProgram('kotlin', source)).toMatchObject({
    kind: 'executed',
    stdout: 'μΜΙ\nµ\u0345a\nµμΜΙ\nΙ\nμΜΙ\nμΜ\u0345Ι\n[7]\n',
  });
});

test('reports Kotlin regex syntax positions in the learner pattern even with options', () => {
  const source = `fun main() {
    for (pattern in listOf("[", "*", "(x", "a{3,2}")) {
        try { Regex(pattern, RegexOption.IGNORE_CASE) }
        catch (e: Exception) { println(e.message) }
    }
}`;
  expect(executeProgram('kotlin', source)).toMatchObject({
    kind: 'executed',
    stdout:
      "Unclosed character class near index 0\n[\n^\nDangling meta character '*' near index 0\n*\n^\nUnclosed group near index 2\n(x\nIllegal repetition range near index 5\na{3,2}\n     ^\n",
  });
});

test('reads counted and lazy quantifiers in Kotlin regex comments mode', () => {
  const source = String.raw`fun main() {
    for (pattern in listOf("a{2, 3}", "a+ # lazy\n ?", "a{2 # lower\n, 3} ?")) {
        println(Regex(pattern, RegexOption.COMMENTS).find("aaaa")?.value)
    }
    for (pattern in listOf("a{ 2}", "a{2, x}")) {
        try { Regex(pattern, RegexOption.COMMENTS) }
        catch (error: IllegalArgumentException) { println(error.message?.lineSequence()?.first()) }
    }
}`;
  expect(executeProgram('kotlin', source)).toMatchObject({
    kind: 'executed',
    stdout: 'aaa\na\naa\nIllegal repetition near index 2\nUnclosed counted closure near index 5\n',
  });
});

test('reads hexadecimal, octal, and control escapes in Kotlin regex comments mode', () => {
  const source = String.raw`fun main() {
    for ((pattern, text) in listOf(
        """(?x)\x 41""" to "A",
        """(?x)[\x4# hex
        1]""" to "A",
        """(?x)\x {1F# smile
        642}""" to "🙂",
        """(?x)\0 101""" to "A",
        """(?x)\01 01""" to "A",
        """(?x)\0 401""" to " 1",
        """(?x)\c# SOH
        A""" to "\u0001"
    )) println(Regex(pattern).matches(text))
    for (pattern in listOf("\\c", "(?x)\\c ", "(?x)😀\\c # tail", "(?x)[\\c ")) {
        try {
            println(Regex(pattern).matches("@"))
        } catch (e: IllegalArgumentException) {
            println(e.message?.lineSequence()?.first())
        }
    }
}`;
  expect(executeProgram('kotlin', source)).toMatchObject({
    kind: 'executed',
    stdout:
      'true\n'.repeat(7) +
      'Illegal control escape sequence near index 1\nUnexpected internal error near index 7\n' +
      'Unexpected internal error near index 14\nUnclosed character class near index 8\n',
  });
});

test('reports Kotlin regex range errors after octal escape lookahead', () => {
  const source = String.raw`fun main() {
    for (endpoint in listOf("""\07""", """\077""", """\012""", """\0141""")) {
        val pattern = "(?x)[z-" + endpoint + " # end\n ]"
        try {
            Regex(pattern)
            println("accepted")
        } catch (error: IllegalArgumentException) {
            println(error.message?.substringBefore('\n'))
        }
    }
}`;
  expect(executeProgram('kotlin', source)).toMatchObject({
    kind: 'executed',
    stdout: [17, 18, 18, 11].map((index) => `Illegal character range near index ${index}\n`).join(''),
  });
});

test('reads Kotlin regex group headers under the active comments flag', () => {
  const source = String.raw`fun main() {
    val capture = Regex("(?x)(?< word > [a-z]+)").matchEntire("abc")
    println(capture!!.groups["word"]!!.value)
    val backref = Regex("(?x)(?< wo # part of the header\nrd > [a-z]+)\\k < word >")
    println(backref.matches("abcabc"))
    println(Regex("(?x)(?i : a)").matches("A"))
    println(Regex("(?x)(?i # enable case folding\n -x:a b) c").matches("A Bc"))
    try {
        Regex("(?x)(?-x : a)")
    } catch (e: IllegalArgumentException) {
        println(e.message?.lineSequence()?.first())
    }
}`;
  expect(executeProgram('kotlin', source)).toMatchObject({
    kind: 'executed',
    stdout: 'abc\ntrue\ntrue\ntrue\nUnknown inline modifier near index 8\n',
  });
});

test('keeps Kotlin regex alternatives at their source nesting after standalone flags', () => {
  const source = `fun main() {
    for ((pattern, text) in listOf(
        "one(?iu)two|three" to "THREE",
        "one(?iu)two|three" to "oneTHREE",
        "(cat(?iu)nap|dog)!" to "DOG!",
        "(cat(?iu)nap|dog)B" to "DOGb",
        "(?iu)a(?-i)b|c" to "C",
        "(?iu)a(?-i)b|c" to "c"
    )) println(Regex(pattern).matches(text))
}`;
  expect(executeProgram('kotlin', source)).toMatchObject({
    kind: 'executed',
    stdout: 'true\nfalse\ntrue\nfalse\nfalse\ntrue\n',
  });
});

test('keeps standalone lowercase sharp S exact in case-insensitive Kotlin regexes', () => {
  const source = `fun main() {
    for ((pattern, text) in listOf(
        "ß+" to "ẞ",
        "ẞ+" to "ß",
        "ßx+" to "ẞx",
        "straße" to "STRAẞE",
        "[ßa]" to "ẞ",
        "[ßa]" to "A",
        "[ß-ß]" to "ẞ",
        "[^ß]" to "ẞ"
    )) println(Regex(pattern, RegexOption.IGNORE_CASE).matches(text))
}`;
  expect(executeProgram('kotlin', source)).toMatchObject({
    kind: 'executed',
    stdout: 'false\ntrue\nfalse\ntrue\nfalse\ntrue\ntrue\ntrue\n',
  });
});

test('matches JVM Unicode word and emoji properties in Kotlin regexes', () => {
  const source = String.raw`fun main() {
    println(Regex("""\p{IsWord}+""").matches("café_42\u0301\u200c"))
    println(Regex("""\p{IsJoin_Control}""").matches("\u200c"))
    println(Regex("""\p{IsJoinControl}""").matches("\u200d"))
    println(Regex("""\p{IsEmoji}""").matches("🙂"))
    println(Regex("""\p{IsEmoji_Modifier}""").matches("🏽"))
    println(Regex("""\p{IsWord}""").matches("🙂"))
}`;
  expect(executeProgram('kotlin', source)).toMatchObject({
    kind: 'executed',
    stdout: 'true\ntrue\ntrue\ntrue\ntrue\nfalse\n',
  });
});

test('recognizes Kotlin regex class intersections across comments-mode trivia', () => {
  const source = `fun main() {
    val patterns = listOf(
        """(?x)[a-z& &[^aeiou]]""",
        """(?x)[a-z& # non-vowels
           &[^aeiou]]""",
        """(?x)[a& # single ampersand
           b]""",
        """(?x)[a& b]""",
        """(?x)[a&b]"""
    )
    for (pattern in patterns) println(listOf("a", "b", "&").map { Regex(pattern).matches(it) })
}`;
  expect(executeProgram('kotlin', source)).toMatchObject({
    kind: 'executed',
    stdout:
      '[false, true, false]\n[false, true, false]\n[true, true, false]\n[true, true, false]\n[true, true, true]\n',
  });
});

test('reads ampersand endpoints before class intersections in Kotlin regexes', () => {
  const source = `fun main() {
    for (end in listOf("&&a", "& &a", "& # split\\n &a")) {
        println(listOf("a", "!", "&").map { Regex("(?x)[!-" + end + "]").matches(it) })
        try {
            Regex("(?x)[a-" + end + "]")
            println("accepted")
        } catch (error: IllegalArgumentException) {
            println(error.message?.substringBefore('\\n'))
        }
    }
}`;
  expect(executeProgram('kotlin', source)).toMatchObject({
    kind: 'executed',
    stdout: [7, 8, 17].map((index) => `[true, true, true]\nIllegal character range near index ${index}\n`).join(''),
  });
});

test('reads Kotlin regex property delimiters in comments mode', () => {
  const source = String.raw`fun main() {
    println(Regex("(?x)\\p {L}+").matches("abc"))
    println(Regex("(?x)[\\P{# letters\n L}]+").matches("123"))
    println(Regex("(?x)\\p L+").matches("abc"))
    try {
        println(Regex("(?x)\\p{L }").matches("a"))
    } catch (e: IllegalArgumentException) {
        println(e.message?.lineSequence()?.first())
    }
}`;
  expect(executeProgram('kotlin', source)).toMatchObject({
    kind: 'executed',
    stdout: 'true\ntrue\ntrue\nUnknown character property name {L } near index 9\n',
  });
});

test('uses JVM whitespace and line endings for Kotlin regex comments', () => {
  const source = String.raw`fun main() {
    val flags = setOf(RegexOption.COMMENTS)
    for (space in listOf("　", "\u00A0", " ", "\t", "\u000B")) {
        val regex = Regex("a" + space + "b", flags)
        println(regex.matches("a" + space + "b") to regex.matches("ab"))
    }
    for (line in listOf("\r", "\n", "\r\n", "\u0085", "\u2028", "\u2029")) {
        val regex = Regex("a#comment" + line + " b", flags)
        println(listOf(regex.matches("a" + line + "b"), regex.matches("ab"), regex.matches("a")))
    }
    val unix = Regex("a#comment\r b\n d", setOf(RegexOption.COMMENTS, RegexOption.UNIX_LINES))
    println(unix.matches("ad"))
    println(Regex("[a b]", flags).matches(" "))
}`;
  expect(executeProgram('kotlin', source)).toMatchObject({
    kind: 'executed',
    stdout:
      '(true, false)\n(true, false)\n(false, true)\n(false, true)\n(false, true)\n[false, true, false]\n[false, true, false]\n[false, true, false]\n[true, false, false]\n[true, false, false]\n[true, false, false]\ntrue\nfalse\n',
  });
});

test('reports the effective Kotlin regex options without leaking scoped flags', () => {
  const source = `fun main() {
    println(Regex("(?i)foo").options)
    println(Regex("(?-i)foo", RegexOption.IGNORE_CASE).options)
    println(Regex("foo(?m)").options)
    println(Regex("(?i:foo)").options)
    println(Regex("(?ms)foo(?-m)bar").options)
    println(Regex("(?m)", setOf(RegexOption.LITERAL, RegexOption.IGNORE_CASE)).options)
}`;
  expect(executeProgram('kotlin', source)).toMatchObject({
    kind: 'executed',
    stdout: '[IGNORE_CASE]\n[]\n[MULTILINE]\n[]\n[DOT_MATCHES_ALL]\n[IGNORE_CASE, LITERAL]\n',
  });
});

test('does not run the Kotlin regex matcher when a split can return only the original input', () => {
  const source = `fun main() {
    val regex = Regex("(a+)+b")
    val input = "a".repeat(30)
    println(regex.split(input, limit = 1).single() == input)
    println(input.split(regex, limit = 1).single() == input)
}`;
  expect(executeProgram('kotlin', source)).toMatchObject({ kind: 'executed', stdout: 'true\ntrue\n' });
});

test('retains Kotlin regex captures between iterations for groups, replacements, and backreferences', () => {
  const source = String.raw`fun main() {
    val regex = Regex("(a(b)?)+")
    println(regex.matchEntire("aba")!!.groupValues)
    println(regex.replace("aba", "<$2>"))
    println(Regex("(a(b)?)+\\2").matches("abab"))
    println(Regex("(a|b\\1)+").matchEntire("aba")!!.groupValues)
    println(Regex("(a)?b\\1").matches("b"))
    println(Regex("(?<x>a)?b\\k<x>").matches("b"))
}`;
  expect(executeProgram('kotlin', source)).toMatchObject({
    kind: 'executed',
    stdout: '[aba, a, b]\n<b>\ntrue\n[aba, ba]\nfalse\nfalse\n',
  });
});

test('keeps the final successful empty Kotlin regex repetition', () => {
  const source = String.raw`fun main() {
    println(Regex("(a?)*").matchEntire("")!!.groups[1]?.range)
    println(Regex("(a?)*").matchEntire("a")!!.groups[1]?.range)
    println(Regex("(a?)*?").matchEntire("")!!.groups[1]?.range)
    println(Regex("(a?)*?\\1").matchEntire("")!!.groups[1]?.range)
}`;
  expect(executeProgram('kotlin', source)).toMatchObject({ kind: 'executed', stdout: '0..-1\n1..0\nnull\n0..-1\n' });
});

test('matches quantified lookarounds in Kotlin regexes', () => {
  const source = String.raw`fun main() {
    println(Regex("(?=a)?a").find("a")?.value)
    println(Regex("(?<!b)+a").find("ba a")?.range?.first)
    println(Regex("(?=(a))*\\1").find("a")?.value)
    println(Regex("(?<=.)+!").find("🙂!")?.range?.first)
}`;
  expect(executeProgram('kotlin', source)).toMatchObject({ kind: 'executed', stdout: 'a\n3\na\n2\n' });
});

test('matches quantified boundary escapes in Kotlin regexes', () => {
  const source = String.raw`fun main() {
    for (pattern in listOf("\\b?a", "\\B?a", "\\A?a", "a\\z?", "a\\Z?")) {
        println(Regex(pattern).matches("a"))
    }
}`;
  expect(executeProgram('kotlin', source)).toMatchObject({
    kind: 'executed',
    stdout: 'true\ntrue\ntrue\ntrue\ntrue\n',
  });
});

test('checks Kotlin regex lookbehind candidates from the nearest possible start', () => {
  const source = `fun main() {
    val text = "aaab"
    for (pattern in listOf("(?<=(a+))b", "(?<=(a{1,3}))b", "(?<=(aa|a))b")) {
        println(Regex(pattern).find(text)!!.groupValues)
    }
    println(Regex("(?<!(aa?))b").containsMatchIn(text))
    println(Regex("(?<!(aa?))b").containsMatchIn("cb"))
}`;
  expect(executeProgram('kotlin', source)).toMatchObject({
    kind: 'executed',
    stdout: '[b, a]\n[b, a]\n[b, a]\nfalse\ntrue\n',
  });
});

test('uses the raw Kotlin regex pattern to select UTF-16 lookbehind candidates', () => {
  const source = String.raw`fun main() {
    val text = "🙂b🙂"
    for (pattern in listOf("(?<=(.{1,2}))b", "(?<=(.))b", "(?<=(.{1,2}))b🙂", "(?<=(.{1,2}))b\\x{1F642}")) {
        val capture = Regex(pattern).find(text)!!.groups[1]!!
        println(capture.range)
        println(capture.value.map { it.code.toString(16) })
    }
    val captures = Regex("(?<=(.))b🙂(?<=(.))").find(text)!!.groups
    println(listOf(captures[1]!!.range, captures[2]!!.range))
}`;
  expect(executeProgram('kotlin', source)).toMatchObject({
    kind: 'executed',
    stdout: '1..1\n[de42]\n1..1\n[de42]\n0..1\n[d83d, de42]\n1..1\n[de42]\n[0..1, 4..4]\n',
  });
});

test('applies Kotlin regex case flags to numeric and named backreferences', () => {
  const source = String.raw`fun main() {
    println(Regex("(?i)(abc)\\1").matches("abcABC"))
    println(Regex("(?i)(?<id>abc)\\k<id>").find("ZabcABC")?.value)
    println(Regex("(AbC)(?i:\\1)").matches("AbCABC"))
    println(Regex("(?i)(abc)(?-i:\\1)").matches("abcABC"))
    println(Regex("(?i)(é)\\1").matches("éÉ"))
    println(Regex("(?iu)(é)\\1").matches("éÉ"))
}`;
  expect(executeProgram('kotlin', source)).toMatchObject({
    kind: 'executed',
    stdout: 'true\nabcABC\ntrue\nfalse\nfalse\ntrue\n',
  });
});

test('reads Kotlin regex group views and later matches from the current mutable input', () => {
  const source = `fun main() {
    val text = StringBuilder("a b")
    val first = Regex("(?<word>[a-z])").find(text)!!
    val values = first.groupValues
    val sublist = first.destructured.toList()
    val groups = first.groups
    text[0] = 'x'
    text[2] = 'y'
    println(first.value)
    println(values[1])
    println(values.listIterator(1).next())
    println(sublist.single())
    println(groups["word"]?.value)
    println(first.next()?.value)
}`;
  expect(executeProgram('kotlin', source)).toMatchObject({ kind: 'executed', stdout: 'x\nx\nx\nx\nx\ny\n' });
});

test('reports a missing Kotlin regex group when it is accessed through groupValues', () => {
  const source = 'fun main() { println(Regex("(a)").find("a")!!.groupValues[3]) }';
  expect(executeProgram('kotlin', source)).toMatchObject({
    kind: 'executed',
    uncaughtException: 'java.lang.IndexOutOfBoundsException: No group 3',
  });
});

test('matches supplementary characters expressed as UTF-16 surrogate escapes in Kotlin regex', () => {
  const source = String.raw`fun main() {
    for (pattern in listOf(
        """\uD83D\uDE42""",
        """[\uD83D\uDE42]""",
        """[\uD83D\uDE42-\uD83D\uDE43]""",
        """(?x)\uD83D \uDE42""",
        """(?x)\u D8 3D\u D E4 2""",
        """(?x)[\uD83D\uDE# low
        42]""",
        """(?x)\uD83D\ uDE42""",
        """\uD83D""",
        """\uDE42""",
        """(?x)\uD83D\u 0041"""
    )) println(Regex(pattern).matches("🙂"))
}`;
  expect(executeProgram('kotlin', source)).toMatchObject({
    kind: 'executed',
    stdout: 'true\ntrue\ntrue\ntrue\ntrue\ntrue\ntrue\nfalse\nfalse\nfalse\n',
  });
});

test('advances zero-width regex matches by UTF-16 offsets', () => {
  const source = `fun main() {
    println(Regex("").findAll("🙂").take(5).map { it.range.first }.toList())
    println(Regex("^|$").split("🙂"))
    println(Regex(".").find("🙂", 1)?.range)
    println(Regex("(?<!.)").findAll("🙂").map { it.range.first }.toList())
    println(Regex("(?<=.)").find("🙂", 1)?.range)
}`;
  expect(executeProgram('kotlin', source)).toMatchObject({
    kind: 'executed',
    stdout: '[0, 1, 2]\n[, 🙂, ]\n1..1\n[0, 1]\n2..1\n',
  });
});

test('uses the JVM search stride for Unicode-case literals and character classes', () => {
  const source = `fun main() {
    val alternatives = listOf("END", "ÉTÉ", "ß", "[a]", "[ab]", "[é]", "(?i:END)", "[0-0]", "A", "[K]", "A0?", "END?", "ᾀ", "[ᾳ]", "ῳ+", "\\\\x45ND")
    for (alt in alternatives) {
        println(Regex("(?iu)(?<!.)|" + alt).findAll("🙂🙂").map { it.range.first }.toList())
    }
}`;
  expect(executeProgram('kotlin', source)).toMatchObject({
    kind: 'executed',
    stdout: '[0, 1, 3]\n'.repeat(7) + '[0, 1]\n'.repeat(8) + '[0, 1, 3]\n',
  });
});

test.each(['regex.containsMatchIn(input)', 'regex.replace(input, "x")'])(
  'charges backtracking to the execution budget for %s',
  (expression) => {
    const source = `fun main() {
    val regex = Regex("(a+)+b")
    val input = "a".repeat(18)
    println(${expression})
}`;
    expect(executeProgram('kotlin', source)).toEqual({ kind: 'limitExceeded', limit: 'operations' });
  }
);

test("gives regexes Kotlin/JVM's options, escapes, and errors", () => {
  const source = `fun main() {
    println(Regex("É", RegexOption.IGNORE_CASE).matches("é"))
    println(Regex("b", RegexOption.IGNORE_CASE).options.size)
    println(Regex(Regex.escape("a\\\\Eb")).matches("a\\\\Eb"))
    try { Regex("a").find("aaa", 9) } catch (e: Exception) { println(e) }
}`;
  expect(executeProgram('kotlin', source)).toMatchObject({
    kind: 'executed',
    stdout: 'true\n1\ntrue\njava.lang.IndexOutOfBoundsException: Illegal start index\n',
  });
});

test.each([
  ["the library's constants", 'const val M = Int.MAX_VALUE + 0L\nfun main() { println(M) }', true],
  [
    'the types of constants',
    "const val B: Boolean = true\nconst val C: Char = 'x'\nfun main() { println(listOf(B, C)) }",
    true,
  ],
  ['a type that may be null', 'const val Y: Int? = 1\nfun main() { println(Y) }', false],
  ['a lateinit Boolean', 'class A { lateinit var b: Boolean }\nfun main() { println(1) }', false],
  [
    'an override whose extension receiver differs',
    'open class B { open fun String.f() = "b" }\nclass S : B() { override fun Int.f() = "s" }\nfun main() { println(1) }',
    false,
  ],
  ['a type that is not primitive', 'const val X: Any = 1\nfun main() { println(X) }', false],
])('compiles const vals of %s only as kotlinc does', (_name, source, compiles) => {
  expect(executeProgram('kotlin', source).kind).toBe(compiles ? 'executed' : 'compileError');
});

test.each([
  ['a modifier of classes on a function', 'sealed fun f() = 1\nfun main() { println(f()) }', false],
  ['a modifier of functions on a class', 'suspend class A\nfun main() { println(1) }', false],
  ['a getter less visible than its property', 'class A { var x = 0; private get }\nfun main() { println(1) }', false],
  [
    'modifiers on the declarations they apply to',
    'data object O\nclass D { companion object { const val K = 1 } }\nfun main() { println(listOf(O, D.K)) }',
    true,
  ],
  [
    'an annotation with arguments on a class',
    'annotation class A(val s: String)\n@A("x") class C\nfun main() { println(1) }',
    true,
  ],
  [
    'an annotation missing its argument on a class',
    'annotation class A(val s: String)\n@A class C\nfun main() { println(1) }',
    false,
  ],
  [
    'an interface declared in a function body',
    'fun main() {\n  interface I { fun f() = 1 }\n  class C : I\n  println(C().f())\n}',
    false,
  ],
  [
    'a spread argument for a parameter that is not vararg',
    'fun f(x: Int) = x\nfun main() { println(f(*intArrayOf(1))) }',
    false,
  ],
  [
    'a spread argument for a vararg',
    'fun g(vararg x: Int) = x.sum()\nfun main() { println(g(*intArrayOf(1, 2), 3)) }',
    true,
  ],
  [
    "an integer literal for an annotation's String",
    'annotation class A(val s: String)\n@A(1) fun f() = 1\nfun main() { println(f()) }',
    false,
  ],
  [
    "integer literals for an annotation's Long and Byte",
    'annotation class N(val n: Long, val b: Byte)\n@N(1, 2) fun f() = 1\nfun main() { println(f()) }',
    true,
  ],
])('compiles %s only as kotlinc does', (_name, source, compiles) => {
  expect(executeProgram('kotlin', source).kind).toBe(compiles ? 'executed' : 'compileError');
});

test('keeps the anonymous types of private properties that object expressions initialize', () => {
  const source = `interface Greeter { fun hi(): String }
class Service(val name: String) {
    private val greeter = object : Greeter { override fun hi() = "hello " + name }
    private val counter = object { var n = 0 }
    fun run(): String { counter.n++; return greeter.hi() + counter.n }
}
private val shared = object { fun twice(x: Int) = x * 2 }
fun main() { println(Service("u").run()); println(shared.twice(3)) }`;
  expect(executeProgram('kotlin', source)).toMatchObject({ kind: 'executed', stdout: 'hello u1\n6\n' });
});

test('reads FunctionN types as the function types kotlinc reads them as', () => {
  const source = `fun apply(f: Function1<Int, Int>, x: Int) = f(x)
class Doubler : Function1<Int, Int> { override fun invoke(p1: Int) = p1 * 2 }
fun main() { println(listOf(apply({ it * 2 }, 3), Doubler()(4))) }`;
  expect(executeProgram('kotlin', source)).toMatchObject({ kind: 'executed', stdout: '[6, 8]\n' });
});

test.each([
  [
    'a local function',
    'fun main() {\n    tailrec fun loop(n: Int): Int = if (n == 0) 0 else loop(n - 1)\n    println(loop(100000))\n}',
    '0\n',
  ],
  [
    'a member extension',
    'class C(val base: Int) {\n    tailrec fun Int.up(acc: Int): Int = if (acc >= this) acc + base else up(acc + 1)\n    fun run() = 5.up(0)\n}\nfun main() { println(C(100).run()) }',
    '105\n',
  ],
  [
    'a suspend function',
    'tailrec suspend fun loop(n: Int): Int = if (n == 0) 0 else loop(n - 1)\nsuspend fun main() { println(loop(1000)) }',
    '0\n',
  ],
])('runs a tailrec %s', (_kind, source, stdout) => {
  expect(executeProgram('kotlin', source)).toMatchObject({ kind: 'executed', stdout });
});

test.each(['', 'suspend '])('runs labeled returns in Kotlin %stailrec functions', (modifier) => {
  const source = `tailrec ${modifier}fun count(n: Int): Int {
    if (n == 0) return 0
    return@count count(n - 1)
}
${modifier}fun main() { println(count(1000)) }`;
  expect(executeProgram('kotlin', source)).toMatchObject({ kind: 'executed', stdout: '0\n' });
});

test('restarts Kotlin tail calls on the right of short-circuit operators', () => {
  const source = `tailrec fun countDown(n: Int): Int = n.takeIf { it == 0 } ?: countDown(n - 1)
tailrec fun atZero(n: Int): Boolean = n == 0 || atZero(n - 1)
suspend fun previous(n: Int): Int = n - 1
tailrec suspend fun positive(n: Int): Boolean = n == 0 || (n > 0 && positive(previous(n)))
suspend fun main() {
    tailrec fun local(n: Int): Boolean { return n == 0 || (n > 0 && local(n - 1)) }
    println(countDown(1000))
    println(atZero(1000))
    println(local(1000))
    println(positive(1000))
}`;
  expect(executeProgram('kotlin', source)).toMatchObject({
    kind: 'executed',
    stdout: '0\ntrue\ntrue\ntrue\n',
  });
});

test('restarts Kotlin tail calls returned nonlocally from inline lambdas', () => {
  const source = `tailrec fun runCount(n: Int): Int {
    if (n == 0) return 7
    run { return runCount(n - 1) }
}
tailrec fun loopCount(n: Int): Int {
    if (n == 0) return 5
    listOf(n).forEach { return loopCount(it - 1) }
    return 0
}
suspend fun previous(n: Int) = n - 1
tailrec suspend fun pauseCount(n: Int): Int {
    if (n == 0) return 3
    run { return pauseCount(previous(n)) }
}
suspend fun main() {
    println(runCount(1000))
    println(loopCount(1000))
    println(pauseCount(1000))
}`;
  expect(executeProgram('kotlin', source)).toMatchObject({ kind: 'executed', stdout: '7\n5\n3\n' });
});

test('keeps an explicit Kotlin tailrec receiver when another argument suspends', () => {
  const source = `suspend fun smaller(n: Int) = n - 1
tailrec suspend fun Int.total(n: Int): Int = if (n == 0) this else this.total(smaller(n))
tailrec fun Int.count(n: Int): Int {
    if (n == 0) return this
    with(this) { run { return count(n - 1) } }
}
tailrec suspend fun Int.pause(n: Int): Int {
    if (n == 0) return this
    run { let { return this.pause(smaller(n)) } }
}
suspend fun main() {
    println(7.total(1500))
    println(8.count(1500))
    println(9.pause(1500))
}`;
  expect(executeProgram('kotlin', source)).toMatchObject({ kind: 'executed', stdout: '7\n8\n9\n' });
});

test.each(['', 'suspend '])('reports Kotlin %stailrec calls on a different receiver as unavailable', (modifier) => {
  const direct = `tailrec ${modifier}fun Int.total(n: Int): Int =
    if (n == 0) this else (this + 1).total(n - 1)
${modifier}fun main() { println(7.total(1500)) }`;
  for (const source of [
    direct,
    ...['with(this@Label) { return walk(n - 1) }', 'with(this) { return this@walk.walk(n - 1) }'].map(
      (recursiveCall) => `class Label(val text: String) {
    tailrec ${modifier}fun Label.walk(n: Int): String {
        if (n == 0) return this.text + "/" + this@Label.text
        ${recursiveCall}
    }
    ${modifier}fun start(other: Label) = other.walk(3)
}
${modifier}fun main() { println(Label("dispatch").start(Label("extension"))) }`
    ),
  ]) {
    expect(executeProgram('kotlin', source)).toMatchObject({
      kind: 'compileError',
      diagnostics: [{ message: 'レシーバーを変える末尾再帰は、この採点環境では使えません。' }],
    });
  }
});

test('invokes and forwards Kotlin inline parameters by their selected binding', () => {
  const source = `inline fun call(f: () -> Int) = f()
inline fun twice(g: () -> Int) = call((g)) + g.invoke()
inline fun later(crossinline g: () -> Int): () -> Int = { call(g) }
inline fun keep(noinline g: () -> Int) = g
inline fun combine(f: () -> Int, n: Int) = f() + n
suspend fun count() = 2
suspend inline fun forward(f: () -> Int) = combine(f, count())
suspend fun main() { println(listOf(twice { 3 }, later { 5 }(), keep { 8 }(), forward { 10 })) }`;
  expect(executeProgram('kotlin', source)).toMatchObject({ kind: 'executed', stdout: '[6, 5, 8, 12]\n' });
});

test.each([
  'inline fun trial(g: () -> Int) { val stored = g; stored() }',
  'inline fun trial(g: () -> Int): () -> Int { return g }',
  'inline fun trial(g: () -> Int) = listOf(g)',
  'inline fun trial(g: () -> Int) = consume(g)',
  'inline fun trial(g: () -> Int) = noInline(g)',
  'inline fun trial(g: () -> Int) = cross(g)',
  'inline fun trial(g: () -> Int): () -> Int = { g() }',
  'inline fun trial(crossinline g: () -> Int) = (g) is Function0<*>',
  'suspend inline fun trial(g: () -> Int) = consumeLater(g, count())',
])('rejects an illegal Kotlin inline parameter use in %s', (declaration) => {
  const source = `fun consume(f: () -> Int) = f()
fun consumeLater(f: () -> Int, n: Int) = f() + n
inline fun noInline(noinline f: () -> Int) = f()
inline fun cross(crossinline f: () -> Int) = f()
suspend fun count() = 2
${declaration}
fun main() {}`;
  expect(executeProgram('kotlin', source)).toMatchObject({ kind: 'compileError' });
});

test('checks reified type arguments in both the ordinary and the suspend version of an inline function', () => {
  const source = `inline fun <reified T> isOf(x: Any, f: (Int) -> Unit): Boolean { f(1); return x is T }
fun main() {
    println(listOf(isOf<String>("a") { }, isOf<String>(5) { }))
    println(sequence { yield(if (isOf<String>(5) { yield(8) }) 1 else 0) }.toList())
}`;
  expect(executeProgram('kotlin', source)).toMatchObject({ kind: 'executed', stdout: '[true, false]\n[8, 0]\n' });
});

test('normalizes the paths of files as java.io.File does', () => {
  const source = `import java.io.File
fun main() { println(listOf(File("a/b/").name, File("a", "/b").path, File("a") == File("a/"))) }`;
  expect(executeProgram('kotlin', source)).toMatchObject({ kind: 'executed', stdout: '[b, a/b, true]\n' });
});

test('finds operators and infix functions where a call of them finds them', () => {
  const source = `data class V(val x: Int)
class Ops { operator fun V.times(k: Int) = V(x * k) }
fun main() {
    operator fun V.div(k: Int) = V(x / k)
    infix fun Int.pow(e: Int): Int { var r = 1; repeat(e) { r *= this }; return r }
    println(listOf(V(6) / 3, 2 pow 3, with(Ops()) { V(2) * 5 }))
}`;
  expect(executeProgram('kotlin', source)).toMatchObject({ kind: 'executed', stdout: '[V(x=2), 8, V(x=10)]\n' });
});

test('requires runtime type parameters for invariant components of Kotlin reified arrays', () => {
  const source = `inline fun <reified X> matches(value: Any) = value is X
fun <T> matchesArray(value: Any, exemplar: T) = matches<COMPONENT>(value)
fun main() { println(matchesArray(arrayOf(listOf("a")), 3)) }`;
  for (const type of ['Array<T>', 'Array<Array<T>>']) {
    expect(executeProgram('kotlin', source.replace('COMPONENT', type))).toMatchObject({ kind: 'compileError' });
  }
  for (const type of ['Array<out T>', 'Array<List<T>>']) {
    expect(executeProgram('kotlin', source.replace('COMPONENT', type))).toMatchObject({
      kind: 'executed',
      stdout: 'true\n',
    });
  }
});

test('checks specialized Kotlin array results only where the JVM requires their component type', () => {
  const source = `inline fun <reified T> array(value: Any): Array<T>? = value as? Array<T>
inline fun <reified T> nonNullArray(value: Any): Array<T> = value as Array<T>
fun typed(value: Array<String>?) = value?.size
fun <T> generic(value: Array<T>?) = value?.size
fun Array<String>.label() = "extension"
var Array<String>.text: String
    get() = "property"
    set(value) { println(value) }
fun main() {
    val wrong = arrayOf(42)
    println(array<String>(wrong) == null)
    val erased: Any? = array<String>(wrong)
    println(erased == null)
    println(generic(array<String>(wrong)))
    println(array<String>(arrayOf("ok"))?.size)
    try { println(array<String>(wrong)?.size) } catch (e: ClassCastException) { println("receiver") }
    try { println(typed(array<String>(wrong))) } catch (e: ClassCastException) { println("argument") }
    try { val local = array<String>(wrong); println(local == null) } catch (e: ClassCastException) { println("local") }
    try { println(array<Array<String>>(arrayOf(wrong))?.size) } catch (e: ClassCastException) { println("nested") }
    println(nonNullArray<String>(wrong).size)
    println(nonNullArray<String>(wrong).contentToString())
    try { println(nonNullArray<String>(wrong).label()) } catch (e: ClassCastException) { println("extension") }
    try { println(nonNullArray<String>(wrong).text) } catch (e: ClassCastException) { println("getter") }
    try { nonNullArray<String>(wrong).text = "setter ran" } catch (e: ClassCastException) { println("setter") }
}`;
  expect(executeProgram('kotlin', source)).toMatchObject({
    kind: 'executed',
    stdout: 'false\nfalse\n1\n1\nreceiver\nargument\nlocal\nnested\n1\n[42]\nextension\ngetter\nsetter\n',
  });
});

test('checks indexed Kotlin array receivers before evaluating assignment operands', () => {
  const source = `inline fun <reified T> cast(value: Any): Array<T> = value as Array<T>
fun index(): Int { print("index "); return 0 }
fun value(): String { print("value "); return "x" }
suspend fun delayed(): String { print("delayed "); return "y" }
suspend fun main() {
    val strings = arrayOf("")
    cast<String>(strings)[index()] = value()
    println(strings[0])
    val wrong: Any = arrayOf(3)
    try { cast<String>(wrong)[index()] = value() } catch (e: ClassCastException) { println("indexed") }
    try { cast<String>(wrong)[index()] += value() } catch (e: ClassCastException) { println("compound") }
    try { cast<String>(wrong)[index()] = delayed() } catch (e: ClassCastException) { println("suspended") }
    try { cast<String>(wrong).set(index(), value()) } catch (e: ClassCastException) { println("explicit") }
}`;
  expect(executeProgram('kotlin', source)).toMatchObject({
    kind: 'executed',
    stdout: 'index value x\nindexed\ncompound\nsuspended\nexplicit\n',
  });
});

test('checks Kotlin reified array types against their JVM component types', () => {
  const source = `inline fun <reified T> matches(value: Any) = value is T
fun <T> pack(vararg values: T): Any = values
fun <T> erased(value: T): Any = pack(value)
inline fun <reified T> forwarded(value: T): Any = pack(value)
fun main() {
    val words = arrayOf("a")
    println(listOf<Any>(arrayOf(1), words).filterIsInstance<Array<String>>().size)
    println(matches<Array<String>>(arrayOf<Any>("a")))
    println(matches<Array<String>>(emptyArray<String>()))
    println(matches<Array<String?>>(arrayOfNulls<String>(0)))
    println(matches<Array<CharSequence>>(Array(2) { "a" }))
    println(matches<Array<String>>(listOf("a").toTypedArray().copyOf()))
    println(matches<Array<Array<String>>>(arrayOf(words)))
    println(matches<Array<Array<Any>>>(arrayOf(intArrayOf(1))))
    println(matches<Array<String>>(pack<Any>(*words)))
    println(matches<Array<String>>(pack<Any>("a", *words)))
    println(matches<Array<String>>(erased("a")))
    println(matches<Array<String>>(forwarded("a")))
}`;
  expect(executeProgram('kotlin', source)).toMatchObject({
    kind: 'executed',
    stdout: '1\nfalse\ntrue\ntrue\ntrue\ntrue\ntrue\nfalse\ntrue\nfalse\nfalse\ntrue\n',
  });
});

test("catches only the exceptions of a reified type parameter's type", () => {
  const source = `inline fun <reified E : Throwable> caught(block: () -> Unit): String {
    try { block(); return "none" } catch (e: E) { return "caught" }
}
fun main() {
    println(caught<IllegalStateException> { throw IllegalStateException("x") })
    println(caught<IllegalArgumentException> { throw IllegalStateException("y") })
}`;
  expect(executeProgram('kotlin', source)).toMatchObject({
    kind: 'executed',
    stdout: 'caught\n',
    uncaughtException: 'java.lang.IllegalStateException: y',
  });
});

test.each([
  [
    "an inner class's header reading the class around it",
    'open class Base(val t: String)\nclass Outer(val s: String) { inner class In : Base(s + "?") }\nfun main() { println(Outer("a").In().t) }',
    'a?\n',
  ],
  [
    'a lateinit property read in an init block',
    'class L { lateinit var s: String; init { s = "x"; println(s) } }\nfun main() { L() }',
    'x\n',
  ],
  [
    'a file at the root',
    'import java.io.File\nfun main() { println(listOf(File("/").parent, File("/a").parent)) }',
    '[null, /]\n',
  ],
  [
    'a regex group the pattern lacks',
    'fun main() { try { Regex("(a)").find("a")!!.groups[5] } catch (e: Exception) { println(e) } }',
    'java.lang.IndexOutOfBoundsException: No group 5\n',
  ],
  [
    'an iterator of a sorted map after its last element',
    'fun main() { val m = sortedMapOf(1 to "a", 2 to "b"); for (k in m.keys) if (k == 2) m[3] = "c"; println(m) }',
    '{1=a, 2=b, 3=c}\n',
  ],
])('runs %s as kotlinc does', (_name, source, stdout) => {
  expect(executeProgram('kotlin', source)).toMatchObject({ kind: 'executed', stdout });
});

test.each([
  [
    'a member extension on an explicit receiver',
    'class Ctx(val name: String) { fun Ctx.label() = this.name + this@Ctx.name }\nfun main() { with(Ctx("A")) { println(Ctx("B").label()) } }',
    'BA\n',
  ],
  [
    'a member property called through its invoke operator',
    'class Adder(val base: Int) { operator fun invoke(x: Int) = base + x }\nclass Holder { val adder = Adder(100) }\nfun main() { println(Holder().adder(1)) }',
    '101\n',
  ],
  [
    'an override of a generic function',
    'interface Mapper { fun <T> map(x: T): String }\nclass M : Mapper { override fun <T> map(x: T): String = "m$x" }\nfun main() { println(M().map(1)) }',
    'm1\n',
  ],
  [
    'a not operator',
    'class Money(val cents: Int) { operator fun not() = cents == 0 }\nfun main() { println(!Money(5)) }',
    'false\n',
  ],
])('calls %s as kotlinc does', (_name, source, stdout) => {
  expect(executeProgram('kotlin', source)).toMatchObject({ kind: 'executed', stdout });
});

test("runs sequences' indexed filters and overloads chosen by their lambdas' results as kotlinc does", () => {
  const source = `fun main() {
    val even = sequenceOf(1, 2, 3).filterIndexed { i, _ -> i % 2 == 0 }
    println(listOf(even.toList(), even.toList()))
    println(sequenceOf(1, 2).flatMap { listOf(it, it) }.toList())
    println(sequenceOf(1.5, 2.25).sumOf { it })
}`;
  expect(executeProgram('kotlin', source)).toMatchObject({
    kind: 'executed',
    stdout: '[[1, 3], [1, 3]]\n[1, 1, 2, 2]\n3.75\n',
  });
});

test('rejects Kotlin lateinit properties and locals with a value class type', () => {
  const valueClass = '@JvmInline value class User(val name: String)';
  const declarations = [
    'class Person { lateinit var user: User }\nfun main() { val p = Person(); p.user = User("Ada"); println(p.user.name) }',
    'fun main() { lateinit var user: User; user = User("Ada"); println(user.name) }',
  ];
  for (const source of declarations) {
    expect(executeProgram('kotlin', `${valueClass}\n${source}`)).toMatchObject({ kind: 'compileError' });
  }
});

test('checks lateinit initialization only where the backing field is accessible', () => {
  const source = `lateinit var global: String
open class Config {
    lateinit var name: String
    fun ready(): Boolean = ::name.isInitialized
    class Nested { fun ready(config: Config): Boolean = config::name.isInitialized }
}
fun main() {
    val config = Config()
    println(listOf(config.ready(), ::global.isInitialized))
    config.name = "set"
    println(Config.Nested().ready(config))
}`;
  expect(executeProgram('kotlin', source)).toMatchObject({ kind: 'executed', stdout: '[false, false]\ntrue\n' });
  for (const client of [
    'fun main() { println(Config()::name.isInitialized) }',
    'class Other : Config() { fun check() = this::name.isInitialized }\nfun main() {}',
    'fun main() { with(Config()) { println(::name.isInitialized) } }',
  ]) {
    expect(executeProgram('kotlin', source.slice(0, source.indexOf('fun main()')) + client)).toMatchObject({
      kind: 'compileError',
      diagnostics: [{ message: 'ここからは name のバッキングフィールドを参照できません。' }],
    });
  }
});

test("runs initializers with their own locals and objects before a secondary constructor's body", () => {
  const source = `interface R { fun run2(): Int }
class K {
    val a: Int
    val r = object : R { override fun run2() = 7 }
    init { val t = 40; a = t + 2 }
    constructor(z: Int) { println(z + a + r.run2()) }
}
fun main() { K(1) }`;
  expect(executeProgram('kotlin', source)).toMatchObject({ kind: 'executed', stdout: '50\n' });
});

test('reports coroutine and thread functions written without their imports as unavailable', () => {
  for (const name of ['runBlocking', 'launch', 'thread']) {
    expect(executeProgram('kotlin', `fun main() { ${name} { println(1) } }`)).toMatchObject({
      kind: 'compileError',
      diagnostics: [{ message: expect.stringContaining('この採点環境では使えません') }],
    });
  }
});

test('gives suspending lambdas their primitive receivers as values', () => {
  const source =
    'fun main() { println(sequence { with(3) { yield(this * 2) }; with(8L) { yield(this + 1) } }.toList()) }';
  expect(executeProgram('kotlin', source)).toMatchObject({ kind: 'executed', stdout: '[6, 9]\n' });
});

test('runs safe forEach calls whose lambdas suspend only on receivers that are not null', () => {
  const source = `fun main() {
    val xs: List<Int>? = listOf(4)
    val ys: List<Int>? = null
    println(sequence { xs?.forEach { yield(it) }; ys?.forEach { yield(it) }; yield(99) }.toList())
}`;
  expect(executeProgram('kotlin', source)).toMatchObject({ kind: 'executed', stdout: '[4, 99]\n' });
});

test('converts arguments and results of generic Kotlin suspend overrides', () => {
  const source = `interface Transform<T> { suspend fun apply(value: T): T }
interface Source<T> { suspend fun next(): T }
suspend fun echo(value: Int) = value
class Doubler : Transform<Int> {
    override suspend fun apply(value: Int): Int = echo(value) + value
}
class Counter : Source<Int> {
    override suspend fun next(): Int = echo(40)
}
suspend fun main() {
    val transform: Transform<Int> = Doubler()
    val source: Source<Int> = Counter()
    println(transform.apply(21))
    println(source.next() + 2)
}`;
  expect(executeProgram('kotlin', source)).toMatchObject({ kind: 'executed', stdout: '42\n42\n' });
});

test('suspends on suspend function values called with a receiver, through invoke, or as properties', () => {
  const source = `class H { val g: suspend (Int) -> Int = { it * 2 } }
suspend fun main() {
    val f: suspend Int.() -> Int = { this * 2 }
    println(listOf(3.f(), f.invoke(4), H().g(5)))
}`;
  expect(executeProgram('kotlin', source)).toMatchObject({ kind: 'executed', stdout: '[6, 8, 10]\n' });
});

test('reflects the JVM class names for reified function types', () => {
  const many = Array.from({ length: 23 }, () => 'Int').join(', ');
  const source = `inline fun <reified T> names() = "\${T::class.simpleName}/\${T::class.qualifiedName}"
fun main() {
    println(names<() -> Unit>())
    println(names<(Int) -> String>())
    println(names<String.(Int) -> Unit>())
    println(names<suspend () -> Unit>())
    println(names<(${many}) -> Unit>())
}`;
  expect(executeProgram('kotlin', source)).toMatchObject({
    kind: 'executed',
    stdout:
      'Function0/kotlin.Function0\nFunction1/kotlin.Function1\nFunction2/kotlin.Function2\nFunction1/kotlin.Function1\nFunctionN/kotlin.jvm.functions.FunctionN\n',
  });
});

test('keeps simple names and omits qualified names inside local Kotlin classes', () => {
  const source = `package demo
class Global { inner class Nested }
fun main() {
    class Local { inner class Nested { inner class Deeper } }
    val nested = Local().Nested()
    println(nested::class.simpleName)
    println(nested::class.qualifiedName)
    println(nested.Deeper()::class.qualifiedName)
    println(Global().Nested()::class.qualifiedName)
}`;
  expect(executeProgram('kotlin', source)).toMatchObject({
    kind: 'executed',
    stdout: 'Nested\nnull\nnull\ndemo.Global.Nested\n',
  });
});

test('preserves JVM object-array class identity and Kotlin reflection names', () => {
  const source = `inline fun <reified T : Any> type() = T::class
fun main() {
    val words = arrayOf("a")
    val numbers = arrayOf(1)
    val nested = arrayOf(arrayOf(1))
    val primitive = arrayOf(intArrayOf(1))
    val list = arrayOf<List<String>>(listOf("a"))
    val mutable = arrayOf<MutableList<Int>>(mutableListOf(1))
    println(words::class == numbers::class)
    println(Array<String>::class == words::class)
    println(type<Array<Int>>() == numbers::class)
    println(type<Array<Array<Int>>>() == nested::class)
    println(primitive::class == nested::class)
    println(list::class == mutable::class)
    println(Array<String>::class.hashCode() == words::class.hashCode())
    println(words::class.simpleName)
    println(words::class.qualifiedName)
    println(words::class.toString())
}`;
  expect(executeProgram('kotlin', source)).toMatchObject({
    kind: 'executed',
    stdout:
      'false\ntrue\ntrue\ntrue\nfalse\ntrue\ntrue\nArray\nkotlin.Array\nclass [Ljava.lang.String; (Kotlin reflection is not available)\n',
  });
});

test('distinguishes Kotlin array class components with the same generated name', () => {
  const source = `fun first(): Any { class Local; return arrayOf(Local())::class }
fun second(): Any { class Local; return arrayOf(Local())::class }
fun nestedFirst(): Any { class Local; return arrayOf(arrayOf(Local()))::class }
fun nestedSecond(): Any { class Local; return arrayOf(arrayOf(Local()))::class }
fun anonymousFirst(): Any = arrayOf(object {})::class
fun anonymousSecond(): Any = arrayOf(object {})::class
fun main() {
    println(first() == second())
    println(nestedFirst() == nestedSecond())
    println(anonymousFirst() == anonymousSecond())
    println(first() == first() && first().hashCode() == first().hashCode())
}`;
  expect(executeProgram('kotlin', source)).toMatchObject({
    kind: 'executed',
    stdout: 'false\nfalse\nfalse\ntrue\n',
  });
});

test('requires reifiable Kotlin class literals when type arguments are written', () => {
  const innerTypes = `class Outer<T> { inner class Inner }
typealias InnerAlias<T> = Outer<T>.Inner
typealias StringInner = InnerAlias<String>`;
  for (const type of [
    'List<String>',
    'Map<*, *>',
    'Array<*>',
    'Array<List<String>>',
    'Outer<String>.Inner',
    'InnerAlias<String>',
    'Array<Outer<String>.Inner>',
  ]) {
    const source = `${innerTypes}\nfun main() { println(${type}::class.simpleName) }`;
    expect(executeProgram('kotlin', source)).toMatchObject({ kind: 'compileError' });
  }
  const source = `${innerTypes}
typealias Words = List<String>
fun main() {
    println(List::class.simpleName)
    println(Words::class.simpleName)
    println(Array<String>::class.simpleName)
    println(Outer.Inner::class.simpleName)
    println(StringInner::class.simpleName)
}`;
  expect(executeProgram('kotlin', source)).toMatchObject({
    kind: 'executed',
    stdout: 'List\nList\nArray\nInner\nInner\n',
  });
});

test('uses the same JVM class for read-only and mutable collection class literals', () => {
  const source = `fun main() {
    val list = MutableList::class
    val entry = MutableMap.MutableEntry::class
    println(list == List::class && list.hashCode() == List::class.hashCode())
    println(entry == Map.Entry::class)
    println(list.simpleName)
    println(entry.qualifiedName)
}`;
  expect(executeProgram('kotlin', source)).toMatchObject({
    kind: 'executed',
    stdout: 'true\ntrue\nList\nkotlin.collections.Map.Entry\n',
  });
});

test('rejects an ordinary callable instance used as a suspend function', () => {
  const source = `class Doubler : (Int) -> Int { override fun invoke(x: Int): Int = x * 2 }
suspend fun main() {
    val f: suspend (Int) -> Int = Doubler()
    println(f(2))
}`;
  expect(executeProgram('kotlin', source)).toMatchObject({ kind: 'compileError' });
  expect(executeProgram('kotlin', source.replace('val f: suspend', 'val f:'))).toMatchObject({
    kind: 'executed',
    stdout: '4\n',
  });
});

test('settles suspend function values returned by expressions', () => {
  const source = `fun makeCounter(): suspend () -> Int = { 42 }
fun makeAdder(): suspend (Int) -> Int { print("factory "); return { it + 40 } }
suspend fun argument(): Int { print("argument "); return 2 }
suspend fun main() {
    val callback = makeCounter()
    println(makeCounter()())
    println((callback)())
    println(makeCounter().invoke())
    println(makeAdder()(argument()))
}`;
  expect(executeProgram('kotlin', source)).toMatchObject({
    kind: 'executed',
    stdout: '42\n42\n42\nfactory argument 42\n',
  });
});

test('preserves expected argument types across a later suspension', () => {
  const source = `suspend fun SequenceScope<Int>.next(): Int { yield(-1); return 1 }
fun text(xs: List<String>, n: Int) = xs.size + n
fun longs(xs: List<Long>, n: Int) = xs.sum().toInt() + n
fun number(x: Long, n: Int) = x.toInt() + n
fun order(c: Comparator<String>, n: Int) = c.compare("a", "bb") + n
fun main() {
    println(sequence<Int> {
        yield(text(emptyList(), next()))
        yield(longs(listOf(1, 2), next()))
        yield(number(1 + 2, next()))
        yield(order(compareBy { it.length }, next()))
    }.toList())
}`;
  expect(executeProgram('kotlin', source)).toMatchObject({
    kind: 'executed',
    stdout: '[-1, 1, -1, 4, -1, 4, -1, 0]\n',
  });
});

test('reports unsupported suspend operator notation and allows explicit calls', () => {
  const header = `import kotlin.sequences.SequenceScope
suspend infix fun SequenceScope<Int>.twice(n: Int): Int { yield(n); return n * 2 }
suspend operator fun SequenceScope<Int>.plusAssign(n: Int) { yield(n) }
suspend operator fun SequenceScope<Int>.get(n: Int): Int { yield(n); return n * 2 }
suspend operator fun SequenceScope<Int>.invoke(n: Int) { yield(n) }
`;
  for (const notation of ['yield(this twice 3)', 'this += 3', 'yield(this[3])']) {
    const result = executeProgram('kotlin', `${header}fun main() { println(sequence<Int> { ${notation} }.toList()) }`);
    expect(result).toMatchObject({
      kind: 'compileError',
      diagnostics: [{ message: expect.stringContaining('この採点環境では使えません') }],
    });
  }
  const explicit =
    'fun main() { println(sequence<Int> { yield(this.twice(3)); this.plusAssign(4); yield(this.get(5)); this(6) }.toList()) }';
  expect(executeProgram('kotlin', header + explicit)).toMatchObject({
    kind: 'executed',
    stdout: '[3, 6, 4, 5, 10, 6]\n',
  });
});

test('validates the active restricted receiver and the syntax for invoking sequence callbacks', () => {
  const declarations = `import kotlin.sequences.SequenceScope
suspend fun SequenceScope<Int>.helper(n: Int) { yield(n) }
fun main() {
    val f: suspend SequenceScope<Int>.(Int) -> Unit = { yield(it) }
`;
  const valid = `${declarations}
    println(sequence<Int> {
        val alias = this
        f(1)
        this.f(2)
        f(this, 3)
        f(alias, 4)
        with("nested") { this@sequence.helper(5) }
    }.toList())
}`;
  expect(executeProgram('kotlin', valid)).toMatchObject({ kind: 'executed', stdout: '[1, 2, 3, 4, 5]\n' });
  for (const call of ['alias.f(1)', 'f.invoke(this, 1)', 'f.invoke(alias, 1)', 'alias.yield(1)', 'alias.helper(1)']) {
    const invalid = `${declarations} println(sequence<Int> { val alias = this; ${call} }.toList()) }`;
    expect(executeProgram('kotlin', invalid)).toMatchObject({ kind: 'compileError' });
  }
});

test('ranks Kotlin array and vararg declarations together in typed callable references', () => {
  const source = `fun fixed(vararg values: Any) = "vararg " + values.size
fun fixed(values: Array<String>) = "array " + values.size
fun generic(vararg values: Any) = "vararg " + values.size
fun <T : CharSequence> generic(values: Array<T>) = "generic " + values.size
fun narrower(vararg values: String) = "vararg " + values.size
fun narrower(values: Array<out CharSequence>) = "array " + values.size
fun main() {
    val fixedReference: (Array<String>) -> String = ::fixed
    val genericReference: (Array<String>) -> String = ::generic
    val narrowerReference: (Array<String>) -> String = ::narrower
    println(fixedReference(arrayOf("a", "b")))
    println(genericReference(arrayOf("a", "b")))
    println(narrowerReference(arrayOf("a", "b")))
}`;
  expect(executeProgram('kotlin', source)).toMatchObject({
    kind: 'executed',
    stdout: 'array 2\ngeneric 2\nvararg 2\n',
  });
});

test('resolves Kotlin reflective references with projected or inferred input types', () => {
  const source = `import kotlin.reflect.KFunction1
fun overloaded(n: Int) = n + 1
fun overloaded(n: Int, m: Int) = n + m
fun byResult(n: Int) = n + 1
fun byResult(n: String) = n + "!"
fun <T, R> runWith(f: KFunction1<T, R>, x: T): R = f(x)
fun main() {
    val star: KFunction1<*, Int> = ::overloaded
    val intReference: KFunction1<Int, Int> = ::overloaded
    val returned: KFunction1<*, Int> = ::byResult
    val expected: KFunction1<Int, Int> = ::byResult
    println(star == intReference)
    println(returned == expected)
    println(runWith(::byResult, 3))
    println(runWith(::byResult, "str"))
}`;
  expect(executeProgram('kotlin', source)).toMatchObject({ kind: 'executed', stdout: 'true\ntrue\n4\nstr!\n' });
});

test.each(['*values', 'values = values'])(
  'keeps Kotlin spread elements alive while evaluating later arguments (%s)',
  (spread) => {
    const source = `fun replace(values: Array<Turtle>): Boolean {
    values[0] = Turtle(2, 1)
    val probe = Turtle(0, 0)
    return probe.canMoveForward()
}
fun check(vararg values: Turtle, clear: Boolean) { println(values.size to clear) }
fun main() {
    val values = arrayOf(Turtle(0, 1))
    check(${spread}, clear = replace(values))
}`;
    expect(executeProgram('kotlin', source)).toMatchObject({ kind: 'executed', stdout: '(1, false)\n' });
  }
);

test.each(['*values', 'values = values'])(
  'packs Kotlin primitive spreads in order across suspending arguments (%s)',
  (spread) => {
    const source = `suspend fun change(values: IntArray): Int { values[0] = 9; return 0 }
fun consume(vararg values: Int, ignored: Int) { println(values[0]) }
suspend fun main() {
    val values = intArrayOf(1)
    consume(${spread}, ignored = change(values))
    println(values[0])
    values[0] = 1
    consume(*values, change(values), ignored = 0)
}`;
    expect(executeProgram('kotlin', source)).toMatchObject({ kind: 'executed', stdout: '1\n9\n9\n' });
  }
);

test('copies Kotlin spreads before suspension in a superclass call', () => {
  const source = `open class Parent {
    protected fun consume(vararg values: Int, marker: Int) { println(values[0]) }
}
class Child : Parent() {
    suspend fun run() {
        val values = intArrayOf(1)
        super.consume(*values, marker = change(values))
        println(values[0])
    }
}
suspend fun change(values: IntArray): Int { values[0] = 9; return 0 }
suspend fun main() { Child().run() }`;
  expect(executeProgram('kotlin', source)).toMatchObject({ kind: 'executed', stdout: '1\n9\n' });
});

test('passes the original vararg array through genuine Kotlin callable references', () => {
  const source = `fun update(vararg values: Int) { values[0] *= 2 }
fun withDefault(vararg values: Int, extra: Int = 5) { values[0] += extra }
fun pack(vararg values: Any): Any = values
fun main() {
    val values = intArrayOf(3)
    val typed: (IntArray) -> Unit = ::update
    val inferred = ::update
    val adapted: (IntArray) -> Unit = ::withDefault
    typed(values)
    println(values[0])
    inferred(values)
    println(values[0])
    adapted(values)
    update(*values)
    println(values[0])
    val words = arrayOf("a")
    val packWords: (Array<String>) -> Any = ::pack
    println(packWords(words) === words)
}`;
  expect(executeProgram('kotlin', source)).toMatchObject({ kind: 'executed', stdout: '6\n12\n12\ntrue\n' });
});

test('binds invoke references to ordinary and suspending Kotlin function values', () => {
  const source = `import kotlin.reflect.KFunction1
operator fun ((Int) -> Int).invoke(text: String): Int = this(text.toInt()) + 10
operator fun ((Int) -> Int).invoke(): Int = this(2) + 20
operator fun ((Int) -> Int).invoke(n: Int): String = "extension" + n
suspend fun main() {
    val inc: (Int) -> Int = { it + 1 }
    val ref = inc::invoke
    println(ref(4))
    println(listOf(1, 2).map(inc::invoke))
    val typed: KFunction1<Int, Int> = inc::invoke
    println(typed == ref)
    val stringInput: (String) -> Int = inc::invoke
    val noInput: () -> Int = inc::invoke
    val stringResult: (Int) -> String = inc::invoke
    println(stringInput("4"))
    println(noInput())
    println(stringResult(4))
    println(listOf("4").map(inc::invoke))
    val other: (Int) -> Int = { it + 1 }
    println(other::invoke == ref)
    val extension: String.(Int) -> String = { repeat(it) }
    val apply = extension::invoke
    println(apply("a", 3))
    val pause: suspend (Int) -> Int = { it + 1 }
    val invoke = pause::invoke
    println(invoke(6))
}`;
  expect(executeProgram('kotlin', source)).toMatchObject({
    kind: 'executed',
    stdout: '5\n[2, 3]\ntrue\n15\n23\nextension4\n[15]\nfalse\naaa\n7\n',
  });
});

test('uses Kotlin invoke extensions when the intrinsic violates inferred type bounds', () => {
  const source = `operator fun ((Int) -> Int).invoke(n: Int): String = "extension " + n
operator fun ((Int) -> Int).invoke(text: CharSequence): Int = this(text.length)
fun <R : CharSequence> chooseResult(f: (Int) -> R): R = f(4)
fun <T : CharSequence> chooseInput(f: (T) -> Int): (T) -> Int = f
fun main() {
    val inc: (Int) -> Int = { it + 1 }
    println(chooseResult(inc::invoke))
    val byLength = chooseInput(inc::invoke)
    println(byLength("abcd"))
}`;
  expect(executeProgram('kotlin', source)).toMatchObject({ kind: 'executed', stdout: 'extension 4\n5\n' });
});

test('preserves Kotlin vararg array signatures in projected and inferred callable references', () => {
  const source = `import kotlin.reflect.KFunction1
fun total(vararg n: Int) = n.sum()
class Box { fun words(vararg text: String) = text.size }
class Counter<T> { fun count(vararg values: T) = values.size }
fun main() {
    val projected: KFunction1<*, Int> = ::total
    val typed: KFunction1<IntArray, Int> = ::total
    println(projected == typed)
    println(typed(intArrayOf(2, 3)))
    val receiver = Box()
    val projectedBound: KFunction1<*, Int> = receiver::words
    val typedBound: KFunction1<Array<out String>, Int> = receiver::words
    println(projectedBound == typedBound)
    println(typedBound(arrayOf("a", "b")))
    val inferred = Counter<Int>()::count
    println(inferred(arrayOf(1, 2, 3)))
}`;
  expect(executeProgram('kotlin', source)).toMatchObject({ kind: 'executed', stdout: 'true\n5\ntrue\n2\n3\n' });
});

test('ranks Kotlin callable references without treating projected inputs as array constraints', () => {
  const source = `import kotlin.reflect.KFunction1
import kotlin.reflect.KFunction2
fun pick(vararg values: String) = values.size
fun pick(values: Any) = 0
fun pair(first: String, vararg rest: CharSequence) = 1
fun pair(first: Any, rest: Array<out CharSequence>) = 0
class Box<T>(vararg values: T) {
    val count = values.size
    fun pick(vararg values: Int) = values.size
    fun pick(values: Any) = 0
}
fun <T : CharSequence> generic(first: T, second: Int) = first.length + second
fun main() {
    val projected: KFunction1<*, Int> = ::pick
    val fixed: KFunction1<Any, Int> = ::pick
    val varargArray: KFunction1<Array<out String>, Int> = ::pick
    println(listOf(projected == fixed, projected == varargArray))
    val member: KFunction2<*, *, Int> = Box<String>::pick
    val memberFixed: KFunction2<Box<String>, Any, Int> = Box<String>::pick
    val memberArray: KFunction2<Box<String>, IntArray, Int> = Box<String>::pick
    println(listOf(member == memberFixed, member == memberArray))
    val projectedPair: KFunction2<String, *, Int> = ::pair
    val fixedPair: KFunction2<Any, Array<out CharSequence>, Int> = ::pair
    val concretePair: KFunction2<String, Array<out CharSequence>, Int> = ::pair
    println(listOf(projectedPair == fixedPair, concretePair == fixedPair))
    val function: KFunction2<String, *, Int> = ::generic
    val typed: KFunction2<String, Int, Int> = ::generic
    println(function == typed)
    val constructor: KFunction1<Array<out String>, Box<String>> = ::Box
    println(constructor(arrayOf("a")).count)
}`;
  expect(executeProgram('kotlin', source)).toMatchObject({
    kind: 'executed',
    stdout: '[true, false]\n[true, false]\n[true, false]\ntrue\n1\n',
  });
  const genericVararg = `import kotlin.reflect.KFunction2
fun <T : CharSequence> pick(first: T, vararg values: T) = first.length + values.size
fun main() { val projected: KFunction2<String, *, Int> = ::pick }`;
  expect(executeProgram('kotlin', genericVararg)).toMatchObject({ kind: 'compileError' });
  const projectedConstructor = `import kotlin.reflect.KFunction1
class Box<T>(vararg values: T)
fun main() { val constructor: KFunction1<*, Box<String>> = ::Box }`;
  expect(executeProgram('kotlin', projectedConstructor)).toMatchObject({ kind: 'compileError' });
});

test('selects Kotlin reflective references among overloads with the requested signature', () => {
  const source = `import kotlin.reflect.KFunction1
fun optional(value: String, count: Int = 0): Int = 1
fun optional(value: Any): Int = 2
fun variadic(vararg value: String): Int = 3
fun variadic(value: Any): Int = 4
fun write(value: String): Int = 5
fun write(value: Any) { println("wide") }
suspend fun lookup(value: String): Int = 5
fun lookup(value: Any): Int = 10
fun main() {
    val projected: KFunction1<*, Int> = ::optional
    val reflective: KFunction1<String, Int> = ::optional
    val expected: KFunction1<Any, Int> = ::optional
    val plain: (String) -> Int = ::optional
    println(listOf(projected == expected, reflective == expected, plain("value")))
    val array: KFunction1<Array<out String>, Int> = ::variadic
    val single: KFunction1<String, Int> = ::variadic
    val plainVararg: (String) -> Int = ::variadic
    println(listOf(array(arrayOf("value")), single("value"), plainVararg("value")))
    val writes: KFunction1<String, Unit> = ::write
    writes("value")
    val reads: KFunction1<String, Int> = ::lookup
    println(reads("value"))
}`;
  expect(executeProgram('kotlin', source)).toMatchObject({
    kind: 'executed',
    stdout: '[true, true, 1]\n[3, 4, 3]\nwide\n10\n',
  });
});

test('preserves KFunction identity for genuine Kotlin suspend references', () => {
  const source = `import kotlin.reflect.KFunction
suspend fun f(): Int = 1
fun normal(): Int = 2
suspend fun main() {
    val a: Any = ::f
    val b: suspend () -> Int = ::f
    val c: KFunction<Int> = ::f
    val adapted: suspend () -> Int = ::normal
    println(a is KFunction<*>)
    println(b is KFunction<*>)
    println(a == b && a == c)
    println(b())
    println(adapted is KFunction<*>)
}`;
  expect(executeProgram('kotlin', source)).toMatchObject({
    kind: 'executed',
    stdout: 'true\ntrue\ntrue\n1\nfalse\n',
  });
});

test('checks JVM signatures of Kotlin suspend declarations after lowering them', () => {
  const source = `fun pick(values: List<Int>): String = "numbers"
suspend fun pick(values: List<String>): String = "words"
suspend fun main() { println(pick(listOf(1))); println(pick(listOf("a"))) }`;
  expect(executeProgram('kotlin', source)).toMatchObject({ kind: 'executed', stdout: 'numbers\nwords\n' });
  const conflicting = source.replace(
    'fun pick(values: List<Int>): String = "numbers"',
    'suspend fun pick(values: List<Int>): Int = 42'
  );
  expect(executeProgram('kotlin', conflicting)).toMatchObject({
    kind: 'compileError',
    diagnostics: [
      { message: expect.stringContaining('pick(Ljava/util/List;Lkotlin/coroutines/Continuation;)Ljava/lang/Object;') },
    ],
  });
});

test('counts continuations in the erased signatures of Kotlin suspend function parameters', () => {
  const source = `fun pick(f: () -> Unit) = "ordinary"
fun pick(f: suspend () -> Unit) = "suspend"
fun main() {
    val a: () -> Unit = {}
    val b: suspend () -> Unit = {}
    println(pick(a))
    println(pick(b))
}`;
  expect(executeProgram('kotlin', source)).toMatchObject({ kind: 'executed', stdout: 'ordinary\nsuspend\n' });
  const conflicting = `fun pick(f: (Int) -> Unit) = "ordinary"
fun pick(f: suspend () -> Unit) = "suspend"
fun main() {}`;
  expect(executeProgram('kotlin', conflicting)).toMatchObject({
    kind: 'compileError',
    diagnostics: [{ message: expect.stringContaining('pick(Lkotlin/jvm/functions/Function1;)Ljava/lang/String;') }],
  });
});

test('preserves Kotlin reference argument bindings alongside default and suspend adaptations', () => {
  const source = `fun count(vararg values: Any, extra: Int = 0): Int = values.size + extra
fun writes(vararg values: Any): Int { println(values.size); return 1 }
suspend fun main() {
    val values = arrayOf("a", "b")
    val array: (Array<out Any>) -> Int = ::count
    val single: (Any) -> Int = ::count
    println(listOf(array(values), single(values), array == single, setOf(array, single).size))
    val arraySuspend: suspend (Array<out Any>) -> Int = ::count
    val singleSuspend: suspend (Any) -> Int = ::count
    println(listOf(arraySuspend(values), singleSuspend(values), arraySuspend == singleSuspend))
    val arrayUnit: (Array<out Any>) -> Unit = ::writes
    val singleUnit: (Any) -> Unit = ::writes
    arrayUnit(values)
    singleUnit(values)
    println(arrayUnit == singleUnit)
}`;
  expect(executeProgram('kotlin', source)).toMatchObject({
    kind: 'executed',
    stdout: '[2, 1, false, 2]\n[2, 1, false]\n2\n1\nfalse\n',
  });
});

test('rejects a suspend function value without a sequence-scope receiver in a builder', () => {
  const source = `fun main() {
    val f: suspend (Int) -> Int = { it * 2 }
    println(sequence { yield(f(3)) }.toList())
}`;
  expect(executeProgram('kotlin', source)).toMatchObject({ kind: 'compileError' });
});

test('constructs enum constants with the secondary constructors their arguments fit', () => {
  const source = `enum class Level(val n: Int) {
    LOW(1), MID("abc");
    constructor(s: String) : this(s.length)
}
enum class Size { S(1), L("xl"); val n: Int
    constructor(i: Int) { n = i }
    constructor(s: String) { n = s.length + 10 }
}
fun main() { println(listOf(Level.MID.n, Level.LOW.n, Size.S.n, Size.L.n)); println(Size.L.name + Size.L.ordinal) }`;
  expect(executeProgram('kotlin', source)).toMatchObject({ kind: 'executed', stdout: '[3, 1, 1, 12]\nL1\n' });
});

test('resolves a custom inline repeat with a suspending callback', () => {
  const source = `inline fun repeat(count: Int, action: (Int) -> Unit) {
    if (count > 0) action(10)
}
suspend fun show(value: Int) { println(value) }
suspend fun main() { repeat(2) { show(it) } }`;
  expect(executeProgram('kotlin', source)).toMatchObject({ kind: 'executed', stdout: '10\n' });
});

test('runs declarations inside forEach and repeat lambdas that suspend', () => {
  const source = `fun main() {
    println(sequence {
        listOf(1, 2, 3).forEach { if (it == 2) return@forEach; val sq = it * it; yield(sq) }
        repeat(2) { val next = it + 4; yield(next) }
    }.toList())
}`;
  expect(executeProgram('kotlin', source)).toMatchObject({ kind: 'executed', stdout: '[1, 9, 4, 5]\n' });
});

test('narrows and scopes suspending loops as other loops', () => {
  const source = `class Node(val value: Int, val next: Node?)
fun main() {
    val head = Node(1, Node(2, null))
    println(sequence { var node: Node? = head; while (node != null) { yield(node.value); node = node.next } }.toList())
    println(sequence { var i = 0; do { val v = i++; yield(v) } while (v < 2) }.toList())
}`;
  expect(executeProgram('kotlin', source)).toMatchObject({ kind: 'executed', stdout: '[1, 2]\n[0, 1, 2]\n' });
});

test('rejects runtime parsing in Kotlin constant initializers and annotation arguments', () => {
  const declaration = `annotation class Capacity(val size: Int)
fun main() { println("ran") }`;
  for (const use of ['const val SIZE = "12".toInt()', '@Capacity("12".toInt()) fun run() {}']) {
    expect(executeProgram('kotlin', `${declaration}\n${use}`)).toMatchObject({ kind: 'compileError' });
  }
});

test('rejects user-defined operations in Kotlin constants and annotation arguments', () => {
  const extensions = `annotation class Capacity(val size: Int)
val Int.length: Int get() = this + 1
infix fun String.shl(bits: Int): Int = bits + 1
operator fun String.unaryMinus(): Int = 4
operator fun String.times(n: Int): Int = n
fun main() { println("ran") }`;
  for (const expression of ['3.length', '"x" shl 3', '-"x"', '"x" * 4']) {
    for (const declaration of [`const val SIZE = ${expression}`, `@Capacity(${expression}) fun fixture() {}`]) {
      expect(executeProgram('kotlin', `${extensions}\n${declaration}`)).toMatchObject({ kind: 'compileError' });
    }
  }
});

test('constructs Kotlin annotation array literals regardless of functions in scope', () => {
  const source = `fun intArrayOf(vararg values: Int) = IntArray(1) { 9 }
fun arrayOf(vararg values: String): Array<String> = Array(1) { "shadowed" }
annotation class Values(val numbers: IntArray = [1, 2], val names: Array<String> = ["one", "two"])
fun main() {
    println(Values().numbers.toList())
    println(Values().names.toList())
}`;
  expect(executeProgram('kotlin', source)).toMatchObject({ kind: 'executed', stdout: '[1, 2]\n[one, two]\n' });
});

test('initializes dependent Kotlin constants before use regardless of file order', () => {
  const library = `package lesson
const val BASE = 40 + 1
val announced = println("initialized")`;
  for (const reference of ['BASE', 'lesson.BASE']) {
    const main = `package lesson
const val ANSWER = ${reference} + 1
fun main() { println(ANSWER) }`;
    expect(executeProgram('kotlin', main, { kotlinSources: { common: [], jvm: [library] } })).toMatchObject({
      kind: 'executed',
      stdout: '42\n',
    });
    expect(executeProgram('kotlin', `${main}\nconst val BASE = 40 + 1`)).toMatchObject({ kind: 'compileError' });
  }
  const cyclic = `const val A: Int = B + 1\nconst val B: Int = A + 1\nfun main() { println(A) }`;
  expect(executeProgram('kotlin', cyclic)).toMatchObject({ kind: 'compileError' });
});

test('splits regex matches when a sequence is consumed', () => {
  const source = `fun main() {
    val input = StringBuilder("a,,b")
    val parts = Regex(",+").splitToSequence(input)
    input.append(",c")
    println(parts.toList())
    println(Regex("").splitToSequence("ab", 2).toList())
}`;
  expect(executeProgram('kotlin', source)).toMatchObject({ kind: 'executed', stdout: '[a, b, c]\n[, ab]\n' });
});

test('closes learner-defined resources on successful and failing use blocks', () => {
  const source = `class Resource(val name: String) : AutoCloseable {
    override fun close() { println("close $name") }
}
fun main() {
    Resource("one").use { println("body") }
    try { Resource("two").use { throw IllegalStateException("failure") } }
    catch (e: IllegalStateException) { println(e.message) }
}`;
  expect(executeProgram('kotlin', source)).toMatchObject({
    kind: 'executed',
    stdout: 'body\nclose one\nclose two\nfailure\n',
  });
});

test('reads constants before ordinary initializers without initializing their object', () => {
  const source = `val answer = Settings.FINISH
object Settings {
    init { println("initialized") }
    const val START = 40
    const val FINISH = START + 2
}
fun main() { println(answer) }`;
  expect(executeProgram('kotlin', source)).toMatchObject({ kind: 'executed', stdout: '42\n' });
});

test('folds the conversions of constants into const vals as kotlinc does', () => {
  const source = `const val INF = 1e18.toLong()
const val MOD = 1e9.toInt() + 7
const val A = 'a'.code
const val SIZE = "text".length
const val SHIFTED = 1 shl 2
const val SORTED = "a" < "b"
fun main() { println(listOf(INF, MOD, A, SIZE, SHIFTED, SORTED)) }`;
  expect(executeProgram('kotlin', source)).toMatchObject({
    kind: 'executed',
    stdout: '[1000000000000000000, 1000000007, 97, 4, 4, true]\n',
  });
});

test('delegates properties to maps by their names', () => {
  const source = `class User(val map: MutableMap<String, Any?>) {
    val name: String by map
    var age: Int by map
}
fun main() { val u = User(mutableMapOf("name" to "Ann", "age" to 3)); u.age = 4; println("\${u.name} \${u.age} \${u.map}") }`;
  expect(executeProgram('kotlin', source)).toMatchObject({ kind: 'executed', stdout: 'Ann 4 {name=Ann, age=4}\n' });
});

test('gives vararg parameters of constructors and their properties array types', () => {
  const source = `class Names(vararg val names: String)
class Total(vararg items: Int) { val total = items.sum() }
fun main() { println(listOf(Names("z", "y").names.size, Total(1, 2).total)) }`;
  expect(executeProgram('kotlin', source)).toMatchObject({ kind: 'executed', stdout: '[2, 3]\n' });
});

test.each([
  'class C(vararg a: Int, vararg b: Int)',
  'class C { constructor(vararg a: Int, vararg b: Int) }',
  'annotation class C(vararg val a: Int, vararg val b: Int)',
])('rejects multiple constructor varargs in %s', (decl) => {
  expect(executeProgram('kotlin', `${decl}\nfun main() {}`)).toMatchObject({ kind: 'compileError' });
});

test('checks for a Kotlin constructor delegation cycle after overload resolution', () => {
  const source = `class C {
    constructor(x: Int) : this(x) { println("int") }
    constructor(x: Number) { println("number") }
}
fun main() { C(1) }`;
  expect(executeProgram('kotlin', source)).toMatchObject({ kind: 'compileError' });
  expect(executeProgram('kotlin', source.replace('this(x)', 'this(x as Number)'))).toMatchObject({
    kind: 'executed',
    stdout: 'number\nint\n',
  });
});

test('preserves valid Kotlin enum and sealed constructor visibility and rejects illegal access', () => {
  const valid = `sealed class S private constructor() { class Leaf : S() }
sealed class WithSecondary { private constructor(x: Int); class Leaf : WithSecondary(1) }
enum class E private constructor() { A }
enum class WithEnumSecondary { A; private constructor() }
fun main() {
    println(S.Leaf() is S && WithSecondary.Leaf() is WithSecondary)
    println(E.A.name + WithEnumSecondary.A.name)
}`;
  expect(executeProgram('kotlin', valid)).toMatchObject({ kind: 'executed', stdout: 'true\nAA\n' });
  for (const declaration of [
    'sealed class A private constructor()\nclass B : A()',
    'sealed class A { private constructor(x: Int) }\nclass B : A(1)',
    'sealed class A internal constructor()',
    'enum class A internal constructor() { First }',
    'enum class A { First; public constructor() }',
  ]) {
    expect(executeProgram('kotlin', `${declaration}\nfun main() {}`)).toMatchObject({ kind: 'compileError' });
  }
});

test.each(['noinline', 'crossinline'])('rejects %s on a secondary constructor parameter', (modifier) => {
  const source = `class C { constructor(${modifier} action: () -> Unit) { action() } }
fun main() { C { println("ran") } }`;
  expect(executeProgram('kotlin', source)).toMatchObject({ kind: 'compileError' });
});

test.each([
  'println(value); value = n',
  'if (n < 0) return; value = n',
  'run { if (n < 0) return }; value = n',
  'try { if (n < 0) return; value = n } finally { println(n) }',
])('checks Kotlin secondary constructor initialization along %s', (body) => {
  const source = `class Item { val value: Int; constructor(n: Int) { ${body} } }
fun main() { println(Item(1).value) }`;
  expect(executeProgram('kotlin', source)).toMatchObject({ kind: 'compileError' });
});

test('keeps Kotlin secondary constructor assignments across returns and finally blocks', () => {
  const source = `class Value {
    val early: Int
    val late: Int
    init { early = 1 }
    constructor(n: Int) {
        try { if (n < 0) return }
        finally { late = early + n }
    }
    constructor(flag: Boolean) : this(1) { if (flag) return }
}
class Last {
    val value: Int
    constructor(n: Int) {
        try { value = n }
        finally { return }
    }
}
fun main() { println(listOf(Value(-1).late, Value(2).late, Value(true).late, Last(4).value)) }`;
  expect(executeProgram('kotlin', source)).toMatchObject({ kind: 'executed', stdout: '[0, 3, 2, 4]\n' });
});

test('binds a free Kotlin property reference to a visible declaration behind a hidden member', () => {
  const source = `var name = "top"
class Sample {
    @Deprecated("old", level = DeprecationLevel.HIDDEN) val name = 42
    fun run() { println(::name.get()); ::name.set("changed") }
}
fun main() { Sample().run(); println(name) }`;
  expect(executeProgram('kotlin', source)).toMatchObject({
    kind: 'executed',
    stdout: 'top\nchanged\n',
    uncaughtException: undefined,
  });
});

test('binds references to members of objects and companion objects', () => {
  const source = `object Util { fun sq(x: Int) = x * x }
class A {
    companion object { fun parse(s: String) = s.toInt() * 2 }
    fun all(xs: List<String>) = xs.map(::parse)
}
fun main() { println(listOf(listOf(1, 2).map(Util::sq), A().all(listOf("1")), listOf("3").map(A::parse))) }`;
  expect(executeProgram('kotlin', source)).toMatchObject({ kind: 'executed', stdout: '[[1, 4], [2], [6]]\n' });
});

test('lets the last expression of a suspending lambda see its earlier declarations', () => {
  const source = `suspend fun d(x: Int) = x * 2
suspend fun main() { println(listOf(1).map { val y = it + 1; d(y) } + mapOf(1 to 2).map { (k, v) -> d(k) + v }) }`;
  expect(executeProgram('kotlin', source)).toMatchObject({ kind: 'executed', stdout: '[4, 4]\n' });
});

test('reads the enum of a reified type parameter for enumValues and enumValueOf', () => {
  const source = `inline fun <reified T : Enum<T>> names() = enumValues<T>().joinToString { it.name }
inline fun <reified T : Enum<T>> parse(s: String): T = enumValueOf<T>(s)
enum class E { X, Y }
fun main() { println(names<E>() + " " + parse<E>("Y")) }`;
  expect(executeProgram('kotlin', source)).toMatchObject({ kind: 'executed', stdout: 'X, Y Y\n' });
});

test('searches outer Kotlin local function levels when nearer overloads do not apply', () => {
  const source = `fun main() {
    fun describe(x: Number) = "outer $x"
    fun Int.tag(x: Int) = "outer-tag \${this + x}"
    run {
        fun describe(x: String) = "inner $x"
        fun Int.tag(x: String) = "inner-tag $x"
        println(listOf(describe(1), describe("a"), 2.tag(3), 4.tag("b")))
    }
    run {
        fun describe(x: Any) = "nearer $x"
        println(describe(2))
    }
}`;
  expect(executeProgram('kotlin', source)).toMatchObject({
    kind: 'executed',
    stdout: '[outer 1, inner a, outer-tag 5, inner-tag b]\nnearer 2\n',
  });
});

test('selects Kotlin functions sharing an imported inner class name when its owner is unavailable', () => {
  const source = `import Outer.Inner
class Outer(val tag: String) {
    inner class Inner { fun read() = tag }
}
fun Inner(x: Int) = "package $x"
fun main() {
    println(Inner(1))
    fun Inner(x: Int) = "local $x"
    println(Inner(2))
    println(with(Outer("instance")) { Inner().read() })
}`;
  expect(executeProgram('kotlin', source)).toMatchObject({
    kind: 'executed',
    stdout: 'package 1\nlocal 2\ninstance\n',
  });
});

test.each(['inner class Leaf : Base()', 'fun leaf() = object : Base() {}'])(
  'reports Kotlin inner class inheritance as unavailable in %s',
  (declaration) => {
    const source = `class Owner(val n: Int) {
    open inner class Base { fun value() = n }
    ${declaration}
}
fun main() {}`;
    expect(executeProgram('kotlin', source)).toMatchObject({
      kind: 'compileError',
      diagnostics: [{ message: 'inner クラスの継承は、この採点環境では使えません。' }],
    });
  }
);

test('compares explicitly called Kotlin inner constructors with member functions and extensions', () => {
  const source = `class A {
    inner class Item(val n: Int)
    fun Item(n: Number) = "member " + n
}
class B {
    inner class Item(val n: Number)
}
fun B.Item(n: Int) = "extension " + n
fun B.Item(n: String) = "extension " + n
fun B?.Item(n: CharSequence) = "nullable " + n
fun fallback(b: B?) = b.Item("nullable")
fun main() {
    println(A().Item(3).n)
    println(A().Item(2.5))
    println(B().Item(7).n)
    println(B().Item("hi"))
    println(fallback(null))
}`;
  expect(executeProgram('kotlin', source)).toMatchObject({
    kind: 'executed',
    stdout: '3\nmember 2.5\n7\nextension hi\nnullable nullable\n',
  });
});

test('resolves Kotlin enum entry and property imports at the same priority', () => {
  const source = `import Color.RED
import Color.RED as selected
enum class Color { RED }
val RED = "top-level"
val selected = "name"
fun main() {
    println(RED)
    println(selected)
    val RED = "local"
    println(RED)
}`;
  expect(executeProgram('kotlin', source)).toMatchObject({ kind: 'executed', stdout: 'RED\nRED\nlocal\n' });
  const ambiguous = `import Color.RED
import Palette.RED
enum class Color { RED }
object Palette { val RED = "palette" }
fun main() { println(RED) }`;
  expect(executeProgram('kotlin', ambiguous)).toMatchObject({ kind: 'compileError' });
});

test('reads enum entries imported under an alias', () => {
  const source = `package demo
import demo.Color.GREEN as G
enum class Color { RED, GREEN }
fun main() { println(listOf(G, G == Color.GREEN)) }`;
  expect(executeProgram('kotlin', source)).toMatchObject({ kind: 'executed', stdout: '[GREEN, true]\n' });
});

test('searches UTF-16 offsets according to the compiled Kotlin/JVM regex', () => {
  const source = `fun main() {
    val input = "🙂🙂"
    for (pattern in listOf("(?<!.)", "(?<!.)|$", "(?<![a-z])", "(?<![^a-z])")) {
        println(Regex(pattern).findAll(input).map { it.range.first }.toList())
    }
    println(Regex("(?<!.)").replace(input, "#").map { it.code })
}`;
  expect(executeProgram('kotlin', source)).toMatchObject({
    kind: 'executed',
    stdout: '[0, 1, 3]\n[0, 1, 3, 4]\n[0, 1, 2, 3, 4]\n[0, 1]\n[35, 55357, 35, 56898, 55357, 35, 56898]\n',
  });
});

test('reads regex groups by name, as Kotlin/JVM does', () => {
  const source = `fun main() {
    val m = Regex("(?<year>\\\\d{4})-(\\\\d{2})").find("on 2024-05")!!
    println(m.groups["year"]?.value)
    println(m.groups.get("year")?.range)
    println(runCatching { m.groups["month"] }.exceptionOrNull())
}`;
  expect(executeProgram('kotlin', source)).toMatchObject({
    kind: 'executed',
    stdout: '2024\n3..6\njava.lang.IllegalArgumentException: No group with name <month>\n',
  });
});

/**
 * The forms a call takes, each of which chooses its receivers, its target, and whether it suspends on its own path:
 * the declarations, with `S` where `suspend` goes, and a call of them that gives 42.
 */
const CALL_FORMS: [string, string, string][] = [
  ['a function', 'S fun f(x: Int): Int = x + 1', 'f(41)'],
  ['a member', 'class C { S fun f(x: Int): Int = x + 1 }', 'C().f(41)'],
  ['a member extension', 'class C { S fun Int.f(): Int = this + 1 }', 'with(C()) { 41.f() }'],
  [
    'a member through super',
    'open class A { open S fun f(x: Int): Int = x }\nclass B : A() { override S fun f(x: Int): Int = super.f(x) + 1 }',
    'B().f(41)',
  ],
  ['an invoke operator', 'class C { S operator fun invoke(x: Int): Int = x + 1 }', 'C().let { c -> c(41) }'],
  ['an extension invoke operator', 'class C\nS operator fun C.invoke(x: Int): Int = x + 1', 'C().let { c -> c(41) }'],
];

test.each(
  CALL_FORMS.flatMap(([form, declarations, call]) =>
    ['', 'suspend '].flatMap((modifier) =>
      [false, true].map((isLocal) => [form, modifier, isLocal, declarations.replaceAll('S ', modifier), call] as const)
    )
  )
)('calls %s %sdeclared locally: %s', (_form, modifier, isLocal, declarations, call) => {
  const source = isLocal
    ? `${modifier}fun main() {
    var g: ${modifier}() -> Int = { 0 }
    run {
        ${declarations.replaceAll('\n', '\n        ')}
        g = { ${call} }
    }
    println(g())
}`
    : `${declarations}
${modifier}fun main() { println(${call}) }`;
  expect(executeProgram('kotlin', source)).toMatchObject({ kind: 'executed', stdout: '42\n' });
});

test('calls suspend functions through super, but not member extensions, which super cannot receive', () => {
  const source = `open class A {
    open suspend fun f(x: Int): Int = x
    open fun g(): Int = 1
    open fun Int.g(): Int = this + 1
}
class B : A() {
    override suspend fun f(x: Int): Int = super.f(x) * 2
    fun h(): Int = with(10) { super.g() }
}
suspend fun main() { println(B().f(5)); println(B().h()) }`;
  expect(executeProgram('kotlin', source)).toMatchObject({ kind: 'executed', stdout: '10\n1\n' });
  const extension = `open class A { open fun Int.f(): Int = this }
class B : A() { override fun Int.f(): Int = super.f() + 1 }
fun main() { with(B()) { println(41.f()) } }`;
  expect(executeProgram('kotlin', extension).kind).toBe('compileError');
});

test('calls suspend member extensions, dispatching on the value of their class', () => {
  const source = `open class A { open suspend fun Int.tag(): String = "A$this" }
class C : A() { override suspend fun Int.tag(): String = "C$this" }
suspend fun main() {
    with(A()) { println(1.tag()) }
    with(C() as A) { println(listOf(2, 3).map { it.tag() }) }
}`;
  expect(executeProgram('kotlin', source)).toMatchObject({ kind: 'executed', stdout: 'A1\n[C2, C3]\n' });
});

test('dispatches member extensions on the owning instance when both receivers inherit the declaration', () => {
  const source = `open class Node : Ops()
open class Ops {
    open fun Node.tag(n: Int = 2): String = "base$n"
    open suspend fun Node.suspendTag(): String = "base"
}
class Derived : Ops() {
    override fun Node.tag(n: Int): String = "derived$n"
    override suspend fun Node.suspendTag(): String = "derived"
}
suspend fun main() {
    val ops: Ops = Derived()
    with(ops) {
        println(Node().tag())
        println(Node().suspendTag())
    }
}`;
  expect(executeProgram('kotlin', source)).toMatchObject({ kind: 'executed', stdout: 'derived2\nderived\n' });
});

test('applies JVM annotation rules to their resolved declarations', () => {
  const valid = `import kotlin.jvm.JvmInline as Inline
annotation class JvmStatic
annotation class JvmInline
@JvmStatic fun greet() = "ok"
@JvmInline class Ordinary
@Inline value class Index(val value: Int)
fun main() { println(greet()); println(Index(42)) }`;
  expect(executeProgram('kotlin', valid)).toMatchObject({ kind: 'executed', stdout: 'ok\nIndex(value=42)\n' });
  for (const invalid of [
    'import kotlin.jvm.JvmStatic as Static\n@Static fun greet() = "ok"\nfun main() {}',
    'annotation class JvmInline\n@JvmInline value class Index(val value: Int)\nfun main() {}',
    'import kotlin.jvm.JvmInline as Inline\n@Inline class Ordinary\nfun main() {}',
  ]) {
    expect(executeProgram('kotlin', invalid)).toMatchObject({ kind: 'compileError' });
  }
});

test('resolves annotation metadata and its enum entries including imported aliases', () => {
  const valid = `import kotlin.annotation.Target as Targets
import kotlin.annotation.AnnotationTarget.FUNCTION as F
import kotlin.annotation.Repeatable as Repeated
import kotlin.RequiresOptIn.Level.WARNING as W
@Targets(F)
@Repeated
annotation class Mark(val n: Int)
@RequiresOptIn(level = W) annotation class Warning
@Warning fun value() = 42
@Mark(1) @Mark(2) fun main() { println(value()) }`;
  expect(executeProgram('kotlin', valid)).toMatchObject({ kind: 'executed', stdout: '42\n' });
  const custom = `annotation class Repeatable
annotation class RequiresOptIn
@Repeatable annotation class Mark(val n: Int)
@RequiresOptIn annotation class Ordinary
@Ordinary fun value() = 42
@Mark(1) fun main() { println(value()) }`;
  expect(executeProgram('kotlin', custom)).toMatchObject({ kind: 'executed', stdout: '42\n' });
  expect(executeProgram('kotlin', custom.replace('@Mark(1) fun main', '@Mark(1) @Mark(2) fun main'))).toMatchObject({
    kind: 'compileError',
  });
  const deprecated = `import kotlin.DeprecationLevel.ERROR as E
@Deprecated("Use a replacement", level = E) fun obsolete() = 1
fun main() { println(obsolete()) }`;
  expect(executeProgram('kotlin', deprecated)).toMatchObject({ kind: 'compileError' });
});

test('infers comparator callback types from later arguments of overloaded calls', () => {
  const source = `fun main() {
    println(sortedSetOf(compareByDescending { it.length }, "aa", "b", "ccc"))
    println(sortedMapOf(compareBy { it.length }, "bb" to 2, "a" to 1))
}`;
  expect(executeProgram('kotlin', source)).toMatchObject({ kind: 'executed', stdout: '[ccc, aa, b]\n{a=1, bb=2}\n' });
});

test('rejects Kotlin value classes that capture an enclosing instance', () => {
  const source = `class Outer { inner class Item(val name: String) }
fun main() { println(Outer().Item("x").name) }`;
  expect(executeProgram('kotlin', source)).toMatchObject({ kind: 'executed', stdout: 'x\n' });
  for (const modifiers of ['@JvmInline inner value', 'inner inline']) {
    expect(executeProgram('kotlin', source.replace('inner class', `${modifiers} class`))).toMatchObject({
      kind: 'compileError',
    });
  }
});

test('accepts Kotlin legacy inline classes as value classes', () => {
  const source = `inline class Measure(val number: Int)
fun main() { println(Measure(1)); println(Measure(1) == Measure(1)) }`;
  expect(executeProgram('kotlin', source)).toMatchObject({ kind: 'executed', stdout: 'Measure(number=1)\ntrue\n' });
});

test('accepts open as a redundant modifier on abstract declarations', () => {
  const source = `abstract open class Base { abstract open fun result(): Int }
class Derived : Base() { override fun result(): Int = 1 }
fun main() { println(Derived().result()) }`;
  expect(executeProgram('kotlin', source)).toMatchObject({ kind: 'executed', stdout: '1\n' });
});

test('restricts annotation member types at declaration', () => {
  for (const type of ['List<Int>', 'Int?', 'Any', 'Number', 'Array<Int>', 'Array<String?>', 'Array<out String>']) {
    const source = `annotation class Example(val member: ${type})\nfun main() { println(1) }`;
    expect(executeProgram('kotlin', source)).toMatchObject({ kind: 'compileError' });
  }
  const valid = `import kotlin.reflect.KClass
enum class Color { RED }
annotation class Valid(val names: Array<String>, val n: IntArray, val keys: Array<KClass<*>>, val color: Color)
fun main() { println(1) }`;
  expect(executeProgram('kotlin', valid)).toMatchObject({ kind: 'executed', stdout: '1\n' });
});

test('reports member extension properties as unavailable at their declaration', () => {
  const source = `class Node(val label: String)
class Impl(val prefix: String) {
    val Node.tag: String get() = prefix + label
    fun show(n: Node) = n.tag
}
fun main() { println(Impl("!").show(Node("ok"))) }`;
  expect(executeProgram('kotlin', source)).toMatchObject({
    kind: 'compileError',
    diagnostics: [{ row: 2, message: 'クラスの中での拡張プロパティの宣言は、この採点環境では使えません。' }],
  });
});

test('initializes imported Kotlin extension owners in evaluation order across safe and suspend calls', () => {
  const source = `import Config.describe
import SafeConfig.safe
import AsyncConfig.describeAsync

object Config {
    init { print("init ") }
    val suffix = "!"
    fun String.describe(tail: String) = this + suffix + tail
}
object SafeConfig {
    init { print("safe-init ") }
    fun String.safe(tail: String) = this + tail
}
object AsyncConfig {
    init { print("async-init ") }
    val suffix = "?"
    fun String.describeAsync(tail: String) = this + suffix + tail
}
fun receiver(): String { print("receiver "); return "hello" }
fun nullableReceiver(present: Boolean): String? { print("nullable "); return if (present) "safe" else null }
fun argument(): String { print("argument "); return "world" }
suspend fun asyncArgument(): String = argument()
suspend fun main() {
    println(receiver().describe(argument()))
    println(nullableReceiver(false)?.safe(argument()))
    println(nullableReceiver(true)?.safe(argument()))
    println(receiver().describeAsync(asyncArgument()))
}`;
  expect(executeProgram('kotlin', source)).toMatchObject({
    kind: 'executed',
    stdout:
      'init receiver argument hello!world\nnullable null\nnullable safe-init argument safeworld\nasync-init receiver argument hello?world\n',
  });
});

test('calls companion member extensions from the class and its nested scopes', () => {
  const source = `class Example {
    companion object {
        private val factor = 4
        fun Int.scale(): Int = this * factor
        fun base(): Int = factor
    }
    class Nested { fun compute(): Int = 3.scale() }
    fun compute(): Int = 2.scale() + base()
}
fun main() { println(listOf(Example().compute(), Example.Nested().compute(), with(Example) { 5.scale() })) }`;
  expect(executeProgram('kotlin', source)).toMatchObject({ kind: 'executed', stdout: '[12, 12, 20]\n' });
});

test('follows the owning inner instance to outer receivers in member extensions', () => {
  const source = `class Outer(val factor: Int) {
    inner class Middle(val add: Int) {
        inner class Inner {
            fun Int.scale(): Int = this * factor + add
            fun Int.reader(): () -> Int = { this@reader * this@Outer.factor + this@Middle.add }
            fun compute(): List<Int> = listOf(5.scale(), 5.reader()())
        }
    }
}
fun main() { println(Outer(3).Middle(2).Inner().compute()) }`;
  expect(executeProgram('kotlin', source)).toMatchObject({ kind: 'executed', stdout: '[17, 17]\n' });
});

test('forwards regular and suspend member extensions through an interface delegate', () => {
  const source = `class Node(val label: String)
interface View {
    fun Node.read(): String
    suspend fun Node.readSuspend(): String
}
class Impl(val prefix: String) : View {
    override fun Node.read(): String = prefix + label
    override suspend fun Node.readSuspend(): String = label + prefix
}
class Delegator(view: View) : View by view
suspend fun main() {
    val view: View = Delegator(Delegator(Impl("!")))
    with(view) { println(listOf(Node("ok").read(), Node("ok").readSuspend())) }
}`;
  expect(executeProgram('kotlin', source)).toMatchObject({ kind: 'executed', stdout: '[!ok, ok!]\n' });
});

test.each(['iterator', 'hasNext', 'next'])('requires operator %s in ordinary and suspending for loops', (missing) => {
  const types = `class Items { operator fun iterator(): Cursor = Cursor() }
class Cursor {
    private var remaining = 1
    operator fun hasNext(): Boolean = remaining > 0
    operator fun next(): Int = remaining--
}`;
  for (const main of [
    'fun main() { for (x in Items()) println(x) }',
    'suspend fun work() {}\nsuspend fun main() { for (x in Items()) { work(); println(x) } }',
  ]) {
    expect(executeProgram('kotlin', `${types}\n${main}`)).toMatchObject({ kind: 'executed', stdout: '1\n' });
    const missingOperator = types.replace(`operator fun ${missing}(`, `fun ${missing}(`);
    expect(executeProgram('kotlin', `${missingOperator}\n${main}`)).toMatchObject({ kind: 'compileError' });
  }
});

test('releases a suspend delegate provider after installing the delegate', () => {
  const source = `import kotlin.reflect.KProperty
class Provider(private val turtle: Turtle) {
    operator fun provideDelegate(owner: Any?, property: KProperty<*>): Delegate {
        println(turtle.canMoveForward())
        return Delegate()
    }
}
class Delegate {
    operator fun getValue(owner: Any?, property: KProperty<*>) = 7
}
suspend fun provider() = Provider(Turtle(0, 1))
suspend fun main() {
    val value by provider()
    val probe = Turtle(0, 0)
    println(probe.canMoveForward())
    println(value)
}`;
  const result = executeProgram('kotlin', source);
  expect(result).toMatchObject({ kind: 'executed', stdout: 'true\ntrue\n7\n' });
  if (result.kind === 'executed') expect(result.finalTurtles).toHaveLength(1);
});

test('restores local captures for delegated Kotlin property accessors', () => {
  const source = `import kotlin.reflect.KProperty
class Provider
fun main() {
    var local = "hello"
    operator fun Provider.getValue(owner: Any?, property: KProperty<*>) = local
    operator fun Provider.setValue(owner: Any?, property: KProperty<*>, value: String) { local = value }
    class Holder { var value by Provider() }
    val holder = Holder()
    println(holder.value)
    holder.value = "goodbye"
    println(local)
}`;
  expect(executeProgram('kotlin', source)).toMatchObject({ kind: 'executed', stdout: 'hello\ngoodbye\n' });
});

test('accepts suspend Kotlin callbacks with nullable generic receivers', () => {
  const source = `suspend fun run(block: suspend List<Int>?.() -> Int): Int = block(null) + block(listOf(1, 2))
suspend fun value() = 7
suspend fun main() { println(run { this?.size ?: value() }) }`;
  expect(executeProgram('kotlin', source)).toMatchObject({ kind: 'executed', stdout: '9\n' });
});

test.each(['', 'suspend '])('keeps the dispatch receiver in %smember extension defaults', (modifier) => {
  const source = `open class Base(val suffix: String) {
    open ${modifier}fun String.extend(prefix: String, tail: String = prefix + suffix): String = this + tail
    ${modifier}fun run(): String = "a".extend("b")
}
class Child : Base("c") {
    override ${modifier}fun String.extend(prefix: String, tail: String): String = this + tail + "d"
}
${modifier}fun main() { println(Child().run()) }`;
  expect(executeProgram('kotlin', source)).toMatchObject({ kind: 'executed', stdout: 'abcd\n' });
});

test('evaluates the container before the element in suspend membership tests', () => {
  const source = `var needle = 1
fun element(): Int { println("element $needle"); return needle }
suspend fun container(): List<Int> { println("container"); needle = 2; return listOf(2) }
suspend fun main() {
    println(element() in container())
    needle = 1
    println(element() !in container())
}`;
  expect(executeProgram('kotlin', source)).toMatchObject({
    kind: 'executed',
    stdout: 'container\nelement 2\ntrue\ncontainer\nelement 2\nfalse\n',
  });
});

test('smart-casts Kotlin receivers after safe conditions with suspending arguments', () => {
  const source = `class Box(val n: Int) {
    fun valid(i: Int) = i > 0
    fun text(i: Int): String? = if (i > 0) "yes" else null
}
suspend fun one() = 1
suspend fun show(box: Box?) {
    if (box?.valid(one()) == true) println(box.n)
    if (box?.text(one()) != null) println(box.n + 1)
    if (box?.valid(one()) != true) return
    println(box.n + 2)
}
suspend fun main() { show(Box(7)); show(null) }`;
  expect(executeProgram('kotlin', source)).toMatchObject({ kind: 'executed', stdout: '7\n8\n9\n' });
});

test('uses the implicit Kotlin Unit for suspend branches ending in declarations', () => {
  const source = `data class Unit(val name: String)
suspend fun ready() = true
suspend fun main() {
    val result = if (ready()) { val left = Unit("left") } else { val right = Unit("right") }
    println(result)
}`;
  expect(executeProgram('kotlin', source)).toMatchObject({ kind: 'executed', stdout: 'kotlin.Unit\n' });
});

test('looks up Kotlin callable references on the written receiver and dispatches overrides', () => {
  const source = `open class Base {
    fun pick(n: Number) = "base"
    open fun render(n: Number) = "base render"
}
class Child : Base() {
    fun pick(n: Int) = "child"
    override fun render(n: Number) = "override"
    fun render(n: Int) = "unrelated overload"
}
open class Box<T>(val value: T) { fun read(n: Int): T = value }
class TextBox : Box<String>("generic")
fun main() {
    val ref: (Child, Int) -> String = Base::pick
    val virtual: (Child, Int) -> String = Base::render
    val generic: (TextBox, Int) -> String = Box<String>::read
    println(ref(Child(), 1))
    println(virtual(Child(), 1))
    println(generic(TextBox(), 1))
}`;
  expect(executeProgram('kotlin', source)).toMatchObject({ kind: 'executed', stdout: 'base\noverride\ngeneric\n' });
});

test('captures a bound callable reference before a later argument suspends', () => {
  const source = `class Holder(val n: String) {
    fun get(): String = n
    fun get(i: Int): String = n + i
}
var current = Holder("old")
fun holder(): Holder { print("receiver "); return current }
suspend fun change(): Int { print("change "); current = Holder("new"); return 0 }
suspend fun latest(): Holder = current
fun call(f: () -> String, i: Int) { println(f()) }
suspend fun main() {
    call((holder()::get), change())
    call(latest()::get, 0)
}`;
  expect(executeProgram('kotlin', source)).toMatchObject({ kind: 'executed', stdout: 'receiver change old\nnew\n' });
});

test('preserves class and package qualifiers across suspending arguments', () => {
  const source = `enum class Color { RED, GREEN }
class Outer { class Nested(val n: Int); companion object }
suspend fun SequenceScope<Int>.id(x: Int): Int { yield(x); return x }
fun main() {
    println(sequence<Int> {
        yield(Color.valueOf(if (id(1) == 1) "RED" else "GREEN").ordinal)
        yield(kotlin.math.max(1, id(2)))
        yield(Outer.Nested(id(3)).n)
    }.toList())
}`;
  expect(executeProgram('kotlin', source)).toMatchObject({ kind: 'executed', stdout: '[1, 0, 2, 2, 3, 3]\n' });
});

test('infers the value type of suspending Kotlin property and indexed assignments', () => {
  const source = `class Box(var words: List<String> = listOf("word"))
class Store {
    operator fun set(index: Int, value: List<String>) { println("set " + index + ": " + value) }
}
suspend fun <T> cleared(): List<T> { println("clear"); return emptyList() }
fun box(value: Box?): Box? { println("box"); return value }
fun store(): Store { println("store"); return Store() }
suspend fun index(): Int { println("index"); return 3 }
suspend fun main() {
    val value = Box()
    value.words = cleared()
    println(value.words)
    box(null)?.words = cleared()
    box(value)?.words = cleared()
    store()[index()] = cleared()
}`;
  expect(executeProgram('kotlin', source)).toMatchObject({
    kind: 'executed',
    stdout: 'clear\n[]\nbox\nbox\nclear\nstore\nindex\nclear\nset 3: []\n',
  });
});

test('keeps Kotlin package qualifiers in direct and compound suspending assignments', () => {
  const source = `package lesson.unit.exercise
var count = 0
suspend fun one() = 1
suspend fun main() {
    lesson.unit.exercise.count = one()
    println(count)
    lesson.unit.exercise.count += one()
    println(count)
}`;
  expect(executeProgram('kotlin', source)).toMatchObject({ kind: 'executed', stdout: '1\n2\n' });
});

test('resolves Kotlin indexed writes from their actual operands and computed values', () => {
  const source = `class Sink {
    operator fun set(index: Int, value: String) { println("text " + value) }
    operator fun set(index: Int, value: Int) { println("int " + value) }
}
class Totals {
    operator fun get(index: Long): Int { println("get " + index); return 1 }
    operator fun set(index: Long, value: Long) { println("long " + value) }
    operator fun set(index: Long, value: Int) { println("int " + value) }
}
class Keyed {
    operator fun get(index: List<Int>): Int { println("key get"); return 1 }
    operator fun set(index: List<Int>, value: String) { println("key data " + value) }
    operator fun set(index: List<Int>, value: Int) { println("key int " + value) }
}
suspend fun <T> keys(): List<T> { println("index"); return emptyList() }
suspend fun word(): String { println("operand"); return "world" }
suspend fun amount(): Long { println("operand long"); return 2L }
fun sink(): Sink { println("receiver"); return Sink() }
suspend fun main() {
    val data = Sink()
    data[0] = "hello"
    data[1] = 3
    sink()[0] = word()
    val totals = Totals()
    totals[0] += amount()
    totals[1] += 3
    Keyed()[keys()] = word()
    Keyed()[keys()] += 2
}`;
  expect(executeProgram('kotlin', source)).toMatchObject({
    kind: 'executed',
    stdout:
      'text hello\nint 3\nreceiver\noperand\ntext world\nget 0\noperand long\nlong 3\nget 1\nint 4\n' +
      'index\noperand\nkey data world\nindex\nkey get\nkey int 3\n',
  });
});

test('finishes Kotlin operators and getters before later suspending arguments', () => {
  const source = `class Score {
    operator fun plus(points: Int): Int { println("add"); return points }
}
class Box {
    val points: Int get() { println("get"); return 1 }
}
suspend fun first(): Int { println("first"); return 1 }
suspend fun box(): Box { println("box"); return Box() }
suspend fun second(): Int { println("second"); return 2 }
fun show(a: Int, b: Int) { println(a + b) }
suspend fun main() {
    show(Score() + first(), second())
    show(box().points, second())
}`;
  expect(executeProgram('kotlin', source)).toMatchObject({
    kind: 'executed',
    stdout: 'first\nadd\nsecond\n3\nbox\nget\nsecond\n3\n',
  });
});

test('infers Kotlin index arguments before suspending reads', () => {
  const source = `class Store {
    operator fun get(key: List<Int>, position: Long): Int { println("get " + position); return 42 }
}
class Generic {
    operator fun <T> get(key: List<T>): T? = key.firstOrNull()
}
suspend fun <T> key(): List<T> { println("key"); return emptyList() }
fun store(): Store { println("store"); return Store() }
suspend fun main() {
    val labels = mapOf(emptyList<Int>() to "found")
    println(labels[key()])
    println(store()[key(), 2])
    val item: String? = Generic()[key()]
    println(item)
}`;
  expect(executeProgram('kotlin', source)).toMatchObject({
    kind: 'executed',
    stdout: 'key\nfound\nstore\nkey\nget 2\n42\nkey\nnull\n',
  });
});

test('rejects suspend calls in local Kotlin default parameters before invocation', () => {
  const source = `suspend fun loaded(): String = "loaded"
suspend fun main() {
    suspend fun use(value: String = loaded()) { println(value) }
    use()
}`;
  for (const program of [source, source.replace('    use()', '    use("explicit")')]) {
    expect(executeProgram('kotlin', program)).toMatchObject({
      kind: 'compileError',
      diagnostics: [expect.objectContaining({ message: expect.stringContaining('suspend 関数 loaded') })],
    });
  }
  const valid = source.replace('value: String = loaded()', 'value: String = "default"');
  expect(executeProgram('kotlin', valid)).toMatchObject({ kind: 'executed', stdout: 'default\n' });
});

test('propagates Kotlin assignments made before cleanup throws on abrupt paths', () => {
  for (const completion of ['return', 'error("body")', 'println("body")']) {
    const source = `fun run(flag: Boolean) {
    val value: Int
    try {
        if (flag) { try { ${completion} } finally { value = 1; error("cleanup") } }
    } catch (exception: IllegalStateException) {
        value = 2
        println(value)
    }
}
fun main() { run(true) }`;
    expect(executeProgram('kotlin', source)).toMatchObject({
      kind: 'compileError',
      diagnostics: [expect.objectContaining({ message: expect.stringContaining('value には、再び代入できません') })],
    });
  }
});

test('infers Kotlin compound operator arguments across suspension', () => {
  const source = `suspend fun <T> cleared(): List<T> {
    println("operand")
    return emptyList()
}
class Mutating {
    operator fun plusAssign(items: List<String>) { println("mutate \${items.size}") }
}
class Replaced(val size: Int) {
    operator fun plus(items: List<String>) = Replaced(size + items.size)
}
class Callback {
    operator fun plusAssign(function: (String) -> String) { println(function("it")) }
}
class Target {
    val bucket: Mutating get() {
        println("getter")
        return Mutating()
    }
}
suspend fun receiver(): Target {
    println("receiver")
    return Target()
}
suspend fun yes(): Boolean {
    println("choose callback")
    return true
}
suspend fun main() {
    val words = mutableListOf("one")
    words += cleared()
    println(words)
    receiver().bucket += cleared()
    var stored = Replaced(3)
    stored += cleared()
    println(stored.size)
    val callback = Callback()
    callback += if (yes()) ({ it + " works" }) else ({ it + " fails" })
}`;
  expect(executeProgram('kotlin', source)).toMatchObject({
    kind: 'executed',
    stdout: 'operand\n[one]\nreceiver\ngetter\noperand\nmutate 0\noperand\n3\nchoose callback\nit works\n',
  });
});

test('initializes a selected Kotlin companion before its suspending arguments', () => {
  const source = `class Names {
    class Tag private constructor() {
        companion object {
            init { println("receiver") }
            operator fun invoke(value: String): String { println("invoke"); return value }
        }
    }
    companion object { fun Tag(value: Any) = "outer: " + value }
}
suspend fun argument(fails: Boolean): String {
    println("argument")
    if (fails) error("bad")
    return "value"
}
suspend fun main() {
    try { println(Names.Tag(argument(false))) }
    catch (error: IllegalStateException) { println("caught") }
}`;
  expect(executeProgram('kotlin', source)).toMatchObject({
    kind: 'executed',
    stdout: 'receiver\nargument\ninvoke\nvalue\n',
  });
  expect(executeProgram('kotlin', source.replace('argument(false)', 'argument(true)'))).toMatchObject({
    kind: 'executed',
    stdout: 'receiver\nargument\ncaught\n',
  });
});

test('suspends a sequence builder inside the inline lambdas and branches its block runs', () => {
  const source = `fun main() {
    val filtered = sequence { listOf(1, 2, 3).filter { yield(it); it > 1 }.forEach { yield(it * 10) } }
    println(filtered.toList())
    val branches = iterator { for (i in 1..3) { val v = if (i % 2 == 0) { yield(i); i * 10 } else -i; yield(v) } }
    for (x in branches) print("$x ")
    println()
}`;
  expect(executeProgram('kotlin', source)).toMatchObject({
    kind: 'executed',
    stdout: '[1, 2, 3, 20, 30]\n-1 2 20 -3 \n',
  });
});

test.each([
  ['a local function', 'fun main() {\n  inline fun twice(b: () -> Int) = b() + b()\n  println(twice { 1 })\n}', false],
  [
    'a local class member',
    'fun main() {\n  class L { inline fun twice(b: () -> Int) = b() + b() }\n  println(L().twice { 1 })\n}',
    true,
  ],
])('accepts inline on %s only where kotlinc does', (_name, source, compiles) => {
  const expected = compiles
    ? { kind: 'executed', stdout: '2\n', uncaughtException: undefined }
    : { kind: 'compileError' };
  expect(executeProgram('kotlin', source)).toMatchObject(expected);
});

test('increments through a safe call and infers a fun interface from its lambda', () => {
  const source = `class C { var n = 1 }
fun interface Mapper<A, B> { fun map(a: A): B }
fun main() {
    var c: C? = C()
    println(c?.n++)
    println(++c?.n)
    c = null
    println(c?.n++)
    println(listOf(3, 1, 2).sortedWith(Comparator { a: Int, b: Int -> b - a }))
    println(Mapper { s: String -> s.length }.map("abc"))
}`;
  expect(executeProgram('kotlin', source)).toMatchObject({ kind: 'executed', stdout: '1\n3\nnull\n[3, 2, 1]\n3\n' });
  expect(executeProgram('kotlin', 'fun main() { println(Comparator { a, b -> 0 }) }')).toMatchObject({
    kind: 'compileError',
  });
});

test("fails a sequence builder's iterator after its block throws or is resumed from inside, as kotlinc does", () => {
  const source = `fun main() {
    val it = sequence { yield(1); throw IllegalStateException("boom") }.iterator()
    println(it.next())
    try { it.hasNext() } catch (e: Exception) { println(e) }
    try { it.hasNext() } catch (e: Exception) { println(e) }
    lateinit var inner: Iterator<Int>
    inner = iterator { yield(1); inner.hasNext() }
    inner.next()
    try { inner.next() } catch (e: Exception) { println(e) }
    println(sequence { println(yield(1)) }.toList())
}`;
  expect(executeProgram('kotlin', source)).toMatchObject({
    kind: 'executed',
    stdout:
      '1\njava.lang.IllegalStateException: boom\njava.lang.IllegalStateException: Iterator has failed.\n' +
      'java.lang.IllegalStateException: Iterator has failed.\nkotlin.Unit\n[1]\n',
  });
});

test('returns from the lambdas of repeat and forEach that suspend by their implicit labels', () => {
  const source = `fun main() {
    val s = sequence {
        repeat(4) { if (it == 1) return@repeat; if (it == 3) return@sequence; yield(it) }
        yield(99)
    }
    println(s.toList())
    println(sequence { listOf(1, 2, 3).forEach { if (it == 2) return@forEach; yield(it) } }.toList())
}`;
  expect(executeProgram('kotlin', source)).toMatchObject({ kind: 'executed', stdout: '[0, 2]\n[1, 3]\n' });
});

test.each(['::call.name', '::value.name', 'property.name'])(
  'reports callable name reflection %s as unavailable',
  (name) => {
    const source = `fun call() = 1
val value = 2
fun main() {
    val property: kotlin.reflect.KCallable<Int> = ::value
    println(${name})
}`;
    expect(executeProgram('kotlin', source)).toMatchObject({
      kind: 'compileError',
      diagnostics: [{ message: '呼び出し可能な参照の名前は、この採点環境では使えません。' }],
    });
  }
);

test.each(['listOf', 'arrayOf', 'sequenceOf'])('appends to the joinTo destination between %s transforms', (factory) => {
  const source = `fun main() {
    val buffer = StringBuilder()
    val result = ${factory}(1, 2).joinTo(buffer, prefix = "[", postfix = "]") { buffer.length.toString() }
    println(result === buffer)
    println(buffer)
    val partial = StringBuilder()
    try {
        ${factory}(1, 2).joinTo(partial, prefix = "[") { if (it == 2) error("stop") else it.toString() }
    } catch (e: IllegalStateException) {
        println(partial)
    }
}`;
  expect(executeProgram('kotlin', source)).toMatchObject({ kind: 'executed', stdout: 'true\n[1, 4]\n[1, \n' });
});

test('stops single and joinToString on infinite sequences where kotlinc does', () => {
  const source = `fun main() {
    val naturals = generateSequence(1) { it + 1 }
    try { naturals.single() } catch (e: Exception) { println(e) }
    println(naturals.joinToString(limit = 3))
}`;
  expect(executeProgram('kotlin', source)).toMatchObject({
    kind: 'executed',
    stdout: 'java.lang.IllegalArgumentException: Sequence has more than one element.\n1, 2, 3, ...\n',
  });
});

test('runs a sequence builder only as far as its consumer asks, suspending at each yield', () => {
  const source = `suspend fun SequenceScope<Int>.countTo(n: Int) { for (i in 1..n) yield(i) }
fun main() {
    val numbers = sequence {
        println("start")
        countTo(2)
        var n = 10
        while (true) yield(n++)
    }
    for (x in numbers.take(4)) println("got $x")
}`;
  expect(executeProgram('kotlin', source)).toMatchObject({
    kind: 'executed',
    stdout: 'start\ngot 1\ngot 2\ngot 10\ngot 11\n',
  });
});

test('supports Java platform nullability in virtual I/O for non-null and nullable uses', () => {
  const source = String.raw`import java.io.File
fun main() {
    val trimmed = File("a.txt").also { it.writeText("5\n") }.bufferedReader().readLine().trim()
    println(trimmed)
    println(File("d/e.txt").parentFile.mkdirs())
    File("d/e.txt").writeText("ok")
    val names = mutableListOf<String>()
    File(".").listFiles().forEach { names.add(it.name) }
    println(names.sorted())
    println(File("d").list().toList())
    println(generateSequence(File("d/e.txt")) { it.parentFile }.map { it.path }.toList())

    val reader = File("empty.txt").also { it.writeText("") }.bufferedReader()
    println(reader.readLine()?.trim())
    println(reader.readLine() ?: "eof")
    println(reader.readLine().orEmpty() + "|" + reader.readLine().isNullOrEmpty())
    println(reader.readLine().let { it == null })
    println(reader.readLine() + "!")
    println(File("a.txt").parent?.length)
    println(File("a.txt").parentFile?.mkdirs())
    println(File("missing").listFiles()?.size)
    println(File("missing").listFiles()?.forEach { println(it.name) })
    var anyLine: Any? = null
    anyLine = reader.readLine()
    println(anyLine ?: "eof")
    var anyList: Any? = null
    anyList = File("missing").list()
    println(anyList == null)
    var dir: File? = null
    dir = File("d2/e.txt").parentFile
    println(dir.mkdirs())
    dir = File("a.txt").parentFile
    println(dir?.mkdirs())
    reader.close()
}`;
  expect(executeProgram('kotlin', source)).toMatchObject({
    kind: 'executed',
    stdout:
      '5\ntrue\n[a.txt, d]\n[e.txt]\n[d/e.txt, d]\nnull\neof\n|true\ntrue\nnull!\nnull\nnull\nnull\nnull\neof\ntrue\ntrue\nnull\n',
  });
});

test('throws NullPointerException when a null platform value reaches a non-null use', () => {
  const source = String.raw`import java.io.File
fun takeNonNull(s: String) = s.length
fun <T : Any> requireBound(x: T): T = x
fun checkNpe(label: String, block: () -> Any?) {
    try {
        block()
        println("$label:ok")
    } catch (e: NullPointerException) {
        println("$label:npe")
    }
}
fun main() {
    val reader = File("empty.txt").also { it.writeText("") }.bufferedReader()
    checkNpe("member") { File("a.txt").parentFile.mkdirs() }
    checkNpe("prop") { File("a.txt").parentFile.name }
    checkNpe("extProp") { File("a.txt").parentFile.extension }
    checkNpe("toString") { reader.readLine().toString() }
    checkNpe("trim") { reader.readLine().trim() }
    checkNpe("forEach") { File("missing").listFiles().forEach { println(it.name) } }
    checkNpe("val") { val s: String = reader.readLine(); s }
    checkNpe("arg") { takeNonNull(reader.readLine()) }
    checkNpe("bound") { requireBound(reader.readLine()) }
    checkNpe("lambda") { val f: () -> String = { reader.readLine() }; f() }
    checkNpe("spread") { listOf(*File("missing").listFiles()) }
    checkNpe("classRef") { reader.readLine()::class }
    checkNpe("arrayAssign") { val files: Array<File> = File("missing").listFiles(); files }
    checkNpe("nullableVar") { var maybe: String? = null; maybe = reader.readLine(); maybe.length }
    reader.close()
}`;
  expect(executeProgram('kotlin', source)).toMatchObject({
    kind: 'executed',
    stdout:
      'member:npe\nprop:npe\nextProp:npe\ntoString:npe\ntrim:npe\nforEach:npe\nval:npe\narg:npe\nbound:npe\nlambda:npe\nspread:npe\nclassRef:npe\narrayAssign:npe\nnullableVar:npe\n',
  });
});

test('handles inference, smart casts, overloads, and Java library returns with platform nullability', () => {
  const source = String.raw`import java.io.File
fun pick(x: String) = "non-null:$x"
fun pick(x: Any?) = "nullable:$x"
fun <T> second(a: T, b: T) = b
fun main() {
    val reader = File("lines.txt").also { it.writeText("hi\n") }.bufferedReader()
    var line = reader.readLine()
    println(pick(line))
    if (line != null) {
        val narrowed = line
        println(narrowed.length)
    }
    line = null
    try {
        println(pick(line))
    } catch (e: NullPointerException) {
        println("pick:npe")
    }
    line = "fixed"
    println(line.uppercase())
    val fallback = if (false) reader.readLine() else "ok"
    println(fallback.uppercase())
    reader.close()

    val set = sortedSetOf(1, 3, 5)
    println(set.lower(3) + 1)
    println(set.lower(1)?.plus(1))
    try {
        println(set.lower(1) + 1)
    } catch (e: NullPointerException) {
        println("lower:npe")
    }
    val ordered = sortedSetOf(compareBy<Int> { it }, 1, 2)
    println(ordered.comparator().compare(1, 2))
    try {
        println(set.comparator().compare(1, 2))
    } catch (e: NullPointerException) {
        println("comparator:npe")
    }
    println(listOf(System.lineSeparator().length, Charsets.UTF_8.name().lowercase(), StringBuilder().append("ab").length))
    println(second(sortedSetOf(1L).first(), 5))
    println(second(sortedSetOf(1.toByte()).first(), 5))
    println(listOf(sortedSetOf(1L).first(), 0).contains(0L))
}`;
  expect(executeProgram('kotlin', source)).toMatchObject({
    kind: 'executed',
    stdout: 'non-null:hi\n2\npick:npe\nFIXED\nOK\n2\nnull\nlower:npe\n-1\ncomparator:npe\n[1, utf-8, 2]\n5\n5\ntrue\n',
  });
});

test('throws NoWhenBranchMatchedException for exhaustive when without else on null platform subjects', () => {
  const source = String.raw`enum class E { A, B }
sealed class S : Comparable<S> {
    override fun compareTo(other: S) = 0
    class X : S()
}
fun expectNoBranch(label: String, block: () -> Any?) {
    try {
        block()
        println("$label:ok")
    } catch (e: NoWhenBranchMatchedException) {
        println("$label:noBranch")
    }
}
fun main() {
    val e = sortedSetOf(E.A).higher(E.A)
    val s = sortedSetOf<S>(S.X()).higher(S.X())
    val b = sortedSetOf(true).higher(true)
    val i = sortedSetOf(1).higher(1)
    expectNoBranch("enumInt") { when (e) { E.A -> 1; E.B -> 2 } }
    expectNoBranch("enumStr") { when (e) { E.A -> "a"; E.B -> "b" }.length }
    expectNoBranch("enumStmt") { when (e) { E.A -> println("a"); E.B -> println("b") } }
    expectNoBranch("sealed") { when (s) { is S.X -> "x" } }
    expectNoBranch("bool") { when (b) { true -> 1; false -> 2 } }
    expectNoBranch("suspend") { sequence { when (e) { E.A -> yield(1); E.B -> yield(2) } }.toList() }
    println(when (e) { E.A -> 1; E.B -> 2; null -> 3 })
    println(when (e) { E.A -> 1; else -> 4 })
    when (i) { 1 -> println("unexpected") }
    println("done")
}`;
  expect(executeProgram('kotlin', source)).toMatchObject({
    kind: 'executed',
    stdout:
      'enumInt:noBranch\nenumStr:noBranch\nenumStmt:noBranch\nsealed:noBranch\nbool:noBranch\nsuspend:noBranch\n3\n4\ndone\n',
  });
});

test.each([
  [
    'explicitly nullable variable initialized from a platform return',
    `import java.io.File
fun main() {
    val line: String? = File("a.txt").bufferedReader().readLine()
    println(line.trim())
}`,
  ],
  [
    'branch merging a platform return with null',
    `import java.io.File
fun main() {
    val reader = File("a.txt").bufferedReader()
    val line = if (true) reader.readLine() else null
    println(line.trim())
}`,
  ],
  [
    'equality against a platform value without smart-casting a nullable operand',
    `import java.io.File
fun main() {
    val maybe: String? = null
    val reader = File("a.txt").bufferedReader()
    if (maybe == reader.readLine()) println(maybe.length)
}`,
  ],
])('keeps strict nullability checks for %s', (_label, source) => {
  expect(executeProgram('kotlin', source)).toMatchObject({ kind: 'compileError' });
});

test('Kotlin loop labels direct jumps past nested loops', () => {
  const source = `fun main() {
    outer@ for (i in 1..3) {
      for (j in 1..3) {
        if (j == 2) continue@outer
        println("$i$j")
      }
    }
    w@ while (true) { while (true) { break@w } }
    d@ do { while (true) { break@d } } while (true)
  }`;
  expect(executeProgram('kotlin', source)).toMatchObject({ kind: 'executed', stdout: '11\n21\n31\n' });
});

test('Kotlin callable references retain the type arguments of a nested class', () => {
  const source = `fun main() {
    val m = mapOf("a" to 2, "b" to 1)
    println(m.entries.sortedBy(Map.Entry<String, Int>::value).map(Map.Entry<String, Int>::key))
  }`;
  expect(executeProgram('kotlin', source)).toMatchObject({ kind: 'executed', stdout: '[b, a]\n' });
});

test.each([')', '('])('Kotlin points to a stray %s after a complete loop', (delimiter) => {
  const source = `fun main() {
    val a = listOf(3, 1, 2)
    var sum = 0
    for (x in a) {
        sum += x
    } ${delimiter}
    val m = mutableMapOf("a" to 1)
    println("sum=$sum")
    when (sum) {
        6 -> println("six")
        else -> println("other")
    }
    println(m["a"])
}`;
  expect(executeProgram('kotlin', source)).toMatchObject({ kind: 'compileError', diagnostics: [{ row: 5 }] });
});

test('Kotlin locates the inner syntax error when recovery spans declarations', () => {
  for (const source of [
    'fun f(): Int {\n  return 1 ,\nfun main() { println(1) }',
    'data class P(val n: Int)\nclass Counter { {\n var n = 0\n fun inc() { n++ }\nfun main() { println(1) }',
  ]) {
    expect(executeProgram('kotlin', source)).toMatchObject({ kind: 'compileError', diagnostics: { 0: { row: 1 } } });
  }
});

test('Kotlin locates a stray comma after an if expression', () => {
  const source = `fun fact(n: Int): Int {
    if (n <= 1) {
        return 1
    } ,
    return n * fact(n - 1)
}
fun main() {
    println(fact(4))
}`;
  expect(executeProgram('kotlin', source)).toMatchObject({ kind: 'compileError', diagnostics: [{ row: 3 }] });
});
