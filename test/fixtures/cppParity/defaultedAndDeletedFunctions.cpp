#include <iostream>
#include <string>
struct A {
  int x;
  std::string s;
  A() = default;
  A(int v) : x(v) {}
  A(const A&) = default;
  A& operator=(const A&) = default;
  ~A() = default;
};
struct Base { virtual ~Base() = default; virtual int f() const { return 1; } };
struct Derived : Base { int f() const override { return 2; } };
struct NoCopy {
  NoCopy() = default;
  NoCopy(const NoCopy&) = delete;
  NoCopy& operator=(const NoCopy&) = delete;
};
struct Counter {
  int n = 0;
  Counter& operator=(int v) { n = v * 10; return *this; }
};
struct Tracked {
  int id;
  Tracked(int i) : id(i) {}
  Tracked(const Tracked& o) : id(o.id + 100) { std::cout << "copy\n"; }
  Tracked& operator=(const Tracked& o) { id = o.id + 1000; std::cout << "assign\n"; return *this; }
};
struct Mixed {
  Mixed() {}
  Mixed(const Mixed&) = default;
  Mixed(Mixed&) { std::cout << "nonconst copy\n"; }
};
void takesMixed(Mixed) {}
struct Holder { Tracked t{1}; int k = 2; };
struct Point {
  int x = 4;
  std::string label = "p";
  Point();
  ~Point();
  bool operator==(const Point&) const;
};
Point::Point() = default;
Point::~Point() = default;
bool Point::operator==(const Point&) const = default;
void takesInt(int) { std::cout << "int\n"; }
void takesInt(double) = delete;
int main() {
  A a{};
  std::cout << a.x << "[" << a.s << "]\n";
  A b(5);
  A c = b;
  c = a;
  std::cout << b.x << c.x << "\n";
  Base* p = new Derived;
  std::cout << p->f() << "\n";
  delete p;
  NoCopy n;
  Counter k;
  k = 4;
  std::cout << k.n << "\n";
  Holder h1, h2;
  h2.t.id = 7;
  h1 = h2;
  std::cout << h1.t.id << " " << h1.k << "\n";
  Holder h3 = h1;
  std::cout << h3.t.id << "\n";
  takesInt(3);
  Point q1, q2;
  std::cout << q1.x << q1.label << (q1 == q2) << "\n";
  q2.x = 5;
  std::cout << (q1 == q2) << "\n";
  Mixed m;
  const Mixed cm;
  Mixed m2 = m;
  Mixed m3(cm);
  takesMixed(m);
  std::cout << "mixed\n";
}
