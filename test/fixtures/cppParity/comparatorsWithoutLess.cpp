#include <iostream>
#include <map>
#include <queue>
#include <set>
#include <vector>
struct P { int x, y; bool operator>(const P& o) const { return x > o.x; } };
struct Cmp { bool operator()(const P& a, const P& b) const { return a.x < b.x; } };
int main() {
  std::priority_queue<P, std::vector<P>, std::greater<P>> q; q.push({3,0}); q.push({1,0}); std::cout << q.top().x;
  std::priority_queue<P, std::vector<P>, Cmp> r; r.push({3,0}); r.push({1,0}); std::cout << r.top().x;
  std::set<P, Cmp> s{{3,0},{1,0}}; for (auto& p : s) std::cout << p.x;
  std::map<P, int, Cmp> m{{{2,0}, 5}}; std::cout << m.begin()->second;
  std::set<P, std::greater<P>> g{{1,0},{4,0}}; std::cout << g.begin()->x;
  auto lam = [](const P& a, const P& b) { return a.y < b.y; };
  std::set<P, decltype(lam)> l{{1,9},{2,3}}; std::cout << l.begin()->x << "\n";
}
