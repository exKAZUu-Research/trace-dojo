import { afterEach, beforeEach, expect, test, vi } from 'vitest';

import { executeProgram } from '../../src/interpreter/program';

// The interpreter's clock stands still in these tests, so that the program, not the load of the host, decides each one.
beforeEach(() => {
  vi.spyOn(performance, 'now').mockReturnValue(0);
});
afterEach(() => {
  vi.restoreAllMocks();
});

// Apple clang 21 (-std=c17) on arm64 macOS prints this output for the same program.
test('printf, rand, qsort, and pow give the output of clang and macOS libc', () => {
  const program = `#include <stdio.h>
#include <stdlib.h>
#include <math.h>
static int byTens(const void *a, const void *b) { return *(const int *)a / 10 - *(const int *)b / 10; }
int main(void) {
  printf("%.2f %.0f %.0f %.1f %g %g %.3e %a %.17g %5.1f|%-6.2e|\\n", 2.675, 0.5, 2.5, 0.05, 1e-5, 123456789.0, 6.02e23, 0.1, 0.1, -0.04, 1.0);
  srand(2026);
  printf("%d %d %d\\n", rand(), rand() % 100, rand());
  int a[] = {31, 12, 38, 15, 33, 19, 11, 37, 14, 35};
  qsort(a, 10, sizeof a[0], byTens);
  for (int i = 0; i < 10; i++) printf("%d ", a[i]);
  printf("\\n%.17g %.17g\\n", pow(1.1, 10.0), pow(3.0, -5.0));
  return 0;
}`;
  expect(executeProgram('c', program)).toMatchObject({
    kind: 'executed',
    uncaughtException: undefined,
    stdout:
      '2.67 0 2 0.1 1e-05 1.23457e+08 6.020e+23 0x1.999999999999ap-4 0.10000000000000001  -0.0|1.00e+00|\n' +
      '34050982 72 1839067988\n' +
      '19 11 15 14 12 35 38 33 37 31 \n' +
      '2.5937424601000023 0.00411522633744856\n',
  });
});

// clang prints this output: designations move the initializer's cursor, which later items continue from.
test('designated initializers, variable-length arrays, and va_arg give the output of clang', () => {
  const program = `#include <stdio.h>
#include <stdarg.h>
struct point { int x, y, z; };
static int sum(int count, ...) {
  va_list ap;
  va_start(ap, count);
  int total = 0;
  for (int i = 0; i < count; i++) total += va_arg(ap, int);
  va_end(ap);
  return total;
}
static void fill(int rows, int cols, int m[rows][cols]) {
  for (int i = 0; i < rows; i++)
    for (int j = 0; j < cols; j++) m[i][j] = i * cols + j;
}
int main(void) {
  struct point ps[] = { [1].y = 5, 1, 2, [0] = { .z = 9 }, 7 };
  printf("%zu %d %d %d %d %d\\n", sizeof ps / sizeof ps[0], ps[0].z, ps[1].y, ps[1].z, ps[2].x, ps[0].x);
  int rows = 2, cols = 3;
  int m[rows][cols];
  fill(rows, cols, m);
  printf("%zu %d %d\\n", sizeof m, m[1][2], sum(4, m[0][1], m[1][0], 10, (int)'a'));
  return 0;
}`;
  expect(executeProgram('c', program)).toMatchObject({
    kind: 'executed',
    uncaughtException: undefined,
    stdout: '3 9 5 1 2 0\n24 5 111\n',
  });
});

// clang prints this output: the attributes only change warnings, and __extension__ only silences them.
test('attributes, __extension__, stdalign.h, and stdnoreturn.h give the output of clang', () => {
  const program = `#include <stdio.h>
#include <stdlib.h>
#include <stdalign.h>
#include <stdnoreturn.h>
__extension__ long long big = 1LL << 33;
static int helper(void) __attribute__((unused));
noreturn void finish(void) {
  exit(0);
}
struct rec {
  char tag;
  alignas(8) int value;
};
int main(void) {
  int x __attribute__((unused)) = 1;
  __extension__ long long local = big + x;
  printf("%lld %zu %zu %d\\n", local, alignof(struct rec), sizeof(struct rec), __alignas_is_defined);
  finish();
}`;
  expect(executeProgram('c', program)).toMatchObject({
    kind: 'executed',
    uncaughtException: undefined,
    stdout: '8589934593 8 16 1\n',
  });
});

test('va_arg stops the program when it reads an int as a double', () => {
  const program = `#include <stdarg.h>
double first(int n, ...) {
  va_list ap;
  va_start(ap, n);
  double d = va_arg(ap, double);
  va_end(ap);
  return d;
}
int main(void) {
  first(1, 2);
}`;
  expect(executeProgram('c', program)).toMatchObject({
    kind: 'executed',
    uncaughtException: 'va_arg で読んだ型（double）が、渡された引数の型（int）と合いません。',
  });
});

test('a program that draws reports its final board and the turtles its variables still reach', () => {
  const program = `#include <stdlib.h>
void draw(void) {
  Turtle *temporary = new_turtle(4, 4, "Y");
  forward(temporary);
}
int main(void) {
  Turtle *keep = new_turtle(1, 1, "G");
  draw();
  右を向く(keep);
  前に進む(keep);
  return 0;
}`;
  expect(executeProgram('c', program)).toEqual({
    kind: 'executed',
    finalBoard: ['.......', '.GG....', '.......', '.......', '....Y..', '....Y..', '.......'].join('\n'),
    finalTurtles: [{ x: 2, y: 1, color: 'G', dir: 'E' }],
    uncaughtException: undefined,
    stdout: '',
    stderr: '',
    finalFiles: {},
  });
});

// clang reports each of these programs' first error on the given line.
test.each([
  ['an undeclared function, which C99 no longer declares implicitly', 'int main(void) {\n  foo(1);\n  return 0;\n}', 2],
  ['a library function without its header', 'int main(void) {\n  printf("x");\n  return 0;\n}', 2],
  ['an integer stored in a pointer', 'int main(void) {\n  int *p = 5;\n  return 0;\n}', 2],
  ['too few arguments', 'int f(int a, int b) { return a + b; }\nint main(void) {\n  return f(1);\n}', 3],
  ['a chained comparison', 'int main(void) {\n  int a = 1;\n  return 3 > a > 1;\n}', 3],
  [
    'a second default, which clang reports at the first',
    'int main(void) {\n  switch (1) {\n  default: break;\n  default: break;\n  }\n}',
    3,
  ],
  ['a closing brace missing at the end of the file', 'int main(void) {\n  if (1) {\n    return 0;\n}\n', 4],
  ['true without stdbool.h', 'int main(void) {\n  return true;\n}', 2],
])('%s is a compile error on the line clang reports', (_title, program, line) => {
  const execution = executeProgram('c', program);
  expect(execution.kind === 'compileError' && execution.diagnostics[0].row + 1).toBe(line);
});

test.each([
  ['int a[3] = {1, 2, 3};\n  int i = 3;\n  return a[i];', '配列や確保した領域の範囲の外を読み書きしました。'],
  ['int *p = malloc(sizeof(int));\n  free(p);\n  return *p;', 'free で解放した領域を読み書きしました。'],
  ['int x = INT_MAX;\n  x++;\n  return 0;', 'int の計算の結果が、int の範囲を超えました（オーバーフロー）。'],
  ['int sum;\n  sum += 1;\n  return sum;', '値を入れていない変数（または領域）の値を読みました。'],
  ['char *s = "abc";\n  s[0] = \'x\';\n  return 0;', '文字列リテラルは書き換えられません。'],
])('undefined behavior stops the program: %s', (body, message) => {
  const program = `#include <stdlib.h>\n#include <limits.h>\nint main(void) {\n  ${body}\n}`;
  expect(executeProgram('c', program)).toMatchObject({ kind: 'executed', uncaughtException: message });
});

test('output before an assertion failure is kept, and the failure goes to standard error as macOS prints it', () => {
  const program =
    '#include <stdio.h>\n#include <assert.h>\nint main(void) {\n  printf("before\\n");\n  assert(1 == 2);\n}';
  const message = 'Assertion failed: (1 == 2), function main, file main.c, line 5.';
  expect(executeProgram('c', program)).toMatchObject({
    kind: 'executed',
    stdout: 'before\n',
    stderr: `${message}\n`,
    uncaughtException: message,
  });
});

test('a program reads standard input by numbers, words, characters, and lines, and finds its end', () => {
  const program = String.raw`#include <stdio.h>
int main(void) {
  int count, c;
  char name[8], line[8];
  int read = scanf("%d", &count);
  printf("%d %d", read, count);
  scanf("%7s", &name);
  printf(" %s", name);
  while ((c = getchar()) != '\n') printf(" [%c]", c);
  printf(" [%c]\n", ungetc(getchar(), stdin));
  while (fgets(line, sizeof line, stdin)) printf("<%s>", line);
  printf(" %d %d\n", feof(stdin) != 0, scanf("%d", &count));
}`;
  expect(executeProgram('c', program, { stdin: '12\n  Alice!?!\nlong line\nend' })).toMatchObject({
    kind: 'executed',
    stdout: '1 12 Alice!? [!] [l]\n<long li><ne\n><end> 1 -1\n',
    uncaughtException: undefined,
  });
});

test('getline counts embedded NUL bytes and reuses the buffer for a final line without a newline', () => {
  const program = String.raw`#include <stdio.h>
#include <stdlib.h>
int main(void) {
  FILE *in = fopen("in.txt", "r");
  char *line = NULL;
  size_t capacity = 0;
  long count = getline(&line, &capacity, in);
  printf("%ld %c %d %d ", count, line[2], line[count], feof(in) != 0);
  char *first = line;
  count = getline(&line, &capacity, in);
  printf("%ld %s %d %d ", count, line, first == line, feof(in) != 0);
  printf("%d", getline(&line, &capacity, in) == -1);
  free(line);
  fclose(in);
}`;
  expect(executeProgram('c', program, { files: { 'in.txt': 'a\0b\nend' } })).toMatchObject({
    kind: 'executed',
    stdout: '4 b 0 0 3 end 1 1 1',
    uncaughtException: undefined,
  });
});

test('a program moves in a file, reads what it wrote, and shows buffered text to others only after a flush', () => {
  const program = String.raw`#include <stdio.h>
int main(void) {
  char line[16];
  int number;
  FILE *in = fopen("in.txt", "r"), *out = fopen("out.txt", "w+"), *other = fopen("out.txt", "r");
  fscanf(in, "%d ", &number);
  while (fgets(line, sizeof line, in)) fprintf(out, "%d:%s", number++, line);
  printf("%d %d %ld", feof(in) != 0, fputs("x", in), ftell(out));
  printf(" %d", getc(other));
  clearerr(other);
  fflush(out);
  printf(" %c", getc(other));
  fseek(out, -4, SEEK_END);
  printf(" %c %ld", ungetc(getc(out), out), ftell(out));
  rewind(out);
  printf(" %s", fgets(line, sizeof line, out));
  fseek(out, 0, SEEK_END);
  fputs("end", out);
  printf("%d ", remove("temp.txt"));
  printf("%d %d", remove("temp.txt"), rename("in.txt", "moved.txt"));
}`;
  const result = executeProgram('c', program, { files: { 'in.txt': '7 one\ntwo\n', 'temp.txt': 'x' } });
  expect(result).toMatchObject({
    kind: 'executed',
    stdout: '1 -1 12 -1 7 t 8 7:one\n0 -1 0',
    uncaughtException: undefined,
  });
  expect(result.kind === 'executed' && result.finalFiles).toEqual({
    'moved.txt': '7 one\ntwo\n',
    'out.txt': '7:one\n8:two\nend',
  });
});

test.each([
  [
    '#include <stdio.h>\nint main(void) {\n  FILE *f = freopen("a.txt", "r", stdin);\n}',
    'ファイルの読み書き（freopen）は、この採点環境では使えません。',
  ],
  [
    '#include "mine.h"\nint main(void) { return 0; }',
    '自分で作ったヘッダや別のファイル（#include "mine.h"）は、この採点環境では使えません。',
  ],
  [
    'int main(void) {\n  int x = 1;\n  return _Generic(x, int: 1, default: 0);\n}',
    '_Genericは、この採点環境では使えません。',
  ],
  [
    '#include <stdio.h>\nstruct __attribute__((packed)) rec { char tag; int value; };\nint main(void) {\n  printf("%zu\\n", sizeof(struct rec));\n}',
    '配置や型を変える属性（packed）は、この採点環境では使えません。',
  ],
  [
    'struct rec { char tag; } __attribute__((aligned(16)));\nint main(void) { return sizeof(struct rec); }',
    '配置や型を変える属性（aligned）は、この採点環境では使えません。',
  ],
  [
    'int main(void) {\n  int x __attribute__((aligned(16))) = 1;\n  return x;\n}',
    '配置や型を変える属性（aligned）は、この採点環境では使えません。',
  ],
])('features left out of the interpreter are rejected before running: %s', (program, message) => {
  const execution = executeProgram('c', program);
  expect(execution.kind === 'compileError' && execution.diagnostics[0].message).toBe(message);
});

test('zero-sized allocations can be freed and resized', () => {
  const program = `#include <stdio.h>
#include <stdlib.h>
int main(void) {
  void *empty = malloc(0);
  void *other = calloc(0, sizeof(int));
  printf("%d %d %d\\n", empty != NULL, other != NULL, empty != other);
  free(empty);
  int *values = realloc(other, 2 * sizeof(int));
  values[0] = 17;
  values[1] = 25;
  printf("%d\\n", values[0] + values[1]);
  empty = realloc(values, 0);
  free(empty);
  free(realloc(NULL, 0));
  puts("done");
  return 0;
}`;
  expect(executeProgram('c', program)).toMatchObject({
    kind: 'executed',
    uncaughtException: undefined,
    stdout: '1 1 1\n42\ndone\n',
  });
});

test('strnlen reads a fixed-width field without requiring a terminator', () => {
  const program = String.raw`#include <stdio.h>
#include <string.h>
int main(void) {
  char field[3] = {'a', 'b', 'c'};
  printf("%zu %zu %zu", strnlen(field, 2), strnlen(field, sizeof field), strnlen("a", 3));
}`;
  expect(executeProgram('c', program)).toMatchObject({
    kind: 'executed',
    stdout: '2 3 1',
    uncaughtException: undefined,
  });
});
