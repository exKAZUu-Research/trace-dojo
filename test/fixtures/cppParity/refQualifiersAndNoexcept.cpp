#include <iostream>
#include <string>
#include <new>
struct Tracker { std::string name; Tracker(std::string n) : name(n) { std::cout << "make " << name << "\n"; } ~Tracker() { std::cout << "drop " << name << "\n"; } };
struct S {
  int v = 1;
  int get() & { return v; }
  int get() && { return v * 100; }
  void only() & { std::cout << "lvalue only\n"; }
};
struct Text {
  std::string s;
  std::string& value() &;
  std::string value() &&;
};
std::string& Text::value() & { return s; }
std::string Text::value() && { return s + "!"; }
void safe() noexcept {}
void risky() {}
void old() throw() {}
int twice(int x) noexcept(true) { return x * 2; }
struct Probe {
  Probe() {}
  Probe(const Probe&) {}
  Probe(Probe&&) noexcept {}
  Probe(int) {}
};
struct Plain { int a; double b; };
void consume(Probe) noexcept {}
int main() {
  S s;
  std::cout << s.get() << " " << S().get() << " " << std::move(s).get() << "\n";
  s.only();
  Text text{"a"};
  text.value() += "b";
  std::cout << text.value() << Text{"c"}.value() << "\n";
  std::cout << noexcept(safe()) << noexcept(risky()) << noexcept(1 + 2) << noexcept(old()) << noexcept(twice(1)) << "\n";
  Probe probe;
  Plain plain{};
  std::cout << noexcept(Probe()) << noexcept(Probe(probe)) << noexcept(Probe(std::move(probe))) << noexcept(Probe(1))
            << noexcept(consume(probe)) << noexcept(consume(Probe{})) << noexcept(Plain(plain)) << noexcept(Plain()) << "\n";

  Tracker* t = new Tracker("heap");
  t->~Tracker();

  std::cout << "end\n";
}
