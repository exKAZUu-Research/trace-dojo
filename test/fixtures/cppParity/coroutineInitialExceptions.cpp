#include <coroutine>
#include <cstdio>

struct ThrowingResume {
  bool await_ready() { return true; }
  void await_suspend(std::coroutine_handle<>) {}
  void await_resume() {
    std::puts("initial resume throws");
    throw 1;
  }
};

struct ThrowingReady {
  bool await_ready() {
    std::puts("initial ready throws");
    throw 2;
  }
  void await_suspend(std::coroutine_handle<>) {}
  void await_resume() {}
};

template <class Initial>
struct Task {
  struct promise_type {
    Task get_return_object() { return {}; }
    Initial initial_suspend() { return {}; }
    std::suspend_never final_suspend() noexcept { return {}; }
    void return_void() {}
    void unhandled_exception() { std::puts("unhandled"); }
  };
};

Task<ThrowingResume> afterResume() {
  std::puts("body");
  co_return;
}

Task<ThrowingReady> beforeResume() {
  std::puts("body");
  co_return;
}

int main() {
  try {
    afterResume();
    std::puts("returned");
  } catch (int e) {
    std::printf("caught %d\n", e);
  }
  try {
    beforeResume();
    std::puts("returned");
  } catch (int e) {
    std::printf("caught %d\n", e);
  }
}
