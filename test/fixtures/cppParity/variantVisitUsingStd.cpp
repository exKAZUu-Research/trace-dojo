#include <iostream>
#include <variant>
#include <string>
#include <tuple>
using namespace std;
struct Printer { template <class T> void operator()(T x) const { cout << x << " "; } };
int main() {
  variant<int, string> v = "hi"s; visit([](auto& x){ cout << x << "\n"; }, v);
  visit(Printer{}, v);
  apply([](auto a, auto b){ cout << max(a, b) << "\n"; }, make_tuple(3, 5));
  visit([](const auto&){ string s = "ok"; cout << s << "\n"; }, v);
}
