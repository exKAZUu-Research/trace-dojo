import { kotlin } from './source';

/** `kotlin.text.Regex` and its matches, as Kotlin/JVM provides them over `java.util.regex`. */
export const REGEX_SOURCE = kotlin`
package kotlin.text

enum class RegexOption { IGNORE_CASE, MULTILINE, LITERAL, UNIX_LINES, COMMENTS, DOT_MATCHES_ALL, CANON_EQ }

data class MatchGroup(val value: String, val range: IntRange)

interface MatchGroupCollection : Collection<MatchGroup?> {
    operator fun get(index: Int): MatchGroup?
}

interface MatchNamedGroupCollection : MatchGroupCollection {
    operator fun get(name: String): MatchGroup?
}

operator fun MatchGroupCollection.get(name: String): MatchGroup? {
    val namedGroups = this as? MatchNamedGroupCollection
        ?: throw UnsupportedOperationException("Retrieving groups by name is not supported on this platform.")
    return namedGroups[name]
}

interface MatchResult {
    val range: IntRange
    val value: String
    val groups: MatchGroupCollection
    val groupValues: List<String>
    val destructured: Destructured
        get() = Destructured(this)
    fun next(): MatchResult?

    class Destructured(val match: MatchResult) {
        operator fun component1(): String = match.groupValues[1]
        operator fun component2(): String = match.groupValues[2]
        operator fun component3(): String = match.groupValues[3]
        operator fun component4(): String = match.groupValues[4]
        operator fun component5(): String = match.groupValues[5]
        operator fun component6(): String = match.groupValues[6]
        operator fun component7(): String = match.groupValues[7]
        operator fun component8(): String = match.groupValues[8]
        operator fun component9(): String = match.groupValues[9]
        operator fun component10(): String = match.groupValues[10]
        fun toList(): List<String> = match.groupValues.subList(1, match.groupValues.size)
    }
}

internal class MatchGroups(private val list: List<MatchGroup?>, private val regex: Regex) :
    MatchNamedGroupCollection, Collection<MatchGroup?> by list {
    // Shown as a list, as Kotlin/JVM's groups are an AbstractCollection.
    override fun toString(): String = list.toString()
    override fun get(index: Int): MatchGroup? = list[index]
    override fun get(name: String): MatchGroup? {
        val index = regex.groupIndex(name)
        if (index < 0) throw IllegalArgumentException("No group with name <\$name>")
        return list[index]
    }
}

private class MatchList<T>(override val size: Int, private val read: (Int) -> T) : IndexedList<T>() {
    override fun get(index: Int): T {
        if (index !in 0 until size) throw IndexOutOfBoundsException("No group \$index")
        return read(index)
    }
}

internal external fun regexInputRevision(input: CharSequence): Int

internal class RegexInputSnapshot(private val input: CharSequence, private val regionEnd: Int = Int.MAX_VALUE) {
    private var revision = -1
    private var cached = ""
    fun text(): String {
        val current = regexInputRevision(input)
        if (current < 0 || current != revision) {
            cached = if (regionEnd != Int.MAX_VALUE && input.length > regionEnd) input.substring(0, regionEnd) else input.toString()
            revision = current
        }
        return cached
    }
}

/** A match, from the group boundaries \`data\` holds in pairs, the whole match's first, with -1 for a group that took no part. */
internal class MatcherMatchResult(private val regex: Regex, private val input: CharSequence, private val data: IntArray, private val snapshot: RegexInputSnapshot) : MatchResult {
    override val range: IntRange get() = data[0] until data[1]
    override val value: String get() = input.substring(data[0], data[1])
    private var cachedValues: List<String>? = null
    override val groupValues: List<String>
        get() = cachedValues ?: MatchList(data.size / 2) { index ->
            if (data[2 * index] < 0) "" else input.substring(data[2 * index], data[2 * index + 1])
        }.also { cachedValues = it }
    private var cachedGroups: MatchGroupCollection? = null
    override val groups: MatchGroupCollection
        get() = cachedGroups ?: MatchGroups(MatchList(data.size / 2) { index ->
            val start = data[2 * index]
            val end = data[2 * index + 1]
            if (start < 0) null else MatchGroup(input.substring(start, end), start until end)
        }, regex).also { cachedGroups = it }
    override fun next(): MatchResult? {
        val nextIndex = data[1] + if (data[0] == data[1]) 1 else 0
        return if (nextIndex <= input.length) regex.findFrom(input, nextIndex, snapshot) else null
    }
}

external class Regex {
    external constructor(pattern: String)
    external constructor(pattern: String, option: RegexOption)
    internal external constructor(pattern: String, options: Array<RegexOption>)
    external val pattern: String
    val options: Set<RegexOption>
        get() {
            val names = optionNames().split(' ')
            return RegexOption.entries.filter { it.name in names }.toSet()
        }
    internal external fun optionNames(): String
    internal external fun matchData(input: String, startIndex: Int, isWhole: Boolean, isSticky: Boolean = false): IntArray?
    internal external fun groupIndex(name: String): Int
    // A CharSequence reaches the native code as its String, as find's does.
    fun replace(input: CharSequence, replacement: String): String = replaceText(input.toString(), replacement, true)
    fun replaceFirst(input: CharSequence, replacement: String): String =
        replaceText(input.toString(), replacement, false)
    internal external fun replaceText(input: String, replacement: String, isGlobal: Boolean): String

    fun find(input: CharSequence, startIndex: Int = 0): MatchResult? {
        // Kotlin/JVM's find leaves the check to java.util.regex.Matcher.find, whose message this is.
        if (startIndex < 0 || startIndex > input.length) throw IndexOutOfBoundsException("Illegal start index")
        return findFrom(input, startIndex, RegexInputSnapshot(input))
    }

    internal fun findFrom(input: CharSequence, startIndex: Int, snapshot: RegexInputSnapshot): MatchResult? {
        val data = matchData(snapshot.text(), startIndex, false) ?: return null
        return MatcherMatchResult(this, input, data, snapshot)
    }

    fun findAll(input: CharSequence, startIndex: Int = 0): Sequence<MatchResult> {
        if (startIndex < 0 || startIndex > input.length)
            throw IndexOutOfBoundsException("Start index out of bounds: $startIndex, input length: \${input.length}")
        return sequence {
            if (startIndex > input.length) throw IndexOutOfBoundsException("Illegal start index")
            val snapshot = RegexInputSnapshot(input)
            var position = startIndex
            while (position <= input.length) {
                val data = matchData(snapshot.text(), position, false) ?: break
                yield(MatcherMatchResult(this@Regex, input, data, snapshot))
                position = data[1] + if (data[0] == data[1]) 1 else 0
            }
        }
    }

    fun matchAt(input: CharSequence, index: Int): MatchResult? {
        if (index < 0 || index > input.length) throw IndexOutOfBoundsException("start")
        val snapshot = RegexInputSnapshot(input)
        val data = matchData(snapshot.text(), index, false, true) ?: return null
        return MatcherMatchResult(this, input, data, snapshot)
    }

    fun matchesAt(input: CharSequence, index: Int): Boolean = matchAt(input, index) != null

    fun matchEntire(input: CharSequence): MatchResult? {
        val snapshot = RegexInputSnapshot(input)
        val data = matchData(snapshot.text(), 0, true) ?: return null
        return MatcherMatchResult(this, input, data, snapshot)
    }

    infix fun matches(input: CharSequence): Boolean = matchData(input.toString(), 0, true) != null

    fun containsMatchIn(input: CharSequence): Boolean = matchData(input.toString(), 0, false) != null

    fun replace(input: CharSequence, transform: (MatchResult) -> CharSequence): String {
        var match: MatchResult? = find(input) ?: return input.toString()
        var lastStart = 0
        val length = input.length
        val builder = StringBuilder(length)
        do {
            val found = match!!
            builder.append(input.substring(lastStart, found.range.start))
            builder.append(transform(found))
            lastStart = found.range.endInclusive + 1
            match = found.next()
        } while (lastStart < length && match != null)
        if (lastStart < length) builder.append(input.substring(lastStart, length))
        return builder.toString()
    }

    fun split(input: CharSequence, limit: Int = 0): List<String> {
        require(limit >= 0) { "Limit must be non-negative, but was \$limit" }
        if (limit == 1) return listOf(input.toString())
        val text = input.toString()
        var match = matchData(text, 0, false) ?: return listOf(text)
        val result = ArrayList<String>()
        var lastStart = 0
        while (true) {
            result.add(input.substring(lastStart, match[0]))
            lastStart = match[1]
            val next = lastStart + if (match[0] == lastStart) 1 else 0
            if (result.size == limit - 1 || next > text.length) break
            match = matchData(text, next, false) ?: break
        }
        result.add(input.substring(lastStart, input.length))
        return result
    }

    fun splitToSequence(input: CharSequence, limit: Int = 0): Sequence<String> {
        require(limit >= 0) { "Limit must be non-negative, but was \$limit" }
        return sequence {
            val regionEnd = input.length
            val snapshot = RegexInputSnapshot(input, regionEnd)
            var lastStart = 0
            var position = 0
            var count = 0
            while (limit != 1 && position <= regionEnd && (limit == 0 || count < limit - 1)) {
                val text = snapshot.text()
                val match = if (position <= text.length) matchData(text, position, false) else null
                if (match == null) {
                    if (text.length < regionEnd) throw StringIndexOutOfBoundsException(
                        "Index \${maxOf(position, text.length)} out of bounds for length \${text.length}"
                    )
                    break
                }
                yield(input.substring(lastStart, match[0]))
                count++
                lastStart = match[1]
                position = lastStart + if (match[0] == lastStart) 1 else 0
            }
            yield(input.substring(lastStart, input.length))
        }
    }

    override fun toString(): String = pattern

    companion object {
        fun fromLiteral(literal: String): Regex = Regex(literal, RegexOption.LITERAL)
        // java.util.regex.Pattern.quote, which ends the quotation around each \\E the literal holds.
        fun escape(literal: String): String =
            "\\\\Q" + literal.replace("\\\\E", "\\\\E\\\\\\\\E\\\\Q") + "\\\\E"
        external fun escapeReplacement(literal: String): String
    }
}

fun String.toRegex(): Regex = Regex(this)
fun String.toRegex(option: RegexOption): Regex = Regex(this, option)
// Regex's constructor of a set of options, whose elements reach the native code as an array: only Kotlin code can
// iterate every kind of set.
fun Regex(pattern: String, options: Set<RegexOption>): Regex = Regex(pattern, options.toTypedArray())
fun String.toRegex(options: Set<RegexOption>): Regex = Regex(this, options)
fun CharSequence.replace(regex: Regex, replacement: String): String = regex.replace(this, replacement)
fun CharSequence.replace(regex: Regex, transform: (MatchResult) -> CharSequence): String = regex.replace(this, transform)
fun CharSequence.replaceFirst(regex: Regex, replacement: String): String = regex.replaceFirst(this, replacement)
fun CharSequence.split(regex: Regex, limit: Int = 0): List<String> = regex.split(this, limit)
fun CharSequence.splitToSequence(regex: Regex, limit: Int = 0): Sequence<String> = regex.splitToSequence(this, limit)
infix fun CharSequence.matches(regex: Regex): Boolean = regex.matches(this)
operator fun CharSequence.contains(regex: Regex): Boolean = regex.containsMatchIn(this)
`;
