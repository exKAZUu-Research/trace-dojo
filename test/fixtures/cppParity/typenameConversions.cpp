#include <iostream>
#include <iterator>
#include <vector>
#include <list>
template <class C> typename C::value_type first(const C& c) { return c.empty() ? typename C::value_type() : *c.begin(); }
template <class C> typename C::value_type zero() { return typename C::value_type{}; }
template <class It> int kind(It, std::random_access_iterator_tag) { return 1; }
template <class It> int kind(It, std::input_iterator_tag) { return 2; }
template <class It> int dispatch(It it) { return kind(it, typename std::iterator_traits<It>::iterator_category()); }
int main() {
  std::vector<int> v{7, 8};
  std::cout << first(v) << first(std::vector<int>{}) << zero<std::vector<double>>() << dispatch(v.begin()) << dispatch((int*)nullptr) << "\n";
  // typename in a comment: typename X(1)
  std::cout << "typename T::x(" << "\n";
}
