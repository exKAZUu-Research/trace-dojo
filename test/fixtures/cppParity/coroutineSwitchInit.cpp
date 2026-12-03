#include <coroutine>
#include <iostream>
template <class T>
struct Gen {
  struct promise_type {
    T value{};
    Gen get_return_object() { return Gen{std::coroutine_handle<promise_type>::from_promise(*this)}; }
    std::suspend_always initial_suspend() noexcept { return {}; }
    std::suspend_always final_suspend() noexcept { return {}; }
    std::suspend_always yield_value(T v) { value = v; return {}; }
    void return_void() {}
    void unhandled_exception() {}
  };
  std::coroutine_handle<promise_type> h;
  explicit Gen(std::coroutine_handle<promise_type> handle) : h(handle) {}
  Gen(Gen&& o) noexcept : h(o.h) { o.h = nullptr; }
  ~Gen() { if (h) h.destroy(); }
  T next() { h.resume(); return h.promise().value; }
};
struct Awaiter {
  int v;
  bool await_ready() { return true; }
  void await_suspend(std::coroutine_handle<>) {}
  int await_resume() { return v; }
};
Awaiter gv(int v) { return {v}; }
int g = 0;
Gen<int> sw1() {
  switch (g = 5; co_await gv(g)) {
    case 5: co_yield 5; break;
    default: co_yield 0;
  }
}
int main() {
  auto b = sw1();
  std::cout << "sw1 " << b.next() << "\n";
}
