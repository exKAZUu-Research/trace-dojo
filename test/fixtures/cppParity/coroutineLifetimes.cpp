#include <coroutine>
#include <iostream>
#include <stdexcept>
#include <string>

struct Noisy {
  std::string name;
  Noisy(std::string n) : name(std::move(n)) { std::cout << "ctor " << name << "\n"; }
  Noisy(const Noisy& o) : name(o.name + "'") { std::cout << "copy " << name << "\n"; }
  Noisy(Noisy&& o) noexcept : name(o.name + "~") { std::cout << "move " << name << "\n"; }
  ~Noisy() { std::cout << "dtor " << name << "\n"; }
};

struct Eager {
  struct promise_type {
    Eager get_return_object() { return {}; }
    std::suspend_never initial_suspend() noexcept { return {}; }
    std::suspend_never final_suspend() noexcept { return {}; }
    void return_void() {}
    void unhandled_exception() { throw; }
    ~promise_type() { std::cout << "promise gone\n"; }
  };
};

Eager eager(Noisy n, int fail) {
  std::cout << "eager body " << n.name << "\n";
  if (fail) throw std::runtime_error("eager failure");
  co_return;
}

struct Lazy {
  struct promise_type {
    Lazy get_return_object() { return Lazy{std::coroutine_handle<promise_type>::from_promise(*this)}; }
    std::suspend_always initial_suspend() noexcept { return {}; }
    std::suspend_always final_suspend() noexcept { return {}; }
    void return_void() {}
    void unhandled_exception() { std::cout << "unhandled\n"; }
  };
  std::coroutine_handle<promise_type> h;
};

Lazy lazy(Noisy n) {
  Noisy local("local");
  try {
    std::cout << "in try\n";
    co_await std::suspend_always{};
    std::cout << "after first\n";
    throw std::logic_error("inside");
  } catch (const std::logic_error& e) {
    std::cout << "caught " << e.what() << "\n";
  }
  {
    Noisy inner("inner");
    co_await std::suspend_always{};
    std::cout << "never\n";
  }
}

struct Ticket {
  int id;
  Ticket(int i) : id(i) { std::cout << "ticket " << id << "\n"; }
  ~Ticket() { std::cout << "ticket gone " << id << "\n"; }
  explicit operator bool() const { return id < 3; }
};

Lazy tickets() {
  int next = 0;
  while (Ticket t = Ticket(next++)) {
    if (t.id == 1) continue;
    co_await std::suspend_always{};
    std::cout << "used " << t.id << "\n";
  }
}

struct Ready {
  int v;
  Ready(int v) : v(v) { std::cout << "ready " << v << "\n"; }
  ~Ready() { std::cout << "ready gone " << v << "\n"; }
  bool await_ready() { return true; }
  void await_suspend(std::coroutine_handle<>) {}
  int await_resume() { return v; }
};

// A temporary awaitable ends its lifetime with the full-expression, before the next statement or a branch.
Lazy awaitTemporaries() {
  int r = co_await Ready{1};
  std::cout << "got " << r << "\n";
  if (co_await Ready{2}) std::cout << "then\n";
}

struct Making {
  bool await_ready() { return true; }
  void await_suspend(std::coroutine_handle<>) {}
  Noisy await_resume() { return Noisy("made"); }
};

// The result of await_resume initializes the variable itself, with no move.
Lazy awaitInPlace() {
  Noisy n = co_await Making{};
  std::cout << "holding " << n.name << "\n";
}

Lazy thrower() {
  co_await std::suspend_always{};
  throw 42;
}

struct Fragile {
  int v;
  Fragile(int v) : v(v) {}
  Fragile(Fragile&& o) : v(o.v) {
    std::cout << "move fragile " << v << "\n";
    if (v < 0) throw v;
  }
  ~Fragile() { std::cout << "dtor fragile " << v << "\n"; }
};

Eager takesTwo(Fragile, Fragile) { co_return; }

struct Rethrowing {
  struct promise_type {
    Rethrowing get_return_object() { return {std::coroutine_handle<promise_type>::from_promise(*this)}; }
    std::suspend_always initial_suspend() noexcept { return {}; }
    std::suspend_always final_suspend() noexcept { return {}; }
    void return_void() {}
    void unhandled_exception() { throw; }
  };
  std::coroutine_handle<promise_type> h;
};

Rethrowing failsWhenResumed() {
  std::cout << "transferred\n";
  throw 2;
  co_return;
}

struct Transfer {
  std::coroutine_handle<> target;
  bool await_ready() const noexcept { return false; }
  std::coroutine_handle<> await_suspend(std::coroutine_handle<>) const noexcept { return target; }
  void await_resume() const noexcept {}
};

Eager transfers(std::coroutine_handle<> target) {
  Noisy n("suspended");
  co_await Transfer{target};
}

int main() {
  eager(Noisy("a"), 0);
  try {
    eager(Noisy("b"), 1);
  } catch (const std::exception& e) {
    std::cout << "main caught " << e.what() << "\n";
  }
  Lazy l = lazy(Noisy("p"));
  std::cout << "created\n";
  l.h.resume();
  std::cout << "resumed once\n";
  try {
    l.h.resume();
  } catch (...) {
    std::cout << "should not reach\n";
  }
  std::cout << "resumed twice, done=" << l.h.done() << "\n";
  l.h.destroy();
  std::cout << "destroyed\n";
  Lazy t = thrower();
  t.h.resume();
  t.h.resume();
  std::cout << "thrower done=" << t.h.done() << "\n";
  t.h.destroy();
  Lazy a = awaitTemporaries();
  a.h.resume();
  a.h.destroy();
  Lazy m = awaitInPlace();
  m.h.resume();
  m.h.destroy();
  Lazy k = tickets();
  while (!k.h.done()) k.h.resume();
  k.h.destroy();
  int next = 0;
  while (Ticket t = Ticket(next++)) std::cout << "plain " << t.id << "\n";
  std::coroutine_handle<> none = nullptr;
  std::coroutine_handle<> noop = std::noop_coroutine();
  noop.resume();
  noop();
  std::cout << (none == nullptr) << (noop != none) << static_cast<bool>(noop) << noop.done() << "\n";
  auto copy = std::coroutine_handle<>::from_address(noop.address());
  std::cout << (copy == noop) << "\n";
  try {
    takesTwo(Fragile{1}, Fragile{-1});
  } catch (int e) {
    std::cout << "caught " << e << "\n";
  }
  Rethrowing r = failsWhenResumed();
  try {
    transfers(r.h);
  } catch (int e) {
    std::cout << "caught " << e << "\n";
  }
  r.h.destroy();
}
