#include <iostream>
#include <new>
struct Shape { virtual ~Shape() { std::cout << "~Shape\n"; } };
struct Circle : Shape { ~Circle() override { std::cout << "~Circle\n"; } };
template <class T> void replace(T* p, const T& v) {
  p->~T();
  new (p) T(v);
}
int main() {
  int* p = new int(5);
  int* q = new (p) int(7);
  std::cout << *p << " " << (p == q) << "\n";
  delete p;
  int* r = new (std::nothrow) int(9);
  std::cout << *r << "\n";
  delete r;
  Circle circle;
  Shape* shape = &circle;
  shape->~Shape();
  new (&circle) Circle;
  std::cout << "rebuilt\n";
  int number = 1;
  replace(&number, 5);
  std::cout << number << "\n";
}
