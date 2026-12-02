#include <initializer_list>
#include <iostream>
#include <vector>
#include <utility>
#include <array>
#include <map>
#include <set>
#include <string>
#include <variant>
#include <algorithm>
#include <functional>
#include <numeric>
template <class T> struct Box { T v; Box(T x) : v(x) {} };
template <class T, class U> struct Two { T a; U b; Two(T x, U y) : a(x), b(y) {} };
template <class T> struct Agg { T x; T y; };
template <class T, class U> struct Partial { T x; U y; int z{5}; T w; };
template <class T> struct Counted { T value; static constexpr int limit = 3; };
template <class T> struct Named { T value; Named(const char* s) : value(s) {} };
Named(const char*)
    -> Named<std::string>;
template <class T> struct Holder { T v; template <class U> Holder(U u, int) : v(u) {} };
template <class T> Holder(T, int) -> Holder<T>;
template <class T> struct List { std::vector<T> items; List(std::initializer_list<T> l) : items(l) {} };
template <class T> struct Slot { int size; Slot(T) : size(sizeof(T)) {} Slot(T*) : size(-static_cast<int>(sizeof(T))) {} };
template <class... Fs> struct overloaded : Fs... { using Fs::operator()...; };
struct Designated {
  int first, second;
};
template <class T>
struct HoldsCallable {
  T call;
  HoldsCallable(T call) : call(call) {}
};
template <class T> struct TwoConstructors {
  TwoConstructors(T, std::string) { std::cout << "str "; }
  TwoConstructors(T, int) { std::cout << "int "; }
};
template <class T>
struct CopiedBox {
  T value;
  CopiedBox(T v) : value(v) {}
};

template <class T>
struct Listed {
  int n;
  Listed(std::initializer_list<T> xs) : n((int)xs.size()) {}
};
template <class T>
struct Row {
  T cells[3];
};
template <class T, int N>
int countOf(const T (&)[N]) {
  return N;
}
int main() {
  Listed listed({1, 2, 3});
  Row row{{7, 8, 9}};
  std::cout << listed.n << " " << row.cells[2] << " " << countOf({1, 2, 3, 4}) << "\n";
  std::vector fromList({1, 2, 3});
  std::set sortedList({3, 1, 2});
  std::vector nested({std::vector<int>{1, 2}});
  std::cout << fromList.size() << " " << *sortedList.begin() << " " << nested[0].size() << "\n";
  Box b(3);
  Box c{2.5};
  Box d = b;
  Box e = Box(7);
  auto f = Box{'x'};
  Two t(1, std::string("s"));
  Agg a{1, 2};
  Named n("abc");
  Holder h(1.5, 0);
  std::cout << b.v << " " << c.v << " " << d.v << " " << e.v << " " << f.v << " " << t.b << " " << a.y << " " << n.value.size() << " " << h.v << "\n";
  std::vector v{1, 2, 3};
  std::vector w(3, 2.5);
  std::pair p(1, 2.5);
  std::array arr{1, 2, 3, 4};
  std::set s{3, 1, 2};
  std::vector copy = v;
  std::pair q{std::string("k"), 'c'};
  std::cout << v.size() << " " << w[2] << " " << p.second << " " << arr.size() << " " << *s.begin() << " " << copy.size() << " " << q.first << q.second << "\n";
  List list{1, 2, 3};
  auto words = List{std::string("a"), std::string("b")};
  std::cout << list.items.size() << " " << words.items[1] << "\n";
  int target = 0;
  Slot slot(&target);
  Slot other(1.5);
  std::cout << slot.size << " " << other.size << "\n";
  std::variant<int, std::string> var = std::string("text");
  auto visitor = overloaded{[](int i) { return i; }, [](const std::string& s) { return static_cast<int>(s.size()); }};
  std::cout << std::visit(visitor, var) << "\n";
  std::map m{std::pair{1, std::string("one")}, std::pair{2, std::string("two")}};
  std::cout << m[2] << " " << sizeof(arr) << "\n";
  TwoConstructors byInt(1, 2);
  TwoConstructors byString(1, std::string("x"));
  std::cout << "\n";
  auto* heapPair = new std::pair(1, 2.5);
  std::cout << heapPair->second << "\n";
  delete heapPair;
  auto* designated = new Designated{.first = 1, .second = 2};
  auto* callable = new HoldsCallable([](int x) { return x + 1; });
  std::cout << designated->second << callable->call(1) << "\n";
  delete designated;
  delete callable;
  std::vector fromRange(v.begin(), v.end());
  std::set setFromRange(fromRange.rbegin(), fromRange.rend());
  std::map mapFromRange(m.begin(), m.end());
  std::vector iterators{v.begin(), v.end()};
  std::cout << fromRange[0] + fromRange[2] << " " << setFromRange.size() << " " << mapFromRange[1] << " " << iterators[1] - iterators[0] << "\n";
  Partial partial{1, 2.5};
  std::cout << partial.x << partial.y << partial.z << partial.w << "\n";
  Counted counted{2.5};
  std::cout << counted.value << counted.limit << "\n";
  std::sort(fromRange.begin(), fromRange.end(), std::greater{});
  std::cout << fromRange[0] << std::accumulate(fromRange.begin(), fromRange.end(), 1, std::multiplies{}) << "\n";
  std::cout << R"(
Named(const char*) -> Named<std::string>;
)";
  const CopiedBox<int> constant(1);
  CopiedBox copied(constant);
  copied.value = 5;
  std::cout << copied.value << "\n";
}
