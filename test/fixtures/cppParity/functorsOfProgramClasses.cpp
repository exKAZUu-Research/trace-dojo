#include <algorithm>
#include <functional>
#include <iostream>
#include <numeric>
#include <set>
#include <vector>
struct P { int x; bool operator>(const P& o) const { return x > o.x; } };
struct V { int x; V operator+(const V& o) const { return V{x + o.x}; } };
struct Q { int x; bool operator<(const Q& o) const { std::cout << "<"; return x < o.x; } bool operator>(const Q& o) const { std::cout << ">"; return x > o.x; } };
int main() {
  std::vector<P> v{{1}, {3}, {2}}; std::sort(v.begin(), v.end(), std::greater<P>()); std::cout << v[0].x;
  std::vector<V> w{{1}, {2}, {3}}; std::cout << std::accumulate(w.begin(), w.end(), V{0}, std::plus<V>()).x;
  std::cout << std::greater<Q>()(Q{1}, Q{2});
  std::set<P, std::greater<P>> s{{1}, {2}}; std::cout << s.begin()->x;
  std::set<int, std::greater<int>> t{1, 3}; std::cout << *t.begin() << "\n";
}
