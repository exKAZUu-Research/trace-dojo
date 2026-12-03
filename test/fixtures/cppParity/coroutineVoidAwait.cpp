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
struct VoidA {
  bool await_ready() { return true; }
  void await_suspend(std::coroutine_handle<>) {}
  void await_resume() { std::cout << "resumed\n"; }
};
Gen<int> commaAwait() {
  int k = (co_await VoidA{}, 1);
  std::cout << "k=" << k << "\n";
  co_yield k;
}
Gen<int> returnAwait() { co_return co_await VoidA{}; }
int main() {
  auto c = commaAwait();
  c.next();
  auto r = returnAwait();
  r.next();
  std::cout << "done\n";
}
