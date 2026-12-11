#include <iostream>
#include <typeinfo>
#include <string>
namespace geo { struct Point {}; }
template <class T, class U> struct Pair {};
struct Base { virtual ~Base() = default; };
struct Derived : Base { struct Nested {}; };
int main() {
  Base* missing = nullptr;
  try {
    std::cout << (typeid((*missing)) == typeid(Base)) << "\n";
  } catch (const std::bad_typeid&) {
    std::cout << "bad_typeid\n";
  }
  int i;
  const int ci = 0;
  std::cout << (typeid(i) == typeid(int)) << (typeid(ci) == typeid(int)) << (typeid(i) == typeid(long)) << (typeid(int&) == typeid(int)) << "\n";
  std::cout << (typeid(Pair<int, double>) == typeid(Pair<int, double>)) << (typeid(Pair<int, double>) == typeid(Pair<double, int>)) << (typeid(geo::Point) != typeid(Derived::Nested)) << "\n";
  Base* p = new Derived;
  std::cout << (typeid(*p) == typeid(Derived)) << (typeid(*p) == typeid(Base)) << (typeid(p) == typeid(Base*)) << "\n";
  std::cout << (typeid(std::string) == typeid(std::string)) << (typeid(int*) == typeid(const int*)) << "\n";
  delete p;
}
