#include <algorithm>
#include <compare>
#include <deque>
#include <functional>
#include <iostream>
#include <iterator>
#include <list>
#include <numeric>
#include <string>
#include <vector>

template <class C>
void print(const std::string& label, const C& values) {
  std::cout << label << ':';
  for (const auto& value : values) std::cout << ' ' << value;
  std::cout << '\n';
}

void searching() {
  std::vector<int> a{1, 2, 3, 4, 5, 3, 4};
  std::list<int> b{1, 2, 7};
  auto [left, right] = std::mismatch(a.begin(), a.end(), b.begin());
  std::cout << "mismatch: " << *left << ' ' << *right << '\n';
  auto shorter = std::mismatch(b.begin(), b.end(), a.begin(), a.end(), [](int x, int y) { return x <= y; });
  std::cout << "mismatch pred: " << (shorter.first == b.end()) << ' ' << *shorter.second << '\n';
  std::vector<int> needle{3, 4};
  std::cout << "search: " << std::search(a.begin(), a.end(), needle.begin(), needle.end()) - a.begin() << '\n';
  std::cout << "find_end: " << std::find_end(a.begin(), a.end(), needle.begin(), needle.end()) - a.begin() << '\n';
  int digits[] = {9, 5, 4};
  std::cout << "find_first_of: " << *std::find_first_of(a.begin(), a.end(), digits, digits + 3) << '\n';
  std::string text = "bookkeeper";
  std::cout << "adjacent_find: " << std::adjacent_find(text.begin(), text.end()) - text.begin() << ' '
            << std::adjacent_find(a.begin(), a.end(), std::greater<int>()) - a.begin() << '\n';
  std::cout << "search_n: " << std::search_n(text.begin(), text.end(), 2, 'e') - text.begin() << ' '
            << (std::search_n(text.begin(), text.end(), 3, 'e') == text.end()) << '\n';
  std::deque<int> shuffled{4, 3, 5, 1, 2, 4, 3};
  std::cout << "is_permutation: " << std::is_permutation(a.begin(), a.end(), shuffled.begin()) << ' '
            << std::is_permutation(a.begin(), a.end(), b.begin(), b.end()) << '\n';
  std::string apple = "apple", apply = "apply";
  std::cout << "lexicographical_compare: "
            << std::lexicographical_compare(apple.begin(), apple.end(), apply.begin(), apply.end()) << ' '
            << std::lexicographical_compare(apply.begin(), apply.end(), apple.begin(), apple.end()) << ' '
            << std::lexicographical_compare(a.begin(), a.end(), b.begin(), b.end(), std::greater<int>()) << '\n';
  auto order = std::lexicographical_compare_three_way(a.begin(), a.end(), b.begin(), b.end());
  std::cout << "three_way: " << (order < 0) << (order == 0) << (order > 0) << '\n';
  auto [low, high] = std::minmax_element(shuffled.begin(), shuffled.end());
  std::cout << "minmax_element: " << *low << ' ' << high - shuffled.begin() << '\n';
  int counted = 0;
  std::for_each_n(a.begin(), 3, [&](int x) { counted += x; });
  std::cout << "for_each_n: " << counted << '\n';
}

void copying() {
  std::vector<int> a{1, 2, 3, 2, 2, 5, 6};
  std::vector<int> out;
  std::copy_n(a.begin(), 3, std::back_inserter(out));
  print("copy_n", out);
  std::vector<int> filled(5);
  std::fill_n(filled.begin(), 3, 7);
  print("fill_n", filled);
  out.clear();
  std::remove_copy(a.begin(), a.end(), std::back_inserter(out), 2);
  print("remove_copy", out);
  out.clear();
  std::remove_copy_if(a.begin(), a.end(), std::back_inserter(out), [](int x) { return x % 2 == 1; });
  print("remove_copy_if", out);
  std::list<int> replaced;
  std::replace_copy(a.begin(), a.end(), std::back_inserter(replaced), 2, 0);
  print("replace_copy", replaced);
  out.clear();
  std::replace_copy_if(a.begin(), a.end(), std::back_inserter(out), [](int x) { return x > 4; }, -1);
  print("replace_copy_if", out);
  std::vector<int> other{10, 20, 30};
  std::swap_ranges(other.begin(), other.end(), a.begin());
  print("swap_ranges", a);
  print("swapped", other);
  int reversed[7];
  std::reverse_copy(a.begin(), a.end(), reversed);
  print("reverse_copy", reversed);
  std::string rotated;
  std::string word = "algorithm";
  std::rotate_copy(word.begin(), word.begin() + 4, word.end(), std::back_inserter(rotated));
  std::cout << "rotate_copy: " << rotated << '\n';
  std::vector<int> shifted{1, 2, 3, 4, 5};
  auto end = std::shift_left(shifted.begin(), shifted.end(), 2);
  std::cout << "shift_left: " << shifted[0] << shifted[1] << shifted[2] << ' ' << end - shifted.begin() << '\n';
  shifted = {1, 2, 3, 4, 5};
  auto begin = std::shift_right(shifted.begin(), shifted.end(), 2);
  std::cout << "shift_right: " << shifted[2] << shifted[3] << shifted[4] << ' ' << begin - shifted.begin() << '\n';
  std::string letters = "aaabbcaa";
  std::string unique;
  std::unique_copy(letters.begin(), letters.end(), std::back_inserter(unique));
  std::cout << "unique_copy: " << unique << '\n';
}

void partitioning() {
  auto even = [](int x) { return x % 2 == 0; };
  std::vector<int> a{1, 2, 3, 4, 5, 6, 7, 8, 9};
  std::cout << "is_partitioned: " << std::is_partitioned(a.begin(), a.end(), even) << '\n';
  auto middle = std::partition(a.begin(), a.end(), even);
  std::cout << "split: " << middle - a.begin() << ' ' << std::is_partitioned(a.begin(), a.end(), even) << '\n';
  std::cout << "partition_point: " << std::partition_point(a.begin(), a.end(), even) - a.begin() << '\n';
  std::list<int> b{1, 2, 3, 4, 5, 6, 7, 8, 9};
  auto stable = std::stable_partition(b.begin(), b.end(), even);
  print("stable_partition", b);
  std::cout << "stable split: " << *stable << '\n';
  std::vector<int> evens, odds;
  std::partition_copy(b.begin(), b.end(), std::back_inserter(evens), std::back_inserter(odds), even);
  print("evens", evens);
  print("odds", odds);
}

void sorting() {
  std::vector<int> a{5, 1, 4, 2, 3};
  std::cout << "is_sorted: " << std::is_sorted(a.begin(), a.end()) << ' '
            << std::is_sorted_until(a.begin(), a.end()) - a.begin() << '\n';
  std::partial_sort(a.begin(), a.begin() + 3, a.end());
  std::cout << "partial_sort: " << a[0] << a[1] << a[2] << '\n';
  std::vector<std::string> words{"pear", "fig", "apple", "kiwi", "banana"};
  std::partial_sort(words.begin(), words.begin() + 2, words.end(), std::greater<std::string>());
  std::cout << "partial_sort comp: " << words[0] << ' ' << words[1] << '\n';
  std::vector<int> top(3);
  int raw[] = {8, 3, 9, 1, 7};
  std::partial_sort_copy(raw, raw + 5, top.begin(), top.end());
  print("partial_sort_copy", top);
  std::vector<int> b{9, 2, 7, 4, 5, 6, 3, 8, 1};
  std::nth_element(b.begin(), b.begin() + 4, b.end());
  std::cout << "nth_element: " << b[4] << ' '
            << std::all_of(b.begin(), b.begin() + 4, [&](int x) { return x <= b[4]; }) << '\n';
  std::nth_element(b.begin(), b.begin() + 1, b.end(), std::greater<int>());
  std::cout << "nth_element comp: " << b[1] << '\n';
  print("nth_element order", b);
  std::vector<int> wide(40);
  for (int i = 0; i < 40; ++i) wide[i] = (i * 17) % 23;
  std::nth_element(wide.begin(), wide.begin() + 25, wide.end());
  print("nth_element wide", wide);
  std::deque<int> sorted{1, 2, 2, 2, 3, 5};
  auto range = std::equal_range(sorted.begin(), sorted.end(), 2);
  std::cout << "equal_range: " << range.first - sorted.begin() << ' ' << range.second - sorted.begin() << '\n';
  auto missing = std::equal_range(sorted.begin(), sorted.end(), 4, std::less<int>());
  std::cout << "equal_range comp: " << missing.first - sorted.begin() << ' ' << missing.second - sorted.begin()
            << '\n';
}

void heaps() {
  std::vector<int> h{3, 1, 4, 1, 5, 9, 2, 6};
  std::make_heap(h.begin(), h.end());
  std::cout << "make_heap: " << h.front() << ' ' << std::is_heap(h.begin(), h.end()) << '\n';
  h.push_back(8);
  std::push_heap(h.begin(), h.end());
  std::cout << "push_heap: " << h.front() << ' ' << std::is_heap(h.begin(), h.end()) << '\n';
  std::pop_heap(h.begin(), h.end());
  std::cout << "pop_heap: " << h.back() << '\n';
  h.pop_back();
  std::cout << "after pop: " << h.front() << ' ' << std::is_heap(h.begin(), h.end()) << '\n';
  std::sort_heap(h.begin(), h.end());
  print("sort_heap", h);
  std::cout << "is_heap_until: " << std::is_heap_until(h.begin(), h.end()) - h.begin() << '\n';
  int raw[] = {2, 7, 1, 8, 2, 8};
  std::make_heap(raw, raw + 6, std::greater<int>());
  std::cout << "min heap: " << raw[0] << ' ' << std::is_heap(raw, raw + 6, std::greater<int>()) << '\n';
  std::pop_heap(raw, raw + 6, std::greater<int>());
  std::cout << "min: " << raw[5] << '\n';
}

void sortedRanges() {
  std::vector<int> a{1, 2, 3, 4, 5, 5};
  std::list<int> b{2, 4, 5, 6};
  std::vector<int> out;
  std::merge(a.begin(), a.end(), b.begin(), b.end(), std::back_inserter(out));
  print("merge", out);
  std::vector<int> halves{1, 4, 7, 2, 3, 8};
  std::inplace_merge(halves.begin(), halves.begin() + 3, halves.end());
  print("inplace_merge", halves);
  std::vector<std::pair<int, char>> tagged{{1, 'a'}, {3, 'a'}, {1, 'b'}, {3, 'b'}};
  std::inplace_merge(tagged.begin(), tagged.begin() + 2, tagged.end(),
                     [](const auto& x, const auto& y) { return x.first < y.first; });
  for (const auto& [n, c] : tagged) std::cout << n << c << ' ';
  std::cout << '\n';
  std::vector<int> large;
  for (int i = 1000; i < 2000; ++i) large.push_back(i);
  for (int i = 0; i < 1000; ++i) large.push_back(i);
  std::inplace_merge(large.begin(), large.begin() + 1000, large.end());
  std::cout << large.front() << ' ' << large.back() << ' ' << std::is_sorted(large.begin(), large.end()) << '\n';
  std::cout << "includes: " << std::includes(a.begin(), a.end(), b.begin(), b.end()) << ' '
            << std::includes(a.begin(), a.end(), out.begin(), out.begin() + 2) << '\n';
  out.clear();
  std::set_union(a.begin(), a.end(), b.begin(), b.end(), std::back_inserter(out));
  print("set_union", out);
  out.clear();
  std::set_intersection(a.begin(), a.end(), b.begin(), b.end(), std::back_inserter(out));
  print("set_intersection", out);
  out.clear();
  std::set_difference(a.begin(), a.end(), b.begin(), b.end(), std::back_inserter(out));
  print("set_difference", out);
  out.clear();
  std::set_symmetric_difference(a.begin(), a.end(), b.begin(), b.end(), std::back_inserter(out));
  print("set_symmetric_difference", out);
  std::vector<int> down{9, 7, 5, 3}, down2{8, 7, 3, 1};
  int result[8];
  int* last = std::set_union(down.begin(), down.end(), down2.begin(), down2.end(), result, std::greater<int>());
  std::cout << "set_union comp:";
  for (int* p = result; p != last; ++p) std::cout << ' ' << *p;
  std::cout << '\n';
}

void numerics() {
  std::vector<int> a{1, 4, 9, 16, 25};
  std::vector<int> out;
  std::adjacent_difference(a.begin(), a.end(), std::back_inserter(out));
  print("adjacent_difference", out);
  out.clear();
  std::adjacent_difference(a.begin(), a.end(), std::back_inserter(out), std::plus<int>());
  print("adjacent_difference op", out);
  std::cout << "reduce: " << std::reduce(a.begin(), a.end()) << ' ' << std::reduce(a.begin(), a.end(), 100) << ' '
            << std::reduce(a.begin(), a.end(), 1L, std::multiplies<long>()) << '\n';
  std::vector<double> x{1.5, 2.5}, y{2.0, 4.0};
  std::cout << "transform_reduce: " << std::transform_reduce(x.begin(), x.end(), y.begin(), 0.0) << ' '
            << std::transform_reduce(a.begin(), a.end(), 0, std::plus<int>(), [](int v) { return v % 3; }) << ' '
            << std::transform_reduce(x.begin(), x.end(), y.begin(), 1.0, std::multiplies<double>(), std::plus<double>())
            << '\n';
  out.clear();
  std::inclusive_scan(a.begin(), a.end(), std::back_inserter(out));
  print("inclusive_scan", out);
  out.clear();
  std::inclusive_scan(a.begin(), a.end(), std::back_inserter(out), std::multiplies<int>(), 2);
  print("inclusive_scan init", out);
  out.clear();
  std::exclusive_scan(a.begin(), a.end(), std::back_inserter(out), 0);
  print("exclusive_scan", out);
  out.clear();
  std::exclusive_scan(a.begin(), a.end(), std::back_inserter(out), 1, std::multiplies<int>());
  print("exclusive_scan op", out);
  out.clear();
  std::transform_inclusive_scan(a.begin(), a.end(), std::back_inserter(out), std::plus<int>(),
                                [](int v) { return v * 10; });
  print("transform_inclusive_scan", out);
  out.clear();
  std::transform_exclusive_scan(a.begin(), a.end(), std::back_inserter(out), 0, std::plus<int>(),
                                [](int v) { return -v; });
  print("transform_exclusive_scan", out);
  std::string words[] = {"a", "b", "c"};
  std::cout << "reduce strings: " << std::reduce(words, words + 3, std::string(">")) << '\n';
  int values[] = {10, 20, 30, 40};
  std::cout << "midpoint: " << std::midpoint(1, 4) << ' ' << std::midpoint(4, 1) << ' ' << std::midpoint(-7, 2) << ' '
            << std::midpoint(2147483647, 2147483645) << ' ' << std::midpoint(1.0, 4.0) << ' '
            << *std::midpoint(values, values + 3) << '\n';
}

int main() {
  searching();
  copying();
  partitioning();
  sorting();
  heaps();
  sortedRanges();
  numerics();
}
