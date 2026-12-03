#include <iostream>
#include <vector>
#include <string>
template <typename T> T twice(T x) { return x * 2; }
template <class T> T maxOf(const T& a, const T& b) { return a < b ? b : a; }
template <class T, int N> int length(T (&)[N]) { return N; }
template <class T> void print(const std::vector<T>& v) { for (const T& x : v) std::cout << x << " "; std::cout << "\n"; }
template <class T> void show(T x) { std::cout << "generic " << x << "\n"; }
template <class T> void show(T* p) { std::cout << "pointer " << *p << "\n"; }
void show(int x) { std::cout << "int " << x << "\n"; }
template <class T = int, int K = 3> T times(T x) { return x * K; }
template <class T>
class Box {
 public:
  Box(T v) : value(v) {}
  T get() const;
  explicit operator bool() const;
  void set(T v) { value = v; }
  Box<T> doubled() const { return Box(value + value); }
  static int count;
 private:
  T value;
};
template <class T> T Box<T>::get() const { return value; }
template <class U> Box<U>::operator bool() const {
  U zero{};
  return value != zero;
}
template <>
std::string Box<std::string>::get() const {
  return value + "!";
}
template <class T> int Box<T>::count = 10;
template <class T> struct Pair { T first, second; T sum() const { return first + second; } };
template <class T> struct Traits { static const char* name() { return "other"; } };
template <> struct Traits<int> { static const char* name() { return "int"; } };
template <class T> struct Traits<T*> { static const char* name() { return "pointer"; } };
template <class T> using Vec = std::vector<T>;
template <class T> const char* kind() { return "other"; }
template <> const char* kind<int>() { return "int"; }
template <int N> struct Fact { static const int value = N * Fact<N - 1>::value; };
template <> struct Fact<0> { static const int value = 1; };
template <int N> constexpr int factorial = N * factorial<N - 1>;
template <> constexpr int factorial<0> = 1;
namespace outer {
namespace inner {
template <class T>
int code() {
  return 3;
}
}  // namespace inner
}  // namespace outer
template <>
int outer::inner::code<int>() {
  return 4;
}
namespace shapes {
template <class T>
int sides(T) {
  return 1;
}
}  // namespace shapes
template <>
int shapes::sides<int>(int) {
  return 4;
}
namespace shapes {
template <class T>
T square(T side);
}  // namespace shapes
template <class T>
T shapes::square(T side) {
  return side * side;
}
template <class T>
T scaled(T x, int k = 3);
template <class T>
T scaled(T x, int k) {
  return x * k;
}
struct Printer {
  template <class T> void put(T x, char end = '\n');
};
template <class T> void Printer::put(T x, char end) { std::cout << x << end; }
template <class T> struct Cell {
  T v;
  template <class X> X as() const;
};
template <class V> template <class Y> Y Cell<V>::as() const {
  V copy = v;
  return static_cast<Y>(copy) / 2;
}
template <class T> struct Late {
  T v;
  void show() const;
  T get() const;
};
template <class T> T thrice(T x, int k = 3);
struct Late2 {
  template <class T> void put(T x, char end = '\n');
};
template <class T = int>
class Renamed;
template <class U>
class Renamed {
 public:
  U value = 9;
};
int main() {
  Renamed<> renamed;
  std::cout << renamed.value << "\n";
  std::cout << twice(3) << " " << twice(1.5) << " " << twice<long>(4) << "\n";
  std::cout << maxOf(3, 7) << " " << maxOf(std::string("a"), std::string("b")) << "\n";
  int arr[5] = {};
  std::cout << length(arr) << "\n";
  print(std::vector<int>{1, 2, 3});
  Vec<std::string> words = {"x", "y"};
  print(words);
  int n = 5;
  show(2.5); show(&n); show(7);
  std::cout << times(2) << " " << times<double, 2>(1.5) << "\n";
  Box<int> b(4);
  b.set(5);
  Box<int>::count += 2;
  std::cout << Box<int>::count << " " << Box<double>::count << "\n";
  std::cout << b.get() << " " << b.doubled().get() << " " << (b ? "t" : "f") << (Box<int>(0) ? "t" : "f") << "\n";
  Box<std::string> s("hi");
  std::cout << s.get() << s.doubled().get() << "\n";
  Pair<double> p{1.5, 2.25};
  std::cout << p.sum() << "\n";
  std::cout << Traits<double>::name() << " " << Traits<int>::name() << " " << Traits<char*>::name() << "\n";
  std::cout << Fact<5>::value << " " << factorial<6> << " " << kind<int>() << " " << kind<char>() << "\n";
  std::cout << shapes::sides(1) << shapes::sides(1.5) << " " << shapes::square(3) << shapes::square(0.5) << "\n";
  std::cout << outer::inner::code<int>() << outer::inner::code<char>() << "\n";
  std::cout << Cell<int>{7}.as<double>() << "\n";
  Printer printer;
  printer.put(scaled(2), ' ');
  printer.put(scaled(1.5, 2));
  Late<int>{3}.show();
  Late2{}.put(thrice(2), ' ');
  Late2{}.put(thrice(1.5, 2));
}
template <class T> void Late<T>::show() const { std::cout << "late " << get() << "\n"; }
template <class T> T Late<T>::get() const { return v; }
template <class U> U thrice(U y, int k) { return y * k; }
template <class X> void Late2::put(X x, char end) {
  X copy = x;
  std::cout << copy << end;
}
