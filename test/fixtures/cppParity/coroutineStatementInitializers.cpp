#include <coroutine>
#include <cstdio>
#include <vector>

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

struct Load {
  bool await_ready() { return true; }
  void await_suspend(std::coroutine_handle<>) {}
  std::vector<int> await_resume() { return {1, 2, 3}; }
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
  for (int x : co_await Load{}) std::printf("%d ", x);
  std::printf("\n");
  for (std::vector<int> values = co_await Load{}; int x : values) std::printf("%d", x);
  std::printf("\n");
  switch (co_await Ready{2}) {
    case 2:
      std::printf("two\n");
      break;
    default:
      std::printf("other\n");
  }
  switch (int a = co_await Ready{3}; a) {
    case 3:
      std::printf("three\n");
      break;
    default:
      break;
  }
  switch (int b = co_await Ready{1}) {
    case 1:
      std::printf("one\n");
      break;
    default:
      break;
  }
  switch (long c{co_await Ready{6}}) {
    case 6:
      std::printf("six %ld\n", c);
      break;
    default:
      break;
  }
  co_return;
}

int main() {
  run();
  std::printf("end\n");
}
