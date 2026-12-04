#include <map>
#include <set>
#include <iostream>
#include <memory>
#include <vector>
#include <string>
struct Node {
  std::string name;
  Node(std::string n) : name(std::move(n)) { std::cout << "make " << name << "\n"; }
  ~Node() { std::cout << "drop " << name << "\n"; }
};
struct Tree {
  int v;
  std::unique_ptr<Tree> left, right;
  Tree(int x) : v(x) {}
  ~Tree() { std::cout << "~" << v; }
};
struct MoveOnlyValue {
  std::unique_ptr<int> p;
  MoveOnlyValue() = default;
  MoveOnlyValue(int k) : p(std::make_unique<int>(k)) {}
  MoveOnlyValue(MoveOnlyValue&&) = default;
  MoveOnlyValue& operator=(MoveOnlyValue&&) = default;
};
struct Link {
  int v;
  std::unique_ptr<Link> next;
};
void closeLink(Link* link) {
  std::cout << "close " << link->v << "\n";
  delete link;
}
struct CountingDeleter {
  int calls = 0;
  void operator()(int* p) {
    ++calls;
    delete p;
  }
};
struct TaggedDeleter {
  int tag;
  void operator()(int* p) const {
    std::cout << "deleter" << tag << " " << *p << "\n";
    delete p;
  }
};
struct Shape {
  virtual ~Shape() = default;
  virtual double area() const = 0;
};
struct Square : Shape {
  double s;
  Square(double x) : s(x) {}
  double area() const override { return s * s; }
};
struct Self : std::enable_shared_from_this<Self> {
  int v = 7;
  std::shared_ptr<Self> me() { return shared_from_this(); }
};
std::unique_ptr<Node> build(const char* n) { return std::make_unique<Node>(n); }
int main() {
  {
    auto a = std::make_unique<Node>("a");
    std::unique_ptr<Node> b = std::move(a);
    std::cout << (a == nullptr) << " " << b->name << " " << sizeof(b) << "\n";
    b.reset(new Node("c"));
    Node* raw = b.release();
    delete raw;
  }
  std::vector<std::unique_ptr<Shape>> shapes;
  shapes.push_back(std::make_unique<Square>(2));
  shapes.emplace_back(new Square(3));
  double total = 0;
  for (const auto& s : shapes) total += s->area();
  std::cout << total << "\n";
  auto u = build("u");
  {
    std::shared_ptr<Node> s1 = std::make_shared<Node>("s");
    std::cout << s1.use_count() << "\n";
    {
      auto s2 = s1;
      std::cout << s1.use_count() << " " << s2->name << "\n";
      std::weak_ptr<Node> w = s2;
      std::cout << w.use_count() << w.expired() << "\n";
      if (auto locked = w.lock()) std::cout << "locked " << locked->name << " " << s1.use_count() << "\n";
    }
    std::cout << s1.use_count() << " " << sizeof(s1) << "\n";
  }
  std::weak_ptr<Node> dangling;
  {
    auto t = std::make_shared<Node>("t");
    dangling = t;
  }
  std::cout << dangling.expired() << (dangling.lock() == nullptr) << "\n";
  auto self = std::make_shared<Self>();
  auto again = self->me();
  std::cout << again->v << " " << self.use_count() << "\n";
  std::shared_ptr<Shape> base = std::make_shared<Square>(4);
  auto sq = std::dynamic_pointer_cast<Square>(base);
  std::cout << sq->s << " " << base.use_count() << "\n";
  std::unique_ptr<int[]> arr = std::make_unique<int[]>(3);
  arr[1] = 5;
  std::cout << arr[0] << arr[1] << "\n";
  std::shared_ptr<Node> fromUnique = std::move(u);
  std::cout << fromUnique->name << " " << (u == nullptr) << "\n";
  auto tree = std::make_unique<Tree>(1);
  tree->left = std::make_unique<Tree>(2);
  tree->right = std::make_unique<Tree>(3);
  tree.reset();
  std::cout << "\n";
  std::map<int, MoveOnlyValue> byKey;
  byKey.emplace(2, MoveOnlyValue(3));
  std::pair<int, std::unique_ptr<int>> owned{1, std::make_unique<int>(2)};
  auto movedPair = std::move(owned);
  std::cout << *byKey[2].p << *movedPair.second << "\n";
  auto head = std::make_unique<Link>(Link{1, std::make_unique<Link>(Link{2, nullptr})});
  head = std::move(head->next);
  std::cout << head->v << (head->next == nullptr) << "\n";
  {
    std::unique_ptr<Link, decltype(&closeLink)> closing(new Link{3, nullptr}, closeLink);
    std::unique_ptr<Link, void (*)(Link*)> other(new Link{4, nullptr}, &closeLink);
    closing = std::move(other);
    std::cout << closing->v << sizeof(closing) << "\n";
  }
  std::shared_ptr<int> shared = std::make_shared<int>(1);
  shared = nullptr;
  std::cout << (shared == nullptr) << "\n";
  CountingDeleter counting;
  { std::unique_ptr<int, CountingDeleter&> byReference(new int(1), counting); }
  std::cout << counting.calls << "\n";
  { std::unique_ptr<int, CountingDeleter&> first(new int(2), counting);
    auto second = std::move(first);
    std::cout << *second; }
  std::cout << counting.calls << "\n";
  {
    std::unique_ptr<int, TaggedDeleter> first(new int(1), TaggedDeleter{10});
    std::unique_ptr<int, TaggedDeleter> second(new int(2), TaggedDeleter{20});
    first.swap(second);
    std::cout << "swapped\n";
  }
  auto sharedInts = std::make_shared<int[]>(3);
  sharedInts[1] = 7;
  auto sharedWords = std::make_shared<std::string[]>(2, "hi");
  auto sharedFixed = std::make_shared<double[4]>();
  std::cout << sharedInts[1] << sharedInts[0] << sharedWords[1] << sharedFixed[3] << "\n";
  auto first = std::make_unique<int>(1), second = std::make_unique<int>(2);
  std::unique_ptr<int> none;
  auto left = std::make_shared<int>(1), right = std::make_shared<int>(2);
  std::cout << ((first < second) != (second < first)) << (first > nullptr) << (nullptr >= none) << (none <= nullptr)
            << ((left >= right) != (left < right)) << (left <= left) << (nullptr < left) << "\n";
  std::set<std::unique_ptr<int>> owners;
  owners.insert(std::move(first));
  owners.insert(std::make_unique<int>(3));
  std::cout << owners.size() << (first == nullptr) << "\n";
  std::map<int, std::unique_ptr<int>> registry;
  registry.insert({1, std::make_unique<int>(5)});
  std::cout << registry.size() << *registry[1] << "\n";
  std::shared_ptr<int> emptyShared;
  std::unique_ptr<int> emptyUnique;
  std::cout << emptyShared << " " << emptyUnique << "\n";
  std::shared_ptr<void> erased(new int(3));
  std::cout << (erased != nullptr) << erased.use_count() << "\n";
}
