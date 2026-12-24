#include <concepts>
#include <iostream>
#include <type_traits>
template <class T> inline constexpr bool B1 = !std::is_same_v<T, int>;
template <class T> inline constexpr bool B2 = std::is_same_v<T, char8_t>;
template <class T> requires B1<T> int f1(T) { return 1; }
template <class T> requires (!B2<T>) int f2(T) { return 2; }
template <class T> constexpr int rank = 0;
template <std::integral T> constexpr int rank<T> = 1;
template <class T> requires std::floating_point<T> constexpr int rank<T> = 2;
template <class T> struct Kind { static constexpr char name = 'g'; };
template <std::floating_point T> struct Kind<T> { static constexpr char name = 'f'; };
template <class T> struct Kind<T*> { static constexpr char name = 'p'; };
template <class T> requires std::integral<T> struct Kind<T*> { static constexpr char name = 'i'; };
int main() {
  std::cout << B1<unsigned> << B2<unsigned> << std::is_same_v<unsigned, char8_t> << "\n";
  std::cout << f1(1u) << f2(1u) << "\n";
  std::cout << rank<int> << rank<double> << rank<char*> << "\n";
  std::cout << Kind<int>::name << Kind<double>::name << Kind<int*>::name << Kind<double*>::name << "\n";
}
