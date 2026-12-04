#include <algorithm>
#include <fstream>
#include <iostream>
#include <iterator>
#include <sstream>
#include <string>
#include <vector>

int main() {
  { std::ofstream out("lines.txt"); out << "line1\nline2\n"; }
  { std::ofstream out("unterminated.txt"); out << "alpha\nbeta"; }
  { std::ofstream out("empty.txt"); }

  std::ifstream in("lines.txt");
  std::stringstream buffer;
  buffer << in.rdbuf();
  std::cout << buffer.str().size() << " in:" << in.rdstate() << " out:" << buffer.rdstate() << "\n";
  int next = in.get();
  std::cout << next << " " << in.rdstate() << "\n";

  std::ifstream empty("empty.txt");
  std::ostringstream nothing;
  nothing << empty.rdbuf();
  std::cout << "[" << nothing.str() << "] in:" << empty.rdstate() << " out:" << nothing.rdstate() << "\n";

  std::ifstream partly("unterminated.txt");
  std::string first;
  std::getline(partly, first);
  std::ostringstream rest;
  rest << partly.rdbuf();
  std::cout << first << "|" << rest.str() << "| in:" << partly.rdstate() << "\n";

  std::ifstream echoed("unterminated.txt");
  std::cout << echoed.rdbuf() << "\n";

  std::ifstream missing("missing.txt");
  std::ostringstream fromMissing;
  fromMissing << missing.rdbuf();
  std::cout << "missing in:" << missing.rdstate() << " out:" << fromMissing.rdstate() << "\n";

  std::istringstream words("abc def");
  std::string word;
  words >> word;
  std::ostringstream remaining;
  remaining << words.rdbuf();
  std::cout << "[" << remaining.str() << "] " << words.rdstate() << "\n";

  std::ostringstream failed;
  failed.setstate(std::ios::failbit);
  std::istringstream untouched("q");
  failed << untouched.rdbuf();
  std::cout << failed.rdstate() << " " << untouched.peek() << "\n";

  std::ostringstream padded;
  padded.width(6);
  std::istringstream short_text("zz");
  padded << short_text.rdbuf() << 1;
  std::cout << "[" << padded.str() << "]\n";

  std::ifstream whole("unterminated.txt");
  std::string text((std::istreambuf_iterator<char>(whole)), std::istreambuf_iterator<char>());
  std::cout << text.size() << "[" << text << "] " << whole.rdstate() << "\n";

  std::ifstream none("empty.txt");
  std::string blank((std::istreambuf_iterator<char>(none)), std::istreambuf_iterator<char>());
  std::cout << blank.size() << "\n";

  std::ifstream chars("lines.txt");
  std::vector<char> bytes{std::istreambuf_iterator<char>(chars), std::istreambuf_iterator<char>()};
  std::cout << bytes.size() << "\n";

  std::ifstream counted("lines.txt");
  std::cout << std::count(std::istreambuf_iterator<char>(counted), std::istreambuf_iterator<char>(), 'l') << "\n";

  std::ifstream searched("lines.txt");
  auto found = std::find(std::istreambuf_iterator<char>(searched), std::istreambuf_iterator<char>(), '\n');
  ++found;
  std::cout << *found << "\n";

  std::ifstream afterLine("unterminated.txt");
  std::getline(afterLine, first);
  std::string tail;
  std::copy(std::istreambuf_iterator<char>(afterLine), std::istreambuf_iterator<char>(), std::back_inserter(tail));
  std::cout << first << "|" << tail << "\n";

  std::istringstream pair("ab");
  std::istreambuf_iterator<char> it(pair), end;
  char a = *it++;
  char b = *it;
  std::cout << a << b << (it == end) << (++it == end) << (it != end) << "\n";

  std::ifstream viaBuffer("lines.txt");
  std::istreambuf_iterator<char> fromBuffer(viaBuffer.rdbuf());
  std::cout << *fromBuffer << "\n";
}
