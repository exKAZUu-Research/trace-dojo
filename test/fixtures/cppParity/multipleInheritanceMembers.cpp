#include <cstdio>
struct A { int a = 1; };
struct B { int b = 2; int getB() const { return b; } };
struct C : A, B { int c = 3; int sum() const { return a + b + c; } };
void showB(B b) { printf("%d\n", b.b); }
B makeB() { C c; c.b = 9; return c; }
struct Printer { virtual ~Printer() = default; virtual void print() const = 0; };
struct Scanner {
  int pages;
  Scanner() : pages(0) { scan(); }
  virtual ~Scanner() { scan(); }
  virtual void scan() const { printf("Scanner %d\n", pages); }
  void run() const { scan(); }
protected:
  Scanner(int n) : pages(n) {}
};
struct Copier : Printer, Scanner {
  Copier() {}
  Copier(int n) : Scanner(n) {}
  void print() const override { printf("print\n"); }
  void scan() const override { printf("Copier %d\n", pages); }
};
struct Left { int left = 1; };
struct Right { int right = 2; };
struct Both : Left, Right {};
struct Extra { int extra = 4; };
struct Outermost : Extra, Both {};
int main() {
  C x; printf("%d %d %d\n", x.sum(), x.b, x.getB()); B* p = &x; printf("%d\n", p->b);
  x.b = 7;
  showB(x);
  B sliced = x;
  printf("%d %d\n", sliced.b, makeB().b);
  x.B::b = 20;
  printf("%d %d %d\n", x.b, x.B::b, x.a);
  {
    Copier machine;
    machine.run();
    Copier copy(3);
    Copier again = copy;
    again.run();
    const Scanner& scanner = copy;
    scanner.run();
  }
  Outermost outermost;
  outermost.Both::right = 9;
  std::cout << outermost.Both::right << outermost.right << outermost.left << outermost.extra << "\n";
}
