#include <iostream>
#include <string>
#include <type_traits>
#include <vector>

template <class T>
class List {
  T items[3] = {1, 2, 3};

 public:
  template <bool Const>
  struct Iter {
    using P = std::conditional_t<Const, const T*, T*>;
    P p;
    auto& operator*() const { return *p; }
    Iter& operator++() {
      ++p;
      return *this;
    }
    bool operator!=(const Iter& o) const { return p != o.p; }
  };
  Iter<false> begin() { return Iter<false>{items}; }
  Iter<false> end() { return Iter<false>{items + 3}; }
  Iter<true> cbegin() const { return Iter<true>{items}; }
  Iter<true> cend() const { return Iter<true>{items + 3}; }
  template <class U>
  using Pair = std::vector<U>;
};

struct Plain {
  template <class U>
  struct Box {
    U u;
    U get() const { return u; }
    static int count() { return 7; }
  };
  template <class U>
  struct Box<U*> {
    static int count() { return 8; }
  };
  Box<int> b{5};
  int twice() const { return b.get() * 2 + Box<double>::count(); }
};

template <class T>
struct Outer {
  template <class U>
  struct Inner {
    T t;
    U u;
    T sum() const { return t + u; }
    template <class V>
    struct Deep {
      T t;
      U u;
      V v;
    };
  };
};

template <class T, class U>
T make(T a, U b) {
  typename Outer<T>::template Inner<U> x{a, b};
  return x.sum();
}

namespace geo {
struct Shape {
  template <class U>
  struct Size {
    U w;
    Size(U w) : w(w) {}
  };
};
}  // namespace geo

template <class U>
using Size = geo::Shape::Size<U>;

struct Derived : Plain {
  Box<char> c{'q'};
};

int main() {
  List<int> l;
  for (auto& x : l) x *= 10;
  for (auto it = l.cbegin(); it != l.cend(); ++it) std::cout << *it << " ";
  List<int>::Pair<double> pair{2.5};
  std::cout << pair[0] << "\n";
  Plain pl;
  std::cout << pl.twice() << " " << Plain::Box<char>{'z'}.get() << Plain::Box<int*>::count() << "\n";
  Outer<int>::Inner<std::string> in{1, "s"};
  std::cout << in.t << in.u << " " << make(1, 2.5) << " " << make(1.5, 2) << "\n";
  Outer<int>::Inner<char>::Deep<double> deep{1, 'y', 2.5};
  typename Outer<int>::template Inner<long>::template Deep<int> other{3, 4, 5};
  std::cout << deep.t << deep.u << deep.v << " " << other.t + other.u + other.v << "\n";
  geo::Shape::Size<double> size(3.5);
  Size<int> alias{4};
  Derived d;
  std::cout << size.w << " " << alias.w << " " << d.c.u << d.b.u << "\n";
}
