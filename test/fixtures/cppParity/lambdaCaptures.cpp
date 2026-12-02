#include <algorithm>
#include <iostream>
#include <string>
#include <vector>
struct Counter {
  int count = 0;
  int base = 100;
  auto adder() { return [this](int n) { count += n; return base + count; }; }
  int run() {
    auto inc = [=]() { return count + 1; };
    auto twice = [&] { count *= 2; };
    twice();
    return inc();
  }
  int nested() { auto outer = [&] { auto inner = [&] { count++; return count; }; return inner(); }; return outer(); }
};
auto square = [](int v) { return v * v; };
auto makeMultiplier(int k) { return [k](int x) { return x * k; }; }
struct Nested {
  int n = 5;
  int get() { return n; }
  int run() {
    auto outer = [this] {
      auto inner = [this] { return this->get(); };
      return inner();
    };
    return outer();
  }
};
class Summer : public Counter {
  int bonus = 1;
  friend int bonusOf(Summer& s);

 public:
  int addAll(const std::vector<int>& values) {
    std::for_each(values.begin(), values.end(), [this](int x) { count += x + bonus; });
    return [=] { return run() + base; }();
  }
};
int bonusOf(Summer& s) { return [&] { return s.bonus; }(); }
int main() {
  int a = 3, b = 4;
  auto add = [](int x, int y) { return x + y; };
  std::cout << add(a, b) << "\n";
  auto byCopy = [a]() { return a * 10; };
  auto byRef = [&b]() { b += 1; return b; };
  a = 100;
  std::cout << byCopy() << " " << byRef() << " " << b << "\n";
  auto counter = [n = 0]() mutable { return ++n; };
  std::cout << counter() << counter() << counter() << "\n";
  std::string name = "abc";
  auto greet = [&, a](const std::string& s) -> std::string { return s + name + std::to_string(a); };
  std::cout << greet("hi ") << "\n";
  auto half = [](double d) { return d / 2; };
  std::cout << half(5) << "\n";
  auto times3 = makeMultiplier(3);
  std::cout << times3(7) << "\n";
  Counter c;
  auto f = c.adder();
  std::cout << f(5) << " " << f(2) << " " << c.count << " " << c.run() << " " << c.nested() << "\n";
  const int K = 9;
  auto useK = [] { return K; };
  std::cout << useK() << "\n";
  std::vector<int> limits;
  auto pushK = [&] { limits.push_back(K); };
  pushK();
  auto maxK = [=](int x) { return std::max(K, x); };
  auto addressK = [&] { return &K; };
  std::cout << limits[0] << " " << maxK(3) << " " << (addressK() == &K) << "\n";
  auto copyThenRef = [=] { auto in = [&] { return a + b; }; return in(); };
  auto mutableCopy = [=]() mutable { auto in = [&] { return ++a; }; in(); return a; };
  std::cout << copyThenRef() << " " << mutableCopy() << " " << a << "\n";
  auto nested = [a](int x) { return [a, x](int y) { return a + x + y; }; };
  std::cout << nested(1)(2) << "\n";
  [] { std::cout << "immediate\n"; }();
  auto noReturn = [&a]() { a = 5; };
  noReturn();
  std::cout << a << "\n";
  static auto cube = [](int v) { return v * square(v); };
  std::cout << square(4) << " " << cube(3) << "\n";
  int digits[3] = {1, 2, 3};
  std::string grid[2][2] = {{"a", "b"}, {"c", "d"}};
  auto last = [digits] { return digits[2]; };
  auto corner = [=]() mutable { grid[1][1] += "!"; return grid[1][1] + std::to_string(digits[0]); };
  digits[2] = 30;
  std::cout << last() << " " << corner() << corner() << grid[1][1] << "\n";
  Nested withNestedThis;
  std::cout << withNestedThis.run() << "\n";
  auto doubled = [](int k = 1) { return k * 2; };
  int counted = 0;
  auto bump = [&counted](int k = 1) { counted += k; };
  bump();
  bump(4);
  std::cout << doubled() << doubled(5) << counted << "\n";
  Summer summer;
  std::cout << summer.addAll({1, 2, 3}) << " " << bonusOf(summer) << "\n";
}
