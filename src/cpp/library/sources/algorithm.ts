import type { LibrarySource } from '../librarySources';
import { ITERATOR_TRAITS } from './iterator';
import { TYPE_TRAITS } from './typeTraits';

/**
 * The algorithms of `<algorithm>` and `<numeric>` that are plain loops over iterators, each written once with the
 * overloads libc++ declares. Those that permute elements in an order the standard leaves unspecified (`partition`,
 * the heap functions, `partial_sort`, `partial_sort_copy`, `nth_element`) follow libc++'s steps, as programs print the
 * order they leave.
 */
export const ALGORITHM: LibrarySource = {
  names: [
    'for_each_n',
    'mismatch',
    'find_end',
    'find_first_of',
    'adjacent_find',
    'search',
    'search_n',
    'is_permutation',
    'lexicographical_compare',
    'lexicographical_compare_three_way',
    'copy_n',
    'fill_n',
    'remove_copy',
    'remove_copy_if',
    'replace_copy',
    'replace_copy_if',
    'swap_ranges',
    'reverse_copy',
    'rotate_copy',
    'shift_left',
    'shift_right',
    'unique_copy',
    'is_partitioned',
    'partition',
    'stable_partition',
    'partition_copy',
    'partition_point',
    'is_sorted',
    'is_sorted_until',
    'partial_sort',
    'partial_sort_copy',
    'nth_element',
    'equal_range',
    'merge',
    'inplace_merge',
    'includes',
    'set_difference',
    'set_intersection',
    'set_symmetric_difference',
    'set_union',
    'is_heap',
    'is_heap_until',
    'make_heap',
    'push_heap',
    'pop_heap',
    'sort_heap',
    'minmax_element',
    'adjacent_difference',
    'reduce',
    'transform_reduce',
    'inclusive_scan',
    'exclusive_scan',
    'transform_inclusive_scan',
    'transform_exclusive_scan',
    'midpoint',
  ],
  uses: [TYPE_TRAITS],
  source: String.raw`
struct __less {
  template <class T, class U>
  constexpr bool operator()(const T& a, const U& b) const {
    return a < b;
  }
};
struct __equal_to {
  template <class T, class U>
  constexpr bool operator()(const T& a, const U& b) const {
    return a == b;
  }
};
struct __three_way {
  template <class T, class U>
  constexpr auto operator()(const T& a, const U& b) const {
    return a <=> b;
  }
};
struct __plus {
  template <class T, class U>
  constexpr auto operator()(T&& a, U&& b) const {
    return std::forward<T>(a) + std::forward<U>(b);
  }
};
struct __minus {
  template <class T, class U>
  constexpr auto operator()(T&& a, U&& b) const {
    return std::forward<T>(a) - std::forward<U>(b);
  }
};
struct __multiplies {
  template <class T, class U>
  constexpr auto operator()(T&& a, U&& b) const {
    return std::forward<T>(a) * std::forward<U>(b);
  }
};

template <class I>
using __iter_value = remove_cvref_t<decltype(*declval<I&>())>;
template <class I>
concept __bidirectional = requires(I i) { --i; };

// Non-modifying sequence operations ---------------------------------------------------------------------------------

template <class I, class N, class F>
constexpr I for_each_n(I first, N n, F f) {
  for (; n > 0; --n, ++first) f(*first);
  return first;
}

template <class I1, class I2, class P>
constexpr std::pair<I1, I2> mismatch(I1 first1, I1 last1, I2 first2, P pred) {
  for (; first1 != last1 && pred(*first1, *first2); ++first1, ++first2) {}
  return std::pair<I1, I2>(first1, first2);
}
template <class I1, class I2>
constexpr std::pair<I1, I2> mismatch(I1 first1, I1 last1, I2 first2) {
  return std::mismatch(first1, last1, first2, __equal_to{});
}
template <class I1, class I2, class P>
constexpr std::pair<I1, I2> mismatch(I1 first1, I1 last1, I2 first2, I2 last2, P pred) {
  for (; first1 != last1 && first2 != last2 && pred(*first1, *first2); ++first1, ++first2) {}
  return std::pair<I1, I2>(first1, first2);
}
template <class I1, class I2>
constexpr std::pair<I1, I2> mismatch(I1 first1, I1 last1, I2 first2, I2 last2) {
  return std::mismatch(first1, last1, first2, last2, __equal_to{});
}

template <class I1, class I2, class P>
constexpr I1 search(I1 first1, I1 last1, I2 first2, I2 last2, P pred) {
  for (;; ++first1) {
    I1 it1 = first1;
    for (I2 it2 = first2;; ++it1, ++it2) {
      if (it2 == last2) return first1;
      if (it1 == last1) return last1;
      if (!pred(*it1, *it2)) break;
    }
  }
}
template <class I1, class I2>
constexpr I1 search(I1 first1, I1 last1, I2 first2, I2 last2) {
  return std::search(first1, last1, first2, last2, __equal_to{});
}

template <class I1, class I2, class P>
constexpr I1 find_end(I1 first1, I1 last1, I2 first2, I2 last2, P pred) {
  if (first2 == last2) return last1;
  I1 result = last1;
  for (;; ++first1) {
    I1 found = std::search(first1, last1, first2, last2, pred);
    if (found == last1) return result;
    result = found;
    first1 = found;
  }
}
template <class I1, class I2>
constexpr I1 find_end(I1 first1, I1 last1, I2 first2, I2 last2) {
  return std::find_end(first1, last1, first2, last2, __equal_to{});
}

template <class I1, class I2, class P>
constexpr I1 find_first_of(I1 first1, I1 last1, I2 first2, I2 last2, P pred) {
  for (; first1 != last1; ++first1)
    for (I2 it = first2; it != last2; ++it)
      if (pred(*first1, *it)) return first1;
  return last1;
}
template <class I1, class I2>
constexpr I1 find_first_of(I1 first1, I1 last1, I2 first2, I2 last2) {
  return std::find_first_of(first1, last1, first2, last2, __equal_to{});
}

template <class I, class P>
constexpr I adjacent_find(I first, I last, P pred) {
  if (first == last) return last;
  for (I next = first; ++next != last; ++first)
    if (pred(*first, *next)) return first;
  return last;
}
template <class I>
constexpr I adjacent_find(I first, I last) {
  return std::adjacent_find(first, last, __equal_to{});
}

template <class I, class N, class T, class P>
constexpr I search_n(I first, I last, N count, const T& value, P pred) {
  if (count <= 0) return first;
  for (; first != last; ++first) {
    if (!pred(*first, value)) continue;
    I start = first;
    N matched = 1;
    for (;;) {
      if (matched == count) return start;
      if (++first == last) return last;
      if (!pred(*first, value)) break;
      ++matched;
    }
  }
  return last;
}
template <class I, class N, class T>
constexpr I search_n(I first, I last, N count, const T& value) {
  return std::search_n(first, last, count, value, __equal_to{});
}

template <class I1, class I2, class P>
constexpr bool is_permutation(I1 first1, I1 last1, I2 first2, I2 last2, P pred) {
  for (; first1 != last1 && first2 != last2 && pred(*first1, *first2); ++first1, ++first2) {}
  long length1 = 0;
  long length2 = 0;
  for (I1 it = first1; it != last1; ++it) ++length1;
  for (I2 it = first2; it != last2; ++it) ++length2;
  if (length1 != length2) return false;
  for (I1 it = first1; it != last1; ++it) {
    bool counted = false;
    for (I1 seen = first1; seen != it; ++seen)
      if (pred(*seen, *it)) counted = true;
    if (counted) continue;
    long count1 = 0;
    long count2 = 0;
    for (I1 other = it; other != last1; ++other)
      if (pred(*it, *other)) ++count1;
    for (I2 other = first2; other != last2; ++other)
      if (pred(*it, *other)) ++count2;
    if (count1 != count2) return false;
  }
  return true;
}
template <class I1, class I2>
constexpr bool is_permutation(I1 first1, I1 last1, I2 first2, I2 last2) {
  return std::is_permutation(first1, last1, first2, last2, __equal_to{});
}
template <class I1, class I2, class P>
constexpr bool is_permutation(I1 first1, I1 last1, I2 first2, P pred) {
  I2 last2 = first2;
  for (I1 it = first1; it != last1; ++it) ++last2;
  return std::is_permutation(first1, last1, first2, last2, pred);
}
template <class I1, class I2>
constexpr bool is_permutation(I1 first1, I1 last1, I2 first2) {
  return std::is_permutation(first1, last1, first2, __equal_to{});
}

template <class I1, class I2, class C>
constexpr bool lexicographical_compare(I1 first1, I1 last1, I2 first2, I2 last2, C comp) {
  for (; first2 != last2; ++first1, ++first2) {
    if (first1 == last1 || comp(*first1, *first2)) return true;
    if (comp(*first2, *first1)) return false;
  }
  return false;
}
template <class I1, class I2>
constexpr bool lexicographical_compare(I1 first1, I1 last1, I2 first2, I2 last2) {
  return std::lexicographical_compare(first1, last1, first2, last2, __less{});
}

template <class I1, class I2, class C>
constexpr auto lexicographical_compare_three_way(I1 first1, I1 last1, I2 first2, I2 last2, C comp)
    -> decltype(comp(*first1, *first2)) {
  for (; first1 != last1 && first2 != last2; ++first1, ++first2) {
    auto order = comp(*first1, *first2);
    if (order != 0) return order;
  }
  if (first1 != last1) return std::strong_ordering::greater;
  if (first2 != last2) return std::strong_ordering::less;
  return std::strong_ordering::equal;
}
template <class I1, class I2>
constexpr auto lexicographical_compare_three_way(I1 first1, I1 last1, I2 first2, I2 last2) {
  return std::lexicographical_compare_three_way(first1, last1, first2, last2, __three_way{});
}

// Modifying sequence operations -------------------------------------------------------------------------------------

template <class I, class N, class O>
constexpr O copy_n(I first, N n, O out) {
  if (n > 0) {
    *out = *first;
    ++out;
    for (--n; n > 0; --n) {
      ++first;
      *out = *first;
      ++out;
    }
  }
  return out;
}

template <class O, class N, class T>
constexpr O fill_n(O first, N n, const T& value) {
  for (; n > 0; ++first, --n) *first = value;
  return first;
}

template <class I, class O, class P>
constexpr O remove_copy_if(I first, I last, O out, P pred) {
  for (; first != last; ++first)
    if (!pred(*first)) {
      *out = *first;
      ++out;
    }
  return out;
}
template <class I, class O, class T>
constexpr O remove_copy(I first, I last, O out, const T& value) {
  for (; first != last; ++first)
    if (!(*first == value)) {
      *out = *first;
      ++out;
    }
  return out;
}

template <class I, class O, class P, class T>
constexpr O replace_copy_if(I first, I last, O out, P pred, const T& new_value) {
  for (; first != last; ++first, ++out) {
    if (pred(*first)) *out = new_value;
    else *out = *first;
  }
  return out;
}
template <class I, class O, class T>
constexpr O replace_copy(I first, I last, O out, const T& old_value, const T& new_value) {
  for (; first != last; ++first, ++out) {
    if (*first == old_value) *out = new_value;
    else *out = *first;
  }
  return out;
}

template <class I1, class I2>
constexpr I2 swap_ranges(I1 first1, I1 last1, I2 first2) {
  for (; first1 != last1; ++first1, ++first2) std::iter_swap(first1, first2);
  return first2;
}

template <class I, class O>
constexpr O reverse_copy(I first, I last, O out) {
  for (; first != last; ++out) {
    --last;
    *out = *last;
  }
  return out;
}

template <class I, class O>
constexpr O rotate_copy(I first, I middle, I last, O out) {
  for (I it = middle; it != last; ++it, ++out) *out = *it;
  for (; first != middle; ++first, ++out) *out = *first;
  return out;
}

template <class I, class N>
constexpr I shift_left(I first, I last, N n) {
  if (n <= 0) return last;
  I source = first;
  for (; n > 0; --n, ++source)
    if (source == last) return first;
  for (; source != last; ++first, ++source) *first = std::move(*source);
  return first;
}
template <class I, class N>
constexpr I shift_right(I first, I last, N n) {
  if (n <= 0) return first;
  if constexpr (__bidirectional<I>) {
    I end = last;
    for (; n > 0; --n, --end)
      if (end == first) return last;
    I result = last;
    while (end != first) *--result = std::move(*--end);
    return result;
  } else {
    long length = 0;
    for (I it = first; it != last; ++it) ++length;
    if (n >= length) return last;
    I middle = first;
    for (long i = n; i < length; ++i) ++middle;
    return std::rotate(first, middle, last);
  }
}

template <class I, class O, class P>
constexpr O unique_copy(I first, I last, O out, P pred) {
  if (first == last) return out;
  __iter_value<I> kept = *first;
  *out = kept;
  ++out;
  for (++first; first != last; ++first)
    if (!pred(kept, *first)) {
      kept = *first;
      *out = kept;
      ++out;
    }
  return out;
}
template <class I, class O>
constexpr O unique_copy(I first, I last, O out) {
  return std::unique_copy(first, last, out, __equal_to{});
}

// Partitioning ------------------------------------------------------------------------------------------------------

template <class I, class P>
constexpr bool is_partitioned(I first, I last, P pred) {
  for (; first != last && pred(*first); ++first) {}
  for (; first != last; ++first)
    if (pred(*first)) return false;
  return true;
}

template <class I, class P>
constexpr I partition(I first, I last, P pred) {
  if constexpr (__bidirectional<I>) {
    for (;;) {
      for (;; ++first) {
        if (first == last) return first;
        if (!pred(*first)) break;
      }
      do {
        if (first == --last) return first;
      } while (!pred(*last));
      std::iter_swap(first, last);
      ++first;
    }
  } else {
    for (;; ++first) {
      if (first == last) return first;
      if (!pred(*first)) break;
    }
    for (I it = first; ++it != last;)
      if (pred(*it)) {
        std::iter_swap(first, it);
        ++first;
      }
    return first;
  }
}

template <class I, class P>
I __stable_partition(I first, I last, P& pred, long length) {
  if (length == 1) return pred(*first) ? last : first;
  I middle = first;
  for (long i = 0; i < length / 2; ++i) ++middle;
  I left = __stable_partition(first, middle, pred, length / 2);
  I right = __stable_partition(middle, last, pred, length - length / 2);
  return std::rotate(left, middle, right);
}
template <class I, class P>
I stable_partition(I first, I last, P pred) {
  long length = 0;
  for (I it = first; it != last; ++it) ++length;
  if (length == 0) return first;
  return __stable_partition(first, last, pred, length);
}

template <class I, class O1, class O2, class P>
constexpr std::pair<O1, O2> partition_copy(I first, I last, O1 out_true, O2 out_false, P pred) {
  for (; first != last; ++first) {
    if (pred(*first)) {
      *out_true = *first;
      ++out_true;
    } else {
      *out_false = *first;
      ++out_false;
    }
  }
  return std::pair<O1, O2>(out_true, out_false);
}

template <class I, class P>
constexpr I partition_point(I first, I last, P pred) {
  long length = 0;
  for (I it = first; it != last; ++it) ++length;
  while (length > 0) {
    long half = length / 2;
    I middle = first;
    for (long i = 0; i < half; ++i) ++middle;
    if (pred(*middle)) {
      first = ++middle;
      length -= half + 1;
    } else {
      length = half;
    }
  }
  return first;
}

// Sorting -----------------------------------------------------------------------------------------------------------

template <class I, class C>
constexpr I is_sorted_until(I first, I last, C comp) {
  if (first == last) return last;
  for (I next = first; ++next != last; first = next)
    if (comp(*next, *first)) return next;
  return last;
}
template <class I>
constexpr I is_sorted_until(I first, I last) {
  return std::is_sorted_until(first, last, __less{});
}
template <class I, class C>
constexpr bool is_sorted(I first, I last, C comp) {
  return std::is_sorted_until(first, last, comp) == last;
}
template <class I>
constexpr bool is_sorted(I first, I last) {
  return std::is_sorted_until(first, last, __less{}) == last;
}

template <class I, class C>
constexpr void __sift_down(I first, C& comp, long length, I start) {
  long child = start - first;
  if (length < 2 || (length - 2) / 2 < child) return;
  child = 2 * child + 1;
  I child_it = first + child;
  if (child + 1 < length && comp(*child_it, *(child_it + 1))) {
    ++child_it;
    ++child;
  }
  if (comp(*child_it, *start)) return;
  __iter_value<I> top(std::move(*start));
  do {
    *start = std::move(*child_it);
    start = child_it;
    if ((length - 2) / 2 < child) break;
    child = 2 * child + 1;
    child_it = first + child;
    if (child + 1 < length && comp(*child_it, *(child_it + 1))) {
      ++child_it;
      ++child;
    }
  } while (!comp(*child_it, top));
  *start = std::move(top);
}
template <class I, class C>
constexpr I __floyd_sift_down(I first, C& comp, long length) {
  I hole = first;
  I child_it = first;
  long child = 0;
  for (;;) {
    child_it += child + 1;
    child = 2 * child + 1;
    if (child + 1 < length && comp(*child_it, *(child_it + 1))) {
      ++child_it;
      ++child;
    }
    *hole = std::move(*child_it);
    hole = child_it;
    if (child > (length - 2) / 2) return hole;
  }
}
template <class I, class C>
constexpr void __sift_up(I first, I last, C& comp, long length) {
  if (length < 2) return;
  length = (length - 2) / 2;
  I parent = first + length;
  if (!comp(*parent, *--last)) return;
  __iter_value<I> value(std::move(*last));
  do {
    *last = std::move(*parent);
    last = parent;
    if (length == 0) break;
    length = (length - 1) / 2;
    parent = first + length;
  } while (comp(*parent, value));
  *last = std::move(value);
}
template <class I, class C>
constexpr void __pop_heap(I first, I last, C& comp, long length) {
  if (length < 2) return;
  __iter_value<I> top(std::move(*first));
  I hole = __floyd_sift_down(first, comp, length);
  --last;
  if (hole == last) {
    *hole = std::move(top);
  } else {
    *hole = std::move(*last);
    ++hole;
    *last = std::move(top);
    __sift_up(first, hole, comp, hole - first);
  }
}

template <class I, class C>
constexpr void make_heap(I first, I last, C comp) {
  long length = last - first;
  if (length < 2) return;
  // libc++ sifts an even-length range of arithmetic values without its last element, then sifts that element up.
  constexpr bool arithmetic = is_arithmetic_v<__iter_value<I>>;
  long sifted = arithmetic && length % 2 == 0 ? length - 1 : length;
  for (long start = (sifted - 2) / 2; start >= 0; --start) __sift_down(first, comp, sifted, first + start);
  if (arithmetic) __sift_up(first, last, comp, length);
}
template <class I>
constexpr void make_heap(I first, I last) {
  std::make_heap(first, last, __less{});
}
template <class I, class C>
constexpr void push_heap(I first, I last, C comp) {
  __sift_up(first, last, comp, last - first);
}
template <class I>
constexpr void push_heap(I first, I last) {
  std::push_heap(first, last, __less{});
}
template <class I, class C>
constexpr void pop_heap(I first, I last, C comp) {
  __pop_heap(first, last, comp, last - first);
}
template <class I>
constexpr void pop_heap(I first, I last) {
  std::pop_heap(first, last, __less{});
}
template <class I, class C>
constexpr void sort_heap(I first, I last, C comp) {
  for (long length = last - first; length > 1; --last, --length) __pop_heap(first, last, comp, length);
}
template <class I>
constexpr void sort_heap(I first, I last) {
  std::sort_heap(first, last, __less{});
}
template <class I, class C>
constexpr I is_heap_until(I first, I last, C comp) {
  long length = last - first;
  for (long child = 1; child < length; ++child)
    if (comp(*(first + (child - 1) / 2), *(first + child))) return first + child;
  return last;
}
template <class I>
constexpr I is_heap_until(I first, I last) {
  return std::is_heap_until(first, last, __less{});
}
template <class I, class C>
constexpr bool is_heap(I first, I last, C comp) {
  return std::is_heap_until(first, last, comp) == last;
}
template <class I>
constexpr bool is_heap(I first, I last) {
  return std::is_heap_until(first, last, __less{}) == last;
}

template <class I, class C>
constexpr void partial_sort(I first, I middle, I last, C comp) {
  if (first == middle) return;
  std::make_heap(first, middle, comp);
  long length = middle - first;
  for (I it = middle; it != last; ++it)
    if (comp(*it, *first)) {
      std::iter_swap(it, first);
      __sift_down(first, comp, length, first);
    }
  std::sort_heap(first, middle, comp);
}
template <class I>
constexpr void partial_sort(I first, I middle, I last) {
  std::partial_sort(first, middle, last, __less{});
}

template <class I, class R, class C>
constexpr R partial_sort_copy(I first, I last, R result_first, R result_last, C comp) {
  R result = result_first;
  if (result == result_last) return result;
  for (; first != last && result != result_last; ++first, ++result) *result = *first;
  std::make_heap(result_first, result, comp);
  long length = result - result_first;
  for (; first != last; ++first)
    if (comp(*first, *result_first)) {
      *result_first = *first;
      __sift_down(result_first, comp, length, result_first);
    }
  std::sort_heap(result_first, result, comp);
  return result;
}
template <class I, class R>
constexpr R partial_sort_copy(I first, I last, R result_first, R result_last) {
  return std::partial_sort_copy(first, last, result_first, result_last, __less{});
}

template <class I, class C>
constexpr bool __sort3(I x, I y, I z, C& comp) {
  if (!comp(*y, *x)) {
    if (!comp(*z, *y)) return false;
    std::iter_swap(y, z);
    if (comp(*y, *x)) std::iter_swap(x, y);
    return true;
  }
  if (comp(*z, *y)) {
    std::iter_swap(x, z);
    return true;
  }
  std::iter_swap(x, y);
  if (comp(*z, *y)) std::iter_swap(y, z);
  return true;
}
template <class I, class C>
constexpr void __selection_sort(I first, I last, C& comp) {
  for (I lm1 = last - 1; first != lm1; ++first) {
    I min = first;
    for (I it = first + 1; it != last; ++it)
      if (comp(*it, *min)) min = it;
    if (min != first) std::iter_swap(first, min);
  }
}
template <class I, class C>
constexpr bool __nth_element_find_guard(I& i, I& j, I m, C& comp) {
  while (true) {
    if (i == --j) return false;
    if (comp(*j, *m)) return true;
  }
}
template <class I, class C>
constexpr void nth_element(I first, I nth, I last, C comp) {
  while (true) {
    if (nth == last) return;
    long len = last - first;
    switch (len) {
      case 0:
      case 1:
        return;
      case 2:
        if (comp(*--last, *first)) std::iter_swap(first, last);
        return;
      case 3: {
        I m = first;
        __sort3(first, ++m, --last, comp);
        return;
      }
    }
    if (len <= 7) {
      __selection_sort(first, last, comp);
      return;
    }
    I m = first + len / 2;
    I lm1 = last;
    unsigned swaps = __sort3(first, m, --lm1, comp);
    I i = first;
    I j = lm1;
    if (!comp(*i, *m)) {
      if (__nth_element_find_guard(i, j, m, comp)) {
        std::iter_swap(i, j);
        ++swaps;
      } else {
        ++i;
        j = last;
        if (!comp(*first, *--j)) {
          while (true) {
            if (i == j) return;
            if (comp(*first, *i)) {
              std::iter_swap(i, j);
              ++swaps;
              ++i;
              break;
            }
            ++i;
          }
        }
        if (i == j) return;
        while (true) {
          while (!comp(*first, *i)) ++i;
          do --j;
          while (comp(*first, *j));
          if (i >= j) break;
          std::iter_swap(i, j);
          ++swaps;
          ++i;
        }
        if (nth < i) return;
        first = i;
        continue;
      }
    }
    ++i;
    if (i < j) {
      while (true) {
        while (comp(*i, *m)) ++i;
        do --j;
        while (!comp(*j, *m));
        if (i >= j) break;
        std::iter_swap(i, j);
        ++swaps;
        if (m == i) m = j;
        ++i;
      }
    }
    if (i != m && comp(*m, *i)) {
      std::iter_swap(i, m);
      ++swaps;
    }
    if (nth == i) return;
    if (swaps == 0) {
      j = m = nth < i ? first : i;
      I end = nth < i ? i : last;
      while (true) {
        if (++j == end) return;
        if (comp(*j, *m)) break;
        m = j;
      }
    }
    if (nth < i) last = i;
    else first = ++i;
  }
}
template <class I>
constexpr void nth_element(I first, I nth, I last) {
  std::nth_element(first, nth, last, __less{});
}

template <class I, class T, class C>
constexpr std::pair<I, I> equal_range(I first, I last, const T& value, C comp) {
  return std::pair<I, I>(std::lower_bound(first, last, value, comp), std::upper_bound(first, last, value, comp));
}
template <class I, class T>
constexpr std::pair<I, I> equal_range(I first, I last, const T& value) {
  return std::pair<I, I>(std::lower_bound(first, last, value), std::upper_bound(first, last, value));
}

template <class I, class C>
constexpr std::pair<I, I> minmax_element(I first, I last, C comp) {
  I low = first;
  I high = first;
  if (first == last) return std::pair<I, I>(low, high);
  for (++first; first != last; ++first) {
    if (comp(*first, *low)) low = first;
    if (!comp(*first, *high)) high = first;
  }
  return std::pair<I, I>(low, high);
}
template <class I>
constexpr std::pair<I, I> minmax_element(I first, I last) {
  return std::minmax_element(first, last, __less{});
}

// Operations on sorted ranges ---------------------------------------------------------------------------------------

template <class I, class O>
constexpr O __copy_rest(I first, I last, O out) {
  for (; first != last; ++first, ++out) *out = *first;
  return out;
}

template <class I1, class I2, class O, class C>
constexpr O merge(I1 first1, I1 last1, I2 first2, I2 last2, O out, C comp) {
  for (; first1 != last1; ++out) {
    if (first2 == last2) return __copy_rest(first1, last1, out);
    if (comp(*first2, *first1)) {
      *out = *first2;
      ++first2;
    } else {
      *out = *first1;
      ++first1;
    }
  }
  return __copy_rest(first2, last2, out);
}
template <class I1, class I2, class O>
constexpr O merge(I1 first1, I1 last1, I2 first2, I2 last2, O out) {
  return std::merge(first1, last1, first2, last2, out, __less{});
}

// libc++'s buffered merge: the shorter range moves to a buffer and merges back from the end it starts at.
template <class I, class C>
void inplace_merge(I first, I middle, I last, C comp) {
  std::vector<__iter_value<I>> buffer;
  if (std::distance(first, middle) <= std::distance(middle, last)) {
    for (I i = first; i != middle; ++i) buffer.push_back(std::move(*i));
    auto source = buffer.begin();
    for (; source != buffer.end(); ++first) {
      if (middle == last) {
        for (; source != buffer.end(); ++source, ++first) *first = std::move(*source);
        return;
      }
      if (comp(*middle, *source)) {
        *first = std::move(*middle);
        ++middle;
      } else {
        *first = std::move(*source);
        ++source;
      }
    }
  } else {
    for (I i = middle; i != last; ++i) buffer.push_back(std::move(*i));
    auto source = buffer.end();
    while (source != buffer.begin()) {
      if (middle == first) {
        while (source != buffer.begin()) *--last = std::move(*--source);
        return;
      }
      I before = middle;
      --before;
      if (comp(*(source - 1), *before)) {
        *--last = std::move(*before);
        middle = before;
      } else {
        *--last = std::move(*--source);
      }
    }
  }
}
template <class I>
void inplace_merge(I first, I middle, I last) {
  std::inplace_merge(first, middle, last, __less{});
}

template <class I1, class I2, class C>
constexpr bool includes(I1 first1, I1 last1, I2 first2, I2 last2, C comp) {
  for (; first2 != last2; ++first1) {
    if (first1 == last1 || comp(*first2, *first1)) return false;
    if (!comp(*first1, *first2)) ++first2;
  }
  return true;
}
template <class I1, class I2>
constexpr bool includes(I1 first1, I1 last1, I2 first2, I2 last2) {
  return std::includes(first1, last1, first2, last2, __less{});
}

template <class I1, class I2, class O, class C>
constexpr O set_difference(I1 first1, I1 last1, I2 first2, I2 last2, O out, C comp) {
  while (first1 != last1) {
    if (first2 == last2) return __copy_rest(first1, last1, out);
    if (comp(*first1, *first2)) {
      *out = *first1;
      ++out;
      ++first1;
    } else {
      if (!comp(*first2, *first1)) ++first1;
      ++first2;
    }
  }
  return out;
}
template <class I1, class I2, class O>
constexpr O set_difference(I1 first1, I1 last1, I2 first2, I2 last2, O out) {
  return std::set_difference(first1, last1, first2, last2, out, __less{});
}

template <class I1, class I2, class O, class C>
constexpr O set_intersection(I1 first1, I1 last1, I2 first2, I2 last2, O out, C comp) {
  while (first1 != last1 && first2 != last2) {
    if (comp(*first1, *first2)) {
      ++first1;
    } else {
      if (!comp(*first2, *first1)) {
        *out = *first1;
        ++out;
        ++first1;
      }
      ++first2;
    }
  }
  return out;
}
template <class I1, class I2, class O>
constexpr O set_intersection(I1 first1, I1 last1, I2 first2, I2 last2, O out) {
  return std::set_intersection(first1, last1, first2, last2, out, __less{});
}

template <class I1, class I2, class O, class C>
constexpr O set_symmetric_difference(I1 first1, I1 last1, I2 first2, I2 last2, O out, C comp) {
  while (first1 != last1) {
    if (first2 == last2) return __copy_rest(first1, last1, out);
    if (comp(*first1, *first2)) {
      *out = *first1;
      ++out;
      ++first1;
    } else {
      if (comp(*first2, *first1)) {
        *out = *first2;
        ++out;
      } else {
        ++first1;
      }
      ++first2;
    }
  }
  return __copy_rest(first2, last2, out);
}
template <class I1, class I2, class O>
constexpr O set_symmetric_difference(I1 first1, I1 last1, I2 first2, I2 last2, O out) {
  return std::set_symmetric_difference(first1, last1, first2, last2, out, __less{});
}

template <class I1, class I2, class O, class C>
constexpr O set_union(I1 first1, I1 last1, I2 first2, I2 last2, O out, C comp) {
  for (; first1 != last1; ++out) {
    if (first2 == last2) return __copy_rest(first1, last1, out);
    if (comp(*first2, *first1)) {
      *out = *first2;
      ++first2;
    } else {
      if (!comp(*first1, *first2)) ++first2;
      *out = *first1;
      ++first1;
    }
  }
  return __copy_rest(first2, last2, out);
}
template <class I1, class I2, class O>
constexpr O set_union(I1 first1, I1 last1, I2 first2, I2 last2, O out) {
  return std::set_union(first1, last1, first2, last2, out, __less{});
}

// Numeric operations ------------------------------------------------------------------------------------------------

template <class I, class O, class F>
constexpr O adjacent_difference(I first, I last, O out, F op) {
  if (first == last) return out;
  __iter_value<I> previous(*first);
  *out = previous;
  for (++first, ++out; first != last; ++first, ++out) {
    __iter_value<I> value(*first);
    *out = op(value, std::move(previous));
    previous = std::move(value);
  }
  return out;
}
template <class I, class O>
constexpr O adjacent_difference(I first, I last, O out) {
  return std::adjacent_difference(first, last, out, __minus{});
}

template <class I, class T, class F>
constexpr T reduce(I first, I last, T init, F op) {
  for (; first != last; ++first) init = op(std::move(init), *first);
  return init;
}
template <class I, class T>
constexpr T reduce(I first, I last, T init) {
  return std::reduce(first, last, std::move(init), __plus{});
}
template <class I>
constexpr __iter_value<I> reduce(I first, I last) {
  return std::reduce(first, last, __iter_value<I>{}, __plus{});
}

template <class I, class T, class F, class U>
constexpr T transform_reduce(I first, I last, T init, F reduce_op, U transform_op) {
  for (; first != last; ++first) init = reduce_op(std::move(init), transform_op(*first));
  return init;
}
template <class I1, class I2, class T, class F, class G>
constexpr T transform_reduce(I1 first1, I1 last1, I2 first2, T init, F reduce_op, G transform_op) {
  for (; first1 != last1; ++first1, ++first2) init = reduce_op(std::move(init), transform_op(*first1, *first2));
  return init;
}
template <class I1, class I2, class T>
constexpr T transform_reduce(I1 first1, I1 last1, I2 first2, T init) {
  return std::transform_reduce(first1, last1, first2, std::move(init), __plus{}, __multiplies{});
}

template <class I, class O, class F, class T>
constexpr O inclusive_scan(I first, I last, O out, F op, T init) {
  for (; first != last; ++first, ++out) {
    init = op(init, *first);
    *out = init;
  }
  return out;
}
template <class I, class O, class F>
constexpr O inclusive_scan(I first, I last, O out, F op) {
  if (first == last) return out;
  __iter_value<I> init = *first;
  *out = init;
  ++out;
  return std::inclusive_scan(++first, last, out, op, init);
}
template <class I, class O>
constexpr O inclusive_scan(I first, I last, O out) {
  return std::inclusive_scan(first, last, out, __plus{});
}

template <class I, class O, class T, class F>
constexpr O exclusive_scan(I first, I last, O out, T init, F op) {
  if (first == last) return out;
  T next = op(init, *first);
  for (;;) {
    *out = std::move(init);
    ++out;
    ++first;
    if (first == last) return out;
    init = std::move(next);
    next = op(init, *first);
  }
}
template <class I, class O, class T>
constexpr O exclusive_scan(I first, I last, O out, T init) {
  return std::exclusive_scan(first, last, out, std::move(init), __plus{});
}

template <class I, class O, class F, class U, class T>
constexpr O transform_inclusive_scan(I first, I last, O out, F op, U transform_op, T init) {
  for (; first != last; ++first, ++out) {
    init = op(init, transform_op(*first));
    *out = init;
  }
  return out;
}
template <class I, class O, class F, class U>
constexpr O transform_inclusive_scan(I first, I last, O out, F op, U transform_op) {
  if (first == last) return out;
  auto init = transform_op(*first);
  *out = init;
  ++out;
  return std::transform_inclusive_scan(++first, last, out, op, transform_op, init);
}

template <class I, class O, class T, class F, class U>
constexpr O transform_exclusive_scan(I first, I last, O out, T init, F op, U transform_op) {
  if (first == last) return out;
  T next = op(init, transform_op(*first));
  for (;;) {
    *out = std::move(init);
    ++out;
    ++first;
    if (first == last) return out;
    init = std::move(next);
    next = op(init, transform_op(*first));
  }
}

template <class T>
  requires(is_integral_v<T> && !is_same_v<T, bool>)
constexpr T midpoint(T a, T b) noexcept {
  using U = make_unsigned_t<T>;
  U difference = U(b) - U(a);
  U sign = b < a;
  U half = difference / 2 + (sign << (sizeof(U) * 8 - 1)) + (sign & difference);
  return a + half;
}
template <class T>
  requires is_floating_point_v<T>
constexpr T midpoint(T a, T b) noexcept {
  constexpr T low = std::numeric_limits<T>::min() * 2;
  constexpr T high = std::numeric_limits<T>::max() / 2;
  T abs_a = a < 0 ? -a : a;
  T abs_b = b < 0 ? -b : b;
  if (abs_a <= high && abs_b <= high) return (a + b) / 2;
  if (abs_a < low) return a + b / 2;
  if (abs_b < low) return a / 2 + b;
  return a / 2 + b / 2;
}
template <class T>
  requires is_object_v<T>
constexpr T* midpoint(T* a, T* b) {
  return a + (b - a) / 2;
}
`,
};

/**
 * The overloads of the natively defined algorithms and iterator operations for iterators of classes the library's C++
 * source defines (the stream, insert, and move iterators, and `std::reverse_iterator`), which the natives do not take.
 */
export const LIBRARY_ITERATOR_ALGORITHMS: LibrarySource = {
  names: [
    'copy',
    'copy_if',
    'move',
    'sample',
    'transform',
    'for_each',
    'generate_n',
    'find',
    'find_if',
    'find_if_not',
    'all_of',
    'any_of',
    'none_of',
    'count',
    'count_if',
    'equal',
    'accumulate',
    'inner_product',
    'partial_sum',
    'distance',
    'advance',
    'next',
    'prev',
  ],
  uses: [TYPE_TRAITS, ITERATOR_TRAITS],
  source: String.raw`
template <class I>
concept __library_iterator = __is_library_source_class(I);

template <class I>
  requires __library_iterator<I>
constexpr long distance(I first, I last) {
  if constexpr (requires { last - first; }) {
    return last - first;
  } else {
    long n = 0;
    for (; first != last; ++first) ++n;
    return n;
  }
}
template <class I, class N>
  requires __library_iterator<I>
constexpr void advance(I& it, N n) {
  if constexpr (requires { it += n; }) {
    it += n;
  } else {
    for (; n > 0; --n) ++it;
    if constexpr (requires { --it; })
      for (; n < 0; ++n) --it;
  }
}
template <class I>
  requires __library_iterator<I>
constexpr I next(I it, long n = 1) {
  std::advance(it, n);
  return it;
}
template <class I>
  requires __library_iterator<I>
constexpr I prev(I it, long n = 1) {
  std::advance(it, -n);
  return it;
}

template <class I, class O>
  requires __library_iterator<I> || __library_iterator<O>
constexpr O copy(I first, I last, O out) {
  for (; first != last; ++first, (void)++out) *out = *first;
  return out;
}
template <class I, class O, class P>
  requires __library_iterator<I> || __library_iterator<O>
constexpr O copy_if(I first, I last, O out, P pred) {
  for (; first != last; ++first) {
    if (pred(*first)) {
      *out = *first;
      ++out;
    }
  }
  return out;
}
template <class I, class O>
  requires __library_iterator<I> || __library_iterator<O>
constexpr O move(I first, I last, O out) {
  for (; first != last; ++first, (void)++out) *out = std::move(*first);
  return out;
}
// libc++'s selection sampling (Knuth's Algorithm S), which it uses for a forward input range.
template <class I, class O, class N, class G>
  requires(__library_iterator<I> || __library_iterator<O>) &&
          is_base_of_v<forward_iterator_tag, typename iterator_traits<I>::iterator_category>
O sample(I first, I last, O out, N n, G&& g) {
  long unsampled = std::distance(first, last);
  long wanted = n < unsampled ? n : unsampled;
  for (; wanted != 0; ++first) {
    if (std::uniform_int_distribution<long>(0, --unsampled)(g) < wanted) {
      *out = *first;
      ++out;
      --wanted;
    }
  }
  return out;
}
template <class I, class O, class F>
  requires __library_iterator<I> || __library_iterator<O>
constexpr O transform(I first, I last, O out, F f) {
  for (; first != last; ++first, (void)++out) *out = f(*first);
  return out;
}
template <class I1, class I2, class O, class F>
  requires __library_iterator<I1> || __library_iterator<I2> || __library_iterator<O>
constexpr O transform(I1 first1, I1 last1, I2 first2, O out, F f) {
  for (; first1 != last1; ++first1, (void)++first2, (void)++out) *out = f(*first1, *first2);
  return out;
}
template <class I, class F>
  requires __library_iterator<I>
constexpr F for_each(I first, I last, F f) {
  for (; first != last; ++first) f(*first);
  return f;
}
template <class O, class N, class G>
  requires __library_iterator<O>
constexpr O generate_n(O out, N n, G g) {
  for (; n > 0; ++out, (void)--n) *out = g();
  return out;
}

template <class I, class T>
  requires __library_iterator<I>
constexpr I find(I first, I last, const T& value) {
  for (; first != last; ++first)
    if (*first == value) break;
  return first;
}
template <class I, class P>
  requires __library_iterator<I>
constexpr I find_if(I first, I last, P pred) {
  for (; first != last; ++first)
    if (pred(*first)) break;
  return first;
}
template <class I, class P>
  requires __library_iterator<I>
constexpr I find_if_not(I first, I last, P pred) {
  for (; first != last; ++first)
    if (!pred(*first)) break;
  return first;
}
template <class I, class P>
  requires __library_iterator<I>
constexpr bool all_of(I first, I last, P pred) {
  return find_if_not(first, last, pred) == last;
}
template <class I, class P>
  requires __library_iterator<I>
constexpr bool any_of(I first, I last, P pred) {
  return find_if(first, last, pred) != last;
}
template <class I, class P>
  requires __library_iterator<I>
constexpr bool none_of(I first, I last, P pred) {
  return find_if(first, last, pred) == last;
}
template <class I, class T>
  requires __library_iterator<I>
constexpr long count(I first, I last, const T& value) {
  long n = 0;
  for (; first != last; ++first)
    if (*first == value) ++n;
  return n;
}
template <class I, class P>
  requires __library_iterator<I>
constexpr long count_if(I first, I last, P pred) {
  long n = 0;
  for (; first != last; ++first)
    if (pred(*first)) ++n;
  return n;
}
template <class I1, class I2, class P>
  requires __library_iterator<I1> || __library_iterator<I2>
constexpr bool equal(I1 first1, I1 last1, I2 first2, P pred) {
  for (; first1 != last1; ++first1, (void)++first2)
    if (!pred(*first1, *first2)) return false;
  return true;
}
template <class I1, class I2>
  requires __library_iterator<I1> || __library_iterator<I2>
constexpr bool equal(I1 first1, I1 last1, I2 first2) {
  for (; first1 != last1; ++first1, (void)++first2)
    if (!(*first1 == *first2)) return false;
  return true;
}
template <class I1, class I2, class P>
  requires __library_iterator<I1> || __library_iterator<I2>
constexpr bool equal(I1 first1, I1 last1, I2 first2, I2 last2, P pred) {
  for (; first1 != last1 && first2 != last2; ++first1, (void)++first2)
    if (!pred(*first1, *first2)) return false;
  return first1 == last1 && first2 == last2;
}
template <class I1, class I2>
  requires __library_iterator<I1> || __library_iterator<I2>
constexpr bool equal(I1 first1, I1 last1, I2 first2, I2 last2) {
  for (; first1 != last1 && first2 != last2; ++first1, (void)++first2)
    if (!(*first1 == *first2)) return false;
  return first1 == last1 && first2 == last2;
}

template <class I, class T>
  requires __library_iterator<I>
constexpr T accumulate(I first, I last, T init) {
  for (; first != last; ++first) init = std::move(init) + *first;
  return init;
}
template <class I, class T, class Op>
  requires __library_iterator<I>
constexpr T accumulate(I first, I last, T init, Op op) {
  for (; first != last; ++first) init = op(std::move(init), *first);
  return init;
}
template <class I1, class I2, class T>
  requires __library_iterator<I1> || __library_iterator<I2>
constexpr T inner_product(I1 first1, I1 last1, I2 first2, T init) {
  for (; first1 != last1; ++first1, (void)++first2) init = std::move(init) + *first1 * *first2;
  return init;
}
template <class I1, class I2, class T, class Add, class Multiply>
  requires __library_iterator<I1> || __library_iterator<I2>
constexpr T inner_product(I1 first1, I1 last1, I2 first2, T init, Add add, Multiply multiply) {
  for (; first1 != last1; ++first1, (void)++first2) init = add(std::move(init), multiply(*first1, *first2));
  return init;
}
template <class I, class O>
  requires __library_iterator<I> || __library_iterator<O>
constexpr O partial_sum(I first, I last, O out) {
  if (first == last) return out;
  auto sum = *first;
  *out = sum;
  for (++first, (void)++out; first != last; ++first, (void)++out) {
    sum = std::move(sum) + *first;
    *out = sum;
  }
  return out;
}
template <class I, class O, class Op>
  requires __library_iterator<I> || __library_iterator<O>
constexpr O partial_sum(I first, I last, O out, Op op) {
  if (first == last) return out;
  auto sum = *first;
  *out = sum;
  for (++first, (void)++out; first != last; ++first, (void)++out) {
    sum = op(std::move(sum), *first);
    *out = sum;
  }
  return out;
}
`,
};
