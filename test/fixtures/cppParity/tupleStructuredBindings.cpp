#include <iostream>
#include <tuple>
#include <map>
#include <string>
std::tuple<int, std::string, double> record() { return {7, "seven", 7.5}; }
struct Q {
  int a = 1;
  std::string b = "q";
  template <std::size_t I> auto& get() {
    if constexpr (I == 0) return a;
    else return b;
  }
};
template <> struct std::tuple_size<Q> : std::integral_constant<std::size_t, 2> {};
template <std::size_t I> struct std::tuple_element<I, Q> { using type = std::conditional_t<I == 0, int, std::string>; };
namespace geo {
struct P { double x = 1.5, y = 2.5; };
template <std::size_t I> double& get(P& p) { return I == 0 ? p.x : p.y; }
}
template <> struct std::tuple_size<geo::P> : std::integral_constant<std::size_t, 2> {};
template <std::size_t I> struct std::tuple_element<I, geo::P> { using type = double; };
struct Pixel { int r = 1; int g = 2; };
template <std::size_t I> int get(const Pixel& p) { return I == 0 ? p.r : p.g * 10; }
template <> struct std::tuple_size<Pixel> : std::integral_constant<std::size_t, 2> {};
template <std::size_t I> struct std::tuple_element<I, Pixel> { using type = int; };
struct Moved { int a = 3; int b = 4; };
template <std::size_t I> int get(Moved&& m) { return I == 0 ? m.a : m.b; }
template <> struct std::tuple_size<Moved> : std::integral_constant<std::size_t, 2> {};
template <std::size_t I> struct std::tuple_element<I, Moved> { using type = int; };
int main() {
  auto [id, name, score] = record();
  std::cout << id << " " << name << " " << score << "\n";
  std::tuple<int, int> t{1, 2};
  auto& [x, y] = t;
  x = 10;
  std::cout << std::get<0>(t) << " " << y << "\n";
  const auto [cx, cy] = t;
  std::cout << cx + cy << "\n";
  std::map<std::string, std::tuple<int, int>> m{{"a", {1, 2}}};
  for (const auto& [key, value] : m) {
    auto [p, q] = value;
    std::cout << key << p << q << "\n";
  }
  Q custom;
  auto& [qa, qb] = custom;
  qa = 7;
  std::cout << custom.a << qb << "\n";
  geo::P point;
  auto& [px, py] = point;
  py = 9;
  std::cout << px << point.y << "\n";
  Pixel pixel;
  auto& [red, green] = pixel;
  std::cout << red << green << "\n";
  Moved moved;
  auto [ma, mb] = moved;
  std::cout << ma << mb << "\n";
}
