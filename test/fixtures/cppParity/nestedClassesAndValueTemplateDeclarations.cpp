#include <cstdio>
template <int N>
struct Grid {
  int cells[N] = {};
  int size() const { return N; }
};
class List {
public:
  class Cursor {
    List* list;
    int at;

  public:
    Cursor(List* l, int i) : list(l), at(i) {}
    int value() const { return list->get(at); }
    bool done() const { return at >= list->count(); }
    void next() { ++at; }
  };
  Cursor begin() { return Cursor(this, 0); }
  int get(int i) const { return items[i]; }
  int count() const { return n; }
  void add(int v) { items[n++] = v; }

private:
  int items[8] = {};
  int n = 0;
};
template <class T>
struct Stack {
  struct Node;
  Node* top = nullptr;
  void push(T v);
};
template <class T>
struct Stack<T>::Node {
  T value;
  Node* below;
};
template <class T>
void Stack<T>::push(T v) { top = new Node{v, top}; }
struct Outer {
  struct Inner {
    static int twice(int x) { return 2 * x; }
    static constexpr int limit = 4;
  };
};
struct Deep {
  struct Mid {
    static int count;
    struct Leaf;
    int peek() const;
  };
};
int Deep::Mid::count = 7;
struct Deep::Mid::Leaf { int v = 2; };
class Vault {
  int secret = 9;
  friend int Deep::Mid::peek() const;
};
int Deep::Mid::peek() const { return Vault().secret; }
int main() {
  Grid<3> g, h;
  Grid<4> four{};
  g.cells[1] = 5;
  printf("%d %d %d %d\n", g.size(), g.cells[1], h.cells[1], four.size());
  List list;
  list.add(3);
  list.add(4);
  for (List::Cursor c = list.begin(); !c.done(); c.next()) printf("%d ", c.value());
  printf("\n");
  Stack<int> stack;
  stack.push(1);
  stack.push(2);
  printf("%d %d\n", stack.top->value, stack.top->below->value);
  delete stack.top->below;
  delete stack.top;
  std::printf("%d%d\n", Outer::Inner::twice(3), Outer::Inner::limit);
  std::printf("%d %d %d\n", Deep::Mid::count, Deep::Mid::Leaf().v, Deep::Mid().peek());
}
