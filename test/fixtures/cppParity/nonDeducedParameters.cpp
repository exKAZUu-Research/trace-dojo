#include <iostream>
#include <tuple>
struct Sized { int size; };
struct Base {};
struct Derived : Base {};
template <class T> int isNull(T, int* p) { return p == nullptr; }
template <class T> T apply(T x, int (*op)(int)) { return op(x); }
template <class T> int pointee(T*) { return 1; }
template <class T> int pointee(...) { return 2; }
template <class U> char hasSize(decltype(&U::size)*);
template <class U> long hasSize(...);
template <class... As> void call(void (*f)(As...), As... xs) { f(xs...); }
template <class... Ts> void fromTuple(std::tuple<Ts...> t, Ts... xs) { std::cout << sizeof...(xs) << std::get<1>(t); }
void two(int a, double b) { std::cout << a << " " << b << "\n"; }
int main() {
  std::cout << isNull(1, nullptr) << apply(3, [](int v) { return v * 2; }) << "\n";
  std::cout << pointee<Sized>(nullptr) << pointee<Base>(new Derived) << sizeof(hasSize<Sized>(0)) << "\n";
  call(two, 1, 2.5);
  fromTuple(std::make_tuple(1, 2.5), 1, 2.5);
  std::cout << "\n";
}
