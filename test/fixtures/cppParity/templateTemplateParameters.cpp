#include <iostream>
#include <list>
#include <map>
#include <string>
#include <tuple>
#include <vector>

template <class T> struct Box {
  T v;
  std::size_t size() const { return 1; }
};

namespace other {
template <class T> struct Box {
  T v;
};
}  // namespace other

template <class T> using Vec = std::vector<T>;

template <template <class> class C> struct Wrap {
  C<int> c;
};

template <template <class, class> class M> struct Table {
  M<int, std::string> m;
  void put(int k, const std::string& v) { m[k] = v; }
};

template <class T, template <class> class C = Box> struct Holder {
  C<T> held;
};

template <template <class> class C> struct Rewrap {
  Wrap<C> inner;
};

template <template <class> class C, class T> T unbox(const C<T>& c) { return c.v; }

template <template <class...> class C, class T> T first(const C<T>& c) { return *c.begin(); }

template <template <class> class C, class T> void show(const C<T>& c) {
  for (const auto& e : c) std::cout << e << ' ';
  std::cout << '\n';
}

template <template <class> class C = std::vector> std::size_t made() { return C<int>{}.size(); }

template <template <class> class C> struct Kind {
  static constexpr int value = 0;
};
template <> struct Kind<std::vector> {
  static constexpr int value = 1;
};

template <class T> struct Inner {
  static constexpr int value = 0;
};
template <template <class> class C, class T> struct Inner<C<T>> {
  static constexpr int value = 2;
};

template <template <class> class... Cs> struct Many {
  std::tuple<Cs<int>...> parts;
};

template <template <class> class... Cs> std::size_t total() { return (Cs<int>{}.size() + ... + 0); }

int main() {
  Wrap<std::vector> w{std::vector<int>{1, 2, 3}};
  std::cout << w.c.size() << '\n';
  Wrap<Box> b{Box<int>{7}};
  Wrap<other::Box> o{other::Box<int>{8}};
  std::cout << b.c.v << ' ' << o.c.v << '\n';
  Wrap<Vec> a{{4, 5}};
  std::cout << a.c.size() << '\n';

  Table<std::map> t;
  t.put(2, "two");
  t.put(1, "one");
  for (const auto& [k, v] : t.m) std::cout << k << '=' << v << '\n';

  std::cout << unbox(Box<int>{3}) << ' ' << unbox<other::Box>(other::Box<int>{6}) << '\n';
  std::cout << first(std::vector<int>{9, 8}) << ' ' << first(std::list<char>{'x'}) << '\n';
  show(std::vector<int>{1, 2, 3});
  show(std::list<char>{'a', 'b'});

  Holder<double> h{{2.5}};
  Holder<int, std::vector> hv{{1, 2, 3, 4}};
  std::cout << h.held.v << ' ' << hv.held.size() << ' ' << made() << ' ' << made<Box>() << '\n';
  Rewrap<Box> r{{{11}}};
  std::cout << r.inner.c.v << '\n';

  std::cout << Kind<std::vector>::value << Kind<Box>::value << Inner<Box<int>>::value << Inner<int>::value << '\n';
  Many<Box, std::vector> m{{Box<int>{3}, std::vector<int>{1, 2}}};
  std::cout << std::get<0>(m.parts).v << std::get<1>(m.parts).size() << ' ' << total<Box, std::vector, Box>() << '\n';
}
