#include <iostream>
#include <stdexcept>
#include <string>
struct AppError : std::runtime_error { using std::runtime_error::runtime_error; };
struct Base {
  int v;
  Base(int x) : v(x) {}
  Base(int x, int y) : v(x * y) {}
  void show(int) const { std::cout << "Base::show(int)\n"; }
  void show(const std::string&) const { std::cout << "Base::show(string)\n"; }
};
struct Derived : Base {
  using Base::Base;
  using Base::show;
  int extra = 5;
  void show(double) const { std::cout << "Derived::show(double)\n"; }
};
struct Overrider : Base {
  Overrider() : Base(1) {}
  void show(int) const { std::cout << "Overrider::show(int)\n"; }
  using Base::show;
};
struct Replacing : Base {
  using Base::Base;
  Replacing(int x) : Base(x * 10) {}
};
struct Hidden {
  int f() { return 3; }
 protected:
  int g() { return 4; }
  int y = 5;
};
struct Mixin {
  int z = 6;
};
struct Exposed : private Hidden, private Mixin {
 public:
  using Hidden::f;
  using Hidden::g;
  using Hidden::y;
  using Mixin::z;
};
int main() {
  try { throw AppError("custom failure"); } catch (const std::exception& e) { std::cout << e.what() << "\n"; }
  Derived a(3), b(2, 4);
  std::cout << a.v << " " << b.v << " " << a.extra << "\n";
  a.show(1); a.show(std::string("s")); a.show(1.5);
  Replacing r(2), r2(2, 3);
  std::cout << r.v << " " << r2.v << "\n";
  Overrider o;
  o.show(1); o.show(std::string("o"));
  Exposed exposed;
  std::cout << exposed.f() << exposed.g() << exposed.y << exposed.z << "\n";
}
