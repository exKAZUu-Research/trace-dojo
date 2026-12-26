import { afterEach, expect, test, vi } from 'vitest';

import { executeProgram } from '../../src/interpreter/program';

afterEach(() => {
  vi.restoreAllMocks();
});

test.each(['auto value = value;', 'static auto value = value;', 'auto& value = value;', 'static auto& value = value;'])(
  'rejects a self-reference before deduction in %s',
  (declaration) => {
    const program = `int value = 7;
int main() { ${declaration} }`;
    expect(executeProgram('cpp', program)).toMatchObject({
      kind: 'compileError',
      diagnostics: [{ row: 1, message: expect.stringContaining('型が決まる前には使えません') }],
    });
  }
);

test.each([
  'std::string value;',
  'std::stringstream value{};',
  'new std::string("value");',
  'sizeof(std::string);',
  'std::string* pointer = nullptr; pointer->size();',
])('requires a definition beyond <iosfwd> for %s', (body) => {
  const program = `#include <iosfwd>
int main() { ${body} }`;
  expect(executeProgram('cpp', program)).toMatchObject({
    kind: 'compileError',
    diagnostics: [{ row: 1, message: expect.stringContaining('はまだ定義されていません') }],
  });
});

test.each([
  ['std::pair<int, int>', '#include <utility>'],
  ['std::weak_ptr<int>', '#include <memory>'],
])('reports that an unordered_set of %s is unsupported', (key, include) => {
  const program = `#include <unordered_set>
${include}
int main() {
  std::unordered_set<${key}> keys;
}`;
  expect(executeProgram('cpp', program)).toMatchObject({
    kind: 'compileError',
    diagnostics: [
      {
        row: 3,
        message: `${key} をキーにした std::unordered_setは、この採点環境では使えません。`,
      },
    ],
  });
});

test('keeps a transparent comparator distinct from the ordered container default', () => {
  const program = `#include <functional>
#include <map>
int main() {
  std::map<int, int, std::less<>> source;
  std::map<int, int>* pointer = &source;
}`;
  expect(executeProgram('cpp', program)).toMatchObject({ kind: 'compileError', diagnostics: [{ row: 4 }] });
});

test.each([
  ['vector', 'std::vector<int>::allocator_type allocator;', 'allocator_type'],
  ['string', 'std::string value("a"); value.begin().base();', 'base'],
  ['iostream', 'try {} catch (const std::ios_base::failure& error) {}', 'failure'],
  ['iostream', 'std::ios_base::seekdir value;', 'seekdir'],
  ['iostream', 'auto value = std::ios::beg;', 'beg'],
  ['map', 'std::map<int, int>::value_compare* comparison = nullptr;', 'value_compare'],
  ['random', 'std::uniform_int_distribution<int>::param_type* parameters = nullptr;', 'param_type'],
  ['functional', 'std::less<>::is_transparent* marker = nullptr;', 'is_transparent'],
  [
    'string_view',
    'std::string_view("abc").compare(0, 1, "abc", 0, 1);',
    'compare（int, int, const char [4], int, int）',
  ],
])('reports an unavailable member of the standard <%s> library', (header, body, member) => {
  const program = `#include <${header}>
bool isOdd(int value) { return value % 2 != 0; }
int main() { ${body} }`;
  expect(executeProgram('cpp', program)).toMatchObject({
    kind: 'compileError',
    diagnostics: [{ row: 2, message: expect.stringContaining(`::${member}は、この採点環境では使えません。`) }],
  });
});

test.each([
  ['struct Counter { int length; };', 'Counter value{0}; return value.lenght;', 'Counter', 'lenght'],
  ['#include <vector>', 'std::vector<int> value; value.lenght();', 'std::vector<int>', 'lenght'],
  ['#include <vector>', 'std::vector<bool> value; value.data();', 'std::vector<bool>', 'data'],
  ['#include <functional>', 'std::less<int>::is_transparent* marker = nullptr;', 'std::less<int>', 'is_transparent'],
  ['#include <vector>', 'std::vector<int> value; value.rbegin().bse();', 'std::vector<int>::reverse_iterator', 'bse'],
  [
    '#include <stdexcept>\nstruct Error : std::runtime_error { Error() : std::runtime_error("bad") {} int code() const { return 1; } };',
    'Error value; return value.cod();',
    'Error',
    'cod',
  ],
])('reports a genuinely missing C++ member in %s', (prefix, body, type, member) => {
  const program = `${prefix}
int main() { ${body} }`;
  expect(executeProgram('cpp', program)).toMatchObject({
    kind: 'compileError',
    diagnostics: [{ row: prefix.split('\n').length, message: `${type} に ${member} というメンバはありません。` }],
  });
});

test.each(['std::string text = view;', 'print(view);'])(
  'rejects the implicit conversion of a std::string_view to std::string in %s',
  (code) => {
    const program = `#include <string>
#include <string_view>
void print(const std::string& text) {}
int main() { std::string_view view = "abc"; ${code} }`;
    expect(executeProgram('cpp', program)).toMatchObject({
      kind: 'compileError',
      diagnostics: [{ row: 3, message: expect.stringContaining('string_view') }],
    });
  }
);

test('a C header does not expose FILE in namespace std', () => {
  const program = `#include <stdio.h>
int main() { std::FILE* stream = stdout; }`;
  expect(executeProgram('cpp', program)).toMatchObject({
    kind: 'compileError',
    diagnostics: [{ row: 1, message: expect.stringContaining('FILE') }],
  });
});

test('keeps every pure virtual member in a grouped C++ declaration', () => {
  const program = `struct Base { virtual int first() = 0, second() = 0; };
struct Partial : Base { int first() override { return 1; } };
int main() { Partial value; }`;
  expect(executeProgram('cpp', program)).toMatchObject({
    kind: 'compileError',
    diagnostics: [{ row: 2, message: expect.stringContaining('Partial は抽象クラス') }],
  });
});

test.each([
  ['qualified', '', 'std::remove'],
  ['unqualified', 'using namespace std;', 'remove'],
])('rejects %s algorithm remove with only <cstdio>', (_scope, directive, name) => {
  const program = `#include <cstdio>
${directive}
int main() { int a[] = {1, 2, 1}; ${name}(a, a + 3, 1); }`;
  expect(executeProgram('cpp', program)).toMatchObject({
    kind: 'compileError',
    diagnostics: [{ row: 2, message: expect.stringContaining('remove') }],
  });
});

test.each([
  ['double value{source};', 'long double'],
  ['std::vector<double> values{source};', 'long double'],
  ['float value{3.4028236e38};', 'double'],
])('diagnoses narrowing in C++ list initialization of %s', (statement, sourceType) => {
  const program = `#include <vector>
int main() {
  long double source = 1.25L;
  ${statement}
}`;
  expect(executeProgram('cpp', program)).toMatchObject({
    kind: 'compileError',
    diagnostics: [{ row: 3, message: expect.stringContaining(`${sourceType} 型の値`) }],
  });
});

test.each(['bool flag{&n};', 'std::vector<bool> flags{&n};', 'bool flag{static_cast<int*>(nullptr)};'])(
  'diagnoses pointer-to-bool narrowing in C++ list initialization of %s',
  (statement) => {
    const program = `#include <vector>
int main() {
  int n = 0;
  ${statement}
}`;
    expect(executeProgram('cpp', program)).toMatchObject({
      kind: 'compileError',
      diagnostics: [{ row: 3, message: expect.stringContaining('縮小変換') }],
    });
  }
);

test.each(['bool parsed = input >> number;', 'bool parsed = {input >> number};'])(
  'rejects an explicit stream conversion during copy-initialization in %s',
  (statement) => {
    const program = `#include <sstream>
int main() {
  std::istringstream input("42");
  int number = 0;
  ${statement}
}`;
    expect(executeProgram('cpp', program)).toMatchObject({
      kind: 'compileError',
      diagnostics: [{ row: 4, message: expect.stringContaining('bool 型に変換できません') }],
    });
  }
);

test.each([
  ['set', 'set<const int>', '要素を const 型にはできません'],
  ['set', 'multiset<const int>', '要素を const 型にはできません'],
  ['unordered_set', 'unordered_set<const int>', '要素を const 型にはできません'],
  ['set', 'set<int&>', '要素を参照にはできません'],
  ['unordered_set', 'unordered_set<int&>', '要素を参照にはできません'],
  ['set', 'set<void>', '要素を void にはできません'],
  ['set', 'set<int[]>', '要素には大きさが決まるオブジェクト型'],
])('rejects a non-allocatable element in <%s> std::%s', (header, container, message) => {
  const program = `#include <${header}>
int main() { std::${container} elements; }`;
  expect(executeProgram('cpp', program)).toMatchObject({
    kind: 'compileError',
    diagnostics: [{ row: 1, message: expect.stringContaining(message) }],
  });
});

test.each([
  'std::set<Item> items;',
  'std::multiset<Item> items;',
  'auto items = new std::set<Item>;',
  'auto items = new std::set<Item>{};',
  'std::set<Item>* items = nullptr; delete items;',
])('requires a complete element type when constructing or destroying %s', (statement) => {
  const program = `#include <set>
struct Item;
int main() { ${statement} }`;
  expect(executeProgram('cpp', program)).toMatchObject({
    kind: 'compileError',
    diagnostics: [{ row: 2, message: expect.stringContaining('クラス Item はまだ定義されていません') }],
  });
});

test('rejects a still-incomplete element when a containing object is constructed', () => {
  const program = `#include <set>
struct Item;
struct Owner { std::set<Item> items; };
int main() { Owner owner; }`;
  expect(executeProgram('cpp', program)).toMatchObject({
    kind: 'compileError',
    diagnostics: [{ message: expect.stringContaining('クラス Item はまだ定義されていません') }],
  });
});

test.each([
  ['set', 'set<Item>'],
  ['set', 'multiset<Item>'],
  ['map', 'map<int, Item>'],
  ['unordered_map', 'unordered_map<int, Item>'],
  ['list', 'list<Item>'],
  ['set', 'set<std::array<Item, 1>>'],
  ['map', 'map<int, std::array<Item, 1>>'],
  ['list', 'list<std::array<Item, 1>>'],
  ['list', 'list<std::array<Item, 0>>'],
])('rejects abstract classes laid out as elements in <%s> std::%s', (header, container) => {
  const program = `#include <${header}>
#include <array>
struct Item;
struct Owner { std::${container} items; };
int main() { Owner owner; }
struct Item { virtual void f() = 0; };`;
  expect(executeProgram('cpp', program)).toMatchObject({
    kind: 'compileError',
    diagnostics: [{ message: expect.stringContaining('Item は抽象クラス') }],
  });
});

test('requires a complete std::array element even in a zero-length member layout', () => {
  const program = `#include <array>
struct Item;
struct Owner { std::array<Item, 0> items; };
struct Item {};
int main() {}`;
  expect(executeProgram('cpp', program)).toMatchObject({
    kind: 'compileError',
    diagnostics: [{ row: 2, message: expect.stringContaining('クラス Item はまだ定義されていません') }],
  });
});

test('requires a complete field layout when measuring a pair that embeds a fixed array', () => {
  const program = `#include <array>
#include <utility>
struct Item;
std::pair<std::array<Item, 2>, char>* pointer;
int main() { return sizeof(*pointer); }
struct Item { long value; };`;
  expect(executeProgram('cpp', program)).toMatchObject({
    kind: 'compileError',
    diagnostics: [{ row: 4, message: expect.stringContaining('クラス Item はまだ定義されていません') }],
  });
});

test.each([
  ['map', 'map<Key, int>'],
  ['set', 'set<Key>'],
])('requires comparable keys for equal_range on an empty <%s>', (header, type) => {
  const program = `#include <${header}>
struct Key { int value; };
int main() { std::${type} entries; Key key{1}; entries.equal_range(key); }`;
  expect(executeProgram('cpp', program)).toMatchObject({
    kind: 'compileError',
    diagnostics: [{ row: 2, message: expect.stringContaining('Key の値は < で比べられない') }],
  });
});

test.each([
  ['time.h', 'time(0);', '時刻'],
  ['ctime', 'time_t start = 0;', 'time_t'],
  ['cerrno', 'errno = 0;', 'errno'],
])('an SDK declaration in <%s> gets an unsupported diagnostic for %s', (header, statement, name) => {
  const program = `#include <${header}>
int main() { ${statement} }`;
  const execution = executeProgram('cpp', program);
  expect(execution).toMatchObject({
    kind: 'compileError',
    diagnostics: [{ row: 1, message: expect.stringContaining(name) }],
  });
  expect(execution).toMatchObject({
    diagnostics: [{ message: expect.stringContaining('この採点環境では使えません') }],
  });
});

test.each([
  'union U { int i; float f; };\nint main() {}',
  'struct S { union { int i; float f; }; };\nint main() {}',
  'static union { int a; };\nint main() {}',
  'int main() { union U; }',
  'template <class T> union U { T t; };\nint main() {}',
])('rejects a union written in a program: %s', (program) => {
  expect(executeProgram('cpp', program)).toMatchObject({
    kind: 'compileError',
    diagnostics: [{ row: 0, message: '共用体（union）は、この採点環境では使えません。' }],
  });
});

test.each([
  ['enum F : short;\nenum F : int { B };', '列挙 F の基になる型が、前の宣言と違います。'],
  ['enum F : short;\nenum F { B };', '列挙 F の基になる型が、前の宣言と違います。'],
  ['enum class F { B };\nenum F;', '列挙 F は、前の宣言と enum class かどうかが違います。'],
])('an enumeration redeclared differently is rejected: %s', (declarations, message) => {
  expect(executeProgram('cpp', `${declarations}\nenum F e;\nint main() {}`)).toMatchObject({
    kind: 'compileError',
    diagnostics: [{ row: 1, message }],
  });
});

test.each([
  'if constexpr (requires { requires std::swappable<T>; }) return 1; return 0;',
  'if constexpr (requires { std::swappable<T>; }) return 1; return 0;',
  'return Swappable<T>;',
])('an unimplemented concept of std is rejected, not taken as unsatisfied, in %s', (body) => {
  const program = `#include <concepts>
template <class T> concept Swappable = std::swappable<T>;
template <class T> int f() { ${body} }
int main() { return f<int>(); }`;
  expect(executeProgram('cpp', program)).toMatchObject({
    kind: 'compileError',
    diagnostics: [{ message: 'std::swappableは、この採点環境では使えません。' }],
  });
});

test('rejects a using-declaration that exposes a private member of a base', () => {
  const program = `struct B { private: int hidden = 9; };
struct C { public: int hidden = 2; };
struct D : B, C { public: using B::hidden; };
int main() { D d; return d.hidden; }`;
  expect(executeProgram('cpp', program)).toMatchObject({
    kind: 'compileError',
    diagnostics: [{ row: 2, message: 'hidden は B の private のメンバなので、ここでは使えません。' }],
  });
});

test.each([
  ['int main() { C c; return c.k; }', 'k'],
  ['int main() { C c; return c.f(); }', 'f'],
  ['int C::sum() { return k; }', 'k'],
])('rejects a member name that two bases declare: %s', (code, member) => {
  const program = `struct A { int k = 1; int f() { return 1; } };
struct B { int k = 2; int f() { return 2; } };
struct C : A, B { int sum(); };
${code}`;
  expect(executeProgram('cpp', program)).toMatchObject({
    kind: 'compileError',
    diagnostics: [{ row: 3, message: `${member} が、A::${member} と B::${member} のどちらを指すのか決まりません。` }],
  });
});

test("rejects a derived class's friend reading a private member of the base", () => {
  const program = `struct B { private: int x = 1; };
struct D : B { friend int f(D&); };
int f(D& d) { return d.x; }
int main() { D d; return f(d); }`;
  expect(executeProgram('cpp', program)).toMatchObject({
    kind: 'compileError',
    diagnostics: [{ row: 2, message: 'x は B の private のメンバなので、ここでは使えません。' }],
  });
});

test('rejects choosing between a declared operator that needs a user conversion and the built-in one', () => {
  const program = `struct Money { int v; Money(int v) : v(v) {} operator int() const { return v; } };
Money operator+(Money a, Money b) { return Money(a.v + b.v); }
int main() { auto r = Money(1) + 5; return r; }`;
  expect(executeProgram('cpp', program)).toMatchObject({
    kind: 'compileError',
    diagnostics: [{ row: 2, message: expect.stringContaining('この採点環境では使えません') }],
  });
});

test('rejects a qualified definition that matches no declaration of its namespace', () => {
  const program = `namespace geo { void f(int) {} }
void geo::f(double) {}
int main() { geo::f(1.0); }`;
  expect(executeProgram('cpp', program)).toMatchObject({
    kind: 'compileError',
    diagnostics: [{ row: 1, message: 'geo::f は、この引数で名前空間 geo に宣言されていません。' }],
  });
});

test.each([
  [
    'template <class... Ts> struct M : Ts... { M() : Ts()... {} };',
    'M<A> m;',
    'コンストラクタの初期化子でのパック展開',
  ],
  ['template <class... Ts> struct M : H<Ts>... {};', 'M<int> m;', '親クラスのパック展開 H<Ts>...'],
  [
    'template <class... Ts> struct M : Ts... { using H<typename Ts::type>::f...; };',
    'M<H<int>> m;',
    'using 宣言のパック展開',
  ],
])('rejects a class-context pack expansion other than Ts...: %s', (declaration, use, expected) => {
  const program = `template <class T> struct H { using type = T; int f() { return 1; } };
struct A {};
${declaration}
int main() { ${use} }`;
  expect(executeProgram('cpp', program)).toMatchObject({
    kind: 'compileError',
    diagnostics: [{ message: expect.stringContaining(expected) }],
  });
});

test.each([
  ['int values[] = {1, 0, 2}; auto parts = values | std::views::split(0);', 'std::views::split'],
  ['int values[] = {1, 1}; std::ranges::sort(values);', 'レンジ（std::ranges）'],
])('rejects the ranges library: %s', (body, name) => {
  const program = `#include <ranges>
#include <algorithm>
int main() { ${body} }`;
  expect(executeProgram('cpp', program)).toMatchObject({
    kind: 'compileError',
    diagnostics: [{ row: 2, message: `${name}は、この採点環境では使えません。` }],
  });
});

test.each([
  ['filesystem', 'return std::filesystem::exists("a.txt");', 'ファイルシステム（std::filesystem）'],
  ['filesystem', 'namespace fs = std::filesystem;', 'ファイルシステム（std::filesystem）'],
  ['cstdio', 'fseek(stdout, 0, SEEK_END);', 'ファイルの読み書き（fseek）'],
  ['cstdio', 'fopen("a.txt", "r");', 'ファイルの読み書き（fopen）'],
  ['cstdio', 'int x; scanf("%d", &x);', '標準入力（scanf）'],
  ['cstdio', 'ungetc(0, stdout);', '標準入力・ファイル（ungetc）'],
  ['iostream', "std::cin.putback('a');", 'std::istream::putback'],
  ['fstream', 'std::ifstream ifs("a.txt"); ifs.seekg(0);', 'std::ifstream::seekg'],
  ['fstream', 'std::ofstream ofs("a.txt", std::ios::ate);', 'std::ios::ate'],
])('rejects the file and library features left out: <%s> %s', (header, body, feature) => {
  const program = `#include <${header}>
int main() { ${body} }`;
  expect(executeProgram('cpp', program)).toMatchObject({
    kind: 'compileError',
    diagnostics: [{ row: 1, message: `${feature}は、この採点環境では使えません。` }],
  });
});

test.each([
  ['#include <type_traits>\nstruct S { int x; };', 'return std::is_standard_layout_v<S>;'],
  ['#include <type_traits>\nstruct S { int x; };', 'return std::is_trivial_v<S>;'],
  ['#include <type_traits>\nstruct A {};\nstruct B : private A {};', 'return std::is_convertible_v<B*, A*>;'],
  ['#include <type_traits>\nstruct S { int x; };', 'return std::is_scalar_v<int S::*>;'],
  [
    '#include <concepts>\nvoid f();\ntemplate <class T> concept Quiet = requires { { f() } noexcept; };',
    'return Quiet<int>;',
  ],
])('rejects a removed compile-time query: %s', (declarations, body) => {
  expect(executeProgram('cpp', `${declarations}\nint main() { ${body} }`)).toMatchObject({
    kind: 'compileError',
    diagnostics: [{ message: expect.stringContaining('この採点環境では使えません') }],
  });
});

test.each([
  'struct Base { Base() {} };\nstruct D : Base {};\nint main() { return noexcept(D()); }',
  'struct Base { Base() {} Base(const Base&) {} };\nstruct D : Base {};\nint main() { D d; return noexcept(D(d)); }',
])('rejects noexcept of an implicit construction that runs a base constructor: %s', (program) => {
  expect(executeProgram('cpp', program)).toMatchObject({
    kind: 'compileError',
    diagnostics: [{ message: expect.stringContaining('この採点環境では使えません') }],
  });
});

test.each(['std::format("{}", 1)', 'std::vformat("{}", std::make_format_args(x))', 'std::formatted_size("{}", 1)'])(
  'rejects std::format and its relatives: %s',
  (call) => {
    const program = `#include <format>
int main() { int x = 1; (void)${call}; }`;
    expect(executeProgram('cpp', program)).toMatchObject({
      kind: 'compileError',
      diagnostics: [{ message: expect.stringContaining('この採点環境では使えません') }],
    });
  }
);

test.each([
  ['int main() { goto inner; { inner: return 0; } }', '内側のブロック'],
  [
    `#include <coroutine>
struct Task { struct promise_type { Task get_return_object() { return {}; } std::suspend_never initial_suspend() { return {}; } std::suspend_never final_suspend() noexcept { return {}; } void return_void() {} void unhandled_exception() {} }; };
Task run() { int i = 0; { again: i++; if (i < 2) goto again; } co_return; }
int main() { run(); }`,
    'コルーチンの中の goto',
  ],
])('rejects a goto the interpreter does not follow: %s', (program, expected) => {
  expect(executeProgram('cpp', program)).toMatchObject({
    kind: 'compileError',
    diagnostics: [{ message: expect.stringContaining(expected) }],
  });
});

test('rejects a member pointer conversion across a base after the first', () => {
  const program = `struct X { int x; };
struct A { int a; };
struct C : X, A {};
int main() { int C::*p = &A::a; C c{}; return c.*p; }`;
  expect(executeProgram('cpp', program)).toMatchObject({
    kind: 'compileError',
    diagnostics: [{ row: 3, message: expect.stringContaining('この採点環境では使えません') }],
  });
});

test('rejects a structured binding of a class the program makes tuple-like', () => {
  const program = `#include <tuple>
struct S { int a = 1; int b = 2; };
template <std::size_t I> int get(const S& s) { return I == 0 ? s.a : s.b; }
template <> struct std::tuple_size<S> : std::integral_constant<std::size_t, 2> {};
template <std::size_t I> struct std::tuple_element<I, S> { using type = int; };
int main() { S s; auto& [x, y] = s; return x + y; }`;
  expect(executeProgram('cpp', program)).toMatchObject({
    kind: 'compileError',
    diagnostics: [{ row: 5, message: expect.stringContaining('この採点環境では使えません') }],
  });
});

test('rejects choosing a declared operator over a built-in one a conversion function makes viable', () => {
  const program = `struct S { operator int() const { return 4; } };
int operator+(S, double) { return 99; }
int main() { S s; return s + 1; }`;
  expect(executeProgram('cpp', program)).toMatchObject({
    kind: 'compileError',
    diagnostics: [{ row: 2, message: expect.stringContaining('この採点環境では使えません') }],
  });
});

test.each([
  ['std::array<int, 1> a{1}; return std::make_reverse_iterator(a.data() + 1) != a.rend();'],
  ['std::array<int, 1> a{1}; return a.rend() == std::make_reverse_iterator(a.data());'],
  ['std::vector<int> v{1}; return *std::make_reverse_iterator(v.end());'],
  ['std::vector<int> v{1}; std::move_iterator<std::vector<int>::iterator> m(v.begin()); return *m;'],
  ['constexpr std::optional<int> o = 4; return *o;'],
])('rejects a narrowed library use: %s', (body) => {
  const program = `#include <array>\n#include <iterator>\n#include <optional>\n#include <vector>\nint main() { ${body} }`;
  expect(executeProgram('cpp', program)).toMatchObject({
    kind: 'compileError',
    diagnostics: [{ row: 4, message: expect.stringContaining('この採点環境では使えません') }],
  });
});

test.each([
  ['struct A { int a; };\nstruct B : A {};\nstruct C : A, B {};', 'C c{}; return 0;'],
  ['struct A { int a; };\nstruct B1 : A {};\nstruct B2 : A {};\nstruct D : B1, B2 {};', 'D d{}; return 0;'],
  ['struct E {};\nstruct X { int x; };\nstruct S : X, E { int z; };', 'return sizeof(S);'],
])('rejects a narrowed multiple-inheritance use: %s', (declarations, body) => {
  expect(executeProgram('cpp', `${declarations}\nint main() { ${body} }`)).toMatchObject({
    kind: 'compileError',
    diagnostics: [{ message: expect.stringContaining('この採点環境では使えません') }],
  });
});

test.each([
  ['#define LOG(fmt, ...) std::printf(fmt __VA_OPT__(,) __VA_ARGS__)', 'LOG("%d", 1);'],
  ['#define CAT(a, b) a##b', 'int CAT(x, y) = 1;'],
  ['#if __has_include(<vector>)\n#endif', ''],
  ['#define A 1 /* a comment that\n  continues */', 'return A;'],
])('rejects a narrowed preprocessor form: %s', (directives, body) => {
  expect(executeProgram('cpp', `#include <cstdio>\n${directives}\nint main() { ${body} }`)).toMatchObject({
    kind: 'compileError',
    diagnostics: [{ row: 1, message: expect.stringContaining('この採点環境では使えません') }],
  });
});

test.each([
  ['int operator""_y(int v) { return v; }', 'return 5_y;'],
  ['#include <string>\nusing namespace std::literals;', 'auto s = L"ab"s; return 0;'],
])('rejects a narrowed user-defined literal: %s', (declarations, body) => {
  expect(executeProgram('cpp', `${declarations}\nint main() { ${body} }`)).toMatchObject({
    kind: 'compileError',
    diagnostics: [{ message: expect.stringContaining('この採点環境では使えません') }],
  });
});

test('rejects a local class naming an automatic variable of the enclosing function', () => {
  const program = `int x = 9;
int main() {
  int arr[3] = {1, 2, 3};
  struct L { int f() { return sizeof(arr); } };
  return L{}.f();
}`;
  expect(executeProgram('cpp', program)).toMatchObject({
    kind: 'compileError',
    diagnostics: [{ row: 3, message: expect.stringContaining('この採点環境では使えません') }],
  });
});

test.each([
  ['#include <memory>\nstruct A { std::unique_ptr<int> p; A& operator=(const A&) = default; };', 'A a; A b; a = b;'],
  [
    'struct A { const int x; A(int v) : x(v) {} A& operator=(A&&) = default; };',
    'A a(1), b(2); a = static_cast<A&&>(b);',
  ],
])('rejects a defaulted assignment its members make deleted: %s', (declarations, body) => {
  expect(executeProgram('cpp', `${declarations}\nint main() { ${body} }`)).toMatchObject({
    kind: 'compileError',
    diagnostics: [{ message: 'A のオブジェクトには代入できません（代入演算子が削除されています）。' }],
  });
});

test.each([['struct S { int a : 3; int : 5; int b : 4; };']])(
  'rejects a narrowed member declaration: %s',
  (declarations) => {
    expect(executeProgram('cpp', `${declarations}\nint main() { S s{}; return 0; }`)).toMatchObject({
      kind: 'compileError',
      diagnostics: [{ row: 0, message: expect.stringContaining('この採点環境では使えません') }],
    });
  }
);

test.each([['struct S { S() {} S(S&) {} S(const S&) {} };'], ['struct S { S() {} S(S&) {} S(const S&) = default; };']])(
  'rejects a class declaring more than one copy constructor: %s',
  (declarations) => {
    expect(executeProgram('cpp', `${declarations}\nint main() { S s; return 0; }`)).toMatchObject({
      kind: 'compileError',
      diagnostics: [{ row: 0, message: expect.stringContaining('この採点環境では使えません') }],
    });
  }
);

test('rejects symmetric transfer from await_suspend', () => {
  const program = `#include <coroutine>
struct Task {
  struct promise_type {
    Task get_return_object() { return {}; }
    std::suspend_never initial_suspend() noexcept { return {}; }
    std::suspend_never final_suspend() noexcept { return {}; }
    void return_void() {}
    void unhandled_exception() {}
  };
};
struct Transfer {
  bool await_ready() { return false; }
  std::coroutine_handle<> await_suspend(std::coroutine_handle<>) { return std::noop_coroutine(); }
  void await_resume() {}
};
Task run() { co_await Transfer{}; }
int main() { run(); }`;
  expect(executeProgram('cpp', program)).toMatchObject({
    kind: 'compileError',
    diagnostics: [{ row: 15, message: expect.stringContaining('この採点環境では使えません') }],
  });
});

test('rejects a pack using-declaration of a member other than operator()', () => {
  const program = `struct A { int f() { return 1; } };
struct B { int f(int) { return 2; } };
template <class... Ts> struct M : Ts... { using Ts::f...; };
int main() { M<A, B> m; return m.f(); }`;
  expect(executeProgram('cpp', program)).toMatchObject({
    kind: 'compileError',
    diagnostics: [{ row: 2, message: expect.stringContaining('この採点環境では使えません') }],
  });
});

test('rejects a container built from a program iterator class', () => {
  const program = `#include <cstddef>
#include <vector>
struct It {
  using value_type = int;
  using difference_type = std::ptrdiff_t;
  int v;
  int operator*() const { return v; }
  It& operator++() { ++v; return *this; }
  It operator++(int) { It old = *this; ++v; return old; }
  bool operator==(const It& o) const { return v == o.v; }
  bool operator!=(const It& o) const { return v != o.v; }
};
int main() { std::vector<int> v(It{0}, It{3}); return v.size(); }`;
  expect(executeProgram('cpp', program)).toMatchObject({
    kind: 'compileError',
    diagnostics: [{ row: 12, message: expect.stringContaining('この採点環境では使えません') }],
  });
});

test('rejects assigning through a const back_insert_iterator', () => {
  const program = `#include <iterator>
#include <vector>
int main() { std::vector<int> v; const auto it = std::back_inserter(v); it = 1; }`;
  expect(executeProgram('cpp', program)).toMatchObject({
    kind: 'compileError',
    diagnostics: [{ row: 2, message: 'const の変数（または const の値）には代入できません。' }],
  });
});

test('rejects an overloaded function name compared with a function pointer', () => {
  const program = `int f(int x) { return x; }
double f(double x) { return x; }
int main() { int (*fp)(int) = f; return fp == f; }`;
  expect(executeProgram('cpp', program)).toMatchObject({
    kind: 'compileError',
    diagnostics: [
      {
        row: 2,
        message:
          '比較や条件演算子での、オーバーロードされた関数や関数テンプレートの名前（f）は、この採点環境では使えません。',
      },
    ],
  });
});

test.each([
  [
    'template <class T> struct Outer { template <class U> struct Inner; };',
    'template <class T> template <class U> struct Outer<T>::Inner { U u; };',
  ],
  [
    'template <class T> struct Outer { template <class U> struct Inner { void f(); }; };',
    'template <class T> template <class U> void Outer<T>::Inner<U>::f() {}',
  ],
])('rejects a member of a member class template defined outside its class: %s %s', (prelude, definition) => {
  const program = `${prelude}
${definition}
int main() {}`;
  expect(executeProgram('cpp', program)).toMatchObject({
    kind: 'compileError',
    diagnostics: [{ row: 1, message: expect.stringContaining('この採点環境では使えません') }],
  });
});

test('rejects a copy or move defaulted outside a public section', () => {
  const program = `class C {
  C(const C&) = default;
 public:
  C() = default;
};
int main() { C c; }`;
  expect(executeProgram('cpp', program)).toMatchObject({
    kind: 'compileError',
    diagnostics: [{ row: 1, message: expect.stringContaining('この採点環境では使えません') }],
  });
});

test.each([
  'g(s, co_await Ready{});',
  'S r = s + co_await Ready{};',
  'W w(s, co_await Ready{});',
  'W w{s, co_await Ready{}};',
  'A a{s, co_await Ready{}};',
])('rejects a class object copied before a co_await: %s', (statement) => {
  const program = `#include <coroutine>
struct Task { struct promise_type { Task get_return_object() { return {}; } std::suspend_never initial_suspend() noexcept { return {}; } std::suspend_never final_suspend() noexcept { return {}; } void return_void() {} void unhandled_exception() {} }; };
struct Ready { bool await_ready() { return true; } void await_suspend(std::coroutine_handle<>) {} int await_resume() { return 1; } };
struct S { int v = 0; };
void g(S, int) {}
S operator+(S a, int) { return a; }
struct W { W(S, int) {} };
struct A { S s; int k; };
Task run() { S s; ${statement} }
int main() { run(); }`;
  expect(executeProgram('cpp', program)).toMatchObject({
    kind: 'compileError',
    diagnostics: [{ row: 8, message: expect.stringContaining('この採点環境では使えません') }],
  });
});

test('rejects a plain element in a designated list of an aggregate with a base', () => {
  const program = `struct B { int b = 5; };
struct D : B { int x; int y; };
int main() { D d{B{7}, .x = 1}; return d.x; }`;
  expect(executeProgram('cpp', program)).toMatchObject({
    kind: 'compileError',
    diagnostics: [{ row: 2, message: expect.stringContaining('この採点環境では使えません') }],
  });
});

test('rejects noexcept of a construction by an implicit constructor', () => {
  const program = `struct P { int x; };
int main() { return noexcept(P()); }`;
  expect(executeProgram('cpp', program)).toMatchObject({
    kind: 'compileError',
    diagnostics: [{ row: 1, message: expect.stringContaining('この採点環境では使えません') }],
  });
});

test('rejects an explicit specialization of an overloaded function template', () => {
  const program = `template <class T> const char* pick(T) { return "T"; }
template <class T> const char* pick(T*) { return "T*"; }
template <> const char* pick<int>(int*) { return "int*"; }
int main() { int n = 0; pick(&n); }`;
  expect(executeProgram('cpp', program)).toMatchObject({
    kind: 'compileError',
    diagnostics: [{ row: 2, message: expect.stringContaining('この採点環境では使えません') }],
  });
});

test.each(['std::vector<int> v{s};', 'int a[] = {s};', 'int i{s};', 'P p{s};'])(
  'rejects narrowing the result of a conversion function in braces: %s',
  (statement) => {
    const program = `#include <vector>
struct Sz { operator long() const { return 2; } };
struct P { int v; };
int main() { Sz s; ${statement} }`;
    expect(executeProgram('cpp', program)).toMatchObject({
      kind: 'compileError',
      diagnostics: [{ row: 3, message: expect.stringContaining('縮小変換') }],
    });
  }
);

test.each([
  'struct X; struct A { int f(X&); };\nstruct X { friend int A::f(X&); };\nint main() {}',
  'struct A { struct B { void f(); }; };\nstruct X { friend void A::B::f(); };\nint main() {}',
])('rejects a friend declaration naming a member function: %s', (program) => {
  expect(executeProgram('cpp', program)).toMatchObject({
    kind: 'compileError',
    diagnostics: [{ row: 1, message: expect.stringContaining('この採点環境では使えません') }],
  });
});

test.each(['[=](int x) { return x; }', '[&](auto x) { return x; }'])(
  'rejects converting a lambda with a capture list to a function pointer: %s',
  (lambda) => {
    expect(executeProgram('cpp', `int main() {\n  int (*p)(int) = ${lambda};\n}`)).toMatchObject({
      kind: 'compileError',
      diagnostics: [{ row: 1, message: expect.stringContaining('型に変換できません') }],
    });
  }
);

test('reports converting a generic lambda to a function pointer as unsupported', () => {
  expect(executeProgram('cpp', 'int main() {\n  int (*p)(int) = [](auto x) { return x; };\n}')).toMatchObject({
    kind: 'compileError',
    diagnostics: [{ row: 1, message: expect.stringContaining('この採点環境では使えません') }],
  });
});

test('rejects a built-in three-way comparison without <compare>', () => {
  const program = `#include <cstdio>
int main() { std::printf("%d", (2 <=> 1) > 0); }`;
  expect(executeProgram('cpp', program)).toMatchObject({
    kind: 'compileError',
    diagnostics: [{ row: 1, message: expect.stringContaining('#include <compare>') }],
  });
});

test.each(['int x;', ''])('rejects a defaulted operator<=> without <compare>: %s', (member) => {
  const program = `struct S { ${member} auto operator<=>(const S&) const = default; };
int main() {}`;
  expect(executeProgram('cpp', program)).toMatchObject({
    kind: 'compileError',
    diagnostics: [{ row: 0, message: expect.stringContaining('#include <compare>') }],
  });
});

test.each(['int g() const { return 7; }', 'int g = 5;'])(
  'rejects a non-static member of an enclosing class named in a nested class: %s',
  (member) => {
    const program = `struct Outer { ${member} struct In { int f() const { return g${member.includes('(') ? '()' : ''}; } }; };
int main() { Outer::In i; return i.f(); }`;
    expect(executeProgram('cpp', program)).toMatchObject({
      kind: 'compileError',
      diagnostics: [{ row: 0, message: expect.stringContaining('入れ子のクラスの中からは使えません') }],
    });
  }
);

test.each([
  'std::vector v(5);',
  'std::vector v{1, 2};',
  'auto p = std::pair(1, 2);',
  'auto* q = new std::vector{1, 2};',
])('rejects class template argument deduction as unsupported: %s', (statement) => {
  const program = `#include <utility>
#include <vector>
int main() { ${statement} }`;
  expect(executeProgram('cpp', program)).toMatchObject({
    kind: 'compileError',
    diagnostics: [{ row: 2, message: expect.stringContaining('この採点環境では使えません') }],
  });
});

test('reports a non-native key type for an unordered container as unsupported', () => {
  const program = `#include <unordered_map>
struct P { int x; };
int main() { std::unordered_map<P, int> m; }`;
  expect(executeProgram('cpp', program)).toMatchObject({
    kind: 'compileError',
    diagnostics: [
      { message: expect.stringContaining('P をキーにした std::unordered_mapは、この採点環境では使えません。') },
    ],
  });
});

test('reports an exception leaving a destructor declared noexcept(false) as unsupported', () => {
  const program = `struct Bad { ~Bad() noexcept(false) { throw 7; } };
int main() { try { Bad b; } catch (int) {} }`;
  expect(executeProgram('cpp', program)).toMatchObject({
    kind: 'executed',
    uncaughtException: expect.stringContaining('この採点環境では使えません'),
  });
});

test.each(['std::vector v({1, 2, 3});', 'std::vector v(3, 2.5);', 'std::vector v{1, 2.5};'])(
  'reports deducing a container from a braced argument or a count and value as unsupported: %s',
  (statement) => {
    const program = `#include <vector>
int main() { ${statement} }`;
    expect(executeProgram('cpp', program)).toMatchObject({
      kind: 'compileError',
      diagnostics: [{ row: 1, message: expect.stringContaining('この採点環境では使えません') }],
    });
  }
);

test('reports sizeof of a std::tuple as unsupported', () => {
  const program = `#include <tuple>
int main() { return sizeof(std::tuple<char, char, int>); }`;
  expect(executeProgram('cpp', program)).toMatchObject({
    kind: 'compileError',
    diagnostics: [{ row: 1, message: expect.stringContaining('この採点環境では使えません') }],
  });
});

test('reports a literal operator template as unsupported', () => {
  const program = `template <char... C> constexpr int operator""_bin() { return sizeof...(C); }
int main() { return 1011_bin; }`;
  expect(executeProgram('cpp', program)).toMatchObject({
    kind: 'compileError',
    diagnostics: [{ row: 1, message: expect.stringContaining('この採点環境では使えません') }],
  });
});

test('reports a program class temporary evaluated before a co_await operand as unsupported', () => {
  const program = `#include <coroutine>
struct Noisy { int v; };
struct Ready { bool await_ready() { return true; } void await_suspend(std::coroutine_handle<>) {} int await_resume() { return 1; } };
struct Task { struct promise_type { Task get_return_object() { return {}; } std::suspend_never initial_suspend() noexcept { return {}; } std::suspend_never final_suspend() noexcept { return {}; } void return_void() {} void unhandled_exception() {} }; };
int take(Noisy n, int r) { return n.v + r; }
Task run() { take(Noisy{7}, co_await Ready{}); co_return; }
int main() { run(); }`;
  expect(executeProgram('cpp', program)).toMatchObject({
    kind: 'compileError',
    diagnostics: [{ row: 5, message: expect.stringContaining('この採点環境では使えません') }],
  });
});

test.each(['extern double g;', 'extern int* g;'])('rejects a block-scope extern of another type: %s', (declaration) => {
  expect(executeProgram('cpp', `int g = 1;\nint main() { ${declaration} }`)).toMatchObject({
    kind: 'compileError',
    diagnostics: [{ row: 1, message: '変数 g の型が、前の宣言と違います。' }],
  });
});

test.each([
  'auto l = [] { return 1; }; if (l) return 1;',
  'std::cout << &f;',
  'void (S::*p)(int) = &S::m;',
  'pick(&S::m);',
])('reports a function name or lambda used as a value outside a call as unsupported: %s', (statement) => {
  const program = `#include <iostream>
int f() { return 1; }
struct S { void m(int) {} void m(double) {} };
void flag(bool) {} void pick(void (S::*)(int)) {}
int main() { ${statement} }`;
  expect(executeProgram('cpp', program)).toMatchObject({
    kind: 'compileError',
    diagnostics: [{ row: 4, message: expect.stringContaining('この採点環境では使えません。') }],
  });
});

test.each(['const int c = 1; take(std::move(c));', 'take(make());', 'std::printf("%d", count<int, char>(1, 2, 3));'])(
  'reports a deduction the interpreter leaves out as unsupported: %s',
  (statement) => {
    const program = `#include <cstdio>
#include <utility>
struct Foo {};
const Foo make() { return Foo{}; }
template <class T> void take(T&&) {}
template <class... Ts> int count(Ts...) { return sizeof...(Ts); }
int main() { ${statement} }`;
    expect(executeProgram('cpp', program)).toMatchObject({
      kind: 'compileError',
      diagnostics: [{ row: 6, message: expect.stringContaining('この採点環境では使えません。') }],
    });
  }
);

test.each([
  'int x = 1; int y = x + co_await Ready{2};',
  'std::printf("%d", take(Noisy{1}, co_await Ready{2}));',
  'if (int v = 4; co_await Ready{v} == 5) {}',
  'Noisy{1}.get(co_await Ready{2});',
])('reports an operand evaluated before a co_await as unsupported: %s', (statement) => {
  const program = `#include <coroutine>
#include <cstdio>
struct Task { struct promise_type { Task get_return_object() { return {}; } std::suspend_never initial_suspend() { return {}; } std::suspend_never final_suspend() noexcept { return {}; } void return_void() {} void unhandled_exception() {} }; };
struct Ready { int v; bool await_ready() { return true; } void await_suspend(std::coroutine_handle<>) {} int await_resume() { return v; } };
struct Noisy { int v; int get(int k) { return v + k; } };
int take(const Noisy& n, int k) { return n.v + k; }
Task run() { ${statement} co_return; }
int main() { run(); }`;
  expect(executeProgram('cpp', program)).toMatchObject({
    kind: 'compileError',
    diagnostics: [{ row: 6, message: expect.stringContaining('この採点環境では使えません。') }],
  });
});

test('accepts a function type parameter that names a template parameter', () => {
  const program = `template <class U> int f(int (U), U x) { return x; }
int main() { return f<int>(nullptr, 3) - 3; }`;
  expect(executeProgram('cpp', program)).toMatchObject({ kind: 'executed' });
});

test.each([
  ['void f(int (g)(int));', ''],
  ['void f(int (g), int x);', ''],
  ['template <class T> int f(T (g), int x) { return x; }', 'f(0, 3);'],
])('reports a parenthesized parameter name as unsupported: %s', (declaration, use) => {
  expect(executeProgram('cpp', `${declaration}\nint main() { ${use} }`)).toMatchObject({
    kind: 'compileError',
    diagnostics: [{ row: 0, message: '括弧で囲んだ引数の名前は、この採点環境では使えません。' }],
  });
});

test.each(['int h(int);', 'int h();', 'int (h)(int);', 'Point p();', 'extern int e();'])(
  'reports a function declared in a block as unsupported: %s',
  (declaration) => {
    expect(executeProgram('cpp', `struct Point { int x; };\nint main() { ${declaration} }`)).toMatchObject({
      kind: 'compileError',
      diagnostics: [{ row: 1, message: '関数の中での関数の宣言は、この採点環境では使えません。' }],
    });
  }
);

test.each([
  'using F = int();\nint main() { F f; }',
  'typedef int F();\nint main() { F f; }',
  'int f();\nint main() { decltype(f) g; }',
  'using F = int();\nF g;',
  'using F = int();\nstruct S { F m; };',
])('reports a declaration typed as a function through an alias or decltype as unsupported: %s', (source) => {
  expect(executeProgram('cpp', `${source}\nint main2() { return 0; }`)).toMatchObject({
    kind: 'compileError',
    diagnostics: [{ row: 1, message: '型の別名や decltype で関数の型を書いた宣言は、この採点環境では使えません。' }],
  });
});

test.each([
  ['template <const int N>', 'template <int N>'],
  ['template <int* N>', 'template <int* const N>'],
  ['template <auto N>', 'template <auto M>'],
  ['template <int... Ns>', 'template <int... Ms>'],
])('accepts a class template definition whose parameters match its declaration: %s', (declared, defined) => {
  const program = `${declared} struct A;
${defined} struct A {};
int main() {}`;
  expect(executeProgram('cpp', program)).toMatchObject({ kind: 'executed' });
});

test.each([
  ['template <class T>', 'template <class T, class U>'],
  ['template <int N>', 'template <long N>'],
  ['template <int N>', 'template <int* N>'],
  ['template <template <class> class TT>', 'template <template <class, class> class TT>'],
])('rejects a class template definition whose parameters differ from its declaration: %s', (declared, defined) => {
  const program = `${declared} struct A;
${defined} struct A {};
int main() {}`;
  expect(executeProgram('cpp', program)).toMatchObject({
    kind: 'compileError',
    diagnostics: [{ row: 1, message: expect.stringContaining('前の宣言と合いません') }],
  });
});

test.each([
  ['template <class T> T twice(T);', 'twice(3);', 'template <class T> T twice(T x) { return x; }'],
  ['template <class T> struct B { int f(); };', 'B<int> b; b.f();', 'template <class T> int B<T>::f() { return 7; }'],
])('reports a template used before its definition as unsupported: %s', (declaration, use, definition) => {
  const program = `${declaration}
int main() { ${use} }
${definition}`;
  expect(executeProgram('cpp', program)).toMatchObject({
    kind: 'compileError',
    diagnostics: [{ row: 1, message: expect.stringContaining('定義より前で使う') }],
  });
});

test('reports a class template used before its definition as unsupported', () => {
  const program = `template <class T> class Box;
Box<int>* p = nullptr;
template <class T> class Box { public: T v; };
int main() {}`;
  expect(executeProgram('cpp', program)).toMatchObject({
    kind: 'compileError',
    diagnostics: [{ row: 1, message: expect.stringContaining('この採点環境では使えません') }],
  });
});

test('rejects virtual inheritance', () => {
  const program = `struct B {};
struct D : virtual B {};
int main() {}`;
  expect(executeProgram('cpp', program)).toMatchObject({
    kind: 'compileError',
    diagnostics: [{ row: 1, message: '仮想継承（virtual で継承すること）は、この採点環境では使えません。' }],
  });
});

test('rejects choosing between differently constrained templates by subsumption', () => {
  const program = `#include <concepts>
template <std::integral T> int h(T) { return 1; }
template <class T> requires std::integral<T> && (sizeof(T) == 4) int h(T) { return 2; }
int main() { return h(1); }`;
  expect(executeProgram('cpp', program)).toMatchObject({
    kind: 'compileError',
    diagnostics: [{ row: 3, message: '制約の包含による関数テンプレートの選択は、この採点環境では使えません。' }],
  });
});

test.each(['Derived()', 'make()'])('a reference cannot bind to an inaccessible base of %s', (source) => {
  const program = `struct Base {};
class Derived : private Base {};
Derived make() { return Derived(); }
int main() { const Base& value = ${source}; }`;
  expect(executeProgram('cpp', program)).toMatchObject({ kind: 'compileError', diagnostics: [{ row: 3 }] });
});

test.each([
  'std::vector<Item> items(1);',
  'std::vector<Item> items; items.resize(1);',
  'std::map<int, Item> items; items[0];',
  'std::unordered_map<int, Item> items; items[0];',
  'std::pair<int, Item> item;',
  'std::array<Item, 1> items;',
])('library default construction cannot access a private constructor in %s', (statement) => {
  const program = `#include <array>
#include <map>
#include <unordered_map>
#include <utility>
#include <vector>
class Item {
public:
  static void make() { ${statement} }
private:
  Item() {}
};
int main() { Item::make(); }`;
  expect(executeProgram('cpp', program)).toMatchObject({ kind: 'compileError', diagnostics: [{ row: 7 }] });
});

test.each(['uniform_int_distribution<int>', 'uniform_real_distribution<double>'])(
  'copy-list initialization cannot select the explicit constructor of std::%s',
  (distribution) => {
    const program = `#include <random>
int main() { std::${distribution} value = {1, 6}; }`;
    expect(executeProgram('cpp', program)).toMatchObject({
      kind: 'compileError',
      diagnostics: [{ row: 1, message: expect.stringContaining('explicit') }],
    });
  }
);

test.each([
  ['int source() {return 2;}\nstruct S { static const int count{source()}; };', 1, '定数'],
  ['struct S { static const int count{2.5}; };', 0, '縮小変換'],
  ['struct S { static const int count{3}; };\nint main() { const int* p = &S::count; }', 1, '定義'],
  ['struct S { static const int count{3}; };\nconst int S::count{4};', 1, 'すでに指定'],
  ['struct S { static const int count; };\nint S::count = 3;', 1, '型が宣言と違います'],
  ['struct S { static int count; };\nconst int S::count = 3;', 1, '型が宣言と違います'],
])('validates a braced static member and its definition: %s', (source, row, message) => {
  const program = source.includes('int main') ? source : `${source}\nint main() {}`;
  expect(executeProgram('cpp', program)).toMatchObject({
    kind: 'compileError',
    diagnostics: [{ row, message: expect.stringContaining(message) }],
  });
});

test('a viable initializer-list insertion still requires copying its elements', () => {
  const program = `#include <vector>
class Item { public: Item() {} private: Item(const Item&); };
struct Box { std::vector<Item> items; Box(int n) : items(n) {} };
int main() { std::vector<Box> target; target.insert(target.end(), {2}); }`;
  expect(executeProgram('cpp', program)).toMatchObject({
    kind: 'compileError',
    diagnostics: [{ row: 3, message: expect.stringContaining('private') }],
  });
});

test('a braced argument to push_back cannot select an explicit constructor', () => {
  const program = `#include <random>
#include <vector>
int main() { std::vector<std::mt19937> target; target.push_back({2}); }`;
  expect(executeProgram('cpp', program)).toMatchObject({ kind: 'compileError', diagnostics: [{ row: 2 }] });
});

test.each([
  'int main() { const std::mt19937& engine = {2}; }',
  'int main() { static const std::mt19937& engine = {2}; }',
  'const std::mt19937& engine = {2}; int main() {}',
])('copy-list reference initialization rejects an explicit constructor: %s', (declaration) => {
  const program = `#include <random>
${declaration}`;
  expect(executeProgram('cpp', program)).toMatchObject({
    kind: 'compileError',
    diagnostics: [{ row: 1, message: expect.stringContaining('explicit') }],
  });
});

test.each([
  'auto copy = source;',
  'std::vector<std::vector<Item>> target; target.push_back(source);',
  'std::vector<std::vector<Item>> target; target.insert(target.end(), source);',
  'std::stack<std::vector<Item>> target; target.push(source);',
])('copying a vector still requires access to the element copy constructor: %s', (copy) => {
  const program = `#include <stack>
#include <vector>
class Item { public: Item() {} private: Item(const Item&); };
int main() { std::vector<Item> source(2); ${copy} }`;
  expect(executeProgram('cpp', program)).toMatchObject({
    kind: 'compileError',
    diagnostics: [{ row: 3, message: expect.stringContaining('private') }],
  });
});

test.each([
  'static int main() {}',
  'inline int main() {}',
  'constexpr int main() {}',
  'const int main() {}',
  'inline int main(); int main() {}',
  'static int main(); int main() {}',
])('rejects an invalid entry point declaration: %s', (program) => {
  expect(executeProgram('cpp', program)).toMatchObject({ kind: 'compileError', diagnostics: [{ row: 0 }] });
});

test.each([String.raw`"\x100"`, String.raw`"\400"`, String.raw`'\x100'`, String.raw`'\400'`])(
  'rejects a numeric escape outside the character range in %s',
  (literal) => {
    const program = `int main() { auto value = ${literal}; }`;
    expect(executeProgram('cpp', program)).toMatchObject({
      kind: 'compileError',
      diagnostics: [{ row: 0, message: expect.stringContaining('文字の値の範囲') }],
    });
  }
);

test.each(['int n = 2;', 'WithDefault n;', 'WithDestructor n;', 'WithDefault n[2];'])(
  'rejects a switch label that bypasses initialization of %s',
  (declaration) => {
    const program = `struct WithDefault { int n = 1; };
struct WithDestructor { ~WithDestructor() {} };
int main() {
  switch (1) {
    case 0: ${declaration}
    case 1: break;
  }
}`;
    expect(executeProgram('cpp', program)).toMatchObject({
      kind: 'compileError',
      diagnostics: [{ row: 5, message: expect.stringContaining('飛び越えて') }],
    });
  }
);

test.each([
  ['std::accumulate(input, input + 2, 0, add)', 'int add(int& sum, int item) { return sum + item; }'],
  [
    'std::inner_product(input, input + 2, input, 0, add, multiply)',
    'int add(int& sum, int item) { return sum + item; }',
  ],
  [
    'std::inner_product(input, input + 2, input, 0, add, multiply)',
    'int add(int sum, int& item) { return sum + item; }',
  ],
  ['std::partial_sum(input, input + 2, output, add)', 'int add(int& sum, int item) { return sum + item; }'],
])('rejects a callback taking an rvalue by mutable reference in %s with %s', (call, callback) => {
  const program = `#include <numeric>
${callback}
int multiply(int left, int right) { return left * right; }
int main() { int input[] = {1, 2}, output[2] = {}; ${call}; }`;
  expect(executeProgram('cpp', program)).toMatchObject({ kind: 'compileError', diagnostics: [{ row: 3 }] });
});

test.each(['Base value;', 'Base values[1];'])(
  'a protected destructor cannot destroy a separate base-typed member: %s',
  (member) => {
    const program = `struct Base { protected: ~Base() {} };
struct Derived : Base { ${member} };
int main() { Derived object; }`;
    expect(executeProgram('cpp', program)).toMatchObject({ kind: 'compileError', diagnostics: [{ row: 2 }] });
  }
);

test.each(['Base value;', 'Base values[1];'])(
  'a protected constructor cannot construct a separate base-typed member: %s',
  (member) => {
    const program = `struct Base { protected: Base() {} };
struct Derived : Base { ${member} Derived() {} };
int main() { Derived object; }`;
    expect(executeProgram('cpp', program)).toMatchObject({ kind: 'compileError', diagnostics: [{ row: 1 }] });
  }
);

test.each(['Turtle', 'WithTurtle', 'WithCopy'])('assignment through a pair requires an assignable %s', (type) => {
  const program = `#include <utility>
struct WithTurtle { Turtle turtle; };
struct WithCopy { Turtle turtle; WithCopy() {} WithCopy(const WithCopy&) {} };
int main() {
  ${type} first, second;
  std::pair<${type}&, int> target(first, 1), source(second, 2);
  target = source;
}`;
  expect(executeProgram('cpp', program)).toMatchObject({
    kind: 'compileError',
    diagnostics: [{ row: 6, message: expect.stringContaining('代入演算子が削除') }],
  });
});

test.each(['private', 'protected'])('an array may not destroy an element with a %s destructor', (access) => {
  const program = `#include <array>
struct Item { Item(int) {} ${access}: ~Item() {} };
int main() { std::array<Item, 1> items{Item(7)}; }`;
  expect(executeProgram('cpp', program)).toMatchObject({
    kind: 'compileError',
    diagnostics: [{ row: 2, message: expect.stringContaining('デストラクタ') }],
  });
});

test.each([
  'std::pair<const int, int> a{1, 2}, b{3, 4}; a = b;',
  'std::map<int, int> m{{1, 2}, {3, 4}}; auto a = *m.begin(); auto b = a; a = b;',
  'std::pair<Item, int> a{{1}, 2}, b{{3}, 4}; a = b;',
])('a pair may not assign a nonassignable member: %s', (body) => {
  const program = `#include <map>
#include <utility>
struct Item { const int value; };
int main() { ${body} }`;
  expect(executeProgram('cpp', program)).toMatchObject({
    kind: 'compileError',
    diagnostics: [{ row: 3, message: expect.stringContaining('代入演算子が削除') }],
  });
});

test.each(['values.data();', 'bool& bit = values[0];', 'for (auto& bit : values) bit = false;'])(
  'vector<bool> does not expose bit addresses: %s',
  (body) => {
    const program = `#include <vector>
int main() { std::vector<bool> values{true}; ${body} }`;
    expect(executeProgram('cpp', program)).toMatchObject({ kind: 'compileError', diagnostics: [{ row: 1 }] });
  }
);

test.each(['time', 'log', 'index', 'random', 'floor', 'free', 'signal'])(
  'a C header function hides an untagged class name %s',
  (name) => {
    const program = `#include <cmath>
#include <csignal>
#include <cstdlib>
#include <cstring>
#include <ctime>
struct ${name} { int value; };
int main() { ${name} value; }`;
    expect(executeProgram('cpp', program)).toMatchObject({ kind: 'compileError', diagnostics: [{ row: 6 }] });
  }
);

test.each(['data', 'rank', 'empty', 'ref', 'hash', 'search', 'merge', 'byte', 'tuple', 'move', 'cin'])(
  'using namespace std makes an unqualified global named %s ambiguous',
  (name) => {
    const program = `#include <algorithm>
#include <iostream>
#include <string>
#include <vector>
using namespace std;
int ${name} = 1;
int main() { cout << ${name}; }`;
    expect(executeProgram('cpp', program)).toMatchObject({
      kind: 'compileError',
      diagnostics: [{ row: 6, message: expect.stringContaining('どちらを指すのか決まりません') }],
    });
  }
);

test('copy-list initialization rejects an explicit forwarding pair constructor', () => {
  const program = `#include <utility>
#include <vector>
int main() { std::pair<std::vector<int>, int> pair = {1, 2}; }`;
  expect(executeProgram('cpp', program)).toMatchObject({
    kind: 'compileError',
    diagnostics: [{ row: 2, message: expect.stringContaining('explicit') }],
  });
});

test.each([
  ['struct Holder { static int& value; };\nint& Holder::value;', 1],
  ['struct Holder { inline static int& value; };', 0],
])('a static reference definition requires an initializer', (source, row) => {
  expect(executeProgram('cpp', `${source}\nint main() {}`)).toMatchObject({
    kind: 'compileError',
    diagnostics: [{ row, message: expect.stringContaining('初期値') }],
  });
});

test.each([
  [
    'int count = 3;\nstruct Holder { inline static constexpr const int& value = count; };\nconstexpr int copied = Holder::value;\nint main() {}',
    2,
  ],
  ['int main() { const int& value = 3;\nconstexpr int copied = value; }', 1],
  [
    'const int count = 3;\nint main() { int calls = 0; const int& a = count; const int& b = (++calls, a);\nconstexpr int copied = b; }',
    2,
  ],
  [
    'const double rate = 1.5;\nstruct Holder { inline static const double& value = rate; };\nconstexpr double copied = Holder::value;\nint main() {}',
    2,
  ],
  ['const float rate = 1.5f;\nconst float& value = rate + 1.0f;\nconstexpr float copied = value;\nint main() {}', 2],
  ['int main() { const double rate = 1.5;\nconstexpr double copied = rate * 2; }', 1],
])('a reference must designate a readable constant for constexpr initialization', (source, row) => {
  expect(executeProgram('cpp', source)).toMatchObject({
    kind: 'compileError',
    diagnostics: [{ row, message: expect.stringContaining('定数式') }],
  });
});

test.each([
  ['for_each', 'void callback(bool&) {}', 'callback'],
  ['transform', 'int callback(bool&) { return 1; }', 'out, callback'],
])('std::%s rejects bool lvalue references for bit proxy callbacks', (name, callback, argumentsAfterRange) => {
  const program = `#include <algorithm>
#include <vector>
${callback}
int main() { std::vector<bool> bits{true}; int out[1]; std::${name}(bits.begin(), bits.end(), ${argumentsAfterRange}); }`;
  expect(executeProgram('cpp', program)).toMatchObject({
    kind: 'compileError',
    diagnostics: [{ row: 3, message: expect.stringContaining('std::vector<bool>::reference') }],
  });
});

test.each([
  ['reverse', 'v.begin(), v.end()'],
  ['rotate', 'v.begin(), v.begin() + 1, v.end()'],
  ['sort', 'v.begin(), v.end(), less'],
  ['stable_sort', 'v.begin(), v.end(), less'],
  ['shuffle', 'v.begin(), v.end(), std::mt19937()'],
  ['next_permutation', 'v.begin(), v.end(), less'],
])('std::%s requires definitions reached by element copies', (algorithm, args) => {
  const program = `#include <algorithm>
#include <random>
#include <vector>
struct Item { static int copies; int n = 0; Item() {} Item(const Item&) { ++copies; } };
bool less(const Item& a, const Item& b) { return a.n < b.n; }
int main() { std::vector<Item> v(3); std::${algorithm}(${args}); }`;
  expect(executeProgram('cpp', program)).toMatchObject({
    kind: 'compileError',
    diagnostics: [{ row: 3, message: expect.stringContaining('Item::copies') }],
  });
});

// Apple clang++ 21 (`-std=c++20`) rejects each program at the given row, counted from 0.
test.each([
  [
    'a private member of a class forward-declared as a struct',
    'struct C;\nclass C { int value; };\nint main() { C c; return c.value; }',
    2,
  ],
  [
    'a private base of a class forward-declared as a struct',
    'struct B {};\nstruct D;\nclass D : B {};\nint main() { D d; B& base = d; }',
    3,
  ],
  ['a private member of a base', 'struct B { private: int x = 1; };\nstruct D : B { int f() { return B::x; } };', 1],
  ['a private member function of a base', 'struct B { private: void g() {} };\nstruct D : B { void f() { g(); } };', 1],
  [
    'a member of a private base in a grandchild',
    'struct B { int x = 1; };\nstruct D : private B {};\nstruct E : D { int f() { return x; } };',
    2,
  ],
  [
    'a conversion to a protected base',
    'struct B {};\nstruct D : protected B {};\nint main() { D d;\n  B* p = &d; }',
    3,
  ],
  [
    'a protected member through a reference to the base',
    'struct B { protected: int p = 1; };\nstruct D : B { int f(B& b) { return b.p; } };',
    1,
  ],
  ['a private static member function', 'class A { static void f() {} };\nint main() {\n  A::f(); }', 2],
  ['a private copy constructor', 'class A { A(const A&) {} public: A() {} };\nint main() { A a;\n  A b = a; }', 2],
  ['a private destructor', 'class A { ~A() {} public: A() {} };\nint main() {\n  A a; }', 2],
  ['braced construction through a private constructor', 'class A { A(int) {} };\nint main() {\n  A a{1}; }', 2],
  [
    'an assignment to a class with a const member',
    'struct D { const int c; };\nint main() { D x{1}, y{2};\n  x = y; }',
    2,
  ],
  ['a default-initialized class with a const member', 'struct D { const int c; };\nint main() {\n  D d; }', 2],
  ['a const variable without an initializer', 'int main() {\n  const int x; }', 1],
  ['an auto array', 'int main() {\n  auto a[2] = {1, 2}; }', 1],
  ['an auto size operand', 'int main() {\n  return sizeof(auto); }', 1],
  ['an incomplete class size operand', 'struct A;\nint main() { return sizeof(A); }', 1],
  ['size_t with no headers', 'int main() {\n  size_t count = 0; }', 1],
  ['a qualified integer typedef with no headers', 'int main() {\n  std::uint32_t count = 0; }', 1],
  ['a used static member lacking a definition', 'struct A { static int n; };\nint main() {\n  return A::n; }', 2],
  ['an undefined constructor', 'struct A { A(); };\nint main() {\n  A a; }', 2],
  ['an undefined destructor', 'struct A { ~A(); };\nint main() {\n  A a; }', 2],
  [
    'a live inline destructor needing a definition',
    'void missing();\nstruct A { ~A() { missing(); } };\nint main() { A a; }',
    1,
  ],
  [
    'a live vtable needing a definition',
    'void missing();\nstruct A { virtual void f() { missing(); } };\nint main() { A a; }',
    1,
  ],
  ['a const constructor', 'struct A {\n  A() const; };', 1],
  [
    'a vector operation reaching an inline copy constructor',
    '#include <vector>\nvoid missing();\nstruct A { A() {} A(const A&) { missing(); } };\nint main() { std::vector<A> a(1); a.reserve(2); }',
    2,
  ],
  [
    'a vector operation reaching an inline element destructor',
    '#include <vector>\nvoid missing();\nstruct A { ~A() { missing(); } };\nint main() { delete new std::vector<A>(1); }',
    2,
  ],
  [
    'a pair constructor reaching an inline copy constructor',
    '#include <utility>\nvoid missing();\nstruct A { A() {} A(const A&) { missing(); } };\nint main() { A a; std::pair<A, int> p(a, 1); }',
    2,
  ],
  ['a qualified constructor declaration', 'struct A {\n  const A(); };', 1],
  ['a qualified constructor definition', 'struct A { A(); };\nconst A::A() {}\nint main() {}', 1],
  ['an incomplete thrown object', 'struct A;\nvoid f(A* p) { throw *p; }\nint main() {}', 1],
  ['an incomplete catch reference', 'struct A;\nint main() { try { throw 1; } catch (const A&) {} }', 1],
  ['a class missing a semicolon before a declaration', 'struct A {\n int x;\n}\nvoid f() {}\nint main() {}', 2],
  ['a missing semicolon before comments', 'struct A {\n int x;\n}\n// Line\n/* Block */\nint main() {}', 2],
  ['a missing semicolon after a string', '#include <string>\nint main() {\n std::string s = "abc"\n int x = 1;\n}', 2],
  ['a prefix operation missing its semicolon', 'int main() {\n int x = 0;\n ++x\n ++x;\n}', 2],
  ['a struct definition missing its semicolon', 'struct A {\n  int n;\n}\nint main() {}', 2],
  ['a postfix operation missing its semicolon', 'int main() {\n  int n = 0;\n  n++\n  n--;\n}', 2],
  ['an else without its if', 'int main() {\n  int n = 0;\n  else {}\n}', 2],
  ['a nonconstant constexpr variable', 'int f() { return 1; }\nint main() {\n  constexpr int n = f(); }', 2],
  ['a nonconstant constexpr static member', 'int f() { return 1; }\nstruct S {\n  static constexpr int n = f(); };', 2],
  [
    'a deduced callback that names an overload set',
    '#include <algorithm>\n#include <iostream>\n#include <string>\nint main() { std::string s = "a";\n  std::transform(s.begin(), s.end(), s.begin(), std::toupper); }',
    4,
  ],
  ['a named void parameter', 'void f(void x) {}\nint main() {}', 0],
  ['an inconsistent noexcept declaration', 'void f() noexcept;\nvoid f() {}\nint main() {}', 1],
  [
    'an override on a nonvirtual destructor',
    'struct Base { ~Base() {} };\nstruct Derived : Base { ~Derived() override {} };\nint main() {}',
    1,
  ],
  [
    'an implicit override of a final destructor',
    'struct Base { virtual ~Base() final {} };\nstruct Derived : Base {};\nint main() {}',
    1,
  ],
  [
    'narrowing in a braced base initializer',
    'struct Base { Base(int) {} };\nstruct Derived : Base { Derived() : Base{2.5} {} };\nint main() {}',
    1,
  ],
  [
    'narrowing in a braced delegated initializer',
    'struct Value { Value(int) {}\n  Value() : Value{2.5} {} };\nint main() {}',
    1,
  ],
  [
    'a throwing override of std::exception::what',
    '#include <exception>\nstruct Error : std::exception { const char* what() const override { return "error"; } };\nint main() {}',
    1,
  ],
  ['a default value for a mutable reference', 'void f(int& n = 1) {}\nint main() {}', 0],
  ['an incomplete array parameter element', 'void f(int cells[2][]) {}\nint main() {}', 0],
  ['an incomplete global array', 'int cells[];\nint main() {}', 0],
  [
    'a priority queue from an unmatched braced argument',
    '#include <queue>\nint main() { std::priority_queue<int> q({3, 1}); }',
    1,
  ],
  [
    'narrowing within a nested pair member list',
    '#include <utility>\nint main() { std::pair<int, int> p{{2.5}, 1}; }',
    1,
  ],
  ['a const object allocated without an initializer', 'int main() {\n  auto p = new const int; }', 1],
  ['an assignment to a const object allocated with new', 'int main() { auto p = new int const{7};\n  *p = 8; }', 1],
  ['vector emplacement without a position', '#include <vector>\nint main() { std::vector<int> v;\n  v.emplace(); }', 2],
  ['map try_emplace without a key', '#include <map>\nint main() { std::map<int, int> m;\n  m.try_emplace(); }', 2],
  [
    'try_emplace on std::multimap',
    '#include <map>\nint main() { std::multimap<int, int> m;\n  m.try_emplace(1, 2); }',
    2,
  ],
  [
    'an assignment to a const object allocated with an interleaved sized type',
    'int main() { auto p = new unsigned const int{7};\n  *p = 8; }',
    1,
  ],
  [
    'an assignment to a const pointer allocated with new',
    'int main() { auto p = new int* const{nullptr};\n  *p = nullptr; }',
    1,
  ],
  ['a case jump over an initializer', 'int main() { switch (0) { int n = 1;\n  case 0: return n; } }', 1],
  ['a redeclaration in the outermost for body', 'int main() { for (int i = 0; i < 1; i++) {\n  int i = 5; } }', 1],
  ['a redeclaration in the outermost range-for body', 'int main() { for (int i : {1, 2}) {\n  int i = 5; } }', 1],
  [
    'different deduced range-for list types',
    '#include <initializer_list>\nint main() { for (auto i : {1, 2L}) {} }',
    1,
  ],
  [
    'a using directive after leaving its block',
    '#include <iostream>\nint main() { { using namespace std; cout << 1; }\n  cout << 2; }',
    2,
  ],
  ['a duplicate base initializer', 'struct Base {};\nstruct Derived : Base {\n  Derived() : Base(), Base() {} };', 2],
  ['a catch-all before another handler', 'int main() { try { throw 1; }\n  catch (...) {} catch (int) {} }', 1],
  ['a void catch parameter', 'int main() { try { throw 1; }\n  catch (void) {} }', 1],
  [
    'sorting a const range',
    '#include <algorithm>\n#include <vector>\nint main() { const std::vector<int> v{2,1};\n  std::sort(v.begin(), v.end()); }',
    3,
  ],
  [
    'shuffling with a const engine',
    '#include <algorithm>\n#include <random>\nint main() { int a[] = {1, 2}; const std::mt19937 engine(9);\n  std::shuffle(a, a + 2, engine); }',
    3,
  ],
  [
    'copying to a const iterator',
    '#include <algorithm>\n#include <vector>\nint main() { std::vector<int> v{1}; int data[1] = {2};\n  std::copy(data, data + 1, v.cbegin()); }',
    3,
  ],
  [
    'assigning through a search of a const C string',
    "#include <cstring>\nint main() { const char word[] = \"abc\";\n  *std::strchr(word, 'b') = 'd'; }",
    2,
  ],
  ['an abstract class as a parameter type', 'struct A { virtual void h() = 0; };\nvoid g(A a) {}', 1],
  ['an int argument between double and bool', 'void f(double) {}\nvoid f(bool) {}\nint main() {\n  f(1); }', 3],
  ['a chained comparison', 'int main() { int a = 1;\n  bool b = 0 < a < 2; }', 1],
  ['sizeof of void', 'int main() {\n  int n = sizeof(void); }', 1],
  ['auto deduced as different types', 'int main() {\n  auto x = 1, y = 2.0; }', 1],
  [
    'an override of what() without noexcept',
    '#include <exception>\nstruct E : std::exception {\n  const char* what() const override { return "e"; } };',
    2,
  ],
  [
    'a qualified call of an undefined pure virtual function',
    'struct A { virtual void f() = 0; };\nstruct B : A { void f() override {\n  A::f(); } };\nint main() { B b; b.f(); }',
    2,
  ],
  [
    'a list iterator plus an integer',
    '#include <list>\nint main() { std::list<int> l{1};\n  auto it = l.begin() + 1; }',
    2,
  ],
  [
    'list iterators compared with <',
    '#include <list>\nint main() { std::list<int> l;\n  bool b = l.begin() < l.end(); }',
    2,
  ],
  ['+= on a list iterator', '#include <list>\nint main() { std::list<int> l{1}; auto it = l.begin();\n  it += 1; }', 2],
  [
    'std::sort of a list',
    '#include <list>\n#include <algorithm>\nint main() { std::list<int> l;\n  std::sort(l.begin(), l.end()); }',
    3,
  ],
  [
    'std::shuffle of a list',
    '#include <list>\n#include <algorithm>\n#include <random>\nint main() { std::list<int> l; std::mt19937 g;\n  std::shuffle(l.begin(), l.end(), g); }',
    4,
  ],
  [
    '-- on an unordered_set iterator',
    '#include <unordered_set>\nint main() { std::unordered_set<int> s{1}; auto it = s.end();\n  --it; }',
    2,
  ],
  [
    'std::prev of an unordered_set iterator',
    '#include <unordered_set>\n#include <iterator>\nint main() { std::unordered_set<int> s{1};\n  std::prev(s.end()); }',
    3,
  ],
  [
    'resize of a vector of a class without a default constructor',
    '#include <vector>\nstruct P { P(int) {} };\nint main() { std::vector<P> v;\n  v.resize(3); }',
    3,
  ],
  [
    'a vector of n objects of a class without a default constructor',
    '#include <vector>\nstruct P { P(int) {} };\nint main() {\n  std::vector<P> v(3); }',
    3,
  ],
  [
    '[] of a map whose mapped type has no default constructor',
    '#include <map>\nstruct P { P(int) {} };\nint main() { std::map<int, P> m;\n  m[1]; }',
    3,
  ],
  [
    'list::remove of a class without ==',
    '#include <list>\nstruct P { int x; };\nint main() { std::list<P> l;\n  l.remove(P{1}); }',
    3,
  ],
  [
    'set::insert of a class without <',
    '#include <set>\nstruct P { int x; };\nint main() { std::set<P> s;\n  s.insert(P{1}); }',
    3,
  ],
  ['a global variable named index after <iostream>', '#include <iostream>\nint index = 3;', 1],
  [
    'a global function with div parameters and the wrong return type',
    '#include <cstdlib>\nint div(int a, int b) { return a / b; }',
    1,
  ],
  ['std::cout with only <initializer_list>', '#include <initializer_list>\nint main() { std::cout << 7; }', 1],
  ['std::map with only <cassert>', '#include <cassert>\nint main() { std::map<int, int> data; }', 1],
  ['emplace on a const map', '#include <map>\nint main() { const std::map<int, int> m; m.emplace(1, 2); }', 1],
  [
    'try_emplace on a const unordered_map',
    '#include <unordered_map>\nint main() { const std::unordered_map<int, int> m; m.try_emplace(1, 2); }',
    1,
  ],
  ['a call of a const random engine', '#include <random>\nint main() { const std::mt19937 engine; engine(); }', 1],
  [
    'a distribution called with a const engine',
    '#include <random>\nint main() { const std::mt19937 engine; std::uniform_int_distribution<int> draw; draw(engine); }',
    1,
  ],
  [
    'a call of a const distribution',
    '#include <random>\nint main() { std::mt19937 engine; const std::uniform_int_distribution<int> draw; draw(engine); }',
    1,
  ],
  [
    'a floating-point constant in a std::array bound',
    '#include <array>\nconstexpr double length = 2;\nint main() { std::array<int, length> values; }',
    2,
  ],
  ['a negative std::array bound', '#include <array>\nint main() { std::array<int, -1> values; }', 1],
  ['a non-type argument in a std::vector element type', '#include <vector>\nint main() { std::vector<2> values; }', 1],
  ['a global variable named malloc after a transitive C header', '#include <vector>\nint malloc = 3;', 1],
  ['a global variable named scanf after <cstdio>', '#include <cstdio>\nint scanf = 3;', 1],
  [
    'a new abs overload that duplicates a using-declaration',
    '#include <iostream>\ndouble abs(double value) { return value; }',
    1,
  ],
  ['a surrogate Unicode string escape', String.raw`int main() { const char* s = "\uD800"; }`, 0],
  ['a Unicode string escape beyond the last code point', String.raw`int main() { const char* s = "\U00110000"; }`, 0],
  ['a partially written Unicode string escape', String.raw`int main() { const char* s = "\u123"; }`, 0],
  ['a local variable using a macro from <cmath>', '#include <cmath>\nint main() { double M_PI = 3; }', 1],
  ['a parameter using a macro from <cstdio>', '#include <cstdio>\nvoid report(int EOF) {}', 1],
  ['a global variable using a transitive macro from <iostream>', '#include <iostream>\nint RAND_MAX = 3;', 1],
  [
    'a definition that redefines the SDK toupper function',
    '#include <iostream>\nint toupper(int value) { return value; }',
    1,
  ],
  [
    'narrowing in the selected vector initializer-list overload',
    '#include <vector>\nint main() { std::vector<unsigned char> values{300}; }',
    1,
  ],
  [
    'nested narrowing in a vector initializer list',
    '#include <vector>\nint main() { std::vector<std::vector<unsigned char>> values{{300}}; }',
    1,
  ],
  ['std::sqrt with only <cstdio>', '#include <cstdio>\nint main() {\n  double x = std::sqrt(2.0); }', 2],
  ['std::abs with only <cstdio>', '#include <cstdio>\nint main() {\n  int x = std::abs(-2); }', 2],
  ['std::size without a header', 'int main() { int a[3] = {}; return std::size(a); }', 0],
  ['std::ostream without a header', 'int main() { std::ostream* p = nullptr; }', 0],
  [
    'fill with an element type that has a deleted assignment operator',
    '#include <algorithm>\nstruct X { const int n; };\nint main() { X a[] = {{1}}; std::fill(a, a + 1, X{2}); }',
    2,
  ],
  [
    'array fill with a deleted element assignment',
    '#include <array>\nstruct X { const int n; };\nint main() { std::array<X, 1> a{{{1}}}; a.fill(X{2}); }',
    2,
  ],
  [
    'min comparator that requires a mutable reference',
    '#include <algorithm>\nbool compare(int& a, int& b) { return a < b; }\nint main() { int a=1, b=2; std::min(a, b, compare); }',
    2,
  ],
  [
    'initializer-list max comparator that requires a mutable reference',
    '#include <algorithm>\nbool compare(int& a, int& b) { return a < b; }\nint main() { std::max({1, 2}, compare); }',
    2,
  ],
  ['array fill with const elements', '#include <array>\nint main() { std::array<const int, 1> a{1}; a.fill(2); }', 1],
  [
    'empty array fill with a const element type',
    '#include <array>\nint main() { std::array<const int, 0> a{}; a.fill(2); }',
    1,
  ],
  [
    'remove_if with an element type that has a deleted assignment operator',
    '#include <algorithm>\nstruct X { const int n; };\nbool keep(const X&) { return true; }\nint main() { X a[] = {{1}}; std::remove_if(a, a + 1, keep); }',
    3,
  ],
  [
    'library copy of a private copy constructor from a member that could call it directly',
    '#include <vector>\nclass X { X(const X&) {} public: X() {} void store() { std::vector<X> v; v.push_back(*this); } };',
    1,
  ],
  [
    'copy from a const object with only a mutable reference copy constructor',
    'struct X { X() {} X(X&) {} };\nint main() { const X a; X b = a; }',
    1,
  ],
  [
    'implicit copy with an inaccessible base copy constructor',
    'class Base { Base(const Base&) {} public: Base() {} };\nstruct Child : Base {};\nint main() { Child a; Child b = a; }',
    2,
  ],
  [
    'a prvalue argument with an inaccessible destructor',
    'class X { ~X() {} public: X() {} };\nvoid f(X) {}\nint main() { f(X()); }',
    2,
  ],
  [
    'different iterator types in a single deduced range',
    '#include <algorithm>\n#include <vector>\nint main() { std::vector<int> v{1, 2}; std::sort(v.begin(), v.cend()); }',
    2,
  ],
  [
    'different iterator types in a sequence range constructor',
    '#include <vector>\nint main() { std::vector<int> v{1, 2}; std::vector<int> w(v.begin(), v.cend()); }',
    1,
  ],
  [
    'a static_cast to an inaccessible base',
    'struct Base {}; struct Derived : private Base {};\nint main() { Derived value; auto p = static_cast<Base*>(&value); }',
    1,
  ],
  [
    'comparing class pointers through an inaccessible base',
    'struct Base {}; struct Derived : private Base {};\nint main() { Derived value; Base* p = nullptr; return p == &value; }',
    1,
  ],
  ['a constructor delegation cycle', 'struct X { X() : X(1) {}\n X(int) : X() {} };', 1],
  [
    'adding const in a covariant virtual return',
    'struct Base { virtual Base* get(); };\nstruct Derived : Base { const Derived* get() override; };',
    1,
  ],
  ['incrementing void pointers', 'int main() { void* p = nullptr; ++p; }', 0],
  [
    'partial specializations neither of which is more specialized',
    'template <class A, class B> struct P {};\ntemplate <class T> struct P<T, T> {};\ntemplate <class T> struct P<T, int> {};\nint main() { P<int, int> p; }',
    3,
  ],
  [
    'two implicit class conversion directions in a conditional expression',
    'struct B; struct A { A() {} A(const B&) {} };\nstruct B { B() {} B(const A&) {} };\nint main() { auto value = true ? A() : B(); }',
    2,
  ],
  ['a floating-point case label', 'int main() { switch (1) { case 1.5: return 0; } }', 0],
  ['an out-of-range case label', 'int main() { switch (1) { case 4294967295ULL: return 0; } }', 0],
  ['a non-const reference to a temporary member', 'struct X { int n = 1; };\nint main() { int& r = X{}.n; }', 1],
  [
    'a non-const reference to an element in a temporary array member',
    'struct X { int values[1][1] = {{1}}; };\nint main() { int& r = X{}.values[0][0]; }',
    1,
  ],
  [
    'a non-const reference to a conditional temporary member',
    'struct X { int value = 1; };\nint main() { int& r = true ? X{}.value : X{}.value; }',
    1,
  ],
  ['NULL without a declaring header', 'int main() { int* p = NULL; }', 0],
  ['copy-initialization of bool from nullptr', 'int main() { bool flag = nullptr; }', 0],
  ['copy-list-initialization of bool from nullptr', 'int main() { bool flag = {nullptr}; }', 0],
  [
    'constant bool initialization with a call returning nullptr',
    '#include <cstddef>\nstd::nullptr_t value() { return nullptr; }\nint main() { constexpr bool flag(value()); }',
    2,
  ],
  [
    'constant pointer initialization with a call returning nullptr',
    '#include <cstddef>\nstd::nullptr_t value() { return nullptr; }\nconstexpr int* pointer = value();',
    2,
  ],
  [
    'constexpr nullptr variable initialized by a nonconstant call',
    '#include <cstddef>\nstd::nullptr_t value() { return nullptr; }\nconstexpr std::nullptr_t pointer = value();',
    2,
  ],
  [
    'passing nullptr to a vector Boolean push operation',
    '#include <vector>\nint main() { std::vector<bool> values; values.push_back(nullptr); }',
    1,
  ],
  ...[
    ['vector', 'std::vector<bool> values(source, source + 1);'],
    ['vector', 'std::vector<bool> values; values.assign(source, source + 1);'],
    ['vector', 'std::vector<bool> values; values.insert(values.begin(), source, source + 1);'],
    ['deque', 'std::deque<bool> values; values.assign(source, source + 1);'],
    ['deque', 'std::deque<bool> values; values.insert(values.begin(), source, source + 1);'],
    ['list', 'std::list<bool> values; values.assign(source, source + 1);'],
  ].map(([header, use]): [string, string, number] => [
    `assigning a nullptr range to Boolean storage with ${use}`,
    `#include <cstddef>\n#include <${header}>\nint main() { std::nullptr_t source[]{nullptr}; ${use} }`,
    2,
  ]),
  ['a default member initializer copy-initializing bool from nullptr', 'struct Flag { bool value = {nullptr}; };', 0],
  [
    'an empty aggregate missing explicit braces in a deduced array',
    'struct E {};\nint main() { E entries[] = {1}; }',
    1,
  ],
  [
    'an empty aggregate member missing braces in a deduced array',
    'struct E {}; struct Item { E empty; int value; };\nint main() { Item entries[] = {1}; }',
    1,
  ],
  [
    'const default-initialization of an object with an uninitialized nested field',
    'struct Inner { int value; }; struct Outer { Inner inner; };\nint main() { const Outer value; }',
    1,
  ],
  [
    'a using-declaration conflicting with a local variable',
    '#include <iostream>\nint main() { int cout = 1; using std::cout; }',
    1,
  ],
  [
    'a using-declaration conflicting with a function of the same signature',
    '#include <string>\nstd::string to_string(int value) { return "x"; }\nusing std::to_string;',
    2,
  ],
  [
    'a function declaration conflicting with an already imported signature',
    '#include <string>\nusing std::to_string;\nstd::string to_string(int value);',
    2,
  ],
  [
    'insertion and extraction on a const stream',
    '#include <sstream>\nint main() { const std::ostringstream s; s << 42; }',
    1,
  ],
  ['a static local variable of type void', 'int main() { static void v; }', 0],
  ['excess initializers for a multidimensional allocation', 'int main() { new int[1][2]{1, 2, 3}; }', 0],
  [
    'std::array copying a const source with a mutable-only element copy constructor',
    '#include <array>\nstruct X { X() {} X(X&) {} };\nint main() { const std::array<X, 1> source; auto copy = source; }',
    2,
  ],
  [
    'evaluated parameter shadowing a global in a function default',
    'int n = 5;\nvoid f(int n, int step = n) {}\nint main() { f(1); }',
    1,
  ],
  [
    'evaluated parameter shadowing a static member in a constructor default',
    'struct X { inline static int n = 5;\nX(int n, int step = n) {} };\nint main() { X x(1); }',
    1,
  ],
  [
    'adding the same default argument in a second declaration',
    'int f(int value = 1);\nint f(int value = 2);\nint main() {}',
    1,
  ],
  [
    'adding a default that turns an out-of-class definition into a default constructor',
    'struct X { X(int); };\nX::X(int value = 2) {}\nint main() {}',
    1,
  ],
  [
    'inaccessible data member in an unevaluated operand',
    'class X { int size; };\nint main() { return sizeof(X::size); }',
    1,
  ],
  [
    'pointer overloads with competing qualification conversions',
    'void f(int* const*, const int* const*);\nvoid f(const int* const*, int* const*);\nint main() { int value; int* p = &value; f(&p, &p); }',
    2,
  ],
  [
    'vector erase requiring deleted element assignment',
    '#include <vector>\nstruct X { const int n; };\nint main() { std::vector<X> v{{1}, {2}}; v.erase(v.begin()); }',
    2,
  ],
  [
    'vector copy assignment requiring deleted element assignment',
    '#include <vector>\nstruct X { const int n; };\nint main() { std::vector<X> a{{1}}, b{{2}}; a = b; }',
    2,
  ],
  [
    'map insert_or_assign requiring deleted mapped assignment',
    '#include <map>\nstruct X { const int n; };\nint main() { std::map<int, X> m; m.insert_or_assign(1, X{2}); }',
    2,
  ],
  [
    'map insertion invoking a private mapped copy constructor',
    '#include <map>\nclass X { X(const X&) {} public: X() {} };\nint main() { std::pair<const int, X> p; std::map<int, X> m; m.insert(p); }',
    2,
  ],
  [
    'unordered map insertion invoking a private mapped copy constructor',
    '#include <unordered_map>\nclass X { X(const X&) {} public: X() {} };\nint main() { std::pair<const int, X> p; std::unordered_map<int, X> m; m.insert(p); }',
    2,
  ],
  [
    'returning a named local with a deleted copy constructor',
    'class Base { Base(const Base&) {} public: Base() {} };\nstruct Derived : Base {};\nDerived make() { Derived value; return value; }',
    2,
  ],
  [
    'default arguments on a function passed to for_each',
    '#include <algorithm>\nvoid emit(int, int = 9) {}\nint main() { int values[] = {1}; std::for_each(values, values + 1, emit); }',
    2,
  ],
  [
    'private copying for an algorithm callback initiated inside the element class',
    '#include <algorithm>\nclass X; void f(X);\nclass X { X(const X&) {} public: X() {} void run() { X a[1]; std::for_each(a, a + 1, f); } };\nvoid f(X) {}',
    2,
  ],
  [
    'private allocator construction initiated inside the element class',
    '#include <vector>\nclass X { X(int) {} public: void run() { std::vector<X> values; values.emplace_back(2); } };',
    1,
  ],
  [
    'default arguments on a function passed to transform',
    '#include <algorithm>\nint twice(int x, int scale = 2) { return x * scale; }\nint main() { int a[] = {1}, b[1]; std::transform(a, a + 1, b, twice); }',
    2,
  ],
  [
    'a void-returning function used as a predicate',
    '#include <algorithm>\nvoid pred(int) {}\nint main() { int values[] = {1}; return std::count_if(values, values + 1, pred); }',
    2,
  ],
  [
    'a hidden class in the leading return type of an out-of-class member',
    '#include <ctime>\nstruct time { time next() const; };\ntime time::next() const { return time{}; }',
    2,
  ],
  ["a return in a constructor's function-try-block handler", 'struct A { A() try {} catch (int) {\n  return; } };', 1],
])('the interpreter rejects %s', (_, program, row) => {
  const execution = executeProgram('cpp', program.includes('int main') ? program : `${program}\nint main() {}`);
  expect(execution).toMatchObject({ kind: 'compileError', diagnostics: [{ row }] });
});

test('the interpreter rejects a goto past an initialization', () => {
  expect(executeProgram('cpp', 'int main() {\n  goto L;\n  int x = 5;\nL: return x;\n}')).toMatchObject({
    kind: 'compileError',
    diagnostics: [{ row: 1, message: 'goto でラベル L へ移ると、変数（int x = 5;）の初期化を飛び越えます。' }],
  });
});

test('the interpreter rejects a goto to a missing label', () => {
  expect(executeProgram('cpp', 'int main() {\n  goto nowhere;\n}')).toMatchObject({
    kind: 'compileError',
    diagnostics: [{ row: 1, message: 'ラベル nowhere はありません。' }],
  });
});

test.each([
  'std::ios* p = &std::cout; static_cast<std::ostream*>(p);',
  'std::ios_base* p = &std::cout; static_cast<std::ostream*>(p);',
  'std::stringstream s; std::ios& r = s; static_cast<std::stringstream&>(r);',
  'std::ios* p = &std::cout; (std::ostream*)p;',
])('rejects a stream downcast through the virtual base std::ios in %s', (body) => {
  const program = `#include <iostream>
#include <sstream>
int main() { ${body} }`;
  expect(executeProgram('cpp', program)).toMatchObject({
    kind: 'compileError',
    diagnostics: [{ row: 2, message: expect.stringContaining('仮想基底クラス std::ios') }],
  });
});

test.each([
  ['class E { ~E() {} public: E() {} }; int main() { throw E(); }', 'のデストラクタは private なので'],
  ['struct E { ~E(); }; int main() { try { throw E(); } catch (...) {} }', 'は宣言だけで、定義（本体）がありません'],
])('requires the destructor of a thrown exception object in %s', (program, message) => {
  expect(executeProgram('cpp', program)).toMatchObject({
    kind: 'compileError',
    diagnostics: [{ row: 0, message: expect.stringContaining(message) }],
  });
});

test.each(['0', 'text'])('rejects a non-callable std::unique predicate %s', (predicate) => {
  const program = `#include <algorithm>
#include <string>
int main() {
  int values[3] = {1, 1, 2};
  std::string text;
  std::unique(values, values + 3, ${predicate});
}`;
  expect(executeProgram('cpp', program)).toMatchObject({
    kind: 'compileError',
    diagnostics: [{ row: 5, message: expect.stringContaining('関数 unique に') }],
  });
});

test.each(['S& r = s; static int a[r.N];', 'S* p = &s; static int a[p->N];'])(
  'rejects a static constant named through a non-constant object expression in %s',
  (body) => {
    const program = `struct S { static const int N = 3; };
int main() { S s; ${body} }`;
    expect(executeProgram('cpp', program)).toMatchObject({
      kind: 'compileError',
      diagnostics: [{ row: 1, message: expect.stringContaining('可変長配列') }],
    });
  }
);

test.each([
  ['int main() { void* p = new void[3]; }', 'void のオブジェクトは new で作れません'],
  ['struct X; int main() { X* p = new X[0]{}; }', 'クラス X はまだ定義されていません'],
  ['struct X { virtual void f() = 0; }; int main() { X* p = new X[0]{}; }', 'X は抽象クラス'],
  ['struct X { X() {} private: ~X() {} }; int main() { X* p = new X[2]; }', 'X のデストラクタは private'],
  ['struct X { X(int) {} }; int main() { X* p = new X[0]; }', 'X のコンストラクタ に、引数（）に合うものがありません'],
  [
    'struct X { X(int) {} }; int main() { X* p = new X[0](); }',
    'X のコンストラクタ に、引数（）に合うものがありません',
  ],
])('rejects the array new expression in %s', (program, message) => {
  expect(executeProgram('cpp', program)).toMatchObject({
    kind: 'compileError',
    diagnostics: [{ row: 0, message: expect.stringContaining(message) }],
  });
});

test('accepts a braced zero-length array new of a class without a default constructor', () => {
  const program = `struct X { X(int) {} };
int main() { X* p = new X[0]{}; delete[] p; }`;
  expect(executeProgram('cpp', program)).toMatchObject({ kind: 'executed', uncaughtException: undefined });
});

test.each(['make()', '(std::cout << "x", std::plus<>{})'])(
  'rejects a constexpr functor call whose callable %s is not a constant expression',
  (callable) => {
    const program = `#include <functional>
#include <iostream>
std::plus<> make() { std::cout << "called"; return {}; }
int main() { constexpr int n = ${callable}(1, 2); }`;
    expect(executeProgram('cpp', program)).toMatchObject({
      kind: 'compileError',
      diagnostics: [{ row: 3, message: expect.stringContaining('定数式') }],
    });
  }
);

test.each([
  ['S a[2];', 'a[5].N'],
  ['S a[2];', 'a[-1].N'],
  ['static S a[2];', 'a[5].N'],
  ['static S a[2];', 'a[-1].N'],
  ['S a[2][2];', 'a[2][0].N'],
  ['S a[2][2];', '0[a[2]].N'],
  ['static S a[2][2];', 'a[2][1].N'],
])('rejects a static constant named through out-of-bounds element of %s %s', (declaration, bound) => {
  const program = `struct S { static const int N = 3; };
int main() { ${declaration} static int b[${bound}]; }`;
  expect(executeProgram('cpp', program)).toMatchObject({
    kind: 'compileError',
    diagnostics: [{ row: 1, message: expect.stringContaining('可変長配列') }],
  });
});

test.each([
  '1.0 / 0.0',
  '0.0 / 0.0',
  'std::numeric_limits<double>::infinity() - std::numeric_limits<double>::infinity()',
  'std::numeric_limits<double>::quiet_NaN() + 1.0',
])('rejects the invalid floating operation %s in a constexpr initializer', (value) => {
  const program = `#include <limits>
int main() { constexpr double x = ${value}; }`;
  expect(executeProgram('cpp', program)).toMatchObject({
    kind: 'compileError',
    diagnostics: [{ row: 1, message: expect.stringContaining('定数式') }],
  });
});

test.each(['new X[0]{}', 'new X[0]', 'new X[0]()', 'new X[2]{}'])(
  'accepts %s for a class whose destructor is declared but not defined',
  (allocation) => {
    const program = `#include <iostream>
struct X { ~X(); };
int main() { ${allocation}; std::cout << "accepted"; }`;
    expect(executeProgram('cpp', program)).toMatchObject({ kind: 'executed', stdout: 'accepted' });
  }
);

test.each([
  'int a[3]{}; auto& r = a; constexpr auto n = std::size(r);',
  'std::array<int, 3> a{}; std::array<int, 3>& r = a; constexpr auto n = r.size();',
  'constexpr auto n = std::array<int, 3>{f()}.size();',
])('rejects a constant size queried through a reference or a runtime temporary in %s', (body) => {
  const program = `#include <array>
#include <iterator>
int f() { return 1; } int main() { ${body} }`;
  expect(executeProgram('cpp', program)).toMatchObject({
    kind: 'compileError',
    diagnostics: [{ row: 2, message: expect.stringContaining('定数式') }],
  });
});

test.each([
  'unsigned char b[] = {120, 0}; s + b;',
  'signed char b[] = {120, 0}; s + b;',
  'unsigned char b[] = {104, 0}; s == b;',
])('rejects a std::string text operand of another character type in %s', (body) => {
  const program = `#include <string>
int main() { std::string s = "hi"; ${body} }`;
  expect(executeProgram('cpp', program)).toMatchObject({
    kind: 'compileError',
    diagnostics: [{ row: 1, message: expect.stringContaining('std::string と') }],
  });
});

test.each(['S{}.N', 'std::array<S, 1>{}.size()', 'std::size(std::array<S, 1>{})'])(
  'rejects a constexpr query on a temporary with a user destructor in %s',
  (query) => {
    const program = `#include <array>
#include <iterator>
struct S { static const int N = 3; ~S() {} };
int main() { constexpr auto n = ${query}; }`;
    expect(executeProgram('cpp', program)).toMatchObject({
      kind: 'compileError',
      diagnostics: [{ row: 3, message: expect.stringContaining('定数式') }],
    });
  }
);

test.each(['if (f) {}', 'while (f) {}', 'if (!f) {}', 'bool b = f;', 'int x = f + 1;'])(
  'asks to call a function named without parentheses in %s',
  (body) => {
    const program = `int f() { return 0; }
int main() { ${body} }`;
    expect(executeProgram('cpp', program)).toMatchObject({
      kind: 'compileError',
      diagnostics: [{ row: 1, message: '関数 f の後に (...) を書いて呼び出してください。' }],
    });
  }
);

test.each(['take(f);', 'std::vector<int> v; v.push_back(f);', 'Turtle t(f, 0);'])(
  'names a function passed without parentheses as an argument in %s',
  (body) => {
    const program = `#include <vector>
int f() { return 0; }
void take(int) {}
int main() { ${body} }`;
    expect(executeProgram('cpp', program)).toMatchObject({
      kind: 'compileError',
      diagnostics: [{ row: 3, message: expect.stringContaining('関数 f') }],
    });
  }
);

test.each(['#if __has_include(<optional>\n#endif', '#if __has_include\n#endif'])(
  'a malformed __has_include is a compile error, not an endless loop: %s',
  (directive) => {
    expect(executeProgram('cpp', `${directive}\nint main() {}`)).toMatchObject({ kind: 'compileError' });
  }
);

test.each([
  '#if __cpp_lib_ranges >= 201911L\n#endif',
  '#ifdef __cpp_lib_format\n#endif',
  '#if defined(__SIZEOF_INT128__)\n#endif',
  '#ifdef __GNUG__\n#endif',
  '#if __clang_major__ >= 15\n#endif',
])('rejects a predefined macro whose value the interpreter does not know: %s', (directive) => {
  expect(executeProgram('cpp', `${directive}\nint main() {}`)).toMatchObject({
    kind: 'compileError',
    diagnostics: [{ row: 0, message: expect.stringContaining('この採点環境では使えません。') }],
  });
});

test('rejects a library literal suffix without a using-directive that makes it visible', () => {
  expect(executeProgram('cpp', '#include <string>\nint main() { auto s = "abc"s; }')).toMatchObject({
    kind: 'compileError',
    diagnostics: [{ row: 1, message: expect.stringContaining('operator""s は宣言されていません') }],
  });
});

test.each(["'a's", "'a'sv"])('rejects the library string suffix on the char literal %s', (literal) => {
  const program = `#include <string>\nusing namespace std::literals;\nint main() { auto s = ${literal}; }`;
  expect(executeProgram('cpp', program)).toMatchObject({
    kind: 'compileError',
    diagnostics: [{ row: 2, message: expect.stringContaining('リテラルの接尾辞') }],
  });
});

test.each([
  ['template <int N> constexpr int f = N + f<N - 1>;', 'f<3>'],
  ['template <int N> struct S { static constexpr int v = N + S<N - 1>::v; };', 'S<3>::v'],
])('rejects a template recursion without an end in %s', (declaration, use) => {
  expect(executeProgram('cpp', `${declaration}\nint main() { return ${use}; }`)).toMatchObject({
    kind: 'compileError',
    diagnostics: [{ row: 0, message: expect.stringContaining('実体化が深すぎます') }],
  });
});

test.each([
  ['template <class T> clas Box { T v; };', '関数の定義には'],
  ['template <class T> clss Box;', 'clss は宣言されていません'],
])('rejects a misspelled class key after a template head in %s', (declaration, message) => {
  expect(executeProgram('cpp', `${declaration}\nint main() {}`)).toMatchObject({
    kind: 'compileError',
    diagnostics: [{ row: 0, message: expect.stringContaining(message) }],
  });
});

test.each([
  ['int f() { return 1; }', 'f()', '関数 f の呼び出しに合うものが複数あり'],
  ['int x = 1;', 'x', 'x が、a::x と b::x のどちらを指すのか決まりません'],
])('rejects a name that two nominated namespaces declare: %s', (declaration, use, message) => {
  const program = `namespace a { ${declaration} }
namespace b { ${declaration.replace('1', '2')} }
using namespace a; using namespace b;
int main() { return ${use}; }`;
  expect(executeProgram('cpp', program)).toMatchObject({
    kind: 'compileError',
    diagnostics: [{ row: 3, message: expect.stringContaining(message) }],
  });
});

test.each(['sizeof(s.b)', 'sizeof s.b'])('rejects a bit-field operand of %s', (operand) => {
  const program = `struct S { int a : 3; int b : 5; };
int main() { S s{}; return ${operand}; }`;
  expect(executeProgram('cpp', program)).toMatchObject({
    kind: 'compileError',
    diagnostics: [{ row: 1, message: expect.stringContaining('ビットフィールドには sizeof を使えません') }],
  });
});

test('reports an unclosed macro call in a preprocessing condition', () => {
  const program = `#define ENABLED(x) x
#if ENABLED(1
#endif
int main() {}`;
  expect(executeProgram('cpp', program)).toMatchObject({
    kind: 'compileError',
    diagnostics: [{ row: 1, message: expect.stringContaining('マクロ ENABLED の呼び出しに ) がありません') }],
  });
});

test('rejects an undefined macro written as a declaration specifier', () => {
  expect(executeProgram('cpp', 'EXPORTX int f() { return 1; }\nint main() { return f(); }')).toMatchObject({
    kind: 'compileError',
    diagnostics: [{ row: 0, message: expect.stringContaining('EXPORTX は宣言されていません') }],
  });
});

test.each(['std::string', 'std::vector<char>'])(
  'rejects a range constructor of %s with an iterator class lacking == and postfix ++',
  (container) => {
    const program = `#include <string>
#include <vector>
struct CharIt { using value_type = char; using difference_type = long; const char* p; char operator*() const { return *p; } CharIt& operator++() { ++p; return *this; } bool operator!=(const CharIt& o) const { return p != o.p; } };
int main() { const char* text = "hello"; ${container} a(CharIt{text}, CharIt{text + 2}); }`;
    expect(executeProgram('cpp', program)).toMatchObject({
      kind: 'compileError',
      diagnostics: [{ row: 3, message: expect.stringContaining('に合うものがありません') }],
    });
  }
);

test.each(['std::string', 'std::vector<char>'])(
  'rejects a range constructor of %s with an iterator class std::iterator_traits cannot read',
  (container) => {
    const program = `#include <string>
#include <vector>
struct CharIt { const char* p; char operator*() const { return *p; } CharIt& operator++() { ++p; return *this; } bool operator!=(const CharIt& o) const { return p != o.p; } };
int main() { const char* text = "hello"; ${container} a(CharIt{text}, CharIt{text + 3}); }`;
    expect(executeProgram('cpp', program)).toMatchObject({
      kind: 'compileError',
      diagnostics: [{ row: 3, message: expect.stringContaining('に合うものがありません') }],
    });
  }
);

test.each(['P(const P&) = default;', 'P(P&&) = default;'])(
  'rejects brace initialization from members of a class declaring only %s',
  (constructor) => {
    const program = `struct P { int x; ${constructor} };
int main() { P p{1}; }`;
    expect(executeProgram('cpp', program)).toMatchObject({
      kind: 'compileError',
      diagnostics: [
        { row: 1, message: expect.stringContaining('P のコンストラクタ に、引数（int）に合うものがありません') },
      ],
    });
  }
);

test.each(['s', 'S()'])("rejects binding an rvalue reference to a conversion function's lvalue from %s", (source) => {
  const program = `struct S { double v = 1.5; operator double&() { return v; } };
int main() { S s; double&& d = ${source}; }`;
  expect(executeProgram('cpp', program)).toMatchObject({
    kind: 'compileError',
    diagnostics: [{ row: 1, message: expect.stringContaining('S を double && には変換できません') }],
  });
});

test.each([
  'template <> void f<int>(int x, int y, int z) {}',
  'template <> void f<int>(double x) {}',
  'template <> void f(int* x, int y) {}',
  'template <> void f<int, double>(int x) {}',
])('rejects an explicit specialization that matches no template: %s', (specialization) => {
  const program = `template <class T> void f(T x) {}
${specialization}
int main() { f(1); }`;
  expect(executeProgram('cpp', program)).toMatchObject({
    kind: 'compileError',
    diagnostics: [{ row: 1, message: expect.stringContaining('明示的特殊化に合う関数テンプレート f がありません') }],
  });
});

test.each([
  ['virtual void f() {}', '戻り値の型が、上書きする B::f と違います'],
  ['virtual int f() noexcept { return 0; }', 'B::f は noexcept なので'],
  ['virtual int f() final { return 0; }', 'B::f は final なので上書きできません'],
])('checks an overrider against the virtual of a second base: %s', (virtual, message) => {
  const program = `struct A { virtual int f() { return 1; } };
struct B { ${virtual} };
struct C : A, B { int f() override { return 2; } };
int main() { C c; }`;
  expect(executeProgram('cpp', program)).toMatchObject({
    kind: 'compileError',
    diagnostics: [{ row: 2, message: expect.stringContaining(message) }],
  });
});

test.each([
  'template <class T> void k(T v) {}\ntemplate <class T> void k(T v) {}\nint main() { k(1); }',
  'struct S { template <class T> void k(T v) {} };\ntemplate <class T> void S::k(T v) {}\nint main() { S().k(1); }',
])('rejects a function template defined twice: %s', (program) => {
  expect(executeProgram('cpp', program)).toMatchObject({
    kind: 'compileError',
    diagnostics: [{ row: 1, message: expect.stringContaining('k はすでに定義されています') }],
  });
});

test.each([
  ['if constexpr (sizeof(int) == 4) {}\nelse { undefinedThing(); }', 'undefinedThing は宣言されていません。'],
  ['if constexpr (false) {\nint x = "bad"; }', 'const char [4] 型の値を int 型に変換できません。'],
])('checks the discarded branch of an if constexpr outside a template: %s', (statement, message) => {
  expect(executeProgram('cpp', `int main() {\n${statement}\n}`)).toMatchObject({
    kind: 'compileError',
    diagnostics: [{ row: 2, message }],
  });
});

test('rejects deduction guides and bare class template declarations as unsupported', () => {
  expect(
    executeProgram(
      'cpp',
      'template <class T> struct Box { Box(T) {} };\ntemplate <class T> Box(T) -> Box<T>;\nint main() {}'
    )
  ).toMatchObject({
    kind: 'compileError',
    diagnostics: [{ row: 1, message: expect.stringContaining('この採点環境では使えません') }],
  });

  expect(executeProgram('cpp', 'template <class... T> struct B {};\nint main() { B b; }')).toMatchObject({
    kind: 'compileError',
    diagnostics: [{ row: 1, message: expect.stringContaining('この採点環境では使えません') }],
  });
});

test('rejects braced base or delegating initializers for classes with an initializer_list constructor', () => {
  const baseProgram = `#include <initializer_list>
struct B { B(int, int) {} B(std::initializer_list<int>) {} };
struct D : B { D() : B{1, 2} {} };
int main() { D d; }`;
  expect(executeProgram('cpp', baseProgram)).toMatchObject({
    kind: 'compileError',
    diagnostics: [{ row: 2, message: expect.stringContaining('この採点環境では使えません') }],
  });

  const delegateProgram = `#include <initializer_list>
struct E { E(int, int) {} E(std::initializer_list<int>) {} E() : E{1, 2} {} };
int main() { E e; }`;
  expect(executeProgram('cpp', delegateProgram)).toMatchObject({
    kind: 'compileError',
    diagnostics: [{ row: 1, message: expect.stringContaining('この採点環境では使えません') }],
  });
});

test.each([
  ['return std::integral<>;', 'コンセプト integral のテンプレート引数の数が違います。'],
  ['return std::same_as<int>;', 'コンセプト same_as のテンプレート引数の数が違います。'],
])('reports a wrong number of arguments to a standard concept: %s', (statement, message) => {
  expect(executeProgram('cpp', `#include <concepts>\nint main() { ${statement} }`)).toMatchObject({
    kind: 'compileError',
    diagnostics: [{ row: 1, message }],
  });
});

test.each([
  ['struct A { int x; A& operator->() { return *this; } };', 'A'],
  [
    'struct B; struct A { B operator->(); };\nstruct B { A operator->() { return A{}; } };\nB A::operator->() { return B{}; }',
    'A',
  ],
])('reports an operator-> chain that returns to a class it left: %s', (classes, cls) => {
  const program = `${classes}\nint main() { A a; return a->x; }`;
  expect(executeProgram('cpp', program)).toMatchObject({
    kind: 'compileError',
    diagnostics: [{ message: `operator-> の結果をたどると ${cls} に戻ってしまい、ポインタに行き着きません。` }],
  });
});

test('rewrites a comparison to <=> only once', () => {
  const program = `struct B { int operator<=>(int) { return -1; } };
struct A { B operator<=>(int) { return {}; } };
int main() { return A{} < 0; }`;
  expect(executeProgram('cpp', program)).toMatchObject({
    kind: 'compileError',
    diagnostics: [{ row: 2, message: '演算子 < は B と int には使えません。' }],
  });
});

test('reports a co_await in a declaration alignment specifier as unsupported', () => {
  const program = `#include <coroutine>
struct T { struct promise_type { T get_return_object() { return {}; } std::suspend_never initial_suspend() { return {}; } std::suspend_never final_suspend() noexcept { return {}; } void return_void() {} void unhandled_exception() {} }; };
struct A { bool await_ready() { return true; } void await_suspend(std::coroutine_handle<>) {} int await_resume() { return 8; } };
T f() { alignas(co_await A{}) int q = 1; }
int main() { f(); }`;
  expect(executeProgram('cpp', program)).toMatchObject({
    kind: 'compileError',
    diagnostics: [
      { row: 3, message: '変数の初期化子以外の宣言の中の co_await・co_yieldは、この採点環境では使えません。' },
    ],
  });
});

test('rejects an old-style field designator in an array initializer', () => {
  expect(executeProgram('cpp', 'int main() { int x[] = {a: b}; }')).toMatchObject({
    kind: 'compileError',
    diagnostics: [{ row: 0, message: '配列の初期値に .名前 は書けません。' }],
  });
});

test.each([
  ['', '{[9007199254740992LL] = 0}'],
  ['', '{[1 ... 49999999] = 1}'],
  ['[10000]', '{[0 ... 9999] = {[0 ... 9999] = 1}}'],
])('rejects a designated index beyond the arrays a program may allocate: a[]%s = %s', (inner, initializer) => {
  expect(executeProgram('cpp', `int main() { static int a[]${inner} = ${initializer}; }`)).toMatchObject({
    kind: 'compileError',
    diagnostics: [{ row: 0, message: '配列の大きさが大きすぎます。' }],
  });
});

test.each([
  ['int value; struct S { using ::value; };', 'using ::value は基底クラスのメンバではありません。'],
  ['struct S { using ::operator()...; };', 'using ::operator() は基底クラスのメンバではありません。'],
  [
    'struct P { int x; bool& operator==(const P&) const = default; };',
    'デフォルトの operator== の戻り値の型は bool にしてください。',
  ],
])('reports a class member that cannot be declared instead of crashing: %s', (classes, message) => {
  expect(executeProgram('cpp', `${classes}\nint main() { return 0; }`)).toMatchObject({
    kind: 'compileError',
    diagnostics: [{ row: 0, message }],
  });
});

test.each(['void Holder::::get() {}', 'int main() { Holder::::get(); }'])(
  'reports a doubled :: instead of crashing: %s',
  (code) => {
    const program = `struct Holder { static void get(); };\n${code}`;
    expect(executeProgram('cpp', program)).toMatchObject({
      kind: 'compileError',
      diagnostics: [{ row: 1, message: '::get の :: の前に名前を書いてください。' }],
    });
  }
);

test('compiles an optional of a class whose members repeat a class along many paths at once', () => {
  const nested = Array.from({ length: 29 }, (_, index) => `struct S${index + 1} { S${index} a; S${index} b; };`);
  const program = `#include <optional>\nstruct S0 { int x; };\n${nested.join('\n')}\nstd::optional<S29>* p = nullptr;\nint main() {}`;
  expect(executeProgram('cpp', program)).toMatchObject({ kind: 'executed' });
});

test('handles classes whose members repeat a class along many paths without exponential compile or cast time', () => {
  const nested = Array.from({ length: 29 }, (_, index) => `struct S${index + 1} { S${index} a; S${index} b; };`);
  const plainProgram = `#include <algorithm>
struct S0 { int x = 0; };
${nested.join('\n')}
void unused() { const S29 s; (void)s; }
int main() {
  S29* p = nullptr;
  std::rotate(p, p, p);
  std::stable_sort(p, p, [](const S29&, const S29&) { return false; });
  int x = 0;
  (void)static_cast<S29*>(static_cast<void*>(&x));
}`;
  expect(executeProgram('cpp', plainProgram)).toMatchObject({ kind: 'executed', uncaughtException: undefined });

  const arrayNested = Array.from(
    { length: 29 },
    (_, index) => `struct S${index + 1} { std::array<S${index}, 1> a; std::array<S${index}, 2> b; };`
  );
  const arrayProgram = `#include <algorithm>
#include <array>
#include <iostream>
#include <type_traits>
struct S0 { int x; };
${arrayNested.join('\n')}
struct D : S29 { char c; };
void unused(int k) { switch (k) { case 0: S29 s; (void)s; case 1: break; } }
int main() {
  S29* p = nullptr;
  std::rotate(p, p, p);
  int x = 0;
  (void)static_cast<S29*>(static_cast<void*>(&x));
  std::cout << (std::is_trivially_copyable_v<S29> && sizeof(D) > 0);
}`;
  expect(executeProgram('cpp', arrayProgram)).toMatchObject({
    kind: 'executed',
    uncaughtException: undefined,
    stdout: '1',
  });
});

test('short-circuits std::is_trivially_copyable in declaration order across std::array members', () => {
  const shortCircuitsBeforeOptional = `#include <array>
#include <iostream>
#include <optional>
#include <type_traits>
struct Nontrivial { ~Nontrivial() {} };
struct Element { Nontrivial first; std::optional<int> second; };
struct Outer { std::array<Element, 1> wrapped; Nontrivial direct; };
int main() { std::cout << std::is_trivially_copyable_v<Outer>; }`;
  expect(executeProgram('cpp', shortCircuitsBeforeOptional)).toMatchObject({
    kind: 'executed',
    uncaughtException: undefined,
    stdout: '0',
  });
});

test('classifies forward-declared std::stable_sort element types after their definition', () => {
  const program = `#include <algorithm>
#include <iostream>
struct Item;
bool less(const Item& a, const Item& b);
void sortItems(Item* first, Item* last) { std::stable_sort(first, last, less); }
struct Item {
  int rank;
  Item(int value) : rank(value) {}
  virtual void tag() {}
};
Item* firstItem;
bool less(const Item& a, const Item& b) {
  std::cout << (&a == firstItem || &a == firstItem + 1 || &a == firstItem + 2)
            << (&b == firstItem || &b == firstItem + 1 || &b == firstItem + 2);
  return a.rank < b.rank;
}
int main() {
  Item values[] = {3, 1, 2};
  firstItem = values;
  sortItems(values, values + 3);
  std::cout << ":" << values[0].rank << values[1].rank << values[2].rank;
}`;
  expect(executeProgram('cpp', program)).toMatchObject({
    kind: 'executed',
    uncaughtException: undefined,
    stdout: '110000:123',
  });
});

test.each([
  ['#include <cstdlib>\nint main() { std::atexit(nullptr); }', 'nullptr（NULL）のポインタ'],
  ['#include <optional>\nint main() { std::optional<int> o; return *o; }', '値の入っていない std::optional'],
])('stops a program that uses what is empty with a runtime error: %s', (program, message) => {
  const execution = executeProgram('cpp', program);
  expect(execution).toMatchObject({ kind: 'executed', uncaughtException: expect.stringContaining(message) });
});

test.each(['int&', 'int', 'std::string'])('reports a defaulted <=> returning %s instead of crashing', (type) => {
  const program = `#include <compare>\n#include <string>\nstruct P { int x; ${type} operator<=>(const P&) const = default; };\nint main() { P a{1}, b{2}; return a < b; }`;
  expect(executeProgram('cpp', program)).toMatchObject({
    kind: 'compileError',
    diagnostics: [
      { row: 2, message: 'デフォルトの operator<=> の戻り値の型は auto か std::strong_ordering などにしてください。' },
    ],
  });
});

test.each([
  [`#if ${'!'.repeat(100_000)}1\n#endif\nint main() {}`, 0],
  [`#define F(x) x\nint main() { int a = ${'F('.repeat(12_000)}1${')'.repeat(12_000)}; }`, 1],
])(
  'reports macros or an #if condition nested deeper than the host stack allows instead of crashing',
  (program, row) => {
    // Expanding deeply nested macro arguments takes long enough that a loaded host would hit the time limit first.
    vi.spyOn(performance, 'now').mockReturnValue(0);
    expect(executeProgram('cpp', program)).toMatchObject({
      kind: 'compileError',
      diagnostics: [
        { row, message: 'マクロや #if の条件を、ここまで深く入れ子にすることは、この採点環境では使えません。' },
      ],
    });
  }
);

test('reports a failed assert as libc does and skips assert under NDEBUG', () => {
  const program = `#include <cstdio>
#define NDEBUG
#include <assert.h>
void quiet() { assert(false); std::puts("skipped"); }
#undef NDEBUG
#include <cassert>
int main() {
  quiet();
  auto f = [](int x) { assert(x < 0); };
  f(1);
}`;
  expect(executeProgram('cpp', program)).toMatchObject({
    kind: 'executed',
    stdout: 'skipped\n',
    stderr: 'Assertion failed: (x < 0), function operator(), file main.cpp, line 9.\n',
  });
});

test('lets a typedef or an alias declare the name of a class again for the same class', () => {
  const program = `#include <iostream>
typedef struct node { int value; struct node* next; } node;
typedef struct Pair Pair;
struct Pair { int first; };
int main() {
  typedef struct L { int q; } L;
  node n{1, nullptr};
  Pair p{2};
  L l{3};
  std::cout << n.value + p.first + l.q;
}`;
  expect(executeProgram('cpp', program)).toMatchObject({ kind: 'executed', stdout: '6' });
  expect(executeProgram('cpp', 'struct A {}; struct B {}; typedef B A; int main() {}')).toMatchObject({
    kind: 'compileError',
    diagnostics: [{ row: 0, message: 'A はすでに宣言されています。' }],
  });
});

test('calls a priority_queue comparator as libc++ does, as a non-const object with the elements it holds', () => {
  const program = `#include <iostream>
#include <queue>
#include <tuple>
#include <vector>
struct ByLater {
  bool operator()(int a, int b) { return a > b; }
};
struct ByBurst {
  bool operator()(std::tuple<int, int>& x, std::tuple<int, int>& y) {
    return std::get<1>(x) > std::get<1>(y);
  }
};
int main() {
  std::priority_queue<int, std::vector<int>, ByLater> numbers;
  for (int n : {3, 1, 2}) numbers.push(n);
  std::priority_queue<std::tuple<int, int>, std::vector<std::tuple<int, int>>, ByBurst> jobs;
  jobs.push({1, 8});
  jobs.push({2, 3});
  jobs.push({3, 5});
  while (!jobs.empty()) {
    std::cout << std::get<0>(jobs.top());
    jobs.pop();
  }
  std::cout << numbers.top() << '\\n';
}`;
  expect(executeProgram('cpp', program)).toMatchObject({ kind: 'executed', stdout: '2311\n' });
});

test('defines an explicit specialization declared before its definition once', () => {
  const head = 'template <typename T> int f(T) { return 0; }\ntemplate <> int f(int);\n';
  const renamed = `#include <iostream>
${head}int g() { return f(3); }
template <> int f(int renamed) { return renamed * 2; }
int main() { std::cout << g() << f(5); }`;
  expect(executeProgram('cpp', renamed)).toMatchObject({ kind: 'executed', stdout: '610' });
  const twice = `${head}template <> int f(int x) { return x; }\ntemplate <> int f(int y) { return y; }\nint main() {}`;
  expect(executeProgram('cpp', twice)).toMatchObject({
    kind: 'compileError',
    diagnostics: [{ row: 3, message: '関数 f の明示的特殊化はすでに定義されています。' }],
  });
});

test('takes a pointer to a member of a class named through namespaces', () => {
  const program = `#include <iostream>
namespace a { namespace b { struct C { int v = 4; int f() { return 7; } }; int g() { return 1; } int x = 2; } }
int main() {
  int (*p)() = &a::b::g;
  int* q = &a::b::x;
  int (a::b::C::*m)() = &a::b::C::f;
  int a::b::C::*d = &::a::b::C::v;
  a::b::C c;
  std::cout << p() << *q << (c.*m)() << c.*d;
}`;
  expect(executeProgram('cpp', program)).toMatchObject({ kind: 'executed', stdout: '1274' });
});

test('calls an operator function by its name, a member through this and a free one', () => {
  const program = `#include <iostream>
struct P {
  int v;
  bool operator!=(const P& o) const { return v != o.v; }
  bool operator==(const P& o) const { return !operator!=(o); }
  P& operator+=(int n) { v += n; return *this; }
  void twice() { operator+=(v); }
};
bool operator<(const P& a, const P& b) { return a.v < b.v; }
int main() {
  P p{3};
  p.twice();
  std::cout << (p == P{6}) << operator<(P{1}, p) << p.operator!=(P{6});
}`;
  expect(executeProgram('cpp', program)).toMatchObject({ kind: 'executed', stdout: '110' });
});

const PROGRAM_ITERATOR = `#include <algorithm>
#include <iostream>
#include <iterator>
#include <numeric>
#include <vector>
struct It {
  using iterator_category = std::forward_iterator_tag;
  using value_type = int;
  using difference_type = long;
  using pointer = int*;
  using reference = int&;
  int i;
  int operator*() const { return i; }
  It& operator++() { ++i; return *this; }
  bool operator!=(const It& o) const { return i != o.i; }
  bool operator==(const It& o) const { return i == o.i; }
};
`;

test('walks an iterator class the program writes with the algorithms written in C++', () => {
  const program = `${PROGRAM_ITERATOR}int main() {
  std::vector<int> v(3);
  std::copy(It{0}, It{3}, v.begin());
  std::cout << std::accumulate(It{1}, It{4}, 0) << std::count_if(It{1}, It{4}, [](int x) { return x > 1; })
            << *std::find(It{1}, It{4}, 2) << std::distance(It{1}, It{4}) << v[2];
}`;
  expect(executeProgram('cpp', program)).toMatchObject({ kind: 'executed', stdout: '62232' });
});

test('reports an iterator class the program writes as unsupported for a native algorithm', () => {
  const program = `${PROGRAM_ITERATOR}int main() { std::max_element(It{1}, It{4}); }`;
  expect(executeProgram('cpp', program)).toMatchObject({
    kind: 'compileError',
    diagnostics: [
      {
        row: 17,
        message:
          '関数 max_element に、ポインタとコンテナのイテレータ以外のイテレータ（It）を渡すことは、この採点環境では使えません。',
      },
    ],
  });
});

test('converts through a pure virtual conversion function that a derived class overrides', () => {
  const program = `#include <iostream>
struct A { virtual operator int() const = 0; virtual explicit operator bool() const = 0; };
struct B : A {
  operator int() const override { return 7; }
  explicit operator bool() const override { return true; }
};
int main() {
  B b;
  const A& a = b;
  int v = a;
  if (a) std::cout << v;
}`;
  expect(executeProgram('cpp', program)).toMatchObject({ kind: 'executed', stdout: '7' });
  expect(executeProgram('cpp', 'struct A { operator int() const; }; int main() { A a; int v = a; }')).toMatchObject({
    kind: 'compileError',
    diagnostics: [{ row: 0, message: '関数 A::operator int は宣言だけで、定義（本体）がありません。' }],
  });
});

test.each([
  'struct Add { int operator() { return 1; } };',
  'struct A { bool operator== { return 1; } };',
  'template <class T> struct B { T operator[] { return T(); } }; B<int> b;',
  'struct S { S(virtual) {} };',
])('reports a member defined without a parameter list instead of crashing: %s', (declaration) => {
  expect(executeProgram('cpp', `${declaration}\nint main() {}`)).toMatchObject({
    kind: 'compileError',
    diagnostics: [{ row: 0, message: '関数の定義には (...) で引数を書いてください。' }],
  });
});

test.each([
  [
    'a class',
    `struct P {
  int r, c;
  P& operator+=(const P& o) { r += o.r; c += o.c; return *this; }
};
int main() { P p{1, 2}; p += {3, 4}; }`,
    4,
  ],
  ['a scalar', 'int main() { int x = 0;\nx += {2}; }', 1],
])('rejects a braced list on the right of a compound assignment to %s', (_target, program, row) => {
  expect(executeProgram('cpp', program)).toMatchObject({
    kind: 'compileError',
    diagnostics: [{ row, message: '{...} を右に書いた複合代入（a += {...} など）は、この採点環境では使えません。' }],
  });
});

test('moves the entries of ordered and unordered containers, leaving the source empty', () => {
  const program = `#include <iostream>
#include <map>
#include <memory>
#include <set>
#include <string>
#include <unordered_map>
#include <unordered_set>
#include <utility>
#include <vector>
struct T { T() {} T(const T&) { std::cout << "copy "; } T(T&&) noexcept {} };
struct Holder { std::map<int, int> m; };
int main() {
  std::map<int, int> m{{1, 1}}, n; n = std::move(m);
  std::set<std::string> s{"a"}, t; t = std::move(s);
  std::unordered_map<int, int> u{{1, 1}}, v; v = std::move(u);
  std::unordered_set<int> w{1, 2}; auto x = std::move(w);
  std::cout << m.size() << n.size() << s.size() << t.size() << u.size() << v.size() << w.size() << x.size() << '\\n';
  std::map<int, T> traced; traced[1]; traced[2]; auto moved = std::move(traced);
  std::map<int, std::unique_ptr<int>> owners; owners[5] = std::make_unique<int>(50);
  auto taken = std::move(owners);
  std::cout << *taken[5] << owners.size() << '\\n';
  std::vector<Holder> hs; Holder h; h.m[1] = 2; hs.push_back(std::move(h));
  std::cout << h.m.size() << hs[0].m.at(1) << '\\n';
  std::map<int, int> target{{9, 9}}; std::map<int, int> src{{3, 4}}; target = std::move(src);
  std::cout << target.size() << target.begin()->first << src.size() << '\\n';
}`;
  expect(executeProgram('cpp', program)).toMatchObject({ kind: 'executed', stdout: '01010102\n500\n02\n130\n' });
});

test('copies instead of moving a class whose declared copy operation suppresses the implicit move', () => {
  const program = `#include <iostream>
#include <utility>
#include <vector>
struct X { std::vector<int> v; X() = default; X(const X&) = default; X& operator=(const X& o) { v = o.v; return *this; } };
struct T {
  T() {}
  T(const T&) { std::cout << "copy "; }
  T(T&&) noexcept { std::cout << "move "; }
  T& operator=(const T&) { std::cout << "copy= "; return *this; }
  T& operator=(T&&) noexcept { std::cout << "move= "; return *this; }
};
struct Y { T t; Y() = default; Y(const Y&) = default; Y& operator=(const Y&) = default; };
struct Z { T t; };
struct W { T t; W() = default; W(W&&) = default; W& operator=(W&&) = default; };
int main() {
  X a; a.v = {1, 2}; X b = std::move(a); std::cout << a.v.size() << b.v.size();
  X c; c = std::move(b); std::cout << b.v.size() << c.v.size() << '\\n';
  Y y1; Y y2 = std::move(y1); y2 = std::move(y1); std::cout << '\\n';
  Z z1; Z z2 = std::move(z1); z2 = std::move(z1); std::cout << '\\n';
  W w1; W w2 = std::move(w1); w2 = std::move(w1); std::cout << '\\n';
}`;
  expect(executeProgram('cpp', program)).toMatchObject({
    kind: 'executed',
    stdout: '2222\ncopy copy= \nmove move= \nmove move= \n',
  });
});

test('moves into the parameter of an assignment operator that takes its source by value', () => {
  const program = `#include <algorithm>
#include <iostream>
#include <memory>
#include <utility>
#include <vector>
struct S {
  int v;
  S(int v) : v(v) {}
  S(const S& o) : v(o.v) { std::cout << "copy "; }
  S(S&& o) : v(o.v) { std::cout << "move "; o.v = 0; }
  S& operator=(S o) { std::swap(v, o.v); std::cout << "assign "; return *this; }
};
struct M {
  std::unique_ptr<int> p;
  M(int v) : p(std::make_unique<int>(v)) {}
  M(M&&) = default;
  M& operator=(M o) { std::swap(p, o.p); return *this; }
  bool operator<(const M& o) const { return *p < *o.p; }
};
int main() {
  S a(1), b(2); std::swap(a, b); std::cout << a.v << b.v << '\\n';
  std::vector<M> ms; ms.emplace_back(3); ms.emplace_back(1); ms.emplace_back(2);
  std::sort(ms.begin(), ms.end());
  std::cout << *ms[0].p << *ms[1].p << *ms[2].p << '\\n';
}`;
  expect(executeProgram('cpp', program)).toMatchObject({
    kind: 'executed',
    stdout: 'move move assign move assign 21\n123\n',
  });
});

test('shifts a large std::bitset within the operation limit', () => {
  const program = `#include <bitset>
#include <iostream>
int main() {
  std::bitset<10000> b; b[0] = 1;
  int w[] = {3, 5, 7, 11, 13};
  for (int x : w) b |= b << x;
  std::cout << b.count() << '\\n';
  std::bitset<100000> big(1); big <<= 5; std::cout << big.count() << big[5] << '\\n';
  std::bitset<70> s("1011000000000000000000000000000000000000000000000000000000000000000111");
  std::cout << (s << 1) << '\\n' << (s >> 3) << '\\n' << (s << 64) << '\\n' << (s >> 65) << '\\n' << (s << 0) << '\\n';
  std::bitset<5> f("10110"); std::cout << (f << 2) << (f >> 1) << '\\n';
}`;
  expect(executeProgram('cpp', program)).toMatchObject({
    kind: 'executed',
    stdout:
      '28\n11\n0110000000000000000000000000000000000000000000000000000000000000001110\n0001011000000000000000000000000000000000000000000000000000000000000000\n0001110000000000000000000000000000000000000000000000000000000000000000\n0000000000000000000000000000000000000000000000000000000000000000010110\n1011000000000000000000000000000000000000000000000000000000000000000111\n1100001011\n',
  });
});

test('initializes std::tuple elements from braced lists', () => {
  const program = `#include <iostream>
#include <queue>
#include <string>
#include <tuple>
#include <vector>
struct T {
  T() {}
  T(const T&) { std::cout << "copy "; }
  T(T&&) noexcept { std::cout << "move "; }
};
int main() {
  std::tuple<int, std::vector<int>> u{1, {1, 2}};
  std::cout << std::get<1>(u).size();
  std::tuple<int, std::vector<int>> e{1, {}};
  std::cout << std::get<1>(e).size();
  std::queue<std::tuple<int, int, std::vector<int>>> q; q.push({0, 0, {}});
  std::cout << q.size();
  u = {1, {2}};
  std::cout << std::get<1>(u).size() << '\\n';
  T t; std::tuple<int, T> a{1, t}; std::cout << '\\n';
  std::tuple<int, T> b{1, T()}; std::cout << '\\n';
  std::tuple<std::string, int> s{"a", 2}; std::cout << std::get<0>(s) << '\\n';
}`;
  expect(executeProgram('cpp', program)).toMatchObject({ kind: 'executed', stdout: '2011\ncopy \nmove \na\n' });
});

test('assigns a braced list to a class through an object made from it', () => {
  const program = `#include <iostream>
#include <utility>
#include <vector>
struct R { int a = 5, b = 6; };
struct C { int a, b; C(int x, int y) : a(x), b(y) {} C& operator=(const C& o) { a = o.a; b = o.b; return *this; } };
int main() {
  R r; r = {1, 2}; std::cout << r.a << r.b; r = {}; std::cout << r.a << r.b << '\\n';
  C c{0, 0}; c = {7, 8}; std::cout << c.a << c.b << '\\n';
  std::vector<int> v; v = {1, 2, 3}; std::cout << v.size(); v = {}; std::cout << v.size() << '\\n';
  std::pair<int, int> p; p = {3, 4}; std::cout << p.first << p.second << '\\n';
}`;
  expect(executeProgram('cpp', program)).toMatchObject({ kind: 'executed', stdout: '1256\n78\n30\n34\n' });
});

test.each([
  'struct W { int v = 0; W& operator=(std::initializer_list<int> l) { v = l.size(); return *this; } };',
  'struct P { int a, b; };\nstruct W { int s = 0; W& operator=(P p) { s = p.a; return *this; } };',
  'struct P { int a, b; };\nstruct W { W() {} int s = 0; template <class U = P> W& operator=(U u) { s = u.a; return *this; } };',
])('rejects a braced list passed to an operator= a class declares: %s', (declarations) => {
  const program = `#include <initializer_list>\n${declarations}\nint main() { W w;\nw = {1, 2}; }`;
  expect(executeProgram('cpp', program)).toMatchObject({
    kind: 'compileError',
    diagnostics: [{ message: 'クラスで宣言した operator= に {...} を渡す代入は、この採点環境では使えません。' }],
  });
});

test('takes a braced list as the fallback of std::optional::value_or', () => {
  const program = `#include <iostream>
#include <optional>
#include <string>
#include <vector>
int main() {
  std::optional<std::string> s;
  std::optional<std::vector<int>> v;
  std::cout << '[' << s.value_or({}) << ']' << v.value_or({1, 2}).size();
  std::optional<int> i; std::cout << i.value_or(3.5) << std::optional<std::vector<int>>{}.value_or({4}).size() << '\\n';
}`;
  expect(executeProgram('cpp', program)).toMatchObject({ kind: 'executed', stdout: '[]231\n' });
});

test('keeps the template arguments of a function named with X::template', () => {
  const program = `#include <iostream>
struct H {
  template <class T> static T sget() { return T(66); }
};
template <class X> void u() { std::cout << X::template sget<int>() << X::template sget<char>() << std::endl; }
int main() { u<H>(); }`;
  expect(executeProgram('cpp', program)).toMatchObject({ kind: 'executed', stdout: '66B\n' });
});

test('takes a member pointer to a pure virtual function and calls the override through it', () => {
  const program = `#include <functional>
#include <iostream>
struct Shape { virtual int area() const = 0; virtual ~Shape() = default; };
struct Sq : Shape { int area() const override { return 4; } };
int main() {
  Sq s; const Shape& r = s;
  int (Shape::*f)() const = &Shape::area;
  std::cout << (r.*f)() << std::mem_fn(&Shape::area)(r) << std::invoke(&Shape::area, &r) << '\\n';
}`;
  expect(executeProgram('cpp', program)).toMatchObject({ kind: 'executed', stdout: '444\n' });
});

test('reports an inaccessible base at the end of a deep chain of private bases promptly', () => {
  const depth = 40;
  const bases = Array.from({ length: depth }, (_, index) => `struct A${index + 1} : private A${index} {};`).join('\n');
  const program = `struct A0 {};
${bases}
int main() { A${depth} x; A0* p = &x; (void)p; }`;
  expect(executeProgram('cpp', program)).toMatchObject({
    kind: 'compileError',
    diagnostics: [{ message: `A0 は A${depth} の public な親クラスではないので、A${depth} から変換できません。` }],
  });
});

test('keeps iterators into a moved ordered or unordered container pointing at its elements', () => {
  const program = `#include <iostream>
#include <map>
#include <set>
#include <unordered_map>
#include <unordered_set>
#include <utility>
#include <vector>
int main() {
  std::map<int, int> m{{1, 2}, {3, 4}}; auto it = m.find(1); auto n = std::move(m);
  std::cout << it->second << m.size() << n.size(); ++it; std::cout << it->first;
  std::set<int> s{4}; auto si = s.begin(); std::vector<std::set<int>> v; v.push_back(std::move(s)); std::cout << *si << s.size();
  std::unordered_set<int> u{4, 5}; auto ui = u.find(4); auto w = std::move(u); std::cout << *ui << u.size() << w.size();
  std::unordered_map<int, int> um{{7, 8}}; auto umi = um.begin(); std::unordered_map<int, int> t{{1, 1}}; t = std::move(um);
  std::cout << umi->second << t.size() << um.size();
  std::map<int, int> target{{9, 9}}; std::map<int, int> src{{5, 6}}; auto srci = src.begin(); target = std::move(src);
  std::cout << srci->second << target.size() << target.begin()->first << '\\n';
  u.insert(1); m[2] = 3; std::cout << u.size() << m.size() << '\\n';
}`;
  expect(executeProgram('cpp', program)).toMatchObject({ kind: 'executed', stdout: '202340402810615\n11\n' });
});

test('leaves a moved-from ordered container its comparator', () => {
  const program = `#include <functional>
#include <iostream>
#include <map>
#include <set>
#include <unordered_set>
#include <utility>
struct Cmp { bool r; bool operator()(int a, int b) const { return r ? a > b : a < b; } };
int main() {
  std::function<bool(int, int)> f = [](int a, int b) { return a > b; };
  std::set<int, std::function<bool(int, int)>> s(f); s.insert(1);
  auto t = std::move(s); s.insert(2); s.insert(3); std::cout << *s.begin() << *t.begin();
  bool r = true; auto lam = [r](int a, int b) { return r ? a > b : a < b; };
  std::set<int, decltype(lam)> l(lam); auto lt = std::move(l); l.insert(2); l.insert(3); std::cout << *l.begin();
  std::set<int, Cmp> c(Cmp{true}); auto ct = std::move(c); c.insert(2); c.insert(3); std::cout << *c.begin();
  std::map<int, int, Cmp> a(Cmp{true}), b(Cmp{true}); b = std::move(a); a[2]; a[3]; std::cout << a.begin()->first;
  std::unordered_set<int> u{1}; auto ut = std::move(u); u.insert(4); std::cout << *u.begin() << '\\n';
}`;
  expect(executeProgram('cpp', program)).toMatchObject({ kind: 'executed', stdout: '313334\n' });
});

test('initializes the element of a one-element std::tuple from a braced list', () => {
  const program = `#include <iostream>
#include <string>
#include <tuple>
#include <utility>
#include <vector>
struct T {
  T() {}
  T(const T&) { std::cout << "copy "; }
  T(T&&) noexcept { std::cout << "move "; }
};
int main() {
  std::tuple<std::vector<int>> c{{1, 2}}; std::cout << std::get<0>(c).size();
  std::tuple<std::vector<int>> c2({1, 2}); std::cout << std::get<0>(c2).size();
  std::tuple<std::vector<int>> c3{{1}}; std::cout << std::get<0>(c3).size();
  c = {{1, 2, 3}}; std::cout << std::get<0>(c).size();
  std::tuple<int> d{{}}; std::cout << std::get<0>(d);
  std::tuple<std::string> e({"a"}); std::cout << std::get<0>(e);
  std::tuple<std::pair<int, int>> g{{1, 2}}; std::cout << std::get<0>(g).second << '\\n';
  T t; std::tuple<T> a{t}; std::cout << '\\n';
  std::tuple<T> b{T()}; std::cout << '\\n';
  std::tuple<int> i{5}; std::tuple<long> l{i}; std::cout << std::get<0>(l) << '\\n';
}`;
  expect(executeProgram('cpp', program)).toMatchObject({ kind: 'executed', stdout: '22130a2\ncopy \nmove \n5\n' });
});

test.each([
  ['int main() { return __is_void(); }', '__is_void には型を1つ書いてください。'],
  ['struct A {};\nint main() { return __is_base_of(A); }', '__is_base_of には型を2つ書いてください。'],
  ['int main() { return __is_constructible(); }', '__is_constructible には型を1つ以上書いてください。'],
  [
    'template <class... T> bool f() { return __is_void(T...); }\nint main() { return f<>(); }',
    '__is_void には型を1つ書いてください。',
  ],
])('reports a type trait given the wrong number of types: %s', (program, message) => {
  expect(executeProgram('cpp', program)).toMatchObject({ kind: 'compileError', diagnostics: [{ message }] });
});

test.each([
  ['va_list', '#include <cstdarg>\nint main() { va_list ap; }'],
  ['va_start', '#include <cstdarg>\nvoid f(int n, ...) { int x = 0; va_start(x, n); }\nint main() { f(1, 2); }'],
  ['va_arg', '#include <cstdarg>\nvoid f(int n, ...) { int x = 0; va_arg(x, int); }\nint main() { f(1, 2); }'],
  ['vprintf', '#include <cstdarg>\n#include <cstdio>\nint main() { char b[] = "a"; std::vprintf("%d", b); }'],
])('rejects unsupported C variadic %s', (_name, program) => {
  expect(executeProgram('cpp', program)).toMatchObject({
    kind: 'compileError',
    diagnostics: [{ message: expect.stringContaining('は、この採点環境では使えません。') }],
  });
});

test.each([
  [
    'custom hasher',
    '#include <unordered_set>\nstruct H { unsigned long operator()(int x) const { return x; } };\nint main() { std::unordered_set<int, H> s{1}; }',
  ],
  [
    'non-native key',
    '#include <unordered_set>\nstruct K { int v; bool operator==(const K&) const = default; };\nint main() { std::unordered_set<K> s; }',
  ],
  [
    'function-pointer key',
    '#include <unordered_set>\nint f(){return 1;}\nint main(){ std::unordered_set<int(*)()> s; s.insert(&f); }',
  ],
  [
    'function-pointer map key',
    '#include <unordered_map>\nint f(){return 1;}\nint main(){ std::unordered_map<int(*)(), int> m; m[&f] = 1; }',
  ],
  [
    'requires probe',
    '#include <unordered_set>\nusing F = int(*)();\ntemplate <class T> concept C = requires { typename std::unordered_set<T>::value_type; };\nint main() { C<F>; }',
  ],
])('rejects unsupported unordered container key policy (%s)', (_name, program) => {
  expect(executeProgram('cpp', program)).toMatchObject({
    kind: 'compileError',
    diagnostics: [{ message: expect.stringContaining('は、この採点環境では使えません。') }],
  });
});

test.each([
  ['misspelled class', 'template <class T> struct Stack { void f(); };\ntemplate <clas T> void Stack<T>::f() {}'],
  ['value parameter', 'template <class T> struct Stack { void f(); };\ntemplate <int T> void Stack<T>::f() {}'],
  [
    'template template parameter',
    'template <class T> struct Stack { void f(); };\ntemplate <template <class> class T> void Stack<T>::f() {}',
  ],
  [
    'nested class with misspelled class',
    'template <class T> struct Stack { struct Inner; };\ntemplate <clas T> struct Stack<T>::Inner {};',
  ],
])('rejects a class template member definition whose template head mismatches (%s)', (_name, code) => {
  const program = `${code}\nint main() { Stack<int> s; }`;
  expect(executeProgram('cpp', program)).toMatchObject({ kind: 'compileError' });
});

test('allows a friend derived class or class template to call a private base constructor', () => {
  const friendTemplate = `#include <iostream>
template <typename T> class HLD;
template <typename T> class SG {
  template <typename U> friend class HLD;
  int v;
  explicit SG(int n) : v(n) {}
};
template <typename X> class HLD : public SG<X> {
public:
  explicit HLD(int n) : SG<X>(n) {}
  int get() const { return this->v; }
};
int main() { HLD<int> h(5); std::cout << h.get() << '\\n'; }`;
  expect(executeProgram('cpp', friendTemplate)).toMatchObject({ kind: 'executed', stdout: '5\n' });

  const nonFriend = `class Base { Base(int) {} };
class Derived : public Base { public: Derived() : Base(1) {} };
int main() { Derived d; }`;
  expect(executeProgram('cpp', nonFriend)).toMatchObject({ kind: 'compileError' });
});

test.each([
  ['int', 'struct Part { int operator<=>(const Part&) const { return 0; } };'],
  ['program class', 'struct R {}; struct Part { R operator<=>(const Part&) const { return {}; } };'],
])('implicitly deletes defaulted operator<=> when a member comparison returns %s', (_name, part) => {
  const construct = `#include <compare>
${part}
struct Whole { Part member; auto operator<=>(const Whole&) const = default; };
int main() { Whole w; }`;
  expect(executeProgram('cpp', construct)).toMatchObject({ kind: 'executed' });

  const compare = `#include <compare>
${part}
struct Whole { Part member; auto operator<=>(const Whole&) const = default; };
int main() { Whole a, b; auto r = a <=> b; }`;
  expect(executeProgram('cpp', compare)).toMatchObject({ kind: 'compileError' });
});

test.each([
  [
    'undeclared type',
    `#include <iostream>
template <class T> struct Math { static T square(T v) { return v * v; } static string name() { return "math"; } };
int main() { std::cout << Math<int>::square(3); }`,
    'string は宣言されていません。',
  ],
  [
    'unsupported member type',
    `#include <iostream>
#include <thread>
template <class T> struct Math { static T square(T v) { return v * v; } std::thread thread_; };
int main() { std::cout << Math<int>::square(3); }`,
    'スレッド（std::thread）は、この採点環境では使えません。',
  ],
  [
    'requires probe before direct instantiation',
    `#include <iostream>
template <class T> struct Math { static T square(T v) { return v * v; } static string name() { return "math"; } };
template <class T> concept Squarable = requires(T v) { Math<T>::square(v); };
int main() { bool ok = Squarable<int>; Math<int> m; (void)ok; (void)m; }`,
    'string は宣言されていません。',
  ],
])('rethrows the original class template instantiation error (%s)', (_name, program, message) => {
  expect(executeProgram('cpp', program)).toMatchObject({
    kind: 'compileError',
    diagnostics: [{ message }],
  });
});

test.each(['emplace_back', 'emplace'])('diagnoses decltype on unresolved %s without crashing', (member) => {
  const program = `#include <vector>
int main() { std::vector<int> v; using X = decltype(v.${member}); }`;
  expect(executeProgram('cpp', program)).toMatchObject({ kind: 'compileError' });
});

test.each(['const int& increment = 7', 'int increment = 7'])(
  'passes default arguments to a move constructor during vector relocation (%s)',
  (param) => {
    const program = `#include <vector>
#include <cstdio>
struct Item {
  long n;
  Item(int n) : n(n) {}
  Item(Item&& other, ${param}) noexcept : n(other.n + increment) {}
};
int main() {
  std::vector<Item> items;
  items.reserve(1);
  items.emplace_back(2);
  items.reserve(5);
  std::printf("%ld\\n", items[0].n);
}`;
    expect(executeProgram('cpp', program)).toMatchObject({ kind: 'executed', stdout: '9\n' });
  }
);

test.each(['f', 'nullptr'])('rejects formatting a function pointer (%s) with %%p instead of crashing', (init) => {
  const program = `#include <cstdio>
int f() { return 1; }
int main() { int (*p)() = ${init}; std::printf("%p", p); }`;
  expect(executeProgram('cpp', program)).toMatchObject({
    kind: 'executed',
    uncaughtException: '関数ポインタの %p 出力は、この採点環境では使えません。',
  });
});

test('rejects a deleted main function at compile time instead of crashing', () => {
  expect(executeProgram('cpp', 'int main() = delete;')).toMatchObject({
    kind: 'compileError',
    diagnostics: [{ message: 'main 関数には = delete を付けられません。' }],
  });
});

test.each([
  ['1-type cycle', 'struct S {}; S operator<=>(S, int) { return {}; } int main() { 0 <=> S{}; }'],
  [
    '2-type cycle',
    'struct A {}; struct B {}; A operator<=>(B, int) { return {}; } B operator<=>(A, int) { return {}; } int main() { 0 <=> A{}; }',
  ],
  ['int-returning', 'struct S {}; int operator<=>(S, int) { return 1; } int main() { 0 <=> S{}; }'],
])('rejects reversed operator<=> returning a non-ordering type (%s)', (_name, program) => {
  expect(executeProgram('cpp', program)).toMatchObject({
    kind: 'compileError',
    diagnostics: [{ message: expect.stringContaining('は、この採点環境では使えません。') }],
  });
});

test.each([
  [
    'vector construct',
    '#include <iterator>\n#include <sstream>\n#include <vector>\nint main() { std::istringstream s("1 2"); std::vector<int> v{std::istream_iterator<int>(s), std::istream_iterator<int>()}; }',
  ],
  [
    'vector braced end',
    '#include <iterator>\n#include <sstream>\n#include <vector>\nint main() { std::istringstream s("1 2"); std::vector<int> v(std::istream_iterator<int>(s), {}); }',
  ],
  [
    'vector assign',
    '#include <iterator>\n#include <sstream>\n#include <vector>\nint main() { std::istringstream s("1 2"); std::vector<int> v; v.assign(std::istream_iterator<int>(s), {}); }',
  ],
  [
    'vector insert',
    '#include <iterator>\n#include <string>\n#include <vector>\nint main() { std::vector<std::string> a{"p"}, b{"z"}; b.insert(b.begin(), std::make_move_iterator(a.data()), std::make_move_iterator(a.data() + 1)); }',
  ],
  [
    'set construct',
    '#include <iterator>\n#include <set>\n#include <sstream>\nint main() { std::istringstream s("1 2"); std::set<int> v(std::istream_iterator<int>(s), {}); }',
  ],
  [
    'priority_queue construct',
    '#include <iterator>\n#include <queue>\n#include <sstream>\nint main() { std::istringstream s("1 2"); std::priority_queue<int> q{std::istream_iterator<int>(s), std::istream_iterator<int>()}; }',
  ],
])('rejects class-iterator range operations on native containers (%s)', (_name, program) => {
  expect(executeProgram('cpp', program)).toMatchObject({
    kind: 'compileError',
    diagnostics: [{ message: expect.stringContaining('ポインタとコンテナのイテレータ以外のイテレータ') }],
  });
});
