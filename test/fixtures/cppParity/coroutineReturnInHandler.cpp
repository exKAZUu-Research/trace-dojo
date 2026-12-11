#include <coroutine>
#include <iostream>
#include <stdexcept>

struct Task {
  struct promise_type {
    int result = 0;
    Task get_return_object() { return Task{std::coroutine_handle<promise_type>::from_promise(*this)}; }
    std::suspend_never initial_suspend() noexcept { return {}; }
    std::suspend_always final_suspend() noexcept { return {}; }
    void return_value(int value) { result = value; }
    void unhandled_exception() {}
  };
  std::coroutine_handle<promise_type> handle;
  int result() const { return handle.promise().result; }
};

Task parse(bool fails) {
  try {
    if (fails) throw std::runtime_error("bad input");
    co_return 2;
  } catch (const std::exception& error) {
    std::cout << "caught " << error.what() << "\n";
    if (fails) co_return -1;
  }
  co_return 0;
}

int main() {
  Task bad = parse(true);
  Task good = parse(false);
  std::cout << bad.result() << " " << good.result() << "\n";
  bad.handle.destroy();
  good.handle.destroy();
}
