#include <cstdio>

int main() {
  int x = 4;
  if (int& r = x) r = 7;
  if (auto& r = x) std::printf("%d ", r);
  int i = 2;
  while (int& r = i) r--;
  if (int&& r = 5) std::printf("%d %d\n", r, i);
}
