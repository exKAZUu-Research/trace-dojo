#include <iostream>
#include <memory>
#include <optional>
#include <string>
struct V {
  int x, y;
  V operator+(const V& o) const { return {x + o.x, y + o.y}; }
  V& operator+=(const V& o) { x += o.x; y += o.y; return *this; }
  V operator-() const { return {-x, -y}; }
  bool operator==(const V& o) const { return x == o.x && y == o.y; }
  int operator[](int i) const { return i == 0 ? x : y; }
  V& operator++() { ++x; return *this; }
  V operator++(int) { V old = *this; ++y; return old; }
  explicit operator bool() const { return x != 0 || y != 0; }
};
V operator*(int k, const V& v) { return {k * v.x, k * v.y}; }
std::ostream& operator<<(std::ostream& os, const V& v) { return os << "(" << v.x << ", " << v.y << ")"; }
bool operator<(const V& a, const V& b) { return a.x < b.x; }
struct Adder {
  int base;
  int operator()(int a) const { return base + a; }
  int operator()(int a, int b) const { return base + a + b; }
};
struct Wrapper {
  V v{7, 8};
  V* operator->() { return &v; }
  V& operator*() { return v; }
};
struct Celsius {
  double c;
  operator double() const { return c; }
};
struct Index {
  int i;
  operator int() const { return i; }
};
enum Color { RED, GREEN };
std::ostream& operator<<(std::ostream& os, Color c) { return os << (c == RED ? "red" : "green"); }
struct Sequenced {
  int v;
  Sequenced& operator,(const Sequenced&) { return *this; }
};
struct Tagged {
  int v = 5;
};
int operator,(int a, Tagged t) { return a + 100 + t.v; }
struct Result {
  int value;
  bool ok;
  explicit operator bool() const { return ok; }
  operator int() const { return value; }
};
struct AddressProxy {
  int v = 1;
  AddressProxy* operator&() {
    std::cout << "addr ";
    return nullptr;
  }
};
int main() {
  AddressProxy proxy;
  std::optional<AddressProxy> held = AddressProxy{};
  std::cout << (&proxy == nullptr) << (std::addressof(proxy) == nullptr) << held->v << "\n";
  Sequenced first{1}, second{2};
  Tagged tagged;
  std::cout << (first, second).v << " " << (1, tagged) << "\n";
  V a{1, 2}, b{3, 4};
  V c = a + b;
  std::cout << c << " " << -a << " " << 2 * b << "\n";
  c += a;
  std::cout << c << (a == b) << (a != b) << (a < b) << c[0] << c[1] << "\n";
  V d = c++;
  ++c;
  std::cout << d << c << "\n";
  if (a) std::cout << "truthy\n";
  Adder add{10};
  std::cout << add(1) << " " << add(1, 2) << "\n";
  Wrapper w;
  std::cout << w->x << (*w).y << "\n";
  Celsius t{36.5};
  double dd = t;
  std::cout << dd + 1 << " " << t * 2 << "\n";
  double sum = 0.5;
  sum += t;
  int scaled = 2;
  scaled *= t;
  std::cout << sum << " " << scaled << "\n";
  int digits[3] = {4, 5, 6};
  Index at{2};
  int* grown = new int[at]{7, 8};
  switch (at) {
    case 2: std::cout << digits[at] << at[digits] << grown[Index{1}] << "\n"; break;
    default: std::cout << "other\n";
  }
  delete[] grown;
  std::cout << RED << " " << GREEN << "\n";
  Result result{0, true};
  std::cout << !result << (result && true) << (result || false) << (result ? 1 : 0) << "\n";
}
