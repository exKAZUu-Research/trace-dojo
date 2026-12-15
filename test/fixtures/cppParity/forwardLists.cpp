#include <algorithm>
#include <forward_list>
#include <iostream>
#include <iterator>
#include <numeric>
#include <string>
struct Valued {
  int v;
  Valued(int x) : v(x) {}
};
int main() {
  std::forward_list<int> fl{5, 2, 9, 1};
  fl.push_front(7);
  for (int x : fl) std::cout << x << " ";
  std::cout << "\n";
  auto it = fl.insert_after(fl.before_begin(), 100);
  fl.insert_after(it, {200, 300});
  fl.erase_after(fl.begin());
  for (int x : fl) std::cout << x << " ";
  std::cout << "\n";
  fl.sort();
  fl.reverse();
  fl.remove_if([](int n) { return n > 100; });
  fl.remove(1);
  for (int x : fl) std::cout << x << " ";
  std::cout << std::distance(fl.begin(), fl.end()) << " " << std::accumulate(fl.begin(), fl.end(), 0) << " "
            << *std::max_element(fl.begin(), fl.end()) << " " << (std::find(fl.begin(), fl.end(), 9) != fl.end()) << "\n";
  std::forward_list<std::string> words{"b", "a", "c"};
  std::forward_list<std::string> more{"d", "a"};
  words.sort();
  more.sort();
  words.merge(more);
  words.unique();
  for (const auto& w : words) std::cout << w;
  std::cout << " " << words.empty() << more.empty() << words.front() << "\n";
  auto prev = words.before_begin();
  for (auto cur = words.begin(); cur != words.end(); prev = cur, ++cur)
    if (*cur == "c") {
      words.erase_after(prev);
      break;
    }
  for (const auto& w : words) std::cout << w;
  std::cout << "\n";
  std::forward_list<int> a{1, 2}, b{1, 3};
  std::cout << (a < b) << (a == b) << "\n";
  std::forward_list<Valued> valued(2, Valued(5));
  valued.push_front(Valued(4));
  valued.resize(4, Valued(6));
  for (const auto& item : valued) std::cout << item.v;
  std::cout << "\n";
  int extra[] = {7, 8};
  auto last = a.insert_after(a.before_begin(), extra, extra + 2);
  b.splice_after(b.begin(), a, a.begin());
  b.splice_after(b.before_begin(), a, a.begin(), a.end());
  for (int x : a) std::cout << x;
  std::cout << " ";
  for (int x : b) std::cout << x;
  std::cout << " " << *last << "\n";
  std::forward_list<int> odd{1, 2, 3, 4, 5};
  for (auto prev = odd.before_begin(); std::next(prev) != odd.end();) {
    if (*std::next(prev) % 2 == 0) odd.erase_after(prev);
    else ++prev;
  }
  auto kept = odd.insert_after(odd.before_begin(), 0, 9);
  for (int x : odd) std::cout << x;
  std::cout << " " << (kept == odd.before_begin()) << *std::next(odd.cbefore_begin()) << "\n";
  auto unerased = odd.erase_after(odd.begin(), odd.begin());
  for (int x : odd) std::cout << x;
  std::cout << " " << *unerased << "\n";
  std::string word = "ab";
  std::forward_list<char> deduced(word.begin(), word.end());
  std::forward_list<int> counted(2, 5);
  std::cout << deduced.front() << counted.front() << "\n";
}
