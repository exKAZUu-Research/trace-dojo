#include <iostream>
#include <vector>
#include <string>
template <class... Ts> auto sum(Ts... xs) { return (xs + ...); }
template <class... Ts> auto sumFrom(Ts... xs) { return (100 + ... + xs); }
template <class... Ts> void printAll(const Ts&... xs) { (std::cout << ... << xs) << "\n"; }
template <class... Ts> std::size_t count(Ts...) { return sizeof...(Ts); }
template <class... Ts> bool allPositive(Ts... xs) { return (... && (xs > 0)); }
void print() { std::cout << "end\n"; }
template <class T, class... Rest> void print(T first, Rest... rest) { std::cout << first << " "; print(rest...); }
template <class T> void list(const T& last) { std::cout << last << "\n"; }
template <class T, class... Rest> void list(const T& first, const Rest&... rest) { std::cout << first << ", "; list(rest...); }
template <int... N> int total() { return (N + ... + 100); }
template <class T, int... N> T halfSum() { return (T(N) + ... + T(0)) / 2; }
template <class... Ts> std::vector<int> toVector(Ts... xs) { return {static_cast<int>(xs)...}; }
template <class... Ts> void each(Ts... xs) { ((std::cout << "[" << xs << "]"), ...); std::cout << "\n"; }
template <class... Ts> std::vector<int> offsets(Ts... xs) { return {static_cast<int>(sizeof...(Ts) * 10 + xs)...}; }
template <class... Ts> struct Holder { static const int size = sizeof...(Ts); };
template <int... N>
int pick() {
  return 1;
}
template <>
int pick<1, 2>() {
  return 2;
}
template <class... T>
int none(T...) {
  return 1;
}
template <>
int none<>() {
  return 3;
}
template <class T, class... Ts> void lead(T a, const Ts&... xs) {
  std::cout << a << "/" << sizeof...(Ts) << ":";
  ((std::cout << xs << " "), ...);
  std::cout << "\n";
}
int main() {
  std::cout << sum(1, 2, 3) << " " << sum(1.5, 2) << " " << sumFrom(1, 2) << "\n";
  printAll(1, " and ", 2.5, std::string("!"));
  std::cout << count() << count(1, 'a', "s") << "\n";
  std::cout << allPositive(1, 2, 3) << allPositive(1, -2) << allPositive() << "\n";
  print(1, "two", 3.0);
  list(1);
  std::cout << total<1, 2>() << " " << total<1, 1>() << " " << total<>() << " " << halfSum<double, 1, 2>() << "\n";
  list(1, "two", 3.5);
  std::vector<int> v = toVector(1.9, 2, 'A');
  for (int x : v) std::cout << x << " ";
  std::cout << "\n";
  each(1, "x", 2.5);
  for (int x : offsets(1, 2, 3)) std::cout << x << " ";
  std::cout << "\n";
  std::cout << Holder<int, char, double>::size << "\n";
  std::cout << pick<1, 2>() << pick<1>() << none() << none(1) << "\n";
  lead<int, double>(1, 2);
  lead<char, int, int>(66.5, 2.5, 3.5);
  std::cout << sum<int, double>(1, 2.5) << "\n";
}
