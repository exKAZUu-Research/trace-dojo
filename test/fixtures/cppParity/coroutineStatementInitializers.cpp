#include <coroutine>
#include <cstdio>

struct Task {
  struct promise_type {
    Task get_return_object() { return {}; }
    std::suspend_never initial_suspend() noexcept { return {}; }
    std::suspend_never final_suspend() noexcept { return {}; }
    void return_void() {}
    void unhandled_exception() {}
  };
};

struct Ready {
  int value;
  bool await_ready() { return true; }
  void await_suspend(std::coroutine_handle<>) {}
  int await_resume() { return value; }
};

struct Noisy {
  int value;
  Noisy(int v) : value(v) { std::printf("make %d\n", v); }
  ~Noisy() { std::printf("drop %d\n", value); }
};

Task run() {
  if (int v = co_await Ready{4}; v == 4) std::printf("four\n");
  if (int v = 4; co_await Ready{v} == 5) std::printf("five\n");
  else std::printf("not five\n");
  if (Noisy n{co_await Ready{1}}; n.value == 1) std::printf("in\n");
  for (int i = co_await Ready{2}; i < 4; i++) std::printf("%d\n", i);
  int k = 0;
  for (k = co_await Ready{5}; k < 7; ++k) std::printf("%d\n", k);
  co_return;
}

int main() {
  run();
  std::printf("end\n");
}
