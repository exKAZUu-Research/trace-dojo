#include <coroutine>
#include <iostream>
#include <string>
std::coroutine_handle<> pending;
struct T { std::string s; ~T() { std::cout << "~" << s << "\n"; } };
struct Wait {
  bool await_ready() { return false; }
  void await_suspend(std::coroutine_handle<> h) { pending = h; }
  void await_resume() {}
};
struct Lazy {
  struct promise_type {
    std::coroutine_handle<> cont;
    Lazy get_return_object() { return Lazy{std::coroutine_handle<promise_type>::from_promise(*this)}; }
    std::suspend_always initial_suspend() { return {}; }
    struct Fin {
      bool await_ready() noexcept { return false; }
      void await_suspend(std::coroutine_handle<promise_type> h) noexcept { if (h.promise().cont) h.promise().cont.resume(); }
      void await_resume() noexcept {}
    };
    Fin final_suspend() noexcept { return {}; }
    void return_void() {}
    void unhandled_exception() {}
  };
  std::coroutine_handle<promise_type> h;
  bool await_ready() { return false; }
  void await_suspend(std::coroutine_handle<> c) { h.promise().cont = c; h.resume(); }
  void await_resume() {}
};
Lazy step(const T& t) { std::cout << "step " << t.s << "\n"; co_return; }
Lazy greet(const T& name) {
  co_await Wait{};
  std::cout << "hello " << name.s << "\n";
}
Lazy run() {
  co_await step(T{"a"});
  std::cout << "between\n";
  co_await greet(T{"b"});
  std::cout << (T{"c"}, "done\n");
  co_await step(T{"d"});
  std::cout << "end\n";
}
int main() {
  Lazy r = run();
  r.h.resume();
  std::cout << "main\n";
  pending.resume();
  std::cout << "exit\n";
}
