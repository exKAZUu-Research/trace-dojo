#include <iostream>
#include <vector>

struct Holder { std::vector<int> values; };
Holder empty() { return Holder{}; }

struct Derived : Holder {};
struct WithDestructor {
  std::vector<int> values;
  ~WithDestructor() {}
};
struct WithCopy {
  std::vector<int> values;
  WithCopy() {}
  WithCopy(const WithCopy& source) : values(source.values) {}
};
struct Item {
  int value;
  Item(int n) : value(n) {}
private:
  Item(const Item&);
};
struct Assignable {
  Item item;
  Assignable(int n) : item(n) {}
};
struct Part { int part = 0; Part& operator=(const Part& o) { part = o.part; std::cout << "Part= "; return *this; } };
struct Whole : Part { int whole = 0; };
struct FromPart : Part {
  int own = 0;
  FromPart& operator=(const Part& o) { part = o.part; std::cout << "FromPart= "; return *this; }
};
struct Forwarding {
  int value = 0;
  template <class T> Forwarding& operator=(T&&) { std::cout << "template= "; return *this; }
};

int main() {
  Holder holder;
  holder.values.reserve(10);
  holder.values.push_back(1);
  holder = Holder{};
  std::cout << holder.values.size() << ' ' << holder.values.capacity() << '\n';
  holder.values.reserve(10);
  holder = empty();
  std::cout << holder.values.capacity() << '\n';
  holder.values.reserve(10);
  const Holder source{};
  holder = source;
  std::cout << holder.values.capacity() << '\n';

  Derived derived;
  derived.values.reserve(10);
  derived = Derived{};
  std::cout << derived.values.capacity() << '\n';

  WithDestructor first;
  first.values.reserve(10);
  first = WithDestructor{};
  WithCopy second;
  second.values.reserve(10);
  second = WithCopy{};
  std::cout << first.values.capacity() << ' ' << second.values.capacity() << '\n';

  Assignable target(1), input(2);
  target = input;
  std::cout << target.item.value << ' ';
  target = Assignable(3);
  std::cout << target.item.value << '\n';

  Whole wholeTarget, wholeSource;
  wholeSource.part = 1;
  wholeSource.whole = 2;
  wholeTarget = wholeSource;
  std::cout << wholeTarget.part << wholeTarget.whole << '\n';
  FromPart fromTarget, fromSource;
  fromSource.part = 3;
  fromSource.own = 4;
  fromTarget = fromSource;
  std::cout << fromTarget.part << fromTarget.own << '\n';
  Part part;
  fromTarget = part;
  std::cout << '\n';
  Forwarding forwardingTarget, forwardingSource;
  const Forwarding constSource{5};
  forwardingTarget = forwardingSource;
  forwardingTarget = constSource;
  forwardingTarget = Forwarding{6};
  std::cout << forwardingTarget.value << '\n';
}
