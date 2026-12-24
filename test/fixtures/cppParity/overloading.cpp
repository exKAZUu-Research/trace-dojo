#include <iostream>
#include <string>
using namespace std;
void f(int x) { cout << "int " << x << endl; }
void f(double x) { cout << "double " << x << endl; }
void f(const string& s) { cout << "string " << s << endl; }
void f(char c) { cout << "char " << c << endl; }
void g(long x) { cout << "long " << x << endl; }
void g(double x) { cout << "double " << x << endl; }
void h(int& x) { cout << "ref" << endl; }
void h(const int& x) { cout << "cref" << endl; }
int area(int w, int h) { return w * h; }
int area(int s) { return s * s; }
class Box {
 public:
  Box() : w(1), h(1) { cout << "Box()" << endl; }
  Box(int s) : Box(s, s) { cout << "Box(int)" << endl; }
  Box(int w, int h) : w(w), h(h) { cout << "Box(int,int)" << endl; }
  int area() const { return w * h; }
  int area(int k) const { return k * w * h; }
 private:
  int w, h;
};
void takeBox(Box b) { cout << b.area() << endl; }
struct Big { int v; Big(int x) : v(x) {} };
void take(const Big&) { cout << "take const&" << endl; }
void take(Big&&) { cout << "take &&" << endl; }
void keep(const string&) { cout << "keep const&" << endl; }
void keep(string&&) { cout << "keep &&" << endl; }
struct Token {};
void describe(Token) { cout << "global Token" << endl; }
namespace parser {
void describe(int) { cout << "parser int" << endl; }
void run() { describe(Token{}); }
}  // namespace parser
namespace shapes { void scale(int) { cout << "shapes int" << endl; } }
namespace units { void scale(double) { cout << "units double" << endl; } }
namespace lib {
inline namespace v2 { void scale(double) { cout << "v2 double" << endl; } }
void scale(int) { cout << "lib int" << endl; }
}  // namespace lib
void area(double) { cout << "global double" << endl; }
namespace geo { void area(const char*) { cout << "geo text" << endl; } }
using namespace geo;
int main() {
  f(1); f(2.5); f("text"); f('c'); f(3.0f); f(true);
  g(5L); g(2.0f);
  int a = 1; const int b = 2; h(a); h(b); h(3);
  cout << area(3, 4) << " " << area(5) << endl;
  Box b1; Box b2(3); Box b3(2, 5); Box b4 = 7;
  cout << b1.area() << b2.area() << b3.area() << b4.area() << b3.area(2) << endl;
  takeBox(4);
  short sh = 3; f(sh);
  take(5);
  keep("literal");
  string name = "n";
  keep(name);
  parser::run();
  {
    using namespace shapes;
    using namespace units;
    scale(1); scale(1.5);
  }
  lib::scale(2); lib::scale(2.5);
  area(1.5); area("x");
}
