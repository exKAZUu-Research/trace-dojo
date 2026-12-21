#include <array>
#include <iostream>
#include <string>
#include <tuple>
#include <type_traits>
#include <utility>

int main() {
  std::array<int, 4> arr{4, 3, 2, 1};
  std::cout << std::get<0>(arr) << std::endl;
  std::get<2>(arr) = 9;
  std::cout << arr[2] << std::endl;
  const std::array<int, 2> c{5, 3};
  std::cout << std::get<1>(c) << std::endl;
  std::cout << std::tuple_size<std::array<int, 2>>::value << " " << std::tuple_size_v<const std::array<int, 3>> << std::endl;
  std::cout << std::is_same_v<std::tuple_element_t<0, std::array<int, 2>>, int> << std::endl;
  std::array<std::string, 2> s{"ab", "cd"};
  std::string moved = std::get<1>(std::move(s));
  std::cout << moved << std::endl;
  auto [x, y] = c;
  std::cout << x + y << std::endl;
}
