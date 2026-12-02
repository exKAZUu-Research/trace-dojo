#include <optional>
#include <iostream>
#include <concepts>
#include <memory>
#include <string>
template <class T> concept Small = sizeof(T) <= 2;
template <class T> concept Addable = requires (T a, T b) { a + b; { a * b } -> std::convertible_to<T>; };
template <class T> concept Movable = requires (T t) { { std::move(t) } -> std::same_as<T&&>; { t } -> std::same_as<T&>; };
template <class T> concept HasSize = requires (const T& t) { t.size(); typename T::value_type; };
template <std::integral T> T half(T x) { return x / 2; }
template <class T> requires std::floating_point<T> T half(T x) { return x / 2; }
template <class T> std::string kind(T) requires Small<T> { return "small"; }
template <class T> std::string kind(T) requires (!Small<T>) { return "large"; }
void show(std::integral auto x) { std::cout << "int:" << x << " "; }
void show(std::floating_point auto x) { std::cout << "float:" << x << " "; }
template <HasSize C> std::size_t sizeOf(const C& c) { return c.size(); }
template <class T> void moves(T) { if constexpr (requires { requires std::movable<T>; }) std::cout << "movable "; }
template <std::invocable<int> F> int callWith(F f) { return f(4); }
template <class T> concept Value = std::regular<T>;
template <class T> const char* sized(const T&) { return "unsized"; }
template <HasSize T> const char* sized(const T&) { return "sized"; }
const char* number(auto) { return "any"; }
const char* number(std::integral auto) { return "integral"; }
template <class T> const char* small(T) { return "any"; }
template <class T> const char* small(T) requires Small<T> { return "small"; }
template <class T> requires Addable<T> && (sizeof(T) >= 4) T add(T a, T b) { return a + b; }
template <class T> const char* width(T a) requires (sizeof(a) > 1) { return "wide"; }
template <class T> const char* width(T a) requires (sizeof(a) == 1) { return "narrow"; }
template <class T>
char sizeKind(const T& t) {
  if constexpr (requires { t.size(); })
    return 'S';
  else
    return 'N';
}
template <class T, class U = int> concept SameAsDefault = std::same_as<T, U>;
struct NonConstEq { int v; bool operator==(NonConstEq& o) { return v == o.v; } };
struct ExplicitCopy { ExplicitCopy() {} explicit ExplicitCopy(const ExplicitCopy&) {} };
int main() {
  std::cout << half(7) << " " << half(7.0) << "\n";
  std::cout << kind('a') << " " << kind(1.0) << "\n";
  show(3); show(2.5);
  std::cout << "\n";
  std::cout << sizeOf(std::string("abc")) << " " << add(2, 3) << "\n";
  std::cout << Small<char> << Small<int> << Addable<std::string> << HasSize<int> << std::same_as<int, int> << "\n";
  std::cout << std::copy_constructible<std::string> << std::copy_constructible<std::unique_ptr<int>> << "\n";
  moves(1);
  std::cout << sized(std::string("x")) << " " << sized(1) << " " << number(1) << " " << number(1.5) << " " << small('a')
            << " " << small(1) << "\n";
  std::cout << callWith([](int x) { return x * 2; }) << " " << Value<int> << Value<std::unique_ptr<int>>
            << std::movable<std::unique_ptr<int>> << std::copyable<std::unique_ptr<int>>
            << std::predicate<bool (*)(int), int> << std::assignable_from<int&, int> << "\n";
  static_assert(std::integral<long> && !std::integral<double>);
  std::cout << std::copy_constructible<int&> << std::copy_constructible<const int&> << std::copy_constructible<int&&>
            << "\n";
  std::cout << sizeKind(std::optional<int>{}) << sizeKind(std::string("ab")) << "\n";
  std::cout << std::invocable<int, int> << std::predicate<int, int> << "\n";
  std::cout << width(2) << " " << width('x') << "\n";
  std::cout << Movable<std::string> << "\n";
  std::cout << SameAsDefault<int> << SameAsDefault<long> << std::equality_comparable<NonConstEq>
            << std::copy_constructible<ExplicitCopy> << std::convertible_to<ExplicitCopy&, ExplicitCopy> << "\n";
}
