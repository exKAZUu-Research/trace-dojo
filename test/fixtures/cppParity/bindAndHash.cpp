#include <bitset>
#include <functional>
#include <optional>
#include <iostream>
#include <string>
#include <string_view>
#include <unordered_set>
#include <vector>
#include <algorithm>
using namespace std::placeholders;

struct Point {
  int x, y;
  bool operator==(const Point&) const = default;
};
template <>
struct std::hash<Point> {
  std::size_t operator()(const Point& p) const noexcept { return std::hash<int>{}(p.x) * 31 + std::hash<int>{}(p.y); }
};
struct Tile {
  int row;
  std::string label;
  bool operator==(const Tile&) const = default;
};
namespace std {
template <>
struct hash<Tile> {
  size_t operator()(const Tile& t) const { return hash<int>()(t.row) ^ (hash<string>{}(t.label) << 1); }
};
}

int subtract(int a, int b) { return a - b; }
struct Greeter {
  std::string prefix;
  std::string greet(const std::string& name, int times) const {
    std::string out;
    for (int i = 0; i < times; ++i) out += prefix + name + ";";
    return out;
  }
};

int main() {
  auto minus10 = std::bind(subtract, _1, 10);
  auto reversed = std::bind(subtract, _2, _1);
  std::cout << minus10(25) << " " << reversed(3, 10) << "\n";
  Greeter g{"hi "};
  auto twice = std::bind(&Greeter::greet, &g, _1, 2);
  std::cout << twice("bob") << "\n";
  auto nested = std::bind(subtract, std::bind(subtract, _1, 1), _2);
  std::cout << nested(10, 4) << "\n";
  int counter = 0;
  auto add = [](int& c, int d) { c += d; };
  auto byRef = std::bind(add, std::ref(counter), _1);
  byRef(5);
  byRef(6);
  std::cout << counter << "\n";
  auto front = std::bind_front(subtract, 100);
  std::cout << front(1) << "\n";
  std::vector<int> v{5, 1, 4};
  std::sort(v.begin(), v.end(), std::bind(std::greater<int>{}, _1, _2));
  for (int x : v) std::cout << x;
  std::cout << "\n";
  std::cout << std::hash<std::string>{}("hello") << "\n";
  std::cout << std::hash<double>{}(1.5) << " " << std::hash<char>{}('a') << " " << std::hash<long>{}(-3) << "\n";
  std::cout << std::hash<long double>{}(1.0L) << " " << std::hash<long double>{}(-0.0L) << "\n";
  std::cout << std::hash<std::string_view>{}("hello") << "\n";
  std::unordered_set<std::string_view> views{"b", "a", "b"};
  std::cout << views.size() << views.count("a") << "\n";
  std::cout << std::hash<Point>{}(Point{1, 2}) << "\n";
  std::unordered_set<Point> points{{1, 2}, {3, 4}, {1, 2}};
  std::cout << points.size() << points.count({3, 4}) << "\n";
  std::cout << std::is_placeholder_v<decltype(_2)> << std::is_bind_expression_v<decltype(minus10)> << "\n";
  std::unordered_set<Tile> tiles{{1, "a"}, {2, "b"}, {1, "a"}};
  for (auto& tile : tiles) std::cout << tile.row << tile.label;
  std::cout << " " << std::hash<Tile>{}(Tile{3, "c"}) << "\n";
  std::unordered_set<std::optional<int>> maybeKeys{std::nullopt, 5, 17, 3, 40};
  for (auto& key : maybeKeys) std::cout << (key ? *key : -1) << ' ';
  std::cout << std::hash<std::optional<std::string>>{}(std::string("ab")) << "\n";
  std::unordered_set<std::bitset<8>> bitKeys{std::bitset<8>(3), std::bitset<8>(200), std::bitset<8>(9)};
  for (auto& key : bitKeys) std::cout << key << ' ';
  std::bitset<100> wide;
  wide.set(70);
  wide.set(3);
  std::cout << std::hash<std::bitset<100>>{}(wide) << "\n";
}
