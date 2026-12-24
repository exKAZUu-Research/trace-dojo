#include <algorithm>
#include <iostream>
#include <memory>
#include <string>
#include <utility>
#include <vector>
using namespace std;

template <class T>
string take(T&& value) {
  string taken = forward<T>(value);
  return taken;
}

int main() {
  string s = "ab";
  string t = move(s);
  cout << t << " " << s.size() << endl;
  auto p = make_unique<int>(3);
  auto q = move(p);
  cout << *q << " " << (p == nullptr) << endl;
  vector<int> a{1, 2}, b(2);
  move(a.begin(), a.end(), b.begin());
  cout << b[1] << endl;
  string kept = "cd";
  cout << take(kept) << " " << kept << " " << take(string("ef")) << endl;
  const int& r = as_const(b[0]);
  cout << r << endl;
}
