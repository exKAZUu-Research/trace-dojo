#include <coroutine>
#include <iostream>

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

// Operands read before a co_await keep the values they had before the coroutine suspended.
Task co() {
  std::cout << byValue(g, co_await Aw{1}) << "\n";
  std::cout << byRef(g, co_await Aw{2}) << "\n";
  std::cout << tmpl(g, co_await Aw{3}) << "\n";
  auto lam = [](int a, int b) { return a - b; };
  std::cout << lam(g, co_await Aw{5}) << "\n";
  Acc acc;
  std::cout << acc.add(g, co_await Aw{6}) << "\n";
  std::cout << arr[idx] + co_await Aw{7} << "\n";
  int local = g;
  int sum = local * co_await Aw{9};
  std::cout << sum << "\n";
}

int main() {
  Task t = co();
  for (int i = 0; i < 7; i++) {
    g += 100;
    idx = (idx + 1) % 3;
    t.h.resume();
  }
  t.h.destroy();
}
