#include <iostream>
#include <variant>
#include <string>
template <class... Ts> struct overloaded : Ts... { using Ts::operator()...; };
template <class... Ts> overloaded(Ts...) -> overloaded<Ts...>;
template <class... Ts> class PrivateOverloads : private Ts... {
public:
  using Ts::operator()...;
};
int main() {
  std::variant<int, std::string> v = std::string("hi");
  std::visit(overloaded{[](int i) { std::cout << "int " << i << "\n"; },
                        [](const std::string& s) { std::cout << "str " << s << "\n"; }},
             v);
  v = 4;
  std::visit(overloaded{[](int i) { std::cout << "int " << i << "\n"; },
                        [](const std::string& s) { std::cout << "str " << s << "\n"; }},
             v);
  auto one = [](int) { return 1; };
  auto two = [](double) { return 2; };
  PrivateOverloads<decltype(one), decltype(two)> pick;
  std::cout << pick(1) << pick(1.5) << "\n";
}
