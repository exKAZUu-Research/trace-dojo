#include <iostream>
struct Sized { int size; };
struct Base {};
struct Derived : Base {};
template <class T> int isNull(T, int* p) { return p == nullptr; }
template <class T> T apply(T x, int (*op)(int)) { return op(x); }
template <class T> int pointee(T*) { return 1; }
template <class T> int pointee(...) { return 2; }
template <class U> char hasSize(decltype(&U::size)*);
template <class U> long hasSize(...);
int main() {
  std::cout << isNull(1, nullptr) << apply(3, [](int v) { return v * 2; }) << "\n";
  std::cout << pointee<Sized>(nullptr) << pointee<Base>(new Derived) << sizeof(hasSize<Sized>(0)) << "\n";
}
