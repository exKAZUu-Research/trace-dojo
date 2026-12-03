#include <iostream>
#include <cmath>
#define N 5
#define SQUARE(x) ((x) * (x))
#define MAX(a, b) ((a) > (b) ? (a) : (b))
#define STR(x) #x
#define DEBUG
#define VERSION 3
#define LONG_MACRO(a, b) \
  ((a) + \
   (b))
#ifdef DEBUG
const char* mode = "debug";
#else
const char* mode = "release";
#endif
#if VERSION >= 3 && defined(N)
int level = 3;
#elif VERSION == 2
int level = 2;
#else
int level = 1;
#endif
#ifndef M_PI
#error no pi
#endif
#undef VERSION
#if defined(VERSION)
int bad = 1;
#endif
#define SEPARATED 100'005  // digit separator
#define COMMENTED 7 /* a comment */
#if 0 /* disabled for now */
int broken( {
#define DISABLED /* open close */
#endif
int traced(int a) {
  std::cout << __func__ << ' ' << __FUNCTION__ << ' ';
  return a;
}
#define SPLIT /* a comment */ 3
#define SPLIT_ADD(a, b) /* another one */ ((a) + (b))
#if 0 /* disabled for now
  because of a bug */
int broken( {
#endif
int main() {
  int myVar = N;
  int arr[N] = {};
  std::cout << SQUARE(N + 1) << " " << MAX(3, 7) << " " << STR(hello world) << " " << myVar << " " << sizeof(arr) / sizeof(int) << "\n";
  std::cout << mode << level << " " << LONG_MACRO(1, 2) << " " << __LINE__ << " " << __cplusplus << "\n";
  /* comment with N inside
     still comment N */
  std::cout << N /* inline N */ << "\n";
  std::cout << R"(
#N N /* not a comment
)" << N << "\n";
#define OFFSET -1
  std::cout << N-OFFSET << "\n";
  std::printf("%d %d %d\n", SEPARATED, COMMENTED, 2 * 10'000);  // ten thousand
#ifdef __APPLE__
  std::cout << "apple " << __APPLE__ << "\n";
#endif
#if defined(__GNUG__) && __STDC__ && !defined(__linux__)
  std::cout << "gnu c++\n";
#endif
  std::cout << traced(4) << ' ' << __func__ << "\n";
#if /* open close */ 1
  std::cout << SPLIT << SPLIT_ADD(1, 2) << ' ' << __LINE__ << "\n";
#endif
}
