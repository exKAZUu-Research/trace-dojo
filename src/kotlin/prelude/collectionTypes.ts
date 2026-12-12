import { kotlin } from './source';

/** The interfaces and classes of `kotlin.collections`, whose implementations are natives. */
export const COLLECTION_TYPES_SOURCE = kotlin`
package kotlin.collections

interface Iterator<out T> {
    operator fun next(): T
    operator fun hasNext(): Boolean
}

interface MutableIterator<out T> : Iterator<T> {
    fun remove()
}

interface ListIterator<out T> : Iterator<T> {
    fun hasPrevious(): Boolean
    fun previous(): T
    fun nextIndex(): Int
    fun previousIndex(): Int
}

interface MutableListIterator<T> : ListIterator<T>, MutableIterator<T> {
    fun add(element: T)
    fun set(element: T)
}

interface Iterable<out T> {
    operator fun iterator(): Iterator<T>
}

interface MutableIterable<out T> : Iterable<T> {
    override fun iterator(): MutableIterator<T>
}

interface Collection<out E> : Iterable<E> {
    val size: Int
    fun isEmpty(): Boolean
    operator fun contains(element: E): Boolean
    fun containsAll(elements: Collection<E>): Boolean
}

interface MutableCollection<E> : Collection<E>, MutableIterable<E> {
    override fun iterator(): MutableIterator<E>
    fun add(element: E): Boolean
    fun remove(element: E): Boolean
    fun addAll(elements: Collection<E>): Boolean
    fun removeAll(elements: Collection<E>): Boolean
    fun retainAll(elements: Collection<E>): Boolean
    fun clear()
}

interface List<out E> : Collection<E> {
    operator fun get(index: Int): E
    fun indexOf(element: E): Int
    fun lastIndexOf(element: E): Int
    fun listIterator(): ListIterator<E>
    fun listIterator(index: Int): ListIterator<E>
    fun subList(fromIndex: Int, toIndex: Int): List<E>
}

interface MutableList<E> : List<E>, MutableCollection<E> {
    fun add(index: Int, element: E)
    @JavaDefaultMethod
    @PositionalArgumentsOnly
    fun replaceAll(operator: (E) -> E) {
        val iterator = listIterator()
        while (iterator.hasNext()) iterator.set(operator(iterator.next()))
    }
    fun removeAt(index: Int): E
    operator fun set(index: Int, element: E): E
    fun addAll(index: Int, elements: Collection<E>): Boolean
    override fun listIterator(): MutableListIterator<E>
    override fun listIterator(index: Int): MutableListIterator<E>
    override fun subList(fromIndex: Int, toIndex: Int): MutableList<E>
}

interface Set<out E> : Collection<E>

interface MutableSet<E> : Set<E>, MutableCollection<E>

interface Map<K, out V> {
    val size: Int
    fun isEmpty(): Boolean
    fun containsKey(key: K): Boolean
    fun containsValue(value: V): Boolean
    operator fun get(key: K): V?
    val keys: Set<K>
    val values: Collection<V>
    val entries: Set<Map.Entry<K, V>>
    interface Entry<out K, out V> {
        val key: K
        val value: V
    }
}

interface MutableMap<K, V> : Map<K, V> {
    fun put(key: K, value: V): V?
    fun remove(key: K): V?
    @JavaDefaultMethod
    @PositionalArgumentsOnly
    fun putIfAbsent(key: K, value: V): V? {
        val current = get(key)
        return current ?: put(key, value)
    }

    @JavaDefaultMethod
    @PositionalArgumentsOnly
    fun replace(key: K, value: V): V? = if (get(key) != null || containsKey(key)) put(key, value) else null

    @JavaDefaultMethod
    @PositionalArgumentsOnly
    fun replace(key: K, oldValue: V, newValue: V): Boolean {
        val current = get(key)
        if (current != oldValue || (current == null && !containsKey(key))) return false
        put(key, newValue)
        return true
    }

    @JavaDefaultMethod
    fun remove(key: K, value: V): Boolean {
        val current = get(key)
        if (current != value || (current == null && !containsKey(key))) return false
        remove(key)
        return true
    }
    @JavaDefaultMethod
    @PositionalArgumentsOnly
    fun merge(
        key: K,
        value: V & Any,
        remappingFunction: (V & Any, V & Any) -> V?
    ): V? {
        val old = get(key)
        val new = if (old == null) value else checkRemapping { remappingFunction(old, value) }
        if (new == null) remove(key) else put(key, new)
        return new
    }

    @JavaDefaultMethod
    @PositionalArgumentsOnly
    fun compute(key: K, remappingFunction: (K, V?) -> V?): V? {
        val old = get(key)
        val new = checkRemapping { remappingFunction(key, old) }
        if (new == null) {
            if (old != null || containsKey(key)) remove(key)
            return null
        }
        put(key, new)
        return new
    }

    @JavaDefaultMethod
    @PositionalArgumentsOnly
    fun computeIfAbsent(key: K, mappingFunction: (K) -> V): V {
        val current = get(key)
        if (current != null) return current
        val new = checkRemapping { mappingFunction(key) }
        if (new != null) put(key, new)
        return new
    }

    @JavaDefaultMethod
    @PositionalArgumentsOnly
    fun computeIfPresent(key: K, remappingFunction: (K, V & Any) -> V?): V? {
        val old = get(key) ?: return null
        val new = checkRemapping { remappingFunction(key, old) }
        if (new == null) remove(key) else put(key, new)
        return new
    }

    @JavaDefaultMethod
    @PositionalArgumentsOnly
    fun replaceAll(function: (K, V) -> V) {
        for (entry in entries) checkRemapping { entry.setValue(function(entry.key, entry.value)) }
    }

    fun putAll(from: Map<out K, V>)
    fun clear()
    override val keys: MutableSet<K>
    override val values: MutableCollection<V>
    override val entries: MutableSet<MutableMap.MutableEntry<K, V>>
    interface MutableEntry<K, V> : Map.Entry<K, V> {
        fun setValue(newValue: V): V
    }
}

private inline fun <R> MutableMap<*, *>.checkRemapping(remap: () -> R): R {
    val before = remappingVersion()
    val result = remap()
    if (before != remappingVersion()) throw ConcurrentModificationException()
    return result
}

private fun MutableMap<*, *>.remappingVersion(): Int? =
    if (this is java.util.TreeMap<*, *>) modCount else hashMapModCount(this)

internal external fun hashMapModCount(map: Map<*, *>): Int?

interface RandomAccess
`;
