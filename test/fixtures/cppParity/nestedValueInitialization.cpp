#include <array>
#include <iostream>

struct Member {
  int n;
  Member() { std::cout << n; }
};

struct Owner {
  Member member;
  Member members[2];
  std::array<Member, 2> array;
};

struct ThroughBase : Owner {
  ThroughBase() : Owner() {}
};

struct Defaulted {
  int n;
  Defaulted() = default;
};

struct DefaultedBase : Defaulted {
  Defaulted member;
  DefaultedBase() : Defaulted(), member() {}
};

int main() {
  Defaulted made = Defaulted();
  Defaulted* allocated = new Defaulted();
  DefaultedBase derived;
  std::cout << made.n << allocated->n << derived.n << derived.member.n << '|';
  delete allocated;
  auto owner = Owner();
  std::cout << '|';
  ThroughBase throughBase;
  std::cout << '\n';
}
