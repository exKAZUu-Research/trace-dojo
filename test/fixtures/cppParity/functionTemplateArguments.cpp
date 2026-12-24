#include <cstdio>
#include <vector>
#include <algorithm>
#include <functional>
template <class T> T twice(T x) { return x * 2; }
template <class F> int call(F f) { return f(6); }
template <class R> R apply(R (*f)(int), int v) { return f(v); }
template <class A, class B> A conv(B b) { return (A)b; }
int twice(int a, int b) { return a + b; }
int apply2(int (*f)(int), int v) { return f(v); }
int main() { std::printf("%d %d %d %d\n", call(twice<int>), apply(&twice<int>, 6), apply2(twice<int>, 6), call(conv<int, double>)); auto p = twice<double>; std::printf("%g\n", p(1.5));   std::function<int(int)> wrapped = twice<int>;
  std::printf("%d\n", wrapped(4));
}
