#include <cstdio>
#include <functional>
#include <iostream>
#include <set>
#include <map>
#include <queue>
#include <vector>
#include <string>
struct ByLen { bool operator()(const std::string& a, const std::string& b) const { return a.size() < b.size(); } };
struct Desc { bool operator()(int a, int b) const { return a > b; } };
struct Late { int x; };
struct LateStore {
  std::map<Late, char> m;
  std::priority_queue<Late> q;
};
std::set<Late> lateSet;
bool operator<(const Late& a, const Late& b) { return a.x > b.x; }
struct LateKey {
  int x;
};
std::set<LateKey> lateKeys;
void addLateKey(int v) { lateKeys.insert(LateKey{v}); }
bool operator<(const LateKey& a, const LateKey& b) { return a.x > b.x; }
int main() {
  addLateKey(1);
  addLateKey(3);
  for (const auto& k : lateKeys) std::cout << k.x;
  std::cout << "\n";
  auto cmp = [](int a, int b) { return a > b; };
  std::set<int, decltype(cmp)> s(cmp);
  for (int x : {3, 1, 4, 1, 5}) s.insert(x);
  for (int x : s) std::cout << x;
  std::cout << "\n";
  std::map<std::string, int, ByLen> m;
  m["ccc"] = 3; m["a"] = 1; m["bb"] = 2; m["dd"] = 9;
  for (auto& kv : m) std::cout << kv.first << kv.second << " ";
  std::cout << "\n";
  std::priority_queue<int, std::vector<int>, Desc> pq;
  for (int x : {5, 2, 8}) pq.push(x);
  while (!pq.empty()) { std::cout << pq.top(); pq.pop(); }
  std::cout << "\n";
  std::priority_queue<int, std::vector<int>, decltype(cmp)> pq2(cmp);
  pq2.push(3); pq2.push(1);
  std::cout << pq2.top() << "\n";
  std::vector<int> dist{3, 1, 2};
  auto byDist = [&dist](int a, int b) { return dist[a] < dist[b]; };
  std::set<int, decltype(byDist)> ordered(byDist);
  for (int i = 0; i < 3; ++i) ordered.insert(i);
  std::priority_queue<int, std::vector<int>, decltype(byDist)> nearest(byDist);
  for (int i = 0; i < 3; ++i) nearest.push(i);
  auto copied = ordered;
  for (int x : copied) std::cout << x;
  std::cout << nearest.top() << "\n";
  std::priority_queue<int, std::vector<int>, std::function<bool(int, int)>> byFunction(
      [](int a, int b) { return a > b; });
  byFunction.push(4);
  byFunction.push(2);
  std::cout << byFunction.top() << "\n";
  auto descending = [](int a, int b) { return a > b; };
  std::set<int, decltype(descending)> braced{descending};
  braced.insert(1);
  braced.insert(2);
  std::printf("%d\n", *braced.begin());
  LateStore store;
  store.m[{1}] = 'x';
  store.m[{3}] = 'z';
  for (const auto& [key, value] : store.m) std::cout << key.x << value << " ";
  store.q.push({4});
  store.q.push({2});
  lateSet.insert({5});
  lateSet.insert({6});
  std::cout << store.q.top().x << " " << lateSet.begin()->x << "\n";
}
