#include <array>
#include <iostream>
#include <map>
#include <memory>
#include <set>
#include <span>
#include <vector>
template <class T, std::size_t N> T sum(const std::array<T, N>& a) {
  T s{};
  for (auto x : a) s += x;
  return s;
}
template <class T, std::size_t N> std::size_t length(const std::array<T, N>&) { return N; }
template <class T> std::size_t length(const std::vector<T>& v) { return v.size(); }
template <class T> T deref(const std::unique_ptr<T>& p) { return *p; }
template <class T> T sharedDeref(const std::shared_ptr<T>& p) { return *p; }
template <class T> T front(std::span<T> s) { return s[0]; }
template <class T> T smallest(const std::set<T>& s) { return *s.begin(); }
template <class K, class V> V firstValue(const std::map<K, V>& m) { return m.begin()->second; }
int main() {
  std::array<int, 3> a{1, 2, 3};
  std::vector<int> v{7, 8};
  std::cout << sum(a) << " " << length(a) << length(v) << "\n";
  std::cout << deref(std::make_unique<int>(5)) << sharedDeref(std::make_shared<int>(6)) << "\n";
  std::cout << front(std::span<int>(v)) << smallest(std::set<int>{4, 9}) << firstValue(std::map<int, char>{{1, 'z'}})
            << "\n";
}
