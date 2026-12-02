#include <iostream>
template <class T>
struct W {
  T* p;
  operator T&() const noexcept { return *p; }
};
struct Money { double amount; operator double() const { return amount; } };
struct Ref { int v; operator int&() { return v; } };
void show(int) { std::cout << "int "; }
void show(double) { std::cout << "double "; }
void bind(int&) { std::cout << "int&\n"; }
void bind(const int&) { std::cout << "const int&\n"; }
int main() {
  int x = 4; W<int> w{&x}; int& r = w; r = 5; std::cout << x << "\n";
  Money m{2.5}; show(m); Ref f{1}; show(f); bind(f);
}
