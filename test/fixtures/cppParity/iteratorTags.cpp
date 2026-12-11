#include <iostream>
#include <memory>
#include <algorithm>
#include <numeric>
#include <iterator>
template <class T> class List {
  struct Node { T val; Node* next; };
  Node* head = nullptr; Node* tail = nullptr; size_t n = 0;
public:
  class iterator { Node* p; public:
    using iterator_category = std::forward_iterator_tag; using value_type = T; using difference_type = std::ptrdiff_t; using pointer = T*; using reference = T&;
    explicit iterator(Node* p) : p(p) {} T& operator*() const { return p->val; } T* operator->() const { return &p->val; }
    iterator& operator++() { p = p->next; return *this; } iterator operator++(int) { auto t = *this; p = p->next; return t; }
    bool operator==(const iterator& o) const { return p == o.p; } };
  ~List() { while (head) { auto t = head; head = head->next; delete t; } }
  void push_back(const T& v) { Node* nd = new Node{v, nullptr}; (tail ? tail->next : head) = nd; tail = nd; ++n; }
  iterator begin() { return iterator(head); } iterator end() { return iterator(nullptr); } size_t size() const { return n; }
};
int main() {
  List<int> l; for (int i : {3, 1, 4, 1, 5}) l.push_back(i);
  for (int x : l) std::cout << x; std::cout << ' ' << l.size() << '\n';
  for (auto it = l.begin(); it != l.end(); it++) *it *= 2;
  for (int x : l) std::cout << x; std::cout << "\n";
}
