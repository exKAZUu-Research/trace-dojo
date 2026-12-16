#include <iostream>
enum Color { RED, GREEN = 5, BLUE };
enum class Dir : char { N = 'n', E, S, W };
enum Big { HUGE_V = 5000000000 };
enum Cell : char { WALL = '#', FLOOR = '.' };
enum Level : unsigned char { LOW = 1 };
enum class Suit : int;
enum class Suit : int { CLUB = 3, HEART };
void mark(int) { std::cout << "mark int\n"; }
void mark(char c) { std::cout << "mark char " << c << "\n"; }
struct Shape {
  enum Kind { CIRCLE, SQUARE };
  Kind kind = SQUARE;
};
void show(int x) { std::cout << "int " << x << "\n"; }
void show(Color c) { std::cout << "Color " << static_cast<int>(c) << "\n"; }
void show(Dir d) { std::cout << "Dir " << static_cast<char>(d) << "\n"; }
namespace palette { enum Tone { LIGHT, DARK }; }
namespace geo {
enum class Heading { North, South };
std::ostream& operator<<(std::ostream& os, Heading h) { return os << (h == Heading::North ? "north" : "south"); }
const char* letter(Heading h) { return h == Heading::North ? "N" : "S"; }
}
struct Holder { enum Suit suit; };
int suitNumber(enum Suit s) { return static_cast<int>(s); }
int main() {
  Color c = BLUE;
  std::cout << c << " " << RED + 1 << " " << sizeof(Color) << " " << sizeof(Dir) << " " << sizeof(Big) << "\n";
  Dir d = Dir::E;
  if (d == Dir::E) std::cout << "east\n";
  std::cout << (Dir::N < Dir::W) << "\n";
  show(c);
  show(d);
  show(GREEN + 0);
  Shape s;
  std::cout << s.kind << " " << Shape::CIRCLE << "\n";
  switch (d) {
    case Dir::N: std::cout << "N\n"; break;
    case Dir::E: std::cout << "E\n"; break;
    default: break;
  }
  enum Local { X = -3, Y };
  Local l = Y;
  std::cout << l << " " << static_cast<Color>(1) << "\n";
  int n = c;
  std::cout << n << " " << Color::GREEN << " " << HUGE_V << "\n";
  Dir e = static_cast<Dir>(115);
  std::cout << (e == Dir::S) << "\n";
  Cell board[2] = {WALL, FLOOR};
  std::cout << board[0] << board[1] << +board[0] << " " << +LOW << "\n";
  mark(WALL);
  Dir f{'p'};
  std::cout << (f == Dir::S) << (Dir{'q'} == Dir::W) << "\n";
  std::cout << static_cast<int>(Suit::HEART) << "\n";
  enum Suit chosen = Suit::HEART;
  Holder holder{chosen};
  std::cout << suitNumber(holder.suit) << "\n";
  enum palette::Tone tone = palette::DARK;
  enum ::Suit spade = ::Suit::CLUB;
  std::cout << tone << static_cast<int>(spade) << "\n";
  std::cout << geo::Heading::South << letter(geo::Heading::North) << "\n";
}
