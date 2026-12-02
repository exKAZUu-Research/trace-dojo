#include <iostream>
struct A { int v; A(int x) : v(x) {} };
struct B { int w; B(int x) : w(x * 2) {} };
template <class... Ts> struct Mixin : Ts... { Mixin(int x) : Ts(x)... {} };
template <class... Fs> struct overloaded : Fs... {
  overloaded(Fs... fs) : Fs(fs)... {}
  using Fs::operator()...;
};
template <class T> struct Visitor { void visit(T) { std::cout << sizeof(T); } };
template <class... Ts> struct Visitors : Visitor<Ts>... { using Visitor<Ts>::visit...; };
int main() {
  Mixin<A, B> mixin(3);
  std::cout << mixin.v << mixin.w << "\n";
  auto twice = [](int x) { return x * 2; };
  auto half = [](double x) { return x / 2; };
  overloaded<decltype(twice), decltype(half)> both(twice, half);
  std::cout << both(3) << " " << both(3.0) << "\n";
  Visitors<char, double, int> visitors;
  visitors.visit('c');
  visitors.visit(1.0);
  visitors.visit(2);
  std::cout << "\n";
}
