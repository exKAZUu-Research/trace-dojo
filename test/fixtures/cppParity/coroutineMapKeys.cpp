#include <coroutine>
#include <iostream>
#include <string>
#include <vector>
#include <map>
struct Task { struct promise_type { Task get_return_object() { return {}; } std::suspend_never initial_suspend() { return {}; } std::suspend_never final_suspend() noexcept { return {}; } void return_void() {} void unhandled_exception() {} }; };
struct Val { int v; bool await_ready() { return true; } void await_suspend(std::coroutine_handle<>) {} int await_resume() { return v; } };
Task run() { std::string s = "a"; int n = 4; std::vector<int> v2; std::map<std::string, int> m; m.insert_or_assign(s, co_await Val{5}); std::cout << m.size() << s << v2.size() << "\n"; co_return; } int main() { run(); }
