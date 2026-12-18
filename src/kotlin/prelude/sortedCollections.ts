import { kotlin } from './source';

/**
 * `java.util.TreeMap` and `TreeSet`, internal as programs may not name Java's classes, which Kotlin's `sortedMapOf`
 * and `sortedSetOf` create: a map or set whose iteration follows its keys' order. A TreeMap keeps its entries in a list
 * sorted by its order, where one binary search finds keys by comparing them, as the JVM's tree finds them by comparing,
 * though with other stored keys than the tree's path visits; a TreeSet is the keys of a TreeMap, as the JVM's is.
 */
export const SORTED_COLLECTIONS_SOURCE = kotlin`
package java.util

internal interface SortedMap<K, V> : MutableMap<K, V> {
    fun comparator(): @Platform Comparator<in K>
    fun firstKey(): @Platform K
    fun lastKey(): @Platform K
}

internal interface SortedSet<E> : MutableSet<E> {
    fun comparator(): @Platform Comparator<in E>
    fun first(): @Platform E
    fun last(): @Platform E
}

internal interface NavigableSet<E> : SortedSet<E> {
    fun lower(e: E): @Platform E
    fun floor(e: E): @Platform E
    fun ceiling(e: E): @Platform E
    fun higher(e: E): @Platform E
    fun pollFirst(): @Platform E
    fun pollLast(): @Platform E
    fun descendingSet(): @Platform NavigableSet<E>
    fun descendingIterator(): @Platform MutableIterator<E>
}

@Suppress("UNCHECKED_CAST")
internal fun <T> compareInOrder(comparator: Comparator<in T>?, a: T, b: T): Int {
    if (comparator != null) return comparator.compare(a, b)
    checkNaturalComparison(a, b)
    return (a as Comparable<Any?>).compareTo(b)
}

internal external fun checkNaturalComparison(a: Any?, b: Any?)
internal external fun <T> ArrayList<T>.insertOrdered(index: Int, value: T)
internal external fun <T> ArrayList<T>.removeOrdered(index: Int): T
internal external fun <K, V> ArrayList<TreeMapEntry<K, V>>.searchOrdered(key: K, order: Comparator<in K>?): Int

internal class TreeMap<K, V>(private val order: Comparator<in K>?) : AbstractMap<K, V>(), SortedMap<K, V> {
    constructor() : this(null)
    constructor(map: Map<out K, V>) : this(null) {
        putAll(map)
    }

    private val nodes = ArrayList<TreeMapEntry<K, V>>()
    private var keyView: MutableSet<K>? = null
    private var valueView: MutableCollection<V>? = null
    private var entryView: MutableSet<MutableMap.MutableEntry<K, V>>? = null
    internal var modCount = 0
        private set

    override fun comparator(): @Platform Comparator<in K> = order

    /** The index of the key, or the negative insertion point minus one. */
    internal fun search(key: K): Int = nodes.searchOrdered(key, order)

    private fun insertion(found: Int): Int = if (found >= 0) found else -(found + 1)

    internal fun nodeAt(index: Int): TreeMapEntry<K, V> = nodes[index]

    internal fun removeNodeAt(index: Int): TreeMapEntry<K, V> {
        modCount++
        return nodes.removeOrdered(index)
    }

    private fun find(key: K): Int {
        if (order == null) {
            if (key == null) throw NullPointerException()
            if (key !is Comparable<*>) throw ClassCastException()
        }
        return search(key)
    }

    override val size: Int get() = nodes.size
    override fun containsKey(key: K): Boolean = find(key) >= 0
    override fun get(key: K): V? = find(key).let { if (it >= 0) nodes[it].value else null }

    override fun put(key: K, value: V): V? {
        if (nodes.isEmpty()) compareInOrder(order, key, key)
        val index = search(key)
        if (index >= 0) return nodes[index].setValue(value)
        nodes.insertOrdered(-(index + 1), TreeMapEntry(key, value))
        modCount++
        return null
    }

    override fun remove(key: K): V? = find(key).let { if (it >= 0) removeNodeAt(it).value else null }

    override fun clear() {
        nodes.clear()
        modCount++
    }

    override val keys: MutableSet<K> get() = keyView ?: TreeMapKeys(this).also { keyView = it }
    override val values: MutableCollection<V> get() = valueView ?: TreeMapValues(this).also { valueView = it }
    override val entries: MutableSet<MutableMap.MutableEntry<K, V>>
        get() = entryView ?: TreeMapEntries(this).also { entryView = it }

    override fun firstKey(): @Platform K = if (nodes.isEmpty()) throw NoSuchElementException() else nodes[0].key
    override fun lastKey(): @Platform K = if (nodes.isEmpty()) throw NoSuchElementException() else nodes[nodes.size - 1].key

    private fun keyAt(index: Int): K? = if (index >= 0 && index < nodes.size) nodes[index].key else null
    internal fun ceilingKey(key: K): K? = keyAt(insertion(search(key)))
    internal fun higherKey(key: K): K? = keyAt(search(key).let { if (it >= 0) it + 1 else insertion(it) })
    internal fun floorKey(key: K): K? = keyAt(search(key).let { if (it >= 0) it else insertion(it) - 1 })
    internal fun lowerKey(key: K): K? = keyAt(insertion(search(key)) - 1)
}

/** java.util.AbstractMap's members, which read the map through its entries. */
internal abstract class AbstractMap<K, V> : MutableMap<K, V> {
    override fun isEmpty(): Boolean = size == 0
    override fun containsValue(value: V): Boolean = entries.any { it.value == value }

    override fun putAll(from: Map<out K, V>) {
        for ((key, value) in from) put(key, value)
    }

    @Suppress("UNCHECKED_CAST")
    override fun equals(other: Any?): Boolean {
        if (other === this) return true
        if (other !is Map<*, *> || other.size != size) return false
        val map = other as Map<Any?, Any?>
        return try {
            for (entry in entries) {
                val value = entry.value
                if (value != map[entry.key] || (value == null && !map.containsKey(entry.key))) return false
            }
            true
        } catch (e: ClassCastException) {
            false
        } catch (e: NullPointerException) {
            false
        }
    }

    override fun hashCode(): Int {
        var hash = 0
        for (entry in entries) hash += entry.hashCode()
        return hash
    }

    override fun toString(): String = entries.joinToString(", ", "{", "}") {
        displayPart(it.key) + "=" + displayPart(it.value)
    }

    private fun displayPart(value: Any?): String = if (value === this) "(this Map)" else value.toString()
}

internal class TreeMapEntry<K, V>(override val key: K, override var value: V) : MutableMap.MutableEntry<K, V> {
    override fun setValue(newValue: V): V {
        val old = value
        value = newValue
        return old
    }

    override fun equals(other: Any?): Boolean = other is Map.Entry<*, *> && key == other.key && value == other.value
    override fun hashCode(): Int = (key?.hashCode() ?: 0) xor (value?.hashCode() ?: 0)
    override fun toString(): String = "$key=$value"
}

/**
 * An iterator over a TreeMap's entries in order or in reverse, which removes through the map and fails
 * fast on other changes.
 */
internal class TreeMapIterator<K, V, T>(
    private val map: TreeMap<K, V>,
    private val isDescending: Boolean,
    private val select: (TreeMapEntry<K, V>) -> T
) : MutableIterator<T> {
    private var next = if (isDescending) map.size - 1 else 0
    private var last = -1
    private var expected = map.modCount
    // Whether an entry followed the last one returned, as java.util.TreeMap's iterator holds the next entry: changes
    // after that step do not change the answer, and the next step then fails fast.
    private var hadNext = hasEntry()

    private fun hasEntry(): Boolean = if (isDescending) next >= 0 else next < map.size

    override fun hasNext(): Boolean = if (map.modCount == expected) hasEntry() else hadNext

    override fun next(): T {
        if (!hasNext()) throw NoSuchElementException()
        if (map.modCount != expected) throw ConcurrentModificationException()
        last = next
        next = if (isDescending) next - 1 else next + 1
        hadNext = hasEntry()
        return select(map.nodeAt(last))
    }

    override fun remove() {
        if (last < 0) throw IllegalStateException()
        if (map.modCount != expected) throw ConcurrentModificationException()
        map.removeNodeAt(last)
        if (!isDescending) next = last
        last = -1
        expected = map.modCount
        hadNext = hasEntry()
    }
}

/** java.util.AbstractSet's members, which find elements through the set's own contains and remove. */
internal abstract class AbstractSet<E> : MutableSet<E> {
    override fun isEmpty(): Boolean = size == 0
    override fun containsAll(elements: Collection<E>): Boolean = elements.all { contains(it) }

    override fun addAll(elements: Collection<E>): Boolean {
        var changed = false
        for (element in elements) if (add(element)) changed = true
        return changed
    }

    override fun removeAll(elements: Collection<E>): Boolean {
        var modified = false
        if (size > elements.size) {
            for (element in elements) if (remove(element)) modified = true
        } else {
            val iterator = iterator()
            while (iterator.hasNext()) {
                if (elements.contains(iterator.next())) {
                    iterator.remove()
                    modified = true
                }
            }
        }
        return modified
    }

    override fun retainAll(elements: Collection<E>): Boolean {
        var modified = false
        val iterator = iterator()
        while (iterator.hasNext()) {
            if (!elements.contains(iterator.next())) {
                iterator.remove()
                modified = true
            }
        }
        return modified
    }

    @Suppress("UNCHECKED_CAST")
    override fun equals(other: Any?): Boolean {
        if (other === this) return true
        if (other !is Set<*> || other.size != size) return false
        return try {
            containsAll(other as Collection<E>)
        } catch (e: ClassCastException) {
            false
        } catch (e: NullPointerException) {
            false
        }
    }

    override fun hashCode(): Int {
        var hash = 0
        for (element in this) hash += element?.hashCode() ?: 0
        return hash
    }

    override fun toString(): String = displayElements()
}

private fun Collection<*>.displayElements(): String = joinToString(", ", "[", "]") {
    if (it === this) "(this Collection)" else it.toString()
}

private class TreeMapKeys<K, V>(private val map: TreeMap<K, V>) : AbstractSet<K>() {
    override val size: Int get() = map.size
    override fun contains(element: K): Boolean = map.containsKey(element)
    override fun iterator(): MutableIterator<K> = TreeMapIterator(map, false) { it.key }
    override fun add(element: K): Boolean = throw UnsupportedOperationException()

    override fun remove(element: K): Boolean {
        val before = map.size
        map.remove(element)
        return map.size != before
    }

    override fun clear() = map.clear()
}

private class TreeMapEntries<K, V>(private val map: TreeMap<K, V>) : AbstractSet<MutableMap.MutableEntry<K, V>>() {
    override val size: Int get() = map.size
    override fun iterator(): MutableIterator<MutableMap.MutableEntry<K, V>> = TreeMapIterator(map, false) { it }
    override fun add(element: MutableMap.MutableEntry<K, V>): Boolean = throw UnsupportedOperationException()

    override fun contains(element: MutableMap.MutableEntry<K, V>): Boolean {
        val index = map.search(element.key)
        return index >= 0 && map.nodeAt(index).value == element.value
    }

    override fun remove(element: MutableMap.MutableEntry<K, V>): Boolean {
        val index = map.search(element.key)
        if (index < 0 || map.nodeAt(index).value != element.value) return false
        map.removeNodeAt(index)
        return true
    }

    override fun clear() = map.clear()
}

private class TreeMapValues<K, V>(private val map: TreeMap<K, V>) : MutableCollection<V> {
    override val size: Int get() = map.size
    override fun isEmpty(): Boolean = map.isEmpty()
    override fun contains(element: V): Boolean = map.containsValue(element)
    override fun containsAll(elements: Collection<V>): Boolean = elements.all { contains(it) }
    override fun iterator(): MutableIterator<V> = TreeMapIterator(map, false) { it.value }
    override fun add(element: V): Boolean = throw UnsupportedOperationException()
    override fun addAll(elements: Collection<V>): Boolean = throw UnsupportedOperationException()

    override fun remove(element: V): Boolean {
        val iterator = iterator()
        while (iterator.hasNext()) {
            if (iterator.next() == element) {
                iterator.remove()
                return true
            }
        }
        return false
    }

    override fun removeAll(elements: Collection<V>): Boolean = removeWhere { it in elements }
    override fun retainAll(elements: Collection<V>): Boolean = removeWhere { it !in elements }
    override fun clear() = map.clear()
    override fun toString(): String = displayElements()

    private fun removeWhere(predicate: (V) -> Boolean): Boolean {
        var modified = false
        val iterator = iterator()
        while (iterator.hasNext()) {
            if (predicate(iterator.next())) {
                iterator.remove()
                modified = true
            }
        }
        return modified
    }
}

/** A TreeSet and its descending view share the same map. */
internal class TreeSet<E> private constructor(
    private val map: TreeMap<E, Boolean>,
    private val isDescending: Boolean
) : AbstractSet<E>(), NavigableSet<E> {
    constructor() : this(TreeMap<E, Boolean>(), false)
    constructor(comparator: Comparator<in E>?) : this(TreeMap<E, Boolean>(comparator), false)
    constructor(elements: Collection<E>) : this(TreeMap<E, Boolean>(), false) {
        addAll(elements)
    }

    override fun comparator(): @Platform Comparator<in E> {
        val order = map.comparator()
        return if (isDescending) Comparator<E> { a, b -> compareInOrder(order, b, a) } else order
    }

    override val size: Int get() = map.size
    override fun contains(element: E): Boolean = map.containsKey(element)
    override fun add(element: E): Boolean = map.put(element, true) == null
    override fun remove(element: E): Boolean = map.remove(element) != null
    override fun iterator(): MutableIterator<E> = TreeMapIterator(map, isDescending) { it.key }
    override fun descendingIterator(): @Platform MutableIterator<E> = TreeMapIterator(map, !isDescending) { it.key }
    override fun clear() = map.clear()

    override fun first(): @Platform E = if (isDescending) map.lastKey() else map.firstKey()
    override fun last(): @Platform E = if (isDescending) map.firstKey() else map.lastKey()

    // In reverse, what is lower is higher in the map's order.
    override fun lower(e: E): @Platform E = if (isDescending) map.higherKey(e) else map.lowerKey(e)
    override fun floor(e: E): @Platform E = if (isDescending) map.ceilingKey(e) else map.floorKey(e)
    override fun ceiling(e: E): @Platform E = if (isDescending) map.floorKey(e) else map.ceilingKey(e)
    override fun higher(e: E): @Platform E = if (isDescending) map.lowerKey(e) else map.higherKey(e)

    override fun pollFirst(): @Platform E = poll(isDescending)
    override fun pollLast(): @Platform E = poll(!isDescending)

    private fun poll(fromHigh: Boolean): E? {
        if (map.isEmpty()) return null
        return map.removeNodeAt(if (fromHigh) map.size - 1 else 0).key
    }

    override fun descendingSet(): @Platform NavigableSet<E> = TreeSet(map, !isDescending)
}
`;

/** The functions of `kotlin.collections` that create sorted maps and sets. */
export const SORTED_COLLECTION_FUNCTIONS_SOURCE = kotlin`
package kotlin.collections

import java.util.SortedMap
import java.util.SortedSet
import java.util.TreeMap
import java.util.TreeSet

fun <K : Comparable<K>, V> Map<out K, V>.toSortedMap(): SortedMap<K, V> = TreeMap<K, V>(this)

fun <K, V> Map<out K, V>.toSortedMap(comparator: Comparator<in K>): SortedMap<K, V> {
    val map = TreeMap<K, V>(comparator)
    map.putAll(this)
    return map
}

fun <K : Comparable<K>, V> sortedMapOf(vararg pairs: Pair<K, V>): SortedMap<K, V> {
    val map = TreeMap<K, V>()
    for ((key, value) in pairs) map.put(key, value)
    return map
}

fun <K, V> sortedMapOf(comparator: Comparator<in K>, vararg pairs: Pair<K, V>): SortedMap<K, V> {
    val map = TreeMap<K, V>(comparator)
    for ((key, value) in pairs) map.put(key, value)
    return map
}

fun <T> sortedSetOf(vararg elements: T): TreeSet<T> {
    val set = TreeSet<T>()
    for (element in elements) set.add(element)
    return set
}

fun <T> sortedSetOf(comparator: Comparator<in T>, vararg elements: T): TreeSet<T> {
    val set = TreeSet<T>(comparator)
    for (element in elements) set.add(element)
    return set
}

fun <T : Comparable<T>> Iterable<T>.toSortedSet(): SortedSet<T> {
    val set = TreeSet<T>()
    for (element in this) set.add(element)
    return set
}

fun <T> Iterable<T>.toSortedSet(comparator: Comparator<in T>): SortedSet<T> {
    val set = TreeSet<T>(comparator)
    for (element in this) set.add(element)
    return set
}

fun <T : Comparable<T>> Array<out T>.toSortedSet(): SortedSet<T> = asList().toSortedSet()
fun <T> Array<out T>.toSortedSet(comparator: Comparator<in T>): SortedSet<T> = asList().toSortedSet(comparator)
fun ByteArray.toSortedSet(): SortedSet<Byte> = asList().toSortedSet()
fun ShortArray.toSortedSet(): SortedSet<Short> = asList().toSortedSet()
fun IntArray.toSortedSet(): SortedSet<Int> = asList().toSortedSet()
fun LongArray.toSortedSet(): SortedSet<Long> = asList().toSortedSet()
fun FloatArray.toSortedSet(): SortedSet<Float> = asList().toSortedSet()
fun DoubleArray.toSortedSet(): SortedSet<Double> = asList().toSortedSet()
fun BooleanArray.toSortedSet(): SortedSet<Boolean> = asList().toSortedSet()
fun CharArray.toSortedSet(): SortedSet<Char> = asList().toSortedSet()
`;
