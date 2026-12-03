import { forwardingSelectorExtrema, kotlin } from './source';

/** `kotlin.sequences`: lazily evaluated sequences, transcribed from Kotlin's standard library. */
export const SEQUENCES_SOURCE = kotlin`
package kotlin.sequences


interface Sequence<out T> {
    operator fun iterator(): Iterator<T>
}

internal enum class StepFailure { Retry, Terminal, NextOnly }

/** An iterator that computes its next element only when asked. */
internal class StepIterator<T>(private val failureMode: StepFailure = StepFailure.Retry, step: (StepIterator<T>) -> Unit) : Iterator<T> {
    private var step: ((StepIterator<T>) -> Unit)? = step
    private var state = 2
    private var nextValue: Any? = null

    override fun hasNext(): Boolean {
        if (state == 1) return false
        if (state == 0) return true
        if (state == 3) {
            if (failureMode == StepFailure.Terminal) throw IllegalStateException("Iterator has failed.")
            if (failureMode == StepFailure.NextOnly) throw IllegalArgumentException("hasNext called when the iterator is in the FAILED state.")
        }
        state = 3
        try { step?.invoke(this) }
        catch (failure: Throwable) {
            if (failureMode == StepFailure.Terminal) { state = 3; nextValue = null; step = null }
            throw failure
        }
        return state == 0
    }

    @Suppress("UNCHECKED_CAST")
    override fun next(): T {
        if (state == 3 && failureMode == StepFailure.NextOnly) state = 2
        if (!hasNext()) throw NoSuchElementException()
        val value = nextValue as T
        nextValue = null
        state = 2
        return value
    }

    fun emit(value: T) {
        nextValue = value
        state = 0
    }

    fun finish() {
        nextValue = null
        state = 1
        step = null
    }
}

internal class IteratorSequence<T>(private val factory: () -> Iterator<T>) : Sequence<T> {
    override fun iterator(): Iterator<T> = factory()
}

internal class ConstrainedOnceSequence<T>(sequence: Sequence<T>) : Sequence<T> {
    private var source: Sequence<T>? = sequence
    override fun iterator(): Iterator<T> {
        val sequence = source ?: throw IllegalStateException("This sequence can be consumed only once.")
        source = null
        return sequence.iterator()
    }
}

fun <T> Sequence(iterator: () -> Iterator<T>): Sequence<T> = IteratorSequence(iterator)

/** The scope of \`sequence { ... }\` and \`iterator { ... }\`, whose \`yield\` gives the next element and suspends. */
abstract class SequenceScope<in T> internal constructor() {
    abstract suspend fun yield(value: T)
    abstract suspend fun yieldAll(iterator: Iterator<T>)

    suspend fun yieldAll(elements: Iterable<T>) {
        if (elements is Collection && elements.isEmpty()) return
        yieldAll(elements.iterator())
    }

    suspend fun yieldAll(sequence: Sequence<T>) = yieldAll(sequence.iterator())
}

/** The iterator a builder's block runs in, as a coroutine that each \`hasNext\` resumes until it yields or ends. */
internal class SequenceBuilderIterator<T> : SequenceScope<T>(), Iterator<T> {
    external override fun hasNext(): Boolean
    external override fun next(): T
    external override suspend fun yield(value: T)

    external override suspend fun yieldAll(iterator: Iterator<T>)
}

external fun <T> iterator(block: suspend SequenceScope<T>.() -> Unit): Iterator<T>

fun <T> sequence(block: suspend SequenceScope<T>.() -> Unit): Sequence<T> = Sequence { iterator(block) }

fun <T> sequenceOf(vararg elements: T): Sequence<T> = elements.asSequence()

fun <T> emptySequence(): Sequence<T> = EmptySequence

private object EmptySequence : Sequence<Nothing> {
    private val empty = emptyList<Nothing>().iterator()

    override fun iterator(): Iterator<Nothing> = empty
}

fun <T> Iterable<T>.asSequence(): Sequence<T> = IteratorSequence { this.iterator() }

fun CharSequence.asSequence(): Sequence<Char> =
    if (this is String && length == 0) emptySequence() else IteratorSequence { this.iterator() }

fun <K, V> Map<out K, V>.asSequence(): Sequence<Map.Entry<K, V>> = entries.asSequence()

fun <T> Sequence<T>.asSequence(): Sequence<T> = this

fun <T> Iterator<T>.asSequence(): Sequence<T> = Sequence { this }.constrainOnce()

fun <T> Sequence<T>.constrainOnce(): Sequence<T> = if (this is ConstrainedOnceSequence<*>) this else ConstrainedOnceSequence(this)

fun <T> Sequence<T>.asIterable(): Iterable<T> = SequenceIterable(this)

internal class SequenceIterable<T>(private val sequence: Sequence<T>) : Iterable<T> {
    override fun iterator(): Iterator<T> = sequence.iterator()
}

fun <T : Any> generateSequence(nextFunction: () -> T?): Sequence<T> =
    generatedSequence<T>(nextFunction, { _: T -> nextFunction() }).constrainOnce()

fun <T : Any> generateSequence(seed: T?, nextFunction: (T) -> T?): Sequence<T> =
    if (seed == null) emptySequence() else generatedSequence<T>({ seed }, nextFunction)

fun <T : Any> generateSequence(seedFunction: () -> T?, nextFunction: (T) -> T?): Sequence<T> =
    generatedSequence(seedFunction, nextFunction)

internal fun <T : Any> generatedSequence(seedFunction: () -> T?, nextFunction: (T) -> T?): Sequence<T> = Sequence {
    var current: T? = null
    var started = false
    StepIterator<T> { step ->
        current = if (started) nextFunction(current as T) else seedFunction()
        started = true
        val value = current
        if (value == null) step.finish() else step.emit(value)
    }
}

private class TransformingIterator<T, R>(val source: Iterator<T>, val transform: (T) -> R) : Iterator<R> {
    override fun hasNext(): Boolean = source.hasNext()
    override fun next(): R = transform(source.next())
}

fun <T, R> Sequence<T>.map(transform: (T) -> R): Sequence<R> =
    Sequence { TransformingIterator(iterator(), transform) }

fun <T, R> Sequence<T>.mapIndexed(transform: (index: Int, T) -> R): Sequence<R> = Sequence {
    var index = 0
    TransformingIterator(iterator()) { element -> transform(index++, element) }
}

fun <T, R : Any> Sequence<T>.mapNotNull(transform: (T) -> R?): Sequence<R> = map(transform).filterNotNull()

fun <T, R : Any> Sequence<T>.mapIndexedNotNull(transform: (index: Int, T) -> R?): Sequence<R> =
    mapIndexed(transform).filterNotNull()

fun <T> Sequence<T>.filter(predicate: (T) -> Boolean): Sequence<T> =
    filterWithFailureMode(StepFailure.Retry, predicate)

private fun <T> Sequence<T>.filterWithFailureMode(failureMode: StepFailure, predicate: (T) -> Boolean): Sequence<T> = Sequence {
    val source = iterator()
    StepIterator<T>(failureMode) { step ->
        var found = false
        while (!found && source.hasNext()) {
            val element = source.next()
            if (predicate(element)) {
                step.emit(element)
                found = true
            }
        }
        if (!found) step.finish()
    }
}

fun <T> Sequence<T>.filterNot(predicate: (T) -> Boolean): Sequence<T> = filter { !predicate(it) }

// The index starts over at each iteration, as mapIndexed's does.
fun <T> Sequence<T>.filterIndexed(predicate: (index: Int, T) -> Boolean): Sequence<T> = Sequence {
    var index = 0
    this@filterIndexed.filter { predicate(index++, it) }.iterator()
}

@Suppress("UNCHECKED_CAST")
fun <T : Any> Sequence<T?>.filterNotNull(): Sequence<T> = filter { it != null } as Sequence<T>

@Suppress("UNCHECKED_CAST")
inline fun <reified R> Sequence<*>.filterIsInstance(): Sequence<R> = filter { it is R } as Sequence<R>

fun <T> Sequence<T>.take(n: Int): Sequence<T> {
    require(n >= 0) { "Requested element count $n is less than zero." }
    if (n == 0 || this === EmptySequence) return emptySequence()
    return if (this is SlicedSequence<T>) limit(n) else SlicedSequence(this, 0, n)
}

fun <T> Sequence<T>.takeWhile(predicate: (T) -> Boolean): Sequence<T> = Sequence {
    val source = iterator()
    var done = false
    StepIterator<T> { step ->
        if (!done && source.hasNext()) {
            val element = source.next()
            if (predicate(element)) step.emit(element) else { done = true; step.finish() }
        } else step.finish()
    }
}

fun <T> Sequence<T>.drop(n: Int): Sequence<T> {
    require(n >= 0) { "Requested element count $n is less than zero." }
    if (n == 0 || this === EmptySequence) return this
    return if (this is SlicedSequence<T>) skipPrefix(n) else SlicedSequence(this, n, null)
}

private class SlicedSequence<T>(
    private val sequence: Sequence<T>,
    private val offset: Int,
    private val count: Int?
) : Sequence<T> {
    fun limit(n: Int): Sequence<T> {
        val bound = count
        if (bound != null && n >= bound) return this
        if (n > Int.MAX_VALUE - offset) return SlicedSequence(this, 0, n)
        return SlicedSequence(sequence, offset, n)
    }

    fun skipPrefix(n: Int): Sequence<T> {
        val bound = count
        if (bound != null && n >= bound) return emptySequence()
        if (n > Int.MAX_VALUE - offset) return SlicedSequence(this, n, null)
        return SlicedSequence(sequence, offset + n, if (bound == null) null else bound - n)
    }

    override fun iterator(): Iterator<T> = object : Iterator<T> {
        private val source = sequence.iterator()
        private var toSkip = offset
        private var left = count ?: -1

        private fun skip() {
            while (toSkip > 0 && source.hasNext()) { source.next(); toSkip-- }
        }

        override fun hasNext(): Boolean {
            skip()
            return left != 0 && source.hasNext()
        }

        override fun next(): T {
            skip()
            if (left == 0) throw NoSuchElementException()
            if (left > 0) left--
            return source.next()
        }
    }
}

fun <T> Sequence<T>.dropWhile(predicate: (T) -> Boolean): Sequence<T> = Sequence {
    val source = iterator()
    object : Iterator<T> {
        private var dropping = true
        private var hasPending = false
        private var pending: Any? = null

        private fun skip() {
            if (!dropping) return
            while (source.hasNext()) {
                val element = source.next()
                if (!predicate(element)) {
                    pending = element
                    hasPending = true
                    break
                }
            }
            dropping = false
        }

        override fun hasNext(): Boolean {
            skip()
            return hasPending || source.hasNext()
        }

        @Suppress("UNCHECKED_CAST")
        override fun next(): T {
            skip()
            if (!hasPending) return source.next()
            val result = pending as T
            pending = null
            hasPending = false
            return result
        }
    }
}

fun <T> Sequence<T>.onEach(action: (T) -> Unit): Sequence<T> = map { action(it); it }

fun <T> Sequence<T>.onEachIndexed(action: (index: Int, T) -> Unit): Sequence<T> = mapIndexed { index, element -> action(index, element); element }

@OverloadResolutionByLambdaReturnType fun <T, R> Sequence<T>.flatMap(transform: (T) -> Sequence<R>): Sequence<R> = Sequence {
    val source = iterator()
    object : Iterator<R> {
        private var inner: Iterator<R>? = null

        override fun hasNext(): Boolean {
            val current = inner
            if (current != null && current.hasNext()) return true
            inner = null
            while (source.hasNext()) {
                val candidate = transform(source.next()).iterator()
                if (candidate.hasNext()) {
                    inner = candidate
                    return true
                }
            }
            return false
        }

        override fun next(): R {
            if (!hasNext()) throw NoSuchElementException()
            return inner!!.next()
        }
    }
}

@JvmName("flatMapIterable")
@OverloadResolutionByLambdaReturnType fun <T, R> Sequence<T>.flatMap(transform: (T) -> Iterable<R>): Sequence<R> =
    map { transform(it).asSequence() }.flatten()

fun <T> Sequence<Sequence<T>>.flatten(): Sequence<T> = flatMap { it }

@JvmName("flattenSequenceOfIterable")
fun <T> Sequence<Iterable<T>>.flatten(): Sequence<T> = flatMap { it }

fun <T> Sequence<T>.distinct(): Sequence<T> = distinctBy { it }

fun <T, K> Sequence<T>.distinctBy(selector: (T) -> K): Sequence<T> = Sequence {
    val seen = HashSet<K>()
    this@distinctBy.filterWithFailureMode(StepFailure.NextOnly) { seen.add(selector(it)) }.iterator()
}

fun <T> Sequence<T>.withIndex(): Sequence<IndexedValue<T>> = mapIndexed { index, value -> IndexedValue(index, value) }

infix fun <T, R> Sequence<T>.zip(other: Sequence<R>): Sequence<Pair<T, R>> = zip(other) { a, b -> a to b }

fun <T, R, V> Sequence<T>.zip(other: Sequence<R>, transform: (a: T, b: R) -> V): Sequence<V> = Sequence {
    val first = iterator()
    val second = other.iterator()
    object : Iterator<V> {
        override fun hasNext(): Boolean = first.hasNext() && second.hasNext()
        override fun next(): V = transform(first.next(), second.next())
    }
}

fun <T> Sequence<T>.zipWithNext(): Sequence<Pair<T, T>> = zipWithNext { a, b -> a to b }

fun <T, R> Sequence<T>.zipWithNext(transform: (a: T, b: T) -> R): Sequence<R> = Sequence {
    var source: Iterator<T>? = null
    var hasPrevious = false
    var previous: Any? = null
    StepIterator<R>(StepFailure.Terminal) { step ->
        val input = source ?: iterator().also { source = it }
        if (!hasPrevious && input.hasNext()) { previous = input.next(); hasPrevious = true }
        @Suppress("UNCHECKED_CAST")
        if (hasPrevious && input.hasNext()) {
            val current = input.next()
            step.emit(transform(previous as T, current))
            previous = current
        } else step.finish()
    }
}

fun <T> Sequence<T>.chunked(size: Int): Sequence<List<T>> = windowed(size, size, true)

fun <T, R> Sequence<T>.chunked(size: Int, transform: (List<T>) -> R): Sequence<R> = windowed(size, size, true, transform)

fun <T> Sequence<T>.windowed(size: Int, step: Int = 1, partialWindows: Boolean = false): Sequence<List<T>> =
    windowedBuffers(size, step, partialWindows, reuseBuffer = false) { it }

fun <T, R> Sequence<T>.windowed(size: Int, step: Int = 1, partialWindows: Boolean = false, transform: (List<T>) -> R): Sequence<R> =
    windowedBuffers(size, step, partialWindows, reuseBuffer = step < size, transform = transform)

private fun <T, R> Sequence<T>.windowedBuffers(
    size: Int, step: Int, partialWindows: Boolean, reuseBuffer: Boolean, transform: (List<T>) -> R
): Sequence<R> {
    checkWindowSizeStep(size, step)
    return Sequence {
        val source = iterator()
        if (!source.hasNext()) return@Sequence emptyList<R>().iterator()
        val buffer = SequenceWindow<T>(size)
        var skip = 0
        var advancePending = false
        var activeTransforms = 0
        var finished = false
        fun advanceWindow() {
            val discard = minOf(step, buffer.size)
            buffer.discard(discard)
            skip = step - discard
        }
        fun advanceConsumedWindow() {
            if (!advancePending) return
            advancePending = false
            advanceWindow()
        }
        fun releaseConsumedWindow() {
            if (activeTransforms != 0) return
            if (finished) buffer.discard(buffer.size) else advanceConsumedWindow()
        }
        fun finishWindows() {
            finished = true
            releaseConsumedWindow()
        }
        val windows = StepIterator<List<T>>(StepFailure.Terminal) { emitter ->
            // The JVM leaves a final partial window of at most step elements as it was when yielding it.
            if (!advancePending || buffer.size > step) {
                advanceConsumedWindow()
                try {
                    while (skip > 0 && source.hasNext()) { source.next(); skip-- }
                    while (buffer.size < size && source.hasNext()) buffer.add(source.next())
                } catch (failure: Throwable) {
                    finishWindows()
                    throw failure
                }
                if (buffer.size == size || (partialWindows && buffer.isNotEmpty())) {
                    emitter.emit(if (reuseBuffer) buffer else ArrayList(buffer))
                    if (!reuseBuffer) advanceWindow()
                    return@StepIterator
                }
            }
            finishWindows()
            emitter.finish()
        }
        object : Iterator<R> {
            override fun hasNext(): Boolean = windows.hasNext()
            override fun next(): R {
                val window = windows.next()
                if (!reuseBuffer) return transform(window)
                advancePending = true
                activeTransforms++
                try { return transform(window) }
                finally {
                    activeTransforms--
                    releaseConsumedWindow()
                }
            }
        }
    }
}

private class SequenceWindow<T>(private val capacity: Int) : IndexedList<T>(), RandomAccess {
    private val slots = ArrayList<T?>()
    private var head = 0
    override var size = 0
        private set

    @Suppress("UNCHECKED_CAST")
    override fun get(index: Int): T {
        if (index < 0 || index >= size) throw IndexOutOfBoundsException("index: $index, size: $size")
        return slots[slot(index)] as T
    }

    fun add(value: T) {
        val index = slot(size)
        if (index == slots.size) slots.add(value) else slots[index] = value
        size++
    }

    fun discard(count: Int) {
        repeat(count) {
            slots[head] = null
            head = if (head == capacity - 1) 0 else head + 1
        }
        size -= count
    }

    private fun slot(offset: Int): Int {
        val tail = capacity - head
        return if (offset < tail) head + offset else offset - tail
    }
}

fun <T, R> Sequence<T>.runningFold(initial: R, operation: (acc: R, T) -> R): Sequence<R> = Sequence {
    var source: Iterator<T>? = null
    var accumulator = initial
    var started = false
    StepIterator<R>(StepFailure.Terminal) { step ->
        if (!started) { started = true; step.emit(accumulator) }
        else {
            val input = source ?: iterator().also { source = it }
            if (input.hasNext()) { accumulator = operation(accumulator, input.next()); step.emit(accumulator) }
            else step.finish()
        }
    }
}

fun <T, R> Sequence<T>.scan(initial: R, operation: (acc: R, T) -> R): Sequence<R> = runningFold(initial, operation)

operator fun <T> Sequence<T>.plus(element: T): Sequence<T> = sequenceOf(this, sequenceOf(element)).flatten()

operator fun <T> Sequence<T>.plus(elements: Sequence<T>): Sequence<T> = sequenceOf(this, elements).flatten()

operator fun <T> Sequence<T>.plus(elements: Iterable<T>): Sequence<T> = sequenceOf(this, elements.asSequence()).flatten()

operator fun <T> Sequence<T>.plus(elements: Array<out T>): Sequence<T> = sequenceOf(this, elements.asSequence()).flatten()

operator fun <T> Sequence<T>.minus(element: T): Sequence<T> = Sequence {
    var removed = false
    iterator().asSequence().filter { if (!removed && it == element) { removed = true; false } else true }.iterator()
}

operator fun <T> Sequence<T>.minus(elements: Iterable<T>): Sequence<T> = Sequence {
    if (elements is Collection<T>) {
        if (elements.isEmpty()) this@minus.iterator() else this@minus.filterNot { it in elements }.iterator()
    } else {
        this@minus.iteratorWithout(elements.toList())
    }
}

operator fun <T> Sequence<T>.minus(elements: Array<out T>): Sequence<T> {
    if (elements.size == 0) return this
    return filterNot { it in elements }
}

operator fun <T> Sequence<T>.minus(elements: Sequence<T>): Sequence<T> = Sequence {
    this@minus.iteratorWithout(elements.toList())
}

private fun <T> Sequence<T>.iteratorWithout(exclusions: List<T>): Iterator<T> =
    if (exclusions.isEmpty()) iterator() else filterNot(exclusions.exclusionPredicate()).iterator()

private external fun hasIntrinsicExclusionEquality(value: Any?): Boolean

private fun <T> List<T>.exclusionPredicate(): (T) -> Boolean {
    val index = if (size >= 64 && all { hasIntrinsicExclusionEquality(it) }) toHashSet() else null
    return { value ->
        if (index != null && hasIntrinsicExclusionEquality(value)) value in index else value in this
    }
}

fun <T : Comparable<T>> Sequence<T>.sorted(): Sequence<T> = Sequence { toMutableList().apply { sort() }.iterator() }

fun <T : Comparable<T>> Sequence<T>.sortedDescending(): Sequence<T> = sortedWith(reverseOrder())

fun <T> Sequence<T>.sortedWith(comparator: Comparator<in T>): Sequence<T> = Sequence { toMutableList().apply { sortWith(comparator) }.iterator() }

inline fun <T, R : Comparable<R>> Sequence<T>.sortedBy(crossinline selector: (T) -> R?): Sequence<T> = sortedWith(compareBy(selector))

inline fun <T, R : Comparable<R>> Sequence<T>.sortedByDescending(crossinline selector: (T) -> R?): Sequence<T> = sortedWith(compareByDescending(selector))

fun <T> Sequence<T>.ifEmpty(defaultValue: () -> Sequence<T>): Sequence<T> = sequence {
    val source = this@ifEmpty.iterator()
    if (source.hasNext()) yieldAll(source) else yieldAll(defaultValue())
}

fun <T> Sequence<T>.toList(): List<T> {
    val source = iterator()
    if (!source.hasNext()) return emptyList()
    val first = source.next()
    if (!source.hasNext()) return listOf(first)
    val list = ArrayList<T>()
    list.add(first)
    while (source.hasNext()) list.add(source.next())
    return list
}

fun <T> Sequence<T>.toMutableList(): MutableList<T> = toCollection(ArrayList<T>())

fun <T> Sequence<T>.toSet(): Set<T> {
    val source = iterator()
    if (!source.hasNext()) return emptySet()
    val first = source.next()
    if (!source.hasNext()) return setOf(first)
    val set = LinkedHashSet<T>()
    set.add(first)
    while (source.hasNext()) set.add(source.next())
    return set
}

fun <T> Sequence<T>.toMutableSet(): MutableSet<T> = toCollection(LinkedHashSet<T>())

fun <T> Sequence<T>.toHashSet(): HashSet<T> = toCollection(HashSet<T>())

fun <T, C : MutableCollection<in T>> Sequence<T>.toCollection(destination: C): C {
    for (element in this) destination.add(element)
    return destination
}

fun <K, V> Sequence<Pair<K, V>>.toMap(): Map<K, V> = asIterable().toMap()

inline fun <T, K, V> Sequence<T>.associate(transform: (T) -> Pair<K, V>): Map<K, V> = asIterable().associate(transform)

inline fun <T, K> Sequence<T>.associateBy(keySelector: (T) -> K): Map<K, T> = asIterable().associateBy(keySelector)

inline fun <T, K, V> Sequence<T>.associateBy(keySelector: (T) -> K, valueTransform: (T) -> V): Map<K, V> =
    asIterable().associateBy(keySelector, valueTransform)

inline fun <K, V> Sequence<K>.associateWith(valueSelector: (K) -> V): Map<K, V> = asIterable().associateWith(valueSelector)

inline fun <T, K> Sequence<T>.groupBy(keySelector: (T) -> K): Map<K, List<T>> = asIterable().groupBy(keySelector)

inline fun <T, K, V> Sequence<T>.groupBy(keySelector: (T) -> K, valueTransform: (T) -> V): Map<K, List<V>> =
    asIterable().groupBy(keySelector, valueTransform)

inline fun <T> Sequence<T>.forEach(action: (T) -> Unit) {
    for (element in this) action(element)
}

inline fun <T> Sequence<T>.forEachIndexed(action: (index: Int, T) -> Unit) {
    var index = 0
    for (element in this) action(index++, element)
}

fun <T> Sequence<T>.first(): T {
    val source = iterator()
    if (!source.hasNext()) throw NoSuchElementException("Sequence is empty.")
    return source.next()
}

inline fun <T> Sequence<T>.first(predicate: (T) -> Boolean): T {
    for (element in this) if (predicate(element)) return element
    throw NoSuchElementException("Sequence contains no element matching the predicate.")
}

fun <T> Sequence<T>.firstOrNull(): T? {
    val source = iterator()
    return if (source.hasNext()) source.next() else null
}

inline fun <T> Sequence<T>.firstOrNull(predicate: (T) -> Boolean): T? {
    for (element in this) if (predicate(element)) return element
    return null
}

inline fun <T> Sequence<T>.find(predicate: (T) -> Boolean): T? = firstOrNull(predicate)

fun <T> Sequence<T>.last(): T {
    val source = iterator()
    if (!source.hasNext()) throw NoSuchElementException("Sequence is empty.")
    var last = source.next()
    while (source.hasNext()) last = source.next()
    return last
}

fun <T> Sequence<T>.lastOrNull(): T? {
    var last: T? = null
    for (element in this) last = element
    return last
}

inline fun <T> Sequence<T>.lastOrNull(predicate: (T) -> Boolean): T? = asIterable().lastOrNull(predicate)

inline fun <T> Sequence<T>.last(predicate: (T) -> Boolean): T {
    var last: T? = null
    var found = false
    for (element in this) {
        if (predicate(element)) {
            last = element
            found = true
        }
    }
    if (!found) throw NoSuchElementException("Sequence contains no element matching the predicate.")
    @Suppress("UNCHECKED_CAST")
    return last as T
}

// Stops at a second element, as an infinite sequence has one.
fun <T> Sequence<T>.single(): T {
    val source = iterator()
    if (!source.hasNext()) throw NoSuchElementException("Sequence is empty.")
    val single = source.next()
    if (source.hasNext()) throw IllegalArgumentException("Sequence has more than one element.")
    return single
}

inline fun <T> Sequence<T>.single(predicate: (T) -> Boolean): T {
    var single: T? = null
    var found = false
    for (element in this) {
        if (predicate(element)) {
            if (found) throw IllegalArgumentException("Sequence contains more than one matching element.")
            single = element
            found = true
        }
    }
    if (!found) throw NoSuchElementException("Sequence contains no element matching the predicate.")
    @Suppress("UNCHECKED_CAST")
    return single as T
}

fun <T> Sequence<T>.singleOrNull(): T? = asIterable().singleOrNull()

inline fun <T> Sequence<T>.singleOrNull(predicate: (T) -> Boolean): T? = asIterable().singleOrNull(predicate)

fun <T> Sequence<T>.elementAt(index: Int): T =
    elementAtOrElse(index) { throw IndexOutOfBoundsException("Sequence doesn't contain element at index $it.") }

inline fun <T> Sequence<T>.elementAtOrElse(index: Int, defaultValue: (Int) -> T): T {
    if (index < 0) return defaultValue(index)
    var count = 0
    for (element in this) if (index == count++) return element
    return defaultValue(index)
}

fun <T> Sequence<T>.elementAtOrNull(index: Int): T? = elementAtOrElse(index) { null }

operator fun <T> Sequence<T>.contains(element: T): Boolean = indexOf(element) >= 0

fun <T> Sequence<T>.indexOf(element: T): Int {
    var index = 0
    for (item in this) {
        if (element == item) return index
        index++
    }
    return -1
}

inline fun <T> Sequence<T>.indexOfFirst(predicate: (T) -> Boolean): Int = asIterable().indexOfFirst(predicate)

inline fun <T> Sequence<T>.indexOfLast(predicate: (T) -> Boolean): Int = asIterable().indexOfLast(predicate)

fun <T> Sequence<T>.count(): Int {
    var count = 0
    for (element in this) count++
    return count
}

inline fun <T> Sequence<T>.count(predicate: (T) -> Boolean): Int {
    var count = 0
    for (element in this) if (predicate(element)) count++
    return count
}

fun <T> Sequence<T>.any(): Boolean = iterator().hasNext()

inline fun <T> Sequence<T>.any(predicate: (T) -> Boolean): Boolean {
    for (element in this) if (predicate(element)) return true
    return false
}

inline fun <T> Sequence<T>.all(predicate: (T) -> Boolean): Boolean {
    for (element in this) if (!predicate(element)) return false
    return true
}

fun <T> Sequence<T>.none(): Boolean = !iterator().hasNext()

inline fun <T> Sequence<T>.none(predicate: (T) -> Boolean): Boolean = !any(predicate)

inline fun <T, R> Sequence<T>.fold(initial: R, operation: (acc: R, T) -> R): R {
    var accumulator = initial
    for (element in this) accumulator = operation(accumulator, element)
    return accumulator
}

inline fun <S, T : S> Sequence<T>.reduce(operation: (acc: S, T) -> S): S {
    val source = iterator()
    if (!source.hasNext()) throw UnsupportedOperationException("Empty sequence can't be reduced.")
    var accumulator: S = source.next()
    while (source.hasNext()) accumulator = operation(accumulator, source.next())
    return accumulator
}

inline fun <S, T : S> Sequence<T>.reduceOrNull(operation: (acc: S, T) -> S): S? =
    asIterable().reduceOrNull(operation)

${sequenceNumericAggregates()}

@JvmName("sumOfInt")
@OverloadResolutionByLambdaReturnType inline fun <T> Sequence<T>.sumOf(selector: (T) -> Int): Int {
    var sum = 0
    for (element in this) sum += selector(element)
    return sum
}

@JvmName("sumOfLong")
@OverloadResolutionByLambdaReturnType inline fun <T> Sequence<T>.sumOf(selector: (T) -> Long): Long {
    var sum = 0L
    for (element in this) sum += selector(element)
    return sum
}

@JvmName("sumOfDouble")
@OverloadResolutionByLambdaReturnType inline fun <T> Sequence<T>.sumOf(selector: (T) -> Double): Double {
    var sum = 0.0
    for (element in this) sum += selector(element)
    return sum
}

fun <T : Comparable<T>> Sequence<T>.max(): T = asIterable().max()

fun <T : Comparable<T>> Sequence<T>.min(): T = asIterable().min()

fun <T : Comparable<T>> Sequence<T>.maxOrNull(): T? = asIterable().maxOrNull()

fun <T : Comparable<T>> Sequence<T>.minOrNull(): T? = asIterable().minOrNull()

${floatingSequenceExtrema()}

${forwardingSelectorExtrema('Sequence<T>', 'T', 'asIterable()', 'T, ').join('\n')}

inline fun <T, R : Comparable<R>> Sequence<T>.maxBy(selector: (T) -> R): T = asIterable().maxBy(selector)

inline fun <T, R : Comparable<R>> Sequence<T>.minBy(selector: (T) -> R): T = asIterable().minBy(selector)

inline fun <T, R : Comparable<R>> Sequence<T>.maxByOrNull(selector: (T) -> R): T? = asIterable().maxByOrNull(selector)

inline fun <T, R : Comparable<R>> Sequence<T>.minByOrNull(selector: (T) -> R): T? = asIterable().minByOrNull(selector)

inline fun <T> Sequence<T>.partition(predicate: (T) -> Boolean): Pair<List<T>, List<T>> = asIterable().partition(predicate)

fun <T> Sequence<T>.joinToString(separator: CharSequence = ", ", prefix: CharSequence = "", postfix: CharSequence = "", limit: Int = -1, truncated: CharSequence = "...", transform: ((T) -> CharSequence)? = null): String =
    asIterable().joinToString(separator, prefix, postfix, limit, truncated, transform)

// Through the sequence's iterable, which stops past the limit, as an infinite sequence needs.
fun <T, A : Appendable> Sequence<T>.joinTo(buffer: A, separator: CharSequence = ", ", prefix: CharSequence = "", postfix: CharSequence = "", limit: Int = -1, truncated: CharSequence = "...", transform: ((T) -> CharSequence)? = null): A =
    asIterable().joinTo(buffer, separator, prefix, postfix, limit, truncated, transform)

fun CharSequence.lineSequence(): Sequence<String> = splitToSequence("\\r\\n", "\\n", "\\r")

fun CharSequence.splitToSequence(vararg delimiters: String, ignoreCase: Boolean = false, limit: Int = 0): Sequence<String> {
    val strings = delimiters.asList()
    return splitRanges(limit) { start -> findAnyOf(strings, start, ignoreCase)?.let { it.first to it.second.length } }
}

fun CharSequence.splitToSequence(vararg delimiters: Char, ignoreCase: Boolean = false, limit: Int = 0): Sequence<String> =
    splitRanges(limit) { start ->
        val found = indexOfAny(delimiters, start, ignoreCase)
        if (found < 0) null else found to 1
    }

private fun CharSequence.splitRanges(limit: Int, findDelimiter: (Int) -> Pair<Int, Int>?): Sequence<String> {
    require(limit >= 0) { "Limit must be non-negative, but was $limit" }
    val ranges = Sequence {
        var start = 0
        var searchFrom = 0
        var emitted = 0
        StepIterator<IntRange> { step ->
            if (searchFrom < 0) {
                step.finish()
            } else {
                val end = length
                emitted++
                val match = if ((limit > 0 && emitted >= limit) || searchFrom > end) null else findDelimiter(searchFrom)
                if (match == null) {
                    step.emit(start until end)
                    searchFrom = -1
                } else {
                    val (index, size) = match
                    step.emit(start until index)
                    start = index + size
                    searchFrom = if (size == 0) start + 1 else start
                }
            }
        }
    }
    return ranges.map { substring(it) }
}
`;

function sequenceNumericAggregates(): string {
  const sums = [
    { input: 'Byte', result: 'Int', zero: '0' },
    { input: 'Short', result: 'Int', zero: '0' },
    { input: 'Int', result: 'Int', zero: '0' },
    { input: 'Long', result: 'Long', zero: '0L' },
    { input: 'Float', result: 'Float', zero: '0.0f' },
    { input: 'Double', result: 'Double', zero: '0.0' },
  ];
  return sums
    .map(
      ({ input, result, zero }) => kotlin`
@JvmName("sumOf${input}")
fun Sequence<${input}>.sum(): ${result} {
    var sum = ${zero}
    for (element in this) sum += element
    return sum
}

@JvmName("averageOf${input}")
fun Sequence<${input}>.average(): Double {
    var sum = 0.0
    var count = 0
    for (element in this) {
        sum += element.toDouble()
        count++
    }
    return sum / count
}
`
    )
    .join('\n');
}

function floatingSequenceExtrema(): string {
  return ['Float', 'Double']
    .flatMap((type) =>
      ['min', 'max'].map(
        (name) => kotlin`
@JvmName("${name}Of${type}")
fun Sequence<${type}>.${name}(): ${type} = ${name}OrNull() ?: throw NoSuchElementException()

@JvmName("${name}Of${type}OrNull")
fun Sequence<${type}>.${name}OrNull(): ${type}? {
    val source = iterator()
    if (!source.hasNext()) return null
    var best = source.next()
    while (source.hasNext()) best = kotlin.math.${name}(best, source.next())
    return best
}
`
      )
    )
    .join('\n');
}
