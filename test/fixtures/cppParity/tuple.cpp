#include <functional>
#include <iostream>
#include <tuple>
#include <string>
#include <vector>
#include <algorithm>
#include <memory>
std::tuple<int, std::string, double> record() { return {1, "one", 1.5}; }
int add3(int a, int b, int c) { return a + b + c; }
struct Traced {
  int id;
  Traced(int i) : id(i) {}
  Traced(const Traced& o) : id(o.id) { std::cout << "copy" << id << " "; }
  Traced(Traced&& o) : id(o.id) { std::cout << "move" << id << " "; }
};
struct Pair {
  int a, b;
  bool operator<(const Pair& o) const { return std::tie(a, b) < std::tie(o.a, o.b); }
};
int main() {
  std::tuple<int, double, char> t(1, 2.5, 'c');
  std::cout << std::get<0>(t) << " " << std::get<1>(t) << " " << std::get<2>(t) << "\n";
  std::get<0>(t) = 10;
  std::cout << std::get<int>(t) << " " << std::tuple_size_v<decltype(t)> << "\n";
  auto m = std::make_tuple(3, std::string("x"), 4.5);
  std::cout << std::get<1>(m) << "\n";
  int a;
  std::string b;
  double c;
  std::tie(a, b, c) = record();
  std::cout << a << b << c << "\n";
  std::tie(a, std::ignore, c) = m;
  std::cout << a << c << "\n";
  std::vector<std::tuple<int, std::string>> people{{30, "b"}, {20, "a"}, {30, "a"}};
  std::sort(people.begin(), people.end());
  for (const auto& p : people) std::cout << std::get<0>(p) << std::get<1>(p) << " ";
  std::cout << "\n";
  std::cout << (std::make_tuple(1, 2) == std::make_tuple(1, 2)) << (std::make_tuple(1, 2) < std::make_tuple(1, 3)) << "\n";
  std::cout << std::apply(add3, std::make_tuple(1, 2, 3)) << "\n";
  auto joined = std::tuple_cat(std::make_tuple(1), std::make_tuple('z', 2.5));
  std::cout << std::get<1>(joined) << std::tuple_size_v<decltype(joined)> << "\n";
  std::tuple<int, double> deduced{1, 2.0};
  std::tuple_element_t<1, decltype(deduced)> dv = std::get<1>(deduced);
  std::cout << dv << "\n";
  std::tuple<int, int> p = std::make_pair(5, 6);
  std::cout << std::get<1>(p) << "\n";
  std::tuple<const int, int> fixed{3, 4};
  std::cout << (Pair{1, 2} < Pair{1, 3}) << std::get<0>(fixed) << std::get<1>(fixed) << "\n";
  int tiedA = 1, tiedB = 2, tiedC = 3, tiedD = 4;
  auto leftTie = std::tie(tiedA, tiedB);
  auto rightTie = std::tie(tiedC, tiedD);
  std::swap(leftTie, rightTie);
  std::cout << tiedA << tiedB << tiedC << tiedD;
  swap(leftTie, rightTie);
  std::cout << tiedA << tiedB << tiedC << tiedD << "\n";
  auto wrapped = std::make_tuple(std::ref(tiedA), std::cref(tiedB), 5);
  std::get<0>(wrapped) = 9;
  std::cout << tiedA << std::get<1>(wrapped) << std::get<2>(wrapped) << "\n";
  std::tuple<Traced> one(Traced(1));
  std::cout << "| ";
  auto movedCat = std::tuple_cat(std::move(one), std::tuple<int>(2));
  std::cout << "| ";
  auto copiedCat = std::tuple_cat(std::tuple<int>(0), movedCat);
  std::cout << "| ";
  auto owned = std::tuple_cat(std::make_tuple(std::make_unique<int>(7)), std::tuple<>());
  std::cout << *std::get<0>(owned) << std::get<1>(copiedCat).id << "\n";
  Traced first(1), second(2);
  std::tuple<Traced, Traced> inOrder(first, second);
  std::cout << "\n";
  std::tuple<int, int> narrowPair(1, 2);
  std::tuple<long, long> widePair(std::move(narrowPair));
  std::tuple<int> narrowOne(7);
  std::tuple<long> wideOne = narrowOne;
  std::cout << std::get<0>(widePair) << std::get<1>(widePair) << std::get<0>(wideOne) << "\n";
}
