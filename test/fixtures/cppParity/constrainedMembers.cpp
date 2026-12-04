#include <concepts>
#include <iostream>

template <class T>
struct R {
  T v;
  R(T a, int)
    requires std::integral<T>
      : v(a) {}
  R(double, T b) : v(b) {}
  void show() const
    requires std::integral<T>
  {
    std::cout << "integral " << v << std::endl;
  }
};

template <class T>
class Stack {
  T items[4];
  int n = 0;

 public:
  void push(T x)
    requires std::copyable<T>
  {
    items[n++] = x;
  }
  T top() const { return items[n - 1]; }
};

int main() {
  R<float> r(1.5f, 3);
  std::cout << r.v << std::endl;
  R<int> s(1.5, 3);
  std::cout << s.v << std::endl;
  s.show();
  Stack<int> stack;
  stack.push(5);
  stack.push(9);
  std::cout << stack.top() << std::endl;
}
