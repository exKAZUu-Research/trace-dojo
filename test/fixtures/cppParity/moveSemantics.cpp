#include <algorithm>
#include <type_traits>
#include <memory>
#include <iostream>
#include <string>
#include <vector>
#include <utility>
struct Buffer {
  std::vector<int> data;
  std::string name;
  Buffer(std::string n, int size) : data(size, 1), name(std::move(n)) {}
  Buffer(const Buffer& o) : data(o.data), name(o.name + "-copy") { std::cout << "copy\n"; }
  Buffer(Buffer&& o) noexcept : data(std::move(o.data)), name(std::move(o.name)) { std::cout << "move\n"; }
  Buffer& operator=(Buffer&& o) noexcept { data = std::move(o.data); name = std::move(o.name); std::cout << "move-assign\n"; return *this; }
  Buffer& operator=(const Buffer& o) { data = o.data; name = o.name; std::cout << "copy-assign\n"; return *this; }
};
struct Handle {
  std::vector<int> items{4};
  Handle() = default;
  Handle(const Handle&) = delete;
  Handle& operator=(const Handle&) = delete;
  Handle(Handle&&) = default;
  Handle& operator=(Handle&&) = default;
};
struct Logged {
  int n = 1;
  Logged() = default;
  Logged(const Logged& o) : n(o.n + 10) { std::cout << "logged copy\n"; }
  Logged(Logged&&) = default;
  Logged& operator=(Logged&&) = default;
  Logged& operator=(const Logged&) = default;
};
void take(std::string&& s) { std::cout << "rvalue " << s << "\n"; }
void take(const std::string& s) { std::cout << "lvalue " << s << "\n"; }
template <class T> void relay(T&& x) { take(std::forward<T>(x)); }
Buffer make() { return Buffer("made", 2); }
struct MoveOnly {
  std::unique_ptr<int> p;
  MoveOnly() : p(std::make_unique<int>(3)) {}
  MoveOnly(MoveOnly&& other) : p(std::move(other.p)) {}
};
struct DefaultedMove {
  DefaultedMove() = default;
  DefaultedMove(DefaultedMove&&) = default;
  DefaultedMove& operator=(DefaultedMove&&) = default;
};
struct HoldsDefaultedMove {
  DefaultedMove inner;
};
struct WrittenDefault {
  int v = 1;
  WrittenDefault() {}
  WrittenDefault(const WrittenDefault&) = default;
};
struct DeletedCopy {
  int v = 1;
  DeletedCopy() {}
  DeletedCopy(const DeletedCopy&) = delete;
  DeletedCopy(DeletedCopy&& other) : v(other.v + 1) {}
};
struct MoveFirst {
  std::vector<int> d;
  MoveFirst() = default;
  MoveFirst(const MoveFirst&) = default;
  MoveFirst(MoveFirst&&) = default;
  MoveFirst& operator=(MoveFirst&& o) {
    d = std::move(o.d);
    o.d.clear();
    return *this;
  }
  MoveFirst& operator=(const MoveFirst& o) {
    d = o.d;
    return *this;
  }
};
struct HoldsMoveFirst {
  MoveFirst inner;
};
struct Unique {
  int v;
  Unique(int v) : v(v) {}
  Unique(const Unique&) = delete;
  Unique& operator=(const Unique&) = delete;
  Unique(Unique&& o) : v(o.v) {}
  Unique& operator=(Unique&& o) {
    v = o.v;
    return *this;
  }
};
struct HoldsUnique {
  Unique u{5};
};
struct CopyOnly {
  int v = 1;
  CopyOnly() = default;
  CopyOnly(const CopyOnly&) = default;
  CopyOnly& operator=(const CopyOnly&) = default;
  CopyOnly(CopyOnly&&) = delete;
  CopyOnly& operator=(CopyOnly&&) = delete;
};
struct Marker {};
const Marker makeMarker() { return Marker{}; }
const int makeNumber() { return 2; }
template <class T>
bool forwardsConst(T&&) {
  return std::is_const_v<std::remove_reference_t<T>>;
}
int main() {
  const int fixed = 1;
  std::cout << forwardsConst(std::move(fixed)) << forwardsConst(fixed) << forwardsConst(makeMarker())
            << forwardsConst(makeNumber()) << "\n";
  Buffer a("a", 3);
  Buffer b = a;
  Buffer c = std::move(a);
  std::cout << a.data.size() << "[" << a.name << "] " << c.data.size() << c.name << "\n";
  b = std::move(c);
  b = a;
  std::string s = "hi";
  take(s); take(std::move(s)); take(std::string("tmp"));
  relay(s); relay(std::string("fw"));
  int&& r = 5;
  r += 1;
  std::cout << r << "\n";
  auto&& f = b;
  auto&& g = 3;
  f.name = "via f";
  std::cout << b.name << g << "\n";
  std::vector<bool> flags{true, false};
  for (auto&& flag : flags) flag = !flag;
  for (auto&& flag : flags) std::cout << flag;
  std::cout << "\n";
  std::vector<std::string> v;
  std::string t = "moved";
  v.push_back(std::move(t));
  std::cout << v[0] << "[" << t << "]\n";
  Buffer m = make();
  std::cout << m.name << "\n";
  Handle h1;
  Handle h2 = std::move(h1);
  Handle h3;
  h3 = std::move(h2);
  std::vector<Handle> handles;
  handles.push_back(std::move(h3));
  std::cout << h1.items.size() << h2.items.size() << handles[0].items[0] << "\n";
  Logged l1;
  l1.n = 5;
  Logged l2 = std::move(l1);
  Logged l3 = l2;
  Logged l4;
  l4 = std::move(l3);
  std::cout << l2.n << " " << l4.n << "\n";
  CopyOnly original;
  original.v = 3;
  CopyOnly copied = original;
  CopyOnly assigned;
  assigned = original;
  std::cout << copied.v << assigned.v << "\n";
  std::vector<MoveOnly> moveOnly;
  moveOnly.push_back(MoveOnly{});
  moveOnly.emplace_back();
  std::cout << moveOnly.size() << *moveOnly[1].p << std::is_copy_constructible_v<MoveOnly>
            << std::is_copy_constructible_v<DefaultedMove> << std::is_copy_assignable_v<DefaultedMove>
            << std::is_move_constructible_v<DefaultedMove> << "\n";
  std::vector<DefaultedMove> defaultedMoves;
  defaultedMoves.push_back(DefaultedMove{});
  defaultedMoves.emplace_back();
  std::vector<HoldsDefaultedMove> holders(2);
  holders.push_back(HoldsDefaultedMove{});
  HoldsDefaultedMove firstHolder;
  HoldsDefaultedMove secondHolder = std::move(firstHolder);
  firstHolder = std::move(secondHolder);
  std::cout << defaultedMoves.size() << holders.size() << "\n";
  WrittenDefault written;
  WrittenDefault braced{written};
  std::vector<DeletedCopy> deletedCopies;
  for (int i = 0; i < 3; ++i) deletedCopies.emplace_back();
  std::cout << braced.v << deletedCopies.size() << deletedCopies[2].v << "\n";
  HoldsMoveFirst original2;
  original2.inner.d = {1, 2, 3};
  HoldsMoveFirst assignedCopy;
  assignedCopy = original2;
  std::vector<Unique> uniques;
  uniques.emplace_back(2);
  uniques.emplace_back(1);
  std::sort(uniques.begin(), uniques.end(), [](const Unique& x, const Unique& y) { return x.v < y.v; });
  std::cout << original2.inner.d.size() << assignedCopy.inner.d.size() << uniques[0].v << "\n";
  std::swap(uniques[0], uniques[1]);
  uniques.erase(uniques.begin());
  HoldsUnique firstUnique, secondUnique;
  secondUnique.u.v = 6;
  std::swap(firstUnique, secondUnique);
  std::cout << uniques.size() << uniques[0].v << firstUnique.u.v << secondUnique.u.v << "\n";
}
