#include <iostream>
#include <vector>
#include <algorithm>
#include <map>
#include <set>
#include <string>
#include <utility>
int twice(int x) { return x * 2; }
int square(int x) { return x * x; }
int add(int a, int b) { return a + b; }
int sub(int a, int b) { return a - b; }
double sub(double a, double b) { return a - b; }
bool desc(int a, int b) { return a > b; }
int apply(int (*f)(int), int v) { return f(v); }
int applyDeclared(int f(int), int v) { return f(v); }
using BinOp = int (*)(int, int);
typedef int (*UnOp)(int);
int fold(const std::vector<int>& v, BinOp op, int init) { for (int x : v) init = op(init, x); return init; }
template <class T>
T squared(T x) {
  return x * x;
}

int truthy(int x) { return x; }
int main() {
  bool namesFunction = truthy;
  bool namesLambda = [] { return 1; };
  if (truthy && [] { return 0; }) std::printf("%d %d %d\n", namesFunction, namesLambda, !truthy);
  std::cout << &truthy << "\n";
  int (*fp)(int) = twice;
  std::cout << fp(5) << " " << (*fp)(6) << "\n";
  fp = &square;
  std::cout << fp(5) << " " << apply(twice, 7) << " " << apply(square, 3) << "\n";
  UnOp table[2] = {twice, square};
  for (UnOp op : table) std::cout << op(10) << " ";
  std::cout << "\n";
  std::vector<int> v = {3, 1, 2};
  std::cout << fold(v, add, 0) << "\n";
  bool (*cmp)(int, int) = desc;
  std::sort(v.begin(), v.end(), cmp);
  for (int x : v) std::cout << x;
  std::cout << "\n";
  auto g = twice;
  auto h = &square;
  std::cout << g(1) << h(2) << (fp == h) << (fp != nullptr) << "\n";
  int (*q)(int) = nullptr;
  if (!q) std::cout << "null\n";
  int (*lam)(int) = [](int x) { return x + 100; };
  std::cout << lam(1) << apply([](int x) { return -x; }, 9) << "\n";
  int a[3] = {1, 2, 3};
  int (*pa)[3] = &a;
  std::cout << (*pa)[2] << sizeof(pa) << "\n";
  UnOp op = twice;
  std::cout << (op == twice) << (op == &square) << (square != op) << (true ? op : square)(5) << (false ? op : &square)(5) << "\n";
  auto viaPlus = +[](int x) { return x * 3; };
  UnOp unary = viaPlus;
  std::cout << viaPlus(4) << (unary == viaPlus) << "\n";
  auto chosen = v.size() > 2 ? twice : square;
  UnOp orNull = v.empty() ? square : nullptr;
  std::cout << chosen(4) << (orNull == nullptr) << (twice == square) << applyDeclared(square, 6) << "\n";
  std::set<UnOp> ops{square, twice, square};
  std::cout << ops.size() << (fp < op) << (op <= op) << (op > fp) << "\n";
  std::cout << fp << q << std::boolalpha << op << "\n";
  int (*explicitSquare)(int) = squared<int>;
  double (*deducedSquare)(double) = squared;
  std::cout << explicitSquare(3) << " " << deducedSquare(1.5) << "\n";
  std::pair<int, BinOp> entry{1, sub};
  std::map<std::string, BinOp> operators{{"+", add}, {"-", sub}};
  operators.insert({"*", sub});
  std::cout << entry.second(9, 4) << operators["-"](9, 4) << operators["*"](1, 2) << "\n";
}
