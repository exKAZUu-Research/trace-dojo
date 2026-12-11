#include <iostream>
#include <iterator>
#include <type_traits>
#include <list>
#include <set>
#include <vector>
struct Walker {
  using iterator_category = std::bidirectional_iterator_tag;
  using value_type = int;
  using difference_type = long;
  using pointer = int*;
  using reference = int&;
  int& operator*() const;
};
struct PointerlessWalker {
  using iterator_category = std::forward_iterator_tag;
  using value_type = int;
  using difference_type = long;
  using reference = int&;
  int& operator*() const;
};
int main() {
  std::iterator_traits<int*>::value_type x = 3;
  std::cout << x << std::is_base_of_v<std::input_iterator_tag, std::random_access_iterator_tag>
            << std::is_same_v<std::iterator_traits<const int*>::value_type, int>
            << std::is_same_v<std::iterator_traits<int*>::iterator_category, std::random_access_iterator_tag> << "\n";
  std::cout << std::is_same_v<std::iterator_traits<std::list<int>::iterator>::iterator_category, std::bidirectional_iterator_tag>
            << std::is_same_v<std::iterator_traits<std::vector<int>::const_iterator>::value_type, int>
            << std::is_same_v<std::iterator_traits<std::set<int>::iterator>::reference, const int&> << "\n";
  using Reverse = std::reverse_iterator<Walker>;
  using Moved = std::move_iterator<int*>;
  std::cout << std::is_same_v<std::iterator_traits<Reverse>::iterator_category, std::bidirectional_iterator_tag>
            << std::is_same_v<std::iterator_traits<Moved>::iterator_category, std::random_access_iterator_tag>
            << std::is_same_v<std::iterator_traits<std::istream_iterator<int>>::iterator_category, std::input_iterator_tag>
            << std::is_same_v<std::iterator_traits<std::ostream_iterator<int>>::iterator_category, std::output_iterator_tag>
            << "\n";
  struct Point {
    int x;
  };
  std::vector<Point> points{{1}, {2}};
  std::cout << std::make_reverse_iterator(points.data() + 2)->x << "\n";
  std::cout << std::is_void_v<std::iterator_traits<PointerlessWalker>::pointer> << "\n";
}
