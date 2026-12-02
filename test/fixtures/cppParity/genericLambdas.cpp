#include <concepts>
#include <iostream>
#include <vector>
#include <algorithm>
#include <string>
auto twice(auto x) { return x + x; }
void show(const auto& v) { for (const auto& x : v) std::cout << x << ' '; std::cout << '\n'; }
struct Noisy { int v = 7; Noisy() {} Noisy(const Noisy& o) : v(o.v) { std::cout << "copy "; } };
struct Limits { static constexpr int v = 7; };
template <class F, class T> concept CallableWith = requires(F f, T t) { f(t); };
struct Printer { void print(auto x) const { std::cout << "<" << x << ">"; } };
int applyToSeven(int (*f)(int)) { return f(7); }
int main() {
  int (*inc)(int) = [](auto x) { return x + 1; };
  std::cout << inc(4) << " " << applyToSeven([](auto x) { return x * 2; }) << "\n";
  void (*bump)(int&) = [](auto& x) { x++; };
  bool (*less)(const int&, const int&) = [](const auto& a, const auto& b) { return a < b; };
  int bumped = 1;
  bump(bumped);
  void (*byValue)(int&) = [](auto x) { x++; };
  byValue(bumped);
  int (*mixed)(int&, const int&) = [](int& a, auto b) { return a + b; };
  std::cout << mixed(bumped, 2) << " ";
  std::cout << bumped << less(1, 2) << less(3, 2) << "\n";
  auto add = [](auto a, auto b) { return a + b; };
  std::cout << add(1, 2) << " " << add(1.5, 2) << " " << add(std::string("a"), "b") << "\n";
  std::vector<int> v = {3, 1, 2};
  std::sort(v.begin(), v.end(), [](const auto& a, const auto& b) { return a > b; });
  show(v);
  int base = 10;
  auto plus = [&](auto x) { return x + base; };
  base = 20;
  std::cout << plus(1) << " " << plus(0.5) << "\n";
  auto ident = []<class T>(T x) { return x; };
  std::cout << ident(7) << twice(3) << twice(std::string("ab")) << "\n";
  Printer().print(5); Printer().print("s");
  std::cout << "\n";
  auto counter = [n = 0](auto step) mutable { n += step; return n; };
  std::cout << counter(2) << counter(3) << "\n";
  Noisy noisy;
  auto hidden = [=](auto noisy) { int base = noisy; for (auto v : {1, 2}) base += v; return base; };
  auto blockLocal = [=](auto i) { { int noisy = i; (void)noisy; } return noisy.v + i; };
  std::cout << hidden(1) << " " << blockLocal(1) << "\n";
  std::vector<int> shadowed{1, 2};
  auto byReference = [=](auto) {
    for (const auto& t : shadowed) return t;
    return 0;
  };
  auto byCatch = [=](auto) {
    try {
      throw 4;
    } catch (int t) {
      return t;
    }
    return 0;
  };
  std::cout << byReference(0) << byCatch(0) << "\n";
  int sizeOfVector = 3;
  auto makesVector = [=](auto) {
    std::vector<int> made(sizeOfVector);
    return made.size();
  };
  std::cout << makesVector(0) << "\n";
  {
    Noisy v;
    auto qualified = [=](auto y) { return Limits::v + y; };
    std::cout << qualified(1) << " " << v.v << "\n";
  }
  auto throwing = []() noexcept(false) { throw 5; };
  try {
    throwing();
  } catch (int e) {
    std::cout << "caught " << e << "\n";
  }
  auto integral = []<class T>(T x) requires std::integral<T> { return x; };
  auto leading = []<class T> requires std::integral<T> (T x) { return x; };
  auto floating = [](auto x) noexcept(false) -> int requires std::floating_point<decltype(x)> { return x; };
  auto quiet = [](auto x) noexcept { return x; };
  std::cout << CallableWith<decltype(integral), double> << CallableWith<decltype(leading), double>
            << CallableWith<decltype(integral), int> << CallableWith<decltype(floating), int> << floating(2.5)
            << noexcept(quiet(1)) << noexcept(floating(1.5)) << "\n";
  auto plusOne = [](auto x) noexcept(noexcept(x + 1)) { return x + 1; };
  auto wide = [](const auto& x) noexcept(sizeof(x) < 8) { return sizeof(x); };
  std::cout << plusOne(1) << noexcept(plusOne(1)) << wide(1) << noexcept(wide(1)) << noexcept(wide(1.0)) << "\n";
  auto doubled = []<std::integral T>(T x) { return x * 2; };
  auto scaled = []<std::integral T, class U>(T x, U by) { return x * by; };
  std::cout << doubled(5) << scaled(5, 1.5) << CallableWith<decltype(doubled), int>
            << CallableWith<decltype(doubled), double> << "\n";
}
