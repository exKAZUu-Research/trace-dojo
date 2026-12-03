#include <cstdio>
struct P {
  int x = 1, y = 2;
  int sum() const { return x + y; }
  int scale(int k) { return k * x; }
  virtual int id() const { return 0; }
};
struct Q : P { int id() const override { return 1; } };
struct Machine {
  int step() { return 8; }
  int (Machine::*next)() = &Machine::step;
};
int apply(const P& p, int (P::*f)() const) { return (p.*f)(); }
int read(const P& p, const int P::*m) { return p.*m; }
struct Counter {
  int count = 3;
  int plus(int x) { return x + count; }
};
struct Printer {
  int print(int) { return 1; }
  int print(double) { return 2; }
  int mode() const { return 3; }
  int mode() { return 4; }
};
int printWith(Printer& printer, int (Printer::*method)(double)) { return (printer.*method)(1); }
template <class T, class K>
T readMember(T K::*member, K& object) {
  return object.*member;
}
template <class R, class K, class A>
R callMember(R (K::*method)(A), K& object, A argument) {
  return (object.*method)(argument);
}
int main() {
  Printer printer;
  int (Printer::*printInt)(int) = &Printer::print;
  int (Printer::*constMode)() const = &Printer::mode;
  int (Printer::*mode)() = nullptr;
  mode = &Printer::mode;
  std::printf("%d%d%d%d\n", (printer.*printInt)(1), printWith(printer, &Printer::print), (printer.*constMode)(),
              (printer.*mode)());
  Counter counter;
  std::printf("%d %d\n", readMember(&Counter::count, counter), callMember(&Counter::plus, counter, 4));
  P p;
  int P::*m = &P::y;
  p.*m = 5;
  P* q = &p;
  q->*m += 1;
  int (P::*f)() const = &P::sum;
  int (P::*g)(int) = &P::scale;
  using Getter = int (P::*)() const;
  Getter h = &P::id;
  Q qq;
  printf("%d %d %d %d %d %d\n", p.y, p.*m, (p.*f)(), (q->*g)(3), (qq.*h)(), apply(p, &P::sum));
  printf("%d %d\n", m == &P::y, m != nullptr);
  const int P::*cm = m;
  printf("%d %d\n", p.*cm, read(p, m));
  int P::*none = nullptr;
  printf("%d %zu %zu\n", none == nullptr, sizeof(m), sizeof(f));
  if (f && !none) printf("%d %d\n", none ? 1 : 2, (p.*f)());
  Machine machine;
  printf("%d\n", (machine.*machine.next)());
  {
    struct Pair { int x = 7; int y = 8; };
    int Pair::*nonConst = &Pair::x;
    const int Pair::*constant = nonConst;
    printf("%d%d%d\n", nonConst == constant, constant == nonConst, nonConst != constant);
  }
}
