#include <iostream>
#include <compare>
#include <set>
#include <string>
#include <string_view>
#include <optional>
#include <algorithm>
#include <vector>
struct Version {
  int major, minor;
  auto operator<=>(const Version&) const = default;
};
struct Score {
  int points;
  std::weak_ordering operator<=>(const Score& other) const { return points <=> other.points; }
};
struct Name {
  std::string first, last;
  bool operator==(const Name&) const = default;
};
struct Temp {
  double value;
  std::partial_ordering operator<=>(const Temp& o) const { return value <=> o.value; }
  bool operator==(const Temp& o) const { return value == o.value; }
};
struct P { int x; friend bool operator==(const P&, const P&) = default; };
template <class T> struct Ordered { T v; auto operator<=>(const Ordered&) const = default; };
struct Unordered { int id; };
enum class Suit { Clubs, Spades };
struct Card { Suit suit; int rank; auto operator<=>(const Card&) const = default; };
struct FriendOrder { int x; friend auto operator<=>(const FriendOrder&, const FriendOrder&) = default; };
struct Grid {
  int cells[2][2];
  auto operator<=>(const Grid&) const = default;
};
struct Keyed {
  int id, cache;
  bool operator==(const Keyed& other) const { return id == other.id; }
  std::strong_ordering operator<=>(const Keyed& other) const { return other.id <=> id; }
};
struct Record : Keyed {
  int value;
  auto operator<=>(const Record&) const = default;
};
struct Meter {
  int value;
  std::weak_ordering operator<=>(int other) const { return value <=> other; }
  bool operator==(int other) const { return value == other; }
};
struct Meters {
  int value;
  Meters(int v) : value(v) {}
  auto operator<=>(const Meters&) const = default;
};
int main() {
  Grid g{{{1, 2}, {3, 4}}}, h{{{1, 2}, {3, 4}}}, k{{{1, 2}, {3, 5}}};
  std::cout << (g == h) << (g == k) << (g < k) << "\n";
  Record r1{{1, 1}, 3}, r2{{1, 2}, 3}, r3{{2, 0}, 3};
  std::cout << (r1 == r2) << (r1 < r3) << (r1 > r3) << "\n";
  Version a{1, 2}, b{1, 5};
  std::cout << (a < b) << (a > b) << (a == b) << (a != b) << (a <= a) << ((a <=> b) < 0) << "\n";
  auto c = 3 <=> 5;
  std::cout << (c < 0) << (c == std::strong_ordering::less) << ((2.0 <=> 1.0) > 0) << "\n";
  std::set<Version> versions = {{2, 0}, {1, 9}, {1, 10}};
  for (auto v : versions) std::cout << v.major << "." << v.minor << " ";
  std::cout << "\n";
  std::cout << (Name{"a", "b"} == Name{"a", "b"}) << (Name{"a", "b"} != Name{"a", "c"}) << "\n";
  Temp t1{1.5}, t2{2.5};
  std::cout << (t1 < t2) << (t1 >= t2) << (P{1} == P{1}) << "\n";
  std::vector<Version> vs = {{3, 1}, {1, 2}};
  std::sort(vs.begin(), vs.end());
  std::cout << vs[0].major << ((std::string("a") <=> std::string("b")) < 0) << "\n";
  std::partial_ordering partial = 1 <=> 2;
  std::cout << (Score{1} < Score{2}) << (partial < 0) << "\n";
  std::strong_ordering strongResult = 1 <=> 2;
  std::partial_ordering widened = strongResult;
  Meters m(3);
  std::cout << (2 > m) << (2 < m) << (3 <= m) << (4 >= m) << "\n";
  std::cout << (widened == strongResult) << (std::strong_ordering::equal == std::weak_ordering::equivalent) << "\n";
  std::string word = "b";
  std::string_view view = "b";
  std::cout << ((word <=> "abc") > 0) << (("c" <=> word) > 0) << ((view <=> "abc") > 0) << ((view <=> word) == 0) << "\n";
  Meter meter{5};
  std::cout << ((3 <=> meter) < 0) << ((7 <=> meter) > 0) << (3 < meter) << "\n";
  std::optional<int> maybe = 3, empty;
  std::cout << ((maybe <=> 2) > 0) << ((2 <=> maybe) < 0) << ((empty <=> std::nullopt) == 0) << ((std::nullopt <=> maybe) < 0) << ((empty <=> 1) < 0) << "\n";
  std::cout << ((Suit::Clubs <=> Suit::Spades) < 0) << (Card{Suit::Spades, 1} > Card{Suit::Clubs, 9}) << "\n";
  Ordered<Unordered> unorderedBox{{4}};
  std::cout << unorderedBox.v.id << (Ordered<int>{1} < Ordered<int>{2}) << "\n";
  std::cout << (FriendOrder{1} == FriendOrder{1}) << (FriendOrder{1} != FriendOrder{1}) << (FriendOrder{1} < FriendOrder{2}) << "\n";
}
