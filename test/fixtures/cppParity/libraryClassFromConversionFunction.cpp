#include <iostream>
#include <string>
#include <vector>
struct Name { operator std::string() const { return "conv"; } };
struct Count { int v = 7; operator int() const { return 5; } };
int main() {
  Name n; std::string a = n; std::string b(n); std::string c{n}; std::cout << a << b << c << "\n";
  Count k; std::vector<Count> list{k}; std::cout << list.size() << " " << list[0].v << "\n";
}
