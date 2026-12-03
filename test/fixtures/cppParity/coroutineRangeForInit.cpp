#include <coroutine>
#include <iostream>
#include <vector>
template <class T> struct Gen {
  struct promise_type {
    T val{};
    Gen get_return_object() { return Gen{std::coroutine_handle<promise_type>::from_promise(*this)}; }
    std::suspend_always initial_suspend() noexcept { return {}; }
    std::suspend_always final_suspend() noexcept { return {}; }
    std::suspend_always yield_value(T v) { val = v; return {}; }
    void return_void() {}
    void unhandled_exception() {}
  };
  std::coroutine_handle<promise_type> h;
  explicit Gen(std::coroutine_handle<promise_type> hh) : h(hh) {}
  ~Gen() { if (h) h.destroy(); }
  T next() { h.resume(); return h.promise().val; }
};
struct VecAwaiter {
  std::vector<int> v;
  bool await_ready() noexcept { return true; }
  void await_suspend(std::coroutine_handle<>) noexcept {}
  std::vector<int> await_resume() noexcept { return v; }
};
VecAwaiter vga(int k) { return VecAwaiter{std::vector<int>{k, k + 1}}; }
Gen<int> r2() {
  int i = 1;
  co_yield i;
  for (int i = 3; int x : co_await vga(i)) co_yield x;
}
int main() { auto s = r2(); std::cout << "r2 " << s.next() << " " << s.next() << " " << s.next() << "\n"; }
