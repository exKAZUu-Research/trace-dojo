#include <iostream>

void f(int) { std::cout << "int "; }
void f(double) { std::cout << "double "; }
void g(double) { std::cout << "gd "; }
void hide() { void g(int); }
int main() {
  {
    void f(int);
    void f(double);
    f(2);
    f(1.5);
  }
  hide();
  g(1);
  void later(int);
  later(3);
  std::cout << "\n";
}
void later(int x) { std::cout << "later" << x; }
