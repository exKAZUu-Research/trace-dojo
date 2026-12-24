#include <iostream>
#include <string>
#include <type_traits>
#include <utility>
#include <vector>
template <class T, class = void> struct HasSize : std::false_type {};
template <class T> struct HasSize<T, std::void_t<decltype(std::declval<T>().size())>> : std::true_type {};
template <class T, class = void> struct IsRange : std::false_type {};
template <class T> struct IsRange<T, std::void_t<typename T::iterator, typename T::value_type>> : std::true_type {};
template <class T, class Enable = void> struct Num { static const char* s() { return "other"; } };
template <class T> struct Num<T, typename std::enable_if<std::is_floating_point<T>::value>::type> {
  static const char* s() { return "float"; }
};
template <class T> struct Num<T, std::enable_if_t<std::is_integral_v<T>>> { static const char* s() { return "int"; } };
template <class T, class U> struct Same { static constexpr bool v = false; };
template <class T> struct Same<T, T> { static constexpr bool v = true; };
template <class T, class U> struct Tag { static const char* s() { return "primary"; } };
template <class T> struct Tag<T, std::string> { static const char* s() { return "string"; } };
template <class T> struct Tag<T, const int*> { static const char* s() { return "cip"; } };
template <class T, int N> struct Extent { static const char* s() { return "any"; } };
template <class T> struct Extent<T, 3> { static const char* s() { return "three"; } };
template <class T> struct Box { T v; void show() const; static int created; };
template <class T> void Box<T>::show() const { std::cout << v << " "; }
template <class T> int Box<T>::created = 7;
template <> struct Box<bool> { bool v; void show() const { std::cout << (v ? "yes " : "no "); } };
template <class T> struct Box<T*> { T* v; void show() const; };
template <class T> void Box<T*>::show() const { std::cout << "ptr " << *v << " "; }
template <> void Box<char>::show() const { std::cout << "char " << v << " "; }
int main() {
  std::cout << HasSize<std::string>::value << HasSize<int>::value << HasSize<std::vector<int>>::value << "\n";
  std::cout << IsRange<std::vector<int>>::value << IsRange<double>::value << "\n";
  std::cout << Num<int>::s() << Num<double>::s() << Num<std::string>::s() << "\n";
  std::cout << Same<int, int>::v << Same<int, long>::v << "\n";
  std::cout << Tag<int, double>::s() << " " << Tag<int, std::string>::s() << " " << Tag<char, const int*>::s() << " "
            << Tag<char, int*>::s() << "\n";
  std::cout << Extent<int, 3>::s() << " " << Extent<int, 4>::s() << "\n";
  int five = 5;
  Box<int>{3}.show();
  Box<bool>{true}.show();
  Box<int*>{&five}.show();
  Box<char>{'z'}.show();
  std::cout << Box<int>::created << "\n";
}
