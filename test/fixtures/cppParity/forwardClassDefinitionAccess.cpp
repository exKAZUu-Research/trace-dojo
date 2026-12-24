#include <iostream>

class Record;
struct Record { int number; };

struct Base { int number; };
class Public;
struct Public : Base {};

struct Holder {
  struct Held* held = nullptr;
  int get(const struct Held& h);
};
struct Held {
  int v = 9;
};
int Holder::get(const Held& h) { return h.v + (held == &h ? 1 : 0); }
int main() {
  Held heldValue;
  Holder holder{&heldValue};
  std::cout << holder.get(heldValue) << "\n";
  Record record{7};
  Public derived{{9}};
  const Base& base = derived;
  std::cout << record.number << ' ' << base.number << '\n';
}
