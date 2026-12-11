#include <iostream>
#include <string>
#include <utility>
template <class T>
struct W {
  T* p;
  operator T&() const noexcept { return *p; }
};
struct Money { double amount; operator double() const { return amount; } };
struct Ref { int v; operator int&() { return v; } };
struct Both { int v; operator int&() { return v; } operator int() const { return v + 1; } };
void pick(int&&) { std::cout << "int&& "; }
void pick(double) { std::cout << "double "; }
void show(int) { std::cout << "int "; }
void show(double) { std::cout << "double "; }
void take(double&&) { std::cout << "double&& "; }
void take(const double&) { std::cout << "const double& "; }
void bind(int&) { std::cout << "int&\n"; }
void bind(const int&) { std::cout << "const int&\n"; }
struct Other { int k; };
struct Made { int k; Made(int x) : k(x) {} };
struct Plain { int k; Plain(int x) : k(x) {} };
struct ToPlain { int n; operator Plain() const { return Plain(n + 1); } };
struct Val {
  int n;
  explicit operator int() const { return n * 3; }
  explicit operator std::string() const { return "v" + std::to_string(n); }
  explicit operator Other() const { return Other{n + 100}; }
  explicit operator Made() const { return Made(n + 200); }
};
int main() {
  int x = 4; W<int> w{&x}; int& r = w; r = 5; std::cout << x << "\n";
  Money m{2.5}; show(m); take(m); Ref f{1}; show(f); pick(f); Both both{1}; pick(both); double d = both; std::cout << d << " "; bind(f);
  Val v{4};
  int i(v);
  Other o = static_cast<Other>(v);
  Other p(v);
  int* q = new int(v);
  std::cout << i << static_cast<std::string>(v) << o.k << p.k << *q << int(v) << "\n";
  Made braced{v};
  Made copied = {v};
  std::cout << braced.k << copied.k << Made{v}.k << "\n";
  delete q;
  ToPlain tp{8};
  Plain direct(tp);
  Plain listed{tp};
  std::cout << direct.k << listed.k << "\n";
  Ref moved{11};
  bind(std::move(moved));
  Ref aliased{1};
  const int& alias = aliased;
  aliased.v = 2;
  std::cout << alias << (&alias == &aliased.v) << "\n";
}
