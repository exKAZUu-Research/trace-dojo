#include <algorithm>
#include <coroutine>
#include <iostream>
#include <string>

int g = 1;
int arr[3] = {1, 2, 3};
int idx = 0;

struct Task {
  struct promise_type {
    Task get_return_object() { return {std::coroutine_handle<promise_type>::from_promise(*this)}; }
    std::suspend_never initial_suspend() { return {}; }
    std::suspend_always final_suspend() noexcept { return {}; }
    void return_void() {}
    void unhandled_exception() {}
  };
  std::coroutine_handle<promise_type> h;
};

struct Aw {
  int v;
  bool await_ready() { return false; }
  void await_suspend(std::coroutine_handle<>) {}
  int await_resume() { return v; }
};

int byValue(int a, int b) { return a * 10 + b; }
int byRef(const int& a, int b) { return a * 10 + b; }
template <typename T>
T tmpl(T a, int b) {
  return a * 10 + b;
}
struct Acc {
  int add(int a, int b) { return a + b; }
};
struct Point {
  int x;
};
Point pt{1};
int byPointRef(const Point& p, int b) { return p.x * 10 + b; }
int operator+(const Point& p, int b) { return p.x * 10 + b; }
struct Pair {
  int a, b;
  Pair(int a, int b) : a(a), b(b) {}
};
struct RefPair {
  int a, b;
  RefPair(const int& a, int b) : a(a), b(b) {}
};

// An operand evaluated before a co_await is read before the coroutine suspends, unless a reference binds to it.
Task co() {
  std::cout << byValue(g, co_await Aw{1}) << "\n";
  std::cout << byRef(g, co_await Aw{2}) << "\n";
  std::cout << tmpl(g, co_await Aw{3}) << "\n";
  std::cout << std::max(g, co_await Aw{4}) << "\n";
  auto lam = [](int a, int b) { return a - b; };
  std::cout << lam(g, co_await Aw{5}) << "\n";
  Acc acc;
  std::cout << acc.add(g, co_await Aw{6}) << "\n";
  std::cout << arr[idx] + co_await Aw{7} << "\n";
  int local = g;
  int sum = local * co_await Aw{9};
  std::cout << sum << "\n";
  std::cout << std::to_string(co_await Aw{10}) + "!" << "\n";
  std::cout << static_cast<double>(co_await Aw{5}) / 2 << " " << (double)(co_await Aw{3}) / 4 << "\n";
  std::cout << -g + co_await Aw{1} << " " << !g + co_await Aw{2} << " " << byValue(-g, co_await Aw{3}) << "\n";
  std::cout << byPointRef(pt, co_await Aw{5}) << "\n";
  std::cout << pt + co_await Aw{6} << "\n";
  Pair p(g, co_await Aw{7});
  RefPair r(g, co_await Aw{8});
  Pair q = Pair(g, co_await Aw{9});
  Pair* n = new Pair(g, co_await Aw{1});
  std::cout << p.a << " " << r.a << " " << q.a << " " << n->a << "\n";
  delete n;
}

int main() {
  Task t = co();
  for (int i = 0; i < 20; i++) {
    g += 100;
    pt.x += 100;
    idx = (idx + 1) % 3;
    t.h.resume();
  }
  t.h.destroy();
}
