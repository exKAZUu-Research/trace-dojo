#include <iostream>
#include <fstream>
#include <iterator>
#include <string>
int main() { { std::ofstream o("a.txt"); o << "hello\n"; } std::ifstream f("a.txt");
std::string s(std::istreambuf_iterator<char>{f}, {}); std::cout << s.size();
}
