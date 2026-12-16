#include <iostream>
#include <variant>
#include <utility>
#include <string>
#include <vector>
#include <stdexcept>
struct Noisy {
  Noisy(int) {}
  ~Noisy() { std::cout << "~Noisy\n"; }
  auto operator<=>(const Noisy&) const = default;
};
struct Throwing {
  Throwing(int) { throw std::runtime_error("ctor"); }
  auto operator<=>(const Throwing&) const = default;
};
struct Printer {
  void operator()(int i) const { std::cout << "int " << i << "\n"; }
  void operator()(double d) const { std::cout << "double " << d << "\n"; }
  void operator()(const std::string& s) const { std::cout << "string " << s << "\n"; }
};
int main() {
  std::variant<int, double, std::string> v = 3;
  std::cout << v.index() << " " << std::get<int>(v) << " " << std::holds_alternative<int>(v) << " " << sizeof(v) << "\n";
  v = 2.5;
  std::cout << v.index() << " " << std::get<1>(v) << "\n";
  v = "text";
  std::cout << v.index() << " " << std::get<std::string>(v) << "\n";
  std::visit(Printer{}, v);
  std::vector<std::variant<int, std::string>> items{1, std::string("two"), 3};
  for (const auto& item : items) std::visit([](const auto& x) { std::cout << x << ";"; }, item);
  std::cout << "\n";
  try {
    std::get<int>(v);
  } catch (const std::bad_variant_access& e) {
    std::cout << "bad " << e.what() << "\n";
  }
  if (auto* p = std::get_if<std::string>(&v)) std::cout << "has " << *p << "\n";
  std::cout << (std::get_if<int>(&v) == nullptr) << "\n";
  std::variant<std::monostate, int> empty;
  std::cout << empty.index() << " " << std::holds_alternative<std::monostate>(empty) << "\n";
  std::variant<std::monostate, int> otherEmpty;
  std::cout << (empty > otherEmpty) << (empty <= otherEmpty) << (empty >= otherEmpty) << (empty != otherEmpty) << "\n";
  std::variant<int, std::string> a = 5, b = 5, c = std::string("x");
  std::cout << (a == b) << (a != c) << (a < c) << "\n";
  std::cout << (a <= b) << (a >= c) << (c >= a) << (a > c) << "\n";
  std::variant<int, double> nanValue = 0.0 / 0.0, smaller = 1, larger = 2;
  std::cout << (nanValue <= nanValue) << (nanValue >= nanValue) << (nanValue != nanValue) << (smaller <= larger)
            << (smaller >= larger) << ((nanValue <=> nanValue) == 0) << ((smaller <=> larger) < 0) << "\n";
  auto len = std::visit([](const auto& x) -> int { return sizeof(x); }, c);
  std::cout << len << " " << std::variant_size_v<decltype(c)> << "\n";
  v.emplace<std::string>("again");
  std::cout << std::get<2>(v) << "\n";
  std::visit([](const auto& x, const auto& y) { std::cout << x << y << "\n"; }, a, c);
  std::variant<int, double> whole = 2, half = 1.5;
  std::cout << std::visit<double>([](auto p, auto q, auto r) { return p + q + r; }, whole, half, whole) << "\n";
  std::variant<Noisy, Throwing> broken(std::in_place_index<0>, 1);
  try {
    broken.emplace<1>(2);
  } catch (const std::runtime_error&) {
    std::cout << "caught\n";
  }
  std::cout << broken.valueless_by_exception() << (broken.index() == std::variant_npos) << sizeof(std::variant<char, bool>)
            << "\n";
  try {
    std::visit([](const auto&) {}, broken);
  } catch (const std::bad_variant_access&) {
    std::cout << "valueless visit\n";
  }
  auto brokenCopy = broken;
  std::cout << (brokenCopy == broken) << (brokenCopy < broken) << (broken < std::variant<Noisy, Throwing>(std::in_place_index<0>, 3)) << "\n";
  std::variant<int, std::string> moved = std::string("hello");
  std::string taken = std::get<std::string>(std::move(moved));
  std::cout << taken << " [" << std::get<std::string>(moved) << "]\n";
  std::variant_alternative_t<0, const std::variant<int, double>> constant = 3;
  std::cout << constant << "\n";
  std::variant<int, std::string> byType(std::in_place_type<std::string>);
  std::cout << byType.index() << " [" << std::get<std::string>(byType) << "]\n";
}
