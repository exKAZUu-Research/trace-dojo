#include <iostream>
#include <string>
#include <unordered_map>
#include <unordered_set>

template <class C>
void printSet(const C& c) {
  std::cout << c.size() << " " << c.bucket_count() << ":";
  for (const auto& x : c) std::cout << " " << x;
  std::cout << "\n";
}

template <class C>
void printMap(const C& c) {
  std::cout << c.size() << " " << c.bucket_count() << ":";
  for (const auto& [k, v] : c) std::cout << " " << k << "=" << v;
  std::cout << "\n";
}

int main() {
  std::unordered_multiset<int> s;
  for (int x : {5, 3, 5, 1, 3, 5, 8, 13, 1, 21, 3, 34, 5, 2, 55, 89, 3}) s.insert(x);
  printSet(s);
  std::cout << s.count(5) << s.count(3) << s.count(4) << "\n";
  auto [b, e] = s.equal_range(3);
  for (auto it = b; it != e; ++it) std::cout << *it << ",";
  std::cout << "\n";
  std::cout << s.erase(5) << "\n";
  s.erase(s.find(3));
  printSet(s);
  std::cout << *s.emplace(1) << "\n";
  s.insert(s.find(1), 1);
  s.insert(s.begin(), 77);
  printSet(s);

  std::unordered_multimap<std::string, int> m;
  m.insert({"apple", 1});
  m.emplace("banana", 2);
  m.insert({"apple", 3});
  m.emplace("banana", 5);
  m.insert({{"date", 6}, {"apple", 7}, {"elder", 8}, {"fig", 9}, {"grape", 10}, {"banana", 11}});
  printMap(m);
  std::cout << m.count("apple") << m.count("banana") << m.count("kiwi") << "\n";
  auto range = m.equal_range("apple");
  for (auto i = range.first; i != range.second; ++i) i->second *= 10;
  std::cout << m.erase("banana") << "\n";
  m.erase(m.find("apple"));
  printMap(m);
  std::unordered_multimap<std::string, int> copy = m;
  std::cout << (copy == m);
  copy.insert({"apple", 1});
  std::cout << (copy == m);
  std::unordered_multiset<int> x{1, 2, 2, 3}, y{2, 3, 2, 1};
  std::cout << (x == y) << "\n";

  // Rehashing moves each run of equal keys as a whole.
  unsigned seed = 12345;
  auto next = [&] { return (seed = seed * 1103515245u + 12345u) >> 16; };
  std::unordered_multiset<int> grown;
  std::unordered_multimap<int, int> index;
  for (int i = 0; i < 120; i++) {
    int v = next() % 37;
    grown.insert(v);
    index.emplace(v % 13, i);
    if (i % 9 == 0) grown.erase(v / 2);
  }
  printSet(grown);
  printMap(index);
}
