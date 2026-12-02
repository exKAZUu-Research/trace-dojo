#include <iostream>
#include <memory>
#include <tuple>
#include <utility>
#include <string>
int main() {
  std::pair<int, std::string> p{1, "one"};
  std::get<0>(p) = 5;
  std::cout << std::get<0>(p) << std::get<1>(p) << std::get<std::string>(p) << "\n";
  const auto& c = p;
  std::cout << std::get<int>(c) << "\n";
  std::string moved = std::get<1>(std::move(p));
  std::pair<std::unique_ptr<int>, int> owner{std::make_unique<int>(4), 1};
  std::unique_ptr<int> u = std::get<std::unique_ptr<int>>(std::move(owner));
  std::tuple<std::unique_ptr<int>, int> t{std::make_unique<int>(6), 2};
  std::unique_ptr<int> w = std::get<std::unique_ptr<int>>(std::move(t));
  std::cout << moved << *u << *w << (owner.first == nullptr) << (std::get<0>(t) == nullptr) << "\n";
}
