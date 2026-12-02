#include <fstream>
#include <iostream>
#include <sstream>
#include <string>
#include <utility>
#include <vector>
std::ofstream make(const char* name) { std::ofstream o(name); o << "made "; return o; }
std::string slurp(const char* name) { std::ifstream in(name); std::string s, all; while (std::getline(in, s)) all += s + "|"; return all; }
int main() {
  {
    std::ofstream a("a.txt");
    a << "x";
    std::ofstream b("b.txt");
    b << "y";
    b = std::move(a);
    b << "z";
    std::cout << a.is_open() << b.is_open() << "\n";
    a << "lost";
    std::cout << a.fail() << a.bad() << "\n";
  }
  std::cout << slurp("a.txt") << " " << slurp("b.txt") << "\n";
  {
    auto f = make("c.txt");
    f << "more";
  }
  std::cout << slurp("c.txt") << "\n";
  std::stringstream s;
  s << 12 << ' ' << 34;
  int n;
  s >> n;
  std::stringstream t = std::move(s);
  t >> n;
  std::cout << n << " [" << s.str() << "] [" << t.str() << "]\n";
  std::vector<std::ofstream> files;
  files.push_back(std::ofstream("d.txt"));
  files.emplace_back("e.txt");
  files[0] << "dd";
  files[1] << "ee";
  files.clear();
  std::cout << slurp("d.txt") << slurp("e.txt") << "\n";
  std::ifstream in1("a.txt");
  std::ifstream in2(std::move(in1));
  std::string word;
  in2 >> word;
  std::cout << word << in1.is_open() << "\n";
  {
    std::ofstream marked("bom.txt");
    marked << "\xEF\xBB\xBF" << "a\n" << "\xE3\x81";
    marked << "\x82\n";
  }
  std::cout << slurp("bom.txt").size() << "\n";
  std::ifstream reread("a.txt");
  std::getline(reread, word);
  reread.close();
  word = "unread";
  std::cout << static_cast<bool>(std::getline(reread, word)) << word << reread.eof() << "\n";
  std::ifstream sized("b.txt", std::ios::binary | std::ios::ate);
  std::cout << sized.tellg() << "\n";
  {
    std::fstream extended("b.txt", std::ios::in | std::ios::out | std::ios::ate);
    extended << "!";
  }
  std::cout << slurp("b.txt") << "\n";
}
