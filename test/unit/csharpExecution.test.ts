import { expect, test } from 'vitest';

import { executeProgram } from '../../src/interpreter/program';

// .NET 10.0.403 (`dotnet run` on the file, culture ja-JP) prints the expected output: the shortest round-trip doubles
// and their switch to scientific notation, ja-JP's number formats, decimal's trailing zeros, and banker's rounding.
test('numbers print as .NET prints them', () => {
  const program = String.raw`double third = 1.0 / 3;
Console.WriteLine($"{third} {0.1 + 0.2} {1e16} {1e17} {0.0001} {0.00001} {2.5f * 3} {-0.0}");
Console.WriteLine($"{1234.5:N} {0.125:P} {-1234.5:C} {2.5:F0} {3.5:F0} {0.125:0.00} {7:D3} {255:X4} {1e-7:E2}");
Console.WriteLine($"[{"ab",5}|{"ab",-5}|{3.14159,8:F2}] {1.50m} {1.50m * 2} {10m / 3} {Math.Round(2.5)} {Math.Round(2.5m)}");
Console.WriteLine(string.Format("{0} + {1} = {2}", 1, 2.0, 3m) + $" {true} {'x'} {(object?)null}");
`;
  expect(executeProgram('csharp', program)).toMatchObject({
    kind: 'executed',
    uncaughtException: undefined,
    stdout: [
      '0.3333333333333333 0.30000000000000004 10000000000000000 1E+17 0.0001 1E-05 7.5 -0',
      '1,234.500 12.500% -¥1,234 2 4 0.13 007 00FF 1.00E-007',
      '[   ab|ab   |    3.14] 1.50 3.00 3.3333333333333333333333333333 2 2',
      '1 + 2 = 3 True x ',
      '',
    ].join('\n'),
  });
});

// .NET fixes these orders: a dictionary reuses the latest freed entry first, List.Sort is an unstable introsort while
// OrderBy is stable, and a seeded Random follows its subtractive generator. LINQ queries print their iterator's name.
test('collections, sorting, and seeded random numbers follow .NET', () => {
  const program = String.raw`var d = new Dictionary<string, int> { ["a"] = 1, ["b"] = 2, ["c"] = 3 };
d.Remove("a"); d.Remove("b"); d["x"] = 9; d["y"] = 8;
Console.WriteLine(string.Join(",", d.Select(kv => $"{kv.Key}={kv.Value}")));
var xs = new List<(int Key, string Name)>();
for (int i = 0; i < 20; i++) xs.Add((i % 3, "n" + i));
xs.Sort((p, q) => p.Key.CompareTo(q.Key));
Console.WriteLine(string.Join(" ", xs.Select(p => p.Name)));
Console.WriteLine(string.Join(" ", Enumerable.Range(0, 20).Select(i => (Key: i % 3, Name: "n" + i)).OrderBy(p => p.Key).Select(p => p.Name)));
var r = new Random(42);
Console.WriteLine($"{r.Next()} {r.Next(10)} {r.Next(5, 15)} {r.NextDouble()}");
object q = new List<int> { 3, 1 }.Where(x => x > 0);
Console.WriteLine($"{q} {new List<int>()} {new[] { 1 }} {(1, "a")} {new Dictionary<int, int>()}");
Console.WriteLine(System.Text.RegularExpressions.Regex.Replace("2024-05-06", @"(?<y>\d+)-(\d+)-(\d+)", "$2/$3/${'$'}{y}"));
`;
  expect(executeProgram('csharp', program)).toMatchObject({
    kind: 'executed',
    stdout: [
      'y=8,x=9,c=3',
      'n0 n15 n12 n18 n6 n9 n3 n4 n7 n10 n13 n1 n16 n19 n8 n11 n2 n14 n17 n5',
      'n0 n3 n6 n9 n12 n15 n18 n1 n4 n7 n10 n13 n16 n19 n2 n5 n8 n11 n14 n17',
      '1434747710 1 6 0.5227642760252413',
      'System.Linq.Enumerable+ListWhereIterator`1[System.Int32] System.Collections.Generic.List`1[System.Int32] System.Int32[] (1, a) System.Collections.Generic.Dictionary`2[System.Int32,System.Int32]',
      '06/2024/2024',
      '',
    ].join('\n'),
  });
});

// A type's static initializer runs at its first use, records print and compare by value, and an uncaught exception
// ends the program with its type, message, and inner exception, as .NET's unhandled-exception handler prints them.
test('static initialization, records, virtual calls, and an uncaught exception behave as in .NET', () => {
  const program = String.raw`Console.WriteLine("start");
Console.WriteLine(Registry.Count);
var p = new Point(1, 2);
var moved = p with { Y = 5 };
Console.WriteLine($"{p} {moved} {p == new Point(1, 2)} {new Line(p, moved)}");
var (x, y) = moved;
Console.WriteLine(x + y);
Shape s = new Circle(2);
Console.WriteLine($"{s.Area():F3} {s} {s.Describe()}");
throw new InvalidOperationException("stop here", new FormatException("inner"));
static class Registry { public static int Count = Init(); static int Init() { Console.WriteLine("init"); return 3; } }
record Point(int X, int Y);
record Line(Point From, Point To);
abstract class Shape { public abstract double Area(); public virtual string Describe() => "shape"; }
class Circle : Shape { double r; public Circle(double r) { this.r = r; } public override double Area() => Math.PI * r * r; public override string Describe() => "circle, not " + base.Describe(); }
`;
  const exception =
    'System.InvalidOperationException: stop here\n ---> System.FormatException: inner\n   --- End of inner exception stack trace ---';
  expect(executeProgram('csharp', program)).toMatchObject({
    kind: 'executed',
    uncaughtException: exception,
    stdout: [
      'start',
      'init',
      '3',
      'Point { X = 1, Y = 2 } Point { X = 1, Y = 5 } True Line { From = Point { X = 1, Y = 2 }, To = Point { X = 1, Y = 5 } }',
      '6',
      '12.566 Circle circle, not shape',
      '',
    ].join('\n'),
  });
});

// .NET makes a new string for each result, except where it returns one it has: an operand that the others leave as
// it is, a cached small number or enum name, an interned literal. ja-JP compares ignoring case with the rules that
// .NET adds to ICU's, and ICU's search matches between grapheme clusters, weighing `ー` after the kana before it.
// Searches compare collation elements, with their case bits and with compatibility characters' root expansions.
test('strings are the same object and compare as in .NET', () => {
  const program = String.raw`static bool R(object a, object b) => ReferenceEquals(a, b);
string b = "a"; string e = ""; int i = 1;
string c = b + "b";
Console.WriteLine($"{R(c, "ab")} {R(c + e, c)} {R(c + e + e + e + e, c)} {R($"{c}{e}", c)} {R($"{c,0}", c)} {R(c.Trim(), c)} {R(c.ToUpper().ToLower(), c)}");
Console.WriteLine($"{R(i.ToString(), "" + i)} {R(299.ToString(), 299.ToString())} {R(300.ToString(), 300.ToString())} {R(true.ToString(), "True")} {R(DayOfWeek.Monday.ToString(), DayOfWeek.Monday.ToString())} {R(c.Split(',')[0], c)} {R(string.Join(",", new[] { c }), c)}");
Console.WriteLine($"{string.Compare("カ", "ガ", true)} {string.Compare("ｱ", "ァ", true)} {string.Compare("Ａ", "ａ", true)} {string.Compare("ー", "ｰ", true)} {string.Equals("ぷー", "ぷう", StringComparison.CurrentCultureIgnoreCase)} {"ルﾟu".IndexOf("ル")} {"ァヽb".IndexOf("ヽb")} {"­カ".IndexOf("カ")} {"abcabc".LastIndexOf("bc", 6)}");
var ic = StringComparison.CurrentCultureIgnoreCase;
Console.WriteLine($"{string.Compare("ﾩ", "ㄹ")} {"ﾩ".StartsWith("ㄹ")} {"ǆ".StartsWith("d", ic)} {"ŀ".StartsWith("l", ic)} {"㍢".StartsWith("1", ic)} {"㍢".EndsWith("点", ic)} {"㌀".StartsWith("あ", ic)}");
`;
  expect(executeProgram('csharp', program)).toMatchObject({
    kind: 'executed',
    stdout: [
      'False True False True False True False',
      'True True False True True True True',
      '-1 -1 0 0 True -1 -1 1 4',
      '0 False True False True False True',
      '',
    ].join('\n'),
  });
});

// Roslyn's Japanese messages, each on the row it reports. Roslyn reports the unassigned local last, as its flow
// analysis runs after binding, which the sorting by row hides.
test('compile errors carry Roslyn codes and messages', () => {
  const program = `int count = "3";
string name;
Console.WriteLine(name);
Console.WriteLine(Twice(2, 3));
"x".Jump();
static int Twice(int x) { if (x > 0) return x * 2; }
`;
  const result = executeProgram('csharp', program);
  expect(result.kind).toBe('compileError');
  if (result.kind !== 'compileError') return;
  expect(result.diagnostics.toSorted((a, b) => a.row - b.row)).toEqual([
    { row: 0, message: "CS0029: 型 'string' を 'int' に暗黙的に変換できません" },
    { row: 2, message: "CS0165: 未割り当てのローカル変数 'name' が使用されました" },
    { row: 3, message: "CS1501: 引数 2 を指定するメソッド 'Twice' のオーバーロードはありません" },
    {
      row: 4,
      message:
        "CS1061: 'string' に 'Jump' の定義が含まれておらず、型 'string' の最初の引数を受け付けるアクセス可能な拡張メソッド 'Jump' が見つかりませんでした。using ディレクティブまたはアセンブリ参照が不足していないことを確認してください",
    },
    { row: 5, message: "CS0161: 'Twice(int)': 値を返さないコード パスがあります" },
  ]);
});

test.each([
  'Console.WriteLine("x")\nConsole.WriteLine("y");',
  'int x = 1, y = 2;\nx + y;',
  'int x = 1;\nx > 1 ? 1 : 2;',
  'int x = 1;\nif (x > 0) x * 2;',
])('reports a syntax error where parsing stops: %s', (program) => {
  const result = executeProgram('csharp', program);
  expect(result.kind).toBe('compileError');
  if (result.kind === 'compileError') expect(result.diagnostics[0]?.row).toBe(1);
});

test.each([
  {
    program: 'Console.WriteLine("x")',
    expected: { row: 0, message: 'CS1002: ; が必要です' },
  },
  { program: 'int x = 5\nint y = 6;\n', expected: { row: 0, message: "CS1003: 構文エラーです。',' が必要です" } },
  { program: 'if (true {\n  Console.WriteLine(1);\n}\n', expected: { row: 0, message: 'CS1026: ) が必要です' } },
  {
    program: 'for (int i = 0; i < 3; i++)\n{\n    Console.WriteLine(i);\n',
    expected: { row: 2, message: 'CS1513: } が必要です' },
  },
  { program: 'int x = 3 +;\n', expected: { row: 0, message: "CS1525: ';' は無効です" } },
  {
    program: 'class P { static void Main() { int x = 1; x switch { 1 => 2, _ => 3 } } }',
    expected: { row: 0, message: 'CS1002: ; が必要です' },
  },
  {
    program: 'class P { static void Main() { int x = 1; x is 1 switch { true => 2, _ => 3 }; } }',
    expected: { row: 0, message: expect.stringContaining('CS0201') },
  },
  ...['x', 'x++; x', '{ x++; } x', 'switch (x) { case 1: break; } x', 'if (x > 0) x', 'M(value: x)'].map((operand) => ({
    program: `class P { static int M(int value)=>value; static void Main() { int x = 1; switch (x) { case 1: ${operand} switch { 1 => 2, _ => 3 }; break; } } }`,
    expected: { row: 0, message: expect.stringContaining('CS0201') },
  })),
  ...['1', 'x + 1', 'M()', '(x)', 'if (x > 0) x', 'for (;;) x', 'lock (new object()) x', 'using (null) x'].map(
    (operand) => ({
      program: `class P { static int M()=>1; static void Main() { int x = 1;\n${operand} switch { 1 => 2, _ => 3 }; } }`,
      expected: { row: 1, message: expect.stringContaining('CS0201') },
    })
  ),
  ...['x switch { _ => 1 };', 'x switch { 1 => 2, _ => 3 };', 'x.ToString;'].flatMap((statement) =>
    [`int x = 1, y = 2;\n${statement}\n`, `class P { static void Main() { int x = 1;\n${statement}\n} }`].map(
      (program) => ({
        program,
        expected: {
          row: 1,
          message:
            'CS0201: 代入、呼び出し、インクリメント、デクリメント、新しいオブジェクトの式のみがステートメントとして使用できます',
        },
      })
    )
  ),
])('a syntax error is reported as Roslyn reports it: $expected.message', ({ program, expected }) => {
  expect(executeProgram('csharp', program)).toEqual({ kind: 'compileError', diagnostics: [expected] });
});

// Learners' programs run in a browser's interpreter worker: work that the host cannot interrupt (a backtracking regex, a lazy
// sequence, a culture search) must count against the budget, and a run must not see what an earlier run did.
test('hostile programs stop within the limits, and runs share no state', () => {
  for (const program of [
    'Console.WriteLine(System.Text.RegularExpressions.Regex.IsMatch(new string(\'a\', 40) + "!", "^(a+)+$"));',
    'Console.WriteLine(Enumerable.Range(0, int.MaxValue).Count());',
    'var s = new string(\'あ\', 999999); Console.WriteLine(s.IndexOf(s + "い"));',
  ]) {
    // Which limit stops the program first depends on the machine's speed.
    expect(executeProgram('csharp', program)).toMatchObject({
      kind: 'limitExceeded',
      limit: expect.stringMatching(/^(operations|time)$/),
    });
  }
  expect(
    executeProgram(
      'csharp',
      'var s = new string(\'あ\', 999999); Console.WriteLine($"{s.EndsWith("い")} {s.StartsWith(s + "い")}");'
    )
  ).toMatchObject({ kind: 'executed', stdout: 'False False\n' });
  // .NET 10 gives these hash codes to the first objects of every run; an interpolated string's buffer takes one.
  const hashCodes =
    'Console.WriteLine($"{new object().GetHashCode()} {new object().GetHashCode()}"); Console.WriteLine(new object().GetHashCode());';
  for (let run = 0; run < 2; run++)
    expect(executeProgram('csharp', hashCodes)).toMatchObject({ stdout: '58225482 54267293\n33574638\n' });
});

// Console reads standard input and writes standard error, and System.IO works on the run's virtual file system, whose
// working directory is `/`. A StreamWriter holds 1024 characters, then its FileStream 4096 bytes, as .NET's do, so
// what a program never flushes is lost.
test('standard input, standard error, and files behave as in .NET', () => {
  const reading = String.raw`int n = int.Parse(Console.ReadLine()!);
int[] xs = Console.ReadLine()!.Split(' ').Select(int.Parse).ToArray();
Console.WriteLine($"{n} {xs.Sum()} {Console.ReadLine() == null}");
Console.Error.WriteLine("warning");
File.WriteAllLines("out/a.txt", xs.Select(x => $"{x * x}"));
`;
  const read = executeProgram('csharp', reading, { stdin: '3\n1 2 3\n' });
  expect(read).toMatchObject({
    kind: 'executed',
    stdout: '3 6 True\n',
    stderr:
      "warning\nUnhandled exception. System.IO.DirectoryNotFoundException: Could not find a part of the path '/out/a.txt'.\n",
  });
  expect(read.kind === 'executed' && read.finalFiles).toEqual({});
  const files = String.raw`Directory.CreateDirectory("out");
File.WriteAllLines("out/a.txt", new[] { "1", "4" });
File.AppendAllText("out/a.txt", "9");
Console.WriteLine(string.Join("+", File.ReadAllLines("out/a.txt")));
var w = new StreamWriter("out/b.txt");
w.Write(new string('x', 5000));
Console.WriteLine($"{File.ReadAllText("out/b.txt").Length} {Path.GetExtension("out/b.txt")}");
try { File.ReadAllText("none.txt"); } catch (FileNotFoundException e) { Console.WriteLine(e.Message); }
using (var u = new StreamWriter("out/c.txt")) u.Write("kept");
var lost = new StreamWriter("out/d.txt");
lost.Write("lost");
`;
  expect(executeProgram('csharp', files)).toMatchObject({
    kind: 'executed',
    uncaughtException: undefined,
    stdout: "1+4+9\n0 .txt\nCould not find file '/none.txt'.\n",
    finalFiles: { 'out/a.txt': '1\n4\n9', 'out/b.txt': '', 'out/c.txt': 'kept', 'out/d.txt': '' },
  });
});

// A line sequence opens its path at the call but reads only as it is enumerated, so standard input stays shared, and a
// reader skips one byte order mark at its start, keeping a second one as text.
test('File line readers read standard input and byte order marks as .NET does', () => {
  const program = String.raw`var lines = File.ReadLines("/dev/stdin");
Console.WriteLine(Console.ReadLine());
foreach (var line in lines) { Console.WriteLine(line); break; }
Console.WriteLine(Console.ReadLine());
foreach (var line in lines) Console.WriteLine("again " + line);
Console.WriteLine($"{File.ReadAllLines("bom.txt")[0].Length} {File.ReadAllText("bom.txt").Length}");
try { File.ReadLines("/missing/a.txt"); } catch (DirectoryNotFoundException e) { Console.WriteLine(e.Message); }
`;
  const byteOrderMark = String.fromCodePoint(0xfe_ff);
  const files = { 'bom.txt': `${byteOrderMark}${byteOrderMark}x` };
  expect(executeProgram('csharp', program, { stdin: 'a\nb\nc\nd\n', files })).toMatchObject({
    kind: 'executed',
    uncaughtException: undefined,
    stdout: "a\nb\nc\nagain d\n2 2\nCould not find a part of the path '/missing/a.txt'.\n",
  });
});

// One thread runs every task: Task.Run work waits until the running code awaits, timers fire by a virtual clock, and
// WhenAll gathers exceptions in the order the tasks faulted. A blocking wait runs the other work on its own stack, so
// one nested in a wait that has ended is unavailable. A wait that nothing can end is a deadlock, an error.
test('async methods and tasks run in a fixed order', () => {
  const program = String.raw`var slow = Work("slow", 30);
var fast = Work("fast", 10);
var run = Task.Run(() => { Console.WriteLine("run"); return 7; });
Console.WriteLine("main");
int[] results = await Task.WhenAll(slow, fast);
Console.WriteLine($"{string.Join(",", results)} {await run}");
try { await Task.WhenAll(Fail("a"), Fail("b")); }
catch (Exception e) { Console.WriteLine(e.Message); }
await foreach (var n in Count(2)) Console.WriteLine($"n{n}");

static async Task<int> Work(string name, int ms)
{ Console.WriteLine($"{name} start"); await Task.Delay(ms); Console.WriteLine($"{name} end"); return ms; }

static async Task Fail(string message)
{ await Task.Delay(message == "a" ? 30 : 1); throw new InvalidOperationException(message); }

static async IAsyncEnumerable<int> Count(int count)
{ for (int i = 0; i < count; i++) { await Task.Delay(1); yield return i; } }
`;
  expect(executeProgram('csharp', program)).toMatchObject({
    kind: 'executed',
    uncaughtException: undefined,
    stdout: ['slow start', 'fast start', 'main', 'run', 'fast end', 'slow end', '30,10 7', 'b', 'n0', 'n1', ''].join(
      '\n'
    ),
  });
  expect(
    executeProgram('csharp', 'Console.WriteLine("wait");\nawait new TaskCompletionSource().Task;\n')
  ).toMatchObject({
    kind: 'executed',
    stdout: 'wait\n',
    uncaughtException: 'デッドロックが起きました。すべてのスレッドやタスクが待ったままで、どれも先に進めません。',
  });
  const blocking = String.raw`await Helper();
var inner = Task.Run(() => { var x = Task.Run(() => 5).Result; Console.WriteLine($"inner {x}"); });
inner.Wait();
Console.WriteLine(Task.Delay(3).ContinueWith(_ => Task.Run(() => 7).Result).Result);

static async Task Helper()
{ await Task.Delay(10); Console.WriteLine($"helper {Compute().Result}"); }

static async Task<int> Compute()
{ await Task.Delay(5); return 3; }
`;
  expect(executeProgram('csharp', blocking)).toMatchObject({
    kind: 'executed',
    stdout: 'helper 3\ninner 5\n7\n',
  });
  const buried = 'var never = new TaskCompletionSource();\nTask.Run(() => never.Task.Wait()).Wait(100);\n';
  expect(executeProgram('csharp', buried)).toMatchObject({
    kind: 'compileError',
    diagnostics: [
      {
        message:
          'タスクの中でのブロッキング待機（Wait、Result、GetResult、WaitAll、WaitAny）は、この採点環境では使えません。',
      },
    ],
  });
});

// A program's awaiter gets the continuation after the method suspends, so a synchronous call of it resumes the method
// inside OnCompleted; a struct awaiter's OnCompleted runs on a copy; a continuation invoked after its method ended
// throws as .NET's does, and one that nothing invokes leaves a deadlock.
test('awaits of awaiters that the program declares resume through their continuations', () => {
  const program = String.raw`using System.Runtime.CompilerServices;
Console.WriteLine(await new Now(1) + await new Later(2));
Console.WriteLine(await "four");
dynamic d = new Now(5);
Console.WriteLine(await d);
var counter = new Counter();
Console.WriteLine(await counter);
try { await new Now(-1); } catch (InvalidOperationException e) { Console.WriteLine(e.Message); }
await Once();
await Task.Delay(1);
Later.Saved!();
static async Task Once() => Console.WriteLine(await new Later(6));
static class Ext { public static TaskAwaiter<int> GetAwaiter(this string s) => Task.FromResult(s.Length).GetAwaiter(); }
class Now(int value) : INotifyCompletion
{
    public Now GetAwaiter() => this;
    public bool IsCompleted => false;
    public int GetResult() => value < 0 ? throw new InvalidOperationException("bad") : value;
    public void OnCompleted(Action c) { Console.WriteLine("in"); c(); Console.WriteLine("out"); }
}
class Later(int value) : INotifyCompletion
{
    public static Action? Saved;
    public Later GetAwaiter() => this;
    public bool IsCompleted => false;
    public int GetResult() => value;
    public void OnCompleted(Action c) { Saved = c; Task.Delay(10).ContinueWith(_ => c()); }
}
class Counter { public CounterAwaiter GetAwaiter() => new(); }
struct CounterAwaiter : INotifyCompletion
{
    int calls;
    public bool IsCompleted => ++calls > 1;
    public int GetResult() => calls;
    public void OnCompleted(Action c) { calls += 100; Task.Run(c); }
}
`;
  expect(executeProgram('csharp', program)).toMatchObject({
    kind: 'executed',
    stdout: ['in', 'out', '3', '4', 'in', '5', 'out', '1', 'in', 'bad', 'out', '6', ''].join('\n'),
    uncaughtException: 'System.NullReferenceException: Object reference not set to an instance of an object.',
  });
  const never = String.raw`using System.Runtime.CompilerServices;
await new Never();
class Never : INotifyCompletion
{
    public Never GetAwaiter() => this;
    public bool IsCompleted => false;
    public void GetResult() { }
    public void OnCompleted(Action c) => Console.WriteLine("dropped");
}
`;
  expect(executeProgram('csharp', never)).toMatchObject({
    kind: 'executed',
    stdout: 'dropped\n',
    uncaughtException: 'デッドロックが起きました。すべてのスレッドやタスクが待ったままで、どれも先に進めません。',
  });
});

// Unsafe code, with `AllowUnsafeBlocks`, reads and writes through pointers to locals, fixed arrays and strings, stack
// buffers, and struct fields, reinterpreting bytes little-endian as .NET does; without it, `unsafe` is CS0227.
test('unsafe code runs with pointers, fixed, and stackalloc', () => {
  const program = String.raw`#:property AllowUnsafeBlocks=true
unsafe
{
    int x = 5;
    int* p = &x;
    *p += 2;
    Console.WriteLine($"{x} {*p} {p == &x} {p != null}");
    int[] a = { 1, 2, 3, 4 };
    fixed (int* q = a)
    {
        int* r = q + 1;
        *r = 20;
        r++;
        r[1] = 40;
        Console.WriteLine($"{*q} {q[1]} {*(q + 2)} {r - q} {r > q}");
        for (int* s = q; s < q + a.Length; s++) *s *= 10;
    }
    Console.WriteLine(string.Join(",", a));
    int* buf = stackalloc int[3];
    for (int i = 0; i < 3; i++) buf[i] = i * i;
    Console.WriteLine(buf[0] + buf[1] + buf[2]);
    Point pt = new Point { X = 1, Y = 2 };
    Point* pp = &pt;
    pp->X = 9;
    (*pp).Y = 8;
    Console.WriteLine($"{pt.X} {pt.Y} {pp->X + pp->Y}");
    Console.WriteLine($"{sizeof(Point)} {sizeof(int*) } {sizeof(long)}");
    fixed (char* c = "hello") Console.WriteLine(c[1]);
    byte* bp = (byte*)&x;
    Console.WriteLine(bp[0]);
    void* vp = &x;
    Console.WriteLine(*(int*)vp);
    delegate*<int, int> f = &Twice;
    Console.WriteLine(f(21));
    delegate*<ref int, int> increment = &Increment;
    int count = 1;
    Console.WriteLine($"{increment(ref count)} {count}");
    int** pp2 = &p;
    **pp2 = 100;
    Console.WriteLine(x);
}
static int Twice(int v) => v * 2;
static int Increment(ref int v) => ++v;
struct Point { public int X; public int Y; }
`;
  expect(executeProgram('csharp', program)).toMatchObject({
    kind: 'executed',
    uncaughtException: undefined,
    stdout: [
      '7 7 True True',
      '1 20 3 2 True',
      '10,200,30,400',
      '5',
      '9 8 17',
      '8 8 8',
      'e',
      '7',
      '7',
      '42',
      '2 2',
      '100',
      '',
    ].join('\n'),
  });
  expect(executeProgram('csharp', 'unsafe { int x = 1; }\n')).toEqual({
    kind: 'compileError',
    diagnostics: [{ row: 0, message: 'CS0227: アンセーフ コードは /unsafe でコンパイルした場合のみ有効です' }],
  });
});

// A `dynamic` operation binds when it runs, to the types of the values: overloads, operators, and members, with the
// runtime binder's messages for what does not bind. The runtime binder finds no extension methods.
test('dynamic values bind at run time as .NET binds them', () => {
  const program = String.raw`dynamic a = 3, s = "x";
dynamic p = new P { X = 2 };
p.X = p.X * 3;
a += 10;
a++;
Console.WriteLine($"{s + a} {p.Show(5)} {p.Show("v")} {a == 14} {Math.Max(a, 100)}");
try { s.Missing(); } catch (Exception e) { Console.WriteLine(e.Message); }
try { Console.WriteLine(a - s); } catch (Exception e) { Console.WriteLine(e.Message); }
try { int k = s; } catch (Exception e) { Console.WriteLine(e.Message); }
dynamic none = null;
none.ToString();
class P
{ public int X { get; set; } public string Show(string v) => "s:" + v; public string Show(int v) => "i:" + v; }
`;
  expect(executeProgram('csharp', program)).toMatchObject({
    kind: 'executed',
    stdout: [
      'x14 i:5 s:v True 100',
      "'string' does not contain a definition for 'Missing'",
      "Operator '-' cannot be applied to operands of type 'int' and 'string'",
      "Cannot implicitly convert type 'string' to 'int'",
      '',
    ].join('\n'),
    uncaughtException:
      'Microsoft.CSharp.RuntimeBinder.RuntimeBinderException: Cannot perform runtime binding on a null reference',
  });
  expect(executeProgram('csharp', 'dynamic d = new List<int>();\nd.Select(x => x);\n')).toMatchObject({
    kind: 'compileError',
    diagnostics: [{ row: 1, message: expect.stringContaining('CS1977') }],
  });
});

// `?.` and invoking a delegate work on `dynamic` values, a call passes `ref` and `out` variables, and `await` takes a
// task held as `dynamic`. The runtime binder's messages beyond the common failures, as an argument that does not
// convert, are unavailable, and so is a `dynamic` index into a statically typed value's indexer.
test('dynamic invocations, ref arguments, and await bind at run time as .NET binds them', () => {
  const program = String.raw`dynamic c = new C(), none = null, f = (Func<int, int>)(x => x + 1);
Console.WriteLine($"{c?.Name} {none?.Name == null} {f(2)}");
int got, count = 1;
c.Get(5, out got);
c.Inc(ref count);
Console.WriteLine($"{got} {count} {await (dynamic)Later()}");
try { var nothing = c.Inc(ref count); } catch (Exception e) { Console.WriteLine(e.Message); }
Console.WriteLine(f(1));
static async Task<string> Later() { await Task.Yield(); return "later"; }
class C {
    public string Name => "c";
    public void Get(int x, out int y) { y = x * 3; }
    public void Inc(ref int x) { x++; }
}
`;
  expect(executeProgram('csharp', program)).toMatchObject({
    kind: 'executed',
    stdout: ['c True 3', '15 2 later', "Cannot implicitly convert type 'void' to 'object'", '2', ''].join('\n'),
  });
  expect(
    executeProgram('csharp', 'dynamic f = (Func<int, int>)(x => x + 1);\ntry { f("x"); } catch (Exception e) { }\n')
  ).toEqual({
    kind: 'compileError',
    diagnostics: [
      { row: 1, message: '実行時バインディングが CS1503 になる dynamic 操作は、この採点環境では使えません。' },
    ],
  });
  expect(executeProgram('csharp', 'dynamic d = 1;\nint.TryParse(d, out var n);\n')).toMatchObject({
    kind: 'compileError',
    diagnostics: [{ row: 1, message: "CS8197: 暗黙的に型指定された out 変数 'n' の型を推論できません。" }],
  });
  expect(executeProgram('csharp', 'var l = new List<int> { 1 };\ndynamic d = 0;\nConsole.WriteLine(l[d]);\n')).toEqual({
    kind: 'compileError',
    diagnostics: [
      { row: 2, message: '型の決まった値のインデクサーへの `dynamic` の添字は、この採点環境では使えません。' },
    ],
  });
});

// A TypedReference refers to a variable, whose exact type `__refvalue` checks when it runs; as a ref struct, it may
// not be boxed or captured by a lambda. A UTF-8 string literal is a ReadOnlySpan<byte>, another ref struct.
test('typed references and UTF-8 string literals behave as ref structs do in .NET', () => {
  const program = String.raw`int x = 1;
TypedReference r = __makeref(x);
__refvalue(r, int) += 4;
Console.WriteLine($"{x} {__reftype(r)} {TypedReference.ToObject(r)}");
try { Console.WriteLine(__refvalue(r, long)); } catch (InvalidCastException e) { Console.WriteLine(e.Message); }
`;
  expect(executeProgram('csharp', program)).toMatchObject({
    kind: 'executed',
    stdout: ['5 System.Int32 5', 'Specified cast is not valid.', ''].join('\n'),
  });
  const utf8 = String.raw`var b = "hé"u8 + "!"u8;
Console.WriteLine($"{b.Length} {b[1]} {b.ToString()} {string.Join(",", b.ToArray())}");
foreach (var x in b.Slice(1)) Console.Write(x + " ");
Console.WriteLine(System.Text.Encoding.UTF8.GetString(b));
`;
  expect(executeProgram('csharp', utf8)).toMatchObject({
    kind: 'executed',
    stdout: ['4 195 System.ReadOnlySpan<Byte>[4] 104,195,169,33', '195 169 33 hé!', ''].join('\n'),
  });
  expect(
    executeProgram(
      'csharp',
      'int x = 1;\nvar r = __makeref(x);\nobject o = r;\nFunc<int> f = () => __refvalue(r, int);\n'
    )
  ).toEqual({
    kind: 'compileError',
    diagnostics: [
      { row: 2, message: "CS0029: 型 'System.TypedReference' を 'object' に暗黙的に変換できません" },
      {
        row: 3,
        message:
          "CS4013: 型 'TypedReference' のインスタンスは、入れ子になった関数、クエリ式、反復子ブロック、または非同期メソッドの中では使用できません",
      },
    ],
  });
});

// A Main returning a task is an entry point whose task the program waits for; an async one returning void or int is
// not.
test('a class Main returning Task or Task<int> runs as the entry point and is waited for', () => {
  const program = String.raw`class Program {
    static async Task<int> Main(string[] args) {
        Console.WriteLine(args.Length);
        await Task.Delay(1);
        Console.WriteLine("after");
        throw new InvalidOperationException("boom");
    }
}
`;
  expect(executeProgram('csharp', program)).toMatchObject({
    kind: 'executed',
    stdout: ['0', 'after', ''].join('\n'),
    stderr: 'Unhandled exception. System.InvalidOperationException: boom\n',
  });
  expect(
    executeProgram(
      'csharp',
      'class Program {\n    static async Task Main() {\n        await Task.Delay(1);\n        Console.WriteLine("done");\n    }\n}\n'
    )
  ).toMatchObject({ kind: 'executed', stdout: 'done\n', stderr: '' });
  expect(
    executeProgram('csharp', 'class Program {\n    static async void Main() { await Task.Delay(1); }\n}\n')
  ).toEqual({
    kind: 'compileError',
    diagnostics: [
      { row: 1, message: 'CS4009: エントリ ポイントを返す void または int を async にすることはできません' },
      { row: 0, message: "CS5001: プログラムは、エントリ ポイントに適切な静的 'Main' メソッドを含んでいません" },
    ],
  });
});

// `#line` moves the rows that compile errors and `[CallerLineNumber]` report, and directive errors come with the
// syntax errors in row order.
test('#line maps rows and caller line numbers, and unbalanced #if and #region report, as Roslyn does', () => {
  const caller = String.raw`using System.Runtime.CompilerServices;
#line 100
Show();
#line hidden
Show();
#line default
Show();
static void Show([CallerLineNumber] int line = 0) => Console.WriteLine(line);
`;
  expect(executeProgram('csharp', caller)).toMatchObject({ kind: 'executed', stdout: '100\n102\n7\n' });
  const errors =
    'int a = "x";\n#line 200\nint b = "y";\n#line (1,1)-(5,60) "f.cs"\nint c = "z";\n#line default\nint d = "w";\n';
  const conversion = "CS0029: 型 'string' を 'int' に暗黙的に変換できません";
  expect(executeProgram('csharp', errors)).toEqual({
    kind: 'compileError',
    diagnostics: [0, 199, 0, 6].map((row) => ({ row, message: conversion })),
  });
  expect(executeProgram('csharp', 'Console.WriteLine(1);\n#line 40\nint x = 1\n#line bad\n')).toEqual({
    kind: 'compileError',
    diagnostics: [
      { row: 39, message: 'CS1002: ; が必要です' },
      { row: 40, message: 'CS1576: #line ディレクティブの行数が指定されていないか、無効です' },
    ],
  });
  expect(executeProgram('csharp', '#if A\n#region r\n#endif\n#endregion\nConsole.WriteLine(1);\n')).toEqual({
    kind: 'compileError',
    diagnostics: [
      { row: 2, message: 'CS1038: #endregion ディレクティブが必要です' },
      { row: 5, message: 'CS1027: #endif ディレクティブ が必要です' },
    ],
  });
});

// A property or indexer returning by reference names the variable its getter returns, which assignments, `++`, and
// ref arguments write through; a `ref readonly` one is read-only.
test('properties and indexers returning by reference read and write the variable they return', () => {
  const program = String.raw`class Buffer {
    private int[] items = new int[3];
    private int count = 10;
    public ref int this[int i] => ref items[i];
    public ref int Count { get { return ref count; } }
    public ref readonly int Fixed => ref count;
    public string Show() => string.Join(",", items) + " " + count;
}
class Program {
    static void Inc(ref int x) => x++;
    static void Main() {
        var b = new Buffer();
        b[0] = 5;
        b[0]++;
        b[1] += 3;
        Inc(ref b.Count);
        ref int last = ref b[2];
        last = 7;
        Console.WriteLine(b.Show() + " " + b.Fixed);
    }
}
`;
  expect(executeProgram('csharp', program)).toMatchObject({ kind: 'executed', stdout: '6,3,7 11 11\n' });
  const errors = String.raw`class C {
    int f;
    public ref readonly int A => ref f;
    public ref int B => ref A;
    void M() { A = 1; ref int r = ref A; }
    static void Main() { }
}
`;
  expect(executeProgram('csharp', errors)).toEqual({
    kind: 'compileError',
    diagnostics: [
      {
        row: 3,
        message:
          "CS8333: プロパティ 'A' は読み取り専用の変数であるため、書き込み可能な参照によって返すことはできません",
      },
      {
        row: 4,
        message:
          "CS8331: プロパティ に割り当てることができません。'A' は読み取り専用変数であるため、ref 割り当ての右辺として使用することはできません。",
      },
      {
        row: 4,
        message:
          "CS8329: プロパティ 'A' は、読み取り専用の変数であるため、ref 値または out 値として使用することはできません",
      },
    ],
  });
  expect(
    executeProgram(
      'csharp',
      'class C {\n    int f;\n    public ref int D { get => ref f; set { } }\n    static void Main() { }\n}\n'
    )
  ).toEqual({
    kind: 'compileError',
    diagnostics: [{ row: 2, message: 'CS8147: 参照渡しで返すプロパティは set アクセサーを持つことができません' }],
  });
});

// C# 14 extension blocks declare settable properties, whose setter takes the receiver (by reference for a `ref`
// receiver), and operators of the type they extend; members that need storage or a constructor are errors.
test('extension blocks declare settable properties and operators', () => {
  const program = String.raw`struct Vector {
    public int X, Y;
    public Vector(int x, int y) { X = x; Y = y; }
    public override string ToString() => $"<{X}, {Y}>";
}
class Counter { public int N; }
static class Ext {
    static int created;
    extension(Counter c) { public int Value { get => c.N; set => c.N = value; } }
    extension(Counter) { public static int Created { get => created; set => created = value; } }
    extension(ref Vector v) {
        public int Sum { get => v.X + v.Y; set { v.X = value - v.Y; } }
        public void operator +=(int k) { v.X += k; v.Y += k; }
    }
    extension(Vector) {
        public static Vector operator +(Vector a, Vector b) => new Vector(a.X + b.X, a.Y + b.Y);
        public static bool operator ==(Vector a, Vector b) => a.X == b.X && a.Y == b.Y;
        public static bool operator !=(Vector a, Vector b) => !(a == b);
    }
}
class Program {
    static void Main() {
        var c = new Counter();
        c.Value = 5;
        c.Value++;
        Counter.Created += 2;
        var v = new Vector(1, 2);
        v.Sum = 10;
        v += 1;
        var w = v + new Vector(1, 1);
        w += new Vector(0, 1);
        Console.WriteLine($"{c.N} {Counter.Created} {v} {w} {v == w} {v != w}");
    }
}
`;
  expect(executeProgram('csharp', program)).toMatchObject({
    kind: 'executed',
    stdout: '6 2 <9, 3> <10, 5> False True\n',
  });
  expect(
    executeProgram(
      'csharp',
      'static class Ext {\n    extension(string s) {\n        public int f;\n    }\n}\nclass P { static void Main() { } }\n'
    )
  ).toEqual({
    kind: 'compileError',
    diagnostics: [{ row: 2, message: 'CS9282: このメンバーは拡張ブロックでは使用できません' }],
  });
  expect(
    executeProgram(
      'csharp',
      'static class Ext {\n    extension(string s) {\n        public int Len { init { } get => s.Length; }\n        public static int operator +(int a, int b) => a;\n    }\n}\nclass P { static void Main() { } }\n'
    )
  ).toEqual({
    kind: 'compileError',
    diagnostics: [
      { row: 2, message: "CS9304: 'Ext.extension(string).Len': 拡張ブロックで init のみのアクセサーを宣言できません" },
      { row: 3, message: 'CS9319: 2 項演算子のパラメーターの 1 つは、拡張型である必要があります。' },
    ],
  });
});

// A generic extension block's operators infer the block's type arguments from the operands; extension operators come
// from the namespaces in scope; and a readonly field is a `ref` receiver only in its type's constructor.
test('extension operators infer generic blocks, follow the namespaces in scope, and guard readonly receivers', () => {
  const program = String.raw`using Ops;
var box = new Box<string>("a") + new Box<string>("b");
var pair = new Pair<int, string>(2, "x") * 3;
Console.WriteLine($"{box.Value} {pair.First} {pair.Second} {(-new Box<int>(4)).Value}");
public record Box<T>(T Value);
public record Pair<A, B>(A First, B Second);
namespace Ops
{
    public static class BoxOps
    {
        extension<T>(Box<T>)
        {
            public static Box<T> operator +(Box<T> x, Box<T> y) => new Box<T>((T)(object)($"{x.Value}{y.Value}"));
            public static Box<T> operator -(Box<T> x) => x;
        }
        extension<A, B>(Pair<A, B>)
        { public static Pair<A, B> operator *(Pair<A, B> p, int n) => new Pair<A, B>(p.First, p.Second); }
    }
}
`;
  expect(executeProgram('csharp', program)).toMatchObject({ kind: 'executed', stdout: 'ab 2 x 4\n' });
  expect(executeProgram('csharp', program.replace('using Ops;', ''))).toMatchObject({
    kind: 'compileError',
    diagnostics: [
      {
        row: 1,
        message: "CS0019: 演算子 '+' を 'Box<string>' と 'Box<string>' 型のオペランドに適用することはできません",
      },
      {
        row: 2,
        message: "CS0019: 演算子 '*' を 'Pair<int, string>' と 'int' 型のオペランドに適用することはできません",
      },
      { row: 3, message: "CS0023: 演算子 '-' は 'Box<int>' 型のオペランドに適用できません" },
    ],
  });
  const receiver = String.raw`new Holder().Bump();
public struct S { public int N; }
public class Holder
{ public readonly S Value; public Holder() { Value.Inc(); } public void Bump() => Value.Inc(); }
public static class Ext { extension(ref S s) { public void Inc() { s.N++; } } }
`;
  expect(executeProgram('csharp', receiver)).toMatchObject({
    kind: 'compileError',
    diagnostics: [
      {
        row: 3,
        message:
          'CS0192: 読み取り専用フィールドを ref 値または out 値として使用することはできません (コンストラクターでは可)',
      },
    ],
  });
});

test('syntax and library members beyond the grader are rejected as unavailable', () => {
  expect(executeProgram('csharp', 'using static System.Console;\nWriteLine(WindowWidth);\n')).toEqual({
    kind: 'compileError',
    diagnostics: [{ row: 1, message: 'Console.WindowWidthは、この採点環境では使えません。' }],
  });
  expect(executeProgram('csharp', 'var n = 1;\nvar c = new System.Net.Http.HttpClient();\n')).toEqual({
    kind: 'compileError',
    diagnostics: [{ row: 1, message: 'ネットワーク（System.Net）は、この採点環境では使えません。' }],
  });
  expect(executeProgram('csharp', 'new Thread(() => { }).Start();\n')).toMatchObject({
    kind: 'compileError',
    diagnostics: [{ row: 0, message: expect.stringContaining('この採点環境では使えません。') }],
  });
  // The grader has the invariant culture and ja-JP only.
  expect(
    executeProgram('csharp', 'Console.WriteLine(1.5.ToString("C", new System.Globalization.CultureInfo("en-US")));\n')
  ).toMatchObject({
    kind: 'compileError',
    diagnostics: [{ row: 0, message: 'カルチャ（en-US）は、この採点環境では使えません。' }],
  });
});

// .NET normalizes by ICU's Unicode data, which the host's matches; a lone surrogate throws, and InvariantGlobalization
// has no Unicode data, so it returns the text as it is.
test('strings normalize as in .NET', () => {
  const program = String.raw`using System.Text;
string s = "é ｶﾞ ①";
Console.WriteLine($"{s.Normalize().Length} {s.Normalize(NormalizationForm.FormKC).Length} {s.Normalize(NormalizationForm.FormD).IsNormalized(NormalizationForm.FormD)} {s.IsNormalized()}");
try { "a\uD800".Normalize(); } catch (ArgumentException e) { Console.WriteLine(e.Message); }
`;
  expect(executeProgram('csharp', program)).toMatchObject({
    kind: 'executed',
    stdout: "6 5 True False\nString contains invalid Unicode code points. (Parameter 'strInput')\n",
  });
  const invariant = `#:property InvariantGlobalization=true\nConsole.WriteLine("e\\u0301".Normalize().Length);\n`;
  expect(executeProgram('csharp', invariant)).toMatchObject({ kind: 'executed', stdout: '2\n' });
});

// .NET 10.0.403 prints these: the invariant culture and ja-JP format by their own symbols, patterns, and names, a
// malformed name throws CultureNotFoundException, and any other culture is one this grader does not have.
test('the invariant culture and ja-JP format as in .NET, and another culture is unavailable', () => {
  const program = String.raw`using System.Globalization;
var ja = new CultureInfo("ja-JP");
var inv = CultureInfo.InvariantCulture;
var d = new DateTime(2024, 3, 5);
Console.WriteLine($"{1234.5.ToString("N1", inv)} {(-1234.5).ToString("C", ja)} {(-1234.5).ToString("C", inv)} {0.125.ToString("P1", inv)}");
Console.WriteLine($"{d.ToString("D", ja)} {d.ToString("D", inv)} {ja.EnglishName} {ja.DisplayName}");
CultureInfo.CurrentCulture = inv;
Console.WriteLine($"{2.5} {-3.25m} {d:d}");
try { new CultureInfo("en-"); } catch (CultureNotFoundException e) { Console.WriteLine(e.Message); }
`;
  expect(executeProgram('csharp', `${program}new CultureInfo("de-DE");`)).toEqual({
    kind: 'compileError',
    diagnostics: [{ row: 9, message: 'カルチャ（de-DE）は、この採点環境では使えません。' }],
  });
  expect(executeProgram('csharp', program)).toMatchObject({
    kind: 'executed',
    stdout: [
      '1,234.5 -¥1,234 (¤1,234.50) 12.5 %',
      '2024年3月5日 火曜日 Tuesday, 05 March 2024 Japanese (Japan) 日本語（日本）',
      '2.5 -3.25 03/05/2024',
      "Culture is not supported. (Parameter 'name')",
      'en- is an invalid culture identifier.',
      '',
    ].join('\n'),
  });
});

// .NET 10.0.403 prints these: each culture sorts by its own collation, and the invariant culture keeps ı and İ.
test('the invariant culture and ja-JP compare and change case by their own rules', () => {
  const program = String.raw`using System.Globalization;
var words = new List<string> { "zebra", "äpple", "Apple", "あい", "アイ", "ｱｲ", "ıslak", "iyi", "Éclair" };
foreach (var c in new[] { CultureInfo.InvariantCulture, new CultureInfo("ja-JP") })
{
    CultureInfo.CurrentCulture = c;
    words.Sort();
    Console.WriteLine($"[{c.Name}] {string.Join(" ", words)} {"ı".ToUpper()} {"İ".ToLower()} {char.ToUpper('i')}");
}
`;
  expect(executeProgram('csharp', program)).toMatchObject({
    kind: 'executed',
    stdout: [
      '[] Apple äpple Éclair iyi ıslak zebra あい アイ ｱｲ ı İ I',
      '[ja-JP] Apple äpple Éclair iyi ıslak zebra あい アイ ｱｲ I i I',
      '',
    ].join('\n'),
  });
});

// .NET 10.0.403 prints these: a spread converts each element of what it enumerates, an interface included, and a call
// through an interface chooses its non-generic overload over a generic one.
test('spreads convert their elements and interface overloads resolve as in .NET', () => {
  const program = String.raw`List<long> a = [..Enumerable.Range(1, 3)];
IEnumerable<int> e = new List<int> { 1, 2 };
List<double> b = [..e, ..new[] { 4 }];
List<object> c = [.."ab"];
IG g = new C();
g.G(5);
g.G("x");
Console.WriteLine($"{a.Count} {b[2]} {c[1]}");
interface IG { void G<T>(T x); void G(int x); }
class C : IG { public void G<T>(T x) => Console.WriteLine($"gen {x}"); public void G(int x) => Console.WriteLine($"int {x}"); }
`;
  expect(executeProgram('csharp', program)).toMatchObject({ kind: 'executed', stdout: 'int 5\ngen x\n3 4 b\n' });
});

// .NET 10.0.403 prints these: an error the runtime raises in a try body that awaits, before or after the await, goes to
// the try's catch clause, as a thrown exception does.
test('runtime exceptions in a try body that awaits are caught as in .NET', () => {
  const program = String.raw`int z = 0;
try { Console.WriteLine(1 / z); await Task.Delay(1); } catch (DivideByZeroException) { Console.WriteLine("dz"); }
try { await Task.Delay(1); int.Parse("x"); } catch (FormatException e) { Console.WriteLine(e.Message); }
Console.WriteLine(await F());
static async Task<string> F() { try { await Task.Yield(); var a = new int[1]; return a[2].ToString(); } catch (Exception e) { return e.GetType().Name; } }
`;
  expect(executeProgram('csharp', program)).toMatchObject({
    kind: 'executed',
    stdout: "dz\nThe input string 'x' was not in a correct format.\nIndexOutOfRangeException\n",
  });
});

// .NET names an iterator's class by the compiler's member ordinals, which this grader does not reproduce; the
// rejection points at the statement that formats the iterator, even when the library calls ToString itself.
test("printing a program's iterator is unavailable at the statement that prints it", () => {
  expect(
    executeProgram(
      'csharp',
      'Console.WriteLine("a");\nConsole.WriteLine(P());\nIEnumerable<int> P() { yield return 1; }\n'
    )
  ).toEqual({
    kind: 'compileError',
    diagnostics: [
      { row: 1, message: '反復子メソッドが返すオブジェクトの ToString と GetTypeは、この採点環境では使えません。' },
    ],
  });
});

// A library awaiter's OnCompleted is rejected where a program calls it itself, while the run goes on until that call.
test("a program's own call of a library awaiter's OnCompleted is unavailable at its line", () => {
  const call = 'Task.CompletedTask.GetAwaiter().OnCompleted(() => { });';
  expect(executeProgram('csharp', `Console.WriteLine("a");\n${call}\n`)).toEqual({
    kind: 'compileError',
    diagnostics: [{ row: 1, message: '待機オブジェクトの OnCompleted の呼び出しは、この採点環境では使えません。' }],
  });
  expect(executeProgram('csharp', `if (DateTime.Now.Year < 0) ${call}\nConsole.WriteLine("a");\n`)).toMatchObject({
    kind: 'executed',
    stdout: 'a\n',
  });
});

// .NET 10.0.403 prints these: a culture's format objects read its data, and a read-only one rejects a change.
test('NumberFormatInfo and DateTimeFormatInfo read a culture as in .NET', () => {
  const program = String.raw`using System.Globalization;
var ja = CultureInfo.GetCultureInfo("ja-JP");
var n = ja.NumberFormat;
var f = ja.DateTimeFormat;
Console.WriteLine($"{n.NumberDecimalSeparator} {n.NumberGroupSeparator} {n.NumberDecimalDigits} {NumberFormatInfo.InvariantInfo.NumberDecimalSeparator} {1234.5.ToString("N2", n)} {n.CurrencySymbol}");
Console.WriteLine($"{f.ShortDatePattern} | {f.LongDatePattern} | {f.GetMonthName(3)} {f.GetDayName(DayOfWeek.Monday)} {f.MonthNames.Length}");
Console.WriteLine($"{CultureInfo.InvariantCulture.DateTimeFormat.LongDatePattern} | {DateTimeFormatInfo.CurrentInfo.ShortDatePattern} {ja.GetFormat(typeof(NumberFormatInfo)) == n}");
try { n.NumberDecimalSeparator = "."; } catch (InvalidOperationException e) { Console.WriteLine(e.Message); }
`;
  expect(executeProgram('csharp', program)).toMatchObject({
    kind: 'executed',
    stdout: [
      '. , 3 . 1,234.50 ¥',
      'yyyy/MM/dd | yyyy年M月d日 dddd | 3月 月曜日 13',
      'dddd, dd MMMM yyyy | yyyy/MM/dd True',
      'Instance is read-only.',
      '',
    ].join('\n'),
  });
});

// .NET 10.0.403 prints these in Japan (+09:00): a DateTime's kind decides its conversions and the zone that `o`, `K`,
// and `z` write, while equality ignores it, and a parsed `Z` gives local time.
test('DateTime keeps its kind as in .NET', () => {
  const program = String.raw`var utc = new DateTime(2024, 3, 5, 1, 20, 30, DateTimeKind.Utc);
var local = utc.ToLocalTime();
Console.WriteLine($"{utc:o} {local:o} {local.Kind} {new DateTime(2024, 3, 5):o} {utc == local.ToUniversalTime()}");
Console.WriteLine($"{utc:yyyy-MM-dd HH:mmK zzz} {local:yyyy-MM-dd HH:mmK zzz} {DateTime.SpecifyKind(utc, DateTimeKind.Local).ToString("u")}");
var parsed = DateTime.Parse("2024-03-05T01:20:30Z");
Console.WriteLine($"{parsed:o} {parsed.Kind} {DateTime.UnixEpoch:o} {DateTime.FromBinary(utc.ToBinary()).Kind}");
`;
  expect(executeProgram('csharp', program)).toMatchObject({
    kind: 'executed',
    stdout: [
      '2024-03-05T01:20:30.0000000Z 2024-03-05T10:20:30.0000000+09:00 Local 2024-03-05T00:00:00.0000000 True',
      '2024-03-05 01:20Z +00:00 2024-03-05 10:20+09:00 +09:00 2024-03-05 01:20:30Z',
      '2024-03-05T10:20:30.0000000+09:00 Local 1970-01-01T00:00:00.0000000Z Utc',
      '',
    ].join('\n'),
  });
});

// .NET 10.0.403 prints these: a value type's operators lift to its nullable form (C# spec §12.4.8).
test('operators of value types lift to their nullable forms', () => {
  const program = String.raw`P? none = null; P? two = new P(2); var one = new P(1);
Console.WriteLine($"{none == one} {none != one} {none == null} {two == new P(2)} {none < one} {two > one}");
Console.WriteLine($"{two + one} {(none + one).HasValue} {-two}");
DateTime? date = null; TimeSpan? span = TimeSpan.FromHours(1);
Console.WriteLine($"{date == DateTime.MinValue} {date < DateTime.MaxValue} {span + TimeSpan.FromMinutes(5)}");
struct P(int x) {
  public int X = x;
  public static bool operator ==(P l, P r) => l.X == r.X;
  public static bool operator !=(P l, P r) => l.X != r.X;
  public static bool operator <(P l, P r) => l.X < r.X;
  public static bool operator >(P l, P r) => l.X > r.X;
  public static P operator +(P l, P r) => new P(l.X + r.X);
  public static P operator -(P v) => new P(-v.X);
  public override string ToString() => $"P{X}";
  public override bool Equals(object? o) => o is P p && p.X == X;
  public override int GetHashCode() => X;
}
`;
  expect(executeProgram('csharp', program)).toMatchObject({
    kind: 'executed',
    stdout: 'False True True True False True\nP3 False P-2\nFalse False 01:05:00\n',
  });
});

// .NET 10.0.403 prints these: eight-item tuples, BitConverter, title case, and categories. MathF, which this grader
// lacks, is unavailable.
test('Tuple, BitConverter, and TextInfo behave as in .NET', () => {
  const program = String.raw`using System.Globalization;
var t = Tuple.Create(1, 2, 3, 4, 5, 6, 7, 8);
Console.WriteLine($"{t} {t.Rest} {t.GetHashCode()}");
Console.WriteLine($"{BitConverter.ToString(BitConverter.GetBytes(0x01020304))} {BitConverter.ToInt16(new byte[] { 1, 2 }, 0)} {BitConverter.DoubleToInt64Bits(1.0)}");
var invariant = CultureInfo.InvariantCulture.TextInfo;
Console.WriteLine($"{invariant.ToTitleCase("the NASA o'neil report")} {char.GetUnicodeCategory('A')} {CharUnicodeInfo.GetUnicodeCategory("a!", 1)}");
`;
  expect(executeProgram('csharp', program)).toMatchObject({
    stdout: [
      '(1, 2, 3, 4, 5, 6, 7, 8) (8) 46216',
      '04-03-02-01 513 4607182418800017408',
      "The NASA O'neil Report UppercaseLetter OtherPunctuation",
      '',
    ].join('\n'),
  });
  expect(executeProgram('csharp', 'Console.WriteLine(MathF.Sqrt(2));')).toEqual({
    kind: 'compileError',
    diagnostics: [{ row: 0, message: 'System.MathFは、この採点環境では使えません。' }],
  });
});

// .NET 10.0.403 prints these: TimeSpan's parsing and newer members, unsigned conversions, and Math's bit functions.
test('TimeSpan parses and converts, and unsigned conversions and Math bit functions work, as in .NET', () => {
  const program = String.raw`using System.Globalization;
Console.WriteLine($"{TimeSpan.Parse("1.02:03:04.5")} {TimeSpan.TryParse("24:00", out var bad)}");
try { TimeSpan.Parse("99:00"); } catch (OverflowException e) { Console.WriteLine(e.Message); }
Console.WriteLine($"{TimeSpan.FromHours(1, 30)} {TimeSpan.FromHours(3).Divide(TimeSpan.FromMinutes(30))} {new TimeSpan(0, 0, 0, 0, 1, 500).TotalMicroseconds}");
Console.WriteLine($"{Convert.ToUInt32("ff", 16)} {decimal.ToByte(255.9m)} {decimal.Clamp(5m, 1m, 3m)} {Math.BitIncrement(1.0)} {Math.ILogB(10)}");
`;
  expect(executeProgram('csharp', program)).toMatchObject({
    kind: 'executed',
    stdout: [
      '1.02:03:04.5000000 False',
      "The TimeSpan string '99:00' could not be parsed because at least one of the numeric components is out of range or contains too many digits.",
      '01:30:00 6 1500',
      '255 255 3 1.0000000000000002 3',
      '',
    ].join('\n'),
  });
});

// .NET 10.0.403 prints these: Regex reports its groups and settings, GroupCollection reads as a dictionary, a
// directory moves, ReadBlock fills what it can, StringWriter writes into the builder it gives, and the comparers and
// format objects come from a comparison, a culture, or a provider.
test('Regex, Directory, readers, writers, comparers, and format objects offer their remaining members as in .NET', () => {
  const program = String.raw`using System.Globalization;
using System.Text.RegularExpressions;
var regex = new Regex(@"(?<key>\w+)=(\d+)");
var groups = regex.Match("a=1").Groups;
Console.WriteLine($"{regex.Count("a=1 b=22")} {string.Join(",", regex.GetGroupNumbers())} {regex.GroupNameFromNumber(2)} {regex.GroupNumberFromName("key")} {regex.MatchTimeout}");
Console.WriteLine($"{string.Join(",", groups.Keys)} {groups.ContainsKey("key")} {groups.TryGetValue("key", out var key)} {key?.Value}");
Directory.CreateDirectory("old/inner");
Directory.Move("old", "new");
Console.WriteLine($"{Path.Exists("new/inner")} {Path.Exists("old")} {Directory.GetParent("new/inner")!.Name} {Path.IsPathFullyQualified("/new")}");
var buffer = new char[5];
var reader = new StringReader("abcdefg");
Console.WriteLine($"{reader.ReadBlock(buffer, 0, 5)} {reader.ReadBlock(buffer, 0, 5)} {new string(buffer, 0, 2)}");
var writer = new StringWriter();
var builder = writer.GetStringBuilder();
writer.Write("x=");
builder.Append(1);
Console.WriteLine(writer);
var comparer = StringComparer.Create(new CultureInfo("ja-JP"), true);
Console.WriteLine($"{comparer.Compare("Ä", "z")} {comparer.Compare("あ", "ア")} {StringComparer.FromComparison(StringComparison.OrdinalIgnoreCase).Equals("A", "a")}");
Console.WriteLine($"{DateTimeFormatInfo.GetInstance(null).SortableDateTimePattern} {NumberFormatInfo.GetInstance(new CultureInfo("ja-JP")).NumberDecimalSeparator}");
`;
  expect(executeProgram('csharp', program)).toMatchObject({
    kind: 'executed',
    stdout: [
      '2 0,1,2 key 2 -00:00:00.0010000',
      '0,1,key True True a',
      'True False new True',
      '5 2 fg',
      'x=1',
      '-1 -1 True',
      "yyyy'-'MM'-'dd'T'HH':'mm':'ss .",
      '',
    ].join('\n'),
  });
});

// .NET 10.0.403 prints these: a set reuses the slot freed last, a queue's array grows by doubling, and LeftJoin and
// RightJoin pair an element without a match with the default of the other side. The capacity of a collection made from another depends on the source, which is unavailable.
test('set slots after TrimExcess and the .NET 10 joins follow .NET', () => {
  const program = String.raw`var set = new HashSet<int>();
foreach (var x in new[] { 1, 2, 3, 4, 5, 6, 7 }) set.Add(x);
set.RemoveWhere(x => x % 2 == 0);
set.TrimExcess();
set.Add(8);
var queue = new Queue<int>();
foreach (var x in Enumerable.Range(1, 4)) queue.Enqueue(x);
queue.Enqueue(5);
queue.EnsureCapacity(9);
Console.WriteLine($"{string.Join(",", set)} {queue.Count}");
var list = new SortedList<string, int> { ["b"] = 2, ["a"] = 1 };
list.SetValueAtIndex(1, 20);
Console.WriteLine($"{list.GetKeyAtIndex(0)} {list.IndexOfValue(20)} {new SortedSet<int> { 1 }.IsProperSubsetOf(new[] { 1, 2 })}");
var depts = new[] { (1, "Dev"), (3, "Ops") };
var people = new[] { ("Ann", 1), ("Bob", 2) };
Console.WriteLine(string.Join(" ", people.LeftJoin(depts, p => p.Item2, d => d.Item1, (p, d) => $"{p.Item1}:{d.Item2 ?? "-"}")));
Console.WriteLine(string.Join(" ", people.RightJoin(depts, p => p.Item2, d => d.Item1, (p, d) => $"{p.Item1 ?? "-"}:{d.Item2}")));
`;
  expect(executeProgram('csharp', program)).toMatchObject({
    kind: 'executed',
    stdout: '1,3,5,8,7 5\na 1 True\nAnn:Dev Bob:-\nAnn:Dev -:Ops\n',
  });
  const selfClearing = String.raw`PriorityQueue<int, int> q = null;
q = new PriorityQueue<int, int>(Comparer<int>.Create((a, b) => { q.Clear(); return a.CompareTo(b); }));
q.Enqueue(1, 1);
q.Enqueue(2, 0);
`;
  expect(executeProgram('csharp', selfClearing)).toEqual({
    kind: 'compileError',
    diagnostics: [{ row: 1, message: '比較の途中で自身を使う PriorityQueueは、この採点環境では使えません。' }],
  });
  expect(executeProgram('csharp', 'Console.WriteLine(new HashSet<int>().Capacity);')).toEqual({
    kind: 'compileError',
    diagnostics: [{ row: 0, message: 'HashSet<T>.Capacityは、この採点環境では使えません。' }],
  });
});

test.each(['break', 'continue'])('a label on %s cannot silently change the loop target', (jump) => {
  const program = `for (int i = 0; i < 2; i++) {
    for (int j = 0; j < 2; j++) { ${jump} outer; }
    Console.WriteLine(i);
  }`;
  expect(executeProgram('csharp', program)).toMatchObject({ kind: 'compileError', diagnostics: [{ row: 1 }] });
});

test('a C# 14 collection preserves calls named with and their source text', () => {
  const program = `System.Func<int> with(int n) => () => n + 1;
int[] values = [with(4)(), with(2)() + 1];
Console.WriteLine(string.Join(",", values));
string Make(int[] inputs) => inputs[0] == 3 ? "" : "ok";
try { ArgumentException.ThrowIfNullOrEmpty(Make([with(2)()])); }
catch (ArgumentException ex) { Console.WriteLine(ex.ParamName); }`;
  expect(executeProgram('csharp', program)).toMatchObject({
    kind: 'executed',
    stdout: '5,4\nMake([with(2)()])\n',
  });
});

test('enum storage preserves wide values and rejects competing underlying types', () => {
  const program = 'Console.WriteLine((long)E.High);\nenum E : long { High = 1L << 40 }';
  expect(executeProgram('csharp', program)).toMatchObject({ kind: 'executed', stdout: '1099511627776\n' });
  expect(executeProgram('csharp', program.replace(': long', ': long : int')).kind).toBe('compileError');
});

test('caller argument text preserves only the parentheses written around conditional assignments', () => {
  const program = `using System.Runtime.CompilerServices;
int n = 40;
C? c = new();
Echo(1 + c?.N = ++n);
Echo(1 + (c?.N = ++n));
Echo(1 + c?.N += ++n);
static void Echo(int? value, [CallerArgumentExpression("value")] string text = "") => Console.WriteLine(text);
class C { public int N; }`;
  expect(executeProgram('csharp', program)).toMatchObject({
    kind: 'executed',
    stdout: '1 + c?.N = ++n\n1 + (c?.N = ++n)\n1 + c?.N += ++n\n',
  });
  expect(executeProgram('csharp', '#endif\n' + program)).toMatchObject({
    kind: 'compileError',
    diagnostics: [{ row: 0, message: expect.stringContaining('CS1028') }],
  });
});

test('consecutive conditional assignments in binary operands each evaluate once', () => {
  const program = `class C { public int N; }
class P {
  static void E(int? v) => System.Console.WriteLine(v);
  static void Main() {
    C? c = new();
    int n = 3;
    E(1 + c?.N = ++n);
    E(2 + c?.N = ++n);
  }
}`;
  expect(executeProgram('csharp', program)).toMatchObject({ kind: 'executed', stdout: '5\n7\n' });
});

test('a conditional assignment ends before the next argument even when both arguments assign', () => {
  const program = `class C { public int N; }
class P {
  static void E(int? a, int? b) => System.Console.WriteLine(a + b);
  static void Main() {
    C? c = new();
    int n = 3;
    E(1 + c?.N = ++n, n + 1);
    E(2 + c?.N = ++n, 3 + c?.N = ++n);
  }
}`;
  expect(executeProgram('csharp', program)).toMatchObject({ kind: 'executed', stdout: '10\n16\n' });
});

test('an unfinished conditional assignment call leaves following generic declarations intact', () => {
  const program = `C? c = new();
E(1 + c?.N = 1;
static void E(int? a) {}
class C<T,U> {}
class C { public int N; }`;
  expect(executeProgram('csharp', program)).toMatchObject({
    kind: 'compileError',
    diagnostics: [{ row: 1, message: expect.stringContaining('CS1026') }],
  });
});

test('an unfinished outer call keeps its diagnostic before a later generic declaration', () => {
  const program = `C? c = new();
if (E(1 + c?.N = 1
E(2 + c?.N = 2, 3)
static void G<T,U>() {}
class C { public int N; }`;
  expect(executeProgram('csharp', program)).toMatchObject({ kind: 'compileError', diagnostics: [{ row: 1 }] });
});

test('conditional assignment recovery is independent across C# statements', () => {
  const program = `C? c = new();
E(1 + c?.N = 1, 2);
F(3;
static void E(int? a, int? b) => System.Console.WriteLine(a + b);
class C { public int N; }`;
  expect(executeProgram('csharp', program)).toMatchObject({
    kind: 'compileError',
    diagnostics: [{ row: 2, message: expect.stringContaining('CS1026') }],
  });

  for (const [depth, parameters] of [
    [1, ''],
    [2, ''],
    [2, 'int a, int b'],
  ] as const) {
    const misplaced = `C? c = new();
${'E('.repeat(depth)}1 + c?.N = 1
void G<T,U>(${parameters}) { }
${')'.repeat(depth)};
class C { public int N; }`;
    expect(executeProgram('csharp', misplaced)).toMatchObject({ kind: 'compileError', diagnostics: { 0: { row: 1 } } });
    const mixed = misplaced.replace('\n', '\nE(1 + c?.N = 1, 2);\n');
    expect(executeProgram('csharp', mixed)).toMatchObject({ kind: 'compileError', diagnostics: { 0: { row: 2 } } });
  }
});

test('a malformed C# body leaves its completed condition call intact', () => {
  const program = `C? c = new();
if (E(1 + c?.N = 1, 2) > 0) {
    F(3;
}
static int E(int? a, int? b) => (a ?? 0) + (b ?? 0);
class C { public int N; }`;
  expect(executeProgram('csharp', program)).toMatchObject({
    kind: 'compileError',
    diagnostics: [{ row: 2, message: expect.stringContaining('CS1026') }],
  });
});

test('C# conditional assignment arguments can contain anonymous methods and local functions', () => {
  for (const callback of ['delegate(int x) { return x; }', 'x => { int Id<T>(T v) => x; return Id(x); }']) {
    const program = `using System;
C? c = new();
E(1 + c?.N = Run(${callback}), 3);
static void E(int? a, int? b) => Console.WriteLine(a + b);
static int Run(Func<int, int> f) => f(2);
class C { public int N; }`;
    expect(executeProgram('csharp', program), callback).toMatchObject({ kind: 'executed', stdout: '6\n' });
  }
});

test('a conditional assignment used as an operand skips the value for a null receiver', () => {
  const program = `int n = 40;
C? c = new();
Console.WriteLine(1 + c?.N = ++n);
c = null;
Console.WriteLine(1 + c?.N = ++n);
Console.WriteLine(n);
class C { public int N; }`;
  expect(executeProgram('csharp', program)).toMatchObject({ kind: 'executed', stdout: '42\n\n41\n' });
});

test('a block with more using declarations than the nesting limit is refused instead of overflowing the stack', () => {
  const declarations = Array.from({ length: 10_000 }, (_, index) => `using var r${index} = new StringReader("");`);
  expect(executeProgram('csharp', `using System.IO;\n${declarations.join('\n')}\n`)).toEqual({
    kind: 'compileError',
    diagnostics: [{ row: 301, message: '括弧やブロックなどの入れ子が深すぎます。' }],
  });
});

test('an await inside a ref field initializer is refused instead of crashing', () => {
  const program = String.raw`int[] a = { 2 };
Use(new R { F = ref a[await V()] });
static void Use(R r) => Console.WriteLine(r.F);
static async Task<int> V() { await Task.Yield(); return 0; }
ref struct R { public ref int F; }
`;
  expect(executeProgram('csharp', program)).toEqual({
    kind: 'compileError',
    diagnostics: [{ row: 1, message: 'この位置の `await`は、この採点環境では使えません。' }],
  });
});

test('a return inside a finally block whose try returns is reported instead of overflowing the stack', () => {
  expect(executeProgram('csharp', 'try { return; } finally { return; }\n')).toEqual({
    kind: 'compileError',
    diagnostics: [{ row: 0, message: 'CS0157: コントロールが finally 句の本体から出られません' }],
  });
});

test('a null array slice throws a catchable exception', () => {
  const program = `int[] a = null;
try { var b = a[..]; }
catch (ArgumentNullException e) { Console.WriteLine(e.ParamName); }`;
  expect(executeProgram('csharp', program)).toMatchObject({ kind: 'executed', stdout: 'array\n' });
});

test('addition cannot grow a BigInteger past the storage limit', () => {
  const program = `using System.Numerics;
var n = BigInteger.One << 3999999;
var sum = n + n;`;
  expect(executeProgram('csharp', program)).toMatchObject({
    diagnostics: [{ row: 2, message: expect.stringContaining('この採点環境では使えません。') }],
  });
});

test('BigInteger hex padding respects the string limit before allocation', () => {
  const program = `using System.Numerics;
Console.WriteLine(BigInteger.MinusOne.ToString("X4"));
try { Console.WriteLine(BigInteger.One.ToString("x999999999999999999999999999999999")); }
catch (OutOfMemoryException) { Console.WriteLine("caught"); }`;
  expect(executeProgram('csharp', program)).toMatchObject({ kind: 'executed', stdout: 'FFFF\ncaught\n' });
});

test.each(['Span', 'ReadOnlySpan'])('default %s enumerator has no current element', (type) => {
  const program = `${type}<int>.Enumerator e = default;
try { Console.WriteLine(e.Current); }
catch (IndexOutOfRangeException) { Console.WriteLine("caught"); }`;
  expect(executeProgram('csharp', program)).toMatchObject({ kind: 'executed', stdout: 'caught\n' });
});

test('bulk span writes account for retained struct fields', () => {
  const program = `Span<Entry?> a = new Entry?[60000];
Span<Entry?> b = new Entry?[60000];
a.Fill(new Entry());
try { a.CopyTo(b); }
catch (OutOfMemoryException) { Console.WriteLine("full"); }
struct Entry { public int a,b,c,d,e,f,g,h; }`;
  expect(executeProgram('csharp', program)).toMatchObject({ kind: 'executed', stdout: 'full\n' });
});

test('exact date parsing treats inherited property names as custom formats', () => {
  const program = `try { Console.WriteLine(DateTime.ParseExact("2025-01-01", "constructor", null)); }
catch (FormatException) { Console.WriteLine("caught"); }
Console.WriteLine(DateOnly.TryParseExact("2025-01-01", "constructor", null, System.Globalization.DateTimeStyles.None, out var date));`;
  expect(executeProgram('csharp', program)).toMatchObject({ kind: 'executed', stdout: 'caught\nFalse\n' });
});
