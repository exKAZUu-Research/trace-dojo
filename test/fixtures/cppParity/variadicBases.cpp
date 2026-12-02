#include <iostream>
template <class T> struct Visitor { void visit(T) { std::cout << sizeof(T); } };
template <class... Ts> struct Visitors : Visitor<Ts>... { using Visitor<Ts>::visit...; };
int main() {
  Visitors<char, double, int> visitors;
  visitors.visit('c');
  visitors.visit(1.0);
  visitors.visit(2);
  std::cout << "\n";
}
