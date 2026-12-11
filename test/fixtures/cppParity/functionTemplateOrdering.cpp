#include <iostream>
template <class T> void forwardOrConst(const T&) { std::cout << "c"; }
template <class T> void forwardOrConst(T&&) { std::cout << "r"; }
template <class T> void constOrLvalue(const T&) { std::cout << "c"; }
template <class T> void constOrLvalue(T&) { std::cout << "l"; }
template <class T> void forwardOrLvalue(T&&) { std::cout << "r"; }
template <class T> void forwardOrLvalue(T&) { std::cout << "l"; }
template <class T, class U> void pairOf(T, U) { std::cout << "TU"; }
template <class T> void pairOf(T, T) { std::cout << "TT"; }
template <class T> void withInt(T, int) { std::cout << "Ti"; }
template <class T, class U> void withInt(T, U) { std::cout << "TU"; }
template <class T> void pointee(T*) { std::cout << "p"; }
template <class T> void pointee(const T*) { std::cout << "cp"; }
int main() {
  const int ci = 0;
  int i = 0;
  forwardOrConst(ci);
  forwardOrConst(i);
  forwardOrConst(1);
  constOrLvalue(i);
  constOrLvalue(ci);
  forwardOrLvalue(i);
  forwardOrLvalue(1);
  std::cout << "\n";
  pairOf(1, 2);
  pairOf(1, 2.0);
  withInt(1, 2);
  withInt(1, 2.0);
  pointee(&ci);
  pointee(&i);
  std::cout << "\n";
}
