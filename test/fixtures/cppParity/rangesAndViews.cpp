#include <set>
#include <algorithm>
#include <functional>
#include <iostream>
#include <map>
#include <ranges>
#include <string>
#include <vector>
template <std::ranges::range R>
int rangeTotal(const R& r) {
  int sum = 0;
  for (int x : r) sum += x;
  return sum;
}
int rangeTotal(int x) { return -x; }
template <class R>
  requires std::ranges::random_access_range<R>
int rangeMiddle(const R& r) {
  return r[r.size() / 2];
}
template <class R>
  requires(!std::ranges::random_access_range<R>)
int rangeMiddle(const R&) {
  return -1;
}
struct Person {
  std::string name;
  int age;
};
struct Keyed {
  int key;
};
int main() {
  std::vector<int> v{5, 3, 8, 1, 9, 2, 7};
  for (int x : v | std::views::filter([](int n) { return n % 2 == 1; }) | std::views::transform([](int n) { return n * n; }))
    std::cout << x << " ";
  std::cout << "\n";
  for (int x : std::views::iota(1, 6)) std::cout << x;
  std::cout << "\n";
  for (int x : std::views::iota(10) | std::views::take(3)) std::cout << x << ",";
  std::cout << "\n";
  for (int x : v | std::views::reverse | std::views::drop(2)) std::cout << x;
  std::cout << "\n";
  for (int x : v | std::views::take_while([](int n) { return n != 1; })) std::cout << x;
  std::cout << " | ";
  for (int x : v | std::views::drop_while([](int n) { return n != 1; })) std::cout << x;
  std::cout << "\n";
  std::map<std::string, int> m{{"a", 1}, {"b", 2}};
  for (const auto& k : m | std::views::keys) std::cout << k;
  for (int value : std::views::values(m)) std::cout << value;
  std::cout << "\n";
  std::ranges::sort(v);
  for (int x : v) std::cout << x;
  std::cout << "\n";
  std::ranges::sort(v, std::ranges::greater{});
  for (int x : v) std::cout << x;
  std::cout << "\n";
  std::vector<Person> people{{"Ann", 31}, {"Bob", 25}, {"Cy", 40}};
  std::ranges::sort(people, {}, &Person::age);
  for (const auto& p : people) std::cout << p.name << p.age << " ";
  std::cout << "\n";
  auto it = std::ranges::find(v, 8);
  std::cout << (it != v.end()) << *it << " " << std::ranges::count_if(v, [](int n) { return n > 4; }) << "\n";
  std::cout << std::ranges::max(v) << std::ranges::min(v) << std::ranges::max_element(people, {}, &Person::age)->name << "\n";
  std::cout << std::ranges::all_of(v, [](int n) { return n > 0; }) << "\n";
  auto evens = v | std::views::filter([](int n) { return n % 2 == 0; });
  std::vector<int> out;
  std::ranges::copy(evens, std::back_inserter(out));
  std::cout << out.size() << out[0] << "\n";
  std::ranges::for_each(std::views::iota(0, 3), [](int i) { std::cout << i * 10 << ";"; });
  std::cout << "\n";
  auto pipeline = std::views::filter([](int n) { return n > 2; }) | std::views::transform([](int n) { return n + 100; });
  for (int x : v | pipeline) std::cout << x << " ";
  std::cout << "\n";
  std::ranges::reverse(v);
  for (int x : v) std::cout << x;
  std::cout << "\n";
  std::vector<int> sorted{1, 3, 3, 5};
  auto [low, high] = std::ranges::minmax(sorted);
  std::cout << *std::ranges::lower_bound(sorted, 2) << (std::ranges::upper_bound(sorted, 3) - sorted.begin())
            << std::ranges::is_sorted(sorted) << low << high << "\n";
  std::vector<int> pairs{3, 1, 3, 5};
  std::ranges::sort(pairs.begin(), pairs.end());
  std::ranges::replace(pairs.begin(), pairs.end(), 3, 4);
  std::cout << *std::ranges::lower_bound(pairs.begin(), pairs.end(), 2)
            << std::ranges::count(pairs.begin(), pairs.end(), 4) << std::ranges::is_sorted(pairs.begin(), pairs.end())
            << "\n";
  std::vector<int> picked(evens.begin(), evens.end());
  auto tenfold = v | std::views::transform([](int n) { return n * 10; });
  std::string text(tenfold.begin(), tenfold.end());
  for (int x : tenfold | std::views::reverse) std::cout << x << " ";
  std::cout << picked.size() << text.size() << "\n";
  int raw[3] = {3, 1, 2};
  std::ranges::sort(raw, raw + 3);
  std::vector<Keyed> keyed{{1}, {3}, {5}};
  std::cout << raw[0] << *std::ranges::find(raw, raw + 3, 2)
            << std::ranges::lower_bound(keyed.begin(), keyed.end(), 2, {}, &Keyed::key)->key << "\n";
  auto counted = std::views::iota(1, 5);
  std::vector<int> materialized(counted.begin(), counted.end());
  int firstThree = 0;
  for (int x : std::views::iota(1) | std::views::take(3)) firstThree += x;
  std::cout << materialized.size() << firstThree << "\n";
  std::set<int> ordered{5, 6, 7};
  for (int x : ordered | std::views::filter([](int x) { return x > 5; }) | std::views::reverse) std::cout << x;
  std::cout << "\n";
  int sourceArray[3] = {1, 2, 3};
  int copiedArray[3];
  std::ranges::copy(sourceArray, copiedArray);
  std::ranges::transform(sourceArray, copiedArray, [](int v) { return v * 10; });
  std::cout << copiedArray[2] << "\n";
  int doubledArray[3] = {};
  std::ranges::transform(sourceArray, sourceArray + 3, doubledArray, [](int v) { return v * 2; });
  std::cout << doubledArray[2] << "\n";
  int bracedLow = 4, bracedHigh = 9;
  auto bracedRange = std::ranges::minmax({3, 1, 4, 1, 5});
  std::cout << std::ranges::max({bracedLow, 5, bracedHigh}) << std::ranges::min({4, 2, 3}, std::ranges::greater{})
            << std::ranges::max({-7, 3, 5}, {}, [](int v) { return v * v; }) << bracedRange.min << bracedRange.max << "\n";
  std::vector<int> conceptVector{1, 2, 3};
  std::set<int> conceptSet{4, 5};
  auto conceptFiltered = conceptVector | std::views::filter([](int v) { return v > 1; });
  auto conceptTransformed = conceptVector | std::views::transform([](int v) { return v * 3; });
  std::cout << rangeTotal(conceptVector) << rangeTotal(7) << rangeMiddle(conceptVector) << rangeMiddle(conceptSet)
            << " " << std::ranges::sized_range<std::set<int>> << std::ranges::bidirectional_range<std::set<int>>
            << (std::ranges::random_access_range<std::set<int>>) << std::ranges::view<decltype(conceptFiltered)>
            << std::ranges::view<std::vector<int>> << std::ranges::view<std::string_view>
            << std::ranges::bidirectional_range<decltype(conceptFiltered)>
            << std::ranges::random_access_range<decltype(conceptFiltered)>
            << std::ranges::random_access_range<decltype(conceptTransformed)>
            << (conceptTransformed.begin() + 2 > conceptTransformed.begin()) << "\n";
  for (int x : conceptVector | std::views::take(2) | std::views::reverse) std::cout << x;
  auto memberDropped = conceptVector | std::views::drop(1);
  std::cout << " " << conceptTransformed[1] << conceptTransformed.back() << memberDropped.back() << memberDropped[0]
            << memberDropped.size() << conceptFiltered.back() << std::views::iota(3, 8)[2] << "\n";
  std::string firstName = "apple", secondName = "banana";
  auto [lowName, highName] = std::ranges::minmax(firstName, secondName);
  std::cout << std::ranges::max(firstName, secondName) << std::ranges::min(firstName, secondName) << lowName
            << highName << std::ranges::max(conceptVector, std::vector<int>{1, 5})[1] << "\n";
  std::cout << std::ranges::distance(conceptVector | std::views::filter([](int v) { return v > 1; }))
            << std::ranges::distance(std::views::iota(1, 5)) << std::ranges::size(std::views::iota(1, 5))
            << std::ranges::empty(conceptVector | std::views::take(0)) << "\n";
  for (auto x : std::views::iota(1) | std::views::transform([](int x) { return x * x; }) | std::views::take(3))
    std::cout << x;
  for (auto x : std::views::iota(1) | std::views::drop(2) | std::views::take(2)) std::cout << x;
  std::cout << "\n";
  std::vector<int> checked{1, 2, 3, 4};
  auto noisy = [](int v) {
    std::cout << "?" << v;
    return v % 2 == 0;
  };
  auto noisyEvens = checked | std::views::filter(noisy);
  if (!noisyEvens.empty()) std::cout << " nonempty ";
  for (int v : noisyEvens) std::cout << " " << v;
  std::cout << "\n";
  for (int v : checked | std::views::take_while([](int v) {
                 std::cout << "?" << v;
                 return v < 3;
               }))
    std::cout << " " << v;
  std::cout << "\n";
  auto rest = checked | std::views::drop_while([](int v) {
                std::cout << "?" << v;
                return v < 3;
              });
  std::cout << rest.front() << rest.back() << "\n";
  std::vector<int> sums(3, 0);
  auto summed = std::ranges::transform(checked, std::vector<int>{10, 20}, sums.begin(), std::plus<>{});
  std::cout << sums[0] << sums[1] << sums[2] << (summed.out == sums.begin() + 2) << "\n";
}
