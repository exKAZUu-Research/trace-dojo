#include <coroutine>
#include <iostream>
#include <string>
#include <vector>
#include <algorithm>
struct Task { struct promise_type { Task get_return_object() { return {}; } std::suspend_never initial_suspend() { return {}; } std::suspend_never final_suspend() noexcept { return {}; } void return_void() {} void unhandled_exception() {} }; };
struct Val { int v; bool await_ready() { return true; } void await_suspend(std::coroutine_handle<>) {} int await_resume() { return v; } };
struct Str { std::string v; bool await_ready() { return true; } void await_suspend(std::coroutine_handle<>) {} std::string await_resume() { return v; } };
Task run() {
  std::string s = "ab", t = "cd";
  s.append(t, co_await Val{1});
  std::cout << s << "\n";
  std::cout << std::max(t, co_await Str{"zz"}) << "\n";
  s.insert(0, t, co_await Val{1});
  std::cout << s << "\n";
  std::vector<std::string> v; v.push_back(t);
  std::cout << std::count(v.begin(), v.end(), co_await Str{"cd"}) << "\n";
  co_return;
}
int main() { run(); }
