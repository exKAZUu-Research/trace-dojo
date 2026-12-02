#include <cstdio>
struct P {
  int x = 1, y = 2;
  int sum() const { return x + y; }
  int scale(int k) { return k * x; }
  virtual int id() const { return 0; }
};
struct Q : P { int id() const override { return 1; } };
struct Tag { int tag = 7; };
struct Machine {
  int step() { return 8; }
  int (Machine::*next)() = &Machine::step;
};
struct Tagged : P, Tag {};
int apply(const P& p, int (P::*f)() const) { return (p.*f)(); }
int read(const P& p, const int P::*m) { return p.*m; }
int main() {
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
  int Tagged::*tagged = &Tag::tag;
  Tagged t;
  printf("%d\n", t.*tagged);
  Machine machine;
  printf("%d\n", (machine.*machine.next)());
  {
    struct Pair { int x = 7; int y = 8; };
    int Pair::*nonConst = &Pair::x;
    const int Pair::*constant = nonConst;
    printf("%d%d%d\n", nonConst == constant, constant == nonConst, nonConst != constant);
  }
}
