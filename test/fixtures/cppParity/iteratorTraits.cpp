#include <iostream>
#include <iterator>
#include <type_traits>
#include <vector>
int main() {
  std::iterator_traits<int*>::value_type x = 3;
  std::cout << x << std::is_base_of_v<std::input_iterator_tag, std::random_access_iterator_tag>
            << std::is_same_v<std::iterator_traits<const int*>::value_type, int>
            << std::is_same_v<std::iterator_traits<int*>::iterator_category, std::random_access_iterator_tag> << "\n";
}
