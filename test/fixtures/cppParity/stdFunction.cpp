#include <memory>
#include <optional>
#include <iostream>
#include <functional>
#include <map>
#include <vector>
#include <algorithm>
#include <string>
int twice(int x) { return 2 * x; }
struct Adder { int n; int operator()(int x) const { return x + n; } };
struct Point { int x = 3; int scaled(int k) const { return x * k; } };
int applyRef(const std::function<int(int)>& fn, int v) { return fn(v); }
int main() {
  std::function<int(int)> f = twice;
  std::function<int(int)> g = [](int x) { return x * x; };
  std::function<int(int)> h = Adder{10};
  std::cout << f(3) << " " << g(4) << " " << h(5) << "\n";
  std::vector<std::function<int(int)>> fs{f, g, h};
  int total = 0;
  for (auto& fn : fs) total += fn(2);
  std::cout << total << "\n";
  std::function<void(const std::string&)> say = [](const std::string& s) { std::cout << "say " << s << "\n"; };
  say("hi");
  std::function<int(int)> empty;
  std::cout << static_cast<bool>(empty) << (empty == nullptr) << (f != nullptr) << "\n";
  try {
    empty(1);
  } catch (const std::bad_function_call& e) {
    std::cout << "caught " << e.what() << "\n";
  }
  int counter = 0;
  std::function<void()> inc = [&counter] { counter++; };
  inc();
  inc();
  std::cout << counter << " " << sizeof(f) << "\n";
  std::function<int(int, int)> cmp = [](int a, int b) { return a - b; };
  std::vector<int> v{3, 1, 2};
  std::function<bool(int, int)> less = [](int a, int b) { return a < b; };
  std::sort(v.begin(), v.end(), less);
  std::cout << v[0] << v[1] << v[2] << " " << cmp(5, 3) << "\n";
  std::function<int(int)> fib = [](int n) { return n * 2; };
  std::function<int(int)> rec = [&rec](int n) { return n <= 1 ? n : rec(n - 1) + rec(n - 2); };
  std::cout << fib(4) << " " << rec(10) << "\n";
  auto moved = std::move(g);
  std::cout << static_cast<bool>(g) << moved(3) << "\n";
  std::function<int(const Point&, int)> scale = &Point::scaled;
  std::function<int(const Point*)> getX = &Point::x;
  Point p;
  std::cout << scale(p, 4) << getX(&p) << "\n";
  int (*nothing)(int) = nullptr;
  std::function<int(int)> fromNull = nothing;
  std::cout << static_cast<bool>(fromNull) << "\n";
  std::optional<int> held = 5;
  std::function<int()> fromOptional = [held] { return *held; };
  auto shared = std::make_shared<int>(7);
  std::function<int()> fromShared = [shared] { return *shared; };
  std::function<int()> movedShared = std::move(fromShared);
  std::function<int()> bound = std::bind(std::plus<int>(), 1, 2);
  std::cout << fromOptional() << movedShared() << bound() << "\n";
  std::function<long(long)> emptyLong;
  std::function<int(int)> fromEmpty = emptyLong;
  std::cout << static_cast<bool>(fromEmpty) << "\n";
  std::map<int, std::function<int()>> handlers;
  handlers.emplace(1, [] { return 7; });
  std::vector<std::function<int()>> callbacks;
  callbacks.emplace_back([] { return 8; });
  std::cout << handlers[1]() << callbacks[0]() << "\n";
  // Recursion through a std::function costs the program one call level per call, as with clang++.
  std::function<int(int)> deepCount = [&](int n) { return n == 0 ? 0 : 1 + deepCount(n - 1); };
  std::cout << deepCount(400) << "\n";
  // A function's name passed through a reference parameter or a forwarding member.
  std::map<std::string, std::function<int(int)>> named{{"twice", twice}};
  named.emplace("again", &twice);
  std::pair<int, int (*)(int)> entry{1, twice};
  std::vector<int (*)(int)> pointers;
  pointers.emplace_back(twice);
  std::cout << applyRef(twice, 4) << named["twice"](5) << named["again"](6) << entry.second(7)
            << std::make_pair(0, twice).second(8) << pointers[0](9) << "\n";
  std::function<void(std::string&&)> consume = [](std::string&& text) {
    std::string owned = std::move(text);
    std::cout << owned << "\n";
  };
  consume("moved");
}
