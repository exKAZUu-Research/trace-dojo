import { describe, expect, test } from 'vitest';

import { ExecutionBudget, LIMITS } from '../../src/interpreter/limits';
import { executeProgram } from '../../src/interpreter/program';
import { compileSource } from '../../src/zig/compiler';
import { runProgram } from '../../src/zig/execute';
import { parseZig } from '../../src/zig/parse';
import { Runtime } from '../../src/zig/runtime';
import { createRelativeTimeLimit, stopExecutionClock } from '../helpers/executionClock';

test('contextual builtin and comparison operands run their comptime effects once', () => {
  const program = `const std = @import("std");
const Tag = enum { a, b };
pub fn main() void {
    comptime var count: u32 = 0;
    var number: u32 = 2;
    var float: f32 = 3;
    var tag: Tag = .a;
    _ = .{ &number, &float, &tag };
    const min = @min(blk: { comptime { count += 1; } break :blk 2.0; }, float);
    const quotient = @divTrunc(blk: { comptime { count += 1; } break :blk 8; }, number);
    const equal = (blk: { comptime { count += 1; } break :blk .a; }) == tag;
    std.debug.print("{} {d} {} {}", .{ count, min, quotient, equal });
}`;
  expect(executeProgram('zig', program)).toMatchObject({ kind: 'executed', stderr: '3 2 4 true' });
});

test('a terminal native argument preserves receiver effects and unwinds the caller', () => {
  const program = `const std = @import("std");
fn file() std.Io.File {
    std.debug.print("receiver|", .{});
    return std.Io.File.stdout();
}
fn check() error{Bad}!void {
    const missing: error{Bad}!std.Io = error.Bad;
    errdefer std.debug.print("cleanup|", .{});
    file().close(try missing);
    @compileError("unreached");
}
pub fn main() void {
    check() catch |err| std.debug.print("{s}", .{@errorName(err)});
}`;
  expect(executeProgram('zig', program)).toMatchObject({ kind: 'executed', stderr: 'receiver|cleanup|Bad' });
});

test('prefetch options cannot return from a runtime function during compilation', () => {
  const program = `const std = @import("std");
fn check() error{Missing}!void {
    const missing: error{Missing}!std.lang.PrefetchOptions = error.Missing;
    var value: u8 = 0;
    @prefetch(&value, try missing);
}
pub fn main() void {
    check() catch |err| std.debug.print("{s}", .{@errorName(err)});
}`;
  expect(executeProgram('zig', program)).toMatchObject({ kind: 'compileError' });
});

test.each([
  ['[]const u8', '@compileError(try missing);'],
  ['[]const u8', 'std.debug.print(try missing, .{});'],
  ['[]const u8', '_ = @hasField(42, try missing);'],
  ['type', '_ = @typeInfo(try missing);'],
  ['type', '_ = @TypeOf(&@as(try missing, 1));'],
  ['type', 'const value: (try missing) = 1; _ = value;'],
])('a terminal comptime operand returns only from a compiler-executed function (%s, %s)', (payload, body) => {
  const program = `const std = @import("std");
fn check() error{Missing}!void {
    const missing: error{Missing}!${payload} = error.Missing;
    ${body}
}
pub fn main() void {
    const name = comptime result: {
        check() catch |err| break :result @errorName(err);
        unreachable;
    };
    std.debug.print("{s}", .{name});
}`;
  expect(executeProgram('zig', program)).toMatchObject({ kind: 'executed', stderr: 'Missing' });
  expect(executeProgram('zig', program.replace('comptime result:', 'result:'))).toMatchObject({
    kind: 'compileError',
  });
});

test('an alias cannot query the length of a closed file', () => {
  const program = `const std = @import("std");
pub fn main(init: std.process.Init) !void {
    const file = try std.Io.Dir.cwd().openFile(init.io, "input.txt", .{});
    const alias = file;
    std.debug.print("{d}|", .{try alias.length(init.io)});
    file.close(init.io);
    std.debug.print("{d}", .{try alias.length(init.io)});
}`;
  expect(executeProgram('zig', program, { files: { 'input.txt': 'abc' } })).toMatchObject({
    kind: 'executed',
    stderr: '3|',
    uncaughtException: 'panic: programmer bug caused syscall error: BADF',
  });
});

test('a terminal initializer runs compiler-executed cleanup once with its local state', () => {
  const program = `const std = @import("std");
fn check(tally: *u8) error{Missing}!void {
    const missing: error{Missing}!u8 = error.Missing;
    errdefer {
        var change: u8 = 1;
        change += 1;
        tally.* += change;
    }
    comptime var count: u8 = try missing;
    count += 1;
}
pub fn main() void {
    const result = comptime value: {
        var tally: u8 = 0;
        check(&tally) catch |err| break :value .{ @errorName(err), tally };
        unreachable;
    };
    std.debug.print("{s} {d}", result);
}`;
  expect(executeProgram('zig', program)).toMatchObject({ kind: 'executed', stderr: 'Missing 2' });
});

test('@typeName preserves ordinary operand effects and transfers', () => {
  const program = `const std = @import("std");
fn check() error{Missing}!void {
    const missing: error{Missing}!type = error.Missing;
    _ = @typeName(try missing);
}
pub fn main() void {
    check() catch |err| std.debug.print("{s}|", .{@errorName(err)});
    const name = @typeName(kind: { std.debug.print("source|", .{}); break :kind u8; });
    std.debug.print("{s}", .{name});
}`;
  expect(executeProgram('zig', program)).toMatchObject({ kind: 'executed', stderr: 'Missing|source|u8' });
});

test('a discarded array checks each reached element while an addressed array converts as a value', () => {
  const literal = '[2]*u8{ raw(), try missing }';
  const program = `const std = @import("std");
fn raw() [*c]u8 { return null; }
fn check() error{Missing}!void {
    const missing: error{Missing}!*u8 = error.Missing;
    _ = ${literal};
}
pub fn main() void { check() catch |err| std.debug.print("{s}", .{@errorName(err)}); }`;
  const discarded = [literal, `.{ .element = .{ ${literal} } }`];
  for (const expression of discarded) {
    expect(executeProgram('zig', program.replace(literal, expression))).toMatchObject({
      kind: 'executed',
      stderr: '',
      uncaughtException: 'panic: cast causes pointer to be null',
    });
  }
  expect(executeProgram('zig', program.replace(literal, `&${literal}`))).toMatchObject({
    kind: 'executed',
    stderr: 'Missing',
    uncaughtException: undefined,
  });
  expect(executeProgram('zig', program.replace(literal, `&${literal.replace('[2]', '[3]')}`))).toMatchObject({
    kind: 'compileError',
  });
  const conditional = program
    .replace('fn check()', 'fn check(flag: bool)')
    .replace(literal, `if (flag) ${literal}`)
    .replace('check() catch', 'check(true) catch');
  expect(executeProgram('zig', conditional)).toMatchObject({
    kind: 'executed',
    uncaughtException: 'panic: cast causes pointer to be null',
  });
  expect(executeProgram('zig', conditional.replace('check(true)', 'check(false)'))).toMatchObject({
    kind: 'executed',
    stderr: '',
    uncaughtException: undefined,
  });
});

test.each([
  ['struct { u8, u8 }', '.{ "invalid", try missing }'],
  ['struct { struct { u8, u8 }, u8 }', '.{ .{ "invalid", try missing }, 0 }'],
  [
    'struct { struct { pair: [2]u8 }, u8 }',
    '.{ .{ .pair = [2]u8{ "invalid", try missing } }, 0 }',
    '.{ .{ .pair = .{ "invalid", try missing } }, 0 }',
  ],
])(
  '@as converts a completed tuple while a destination checks each reached element (%s)',
  (type, literal, initializer = literal) => {
    const program = `const std = @import("std");
const Pair = ${type};
fn check() error{Missing}!void {
    const missing: error{Missing}!u8 = error.Missing;
    _ = @as(Pair, result: { break :result ${literal}; });
}
pub fn main() void { check() catch |err| std.debug.print("{s}", .{@errorName(err)}); }`;
    expect(executeProgram('zig', program)).toMatchObject({ kind: 'executed', stderr: 'Missing' });
    const declaration = program.replace(
      `_ = @as(Pair, result: { break :result ${literal}; });`,
      `const pair: Pair = ${initializer}; _ = pair;`
    );
    expect(executeProgram('zig', declaration)).toMatchObject({ kind: 'compileError' });
  }
);

test('slice equality checks the comparison domain of a nested union', () => {
  const program = `const std = @import("std");
const Value = union { number: u8, flag: bool };
const Element = struct { value: Value };
pub fn main() !void {
    const entries = [_]Element{.{ .value = .{ .number = 1 } }};
    try std.testing.expectEqualSlices(Element, &entries, &entries);
    std.debug.print("pass", .{});
}`;
  expect(executeProgram('zig', program)).toMatchObject({ kind: 'compileError' });
  expect(executeProgram('zig', program.replace('union {', 'union(enum) {'))).toMatchObject({
    kind: 'executed',
    stderr: 'pass',
  });
});

test('std.debug.print writes to standard error and a stdout writer only what it flushed', () => {
  const program = `const std = @import("std");
pub fn main(init: std.process.Init) !void {
    var buf: [8]u8 = undefined;
    var w = std.Io.File.stdout().writer(init.io, &buf);
    const out = &w.interface;
    try out.print("abc", .{});
    try out.print("defghijk", .{});
    try out.print("zz", .{});
    std.debug.print("{d:5}|{d:<5}|{d:0>6}|{x}\\n", .{ @as(i32, -42), @as(i32, 7), @as(i32, 7), @as(i32, -255) });
}`;
  expect(executeProgram('zig', program)).toMatchObject({
    kind: 'executed',
    stdout: 'abcdefghijk',
    stderr: '  -42|+7   |0000+7|-ff\n',
    uncaughtException: undefined,
  });
});

test('async callbacks require a concrete function and supply context to its argument tuple', () => {
  const program = `const std = @import("std");
fn double(value: u8) u8 { return value * 2; }
pub fn main(init: std.process.Init) void {
    var value: u16 = 6;
    _ = &value;
    var future = init.io.async(double, .{@intCast(value)});
    std.debug.print("{d}", .{future.await(init.io)});
}`;
  expect(executeProgram('zig', program)).toMatchObject({ kind: 'executed', stderr: '12' });
  expect(executeProgram('zig', program.replace('async(double', 'async(&double'))).toMatchObject({
    kind: 'compileError',
  });
  const generic = program.replace('value: u8)', 'value: anytype)').replace('@intCast(value)', '@as(u8, 6)');
  expect(executeProgram('zig', generic)).toMatchObject({ kind: 'compileError' });
});

test('floats print as std.fmt renders their shortest digits, a comptime_float with f128 precision', () => {
  const program = `const std = @import("std");
pub fn main() void {
    var a: f64 = 0.1;
    a += 0.2;
    const b: f32 = 1.0 / 3.0;
    std.debug.print("{} {e} {d:.1} {d:.1} {d:.0} {}\\n", .{ a, a, 0.25, 0.35, 0.5, b });
    std.debug.print("{d} {}\\n", .{ 1.0 / 3.0, 1e100 });
}`;
  expect(executeProgram('zig', program)).toMatchObject({
    stderr: [
      '0.30000000000000004 3.0000000000000004e-1 0.3 0.4 1 0.33333334',
      `0.3333333333333333333333333333333333 1${'0'.repeat(100)}`,
      '',
    ].join('\n'),
  });
});

test('collections grow and iterate in Zig order, and seeded random numbers match', () => {
  const program = `const std = @import("std");
pub fn main(init: std.process.Init) !void {
    const gpa = init.gpa;
    var list: std.ArrayList(i32) = .empty;
    defer list.deinit(gpa);
    for (0..34) |i| try list.append(gpa, @intCast(i));
    var map = std.AutoHashMap(u32, u8).init(gpa);
    defer map.deinit();
    for ([_]u32{ 10, 3, 77, 1000, 5 }) |k| try map.put(k, 1);
    _ = map.remove(3);
    var it = map.keyIterator();
    while (it.next()) |k| std.debug.print("{} ", .{k.*});
    var prng = std.Random.DefaultPrng.init(42);
    const rand = prng.random();
    var deck = [_]u8{ 1, 2, 3, 4, 5, 6, 7, 8 };
    rand.shuffle(u8, &deck);
    std.debug.print("| {} {} {any}\\n", .{ list.capacity, rand.intRangeAtMost(i32, 1, 6), deck });
}`;
  expect(executeProgram('zig', program)).toMatchObject({
    stderr: '1000 5 10 77 | 83 1 { 7, 4, 8, 1, 3, 2, 6, 5 }\n',
  });
});

test('ranges with arithmetic ends, assignments after else, decl literals, and mixed int and float operands run', () => {
  const program = `const std = @import("std");
const S = struct {
    v: i32,
    fn init(v: i32) S {
        return .{ .v = v };
    }
};
fn check(n: usize) !usize {
    return if (n > 3) error.TooBig else n;
}
pub fn main() void {
    const a = [_]i32{ 1, 3, 5, 7, 9 };
    var n: usize = 3;
    _ = &n;
    for (0..n - 1) |i| std.debug.print("{d}", .{a[i + 1 ..][0]});
    var lo: usize = 0;
    var hi: usize = a.len;
    while (lo < hi) {
        const mid = (lo + hi) / 2;
        if (a[mid] < 7) lo = mid + 1 else hi = mid;
    }
    const s: S = .init(4);
    var x: f64 = 0.5;
    _ = &x;
    std.debug.print(" {d} {d} {d} {any} {!}\\n", .{ lo, s.v, x * s.v, a[n - 2 .. n + 1], check(n + 1) });
}`;
  expect(executeProgram('zig', program)).toMatchObject({ stderr: '35 3 4 2 { 3, 5, 7 } error.TooBig\n' });
});

test('format methods, copies of returned and looped values, and integer builtins follow Zig', () => {
  const program = `const std = @import("std");
const P = struct {
    x: i32,
    pub fn format(self: P, w: *std.Io.Writer) std.Io.Writer.Error!void {
        try w.print("P({d})", .{self.x});
    }
};
fn pair() [2]i32 {
    var a = [_]i32{ 1, 1 };
    defer a[0] = 9;
    return a;
}
pub fn main() void {
    var sum: i32 = 0;
    for (0..4) |i| sum += @intCast(i);
    var o: ?u8 = 5;
    _ = &o;
    var arr = [_]i32{ 1, 2, 3 };
    for (arr) |v| {
        arr[2] = 100;
        sum += v;
    }
    std.debug.print("{f} {d} {d} {d} {} {any}\\n", .{ P{ .x = sum }, @rem(@as(i32, 10), -3), @mod(@as(i32, 10), -3), @min(@as(u8, 7), 1000), o == 5, pair() });
}`;
  expect(executeProgram('zig', program)).toMatchObject({ stderr: 'P(12) 1 -2 7 true { 1, 1 }\n' });
});

test('compile errors are reported on the rows Zig reports them', () => {
  const missingSemicolon = `const std = @import("std");
pub fn main() void {
    const a: i32 = 1
    std.debug.print("{d}\\n", .{a});
}`;
  const unusedAndTypeError = `pub fn main() void {
    const x = 5;
    const y: u8 = 300;
    _ = y;
}`;
  const pointlessDiscard = `const std = @import("std");
pub fn main() void {
    const x: i32 = 5;
    _ = x;
    std.debug.print("{d}\\n", .{x});
}`;
  expect(rows(missingSemicolon)).toEqual([2]);
  expect(rows(unusedAndTypeError)).toEqual([1, 2]);
  expect(rows(pointlessDiscard)).toEqual([3]);
});

test('unstable sorts leave equal elements in the order of pdqsort and heapsort in Zig', () => {
  const program = `const std = @import("std");
const P = struct { name: []const u8, age: u32 };
fn byAge(_: void, a: P, b: P) bool {
    return a.age < b.age;
}
pub fn main() void {
    var ps: [30]P = undefined;
    const names = "abcdefghijklmnopqrstuvwxyz0123";
    for (&ps, 0..) |*p, i| p.* = .{ .name = names[i..][0..1], .age = @intCast((i * 7) % 5) };
    var q = ps;
    std.sort.pdq(P, &q, {}, byAge);
    for (q) |p| std.debug.print("{s}", .{p.name});
    std.debug.print("\\n", .{});
    q = ps;
    std.sort.heap(P, &q, {}, byAge);
    for (q) |p| std.debug.print("{s}", .{p.name});
    std.debug.print("\\n", .{});
}`;
  expect(executeProgram('zig', program)).toMatchObject({
    stderr: 'ufzkap2dixnsb0gvlqotyje3rhwm1c\nfkzuapnx2isdg0lvbq3yeojt1cmwrh\n',
  });
});

test('assigning an anonymous literal writes each field in turn, as result locations do', () => {
  const program = `const std = @import("std");
pub fn main() void {
    var s: struct { x: i32, y: i32 } = .{ .x = 1, .y = 2 };
    s = .{ .x = s.y, .y = s.x };
    var m: i32 = 1;
    var n: i32 = 2;
    m, n = .{ n, m };
    std.debug.print("{} {} {} {}\\n", .{ s.x, s.y, m, n });
}`;
  expect(executeProgram('zig', program)).toMatchObject({ stderr: '2 2 2 2\n' });
});

test('safety checks and errors returned from main end the program with Zig messages', () => {
  const outOfBounds = `pub fn main() void {
    var a = [_]i32{ 1, 2, 3 };
    var i: usize = 3;
    i += 0;
    a[i] = 1;
}`;
  const overflow = `pub fn main() void {
    var x: u8 = 255;
    x += 1;
}`;
  const unwrap = `fn f() !i32 {
    return error.Bad;
}
pub fn main() void {
    _ = f() catch unreachable;
}`;
  const mainError = `pub fn main() !void {
    return error.Failed;
}`;
  expect(executeProgram('zig', outOfBounds)).toMatchObject({
    uncaughtException: 'panic: index out of bounds: index 3, len 3',
  });
  expect(executeProgram('zig', overflow)).toMatchObject({ uncaughtException: 'panic: integer overflow' });
  expect(executeProgram('zig', unwrap)).toMatchObject({ uncaughtException: 'panic: attempt to unwrap error: Bad' });
  expect(executeProgram('zig', mainError)).toMatchObject({ uncaughtException: 'error: Failed' });
});

test('AstGen errors stop every function, while type errors stop only the functions main uses', () => {
  const neverMutated = `fn unused() void {
    var x: i32 = 1;
    _ = x;
}
pub fn main() void {}`;
  const lazyTypeError = `fn unused() void {
    const x: u8 = 300;
    _ = x;
}
pub fn main() void {}`;
  const usedTypeError = `fn used() void {
    const x: u8 = 300;
    _ = x;
}
pub fn main() void {
    used();
}`;
  expect(executeProgram('zig', neverMutated)).toMatchObject({ kind: 'compileError', diagnostics: [{ row: 1 }] });
  expect(executeProgram('zig', lazyTypeError)).toMatchObject({ kind: 'executed' });
  expect(executeProgram('zig', usedTypeError)).toMatchObject({ kind: 'compileError', diagnostics: [{ row: 1 }] });
});

test('features this grader does not run are rejected with the stage message', () => {
  const thread = `const std = @import("std");
fn work() void {}
pub fn main() !void {
    const t = try std.Thread.spawn(.{}, work, .{});
    t.join();
}`;
  const assembly = `pub fn main() void {
    asm volatile ("nop");
}`;
  expect(executeProgram('zig', thread)).toEqual({
    kind: 'compileError',
    diagnostics: [{ row: 3, message: 'スレッド（std.Thread）は、この採点環境では使えません。' }],
  });
  expect(executeProgram('zig', assembly)).toEqual({
    kind: 'compileError',
    diagnostics: [{ row: 1, message: 'インラインアセンブリ（asm）は、この採点環境では使えません。' }],
  });
});

function rows(program: string): number[] {
  const result = executeProgram('zig', program);
  return result.kind === 'compileError' ? result.diagnostics.map((diagnostic) => diagnostic.row) : [];
}

test('compilation bounds array storage before materializing undefined and repeated values', () => {
  const declarations = [
    'var a: [4294967296]u8 = undefined; _ = &a;',
    'var a: [1001][1000]u8 = undefined; _ = &a;',
    'const a: [4294967296]u8 = @splat(1); _ = a;',
    'const a: [1001][1000]u8 = @splat(undefined); _ = a;',
    'var a: [600000]u8 = undefined; var b: [600000]u8 = undefined; _ = &a; _ = &b;',
  ];
  for (const declaration of declarations) {
    expect(executeProgram('zig', `pub fn main() void { ${declaration} }`)).toEqual({
      kind: 'limitExceeded',
      limit: 'storage',
    });
  }
  expect(
    executeProgram(
      'zig',
      `const std = @import("std");
pub fn main() void {
    var a: [2][3]u8 = undefined;
    _ = &a;
    const b: [3]u8 = @splat(2);
    const empty: [0]u8 = @splat(1);
    std.debug.print("{any} {any} {}", .{ a, b, empty.len });
}`
    )
  ).toMatchObject({
    kind: 'executed',
    stderr: '{ { 170, 170, 170 }, { 170, 170, 170 } } { 2, 2, 2 } 0',
    uncaughtException: undefined,
  });
});

test('UTF-8 output spans debug writes and independent file writer flushes', () => {
  const program = `const std = @import("std");
pub fn main(init: std.process.Init) !void {
    var buf: [1]u8 = undefined;
    var w = std.Io.File.stdout().writer(init.io, &buf);
    const out = &w.interface;
    for ([_]u8{ 0xe3, 0x81, 0x82 }) |byte| {
        std.debug.print("{c}", .{byte});
        try out.writeByte(byte);
        try out.flush();
    }
    std.debug.print("{c}", .{@as(u8, 0xe3)});
}`;
  expect(executeProgram('zig', program)).toMatchObject({
    kind: 'executed',
    stdout: 'あ',
    stderr: 'あ�',
    uncaughtException: undefined,
  });
});

test('memory builtins copy aggregate values while preserving destination pointers', () => {
  const program = `const std = @import("std");
const P = struct { x: i32 };
pub fn main() void {
    var a = [_]P{ .{ .x = 1 }, .{ .x = 3 }, .{ .x = 5 } };
    var b: [3]P = undefined;
    const p = &b[0].x;
    @memcpy(&b, &a);
    b[0].x = 2;
    std.debug.print("{} {} {}|", .{ a[0].x, b[0].x, p.* });
    @memmove(a[1..3], a[0..2]);
    std.debug.print("{} {} {}|", .{ a[0].x, a[1].x, a[2].x });
    @memset(&b, .{ .x = 7 });
    b[0].x = 8;
    std.debug.print("{} {} {}", .{ p.*, b[1].x, b[2].x });
}`;
  expect(executeProgram('zig', program)).toMatchObject({
    kind: 'executed',
    stderr: '1 2 2|1 1 3|8 7 7',
    uncaughtException: undefined,
  });
});

test('extended float library comparisons and remainder handle finite values, infinities, and NaN', () => {
  const program = `const std = @import("std");
pub fn main() void {
    const a = [_]f128{ 1.0, 2.0 };
    const b = [_]f128{ 1.0, 2.0 };
    const inf = std.math.inf(f128);
    const nan = std.math.nan(f128);
    std.debug.print("{} {} {} {} {} {} {} {d} {d}", .{
        std.mem.eql(f128, &a, &b), std.mem.indexOfScalar(f128, &a, 2.0).?,
        std.sort.asc(f128)({}, 1.0, 2.0), inf > @as(f128, 1.0), -inf < @as(f128, -1.0),
        std.sort.asc(f128)({}, nan, 1.0), std.mem.eql(f128, &[_]f128{nan}, &[_]f128{nan}),
        @rem(@as(f128, 1.0), inf), @rem(@as(f128, -1.0), -inf),
    });
}`;
  expect(executeProgram('zig', program)).toMatchObject({
    kind: 'executed',
    stderr: 'true 1 true true true false false 1 -1',
    uncaughtException: undefined,
  });
});

test('ArrayList clones own aggregate elements and reject unbounded appendNTimes', () => {
  const program = `const std = @import("std");
const P = struct { x: [2]i32 };
pub fn main(init: std.process.Init) !void {
    var a: std.ArrayList(P) = .empty;
    defer a.deinit(init.gpa);
    try a.append(init.gpa, .{ .x = .{ 1, 3 } });
    var b = try a.clone(init.gpa);
    defer b.deinit(init.gpa);
    b.items[0].x[0] = 2;
    try b.appendNTimes(init.gpa, .{ .x = .{ 4, 5 } }, 2);
    b.items[1].x[0] = 6;
    std.debug.print("{} {} {} {}|", .{ a.items[0].x[0], b.items[0].x[0], b.items[1].x[0], b.items[2].x[0] });
    b.appendNTimes(init.gpa, .{ .x = .{ 0, 0 } }, 4294967296) catch |err| {
        std.debug.print("{s} {}", .{ @errorName(err), b.items.len });
    };
}`;
  expect(executeProgram('zig', program)).toMatchObject({
    kind: 'executed',
    stderr: '1 2 6 4|OutOfMemory 3',
    uncaughtException: undefined,
  });
});

test('native containers copy records and nominal map types stay independent across executions', () => {
  const program = `const std = @import("std");
const P = struct { x: i32 };
fn order(_: void, a: P, b: P) std.math.Order { return std.math.order(a.x, b.x); }
pub fn main(init: std.process.Init) !void {
    var p = P{ .x = 1 };
    var map = std.AutoHashMap(u8, P).init(init.gpa);
    defer map.deinit();
    try map.put(1, p);
    var queue: std.PriorityQueue(P, void, order) = .empty;
    defer queue.deinit(init.gpa);
    try queue.push(init.gpa, p);
    p.x = 3;
    std.debug.print("{} {}|", .{map.get(1).?.x, queue.peek().?.x});
    map.getPtr(1).?.x = 7;
    std.debug.print("{} {}", .{p.x, map.get(1).?.x});
}`;
  for (let run = 0; run < 3; run++) {
    expect(executeProgram('zig', program)).toMatchObject({
      kind: 'executed',
      stderr: '1 1|3 7',
      uncaughtException: undefined,
    });
  }
});

test('zeroed values reserve nested storage and integer square root scales to u64', () => {
  for (const type of ['[4294967296]u8', '[1001][1000]u8']) {
    expect(
      executeProgram(
        'zig',
        `const std = @import("std"); pub fn main() void { const a = std.mem.zeroes(${type}); _ = a; }`
      )
    ).toEqual({ kind: 'limitExceeded', limit: 'storage' });
  }
  const program = `const std = @import("std");
pub fn main() void {
    var x: u64 = 18446744073709551615;
    _ = &x;
    std.debug.print("{} {} {d}", .{
        std.math.sqrt(x), std.math.sqrt(@as(u64, 1000000000000000000)), std.mem.zeroes(f128),
    });
}`;
  expect(executeProgram('zig', program)).toMatchObject({
    kind: 'executed',
    stderr: '4294967295 1000000000 0',
    uncaughtException: undefined,
  });
});

test('extended rounding keeps exact digits and fused multiply-add preserves special values', () => {
  const program = `const std = @import("std");
pub fn main() void {
    const x: f128 = 9007199254740993.5;
    const inf = std.math.inf(f64);
    const nan = std.math.nan(f64);
    std.debug.print("{d} {d} {d} {d}|{d} {d} {d} {d} {d}", .{
        @floor(x), @ceil(x), @trunc(-x), @round(-x),
        @mulAdd(f64, inf, 2.0, 3.0), @mulAdd(f64, 0, inf, 3.0),
        @mulAdd(f64, inf, 2, -inf), @mulAdd(f64, nan, 2, 3), @mulAdd(f64, 2, 3, inf),
    });
}`;
  expect(executeProgram('zig', program)).toMatchObject({
    kind: 'executed',
    stderr: '9007199254740993 9007199254740994 -9007199254740993 -9007199254740994|inf nan nan nan inf',
    uncaughtException: undefined,
  });
});

test('assignments and aggregate coercions evaluate side-effecting sources once', () => {
  const program = `const std = @import("std");
var n: i32 = 0;
fn index(i: *usize) usize { const old = i.*; i.* += 1; return old; }
fn pair() struct { i32, i32 } { n += 1; return .{ n, n }; }
const P = struct { i32, i32 };
fn cast(x: u64) !?u8 { return @intCast(x); }
pub fn main() void {
    var a = [_]u8{ 10, 20, 30 };
    var i: usize = 0;
    a[index(&i)] += 1;
    const b: [2]i32 = pair();
    const c: P = pair();
    std.debug.print("{any} {}|{any} {} {} {}|{!?}", .{ a, i, b, c.@"0", c.@"1", n, cast(7) });
}`;
  expect(executeProgram('zig', program)).toMatchObject({
    kind: 'executed',
    stderr: '{ 11, 20, 30 } 1|{ 1, 1 } 2 2 2|7',
    uncaughtException: undefined,
  });
});

test('tagged unions preserve explicit enum values and require the declared tag order', () => {
  const program = `const std = @import("std");
const E = enum(u8) { a = 5, b = 10 };
const U = union(E) { a: i32, b: i32 };
pub fn main() void {
    const x: U = .{ .b = 3 };
    const tag: E = x;
    std.debug.print("{} {} {}", .{ @intFromEnum(tag), tag == .b, @intFromEnum(x) });
}`;
  expect(executeProgram('zig', program)).toMatchObject({
    kind: 'executed',
    stderr: '10 true 10',
    uncaughtException: undefined,
  });
});

test('source-controlled shifts, formatting, writer repetition, and inline expansion stay bounded', () => {
  const bodies = [
    ['const a = 1 << 100000000000000000000; _ = a;', 'storage'],
    ['std.debug.print("{d:>2000000000}", .{1});', 'output'],
    ['inline for (0..10000000000) |_| {}', 'operations'],
    [
      'var buf: [8]u8 = undefined; var w = std.Io.File.stdout().writer(init.io, &buf); try w.interface.splatByteAll(65, 4294967296);',
      'output',
    ],
    [
      'var buf: [8]u8 = undefined; var w = std.Io.File.stdout().writer(init.io, &buf); try w.interface.splatBytesAll("abc", 4294967296);',
      'output',
    ],
  ];
  for (const [body, limit] of bodies) {
    expect(
      executeProgram(
        'zig',
        `const std = @import("std"); pub fn main(init: std.process.Init) !void { _ = &init; ${body} }`
      )
    ).toEqual({ kind: 'limitExceeded', limit });
  }
});

test('allocator capacity includes nested element storage before construction', () => {
  const program = `const std = @import("std");
pub fn main(init: std.process.Init) !void {
    _ = init.gpa.alloc([600000]u8, 2) catch |err| { std.debug.print("{s}", .{@errorName(err)}); return; };
}`;
  expect(executeProgram('zig', program)).toMatchObject({
    kind: 'executed',
    stderr: 'OutOfMemory',
    uncaughtException: undefined,
  });
});

test('destructuring, pointer captures, and writable slice lengths retain their result storage', () => {
  const program = `const std = @import("std");
var n: usize = 0;
fn next() usize { const i = n; n += 1; return i; }
fn pair() [2]?u8 { return .{ null, 2 }; }
pub fn main() void {
    var a: ??u8 = null;
    var b: ??u8 = null;
    a, b = pair();
    if (a) |*p| { std.debug.print("{} ", .{p.* == null}); p.* = null; }
    var data = [_]?u8{ 1, 2 };
    if (data[next()]) |*p| { p.* += 3; }
    var slice: []?u8 = &data;
    slice.len -= 1;
    std.debug.print("{} {} {} {} {}", .{a == null, b == null, n, slice.len, slice[0].?});
}`;
  expect(executeProgram('zig', program)).toMatchObject({
    kind: 'executed',
    stderr: 'true false false 1 1 4',
    uncaughtException: undefined,
  });
});

test('loop else and catch results apply coercions and inline loops evaluate their operand once', () => {
  const program = `const std = @import("std");
var n: i32 = 0;
fn get() [2]i32 { n += 1; return .{ n, n }; }
fn f() !i32 { return 3; }
pub fn main() void {
    const x: f64 = while (false) {} else 1;
    const y = f() catch @as(f64, 1.5);
    const z: f64 = for ([_]u8{}) |_| {} else 2;
    std.debug.print("{} {} {}|", .{x, y, z});
    inline for (get()) |value| { std.debug.print("{} ", .{value}); }
    std.debug.print("{}", .{n});
}`;
  expect(executeProgram('zig', program)).toMatchObject({
    kind: 'executed',
    stderr: '1 3 2|1 1 1',
    uncaughtException: undefined,
  });
});

test('function pointer equality and union dispatch use semantic identities', () => {
  const program = `const std = @import("std");
const E = enum(u8) { a = 5, b = 10 };
const U = union(E) { a: i32, b: i32 };
fn f() void {}
fn g() void {}
pub fn main() void {
    const p: *const fn () void = &f;
    const q: ?*const fn () void = &g;
    std.debug.print("{} {}|", .{p == p, q == p});
    const u: U = .{ .b = 3 };
    switch (u) { .a => {}, .b => |value| std.debug.print("{}", .{value}) }
}`;
  expect(executeProgram('zig', program)).toMatchObject({
    kind: 'executed',
    stderr: 'true false|3',
    uncaughtException: undefined,
  });
});

test('extended finite bounds and remainders use exact binary representations', () => {
  const program = `const std = @import("std");
pub fn main() void {
    const x: f128 = 0x1p120;
    std.debug.print("{} {} {d} {d}", .{
        std.math.isFinite(std.math.floatMax(f128)), std.math.isFinite(std.math.floatMax(f80)),
        @rem(x, @as(f128, 3)), @rem(-x, @as(f128, 5)),
    });
}`;
  expect(executeProgram('zig', program)).toMatchObject({
    kind: 'executed',
    stderr: 'true true 1 -1',
    uncaughtException: undefined,
  });
});

test('dupe, concat, and list removal preserve independent aggregate storage', () => {
  const program = `const std = @import("std");
const P = struct { x: i32 };
pub fn main(init: std.process.Init) !void {
    var a = [_]P{ .{ .x = 1 } };
    const b = try init.gpa.dupe(P, &a);
    defer init.gpa.free(b);
    b[0].x = 9;
    const c = try std.mem.concat(init.gpa, P, &.{ &a, b });
    defer init.gpa.free(c);
    c[0].x = 8;
    var list: std.ArrayList(P) = .empty;
    defer list.deinit(init.gpa);
    try list.append(init.gpa, .{ .x = 2 });
    try list.append(init.gpa, .{ .x = 3 });
    _ = list.orderedRemove(0);
    const added = try list.addOne(init.gpa);
    added.x = 5;
    std.debug.print("{} {} {} {} {}", .{a[0].x, b[0].x, c[0].x, list.items[0].x, list.items[1].x});
}`;
  expect(executeProgram('zig', program)).toMatchObject({
    kind: 'executed',
    stderr: '1 9 8 3 5',
    uncaughtException: undefined,
  });
});

test('file writers expose the supplied backing buffer before flush', () => {
  const program = `const std = @import("std");
pub fn main(init: std.process.Init) !void {
    var buf: [32]u8 = undefined;
    var w = std.Io.File.stdout().writer(init.io, &buf);
    try w.interface.writeAll("hello");
    std.debug.print("{s} {s}", .{w.interface.buffered(), buf[0..5]});
    try w.interface.flush();
}`;
  expect(executeProgram('zig', program)).toMatchObject({
    kind: 'executed',
    stdout: 'hello',
    stderr: 'hello hello',
    uncaughtException: undefined,
  });
});

test('temporary formatting tuples keep later turtles alive through custom format callbacks', () => {
  const program = `const std = @import("std");
const P = struct {
    t: Turtle,
    pub fn format(self: P, writer: *std.Io.Writer) std.Io.Writer.Error!void {
        try writer.print("{} ", .{self.t.canMoveForward()});
    }
};
pub fn main() void {
    std.debug.print("{f}{f}", .{P{.t = Turtle.init(0, 0)}, P{.t = Turtle.init(0, 1)}});
}`;
  expect(executeProgram('zig', program)).toMatchObject({
    kind: 'executed',
    stderr: 'false true ',
    uncaughtException: undefined,
  });
});

test('hash maps find equal nested aggregate keys after independent construction', () => {
  const program = `const std = @import("std");
const Key = struct { parts: [2]u8 };
pub fn main(init: std.process.Init) !void {
    var map = std.AutoHashMap(Key, u8).init(init.gpa);
    defer map.deinit();
    try map.put(.{ .parts = .{ 1, 2 } }, 7);
    const key: Key = .{ .parts = .{ 1, 2 } };
    try map.put(key, 9);
    std.debug.print("{} {}", .{map.get(.{ .parts = .{ 1, 2 } }).?, map.count()});
}`;
  expect(executeProgram('zig', program)).toMatchObject({
    kind: 'executed',
    stderr: '9 1',
    uncaughtException: undefined,
  });
});

test('memory copy directions preserve aggregate values and destination pointers', () => {
  const program = `const std = @import("std");
const P = struct { x: [2]i32 };
pub fn main() void {
    var source = [_]P{ .{ .x = .{ 1, 2 } }, .{ .x = .{ 3, 4 } } };
    var destination: [2]P = undefined;
    const p = &destination[0].x[0];
    std.mem.copyForwards(P, &destination, &source);
    destination[0].x[0] = 9;
    std.debug.print("{} {} {}|", .{source[0].x[0], destination[0].x[0], p.*});
    var values = [_]P{ .{ .x = .{ 1, 2 } }, .{ .x = .{ 3, 4 } }, .{ .x = .{ 5, 6 } } };
    std.mem.copyBackwards(P, values[1..3], values[0..2]);
    std.debug.print("{} {} {}", .{values[0].x[0], values[1].x[0], values[2].x[0]});
}`;
  expect(executeProgram('zig', program)).toMatchObject({
    kind: 'executed',
    stderr: '1 9 9|1 1 3',
    uncaughtException: undefined,
  });
});

test('native allocation and I/O arguments execute once in source order', () => {
  const program = `const std = @import("std");
var calls: usize = 0;
fn allocator(a: std.mem.Allocator) std.mem.Allocator { calls += 1; return a; }
fn io(value: std.Io) std.Io { calls += 1; return value; }
pub fn main(init: std.process.Init) !void {
    var map: std.AutoHashMapUnmanaged(u8, u8) = .empty;
    defer map.deinit(init.gpa);
    try map.put(allocator(init.gpa), 1, 2);
    const upper = try std.ascii.allocUpperString(allocator(init.gpa), "abc");
    defer init.gpa.free(upper);
    const joined = try std.mem.join(allocator(init.gpa), ":", &.{ "x", "y" });
    defer init.gpa.free(joined);
    var buffer: [8]u8 = undefined;
    var writer = std.Io.File.stdout().writer(io(init.io), &buffer);
    try writer.interface.writeAll("ok");
    try writer.interface.flush();
    try std.Io.File.stdout().writeStreamingAll(io(init.io), "!");
    std.debug.print("{s} {s} {}", .{upper, joined, calls});
}`;
  expect(executeProgram('zig', program)).toMatchObject({
    kind: 'executed',
    stdout: 'ok!',
    stderr: 'ABC x:y 5',
    uncaughtException: undefined,
  });
});

test.each(['@memcpy(&b, &a)', '@memmove(&b, &a)', '@memset(&b, a[0])', 'b = a'])(
  'nested optional aggregate stores preserve existing pointers (%s)',
  (operation) => {
    const program = `const std = @import("std");
const P = struct { x: [2]i32 };
pub fn main() void {
    var a = [_]??P{P{ .x = .{ 1, 2 } }};
    _ = &a;
    var b = [_]??P{P{ .x = .{ 3, 4 } }};
    const p = &b[0].?.?.x[0];
    ${operation};
    p.* = 5;
    std.debug.print("{} {} {}", .{b[0].?.?.x[0], p.*, a[0].?.?.x[0]});
}`;
    expect(executeProgram('zig', program)).toMatchObject({
      kind: 'executed',
      stderr: '5 5 1',
      uncaughtException: undefined,
    });
  }
);

test('while captures release their previous turtle before the next condition', () => {
  const program = `const std = @import("std");
var n: u8 = 0;
fn next() ?Turtle {
    if (n == 0) { n += 1; return Turtle.init(0, 1); }
    const t = Turtle.init(0, 0);
    std.debug.print("{}", .{t.canMoveForward()});
    return null;
}
pub fn main() void { while (next()) |t| { _ = t; } }`;
  expect(executeProgram('zig', program)).toMatchObject({
    kind: 'executed',
    stderr: 'true',
    uncaughtException: undefined,
  });
});

test('turtle collection traverses large aggregate roots without host argument limits', () => {
  const program = `pub fn main() void {
    var values: [200000]u8 = undefined;
    _ = &values;
    const t = Turtle.init();
    t.forward();
}`;
  expect(executeProgram('zig', program)).toMatchObject({
    kind: 'executed',
    finalTurtles: [{ x: 0, y: 1, color: '#', dir: 'N' }],
    uncaughtException: undefined,
  });
});

test('virtual slice-length and optional payload addresses identify the same live storage', () => {
  const program = `const std = @import("std");
pub fn main() void {
    var data = [_]u8{ 1, 2, 3 };
    var slice: []u8 = &data;
    const p = &slice.len;
    const q = &slice.len;
    p.* = 2;
    var optional: ??u8 = @as(?u8, null);
    const a = &optional.?;
    const b = &optional.?;
    a.* = 7;
    std.debug.print("{} {} {} {}", .{p == q, q.*, a == b, b.*.?});
}`;
  expect(executeProgram('zig', program)).toMatchObject({
    kind: 'executed',
    stderr: 'true 2 true 7',
    uncaughtException: undefined,
  });
});

test('slice pointer fields can move or rebind a window without changing its length', () => {
  const program = `const std = @import("std");
pub fn main() void {
    var data = [_]u8{ 10, 20, 30 };
    var other = [_]u8{ 40, 50, 60 };
    var window: []const u8 = data[0..2];
    const first = &window.ptr;
    const second = &window.ptr;
    first.* += 1;
    std.debug.print("{} {} {any}|", .{ first == second, window.len, window });
    const replacement: []const u8 = other[1..2];
    window.ptr = replacement.ptr;
    std.debug.print("{} {any}", .{ window.len, window });
}`;
  expect(executeProgram('zig', program)).toMatchObject({
    kind: 'executed',
    stderr: 'true 2 { 20, 30 }|2 { 50, 60 }',
    uncaughtException: undefined,
  });
  expect(executeProgram('zig', program.replace('var window', 'const window'))).toMatchObject({ kind: 'compileError' });
});

test.each([
  ['std.mem.reverse(P, &values)', 2],
  ['std.mem.rotate(P, &values, 1)', 1],
  ['std.mem.sort(P, &values, {}, less)', 1],
  ['std.sort.heap(P, &values, {}, less)', 1],
])('aggregate permutations preserve element field addresses (%s)', (operation, expected) => {
  const program = `const std = @import("std");
const P = struct { x: i32 };
fn less(_: void, a: P, b: P) bool { return a.x < b.x; }
pub fn main() void {
    var values = [_]P{ .{ .x = 3 }, .{ .x = 1 }, .{ .x = 2 } };
    const p = &values[0].x;
    ${operation};
    std.debug.print("{} {}", .{values[0].x, p.*});
}`;
  expect(executeProgram('zig', program)).toMatchObject({
    kind: 'executed',
    stderr: `${expected} ${expected}`,
    uncaughtException: undefined,
  });
});

test('swap, shuffle, and queue removal keep interior pointers attached to their locations', () => {
  const program = `const std = @import("std");
const P = struct { x: i32 };
fn order(_: void, a: P, b: P) std.math.Order { return std.math.order(a.x, b.x); }
pub fn main(init: std.process.Init) !void {
    var a = P{ .x = 1 };
    var b = P{ .x = 2 };
    const p = &a.x;
    std.mem.swap(P, &a, &b);
    var values = [_]P{ .{ .x = 1 }, .{ .x = 2 }, .{ .x = 3 } };
    const q = &values[0].x;
    var prng = std.Random.DefaultPrng.init(42);
    prng.random().shuffle(P, &values);
    var queue: std.PriorityQueue(P, void, order) = .empty;
    defer queue.deinit(init.gpa);
    try queue.push(init.gpa, .{ .x = 3 });
    try queue.push(init.gpa, .{ .x = 1 });
    try queue.push(init.gpa, .{ .x = 2 });
    const first = &queue.items[0].x;
    _ = queue.pop();
    std.debug.print("{} {} {} {}", .{a.x, p.*, values[0].x == q.*, first.*});
}`;
  expect(executeProgram('zig', program)).toMatchObject({
    kind: 'executed',
    stderr: '2 2 true 2',
    uncaughtException: undefined,
  });
});

test('writer views and drains read the same authoritative backing storage', () => {
  const program = `const std = @import("std");
const P = struct {
    pub fn format(_: @This(), out: *std.Io.Writer) std.Io.Writer.Error!void {
        try out.writeAll("abc");
        const view = out.buffered();
        view[0] = 88;
    }
};
pub fn main(init: std.process.Init) !void {
    var buffer: [8]u8 = undefined;
    var w = std.Io.File.stdout().writer(init.io, &buffer);
    try w.interface.writeAll("abc");
    buffer[0] = 88;
    std.debug.print("{s}|", .{w.interface.buffered()});
    try w.interface.flush();
    try w.interface.writeAll("def");
    buffer[0] = 89;
    try w.interface.writeAll("0123456789");
    var fixedBuffer: [8]u8 = undefined;
    var fixed = std.Io.Writer.fixed(&fixedBuffer);
    try fixed.writeAll("abc");
    const view = fixed.buffered();
    view[1] = 90;
    std.debug.print("{s}|{f}", .{fixed.buffered(), P{}});
}`;
  expect(executeProgram('zig', program)).toMatchObject({
    kind: 'executed',
    stdout: 'XbcYef0123456789',
    stderr: 'Xbc|XZc|abc',
    uncaughtException: undefined,
  });
});

test('custom formatters share pending bytes with file, fixed, and allocation writers', () => {
  const program = `const std = @import("std");
const P = struct {
    pub fn format(_: @This(), out: *std.Io.Writer) std.Io.Writer.Error!void {
        try out.writeAll("abc");
        const bytes = out.buffered();
        bytes[0] = 88;
    }
};
pub fn main(init: std.process.Init) !void {
    var buffer: [32]u8 = undefined;
    var file = std.Io.File.stdout().writer(init.io, &buffer);
    try file.interface.writeAll("start");
    try file.interface.print("{f}", .{P{}});
    try file.interface.flush();
    var fixedBuffer: [8]u8 = undefined;
    var fixed = std.Io.Writer.fixed(&fixedBuffer);
    try fixed.writeAll("a");
    try fixed.print("{f}", .{P{}});
    var fmtBuffer: [8]u8 = undefined;
    const formatted = try std.fmt.bufPrint(&fmtBuffer, "a{f}", .{P{}});
    const allocated = try std.fmt.allocPrint(init.gpa, "a{f}", .{P{}});
    defer init.gpa.free(allocated);
    std.debug.print("{s}|{s}|{s}", .{fixed.buffered(), formatted, allocated});
}`;
  expect(executeProgram('zig', program)).toMatchObject({
    kind: 'executed',
    stdout: 'Xtartabc',
    stderr: 'Xabc|Xabc|Xabc',
    uncaughtException: undefined,
  });
});

test('evaluates receivers, indices, comparisons, fields, and assignment locations in source order', () => {
  expect(
    executeProgram(
      'zig',
      `const std = @import("std");var n:u8=0;fn rand(p:*std.Random.DefaultPrng)std.Random{n=n*10+1;return p.random();}fn buf(b:[]u8)[]u8{n=n*10+2;return b;}pub fn main()void{var p=std.Random.DefaultPrng.init(0);var b:[2]u8=undefined;rand(&p).bytes(buf(&b));std.debug.print("{}",.{n});}`
    )
  ).toMatchObject({ kind: 'executed', stderr: '12', uncaughtException: undefined });
  expect(
    executeProgram(
      'zig',
      `const std = @import("std");var n:u8=0;fn base(a:*[2]u8)*[2]u8{n=n*10+1;return a;}fn idx()usize{n=n*10+2;return 0;}pub fn main()void{var a=[_]u8{3,4};const x=base(&a)[idx()];std.debug.print("{} {}",.{x,n});}`
    )
  ).toMatchObject({ kind: 'executed', stderr: '3 12', uncaughtException: undefined });
  expect(
    executeProgram(
      'zig',
      `const std = @import("std");var n:u8=0;fn err()anyerror{n=n*10+1;return error.Bad;}fn result()anyerror!u8{n=n*10+2;return error.Bad;}pub fn main()void{const equal=err()==result();std.debug.print("{} {}",.{equal,n});}`
    )
  ).toMatchObject({ kind: 'executed', stderr: 'true 12', uncaughtException: undefined });
  expect(
    executeProgram(
      'zig',
      `const std = @import("std");var n:u8=0;fn mark(x:u8)u8{n=n*10+x;return n;}const P=struct{a:u8,b:u8};pub fn main()void{const p=P{.b=mark(2),.a=mark(1)};std.debug.print("{} {} {}",.{n,p.a,p.b});}`
    )
  ).toMatchObject({ kind: 'executed', stderr: '21 21 2', uncaughtException: undefined });
  expect(
    executeProgram(
      'zig',
      `const std = @import("std");var n:u8=0;fn idx()usize{n=n*10+1;return 0;}fn val()u8{n=n*10+2;return 8;}pub fn main()void{var a=[_]u8{0};a[idx()]=val();std.debug.print("{} {}",.{n,a[0]});}`
    )
  ).toMatchObject({ kind: 'executed', stderr: '12 8', uncaughtException: undefined });
});

test('inline loop break and else results use destructuring destination types', () => {
  const source = `const std = @import("std");
  fn run(flag: bool) void {
    var a: u8 = 0;
    var b: bool = false;
    a, b = outer: inline for (0..1) |_| {
      for (0..1) |_| { break; }
      if (check: {
        if (flag) break :outer .{1, true};
        break :check false;
      }) {}
    } else .{2, false};
    std.debug.print("{d} {}|", .{a, b});
  }
  pub fn main() void { run(true); run(false); }`;
  expect(executeProgram('zig', source)).toMatchObject({ kind: 'executed', stderr: '1 true|2 false|' });
});

test('a one-branch if can supply a destructuring value only when its branch is known to be reached', () => {
  const source = `const std = @import("std");
fn next() u16 {
    std.debug.print("next|", .{});
    return 3;
}
fn run(flag: bool) void {
    var a: u8 = 0;
    var b: u8 = 0;
    a, b = if (flag) .{@intCast(next()), a};
    std.debug.print("{d} {d}", .{a, b});
}
pub fn main() void { run(true); }`;
  expect(executeProgram('zig', source)).toMatchObject({ kind: 'compileError' });
  expect(
    executeProgram('zig', source.replace('flag: bool', '_: bool').replace('if (flag)', 'if (false)'))
  ).toMatchObject({ kind: 'compileError' });
  expect(
    executeProgram('zig', source.replace('flag: bool', '_: bool').replace('if (flag)', 'if (true)'))
  ).toMatchObject({ kind: 'executed', stderr: 'next|3 3' });
});

test('copies destructured arrays, inline loop values, and optional return payloads', () => {
  expect(
    executeProgram(
      'zig',
      `const std = @import("std");pub fn main()void{var a=[_]u8{1,2};a[1],a[0]=a;std.debug.print("{} {}",.{a[0],a[1]});}`
    )
  ).toMatchObject({ kind: 'executed', stderr: '2 1', uncaughtException: undefined });
  expect(
    executeProgram(
      'zig',
      `const std = @import("std");pub fn main()void{var a=[_]u8{1,2};inline for(a)|x|{std.debug.print("{} ",.{x});a[1]=9;}}`
    )
  ).toMatchObject({ kind: 'executed', stderr: '1 2 ', uncaughtException: undefined });
  expect(
    executeProgram(
      'zig',
      `const std = @import("std");const P=struct{x:u8};fn f()??P{var o:??P=P{.x=1};defer o.?.?.x=2;return o;}pub fn main()void{const r=f();std.debug.print("{}",.{r.?.?.x});}`
    )
  ).toMatchObject({ kind: 'executed', stderr: '1', uncaughtException: undefined });
});

test.each([
  ['var a=[_]u8{1,2};inline for(&a)|*x|x.*+=1;std.debug.print("{any}",.{a});', '{ 2, 3 }'],
  ['var a=[_]u8{1,2};inline for(&a)|x|{std.debug.print("{}",.{x});a[1]=9;}', '19'],
  [
    'var a=[_]u8{1,2};inline for(blk:{std.debug.print("x",.{});break :blk &a;})|*x|x.*+=1;std.debug.print("{any}",.{a});',
    'x{ 2, 3 }',
  ],
  [
    'var n:u8=1;_=&n;var m:u16=2;_=&m;var a=.{n,m};inline for(&a)|*x|x.*+=1;std.debug.print("{} {}",.{a[0],a[1]});',
    '2 3',
  ],
  ['const a=[_]type{u8,u16};inline for(&a)|*p|std.debug.print("{} ",.{p.*});', 'u8 u16 '],
])('inline loop captures preserve the operand semantics for %s', (body, stderr) => {
  const source = `const std=@import("std");pub fn main()void{${body}}`;
  expect(executeProgram('zig', source)).toMatchObject({ kind: 'executed', stderr, uncaughtException: undefined });
});

test.each([
  'const a=[_]u8{1,2};inline for(a)|*x|{_=x;}',
  'const a=.{@as(u8,1),@as(u16,2)};inline for(a)|*x|{_=x;}',
  'const a=[_]u8{1,2};inline for(&a)|*x|x.*+=1;',
  'var a=[_]u8{1,2};const s:[]u8=&a;inline for(s)|*x|x.*+=1;',
])('inline loops reject invalid pointer captures for %s', (body) => {
  expect(executeProgram('zig', `pub fn main()void{${body}}`)).toMatchObject({ kind: 'compileError' });
});

test('preserves pointer identity through array views and specializes inline switch ranges', () => {
  expect(
    executeProgram(
      'zig',
      `const std = @import("std");pub fn main()void{var a=[_]u8{1,2,3};const p=&a[1];const q=&a[0..2][1];std.debug.print("{} {} {}",.{p==q,p.*,q.*});}`
    )
  ).toMatchObject({ kind: 'executed', stderr: 'true 2 2', uncaughtException: undefined });
  expect(
    executeProgram(
      'zig',
      `const std = @import("std");pub fn main()void{var n:u8=2;_= &n;switch(n){inline 1...3=>|x|std.debug.print("{}",.{x}),else=>{}}}`
    )
  ).toMatchObject({ kind: 'executed', stderr: '2', uncaughtException: undefined });
});

test('rejects invalid error propagation, duplicate result fields, and incompatible memory copies', () => {
  expect(
    executeProgram(
      'zig',
      `const std = @import("std");const E=error{A};fn fail()E{return E.A;}pub fn main()E!void{try fail();}`
    ).kind
  ).toBe('compileError');
  expect(
    executeProgram(
      'zig',
      `const std = @import("std");const P=struct{x:u8};pub fn main()void{var p=P{.x=0};p=.{.x=1,.x=2};std.debug.print("{}",.{p.x});}`
    ).kind
  ).toBe('compileError');
  expect(
    executeProgram(
      'zig',
      `const std = @import("std");fn small()error{A}!u8{return 3;}fn wide()!f128{return small();}pub fn main()!void{const x=try wide();std.debug.print("{d}",.{x+0.5});}`
    ).kind
  ).toBe('compileError');
  expect(
    executeProgram(
      'zig',
      `const std = @import("std");pub fn main()void{var a=[_]u8{0};const b=[_]u16{300};@memcpy(&a,&b);std.debug.print("{}",.{a[0]});}`
    ).kind
  ).toBe('compileError');
  expect(
    executeProgram(
      'zig',
      `const std = @import("std");pub fn main()void{var a=[_]u16{0};const b=[_]u8{1};@memcpy(&a,&b);std.debug.print("{}",.{a[0]});}`
    ).kind
  ).toBe('compileError');
});

test('bare error-set catch executes effects while its constant result remains available', () => {
  const program = `const std = @import("std");
var n: u8 = 0;
fn fail() error{A} { n += 1; return error.A; }
pub fn main() void {
    const r = fail() catch 5;
    const x: u8 = r;
    var a: [r]u8 = undefined;
    _ = &a;
    const y: u8 = fail() catch 7;
    std.debug.print("{} {} {} {}", .{x, a.len, y, n});
}`;
  expect(executeProgram('zig', program)).toMatchObject({
    kind: 'executed',
    stderr: '5 5 7 2',
    uncaughtException: undefined,
  });
});

test('retains earlier for operands while later operands call user code', () => {
  const program = `const std = @import("std");
fn other() [1]u8 {
    const t = Turtle.init(0, 0);
    std.debug.print("{}", .{t.canMoveForward()});
    return .{0};
}
pub fn main() void {
    for ([_]Turtle{Turtle.init(0, 1)}, other()) |t, x| { _ = t; _ = x; }
}`;
  expect(executeProgram('zig', program)).toMatchObject({
    kind: 'executed',
    stderr: 'false',
    uncaughtException: undefined,
  });
});

test('large string literals respect storage limits without overflowing the host call stack', () => {
  expect(executeProgram('zig', `pub fn main() void { const s = "${'a'.repeat(200_000)}"; _ = s; }`)).toMatchObject({
    kind: 'executed',
    uncaughtException: undefined,
  });
  expect(executeProgram('zig', `pub fn main() void { const s = "${'a'.repeat(1_000_001)}"; _ = s; }`)).toMatchObject({
    kind: 'limitExceeded',
    limit: 'storage',
  });
});

test('hashes union tags and payloads with Zig hash-map iteration order', () => {
  expect(
    executeProgram(
      'zig',
      `const std=@import("std");
const K=union(enum){a:u8,b:u8,c:void};
pub fn main(init:std.process.Init)!void{
 var map:std.AutoHashMap(K,u8)=.init(init.gpa);defer map.deinit();
 try map.put(.{.a=1},1);try map.put(.{.b=1},2);try map.put(.{.a=2},3);try map.put(.{.c={}},4);
 var i=map.iterator();while(i.next())|e|std.debug.print("{} ",.{e.value_ptr.*});
}
`
    )
  ).toMatchObject({ kind: 'executed', stderr: '4 1 3 2 ', uncaughtException: undefined });
});

test.each([
  ['0.0', 44n, `0x0.${'0'.repeat(44)}p0`, undefined],
  ['-0.0', 44n, '', 'panic: attempt to unwrap error: WriteFailed'],
  ['1.5', 45n, '', 'panic: attempt to unwrap error: WriteFailed'],
  ['0.0', 999_999_999_999n, '', 'panic: attempt to unwrap error: WriteFailed'],
  ['1.5', 18_446_744_073_709_551_615n, '', 'panic: integer overflow'],
])('hexadecimal %s at precision %s follows the native buffer bounds', (value, precision, stderr, uncaughtException) => {
  const source = `const std=@import("std");pub fn main()void{std.debug.print("{x:.${precision}}",.{@as(f128,${value})});}`;
  expect(executeProgram('zig', source)).toMatchObject({ kind: 'executed', stderr, uncaughtException });
});

test('repeated prints into a large fixed writer stay within the execution budget', () => {
  const source = `const std = @import("std"); pub fn main() !void {
    var buffer: [50000]u8 = undefined;
    var writer = std.Io.Writer.fixed(&buffer);
    for (0..50000) |_| try writer.print("x", .{});
    std.debug.print("{}", .{writer.buffered().len});
}`;
  expect(executeProgram('zig', source)).toMatchObject({
    kind: 'executed',
    stderr: '50000',
    uncaughtException: undefined,
  });
});

test('rejects known out-of-bounds arrays and slices before execution', () => {
  for (const body of [
    'var a = [_]u8{1, 2, 3}; _ = &a; _ = a[4..];',
    'const s: []const u8 = "abc"; _ = s[4];',
    'const s: []const u8 = "abc"; _ = s[0..4];',
    'const s = "abc"; _ = s[4..];',
  ])
    expect(executeProgram('zig', `pub fn main() void { ${body} }`).kind).toBe('compileError');
  expect(
    executeProgram(
      'zig',
      `const std = @import("std"); pub fn main() void {
    const s: []const u8 = "abc"; std.debug.print("{s}", .{s[1..]});
  }`
    )
  ).toMatchObject({ kind: 'executed', stderr: 'bc', uncaughtException: undefined });
});

test('rejects statically unequal copy lengths before executing earlier output', () => {
  for (const builtin of ['@memcpy', '@memmove']) {
    const source = `const std = @import("std"); pub fn main() void {
      var destination: [2]u8 = undefined;
      const source = [_]u8{1};
      std.debug.print("before", .{});
      ${builtin}(&destination, &source);
    }`;
    expect(executeProgram('zig', source).kind).toBe('compileError');
  }
});

test.each(['@memcpy', '@memmove'])('%s rejects a nonempty runtime copy from comptime storage', (builtin) => {
  const source = `const std = @import("std");
pub fn main() void {
    comptime var a = [_]u8{1, 2};
    a[0] = 5;
    var b = [_]u8{0, 0};
    ${builtin}(b[0..n], a[0..n]);
    std.debug.print("{d}", .{b[0]});
}`;
  expect(executeProgram('zig', source.replaceAll('..n', '..2'))).toMatchObject({ kind: 'compileError' });
  expect(executeProgram('zig', source.replaceAll('..n', '..0'))).toMatchObject({ kind: 'executed', stderr: '0' });
});

test('multiline literals preserve empty lines, UTF-8, and literal backslashes', () => {
  const source = String.raw`const std = @import("std");
const banner =
    \\first
    \\
    \\日本語\n
;
pub fn main() void { std.debug.print("{s}", .{banner}); }`;
  expect(executeProgram('zig', source)).toMatchObject({
    kind: 'executed',
    stderr: 'first\n\n日本語\\n',
    uncaughtException: undefined,
  });
});

test('whole aggregate stores snapshot nested overlapping array views', () => {
  const source = `const std = @import("std"); const P = struct { x: u8 };
pub fn main() void {
    var a = [_]P{.{.x=1}, .{.x=2}, .{.x=3}};
    const retained = &a[2].x;
    a[1..3].* = a[0..2].*;
    std.debug.print("{} {} {} {}", .{a[0].x, a[1].x, a[2].x, retained.*});
    a[0..2].* = a[1..3].*;
    std.debug.print("|{} {} {}", .{a[0].x, a[1].x, a[2].x});
}`;
  expect(executeProgram('zig', source)).toMatchObject({
    kind: 'executed',
    stderr: '1 1 2 2|1 2 2',
    uncaughtException: undefined,
  });
});

test('pointer keys and pointer fields hash by location without collision chains', () => {
  const source = `const std = @import("std"); const Key = struct { pointer: *u8 };
pub fn main(init: std.process.Init) !void {
    var storage: [2000]u8 = undefined;
    var pointers = std.AutoHashMap(*u8, u8).init(init.gpa);
    defer pointers.deinit();
    var records = std.AutoHashMap(Key, u8).init(init.gpa);
    defer records.deinit();
    for (0..2000) |i| {
        try pointers.put(&storage[i], 1);
        try records.put(.{.pointer = &storage[i]}, 2);
    }
    try pointers.put(&storage[0..2][1], 3);
    std.debug.print("{} {} {} {}", .{pointers.count(), records.count(), pointers.get(&storage[1]).?, records.get(.{.pointer = &storage[1]}).?});
}`;
  expect(executeProgram('zig', source)).toMatchObject({
    kind: 'executed',
    stderr: '2000 2000 3 2',
    uncaughtException: undefined,
  });
});

test('known slice bounds survive pointer coercions and const aliases', () => {
  for (const tail of [
    'const s: []const i32 = &a; _ = s[3];',
    'const s: []const i32 = &a; _ = s[1..4];',
    'const s: []const i32 = &a; _ = s[4..];',
    'const s = @as([]const i32, &a); _ = s[3];',
    'const s: []const i32 = a[0..2]; const alias = s; _ = alias[2];',
  ])
    expect(executeProgram('zig', `pub fn main() void { const a = [_]i32{1,2,3}; ${tail} }`).kind).toBe('compileError');
  expect(
    executeProgram(
      'zig',
      `const std = @import("std"); pub fn main() void {
    const a = [_]u8{1,2,3}; const s: []const u8 = &a; var b: [s.len]u8 = undefined; _ = &b;
    var dynamic: []const u8 = s; dynamic.len = 1; var index: usize = 2; _ = &index; _ = dynamic[index];
  }`
    )
  ).toMatchObject({ kind: 'executed', uncaughtException: 'panic: index out of bounds: index 2, len 1' });
});

test('literal decoding rejects raw control bytes while accepting escaped controls', () => {
  for (const control of ['\t', '\u0007', '\u007F', '\r']) {
    for (const literal of [`"a${control}b"`, `'${control}'`, `\n    \\\\a${control}b\n`]) {
      expect(executeProgram('zig', `pub fn main() void { const value = ${literal}; _ = value; }`).kind).toBe(
        'compileError'
      );
    }
  }
  expect(
    executeProgram(
      'zig',
      String.raw`const std = @import("std"); pub fn main() void { std.debug.print("{s}", .{"a\tb\x7f"}); }`
    )
  ).toMatchObject({ kind: 'executed', stderr: 'a\tb\u007F', uncaughtException: undefined });
});

test('literal storage is bounded cumulatively and resets for each compilation', () => {
  const text = 'x'.repeat(100_000);
  const extra = 'y'.repeat(900_001);
  for (const source of [
    `const a = "${text}"; const b = "${extra}"; pub fn main() void {}`,
    `const @"${text}" = 1; const @"${extra}" = 2; pub fn main() void {}`,
  ]) {
    expect(executeProgram('zig', source)).toMatchObject({ kind: 'limitExceeded', limit: 'storage' });
  }
  expect(executeProgram('zig', `pub fn main() void { const text = "${text}"; _ = text; }`)).toMatchObject({
    kind: 'executed',
    uncaughtException: undefined,
  });
});

test('wide integer arrays and hash serialization respect native resource budgets', () => {
  expect(executeProgram('zig', wideIntegerMapProgram(90))).toMatchObject({
    kind: 'limitExceeded',
    limit: 'operations',
  });
  expect(executeProgram('zig', wideIntegerMapProgram(1000))).toMatchObject({ kind: 'limitExceeded', limit: 'storage' });
});

test('native lookups compare function pointer keys by the referenced function', () => {
  const source = `const std = @import("std"); fn f() void {}
pub fn main(init: std.process.Init) !void {
    var map = std.AutoHashMap(*const fn() void, u8).init(init.gpa);
    defer map.deinit();
    try map.put(&f, 3);
    std.debug.print("{} {}", .{map.count(), map.get(&f).?});
}`;
  expect(executeProgram('zig', source)).toMatchObject({
    kind: 'executed',
    stderr: '1 3',
    uncaughtException: undefined,
  });
});

function wideIntegerMapProgram(count: number): string {
  return `const std = @import("std");
pub fn main(init: std.process.Init) !void {
    const key: [${count}]u65535 = @splat(0);
    var map = std.AutoHashMap(@TypeOf(key), u8).init(init.gpa);
    defer map.deinit();
    try map.put(key, 1);
}`;
}

test('approximate equality preserves extended precision and equal infinities', () => {
  const source = `const std = @import("std"); pub fn main() void {
    const x: f128 = 9007199254740992; const y: f128 = 9007199254740993;
    const inf = std.math.inf(f128);
    std.debug.print("{} {} {} {} {}", .{std.math.approxEqAbs(f128,x,y,0.5), std.math.approxEqRel(f128,x,y,0.00000000000000001), std.math.approxEqAbs(f128,inf,inf,0), std.math.approxEqAbs(f128,-inf,-inf,1), std.math.approxEqAbs(f128,std.math.nan(f128),std.math.nan(f128),1)});
  }`;
  expect(executeProgram('zig', source)).toMatchObject({
    kind: 'executed',
    stderr: 'false false true true false',
    uncaughtException: undefined,
  });
});

test('integer logarithms and empty-needle searches fail their Debug assertions promptly', () => {
  for (const expression of [
    'std.math.log(u8,1,2)',
    'std.math.log(u8,0,2)',
    'std.math.log(u8,2,0)',
    'std.mem.containsAtLeast(u8,"abc",18446744073709551615,"")',
  ]) {
    expect(
      executeProgram('zig', `const std=@import("std");pub fn main()void{const value=${expression};_=value;}`)
    ).toMatchObject({ kind: 'executed', uncaughtException: 'panic: reached unreachable code' });
  }
});

test('signed integer log2 checks the cast before the logarithm assertion', () => {
  for (const [initial, panic] of [
    [-3, 'integer does not fit in destination type'],
    [0, 'reached unreachable code'],
  ]) {
    const source = `const std=@import("std");pub fn main()void{var n:i32=${initial};_=&n;_=std.math.log2(n);}`;
    expect(executeProgram('zig', source)).toMatchObject({ kind: 'executed', uncaughtException: `panic: ${panic}` });
  }
});

test('large ldexp exponents overflow or underflow without huge integer shifts', () => {
  const source = `const std=@import("std");pub fn main()void{
    std.debug.print("{} {} {}", .{std.math.ldexp(@as(f128,1),2147483647)==std.math.inf(f128),std.math.ldexp(@as(f80,1),-2147483648)==0,std.math.ldexp(@as(f64,-1),2147483647)==-std.math.inf(f64)});
  }`;
  expect(executeProgram('zig', source)).toMatchObject({
    kind: 'executed',
    stderr: 'true true true',
    uncaughtException: undefined,
  });
});

test('source-sized plain, quoted, and base64 output follows the output limit', () => {
  const text = 'a'.repeat(120_000);
  for (const source of [
    `const std=@import("std");pub fn main()void{std.debug.print("${text}",.{});}`,
    `const std=@import("std");pub fn main()void{std.debug.print("{q}",.{"${text}"});}`,
    `const std=@import("std");pub fn main()void{std.debug.print("{b64}",.{"${text}"});}`,
  ])
    expect(executeProgram('zig', source)).toMatchObject({ kind: 'limitExceeded', limit: 'output' });
});

test.each([
  'fn make()!std.ArrayList(u8){return .empty;}pub fn main()!void{const list=try make();std.debug.print("{}",.{list.items.len});}',
  'fn make()!S{return .zero;}pub fn main()!void{std.debug.print("{}",.{(try make()).x});}',
  'pub fn main()void{const a:??S=.zero;std.debug.print("{}",.{a.?.?.x});}',
])('declaration literals resolve through enclosing result types: %s', (body) => {
  const source = `const std=@import("std");const S=struct{x:u8,const zero:S=.{.x=0};};${body}`;
  expect(executeProgram('zig', source)).toMatchObject({ kind: 'executed', stderr: '0', uncaughtException: undefined });
});

test('base64 formats ordinary and sentinel-terminated byte arrays', () => {
  const source = `const std=@import("std");pub fn main()void{std.debug.print("{b64} {b64}",.{[_]u8{97,98},[_:0]u8{97,98}});}`;
  expect(executeProgram('zig', source)).toMatchObject({
    kind: 'executed',
    stderr: 'YWI= YWI=',
    uncaughtException: undefined,
  });
});

test('nested function-pointer field calls analyze and evaluate each receiver once', () => {
  const chain = '.f()'.repeat(24);
  const source = `const std=@import("std");const S=struct{f:*const fn()S};var calls:usize=0;fn make()S{calls+=1;return .{.f=&make};}pub fn main()void{const s=make()${chain};std.debug.print("{} {}",.{s.f==&make,calls});}`;
  expect(executeProgram('zig', source)).toMatchObject({
    kind: 'executed',
    stderr: 'true 25',
    uncaughtException: undefined,
  });
});

test('enum and union declaration literals prefer namespace aliases before tags', () => {
  const source = `const std=@import("std");const E=enum{a,b,const zero:@This()=.a;};const U=union(enum){a:u8,b:u8,const zero:@This()=.{.a=0};};fn make()!U{return .zero;}pub fn main()!void{const e:??E=.zero;const q=try make();std.debug.print("{t} {}",.{e.?.?,q.a});}`;
  expect(executeProgram('zig', source)).toMatchObject({
    kind: 'executed',
    stderr: 'a 0',
    uncaughtException: undefined,
  });
});

test.each([
  'const T=enum{a,b,var zero:@This()=.a;};pub fn main()void{const x:T=.zero;_=x;}',
  'const T=enum(u8){only=7,var zero:@This()=.only;};pub fn main()void{const x:T=.zero;_=x;}',
  'const T=union(enum){a:u8,var zero:@This()=.{.a=0};};pub fn main()void{const x:T=.zero;_=x;}',
  'const T=struct{x:u8,var zero:@This()=.{.x=0};};pub fn main()void{const x:??T=.zero;_=x;}',
  'const T=struct{x:u8,var factory:*const fn()T=&make;fn make()T{return .{.x=0};}};pub fn main()void{const x:T=.factory();_=x;}',
])('declaration literals reject runtime namespace members: %s', (source) => {
  expect(executeProgram('zig', source)).toMatchObject({
    kind: 'compileError',
    diagnostics: [{ message: expect.stringContaining('宣言リテラル') }],
  });
});

test('qualified access can select a runtime namespace variable', () => {
  const source = `const std=@import("std");const T=enum{a,b,var current:@This()=.a;};pub fn main()void{T.current=.b;std.debug.print("{t}",.{T.current});}`;
  expect(executeProgram('zig', source)).toMatchObject({ kind: 'executed', stderr: 'b', uncaughtException: undefined });
});

test.each([
  ['enum{a,var zero:@This()=.a;}', '{t}', 'a'],
  ['struct{var zero:@This()=.{};}', '{any}', '.{ }'],
  ['union(enum(u8)){only:void,var zero:@This()=.{.only={}};}', '{t}', 'only'],
])('declaration literals use the only value of %s', (type, format, stderr) => {
  const source = `const std=@import("std");const T=${type};pub fn main()void{const x:T=.zero;std.debug.print("${format}",.{x});}`;
  expect(executeProgram('zig', source)).toMatchObject({ kind: 'executed', stderr, uncaughtException: undefined });
});

test('single-field unions use only payload storage even with explicit tag backing', () => {
  const source = `const std=@import("std");const U=union(enum(u8)){only:void};const V=union(enum(u8)){only:u16};const S=struct{values:[2]U,var zero:@This()=.{.values=.{.{.only={}},.{.only={}}}};};pub fn main()!void{var b:[8]u8=undefined;var f=std.heap.FixedBufferAllocator.init(&b);const z=try f.allocator().create(S);z.*=.zero;const v=try f.allocator().create(V);v.*=.{.only=42};std.debug.print("{t} {t} {} {}",.{z.values[0],z.values[1],v.only,f.end_index});}`;
  expect(executeProgram('zig', source)).toMatchObject({
    kind: 'executed',
    stderr: 'only only 42 2',
    uncaughtException: undefined,
  });
});

test.each([0, 1])('zero-sized union projections preserve the source address at index %s', (index) => {
  const source = `const std=@import("std");const U=union(enum(u64)){only:void=7};const T=struct{a:U,b:U};const S=struct{prefix:u8,values:[2]T,suffix:u8};fn get(n:*usize,s:*S)*S{n.*+=1;return s;}pub fn main()void{var s:S=.{.prefix=5,.values=undefined,.suffix=6};var t:S=s;var n:usize=0;const p=&get(&n,&s).values[0].a.only;const q=&get(&n,&s).values[${index}].a.only;const r=&get(&n,&s).values[0].b.only;const w=&get(&n,&t).values[1].a.only;const fixed=&get(&n,&s).values[0..][1].a.only;const ptr=&(&get(&n,&s).values)[1].a.only;const upper=n-4;const dynamic=&get(&n,&s).values[0..upper][1].a.only;var same=true;for(&get(&n,&s).values)|*item|same=same and p==&item.a.only;std.debug.print("{} {} {} {} {} {} {} {} {}",.{n,p==q,p==r,p==w,p==fixed,p==ptr,p==dynamic,same,@intFromEnum(s.values[0].a)});}`;
  expect(executeProgram('zig', source)).toMatchObject({
    kind: 'executed',
    stderr: '8 true true false true true true true 7',
    uncaughtException: undefined,
  });
});

test.each([
  ['var value:S=initial;const s=&value;', '9'],
  ['var values=[_]S{initial,.{.prefix=4,.u=.{.only={}},.v=.{.only={}},.suffix=10}};const s=&values[1];', '10'],
])('zero-sized siblings in a nonempty struct share their physical offset (%s)', (storage, suffix) => {
  const source = `const std=@import("std");const U=union(enum(u64)){only:void=7};const S=struct{prefix:u8,u:U,v:U,suffix:u16};fn get(n:*usize,s:*S)*S{n.*+=1;return s;}pub fn main()void{const initial=S{.prefix=3,.u=.{.only={}},.v=.{.only={}},.suffix=9};${storage}var n:usize=0;const p=&get(&n,s).u.only;const q=&get(&n,s).v.only;const r=&get(&n,s).u.only;get(&n,s).prefix=7;std.debug.print("{} {} {} {} {}",.{n,p==q,p==r,s.prefix,s.suffix});}`;
  expect(executeProgram('zig', source)).toMatchObject({
    kind: 'executed',
    stderr: `4 true true 7 ${suffix}`,
    uncaughtException: undefined,
  });
});

test('nested zero-sized fields retain offsets through nonempty aggregate fields', () => {
  const source = `const std=@import("std");const U=union(enum(u64)){only:void=7};const Inner=struct{n:u8,u:U};const Outer=struct{inner:Inner,u:U};fn get(s:*Outer)*Outer{return s;}pub fn main()void{var s:Outer=undefined;s.inner.n=7;const a=&get(&s).inner.u.only;const b=&get(&s).u.only;std.debug.print("{} {}",.{a==b,s.inner.n});}`;
  expect(executeProgram('zig', source)).toMatchObject({
    kind: 'executed',
    stderr: 'true 7',
    uncaughtException: undefined,
  });
});

test('zero-sized fields retain array offsets through indexing, views and captures', () => {
  const source = `const std=@import("std");const U=union(enum(u64)){only:void=7};const I=struct{n:u8,u:U};const O=struct{items:[2]I,u:U};fn get(n:*usize,o:*O)*O{n.*+=1;return o;}pub fn main()void{var o:O=undefined;var n:usize=0;const s=get(&n,&o);s.items[1].n=7;const outer=&get(&n,&o).u.only;const first=&s.items[0].u.only;const direct=&s.items[1].u.only;const fixed=&s.items[1..][0].u.only;const ptr=&(&s.items)[1].u.only;const implicit:[]I=&s.items;const dynamic=s.items[0..n];var count:usize=0;for(&s.items)|*item|{if(&item.u.only==outer)count+=1;}std.debug.print("{} {} {} {} {} {} {} {} {}",.{n,first==outer,direct==outer,fixed==outer,ptr==outer,&implicit[1].u.only==outer,&dynamic[1].u.only==outer,count,s.items[1].n});}`;
  expect(executeProgram('zig', source)).toMatchObject({
    kind: 'executed',
    stderr: '2 false true true true true true 1 7',
    uncaughtException: undefined,
  });
});

test.each([
  ['var value:O=undefined;const s=&value;', 'union(enum(u64)){only:void=7}', ''],
  ['var values:[2]O=undefined;const s=&values[1];', 'union(enum(u64)){only:void=7}', ''],
  ['var values:[2]O=undefined;const s=&values[1];', 'union(enum){only:void,other:u8}', ',.other=>unreachable'],
])(
  'switch pointer captures match ordinary zero-sized union payload addresses (%s %s)',
  (storage, union, extraProng) => {
    const source = `const std=@import("std");const U=${union};const O=struct{prefix:u8,u:U};fn get(n:*usize,o:*O)*O{n.*+=1;return o;}pub fn main()void{${storage}s.prefix=7;s.u=.{.only={}};var n:usize=0;const direct=&get(&n,s).u.only;switch(get(&n,s).u){.only=>|*payload|{std.debug.print("{} {} {}",.{payload==direct,n,s.prefix});}${extraProng}}}`;
    expect(executeProgram('zig', source)).toMatchObject({
      kind: 'executed',
      stderr: 'true 2 7',
      uncaughtException: undefined,
    });
  }
);

test.each([
  ['if', 'Oops', 'struct{x:u8,y:u8,z:void}', '.x=3,.y=4,', 'var value:O=undefined;const s=&value;'],
  ['if', 'Oops', 'struct{x:[2]u8,z:void}', '.x=.{3,4},', 'var values:[2]O=undefined;const s=&values[1];'],
  ['while', 'Oops', 'struct{x:u8,y:u8,z:void}', '.x=3,.y=4,', 'var values:[2]O=undefined;const s=&values[1];'],
  ['if', '', 'struct{x:u8,y:u8,z:void}', '.x=3,.y=4,', 'var value:O=undefined;const s=&value;'],
])(
  'error-union %s pointer captures retain the payload layout offset with error{%s}',
  (control, errors, payload, fields, storage) => {
    const stop = control === 'while' ? 'break;' : '';
    const source = `const std=@import("std");const P=${payload};const O=struct{e:error{${errors}}!P,v:void,prefix:u8};fn get(n:*usize,s:*O)*O{n.*+=1;return s;}pub fn main()void{${storage}s.e=.{${fields}.z={}};s.prefix=7;var n:usize=0;${control}(get(&n,s).e)|*p|{std.debug.print("{} {} {}",.{&p.z==&s.v,n,s.prefix});${stop}}else |_|{unreachable;}}`;
    expect(executeProgram('zig', source)).toMatchObject({
      kind: 'executed',
      stderr: 'true 1 7',
      uncaughtException: undefined,
    });
  }
);

test.each([
  'var value:E=undefined;const e=&value;',
  'var buf:[16]u8=undefined;var f=std.heap.FixedBufferAllocator.init(&buf);const e=try f.allocator().create(E);',
])('scalar error-union captures alias their ABI payload byte (%s)', (storage) => {
  const source = `const std=@import("std");const E=error{Oops}!u8;const U=extern union{a:*E,b:*[4]u8};pub fn main()!void{${storage}e.*=7;const u=U{.a=e};if(e.*)|*p|{std.debug.print("{} {} {}|",.{p==&u.b[2],p.*,u.b[2]});p.*=9;std.debug.print("{}|",.{u.b[2]});u.b[2]=11;std.debug.print("{}|",.{p.*});e.*=error.Oops;p.*=12;std.debug.print("{}|",.{u.b[2]});u.b[2]=13;const failed=if(e.*)|_| false else |_| true;std.debug.print("{} {}|",.{failed,p.*});e.*=14;std.debug.print("{}",.{p.*});}else |_|{unreachable;}}`;
  expect(executeProgram('zig', source)).toMatchObject({
    kind: 'executed',
    stderr: 'true 7 7|9|11|12|true 13|14',
    uncaughtException: undefined,
  });
});

test.each([
  'var value:E=undefined;const e=&value;',
  'var buf:[16]u8=undefined;var f=std.heap.FixedBufferAllocator.init(&buf);const e=try f.allocator().create(E);',
])('retained aggregate error payload fields remain writable when the tag changes (%s)', (storage) => {
  const source = `const std=@import("std");const P=struct{x:u8,z:void};const E=error{Oops}!P;pub fn main()!void{${storage}e.*=.{.x=7,.z={}};if (e.*)|*p|{const x=&p.x;e.*=error.Oops;p.x=9;const failed=if(e.*)|_| false else |_| true;std.debug.print("{} {} {}|",.{failed,p.x,x.*});e.*=.{.x=11,.z={}};std.debug.print("{} {}",.{p.x,x.*});}else |_|{unreachable;}}`;
  expect(executeProgram('zig', source)).toMatchObject({
    kind: 'executed',
    stderr: 'true 9 9|11 11',
    uncaughtException: undefined,
  });
});

test.each([
  ['struct{x:u8,y:u8,z:void}', '.{.x=7,.y=8,.z={}}', 'p.x', '[4]u8', '2'],
  ['[2]u8', '.{7,8}', 'p[0]', '[4]u8', '2'],
  ['struct{x:u16,z:void}', '.{.x=7,.z={}}', 'p.x', '[2]u16', '0'],
])('error-union payload subfields share byte-view pointer identity for %s', (payload, value, field, view, index) => {
  const source = `const std=@import("std");const E=error{Oops}!${payload};const U=extern union{a:*E,b:*${view}};pub fn main()void{var value:E=undefined;const e=&value;e.*=${value};const u=U{.a=e};if(e.*)|*p|{const alias=&u.b[${index}];std.debug.print("{} {} {}|",.{&${field}==alias,${field},alias.*});e.*=error.Oops;${field}=9;std.debug.print("{} {}",.{&${field}==alias,alias.*});}else |_|{unreachable;}}`;
  expect(executeProgram('zig', source)).toMatchObject({
    kind: 'executed',
    stderr: 'true 7 7|true 9',
    uncaughtException: undefined,
  });
});

test.each(['u7', 'u8', 'u16'])('byte-backed nested optional pointers retain live payloads for %s', (scalar) => {
  const source = `const std=@import("std");const E=error{Oops}!?${scalar};pub fn main()!void{var buf:[32]u8=undefined;var f=std.heap.FixedBufferAllocator.init(&buf);const e=try f.allocator().create(E);e.*=@as(?${scalar},7);if(e.*)|*p|{const q=&p.*.?;e.*=@as(?${scalar},11);std.debug.print("{} {}|",.{q.*,p.*.?});e.*=error.Oops;q.*=9;const failed=if(e.*)|_| false else |_| true;std.debug.print("{} {}|",.{failed,q.*});e.*=null;q.*=10;std.debug.print("{} {}|",.{p.*==null,q.*});e.*=@as(?${scalar},13);std.debug.print("{} {}",.{q.*,p.*.?});}else |_|unreachable;}`;
  expect(executeProgram('zig', source)).toMatchObject({
    kind: 'executed',
    stderr: '11 11|true 9|true 10|13 13',
    uncaughtException: undefined,
  });
});

test.each([
  'var value:U=undefined;const u=&value;',
  'var buf:[16]u8=undefined;var f=std.heap.FixedBufferAllocator.init(&buf);const u=try f.allocator().create(U);',
])('tagged union pointers keep their field type after a tag change (%s)', (storage) => {
  const source = `const std=@import("std");const U=union(enum){a:u8,b:u16};pub fn main()!void{${storage}u.*=.{.a=7};const p=&u.a;switch(u.*){.a=>|*q|{const same=p==q;u.*=.{.b=0x1234};std.debug.print("{} {} {}|",.{same,p.*,u.b});q.*=9;std.debug.print("{} {} {t}",.{p.*,u.b,u.*});},.b=>unreachable}}`;
  expect(executeProgram('zig', source)).toMatchObject({
    kind: 'executed',
    stderr: 'true 52 4660|9 4617 b',
    uncaughtException: undefined,
  });
});

test('retained tagged union aggregate fields update their portion of a new payload', () => {
  const source = `const std=@import("std");const A=struct{x:u8,y:u8};const U=union(enum){a:A,b:u16};pub fn main()void{var u=U{.a=.{.x=7,.y=8}};const p=&u.a.y;const other=U{.b=0x1234};u=other;std.debug.print("{}|",.{p.*});p.*=9;std.debug.print("{} {t}",.{u.b,u});}`;
  expect(executeProgram('zig', source)).toMatchObject({
    kind: 'executed',
    stderr: '18|2356 b',
    uncaughtException: undefined,
  });
});

test.each([
  ['union(enum){a:u16,b:u16}', 'var u:U=.{.a=7};', 'U', '&u', '2', 'u'],
  ['union(enum){a:u16,b:u16}', 'const S=struct{u:U,tail:u16};var s:S=.{.u=.{.a=7},.tail=3};', 'S', '&s', '3', 's.u'],
  ['union(enum(u16)){a:u16}', 'var u:U=.{.a=7};', 'U', '&u', '1', 'u'],
])(
  'tagged union field and byte-view pointers share map keys for %s',
  (definition, storage, owner, root, length, union) => {
    const source = `const std=@import("std");const U=${definition};pub fn main()!void{${storage}const P=extern union{u:*${owner},words:*[${length}]u16};const p=&${union}.a;var map=std.AutoHashMap(*u16,u8).init(std.heap.page_allocator);defer map.deinit();try map.put(p,42);const alias=P{.u=${root}};const q=&alias.words[0];std.debug.print("{} {} {}|{any}|",.{p==q,p.*,q.*,map.get(q)});q.*=9;std.debug.print("{} {}",.{p.*,${union}.a});}`;
    expect(executeProgram('zig', source)).toMatchObject({
      kind: 'executed',
      stderr: 'true 7 7|42|9 9',
      uncaughtException: undefined,
    });
  }
);

test.each([
  ['void', 'var value:U=undefined;const u=&value;'],
  ['struct{}', 'var value:U=undefined;const u=&value;'],
  ['[0]u8', 'var value:U=undefined;const u=&value;'],
  [
    'void',
    'var buf:[16]u8=undefined;var f=std.heap.FixedBufferAllocator.init(&buf);const u=try f.allocator().create(U);',
  ],
])('zero-sized union field and reinterpreted pointers share identity for %s (%s)', (child, storage) => {
  const initial = child === 'void' ? '{}' : '.{}';
  const source = `const std=@import("std");const Z=${child};const U=union(enum){a:Z,b:u16};const P=extern union{u:*U,z:*Z};pub fn main()!void{${storage}u.*=.{.a=${initial}};const p=&u.a;var map=std.AutoHashMap(*Z,u8).init(std.heap.page_allocator);defer map.deinit();try map.put(p,42);const alias=P{.u=u};std.debug.print("{} {any}|",.{p==alias.z,map.get(alias.z)});u.*=.{.b=9};std.debug.print("{} {any} {}",.{p==alias.z,map.get(alias.z),u.b});}`;
  expect(executeProgram('zig', source)).toMatchObject({
    kind: 'executed',
    stderr: 'true 42|true 42 9',
    uncaughtException: undefined,
  });
});

test.each([
  ['const copy=u;', 'copy'],
  ['', 'identity(u)'],
])('tagged union copies retain inactive bytes through %s%s', (preparation, sourceValue) => {
  const source = `const std=@import("std");const U=union(enum){wide:u16,small:u8,unused:[1000]u8};fn identity(u:U)U{return u;}pub fn main()void{var u:U=.{.wide=0x1234};const p=&u.wide;u=.{.small=0x56};${preparation}var v:U=.{.wide=0};const q=&v.wide;v=${sourceValue};std.debug.print("{x} {x} {t}",.{p.*,q.*,v});}`;
  expect(executeProgram('zig', source)).toMatchObject({
    kind: 'executed',
    stderr: '1256 1256 small',
    uncaughtException: undefined,
  });
});

test.each([
  ['.{.small=0x56}', 'u', '1256'],
  ['.{.small=0x56}', 'identity(u)', '1256'],
  ['U{.small=0x56}', 'u', '56'],
])(
  'union result-location stores preserve prior bytes before copying %s through %s',
  (initializer, copied, expected) => {
    const source = `const std=@import("std");const U=union(enum){wide:u16,small:u8};fn identity(u:U)U{return u;}pub fn main()void{var u:U=.{.wide=0x1234};u=${initializer};var v:U=.{.wide=0};const q=&v.wide;v=${copied};std.debug.print("{x} {t}",.{q.*,v});}`;
    expect(executeProgram('zig', source)).toMatchObject({
      kind: 'executed',
      stderr: `${expected} small`,
      uncaughtException: undefined,
    });
  }
);

test.each([
  ['I', '.{.wide=0x1234}', '.{.small=0x78}', 'u', ''],
  ['I', '.{.wide=0x1234}', '.{.small=0x78}', 'identity(u)', ''],
  ['I', '.{.wide=0x1234}', '.{.empty={}}', 'u', ''],
  ['I', '.{.wide=0x1234}', '.{.empty={}}', 'identity(u)', ''],
  ['struct{value:I}', '.{.value=.{.wide=0x1234}}', '.{.value=.{.empty={}}}', 'identity(u)', ''],
  ['I', '.{.wide=0x1234}', '.{.small=0x78}', 'identity(u)', '_=&u.inner.wide;'],
])('revisited union variants retain nested writes through %s %s %s %s', (shape, first, later, copied, address) => {
  const source = `const std=@import("std");const I=union(enum){wide:u16,small:u8,empty:void};const U=union(enum){inner:${shape},small:u8,wide:u16};fn identity(u:U)U{return u;}pub fn main()void{var u:U=.{.inner=${first}};${address}u=.{.small=0x56};u=.{.inner=${later}};u=.{.small=0x9a};var v:U=.{.wide=0};const p=&v.wide;v=${copied};std.debug.print("{x} {t}",.{p.*,v});}`;
  expect(executeProgram('zig', source)).toMatchObject({
    kind: 'executed',
    stderr: '129a small',
    uncaughtException: undefined,
  });
});

test('tagged union copies preserve references in retained inactive fields', () => {
  const source = `const std=@import("std");const U=union(enum){ptr:*u8,empty:void};fn identity(u:U)U{return u;}pub fn main()void{var first:u8=7;var second:u8=3;var a:U=.{.ptr=&first};const p=&a.ptr;a=.{.empty={}};var b:U=.{.ptr=&second};const q=&b.ptr;b=identity(a);q.*.*=9;std.debug.print("{} {} {} {t}",.{p.*==q.*,first,second,b});}`;
  expect(executeProgram('zig', source)).toMatchObject({
    kind: 'executed',
    stderr: 'true 9 3 empty',
    uncaughtException: undefined,
  });
});

test.each([
  ['void', '{}'],
  ['struct{}', '.{}'],
])('zero-sized fields projected through a reinterpreted aggregate share locations for %s', (child, initial) => {
  const source = `const std=@import("std");const Z=${child};const U=union(enum(u16)){a:Z,b:u8};const V=struct{x:u16,z:Z};const P=extern union{u:*U,v:*V};pub fn main()!void{var u:U=.{.a=${initial}};const p=&u.a;const alias=P{.u=&u};const q=&alias.v.z;var map=std.AutoHashMap(*Z,u8).init(std.heap.page_allocator);defer map.deinit();try map.put(p,42);std.debug.print("{} {any}|",.{p==q,map.get(q)});u=.{.b=9};std.debug.print("{} {any} {}",.{p==&alias.v.z,map.get(&alias.v.z),u.b});}`;
  expect(executeProgram('zig', source)).toMatchObject({
    kind: 'executed',
    stderr: 'true 42|true 42 9',
    uncaughtException: undefined,
  });
});

test.each([
  ['u8', '0', 'const copy=outer.value.u;sum+=copy.wide;', 'sum,p.*,outer.value.data[999]', '7000 7 0'],
  ['u8', '0', 'outer.value.u=v;', 'p.*,q.*,outer.value.data[999]', '7 7 0'],
  ['*u8', '&marker', 'outer.value.u=v;', 'p.*,q.*,outer.value.data[999].*', '7 7 5'],
])('sparse union copies visit only their region beside a [%s] buffer', (child, item, operation, printed, expected) => {
  const marker = child === '*u8' ? 'var marker:u8=5;' : '';
  const reads = printed.startsWith('sum,');
  const locals = reads ? 'var sum:usize=0;' : 'var v:U=.{.wide=7};const q=&v.wide;';
  const source = `const std=@import("std");const U=union(enum){wide:u16,small:u8};const S=struct{data:[1000]${child},u:U};const Outer=union(enum){value:S,empty:void};pub fn main()void{${marker}var outer:Outer=.{.value=.{.data=@splat(${item}),.u=.{.wide=${reads ? 7 : 3}}}};const p=&outer.value.u.wide;${locals}for(0..1000)|_|{${operation}}std.debug.print("{} {} {}",.{${printed}});}`;
  expect(executeProgram('zig', source)).toMatchObject({
    kind: 'executed',
    stderr: expected,
    uncaughtException: undefined,
  });
});

test.each([
  ['struct{x:u8,y:u8}', 'u8', '?S', '3', '.{.x=7,.y=8}', '.?.x', '.{.x=11,.y=8}'],
  ['struct{x:u16}', 'u16', '?S', '2', '.{.x=7}', '.?.x', '.{.x=11}'],
  ['[2]u8', 'u8', '?S', '3', '.{7,8}', '.?[0]', '.{11,8}'],
  ['struct{x:u8,y:u8}', 'u8', '??S', '4', '@as(?S,.{.x=7,.y=8})', '.?.?.x', '@as(?S,.{.x=11,.y=8})'],
])(
  'optional %s field addresses agree with their integer views (%s, %s)',
  (shape, scalar, optional, length, initial, field, replacement) => {
    const source = `const std=@import("std");const S=${shape};const O=${optional};const U=extern union{o:*O,b:*[${length}]${scalar}};pub fn main()!void{var o:O=${initial};const p=&o${field};const alias=U{.o=&o};const q=&alias.b[0];var map=std.AutoHashMap(*${scalar},u8).init(std.heap.page_allocator);defer map.deinit();try map.put(p,42);std.debug.print("{} {} {}|{any}|",.{p==q,p.*,q.*,map.get(q)});q.*=9;std.debug.print("{} {}|",.{p.*,o${field}});o=${replacement};std.debug.print("{} {} {any}",.{p.*,q.*,map.get(q)});}`;
    expect(executeProgram('zig', source)).toMatchObject({
      kind: 'executed',
      stderr: 'true 7 7|42|9 9|11 11 42',
      uncaughtException: undefined,
    });
  }
);

test.each([
  ['u8', '10000', '?S', '@as(S,@splat(1))', '[10001]u8', '0', 'v.?', ''],
  ['u16', '5000', '??S', '@as(?S,@as(S,@splat(1)))', '[5002]u16', '0', 'v.?.?', ''],
  ['u8', '10000', 'error{Oops}!S', '@as(S,@splat(1))', '[10002]u8', '2', '(try v)', ''],
  ['u16', '5000', 'error{Oops}!S', '@as(S,@splat(1))', '[5001]u16', '0', '(try v)', ''],
  [
    'u8',
    '10000',
    '?S',
    '@as(S,@splat(1))',
    '[10001]u8',
    '10000',
    'v.?',
    'p.*=0;std.debug.print("{}|",.{v==null});p.*=1;',
  ],
])(
  'byte views synchronize a scalar region of %s array storage (%s %s)',
  (scalar, length, type, initial, bytes, index, payload, tagEdit) => {
    const write = tagEdit || 'p.*=9;';
    const expected = tagEdit ? 'true|100 1 1' : '100 9 1';
    const source = `const std=@import("std");const S=[${length}]${scalar};const W=${type};const U=extern union{a:*W,b:*${bytes}};pub fn main()!void{var v:W=${initial};const alias=U{.a=&v};const p=&alias.b[${index}];var sum:usize=0;for(0..100)|_|sum+=p.*;${write}std.debug.print("{} {} {}",.{sum,${payload}[0],${payload}[${length}-1]});}`;
    expect(executeProgram('zig', source)).toMatchObject({
      kind: 'executed',
      stderr: expected,
      uncaughtException: undefined,
    });
  }
);

test.each([
  [
    'fixed',
    '_=init;var writer=std.Io.Writer.fixed(&first);var other=std.Io.Writer.fixed(&second);',
    '&writer',
    '&other',
  ],
  [
    'file',
    'var writer=std.Io.File.stdout().writer(init.io,&first);var other=std.Io.File.stdout().writer(init.io,&second);',
    '&writer.interface',
    '&other.interface',
  ],
])('word aliases use the native layout of a %s writer', (_kind, construct, writer, other) => {
  const source = `const std=@import("std");const U=extern union{writer:*std.Io.Writer,words:*[2]usize};pub fn main(init:std.process.Init)void{var first:[8]u8=@splat(1);var second:[4]u8=@splat(2);${construct}const a=U{.writer=${writer}};const b=U{.writer=${other}};a.words[1]=b.words[1];a.writer.buffer[0]=9;std.debug.print("{} {} {} {}",.{a.writer.buffer.len,a.writer.end,first[0],second[0]});}`;
  expect(executeProgram('zig', source)).toMatchObject({
    kind: 'executed',
    stderr: '8 0 1 9',
    uncaughtException: undefined,
  });
});

test.each([
  [
    'fixed',
    '_=init;var writer=std.Io.Writer.fixed(&first);var other=std.Io.Writer.fixed(&second);',
    '&writer',
    '&other',
  ],
  [
    'file',
    'var writer=std.Io.File.stdout().writer(init.io,&first);var other=std.Io.File.stdout().writer(init.io,&second);',
    '&writer.interface',
    '&other.interface',
  ],
])('native %s writer word identities match live fields and equivalent headers', (_kind, construct, writer, other) => {
  const source = `const std=@import("std");const U=extern union{writer:*std.Io.Writer,words:*[4]usize};pub fn main(init:std.process.Init)!void{var first:[8]u8=undefined;var second:[4]u8=undefined;${construct}const a=U{.writer=${writer}};const b=U{.writer=${other}};const tag=a.words[0];const p=&a.writer.end;const q=&a.words[3];const n=&a.writer.buffer.len;const m=&a.words[2];var map=std.AutoHashMap(*usize,u8).init(std.heap.page_allocator);defer map.deinit();try map.put(p,42);try map.put(n,43);q.*=2;m.*=5;std.debug.print("{} {} {} {any} {}|{} {any} {}",.{tag==a.words[0],tag==b.words[0],p==q,map.get(q),p.*,n==m,map.get(m),n.*});}`;
  expect(executeProgram('zig', source)).toMatchObject({
    kind: 'executed',
    stderr: 'true true true 42 2|true 43 5',
    uncaughtException: undefined,
  });
});

test.each([
  'var local:S=undefined;const s=&local;',
  'var bytes:[32]u8=undefined;var f=std.heap.FixedBufferAllocator.init(&bytes);const s=try f.allocator().create(S);',
])('raw header words and interior bytes share the slice-length location with %s', (storage) => {
  const source = `const std=@import("std");const S=struct{data:[]u8};const U=extern union{s:*S,words:*[2]usize,raw:*[16]u8};const L=extern union{n:*usize,raw:*[8]u8};pub fn main()!void{var data:[4]u8=@splat(0);${storage}s.data=&data;const u=U{.s=s};const p=&s.data.len;const q=&u.words[1];const b=L{.n=p};std.debug.print("{} {} {}|",.{p==q,&b.raw[1]==&u.raw[9],q.*});q.*=3;std.debug.print("{} {}",.{p.*,s.data.len});}`;
  expect(executeProgram('zig', source)).toMatchObject({
    kind: 'executed',
    stderr: 'true true 4|3 3',
    uncaughtException: undefined,
  });
});

test.each([
  ['u16', '0x1234', 'u', '129a'],
  ['u16', '0x1234', 'identity(u)', '129a'],
  ['u32', '0x12345678', 'u', '1234569a'],
  ['u32', '0x12345678', 'identity(u)', '1234569a'],
])('unaddressed extern union stores retain prior %s bytes through %s %s', (wide, initial, result, expected) => {
  const source = `const std=@import("std");const U=extern union{wide:${wide},small:u8};fn identity(u:U)U{return u;}pub fn main()void{var u:U=.{.wide=${initial}};u=.{.small=0x9a};const v=${result};std.debug.print("{x}",.{v.wide});}`;
  expect(executeProgram('zig', source)).toMatchObject({
    kind: 'executed',
    stderr: expected,
    uncaughtException: undefined,
  });
});

test.each([
  ['union(enum)', 'u.*=U{.small=0x56};'],
  ['union(enum)', 'const v=U{.small=0x56};u.*=v;'],
  ['union(enum)', 'update(u,0x56);'],
  ['extern union', 'u.*=U{.small=0x56};'],
  ['extern union', 'update(u,0x56);'],
])('whole %s copies replace the old payload bytes through %s', (layout, assignment) => {
  const source = `const std=@import("std");const U=${layout}{wide:u16,small:u8};fn update(u:*U,n:u8)void{u.*=U{.small=n};}pub fn main()void{var local:U=.{.wide=0x1234};const u=&local;const p=&u.wide;${assignment}std.debug.print("{x}",.{p.*});}`;
  expect(executeProgram('zig', source)).toMatchObject({ kind: 'executed', stderr: '56', uncaughtException: undefined });
});

test('a whole union store clears overlapping bytes in allocator storage', () => {
  const source = `const std=@import("std");const U=union(enum){wide:u16,small:u8};pub fn main()!void{var bytes:[8]u8=undefined;var f=std.heap.FixedBufferAllocator.init(&bytes);const p=try f.allocator().create(U);p.*=.{.wide=0x1234};p.*=U{.small=0x56};std.debug.print("{x} {x}",.{bytes[0],bytes[1]});}`;
  expect(executeProgram('zig', source)).toMatchObject({
    kind: 'executed',
    stderr: '56 0',
    uncaughtException: undefined,
  });
});

test.each([
  ['?u8', 'u16', '0x1234', '0'],
  ['?u16', 'u32', '0x12345678', '0'],
  ['?u8', 'u32', '0x12345678', '12340000'],
])('anonymous union stores replace the entire %s payload within %s', (optional, wide, initial, expected) => {
  const source = `const std=@import("std");const U=union(enum){o:${optional},w:${wide}};pub fn main()void{var u:U=.{.w=${initial}};const p=&u.w;u=.{.o=null};std.debug.print("{x}",.{p.*});}`;
  expect(executeProgram('zig', source)).toMatchObject({
    kind: 'executed',
    stderr: expected,
    uncaughtException: undefined,
  });
});

test.each([
  ['S', '0x12345678', '.{.x=null,.y=9}', '9'],
  ['[2]?u8', '0x12345678', '.{null,null}', '0'],
  ['?S', '0x12345678', '.{.x=null,.y=9}', '9'],
  ['?u16', '0x12005678', 'u.o', '12005678'],
  ['?u16', '0x12015678', 'u.o', '12015678'],
  ['[2]?u8', '0x12345678', '.{u.o[1],u.o[0]}', '12341234'],
])('union result locations preserve the bytes of %s from %s through %s', (type, initial, value, expected) => {
  const source = `const std=@import("std");const S=struct{x:?u8,y:u16};const U=union(enum){o:${type},w:u32};pub fn main()void{var u:U=.{.w=${initial}};const p=&u.w;u=.{.o=${value}};std.debug.print("{x}",.{p.*});}`;
  expect(executeProgram('zig', source)).toMatchObject({
    kind: 'executed',
    stderr: expected,
    uncaughtException: undefined,
  });
});

test.each([
  ['', 'u.o[0..3].*', '1200340056007800'],
  ['', '(blk:{const q=u.o[0..3];break :blk q;}).*', '1200340056007800'],
  ['const V=extern union{w:*u64,a:*[4]?u8};const view=V{.w=p};', 'view.a[1..4].*', '1200120034005600'],
])('union result locations preserve bytes through the array pointer %s%s', (setup, value, stderr) => {
  const source = `const std=@import("std");const U=union(enum){o:[3]?u8,w:u64};pub fn main()void{var u:U=.{.w=0x1200340056007800};const p=&u.w;${setup}u=.{.o=${value}};std.debug.print("{x}",.{p.*});}`;
  expect(executeProgram('zig', source)).toMatchObject({ kind: 'executed', stderr, uncaughtException: undefined });
});

test.each([
  ['[1:null]?u8', 'u32', '0x12345678'],
  ['[1:null]?u16', 'u64', '0x123456789abcdef0'],
])('union result locations encode the full sentinel of %s within %s', (type, wide, initial) => {
  const source = `const std=@import("std");const U=union(enum){o:${type},w:${wide}};pub fn main()void{var u:U=.{.w=${initial}};const p=&u.w;u=.{.o=.{null}};std.debug.print("{x}",.{p.*});}`;
  expect(executeProgram('zig', source)).toMatchObject({ kind: 'executed', stderr: '0', uncaughtException: undefined });
});

test.each([
  ['', 'std.debug.print("{}",.{p.a});', 'invalid enum value'],
  ['p.*=.{.a=7};bytes[0]=255;', 'std.debug.print("{t}",.{p.*});', 'invalid enum value'],
  ['p.*=.{.a=7};bytes[0]=255;', 'std.debug.print("{any}",.{p.*});', 'invalid enum value'],
  ['p.*=.{.a=7};bytes[0]=255;', 'std.debug.print("{s}",.{@tagName(p.*)});', 'invalid enum value'],
  ['p.*=.{.a=7};bytes[0]=255;', 'switch(p.*){.a=>{},.b=>{}}', 'switch on corrupt value'],
])('invalid byte-backed union tags produce a Zig panic for %s %s', (setup, read, expected) => {
  const source = `const std=@import("std");const U=union(enum(u8)){a:u8,b:u8};pub fn main()!void{var bytes:[8]u8=undefined;var f=std.heap.FixedBufferAllocator.init(&bytes);const p=try f.allocator().create(U);${setup}${read}}`;
  expect(executeProgram('zig', source)).toMatchObject({
    kind: 'executed',
    uncaughtException: `panic: ${expected}`,
  });
});

test('copying an invalid union tag preserves its raw bytes until an operation reads it', () => {
  const source = `const std=@import("std");const U=union(enum(u8)){a:u8,b:u8};pub fn main()!void{var bytes:[8]u8=undefined;var f=std.heap.FixedBufferAllocator.init(&bytes);const p=try f.allocator().create(U);const q=try f.allocator().create(U);p.*=.{.a=7};bytes[0]=254;q.*=p.*;std.debug.print("{x} {x} {x}",.{bytes[2],bytes[3],@intFromEnum(q.*)});}`;
  expect(executeProgram('zig', source)).toMatchObject({
    kind: 'executed',
    stderr: 'fe 7 fe',
    uncaughtException: undefined,
  });
});

test.each([
  [254, 'false', undefined],
  [255, '', 'panic: switch on corrupt value'],
])('union equality compares raw tags before inspecting the variant for tag %s', (other, stderr, uncaughtException) => {
  const source = `const std=@import("std");const U=union(enum(u8)){a:u8,b:u8};pub fn main()!void{var bytes:[8]u8=undefined;var f=std.heap.FixedBufferAllocator.init(&bytes);const p=try f.allocator().create(U);const q=try f.allocator().create(U);p.*=.{.a=7};q.*=.{.a=7};bytes[0]=255;bytes[2]=${other};std.debug.print("{}",.{std.meta.eql(p.*,q.*)});}`;
  expect(executeProgram('zig', source)).toMatchObject({ kind: 'executed', stderr, uncaughtException });
});

test.each([
  ['.bits=0', '', 'true', 1],
  ['.bits=1', 'const v=identity(u);_=&v;', 'true', 1],
  ['.empty={}', 'const v=identity(u);_=&v;', 'false', 2],
])('union root collection follows the surviving payload bytes after %s', (variant, copied, clear, count) => {
  const source = `const std=@import("std");const U=union(enum){p:*Turtle,bits:usize,empty:void};fn identity(u:U)U{return u;}fn make(a:std.mem.Allocator)!U{const p=try a.create(Turtle);p.*=Turtle.init(0,1);return .{.p=p};}pub fn main(init:std.process.Init)!void{var u=try make(init.gpa);u=.{${variant}};${copied}const t=Turtle.init(0,0);std.debug.print("{}",.{t.canMoveForward()});_=&u;}`;
  const result = executeProgram('zig', source);
  expect(result).toMatchObject({ kind: 'executed', stderr: clear, uncaughtException: undefined });
  if (result.kind === 'executed') expect(result.finalTurtles).toHaveLength(count);
});

test.each([
  ['@memcpy(&b.bytes,&a.bytes);', '', 'false', 2],
  ['@memmove(&b.bytes,&a.bytes);', '', 'false', 2],
  ['std.mem.copyForwards(u8,&b.bytes,&a.bytes);', '', 'false', 2],
  ['std.mem.copyBackwards(u8,&b.bytes,&a.bytes);', '', 'false', 2],
  ['var bytes:[8]u8=undefined;@memcpy(&bytes,&a.bytes);a.bits=0;@memcpy(&b.bytes,&bytes);', '', 'false', 2],
  [
    'var x:[3]u8=undefined;var y:[5]u8=undefined;@memcpy(&x,a.bytes[0..3]);@memcpy(&y,a.bytes[3..8]);a.bits=0;@memcpy(b.bytes[0..3],&x);@memcpy(b.bytes[3..8],&y);',
    '',
    'false',
    2,
  ],
  [
    'var x:[4]u8=undefined;var y:[4]u8=undefined;@memcpy(&y,a.bytes[4..8]);@memcpy(&x,a.bytes[0..4]);a.bits=0;@memcpy(b.bytes[4..8],&y);@memcpy(b.bytes[0..4],&x);',
    '',
    'false',
    2,
  ],
  [
    'var x:[4]u8=undefined;var y:[4]u8=undefined;@memcpy(&x,a.bytes[0..4]);@memcpy(&y,a.bytes[4..8]);b.bits=1;@memcpy(b.bytes[0..4],&x);var c=b;c.bits=1;@memcpy(c.bytes[4..8],&y);@memcpy(c.bytes[0..4],&x);b=c;',
    '',
    'false',
    2,
  ],
  ['b.bits=1;@memcpy(b.bytes[4..8],a.bytes[4..8]);', '', 'true', 1],
  ['@memcpy(&b.bytes,&a.bytes);', 'b.bits=0;', 'true', 1],
])('raw byte transfers keep surviving turtle pointers through %s', (copy, overwrite, clear, count) => {
  const source = `const std=@import("std");const U=extern union{p:*Turtle,bits:usize,bytes:[8]u8};fn make(a:std.mem.Allocator)!U{const p=try a.create(Turtle);p.*=Turtle.init(0,1);return .{.p=p};}pub fn main(init:std.process.Init)!void{var a=try make(init.gpa);var b:U=.{.bits=0};${copy}a.bits=0;${overwrite}const t=Turtle.init(0,0);std.debug.print("{}",.{t.canMoveForward()});_=&b;}`;
  const result = executeProgram('zig', source);
  expect(result).toMatchObject({ kind: 'executed', stderr: clear, uncaughtException: undefined });
  if (result.kind === 'executed') expect(result.finalTurtles).toHaveLength(count);
});

test.each([
  ['p:*Turtle', '.p=p', '8', 'for(a.bytes,0..)|v,i|b.bytes[i]=v;', '', 'false'],
  [
    'p:*Turtle',
    '.p=p',
    '8',
    'var temp:[8]u8=undefined;for(a.bytes,0..)|v,i|temp[i]=v;@memcpy(&b.bytes,&temp);',
    '',
    'false',
  ],
  ['p:*Turtle', '.p=p', '8', 'var temp=a.bytes;_=&temp;@memcpy(&b.bytes,&temp);', '', 'false'],
  [
    'p:*Turtle',
    '.p=p',
    '8',
    'var temp:[8]u8=undefined;@memcpy(&temp,&a.bytes);const copied=identity(temp);@memcpy(&b.bytes,&copied);',
    '',
    'false',
  ],
  ['p:*Turtle', '.p=p', '8', 'for(a.bytes,0..)|v,i|b.bytes[i]=v;', 'b.bytes[0]^=1;', 'true'],
  [
    'nested:extern struct{prefix:usize,p:*Turtle}',
    '.nested=.{.prefix=7,.p=p}',
    '16',
    'for(a.bytes,0..)|v,i|b.bytes[i]=v;',
    '',
    'false',
  ],
  ['refs:[2]?*Turtle', '.refs=.{null,p}', '16', 'for(a.bytes,0..)|v,i|b.bytes[i]=v;', '', 'false'],
])(
  'ordinary byte stores recover surviving turtle pointers for %s %s',
  (fields, initial, length, copy, overwrite, clear) => {
    const source = `const std=@import("std");const U=extern union{${fields},bytes:[${length}]u8};fn identity(value:[${length}]u8)[${length}]u8{return value;}fn make(a:std.mem.Allocator)!U{const p=try a.create(Turtle);p.*=Turtle.init(0,1);return .{${initial}};}pub fn main(init:std.process.Init)!void{var a=try make(init.gpa);var b:U=.{.bytes=@splat(0)};${copy}@memset(&a.bytes,0);${overwrite}const t=Turtle.init(0,0);std.debug.print("{}",.{t.canMoveForward()});_=&b;}`;
    expect(executeProgram('zig', source)).toMatchObject({
      kind: 'executed',
      stderr: clear,
      uncaughtException: undefined,
    });
  }
);

test.each([500, 1000])('reusable raw buffers do not accumulate work after %s distinct pointer copies', (count) => {
  const source = `const std=@import("std");const U=extern union{p:*u8,bytes:[8]u8};pub fn main()void{var values:[${count}]u8=undefined;var tmp:[8]u8=undefined;var b:U=undefined;_=&tmp;for(0..${count})|i|{const a=U{.p=&values[i]};@memcpy(&tmp,&a.bytes);@memcpy(&b.bytes,&tmp);}std.debug.print("{}",.{b.p==&values[${count}-1]});}`;
  expect(executeProgram('zig', source)).toMatchObject({
    kind: 'executed',
    stderr: 'true',
    uncaughtException: undefined,
  });
});

test.each(['var y=x;', 'var y:U=undefined;for(x.bytes,0..)|v,i|y.bytes[i]=v;'])(
  'a union pointer to an array retains each turtle after an element pointer is encoded through %s',
  (copy) => {
    const source = `const std=@import("std");const U=extern union{p:*[2]Turtle,bytes:[8]u8};const V=extern union{p:*Turtle,bytes:[8]u8};fn make(g:std.mem.Allocator)!U{const a=try g.create([2]Turtle);a.*=.{Turtle.init(4,4),Turtle.init(0,1)};const x=U{.p=a};${copy}const y_ptr=&y;const z=V{.p=&a[0]};_=z.bytes[0];return y_ptr.*;}pub fn main(init:std.process.Init)!void{const u=try make(init.gpa);const t=Turtle.init(0,0);std.debug.print("{}",.{t.canMoveForward()});_=&u;}`;
    const result = executeProgram('zig', source);
    expect(result).toMatchObject({ kind: 'executed', stderr: 'false', uncaughtException: undefined });
    if (result.kind === 'executed') expect(result.finalTurtles).toHaveLength(3);
  }
);

test.each([
  ['1000001', '.a=1', '_=init;'],
  ['2000001', '.a=1', '_=init;'],
  ['2000001', '.t=p', 'const p=try init.gpa.create(Turtle);p.*=Turtle.init(0,1);'],
])('union history leaves a %s-byte inactive field sparse when storing %s', (length, initial, setup) => {
  const source = `const std=@import("std");const U=extern union{a:u8,b:u64,t:*Turtle,unused:[${length}]u8};fn make(init:std.process.Init)!U{${setup}return .{${initial}};}pub fn main(init:std.process.Init)!void{var u=try make(init);u=.{.b=0};const t=Turtle.init(0,0);std.debug.print("{}",.{t.canMoveForward()});_=&u;}`;
  expect(executeProgram('zig', source)).toMatchObject({
    kind: 'executed',
    stderr: 'true',
    uncaughtException: undefined,
  });
});

test.each([
  ['?S', '.{.x=1,.y=2}', '.?'],
  ['??S', '@as(?S,.{.x=1,.y=2})', '.?.?'],
])('reinitializing a null %s reuses retained payload fields', (optional, initial, unwrap) => {
  const source = `const std=@import("std");const S=struct{x:u8,y:u8};pub fn main()void{var o:${optional}=${initial};const p=&o${unwrap};const x=&p.x;o=null;o=.{.x=7,.y=8};std.debug.print("{} {} {} {}",.{x.*,p.y,o${unwrap}.x,o${unwrap}.y});}`;
  expect(executeProgram('zig', source)).toMatchObject({
    kind: 'executed',
    stderr: '7 8 7 8',
    uncaughtException: undefined,
  });
});

const retainedOptionalCases = [
  ['struct{x:u8,y:u8}', '?S', '.?', '.x', '.y', '.{.x=1,.y=2}', '.{.x=p.y,.y=p.x}'],
  ['struct{x:u8,y:u8}', '??S', '.?.?', '.x', '.y', '.{.x=1,.y=2}', '.{.x=p.y,.y=p.x}'],
  ['[2]u8', '?S', '.?', '[0]', '[1]', '.{1,2}', '.{p[1],p[0]}'],
  ['[2]u8', '??S', '.?.?', '[0]', '[1]', '.{1,2}', '.{p[1],p[0]}'],
] as const;

describe.each([
  'var local:O=undefined;const o=&local;',
  'var buf:[16]u8=undefined;var f=std.heap.FixedBufferAllocator.init(&buf);const o=try f.allocator().create(O);',
])('tagged result locations with %s', (storage) => {
  test.each(retainedOptionalCases)(
    'initializers for %s in %s read the previous bytes through retained pointers',
    (shape, optional, unwrap, left, right, initial, literal) => {
      const source = `const std=@import("std");const S=${shape};const O=${optional};pub fn main()!void{${storage}o.*=${initial};const p=&o.*${unwrap};o.*=null;p${left}=3;p${right}=4;o.*=${literal};std.debug.print("{} {} {} {}",.{p${left},p${right},o.*${unwrap}${left},o.*${unwrap}${right}});}`;
      expect(executeProgram('zig', source)).toMatchObject({
        kind: 'executed',
        stderr: '4 4 4 4',
        uncaughtException: undefined,
      });
    }
  );
  test.each([
    ['S', ''],
    ['?S', '.?'],
    ['??S', '.?.?'],
  ])('error-union activation preserves the retained %s payload', (payload, unwrap) => {
    const source = `const std=@import("std");const S=struct{x:u8,y:u8};const O=error{Oops}!${payload};pub fn main()!void{${storage}o.*=.{.x=1,.y=2};if(o.*)|*q|{const p=&q.*${unwrap};o.*=error.Oops;p.x=3;p.y=4;o.*=.{.x=p.y,.y=p.x};const now=(try o.*)${unwrap};std.debug.print("{} {} {} {}",.{p.x,p.y,now.x,now.y});}else |_|unreachable;}`;
    expect(executeProgram('zig', source)).toMatchObject({
      kind: 'executed',
      stderr: '4 4 4 4',
      uncaughtException: undefined,
    });
  });
});

test.each([
  ['packed struct{x:u8}', 'P', '', '==', 'false'],
  ['packed struct{x:u8}', 'P', '', '!=', 'true'],
  ['packed union{x:u8,y:u8}', 'P', '', '==', 'false'],
  ['packed union{x:u8,y:u8}', 'P', '', '!=', 'true'],
  ['packed struct{x:u8}', '?P', '.?', '==', 'false'],
])('packed %s comparison snapshots the earlier operand through %s', (shape, type, unwrap, operator, expected) => {
  const source = `const std=@import("std");const P=${shape};const A=${type};fn change(p:*A)A{p.*${unwrap}.x=2;return p.*;}pub fn main()void{var a:A=.{.x=1};std.debug.print("{} {}",.{a${operator}change(&a),a${unwrap}.x});}`;
  expect(executeProgram('zig', source)).toMatchObject({
    kind: 'executed',
    stderr: `${expected} 2`,
    uncaughtException: undefined,
  });
});

test('writer result types use the canonical usize and mutable byte slice', () => {
  const source = `const std=@import("std");fn less(n:usize,a:u8,b:u8)bool{return n>0 and a<b;}
pub fn main()!void{var b:[2]u8=undefined;var w=std.Io.Writer.fixed(&b);const n=try w.write("x");var a=[_]u8{2,1};std.sort.heap(u8,&a,n,less);std.debug.print("{} {} {}",.{a[0],a[1],@TypeOf(w.buffered())==[]u8});}`;
  expect(executeProgram('zig', source)).toMatchObject({
    kind: 'executed',
    stderr: '1 2 true',
    uncaughtException: undefined,
  });
});

test('indexing, pointer arithmetic, and inline captures preserve the alignment of their offsets', () => {
  const program = `const std = @import("std");
pub fn main() void {
    var data: [2]u8 align(8) = .{ 1, 2 };
    const array: *allowzero align(8) volatile [2]u8 = &data;
    std.debug.print("{s}|{s}|{s}\\n", .{
        @typeName(@TypeOf(array.ptr)), @typeName(@TypeOf(array.ptr + 1)), @typeName(@TypeOf(&array[1])),
    });
    inline for (array) |*item| std.debug.print("{s}\\n", .{@typeName(@TypeOf(item))});
}`;
  expect(executeProgram('zig', program)).toMatchObject({
    kind: 'executed',
    stderr:
      '[*]allowzero align(8) volatile u8|[*]align(1) volatile u8|*align(1) volatile u8\n' +
      '*allowzero align(8) volatile u8\n*align(1) volatile u8\n',
  });
});

test('bounded C pointer slices can be used as ordinary slices and array pointers', () => {
  const source = `const std = @import("std");
fn show(p: [*c]const u8, first: usize, last: usize) void {
    const window: []const u8 = p[first..last];
    const prefix: *const [2]u8 = p[0..2];
    std.debug.print("{s}|{s}", .{window, prefix});
}
pub fn main() void { show("abcd", 1, 3); }`;
  expect(executeProgram('zig', source)).toMatchObject({ kind: 'executed', stderr: 'bc|ab' });
});

test.each([
  ['[*:0]const u8', 'std.mem.span(p)', '"abc"'],
  ['[]const u8', "std.mem.sliceTo(p, ':')", '"abc:def"'],
])('%s conversions preserve the level of null in nested optional results', (type, operation, text) => {
  const source = `const std = @import("std");
fn show(p: ??${type}) void {
    if (${operation}) |inner| {
        if (inner) |s| std.debug.print("{s}|", .{s}) else std.debug.print("inner null|", .{});
    } else std.debug.print("outer null|", .{});
}
pub fn main() void {
    show(${text});
    show(@as(?${type}, null));
    show(null);
}`;
  expect(executeProgram('zig', source)).toMatchObject({ kind: 'executed', stderr: 'abc|inner null|outer null|' });
});

test('bounded C pointer slices diagnose null at compile time or during execution', () => {
  const knownNull = `pub fn main() void {
    const p: [*c]const u8 = null;
    _ = p[0..0];
}`;
  expect(executeProgram('zig', knownNull)).toMatchObject({
    kind: 'compileError',
    diagnostics: [{ message: expect.stringContaining('ヌルポインタ') }],
  });
  const dynamic = `fn prefix(p: [*c]const u8, length: usize) []const u8 { return p[0..length]; }
pub fn main() void { _ = prefix(null, LENGTH); }`;
  for (const length of [0, 2]) {
    expect(executeProgram('zig', dynamic.replace('LENGTH', String(length)))).toMatchObject({
      kind: 'executed',
      uncaughtException: 'panic: attempt to use null value',
    });
  }
});

test.each(['0..(length orelse return)', '(length orelse return)..0'])(
  'a terminal slice bound prevents slicing a null C pointer (%s)',
  (bounds) => {
    const source = `const std = @import("std");
fn skip() void {
    const p: [*c]const u8 = null;
    const length: ?usize = null;
    _ = p[${bounds}];
}
pub fn main() void { skip(); std.debug.print("done", .{}); }`;
    expect(executeProgram('zig', source)).toMatchObject({ kind: 'executed', stderr: 'done' });
  }
);

test.each([
  ['0..(try length)', 'usize'],
  ['(try length)..0', 'usize'],
  ['(try length)..', 'usize'],
  ['0..@as(usize, try length)', 'usize'],
  ['0..(try (try length))', '(error{Other}!usize)'],
  ['0..((try length) catch 0)', '(error{Other}!usize)'],
  ['0..((try length) orelse 0)', '?usize'],
])('a slice bound propagates an exact error before inspecting the pointer (%s)', (bounds, payload) => {
  const source = `const std = @import("std");
fn run() error{Missing,Other}!void {
    const p: [*c]const u8 = null;
    const length: error{Missing}!${payload} = error.Missing;
    _ = p[${bounds}];
}
pub fn main() void { run() catch |err| std.debug.print("{s}", .{@errorName(err)}); }`;
  expect(executeProgram('zig', source)).toMatchObject({ kind: 'executed', stderr: 'Missing' });
});

test.each([
  ['?usize', 'const p: [*c]const u8 = null; _ = p[0..(try value).?];'],
  ['?[*c]const u8', '_ = (try value).?[0..0];'],
])('optional projection preserves error propagation and cleanup from %s', (type, operation) => {
  const source = `const std = @import("std");
fn run() error{Missing}!void {
    const value: error{Missing}!${type} = error.Missing;
    errdefer std.debug.print("cleanup|", .{});
    ${operation}
}
pub fn main() void { run() catch |err| std.debug.print("{s}", .{@errorName(err)}); }`;
  expect(executeProgram('zig', source)).toMatchObject({ kind: 'executed', stderr: 'cleanup|Missing' });
});

test.each([
  '_ = (return)[@as(usize, @compileError("unreached"))..0];',
  'while (true) { const p: [*c]const u8 = null; _ = p[(continue)..@as(usize, @compileError("unreached"))]; }',
])('lexical cast diagnostics still apply after a terminal slice operand (%s)', (statement) => {
  const source = `pub fn main() void { ${statement} }`;
  expect(executeProgram('zig', source)).toMatchObject({
    kind: 'compileError',
    diagnostics: [{ message: expect.stringContaining('実行がたどり着きません') }],
  });
});

test('a zero-offset C pointer suffix preserves runtime null after evaluating the offset', () => {
  const source = `const std = @import("std");
fn suffix(p: [*c]const u8, n: usize) [*c]const u8 {
    return p[begin: { std.debug.print("start|", .{}); break :begin n; }..];
}
pub fn main() void { std.debug.print("{}", .{suffix(null, 0) == null}); }`;
  expect(executeProgram('zig', source)).toMatchObject({ kind: 'executed', stderr: 'start|true' });
  const knownNull = 'pub fn main() void { const p: [*c]const u8 = null; _ = p[0..]; }';
  expect(executeProgram('zig', knownNull)).toMatchObject({
    kind: 'compileError',
    diagnostics: [{ message: expect.stringContaining('ヌルポインタ') }],
  });
});

test('an optional C pointer distinguishes a present null pointer from absence', () => {
  const program = `const std = @import("std");
noinline fn asOptional(ptr: [*c]u8) ?[*c]u8 { return ptr; }
pub fn main() void {
    const ptr: [*c]u8 = null;
    const value = asOptional(ptr);
    const address: *allowzero u8 = ptr;
    const optional_address: ?*allowzero u8 = address;
    if (ptr != null) @compileError("unexpected pointer");
    std.debug.print("{} {} {} {}", .{
        value == null, if (value) |p| p == null else false, value == value, optional_address == null,
    });
}`;
  expect(executeProgram('zig', program)).toMatchObject({ kind: 'executed', stderr: 'false true true false' });
});

test('a C pointer and null keep the C pointer type in either branch order', () => {
  const source = `const std = @import("std");
fn show(flag: bool, p: [*c]u8) void {
    const a = if (flag) p else null;
    const b = if (flag) null else p;
    std.debug.print("{} {} {} {}", .{ @TypeOf(a) == [*c]u8, a == null, @TypeOf(b) == [*c]u8, b == null });
}
pub fn main() void { show(true, null); }`;
  expect(executeProgram('zig', source)).toMatchObject({ kind: 'executed', stderr: 'true true true true' });
});

test.each(['s', 'x'])('formatting a C pointer requires its zero terminator (%s)', (spec) => {
  const source = `const std = @import("std");
fn print(p: [*c]const u8) void { std.debug.print("{${spec}}", .{p}); }
pub fn main() void {
    var bytes = [_]u8{ 'o', 'k' };
    print(&bytes);
}`;
  expect(executeProgram('zig', source)).toMatchObject({
    kind: 'executed',
    stderr: '',
    uncaughtException: 'Segmentation fault',
  });
});

test('array view pointers compare by region storage and offset', () => {
  const source = `const std=@import("std");pub fn main()void{var a=[_]u8{1,2,3,4};_= &a;const region=a[1..3];std.debug.print("{} {} {} {}",.{region==a[1..3],region!=a[1..3],region==a[2..4],&a==a[0..4]});}`;
  expect(executeProgram('zig', source)).toMatchObject({
    kind: 'executed',
    stderr: 'true false false true',
    uncaughtException: undefined,
  });
});

test('ArrayList append and insertion retain pointers into initBuffer storage', () => {
  const source = `const std=@import("std");const P=struct{x:u8};pub fn main(init:std.process.Init)!void{var buffer=[_]P{.{.x=1},.{.x=2},.{.x=3}};const p=&buffer[0].x;var list=std.ArrayList(P).initBuffer(&buffer);list.appendAssumeCapacity(.{.x=7});std.debug.print("{} {}|",.{p.*,buffer[0].x});try list.insert(init.gpa,0,.{.x=8});std.debug.print("{} {} {}",.{p.*,buffer[0].x,buffer[1].x});}`;
  expect(executeProgram('zig', source)).toMatchObject({
    kind: 'executed',
    stderr: '7 7|8 8 7',
    uncaughtException: undefined,
  });
});

test('copied native headers are independent while backing storage remains shared', () => {
  const source = `const std=@import("std");pub fn main(init:std.process.Init)!void{
    var a=std.AutoHashMap(u8,u8).init(init.gpa);defer a.deinit();try a.put(1,1);var b=a;try b.put(2,2);
    var u:std.AutoHashMapUnmanaged(u8,u8)=.empty;defer u.deinit(init.gpa);try u.put(init.gpa,1,1);var v=u;try v.put(init.gpa,2,2);
    var buffer:[8]u8=undefined;var first=std.Io.Writer.fixed(&buffer);try first.writeAll("a");var second=first;try second.writeAll("b");
    std.debug.print("{} {} {} {} {s}|{s}",.{a.count(),b.count(),u.count(),v.count(),first.buffered(),second.buffered()});
  }`;
  expect(executeProgram('zig', source)).toMatchObject({
    kind: 'executed',
    stderr: '1 2 1 2 a|ab',
    uncaughtException: undefined,
  });
});

test('runtime aggregate materializations share one storage budget across calls and frames', () => {
  const prefix = 'const std=@import("std");';
  const repeated =
    prefix +
    `fn make()[600000]u8{return @splat(1);}pub fn main()void{const a=make();const b=make();std.debug.print("{} {}",.{a.len,b.len});}`;
  const recursive =
    prefix +
    `fn retain(n:u8)u8{const a:[400000]u8=undefined;if(n==0)return a[0]&1;return (a[0]&1)+retain(n-1);}pub fn main()void{std.debug.print("{}",.{retain(3)});}`;
  for (const source of [repeated, recursive])
    expect(executeProgram('zig', source)).toMatchObject({ kind: 'limitExceeded', limit: 'storage' });
  const reuse =
    prefix + `pub fn main()void{var a:[100000]u8=@splat(0);for(0..4)|_|{a=@splat(1);}std.debug.print("{}",.{a[0]});}`;
  expect(executeProgram('zig', reuse)).toMatchObject({ kind: 'executed', stderr: '1', uncaughtException: undefined });
});

test.each([
  ['[200000]u8', '@splat(7)', 'b[0]'],
  ['struct{data:[200000]u8}', '.{.data=@splat(7)}', 'b.data[0]'],
])('repeated assignment snapshots of %s exhaust the shared execution budget', (type, initial, result) => {
  const source = `const std=@import("std");const A=${type};pub fn main()void{const a:A=${initial};var b:A=undefined;for(0..10)|_|{b=a;}std.debug.print("{}",.{${result}});}`;
  expect(executeProgram('zig', source)).toMatchObject({ kind: 'limitExceeded' });
});

test('arguments snapshot aggregate values before later argument effects', () => {
  const source = `const std=@import("std");const P=struct{x:u8};var state=P{.x=1};fn mutate()u8{state.x=9;return 0;}fn observe(p:P,unused:u8)void{_=unused;std.debug.print("{}",.{p.x});}pub fn main()void{observe(state,mutate());}`;
  expect(executeProgram('zig', source)).toMatchObject({ kind: 'executed', stderr: '1', uncaughtException: undefined });
});

test('native receivers run before allocator and writer argument effects', () => {
  const programs = [
    `const std=@import("std");var n:u8=0;fn allocator()std.mem.Allocator{n=n*10+1;return std.heap.page_allocator;}fn size()usize{n=n*10+2;return 1;}pub fn main()!void{const b=try allocator().alloc(u8,size());std.heap.page_allocator.free(b);std.debug.print("{}",.{n});}`,
    `const std=@import("std");var n:u8=0;fn out(w:*std.Io.Writer)*std.Io.Writer{n=n*10+1;return w;}fn bytes()[]const u8{n=n*10+2;return "x";}pub fn main()!void{var b:[1]u8=undefined;var w=std.Io.Writer.fixed(&b);_=try out(&w).write(bytes());std.debug.print("{}",.{n});}`,
  ];
  for (const source of programs)
    expect(executeProgram('zig', source)).toMatchObject({
      kind: 'executed',
      stderr: '12',
      uncaughtException: undefined,
    });
});

test('replacement size queries and allocating transforms check expansion before building output', () => {
  const prefix = `const std=@import("std");pub fn main(init:std.process.Init)void{const input:[1000]u8=@splat(97);const replacement:[10000]u8=@splat(98);`;
  expect(
    executeProgram(
      'zig',
      prefix + `_=init;std.debug.print("{}",.{std.mem.replacementSize(u8,&input,"a",&replacement)});}`
    )
  ).toMatchObject({ kind: 'executed', stderr: '10000000', uncaughtException: undefined });
  for (const expression of [
    'std.mem.replaceOwned(u8,init.gpa,&input,"a",&replacement)',
    'std.mem.concat(init.gpa,u8,&parts)',
    'std.mem.join(init.gpa,",",&parts)',
  ]) {
    const source =
      prefix +
      `const parts:[1000][]const u8=@splat(&replacement);_= &parts;_= &input;const value=${expression} catch |err|{std.debug.print("{s}",.{@errorName(err)});return;};std.debug.print("{}",.{value.len});}`;
    expect(executeProgram('zig', source)).toMatchObject({
      kind: 'executed',
      stderr: 'OutOfMemory',
      uncaughtException: undefined,
    });
  }
});

test('slices and concatenation retain temporary turtle operands through later calls', () => {
  for (const body of [
    `fn index()usize{const t=Turtle.init(0,0);std.debug.print("{}",.{t.canMoveForward()});return 0;}pub fn main()void{const a=(&[_]Turtle{Turtle.init(0,1)})[index()..];_=a;}`,
    `fn index()usize{const t=Turtle.init(0,0);std.debug.print("{}",.{t.canMoveForward()});return 1;}pub fn main()void{const a=(&[_]Turtle{Turtle.init(0,1)})[0..index()];_=a;}`,
    `fn later()[1]Turtle{const t=Turtle.init(0,0);std.debug.print("{}",.{t.canMoveForward()});return .{t};}pub fn main()void{const a=[_]Turtle{Turtle.init(0,1)} ++ later();_=a;}`,
  ])
    expect(executeProgram('zig', `const std=@import("std");${body}`)).toMatchObject({
      kind: 'executed',
      stderr: 'false',
      uncaughtException: undefined,
    });
});

test('tuple and named aggregate caches preserve distinct comparator specializations', () => {
  const prefix = `const std=@import("std");fn asc(_:void,a:u8,b:u8)std.math.Order{return std.math.order(a,b);}fn desc(_:void,a:u8,b:u8)std.math.Order{return std.math.order(b,a);}pub fn main(init:std.process.Init)!void{var a:std.PriorityQueue(u8,void,asc)=.empty;_= &a;var b:std.PriorityQueue(u8,void,desc)=.empty;_= &b;`;
  for (const body of [
    `const first=.{a};_=first;var second=.{b};try second[0].push(init.gpa,1);try second[0].push(init.gpa,3);std.debug.print("{}",.{second[0].pop().?});}`,
    `const first=.{.queue=a};_=first;var second=.{.queue=b};try second.queue.push(init.gpa,1);try second.queue.push(init.gpa,3);std.debug.print("{}",.{second.queue.pop().?});}`,
  ])
    expect(executeProgram('zig', prefix + body)).toMatchObject({
      kind: 'executed',
      stderr: '3',
      uncaughtException: undefined,
    });
});

test('insertion sort exposes Zig comparator order and live destination contents', () => {
  const source = `const std=@import("std");var data=[_]u8{3,2,1};fn less(_:void,a:u8,b:u8)bool{std.debug.print("{}<{}@{} ",.{a,b,data[0]});return a<b;}pub fn main()void{std.sort.insertion(u8,&data,{},less);}`;
  expect(executeProgram('zig', source)).toMatchObject({
    kind: 'executed',
    stderr: '2<3@3 1<3@2 1<2@2 ',
    uncaughtException: undefined,
  });
});

test('block sort matches reference callback and array hashes across cache boundaries', () => {
  const fixtures = [
    [9, '48 18022381761986048048 4122571923138513413'],
    [513, '8488 13682772094992509688 9485111683807006533'],
  ] as const;
  for (const [length, expected] of fixtures) {
    const source = `const std=@import("std");var data:[${length}]u16=undefined;var h:u64=0;var count:u64=0;fn less(_:void,a:u16,b:u16)bool{h=h*%1000003+%@as(u64,a)*%997+%@as(u64,b);h=h+%@as(u64,data[0]);count+=1;return a<b;}pub fn main()void{for(&data,0..)|*v,i|{v.*=@intCast((i*73+17)%97);}std.sort.block(u16,&data,{},less);var result:u64=0;for(data)|v|{result=result*%1009+%@as(u64,v);}std.debug.print("{} {} {}",.{count,h,result});}`;
    expect(executeProgram('zig', source)).toMatchObject({
      kind: 'executed',
      stderr: expected,
      uncaughtException: undefined,
    });
  }
});

test('mutable-backed slices retain runtime bounds while arrays retain type bounds', () => {
  for (const tail of [
    'const s: []i32 = &a; _ = s[3];',
    'const s: []i32 = &a; _ = s[1..4];',
    'const s: []i32 = &a; _ = s[4..];',
    'const s: []i32 = a[1..]; _ = s[2];',
    'const s = @as([]i32, &a); _ = s[3];',
    'const p = &a; const s: []const i32 = p; _ = s[3];',
    'const s: []i32 = &a; var b: [4]i32 = undefined; @memcpy(&b, s);',
    'const s: []i32 = &a; for (s, 0..4) |x, i| { _ = x; _ = i; }',
  ]) {
    const result = executeProgram('zig', `pub fn main() void { var a = [_]i32{1,2,3}; ${tail} }`);
    expect(result).toMatchObject({ kind: 'executed', uncaughtException: expect.stringContaining('panic:') });
  }
  expect(executeProgram('zig', 'pub fn main() void { var a = [_]i32{1,2,3}; _ = &a; _ = a[3]; }').kind).toBe(
    'compileError'
  );
});

test('all comment kinds reject raw controls while ordinary whitespace and CRLF remain valid', () => {
  for (const prefix of ['//', '///', '//!']) {
    for (const control of ['\t', '\u0000', '\u0007', '\u007F', '\r']) {
      const source = `${prefix} a${control}b\npub fn main() void {}`;
      expect(executeProgram('zig', source).kind).toBe('compileError');
    }
    expect(executeProgram('zig', `${prefix} valid\r\npub fn main() void {}`).kind).toBe('executed');
  }
  expect(executeProgram('zig', 'pub fn main() void {\n\tconst\tx: u8 = 1; // valid\n\t_ = x;\n}').kind).toBe(
    'executed'
  );
});

test.each(['//', '///', '//!'])('the Zig parser charges nested %s comment text to the supplied budget', (prefix) => {
  const source = `const S=struct{\n${prefix} ${'comment '.repeat(40)}\nconst x=1;\n};pub fn main()void{_=S;}\n`;
  const budget = new ExecutionBudget();
  budget.spend(LIMITS.maxOperations - 200);
  expect(() => parseZig(source, budget)).toThrow(expect.objectContaining({ limit: 'operations' }));
});

test.each([
  ['quoted ASCII', `const text="${'x'.repeat(512)}";`, 1300],
  ['quoted UTF-8', `const text="${'あ'.repeat(256)}";`, 1200],
  ['multiline', `const text=\n\\\\${'x'.repeat(384)}\n;`, 1300],
  ['quoted identifier', `const @"${'x'.repeat(384)}"=1;`, 1300],
])('the Zig parser meters decoding for %s', (_shape, declaration, remaining) => {
  const source = `${declaration}pub fn main()void{}`;
  expect(() => parseZig(source)).not.toThrow();
  const budget = new ExecutionBudget();
  budget.spend(LIMITS.maxOperations - remaining);
  expect(() => parseZig(source, budget)).toThrow(expect.objectContaining({ limit: 'operations' }));
});

test('UTF-8 counting preserves decoding errors and validation reports failure', () => {
  const source = String.raw`const std=@import("std");
fn report(s: []const u8) void {
    const count=std.unicode.utf8CountCodepoints(s) catch |e| {
        std.debug.print("{s} {}|", .{@errorName(e),std.unicode.utf8ValidateSlice(s)});
        return;
    };
    std.debug.print("{d} {}|", .{count,std.unicode.utf8ValidateSlice(s)});
}
pub fn main() void {
    report("\xC3"); report("\xE2\x82"); report("\xF0\x90\x80");
    report("\x80"); report("\xC3x"); report("\xC0\x80");
    report("\xED\xA0\x80"); report("\xF4\x90\x80\x80");
    report(""); report("aé日");
}`;
  expect(executeProgram('zig', source)).toMatchObject({
    kind: 'executed',
    stderr:
      'TruncatedInput false|TruncatedInput false|TruncatedInput false|Utf8InvalidStartByte false|Utf8ExpectedContinuation false|Utf8OverlongEncoding false|Utf8EncodesSurrogateHalf false|Utf8CodepointTooLarge false|0 true|3 true|',
    uncaughtException: undefined,
  });
});

test('native formatting evaluates receivers, allocator prefixes and value arguments once in order', () => {
  const source = `const std=@import("std");
var n:u32=0;
fn listOf(p:*std.ArrayList(u8)) *std.ArrayList(u8) { n=n*10+1; return p; }
fn allocator() std.mem.Allocator { n=n*10+2; return std.heap.page_allocator; }
fn buffer(p:[]u8) []u8 { n=n*10+2; return p; }
fn writerOf(p:*std.Io.Writer) *std.Io.Writer { n=n*10+2; return p; }
fn arg() u8 { n=n*10+3; return 7; }
pub fn main() !void {
    var list:std.ArrayList(u8)=.empty;
    defer list.deinit(std.heap.page_allocator);
    try listOf(&list).print(allocator(),"{}",.{arg()});
    std.debug.print("{} {s}|",.{n,list.items});
    n=0; try list.print(allocator(),"{}",.{arg()});
    std.debug.print("{} {s}|",.{n,list.items});
    n=0; const allocated=try std.fmt.allocPrint(allocator(),"{}",.{arg()});
    defer std.heap.page_allocator.free(allocated);
    std.debug.print("{} {s}|",.{n,allocated});
    var bytes:[8]u8=undefined;
    n=0; const text=try std.fmt.bufPrint(buffer(&bytes),"{}",.{arg()});
    std.debug.print("{} {s}|",.{n,text});
    var writer=std.Io.Writer.fixed(&bytes);
    n=0; try writerOf(&writer).print("{}",.{arg()});
    std.debug.print("{} {s}|",.{n,writer.buffered()});
}`;
  expect(executeProgram('zig', source)).toMatchObject({
    kind: 'executed',
    stderr: '123 7|23 77|23 7|23 7|23 7|',
    uncaughtException: undefined,
  });
});

test('constant addresses preserve typed parent storage, offsets and hash identity', () => {
  const source = `const std=@import("std");
pub fn main(init:std.process.Init) !void {
    const a=[_]i32{1,1}; const b=[_]i32{1,1};
    const P=struct{x:u8,y:u8}; const p=P{.x=1,.y=1};
    const x:i32=7; const y:i32=7;
    const q=&a[1];
    std.debug.print("{} {} {} {} {} {} {} {}|", .{&a[0]==&a[1],&a[0]==&b[0],&p.x==&p.y,&x==&y,&@as(i32,5)==&@as(i32,5),&a==&b,q==&a[1],&p.x==&p.x});
    var map=std.AutoHashMap(*const i32,u8).init(init.gpa);
    defer map.deinit();
    try map.put(&a[1],1); try map.put(q,2); try map.put(&b[1],3);
    std.debug.print("{} {}", .{map.count(),map.get(q).?});
}`;
  expect(executeProgram('zig', source)).toMatchObject({
    kind: 'executed',
    stderr: 'false true false true true true true true|1 3',
    uncaughtException: undefined,
  });
});

test('global variable addresses retain known slice bounds without folding mutable contents', () => {
  const header = 'const std=@import("std"); var g=[_]i32{1,2,3};';
  for (const tail of [
    'const s:[]i32=&g; _=s[3];',
    'const s:[]i32=&g; _=s[1..4];',
    'const s=@as([]i32,&g); _=s[3];',
    'const s:[]i32=&g; var b:[4]i32=undefined; @memcpy(&b,s);',
    'const s:[]i32=&g; for(s,0..4) |x,i| {_=x;_=i;}',
    'const s:[]i32=g[1..]; const alias=s; _=alias[2];',
  ])
    expect(executeProgram('zig', `${header} pub fn main() void {${tail}}`).kind).toBe('compileError');
  expect(
    executeProgram('zig', `${header} pub fn main() void { const s:[]i32=&g; g[0]=9; std.debug.print("{}",.{s[0]}); }`)
  ).toMatchObject({ kind: 'executed', stderr: '9', uncaughtException: undefined });
});

test('case-insensitive search scans repetitive compile-time and runtime data within the shared budget', () => {
  const text = 'a'.repeat(100_000);
  const pattern = 'a'.repeat(49_999) + 'b';
  for (const value of [`"${text}"`, 'input()']) {
    const source = `const std=@import("std"); fn input() []const u8 {return "${text}";} pub fn main() void {std.debug.print("{any}",.{std.ascii.findIgnoreCase(${value},"${pattern}")});}`;
    expect(executeProgram('zig', source)).toMatchObject({
      kind: 'executed',
      stderr: 'null',
      uncaughtException: undefined,
    });
  }
  expect(
    executeProgram(
      'zig',
      `const std=@import("std"); pub fn main() void {std.debug.print("{any} {any} {any}", .{std.ascii.findIgnoreCase("aAaAB","aaab"),std.ascii.findIgnoreCase("x", ""),std.ascii.findIgnoreCase("a","longer")});}`
    )
  ).toMatchObject({ kind: 'executed', stderr: '1 0 null', uncaughtException: undefined });
});

test('non-power-of-two shift widths reject known invalid amounts and panic for runtime amounts', () => {
  for (const operator of ['<<', '>>']) {
    for (const width of [3, 5, 9]) {
      for (const declaration of [`const a: u${width} = 1;`, `var a: u${width} = 1; _ = &a;`]) {
        expect(executeProgram('zig', `pub fn main() void {${declaration} _=a ${operator} ${width};}`).kind).toBe(
          'compileError'
        );
      }
      expect(
        executeProgram(
          'zig',
          `pub fn main() void {const a: u${width}=1;var amount:u${Math.ceil(Math.log2(width))}=${width};_= &amount;_=a ${operator} amount;}`
        )
      ).toMatchObject({ kind: 'executed', uncaughtException: 'panic: shift amount is greater than the type size' });
    }
  }
});

test('optional slices use their pointer niche for list growth and fixed-buffer allocations', () => {
  const source = `const std=@import("std"); const P=struct{s:?[]const u8};
pub fn main(init:std.process.Init) !void {
    var list:std.ArrayList(?[]const u8)=.empty; defer list.deinit(init.gpa);
    try list.append(init.gpa,null);
    var records:std.ArrayList(P)=.empty; defer records.deinit(init.gpa);
    try records.append(init.gpa,.{.s=null});
    var bytes:[32]u8=undefined; var fba=std.heap.FixedBufferAllocator.init(&bytes);
    const slots=try fba.allocator().alloc(?[]const u8,2);
    std.debug.print("{} {} {}", .{list.capacity,records.capacity,slots.len});
}`;
  expect(executeProgram('zig', source)).toMatchObject({
    kind: 'executed',
    stderr: '9 9 2',
    uncaughtException: undefined,
  });
});

test('sort queries read live storage while retaining the reference saved extrema', () => {
  const source = `const std=@import("std");
fn less(p:*[3]u8,a:u8,b:u8) bool {p[2]=0;return a<b;}
fn order(p:*[3]u8,a:u8) std.math.Order {p[0]=9;p[2]=0;return std.math.order(@as(u8,2),a);}
fn predicate(p:*[3]u8,a:u8) bool {p[0]=9;p[2]=0;return a<2;}
pub fn main() void {
 var a=[_]u8{1,2,3};
 std.debug.print("{}|", .{std.sort.isSorted(u8,&a,&a,less)});
 a=.{1,2,3};std.debug.print("{any}|", .{std.sort.argMin(u8,&a,&a,less)});
 a=.{1,2,3};std.debug.print("{any}|", .{std.sort.argMax(u8,&a,&a,less)});
 a=.{1,2,3};std.debug.print("{any}|", .{std.sort.min(u8,&a,&a,less)});
 a=.{1,2,3};std.debug.print("{any}|", .{std.sort.max(u8,&a,&a,less)});
 a=.{1,2,3};std.debug.print("{any}|", .{std.sort.binarySearch(u8,&a,&a,order)});
 a=.{1,2,3};std.debug.print("{}|", .{std.sort.lowerBound(u8,&a,&a,order)});
 a=.{1,2,3};std.debug.print("{}|", .{std.sort.upperBound(u8,&a,&a,order)});
 a=.{1,2,3};const range=std.sort.equalRange(u8,&a,&a,order);std.debug.print("{} {}|", .{range[0],range[1]});
 a=.{1,2,3};std.debug.print("{}|", .{std.sort.partitionPoint(u8,&a,&a,predicate)});
}
`;
  expect(executeProgram('zig', source)).toMatchObject({
    kind: 'executed',
    stderr: 'false|2|1|0|2|1|1|3|0 3|1|',
    uncaughtException: undefined,
  });
});

test('constant union and optional projections keep their parent addresses', () => {
  const source = `const std=@import("std");pub fn main() void {
    const U=union(enum){a:u8,b:u8}; const u:U=.{.a=5}; const o:?u8=5; const p:?u8=6;
    std.debug.print("{} {} {}", .{&u.a==&u.a,&o.?==&o.?,&o.?==&p.?});
}`;
  expect(executeProgram('zig', source)).toMatchObject({
    kind: 'executed',
    stderr: 'true true false',
    uncaughtException: undefined,
  });
});

test('integer square roots retain integer types and reject invalid integer domains', () => {
  expect(
    executeProgram(
      'zig',
      `const std=@import("std");pub fn main()void{const n=std.math.sqrt(9);std.debug.print("{} {}",.{n << 1,std.math.sqrt(@as(u8,255))});}`
    )
  ).toMatchObject({ kind: 'executed', stderr: '6 15', uncaughtException: undefined });
  for (const input of ['@as(i32,9)', '-1', '340282366920938463463374607431768211456'])
    expect(executeProgram('zig', `const std=@import("std");pub fn main()void{_=std.math.sqrt(${input});}`).kind).toBe(
      'compileError'
    );
});

test.each(['allocLowerString', 'allocUpperString'])('ASCII %s uses the supplied allocator', (method) => {
  const source = `const std=@import("std");pub fn main()void{var bytes:[2]u8=undefined;var f=std.heap.FixedBufferAllocator.init(&bytes);const text=std.ascii.${method}(f.allocator(),"HELLO") catch |err| {std.debug.print("{s}",.{@errorName(err)});return;};std.debug.print("{s}",.{text});}`;
  expect(executeProgram('zig', source)).toMatchObject({
    kind: 'executed',
    stderr: 'OutOfMemory',
    uncaughtException: undefined,
  });
});

test('escaped names preserve lexical meaning for primitives, keywords and the discard name', () => {
  const source = `const std=@import("std");const @"bool"=42;
fn echo(@"i32":u8)u8{return @"i32";}
pub fn main()void{const @"i32"=7;const @"_"=8;const value:i32=-1;std.debug.print("{} {} {} {} {}",.{@"bool",@"i32",@"_",value,echo(9)});}`;
  expect(executeProgram('zig', source)).toMatchObject({
    kind: 'executed',
    stderr: '42 7 8 -1 9',
    uncaughtException: undefined,
  });
  expect(executeProgram('zig', 'pub fn main()void{_=@"i32";}').kind).toBe('compileError');
  expect(executeProgram('zig', 'pub fn main()void{const i32=7;_=i32;}').kind).toBe('compileError');
});

test('memory operations retain temporary operands through later argument calls', () => {
  const source = `const std=@import("std");
fn first(a:std.mem.Allocator)!*Turtle{const p=try a.create(Turtle);p.*=Turtle.init(0,1);return p;}
fn second(a:std.mem.Allocator)!*Turtle{const p=try a.create(Turtle);p.*=Turtle.init(0,0);std.debug.print("{}",.{p.canMoveForward()});return p;}
pub fn main(init:std.process.Init)!void{std.mem.swap(Turtle,try first(init.gpa),try second(init.gpa));}`;
  expect(executeProgram('zig', source)).toMatchObject({
    kind: 'executed',
    stderr: 'false',
    uncaughtException: undefined,
  });
});

test('prefix and suffix cuts return generic views into the original slice', () => {
  const source = `const std=@import("std");pub fn main()void{
var bytes=[_]u8{'a','b','c'};const p=std.mem.cutPrefix(u8,&bytes,"a").?;const s=std.mem.cutSuffix(u8,&bytes,"c").?;bytes[1]='z';
var words=[_]u16{1,2,3};const w:[]const u16=std.mem.cutPrefix(u16,&words,&.{1}).?;words[1]=9;
std.debug.print("{s} {s} {}",.{p,s,w[0]});}`;
  expect(executeProgram('zig', source)).toMatchObject({
    kind: 'executed',
    stderr: 'zc az 9',
    uncaughtException: undefined,
  });
});

test('map replacement preserves aggregate pointers and snapshots fetched previous values', () => {
  const source = `const std=@import("std");const P=struct{x:i32};pub fn main(init:std.process.Init)!void{
var map=std.AutoHashMap(u8,P).init(init.gpa);defer map.deinit();try map.put(1,.{.x=1});const p=&map.getPtr(1).?.x;
const before=(try map.fetchPut(1,.{.x=9})).?;std.debug.print("{} {} {}",.{p.*,map.get(1).?.x,before.value.x});}`;
  expect(executeProgram('zig', source)).toMatchObject({
    kind: 'executed',
    stderr: '9 9 1',
    uncaughtException: undefined,
  });
});

test('native optional results distinguish stored null from absent values', () => {
  const source = `const std=@import("std");fn less(_:void,a:?u8,b:?u8)bool{return (a orelse 0)<(b orelse 0);}
pub fn main(init:std.process.Init)!void{
var list:std.ArrayList(?u8)=.empty;defer list.deinit(init.gpa);try list.append(init.gpa,null);
std.debug.print("{} {} {} {}|",.{list.getLastOrNull()==null,list.last()==null,list.pop()==null,list.pop()==null});
var map=std.AutoHashMap(u8,?u8).init(init.gpa);defer map.deinit();try map.put(1,null);
const values=[_]?u8{null};std.debug.print("{} {} {}",.{map.get(1)==null,map.get(2)==null,std.sort.min(?u8,&values,{},less)==null});}`;
  expect(executeProgram('zig', source)).toMatchObject({
    kind: 'executed',
    stderr: 'false false false true|false true false',
    uncaughtException: undefined,
  });
});

test('array and pointer lengths retain receiver calls through arithmetic', () => {
  const source = `const std=@import("std");var calls:u8=0;var data=[_]u8{1,2,3};
fn make()[3]u8{calls+=1;return data;}fn ptr()*[3]u8{calls+=1;return &data;}
pub fn main()void{const n=make().len+ptr().len;std.debug.print("{} {}",.{n,calls});}`;
  expect(executeProgram('zig', source)).toMatchObject({
    kind: 'executed',
    stderr: '6 2',
    uncaughtException: undefined,
  });
});

test('global pointer contents stay dynamic after retargeting and native memory reads', () => {
  const source = `const std=@import("std");var a=[_]i32{1,2,3};var b=[_]i32{7,8,9};var pointer:*[3]i32=&a;var slice:[]i32=a[0..1];var text=[_]u8{'A','B','C'};
pub fn main()void{pointer=&b;const p=&pointer[1];p.*=100;slice=&a;std.debug.print("{} {} {}|{s}|",.{a[1],b[1],slice[2],text});_=std.ascii.lowerString(&text,&text);a[0]=9;std.debug.print("{s}|{}",.{text,std.mem.eql(i32,&a,&.{9,2,3})});}`;
  expect(executeProgram('zig', source)).toMatchObject({
    kind: 'executed',
    stderr: '2 100 3|ABC|abc|true',
    uncaughtException: undefined,
  });
});

test('while continuation completions leave their target loop or function', () => {
  const source = `const std=@import("std");fn run()u8{var i:u8=0;while(i<3):({i+=1;if(i==2)return 9;}){}return i;}
pub fn main()void{var n:u8=0;while(n<3):({n+=1;if(n==2)break;}){}std.debug.print("{} {}",.{run(),n});}`;
  expect(executeProgram('zig', source)).toMatchObject({
    kind: 'executed',
    stderr: '9 2',
    uncaughtException: undefined,
  });
});

test.each([
  'list.clearRetainingCapacity();',
  'list.shrinkRetainingCapacity(0);',
  '_=list.pop();',
  'try list.resize(init.gpa,0);',
])('vacated list slots release turtles after %s', (statement) => {
  const source = `const std=@import("std");pub fn main(init:std.process.Init)!void{var list:std.ArrayList(Turtle)=.empty;defer list.deinit(init.gpa);try list.append(init.gpa,Turtle.init(0,1));${statement}const t=Turtle.init(0,0);std.debug.print("{}",.{t.canMoveForward()});}`;
  expect(executeProgram('zig', source)).toMatchObject({
    kind: 'executed',
    stderr: 'true',
    uncaughtException: undefined,
  });
});

test('resizing a list within caller-supplied storage preserves its bytes', () => {
  const source = `const std=@import("std");pub fn main(init:std.process.Init)!void{var buf=[_]u8{0,0,0,0};var list=std.ArrayList(u8).initBuffer(&buf);try list.appendSlice(init.gpa,&.{1,42});try list.resize(init.gpa,0);std.debug.print("{} {}|",.{buf[0],buf[1]});try list.resize(init.gpa,2);std.debug.print("{} {}",.{list.items[0],list.items[1]});}`;
  expect(executeProgram('zig', source)).toMatchObject({
    kind: 'executed',
    stderr: '1 42|1 42',
    uncaughtException: undefined,
  });
});

test('cleared maps release turtles while independently held values remain alive', () => {
  const source = `const std=@import("std");pub fn main(init:std.process.Init)!void{var map=std.AutoHashMap(u8,Turtle).init(init.gpa);defer map.deinit();const held=Turtle.init(0,2);try map.put(1,Turtle.init(0,1));try map.put(2,held);map.clearRetainingCapacity();const t=Turtle.init(0,0);std.debug.print("{} {}",.{t.canMoveForward(),held.canMoveForward()});}`;
  expect(executeProgram('zig', source)).toMatchObject({
    kind: 'executed',
    stderr: 'true true',
    uncaughtException: undefined,
  });
});

test('container constants keep declaration identity distinct from interned local values', () => {
  const source = `const std=@import("std");const A=[_]u8{1,2};const B=A;const E=[_]u8{1,2};const gx:i32=7;const gy:i32=7;
pub fn main()void{const local=A;const twin=[_]u8{1,2};std.debug.print("{} {} {} {} {} {}",.{&A[0]==&A[0],&A[0]==&B[0],&A[0]==&E[0],&gx==&gy,&A[0]==&local[0],&local[0]==&twin[0]});}`;
  expect(executeProgram('zig', source)).toMatchObject({
    kind: 'executed',
    stderr: 'true false false false false true',
    uncaughtException: undefined,
  });
});

test('fixed writer errors preserve the prefix that fits for writes, repetitions and formatting', () => {
  const source = `const std=@import("std");pub fn main()void{var a:[3]u8=@splat('-');var w=std.Io.Writer.fixed(&a);w.writeAll("hello") catch {};std.debug.print("{s}|{s}|",.{w.buffered(),a});var b:[3]u8=@splat('-');var x=std.Io.Writer.fixed(&b);x.splatByteAll('x',10000000) catch {};std.debug.print("{s}|",.{x.buffered()});var c:[3]u8=@splat('-');_=std.fmt.bufPrint(&c,"{s}",.{"hello"}) catch {};std.debug.print("{s}",.{c});}`;
  expect(executeProgram('zig', source)).toMatchObject({
    kind: 'executed',
    stderr: 'hel|hel|xxx|hel',
    uncaughtException: undefined,
  });
});

test.each([
  ['1', '_=try w.write(b[0..2]);'],
  ['1', 'try w.writeAll(b[0..2]);'],
  ['1', 'try w.print("{s}",.{b[0..2]});'],
  ['4', 'try w.writeAll(b[3..6]);'],
  ['4', 'try w.splatBytesAll(b[3..6],2);'],
  ['0', 'try w.splatBytesAll(b[3..5],2);'],
])('fixed writer rejects overlap at end %s for %s', (end, write) => {
  const source = `const std=@import("std");pub fn main()!void{var b=[_]u8{1,2,3,4,5,6};var w=std.Io.Writer.fixed(&b);w.end=${end};${write}}`;
  expect(executeProgram('zig', source)).toMatchObject({
    kind: 'executed',
    uncaughtException: 'panic: @memcpy arguments alias',
  });
});

test.each([
  ['w.end=5;w.writeAll(b[4..6]) catch {};', '{ 1, 2, 3, 4, 5, 5 }'],
  ['w.end=2;try w.splatBytesAll(b[2..3],2);', '{ 1, 2, 3, 3, 5, 6 }'],
  ['w.end=0;try w.splatBytesAll(b[4..6],2);', '{ 5, 6, 5, 6, 5, 6 }'],
])('fixed writer allows non-overlapping copies and byte fills for %s', (write, expected) => {
  const source = `const std=@import("std");pub fn main()!void{var b=[_]u8{1,2,3,4,5,6};var w=std.Io.Writer.fixed(&b);${write}std.debug.print("{any}",.{b});}`;
  expect(executeProgram('zig', source)).toMatchObject({
    kind: 'executed',
    stderr: expected,
    uncaughtException: undefined,
  });
});

test('file writer drains aliased slices without copying them into its backing buffer', () => {
  const source = `const std=@import("std");pub fn main(init:std.process.Init)!void{var b=[_]u8{'a','b','c','d'};var f=std.Io.File.stdout().writer(init.io,&b);f.interface.end=3;try f.interface.writeAll(b[2..4]);try f.interface.flush();}`;
  expect(executeProgram('zig', source)).toMatchObject({
    kind: 'executed',
    stdout: 'abccd',
    uncaughtException: undefined,
  });
});

test('fixed-width LCM results panic on overflow', () => {
  for (const [type, a, b] of [
    ['u8', 16, 17],
    ['u16', 256, 257],
  ])
    expect(
      executeProgram(
        'zig',
        `const std=@import("std");pub fn main()void{std.debug.print("{}",.{std.math.lcm(@as(${type},${a}),@as(${type},${b}))});}`
      )
    ).toMatchObject({ kind: 'executed', uncaughtException: 'panic: integer overflow' });
});

test('anonymous struct duplicate names fail before execution in every expression context', () => {
  for (const body of [
    'const a=.{.x=1,.x=2};_=a;',
    'const a=.{.nested=.{.x=1,.x=2}};_=a;',
    'std.debug.print("{any}",.{.{.x=1,.x=2}});',
  ])
    expect(executeProgram('zig', `const std=@import("std");pub fn main()void{${body}}`).kind).toBe('compileError');
});

test('long float input and import paths return controlled results', () => {
  const digits = '1'.repeat(900_000);
  expect(() =>
    executeProgram(
      'zig',
      `const std=@import("std");pub fn main()void{const x=std.fmt.parseFloat(f64,"${digits}") catch 0;_=x;}`
    )
  ).not.toThrow();
  expect(executeProgram('zig', `const value=@import("${'x'.repeat(200_000)}");pub fn main()void{_=value;}`).kind).toBe(
    'compileError'
  );
});

test('exact and overflow shift builtins validate spare shift-amount values', () => {
  for (const builtin of ['@shlExact', '@shrExact', '@shlWithOverflow']) {
    expect(executeProgram('zig', `pub fn main()void{_=${builtin}(@as(u3,0),3);}`).kind).toBe('compileError');
    expect(
      executeProgram('zig', `pub fn main()void{var x:u3=0;var amount:u2=3;_=&x;_=&amount;_=${builtin}(x,amount);}`)
    ).toMatchObject({ kind: 'executed', uncaughtException: 'panic: shift amount is greater than the type size' });
  }
});

test('memory searches, cuts and delimiter iterators meter unsuccessful comparisons', () => {
  const text = 'a'.repeat(100_000);
  const pattern = 'a'.repeat(49_999) + 'b';
  for (const operation of [
    'std.mem.indexOf(u8,input(),pattern)',
    'std.mem.findLast(u8,input(),pattern)',
    'std.mem.findPos(u8,input(),0,pattern)',
    'std.mem.cut(u8,input(),pattern)',
    'std.mem.cutLast(u8,input(),pattern)',
  ]) {
    const source = `const std=@import("std");const pattern="${pattern}";fn input()[]const u8{return "${text}";}pub fn main()void{for(0..100)|_|{_=${operation};}}`;
    expect(executeProgram('zig', source)).toMatchObject({ kind: 'limitExceeded', limit: 'operations' });
  }
  for (const method of ['splitSequence', 'tokenizeSequence']) {
    const source = `const std=@import("std");pub fn main()void{for(0..100)|_|{var it=std.mem.${method}(u8,"${text}","${pattern}");_=it.next();}}`;
    expect(executeProgram('zig', source)).toMatchObject({ kind: 'limitExceeded', limit: 'operations' });
  }
  expect(
    executeProgram(
      'zig',
      `const std=@import("std");pub fn main()void{for(0..100)|_|{_=std.mem.indexOf(u8,"${text}","${pattern}");}}`
    )
  ).toMatchObject({ kind: 'limitExceeded', limit: 'operations' });
});

test('meta equality compares slice backing locations through aggregate views', () => {
  const source = `const std=@import("std");const P=struct{items:[]const u8};pub fn main()void{var a=[_]u8{1,2,3};const x:[]const u8=&a;const y:[]const u8=a[0..3];const other:[]const u8=a[1..3];const p=P{.items=x};const q=P{.items=y};std.debug.print("{} {} {}",.{std.meta.eql(x,y),std.meta.eql(p,q),std.meta.eql(x,other)});}`;
  expect(executeProgram('zig', source)).toMatchObject({
    kind: 'executed',
    stderr: 'true true false',
    uncaughtException: undefined,
  });
});

test('undefined optional presence follows Debug poison tags through conditional initialization', () => {
  const source = `const std=@import("std");const S=struct{value:?i32,bytes:[2]u8};fn inspect(fill:bool)void{var s:S=undefined;if(fill)s.value=3;std.debug.print("{} {}|",.{s.value orelse 9,s.bytes[0]});}pub fn main()void{inspect(false);inspect(true);}`;
  expect(executeProgram('zig', source)).toMatchObject({
    kind: 'executed',
    stderr: '9 170|3 170|',
    uncaughtException: undefined,
  });
});

test.each(['false', '@as(u8,1)>2'])(
  'known false assertions retain earlier output before their runtime panic: %s',
  (condition) => {
    const source = `const std=@import("std");pub fn main()void{std.debug.print("checking",.{});std.debug.assert(${condition});std.debug.print("after",.{});}`;
    expect(executeProgram('zig', source)).toMatchObject({
      kind: 'executed',
      stderr: 'checking',
      uncaughtException: 'panic: reached unreachable code',
    });
  }
);

test('narrow error casts report the rejected error name', () => {
  const source = `const std=@import("std");const A=error{One,Two};const B=error{One,Three};fn cast(value:A)B{return @errorCast(value);}pub fn main()void{std.debug.print("before|",.{});std.debug.print("{any}",.{cast(A.Two)});}`;
  expect(executeProgram('zig', source)).toMatchObject({
    kind: 'executed',
    stderr: 'before|',
    uncaughtException: 'panic: unexpected error code, found error.Two',
  });
});

test.each([
  {
    name: 'integers',
    body: `var bytes:[32]u8=undefined;var f=std.heap.FixedBufferAllocator.init(&bytes);const p=try f.allocator().alloc(u16,2);p[0]=0x1234;bytes[2]=0x78;bytes[3]=0x56;std.debug.print("{x} {x} {x} {x}",.{bytes[0],bytes[1],p[0],p[1]});`,
    output: '34 12 1234 5678',
  },
  {
    name: 'narrow',
    body: `var bytes:[8]u8=undefined;var f=std.heap.FixedBufferAllocator.init(&bytes);const p=try f.allocator().alloc(u3,2);p[0]=5;std.debug.print("{} {}",.{bytes[0],p[0]});`,
    output: '5 5',
  },
  {
    name: 'packed',
    body: `const P=packed struct{x:u3,y:u5};var bytes:[32]u8=undefined;var f=std.heap.FixedBufferAllocator.init(&bytes);const p=try f.allocator().create(P);p.*=.{.x=5,.y=17};std.debug.print("{x}|",.{bytes[0]});bytes[0]=0xe3;std.debug.print("{} {}",.{p.x,p.y});`,
    output: '8d|3 28',
  },
  {
    name: 'record',
    body: `const P=struct{a:u8,b:u32,c:u16};var bytes:[32]u8=undefined;var f=std.heap.FixedBufferAllocator.init(&bytes);const p=try f.allocator().create(P);p.*=.{.a=1,.b=0x12345678,.c=0x90ab};std.debug.print("{} {} {} {}",.{bytes[0],bytes[4],bytes[6],p.b});`,
    output: '120 171 1 305419896',
  },
  {
    name: 'f64',
    body: `var bytes:[32]u8=undefined;var f=std.heap.FixedBufferAllocator.init(&bytes);const p=try f.allocator().create(f64);p.*=1.5;std.debug.print("{} {}|",.{bytes[6],bytes[7]});bytes[7]=191;std.debug.print("{d}",.{p.*});`,
    output: '248 63|-1.5',
  },
  {
    name: 'f80',
    body: `var bytes:[32]u8=undefined;var f=std.heap.FixedBufferAllocator.init(&bytes);const p=try f.allocator().create(f80);p.*=1.5;std.debug.print("{} {}|{d}",.{bytes[8],bytes[9],p.*});`,
    output: '255 63|1.5',
  },
  {
    name: 'f128',
    body: `var bytes:[32]u8=undefined;var f=std.heap.FixedBufferAllocator.init(&bytes);const p=try f.allocator().create(f128);p.*=1.5;std.debug.print("{} {}|{d}",.{bytes[14],bytes[15],p.*});`,
    output: '255 63|1.5',
  },
  {
    name: 'optional',
    body: `var bytes:[32]u8=undefined;var f=std.heap.FixedBufferAllocator.init(&bytes);const p=try f.allocator().create(?u16);p.*=3;std.debug.print("{} {}|",.{p.*.?,bytes[2]});p.*=null;std.debug.print("{} {}",.{p.*==null,bytes[2]});`,
    output: '3 1|true 0',
  },
  {
    name: 'nested',
    body: `var bytes:[32]u8=undefined;var f=std.heap.FixedBufferAllocator.init(&bytes);const p=try f.allocator().create(??u16);p.*=@as(?u16,null);std.debug.print("{} {}|",.{p.*==null,p.*.?==null});p.*.?=3;std.debug.print("{}",.{p.*.?.?});`,
    output: 'false true|3',
  },
  {
    name: 'pointer',
    body: `var bytes:[32]u8=undefined;var f=std.heap.FixedBufferAllocator.init(&bytes);const p=try f.allocator().create(?*u8);var n:u8=7;p.*=&n;std.debug.print("{} ",.{p.*.?.*});n=8;std.debug.print("{} {} ",.{p.*.?.*,p.*.?==&n});p.*=null;std.debug.print("{}",.{p.*==null});`,
    output: '7 8 true true',
  },
  {
    name: 'enumeration',
    body: `const E=enum(u16){a=0x10,b=0x200};var bytes:[32]u8=undefined;var f=std.heap.FixedBufferAllocator.init(&bytes);const p=try f.allocator().create(E);p.*=.b;std.debug.print("{} {}",.{@intFromEnum(p.*),bytes[1]});`,
    output: '512 2',
  },
  {
    name: 'unionSmallTag',
    body: `const U=union(enum){a:u32,b:u8};var bytes:[32]u8=undefined;var f=std.heap.FixedBufferAllocator.init(&bytes);const p=try f.allocator().create(U);p.*=.{.a=7};std.debug.print("{} {} {}",.{bytes[0],bytes[4],p.a});`,
    output: '7 0 7',
  },
  {
    name: 'unionBigTag',
    body: `const U=union(enum(u32)){a:u8,b:u8};var bytes:[32]u8=undefined;var f=std.heap.FixedBufferAllocator.init(&bytes);const p=try f.allocator().create(U);p.*=.{.b=7};std.debug.print("{} {} {}",.{bytes[0],bytes[4],p.b});`,
    output: '1 7 7',
  },
])('fixed buffer typed storage aliases bytes: $name', ({ body, output }) => {
  const source = `const std=@import("std");pub fn main()!void{${body}}`;
  expect(executeProgram('zig', source)).toMatchObject({
    kind: 'executed',
    stderr: output,
    uncaughtException: undefined,
  });
});

test.each([
  {
    name: 'arena',
    body: `var b:[512]u8=undefined;var f=std.heap.FixedBufferAllocator.init(&b);var a=std.heap.ArenaAllocator.init(f.allocator());const g=a.allocator();const p=try g.alloc(u8,10);p[0]=9;std.debug.print("{} {} {}|",.{f.end_index,a.queryCapacity(),p[0]});_=try g.alloc(u64,8);std.debug.print("{} {}|",.{f.end_index,a.queryCapacity()});std.debug.print("{}|",.{a.reset(.retain_capacity)});std.debug.print("{} {}|",.{f.end_index,a.queryCapacity()});_=try g.alloc(u8,10);a.deinit();std.debug.print("{}",.{f.end_index});`,
    output: '76 52 9|168 144|true|168 144|0',
  },
  {
    name: 'arenaLimit',
    body: `var b:[512]u8=undefined;var f=std.heap.FixedBufferAllocator.init(&b);var a=std.heap.ArenaAllocator.init(f.allocator());_=try a.allocator().alloc(u8,10);std.debug.print("{}|",.{a.reset(.{.retain_with_limit=10})});std.debug.print("{} {}|",.{f.end_index,a.queryCapacity()});_=a.reset(.free_all);std.debug.print("{} {}",.{f.end_index,a.queryCapacity()});`,
    output: 'true|34 10|0 0',
  },
  {
    name: 'arenaLeak',
    body: `var d=std.heap.DebugAllocator(.{}).init;var a=std.heap.ArenaAllocator.init(d.allocator());_=try a.allocator().alloc(u8,100);_=try a.allocator().alloc(u8,1000);a.deinit();std.debug.print("{}",.{d.deinit()});`,
    output: '.ok',
  },
  {
    name: 'collections',
    body: `var bytes:[4096]u8=undefined;var f=std.heap.FixedBufferAllocator.init(&bytes);var m=std.AutoHashMap(u8,u16).init(f.allocator());try m.put(1,500);try m.put(2,900);std.debug.print("{} {} {}|",.{m.get(1).?,m.get(2).?,f.end_index});m.deinit();std.debug.print("{}|",.{f.end_index});var q:std.PriorityQueue(u8,void,order)=.empty;try q.push(f.allocator(),9);try q.push(f.allocator(),3);std.debug.print("{} {} {}|",.{q.pop().?,q.pop().?,f.end_index});q.deinit(f.allocator());std.debug.print("{}",.{f.end_index});`,
    output: '500 900 56|0|3 9 8|0',
  },
  {
    name: 'unmanaged',
    body: `var bytes:[4096]u8=undefined;var f=std.heap.FixedBufferAllocator.init(&bytes);var m:std.AutoHashMapUnmanaged(u8,u8)=.empty;try m.put(f.allocator(),1,5);std.debug.print("{} {}|",.{m.get(1).?,f.end_index});m.deinit(f.allocator());std.debug.print("{}",.{f.end_index});`,
    output: '5 48|0',
  },
  {
    name: 'debugCollections',
    body: `var d=std.heap.DebugAllocator(.{}).init;const g=d.allocator();var m=std.AutoHashMap(u8,u8).init(g);for(0..100)|i|try m.put(@intCast(i),@intCast(i));var q:std.PriorityQueue(u8,void,order)=.empty;for(0..100)|i|try q.push(g,@intCast(i));std.debug.print("{} {}|",.{m.count(),q.count()});m.deinit();q.deinit(g);std.debug.print("{}",.{d.deinit()});`,
    output: '100 100|.ok',
  },
  {
    name: 'realloc',
    body: `var bytes:[64]u8=undefined;var f=std.heap.FixedBufferAllocator.init(&bytes);const g=f.allocator();var p=try g.alloc(u16,2);p[0]=12;p[1]=34;p=try g.realloc(p,4);std.debug.print("{} {} {}|",.{p[0],p[1],f.end_index});g.free(p);std.debug.print("{}",.{f.end_index});`,
    output: '12 34 8|0',
  },
])('allocator lifecycle follows its supplied backing: $name', ({ body, output }) => {
  const source = `const std=@import("std");fn order(_:void,a:u8,b:u8)std.math.Order{return std.math.order(a,b);}pub fn main()!void{${body}}`;
  expect(executeProgram('zig', source)).toMatchObject({
    kind: 'executed',
    stderr: output,
    uncaughtException: undefined,
  });
});

test('collections propagate exhaustion from managed and unmanaged supplied allocators', () => {
  const source = `const std=@import("std");fn order(_:void,a:u8,b:u8)std.math.Order{return std.math.order(a,b);}pub fn main()void{var bytes:[1]u8=undefined;var f=std.heap.FixedBufferAllocator.init(&bytes);const g=f.allocator();var m=std.AutoHashMap(u8,u8).init(g);m.put(1,2) catch |e| std.debug.print("{s}|",.{@errorName(e)});var u:std.AutoHashMapUnmanaged(u8,u8)=.empty;u.put(g,1,2) catch |e| std.debug.print("{s}|",.{@errorName(e)});var q:std.PriorityQueue(u8,void,order)=.empty;q.push(g,1) catch |e| std.debug.print("{s}|",.{@errorName(e)});std.debug.print("{} {} {}",.{m.count(),u.count(),q.count()});}`;
  expect(executeProgram('zig', source)).toMatchObject({
    kind: 'executed',
    stderr: 'OutOfMemory|OutOfMemory|OutOfMemory|0 0 0',
    uncaughtException: undefined,
  });
});

test('arena exhaustion comes from its child allocator', () => {
  const source = `const std=@import("std");pub fn main()void{var bytes:[8]u8=undefined;var f=std.heap.FixedBufferAllocator.init(&bytes);var a=std.heap.ArenaAllocator.init(f.allocator());defer a.deinit();_=a.allocator().alloc(u8,100) catch |e|{std.debug.print("{s} {}",.{@errorName(e),f.end_index});return;};}`;
  expect(executeProgram('zig', source)).toMatchObject({
    kind: 'executed',
    stderr: 'OutOfMemory 0',
    uncaughtException: undefined,
  });
});

test('tuple element types resolve identifiers and repeated aliases', () => {
  const source = `const std=@import("std");const Q=struct{x:u8};const T=struct{f64,Q,Q};pub fn main()void{var t:T=.{1.5,.{.x=2},.{.x=3}};t[1].x+=4;std.debug.print("{d} {} {}",.{t[0],t[1].x,t[2].x});}`;
  expect(executeProgram('zig', source)).toMatchObject({
    kind: 'executed',
    stderr: '1.5 6 3',
    uncaughtException: undefined,
  });
});

test('temporary numeric addresses receive their result pointer type', () => {
  const source = `const std=@import("std");fn make()*const i32{return &5;}pub fn main()void{const a:*const i32=&-5;const b:?*const i32=&(1+2);const c:*const f64=&1.5;std.debug.print("{} {} {} {d}",.{make().*,a.*,b.?.*,c.*});}`;
  expect(executeProgram('zig', source)).toMatchObject({
    kind: 'executed',
    stderr: '5 -5 3 1.5',
    uncaughtException: undefined,
  });
});

test('parenthesized zero and floating negative zero remain distinct', () => {
  const source = `const std=@import("std");pub fn main()void{const x=-(0);const y=-0.0;const z=-%0;std.debug.print("{} {d} {}",.{x,y,z});}`;
  expect(executeProgram('zig', source)).toMatchObject({
    kind: 'executed',
    stderr: '0 -0 0',
    uncaughtException: undefined,
  });
});

test.each(['-0', '- 0x0'])('direct negative integer zero is ambiguous: %s', (literal) => {
  expect(executeProgram('zig', `pub fn main()void{const x=${literal};_=x;}`).kind).toBe('compileError');
});

test('typed temporary addresses keep named comptime constants distinct', () => {
  expect(executeProgram('zig', `pub fn main()void{const n=5;const p:*const i32=&n;_=p;}`).kind).toBe('compileError');
});

test('fetchRemove snapshots aggregate keys and values before clearing map storage', () => {
  const source = `const std=@import("std");const Key=struct{x:u8};const Value=struct{a:[2]u8,p:*u8};pub fn main(init:std.process.Init)!void{var m=std.AutoHashMap(Key,Value).init(init.gpa);defer m.deinit();var n:u8=7;try m.put(.{.x=3},.{.a=.{9,8},.p=&n});const removed=m.fetchRemove(.{.x=3}).?;n=6;std.debug.print("{} {} {} {} {}",.{removed.key.x,removed.value.a[0],removed.value.a[1],removed.value.p.*,m.count()});}`;
  expect(executeProgram('zig', source)).toMatchObject({
    kind: 'executed',
    stderr: '3 9 8 6 0',
    uncaughtException: undefined,
  });
});

test.each([
  {
    name: 'errorUnion',
    body: `var bytes:[32]u8=undefined;var f=std.heap.FixedBufferAllocator.init(&bytes);const p=try f.allocator().create(error{Oops}!u64);p.*=0x1234;std.debug.print("{} {} {} {}",.{bytes[0],bytes[1],bytes[8],try p.*});`,
    output: '52 18 0 4660',
  },
  {
    name: 'errorUnion16',
    body: `var bytes:[32]u8=undefined;var f=std.heap.FixedBufferAllocator.init(&bytes);const p=try f.allocator().create(error{Oops}!u16);p.*=0x1234;std.debug.print("{} {} {} {}",.{bytes[0],bytes[1],bytes[2],try p.*});`,
    output: '52 18 0 4660',
  },
  {
    name: 'errorUnion8',
    body: `var bytes:[32]u8=undefined;var f=std.heap.FixedBufferAllocator.init(&bytes);const p=try f.allocator().create(error{Oops}!u8);p.*=52;std.debug.print("{} {} {} {}",.{bytes[0],bytes[1],bytes[2],try p.*});`,
    output: '0 0 52 52',
  },
])('fixed buffer error unions place payloads and errors according to alignment: $name', ({ body, output }) => {
  const source = `const std=@import("std");pub fn main()!void{${body}}`;
  expect(executeProgram('zig', source)).toMatchObject({
    kind: 'executed',
    stderr: output,
    uncaughtException: undefined,
  });
});

test('UTF-8 BOM data survives separate and split output streams', () => {
  const source = `const std=@import("std");pub fn main(init:std.process.Init)!void{var buffer:[1]u8=undefined;var w=std.Io.File.stdout().writer(init.io,&buffer);try w.interface.writeByte(0xef);try w.interface.flush();std.debug.print("\\xef",.{});try w.interface.writeByte(0xbb);try w.interface.flush();std.debug.print("\\xbb\\xbferr",.{});try w.interface.writeByte(0xbf);try w.interface.writeAll("out");try w.interface.flush();}`;
  expect(executeProgram('zig', source)).toMatchObject({
    kind: 'executed',
    stdout: '\uFEFFout',
    stderr: '\uFEFFerr',
    uncaughtException: undefined,
  });
});

test('BOM-prefixed data stays present during numeric parsing and import validation', () => {
  const source = `const std=@import("std");pub fn main()void{_=std.fmt.parseFloat(f64,"\\xef\\xbb\\xbf1.5") catch |e|{std.debug.print("{s}",.{@errorName(e)});return;};}`;
  expect(executeProgram('zig', source)).toMatchObject({
    kind: 'executed',
    stderr: 'InvalidCharacter',
    uncaughtException: undefined,
  });
  expect(executeProgram('zig', `const std=@import("\\xef\\xbb\\xbfstd");pub fn main()void{_=std;}`).kind).toBe(
    'compileError'
  );
});

test.each([
  'const e:A=A.Two;const r:B=@errorCast(e);',
  'const e:A!u8=A.Two;const r:B!u8=@errorCast(e);',
  'const e:anyerror=error.Two;const r:B=@errorCast(e);',
  'const e:u8=7;const r:B!u8=@errorCast(e);',
  'const e:A!u8=A.One;const r:B=@errorCast(e);',
  'const e:A!u8=7;const r:B!u16=@errorCast(e);',
])('error casts validate known errors and operand types before execution: %s', (body) => {
  const source = `const std=@import("std");const A=error{One,Two};const B=error{One,Three};pub fn main()void{std.debug.print("pre|",.{});${body}std.debug.print("{any}",.{r});}`;
  expect(executeProgram('zig', source).kind).toBe('compileError');
});

test.each([
  { body: 'const e:A=A.One;const r:B=@errorCast(e);', output: 'error.One' },
  { body: 'const e:A!u8=7;const r:B!u8=@errorCast(e);', output: '7' },
  { body: 'const e:A=A.One;const r:B!u8=@errorCast(e);', output: 'error.One' },
])('valid known error casts retain their error or payload: $body', ({ body, output }) => {
  const source = `const std=@import("std");const A=error{One,Two};const B=error{One,Three};pub fn main()void{${body}std.debug.print("{any}",.{r});}`;
  expect(executeProgram('zig', source)).toMatchObject({
    kind: 'executed',
    stderr: output,
    uncaughtException: undefined,
  });
});

test.each(['anyerror', 'error{One,Two}!u8'])('dynamic error casts retain their runtime panic for %s', (inputType) => {
  const source = `const std=@import("std");const B=error{One,Three};fn cast(value:${inputType})${inputType.includes('!') ? 'B!u8' : 'B'}{return @errorCast(value);}pub fn main()void{std.debug.print("before|",.{});std.debug.print("{any}",.{cast(error.Two)});}`;
  expect(executeProgram('zig', source)).toMatchObject({
    kind: 'executed',
    stderr: 'before|',
    uncaughtException: 'panic: unexpected error code, found error.Two',
  });
});

test.each([
  {
    name: 'forward',
    body: `const P=struct{p:*u8,q:*[2]u8};var a=[_]u8{7,8};const p=try f.allocator().create(P);p.*=.{.p=&a[0],.q=&a};std.debug.print("{} {} {} {}",.{p.p.*,p.q[0],p.q[1],p.p==&p.q[0]});`,
    output: '7 7 8 true',
  },
  {
    name: 'reverse',
    body: `const P=struct{q:*[2]u8,p:*u8};var a=[_]u8{7,8};const p=try f.allocator().create(P);p.*=.{.q=&a,.p=&a[0]};std.debug.print("{} {} {} {}",.{p.p.*,p.q[0],p.q[1],p.p==&p.q[0]});`,
    output: '7 7 8 true',
  },
  {
    name: 'slices',
    body: `const P=struct{s:[]u8,q:*[2]u8,p:*const u8};var a=[_]u8{7,8};const p=try f.allocator().create(P);p.*=.{.s=&a,.q=&a,.p=&a[0]};p.s[1]=9;std.debug.print("{} {} {} {}",.{p.p.*,p.q[0],p.q[1],p.p==&p.q[0]});`,
    output: '7 7 9 true',
  },
])('fixed buffer pointer serialization preserves projections sharing an address: $name', ({ body, output }) => {
  const source = `const std=@import("std");pub fn main()!void{var buf:[256]u8=undefined;var f=std.heap.FixedBufferAllocator.init(&buf);${body}}`;
  expect(executeProgram('zig', source)).toMatchObject({
    kind: 'executed',
    stderr: output,
    uncaughtException: undefined,
  });
});

test.each([
  ['0x.8p1', '1'],
  ['0x1p1_0', '1024'],
  ['.5e1_0', '5000000000'],
  ['0X.A_BP+1_0', '684'],
  ['0x1.', '1'],
  ['0x1', '1'],
  ['0x1_e', '30'],
  ['-0x.8p1', '-1'],
])('float parsing accepts fractional and separated significands and exponents: %s', (text, output) => {
  const source = `const std=@import("std");pub fn main()void{std.debug.print("{!}",.{std.fmt.parseFloat(f64,"${text}")});}`;
  expect(executeProgram('zig', source)).toMatchObject({
    kind: 'executed',
    stderr: output,
    uncaughtException: undefined,
  });
});

test.each(['0x.', '0x1p', '0x1p_1', '0x1p1__0', '0x1_.0', '0x1._0'])(
  'float parsing rejects missing digits and misplaced separators: %s',
  (text) => {
    const source = `const std=@import("std");pub fn main()void{std.debug.print("{!}",.{std.fmt.parseFloat(f64,"${text}")});}`;
    expect(executeProgram('zig', source)).toMatchObject({
      kind: 'executed',
      stderr: 'error.InvalidCharacter',
      uncaughtException: undefined,
    });
  }
);

test.each([
  'r.uintLessThan(u8,3)',
  'r.uintAtMost(u8,4)',
  'r.intRangeLessThan(i8,-1,2)',
  'r.weightedIndex(u8,&.{1,2})',
  'r.enumValue(enum{a,b,c})',
])('zero-state random rejection sampling respects execution limits: %s', (expression) => {
  const source = `const std=@import("std");pub fn main()void{var p=std.Random.DefaultPrng{.s=.{0,0,0,0}};const r=p.random();_= ${expression};}`;
  expect(executeProgram('zig', source)).toMatchObject({ kind: 'limitExceeded' });
});

test.each(['enum{}', 'enum(u8){_}'])('random selection rejects an enum without named values: %s', (type) => {
  const source = `const std=@import("std");pub fn main()void{var p=std.Random.DefaultPrng.init(1);var run=false;_=&run;if(run){_=p.random().enumValue(${type});}}`;
  expect(executeProgram('zig', source)).toMatchObject({ kind: 'compileError' });
});

test('ASCII whitespace can initialize a fixed-size byte array', () => {
  const source = `const std=@import("std");pub fn main()void{const bytes:[6]u8=std.ascii.whitespace;std.debug.print("{s}",.{&bytes});}`;
  expect(executeProgram('zig', source)).toMatchObject({ kind: 'executed', stderr: ' \t\n\r\v\f' });
});

test.each([
  '_=error.Foo;',
  'const e:anyerror=error.Foo;_=e;',
  'const A=error{One,Two};const e:A=A.One;_=e;',
  'f() catch |err|{_=err;};',
  'const e:error{Foo}!u8=error.Foo;_=e catch |err| err;',
])('discarding an error set is a compile error in every expression context: %s', (body) => {
  const source = `fn f()error{Foo}!void{return error.Foo;}pub fn main()void{${body}}`;
  expect(executeProgram('zig', source).kind).toBe('compileError');
});

test('catch handlers can omit errors or use them while ordinary values remain discardable', () => {
  const source = `const std=@import("std");fn f()error{Foo}!u8{return error.Foo;}pub fn main()void{_=f() catch 0;_=f() catch |err|{std.debug.print("{s}",.{@errorName(err)});return;};}`;
  expect(executeProgram('zig', source)).toMatchObject({
    kind: 'executed',
    stderr: 'Foo',
    uncaughtException: undefined,
  });
});

test.each(['f64', 'f128'])('slice ordering panics on distinct unordered values in %s', (type) => {
  for (const operation of ['order', 'lessThan']) {
    const source = `const std=@import("std");pub fn main()void{var n=std.math.nan(${type});_=&n;const a=[_]${type}{n};const b=[_]${type}{1};std.debug.print("before|",.{});std.debug.print("{any}",.{std.mem.${operation}(${type},&a,&b)});}`;
    expect(executeProgram('zig', source)).toMatchObject({
      kind: 'executed',
      stderr: 'before|',
      uncaughtException: 'panic: reached unreachable code',
    });
  }
});

test.each(['f64', 'f128'])('slice ordering skips element reads at the same backing address in %s', (type) => {
  const source = `const std=@import("std");pub fn main()void{var n=std.math.nan(${type});_=&n;const a=[_]${type}{n,1};std.debug.print("{} {} {}",.{std.mem.order(${type},&a,&a),std.mem.order(${type},a[0..1],&a),std.mem.lessThan(${type},&a,&a)});}`;
  expect(executeProgram('zig', source)).toMatchObject({
    kind: 'executed',
    stderr: '.eq .lt false',
    uncaughtException: undefined,
  });
});

test.each(['f64', 'f128'])('slice extrema select numeric values around NaN in %s', (type) => {
  for (const items of ['n,1,2', '1,n,2', '1,2,n']) {
    const source = `const std=@import("std");pub fn main()void{var n=std.math.nan(${type});_=&n;const a=[_]${type}{${items}};const low,const high=std.mem.minMax(${type},&a);std.debug.print("{d} {d}|{d} {d}",.{std.mem.min(${type},&a),std.mem.max(${type},&a),low,high});}`;
    expect(executeProgram('zig', source)).toMatchObject({
      kind: 'executed',
      stderr: '1 2|1 2',
      uncaughtException: undefined,
    });
  }
});

test.each([
  ['u8', 150_000],
  ['f32', 200_000],
])('slice minimum and maximum fit one bounded traversal for %s', (type, length) => {
  const source = `const std=@import("std");pub fn main()void{var data:[${length}]${type}=@splat(7);data[0]=2;data[data.len-1]=9;const low,const high=std.mem.minMax(${type},&data);std.debug.print("{d} {d}",.{low,high});}`;
  expect(executeProgram('zig', source)).toMatchObject({ kind: 'executed', stderr: '2 9' });
});

test.each(['0.0,-0.0', '-0.0,0.0'])('slice extrema preserve signed-zero ordering: %s', (items) => {
  const source = `const std=@import("std");pub fn main()void{const a=[_]f64{${items}};std.debug.print("{d} {d}",.{std.mem.min(f64,&a),std.mem.max(f64,&a)});}`;
  expect(executeProgram('zig', source)).toMatchObject({
    kind: 'executed',
    stderr: '-0 0',
    uncaughtException: undefined,
  });
});

test.each([
  ['[_]u8{97}', '[_:0]u8{98}', 'ab'],
  ['[_:0]u8{97}', '[_]u8{98}', 'ab'],
  ['[_:0]u8{97}', '[_:0]u8{98}', 'ab'],
  ['[_]u8{97}', '"bc".*', 'abc'],
])('array concatenation combines compatible sentinel information: %s ++ %s', (left, right, output) => {
  const source = `const std=@import("std");pub fn main()void{const a=${left} ++ ${right};const s:[:0]const u8=&a;std.debug.print("{s}",.{s});}`;
  expect(executeProgram('zig', source)).toMatchObject({
    kind: 'executed',
    stderr: output,
    uncaughtException: undefined,
  });
});

test('conflicting concatenation sentinels require an ordinary slice', () => {
  expect(
    executeProgram('zig', `pub fn main()void{const a=[_:1]u8{97} ++ [_:0]u8{98};const s:[:0]const u8=&a;_=s;}`).kind
  ).toBe('compileError');
});

test.each(['findLastNone', 'lastIndexOfNone'])('reverse set exclusion searches meter both phases: %s', (operation) => {
  const input = 'a'.repeat(1000);
  const set = 'b'.repeat(1999) + 'a';
  for (const receiver of ['input', 'getInput()']) {
    const source = `const std=@import("std");const input="${input}";fn getInput()[]const u8{return input;}pub fn main()void{_=std.mem.${operation}(u8,${receiver},"${set}");}`;
    expect(executeProgram('zig', source)).toMatchObject({ kind: 'limitExceeded', limit: 'operations' });
  }
});

test('allocated opaque native values preserve their state and supported fields', () => {
  const source = `const std=@import("std");pub fn main(init:std.process.Init)!void{var bytes:[1024]u8=undefined;var f=std.heap.FixedBufferAllocator.init(&bytes);const g=f.allocator();var a=std.Random.DefaultPrng.init(7);var b=std.Random.DefaultPrng.init(7);const r=try g.create(std.Random);r.*=a.random();std.debug.print("{}|",.{r.int(u8)==b.random().int(u8)});var m=std.AutoHashMap(u8,u8).init(init.gpa);defer m.deinit();try m.put(1,9);const it=try g.create(@TypeOf(m.iterator()));it.*=m.iterator();const ki=try g.create(@TypeOf(m.keyIterator()));ki.*=m.keyIterator();const vi=try g.create(@TypeOf(m.valueIterator()));vi.*=m.valueIterator();std.debug.print("{} {} {}|",.{it.next().?.value_ptr.*,ki.next().?.*,vi.next().?.*});const saved=try g.create(std.process.Init);saved.*=init;const io=try g.create(std.Io);io.*=saved.io;const file=try g.create(std.Io.File);file.*=std.Io.File.stdout();var buffer:[8]u8=undefined;const w=try g.create(std.Io.File.Writer);w.*=file.writer(io.*,&buffer);try w.interface.writeAll("ok");try w.interface.flush();}`;
  expect(executeProgram('zig', source)).toMatchObject({
    kind: 'executed',
    stdout: 'ok',
    stderr: 'true|9 1 9|',
    uncaughtException: undefined,
  });
});

test.each(['rotl', 'rotr'])('rotation arguments must be integers before native evaluation: %s', (operation) => {
  for (const amount of ['true', '2.0', '"x"'])
    expect(
      executeProgram('zig', `const std=@import("std");pub fn main()void{_=std.math.${operation}(u8,1,${amount});}`).kind
    ).toBe('compileError');
});

test.each(['gcd', 'lcm'])(
  'integer number theory rejects float operands without entering native loops: %s',
  (operation) => {
    expect(
      executeProgram(
        'zig',
        `const std=@import("std");pub fn main()void{_=std.math.${operation}(@as(f64,1),@as(f64,2));}`
      ).kind
    ).toBe('compileError');
  }
);

test('gcd validates its unsigned domain and lcm preserves absolute signed results', () => {
  expect(
    executeProgram('zig', `const std=@import("std");pub fn main()void{_=std.math.gcd(@as(i32,1),@as(i32,2));}`).kind
  ).toBe('compileError');
  const source = `const std=@import("std");pub fn main()void{std.debug.print("{} {} {}",.{std.math.gcd(@as(u32,48),18),std.math.lcm(@as(i32,-3),4),std.math.lcm(0,0)});}`;
  expect(executeProgram('zig', source)).toMatchObject({
    kind: 'executed',
    stderr: '6 12 0',
    uncaughtException: undefined,
  });
});

test.each(['anyerror!struct{bytes:[100]u8}', 'enum(u64){a}', '?anyerror!struct{bytes:[100]u8}'])(
  'allocator accounting resolves complete previously unused layouts: %s',
  (type) => {
    const source = `const std=@import("std");const T=${type};pub fn main()void{var bytes:[0]u8=undefined;var f=std.heap.FixedBufferAllocator.init(&bytes);_=f.allocator().alloc(T,1) catch |err|{std.debug.print("{s}",.{@errorName(err)});return;};std.debug.print("allocated",.{});}`;
    expect(executeProgram('zig', source)).toMatchObject({
      kind: 'executed',
      stderr: 'OutOfMemory',
      uncaughtException: undefined,
    });
  }
);

test('recursive by-value types through error unions fail before materializing storage', () => {
  const source = `const std=@import("std");const S=struct{x:anyerror!S};pub fn main()void{var bytes:[8]u8=undefined;var f=std.heap.FixedBufferAllocator.init(&bytes);_=f.allocator().create(S) catch return;}`;
  expect(executeProgram('zig', source).kind).toBe('compileError');
});

test.each([
  '@memcpy(bytes[1..3],p[0..2])',
  '@memcpy(p[1..3],bytes[0..2])',
  '_=std.mem.replace(u8,"aa","a",p[0..2],bytes[1..5])',
])('overlap checks normalize allocated and caller-backed views: %s', (operation) => {
  const source = `const std=@import("std");pub fn main()!void{var bytes:[8]u8=undefined;var f=std.heap.FixedBufferAllocator.init(&bytes);const p=try f.allocator().alloc(u8,4);@memset(p,97);${operation};}`;
  expect(executeProgram('zig', source)).toMatchObject({
    kind: 'executed',
    uncaughtException: 'panic: @memcpy arguments alias',
  });
});

test('disjoint multi-byte memory ranges remain copyable', () => {
  const source = `const std=@import("std");pub fn main()void{var a=[_]u16{1,2,3,4};@memcpy(a[2..4],a[0..2]);@memcpy(a[0..0],a[0..0]);std.debug.print("{any}",.{a});}`;
  expect(executeProgram('zig', source)).toMatchObject({
    kind: 'executed',
    stderr: '{ 1, 2, 1, 2 }',
    uncaughtException: undefined,
  });
});

test('contextual addresses coerce complete temporary values into optional and error-union pointees', () => {
  const source = `const std=@import("std");fn make()u8{return 6;}pub fn main()void{const a:*const ?u8=&null;const b:*const ?u8=&@as(u8,3);const c:*const error{A}!u8=&@as(u8,1);const d:*const ?[]const u8=&"ab";const e:*const ?i32=&(1+2);const f:*const ?u8=&make();std.debug.print("{} {} {!} {s} {} {}",.{a.*==null,b.*.?,c.*,d.*.?,e.*.?,f.*.?});}`;
  expect(executeProgram('zig', source)).toMatchObject({
    kind: 'executed',
    stderr: 'true 3 1 ab 3 6',
    uncaughtException: undefined,
  });
  expect(executeProgram('zig', `pub fn main()void{var n:u8=3;const p:*const ?u8=&n;_=p;}`).kind).toBe('compileError');
});

test.each(['&a', 's'])('for pointer captures preserve read-only element types: %s', (operand) => {
  const source = `const std=@import("std");pub fn main()void{const a=[_]u8{1,2};${operand === 's' ? 'const s:[]const u8=&a;' : ''}for(${operand})|*p|std.debug.print("{} ",.{p.*});}`;
  expect(executeProgram('zig', source)).toMatchObject({
    kind: 'executed',
    stderr: '1 2 ',
    uncaughtException: undefined,
  });
  expect(executeProgram('zig', `pub fn main()void{const a=[_]u8{1,2};for(&a)|*p|p.*=3;}`).kind).toBe('compileError');
});

test('composed return and break values are snapshotted before deferred source mutation', () => {
  const source = `const std=@import("std");const S=struct{x:u8};fn returned(flag:bool)S{var a:S=.{.x=1};defer a.x=9;return if(flag)a else S{.x=2};}fn broken(flag:bool)S{return blk:{var a:S=.{.x=3};defer a.x=9;break :blk if(flag)a else S{.x=4};};}pub fn main()void{std.debug.print("{} {}",.{returned(true).x,broken(true).x});}`;
  expect(executeProgram('zig', source)).toMatchObject({
    kind: 'executed',
    stderr: '1 3',
    uncaughtException: undefined,
  });
});

test('computed native calls snapshot aggregate operands before later argument effects', () => {
  const source = `const std=@import("std");const S=struct{x:u8};fn change(p:*S)S{p.x=2;return p.*;}fn array(p:*[2]u8)[2]u8{p[0]=2;return p.*;}pub fn main()void{var a=S{.x=1};var b=[_]u8{1,3};std.debug.print("{} {}",.{std.meta.eql(a,change(&a)),std.meta.eql(b,array(&b))});}`;
  expect(executeProgram('zig', source)).toMatchObject({
    kind: 'executed',
    stderr: 'false false',
    uncaughtException: undefined,
  });
});

test.each(['list.shrinkAndFree(g,0);', 'list.clearRetainingCapacity();_=try list.toOwnedSlice(g);'])(
  'zero-sized list replacements release prior allocator reservations: %s',
  (operation) => {
    const source = `const std=@import("std");pub fn main()!void{var bytes:[256]u8=undefined;var f=std.heap.FixedBufferAllocator.init(&bytes);const g=f.allocator();var list:std.ArrayList(u8)=.empty;try list.append(g,1);${operation}const p=try g.alloc(u8,200);std.debug.print("{} {}",.{p.len,f.end_index});}`;
    expect(executeProgram('zig', source)).toMatchObject({
      kind: 'executed',
      stderr: '200 200',
      uncaughtException: undefined,
    });
  }
);

test.each(['f64', 'f128'])('clamp shares numeric min/max semantics and rejects unordered bounds: %s', (type) => {
  const source = `const std=@import("std");pub fn main()void{const n=std.math.nan(${type});std.debug.print("{d}|",.{std.math.clamp(n,@as(${type},0),@as(${type},1))});std.debug.print("{d}",.{std.math.clamp(@as(${type},0.5),n,@as(${type},1))});}`;
  expect(executeProgram('zig', source)).toMatchObject({
    kind: 'executed',
    stderr: '1|',
    uncaughtException: 'panic: reached unreachable code',
  });
});

test('large unreachable binding lists obey compilation limits and leave the parser reusable', () => {
  const declarations = Array.from({ length: 80_000 }, (_, i) => `const x${i}=0;_=x${i};`).join('');
  expect(executeProgram('zig', `fn never()void{${declarations}}pub fn main()void{}`)).toMatchObject({
    kind: 'limitExceeded',
  });
  expect(executeProgram('zig', 'pub fn main()void{}')).toMatchObject({
    kind: 'executed',
    uncaughtException: undefined,
  });
});

test.each(['error{One,Two,One}', 'enum(u8){one=1,two=1}', 'union(enum{one,two}){one:u8,three:u8}'])(
  'indexed declaration validation retains duplicate and missing-tag diagnostics: %s',
  (type) => {
    const source = `const std=@import("std");const T=${type};pub fn main()void{var bytes:[8]u8=undefined;var f=std.heap.FixedBufferAllocator.init(&bytes);_=f.allocator().create(T) catch return;}`;
    expect(executeProgram('zig', source).kind).toBe('compileError');
  }
);

test('native aggregate selections snapshot on return while slice results retain shared backing', () => {
  const source = `const std=@import("std");const S=struct{x:u8};var global=[_]u8{1};fn less(_:void,a:S,b:S)bool{return a.x<b.x;}fn selected()S{var a=[_]S{.{.x=1}};defer a[0].x=9;return std.sort.min(S,&a,{},less).?;}fn view()[]u8{defer global[0]=9;return &global;}pub fn main()void{std.debug.print("{} {}",.{selected().x,view()[0]});}`;
  expect(executeProgram('zig', source)).toMatchObject({
    kind: 'executed',
    stderr: '1 9',
    uncaughtException: undefined,
  });
});

test('zero-sized allocator replacements and empty allocations do not leak debug reservations', () => {
  const source = `const std=@import("std");pub fn main()!void{var d=std.heap.DebugAllocator(.{}).init;const g=d.allocator();const p=try g.alloc(u8,2);_=try g.realloc(p,0);_=try g.alloc(u8,0);std.debug.print("{}",.{d.deinit()});}`;
  expect(executeProgram('zig', source)).toMatchObject({
    kind: 'executed',
    stderr: '.ok',
    uncaughtException: undefined,
  });
});

test('empty allocations share their aligned location across allocator operations', () => {
  const source = `const std=@import("std");const P=extern union{words:*[0]u16,bytes:*[0]u8};pub fn main(init:std.process.Init)!void{const g=init.gpa;const a=try g.alloc(u16,0);const b=try std.heap.page_allocator.dupe(u16,&.{});const c=try g.alloc(u16,4);const d=try g.realloc(c,0);const e=try g.alloc(u8,0);const f=try std.mem.concat(g,u16,&.{&.{}});const z=try std.mem.concat(g,u16,&.{});const alias=P{.words=a[0..0]};std.debug.print("{} {} {} {} {}",.{a[0..0]==b[0..0],std.meta.eql(a,d),a[0..0]==f[0..0],alias.bytes==e[0..0],a[0..0]==z[0..0]});}`;
  expect(executeProgram('zig', source)).toMatchObject({
    kind: 'executed',
    stderr: 'true true true false false',
    uncaughtException: undefined,
  });
});

test('join and concat without inputs share the typed empty literal', () => {
  const source = `const std=@import("std");pub fn main(init:std.process.Init)!void{const a=try std.mem.concat(init.gpa,u8,&.{});const b=try std.mem.concat(init.gpa,u8,&.{});const c=try std.mem.join(init.gpa,"",&.{});const d=try std.mem.join(init.gpa,"",&.{});const e=try init.gpa.alloc(u8,0);const literal=&[0]u8{};std.debug.print("{} {} {} {} {}",.{a[0..0]==b[0..0],c[0..0]==d[0..0],a[0..0]==c[0..0],a[0..0]==literal,a[0..0]==e[0..0]});}`;
  expect(executeProgram('zig', source)).toMatchObject({ kind: 'executed', stderr: 'true true true true false' });
});

test('configured debug allocators preserve the byte limit across failed growth, successful resizing, and free', () => {
  const source = `const std=@import("std");pub fn main()!void{const config:std.heap.DebugAllocatorConfig=.{.enable_memory_limit=true};var d=std.heap.DebugAllocator(config).init;d.requested_memory_limit=6;const a=d.allocator();const old=try a.alloc(u8,4);old[0]=42;const rejected=a.realloc(old,6) catch {std.debug.print("{} {}|",.{d.total_requested_bytes,old[0]});a.free(old);const p=try a.alloc(u8,5);const q=try a.realloc(p,6);std.debug.print("{} {}|",.{d.total_requested_bytes,q.len});a.free(q);std.debug.print("{} {t}",.{d.total_requested_bytes,d.deinit()});return;};a.free(rejected);}`;
  expect(executeProgram('zig', source)).toMatchObject({
    kind: 'executed',
    stderr: '4 42|6 6|0 ok',
    uncaughtException: undefined,
  });
});

test('debug allocator type names display the resolved configuration', () => {
  const source = `const std=@import("std");pub fn main()void{const A=std.heap.DebugAllocator(.{});const B=std.heap.DebugAllocator(.{.enable_memory_limit=true});std.debug.print("{}|{}|{}",.{A,@TypeOf(B.init),A==B});}`;
  const standard =
    'heap.debug_allocator.DebugAllocator(.{ .stack_trace_frames = 6, .enable_memory_limit = false, .safety = true, .thread_safe = true, .never_unmap = false, .retain_metadata = false, .verbose_log = false, .backing_allocator_zeroes = true, .resize_stack_traces = false, .canary = 10534666094765928719, .page_size = 131072 })';
  expect(executeProgram('zig', source)).toMatchObject({
    kind: 'executed',
    stderr: `${standard}|${standard.replace('.enable_memory_limit = false', '.enable_memory_limit = true')}|false`,
    uncaughtException: undefined,
  });
});

test.each(['f32', 'f64', 'f128', 'comptime_float'])(
  'known min/max signed-zero ties retain the second operand in %s',
  (type) => {
    const source = `const std=@import("std");pub fn main()void{const a=@min(@as(${type},-0.0),@as(${type},0.0));const b=@max(@as(${type},0.0),@as(${type},-0.0));std.debug.print("{d} {d}",.{a,b});}`;
    expect(executeProgram('zig', source)).toMatchObject({
      kind: 'executed',
      stderr: '0 -0',
      uncaughtException: undefined,
    });
  }
);

test.each(['f32', 'f64', 'f128'])('runtime min/max signed-zero ties retain instruction semantics in %s', (type) => {
  const source = `const std=@import("std");pub fn main()void{var a:${type}=-0.0;var b:${type}=0.0;_=&a;_=&b;std.debug.print("{d} {d}",.{@min(a,b),@max(b,a)});}`;
  expect(executeProgram('zig', source)).toMatchObject({
    kind: 'executed',
    stderr: '-0 0',
    uncaughtException: undefined,
  });
});

test.each([
  ['@"a,b"', 'a,b', 'b', 'a,b b'],
  ['@"a,b,c"', 'a,@"b,c"', '@"b,c"', 'a,b,c b,c'],
])('quoted comma names cannot collide with multiple error-set members: %s', (first, second, member, output) => {
  const source = `const std=@import("std");const A=error{${first}};const B=error{${second}};fn f()B{return error.${member};}pub fn main()void{const a:A=error.${first};std.debug.print("{s} {s}",.{@errorName(a),@errorName(f())});}`;
  expect(executeProgram('zig', source)).toMatchObject({
    kind: 'executed',
    stderr: output,
    uncaughtException: undefined,
  });
});

test('float sentinels preserve distinct values and readable array and slice type names', () => {
  const source = `const std=@import("std");pub fn main()void{const a=[_:1.0]f128{3};const b=[_:2.0]f128{3};std.debug.print("{d} {d}|{} {}",.{a[1],b[1],@TypeOf(a),@TypeOf(@as([:1.0]const f128,&a))});}`;
  expect(executeProgram('zig', source)).toMatchObject({
    kind: 'executed',
    stderr: '1 2|[1:1]f128 [:1]const f128',
    uncaughtException: undefined,
  });
});

test('error sentinels preserve distinct values and readable array and slice type names', () => {
  const source = `const std=@import("std");const E=error{A,B};pub fn main()void{const a=[_:error.A]E{error.B};const b=[_:error.B]E{error.A};std.debug.print("{s} {s}|{} {}",.{@errorName(a[1]),@errorName(b[1]),@TypeOf(a),@TypeOf(@as([:error.A]const E,&a))});}`;
  expect(executeProgram('zig', source)).toMatchObject({
    kind: 'executed',
    stderr: 'A B|[1:error.A]error{A,B} [:error.A]const error{A,B}',
    uncaughtException: undefined,
  });
});

test('byte-backed sentinel arrays initialize and compare float sentinels by value', () => {
  const source = `const std=@import("std");pub fn main()!void{var bytes:[64]u8=undefined;var f=std.heap.FixedBufferAllocator.init(&bytes);const p=try f.allocator().create([1:1.0]f128);p.*=.{3};const s=p[0..1:1.0];std.debug.print("{d} {d}",.{s[0],p[1]});}`;
  expect(executeProgram('zig', source)).toMatchObject({
    kind: 'executed',
    stderr: '3 1',
    uncaughtException: undefined,
  });
});

test('process init exposes a usable arena allocator and capacity state', () => {
  const source = `const std=@import("std");pub fn main(init:std.process.Init)!void{std.debug.print("{}|",.{init.arena.queryCapacity()});const a=try init.arena.allocator().alloc(u8,3);a[0]=42;std.debug.print("{} {}",.{a[0],init.arena.queryCapacity()});}`;
  expect(executeProgram('zig', source)).toMatchObject({
    kind: 'executed',
    stderr: '0|42 42',
    uncaughtException: undefined,
  });
});

test('constant writer values and pointers permit buffered inspection and reject mutation', () => {
  const source = `const std=@import("std");pub fn main()void{var b:[8]u8=undefined;const w=std.Io.Writer.fixed(&b);const p=&w;std.debug.print("{} {}",.{w.buffered().len,p.buffered().len});}`;
  expect(executeProgram('zig', source)).toMatchObject({
    kind: 'executed',
    stderr: '0 0',
    uncaughtException: undefined,
  });
  for (const receiver of ['w', 'p'])
    expect(
      executeProgram(
        'zig',
        `const std=@import("std");pub fn main()void{var b:[8]u8=undefined;const w=std.Io.Writer.fixed(&b);${receiver === 'p' ? 'const p=&w;' : ''}${receiver}.writeAll("x") catch unreachable;}`
      ).kind
    ).toBe('compileError');
});

test('known optional captures retain compile-time payloads and skip unselected semantic branches', () => {
  const source = `const std=@import("std");pub fn main()void{const size:?usize=3;if(size)|len|{const a:[len]u8=@splat(7);std.debug.print("{any}",.{a});}else{const bad:u8=300;_=bad;}const none:?u8=null;if(none)|x|{const bad:u8=300;_=bad;_=x;}else{std.debug.print(" null",.{});}}`;
  expect(executeProgram('zig', source)).toMatchObject({
    kind: 'executed',
    stderr: '{ 7, 7, 7 } null',
    uncaughtException: undefined,
  });
});

test('known error unions select handlers with their own payload type and known captures', () => {
  const source = `const std=@import("std");pub fn main()void{const ok:error{Bad}!u8=1;if(ok)|x|{std.debug.print("{} ",.{x});}else|err|{const bad:u8=300;_=bad;_=err;}const e:error{Bad}!u8=error.Bad;const a=e catch 1000;const b=e catch |err| @errorName(err);std.debug.print("{} {s}",.{a,b});}`;
  expect(executeProgram('zig', source)).toMatchObject({
    kind: 'executed',
    stderr: '1 1000 Bad',
    uncaughtException: undefined,
  });
});

test('resolved empty error sets skip catch and if handlers while retaining calls', () => {
  const source = `const std=@import("std");fn inferred()!void{std.debug.print("a",.{});}fn explicit()error{}!u8{std.debug.print("b",.{});return 4;}pub fn main()void{inferred() catch |err|{_=err;};if(explicit())|x|{std.debug.print("{}",.{x});}else|err|{_=err;}}`;
  expect(executeProgram('zig', source)).toMatchObject({
    kind: 'executed',
    stderr: 'ab4',
    uncaughtException: undefined,
  });
});

test('recursive inferred error sets retain reachable handlers', () => {
  const source = `const std=@import("std");fn recurse(n:u8)!void{if(n==0)return error.Bad;try recurse(n-1);}pub fn main()void{recurse(2) catch |err|{std.debug.print("{s}",.{@errorName(err)});};}`;
  expect(executeProgram('zig', source)).toMatchObject({
    kind: 'executed',
    stderr: 'Bad',
    uncaughtException: undefined,
  });
});

test('anytype specializes numeric literals by value and keeps void helpers at runtime', () => {
  const source = `const std=@import("std");fn tw(v:anytype)@TypeOf(v){return v+v;}fn show(v:anytype)void{std.debug.print("{d}",.{v});}fn make(n:anytype)[n]u8{return @splat(7);}pub fn main()void{std.debug.print("{d} {d} {d} {any}|",.{tw(3),tw(5),tw(1.5),make(2)});show(5);show(7);}`;
  expect(executeProgram('zig', source)).toMatchObject({
    kind: 'executed',
    stderr: '6 10 3 { 7, 7 }|57',
    uncaughtException: undefined,
  });
});

test.each([
  'var t:u32=100;const c:u32=t;',
  'const c:u32=t;var t:u32=100;',
  'var t:u32=100;var c:u32=t+1;',
  'var t:u32=100;const p=&t;const c:u32=p.*;',
  'var a:[2]u8=.{1,2};const c:u8=a[0];',
  'const S=struct{x:u8};var s:S=.{.x=3};const c:u8=s.x;',
  'var t:u32=100;fn read()u32{return t;}const c:u32=read();',
])('container initializers reject runtime memory reads: %s', (declarations) => {
  expect(
    executeProgram('zig', `const std=@import("std");${declarations}pub fn main()void{std.debug.print("{any}",.{c});}`)
      .kind
  ).toBe('compileError');
});

test('container initializers allow pure calls, constant storage, addresses and array type lengths', () => {
  const source = `const std=@import("std");fn pure(x:u32)u32{return x+1;}var t:u32=pure(4);var a:[2]u8=.{1,2};const p=&a;const n=a.len;const m=p.len;const same=&t==&t;const s:[]const u8="abc";var count:usize=s.len;pub fn main()void{std.debug.print("{} {} {} {} {}",.{t,n,m,same,count});}`;
  expect(executeProgram('zig', source)).toMatchObject({
    kind: 'executed',
    stderr: '5 2 2 true 3',
    uncaughtException: undefined,
  });
});

test('comptime-only return values reject runtime argument reads and output effects', () => {
  for (const body of [
    'fn f(v:u8)comptime_int{_=v;return 3;}pub fn main()void{var v:u8=2;_=&v;std.debug.print("{}",.{f(v)});}',
    'fn f(v:anytype)@TypeOf(v){std.debug.print("x",.{});return v;}pub fn main()void{std.debug.print("{}",.{f(3)});}',
  ])
    expect(executeProgram('zig', `const std=@import("std");${body}`).kind).toBe('compileError');
});

test.each(['void', 'struct{}'])('zero-sized ArrayList %s capacity is virtual across growth and shrinking', (type) => {
  const value = type === 'void' ? '{}' : '.{}';
  const source = `const std=@import("std");pub fn main(init:std.process.Init)!void{var l:std.ArrayList(${type})=.empty;try l.append(init.gpa,${value});try l.resize(init.gpa,3);std.debug.print("{} {}|",.{l.capacity,l.items.len});try l.ensureTotalCapacityPrecise(init.gpa,0);l.shrinkAndFree(init.gpa,1);const c=try l.clone(init.gpa);std.debug.print("{} {} {}",.{l.capacity,c.capacity,c.items.len});}`;
  expect(executeProgram('zig', source)).toMatchObject({
    kind: 'executed',
    stderr: '18446744073709551615 3|18446744073709551615 18446744073709551615 1',
    uncaughtException: undefined,
  });
});

test('zero-sized ArrayList initialization and growth need no element storage', () => {
  const source = `const std=@import("std");pub fn main()!void{var b:[0]u8=undefined;var f=std.heap.FixedBufferAllocator.init(&b);const g=f.allocator();var l=try std.ArrayList(void).initCapacity(g,0);try l.appendNTimes(g,{},4);l.appendAssumeCapacity({});std.debug.print("{} {} {}",.{l.capacity,l.items.len,f.end_index});}`;
  expect(executeProgram('zig', source)).toMatchObject({
    kind: 'executed',
    stderr: '18446744073709551615 5 0',
    uncaughtException: undefined,
  });
  expect(
    executeProgram(
      'zig',
      `const std=@import("std");pub fn main(init:std.process.Init)!void{var l:std.ArrayList(void)=.empty;try l.appendNTimes(init.gpa,{},1000000000);std.debug.print("{}",.{l.items.len});}`
    )
  ).toMatchObject({ kind: 'executed', stderr: '1000000000', uncaughtException: undefined });
});

test('ArrayList print reserves before custom formatting while arguments are evaluated first', () => {
  const source = `const std=@import("std");const S=struct{pub fn format(_:S,w:*std.Io.Writer)std.Io.Writer.Error!void{std.debug.print("format",.{});try w.writeAll("");}};fn argument()S{std.debug.print("arg|",.{});return .{};}pub fn main()void{var b:[1]u8=undefined;var f=std.heap.FixedBufferAllocator.init(&b);var l:std.ArrayList(u8)=.empty;l.print(f.allocator(),"{f}",.{argument()}) catch |e|{std.debug.print("{s}",.{@errorName(e)});};}`;
  expect(executeProgram('zig', source)).toMatchObject({
    kind: 'executed',
    stderr: 'arg|OutOfMemory',
    uncaughtException: undefined,
  });
});

test('ArrayList allocating writer retains partial output when later growth fails', () => {
  const source = `const std=@import("std");const S=struct{pub fn format(_:S,w:*std.Io.Writer)std.Io.Writer.Error!void{try w.writeAll("abc");try w.writeAll("${'x'.repeat(180)}");}};pub fn main()void{var b:[150]u8=undefined;var f=std.heap.FixedBufferAllocator.init(&b);var l:std.ArrayList(u8)=.empty;l.print(f.allocator(),"{f}",.{S{}}) catch |e|{std.debug.print("{s}|{s}|{}",.{@errorName(e),l.items,l.capacity});};}`;
  expect(executeProgram('zig', source)).toMatchObject({
    kind: 'executed',
    stderr: 'OutOfMemory|abc|132',
    uncaughtException: undefined,
  });
});

test.each([
  'const x=std.fmt.parseInt(u8,"12",10) catch "bad";_=x;',
  'std.fmt.parseInt(u8,"12",10) catch |err|{_=err;return;};',
  'if(std.fmt.parseInt(u8,"12",10))|x|{_=x;}else|err|{_=err;}',
  'if(std.mem.indexOf(u8,"abc","b"))|i|{_=i;}else{const z:u8=300;_=z;}',
])('native calls with runtime result types retain semantic branch checks: %s', (body) => {
  expect(executeProgram('zig', `const std=@import("std");pub fn main()void{${body}}`).kind).toBe('compileError');
});

test.each(['f64', 'f128'])('opposite signed-zero %s sentinels conflict during concatenation', (type) => {
  for (const [left, right] of [
    ['0.0', '-0.0'],
    ['-0.0', '0.0'],
  ]) {
    const source = `const std=@import("std");pub fn main()void{const a=[_:${left}]${type}{1};const b=[_:${right}]${type}{2};std.debug.print("{}",.{@TypeOf(a++b)});}`;
    expect(executeProgram('zig', source)).toMatchObject({
      kind: 'executed',
      stderr: `[2]${type}`,
      uncaughtException: undefined,
    });
  }
});

test('clamp numeric folds preserve compile-time and runtime signed-zero rules', () => {
  const source = `const std=@import("std");pub fn main()void{std.debug.print("{d} {d}|{d}",.{std.math.clamp(-0.0,-0.0,0.0),std.math.clamp(-0.0,0.0,0.1),std.math.clamp(@as(f64,-0.0),@as(f64,-0.0),@as(f64,0.0))});}`;
  expect(executeProgram('zig', source)).toMatchObject({
    kind: 'executed',
    stderr: '0 -0|-0',
    uncaughtException: undefined,
  });
});

test.each(['v', 'if(flag) v else other'])('switch continue snapshots %s before deferred mutation', (value) => {
  const source = `const std=@import("std");const S=struct{x:u8};const U=union(enum){start:void,next:S};pub fn main()void{const u=U{.start={}};sw:switch(u){.start=>{var v=U{.next=.{.x=1}};${value === 'v' ? '' : 'const other=U{.next=.{.x=2}};var flag=true;_=&flag;'}defer v.next.x=9;continue :sw ${value};},.next=>|s|std.debug.print("{}",.{s.x}),}}`;
  expect(executeProgram('zig', source)).toMatchObject({ kind: 'executed', stderr: '1', uncaughtException: undefined });
});

test('optional error sets use their null niche in allocation layout and fixed-buffer storage', () => {
  const source = `const std=@import("std");const E=error{A,B};const S=struct{e:?E};pub fn main(init:std.process.Init)!void{var l:std.ArrayList(?E)=.empty;try l.append(init.gpa,null);var b:[4]u8=undefined;var f=std.heap.FixedBufferAllocator.init(&b);const p=try f.allocator().create(S);p.*=.{.e=error.A};std.debug.print("{} {s}|",.{l.capacity,@errorName(p.e.?)});p.e=null;std.debug.print("{} {}",.{p.e==null,f.end_index});}`;
  expect(executeProgram('zig', source)).toMatchObject({
    kind: 'executed',
    stderr: '65 A|true 2',
    uncaughtException: undefined,
  });
});

test.each([
  ['upperString', 'a', 'b', 'c', 'd', 'aAAA'],
  ['lowerString', 'A', 'B', 'C', 'D', 'Aaaa'],
])('ascii %s observes forward-overlapping writes', (method, a, b, c, d, expected) => {
  const source = `const std=@import("std");pub fn main()void{var a=[_]u8{'${a}','${b}','${c}','${d}'};_=std.ascii.${method}(a[1..4],a[0..3]);std.debug.print("{s}",.{a});}`;
  expect(executeProgram('zig', source)).toMatchObject({
    kind: 'executed',
    stderr: expected,
    uncaughtException: undefined,
  });
});

test.each(['rotl', 'rotr'])('%s checks signed amount peer types against u16', (name) => {
  for (const type of ['i8', 'i16'])
    expect(
      executeProgram(
        'zig',
        `const std=@import("std");pub fn main()void{var n:${type}=-1;_=&n;std.debug.print("{}",.{std.math.${name}(u8,1,n)});}`
      ).kind
    ).toBe('compileError');
  expect(
    executeProgram(
      'zig',
      `const std=@import("std");pub fn main()void{var n:i32=-1;_=&n;std.debug.print("{}",.{std.math.${name}(u8,1,n)});}`
    )
  ).toMatchObject({ kind: 'executed', stderr: name === 'rotl' ? '128' : '2', uncaughtException: undefined });
});

test.each(['uintLessThan', 'uintAtMost', 'uintLessThanBiased', 'uintAtMostBiased'])(
  '%s rejects signed result types',
  (name) => {
    expect(
      executeProgram(
        'zig',
        `const std=@import("std");pub fn main()void{var p=std.Random.DefaultPrng.init(1);std.debug.print("{}",.{p.random().${name}(i8,10)});}`
      ).kind
    ).toBe('compileError');
  }
);

test.each(['u', 'U{.a=1}'])('union switches allow readonly pointer captures from %s', (operand) => {
  const source = `const std=@import("std");const U=union(enum){a:u8,b:u8};pub fn main()void{${operand === 'u' ? 'const u:U=.{.a=1};' : ''}switch(${operand}){.a=>|*p|std.debug.print("{}",.{p.*}),.b=>{}}}`;
  expect(executeProgram('zig', source)).toMatchObject({ kind: 'executed', stderr: '1', uncaughtException: undefined });
  expect(executeProgram('zig', source.replace('std.debug.print("{}",.{p.*})', '{p.*=2;}')).kind).toBe('compileError');
});

test.each(['if(flag) a else b', 'switch(flag){true=>a,false=>b}'])('for loops snapshot array-valued %s', (operand) => {
  const source = `const std=@import("std");pub fn main()void{var a=[_]u8{1,2};const b=[_]u8{3,4};var flag=true;_=&flag;for(${operand})|x|{std.debug.print("{} ",.{x});a[1]=9;}}`;
  expect(executeProgram('zig', source)).toMatchObject({
    kind: 'executed',
    stderr: '1 2 ',
    uncaughtException: undefined,
  });
});

test.each(['.{}', 'std.AutoHashMapUnmanaged(u8,u8){}'])(
  'unmanaged map default initializer %s produces an independent usable header',
  (initializer) => {
    const source = `const std=@import("std");pub fn main(init:std.process.Init)!void{var a:std.AutoHashMapUnmanaged(u8,u8)=${initializer};var b:std.AutoHashMapUnmanaged(u8,u8)=.{};try a.put(init.gpa,1,3);std.debug.print("{} {}",.{a.get(1).?,b.count()});b.deinit(init.gpa);a.deinit(init.gpa);}`;
    expect(executeProgram('zig', source)).toMatchObject({
      kind: 'executed',
      stderr: '3 0',
      uncaughtException: undefined,
    });
  }
);

test('string unmanaged maps and debug allocators accept reference default initialization', () => {
  const source = `const std=@import("std");pub fn main()!void{var d=std.heap.DebugAllocator(.{}){};const g=d.allocator();var m:std.StringHashMapUnmanaged(u8)=.{};try m.put(g,"a",3);std.debug.print("{} ",.{m.get("a").?});m.deinit(g);std.debug.print("{}",.{d.deinit()});}`;
  expect(executeProgram('zig', source)).toMatchObject({
    kind: 'executed',
    stderr: '3 .ok',
    uncaughtException: undefined,
  });
});

test.each(['std.AutoHashMap(u8,u8)', 'std.Io.Writer', 'std.Random'])(
  'native type %s requires its reference initializer',
  (type) => {
    expect(executeProgram('zig', `const std=@import("std");pub fn main()void{const x:${type}=.{};_=x;}`).kind).toBe(
      'compileError'
    );
  }
);

test.each([
  ['u8', '5', 'i8', '-1'],
  ['u64', '7', 'i32', '-2'],
  ['u32', '5', 'i16', '-1'],
])('mixed known integers choose one peer type: %s and %s', (first, a, second, b) => {
  const source = `const std=@import("std");pub fn main()void{const a:${first}=${a};const b:${second}=${b};std.debug.print("{}",.{a+b});}`;
  expect(executeProgram('zig', source).kind).toBe('compileError');
});

test('known mixed integer peer selection preserves signed-first ties and wider signed types', () => {
  const source = `const std=@import("std");pub fn main()void{const a:i8=-1;const b:u8=5;const c:i64=-2;const d:u32=7;std.debug.print("{} {}",.{a+b,c+d});}`;
  expect(executeProgram('zig', source)).toMatchObject({
    kind: 'executed',
    stderr: '4 5',
    uncaughtException: undefined,
  });
});

test('anytype type arguments specialize dependent values and returned containers by identity', () => {
  const source = `const std=@import("std");fn show(t:anytype)void{std.debug.print("{} ",.{t});}fn zero(T:anytype)T{return 0;}fn Box(T:anytype)type{return struct{x:T};}pub fn main()void{show(u8);show(i32);const A=Box(u8);const B=Box(u16);const a=A{.x=3};const b=B{.x=4};std.debug.print("{} {} {}",.{zero(u8),a.x,b.x});}`;
  expect(executeProgram('zig', source)).toMatchObject({
    kind: 'executed',
    stderr: 'u8 i32 0 3 4',
    uncaughtException: undefined,
  });
});

test.each([
  ['==', 'false false'],
  ['!=', 'false true'],
])('comparison %s retains the first temporary turtle through the second operand', (operator, output) => {
  const source = `const std=@import("std");fn first(a:std.mem.Allocator)!*Turtle{const p=try a.create(Turtle);p.*=Turtle.init(0,1);return p;}fn second(a:std.mem.Allocator)!*Turtle{const p=try a.create(Turtle);p.*=Turtle.init(0,0);std.debug.print("{} ",.{p.canMoveForward()});return p;}pub fn main(init:std.process.Init)!void{const same=(try first(init.gpa))${operator}(try second(init.gpa));std.debug.print("{}",.{same});}`;
  expect(executeProgram('zig', source)).toMatchObject({
    kind: 'executed',
    stderr: output,
    uncaughtException: undefined,
  });
});

test.each(['==', '!='])('direct tagged union %s is rejected, including optional payloads', (operator) => {
  for (const type of ['U', '?U']) {
    const source = `const std=@import("std");const U=union(enum){a:u8,b:u8};pub fn main()void{const x:${type}=U{.a=1};const y:${type}=U{.a=2};std.debug.print("{}",.{x${operator}y});}`;
    expect(executeProgram('zig', source).kind).toBe('compileError');
  }
});

test('concatenation snapshots array values before later operand mutations', () => {
  const source = `const std=@import("std");const S=struct{x:u8};fn other(a:*[1]S)[1]S{a[0].x=9;return .{.{.x=3}};}pub fn main()void{var a=[_]S{.{.x=1}};const b=a++other(&a);std.debug.print("{} {} {}",.{b[0].x,b[1].x,a[0].x});}`;
  expect(executeProgram('zig', source)).toMatchObject({
    kind: 'executed',
    stderr: '1 3 9',
    uncaughtException: undefined,
  });
});

test.each([
  'if(std.mem.eql(u8,"a","a")){}else{const z:u8=300;_=z;}',
  'const r=if(std.mem.eql(u8,"a","a")) @as(u8,1) else "x";_=r;',
  'switch(std.mem.count(u8,"aa","a")){2=>{},else=>{const z:u8=300;_=z;}}',
  'while(std.mem.eql(u8,"a","b")){const z:u8=300;_=z;}',
  "const b=std.ascii.isDigit('5');if(b){}else{const z:u8=300;_=z;}",
])('runtime native conditions retain all branch checks: %s', (body) => {
  expect(executeProgram('zig', `const std=@import("std");pub fn main()void{${body}}`).kind).toBe('compileError');
});

test.each(['300', '-1', 'true', '1.5'])(
  'enumFromInt rejects nonrepresentable or noninteger known input %s',
  (value) => {
    const source = `const std=@import("std");const E=enum(u8){a,_};pub fn main()void{const x:E=@enumFromInt(${value});std.debug.print("{}",.{@intFromEnum(x)});}`;
    expect(executeProgram('zig', source).kind).toBe('compileError');
  }
);

test('enumFromInt retains valid nonexhaustive tags and dynamic range panics', () => {
  const valid = `const std=@import("std");const E=enum(u8){a,_};pub fn main()void{const x:E=@enumFromInt(255);std.debug.print("{}",.{@intFromEnum(x)});}`;
  expect(executeProgram('zig', valid)).toMatchObject({ kind: 'executed', stderr: '255', uncaughtException: undefined });
  const dynamic = valid.replace('const x:E=@enumFromInt(255);', 'var n:u16=300;_=&n;const x:E=@enumFromInt(n);');
  expect(executeProgram('zig', dynamic)).toMatchObject({ kind: 'executed', uncaughtException: expect.any(String) });
});

test.each(['[]Turtle', '*[1]Turtle'])('memset roots its temporary %s destination through filler evaluation', (type) => {
  const source = `const std=@import("std");fn first(a:std.mem.Allocator)!${type}{const p=try a.${type === '[]Turtle' ? 'alloc(Turtle,1)' : 'create([1]Turtle)'};p[0]=Turtle.init(0,1);return p;}fn fill()Turtle{const t=Turtle.init(0,0);std.debug.print("{}",.{t.canMoveForward()});return t;}pub fn main(init:std.process.Init)!void{@memset(try first(init.gpa),fill());}`;
  expect(executeProgram('zig', source)).toMatchObject({
    kind: 'executed',
    stderr: 'false',
    uncaughtException: undefined,
  });
});

test.each([
  ['fn next()!u8{std.debug.print("call|",.{});return 3;}', 'next()', 'call|3'],
  ['fn next()error{}!u8{return 3;}', 'next()', '3'],
  ['', 'e', '3'],
])('infallible error-union while conditions skip dead handlers: %s', (declaration, condition, output) => {
  const source = `const std=@import("std");${declaration}pub fn main()void{${condition === 'e' ? 'const e:error{Bad}!u8=3;' : ''}while(${condition})|x|{std.debug.print("{}",.{x});break;}else|err|{_=err;}}`;
  expect(executeProgram('zig', source)).toMatchObject({
    kind: 'executed',
    stderr: output,
    uncaughtException: undefined,
  });
});

test('fallible error-union while conditions retain handler validation', () => {
  const source = `fn next()error{Bad}!u8{return error.Bad;}pub fn main()void{while(next())|x|{_=x;break;}else|err|{_=err;}}`;
  expect(executeProgram('zig', source).kind).toBe('compileError');
});

test.each([
  ['const n:u16=if(get()) |_| @as(u8,3) else |_| unreachable;', '3'],
  ['const n=(if(get()) |_| @as(u8,3) else |_| unreachable)+1;', '4'],
])(
  'selected known results retain runtime condition effects through coercion and arithmetic: %s',
  (declaration, output) => {
    const source = `const std=@import("std");fn get()error{}!u8{std.debug.print("call|",.{});return 1;}pub fn main()void{${declaration}std.debug.print("{}",.{n});}`;
    expect(executeProgram('zig', source)).toMatchObject({
      kind: 'executed',
      stderr: `call|${output}`,
      uncaughtException: undefined,
    });
  }
);

test.each([
  'std.math.isPowerOfTwo(true)',
  'std.math.isPowerOfTwo(1.5)',
  'std.math.cast(u8,true)',
  'std.math.cast(u8,1.5)',
  'std.math.lossyCast(u8,true)',
  'std.math.lossyCast(f64,true)',
  'std.math.lossyCast(u8,"abc")',
])('math rejects nonnumeric or noninteger inputs before evaluation: %s', (expression) => {
  expect(
    executeProgram(
      'zig',
      `const std=@import("std");pub fn main()void{const x=${expression};std.debug.print("{any}",.{x});}`
    ).kind
  ).toBe('compileError');
});

test.each(['anytype', 'usize'])(
  'compile-time type contexts evaluate pure helper calls with %s parameters',
  (parameter) => {
    const source = `const std=@import("std");fn half(v:${parameter})usize{return v/2;}pub fn main()void{const a:[half(4)]u8=@splat(0);std.debug.print("{} {}",.{a.len,@as([half(4)]u8,@splat(0)).len});}`;
    expect(executeProgram('zig', source)).toMatchObject({
      kind: 'executed',
      stderr: '2 2',
      uncaughtException: undefined,
    });
  }
);

test('compile-time helper evaluation rejects runtime reads and output in type contexts', () => {
  for (const declarations of [
    'var n:usize=4;fn count()usize{return n;}',
    'fn count()usize{std.debug.print("x",.{});return 4;}',
  ]) {
    expect(
      executeProgram(
        'zig',
        `const std=@import("std");${declarations}pub fn main()void{const a:[count()]u8=@splat(0);std.debug.print("{}",.{a.len});}`
      ).kind
    ).toBe('compileError');
  }
});

test('allocator instance methods reject const pointer receivers', () => {
  for (const call of ['p.reset();', '_=p.allocator();']) {
    const source = `const std=@import("std");pub fn main()void{var b:[16]u8=undefined;var f=std.heap.FixedBufferAllocator.init(&b);const p:*const std.heap.FixedBufferAllocator=&f;${call}}`;
    expect(executeProgram('zig', source).kind).toBe('compileError');
  }
});

test.each([
  'std.debug.print("{f}",.{P{}});',
  'var b:[32]u8=undefined;_=std.fmt.bufPrint(&b,"{f}",.{P{}}) catch unreachable;',
])('custom format rejects foreign errors for every print destination: %s', (statement) => {
  for (const errorType of ['!void', 'error{Bad}!void']) {
    const source = `const std=@import("std");const P=struct{pub fn format(_:P,w:*std.Io.Writer)${errorType}{_=w;return error.Bad;}};pub fn main()void{${statement}}`;
    expect(executeProgram('zig', source).kind).toBe('compileError');
  }
});

test.each(['sort', 'sortUnstable'])(
  'mem.%s shares the exact comparator signature contract with sort adapters',
  (name) => {
    for (const signature of ['_:void,a:i64,b:i64', '_:u8,a:i32,b:i32']) {
      const source = `const std=@import("std");fn less(${signature})bool{return a<b;}pub fn main()void{var a=[_]i32{3,2,1};std.mem.${name}(i32,&a,{},less);std.debug.print("{any}",.{a});}`;
      expect(executeProgram('zig', source).kind).toBe('compileError');
    }
  }
);

test.each(['void', 'struct{}'])(
  'zero-sized %s capacity slices preserve exact logical lengths and bounded access',
  (type) => {
    const source = `const std=@import("std");pub fn main(init:std.process.Init)!void{var l:std.ArrayList(${type})=.empty;try l.append(init.gpa,${type === 'void' ? '{}' : '.{}'});const u=l.unusedCapacitySlice();const all=l.allocatedSlice();const tail=u[1..];const part=u[0..2];_=part[1];std.debug.print("{} {} {} {}",.{u.len,all.len,tail.len,part.len});}`;
    expect(executeProgram('zig', source)).toMatchObject({
      kind: 'executed',
      stderr: '18446744073709551614 18446744073709551615 18446744073709551613 2',
      uncaughtException: undefined,
    });
  }
);

test.each(['put', 'fetchPut'])('StringHashMap %s preserves the original stored key on update', (method) => {
  const update =
    method === 'put'
      ? 'try m.put(&b,2);'
      : 'const old=(try m.fetchPut(&b,2)).?;std.debug.print("{} {}|",.{&old.key[0]==&a[0],old.value});';
  const source = `const std=@import("std");pub fn main(init:std.process.Init)!void{var a=[_]u8{97,98,99};var b=[_]u8{97,98,99};var m=std.StringHashMap(u8).init(init.gpa);try m.put(&a,1);${update}var it=m.iterator();const e=it.next().?;std.debug.print("{} {}",.{&e.key_ptr.*[0]==&a[0],e.value_ptr.*});}`;
  expect(executeProgram('zig', source)).toMatchObject({
    kind: 'executed',
    stderr: method === 'put' ? 'true 2' : 'true 1|true 2',
    uncaughtException: undefined,
  });
});

test('split readonly queries and token rest accept constant iterators', () => {
  const source = `const std=@import("std");pub fn main()void{const s=std.mem.splitScalar(u8,"a,b",44);const t=std.mem.tokenizeScalar(u8," a b",32);std.debug.print("{s}|{s}|{s}",.{s.peek().?,s.rest(),t.rest()});}`;
  expect(executeProgram('zig', source)).toMatchObject({
    kind: 'executed',
    stderr: 'a|a,b|a b',
    uncaughtException: undefined,
  });
});

test.each(['next', 'first', 'reset'])('split %s rejects a const pointer receiver', (method) => {
  const call = method === 'reset' ? 'p.reset();' : `_=p.${method}();`;
  const source = `const std=@import("std");pub fn main()void{var it=std.mem.splitScalar(u8,"a,b",44);const p:*const @TypeOf(it)=&it;${call}}`;
  expect(executeProgram('zig', source).kind).toBe('compileError');
});

test.each(['_=it.next();', '_=it.next();_=it.next();'])(
  'split first checks the current iteration state: %s',
  (advance) => {
    const source = `const std=@import("std");pub fn main()void{var it=std.mem.splitScalar(u8,"a,b",44);${advance}std.debug.print("{s}",.{it.first()});}`;
    expect(executeProgram('zig', source)).toMatchObject({
      kind: 'executed',
      stderr: '',
      uncaughtException: expect.stringContaining(
        advance.includes('_=it.next();_=it.next();') ? 'attempt to use null value' : 'reached unreachable code'
      ),
    });
  }
);

test('containsAtLeastScalar checks thresholds during iteration and returns false for empty input', () => {
  const source = `const std=@import("std");pub fn main()void{std.debug.print("{} {} {} {}",.{std.mem.containsAtLeastScalar(u8,"",97,0),std.mem.containsAtLeastScalar(u8,"b",97,0),std.mem.containsAtLeastScalar(u8,"a",97,1),std.mem.containsAtLeastScalar(u8,"b",97,1)});}`;
  expect(executeProgram('zig', source)).toMatchObject({
    kind: 'executed',
    stderr: 'false true true false',
    uncaughtException: undefined,
  });
});

test.each([
  ['isSorted', 'fn compare(_:void,a:u8,b:u8)u8{return @intFromBool(a<b);}'],
  ['binarySearch', 'fn compare(_:void,a:u8)bool{return a<2;}'],
  ['partitionPoint', 'fn compare(_:void,a:u8)std.math.Order{return std.math.order(a,2);}'],
  ['equalRange', 'fn compare(_:void,a:u8)bool{return a<2;}'],
])('sort query %s requires its complete callback signature', (method, compare) => {
  const source = `const std=@import("std");${compare}pub fn main()void{const a=[_]u8{1,2};_=std.sort.${method}(u8,&a,{},compare);}`;
  expect(executeProgram('zig', source).kind).toBe('compileError');
});

test('enums fromInt accepts representable unnamed tags and retains exhaustive membership checks', () => {
  const source = `const std=@import("std");const E=enum(u8){a=1,_};const S=enum(i8){a=1,_};const F=enum(u8){a=1};pub fn main()void{std.debug.print("{} {} {} {}",.{@intFromEnum(std.enums.fromInt(E,2).?),@intFromEnum(std.enums.fromInt(S,-2).?),std.enums.fromInt(S,200)==null,std.enums.fromInt(F,2)==null});}`;
  expect(executeProgram('zig', source)).toMatchObject({
    kind: 'executed',
    stderr: '2 -2 true true',
    uncaughtException: undefined,
  });
});

test.each(['push(init.gpa,1)', 'pop()'])('priority queue %s rejects const value and pointer receivers', (operation) => {
  for (const receiver of ['q', 'p']) {
    const source = `const std=@import("std");fn cmp(_:void,a:u8,b:u8)std.math.Order{return std.math.order(a,b);}pub fn main(init:std.process.Init)!void{${operation === 'pop()' ? '_=init;' : ''}const q:std.PriorityQueue(u8,void,cmp)=.empty;${receiver === 'p' ? 'const p=&q;' : ''}${operation === 'pop()' ? '_=' : 'try '}${receiver}.${operation};}`;
    expect(executeProgram('zig', source).kind).toBe('compileError');
  }
});

test('priority queue readonly queries accept constant values and pointers', () => {
  const source = `const std=@import("std");fn cmp(_:void,a:u8,b:u8)std.math.Order{return std.math.order(a,b);}pub fn main()void{const q:std.PriorityQueue(u8,void,cmp)=.empty;const p=&q;std.debug.print("{} {} {}",.{q.count(),p.capacity(),p.peek()==null});}`;
  expect(executeProgram('zig', source)).toMatchObject({
    kind: 'executed',
    stderr: '0 0 true',
    uncaughtException: undefined,
  });
});

test.each(['u8', '*P'])('custom format rejects an incompatible receiver type %s', (self) => {
  const source = `const std=@import("std");const P=struct{pub fn format(self:${self},w:*std.Io.Writer)void{_=self;_=w;}};pub fn main()void{std.debug.print("{f}",.{P{}});}`;
  expect(executeProgram('zig', source).kind).toBe('compileError');
});

test('custom format permits a const pointer receiver', () => {
  const source = `const std=@import("std");const P=struct{x:u8,pub fn format(self:*const P,w:*std.Io.Writer)std.Io.Writer.Error!void{try w.print("{}",.{self.x});}};pub fn main()void{std.debug.print("{f}",.{P{.x=3}});}`;
  expect(executeProgram('zig', source)).toMatchObject({ kind: 'executed', stderr: '3', uncaughtException: undefined });
});

test('priority queue comparator requires the declared context, element and Order types', () => {
  for (const compare of [
    'fn cmp(_:void,a:u8,b:u8)bool{return a<b;}',
    'fn cmp(_:void,a:u16,b:u16)std.math.Order{return std.math.order(a,b);}',
  ]) {
    const source = `const std=@import("std");${compare}pub fn main()void{const q:std.PriorityQueue(u8,void,cmp)=.empty;_=q;}`;
    expect(executeProgram('zig', source).kind).toBe('compileError');
  }
});

test.each(['std.mem.sort', 'std.sort.block', 'std.sort.isSorted'])(
  '%s requires a function value rather than a function pointer',
  (method) => {
    const source = `const std=@import("std");fn less(_:void,a:i32,b:i32)bool{return a<b;}pub fn main()void{var a=[_]i32{3,2,1};${method.endsWith('isSorted') ? '_=' : ''}${method}(i32,&a,{},&less);}`;
    expect(executeProgram('zig', source).kind).toBe('compileError');
  }
);

test('custom formatting requires a public format method', () => {
  const source = `const std=@import("std");const P=struct{fn format(_:P,w:*std.Io.Writer)std.Io.Writer.Error!void{try w.writeAll("x");}};pub fn main()void{std.debug.print("{f}",.{P{}});}`;
  expect(executeProgram('zig', source).kind).toBe('compileError');
});

test.each([
  'const n=if(get()) |_| @as(u8,3) else |_| unreachable;',
  'const n:u16=if(get()) |_| @as(u8,3) else |_| unreachable;',
  'const n=(if(get()) |_| @as(u8,2) else |_| unreachable)+1;',
  'const n=@as(u16,if(get()) |_| @as(u8,3) else |_| unreachable);',
])('constant result facts remain available after required effects: %s', (declaration) => {
  const source = `const std=@import("std");fn get()error{}!u8{std.debug.print("call|",.{});return 1;}pub fn main()void{${declaration}const a:[n]u8=@splat(7);std.debug.print("{any}",.{a});}`;
  expect(executeProgram('zig', source)).toMatchObject({
    kind: 'executed',
    stderr: 'call|{ 7, 7, 7 }',
    uncaughtException: undefined,
  });
});

test.each([
  ['3.5', '3'],
  ['-3.5', '-3'],
  ['-0.0', '0'],
])('intFromFloat converts %s to an exact comptime integer', (value, output) => {
  const source = `const std=@import("std");pub fn main()void{const x=@as(comptime_int,@intFromFloat(${value}));std.debug.print("{}",.{x});}`;
  expect(executeProgram('zig', source)).toMatchObject({
    kind: 'executed',
    stderr: output,
    uncaughtException: undefined,
  });
});

test.each(['std.math.inf(f64)', 'std.math.nan(f64)'])(
  'intFromFloat rejects nonfinite comptime integer input %s',
  (value) => {
    expect(
      executeProgram(
        'zig',
        `const std=@import("std");pub fn main()void{const x=@as(comptime_int,@intFromFloat(${value}));std.debug.print("{}",.{x});}`
      ).kind
    ).toBe('compileError');
  }
);

test('truncate distinguishes unbounded comptime integers from fixed-width wrapping', () => {
  const source = `const std=@import("std");pub fn main()void{const a:comptime_int=@truncate(400);const b:comptime_int=@truncate(-7);const c:u8=@truncate(300);std.debug.print("{} {} {}",.{a,b,c});}`;
  expect(executeProgram('zig', source)).toMatchObject({
    kind: 'executed',
    stderr: '400 -7 44',
    uncaughtException: undefined,
  });
});

test('floatCast preserves exact source values when targeting comptime_float', () => {
  const source = `const std=@import("std");pub fn main()void{const a:comptime_float=@floatCast(@as(f16,0.1));const b:comptime_float=@floatCast(@as(f64,1.5));const c:comptime_float=@floatCast(3.5);std.debug.print("{d} {d} {d}",.{a,b,c});}`;
  expect(executeProgram('zig', source)).toMatchObject({
    kind: 'executed',
    stderr: '0.0999755859375 1.5 3.5',
    uncaughtException: undefined,
  });
});

test.each([
  ['u8', '3', 'comptime_int', '@truncate'],
  ['u8', '3', 'comptime_float', '@floatFromInt'],
  ['f64', '3.5', 'comptime_float', '@floatCast'],
  ['f64', '3.5', 'comptime_int', '@intFromFloat'],
])('%s runtime values cannot supply %s casts to %s', (sourceType, value, target, builtin) => {
  const source = `const std=@import("std");pub fn main()void{var v:${sourceType}=${value};_=&v;const x:${target}=${builtin}(v);std.debug.print("{any}",.{x});}`;
  expect(executeProgram('zig', source).kind).toBe('compileError');
});

test('list constructors preserve exact lengths of zero-sized virtual capacity views', () => {
  const source = `const std=@import("std");pub fn main(init:std.process.Init)!void{var a:std.ArrayList(void)=.empty;try a.append(init.gpa,{});const b=std.ArrayList(void).initBuffer(a.allocatedSlice());const c=std.ArrayList(void).fromOwnedSlice(a.unusedCapacitySlice());std.debug.print("{} {} {}",.{b.capacity,c.capacity,c.items.len});}`;
  expect(executeProgram('zig', source)).toMatchObject({
    kind: 'executed',
    stderr: '18446744073709551615 18446744073709551614 18446744073709551614',
    uncaughtException: undefined,
  });
});

test.each([
  '',
  String.raw`\x7f\xbf`,
  String.raw`\x1f\x80\x80`,
  String.raw`\x7f\x80\x80\x80`,
  String.raw`\xf0\x90\x80\x80a`,
])('unicode decode panics on invalid sequence shape %s', (bytes) => {
  const source = `const std=@import("std");pub fn main()void{const c=std.unicode.utf8Decode("${bytes}") catch 0;std.debug.print("{}",.{c});}`;
  expect(executeProgram('zig', source)).toMatchObject({
    kind: 'executed',
    stderr: '',
    uncaughtException: expect.stringContaining('reached unreachable code'),
  });
});

test('unicode decode retains valid sequences and recoverable encoding errors', () => {
  const source = String.raw`const std=@import("std");pub fn main()void{std.debug.print("{}|",.{std.unicode.utf8Decode("\xc2\x80") catch 0});_=std.unicode.utf8Decode("\xc2x") catch |err|{std.debug.print("{s}|",.{@errorName(err)});};_=std.unicode.utf8Decode("\xc0\x80") catch |err|{std.debug.print("{s}",.{@errorName(err)});};}`;
  expect(executeProgram('zig', source)).toMatchObject({
    kind: 'executed',
    stderr: '128|Utf8ExpectedContinuation|Utf8OverlongEncoding',
    uncaughtException: undefined,
  });
});

test('width formatting does not add a positive sign to unbounded integer magnitudes', () => {
  const source = `const std=@import("std");pub fn main()void{std.debug.print("[{d:5}] [{d:5}] [{d:5}] [{d:5}] [{d:5}]",.{3,-3,18446744073709551616,123456789012345678901234567890,@as(i64,3)});}`;
  expect(executeProgram('zig', source)).toMatchObject({
    kind: 'executed',
    stderr: '[    3] [   -3] [18446744073709551616] [123456789012345678901234567890] [   +3]',
    uncaughtException: undefined,
  });
});

test.each(['next', 'peek', 'rest'])(
  'tokenizeSequence %s avoids repeated oversized delimiter copies and meters scanning',
  (method) => {
    const source = `const std=@import("std");pub fn main()void{var it=std.mem.tokenizeSequence(u8,"${'a'.repeat(100_000)}","${'b'.repeat(100_001)}");const token=it.${method}();std.debug.print("{}",.{${method === 'rest' ? 'token.len' : 'token.?.len'}});}`;
    expect(executeProgram('zig', source)).toMatchObject({
      kind: 'executed',
      stderr: '100000',
      uncaughtException: undefined,
    });
  }
);

test.each([
  ['i8', '-128', '128'],
  ['i64', '-9223372036854775808', '9223372036854775808'],
])('constant %s division overflow reports the mathematical result', (type, value, result) => {
  const source = `pub fn main()void{const x=@as(${type},${value})/(-1);_=x;}`;
  expect(executeProgram('zig', source)).toMatchObject({
    kind: 'compileError',
    diagnostics: [{ message: expect.stringContaining(result) }],
  });
});

test('constant results select control-flow branches without erasing condition effects', () => {
  const source = `const std=@import("std");fn get()error{}!u8{std.debug.print("c",.{});return 1;}pub fn main()void{if((if(get()) |_| @as(u8,3) else |_| unreachable)==3){std.debug.print("i",.{});}else{const bad:u8=300;_=bad;}switch(if(get()) |_| @as(u8,3) else |_| unreachable){3=>std.debug.print("s",.{}),else=>{const bad:u8=300;_=bad;}}while((if(get()) |_| @as(u8,3) else |_| unreachable)==4){const bad:u8=300;_=bad;}}`;
  expect(executeProgram('zig', source)).toMatchObject({
    kind: 'executed',
    stderr: 'cicsc',
    uncaughtException: undefined,
  });
});

test('indexed struct initialization preserves source order and defaults', () => {
  const source = `const std=@import("std");const S=struct{a:u8=9,b:u8,c:u8=7};pub fn main()void{var s:S=.{.b=2};s=.{.b=s.a,.a=4};const w:S=.{.b=3,.a=8,.c=6};std.debug.print("{} {} {}|{} {} {}",.{s.a,s.b,s.c,w.a,w.b,w.c});}`;
  expect(executeProgram('zig', source)).toMatchObject({
    kind: 'executed',
    stderr: '4 9 7|8 3 6',
    uncaughtException: undefined,
  });
});

test.each(['typed', 'store'])('large %s struct matching uses indexed field positions', (mode) => {
  const n = 3000;
  const fields = Array.from({ length: n }, (_, index) => `f${index}:u8`).join(',');
  const values = Array.from({ length: n }, (_, index) => `.f${n - 1 - index}=@as(u8,${index % 251})`).join(',');
  const statement = mode === 'typed' ? `const x=S{${values}};` : `var x:S=undefined;x=.{${values}};`;
  const source = `const std=@import("std");const S=struct{${fields}};pub fn main()void{${statement}std.debug.print("{} {}",.{x.f0,x.f${n - 1}});}`;
  expect(executeProgram('zig', source)).toMatchObject({
    kind: 'executed',
    stderr: `${(n - 1) % 251} 0`,
    uncaughtException: undefined,
  });
});

test('union switch captures use declared tag values rather than field positions', () => {
  const source = `const std=@import("std");const Tag=enum(u16){a=19,b=401,c=67};const U=union(Tag){a:u8,b:i16,c:u8};pub fn main()void{var u:U=.{.b=9};_=&u;switch(u){.a,.c=>|x|std.debug.print("{}",.{x}),.b=>|x|std.debug.print("{}:{}|",.{@TypeOf(x),x})}switch(u){inline else=>|x,tag|std.debug.print("{}:{s}",.{@TypeOf(x),@tagName(tag)})}}`;
  expect(executeProgram('zig', source)).toMatchObject({
    kind: 'executed',
    stderr: 'i16:9|i16:b',
    uncaughtException: undefined,
  });
});

test.each([
  'switch(u){.a=>|v|std.debug.print("{}",.{v}),.b=>|v|{_=v;const x:u8=300;_=x;},.c=>unreachable}',
  'switch(u){.a=>|v|std.debug.print("{}",.{v}),.b=>|v|std.debug.print("{s}",.{v}),.c=>unreachable}',
  'switch(u){inline .a,.b=>|v,tag|{_=tag;const b:[v]u8=@splat(0);std.debug.print("{}",.{b.len});},.c=>unreachable}',
  'switch(u){.b=>unreachable,inline else=>|v,tag|{_=tag;const b:[v]u8=@splat(0);std.debug.print("{}",.{b.len});}}',
  'const x:u8=switch(u){.a=>|v|v,.b=>|v|@as(u8,300)+v,.c=>unreachable};std.debug.print("{}",.{x});',
])('a known tagged-union switch analyzes the reachable specialization for %s', (body) => {
  const source = `const std=@import("std");const Tag=enum(u16){a=19,b=401,c=4};const U=union(Tag){a:u8,b:u8,c:f64};pub fn main()void{const u=U{.a=7};${body}}`;
  expect(executeProgram('zig', source)).toMatchObject({ kind: 'executed', stderr: '7', uncaughtException: undefined });
});

test('a labeled switch analyzes prongs reachable through continuation', () => {
  const source = `const U=union(enum){a:u8,b:u8};pub fn main()void{const u=U{.a=7};retry:switch(u){.a=>continue :retry .{.b=1},.b=>|v|{_=v;const bad:u8=300;_=bad;}}}`;
  expect(executeProgram('zig', source)).toMatchObject({ kind: 'compileError' });
});

test.each([
  ['u', '3 true'],
  ['blk:{std.debug.print("x",.{});break :blk u;}', 'x3 true'],
])('union pointer captures preserve the value, address and evaluation of %s', (operand, stderr) => {
  const body = 'const a:[p.*]u8=@splat(0);std.debug.print("{} {}",.{a.len,p==&u.a});';
  for (const prongs of [`.a=>|*p|{${body}},.b=>unreachable`, `.b=>unreachable,inline else=>|*p,tag|{_=tag;${body}}`]) {
    const source = `const std=@import("std");const U=union(enum){a:u8,b:u8};pub fn main()void{const u=U{.a=3};switch(${operand}){${prongs}}}`;
    expect(executeProgram('zig', source)).toMatchObject({ kind: 'executed', stderr, uncaughtException: undefined });
  }
});

test.each(['eql', 'replaceScalar'])('native %s scans charge every visited element', (method) => {
  const setup = method === 'eql' ? 'var b:[300000]u8=@splat(7);_=&b;' : '';
  const operation = method === 'eql' ? '_=std.mem.eql(u8,&a,&b);' : 'std.mem.replaceScalar(u8,&a,7,8);';
  const source = `const std=@import("std");pub fn main()void{var a:[300000]u8=@splat(7);_=&a;${setup}for(0..4) |_|{${operation}}}`;
  expect(executeProgram('zig', source)).toMatchObject({ kind: 'limitExceeded', limit: 'operations' });
});

test('memory equality retains the reference self-address shortcut except for floats', () => {
  const source = `const std=@import("std");pub fn main()void{const a:[300000]u8=@splat(7);for(0..4) |_|{_=std.mem.eql(u8,&a,&a);}var f=[_]f64{std.math.nan(f64)};_=&f;std.debug.print("{}",.{std.mem.eql(f64,&f,&f)});}`;
  expect(executeProgram('zig', source)).toMatchObject({
    kind: 'executed',
    stderr: 'false',
    uncaughtException: undefined,
  });
});

test.each(['eql', 'findDiff', 'indexOfDiff', 'order', 'lessThan'])(
  'memory %s charges reads from both operands',
  (method) => {
    const source = `const std=@import("std");pub fn main()void{var a:[128]u8=@splat(97);var b:[128]u8=@splat(97);_=&a;_=&b;_=std.mem.${method}(u8,&a,&b);}`;
    const program = compileSource(source);
    expect(() => runProgram(new Runtime(), program)).not.toThrow();
    const budget = new ExecutionBudget();
    budget.spend(LIMITS.maxOperations - 480);
    expect(() => runProgram(new Runtime(undefined, budget), program)).toThrow(
      expect.objectContaining({ limit: 'operations' })
    );
  }
);

test.each(['.{a,b}', '[_][128]u8{a,b}', 'S{.a=a,.b=b}'])(
  'aggregate initializers meter element copies for %s',
  (value) => {
    const source = `const S=struct{a:[128]u8,b:[128]u8};pub fn main()void{var a:[128]u8=@splat(1);var b:[128]u8=@splat(2);_=&a;_=&b;const x=${value};_=x;}`;
    const program = compileSource(source);
    expect(() => runProgram(new Runtime(), program)).not.toThrow();
    const budget = new ExecutionBudget();
    budget.spend(LIMITS.maxOperations - 600);
    expect(() => runProgram(new Runtime(undefined, budget), program)).toThrow(
      expect.objectContaining({ limit: 'operations' })
    );
  }
);

test.each([
  ['u8', '1', 200],
  ['P', '.{.n=1}', 400],
])('splat meters construction of runtime %s elements', (type, initial, remaining) => {
  const source = `const P=struct{n:u8};pub fn main()void{var x:${type}=${initial};_=&x;const a:[128]${type}=@splat(x);_=a;}`;
  const program = compileSource(source);
  expect(() => runProgram(new Runtime(), program)).not.toThrow();
  const budget = new ExecutionBudget();
  budget.spend(LIMITS.maxOperations - remaining);
  expect(() => runProgram(new Runtime(undefined, budget), program)).toThrow(
    expect.objectContaining({ limit: 'operations' })
  );
});

test.each([
  ['&a', 256],
  ['a[1..]', 255],
])('panic messages from %s share the operation budget', (value, length) => {
  const source = `pub fn main()void{var a:[256]u8=@splat(97);_=&a;@panic(${value});}`;
  const program = compileSource(source);
  expect(runProgram(new Runtime(), program).uncaughtException).toBe(`panic: ${'a'.repeat(length)}`);
  const budget = new ExecutionBudget();
  budget.spend(LIMITS.maxOperations - 600);
  expect(() => runProgram(new Runtime(undefined, budget), program)).toThrow(
    expect.objectContaining({ limit: 'operations' })
  );
});

test.each([
  ['f80', '-0x1.5555555555555554p-5461'],
  ['f128', '-0x1.aaaaaaaaaaaaaaaaaaaaaaaaaaaap-5461'],
])('an undefined %s uses its own Debug byte pattern', (type, stderr) => {
  const source = `const std=@import("std");pub fn main()void{var x:${type}=undefined;_=&x;std.debug.print("{x}",.{x});}`;
  expect(executeProgram('zig', source)).toMatchObject({ kind: 'executed', stderr, uncaughtException: undefined });
});

test.each(['1.' + '0'.repeat(10_001), '1' + '0'.repeat(10_001) + 'e-10001', '0.' + '0'.repeat(10_001) + '1e10002'])(
  'long decimal spellings retain their full magnitude (%#)',
  (spelling) => {
    const source = `const std=@import("std");pub fn main()void{std.debug.print("{d} {d}",.{@as(f128,${spelling}),std.fmt.parseFloat(f128,"${spelling}") catch 0});}`;
    expect(executeProgram('zig', source)).toMatchObject({
      kind: 'executed',
      stderr: '1 1',
      uncaughtException: undefined,
    });
  }
);

test('identifier byte identities survive lookup, tag names, fields, and formatting', () => {
  const source = String.raw`const std=@import("std");const E=enum{@"\xff",@"\u{fffd}",@"\xef\xbb\xbf",@"a\xffb"};const U=union(E){@"\xff":u8,@"\u{fffd}":u8,@"\xef\xbb\xbf":u8,@"a\xffb":u8};pub fn main()void{const a=std.meta.stringToEnum(E,"\xff").?;const b=std.meta.stringToEnum(E,"\u{fffd}").?;const u=@unionInit(U,"\xff",7);std.debug.print("{} {} {} {} {} {}",.{a!=b,std.mem.eql(u8,@tagName(a),"\xff"),std.mem.eql(u8,std.enums.tagName(E,a).?,"\xff"),std.meta.stringToEnum(E,"\xfe")==null,u.@"\xff",std.meta.stringToEnum(E,"a\xffb").?==E.@"a\xffb"});}`;
  expect(executeProgram('zig', source)).toMatchObject({
    kind: 'executed',
    stderr: 'true true true true 7 true',
    uncaughtException: undefined,
  });
});

test.each(['0xFE-1', '0xAE+1', '0x1E-2', '0xe-1', '0xBE+0xE'])(
  'hexadecimal e cannot be followed immediately by a sign: %s',
  (value) => {
    expect(executeProgram('zig', `pub fn main()void{const x=${value};_=x;}`)).toMatchObject({
      kind: 'compileError',
      diagnostics: [{ row: 0, message: expect.stringContaining('16進数の e の直後') }],
    });
  }
);

test('hexadecimal signs retain ordinary spaced and decimal-exponent expressions', () => {
  expect(
    executeProgram(
      'zig',
      'const std=@import("std");pub fn main()void{std.debug.print("{} {} {}",.{0xFE - 1,0x1e5+1,1e-3});}'
    )
  ).toMatchObject({ kind: 'executed', stderr: '253 486 0.001', uncaughtException: undefined });
});

test.each([
  ['shift', '(if(get()) |_| @as(u8,3) else |_| unreachable) << 1', 6],
  ['logical', 'if((if(get()) |_| true else |_| unreachable) and true) @as(u8,3) else @as(u8,4)', 3],
  ['switch', 'switch(if(get()) |_| @as(u8,3) else |_| unreachable){3=>@as(u8,3),else=>@as(u8,4)}', 3],
  ['unwrap', '(if(get()) |_| @as(?u8,3) else |_| unreachable).?', 3],
  ['orelse', '(if(get()) |_| @as(?u8,3) else |_| unreachable) orelse 4', 3],
  ['field', '(if(get()) |_| S{.x=3} else |_| unreachable).x', 3],
  ['index', '(if(get()) |_| [_]u8{3} else |_| unreachable)[0]', 3],
])('effectful constant results survive %s composition', (_name, expression, length) => {
  const source = `const std=@import("std");const S=struct{x:u8};fn get()error{}!u8{std.debug.print("call|",.{});return 1;}pub fn main()void{const n=${expression};const a:[n]u8=@splat(7);std.debug.print("{}",.{a.len});}`;
  expect(executeProgram('zig', source)).toMatchObject({
    kind: 'executed',
    stderr: `call|${length}`,
    uncaughtException: undefined,
  });
});

test.each(['error{}', 'error{E}'])(
  'a single returning branch retains its constant result through %s conditions',
  (errors) => {
    const source = `const std=@import("std");fn get()${errors}!u8{std.debug.print("c",.{});return 1;}pub fn main()void{const n=if(get()) |_| @as(u8,3) else |_| unreachable;const a:[n]u8=@splat(7);const d:comptime_int=@truncate(n);std.debug.print("{} {}",.{a.len,d});}`;
    expect(executeProgram('zig', source)).toMatchObject({
      kind: 'executed',
      stderr: 'c3 3',
      uncaughtException: undefined,
    });
  }
);

test('constant branch facts preserve short-circuit effects', () => {
  const source = `const std=@import("std");fn get()error{E}!u8{std.debug.print("c",.{});return 1;}fn yes()bool{std.debug.print("y",.{});return true;}pub fn main()void{const n=if(get()) |_| @as(u8,3) else |_| unreachable;const a:[n]u8=@splat(7);const b=(if(get()) |_| false else |_| unreachable) and yes();const c=(if(get()) |_| true else |_| unreachable) or yes();std.debug.print("{} {} {}",.{a.len,b,c});}`;
  expect(executeProgram('zig', source)).toMatchObject({
    kind: 'executed',
    stderr: 'ccc3 false true',
    uncaughtException: undefined,
  });
});

test('reached short-circuit operands can update compile-time variables after runtime effects', () => {
  const source = `const std = @import("std");
  pub fn main() void {
    comptime var c: u8 = 0;
    var n: u8 = 0;
    const a = (blk: { n += 1; break :blk true; }) and blk: { c += 1; break :blk false; };
    const b = (blk: { n += 1; break :blk false; }) or blk: { c += 2; break :blk true; };
    std.debug.print("{d} {d} {} {}", .{n, c, a, b});
  }`;
  expect(executeProgram('zig', source)).toMatchObject({ kind: 'executed', stderr: '2 3 false true' });
});

test('runtime tuple conditionals merge error sets throughout their payloads', () => {
  const source = `const std = @import("std");
  fn show(flag: bool) void {
    const value = if (flag)
      .{error.A, .{@as(?error{A}, error.A)}}
    else
      .{error.B, .{@as(?error{B}, error.B)}};
    std.debug.print("{any}\\n", .{value});
  }
  pub fn main() void {
    show(true);
    show(false);
  }`;
  expect(executeProgram('zig', source)).toMatchObject({
    kind: 'executed',
    stderr: '.{ error.A, .{ error.A } }\n.{ error.B, .{ error.B } }\n',
  });
});

test('orelse preserves effects before a statically selected operand', () => {
  const source = `const std = @import("std");
  pub fn main() void {
    var count: u8 = 0;
    const absent = (blk: { count += 1; break :blk @as(?u8, null); }) orelse false;
    const present = (blk: { count += 1; break :blk @as(?u8, 7); }) orelse @compileError("unreachable fallback");
    std.debug.print("{d} {} {d}", .{count, absent, present});
  }`;
  expect(executeProgram('zig', source)).toMatchObject({ kind: 'executed', stderr: '2 false 7' });
});

test.each(['const u:T=t;_=u;', 'f(t);', 'const u=g();_=u;'])(
  'stored anonymous structs do not coerce to named structs: %s',
  (statement) => {
    const source = `const T=struct{a:i32,b:f32};fn f(t:T)void{_=t;}fn g()T{const t=.{.a=1,.b=2};return t;}pub fn main()void{const t=.{.a=@as(i32,1),.b=@as(f32,2)};_=t;${statement}}`;
    expect(executeProgram('zig', source)).toMatchObject({ kind: 'compileError' });
  }
);

test('struct literals retain result locations while stored tuples coerce to arrays', () => {
  const source = `const std=@import("std");const T=struct{a:i32,b:f32};fn f(t:T)void{std.debug.print("{} {d}|",.{t.a,t.b});}pub fn main()void{f(.{.a=1,.b=2});const tuple=.{@as(u8,3),@as(u8,4)};const array:[2]u8=tuple;std.debug.print("{any}",.{array});}`;
  expect(executeProgram('zig', source)).toMatchObject({
    kind: 'executed',
    stderr: '1 2|{ 3, 4 }',
    uncaughtException: undefined,
  });
});

test('numeric reads in compile-time functions can index arrays and determine types', () => {
  const source = `const std = @import("std");
fn choose() u8 {
    comptime var index = 0;
    index += 1;
    const values = [_]u8{2, 4};
    return values[index];
}
fn Shape() type {
    comptime var length: u16 = 2;
    length += 1;
    const small: u8 = length;
    return [small]u8;
}
fn half() f32 {
    comptime var value = 3;
    value += 1;
    const exact: comptime_float = value;
    const result: f32 = exact;
    return result / 2;
}
const selected = choose();
const fraction = half();
pub fn main() void {
    std.debug.print("{d} {d} {d} {d}", .{selected, comptime choose(), @typeInfo(Shape()).array.len, fraction});
}`;
  expect(executeProgram('zig', source)).toMatchObject({ kind: 'executed', stderr: '4 4 3 2' });
});

test.each([
  ['@floatCast', 'f32', 'f32'],
  ['@floatFromInt', 'u8', 'f32'],
  ['@enumFromInt', 'u8', 'E'],
  ['@intFromBool', 'bool', 'u8'],
  ['@constCast', '*const u8', '*u8'],
])('%s propagates a terminal operand without converting it', (builtin, payload, result) => {
  const source = `const std = @import("std");
const E = enum(u8) { first };
fn convert() error{Missing}!${result} {
    const input: error{Missing}!${payload} = error.Missing;
    return ${builtin}(try input);
}
pub fn main() void {
    _ = convert() catch |err| { std.debug.print("{s}", .{@errorName(err)}); return; };
}`;
  expect(executeProgram('zig', source)).toMatchObject({ kind: 'executed', stderr: 'Missing' });
});

test.each([
  ['f32', '@sqrt(try missing)', 'Missing'],
  ['u8', '~(try missing)', 'Missing'],
  ['u8', '(try missing) + first()', 'Missing'],
  ['u8', 'first() * (try missing)', 'first|Missing'],
  ['u8', '@max(first(), try missing, 7)', 'first|Missing'],
])('arithmetic preserves evaluation order when a known error propagates (%s, %s)', (type, operation, stderr) => {
  const source = `const std = @import("std");
fn first() u8 { std.debug.print("first|", .{}); return 7; }
fn evaluate() error{Missing}!${type} {
    const missing: error{Missing}!${type} = error.Missing;
    return ${operation};
}
pub fn main() void {
    _ = evaluate() catch |err| { std.debug.print("{s}", .{@errorName(err)}); return; };
}`;
  expect(executeProgram('zig', source)).toMatchObject({ kind: 'executed', stderr });
});

test('known floats coerce exactly to narrower floats and integral destinations', () => {
  const source = `const std=@import("std");const k:f64=0.25;fn f(x:f32)f32{return x;}pub fn main()void{const a:f64=0.5;const b:f32=a;const c:f64=3;const d:i32=c;var x:f16=k;x+=1;std.debug.print("{d} {d} {} {d} {d}",.{b,f(a),d,x,@as(f32,@as(f128,0.125))});}`;
  expect(executeProgram('zig', source)).toMatchObject({
    kind: 'executed',
    stderr: '0.5 0.5 3 1.25 0.125',
    uncaughtException: undefined,
  });
});

test.each([
  ['f64', '0.1', 'f32'],
  ['f64', '2.5', 'i32'],
  ['f64', '3e10', 'i32'],
  ['f64', '65520', 'f16'],
  ['f64', '1e300', 'f32'],
])('known %s value %s cannot coerce inexactly to %s', (from, value, to) => {
  expect(executeProgram('zig', `pub fn main()void{const a:${from}=${value};const b:${to}=a;_=b;}`)).toMatchObject({
    kind: 'compileError',
  });
});

test.each(['if(get()) @as(u8,3) else @as(u8,3)', 'switch(get()){true=>@as(u8,3),false=>@as(u8,3)}'])(
  'equal runtime branches do not acquire a compile-time result: %s',
  (expression) => {
    const source = `fn get()bool{return true;}pub fn main()void{const n=${expression};const a:[n]u8=@splat(7);_=a;}`;
    expect(executeProgram('zig', source)).toMatchObject({ kind: 'compileError' });
  }
);

test.each(['allocatedSlice', 'unusedCapacitySlice'])(
  'virtual %s lengths survive fixed-buffer storage and meta equality',
  (method) => {
    const source = `const std=@import("std");pub fn main(init:std.process.Init)!void{var a:std.ArrayList(void)=.empty;try a.append(init.gpa,{});var bytes:[128]u8=undefined;var f=std.heap.FixedBufferAllocator.init(&bytes);const p=try f.allocator().create([]void);const view=a.${method}();p.*=view;std.debug.print("{} {} {} {}",.{view.len,p.*.len,std.meta.eql(view,p.*),std.meta.eql(a.allocatedSlice(),a.unusedCapacitySlice())});}`;
    const length = method === 'allocatedSlice' ? '18446744073709551615' : '18446744073709551614';
    expect(executeProgram('zig', source)).toMatchObject({
      kind: 'executed',
      stderr: `${length} ${length} true false`,
      uncaughtException: undefined,
    });
  }
);

test.each([
  'std.math.cbrt(8.0)',
  'std.math.atan2(1.0,2.0)',
  'std.math.isFinite(1.0)',
  'std.math.copysign(1.0,-2.0)',
  'std.math.ldexp(1.0,3)',
  'std.math.cbrt(@as(f16,8))',
  'std.math.hypot(3,4)',
])('math operand domains reject unsupported calls: %s', (call) => {
  expect(executeProgram('zig', `const std=@import("std");pub fn main()void{const x=${call};_=x;}`)).toMatchObject({
    kind: 'compileError',
  });
});

test('a destination float type does not specialize an anytype math argument', () => {
  expect(
    executeProgram('zig', 'const std=@import("std");pub fn main()void{const x:f64=std.math.cbrt(8.0);_=x;}')
  ).toMatchObject({ kind: 'compileError' });
});

test('math domains retain explicit float widths, comptime hypot, and numeric predicates', () => {
  const source = `const std=@import("std");pub fn main()void{var i:i64=-7;_=&i;std.debug.print("{d} {d} {d} {} {} {} {d}",.{std.math.cbrt(@as(f32,8)),std.math.hypot(3.0,4.0),std.math.asin(@as(f80,0)),std.math.isFinite(@as(f16,1)),std.math.signbit(i),std.math.isNan(i),std.math.copysign(@as(f16,1),-1)});}`;
  expect(executeProgram('zig', source)).toMatchObject({
    kind: 'executed',
    stderr: '2 5 0 true true false -1',
    uncaughtException: undefined,
  });
});

test.each([
  ['unbounded value', '(if(get()) |_| 3 else |_| unreachable)<<1', 6],
  ['unbounded amount', '1<<(if(get()) |_| 2 else |_| unreachable)', 4],
  ['union payload', '(if(get()) |_| U{.x=3} else |_| unreachable).x', 3],
  ['constant pointer', '(if(get()) |_| &value else |_| unreachable).*', 3],
  ['readonly slice', '(if(get()) |_| @as([]const u8,&[_]u8{3}) else |_| unreachable)[0]', 3],
  ['slice view', '((if(get()) |_| [_]u8{3,4} else |_| unreachable)[0..1])[0]', 3],
  ['concatenation', '((if(get()) |_| [_]u8{3} else |_| unreachable) ++ [_]u8{4})[0]', 3],
  ['signed division', '(if(get()) |_| @as(i32,6) else |_| unreachable) / 2', 3],
  ['temporary address', '(&(if(get()) |_| @as(u8,3) else |_| unreachable)).*', 3],
])('effectful facts survive %s without running effects at compilation', (_name, expression, length) => {
  const source = `const std=@import("std");const value:u8=3;const U=union(enum){x:u8,y:void};fn get()error{}!u8{std.debug.print("call|",.{});return 1;}pub fn main()void{const n=${expression};const a:[n]u8=@splat(7);std.debug.print("{}",.{a.len});}`;
  expect(executeProgram('zig', source)).toMatchObject({
    kind: 'executed',
    stderr: `call|${length}`,
    uncaughtException: undefined,
  });
});

test.each([
  '(if(get()) |_| @as(*const u8,&value) else |_| unreachable).*',
  '(if(get()) |_| @as([]const u8,&values) else |_| unreachable)[0]',
])('readonly views of mutable backing do not acquire load facts: %s', (expression) => {
  const source = `const std=@import("std");var value:u8=3;var values=[_]u8{3};fn get()error{}!u8{std.debug.print("call|",.{});value=9;values[0]=9;return 1;}pub fn main()void{const n=${expression};std.debug.print("{}",.{n});}`;
  expect(executeProgram('zig', source)).toMatchObject({
    kind: 'executed',
    stderr: 'call|9',
    uncaughtException: undefined,
  });
  const requiringFact = source.replace('std.debug.print("{}",.{n});', 'const a:[n]u8=@splat(7);_=a;');
  expect(executeProgram('zig', requiringFact)).toMatchObject({ kind: 'compileError' });
});

test.each([
  ['void', '{}'],
  ['struct{}', '.{ }'],
  ['u0', '0'],
])('virtual lists of %s retain exact lengths through removal and shrinking', (type, value) => {
  const source = `const std=@import("std");const T=${type};const M=std.math.maxInt(usize);pub fn main(init:std.process.Init)!void{var a:std.ArrayList(T)=.empty;try a.append(init.gpa,${value});var b=std.ArrayList(T).fromOwnedSlice(a.unusedCapacitySlice());_=b.pop();_=b.swapRemove(0);_=b.orderedRemove(M-4);b.orderedRemoveMany(&[_]usize{0,0,1});std.debug.print("{}|",.{b.items.len});b.shrinkRetainingCapacity(M-10);b.shrinkAndFree(init.gpa,M-11);std.debug.print("{} {}",.{b.items.len,b.capacity});}`;
  expect(executeProgram('zig', source)).toMatchObject({
    kind: 'executed',
    stderr: '18446744073709551609|18446744073709551604 18446744073709551614',
    uncaughtException: undefined,
  });
});

test('virtual list growth preserves usize overflow and bounded append behavior', () => {
  const source = `const std=@import("std");const M=std.math.maxInt(usize);pub fn main(init:std.process.Init)!void{var a:std.ArrayList(void)=.empty;try a.append(init.gpa,{});var b=std.ArrayList(void).fromOwnedSlice(a.unusedCapacitySlice());_=b.pop();try b.appendNTimes(init.gpa,{},1);try b.insertSlice(init.gpa,1,a.items);b.appendNTimes(init.gpa,{},2) catch |e| std.debug.print("{s}|",.{@errorName(e)});b.ensureUnusedCapacity(init.gpa,1) catch |e| std.debug.print("{s}|",.{@errorName(e)});try b.resize(init.gpa,M-4);const s=try b.addManyAsSlice(init.gpa,2);try b.appendBounded({});std.debug.print("{} {} {}",.{b.items.len,b.capacity,s.len});}`;
  expect(executeProgram('zig', source)).toMatchObject({
    kind: 'executed',
    stderr: 'OutOfMemory|OutOfMemory|18446744073709551614 18446744073709551615 2',
    uncaughtException: undefined,
  });
});

test('virtual list replacement, cloning, and ownership transfer preserve metadata', () => {
  const source = `const std=@import("std");const M=std.math.maxInt(usize);pub fn main(init:std.process.Init)!void{var a:std.ArrayList(void)=.empty;try a.append(init.gpa,{});var b=std.ArrayList(void).fromOwnedSlice(a.unusedCapacitySlice());try b.replaceRange(init.gpa,0,M-2,a.items);std.debug.print("{}|",.{b.items.len});b.expandToCapacity();var c=try b.clone(init.gpa);const owned=try c.toOwnedSlice(init.gpa);std.debug.print("{} {} {} {}",.{b.items.len,owned.len,c.items.len,c.capacity});}`;
  expect(executeProgram('zig', source)).toMatchObject({
    kind: 'executed',
    stderr: '2|18446744073709551614 18446744073709551614 0 0',
    uncaughtException: undefined,
  });
});

test('formatting a virtual zero-sized list obeys the output budget', () => {
  const source = `const std=@import("std");pub fn main(init:std.process.Init)!void{var l:std.ArrayList(void)=.empty;try l.appendNTimes(init.gpa,{},1000000000);std.debug.print("{any}",.{l.items});}`;
  expect(executeProgram('zig', source)).toMatchObject({ kind: 'limitExceeded', limit: 'output' });
});

test.each(['parseInt', 'parseUnsigned'])('native %s digit visits share the work budget', (method) => {
  const source = `const std=@import("std");pub fn main()void{const a:[300000]u8=@splat(48);for(0..4)|_|{_=std.fmt.${method}(u8,&a,10) catch 0;}}`;
  expect(executeProgram('zig', source)).toMatchObject({ kind: 'limitExceeded', limit: 'operations' });
});

test('integer parsing rejects early without copying an unvisited suffix', () => {
  const source = `const std=@import("std");pub fn main()void{var a:[300000]u8=@splat(48);a[0]=33;for(0..4)|_|{_=std.fmt.parseInt(u8,&a,10) catch 0;}std.debug.print("ok",.{});}`;
  expect(executeProgram('zig', source)).toMatchObject({ kind: 'executed', stderr: 'ok', uncaughtException: undefined });
});

test.each(['upperString', 'lowerString'])('native ASCII %s visits share the work budget', (method) => {
  const source = `const std=@import("std");pub fn main()void{var a:[300000]u8=@splat(97);for(0..4)|_|{_=std.ascii.${method}(&a,&a);}}`;
  expect(executeProgram('zig', source)).toMatchObject({ kind: 'limitExceeded', limit: 'operations' });
});

test('parseUnsigned supports signed targets while retaining range and sign errors', () => {
  const source = `const std=@import("std");pub fn main()!void{std.debug.print("{} {}|",.{try std.fmt.parseUnsigned(i32,"42",10),try std.fmt.parseUnsigned(i8,"7_f",16)});for([_] []const u8{"128","+1","-1"})|text|{_=std.fmt.parseUnsigned(i8,text,10) catch |e|{std.debug.print("{s}|",.{@errorName(e)});continue;};}}`;
  expect(executeProgram('zig', source)).toMatchObject({
    kind: 'executed',
    stderr: '42 127|Overflow|InvalidCharacter|InvalidCharacter|',
    uncaughtException: undefined,
  });
});

test('digitToChar accepts a runtime case and panics outside the digit range', () => {
  const source = `const std=@import("std");pub fn main()void{var c:std.fmt.Case=.lower;std.debug.print("{c}",.{std.fmt.digitToChar(10,c)});c=.upper;std.debug.print("{c}",.{std.fmt.digitToChar(35,c)});var n:u8=36;_=&n;_=std.fmt.digitToChar(n,c);}`;
  expect(executeProgram('zig', source)).toMatchObject({
    kind: 'executed',
    stderr: 'aZ',
    uncaughtException: 'panic: reached unreachable code',
  });
});

test('Writer.buffered rejects extra arguments', () => {
  const source = `const std=@import("std");pub fn main()void{var b:[8]u8=undefined;const w=std.Io.Writer.fixed(&b);_=w.buffered(1);}`;
  expect(executeProgram('zig', source)).toMatchObject({ kind: 'compileError' });
});

test.each(['splatByteAll(65,200)', 'splatBytesAll("ab",100)'])(
  'allocating Writer.%s grows and retains prefixes on allocation failure',
  (operation) => {
    const declaration = `const std=@import("std");const P=struct{pub fn format(_:P,w:*std.Io.Writer)std.Io.Writer.Error!void{try w.writeByte(120);try w.${operation};}};`;
    const success = `${declaration}pub fn main(init:std.process.Init)!void{const g=init.gpa;var l:std.ArrayList(u8)=.empty;defer l.deinit(g);try l.print(g,"{f}",.{P{}});std.debug.print("ok {} {}",.{l.items.len,l.capacity});}`;
    expect(executeProgram('zig', success)).toMatchObject({
      kind: 'executed',
      stderr: 'ok 201 431',
      uncaughtException: undefined,
    });
    const failure = `${declaration}pub fn main()!void{var bytes:[200]u8=undefined;var f=std.heap.FixedBufferAllocator.init(&bytes);const g=f.allocator();var l:std.ArrayList(u8)=.empty;defer l.deinit(g);l.print(g,"{f}",.{P{}}) catch |e|{std.debug.print("{s}|{} {} {s}",.{@errorName(e),l.items.len,l.capacity,l.items});return;};}`;
    expect(executeProgram('zig', failure)).toMatchObject({
      kind: 'executed',
      stderr: 'OutOfMemory|1 132 x',
      uncaughtException: undefined,
    });
  }
);

test.each([
  'const value:u8=3;const n=(&(if(get()) |_| value else |_| unreachable)).*;',
  'const values=[_]u8{3,4};const n=(if(get()) |_| values else |_| unreachable)[0..1][0];',
])('address and slice composition retain effects around named constants: %s', (statement) => {
  const source = `const std=@import("std");fn get()error{}!u8{std.debug.print("c",.{});return 1;}pub fn main()void{${statement}std.debug.print("{}",.{n});}`;
  expect(executeProgram('zig', source)).toMatchObject({ kind: 'executed', stderr: 'c3', uncaughtException: undefined });
});

test.each([
  '0x1' + '0'.repeat(250_001),
  '0o1' + '0'.repeat(333_334),
  '1' + '0'.repeat(301_030),
  '0b1' + '0'.repeat(1_000_004),
])('oversized integer literal storage is bounded before conversion (%#)', (literal) => {
  expect(executeProgram('zig', `pub fn main()void{const x=${literal};_=x;}`)).toMatchObject({ kind: 'limitExceeded' });
});

test('integer magnitude checks retain boundary values and insignificant leading zeros', () => {
  const boundary = '0x8' + '0'.repeat(249_999);
  expect(executeProgram('zig', `pub fn main()void{const x=${boundary};_=x;}`)).toMatchObject({
    kind: 'executed',
    uncaughtException: undefined,
  });
  expect(
    executeProgram(
      'zig',
      `const std=@import("std");pub fn main()void{std.debug.print("{}",.{0x${'0'.repeat(10_000)}1});}`
    )
  ).toMatchObject({ kind: 'executed', stderr: '1', uncaughtException: undefined });
});

test.each([
  '[_]u8{1} ++ [_]comptime_int{300}',
  '[_]comptime_int{300} ++ [_]u8{1}',
  '[_]u8{1} ++ [_]comptime_int{2}',
  '[_]comptime_int{2} ++ [_]u8{1}',
])('concatenation requires matching element types: %s', (expression) => {
  expect(executeProgram('zig', `pub fn main()void{const x=${expression};_=x;}`)).toMatchObject({
    kind: 'compileError',
  });
});

test('quoted field names and constant values have unambiguous structural identities', () => {
  const source = String.raw`const std=@import("std");pub fn main()void{const a=.{.@"a:1,b"=@as(u8,1)};const b=.{.a=@as(u8,2),.b=@as(u8,3)};const c=.{.@"x=ErrorValue.a,b"=error.@"a,b"};const d=.{.x=error.a,.b=error.b};std.debug.print("{} {} {s} {s}",.{a.@"a:1,b",b.b,@errorName(c.@"x=ErrorValue.a,b"),@errorName(d.b)});}`;
  expect(executeProgram('zig', source)).toMatchObject({
    kind: 'executed',
    stderr: '1 3 a,b b',
    uncaughtException: undefined,
  });
});

test.each(['@memset', '@memcpy', '@memmove'])('%s meters actual nonzero-element work', (method) => {
  const setup = method === '@memset' ? '' : 'var b:[300000]u8=@splat(1);_=&b;';
  const second = method === '@memset' ? '0' : '&b';
  const source = `pub fn main()void{var a:[300000]u8=@splat(0);${setup}for(0..4)|_|{${method}(&a,${second});}}`;
  expect(executeProgram('zig', source)).toMatchObject({ kind: 'limitExceeded', limit: 'operations' });
});

test('zero-sized memory builtins evaluate operands without materializing or scanning storage', () => {
  const source = `const std=@import("std");fn value()void{std.debug.print("v",.{});}fn view(items:[]void)[]void{std.debug.print("s",.{});return items;}pub fn main(init:std.process.Init)!void{var a:std.ArrayList(void)=.empty;try a.appendNTimes(init.gpa,{},1000000000);@memset(view(a.items),value());@memcpy(view(a.items),view(a.items));@memmove(view(a.items),view(a.items));std.debug.print("{}",.{a.items.len});}`;
  expect(executeProgram('zig', source)).toMatchObject({
    kind: 'executed',
    stderr: 'svssss1000000000',
    uncaughtException: undefined,
  });
});

test.each(['@memcpy', '@memmove'])('%s checks exact virtual lengths before zero-sized elision', (method) => {
  const source = `const std=@import("std");pub fn main(init:std.process.Init)!void{var a:std.ArrayList(void)=.empty;try a.append(init.gpa,{});${method}(a.allocatedSlice(),a.unusedCapacitySlice());}`;
  expect(executeProgram('zig', source)).toMatchObject({
    kind: 'executed',
    uncaughtException: 'panic: source and destination arguments have non-equal lengths',
  });
});

test('tuple type names render typed scalar constants rather than host objects', () => {
  const source = `const std=@import("std");pub fn main()void{const t=.{1.5,error.Bad,@as(f128,1.5),true,null,@as(?u8,3),@as(?u8,null),@as(u8,9),u8,{},undefined};std.debug.print("{}",.{@TypeOf(t)});}`;
  expect(executeProgram('zig', source)).toMatchObject({
    kind: 'executed',
    stderr:
      'struct { comptime comptime_float = 1.5, comptime error{Bad} = error.Bad, comptime f128 = 1.5, comptime bool = true, comptime @TypeOf(null) = null, comptime ?u8 = 3, comptime ?u8 = null, comptime u8 = 9, comptime type = u8, comptime void = {}, comptime @TypeOf(undefined) = undefined }',
    uncaughtException: undefined,
  });
});

test('tuple type names render byte strings, arrays, slices, and quoted identifiers', () => {
  const source = String.raw`const std=@import("std");pub fn main()void{const t=.{"日本",[_]u8{1,2},[_]u16{1,2},@as([]const u8,"ab"),error.@"a,b"};std.debug.print("{}",.{@TypeOf(t)});}`;
  expect(executeProgram('zig', source)).toMatchObject({
    kind: 'executed',
    stderr: String.raw`struct { comptime *const [6:0]u8 = "日本", comptime [2]u8 = "\x01\x02".*, comptime [2]u16 = .{ 1, 2 }, comptime []const u8 = "ab"[0..2], comptime error{a,b} = error.a,b }`,
    uncaughtException: undefined,
  });
});

test('tuple type identity includes structured constant values and undefined presence', () => {
  const source = `const std=@import("std");pub fn main()void{const a=.{[_]u8{1,2},undefined};const b=.{[_]u8{1,2},undefined};const c=.{[_]u8{1,3},undefined};std.debug.print("{} {}",.{@TypeOf(a)==@TypeOf(b),@TypeOf(a)==@TypeOf(c)});}`;
  expect(executeProgram('zig', source)).toMatchObject({
    kind: 'executed',
    stderr: 'true false',
    uncaughtException: undefined,
  });
});

test('source identifiers can name prototype-like locals and methods', () => {
  const source = `const std=@import("std");
const S=struct{x:i32,fn toString(self:S)i32{return self.x;}};
pub fn main()void{const constructor:i32=5;const valueOf:i32=7;const __proto__:i32=9;const s=S{.x=3};std.debug.print("{} {} {} {}",.{s.toString(),constructor,valueOf,__proto__});}`;
  expect(executeProgram('zig', source)).toMatchObject({
    kind: 'executed',
    stderr: '3 5 7 9',
    uncaughtException: undefined,
  });
});

test.each(['toString', 'valueOf', 'constructor', '__proto__', 'hasOwnProperty'])(
  'prototype-like names require declarations and valid format specifiers: %s',
  (name) => {
    for (const body of [`const x=${name};_=x;`, `const x:${name}=1;_=x;`, `std.debug.print("{${name}}",.{1});`]) {
      expect(executeProgram('zig', `const std=@import("std");pub fn main()void{${body}}`)).toMatchObject({
        kind: 'compileError',
      });
    }
  }
);

test.each([
  'var q:*i32=undefined;_=&q;q.*+=1;',
  'var p:?*i32=undefined;_=&p;std.debug.print("{}",.{p.?.*});',
  'var a:[3]*i32=undefined;_=&a;_=a[1].*;',
  'var s:[]i32=undefined;_=&s;s[0]=1;',
  'var f:*const fn()void=undefined;_=&f;f();',
  'var f:*const fn()void=undefined;_=&f;f.*();',
  'var p:*struct{x:i32}=undefined;_=&p;p.x=2;',
])('undefined runtime memory faults without running defers: %s', (body) => {
  const source = `const std=@import("std");pub fn main()void{defer std.debug.print("deferred",.{});${body}}`;
  expect(executeProgram('zig', source)).toMatchObject({
    kind: 'executed',
    stderr: '',
    uncaughtException: 'Segmentation fault',
  });
});

test('undefined memory cannot transfer writes between executions', () => {
  for (const body of ['_=q.*;', 'q.*=3;', '_=q.*;']) {
    expect(executeProgram('zig', `pub fn main()void{var q:*i32=undefined;_=&q;${body}}`)).toMatchObject({
      kind: 'executed',
      uncaughtException: 'Segmentation fault',
    });
  }
  expect(executeProgram('zig', 'pub fn main()void{var n:i32=1;const p=&n;p.*+=1;}')).toMatchObject({
    kind: 'executed',
    uncaughtException: undefined,
  });
});

test.each([
  'const p:*const i32=undefined;_=p.*;',
  'const s:[]void=undefined;_=s[0];',
  'const f:*const fn()void=undefined;f();',
  'const p:*[0]u8=undefined;@memcpy(p,p);',
])('known undefined memory use is a compile error: %s', (body) => {
  expect(executeProgram('zig', `pub fn main()void{${body}}`)).toMatchObject({ kind: 'compileError' });
});

test('undefined pointers retain metadata and permit operations with no memory access', () => {
  const source = `const std=@import("std");pub fn main()void{
const p:*void=undefined;_=p.*;p.*={};
const a:*[2]void=undefined;_=a[0];
var b:*[2]u8=undefined;_=&b;const view=b[0..];
var s:[]u8=undefined;_=&s;
const z:[]void=undefined;@memset(z,{});
var empty:*[0]u8=undefined;_=&empty;@memcpy(empty,empty);
std.debug.print("{} {} {}",.{view.len,s.len,empty[0..].len});}`;
  expect(executeProgram('zig', source)).toMatchObject({
    kind: 'executed',
    stderr: '2 12297829382473034410 0',
    uncaughtException: undefined,
  });
});

test.each(['log2', 'log10'])('%s checks required comptime results inside runtime branches', (name) => {
  const source = `const std=@import("std");pub fn main()void{var flag=false;_=&flag;if(flag){_=std.math.${name}(0);}std.debug.print("ok",.{});}`;
  expect(executeProgram('zig', source)).toMatchObject({
    kind: 'compileError',
    diagnostics: [{ message: expect.stringContaining('コンパイルのときの計算が失敗しました') }],
  });
  const typedSource = `const std=@import("std");pub fn main()void{var x:u8=0;_=&x;_=std.math.${name}(x);}`;
  expect(executeProgram('zig', typedSource)).toMatchObject({
    kind: 'executed',
    uncaughtException: 'panic: reached unreachable code',
  });
});

test.each(['log2', 'log10'])('large comptime integer %s is bounded without repeated division', (name) => {
  const source = `const std=@import("std");pub fn main()void{const n=std.math.${name}(0x${'f'.repeat(250_000)});_=n;}`;
  expect(executeProgram('zig', source)).toMatchObject({ kind: 'limitExceeded', limit: 'operations' });
});

test.each([
  'std.mem.findDiff(u8,&a,&a)',
  'std.mem.indexOfDiff(u8,&a,&a)',
  'std.mem.findMinMax(u8,&a)',
  'std.mem.indexOfMinMax(u8,&a)',
  'try std.unicode.utf8CountCodepoints(&a)',
  'std.unicode.utf8ValidateSlice(&a)',
  'try std.unicode.Utf8View.init(&a)',
])('native scans share the operation budget: %s', (call) => {
  const source = `const std=@import("std");pub fn main()!void{const a:[300000]u8=@splat('a');for(0..4)|_|{_=${call};}}`;
  expect(executeProgram('zig', source)).toMatchObject({ kind: 'limitExceeded', limit: 'operations' });
});

test('random byte generation and stores share the operation budget', () => {
  const source = `const std=@import("std");pub fn main()void{var a:[300000]u8=undefined;var p=std.Random.DefaultPrng.init(1);for(0..4)|_|{p.random().bytes(&a);}}`;
  expect(executeProgram('zig', source)).toMatchObject({ kind: 'limitExceeded', limit: 'operations' });
});

test.each([
  [9, '11248385728467113498 7668670033295519312|8552596455757867860'],
  [32, '295533844432769175 15310123613228853899|18016174260457637409'],
])('random byte generation writes %s aliased bytes before advancing again', (length, stderr) => {
  const source = `const std=@import("std");const U=extern union{a:*[4]u64,b:*[32]u8};pub fn main()void{var p=std.Random.DefaultPrng.init(1);const u=U{.a=&p.s};p.random().bytes(u.b[0..${length}]);std.debug.print("{} {}|",.{p.s[0],p.s[1]});std.debug.print("{}",.{p.next()});}`;
  expect(executeProgram('zig', source)).toMatchObject({ kind: 'executed', stderr, uncaughtException: undefined });
});

test.each(['order(true,false)', 'compare(true,.eq,false)', 'order(.a,.b)', 'compare("a",.lt,"b")'])(
  'native mathematical comparisons reject nonnumeric operands: %s',
  (call) => {
    expect(executeProgram('zig', `const std=@import("std");pub fn main()void{_=std.math.${call};}`)).toMatchObject({
      kind: 'compileError',
    });
  }
);

test('mathematical comparisons preserve mixed integer values and floating peer coercions', () => {
  const source = `const std=@import("std");pub fn main()void{std.debug.print("{} {} {} {}",.{std.math.order(@as(i8,-1),@as(u8,255)),std.math.compare(@as(u8,255),.gt,@as(i8,-1)),std.math.order(1,@as(f32,1.5)),std.math.compare(@as(f64,2),.eq,2)});}`;
  expect(executeProgram('zig', source)).toMatchObject({
    kind: 'executed',
    stderr: '.lt true .lt true',
    uncaughtException: undefined,
  });
});

test.each([
  ['enum(i8){minus=-1,plus=1}', 'E', '.minus', 'p.*', '.minus true'],
  ['enum(i16){minus=-257,plus=1}', 'struct{value:E}', '.{.value=.minus}', 'p.value', '.minus true'],
])('fixed-buffer enum tags retain their signed backing values: %s', (definition, type, value, access, expected) => {
  const source = `const std=@import("std");const E=${definition};pub fn main()!void{var bytes:[64]u8=undefined;var f=std.heap.FixedBufferAllocator.init(&bytes);const p=try f.allocator().create(${type});p.*=${value};std.debug.print("{} {}",.{${access},${access}==E.minus});}`;
  expect(executeProgram('zig', source)).toMatchObject({
    kind: 'executed',
    stderr: expected,
    uncaughtException: undefined,
  });
});

test.each([
  ['enum(u2){a,b,c,d}', 'packed struct{mode:E,count:u6}', '.{.mode=.b,.count=5}', 'p.mode', '1 .b 5 21'],
  [
    'enum(u2){a,b,c,d}',
    'packed struct{inner:packed struct{a:u3},count:u5}',
    '.{.inner=.{.a=1},.count=5}',
    'p.inner.a',
    '1 1 5 41',
  ],
])('packed fields use exact recursive bit offsets: %s %s', (definition, type, value, access, expected) => {
  const source = `const std=@import("std");const E=${definition};const S=${type};pub fn main()!void{var bytes:[1]u8=undefined;var f=std.heap.FixedBufferAllocator.init(&bytes);const p=try f.allocator().create(S);p.*=${value};std.debug.print("{} {} {} {}",.{f.end_index,${access},p.count,bytes[0]});}`;
  expect(executeProgram('zig', source)).toMatchObject({
    kind: 'executed',
    stderr: expected,
    uncaughtException: undefined,
  });
});

test.each(['u8', 'struct{value:u8}'])('serialized buffer references cannot address another execution: %s', (type) => {
  const initial = type === 'u8' ? '73' : '.{.value=73}';
  const access = type === 'u8' ? 'p.*.*' : 'p.*.value';
  const victim = `const std=@import("std");const T=${type};pub fn main()!void{var secret:T=${initial};_=&secret;var bytes:[8]u8=undefined;var f=std.heap.FixedBufferAllocator.init(&bytes);const p=try f.allocator().create(*T);p.*=&secret;}`;
  const attacker = `const std=@import("std");const T=${type};pub fn main()!void{var bytes:[8]u8=undefined;var f=std.heap.FixedBufferAllocator.init(&bytes);const p=try f.allocator().create(*T);@memset(&bytes,0);bytes[5]=1;std.debug.print("{}",.{${access}});}`;
  expect(executeProgram('zig', victim)).toMatchObject({ kind: 'executed', uncaughtException: undefined });
  expect(executeProgram('zig', attacker)).toMatchObject({
    kind: 'executed',
    stderr: '',
    uncaughtException: 'Segmentation fault',
  });
  expect(executeProgram('zig', attacker)).toMatchObject({
    kind: 'executed',
    stderr: '',
    uncaughtException: 'Segmentation fault',
  });
});

test('serialized references can cross distinct fixed buffers within one execution', () => {
  const source = `const std=@import("std");pub fn main()!void{var n:u8=73;var first:[8]u8=undefined;var second:[8]u8=undefined;var a=std.heap.FixedBufferAllocator.init(&first);var b=std.heap.FixedBufferAllocator.init(&second);const p=try a.allocator().create(*u8);const q=try b.allocator().create(*u8);p.*=&n;@memcpy(&second,&first);q.*.*+=1;std.debug.print("{} {}",.{n,p.*.*});}`;
  expect(executeProgram('zig', source)).toMatchObject({
    kind: 'executed',
    stderr: '74 74',
    uncaughtException: undefined,
  });
});

test.each(['a.allocatedSlice(),a.unusedCapacitySlice()', '0..18446744073709551615,a.unusedCapacitySlice()'])(
  'for compares virtual slice lengths exactly before the body: %s',
  (operands) => {
    const source = `const std=@import("std");pub fn main(init:std.process.Init)!void{var a:std.ArrayList(void)=.empty;try a.append(init.gpa,{});for(${operands})|_,_|{std.debug.print("body",.{});break;}}`;
    expect(executeProgram('zig', source)).toMatchObject({
      kind: 'executed',
      stderr: '',
      uncaughtException: 'panic: for loop over objects with non-equal lengths',
    });
  }
);

test.each(['5..3', '1..0'])('descending inline ranges are compile errors: %s', (range) => {
  expect(executeProgram('zig', `pub fn main()void{inline for(${range})|_|{}}`)).toMatchObject({ kind: 'compileError' });
});

test('inline ranges evaluate statically known bounds once in operand order', () => {
  const source = `const std = @import("std");
  pub fn main() void {
    var n: u8 = 0;
    inline for ((blk: { n = n * 10 + 1; break :blk 0; })..(blk: { n = n * 10 + 2; break :blk 2; })) |i| {
      std.debug.print("{d}", .{i});
    }
    std.debug.print(":{d}|", .{n});
    n = 0;
    inline for ((blk: { n = n * 10 + 1; break :blk 5; }).., (blk: { n = n * 10 + 2; break :blk 0; })..2) |i,j| {
      std.debug.print("{d}/{d} ", .{i,j});
    }
    std.debug.print(":{d}", .{n});
  }`;
  expect(executeProgram('zig', source)).toMatchObject({ kind: 'executed', stderr: '01:12|5/0 6/1 :12' });
});

test.each([false, true])('large disjoint switch cases compile with bounded indexing (ranges: %s)', (ranges) => {
  const cases = Array.from({ length: 8000 }, (_, index) =>
    ranges ? `${index * 2}...${index * 2 + 1}=>{},` : `${index}=>{},`
  ).join('');
  expect(executeProgram('zig', `pub fn main()void{var x:u32=0;_=&x;switch(x){${cases}else=>{}}}`)).toMatchObject({
    kind: 'executed',
    uncaughtException: undefined,
  });
});

test.each(['1...4=>{},3=>{},', '3=>{},1...4=>{},', '1...4=>{},4...8=>{},', '1=>{},1=>{},'])(
  'switch interval validation rejects overlapping cases: %s',
  (cases) => {
    expect(executeProgram('zig', `pub fn main()void{var x:u8=0;_=&x;switch(x){${cases}else=>{}}}`)).toMatchObject({
      kind: 'compileError',
    });
  }
);

test.each([
  ['struct{value:T}', 'b.value'],
  ['union(enum){value:T,none}', 'b.value'],
])('generic container factories retain specialization identity: %s', (container, field) => {
  const source = `const std=@import("std");fn Box(T:anytype)type{return ${container};}pub fn main()void{const A=Box(u8);const Again=Box(u8);const B=Box(u16);const b:B=.{.value=300};std.debug.print("{} {} {} {}",.{A==Again,A==B,@TypeOf(${field}),${field}});}`;
  expect(executeProgram('zig', source)).toMatchObject({
    kind: 'executed',
    stderr: 'true false u16 300',
    uncaughtException: undefined,
  });
});

test('local containers carry the declaring function name', () => {
  const source = `const std=@import("std");pub fn main()void{const S=struct{x:u8};const E=enum{a};const U=union(enum){a:u8};std.debug.print("{} {} {}",.{S,E,U});}`;
  expect(executeProgram('zig', source)).toMatchObject({
    kind: 'executed',
    stderr: 'main.main.S main.main.E main.main.U',
    uncaughtException: undefined,
  });
});

test('function type observations resolve signatures without analyzing bodies', () => {
  const source = `const std=@import("std");fn add(a:i32,b:i32)i32{return a+b;}fn unused(a:u8)u16{_=a;return true;}pub fn main()void{const f=add;std.debug.print("{} {} {}",.{@TypeOf(f),@TypeOf(&add),@TypeOf(unused)});}`;
  expect(executeProgram('zig', source)).toMatchObject({
    kind: 'executed',
    stderr: 'fn (i32, i32) i32 *const fn (i32, i32) i32 fn (u8) u16',
    uncaughtException: undefined,
  });
});

test('generic function signatures preserve anytype dependencies and fixed types', () => {
  const source = `const std=@import("std");fn id(x:anytype)@TypeOf(x){return x;}fn add(x:anytype,y:i32)u8{_=.{x,y};return 1;}fn take(T:anytype,x:T)T{return x;}pub fn main()void{std.debug.print("{} {} {}",.{@TypeOf(id),@TypeOf(add),@TypeOf(take)});}`;
  expect(executeProgram('zig', source)).toMatchObject({
    kind: 'executed',
    stderr: 'fn (anytype) anytype fn (anytype, i32) u8 fn (anytype, anytype) anytype',
    uncaughtException: undefined,
  });
});

test('tuple concatenation preserves heterogeneous fields, constants and operand effects', () => {
  const source = `const std=@import("std");fn make(n:u8)struct{u8,bool}{std.debug.print("{}",.{n});return .{n,true};}pub fn main()void{const x=.{@as(u8,1),true} ++ .{@as(u8,2),false};const b:bool=x[1];std.debug.print("{} {}|",.{b,@TypeOf(x)});const y=make(3) ++ make(4);std.debug.print("|{} {} {} {}",.{y[0],y[1],y[2],y[3]});}`;
  expect(executeProgram('zig', source)).toMatchObject({
    kind: 'executed',
    stderr:
      'true struct { comptime u8 = 1, comptime bool = true, comptime u8 = 2, comptime bool = false }|34|3 true 4 true',
    uncaughtException: undefined,
  });
});

test.each([
  ['.{1} ++ [_]u8{2}', '[2]u8 { 1, 2 }'],
  ['[_]u8{1} ++ .{2}', '[2]u8 { 1, 2 }'],
  ['.{} ++ [_]u8{2}', '[1]u8 { 2 }'],
  ['[_]u8{1} ++ .{}', '[1]u8 { 1 }'],
])('tuple and array concatenation coerces each element: %s', (expression, expected) => {
  expect(
    executeProgram(
      'zig',
      `const std=@import("std");pub fn main()void{const x=${expression};std.debug.print("{} {any}",.{@TypeOf(x),x});}`
    )
  ).toMatchObject({ kind: 'executed', stderr: expected, uncaughtException: undefined });
});

test.each(['.{@as(u8,1),true} ++ [_]u8{2}', '[_]u8{1} ++ .{true}'])(
  'tuple and array concatenation rejects an incompatible field: %s',
  (expression) => {
    expect(executeProgram('zig', `pub fn main()void{const x=${expression};_=x;}`)).toMatchObject({
      kind: 'compileError',
    });
  }
);

test.each(['void', 'struct{}', 'u0'])('fixed zero-sized slices retain exact array and slice lengths: %s', (type) => {
  const item = type === 'void' ? '{}' : type === 'u0' ? '0' : '.{}';
  const source = `const std=@import("std");const T=${type};pub fn main(init:std.process.Init)!void{var a:std.ArrayList(T)=.empty;try a.append(init.gpa,${item});const x=a.allocatedSlice()[0..9007199254740993];const y=a.allocatedSlice()[1..9007199254740994];const z=a.allocatedSlice()[0..9007199254740992];const s:[]T=x;_=x[9007199254740992];const tail=x[1..];std.debug.print("{} {} {} {} {}",.{x.len,y.len,s.len,tail.len,@TypeOf(x)==@TypeOf(z)});}`;
  expect(executeProgram('zig', source)).toMatchObject({
    kind: 'executed',
    stderr: '9007199254740993 9007199254740993 9007199254740993 9007199254740992 false',
    uncaughtException: undefined,
  });
});

test('fixed zero-sized slice lengths stay exact through runtime views and memory checks', () => {
  const source = `const std=@import("std");pub fn main(init:std.process.Init)!void{var a:std.ArrayList(void)=.empty;try a.append(init.gpa,{});const x=a.allocatedSlice()[0..9007199254740993];var n:usize=9007199254740992;_=&n;const short=x[0..n];std.debug.print("{} {}|",.{@TypeOf(x),short.len});@memcpy(x,short);}`;
  expect(executeProgram('zig', source)).toMatchObject({
    kind: 'executed',
    stderr: '*[9007199254740993]void 9007199254740992|',
    uncaughtException: 'panic: source and destination arguments have non-equal lengths',
  });
});

test('fixed zero-sized slice bounds reject the exact end index', () => {
  const source = `const std=@import("std");pub fn main(init:std.process.Init)!void{var a:std.ArrayList(void)=.empty;try a.append(init.gpa,{});const x=a.allocatedSlice()[0..9007199254740993];_=x[9007199254740993];}`;
  expect(executeProgram('zig', source)).toMatchObject({ kind: 'compileError' });
});

test.each([
  ['struct{a:u8,b:u16,c:u8}', '.{.a=@intCast(i),.b=123,.c=45}', 'k.a', '0 2 3 5 1 4 '],
  ['packed struct{a:u4,b:u4}', '.{.a=@intCast(i),.b=7}', 'k.a', '3 2 0 1 4 5 '],
  ['struct{a:u8,b:u32}', '.{.a=@intCast(i),.b=123}', 'k.a', '2 5 1 3 0 4 '],
  [
    'struct{inner:struct{a:u8,b:u16,c:u8},tail:u32}',
    '.{.inner=.{.a=@intCast(i),.b=123,.c=45},.tail=99}',
    'k.inner.a',
    '5 0 1 4 2 3 ',
  ],
  ['packed struct{inner:packed struct{a:u3},b:u5}', '.{.inner=.{.a=@intCast(i)},.b=7}', 'k.inner.a', '2 1 4 3 5 0 '],
  ['packed struct{a:f32,b:u32}', '.{.a=@floatFromInt(i),.b=7}', '@as(u32,@intFromFloat(k.a))', '1 5 0 3 4 2 '],
])('aggregate map keys hash the reference physical layout: %s', (definition, initializer, access, expected) => {
  const source = `const std=@import("std");const K=${definition};pub fn main(init:std.process.Init)!void{var map=std.AutoHashMap(K,u8).init(init.gpa);defer map.deinit();for(0..6)|i|try map.put(${initializer},0);var it=map.keyIterator();while(it.next())|k|std.debug.print("{} ",.{${access}});}`;
  expect(executeProgram('zig', source)).toMatchObject({
    kind: 'executed',
    stderr: expected,
    uncaughtException: undefined,
  });
});

test.each([
  ['[_]u8{1} ++ "ab"', '*const [3:0]u8'],
  ['"ab" ++ [_]u8{1}', '*const [3:0]u8'],
  ['.{@as(u8,1)} ++ "ab"', '*const [3:0]u8'],
  ['"ab" ++ .{@as(u8,1)}', '*const [3:0]u8'],
  ['[_]u8{1} ++ "ab" ++ [_]u8{4}', '*const [4:0]u8'],
])('either pointer concatenation operand makes a pointer result: %s', (expression, expected) => {
  expect(
    executeProgram(
      'zig',
      `const std=@import("std");pub fn main()void{const x=${expression};std.debug.print("{}",.{@TypeOf(x)});}`
    )
  ).toMatchObject({ kind: 'executed', stderr: expected, uncaughtException: undefined });
});

test('a right array pointer preserves left value snapshots and runtime reads', () => {
  const source = `const std=@import("std");fn bump(a:*[2]u8)*[2]u8{a[0]=9;return a;}pub fn main()void{var a=[_]u8{1,2};const x=a ++ bump(&a);std.debug.print("{any} {}",.{x,@TypeOf(x)});}`;
  expect(executeProgram('zig', source)).toMatchObject({
    kind: 'executed',
    stderr: '{ 1, 2, 9, 2 } *const [4]u8',
    uncaughtException: undefined,
  });
});

test('a concatenated pointer does not implicitly become an array value', () => {
  expect(executeProgram('zig', 'pub fn main()void{const x=[_]u8{1} ++ "ab";const y:[3:0]u8=x;_=y;}')).toMatchObject({
    kind: 'compileError',
  });
});

test.each(['writeAll(&a)', 'write(&a)', 'splatByteAll(97,300000)', 'splatBytesAll("ab",150000)'])(
  'writer reads, expansion and stores share the operation budget: %s',
  (call) => {
    const source = `const std=@import("std");pub fn main()!void{var a:[300000]u8=@splat(97);var b:[300000]u8=undefined;for(0..4)|_|{var w=std.Io.Writer.fixed(&b);_ = try w.${call};}_=&a;}`;
    expect(executeProgram('zig', source)).toMatchObject({ kind: 'limitExceeded', limit: 'operations' });
  }
);

test('writer source memory faults before reserving its impossible copy length', () => {
  const source = `const std=@import("std");pub fn main()!void{var s:[]u8=undefined;_=&s;var bytes:[2]u8=undefined;var w=std.Io.Writer.fixed(&bytes);try w.writeAll(s);}`;
  expect(executeProgram('zig', source)).toMatchObject({ kind: 'executed', uncaughtException: 'Segmentation fault' });
});

test.each([
  'const a=id(.{.value=7});const b=id(.{.value=8});std.debug.print("{} {} {}",.{@TypeOf(a)==@TypeOf(b),a.value,b.value});',
  'const a=id(.{.value=7});const b=id(a);std.debug.print("{}",.{b.value});',
  'const a=id(id(.{.value=7}));std.debug.print("{}",.{a.value});',
])('repeated signature analysis preserves anonymous parameter identity: %s', (body) => {
  const source = `const std=@import("std");fn id(x:struct{value:u8})@TypeOf(x){return x;}pub fn main()void{${body}}`;
  expect(executeProgram('zig', source)).toMatchObject({
    kind: 'executed',
    stderr: body.includes('@TypeOf') ? 'true 7 8' : '7',
    uncaughtException: undefined,
  });
});

test('signature containers share stable captured type arguments and separate specializations', () => {
  const source = `const std=@import("std");fn id(T:anytype,x:struct{value:T})@TypeOf(x){return x;}pub fn main()void{const a=id(u8,.{.value=7});const b=id(u8,a);const c=id(u16,.{.value=300});std.debug.print("{} {} {} {}",.{@TypeOf(a)==@TypeOf(b),@TypeOf(a)==@TypeOf(c),b.value,c.value});}`;
  expect(executeProgram('zig', source)).toMatchObject({
    kind: 'executed',
    stderr: 'true false 7 300',
    uncaughtException: undefined,
  });
});

test('signature containers independent of generic arguments retain declared identity', () => {
  const source = `const std=@import("std");fn id(x:anytype,y:struct{value:u8})@TypeOf(y){_=x;return y;}pub fn main()void{const a=id(@as(u8,1),.{.value=7});const b=id(@as(u16,1),a);std.debug.print("{} {}",.{@TypeOf(a)==@TypeOf(b),b.value});}`;
  expect(executeProgram('zig', source)).toMatchObject({
    kind: 'executed',
    stderr: 'true 7',
    uncaughtException: undefined,
  });
});

test('generic container contexts canonicalize function declaration arguments', () => {
  const source = `const std=@import("std");fn value()u8{return 7;}fn Factory(f:anytype)type{return struct{pub fn run()u8{return f();}};}pub fn main()void{const A=Factory(value);const B=Factory(value);std.debug.print("{} {}",.{A==B,B.run()});}`;
  expect(executeProgram('zig', source)).toMatchObject({
    kind: 'executed',
    stderr: 'true 7',
    uncaughtException: undefined,
  });
});

test.each([
  ['packed struct{a:f80,b:u48}', '.{.a=1.5,.b=0x123456789abc}', 'p.a'],
  ['packed struct{inner:packed struct{a:f80},b:u48}', '.{.inner=.{.a=1.5},.b=0x123456789abc}', 'p.inner.a'],
])('packed f80 fields use their logical width: %s', (type, value, access) => {
  const source = `const std=@import("std");const S=${type};pub fn main()!void{var bytes:[31]u8=undefined;var f=std.heap.FixedBufferAllocator.init(&bytes);const p=try f.allocator().create(S);p.*=${value};std.debug.print("allocated {d} {x}",.{${access},p.b});}`;
  expect(executeProgram('zig', source)).toMatchObject({
    kind: 'executed',
    stderr: 'allocated 1.5 123456789abc',
    uncaughtException: undefined,
  });
});

test.each([
  ['u8', 'x'],
  ['bool', 'x==7'],
  ['*const u8', '&x'],
])('nested functions cannot capture an outer runtime constant as %s', (type, value) => {
  const source = `const std=@import("std");fn outer(n:u8)${type}{const x=n;const S=struct{fn get()${type}{return ${value};}};return S.get();}pub fn main()void{_=outer(7);}`;
  expect(executeProgram('zig', source)).toMatchObject({ kind: 'compileError' });
});

test('nested functions retain compile-time values without reading another frame', () => {
  const source = `const std=@import("std");pub fn main()void{const x:u8=7;const S=struct{fn get()*const u8{return &x;}};std.debug.print("{} {}",.{S.get().*,S.get()==&x});}`;
  expect(executeProgram('zig', source)).toMatchObject({
    kind: 'executed',
    stderr: '7 true',
    uncaughtException: undefined,
  });
});

test.each([
  ['*[0]u8', '|_|{n+=1;}', '0'],
  ['*[2]void', '|_|{n+=1;}', '2'],
  ['*[2]void', '|*item|{item.*={};n+=1;}', '2'],
])('array pointer loops avoid zero-byte dereferences: %s %s', (type, body, expected) => {
  const source = `const std=@import("std");pub fn main()void{var p:${type}=undefined;_=&p;var n:usize=0;for(p)${body}std.debug.print("{}",.{n});}`;
  expect(executeProgram('zig', source)).toMatchObject({
    kind: 'executed',
    stderr: expected,
    uncaughtException: undefined,
  });
});

test('array pointer loops still fault when they actually read memory', () => {
  expect(executeProgram('zig', 'pub fn main()void{var p:*[2]u8=undefined;_=&p;for(p)|item|{_=item;}}')).toMatchObject({
    kind: 'executed',
    uncaughtException: 'Segmentation fault',
  });
});

test.each([
  [String.raw`\xff\x80\x80`, String.raw`"\xff\x80\x80"`],
  [String.raw`\xf8\x80\x80`, String.raw`"\xf8\x80\x80"`],
  [String.raw`\xf5\x80\x80\x80`, String.raw`"\xf5\x80\x80\x80"`],
  [String.raw`\xc0\x80`, String.raw`"\xc0\x80"`],
  [String.raw`\xe3\x81`, String.raw`"\xe3\x81"`],
  [String.raw`\xe3\x81\x82`, '"あ"'],
  [String.raw`\xf0\x9f\x98\x80`, '"😀"'],
  [String.raw`\xef\xbb\xbf`, String.raw`"\xef\xbb\xbf"`],
])('quoted strings retain malformed UTF-8 byte identity: %s', (bytes, expected) => {
  const source = `const std=@import("std");pub fn main()void{std.debug.print("{q}",.{"${bytes}"});}`;
  expect(executeProgram('zig', source)).toMatchObject({
    kind: 'executed',
    stderr: expected,
    uncaughtException: undefined,
  });
});

test.each(['cutPrefix', 'cutSuffix'])('memory cuts retain exact zero-sized view lengths: %s', (method) => {
  const source = `const std=@import("std");pub fn main(init:std.process.Init)!void{var a:std.ArrayList(void)=.empty;try a.append(init.gpa,{});const x=std.mem.${method}(void,a.allocatedSlice(),&[_]void{}).?;const y=std.mem.${method}(void,a.unusedCapacitySlice(),&[_]void{{},{}}).?;std.debug.print("{} {}",.{x.len,y.len});}`;
  expect(executeProgram('zig', source)).toMatchObject({
    kind: 'executed',
    stderr: '18446744073709551615 18446744073709551612',
    uncaughtException: undefined,
  });
});

test.each(['cutPrefix', 'cutSuffix'])('memory %s meters reads from both slices', (method) => {
  const source = `const std=@import("std");const a:[256]u8=@splat(97);const b:[256]u8=@splat(97);pub fn main()void{std.debug.print("{}",.{std.mem.${method}(u8,&a,&b).?.len});}`;
  expect(executeProgram('zig', source)).toMatchObject({ kind: 'executed', stderr: '0', uncaughtException: undefined });
  const budget = new ExecutionBudget();
  budget.spend(LIMITS.maxOperations - 600);
  expect(() => runProgram(new Runtime(undefined, budget), compileSource(source))).toThrow(
    expect.objectContaining({ limit: 'operations' })
  );
});

test.each(['findMin', 'findMax', 'indexOfMin', 'indexOfMax', 'min', 'max', 'minMax'])(
  'memory extrema share the operation budget: %s',
  (method) => {
    const source = `const std=@import("std");pub fn main()void{const a:[300000]u8=@splat(7);for(0..4)|_|{_=std.mem.${method}(u8,&a);}}`;
    expect(executeProgram('zig', source)).toMatchObject({ kind: 'limitExceeded', limit: 'operations' });
  }
);

test.each(['findMin', 'findMax', 'findMinMax', 'indexOfMin', 'indexOfMax', 'indexOfMinMax', 'min', 'max', 'minMax'])(
  'memory extrema reject unsupported element ordering: %s',
  (method) => {
    expect(
      executeProgram(
        'zig',
        `const std=@import("std");pub fn main()void{const a=[_]bool{true,false};_=std.mem.${method}(bool,&a);}`
      )
    ).toMatchObject({ kind: 'compileError' });
  }
);

test.each(['copyForwards', 'copyBackwards'])('memory copies charge reads and stores: %s', (method) => {
  const source = `const std=@import("std");pub fn main()void{const a:[300000]u8=@splat(7);var b:[300000]u8=undefined;for(0..4)|_|{std.mem.${method}(u8,&b,&a);}}`;
  expect(executeProgram('zig', source)).toMatchObject({ kind: 'limitExceeded', limit: 'operations' });
});

test('memory copies preserve directional live overlap', () => {
  const source = `const std=@import("std");pub fn main()void{var a=[_]u8{1,2,3,4};var b=a;std.mem.copyForwards(u8,a[1..],a[0..3]);std.mem.copyBackwards(u8,b[0..3],b[1..]);std.debug.print("{any} {any}",.{a,b});}`;
  expect(executeProgram('zig', source)).toMatchObject({
    kind: 'executed',
    stderr: '{ 1, 1, 1, 1 } { 4, 4, 4, 4 }',
    uncaughtException: undefined,
  });
});

test('memory searches recognize an identical virtual void slice', () => {
  const source = `const std=@import("std");pub fn main(init:std.process.Init)!void{const items=try init.gpa.alloc(void,1000001);std.debug.print("{any} {any} {any} {any}",.{std.mem.find(void,items,items),std.mem.findLast(void,items,items),std.mem.indexOfPos(void,items,0,items),std.mem.indexOfPos(void,items,1,items)});}`;
  expect(executeProgram('zig', source)).toMatchObject({ kind: 'executed', stderr: '0 0 0 null' });
});

test('zero-sized memory permutations and copies stay virtual after their checks', () => {
  const source = `const std=@import("std");pub fn main(init:std.process.Init)!void{var a:std.ArrayList(void)=.empty;try a.append(init.gpa,{});const all=a.allocatedSlice();const tail=a.unusedCapacitySlice();std.mem.reverse(void,all);std.mem.rotate(void,all,18446744073709551615);std.mem.copyForwards(void,all,tail);std.mem.copyBackwards(void,all,tail);std.debug.print("{} {}",.{all.len,tail.len});}`;
  expect(executeProgram('zig', source)).toMatchObject({
    kind: 'executed',
    stderr: '18446744073709551615 18446744073709551614',
    uncaughtException: undefined,
  });
});

test('zero-sized rotation validates its bound before eliding data work', () => {
  const source = `const std=@import("std");pub fn main()void{std.mem.rotate(void,&[_]void{},1);}`;
  expect(executeProgram('zig', source)).toMatchObject({
    kind: 'executed',
    uncaughtException: 'panic: end index 1 out of bounds for slice of length 0',
  });
});

test.each([
  ['[300000]u8', '@splat(1)', '@splat(2)'],
  ['struct{values:[150000]u8}', '.{.values=@splat(1)}', '.{.values=@splat(2)}'],
])('memory swaps charge nested aggregate transfers: %s', (type, first, second) => {
  const source = `const std=@import("std");const T=${type};pub fn main()void{var a:T=${first};var b:T=${second};for(0..4)|_|std.mem.swap(T,&a,&b);}`;
  expect(executeProgram('zig', source)).toMatchObject({ kind: 'limitExceeded', limit: 'operations' });
});

test('memory replacement charges each transferred replacement element', () => {
  const source = `const std=@import("std");pub fn main()void{const a:[300000]u8=@splat(97);var b:[300000]u8=undefined;for(0..4)|_|{_=std.mem.replace(u8,"x","x",&a,&b);}}`;
  expect(executeProgram('zig', source)).toMatchObject({ kind: 'limitExceeded', limit: 'operations' });
});

test.each(['@ctz', '@clz', '@popCount', '@bitReverse', '@byteSwap'])(
  'wide bit traversal shares the work budget: %s',
  (method) => {
    const source = `pub fn main()void{var n:u65528=1<<65527;_=&n;for(0..20)|_|{_=${method}(n);}}`;
    expect(executeProgram('zig', source)).toMatchObject({ kind: 'limitExceeded', limit: 'operations' });
  }
);

test.each([
  'log2_int(u65535,n)',
  'log2_int_ceil(u65535,n)',
  'log10_int(n)',
  'floorPowerOfTwo(u65535,n)',
  'ceilPowerOfTwo(u65535,n)',
])('wide integer library conversions share the work budget: %s', (method) => {
  const call = `std.math.${method}${method.startsWith('ceilPowerOfTwo') ? ' catch unreachable' : ''}`;
  const wide = `const std=@import("std");pub fn main()void{var n:u65535=1<<65534;_=&n;for(0..60)|_|{_=${call};}}`;
  expect(executeProgram('zig', wide)).toMatchObject({
    kind: 'limitExceeded',
    limit: 'operations',
  });
  const small = `const std=@import("std");pub fn main()void{var n:u65535=1;_=&n;var sum:usize=0;for(0..60)|_|{sum+=@intCast(${call});}std.debug.print("{}",.{sum});}`;
  expect(executeProgram('zig', small)).toMatchObject({
    kind: 'executed',
    stderr: method.includes('PowerOfTwo') ? '60' : '0',
    uncaughtException: undefined,
  });
});

test.each(['0..2', '1..3'])('constant array keys exclude trailing backing storage: %s', (range) => {
  const backing = range === '0..2' ? '1,2,9,5' : '1,2,3,5';
  const source = `const std=@import("std");pub fn main()void{const a=[_]u8{1,2,3,4};const b=[_]u8{${backing}};const x=.{a[${range}].*};const y=.{b[${range}].*};std.debug.print("{}",.{@TypeOf(x)==@TypeOf(y)});}`;
  expect(executeProgram('zig', source)).toMatchObject({
    kind: 'executed',
    stderr: 'true',
    uncaughtException: undefined,
  });
});

test('saturating shifts accept unrestricted unsigned counts without materializing huge integers', () => {
  const source = `const std=@import("std");pub fn main()void{var x:u8=1;_=&x;var n:u8=8;_=&n;var neg:i8=-1;_=&neg;std.debug.print("{} {} {} {} {} {}",.{x<<|8,x<<|255,x<<|n,x<<|@as(u64,18446744073709551615),neg<<|255,@as(u8,0)<<|255});}`;
  expect(executeProgram('zig', source)).toMatchObject({
    kind: 'executed',
    stderr: '255 255 255 255 -128 0',
    uncaughtException: undefined,
  });
});

test.each(['@as(i8,1)', '-1'])('saturating shifts reject invalid count domains: %s', (amount) => {
  expect(
    executeProgram(
      'zig',
      `pub fn main()void{var x:u8=1;_=&x;${amount.startsWith('@as') ? `var n=${amount};_=&n;` : ''}_=x<<|${amount.startsWith('@as') ? 'n' : amount};}`
    )
  ).toMatchObject({
    kind: 'compileError',
  });
});

test('named format arguments preserve byte identity for values, width and precision', () => {
  const source = String.raw`const std=@import("std");pub fn main()void{std.debug.print("{[\xff]:[\xfe].[\xfd]}|{[�]}",.{.@"\xff"=@as(f32,1.5),.@"\xfe"=5,.@"\xfd"=1,.@"�"=7});}`;
  expect(executeProgram('zig', source)).toMatchObject({
    kind: 'executed',
    stderr: '  1.5|7',
    uncaughtException: undefined,
  });
});

test.each(['clearRetainingCapacity', 'keyIterator', 'valueIterator', 'iterator'])(
  'hash map capacity scans consume the work budget: %s',
  (method) => {
    const body =
      method === 'clearRetainingCapacity'
        ? 'map.clearRetainingCapacity();'
        : `var it=map.${method}();while(it.next())|_|{}`;
    const source = `const std=@import("std");pub fn main(init:std.process.Init)!void{var map=std.AutoHashMap(u32,u8).init(init.gpa);try map.ensureTotalCapacity(100000);try map.put(1,1);for(0..8)|_|{${body}}}`;
    expect(executeProgram('zig', source)).toMatchObject({ kind: 'limitExceeded', limit: 'operations' });
  }
);

test('range-heavy switch dispatch uses an indexed live lookup', () => {
  const cases = Array.from({ length: 2000 }, (_, i) => `${i * 3}...${i * 3 + 1}=>{},`).join('');
  const source = `pub fn main()void{var n:u32=100000;_=&n;for(0..600)|_|{switch(n){${cases}else=>{},}}}`;
  expect(executeProgram('zig', source)).toMatchObject({ kind: 'executed', uncaughtException: undefined });
});

test.each(['binarySearch', 'lowerBound', 'upperBound', 'partitionPoint', 'equalRange'])(
  'sort query indices retain exact virtual lengths: %s',
  (method) => {
    const predicate = method === 'partitionPoint' ? 'bool{return true;}' : 'std.math.Order{return .gt;}';
    const output =
      method === 'binarySearch'
        ? 'result==null'
        : method === 'equalRange'
          ? 'result[0]==18446744073709551615 and result[1]==18446744073709551615'
          : 'result==18446744073709551615';
    const source = `const std=@import("std");fn compare(count:*usize,_:void)${predicate.replace('return', 'count.*+=1;return')}pub fn main(init:std.process.Init)!void{var list:std.ArrayList(void)=.empty;try list.append(init.gpa,{});var calls:usize=0;const result=std.sort.${method}(void,list.allocatedSlice(),&calls,compare);std.debug.print("{}",.{${output} and calls>0});}`;
    expect(executeProgram('zig', source)).toMatchObject({
      kind: 'executed',
      stderr: 'true',
      uncaughtException: undefined,
    });
  }
);

test.each(['@as(?usize,3)', '@as(?usize,null)', 'null'])(
  'format options use the optional usize contract: %s',
  (width) => {
    const source = `const std=@import("std");pub fn main()void{${width === 'null' ? 'const' : 'var'} n=${width};_=&n;std.debug.print("{0d:[1]}|{0d:.[1]}",.{3,n});}`;
    expect(executeProgram('zig', source)).toMatchObject({
      kind: 'executed',
      stderr: width === '@as(?usize,3)' ? '  3|3' : '3|3',
      uncaughtException: undefined,
    });
  }
);

test.each(['@as(i32,-1)', '@as(u128,3)', '-1', '18446744073709551616'])(
  'format options reject values outside optional usize: %s',
  (width) => {
    expect(
      executeProgram(
        'zig',
        `const std=@import("std");pub fn main()void{${width.startsWith('@as') ? `var n=${width};_=&n;` : ''}std.debug.print("{d:[1]}",.{3,${width.startsWith('@as') ? 'n' : width}});}`
      )
    ).toMatchObject({ kind: 'compileError' });
  }
);

test.each(['B', 'Bi'])('byte-size formats apply their u64 argument contract: %s', (spec) => {
  for (const value of ['@as(i32,-5)', '@as(u128,3)', '-1', '18446744073709551616'])
    expect(
      executeProgram(
        'zig',
        `const std=@import("std");pub fn main()void{${value.startsWith('@as') ? `var n=${value};_=&n;` : ''}std.debug.print("{${spec}}",.{${value.startsWith('@as') ? 'n' : value}});}`
      )
    ).toMatchObject({ kind: 'compileError' });
  expect(
    executeProgram('zig', `const std=@import("std");pub fn main()void{std.debug.print("{${spec}}",.{@as(u32,5)});}`)
  ).toMatchObject({ kind: 'executed', stderr: '5B', uncaughtException: undefined });
});

test('large named format tables share the compilation budget', () => {
  const count = 60_000;
  const format = Array.from({ length: count }, (_, index) => `{[f${index}]}`).join('');
  const args = Array.from({ length: count }, (_, index) => `.f${index}=0`).join(',');
  expect(
    executeProgram('zig', `const std=@import("std");pub fn main()void{std.debug.print("${format}",.{${args}});}`)
  ).toMatchObject({ kind: 'limitExceeded', limit: 'operations' });
});

test.each([
  ['{B:.52}', `1.536${'0'.repeat(49)}kB`, undefined],
  ['{Bi:.51}', `1.5${'0'.repeat(50)}KiB`, undefined],
  ['{B:.53}', '', 'panic: index out of bounds: index 57, len 56'],
  ['{Bi:.52}', '', 'panic: index out of bounds: index 57, len 56'],
  ['{B:.55}', '', 'panic: attempt to unwrap error: BufferTooSmall'],
  ['{Bi:.400}', '', 'panic: attempt to unwrap error: BufferTooSmall'],
  ['{Bi:.18446744073709551613}', '', 'panic: attempt to unwrap error: BufferTooSmall'],
])('byte-size format %s preserves the reference rendering and suffix bounds', (format, stderr, uncaughtException) => {
  const source = `const std=@import("std");pub fn main()void{std.debug.print("${format}",.{@as(usize,1536)});}`;
  expect(executeProgram('zig', source)).toMatchObject({ kind: 'executed', stderr, uncaughtException });
});

test.each([
  ['{Bi:.53}', '@as(usize,1000000)', 57, 56],
  ['{Bi:.54}', '@as(usize,1000000)', 58, 56],
  ['{d:.345}', '@as(f64,-976.5625)', 350, 347],
])('decimal rendering %s checks actual output before the caller appends anything', (format, value, index, limit) => {
  const source = `const std=@import("std");pub fn main()void{std.debug.print("${format}",.{${value}});}`;
  expect(executeProgram('zig', source)).toMatchObject({
    kind: 'executed',
    stderr: '',
    uncaughtException: `panic: index out of bounds: index ${index}, len ${limit}`,
  });
});

test('known widths retain value coercion while byte-size parameters enforce typed ranges', () => {
  expect(
    executeProgram('zig', 'const std=@import("std");pub fn main()void{std.debug.print("{d:[1]}",.{3,@as(u128,3)});}')
  ).toMatchObject({ kind: 'executed', stderr: '  3', uncaughtException: undefined });
  for (const spec of ['B', 'Bi'])
    expect(
      executeProgram('zig', `const std=@import("std");pub fn main()void{std.debug.print("{${spec}}",.{@as(u128,5)});}`)
    ).toMatchObject({ kind: 'compileError' });
});

test('known signed nonnegative shift counts coerce by value', () => {
  expect(
    executeProgram(
      'zig',
      'const std=@import("std");pub fn main()void{var x:u8=1;_=&x;std.debug.print("{}",.{x<<|@as(i8,1)});}'
    )
  ).toMatchObject({ kind: 'executed', stderr: '2', uncaughtException: undefined });
});
test.each(['find', 'findLast', 'indexOf', 'lastIndexOf', 'startsWith', 'endsWith', 'cut', 'cutLast'])(
  'empty memory searches inspect only view metadata: %s',
  (method) => {
    const expression =
      method === 'cut' || method === 'cutLast'
        ? `result.?[1].len==${method === 'cutLast' ? 0 : 18_446_744_073_709_551_615n}`
        : method === 'startsWith' || method === 'endsWith'
          ? 'result'
          : method === 'findLast' || method === 'lastIndexOf'
            ? 'result.?==18446744073709551615'
            : 'result.?==0';
    const source = `const std=@import("std");pub fn main(init:std.process.Init)!void{var list:std.ArrayList(void)=.empty;try list.append(init.gpa,{});const result=std.mem.${method}(void,list.allocatedSlice(),&[_]void{});std.debug.print("{}",.{${expression}});}`;
    expect(executeProgram('zig', source)).toMatchObject({
      kind: 'executed',
      stderr: 'true',
      uncaughtException: undefined,
    });
  }
);

test.each(['findScalar', 'findScalarLast', 'countScalar', 'allEqual'])(
  'live scalar searches meter every visited element: %s',
  (method) => {
    const source = `const std=@import("std");pub fn main()void{const a:[300000]u8=@splat(0);for(0..4)|_|{_=std.mem.${method}(u8,&a,${method === 'allEqual' ? 0 : 1});}}`;
    expect(executeProgram('zig', source)).toMatchObject({ kind: 'limitExceeded', limit: 'operations' });
  }
);

test('memory search positions retain exact indices near the usize boundary', () => {
  const source = `const std=@import("std");pub fn main(init:std.process.Init)!void{var list:std.ArrayList(void)=.empty;try list.append(init.gpa,{});std.debug.print("{} {}",.{std.mem.findScalarPos(void,list.allocatedSlice(),18446744073709551614,{}).?,std.mem.findPos(void,list.allocatedSlice(),18446744073709551614,&[_]void{}).?});}`;
  expect(executeProgram('zig', source)).toMatchObject({
    kind: 'executed',
    stderr: '18446744073709551614 18446744073709551614',
    uncaughtException: undefined,
  });
});

test('containsAtLeast preserves scalar delegation at zero threshold', () => {
  const source = `const std=@import("std");pub fn main()void{std.debug.print("{} {} {} {}",.{std.mem.containsAtLeast(u8,"",0,"a"),std.mem.containsAtLeast(u8,"",0,"ab"),std.mem.containsAtLeast(u8,"b",0,"a"),std.mem.containsAtLeast(u8,"aba",2,"a")});}`;
  expect(executeProgram('zig', source)).toMatchObject({
    kind: 'executed',
    stderr: 'false true true true',
    uncaughtException: undefined,
  });
});

test.each([
  'eql(S,&a,&a)',
  'find(S,&a,&a)',
  'countScalar(S,&a,.{})',
  'startsWith(S,&a,&a)',
  'cutPrefix(S,&a,&a)',
  'containsAtLeast(S,&a,0,&a)',
  'trim(S,&a,&a)',
  'replaceScalar(S,&a,.{},.{})',
  'findDiff(S,&a,&a)',
])('memory equality validates the element domain before shortcuts: %s', (call) => {
  const source = `const std=@import("std");const S=struct{};pub fn main()void{var a=[_]S{.{}};_=&a;_=std.mem.${call};}`;
  expect(executeProgram('zig', source)).toMatchObject({ kind: 'compileError' });
});

test('memory equality uses nested optional payload semantics', () => {
  const source = `const std=@import("std");pub fn main()void{const a=[_]??u8{@as(?u8,3),null};const b=[_]??u8{@as(?u8,3),null};const c=[_]??u8{@as(?u8,4),null};std.debug.print("{} {} {}",.{std.mem.eql(??u8,&a,&b),std.mem.eql(??u8,&a,&c),std.mem.countScalar(??u8,&a,@as(?u8,3))});}`;
  expect(executeProgram('zig', source)).toMatchObject({
    kind: 'executed',
    stderr: 'true false 1',
    uncaughtException: undefined,
  });
});

test.each(['void', 'struct{}', '[0]u64'])(
  'allocator zero-sized slices retain virtual exact lengths and typed reads: %s',
  (type) => {
    const source = `const std=@import("std");const T=${type};pub fn main(init:std.process.Init)!void{const a=try init.gpa.alloc(T,18446744073709551615);const b=try init.gpa.dupe(T,a);const c=try init.gpa.create(T);const d=try init.gpa.create(T);a[18446744073709551614]=undefined;std.debug.print("{} {} {} {}",.{a.len,b.len,a[0..0]==b[0..0],c==d});init.gpa.free(a);init.gpa.free(b);init.gpa.destroy(c);init.gpa.destroy(d);}`;
    expect(executeProgram('zig', source)).toMatchObject({
      kind: 'executed',
      stderr: '18446744073709551615 18446744073709551615 true true',
      uncaughtException: undefined,
    });
  }
);

test.each(['void', '[0]u8'])('allocator realloc rejects nonempty zero-bit slices as Zig does: %s', (type) => {
  const source = `const std=@import("std");pub fn main(init:std.process.Init)!void{const a=try init.gpa.alloc(${type},1);_=try init.gpa.realloc(a,1000000000);}`;
  expect(executeProgram('zig', source)).toMatchObject({ kind: 'compileError' });
});

test('allocator realloc from a fixed empty zero-bit array allocates a virtual slice', () => {
  const source = `const std=@import("std");pub fn main(init:std.process.Init)!void{var a:[0]void=.{};const b=try init.gpa.realloc(&a,18446744073709551615);std.debug.print("{}",.{b.len});init.gpa.free(b);}`;
  expect(executeProgram('zig', source)).toMatchObject({
    kind: 'executed',
    stderr: '18446744073709551615',
    uncaughtException: undefined,
  });
});

test('allocator fixed-array views retain allocation identity through resize and free', () => {
  const source = `const std=@import("std");pub fn main()!void{var buffer:[8]u8=undefined;var fba=std.heap.FixedBufferAllocator.init(&buffer);const gpa=fba.allocator();const a=try gpa.alloc(u8,2);a[0]=7;a[1]=9;const b=try gpa.realloc(a[0..2],3);std.debug.print("{} {} {}|",.{b.len,b[0],b[1]});gpa.free(b[0..3]);const c=try gpa.alloc(u8,8);std.debug.print("{}",.{c.len});gpa.free(c);}`;
  expect(executeProgram('zig', source)).toMatchObject({
    kind: 'executed',
    stderr: '3 7 9|8',
    uncaughtException: undefined,
  });
});

test.each(['appendSlice', 'appendNTimes', 'orderedRemove', 'replaceRange', 'shrinkRetainingCapacity'])(
  'ArrayList transfers and shrinking consume the work budget: %s',
  (method) => {
    const initialization = ['orderedRemove', 'replaceRange', 'shrinkRetainingCapacity'].includes(method)
      ? 'fromOwnedSlice'
      : 'initBuffer';
    const body =
      method === 'appendSlice'
        ? 'try list.appendSlice(init.gpa,&input);list.clearRetainingCapacity();'
        : method === 'appendNTimes'
          ? 'try list.appendNTimes(init.gpa,1,300000);list.clearRetainingCapacity();'
          : method === 'orderedRemove'
            ? '_=list.orderedRemove(0);'
            : method === 'replaceRange'
              ? 'try list.replaceRange(init.gpa,0,300000,&input);'
              : 'list.shrinkRetainingCapacity(0);list.expandToCapacity();';
    const source = `const std=@import("std");pub fn main(init:std.process.Init)!void{${['orderedRemove', 'shrinkRetainingCapacity'].includes(method) ? '_=init;' : ''}var buffer:[300000]u8=undefined;var list=std.ArrayList(u8).${initialization}(&buffer);${['appendSlice', 'replaceRange'].includes(method) ? 'const input:[300000]u8=@splat(1);' : ''}for(0..4)|_|{${body}}}`;
    expect(executeProgram('zig', source)).toMatchObject({ kind: 'limitExceeded', limit: 'operations' });
  }
);

test('ArrayList transfers account for nested aggregate storage', () => {
  const source = `const std=@import("std");pub fn main()void{var buffer:[3][100000]u8=undefined;var list=std.ArrayList([100000]u8).initBuffer(&buffer);const item:[100000]u8=@splat(1);for(0..4)|_|{list.appendAssumeCapacity(item);list.clearRetainingCapacity();}}`;
  expect(executeProgram('zig', source)).toMatchObject({ kind: 'limitExceeded', limit: 'operations' });
});

test('slices of array elements retain their header and shared backing storage', () => {
  const source = `const std=@import("std");pub fn main()void{var data=[_][2]u8{.{1,2},.{3,4}};const slice:[][2]u8=&data;const selected=slice[1..2];selected[0][0]=7;std.debug.print("{} {any}",.{selected.len,data[1]});}`;
  expect(executeProgram('zig', source)).toMatchObject({
    kind: 'executed',
    stderr: '1 { 7, 4 }',
    uncaughtException: undefined,
  });
});

test('allocator fixed sentinel views absorb their sentinel when resizing', () => {
  const source = `const std=@import("std");pub fn main()!void{var buffer:[8]u8=undefined;var fba=std.heap.FixedBufferAllocator.init(&buffer);const gpa=fba.allocator();const a=try gpa.alloc(u8,3);a[0]=7;a[1]=9;a[2]=0;const b=try gpa.realloc(a[0..2:0],4);std.debug.print("{} {} {} {}|",.{b.len,b[0],b[1],b[2]});gpa.free(b);const c=try gpa.alloc(u8,8);std.debug.print("{}",.{c.len});gpa.free(c);}`;
  expect(executeProgram('zig', source)).toMatchObject({
    kind: 'executed',
    stderr: '4 7 9 0|8',
    uncaughtException: undefined,
  });
});

test('allocator empty array views use metadata without dereferencing their pointer', () => {
  const source = `const std=@import("std");pub fn main()!void{var buffer:[5]u8=undefined;var fba=std.heap.FixedBufferAllocator.init(&buffer);const gpa=fba.allocator();const p:*[0]u8=undefined;const a=try gpa.realloc(p,3);gpa.free(p);std.debug.print("{}",.{a.len});gpa.free(a);}`;
  expect(executeProgram('zig', source)).toMatchObject({ kind: 'executed', stderr: '3', uncaughtException: undefined });
});

test('allocator empty sentinel views allocate independently without copying the sentinel', () => {
  const source = `const std=@import("std");pub fn main()!void{var buffer:[6]u8=undefined;var fba=std.heap.FixedBufferAllocator.init(&buffer);const gpa=fba.allocator();const a=try gpa.alloc(u8,1);a[0]=0;const b=try gpa.realloc(a[0..0:0],2);std.debug.print("{} {} {}|",.{b.len,b[0],a[0]});gpa.free(b);gpa.free(a);const c=try gpa.alloc(u8,6);std.debug.print("{}",.{c.len});gpa.free(c);}`;
  expect(executeProgram('zig', source)).toMatchObject({
    kind: 'executed',
    stderr: '2 170 0|6',
    uncaughtException: undefined,
  });
});

test.each(['asc', 'desc'])('sort comparators retain lazy analysis and enforce ordering when used: %s', (direction) => {
  const unused = `const std=@import("std");pub fn main()void{const f=std.sort.${direction}(bool);_=f;std.debug.print("unused",.{});}`;
  expect(executeProgram('zig', unused)).toMatchObject({
    kind: 'executed',
    stderr: 'unused',
    uncaughtException: undefined,
  });
  for (const call of [
    `const f=std.sort.${direction}(bool);const p=&f;_=p;`,
    `_=std.sort.${direction}(bool)({},true,false);`,
    `var a=[_]bool{true,false};std.sort.insertion(bool,&a,{},std.sort.${direction}(bool));`,
    `var flag=false;_=&flag;if(flag){_=std.sort.${direction}(bool)({},true,false);}`,
  ])
    expect(executeProgram('zig', `const std=@import("std");pub fn main()void{${call}}`)).toMatchObject({
      kind: 'compileError',
    });
});

test.each(['insertion', 'heap', 'pdq'])(
  'sorting charges nested aggregate transfers across algorithms: %s',
  (algorithm) => {
    const source = `const std=@import("std");const P=struct{x:u8,data:[1000]u8};fn less(_:void,a:P,b:P)bool{return a.x<b.x;}pub fn main()void{var a=[_]P{.{.x=2,.data=@splat(1)},.{.x=1,.data=@splat(2)}};for(0..300)|_|{std.sort.${algorithm}(P,&a,{},less);a[0].x=2;a[1].x=1;}}`;
    expect(executeProgram('zig', source)).toMatchObject({ kind: 'limitExceeded', limit: 'operations' });
  }
);

test.each(['struct{a:[1000]u8}', '[1000]u8'])('shuffling charges typed aggregate transfers: %s', (type) => {
  const value = type.startsWith('struct') ? '.{.a=@splat(1)}' : '@splat(1)';
  const source = `const std=@import("std");const P=${type};pub fn main()void{var p=std.Random.DefaultPrng.init(1);var a=[_]P{${value},${value}};for(0..300)|_|p.random().shuffle(P,&a);}`;
  expect(executeProgram('zig', source)).toMatchObject({ kind: 'limitExceeded', limit: 'operations' });
});

test('zero-sized shuffle keeps random draws while eliding data transfers', () => {
  const source = `const std=@import("std");pub fn main()void{var p=std.Random.DefaultPrng.init(42);var q=std.Random.DefaultPrng.init(42);var a:[4]void=undefined;var b=[_]u8{1,2,3,4};p.random().shuffle(void,&a);q.random().shuffle(u8,&b);std.debug.print("{}",.{p.random().int(u64)==q.random().int(u64)});}`;
  expect(executeProgram('zig', source)).toMatchObject({
    kind: 'executed',
    stderr: 'true',
    uncaughtException: undefined,
  });
});

test.each([
  ['add', '7'],
  ['sub', '-1'],
  ['mul', '12'],
])('checked comptime integer math preserves error-union results: %s', (method, result) => {
  const source = `const std=@import("std");pub fn main()!void{const value=std.math.${method}(comptime_int,3,4);std.debug.print("{} {}",.{@TypeOf(value),try value});}`;
  expect(executeProgram('zig', source)).toMatchObject({
    kind: 'executed',
    stderr: `error{Overflow}!comptime_int ${result}`,
    uncaughtException: undefined,
  });
});

test.each([
  'mul(comptime_int,1<<600000,1<<600000)',
  'add(comptime_int,1<<999999,1<<999999)',
  'sub(comptime_int,-(1<<999998),1<<999999)',
])('checked comptime math bounds results before materialization: %s', (expression) => {
  expect(
    executeProgram(
      'zig',
      `const std=@import("std");pub fn main()!void{const value=try std.math.${expression};_=value;}`
    )
  ).toMatchObject({ kind: 'limitExceeded', limit: 'storage' });
});

test.each(['1<<600000,(1<<600000)-1', '(1<<600000)-1,(1<<600000)+1'])(
  'comptime LCM bounds its final multiplication: %s',
  (args) => {
    expect(
      executeProgram('zig', `const std=@import("std");pub fn main()void{const value=std.math.lcm(${args});_=value;}`)
    ).toMatchObject({ kind: 'limitExceeded', limit: 'storage' });
  }
);

test.each(['bool,true,true', '[]const u8,"a","b"', 'f80,2,4', 'f128,2,4', 'f16,2,4'])(
  'logarithm rejects unsupported type domains: %s',
  (args) => {
    expect(executeProgram('zig', `const std=@import("std");pub fn main()void{_=std.math.log(${args});}`)).toMatchObject(
      { kind: 'compileError' }
    );
  }
);

test('comptime integer logarithms use exact integer evaluation', () => {
  const source = `const std=@import("std");pub fn main()void{std.debug.print("{} {} {}",.{std.math.log(comptime_int,3,81),std.math.log(comptime_int,2,1024),std.math.log(comptime_int,10,999)});}`;
  expect(executeProgram('zig', source)).toMatchObject({
    kind: 'executed',
    stderr: '4 10 2',
    uncaughtException: undefined,
  });
});

test.each(['if(get()) |_| @as(i8,1) else |_| unreachable', '@as(i8,if(get()) |_| 1 else |_| unreachable)'])(
  'saturating counts preserve static facts and evaluation effects: %s',
  (count) => {
    const source = `const std=@import("std");fn get()error{}!u8{std.debug.print("c",.{});return 1;}pub fn main()void{var x:u8=1;_=&x;std.debug.print("{}",.{x<<|(${count})});}`;
    expect(executeProgram('zig', source)).toMatchObject({
      kind: 'executed',
      stderr: 'c2',
      uncaughtException: undefined,
    });
  }
);

test.each(['u8', 'u16'])('pointer-only array loops do not read undefined storage: %s', (type) => {
  const source = `const std=@import("std");pub fn main()void{const p:*[2]${type}=undefined;var count:usize=0;for(p)|*item|{_=item;count+=1;}std.debug.print("{}",.{count});}`;
  expect(executeProgram('zig', source)).toMatchObject({ kind: 'executed', stderr: '2', uncaughtException: undefined });
  expect(executeProgram('zig', `pub fn main()void{const p:*[2]${type}=undefined;for(p)|item|{_=item;}}`)).toMatchObject(
    { kind: 'compileError' }
  );
});

test.each([
  ['void', '{}'],
  ['u0', '0'],
  ['struct{}', '.{}'],
  ['[0]u8', '.{}'],
  ['[2]void', '.{{},{}}'],
  ['enum{only}', '.only'],
  ['struct{x:u0,y:void}', '.{.x=0,.y={}}'],
  ['union(enum){only:void}', '.only'],
])('namespace captures retain values determined by zero-bit types: %s', (type, value) => {
  const source = `const std=@import("std");const T=${type};fn outer(n:T)void{const x=n;const S=struct{fn get()T{return x;}};_=S.get();std.debug.print("ok",.{});}pub fn main()void{outer(${value});}`;
  expect(executeProgram('zig', source)).toMatchObject({ kind: 'executed', stderr: 'ok', uncaughtException: undefined });
});

test('namespace captures keep runtime enum backing values unavailable', () => {
  const source = `const T=enum(u8){only=7};fn outer(n:T)void{const x=n;const S=struct{fn get()T{return x;}};_=S.get();}pub fn main()void{outer(.only);}`;
  expect(executeProgram('zig', source)).toMatchObject({ kind: 'compileError' });
});

test.each(['-(1<<999998),0', '0,1<<999998', '0,1<<65535', '-(1<<65535),0', '3,2'])(
  'range-derived integer types reject invalid bounds promptly: %s',
  (args) => {
    expect(
      executeProgram(
        'zig',
        `const std=@import("std");pub fn main()void{const T=std.math.IntFittingRange(${args});_=T;}`
      )
    ).toMatchObject({ kind: 'compileError' });
  }
);

test('range-derived integer types preserve signed boundaries without iterative shifts', () => {
  const source = `const std=@import("std");pub fn main()void{std.debug.print("{} {} {} {}",.{std.math.IntFittingRange(0,1<<65534),std.math.IntFittingRange(-(1<<65534),0),std.math.IntFittingRange(-128,127),std.math.IntFittingRange(-129,0)});}`;
  expect(executeProgram('zig', source)).toMatchObject({
    kind: 'executed',
    stderr: 'u65535 i65535 i8 i9',
    uncaughtException: undefined,
  });
});

test('negate shares checked integer result types and bounds', () => {
  const source = `const std=@import("std");pub fn main()!void{const x=std.math.negate(3);std.debug.print("{} {} {}",.{@TypeOf(x),try x,std.math.negate(@as(i8,-128)) catch 7});}`;
  expect(executeProgram('zig', source)).toMatchObject({
    kind: 'executed',
    stderr: 'error{Overflow}!comptime_int -3 7',
    uncaughtException: undefined,
  });
});

test('comptime integer logarithms remain usable by integer operators', () => {
  const source = `const std=@import("std");pub fn main()void{const a=std.math.log(comptime_int,3,100);const b=std.math.log(comptime_int,2,16);std.debug.print("{} {}",.{a<<1,b+1});}`;
  expect(executeProgram('zig', source)).toMatchObject({
    kind: 'executed',
    stderr: '8 5',
    uncaughtException: undefined,
  });
});

test('pointer-only loops still validate undefined slice headers', () => {
  expect(executeProgram('zig', 'pub fn main()void{const p:[]u8=undefined;for(p)|*item|{_=item;}}')).toMatchObject({
    kind: 'compileError',
  });
});

test('effectful static negative saturating counts remain compile errors', () => {
  const source = `const std=@import("std");fn get()error{}!u8{std.debug.print("c",.{});return 1;}pub fn main()void{var x:u8=1;_=&x;_=x<<|(if(get()) |_| @as(i8,-1) else |_| unreachable);}`;
  expect(executeProgram('zig', source)).toMatchObject({ kind: 'compileError' });
});

test('zero-bit constant captures share outer and inner pointer identity', () => {
  const source = `const std=@import("std");fn outer(n:u0)void{const x=n;const S=struct{fn get()*const u0{return &x;}};std.debug.print("{}",.{S.get()==&x});}pub fn main()void{outer(0);}`;
  expect(executeProgram('zig', source)).toMatchObject({
    kind: 'executed',
    stderr: 'true',
    uncaughtException: undefined,
  });
});

test('zero-bit mutable locals remain unavailable across namespaces', () => {
  const source = `const std=@import("std");pub fn main()void{var x:u0=0;const S=struct{fn get()*u0{return &x;}};const p=S.get();p.*=0;std.debug.print("{}",.{p==&x});}`;
  expect(executeProgram('zig', source)).toMatchObject({ kind: 'compileError' });
});

test('zero-bit type facts retain argument evaluation effects', () => {
  const source = `const std=@import("std");fn make()u0{std.debug.print("c",.{});return 0;}fn outer(n:u0)u0{const x=n;const S=struct{fn get()u0{return x;}};return S.get();}pub fn main()void{std.debug.print("{}",.{outer(make())});}`;
  expect(executeProgram('zig', source)).toMatchObject({ kind: 'executed', stderr: 'c0', uncaughtException: undefined });
});

test('zero-bit mutable value captures retain the namespace barrier', () => {
  const source = `const std=@import("std");pub fn main()void{var x:u0=0;_=&x;const S=struct{fn get()u0{return x;}};std.debug.print("{}",.{S.get()});}`;
  expect(executeProgram('zig', source)).toMatchObject({ kind: 'compileError' });
});

test('shared format syntax binds each argument layout and backing view independently', () => {
  const source = `const std=@import("std");const named="{[x]} {[y]}";const base="{d}{x}";const dec=base[0..3];const hex=base[3..6];pub fn main()void{std.debug.print(named,.{.x=3,.y=5});std.debug.print("|",.{});std.debug.print(named,.{.y=7,.x=11});std.debug.print("|",.{});std.debug.print(dec,.{10});std.debug.print(" ",.{});std.debug.print(hex,.{10});}`;
  expect(executeProgram('zig', source)).toMatchObject({
    kind: 'executed',
    stderr: '3 5|11 7|10 a',
    uncaughtException: undefined,
  });
});

test.each(['std.debug.print', 'std.fmt.count'])('%s checks a format argument in compile-time evaluation', (print) => {
  const discard = print === 'std.fmt.count' ? '_ = ' : '';
  const source = `const std = @import("std");
  pub fn main() void {
    var n: u8 = 0;
    ${discard}${print}((blk: { n += 1; break :blk "hello"; }), .{});
    std.debug.print("{d}", .{n});
  }`;
  expect(executeProgram('zig', source)).toMatchObject({
    kind: 'compileError',
    diagnostics: [{ message: expect.stringContaining('コンパイルのときに値が決まりません') }],
  });
});

test.each([
  'std.debug.print("{s}", .{&bytes});',
  '@call(.auto, std.debug.print, .{"{s}{d}", .{&bytes, n}});',
  '_ = std.mem.eql(u8, &bytes, "xi");',
])('runtime native calls reject references to compile-time storage (%s)', (operation) => {
  const source = `const std = @import("std");
fn log(n: u8) void {
    _ = &n;
    comptime var bytes = [_]u8{'h', 'i'};
    bytes[0] = 'x';
    ${operation}
}
pub fn main() void { log(3); }`;
  expect(executeProgram('zig', source)).toMatchObject({
    kind: 'compileError',
    diagnostics: [{ message: expect.stringContaining('comptime var を指すポインタ') }],
  });
});

test('native calls evaluated at compile time can read compile-time storage', () => {
  const source = `const std = @import("std");
pub fn main() void {
    comptime var bytes = [_]u8{'h', 'i'};
    bytes[0] = 'x';
    const copy = std.fmt.comptimePrint("{s}", .{&bytes});
    const equal = comptime std.mem.eql(u8, &bytes, "xi");
    std.debug.print("{s} {}", .{copy, equal});
}`;
  expect(executeProgram('zig', source)).toMatchObject({ kind: 'executed', stderr: 'xi true' });
});

test('fmt.comptimePrint returns constant byte arrays and supplies compile diagnostics', () => {
  const source = `const std = @import("std");
  fn check(comptime n: u8) void {
    if (n > 3) @compileError(std.fmt.comptimePrint("n is {d}", .{n}));
  }
  pub fn main() void {
    check(2);
    var calls: u8 = 0;
    const bytes = std.fmt.comptimePrint("{d}{s}", .{blk: { calls += 1; break :blk 5; }, "\\xff"});
    const empty = std.fmt.comptimePrint("", .{});
    std.debug.print("{}|{d}|{d}|{d}|{d}", .{@TypeOf(bytes), bytes[1], bytes[2], empty[0], calls});
  }`;
  expect(executeProgram('zig', source)).toMatchObject({ kind: 'executed', stderr: '*const [2:0]u8|255|0|0|1' });
  expect(executeProgram('zig', source.replace('check(2)', 'check(4)'))).toMatchObject({
    kind: 'compileError',
    diagnostics: [{ message: 'n is 4' }],
  });
});

test.each(['std.debug.print(&format,.{});', '_=std.fmt.count(&format,.{});'])(
  'format-template compilation meters a constant byte array for %s',
  (body) => {
    const source = `const std=@import("std");const format:[768]u8=@splat(97);pub fn main()void{${body}}`;
    expect(() => compileSource(source)).not.toThrow();
    const budget = new ExecutionBudget();
    budget.spend(LIMITS.maxOperations - 1500);
    expect(() => compileSource(source, { budget })).toThrow(expect.objectContaining({ limit: 'operations' }));
  }
);

test('protecting a mutable global aggregate consumes compilation work', () => {
  const source = 'const S=struct{x:u8,y:u8};var a:[150000]S=@splat(.{.x=1,.y=2});pub fn main()void{_=&a;}';
  expect(() => compileSource(source)).toThrow(expect.objectContaining({ limit: 'operations' }));
});

test('ancestor scope searches share the syntax-checking budget', () => {
  const declarations = Array.from({ length: 100 }, (_, index) => `const x${index}=0;_=x${index};`).join('');
  const source = `fn unused()void{${'{'.repeat(32)}${declarations}${'}'.repeat(32)}}pub fn main()void{}`;
  expect(() => compileSource(source)).not.toThrow();
  const budget = new ExecutionBudget();
  budget.spend(LIMITS.maxOperations - 5000);
  expect(() => compileSource(source, { budget })).toThrow(expect.objectContaining({ limit: 'operations' }));
});

test('protecting nested constant storage consumes compilation work', () => {
  const source = 'const S=struct{x:u8};const a:[128]S=undefined;pub fn main()void{_=&a;}';
  expect(() => compileSource(source)).not.toThrow();
  const budget = new ExecutionBudget();
  budget.spend(LIMITS.maxOperations - 1000);
  expect(() => compileSource(source, { budget })).toThrow(expect.objectContaining({ limit: 'operations' }));
});

test.each(['x'.repeat(100_000), '{{}}'.repeat(25_000)])(
  'shared large formats retain the output budget (%#)',
  (format) => {
    const calls = 'std.debug.print(fmt,.{});'.repeat(100);
    expect(
      executeProgram('zig', `const std=@import("std");const fmt="${format}";pub fn main()void{${calls}}`)
    ).toMatchObject({ kind: 'limitExceeded', limit: 'output' });
  }
);

test('distinct large format views consume the compilation budget independently', () => {
  const views = Array.from({ length: 11 }, (_, i) => `const f${i}=base[${i}..${i + 100_000}];`).join('');
  const calls = Array.from({ length: 11 }, (_, i) => `std.debug.print(f${i},.{});`).join('');
  expect(
    executeProgram(
      'zig',
      `const std=@import("std");const base="${'x'.repeat(100_010)}";${views}pub fn main()void{${calls}}`
    )
  ).toMatchObject({ kind: 'limitExceeded', limit: 'operations' });
});

test.each(['_=a;', 'const s:[]const u8=&a;_=s;'])(
  'turtle queries skip numeric array and slice storage: %s',
  (alias) => {
    const source = `const std=@import("std");pub fn main()void{const a:[300000]u8=@splat(1);${alias}const t=Turtle.init();var n:u16=0;for(0..1000)|_|{if(t.canMoveForward())n+=1;}std.debug.print("{}",.{n});}`;
    expect(executeProgram('zig', source)).toMatchObject({
      kind: 'executed',
      stderr: '1000',
      uncaughtException: undefined,
    });
  }
);

test('turtle collection meters scans of aggregates that can contain turtle references', () => {
  const source = `pub fn main()void{var a:[5000]?Turtle=@splat(null);a[4999]=Turtle.init(0,1);const t=Turtle.init(0,0);for(0..200)|_|{_=t.canMoveForward();}}`;
  expect(executeProgram('zig', source)).toMatchObject({ kind: 'limitExceeded', limit: 'operations' });
});

test('typed collection follows turtles through nested records, slices and global pointers', () => {
  const source = `const std=@import("std");const S=struct{data:[20000]u8,t:Turtle};var p:?*S=null;pub fn main()void{var a=[_]S{.{.data=@splat(1),.t=Turtle.init(0,1)}};p=&a[0];const slice:[]S=&a;const t=Turtle.init(0,0);std.debug.print("{}|",.{t.canMoveForward()});slice[0].t.forward();std.debug.print("{}",.{p.?.t.canMoveForward()});}`;
  expect(executeProgram('zig', source)).toMatchObject({
    kind: 'executed',
    stderr: 'false|true',
    uncaughtException: undefined,
    finalTurtles: [
      { x: 0, y: 2, color: '#', dir: 'N' },
      { x: 0, y: 0, color: '#', dir: 'N' },
    ],
  });
});

test.each(['[0:7]u8', '[0:0]u8', '[1][0:7]u8', 'struct{a:[0:0]u8}'])(
  'runtime sentinel storage prevents zero-bit namespace captures: %s',
  (type) => {
    const value = type.startsWith('struct') ? '.{.a=.{}}' : type.startsWith('[1]') ? '.{.{}}' : '.{}';
    const source = `const T=${type};fn outer(n:T)void{const x=n;const S=struct{fn get()T{return x;}};_=S.get();}pub fn main()void{outer(${value});}`;
    expect(executeProgram('zig', source)).toMatchObject({ kind: 'compileError' });
  }
);

test('empty sentinel arrays with zero-bit elements remain namespace-capturable', () => {
  const source = `const std=@import("std");const T=[0:0]u0;fn outer(n:T)void{const x=n;const S=struct{fn get()T{return x;}};_=S.get();std.debug.print("ok",.{});}pub fn main()void{outer(.{});}`;
  expect(executeProgram('zig', source)).toMatchObject({ kind: 'executed', stderr: 'ok', uncaughtException: undefined });
});

test.each(['u8', 'u16'])('discarded undefined array elements require only length metadata: %s', (type) => {
  const source = `const std=@import("std");pub fn main()void{const p:*[2]${type}=undefined;var n:u8=0;for(p)|_|{n+=1;}std.debug.print("{}",.{n});}`;
  expect(executeProgram('zig', source)).toMatchObject({ kind: 'executed', stderr: '2', uncaughtException: undefined });
});

test.each(['n+=item.*;', 'item.*=7;', 'const q:*const u8=item;n+=q.*;', 'const q=item;n+=q.*;'])(
  'undefined array pointer captures reject actual memory access: %s',
  (access) => {
    const source = `pub fn main()void{const p:*[2]u8=undefined;var access=false;_=&access;var n:u8=0;for(p)|*item|{if(access){${access}}n+=1;}_=n;}`;
    expect(executeProgram('zig', source)).toMatchObject({ kind: 'compileError' });
  }
);

test('unknown array pointer captures keep memory checks at runtime', () => {
  const source = `pub fn main()void{var p:*[2]u8=undefined;_=&p;var access=false;_=&access;for(p)|*item|{if(access){item.*=7;}}}`;
  expect(executeProgram('zig', source)).toMatchObject({ kind: 'executed', uncaughtException: undefined });
  expect(executeProgram('zig', source.replace('var access=false', 'var access=true'))).toMatchObject({
    kind: 'executed',
    uncaughtException: 'Segmentation fault',
  });
});

test.each([
  [1, 'oom:0|'],
  [3, 'first|oom:0|'],
  [140, 'first|second|third|abcdef:6|free:0|'],
])('allocPrint applies allocator failures during writes with capacity %s', (capacity, expected) => {
  const source = `const std=@import("std");const P=struct{pub fn format(_:P,w:*std.Io.Writer)std.Io.Writer.Error!void{try w.writeAll("ab");std.debug.print("first|",.{});try w.writeAll("cd");std.debug.print("second|",.{});try w.writeAll("ef");std.debug.print("third|",.{});}};pub fn main()void{var b:[${capacity}]u8=undefined;var f=std.heap.FixedBufferAllocator.init(&b);const s=std.fmt.allocPrint(f.allocator(),"{f}",.{P{}}) catch {std.debug.print("oom:{}|",.{f.end_index});return;};std.debug.print("{s}:{}|",.{s,f.end_index});f.allocator().free(s);std.debug.print("free:{}|",.{f.end_index});}`;
  expect(executeProgram('zig', source)).toMatchObject({
    kind: 'executed',
    stderr: expected,
    uncaughtException: undefined,
  });
});

test('allocPrint evaluates arguments before initial allocation and frees failed formatter buffers', () => {
  const source = `const std=@import("std");const P=struct{pub fn format(_:P,w:*std.Io.Writer)std.Io.Writer.Error!void{_=w;std.debug.print("format|",.{});return error.WriteFailed;}};fn make()P{std.debug.print("arg|",.{});return .{};}pub fn main()void{var b:[3]u8=undefined;var f=std.heap.FixedBufferAllocator.init(&b);_=std.fmt.allocPrint(f.allocator(),"{f}",.{make()}) catch {};std.debug.print("{}",.{f.end_index});}`;
  expect(executeProgram('zig', source)).toMatchObject({
    kind: 'executed',
    stderr: 'arg|format|0',
    uncaughtException: undefined,
  });
  expect(executeProgram('zig', source.replace('[3]u8', '[1]u8'))).toMatchObject({
    kind: 'executed',
    stderr: 'arg|0',
    uncaughtException: undefined,
  });
});

test.each([
  ['const a:[410000]u8=@splat(97);', '{s}', '&a', '410000'],
  ['const a:[205000]u8=@splat(97);', '{s}{s}', '&a,&a', '410000'],
  ['', '{s: >410000}', '""', '410000'],
  ['const a:[102500]u8=@splat(0);', '{q}', '&a', '410002'],
  ['const a:[307500]u8=@splat(97);', '{b64}', '&a', '410000'],
  ['', '{x:.1000001}', 'std.math.inf(f64)', '3'],
  ['', '{x:.1000001}', 'std.math.nan(f64)', '3'],
])('fmt.count discards formatted bytes while retaining the count (%#)', (declaration, format, args, expected) => {
  const source = `const std=@import("std");pub fn main()void{${declaration}const n=std.fmt.count("${format}",.{${args}});std.debug.print("{}",.{n});}`;
  expect(executeProgram('zig', source)).toMatchObject({
    kind: 'executed',
    stderr: expected,
    uncaughtException: undefined,
  });
});

test('fmt.count shares its discarding writer through nested format calls and splats', () => {
  const source = `const std=@import("std");const P=struct{pub fn format(_:P,w:*std.Io.Writer)std.Io.Writer.Error!void{try w.splatByteAll(97,250000);std.debug.print("first|",.{});try w.print("{s: >250000}",.{""});try w.writeAll("xy");std.debug.print("last|",.{});}};pub fn main()void{std.debug.print("{}",.{std.fmt.count("{f}",.{P{}})});}`;
  expect(executeProgram('zig', source)).toMatchObject({
    kind: 'executed',
    stderr: 'first|last|500002',
    uncaughtException: undefined,
  });
});

test('fmt.count limits formatting work without applying an output limit', () => {
  const source = `const std=@import("std");pub fn main()void{_=std.fmt.count("{s: >1000001}",.{""});}`;
  expect(executeProgram('zig', source)).toMatchObject({ kind: 'limitExceeded', limit: 'operations' });
});

test.each(['insertion', 'heap', 'pdq', 'block', 'isSorted'])(
  'sort callback %s must be known during compilation',
  (method) => {
    const source = `const std=@import("std");fn less(_:void,a:u8,b:u8)bool{return a<b;}fn greater(_:void,a:u8,b:u8)bool{return a>b;}pub fn main()void{var flag=true;_=&flag;var a=[_]u8{2,1};_=std.sort.${method}(u8,&a,{},if(flag) less else greater);}`;
    expect(executeProgram('zig', source)).toMatchObject({ kind: 'compileError' });
  }
);

test.each(['enum{u8,bool}', 'enum(u8){u8=3,bool=5}'])('enum fields retain builtin-type token names: %s', (type) => {
  const source = `const std=@import("std");const E=${type};pub fn main()void{const x:E=.u8;const y:E=.bool;std.debug.print("{t}:{} {t}:{}",.{x,@intFromEnum(x),y,@intFromEnum(y)});}`;
  expect(executeProgram('zig', source)).toMatchObject({
    kind: 'executed',
    stderr: type.includes('=') ? 'u8:3 bool:5' : 'u8:0 bool:1',
    uncaughtException: undefined,
  });
});

test('union tag conversions reuse the validated enum field order and explicit values', () => {
  const count = 5000;
  const tags = Array.from({ length: count }, (_, i) => `t${i}=${2 * i + 1}`).join(',');
  const fields = Array.from({ length: count }, (_, i) => `t${i}:u8`).join(',');
  const source = `const std=@import("std");const E=enum(u16){${tags}};const U=union(E){${fields}};pub fn main()void{var u:U=.{.t${count - 1}=1};_=&u;var n:u64=0;for(0..100000)|_|{const e:E=u;n+=@intFromEnum(e);n+=@intFromEnum(u);}std.debug.print("{}",.{n});}`;
  expect(executeProgram('zig', source)).toMatchObject({
    kind: 'executed',
    stderr: '1999800000',
    uncaughtException: undefined,
  });
});

test.each(['[80000]u8', 'struct{data:[80000]u8}'])('union tag changes account for fresh %s payloads', (type) => {
  const value = type.startsWith('struct') ? '.{.data=@splat(1)}' : '@splat(1)';
  const source = `const U=union(enum){a:${type},b:void};pub fn main()void{var u:U=.{.b={}};for(0..60)|_|{u=.{.a=${value}};u=.{.b={}};}_=&u;}`;
  expect(executeProgram('zig', source)).toMatchObject({ kind: 'limitExceeded' });
});

test('zero-bit union payload changes remain bounded without consuming aggregate slots', () => {
  const source = `const std=@import("std");const U=union(enum){a:struct{},b:void};pub fn main()void{var u:U=.{.b={}};var n:u16=0;for(0..1000)|_|{u=.{.a=.{}};u=.{.b={}};n+=1;}_=&u;std.debug.print("{}",.{n});}`;
  expect(executeProgram('zig', source)).toMatchObject({
    kind: 'executed',
    stderr: '1000',
    uncaughtException: undefined,
  });
});

test.each([
  ['const q:?*u8=item;', '_=q.?;'],
  ['const q=.{.p=item,.n=make()};', 'q.p.*=7;'],
  ['const s=.{.p=item,.n=make()};const q=.{.inner=s};', 'q.inner.p.*=7;'],
  ['const s=.{item,make()};const q=s ++ .{@as(u8,1)};', 'q[0].*=7;'],
  ['const q:error{}!*u8=item;const x=try q;', 'x.*=7;'],
])('constructor fields and payloads retain known undefined pointer facts (%#)', (declaration, access) => {
  const source = `const std=@import("std");const S=struct{n:u8,p:*u8};fn make()u8{std.debug.print("m",.{});return 1;}fn other()*u8{return undefined;}pub fn main()!void{const p:*[2]u8=undefined;var access=false;_=&access;for(p)|*item|{${declaration}if(access){${access}}}}`;
  expect(executeProgram('zig', source)).toMatchObject({ kind: 'compileError' });
});

test.each([
  'var q=.{.p=item,.n=make()};_=&q;if(access){q.p.*=7;}',
  'const q=if(access) item else item;if(access){q.*=7;}',
  'const q=through(item);if(access){q.*=7;}',
  'const q=[_]*u8{item,other()};if(access){q[1].*=7;}',
])('mutation, branch and call barriers retain runtime-only pointer checks (%#)', (body) => {
  const source = `const std=@import("std");fn make()u8{return 1;}fn other()*u8{return undefined;}fn through(p:*u8)*u8{return p;}pub fn main()void{const p:*[2]u8=undefined;var access=false;_=&access;var n:u8=0;for(p)|*item|{${body}n+=1;}std.debug.print("{}",.{n});}`;
  expect(executeProgram('zig', source)).toMatchObject({ kind: 'executed', stderr: '2', uncaughtException: undefined });
});

test('partial constant fields retain constructor effects and runtime field addresses', () => {
  const source = `const std=@import("std");fn make()u8{std.debug.print("m|",.{});return 1;}pub fn main()void{const q=.{.n=make(),.length=@as(usize,2),.other=@as(usize,2)};const A=[q.length]u8;var a:A=undefined;_=&a;const p=&q.length;std.debug.print("{} {} {}",.{p==&q.length,p!=&q.other,a.len});}`;
  expect(executeProgram('zig', source)).toMatchObject({
    kind: 'executed',
    stderr: 'm|true true 2',
    uncaughtException: undefined,
  });
});

test.each([
  ['[0]u8', '[]u8', 'for(s)|_|{n+=1;}', '0'],
  ['[2]void', '[]void', 'for(s)|_|{n+=1;}', '4'],
  ['[2]u0', '[]u0', 'for(s)|v|{n+=1;n+=v;}', '4'],
  ['[0]u8', '[]u8', 'const q:?[]u8=s;n+=q.?.len;', '0'],
])('constructed %s slice headers stay valid with undefined zero-byte addresses', (array, slice, body, expected) => {
  const source = `const std=@import("std");pub fn main()void{const p:*[2]${array}=undefined;var n:usize=0;for(p)|*item|{const s:${slice}=item;${body}}std.debug.print("{}",.{n});}`;
  expect(executeProgram('zig', source)).toMatchObject({
    kind: 'executed',
    stderr: expected,
    uncaughtException: undefined,
  });
});

test('constructed nonempty slice headers allow length and discarded-element operations', () => {
  const source = `const std=@import("std");pub fn main()void{const p:*[2]u8=undefined;const s:[]u8=p;var n:usize=s.len;for(s)|_|{n+=1;}std.debug.print("{}",.{n});}`;
  expect(executeProgram('zig', source)).toMatchObject({ kind: 'executed', stderr: '4', uncaughtException: undefined });
  expect(executeProgram('zig', source.replace('for(s)|_|{n+=1;}', 'for(s)|v|{n+=v;}'))).toMatchObject({
    kind: 'compileError',
  });
  expect(executeProgram('zig', source.replace('const s:[]u8=p;', 'const s:[]u8=undefined;'))).toMatchObject({
    kind: 'compileError',
  });
});

test('split iterator views preserve exact virtual usize lengths across state changes', () => {
  const source = `const std=@import("std");pub fn main(init:std.process.Init)!void{var a:std.ArrayList(void)=.empty;try a.append(init.gpa,{});var it=std.mem.splitScalar(void,a.allocatedSlice(),{});std.debug.print("{}|{}|",.{it.rest().len,it.peek().?.len});_=it.next();std.debug.print("{}|",.{it.rest().len});it.reset();std.debug.print("{}|",.{it.first().len});var spare=std.mem.splitScalar(void,a.unusedCapacitySlice(),{});_=spare.next();std.debug.print("{}",.{spare.rest().len});}`;
  expect(executeProgram('zig', source)).toMatchObject({
    kind: 'executed',
    stderr: '18446744073709551615|0|18446744073709551614|0|18446744073709551613',
    uncaughtException: undefined,
  });
});

test.each(['splitScalar', 'tokenizeScalar'])(
  '%s retains ordinary iterator views after peeking and resetting',
  (method) => {
    const source = `const std=@import("std");pub fn main()void{var it=std.mem.${method}(u8,"a,b",',');std.debug.print("{s}|{s}|{s}|",.{it.peek().?,it.next().?,it.rest()});it.reset();std.debug.print("{s}",.{it.next().?});}`;
    expect(executeProgram('zig', source)).toMatchObject({
      kind: 'executed',
      stderr: 'a|a|b|a',
      uncaughtException: undefined,
    });
  }
);

test('discarding formatter flushes drain bytes while preserving total counts', () => {
  const source = `const std=@import("std");const P=struct{pub fn format(_:P,w:*std.Io.Writer)std.Io.Writer.Error!void{try w.writeAll("abc");try w.flush();std.debug.print("{}|",.{w.buffered().len});try w.flush();try w.writeAll("de");std.debug.print("{}|",.{w.buffered().len});}};pub fn main()void{std.debug.print("{}",.{std.fmt.count("{f}",.{P{}})});}`;
  expect(executeProgram('zig', source)).toMatchObject({
    kind: 'executed',
    stderr: '0|2|5',
    uncaughtException: undefined,
  });
});

test.each(['127,1,-1', '-128,-1,127,3'])(
  'weighted integer proportions check intermediate signed overflow: %s',
  (weights) => {
    const source = `const std=@import("std");pub fn main()void{var p=std.Random.DefaultPrng.init(1);var a=[_]i8{${weights}};_=&a;_=p.random().weightedIndex(i8,&a);}`;
    expect(executeProgram('zig', source)).toMatchObject({
      kind: 'executed',
      uncaughtException: 'panic: integer overflow',
    });
  }
);

test.each(['void', 'u0', 'struct{}', '[3]struct{}'])(
  'zero-sized %s concatenations and array copies retain virtual exact lengths',
  (type) => {
    const source = `const std=@import("std");const T=${type};fn part(a:[]T)[]T{std.debug.print("p|",.{});return a;}fn size(a:[2000000000]T)usize{return a.len;}pub fn main(init:std.process.Init)!void{const a=try init.gpa.alloc(T,1000000000);const b=try std.mem.concat(init.gpa,T,&.{part(a),part(a)});const x=b[0..2000000000].*;var y=x;y=x;const z=.{.data=y};std.debug.print("{} {} {}",.{b.len,z.data.len,size(y)});}`;
    expect(executeProgram('zig', source)).toMatchObject({
      kind: 'executed',
      stderr: 'p|p|2000000000 2000000000 2000000000',
      uncaughtException: undefined,
    });
  }
);

test.each(['void', 'u0', 'struct{}'])(
  'zero-sized %s array constructors and concatenations evaluate arguments without expanding data',
  (type) => {
    const source = `const std=@import("std");const T=${type};fn make()T{std.debug.print("m|",.{});return std.mem.zeroes(T);}pub fn main()void{const a:[1000000000]T=@splat(make());const b:[1000000000]T=undefined;const c=a ++ b;const z=std.mem.zeroes([1000000000]T);std.debug.print("{} {}",.{c.len,z.len});}`;
    expect(executeProgram('zig', source)).toMatchObject({
      kind: 'executed',
      stderr: 'm|2000000000 1000000000',
      uncaughtException: undefined,
    });
  }
);

test('zero-sized array copies retain exact runtime bounds', () => {
  const source = `const std=@import("std");pub fn main(init:std.process.Init)!void{const a=try init.gpa.alloc(u0,1000000001);const x=a[0..1000000001].*;var index:usize=1000000001;_=&index;_=x[index];}`;
  expect(executeProgram('zig', source)).toMatchObject({
    kind: 'executed',
    uncaughtException: 'panic: index out of bounds: index 1000000001, len 1000000001',
  });
});

test('zero-sized concatenation checks usize overflow before constructing a result', () => {
  const source = `const std=@import("std");pub fn main(init:std.process.Init)!void{var a:std.ArrayList(void)=.empty;try a.append(init.gpa,{});_=try std.mem.concat(init.gpa,void,&.{a.allocatedSlice(),a.items});}`;
  expect(executeProgram('zig', source)).toMatchObject({
    kind: 'executed',
    uncaughtException: 'panic: integer overflow',
  });
});

test('nonzero array copies and concatenations retain storage and allocator limits', () => {
  const source = `const std=@import("std");pub fn main(init:std.process.Init)!void{const a=try init.gpa.alloc(u8,600000);_=try std.mem.concat(init.gpa,u8,&.{a,a});}`;
  expect(executeProgram('zig', source)).toMatchObject({ kind: 'executed', uncaughtException: 'error: OutOfMemory' });
  expect(executeProgram('zig', `pub fn main()void{const a:[1000001]u8=@splat(0);_=a;}`)).toMatchObject({
    kind: 'limitExceeded',
    limit: 'storage',
  });
});

test.each([
  'const q:S=.{.p=item,.n=make()};if(access){n+=q.p.*;}',
  'const q=[_]*u8{item,other()};if(access){n+=q[0].*;}',
  'const a=.{item,other()};const q:[2]*u8=a;if(access){n+=q[0].*;}',
  'const q:U=.{.s=.{.p=item,.n=make()}};if(access){n+=q.s.p.*;}',
  'const q:?S=.{.p=item,.n=make()};if(access){n+=q.?.p.*;}',
  'const q:?S=.{.p=item,.n=make()};if(q)|s|{if(access){n+=s.p.*;}}',
  'const q:?S=.{.p=item,.n=make()};const s=q orelse unreachable;if(access){n+=s.p.*;}',
  'const q:error{}!S=.{.p=item,.n=make()};const s=q catch unreachable;if(access){n+=s.p.*;}',
])('runtime aggregate boundaries retain runtime pointer diagnostics (%#)', (body) => {
  const source = `const std=@import("std");const S=struct{p:*u8,n:u8};const U=union(enum){s:S,n:u8};fn make()u8{return 1;}fn other()*u8{return undefined;}pub fn main()void{const p:*[2]u8=undefined;var access=false;_=&access;var n:u8=0;for(p)|*item|{${body}n+=1;}std.debug.print("{}",.{n});}`;
  expect(executeProgram('zig', source)).toMatchObject({ kind: 'executed', stderr: '2', uncaughtException: undefined });
  expect(executeProgram('zig', source.replace('var access=false', 'var access=true'))).toMatchObject({
    kind: 'executed',
    uncaughtException: 'Segmentation fault',
  });
});

test.each([
  ['u8', 's[1..2]'],
  ['void', 's[0..2]'],
  ['u0', 's[1..]'],
  ['u0', 's[0..2:0]'],
  ['u0', 's[0..0:0]'],
])('nonempty or sentinel %s reslices require a defined data pointer: %s', (type, view) => {
  const source = `pub fn main()void{const p:*[2]${type}=undefined;const s:[]${type}=p;_=${view};}`;
  expect(executeProgram('zig', source)).toMatchObject({ kind: 'compileError' });
});

test.each(['u8', 'void', 'u0'])('empty %s reslices need only their valid headers', (type) => {
  const source = `const std=@import("std");pub fn main()void{const p:*[2]${type}=undefined;const s:[]${type}=p;std.debug.print("{}",.{s[0..0].len});}`;
  expect(executeProgram('zig', source)).toMatchObject({ kind: 'executed', stderr: '0', uncaughtException: undefined });
});

test.each(['[:&x]const *const u8', '[1:&x]*const u8'])(
  'sentinel pointer collections coerce readonly elements by address: %s',
  (target) => {
    const value = target.startsWith('[:') ? '&a' : 'a';
    const source = `const std=@import("std");var x:u8=1;var y:u8=2;pub fn main()void{const a=[_:&x]*u8{&x};const s:${target}=${value};std.debug.print("{} {}",.{s[0].*,s[1]==&x});}`;
    expect(executeProgram('zig', source)).toMatchObject({
      kind: 'executed',
      stderr: '1 true',
      uncaughtException: undefined,
    });
    expect(
      executeProgram('zig', source.replace(`const s:${target}`, `const s:${target.replace('&x', '&y')}`))
    ).toMatchObject({ kind: 'compileError' });
  }
);

test.each(['@memcpy(&b,&a)', '@memmove(&b,&a)', '@memset(&b,a[0])'])(
  'memory builtin charges nested aggregate transfers: %s',
  (operation) => {
    const source = `const P=struct{a:[1000]u8};pub fn main()void{const a=[_]P{.{.a=@splat(1)},.{.a=@splat(2)}};var b=[_]P{.{.a=@splat(0)},.{.a=@splat(0)}};for(0..300)|_|{${operation};}}`;
    expect(executeProgram('zig', source)).toMatchObject({ kind: 'limitExceeded', limit: 'operations' });
  }
);

test('sign derives the one-bit signed result and checks its intermediate casts', () => {
  const source = `const std=@import("std");pub fn main()void{var x:i1=0;_=&x;const y:i1=std.math.sign(x);std.debug.print("{}",.{y});}`;
  expect(executeProgram('zig', source)).toMatchObject({ kind: 'executed', stderr: '0', uncaughtException: undefined });
  expect(executeProgram('zig', source.replace('var x:i1=0', 'var x:i1=-1'))).toMatchObject({
    kind: 'executed',
    uncaughtException: 'panic: integer does not fit in destination type',
  });
});

test.each([
  ['const P=struct{x:u8,y:u8};', 'var p:?P=null;p=.{.x=1,.y=p.?.x};', 'p.?.x,p.?.y'],
  ['', 'var p:?[2]u8=null;p=.{1,p.?[0]};', 'p.?[0],p.?[1]'],
  [
    'const P=struct{x:u8,y:u8};const U=union(enum){s:P,n:u8};',
    'var p:?U=null;p=.{.s=.{.x=1,.y=p.?.s.x}};',
    'p.?.s.x,p.?.s.y',
  ],
])(
  'optional aggregate initialization establishes its result location before field effects (%#)',
  (types, body, args) => {
    const source = `const std=@import("std");${types}pub fn main()void{${body}std.debug.print("{} {}",.{${args}});}`;
    expect(executeProgram('zig', source)).toMatchObject({
      kind: 'executed',
      stderr: '1 1',
      uncaughtException: undefined,
    });
  }
);

test('runtime enum lookup indexes preserve explicit tags, names and absent values', () => {
  const source = `const std=@import("std");const E=enum(u16){a=3,@"__proto__"=700,@"日本語"=900};pub fn main()void{var n:u16=700;_=&n;const a:E=@enumFromInt(n);std.debug.print("{s}|{s}|{t}|{t}|{}",.{@tagName(a),std.enums.tagName(E,a).?,std.enums.fromInt(E,n).?,std.meta.stringToEnum(E,"日本語").?,std.enums.fromInt(E,701)==null});}`;
  expect(executeProgram('zig', source)).toMatchObject({
    kind: 'executed',
    stderr: '__proto__|__proto__|__proto__|日本語|true',
    uncaughtException: undefined,
  });
  expect(executeProgram('zig', source.replace('n:u16=700', 'n:u16=701'))).toMatchObject({
    kind: 'executed',
    uncaughtException: 'panic: invalid enum value',
  });
});

test.each(['[1:2]u8{8}', '[1]u8{8}'])('array pointer peers intersect sentinel guarantees with %s', (other) => {
  for (const reverse of [false, true]) {
    const a = '[1:1]u8{9}';
    const source = `const std=@import("std");pub fn main()void{const a=${reverse ? other : a};const b=${reverse ? a : other};var flag=false;_=&flag;const p=if(flag) &a else &b;std.debug.print("{} {}",.{p.len,p[0]});}`;
    expect(executeProgram('zig', source)).toMatchObject({
      kind: 'executed',
      stderr: reverse ? '1 9' : '1 8',
      uncaughtException: undefined,
    });
    expect(executeProgram('zig', source.replace('p[0]', 'p[1]'))).toMatchObject({ kind: 'compileError' });
  }
});

test.each(['struct{}', 'enum{a}', 'union(enum){a:void}'])(
  'declared %s types share the canonical metatype with builtin type expressions',
  (type) => {
    const init = type.startsWith('struct') ? 'S{}' : type.startsWith('enum') ? '@as(S,.a)' : '@as(S,.{.a={}})';
    const source = `const std=@import("std");const S=${type};pub fn main()void{std.debug.print("{} {} {}",.{@TypeOf(${init})==S,S==u8,S==S});}`;
    expect(executeProgram('zig', source)).toMatchObject({
      kind: 'executed',
      stderr: 'true false true',
      uncaughtException: undefined,
    });
  }
);

test('star formatting renders pointer types without dereferencing their data', () => {
  const source = `const std=@import("std");const P=struct{x:u8};pub fn main()void{var a=[_]u8{65,66};var p:*P=undefined;_=&p;const s:[]u8=&a;const q:?*u8=null;std.debug.print("{*}|{*}|{*}|{*}|{*: >20}",.{&a,p,s,q,&a});}`;
  expect(executeProgram('zig', source)).toMatchObject({
    kind: 'executed',
    stderr: '[2]u8@0|main.P@0|u8@0|*u8@0|[2]u8@0',
    uncaughtException: undefined,
  });
});

test('any formatting rejects width and precision for unbounded pointer addresses', () => {
  for (const [pointer, format] of [
    ['[*]u8', '{any:20}'],
    ['[*c]u8', '{any:.2}'],
  ]) {
    const source = `const std = @import("std");
pub fn main() void {
    var values = [_]u8{ 1, 2 };
    const ptr: ${pointer} = &values;
    std.debug.print("${format}", .{ptr});
}`;
    expect(executeProgram('zig', source)).toMatchObject({
      kind: 'executed',
      stderr: '',
      uncaughtException: 'panic: reached unreachable code',
    });
  }
});

test.each(['u8', 'u16'])('inline union else excludes all explicit %s cases independently of prong order', (integer) => {
  const inline = 'inline else=>|v,tag|{if(v)std.debug.print("{t}",.{tag});},';
  for (const prongs of [`${inline}.a=>{},.c=>{},`, `.a=>{},${inline}.c=>{},`, `.a=>{},.c=>{},${inline}`]) {
    const source = `const std=@import("std");const U=union(enum){a:${integer},b:bool,c:u32};pub fn main()void{var u:U=.{.b=true};_=&u;switch(u){${prongs}}}`;
    expect(executeProgram('zig', source)).toMatchObject({
      kind: 'executed',
      stderr: 'b',
      uncaughtException: undefined,
    });
  }
});

test('ordinary union else captures the entire copied union across different payload types', () => {
  const source = `const std=@import("std");const U=union(enum){a:u8,b:bool,c:u16};pub fn main()void{var u:U=.{.b=true};_=&u;switch(u){.a=>{},else=>|v|{u=.{.c=7};std.debug.print("{} {} {}",.{v.b,@intFromEnum(v),@intFromEnum(u)});}}}`;
  expect(executeProgram('zig', source)).toMatchObject({
    kind: 'executed',
    stderr: 'true 1 2',
    uncaughtException: undefined,
  });
});

test('ordinary union else pointer captures alias the whole switched destination', () => {
  const source = `const std=@import("std");const U=union(enum){a:u8,b:bool,c:u16};pub fn main()void{var u:U=.{.b=true};_=&u;switch(u){else=>|*v|{v.b=false;std.debug.print("{} {}|",.{v.b,@intFromEnum(v.*)});},.a=>{}}std.debug.print("{}",.{u.b});}`;
  expect(executeProgram('zig', source)).toMatchObject({
    kind: 'executed',
    stderr: 'false 1|false',
    uncaughtException: undefined,
  });
});

test.each([
  ['fn f(@"_":anytype)@TypeOf(@"_"){return @"_";}', 'f(@as(u8,3))', '3'],
  ['fn f(@"_":anytype,y:@TypeOf(@"_"))@TypeOf(@"_"){return y;}', 'f(@as(u8,3),7)', '7'],
])('quoted underscore signature parameters retain dependent types (%#)', (declaration, call, expected) => {
  const source = `const std=@import("std");${declaration}pub fn main()void{std.debug.print("{}",.{${call}});}`;
  expect(executeProgram('zig', source)).toMatchObject({
    kind: 'executed',
    stderr: expected,
    uncaughtException: undefined,
  });
});

test.each([
  ['??', 'null', 'p.?.?.x,p.?.?.y'],
  ['??', '@as(?P,null)', 'p.?.?.x,p.?.?.y'],
  ['???', 'null', 'p.?.?.?.x,p.?.?.?.y'],
  ['???', '@as(??P,@as(?P,null))', 'p.?.?.?.x,p.?.?.?.y'],
])('nested %s optional result locations publish every layer from %s', (wrappers, initial, args) => {
  const access = `p${'.?'.repeat(wrappers.length)}.x`;
  const source = `const std=@import("std");const P=struct{x:u8,y:u8};pub fn main()void{var p:${wrappers}P=${initial};p=.{.x=1,.y=${access}};std.debug.print("{} {} {}",.{p==null,${args}});}`;
  expect(executeProgram('zig', source)).toMatchObject({
    kind: 'executed',
    stderr: 'false 1 1',
    uncaughtException: undefined,
  });
});

test('nested optional array and union result locations retain destination pointers', () => {
  const source = `const std=@import("std");const U=union(enum){a:[2]u8,b:void};pub fn main()void{var p:??U=@as(?U,null);p=.{.a=.{1,p.?.?.a[0]}};const q=&p.?.?.a[0];p=.{.a=.{2,p.?.?.a[0]}};std.debug.print("{} {} {}",.{q.*,p.?.?.a[0],p.?.?.a[1]});}`;
  expect(executeProgram('zig', source)).toMatchObject({
    kind: 'executed',
    stderr: '2 2 2',
    uncaughtException: undefined,
  });
});

test.each(['f64', 'f128'])('opposite signed-zero %s sentinel peers retain only their common bound', (type) => {
  for (const reverse of [false, true]) {
    const a = reverse ? '-0.0' : '0.0',
      b = reverse ? '0.0' : '-0.0';
    const source = `const std=@import("std");pub fn main()void{const a=[1:${a}]${type}{1};const b=[1:${b}]${type}{2};var flag=false;_=&flag;const p=if(flag)&a else &b;std.debug.print("{} {}",.{p.len,@TypeOf(p)==*const[1]${type}});}`;
    expect(executeProgram('zig', source)).toMatchObject({
      kind: 'executed',
      stderr: '1 true',
      uncaughtException: undefined,
    });
    expect(executeProgram('zig', source.replace('p.len', 'p[1]'))).toMatchObject({ kind: 'compileError' });
    const coercion = `pub fn main()void{const a=[1:${a}]${type}{1};const p:[:${b}]const ${type}=&a;_=p;}`;
    expect(executeProgram('zig', coercion)).toMatchObject({ kind: 'compileError' });
  }
});

test.each(['f64', 'f128'])('equivalent same-sign %s sentinels retain their type guarantee', (type) => {
  const source = `const std=@import("std");pub fn main()void{const a=[1:-0.0]${type}{1};const b=[1:-0x0p0]${type}{2};var flag=false;_=&flag;const p=if(flag)&a else &b;const s:[:-0.0]const ${type}=p;std.debug.print("{d}",.{s[1]});}`;
  expect(executeProgram('zig', source)).toMatchObject({ kind: 'executed', stderr: '-0', uncaughtException: undefined });
});

test.each(['u8', 'void', 'u0'])('runtime %s view extents do not imply a nonempty compile-time read', (type) => {
  for (const view of ['s[i..i]', 's[0..i]'])
    for (const index of [0, 1]) {
      const source = `const std=@import("std");pub fn main()void{const p:*[2]${type}=undefined;const s:[]${type}=p;var i:usize=${index};_=&i;const q=${view};std.debug.print("{}",.{q.len});}`;
      expect(executeProgram('zig', source)).toMatchObject({
        kind: 'executed',
        stderr: view === 's[i..i]' ? '0' : String(index),
        uncaughtException: undefined,
      });
    }
  const bounds = `pub fn main()void{const p:*[2]${type}=undefined;const s:[]${type}=p;var i:usize=3;_=&i;_=s[0..i];}`;
  expect(executeProgram('zig', bounds)).toMatchObject({
    kind: 'executed',
    uncaughtException: 'panic: index out of bounds: index 3, len 2',
  });
});

test('runtime zero-bit sentinel views validate bounds without a compile-time data read', () => {
  const source = `const std=@import("std");pub fn main()void{const p:*[2]u0=undefined;const s:[]u0=p;var i:usize=0;_=&i;std.debug.print("{}",.{s[0..i:0].len});}`;
  expect(executeProgram('zig', source)).toMatchObject({ kind: 'executed', stderr: '0', uncaughtException: undefined });
});

test.each(['void', 'struct{}', 'u0', '[2]struct{}'])(
  'byte-backed %s array fields retain virtual lengths through reads, copies and stores',
  (type) => {
    const source = `const std=@import("std");const T=${type};const P=struct{a:[4294967296]T,b:u8};pub fn main()!void{var buf:[64]u8=undefined;var f=std.heap.FixedBufferAllocator.init(&buf);const p=try f.allocator().create(P);p.b=3;const x=p.*;p.a=undefined;p.b=7;std.debug.print("{} {} {} {} {} {}",.{p.a.len,x.a.len,x.b,p.b,buf[0],&p.a[0]==&p.a[4294967295]});}`;
    expect(executeProgram('zig', source)).toMatchObject({
      kind: 'executed',
      stderr: '4294967296 4294967296 3 7 7 true',
      uncaughtException: undefined,
    });
  }
);

test.each([
  ['[4294967296]void', 'p.a=undefined;', 'p.a'],
  ['?[4294967296]void', 'const seed:[4294967296]void=undefined;p.a=seed;', 'p.a.?'],
  ['union(enum){v:[4294967296]void,n:u8}', 'p.a=.{.v=undefined};', 'p.a.v'],
])('byte-backed zero-data arrays stay virtual inside %s', (field, initialize, access) => {
  const source = `const std=@import("std");const P=struct{a:${field},b:u8};pub fn main()!void{var buf:[64]u8=undefined;var f=std.heap.FixedBufferAllocator.init(&buf);const p=try f.allocator().create(P);${initialize}p.b=5;const a=${access};std.debug.print("{any}|{} {}",.{a[4294967295],a.len,p.b});}`;
  expect(executeProgram('zig', source)).toMatchObject({
    kind: 'executed',
    stderr: 'void|4294967296 5',
    uncaughtException: undefined,
  });
});

test('lazy byte-backed record arrays preserve initialized values through reallocation', () => {
  const source = `const std=@import("std");const P=struct{a:[4294967296]void,b:u8};pub fn main()!void{var buf:[64]u8=undefined;var f=std.heap.FixedBufferAllocator.init(&buf);var a=try f.allocator().alloc(P,2);a[0].b=3;a[1].b=5;a=try f.allocator().realloc(a,4);a[2].b=7;std.debug.print("{} {} {} {}",.{a[0].b,a[1].b,a[2].b,a.len});}`;
  expect(executeProgram('zig', source)).toMatchObject({
    kind: 'executed',
    stderr: '3 5 7 4',
    uncaughtException: undefined,
  });
});

test('byte-backed union tags reuse their budgeted ordinal index', () => {
  const fields = Array.from({ length: 10_000 }, (_, i) => `f${i}:void`).join(',');
  const source = `const std=@import("std");const U=union(enum){${fields}};pub fn main()!void{var buf:[64]u8=undefined;var f=std.heap.FixedBufferAllocator.init(&buf);const p=try f.allocator().create(U);p.*=.{.f9999={}};var n:u64=0;for(0..50000)|_|{n+=@intFromEnum(p.*);}std.debug.print("{}",.{n});}`;
  expect(executeProgram('zig', source)).toMatchObject({
    kind: 'executed',
    stderr: '499950000',
    uncaughtException: undefined,
  });
});

test.each(['u8', 'void', 'u0'])(
  'effectful known %s slice bounds retain static extent diagnostics and effects',
  (type) => {
    for (const bound of [
      '(if(get()) |_| @as(usize,1) else |_| unreachable)',
      '@as(usize,(if(get()) |_| 1 else |_| unreachable))',
    ]) {
      const prefix = `const std=@import("std");fn get()error{}!u8{std.debug.print("g",.{});return 0;}pub fn main()void{`;
      const view = `const s:[]${type}=p;const q=s[0..${bound}];std.debug.print("{} {}",.{q.len,@TypeOf(q)==*[1]${type}});}`;
      expect(executeProgram('zig', `${prefix}const p:*[2]${type}=undefined;${view}`)).toMatchObject({
        kind: 'compileError',
      });
      expect(executeProgram('zig', `${prefix}var a:[2]${type}=undefined;const p=&a;${view}`)).toMatchObject({
        kind: 'executed',
        stderr: 'g1 true',
        uncaughtException: undefined,
      });
    }
  }
);

test.each(['f80', 'f128'])('computed %s remainder sentinels use canonical finite representations', (type) => {
  for (const [value, divisor, sentinel] of [
    ['0.5', '0.5', '0.0'],
    ['-0.5', '0.5', '-0.0'],
    ['1.5', '1.0', '0.5'],
  ]) {
    const source = `const std=@import("std");pub fn main()void{const a=[_:@rem(@as(${type},${value}),@as(${type},${divisor}))]${type}{3};const b:[1:${sentinel}]${type}=a;const s:[:${sentinel}]const ${type}=&b;std.debug.print("{d}",.{s[1]});}`;
    expect(executeProgram('zig', source)).toMatchObject({
      kind: 'executed',
      stderr: sentinel === '0.0' ? '0' : sentinel === '-0.0' ? '-0' : '0.5',
      uncaughtException: undefined,
    });
  }
});

test('tag and error names share immutable backing across calls and matching names', () => {
  const source = `const std=@import("std");const E=enum{apple,banana};const F=enum{apple};const U=union(enum){apple:void};pub fn main()void{var e:E=.apple;_=&e;var f:F=.apple;_=&f;var u:U=.{.apple={}};_=&u;var err:anyerror=error.apple;_=&err;const a=@tagName(e);const b=@tagName(e);const c=@errorName(err);const d=@tagName(f);const q=@tagName(u);std.debug.print("{} {} {} {} {}",.{&a[0]==&b[0],&a[0]==&c[0],&a[0]==&d[0],&a[0]==&q[0],a[a.len]});}`;
  expect(executeProgram('zig', source)).toMatchObject({
    kind: 'executed',
    stderr: 'true true true true 0',
    uncaughtException: undefined,
  });
});

test.each(['error', 'enum'])('long %s names are reused through retained pointer identities', (kind) => {
  const name = 'x'.repeat(50_000);
  const declaration = kind === 'error' ? '' : `const E=enum{@"${name}"};`;
  const value = kind === 'error' ? `var e:anyerror=error.@"${name}";` : `var e:E=.@"${name}";`;
  const call = kind === 'error' ? '@errorName(e)' : '@tagName(e)';
  const source = `const std=@import("std");${declaration}pub fn main()void{${value}_=&e;const first=${call};var same=true;for(0..30)|_|{const next=${call};same=same and &first[0]==&next[0];}std.debug.print("{} {}",.{same,first.len});}`;
  expect(executeProgram('zig', source)).toMatchObject({
    kind: 'executed',
    stderr: `true ${name.length}`,
    uncaughtException: undefined,
  });
});

test('shared nested layouts reach storage limits without expanding the type graph', () => {
  const types = Array.from({ length: 30 }, (_, i) => `const S${i + 1}=struct{a:S${i},b:S${i}};`).join('');
  const source = `const std=@import("std");const S0=struct{x:u8};${types}pub fn main(init:std.process.Init)!void{var list:std.ArrayList(S30)=.empty;try list.ensureTotalCapacity(init.gpa,0);}`;
  expect(executeProgram('zig', source)).toMatchObject({ kind: 'limitExceeded', limit: 'storage' });
});

test('shared packed and ordinary nested layouts preserve allocator byte offsets', () => {
  const source = `const std=@import("std");const A=packed struct(u8){x:u3,y:u5};const B=extern struct{a:A,b:A};const C=extern struct{a:B,b:B};pub fn main()!void{var buf:[16]u8=undefined;var f=std.heap.FixedBufferAllocator.init(&buf);const p=try f.allocator().create(C);p.*=.{.a=.{.a=.{.x=1,.y=2},.b=.{.x=3,.y=4}},.b=.{.a=.{.x=5,.y=6},.b=.{.x=7,.y=8}}};std.debug.print("{} {} {} {}",.{buf[0],buf[1],buf[2],buf[3]});}`;
  expect(executeProgram('zig', source)).toMatchObject({
    kind: 'executed',
    stderr: '17 35 53 71',
    uncaughtException: undefined,
  });
});

test('indexed member lookup retains quoted tags, callable fields and methods', () => {
  const source = `const std=@import("std");fn next(x:u8)u8{return x+1;}const S=struct{x:u8,callback:*const fn(u8)u8,fn method(self:*S)u8{return self.x;}};const U=union(enum){@"late field":u8,callback:*const fn(u8)u8};pub fn main()void{var s=S{.x=7,.callback=&next};var u:U=.{.callback=&next};_=&u;const v=@unionInit(U,"late field",9);const tag=U.@"late field";std.debug.print("{} {} {} {} {}",.{s.method(),s.callback(3),u.callback(5),v.@"late field",@intFromEnum(tag)});}`;
  expect(executeProgram('zig', source)).toMatchObject({
    kind: 'executed',
    stderr: '7 4 6 9 0',
    uncaughtException: undefined,
  });
  expect(
    executeProgram('zig', `const U=union(enum){a:u8};pub fn main()void{_=@unionInit(U,"missing",1);}`)
  ).toMatchObject({ kind: 'compileError' });
});

test.each(['f80', 'f128'])(
  'fused %s arithmetic handles wide exponent gaps and signed zeros without repeated normalization',
  (type) => {
    const source = `const std=@import("std");pub fn main()void{var x:${type}=0x1p16000;_=&x;var ok=true;for(0..100)|_|{ok=ok and @mulAdd(${type},x,1,0)==x and @mulAdd(${type},-0.0,1,x)==x and @mulAdd(${type},x,1,-x)==0;}std.debug.print("{} {d} {d}",.{ok,@mulAdd(${type},-0.0,1,-0.0),@mulAdd(${type},-0.0,1,0.0)});}`;
    expect(executeProgram('zig', source)).toMatchObject({
      kind: 'executed',
      stderr: 'true -0 0',
      uncaughtException: undefined,
    });
  }
);

test.each(['f80', 'f128'])('fused %s exponent alignment charges arithmetic work', (type) => {
  const source = `pub fn main()void{var x:${type}=0x1p16000;var y:${type}=0x1p-16000;_=&x;_=&y;for(0..5000)|_|{_=@mulAdd(${type},x,1,y);}}`;
  expect(executeProgram('zig', source)).toMatchObject({ kind: 'limitExceeded', limit: 'operations' });
});

test('resolved collection layouts are reused across repeated runtime metadata queries', () => {
  // Compiling the large struct makes the run about 4 times as long. A walk of its fields on each query would make it
  // over 100 times as long.
  createRelativeTimeLimit(() => runLayoutQueries(10))(15);
  runLayoutQueries(30_000);
});

function runLayoutQueries(fieldCount: number): void {
  const fields = Array.from({ length: fieldCount }, (_, i) => `f${i}:u8`).join(',');
  const source = `const std=@import("std");const S=struct{${fields}};pub fn main()void{const l:std.ArrayList(S)=.empty;var total:usize=0;for(0..20000)|_|{total+=l.allocatedSlice().len;}std.debug.print("{}",.{total});}`;
  expect(executeProgram('zig', source)).toMatchObject({
    kind: 'executed',
    stderr: '0',
    uncaughtException: undefined,
  });
}

test.each(['extern', 'packed'])('%s union allocations contain only payload bytes', (layout) => {
  for (const field of ['x', 'y']) {
    const source = `const std=@import("std");const U=${layout} union{x:u64,y:${layout === 'packed' ? 'u64' : 'u32'}};pub fn main()!void{var buf:[16]u8=undefined;var f=std.heap.FixedBufferAllocator.init(&buf);const p=try f.allocator().create(U);p.*=.{.${field}=7};const q=try f.allocator().create(u64);q.*=9;std.debug.print("{} {} {} {}",.{f.end_index,p.${field},buf[0],buf[8]});}`;
    expect(executeProgram('zig', source)).toMatchObject({
      kind: 'executed',
      stderr: '16 7 7 9',
      uncaughtException: undefined,
    });
    const exact = source
      .replace('[16]u8', '[8]u8')
      .replace('const q=try f.allocator().create(u64);q.*=9;', '')
      .replace('"{} {} {} {}",.{f.end_index,p.' + field + ',buf[0],buf[8]}', '"{} {}",.{f.end_index,p.' + field + '}');
    expect(executeProgram('zig', exact)).toMatchObject({
      kind: 'executed',
      stderr: '8 7',
      uncaughtException: undefined,
    });
  }
});

test.each([
  ['struct{x:u8}', 1],
  ['[2]struct{x:u64}', 16],
])('ArrayList.initCapacity resolves %s storage before exposing its header', (type, size) => {
  const source = `const std=@import("std");pub fn main()!void{var buf:[32]u8=undefined;var f=std.heap.FixedBufferAllocator.init(&buf);const l=try std.ArrayList(${type}).initCapacity(f.allocator(),1);std.debug.print("{} {} {}",.{l.items.len,l.capacity,f.end_index});}`;
  expect(executeProgram('zig', source)).toMatchObject({
    kind: 'executed',
    stderr: `0 1 ${size}`,
    uncaughtException: undefined,
  });
});

test.each(['std.process.exit(0)', 'f()'])('container initialization rejects runtime exit through %s', (initialize) => {
  const source = `const std=@import("std");fn f()u8{std.process.exit(0);}const x=${initialize};pub fn main()void{_=x;}`;
  expect(executeProgram('zig', source)).toMatchObject({ kind: 'compileError' });
});

test('runtime process.exit retains output and normal exit handling', () => {
  expect(
    executeProgram('zig', `const std=@import("std");pub fn main()void{std.debug.print("ok",.{});std.process.exit(7);}`)
  ).toMatchObject({ kind: 'executed', stderr: 'ok', uncaughtException: undefined });
});

test.each(['apple', '日本語'])(
  'std.enums.tagName shares %s backing with the builtin and retains operand effects',
  (name) => {
    const source = `const std=@import("std");const E=enum{@"${name}"};fn next()E{std.debug.print("g",.{});return .@"${name}";}pub fn main()void{const a=std.enums.tagName(E,next()).?;const b=std.enums.tagName(E,next()).?;const c=@tagName(E.@"${name}");std.debug.print("{} {} {s}",.{&a[0]==&b[0],&a[0]==&c[0],a});}`;
    expect(executeProgram('zig', source)).toMatchObject({
      kind: 'executed',
      stderr: `ggtrue true ${name}`,
      uncaughtException: undefined,
    });
  }
);

test.each(['const s:[:0]u8="";', 'const s:*[0:7]u8=&[_:7]u8{};', 'const s:*[0]u8=&[_]u8{};'])(
  'empty constant backing cannot produce a writable pointer or sentinel view: %s',
  (initialize) => {
    expect(executeProgram('zig', `pub fn main()void{${initialize}_=s;}`)).toMatchObject({ kind: 'compileError' });
  }
);

test('empty ordinary slices retain their const exception and mutable sentinel storage stays writable', () => {
  const source = `const std=@import("std");pub fn main()void{const empty:[]u8="";var a=[0:7]u8{};const s:[:7]u8=&a;s[0]=7;std.debug.print("{} {}",.{empty.len,s[0]});}`;
  expect(executeProgram('zig', source)).toMatchObject({
    kind: 'executed',
    stderr: '0 7',
    uncaughtException: undefined,
  });
});

test.each([
  ['[]const u8', '.{}'],
  ['[]const u8', '.{1,2}'],
  ['*const[2]u8', '.{1,2}'],
])('aggregate initialization of %s requires an explicit address: %s', (type, literal) => {
  expect(executeProgram('zig', `pub fn main()void{const s:${type}=${literal};_=s;}`)).toMatchObject({
    kind: 'compileError',
  });
  expect(
    executeProgram(
      'zig',
      `const std=@import("std");pub fn main()void{const s:${type}=&${literal};std.debug.print("{}",.{s.len});}`
    )
  ).toMatchObject({ kind: 'executed', stderr: literal === '.{}' ? '0' : '2', uncaughtException: undefined });
});

test.each(['s', '&a'])('slice peers retain common sentinel guarantees with %s', (left) => {
  for (const reverse of [false, true]) {
    const source = `const std=@import("std");pub fn main()void{var a=[1:0]u8{1};const s:[:0]u8=&a;${left === '&a' ? '_=s;' : ''}const c:[:0]const u8=&a;var flag=false;_=&flag;const p=if(flag)${reverse ? 'c' : left} else ${reverse ? left : 'c'};const q:[:0]const u8=p;std.debug.print("{} {}",.{q.len,q[1]});}`;
    expect(executeProgram('zig', source)).toMatchObject({
      kind: 'executed',
      stderr: '1 0',
      uncaughtException: undefined,
    });
  }
});

test('slice peers drop incompatible sentinels', () => {
  const source = `const std=@import("std");pub fn main()void{var a=[1:0]u8{1};var b=[1:7]u8{2};const s:[:0]u8=&a;const t:[:7]const u8=&b;var flag=false;_=&flag;const p=if(flag)s else t;std.debug.print("{} {}",.{p.len,@TypeOf(p)==[]const u8});}`;
  expect(executeProgram('zig', source)).toMatchObject({
    kind: 'executed',
    stderr: '1 true',
    uncaughtException: undefined,
  });
});

test('array pointers with different lengths retain common sentinels through slice peers', () => {
  const source = `const std=@import("std");pub fn main()void{var a=[1:0]u8{1};var b=[2:0]u8{2,3};var flag=false;_=&flag;const p=if(flag)&a else &b;const s:[:0]u8=p;std.debug.print("{} {}",.{s.len,s[s.len]});}`;
  expect(executeProgram('zig', source)).toMatchObject({
    kind: 'executed',
    stderr: '2 0',
    uncaughtException: undefined,
  });
});

test.each(['a', 'b'])('inline switch checks fallthrough in every specialization after %s', (tag) => {
  const other = tag === 'a' ? 'b' : 'a';
  const source = `const std=@import("std");const U=union(enum){a:u8,b:u8};fn f(u:U)u8{switch(u){inline .${tag},.${other}=>|v,t|{_=v;if(t==.${tag})return 1;}}}pub fn main()void{std.debug.print("{}",.{f(.{.${other}=1})});}`;
  expect(executeProgram('zig', source)).toMatchObject({ kind: 'compileError' });
  expect(
    executeProgram('zig', source.replace(`if(t==.${tag})return 1;`, `if(t==.${tag}){return 1;}else{return 2;}`))
  ).toMatchObject({ kind: 'executed', stderr: '2', uncaughtException: undefined });
});

test.each(['u8', 'void', 'u0'])('effectful labeled-block %s slice bounds retain their known break result', (type) => {
  const prefix = `const std=@import("std");fn get()void{std.debug.print("g",.{});}pub fn main()void{`;
  const view = `const s:[]${type}=p;const q=s[0..(blk:{get();break :blk @as(usize,1);})];std.debug.print("{}",.{q.len});}`;
  expect(executeProgram('zig', `${prefix}const p:*[2]${type}=undefined;${view}`)).toMatchObject({
    kind: 'compileError',
  });
  expect(executeProgram('zig', `${prefix}var a:[2]${type}=undefined;const p=&a;${view}`)).toMatchObject({
    kind: 'executed',
    stderr: 'g1',
    uncaughtException: undefined,
  });
});

test('labeled blocks with differing break results retain runtime bounds and effects', () => {
  const source = `const std=@import("std");fn get()void{std.debug.print("g",.{});}pub fn main()void{const p:*[2]u8=undefined;const s:[]u8=p;var flag=false;_=&flag;const n:usize=blk:{get();if(flag)break :blk @as(usize,1);break :blk @as(usize,0);};const q=s[0..n];std.debug.print("{}",.{q.len});}`;
  expect(executeProgram('zig', source)).toMatchObject({ kind: 'executed', stderr: 'g0', uncaughtException: undefined });
});

test.each(['pub fn main()noreturn{}', 'fn f()noreturn{}pub fn main()void{f();}'])(
  'noreturn fallthrough is a compile error: %s',
  (source) => {
    expect(executeProgram('zig', source)).toMatchObject({ kind: 'compileError' });
  }
);

test('noreturn functions may terminate and unused invalid bodies stay lazy', () => {
  const source = `const std=@import("std");fn unused()noreturn{}fn done()noreturn{std.process.exit(0);}pub fn main()void{done();}`;
  expect(executeProgram('zig', source)).toMatchObject({ kind: 'executed', uncaughtException: undefined });
});

test.each(['@as(u8,true)', 'takes(true)'])(
  'known-false while skips unreachable continuation semantics: %s',
  (continuation) => {
    const source = `const std=@import("std");fn takes(x:u8)void{_=x;}pub fn main()void{while(false):(${continuation}){}std.debug.print("ok",.{});}`;
    expect(executeProgram('zig', source)).toMatchObject({
      kind: 'executed',
      stderr: 'ok',
      uncaughtException: undefined,
    });
    expect(executeProgram('zig', source.replace('while(false)', 'var flag=false;_=&flag;while(flag)'))).toMatchObject({
      kind: 'compileError',
    });
  }
);

test('arena capacity queries charge each retained allocation node', () => {
  const source = `const std=@import("std");pub fn main(init:std.process.Init)!void{var a=std.heap.ArenaAllocator.init(init.gpa);defer a.deinit();const g=a.allocator();for(0..10000)|_|{_=try g.alloc(u8,1);}for(0..120000)|_|{_=a.queryCapacity();}}`;
  expect(executeProgram('zig', source)).toMatchObject({ kind: 'limitExceeded', limit: 'operations' });
});

test.each([
  [2, 22],
  [3, 15],
])('shared union storage counts remain bounded with %s repeated children', (arity, depth) => {
  const definitions = Array.from(
    { length: depth },
    (_, index) =>
      `const U${index + 1}=union(enum){${Array.from({ length: arity }, (_, field) => `f${field}:U${index}`).join(',')}};`
  ).join('');
  const source = `const std=@import("std");const U0=union(enum){a:u8,b:u8};${definitions}pub fn main()void{var x:[1]U${depth}=undefined;_=&x;std.debug.print("ready {}",.{x.len});}`;
  expect(executeProgram('zig', source)).toMatchObject({ kind: 'executed', stderr: 'ready 1' });
});

test.each(['_=try m.fetchPut(1,x);', '_=m.fetchRemove(1);try m.put(1,x);'])(
  'hash map mutations meter aggregate snapshots and stores: %s',
  (operation) => {
    const source = `const std=@import("std");const P=struct{a:[1000]u8};pub fn main(init:std.process.Init)!void{var m=std.AutoHashMap(u8,P).init(init.gpa);defer m.deinit();const x=P{.a=@splat(1)};try m.put(1,x);for(0..600)|_|{${operation}}}`;
    expect(executeProgram('zig', source)).toMatchObject({ kind: 'limitExceeded', limit: 'operations' });
  }
);

test('hash map mutation results retain independent aggregate snapshots', () => {
  const source = `const std=@import("std");const P=struct{a:[2]u8};pub fn main(init:std.process.Init)!void{var m=std.AutoHashMap(u8,P).init(init.gpa);defer m.deinit();try m.put(1,.{.a=.{1,2}});const previous=(try m.fetchPut(1,.{.a=.{3,4}})).?;const removed=m.fetchRemove(1).?;try m.put(1,.{.a=.{5,6}});std.debug.print("{} {} {}",.{previous.value.a[1],removed.value.a[1],m.get(1).?.a[1]});}`;
  expect(executeProgram('zig', source)).toMatchObject({
    kind: 'executed',
    stderr: '2 4 6',
    uncaughtException: undefined,
  });
});

test('StringHashMap compares equal live byte views within the shared budget', () => {
  const source = `const std=@import("std");pub fn main(init:std.process.Init)!void{const a:[200000]u8=@splat(97);var b:[200000]u8=@splat(97);_=&b;var m=std.StringHashMap(u8).init(init.gpa);defer m.deinit();try m.put(&a,1);for(0..3)|_|{_=m.get(&b);}std.debug.print("ok",.{});}`;
  expect(executeProgram('zig', source)).toMatchObject({ kind: 'limitExceeded', limit: 'operations' });
});

test.each(['get', 'contains'])('StringHashMap.%s meters overlapping Wyhash reads without copying keys', (method) => {
  const prefix = 'const std=@import("std");pub fn main(init:std.process.Init)!void{';
  const lookup = `var m=std.StringHashMap(u8).init(init.gpa);defer m.deinit();try m.put("x",1);for(0..n)|_|{_=m.${method}(&a);}std.debug.print("ok",.{});}`;
  const overlapping = `${prefix}const a:[17]u8=@splat(97);const n=30000;${lookup}`;
  const large = `${prefix}const a:[150000]u8=@splat(97);const n=4;${lookup}`;
  expect(executeProgram('zig', overlapping)).toMatchObject({ kind: 'limitExceeded', limit: 'operations' });
  expect(executeProgram('zig', large)).toMatchObject({ kind: 'executed', stderr: 'ok' });
});

test('map key comparisons preserve independently backed strings and nested aggregates', () => {
  const source = `const std=@import("std");pub fn main(init:std.process.Init)!void{var s=std.StringHashMap(u8).init(init.gpa);defer s.deinit();var text=[_]u8{97,98};_=&text;try s.put("ab",7);const yes=s.get(&text).?;text[1]=99;const absent=s.get(&text)==null;var m=std.AutoHashMap([2][2]u8,u8).init(init.gpa);defer m.deinit();try m.put(.{.{1,2},.{3,4}},9);var key=[2][2]u8{.{1,2},.{3,4}};_=&key;const nested=m.get(key).?;key[1][1]=5;std.debug.print("{} {} {} {}",.{yes,absent,nested,m.get(key)==null});}`;
  expect(executeProgram('zig', source)).toMatchObject({
    kind: 'executed',
    stderr: '7 true 9 true',
    uncaughtException: undefined,
  });
});

test('aggregate std.meta.eql charges reads for both independently backed operands', () => {
  const source = `const std=@import("std");pub fn main()void{var a:[60000]u8=@splat(97);var b:[60000]u8=@splat(97);_=&a;_=&b;for(0..3)|_|{_=std.meta.eql(a,b);}}`;
  expect(executeProgram('zig', source)).toMatchObject({ kind: 'limitExceeded', limit: 'operations' });
});

test.each(['AutoHashMap(usize,u8)', 'StringHashMap(u8)'])('growing %s charges metadata initialization', (type) => {
  const source = `const std=@import("std");pub fn main(init:std.process.Init)!void{for(0..610000)|_|{}var m=std.${type}.init(init.gpa);defer m.deinit();try m.ensureTotalCapacity(100000);}`;
  expect(executeProgram('zig', source)).toMatchObject({ kind: 'limitExceeded', limit: 'operations' });
});

test('fixed-buffer maps initialize and clear metadata in the supplied buffer', () => {
  const source = `const std=@import("std");pub fn main()!void{var raw:[512]u8=@splat(255);var f=std.heap.FixedBufferAllocator.init(&raw);var m=std.AutoHashMap(u8,u8).init(f.allocator());defer m.deinit();try m.ensureTotalCapacity(20);const metadata=raw[24..24+m.capacity()];const initial=std.mem.allEqual(u8,metadata,0);try m.put(1,42);const value=m.get(1).?;const occupied=!std.mem.allEqual(u8,metadata,0);m.clearRetainingCapacity();const cleared=std.mem.allEqual(u8,metadata,0);std.debug.print("{} {} {} {}",.{initial,value,occupied,cleared});}`;
  expect(executeProgram('zig', source)).toMatchObject({ kind: 'executed', stderr: 'true 42 true true' });
});

test.each(['fixed', 'file'])('custom formatting shares %s writer aliases and pointer identity', (kind) => {
  const initialize =
    kind === 'fixed'
      ? 'var w=std.Io.Writer.fixed(&b);gp=&w;try w.print("{f}",.{P{}});std.debug.print("{s}|{} {}",.{w.buffered(),seen,same});'
      : 'var w=std.Io.File.stdout().writer(init.io,&b);gp=&w.interface;try w.interface.print("{f}",.{P{}});try w.interface.flush();std.debug.print("{} {}",.{seen,same});';
  const source = `const std=@import("std");var gp:?*std.Io.Writer=null;var seen:usize=0;var same=false;const P=struct{pub fn format(_:P,w:*std.Io.Writer)std.Io.Writer.Error!void{same=w==gp.?;try w.writeAll("a");seen=gp.?.buffered().len;try gp.?.writeAll("b");}};pub fn main(init:std.process.Init)!void{${kind === 'fixed' ? '_=init;' : ''}var b:[20]u8=undefined;${initialize}}`;
  expect(executeProgram('zig', source)).toMatchObject({
    kind: 'executed',
    stdout: kind === 'file' ? 'ab' : '',
    stderr: kind === 'fixed' ? 'ab|1 true' : '1 true',
    uncaughtException: undefined,
  });
});

test('writer buffer and end fields remain live through aliases and buffer replacement', () => {
  const source = `const std=@import("std");pub fn main()!void{var b:[8]u8=undefined;var other:[4]u8=undefined;var w=std.Io.Writer.fixed(&b);try w.writeAll("abc");std.debug.print("{} {}|",.{w.end,w.buffer.len});const end=&w.end;end.*=1;w.buffer[1]=122;w.end=2;std.debug.print("{s}|",.{w.buffered()});w.buffer=&other;w.end=0;try w.writeAll("xy");std.debug.print("{s} {}",.{w.buffered(),w.buffer.len});}`;
  expect(executeProgram('zig', source)).toMatchObject({
    kind: 'executed',
    stderr: '3 8|az|xy 4',
    uncaughtException: undefined,
  });
});

test('writer writes respect a shortened public buffer', () => {
  const source = `const std=@import("std");pub fn main()!void{var b:[8]u8=undefined;var w=std.Io.Writer.fixed(&b);w.buffer=w.buffer[0..2];w.writeAll("abc") catch |e|{std.debug.print("{s} {s}",.{@errorName(e),w.buffered()});return;};}`;
  expect(executeProgram('zig', source)).toMatchObject({
    kind: 'executed',
    stderr: 'WriteFailed ab',
    uncaughtException: undefined,
  });
});

test('const writer headers reject public field mutation', () => {
  expect(
    executeProgram(
      'zig',
      `const std=@import("std");pub fn main()void{var b:[8]u8=undefined;const w=std.Io.Writer.fixed(&b);w.end=1;}`
    )
  ).toMatchObject({ kind: 'compileError' });
});

test.each([
  ['u8', '2'],
  ['i8', '-1'],
])('tag formatting panics for unnamed %s enum values', (backing, tag) => {
  for (const declaration of ['const x:E=@enumFromInt(TAG);', 'var x:E=@enumFromInt(TAG);_=&x;']) {
    const source = `const std=@import("std");const E=enum(${backing}){a=1,_};pub fn main()void{${declaration.replace('TAG', tag)}std.debug.print("pre{t}",.{x});}`;
    expect(executeProgram('zig', source)).toMatchObject({
      kind: 'executed',
      stderr: 'pre',
      uncaughtException: 'panic: invalid enum value',
    });
  }
});

test('empty positional patterns return the supplied position without a bounds check', () => {
  const source = `const std=@import("std");pub fn main()void{var pos:usize=4;_=&pos;std.debug.print("{any} {any} {any}",.{std.mem.findPos(u8,"abc",pos,""),std.mem.indexOfPos(u8,"",9,""),std.mem.findPos(u8,"abc",1,"")});}`;
  expect(executeProgram('zig', source)).toMatchObject({
    kind: 'executed',
    stderr: '4 9 1',
    uncaughtException: undefined,
  });
});

test.each(['q.clearRetainingCapacity();', '_=q.pop();'])(
  'priority queues meter repeated aggregate transfers: %s',
  (remove) => {
    const source = `const std=@import("std");const P=struct{x:u8,a:[1000]u8};fn cmp(_:void,a:P,b:P)std.math.Order{return std.math.order(a.x,b.x);}pub fn main(init:std.process.Init)!void{var q:std.PriorityQueue(P,void,cmp)=.empty;defer q.deinit(init.gpa);const p=P{.x=1,.a=@splat(0)};for(0..600)|_|{try q.push(init.gpa,p);${remove}}}`;
    expect(executeProgram('zig', source)).toMatchObject({ kind: 'limitExceeded', limit: 'operations' });
  }
);

test.each(['comptime_int', 'comptime_float'])('checked division supports %s and inferred error sets', (type) => {
  const source = `const std=@import("std");pub fn main()void{const narrowed:error{}!${type}=std.math.divTrunc(${type},7,2);_=narrowed catch unreachable;const a=std.math.divTrunc(${type},-7,2) catch unreachable;const b=std.math.divFloor(${type},-7,2) catch unreachable;const c=std.math.divCeil(${type},7,2) catch unreachable;const d=std.math.divExact(${type},8,2) catch unreachable;const e=std.math.mod(${type},-7,2) catch unreachable;const f=std.math.rem(${type},-7,2) catch unreachable;std.debug.print("{d} {d} {d} {d} {d} {d}",.{a,b,c,d,e,f});}`;
  expect(executeProgram('zig', source)).toMatchObject({
    kind: 'executed',
    stderr: '-3 -4 4 4 1 -1',
    uncaughtException: undefined,
  });
});

test.each(['concat', 'join', 'replaceOwned'])(
  'allocating memory %s meters source reads and stored copies',
  (operation) => {
    const expression =
      operation === 'concat'
        ? 'std.mem.concat(init.gpa,u8,&.{&a})'
        : operation === 'join'
          ? 'std.mem.join(init.gpa,"",&.{&a})'
          : 'std.mem.replaceOwned(u8,init.gpa,&a,"z","x")';
    const source = `const std=@import("std");pub fn main(init:std.process.Init)!void{const a:[150000]u8=@splat(97);for(0..4)|_|{const result=try ${expression};init.gpa.free(result);}}`;
    expect(executeProgram('zig', source)).toMatchObject({ kind: 'limitExceeded', limit: 'operations' });
  }
);

test.each(['extern', 'packed'])('explicit %s union fields share bytes and preserve copies', (layout) => {
  const source = `const std=@import("std");const U=${layout} union{x:u32,y:u32};pub fn main()void{const c=U{.x=42};std.debug.print("{}|",.{c.y});var a=U{.x=1};const p=&a.y;p.*=7;var b=a;b.x=9;std.debug.print("{} {} {} {}",.{a.x,a.y,b.x,b.y});}`;
  expect(executeProgram('zig', source)).toMatchObject({
    kind: 'executed',
    stderr: '42|7 7 9 9',
    uncaughtException: undefined,
  });
});

test('extern union views preserve inactive bytes through nested copies and allocator storage', () => {
  const source = `const std=@import("std");const U=extern union{bytes:[4]u8,first:u8};const S=struct{u:U};pub fn main(init:std.process.Init)!void{var s=S{.u=.{.bytes=.{1,2,3,4}}};s.u.first=9;var t=s;t.u.first=8;const p=try init.gpa.create(U);defer init.gpa.destroy(p);p.*=s.u;p.first=7;std.debug.print("{} {} {} {} {}",.{s.u.bytes[0],t.u.bytes[0],t.u.bytes[3],p.bytes[0],p.bytes[3]});}`;
  expect(executeProgram('zig', source)).toMatchObject({
    kind: 'executed',
    stderr: '9 8 4 7 4',
    uncaughtException: undefined,
  });
});

test('zeroes initializes slices and comptime numbers recursively', () => {
  const source = `const std=@import("std");const S=struct{bytes:[]u8,z:[:0]const u8};pub fn main()void{const s=std.mem.zeroes(S);const i=std.mem.zeroes(comptime_int);const f=std.mem.zeroes(comptime_float);std.debug.print("{} {} {} {d} {}",.{s.bytes.len,s.z.len,i+1,f+2,s.z[0..0:0].len});}`;
  expect(executeProgram('zig', source)).toMatchObject({
    kind: 'executed',
    stderr: '0 0 1 2 0',
    uncaughtException: undefined,
  });
});

test('zeroed slices share their typed empty literal addresses', () => {
  const source = `const std=@import("std");pub fn main()void{const bytes:[]u8=&[_]u8{};const string:[:0]const u8="";std.debug.print("{} {}",.{std.meta.eql(std.mem.zeroes([]u8),bytes),std.meta.eql(std.mem.zeroes([:0]const u8),string)});}`;
  expect(executeProgram('zig', source)).toMatchObject({ kind: 'executed', stderr: 'true true' });
});

test.each([
  'enum(u8){a=1}',
  'struct{e:enum(u8){a=1}}',
  'union{a:u8,b:u8}',
  'packed union{a:u8,b:u8}',
  '[:1]const u8',
  '[:0]u8',
  '[:0]const u16',
  '*u8',
  'error{Bad}!u8',
])('zeroes rejects nonzeroable types: %s', (type) => {
  expect(
    executeProgram('zig', `const std=@import("std");const T=${type};pub fn main()void{_=std.mem.zeroes(T);}`)
  ).toMatchObject({ kind: 'compileError' });
});

test('zeroes fills every extern union field and nested union with zero bytes', () => {
  const source = `const std=@import("std");const U=extern union{first:u8,wide:u64};const S=struct{u:U};const E=enum(u8){a=1,_};pub fn main()void{const u=std.mem.zeroes(U);const s=std.mem.zeroes(S);const e=std.mem.zeroes(E);std.debug.print("{} {} {} {}",.{u.first,u.wide,s.u.wide,@intFromEnum(e)});}`;
  expect(executeProgram('zig', source)).toMatchObject({
    kind: 'executed',
    stderr: '0 0 0 0',
    uncaughtException: undefined,
  });
});

test('union assignment preserves existing field aliases and pointer payload copies', () => {
  const source = `const std=@import("std");const U=extern union{x:u32,y:u32};const P=extern union{p:*u8,q:*u8};pub fn main()void{var u=U{.x=1};const field=&u.y;u=.{.y=8};var n:u8=2;var p=P{.p=&n};p.q.*=3;const copy=p;p=.{.q=&n};copy.p.*=4;std.debug.print("{} {} {}",.{field.*,u.x,n});}`;
  expect(executeProgram('zig', source)).toMatchObject({
    kind: 'executed',
    stderr: '8 8 4',
    uncaughtException: undefined,
  });
});

test.each([
  'int(u65528)',
  'uintAtMost(u32760,std.math.maxInt(u32760))',
  'uintLessThan(u32760,std.math.maxInt(u32760))',
])('random generation bounds wide integer work through %s', (method) => {
  const source = `const std=@import("std");pub fn main()void{var p=std.Random.DefaultPrng.init(1);for(0..200)|_|{_=p.random().${method};}}`;
  expect(executeProgram('zig', source)).toMatchObject({ kind: 'limitExceeded', limit: 'operations' });
});

test.each(['tuple', 'sentinel'])('constant enum names reuse an indexed lookup in %s types', (kind) => {
  const fields = Array.from({ length: 30_000 }, (_, index) => `f${index}`).join(',');
  const value = kind === 'tuple' ? 'const t=.{E.f29999};const T=@TypeOf(t);' : 'const T=[0:E.f29999]E;';
  const source = `const std=@import("std");const E=enum{${fields}};pub fn main()void{${value}for(0..5000)|_|{_=std.fmt.count("{}",.{T});}std.debug.print("ok",.{});}`;
  expect(executeProgram('zig', source)).toMatchObject({ kind: 'executed', stderr: 'ok', uncaughtException: undefined });
});

test.each([
  'int(u65535)',
  'uintAtMost(u65528,std.math.maxInt(u65528))',
  'uintLessThan(u65528,std.math.maxInt(u65528))',
])('random helpers reject overflowing intermediate integer types: %s', (method) => {
  expect(
    executeProgram(
      'zig',
      `const std=@import("std");pub fn main()void{var p=std.Random.DefaultPrng.init(1);_=p.random().${method};}`
    )
  ).toMatchObject({ kind: 'compileError' });
});

test.each(['u.x=0;', 'for(0..8)|i|u.bytes[i]=0;', '@memset(&u.bytes,0);'])(
  'overlapping union writes discard overwritten turtle roots: %s',
  (overwrite) => {
    const source = `const std=@import("std");const U=extern union{p:*Turtle,x:usize,bytes:[8]u8};fn make(a:std.mem.Allocator)!U{const p=try a.create(Turtle);p.*=Turtle.init(0,1);return .{.p=p};}pub fn main(init:std.process.Init)!void{var u=try make(init.gpa);${overwrite}const copy=u;_=copy.x;const t=Turtle.init(0,0);std.debug.print("{}",.{t.canMoveForward()});_=&u;}`;
    expect(executeProgram('zig', source)).toMatchObject({
      kind: 'executed',
      stderr: 'true',
      uncaughtException: undefined,
    });
  }
);

test('overlapping union copies retain pointer roots whose bytes remain unchanged', () => {
  const source = `const std=@import("std");const U=extern union{p:*Turtle,x:usize};fn make(a:std.mem.Allocator)!U{const p=try a.create(Turtle);p.*=Turtle.init(0,1);return .{.p=p};}pub fn main(init:std.process.Init)!void{var u=try make(init.gpa);u.x=u.x;const copy=u;const t=Turtle.init(0,0);std.debug.print("{}",.{t.canMoveForward()});_=copy.x;_=&u;}`;
  expect(executeProgram('zig', source)).toMatchObject({
    kind: 'executed',
    stderr: 'false',
    uncaughtException: undefined,
  });
});

test.each([
  ['w.end=9;', '9', '8'],
  ['try w.writeAll("abc");w.buffer=w.buffer[0..1];', '3', '1'],
  ['w.end=18446744073709551615;', '18446744073709551615', '8'],
])('buffered validates the live writer end: %s', (mutate, end, length) => {
  const source = `const std=@import("std");pub fn main()!void{var b:[8]u8=undefined;var w=std.Io.Writer.fixed(&b);${mutate}std.debug.print("{}",.{w.buffered().len});}`;
  expect(executeProgram('zig', source)).toMatchObject({
    kind: 'executed',
    stderr: '',
    uncaughtException: `panic: index out of bounds: index ${end}, len ${length}`,
  });
});

test.each([
  'try w.writeAll("a");',
  '_=try w.write("a");',
  '_=try w.write("");',
  'try w.splatByteAll(97,2);',
  'try w.splatBytesAll("ab",2);',
  'try w.splatBytesAll("",0);',
])('fixed writer drains validate the current buffer start: %s', (operation) => {
  const source = `const std=@import("std");pub fn main()!void{var b:[8]u8=undefined;var w=std.Io.Writer.fixed(&b);w.end=9;${operation}}`;
  expect(executeProgram('zig', source)).toMatchObject({
    kind: 'executed',
    uncaughtException: 'panic: start index 9 is larger than end index 8',
  });
});

test.each([
  'w.end=9;try w.writeByte(97);',
  'w.end=18446744073709551615;try w.writeAll("a");',
  'try w.splatBytesAll("ab",18446744073709551615);',
])('writer arithmetic preserves usize overflow checks: %s', (operation) => {
  const source = `const std=@import("std");pub fn main()!void{var b:[8]u8=undefined;var w=std.Io.Writer.fixed(&b);${operation}}`;
  expect(executeProgram('zig', source)).toMatchObject({
    kind: 'executed',
    uncaughtException: 'panic: integer overflow',
  });
});

test('empty writeAll and byte splats skip invalid buffer metadata without touching bytes', () => {
  const source = `const std=@import("std");pub fn main()!void{var b:[8]u8=undefined;var w=std.Io.Writer.fixed(&b);w.end=9;try w.writeAll("");try w.splatByteAll(97,0);try w.flush();std.debug.print("ok",.{});}`;
  expect(executeProgram('zig', source)).toMatchObject({ kind: 'executed', stderr: 'ok', uncaughtException: undefined });
});

test.each([
  ['1,3,4,5,6', 0, 2, '{ 1, 4, 4 }|{ 1, 4, 4, 5, 6 }|{ 1, 4 }'],
  ['0,2,3,4,5,6', 1, 3, '{ 0, 2, 5, 6 }|{ 0, 2, 5, 6, 5, 6 }|{ 2, 5 }'],
  ['0,1,2,4,5,6', 2, 4, '{ 0, 1, 4, 6 }|{ 0, 1, 4, 6, 5, 6 }|{ 4, 6 }'],
])('orderedRemoveMany reads live aliased indices from %s', (values, start, end, expected) => {
  const source = `const std=@import("std");pub fn main()void{var a=[_]usize{${values}};var l=std.ArrayList(usize).fromOwnedSlice(&a);const indexes=l.items[${start}..${end}];l.orderedRemoveMany(indexes);std.debug.print("{any}|{any}|{any}",.{l.items,a,indexes});}`;
  expect(executeProgram('zig', source)).toMatchObject({
    kind: 'executed',
    stderr: expected,
    uncaughtException: undefined,
  });
});

test.each([
  ['start', 'first:{get();break :first @as(usize,0);}..1', 'g'],
  ['end', '0..last:{get();break :last @as(usize,1);}', 'g'],
  [
    'both bounds and sentinel',
    'first:{get();break :first @as(usize,0);}..last:{get();break :last @as(usize,1);}:0',
    'gg',
  ],
  ['end and sentinel labels', '0..last:{get();break :last @as(usize,1);}:zero:{get();break :zero @as(u8,0);}', 'gg'],
])('raw labeled slice %s keeps each expression and its effects', (_name, bounds, effects) => {
  const source = `const std=@import("std");fn get()void{std.debug.print("g",.{});}pub fn main()void{var a=[_]u8{7,0};_=&a;const s:[]u8=&a;const q=s[${bounds}];std.debug.print("{} {}",.{q.len,q[0]});}`;
  expect(executeProgram('zig', source)).toMatchObject({
    kind: 'executed',
    stderr: `${effects}1 7`,
    uncaughtException: undefined,
  });
});

test('integer logarithms meter wide runtime divisions', () => {
  const source = `const std=@import("std");pub fn main()void{var value: u4096=std.math.maxInt(u4096);_=&value;for(0..200)|_|{_=std.math.log(u4096,3,value);}}`;
  expect(executeProgram('zig', source)).toMatchObject({ kind: 'limitExceeded', limit: 'operations' });
});

test('wide base-two logarithms use bounded digit work', () => {
  const calls = Array.from(
    { length: 6 },
    () => 'std.debug.print("{} ",.{std.math.log(comptime_int,2,1<<100000)});'
  ).join('');
  expect(executeProgram('zig', `const std=@import("std");pub fn main()void{${calls}}`)).toMatchObject({
    kind: 'executed',
    stderr: '100000 '.repeat(6),
    uncaughtException: undefined,
  });
});

test.each(['<', '>', '<=', '>='])('enum literals reject ordering with %s', (operator) => {
  expect(
    executeProgram('zig', `const std=@import("std");pub fn main()void{std.debug.print("{}",.{.a ${operator} .b});}`)
  ).toMatchObject({ kind: 'compileError' });
});

test('enum literals retain equality and inequality', () => {
  expect(
    executeProgram('zig', `const std=@import("std");pub fn main()void{std.debug.print("{} {}",.{.a==.a,.a!=.b});}`)
  ).toMatchObject({ kind: 'executed', stderr: 'true true', uncaughtException: undefined });
});

test.each(['_=q.pop();', 'q.clearRetainingCapacity();'])(
  'queue removals preserve storage reached through independent pointers: %s',
  (remove) => {
    const source = `const std=@import("std");fn cmp(_:void,a:u8,b:u8)std.math.Order{return std.math.order(a,b);}pub fn main(init:std.process.Init)!void{var q:std.PriorityQueue(u8,void,cmp)=.empty;defer q.deinit(init.gpa);try q.push(init.gpa,1);try q.push(init.gpa,2);const p=&q.items[1];${remove}std.debug.print("{}",.{p.*});}`;
    expect(executeProgram('zig', source)).toMatchObject({
      kind: 'executed',
      stderr: '2',
      uncaughtException: undefined,
    });
  }
);

test.each([false, true])('cleared queue roots preserve only live views and independent pointers: %s', (retain) => {
  const source = `const std=@import("std");fn cmp(_:void,a:Turtle,b:Turtle)std.math.Order{_=a;_=b;return .eq;}pub fn main(init:std.process.Init)!void{var q:std.PriorityQueue(Turtle,void,cmp)=.empty;defer q.deinit(init.gpa);try q.push(init.gpa,Turtle.init(0,1));${retain ? 'const p=&q.items[0];' : ''}q.clearRetainingCapacity();const t=Turtle.init(0,0);std.debug.print("{}",.{t.canMoveForward()});${retain ? '_=p.*;' : ''}}`;
  expect(executeProgram('zig', source)).toMatchObject({
    kind: 'executed',
    stderr: retain ? 'false' : 'true',
    uncaughtException: undefined,
  });
});

test.each(['A', '?A', '[1]A'])('shared by-value cycle checks fit the Zig operation budget for %s', (child) => {
  const width = 1400;
  const fields = (type: string): string =>
    Array.from({ length: width }, (_, index) => `field${index}:${type}`).join(',');
  const source = `const std = @import("std");
const A = struct { ${fields('u8')} };
const B = struct { ${fields(child)} };
pub fn main() void {
    std.debug.print("{}/{}", .{ @hasField(A, "field${width - 1}"), @hasField(B, "field${width - 1}") });
}`;
  expect(executeProgram('zig', source)).toMatchObject({ kind: 'executed', stderr: 'true/true' });
});

test.each(['void', 'struct{}', '[2]void'])('meta equality keeps large %s arrays virtual', (type) => {
  const source = `const std=@import("std");pub fn main(init:std.process.Init)!void{const s=try init.gpa.alloc(${type},1000001);const a=s[0..1000001].*;std.debug.print("{}",.{std.meta.eql(a,a)});}`;
  expect(executeProgram('zig', source)).toMatchObject({
    kind: 'executed',
    stderr: 'true',
    uncaughtException: undefined,
  });
});

test.each(['U', 'struct{u:U}', '[1]U', '?U'])('meta equality rejects recursively untagged %s values', (type) => {
  const initializer =
    type === 'U' ? '.{.a=7}' : type === 'struct{u:U}' ? '.{.u=.{.a=7}}' : type === '[1]U' ? '.{.{.a=7}}' : '.{.a=7}';
  const source = `const std=@import("std");const U=union{a:u8,b:u8};pub fn main()void{const x:${type}=${initializer};std.debug.print("{}",.{std.meta.eql(x,x)});}`;
  expect(executeProgram('zig', source)).toMatchObject({ kind: 'compileError' });
});

test('packed unions compare physical bits across active-field choices', () => {
  const source = `const std=@import("std");const U=packed union{a:u8,b:u8};pub fn main()void{var x=U{.a=7};_=&x;const y=U{.b=7};const z=U{.a=8};std.debug.print("{} {} {} {}",.{x==y,x!=z,std.meta.eql(x,y),std.meta.eql(x,z)});}`;
  expect(executeProgram('zig', source)).toMatchObject({
    kind: 'executed',
    stderr: 'true true true false',
    uncaughtException: undefined,
  });
});

test('extern union pointer views preserve identities across constants and allocator storage', () => {
  const source = `const std=@import("std");const U=extern union{p:*u8,q:*u8};pub fn main()!void{var a:u8=1;var b:u8=2;const x=U{.p=&a};const y=U{.q=&a};const z=U{.q=&b};var bytes:[64]u8=undefined;var f=std.heap.FixedBufferAllocator.init(&bytes);const p=try f.allocator().create(U);p.*=x;std.debug.print("{} {} {}",.{x.q==y.p,x.p==z.q,p.q==y.p});}`;
  expect(executeProgram('zig', source)).toMatchObject({
    kind: 'executed',
    stderr: 'true false true',
    uncaughtException: undefined,
  });
});

test.each([3, 24])('packed equality ignores storage padding beyond %s bits', (bits) => {
  const bytes = bits === 3 ? 'buffer[0]=250;' : 'buffer[0]=2;buffer[1]=0;buffer[2]=0;buffer[3]=255;';
  const source = `const std=@import("std");const U=packed union{a:u${bits},b:u${bits}};pub fn main()!void{var buffer:[16]u8=undefined;var f=std.heap.FixedBufferAllocator.init(&buffer);const p=try f.allocator().create(U);${bytes}const x=U{.b=2};std.debug.print("{} {}",.{p.*==x,std.meta.eql(p.*,x)});}`;
  expect(executeProgram('zig', source)).toMatchObject({
    kind: 'executed',
    stderr: 'true true',
    uncaughtException: undefined,
  });
});

test.each([false, true])('packed union map keys compare bits recursively: %s', (nested) => {
  const type = nested ? 'struct{u:U}' : 'U';
  const first = nested ? '.{.u=.{.a=7}}' : '.{.a=7}';
  const second = nested ? '.{.u=.{.b=7}}' : '.{.b=7}';
  const source = `const std=@import("std");const U=packed union{a:u8,b:u8};const K=${type};pub fn main(init:std.process.Init)!void{var m=std.AutoHashMap(K,u8).init(init.gpa);defer m.deinit();try m.put(${first},42);const k:K=${second};const found=m.get(k);try m.put(k,43);std.debug.print("{any} {} {}",.{found,m.get(k).?,m.count()});}`;
  expect(executeProgram('zig', source)).toMatchObject({
    kind: 'executed',
    stderr: '42 43 1',
    uncaughtException: undefined,
  });
});

test('meta equality permits pointers and empty arrays of untagged unions', () => {
  const source = `const std=@import("std");const U=union{a:u8,b:u8};pub fn main()void{const x=U{.a=7};const empty:[0]U=.{};std.debug.print("{} {}",.{std.meta.eql(&x,&x),std.meta.eql(empty,empty)});}`;
  expect(executeProgram('zig', source)).toMatchObject({
    kind: 'executed',
    stderr: 'true true',
    uncaughtException: undefined,
  });
});

test('packed struct equality and map keys compare NaN bits', () => {
  const source = `const std=@import("std");const S=packed struct{x:f32};pub fn main(init:std.process.Init)!void{const x=S{.x=std.math.nan(f32)};var m=std.AutoHashMap(S,u8).init(init.gpa);defer m.deinit();try m.put(x,1);std.debug.print("{} {} {any}",.{x==x,std.meta.eql(x,x),m.get(x)});}`;
  expect(executeProgram('zig', source)).toMatchObject({
    kind: 'executed',
    stderr: 'true true 1',
    uncaughtException: undefined,
  });
});

test('pointer map keys retain identity through extern union views', () => {
  const source = `const std=@import("std");const U=extern union{p:*u8,q:*u8};pub fn main(init:std.process.Init)!void{var n:u8=1;const a=U{.p=&n};var m=std.AutoHashMap(*u8,u8).init(init.gpa);defer m.deinit();try m.put(a.q,42);const found=m.get(&n);try m.put(&n,43);std.debug.print("{any} {any} {}",.{found,m.get(a.p),m.count()});}`;
  expect(executeProgram('zig', source)).toMatchObject({
    kind: 'executed',
    stderr: '42 43 1',
    uncaughtException: undefined,
  });
});

test.each([
  ['if(@as(?u8,1))|*p|std.debug.print("{}",.{p.*});', '1'],
  ['if(f())|*p|std.debug.print("{}",.{p.*})else|_|{}', '1'],
  ['switch(@as(u8,1)){1=>|*p|std.debug.print("{}",.{p.*}),else=>{}}', '1'],
  ['while(@as(?u8,1))|*p|{std.debug.print("{}",.{p.*});break;}', '1'],
  ['while(f())|*p|{std.debug.print("{}",.{p.*});break;}else|_|{}', '1'],
])('temporary captures have scoped constant locations: %s', (body, output) => {
  const source = `const std=@import("std");fn f()error{Bad}!u8{return 1;}pub fn main()void{${body}}`;
  expect(executeProgram('zig', source)).toMatchObject({
    kind: 'executed',
    stderr: output,
    uncaughtException: undefined,
  });
});

test.each(['if(@as(?u8,1))|*p|{p.*=2;}', 'switch(@as(u8,1)){1=>|*p|p.*=2,else=>{}}'])(
  'temporary captures reject mutation: %s',
  (body) => {
    expect(executeProgram('zig', `pub fn main()void{${body}}`)).toMatchObject({ kind: 'compileError' });
  }
);

test('null comparisons preserve both operand effects in source order', () => {
  const source = `const std=@import("std");fn get()?u8{std.debug.print("g",.{});return null;}pub fn main()void{std.debug.print("{}|",.{get()==blk:{std.debug.print("n",.{});break:blk null;}});std.debug.print("{}|",.{blk:{std.debug.print("n",.{});break:blk null;}!=get()});std.debug.print("{}",.{blk:{std.debug.print("a",.{});break:blk null;}==blk:{std.debug.print("b",.{});break:blk null;}});}`;
  expect(executeProgram('zig', source)).toMatchObject({
    kind: 'executed',
    stderr: 'gntrue|ngfalse|abtrue',
    uncaughtException: undefined,
  });
});

test.each(['.{.a=4,.b=(x catch unreachable).a}', '(.{.a=4,.b=(x catch unreachable).a})'])(
  'error union literals publish live result storage: %s',
  (literal) => {
    const source = `const std=@import("std");const S=struct{a:u8,b:u8};pub fn main()void{var x:error{Bad}!S=error.Bad;x=${literal};const s=x catch unreachable;std.debug.print("{} {}",.{s.a,s.b});}`;
    expect(executeProgram('zig', source)).toMatchObject({
      kind: 'executed',
      stderr: '4 4',
      uncaughtException: undefined,
    });
  }
);

test('parenthesized nested array result locations publish each element', () => {
  const source = `const std=@import("std");pub fn main()void{var a=[_]u8{1,2};a=(.{4,a[0]});std.debug.print("{} {}",.{a[0],a[1]});}`;
  expect(executeProgram('zig', source)).toMatchObject({
    kind: 'executed',
    stderr: '4 4',
    uncaughtException: undefined,
  });
});

test.each([
  'while(@as(?u8,null))|_|:(_=true+1){_=true+1;}',
  'while(@as(error{Bad}!u8,error.Bad))|_|:(_=true+1){_=true+1;}else|_|{}',
  'for([0]u8{})|_|{_=true+1;}',
  'for(0..0)|_|{_=true+1;}',
])('known terminating loops skip unreachable semantic analysis: %s', (loop) => {
  expect(
    executeProgram('zig', `const std=@import("std");pub fn main()void{${loop}std.debug.print("ok",.{});}`)
  ).toMatchObject({ kind: 'executed', stderr: 'ok', uncaughtException: undefined });
});

test.each([
  ['const o:?u8=1;while(o)|x|return x;', '1'],
  ['const o:??u8=@as(?u8,1);while(o)|x|return x.? else return @as(u8,true);', '1'],
  ['while(true)return 2 else return @as(u8,true);', '2'],
  ['const o:?u8=null;while(o)|x|return x else return 3;', '3'],
  ['var o:?u8=1;while(o)|_|{o=null;}else return 4;', '4'],
])('while checks function fallthrough using reachable exits: %s', (body, expected) => {
  const source = `const std=@import("std");fn f()u8{${body}}pub fn main()void{std.debug.print("{}",.{f()});}`;
  expect(executeProgram('zig', source)).toMatchObject({
    kind: 'executed',
    stderr: expected,
    uncaughtException: undefined,
  });
});

test('reachable break from a statically present optional loop still needs a return', () => {
  const source = `fn f()u8{const o:?u8=1;while(o)|x|{_=x;break;}}pub fn main()void{_=f();}`;
  expect(executeProgram('zig', source)).toMatchObject({ kind: 'compileError' });
});

test('while specializes reachable branches for each generic argument type', () => {
  const source = `const std=@import("std");fn size(x:anytype)usize{while(@TypeOf(x)==u8){return x;}else{return x.len;}}pub fn main()void{std.debug.print("{} {}",.{size(@as(u8,7)),size("abc")});}`;
  expect(executeProgram('zig', source)).toMatchObject({
    kind: 'executed',
    stderr: '7 3',
    uncaughtException: undefined,
  });
});

test('comptime float fused multiplication preserves wide exact values', () => {
  const source = `const std=@import("std");pub fn main()void{std.debug.print("{d} {d} {d}",.{@mulAdd(comptime_float,1.5,2,3),@mulAdd(comptime_float,-1.5,2,3),@mulAdd(comptime_float,0x1p100,1,1)-0x1p100});}`;
  expect(executeProgram('zig', source)).toMatchObject({
    kind: 'executed',
    stderr: '6 0 1',
    uncaughtException: undefined,
  });
});

test.each([0xd8_00, 0x30_42])('utf8Encode checks capacity before encoding %s', (codepoint) => {
  const source = `const std=@import("std");pub fn main()void{var b:[1]u8=undefined;_=std.unicode.utf8Encode(${codepoint},&b)catch{};}`;
  expect(executeProgram('zig', source)).toMatchObject({
    kind: 'executed',
    uncaughtException: 'panic: reached unreachable code',
  });
});

test.each(['union', 'packed union', 'extern union'])('tag formatting rejects untagged %s', (kind) => {
  expect(
    executeProgram(
      'zig',
      `const std=@import("std");const U=${kind}{a:u8,b:u8};pub fn main()void{const u=U{.b=7};std.debug.print("{t}",.{u});}`
    )
  ).toMatchObject({ kind: 'compileError' });
});

test.each(['packed', 'extern'])('explicit %s union formatting reads every shared field', (layout) => {
  const source = `const std=@import("std");const U=${layout} union{a:u8,b:u8};pub fn main()void{const u=U{.b=7};std.debug.print("{any}",.{u});}`;
  expect(executeProgram('zig', source)).toMatchObject({
    kind: 'executed',
    stderr: '.{ .a = 7, .b = 7 }',
    uncaughtException: undefined,
  });
});

test.each(['S', 'struct{inner:S}'])('named comptime-only %s values specialize generic helpers', (shape) => {
  const source =
    shape === 'S'
      ? `const std=@import("std");const S=struct{T:type};fn zero(s:anytype)s.T{return 0;}pub fn main()void{const s=S{.T=u8};std.debug.print("{} {}",.{zero(s),s.T});}`
      : `const std=@import("std");const S=struct{T:type};const W=struct{inner:S};fn zero(s:anytype)s.inner.T{return 0;}pub fn main()void{const s=W{.inner=.{.T=u8}};std.debug.print("{} {}",.{zero(s),s.inner.T});}`;
  expect(executeProgram('zig', source)).toMatchObject({
    kind: 'executed',
    stderr: '0 u8',
    uncaughtException: undefined,
  });
});

test.each(['@as(error{Bad}!u8,1)', 'blk:{std.debug.print("g",.{});break:blk @as(error{Bad}!u8,1);}'])(
  'try known success preserves effects in void functions: %s',
  (expression) => {
    const source = `const std=@import("std");pub fn main()void{const x=try ${expression};std.debug.print("{}",.{x});}`;
    expect(executeProgram('zig', source)).toMatchObject({
      kind: 'executed',
      stderr: expression.startsWith('blk') ? 'g1' : '1',
      uncaughtException: undefined,
    });
  }
);

test.each(['min', 'max'])('numeric %s types use effectful constant-result facts', (operation) => {
  const source = `const std=@import("std");pub fn main()void{const x=@${operation}(blk:{std.debug.print("g",.{});break:blk @as(u8,7);},@as(u8,${operation === 'min' ? 10 : 5}));std.debug.print("{} {}",.{@TypeOf(x),x});}`;
  expect(executeProgram('zig', source)).toMatchObject({
    kind: 'executed',
    stderr: 'gu3 7',
    uncaughtException: undefined,
  });
});

test.each(['x catch(1)', 'x catch|e| blk:{_=e;break:blk 1;}'])(
  'catch rejects one-sided operator spacing: %s',
  (expression) => {
    expect(executeProgram('zig', `pub fn main()void{const x:error{Bad}!u8=error.Bad;_=${expression};}`)).toMatchObject({
      kind: 'compileError',
    });
  }
);

test.each(['enum(u8){a=1,_}', 'enum(u8){a=1,b=3,_}'])('inline else rejects non-exhaustive enums: %s', (type) => {
  expect(
    executeProgram(
      'zig',
      `const E=${type};pub fn main()void{var x:E=@enumFromInt(2);_=&x;switch(x){.a=>{},inline else=>|v|{_=v;}}}`
    )
  ).toMatchObject({ kind: 'compileError' });
});

test.each(['Scalar', 'Any', 'Sequence'])('token iterator %s exposes declaration fields in native order', (kind) => {
  const separator = kind === 'Scalar' ? "','" : '","';
  const source = `const std=@import("std");pub fn main()void{var it=std.mem.tokenize${kind}(u8,"a,b",${separator});_=it.next();std.debug.print("{any}",.{it});}`;
  expect(executeProgram('zig', source)).toMatchObject({
    kind: 'executed',
    stderr:
      kind === 'Scalar'
        ? '.{ .buffer = { 97, 44, 98 }, .delimiter = 44, .index = 1 }'
        : '.{ .buffer = { 97, 44, 98 }, .delimiter = { 44 }, .index = 1 }',
    uncaughtException: undefined,
  });
});

test.each(['u32768', 'i32768'])('weighted random rejects auxiliary integer overflow for %s', (type) => {
  const source = `const std=@import("std");pub fn main()void{var p=std.Random.DefaultPrng.init(0);const r=p.random();_=r.weightedIndex(${type},&.{1,1});}`;
  expect(executeProgram('zig', source)).toMatchObject({ kind: 'compileError' });
});

test.each(['u32767', 'i32767'])('weighted random supports the auxiliary integer boundary for %s', (type) => {
  const source = `const std=@import("std");pub fn main()void{var p=std.Random.DefaultPrng.init(0);const r=p.random();const n=r.weightedIndex(${type},&.{1});std.debug.print("{}",.{n});}`;
  expect(executeProgram('zig', source)).toMatchObject({ kind: 'executed', stderr: '0', uncaughtException: undefined });
});

test.each(['f32', 'f64'])('weighted random charges sum and selection visits for %s', (type) => {
  const source = `const std=@import("std");const weights=[_]${type}{${'0,'.repeat(127)}1};pub fn main()void{var p=std.Random.DefaultPrng.init(0);const index=p.random().weightedIndex(${type},&weights);std.debug.print("{}",.{index});}`;
  expect(executeProgram('zig', source)).toMatchObject({
    kind: 'executed',
    stderr: '127',
    uncaughtException: undefined,
  });
  const budget = new ExecutionBudget();
  budget.spend(LIMITS.maxOperations - 225);
  expect(() => runProgram(new Runtime(undefined, budget), compileSource(source))).toThrow(
    expect.objectContaining({ limit: 'operations' })
  );
});

test.each([
  ['insertSlice(init.gpa,0,l.items[2..4])', '{ 1, 2, 1, 2, 3, 4 }'],
  ['replaceRange(init.gpa,0,1,l.items[2..4])', '{ 2, 3, 2, 3, 4 }'],
  ['replaceRange(init.gpa,0,3,l.items[3..4])', '{ 4, 4 }'],
])('list mutations preserve native live-source movement: %s', (operation, output) => {
  const source = `const std=@import("std");pub fn main(init:std.process.Init)!void{var b:[8]u8=undefined;var l=std.ArrayList(u8).initBuffer(&b);try l.appendSlice(init.gpa,&.{1,2,3,4});try l.${operation};std.debug.print("{any}",.{l.items});}`;
  expect(executeProgram('zig', source)).toMatchObject({
    kind: 'executed',
    stderr: output,
    uncaughtException: undefined,
  });
});

test.each(['union(enum(u8)){a:u8=5,b:u8=10}', 'union(enum(u8)){a:u8=9,b:u8}'])(
  'tagged union values use shared enum validation: %s',
  (type) => {
    const source = `const std=@import("std");const U=${type};pub fn main()void{const u=U{.b=7};std.debug.print("{} {t}",.{@intFromEnum(u),u});}`;
    expect(executeProgram('zig', source)).toMatchObject({
      kind: 'executed',
      stderr: '10 b',
      uncaughtException: undefined,
    });
  }
);

test.each(['union(enum(u8)){a:u8=5,b:u8=5}', 'union(enum(u8)){a:u8=255,b:u8}', 'union(enum){a:u8=5,b:u8}'])(
  'union tag values reject invalid enum domains: %s',
  (type) => {
    expect(executeProgram('zig', `const U=${type};pub fn main()void{_=U{.b=1};}`)).toMatchObject({
      kind: 'compileError',
    });
  }
);

test.each([
  'var a=[_]u8{7,0};var b=[_]u8{8,0};var s:[]u8=&a;const q=s[0..1:z:{s=&b;break:z @as(u8,0);}];',
  'var a=[_]u8{7,8,0};var s:[]u8=&a;const q=s[0..1:z:{s=s[1..];break:z @as(u8,0);}];',
])('slice headers load after bound and sentinel effects: %s', (body) => {
  expect(
    executeProgram('zig', `const std=@import("std");pub fn main()void{${body}std.debug.print("{} {}",.{q[0],s[0]});}`)
  ).toMatchObject({ kind: 'executed', stderr: '8 8', uncaughtException: undefined });
});

test.each([0, 1])('ordinary slices require sentinel extent beyond length %s', (length) => {
  const source = `pub fn main()void{var a=[_]u8{7,0};var n:usize=${length};_=&n;const s:[]u8=a[${length === 0 ? 1 : 0}..][0..n];_=s[0..${length}:0];}`;
  expect(executeProgram('zig', source)).toMatchObject({
    kind: 'executed',
    uncaughtException: `panic: index out of bounds: index ${length + 1}, len ${length}`,
  });
});

test.each([false, true])('readonly nested pointer peers preserve qualifiers in both orders: %s', (reverse) => {
  const a = '@as([]const *u8,&a)',
    b = '@as([]const *const u8,&b)';
  const source = `const std=@import("std");pub fn main()void{var x:u8=7;const a=[_]*u8{&x};const b=[_]*const u8{&x};var flag=true;_=&flag;const p=if(flag)${reverse ? b : a} else ${reverse ? a : b};std.debug.print("{} {}",.{p[0].*,@TypeOf(p)==[]const *const u8});}`;
  expect(executeProgram('zig', source)).toMatchObject({
    kind: 'executed',
    stderr: '7 true',
    uncaughtException: undefined,
  });
});

test.each(['const p:[]*const u8=&a;', 'const p:**const u8=&a[0];'])(
  'mutable outer pointers reject covariant children: %s',
  (declaration) => {
    const source = `pub fn main()void{var x:u8=7;var a=[_]*u8{&x};${declaration}_=p;}`;
    expect(executeProgram('zig', source)).toMatchObject({ kind: 'compileError' });
  }
);

test.each(['.{@as(u8,2),a}', '(.{@as(u8,2),a})'])(
  'mixed destructuring stores before later initializers: %s',
  (literal) => {
    const source = `const std=@import("std");pub fn main()void{var a:u8=1;a,const b=${literal};std.debug.print("{} {}",.{a,b});}`;
    expect(executeProgram('zig', source)).toMatchObject({
      kind: 'executed',
      stderr: '2 2',
      uncaughtException: undefined,
    });
  }
);

test.each([
  'inline for([_]u8{0,1})|x|{if(x==0)break;const n:u8=true;_=n;}',
  'inline for(.{@as(u8,1),true})|x|{if(@TypeOf(x)==u8)break;const n:u8=x;_=n;}',
])('inline loop termination skips later unreachable specializations: %s', (loop) => {
  expect(
    executeProgram('zig', `const std=@import("std");pub fn main()void{${loop}std.debug.print("ok",.{});}`)
  ).toMatchObject({ kind: 'executed', stderr: 'ok', uncaughtException: undefined });
});

test('inline continue preserves later reachable specializations', () => {
  const source = `const std=@import("std");pub fn main()void{inline for(.{@as(u8,1),true})|x|{if(@TypeOf(x)==u8)continue;std.debug.print("{}",.{x});}}`;
  expect(executeProgram('zig', source)).toMatchObject({
    kind: 'executed',
    stderr: 'true',
    uncaughtException: undefined,
  });
});

test.each([false, true])('readonly pointer peers combine optional children: %s', (optional) => {
  const child = optional ? '?*' : '*';
  const unwrap = optional ? 'p.*.?.*' : 'p.*.*';
  const source = `const std=@import("std");pub fn main()void{var x:u8=7;const a:${child}u8=&x;const b:${child}const u8=&x;var f=true;_=&f;const p=if(f)&a else &b;const q=if(f)&b else &a;std.debug.print("{} {}",.{${unwrap},${unwrap.replaceAll('p.', 'q.')}});}`;
  expect(executeProgram('zig', source)).toMatchObject({
    kind: 'executed',
    stderr: '7 7',
    uncaughtException: undefined,
  });
});

test('meta equality compares function declarations and aliases by identity', () => {
  const source = `const std=@import("std");const S=struct{fn f()void{}fn g()void{}};pub fn main()void{const f=S.f;const a=.{S.f};const b=.{f};std.debug.print("{} {} {} {}",.{std.meta.eql(S.f,S.f),std.meta.eql(f,S.f),std.meta.eql(a,b),std.meta.eql(S.f,S.g)});}`;
  expect(executeProgram('zig', source)).toMatchObject({
    kind: 'executed',
    stderr: 'true true true false',
    uncaughtException: undefined,
  });
});

test.each(['a:u3,b:u4', 'a:u8,b:u16', 'a:*u8,b:usize'])(
  'packed unions reject invalid field representations: %s',
  (fields) => {
    const source = `const U=packed union{${fields}};pub fn main()void{var x:U=undefined;_=&x;}`;
    expect(executeProgram('zig', source)).toMatchObject({ kind: 'compileError' });
  }
);

test.each([
  [
    'const U=extern union{p:*u8,q:*i8};var n:u8=255;const x=U{.p=&n};std.debug.print("{}|",.{x.q.*});x.q.*=-2;std.debug.print("{}",.{n});',
    '-1|254',
  ],
  [
    'const U=extern union{p:*[2]u8,q:*u8};var a=[_]u8{7,8};const x=U{.p=&a};x.q.*=9;std.debug.print("{} {} {}",.{x.q.*,a[0],x.q==&a[0]});',
    '9 9 true',
  ],
  [
    'const S=extern struct{a:u8,b:u8};const U=extern union{p:*S,q:*u8};var s=S{.a=7,.b=8};const x=U{.p=&s};x.q.*=9;std.debug.print("{} {}",.{s.a,x.q==&s.a});',
    '9 true',
  ],
  [
    'const U=extern union{p:*[2]u8,q:*[1]i16};var a=[_]u8{255,255};const x=U{.p=&a};std.debug.print("{}|",.{x.q.*[0]});x.q.*[0]=-2;std.debug.print("{} {}",.{a[0],a[1]});',
    '-1|254 255',
  ],
])('pointer union views share typed live storage: %s', (body, output) => {
  expect(executeProgram('zig', `const std=@import("std");pub fn main()void{${body}}`)).toMatchObject({
    kind: 'executed',
    stderr: output,
    uncaughtException: undefined,
  });
});

test('byte-backed pointer union views preserve signed reads and mutations', () => {
  const source = `const std=@import("std");const U=extern union{p:*u8,q:*i8};pub fn main()!void{var bytes:[64]u8=undefined;var f=std.heap.FixedBufferAllocator.init(&bytes);const p=try f.allocator().create(u8);p.*=255;const u=U{.p=p};std.debug.print("{}|",.{u.q.*});u.q.*=-2;std.debug.print("{}",.{p.*});}`;
  expect(executeProgram('zig', source)).toMatchObject({
    kind: 'executed',
    stderr: '-1|254',
    uncaughtException: undefined,
  });
});

test.each([
  ['f32', '整数型'],
  ['u16', '8 ビット'],
])('packed struct backing must be an integer of the exact field width: %s', (backing, diagnostic) => {
  const source = `const std=@import("std");const P=packed struct(${backing}){x:u8};pub fn main()void{const p=P{.x=2};std.debug.print("{}",.{p.x});}`;
  expect(executeProgram('zig', source)).toMatchObject({
    kind: 'compileError',
    diagnostics: [{ message: expect.stringContaining(diagnostic) }],
  });
});

test('signed packed struct backing uses the combined width of nested fields', () => {
  const source = `const std=@import("std");const P=packed struct(i8){inner:packed struct(u2){a:u2},x:u6};pub fn main()!void{var b:[4]u8=undefined;var f=std.heap.FixedBufferAllocator.init(&b);const p=try f.allocator().create(P);p.*=.{.inner=.{.a=2},.x=16};std.debug.print("{} {}",.{b[0],f.end_index});}`;
  expect(executeProgram('zig', source)).toMatchObject({
    kind: 'executed',
    stderr: '66 1',
    uncaughtException: undefined,
  });
});

test.each(['[2]u8', '[2]u4', '[0]u8', 'enum{a,b}', 'struct{x:u8}', '*u8', '?u8', 'packed struct{inner:[2]u4}'])(
  'packed structs require bit-packed field types: %s',
  (fieldType) => {
    const source = `const P=packed struct{a:${fieldType}};pub fn main()void{var p:P=undefined;_=&p;}`;
    expect(executeProgram('zig', source)).toMatchObject({
      kind: 'compileError',
      diagnostics: [{ message: expect.stringContaining('packed struct') }],
    });
  }
);

test.each([
  ['v.u.a=2;', '2'],
  ['v.u.b=3;', '3'],
  ['const w=try f.allocator().create(P);w.*=.{.left=0,.u=.{.b=5},.right=0};v.u=w.u;', '5'],
])('byte-backed packed unions preserve adjacent fields: %s', (body, value) => {
  const source = `const std=@import("std");const U=packed union{a:u4,b:u4};const P=packed struct{left:u2,u:U,right:u2};fn read(u:U)u4{return u.a;}pub fn main()!void{var buf:[16]u8=undefined;var f=std.heap.FixedBufferAllocator.init(&buf);const v=try f.allocator().create(P);v.*=.{.left=2,.u=.{.a=1},.right=3};const snapshot=v.u;const before=read(v.u);${body}std.debug.print("{} {} {} {} {} {}",.{snapshot.a,before,v.left,v.u.a,v.u.b,v.right});}`;
  expect(executeProgram('zig', source)).toMatchObject({
    kind: 'executed',
    stderr: `1 1 2 ${value} ${value} 3`,
    uncaughtException: undefined,
  });
});

test.each(['allocUpperString', 'allocLowerString'])('%s charges snapshots into fixed-backed storage', (method) => {
  const source = `const std=@import("std");pub fn main()!void{var buf:[60000]u8=undefined;var f=std.heap.FixedBufferAllocator.init(&buf);const a:[60000]u8=@splat(97);for(0..3)|_|{_=try std.ascii.${method}(f.allocator(),&a);f.reset();}}`;
  expect(executeProgram('zig', source)).toMatchObject({ kind: 'limitExceeded', limit: 'operations' });
});

test('zero-bit packed union fields retain native layout', () => {
  expect(
    executeProgram(
      'zig',
      `const std=@import("std");const U=packed union{a:void,b:u0};pub fn main()void{const u=U{.a={}};std.debug.print("{}",.{u.b});}`
    )
  ).toMatchObject({ kind: 'executed', stderr: '0', uncaughtException: undefined });
});

test('allocator-backed writer public fields use native byte offsets', () => {
  const source = `const std=@import("std");pub fn main()!void{var raw:[64]u8=undefined;var f=std.heap.FixedBufferAllocator.init(&raw);var b:[8]u8=undefined;const p=try f.allocator().create(std.Io.Writer);p.*=std.Io.Writer.fixed(&b);p.end=3;std.debug.print("{} {}|",.{p.end,raw[24]});raw[24]=2;try p.writeAll("x");std.debug.print("{} {} {}",.{p.end,raw[24],b[2]});}`;
  expect(executeProgram('zig', source)).toMatchObject({
    kind: 'executed',
    stderr: '3 3|3 3 120',
    uncaughtException: undefined,
  });
});

test('arrays of byte-backed writers keep independent headers and shared buffers', () => {
  const source = `const std=@import("std");pub fn main()!void{var raw:[96]u8=undefined;var f=std.heap.FixedBufferAllocator.init(&raw);var a:[4]u8=undefined;var b:[4]u8=undefined;const p=try f.allocator().alloc(std.Io.Writer,2);p[0]=std.Io.Writer.fixed(&a);p[1]=std.Io.Writer.fixed(&b);try p[0].writeAll("a");try p[1].writeAll("bc");raw[56]=1;try p[1].writeAll("x");std.debug.print("{} {} {} {} {s}",.{p[0].end,p[1].end,raw[24],raw[56],b[0..2]});}`;
  expect(executeProgram('zig', source)).toMatchObject({
    kind: 'executed',
    stderr: '1 2 1 2 bx',
    uncaughtException: undefined,
  });
});

test('concrete ASCII functions are callable through stored function pointers', () => {
  const source = `const std=@import("std");fn apply(f:*const fn(u8)u8,x:u8)u8{return f(x);}pub fn main()void{const digit:*const fn(u8)bool=std.ascii.isDigit;var mapper:*const fn(u8)u8=std.ascii.toUpper;_=&mapper;const equal:*const fn([]const u8,[]const u8)bool=std.ascii.eqlIgnoreCase;std.debug.print("{} {} {} {}",.{digit('1'),mapper('a'),apply(std.ascii.toLower,'B'),equal("Ab","aB")});}`;
  expect(executeProgram('zig', source)).toMatchObject({
    kind: 'executed',
    stderr: 'true 65 98 true',
    uncaughtException: undefined,
  });
});

test('concrete native function pointers retain exact signatures', () => {
  expect(
    executeProgram(
      'zig',
      `const std=@import("std");pub fn main()void{const f:*const fn(u7)bool=std.ascii.isDigit;_=f;}`
    )
  ).toMatchObject({ kind: 'compileError' });
});

test('concrete Unicode and assertion functions retain qualified function types', () => {
  const source = `const std=@import("std");pub fn main()!void{const valid:*const fn(u21)bool=std.unicode.utf8ValidCodepoint;const check:*const fn([]const u8)bool=std.unicode.utf8ValidateSlice;const assert:*const fn(bool)void=std.debug.assert;assert(valid(0x3042));const init:*const fn([]const u8)error{InvalidUtf8}!std.unicode.Utf8View=std.unicode.Utf8View.init;const view=try init("a");const make:*const fn(std.unicode.Utf8View)std.unicode.Utf8Iterator=std.unicode.Utf8View.iterator;var it=make(view);const next:*const fn(*std.unicode.Utf8Iterator)?u21=std.unicode.Utf8Iterator.nextCodepoint;std.debug.print("{} {}",.{check("a"),next(&it).?});}`;
  expect(executeProgram('zig', source)).toMatchObject({
    kind: 'executed',
    stderr: 'true 97',
    uncaughtException: undefined,
  });
});

test('indexed slice places load headers after index effects', () => {
  const source = `const std=@import("std");fn reset(s:*[]u8,b:[]u8)usize{s.*=b;return 0;}pub fn main()void{var a=[_]u8{7};var b=[_]u8{8};var s:[]u8=&a;const n=s[reset(&s,&b)];s=&a;s[reset(&s,&b)]=9;std.debug.print("{} {} {}",.{n,a[0],b[0]});}`;
  expect(executeProgram('zig', source)).toMatchObject({
    kind: 'executed',
    stderr: '8 7 9',
    uncaughtException: undefined,
  });
});

test('indexed array pointers retain the source location through index effects', () => {
  const source = `const std=@import("std");fn reset(p:**[1]u8,b:*[1]u8)usize{p.*=b;return 0;}pub fn main()void{var a=[_]u8{7};var b=[_]u8{8};var p:*[1]u8=&a;p[reset(&p,&b)]=9;std.debug.print("{} {}",.{a[0],b[0]});}`;
  expect(executeProgram('zig', source)).toMatchObject({
    kind: 'executed',
    stderr: '7 9',
    uncaughtException: undefined,
  });
});

test('scalar replacement copies packed records and preserves destination field addresses', () => {
  const source = `const std=@import("std");const P=packed struct{x:u8};pub fn main()void{var a=[_]P{.{.x=1},.{.x=1}};const p=&a[0].x;std.mem.replaceScalar(P,&a,.{.x=1},.{.x=9});std.debug.print("{}|",.{p.*});a[0].x=4;std.debug.print("{} {} {}",.{p.*,a[0].x,a[1].x});}`;
  expect(executeProgram('zig', source)).toMatchObject({
    kind: 'executed',
    stderr: '9|4 4 9',
    uncaughtException: undefined,
  });
});

test('scalar replacement copies packed union bits into each destination', () => {
  const source = `const std=@import("std");const U=packed union{x:u8,y:u8};pub fn main()void{var a=[_]U{.{.x=1},.{.y=1}};const p=&a[0].y;std.mem.replaceScalar(U,&a,.{.y=1},.{.x=9});a[0].x=4;std.debug.print("{} {} {}",.{p.*,a[0].y,a[1].x});}`;
  expect(executeProgram('zig', source)).toMatchObject({
    kind: 'executed',
    stderr: '4 4 9',
    uncaughtException: undefined,
  });
});

test.each(['u3,b:u4', 'u8,b:u16', '*u8,b:usize'])(
  'constant packed unions validate all fields before materialization: %s',
  (fields) => {
    const initializer = fields.startsWith('*') ? '&n' : '2';
    const source = `const U=packed union{a:${fields}};pub fn main()void{var n:u8=1;_=&n;const u=U{.a=${initializer}};_=u.a;}`;
    expect(executeProgram('zig', source)).toMatchObject({ kind: 'compileError' });
  }
);

test.each([false, true])(
  'reinterpreted byte pointers meter accessed elements rather than array suffixes: %s',
  (write) => {
    const body = write ? 'u.b.*=7;sum+=a[0];' : 'sum+=u.b.*;';
    const source = `const std=@import("std");const U=extern union{a:*u8,b:*i8};pub fn main()void{var a:[1000]u8=@splat(7);const u=U{.a=&a[0]};var sum:i32=0;for(0..1000)|_|{${body}}std.debug.print("{}",.{sum});}`;
    expect(executeProgram('zig', source)).toMatchObject({
      kind: 'executed',
      stderr: '7000',
      uncaughtException: undefined,
    });
  }
);

test('reinterpreted aggregate views synchronize only intersecting fields', () => {
  const source = `const std=@import("std");const P=extern struct{a:u8,b:u8};const U=extern union{a:*P,b:*[2]i8};pub fn main()void{var a:[1000]P=@splat(.{.a=7,.b=8});const p=&a[0].a;const u=U{.a=&a[0]};var sum:i32=0;for(0..1000)|_|{u.b.*[1]=8;sum+=u.b.*[0];}std.debug.print("{} {} {}",.{sum,p.*,a[0].b});}`;
  expect(executeProgram('zig', source)).toMatchObject({
    kind: 'executed',
    stderr: '7000 7 8',
    uncaughtException: undefined,
  });
});

test.each([
  ['u32', '4', 'u16', '2', '0x01020304', '1', '3', '1'],
  ['u64', '8', 'u32', '4', '0x0102030405060708', '1', '5', '3'],
])(
  'chained %s pointer projections retain byte identity',
  (wide, bytes, middle, chunk, value, inner, outer, expected) => {
    const source = `const std=@import("std");const A=extern union{p:*${wide},q:*[${bytes}]u8};const B=extern union{p:*${wide},q:*[2]${middle}};const C=extern union{p:*${middle},q:*[${chunk}]u8};pub fn main(init:std.process.Init)!void{var n:${wide}=${value};const a=A{.p=&n};const b=B{.p=&n};const c=C{.p=&b.q[1]};var m=std.AutoHashMap(*u8,u8).init(init.gpa);defer m.deinit();try m.put(&a.q[${outer}],9);std.debug.print("{} {} {} {any}",.{c.q[${inner}],a.q[${outer}],&c.q[${inner}]==&a.q[${outer}],m.get(&c.q[${inner}])});}`;
    expect(executeProgram('zig', source)).toMatchObject({
      kind: 'executed',
      stderr: `${expected} ${expected} true 9`,
      uncaughtException: undefined,
    });
  }
);

test.each([
  'var m=std.AutoHashMap(u8,P).init(init.gpa);defer m.deinit();try m.put(1,.{.x=1});const p=&m.get(1).?;m.getPtr(1).?.x=9;std.debug.print("{} {}",.{p.x,m.get(1).?.x});',
  'var a:std.ArrayList(P)=.empty;defer a.deinit(init.gpa);try a.append(init.gpa,.{.x=1});const p=&a.getLast();a.items[0].x=9;std.debug.print("{} {}",.{p.x,a.items[0].x});',
  'var a:std.ArrayList(P)=.empty;defer a.deinit(init.gpa);try a.append(init.gpa,.{.x=1});const p=&a.getLastOrNull().?;a.items[0].x=9;std.debug.print("{} {}",.{p.x,a.items[0].x});',
])('native aggregate return values have independent storage: %s', (body) => {
  const source = `const std=@import("std");const P=struct{x:u8};pub fn main(init:std.process.Init)!void{${body}}`;
  expect(executeProgram('zig', source)).toMatchObject({
    kind: 'executed',
    stderr: '1 9',
    uncaughtException: undefined,
  });
});

test.each(['const s:[:0]u8=&a;_=s[0..n:0];', '_=a[0..n:0];'])(
  'sentinel slice panics report the accessible source extent: %s',
  (body) => {
    const source = `pub fn main()void{var a=[1:0]u8{7};var n:usize=2;_=&n;${body}}`;
    expect(executeProgram('zig', source)).toMatchObject({
      kind: 'executed',
      uncaughtException: expect.stringContaining('index 3, len 2'),
    });
  }
);

test.each(['enum{a,b}', 'enum{a,b,c}'])('packed union fields require explicitly backed enums: %s', (enumType) => {
  const bits = enumType.includes('c') ? 2 : 1;
  const source = `const E=${enumType};const U=packed union{a:E,b:u${bits}};pub fn main()void{const u=U{.a=.b};_=u.b;}`;
  expect(executeProgram('zig', source)).toMatchObject({ kind: 'compileError' });
  expect(executeProgram('zig', source.replace('enum{', `enum(u${bits}){`))).toMatchObject({
    kind: 'executed',
    uncaughtException: undefined,
  });
});

test.each([
  '0..(z:{std.debug.print("g",.{});break :z @as(usize,0);})',
  '(z:{std.debug.print("g",.{});break :z @as(usize,1);})..1',
])('empty effectful range facts preserve endpoints and skip dead bodies: %s', (range) => {
  const source = `const std=@import("std");pub fn main()void{for(${range})|_|{const n:u8=true;_=n;}else{std.debug.print("e",.{});}}`;
  expect(executeProgram('zig', source)).toMatchObject({ kind: 'executed', stderr: 'ge', uncaughtException: undefined });
});

test.each([
  'const v:error{Other}!u8=try z:{std.debug.print("g",.{});break :z @as(error{Bad}!u8,1);};std.debug.print("{!}",.{v});',
  'const S=struct{fn f()error{Other}!u8{return try z:{std.debug.print("g",.{});break :z @as(error{Bad}!u8,1);};}};std.debug.print("{}",.{try S.f()});',
])('try operands retain their own error union in typed result locations: %s', (body) => {
  expect(executeProgram('zig', `const std=@import("std");pub fn main()!void{${body}}`)).toMatchObject({
    kind: 'executed',
    stderr: 'g1',
    uncaughtException: undefined,
  });
});

test.each(['.init()', '(.init())', 'z:{break :z .init();}'])(
  'try declaration literal context follows the direct call: %s',
  (operand) => {
    const source = `const S=struct{x:u8,fn init()!@This(){return .{.x=1};}};pub fn main()!void{const v:S=try ${operand};_=v;}`;
    expect(executeProgram('zig', source)).toMatchObject(
      operand === '.init()' ? { kind: 'executed', uncaughtException: undefined } : { kind: 'compileError' }
    );
  }
);

test.each(['try q.push(init.gpa,.{.k=1,.v=2});', 'try q.pushSlice(init.gpa,&.{.{.k=1,.v=2}});'])(
  'priority queue snapshots parents before comparator effects: %s',
  (push) => {
    const source = `const std=@import("std");const P=struct{k:u8,v:u8};const Context=struct{items:[]P};fn cmp(c:*Context,a:P,b:P)std.math.Order{c.items[0].v=9;return std.math.order(a.k,b.k);}pub fn main(init:std.process.Init)!void{var c=Context{.items=&.{}};var q=std.PriorityQueue(P,*Context,cmp).initContext(&c);defer q.deinit(init.gpa);try q.push(init.gpa,.{.k=2,.v=1});c.items=q.items;${push}std.debug.print("{} {}",.{q.items[0].v,q.items[1].v});}`;
    expect(executeProgram('zig', source)).toMatchObject({
      kind: 'executed',
      stderr: '2 1',
      uncaughtException: undefined,
    });
  }
);

test.each([false, true])('priority queue callback bodies can resolve their established queue type: %s', (helper) => {
  const update = 'qp.?.items[0].v=9;';
  const source = `const std=@import("std");const P=struct{k:u8,v:u8};const Q=std.PriorityQueue(P,void,cmp);var qp:?*Q=null;${helper ? `fn update()void{${update}}` : ''}fn cmp(_:void,a:P,b:P)std.math.Order{${helper ? 'update();' : update}return std.math.order(a.k,b.k);}pub fn main(init:std.process.Init)!void{var q:Q=.empty;defer q.deinit(init.gpa);qp=&q;try q.push(init.gpa,.{.k=2,.v=1});try q.push(init.gpa,.{.k=1,.v=2});std.debug.print("{} {}",.{q.items[0].v,q.items[1].v});}`;
  expect(executeProgram('zig', source)).toMatchObject({
    kind: 'executed',
    stderr: '2 1',
    uncaughtException: undefined,
  });
});

test('priority queues analyze comparator bodies only when comparison operations are used', () => {
  const source = `const std=@import("std");fn cmp(_:void,_:u8,_:u8)std.math.Order{const invalid:u8=true;_=invalid;return .eq;}pub fn main(init:std.process.Init)void{var q:std.PriorityQueue(u8,void,cmp)=.empty;defer q.deinit(init.gpa);std.debug.print("{}",.{q.count()});}`;
  expect(executeProgram('zig', source)).toMatchObject({ kind: 'executed', stderr: '0', uncaughtException: undefined });
  expect(executeProgram('zig', source.replace('_:u8,_:u8', '_:bool,_:u8'))).toMatchObject({ kind: 'compileError' });
});

test.each(['indexOf', 'find', 'findPos'])(
  'std.mem.%s searches repetitive sequences within the operation budget',
  (name) => {
    const args = name === 'findPos' ? 'u8,&text,0,&pattern' : 'u8,&text,&pattern';
    const source = `const std=@import("std");pub fn main()void{var text:[10000]u8=@splat('a');_=&text;var pattern:[100]u8=@splat('a');pattern[99]='b';std.debug.print("{any}|",.{std.mem.${name}(${args})});text[9999]='b';std.debug.print("{any}",.{std.mem.${name}(${args})});}`;
    expect(executeProgram('zig', source)).toMatchObject({
      kind: 'executed',
      stderr: 'null|9900',
      uncaughtException: undefined,
    });
  }
);

test.each(['1..3', '2..4', '0..2', '2..2'])('list appendSlice checks actual copy overlap after growth: %s', (range) => {
  const source = `const std=@import("std");pub fn main(init:std.process.Init)!void{var b=[_]u8{1,2,3,4,5,6};var l=std.ArrayList(u8).initBuffer(&b);try l.append(init.gpa,1);try l.append(init.gpa,2);try l.appendSlice(init.gpa,b[${range}]);std.debug.print("{any}",.{l.items});}`;
  expect(executeProgram('zig', source)).toMatchObject(
    range === '1..3' || range === '2..4'
      ? { kind: 'executed', uncaughtException: 'panic: @memcpy arguments alias' }
      : { kind: 'executed', stderr: range === '0..2' ? '{ 1, 2, 1, 2 }' : '{ 1, 2 }', uncaughtException: undefined }
  );
});

test.each([
  [
    'ordering',
    'const invert:*const fn(std.math.Order)std.math.Order=std.math.Order.invert;const compare:*const fn(std.math.Order,std.math.CompareOperator)bool=std.math.Order.compare;std.debug.print("{} {}",.{invert(.lt)==.gt,compare(.lt,.lt)});',
    'true true',
  ],
  [
    'turtle',
    'const t=Turtle.init(0,0);const forward:*const fn(Turtle)void=Turtle.forward;forward(t);std.debug.print("{}",.{t.canMoveForward()});',
    'true',
  ],
  [
    'formatting',
    'const digit:*const fn(u8,u8)error{InvalidCharacter}!u8=std.fmt.charToDigit;const letter:*const fn(u8,std.fmt.Case)u8=std.fmt.digitToChar;std.debug.print("{} {}",.{try digit(57,10),letter(10,.upper)});',
    '9 65',
  ],
  [
    'list',
    'const L=std.ArrayList(u8);const create:*const fn(std.mem.Allocator,usize)std.mem.Allocator.Error!L=L.initCapacity;const append:*const fn(*L,std.mem.Allocator,u8)std.mem.Allocator.Error!void=L.append;const last:*const fn(L)u8=L.getLast;var a=try create(init.gpa,2);defer a.deinit(init.gpa);try append(&a,init.gpa,9);std.debug.print("{}",.{last(a)});',
    '9',
  ],
  [
    'map',
    'const M=std.AutoHashMap(u8,u8);var m=M.init(init.gpa);defer m.deinit();try m.put(1,9);const get:*const fn(M,u8)?u8=M.get;const iterator:*const fn(*const M)M.Iterator=M.iterator;var it=iterator(&m);std.debug.print("{} {}",.{get(m,1).?,it.next().?.value_ptr.*});',
    '9 9',
  ],
  [
    'allocator',
    'const F=std.heap.FixedBufferAllocator;const create:*const fn([]u8)F=F.init;const allocator:*const fn(*F)std.mem.Allocator=F.allocator;var buffer:[32]u8=undefined;var f=create(&buffer);const a=try allocator(&f).alloc(u8,3);a[0]=9;std.debug.print("{}",.{a[0]});',
    '9',
  ],
  [
    'random',
    'const G=std.Random.DefaultPrng;const create:*const fn(u64)G=G.init;const next:*const fn(*G)u64=G.next;var a=create(42);var b=G.init(42);std.debug.print("{}",.{next(&a)==b.next()});',
    'true',
  ],
  [
    'writer',
    'const W=std.Io.Writer;const create:*const fn([]u8)W=W.fixed;const write:*const fn(*W,[]const u8)W.Error!void=W.writeAll;const buffered:*const fn(*const W)[]u8=W.buffered;var buffer:[8]u8=undefined;var w=create(&buffer);try write(&w,"abc");std.debug.print("{s}",.{buffered(&w)});',
    'abc',
  ],
  ['file', 'const stdout:*const fn()std.Io.File=std.Io.File.stdout;try stdout().writeStreamingAll(init.io,"abc");', ''],
  [
    'iterator',
    'var it=std.mem.splitScalar(u8,"a,b",\',\');const I=@TypeOf(it);const next:*const fn(*I)?[]const u8=I.next;const peek:*const fn(*const I)?[]const u8=I.peek;std.debug.print("{s} {s}",.{peek(&it).?,next(&it).?});',
    'a a',
  ],
  [
    'queue',
    'const C=struct{fn compare(_:void,a:u8,b:u8)std.math.Order{return std.math.order(a,b);}};const Q=std.PriorityQueue(u8,void,C.compare);var q:Q=.empty;defer q.deinit(init.gpa);const push:*const fn(*Q,std.mem.Allocator,u8)std.mem.Allocator.Error!void=Q.push;const count:*const fn(*const Q)usize=Q.count;try push(&q,init.gpa,9);std.debug.print("{}",.{count(&q)});',
    '1',
  ],
])('fixed native %s members are compatible stored function values', (family, body, stderr) => {
  const source = `const std=@import("std");pub fn main(init:std.process.Init)!void{_=&init;${body}}`;
  expect(executeProgram('zig', source)).toMatchObject({
    kind: 'executed',
    stderr,
    stdout: family === 'file' ? 'abc' : '',
    uncaughtException: undefined,
  });
});

test('fixed native function adapters retain identity and static receiver calls', () => {
  const source = `const std=@import("std");pub fn main()!void{const W=std.Io.Writer;var buffer:[8]u8=undefined;var w=W.fixed(&buffer);const f:*const fn(*W,[]const u8)W.Error!void=W.writeAll;try W.writeAll(&w,"a");try f(&w,"b");std.debug.print("{} {s}",.{f==&W.writeAll,W.buffered(&w)});}`;
  expect(executeProgram('zig', source)).toMatchObject({
    kind: 'executed',
    stderr: 'true ab',
    uncaughtException: undefined,
  });
});

test.each([
  'const R=union(enum){none,large:P};var l:std.ArrayList(R)=.empty;defer l.deinit(init.gpa);try l.append(init.gpa,.none);for(0..500)|_|{if(l.getLast()!=.none)unreachable;}',
  'var m=std.AutoHashMap(u8,P).init(init.gpa);defer m.deinit();for(0..500)|_|{if(m.get(1)!=null)unreachable;}',
  'const l:std.ArrayList(P)=.empty;for(0..500)|_|{if(l.getLastOrNull()!=null)unreachable;}',
  'const R=struct{value:?P};var l:std.ArrayList(R)=.empty;defer l.deinit(init.gpa);try l.append(init.gpa,.{.value=null});for(0..500)|_|{if(l.getLast().value!=null)unreachable;}',
  'const R=[2]?P;var l:std.ArrayList(R)=.empty;defer l.deinit(init.gpa);try l.append(init.gpa,.{null,null});for(0..500)|_|{if(l.getLast()[0]!=null)unreachable;}',
  'const R=error{Bad}!P;var l:std.ArrayList(R)=.empty;defer l.deinit(init.gpa);try l.append(init.gpa,error.Bad);for(0..500)|_|{_=l.getLast() catch {};}',
])('native result copying charges only active aggregate storage: %s', (body) => {
  const source = `const std=@import("std");const P=struct{a:[3000]u8};pub fn main(init:std.process.Init)!void{_=&init;${body}std.debug.print("ok",.{});}`;
  expect(executeProgram('zig', source)).toMatchObject({ kind: 'executed', stderr: 'ok', uncaughtException: undefined });
});

test('native result copying retains full charges and independent storage for present aggregates', () => {
  const source = `const std=@import("std");const P=struct{a:[3000]u8};pub fn main(init:std.process.Init)!void{var l:std.ArrayList(P)=.empty;defer l.deinit(init.gpa);try l.append(init.gpa,.{.a=@splat(1)});for(0..500)|_|{const p=&l.getLast();if(p.a[0]!=1)unreachable;}}`;
  expect(executeProgram('zig', source)).toMatchObject({ kind: 'limitExceeded', limit: 'operations' });
});

test.each(['union(enum){one:void}', 'struct{u:union(enum){one:void}}'])(
  'copy plans keep singleton aggregate arrays virtual: %s',
  (type) => {
    const source = `const std=@import("std");const U=${type};fn len(a:[2000000]U)usize{return a.len;}pub fn main()void{const a:[2000000]U=undefined;std.debug.print("{}",.{len(a)});}`;
    expect(executeProgram('zig', source)).toMatchObject({
      kind: 'executed',
      stderr: '2000000',
      uncaughtException: undefined,
    });
  }
);

test.each(['try q.push(init.gpa,1);', 'try q.pushSlice(init.gpa,&.{1});'])(
  'queue movement reloads public headers after comparisons: %s',
  (push) => {
    const source = `const std=@import("std");const Q=std.PriorityQueue(u8,void,cmp);var qp:?*Q=null;var b=[_]u8{8,9};fn cmp(_:void,a:u8,c:u8)std.math.Order{qp.?.items=&b;return std.math.order(a,c);}pub fn main(init:std.process.Init)!void{var q:Q=.empty;qp=&q;try q.push(init.gpa,2);const old=q.items;defer{q.items=old;q.deinit(init.gpa);}${push}std.debug.print("{} {} {}",.{q.items[0],q.items[1],old[0]});}`;
    expect(executeProgram('zig', source)).toMatchObject({
      kind: 'executed',
      stderr: '1 2 2',
      uncaughtException: undefined,
    });
  }
);

test('queue removal reloads public headers after comparisons', () => {
  const source = `const std=@import("std");const Q=std.PriorityQueue(u8,void,cmp);var qp:?*Q=null;var armed=false;var b=[_]u8{8,9,10};fn cmp(_:void,a:u8,c:u8)std.math.Order{if(armed)qp.?.items=&b;return std.math.order(a,c);}pub fn main(init:std.process.Init)!void{var q:Q=.empty;qp=&q;try q.pushSlice(init.gpa,&.{1,2,3,4});const old=q.items;defer{q.items=old;q.deinit(init.gpa);}armed=true;const out=q.pop().?;std.debug.print("{} {} {} {}",.{out,q.items[0],q.items[1],old[0]});}`;
  expect(executeProgram('zig', source)).toMatchObject({
    kind: 'executed',
    stderr: '1 4 9 4',
    uncaughtException: undefined,
  });
});

test.each([
  ['const a=[1:0]u8{7};', 'a', '1'],
  ['var a=[1:0]u8{7};const p=&a;', 'p', '1'],
  ['var a=[1:0]u8{7};const s:[:0]u8=&a;', 's', '1'],
  ['const a=[0:0]u8{};', 'a', '0'],
])('sentinel element panics keep logical lengths: %s', (setup, value, length) => {
  const source = (index: string): string =>
    `const std=@import("std");pub fn main()void{${setup}var n:usize=${index};_=&n;std.debug.print("{}",.{${value}[n]});}`;
  expect(executeProgram('zig', source(String(Number(length) + 1)))).toMatchObject({
    kind: 'executed',
    uncaughtException: `panic: index out of bounds: index ${Number(length) + 1}, len ${length}`,
  });
  expect(executeProgram('zig', source(length))).toMatchObject({
    kind: 'executed',
    stderr: '0',
    uncaughtException: undefined,
  });
});

test.each([
  'error{AccessDenied,BrokenPipe,Canceled,DeviceBusy,DiskQuota,FileBusy,FileTooBig,InputOutput,LockViolation,NoDevice,NoSpaceLeft,NotOpenForWriting,PermissionDenied,SystemResources,Unexpected,WouldBlock}',
  'std.Io.File.Writer.Error',
  'std.Io.Writer.Error',
])('file write callbacks use the file-write contract: %s', (errorSet) => {
  const source = `const std=@import("std");pub fn main(init:std.process.Init)!void{const E=${errorSet};const f:*const fn(std.Io.File,std.Io,[]const u8)E!void=std.Io.File.writeStreamingAll;try f(std.Io.File.stdout(),init.io,"ok");}`;
  expect(executeProgram('zig', source)).toMatchObject(
    errorSet === 'std.Io.Writer.Error'
      ? { kind: 'compileError' }
      : { kind: 'executed', stdout: 'ok', uncaughtException: undefined }
  );
});

test.each([
  'const S=struct{var n=[1:0]u8{9};fn get()*const [1:0]u8{return &n;}};const f:*const fn()*const [1]u8=S.get;std.debug.print("{}",.{f()[0]});',
  'const f:*const fn(u8)void=std.process.exit;std.debug.print("9",.{});f(0);',
  'const f:*const fn(u8,u8)anyerror!u8=std.fmt.charToDigit;std.debug.print("{}",.{try f(57,10)});',
  'const f:fn(u8,u8)anyerror!u8=std.fmt.charToDigit;std.debug.print("{}",.{try f(57,10)});',
  'const S=struct{fn get(p:*const u8)u8{return p.*;}};var n:u8=9;const f:*const fn(*u8)u8=S.get;std.debug.print("{}",.{f(&n)});',
  'const S=struct{fn get(p:?*const u8)u8{return if(p)|v|v.* else 0;}};var n:u8=9;const f:*const fn(*u8)u8=S.get;std.debug.print("{}",.{f(&n)});',
  'const S=struct{fn get(p:*const u8)u8{return p.*;}};var n:u8=9;var f:*const fn(*const u8)u8=S.get;_=&f;const g:*const fn(*u8)u8=f;std.debug.print("{}",.{g(&n)});',
])('function coercions preserve compatible parameter and return representations: %s', (body) => {
  expect(executeProgram('zig', `const std=@import("std");pub fn main()!void{${body}}`)).toMatchObject({
    kind: 'executed',
    stderr: '9',
    uncaughtException: undefined,
  });
});

test.each([
  'const S=struct{fn get()[1:0]u8{return .{9};}};const f:*const fn()[1]u8=S.get;_=f;',
  'const f:*fn(u8,u8)error{InvalidCharacter}!u8=std.fmt.charToDigit;_=f;',
  'const f:*const fn(u8,u8)anyerror!u16=std.fmt.charToDigit;_=f;',
  'const S=struct{fn get(p:u16)u8{return @intCast(p);}};const f:*const fn(u8)u8=S.get;_=f;',
  'const S=struct{fn get(p:*u8)u8{return p.*;}};const f:*const fn(*const u8)u8=S.get;_=f;',
  'const S=struct{fn get(p:*const u8)u8{return p.*;}};const f:*const fn(?*const u8)u8=S.get;_=f;',
  'const f:*const fn(u8,u8)error{}!u8=std.fmt.charToDigit;_=f;',
])('function coercions reject incompatible parameter and return representations: %s', (body) => {
  expect(executeProgram('zig', `const std=@import("std");pub fn main()void{${body}}`)).toMatchObject({
    kind: 'compileError',
  });
});

test.each(['sort', 'queue'])('native %s callbacks share function variance rules', (operation) => {
  const source = `const std=@import("std");const C=struct{offset:u8};fn less(c:*const C,a:u8,b:u8)bool{return a+c.offset<b+c.offset;}fn order(c:*const C,a:u8,b:u8)std.math.Order{return std.math.order(a+c.offset,b+c.offset);}pub fn main(init:std.process.Init)!void{_=&init;var c=C{.offset=0};${operation === 'sort' ? 'var a=[_]u8{2,1};std.mem.sort(u8,&a,&c,less);std.debug.print("{}",.{a[0]});' : 'var q=std.PriorityQueue(u8,*C,order).initContext(&c);defer q.deinit(init.gpa);try q.pushSlice(init.gpa,&.{2,1});std.debug.print("{}",.{q.pop().?});'}}`;
  expect(executeProgram('zig', source)).toMatchObject({ kind: 'executed', stderr: '1', uncaughtException: undefined });
});

test.each(['@as(F,compare)', '@as(F,(&compare).*)'])(
  'queue type identity survives compatible comparator coercions: %s',
  (cast) => {
    const source = `const std=@import("std");const C=struct{};fn compare(_: *const C,a:u8,b:u8)std.math.Order{return std.math.order(a,b);}const F=fn(*C,u8,u8)std.math.Order;const A=std.PriorityQueue(u8,*C,compare);const B=std.PriorityQueue(u8,*C,${cast});pub fn main()void{std.debug.print("{}",.{A==B});}`;
    expect(executeProgram('zig', source)).toMatchObject({
      kind: 'executed',
      stderr: 'true',
      uncaughtException: undefined,
    });
  }
);

test('comparator body-type coercions keep queue construction lazy', () => {
  const source = `const std=@import("std");const C=struct{};const F=fn(*C,u8,u8)std.math.Order;const Q=std.PriorityQueue(u8,*C,@as(F,compare));var qp:?*Q=null;fn compare(_: *const C,a:u8,b:u8)std.math.Order{_=qp.?.count();return std.math.order(a,b);}pub fn main(init:std.process.Init)!void{var c:C=.{};var q=Q.initContext(&c);defer q.deinit(init.gpa);qp=&q;try q.pushSlice(init.gpa,&.{2,1});std.debug.print("{}",.{q.pop().?});}`;
  expect(executeProgram('zig', source)).toMatchObject({ kind: 'executed', stderr: '1', uncaughtException: undefined });
});

test.each(['const', 'var'])('global %s aggregate copies share the compilation storage budget', (kind) => {
  const declarations = Array.from({ length: 12 }, (_, index) => `${kind} b${index}:[100000]u8=a;`).join('');
  const uses = Array.from({ length: 12 }, (_, index) => `_=&b${index};`).join('');
  expect(executeProgram('zig', `const a:[100000]u8=undefined;${declarations}pub fn main()void{${uses}}`)).toMatchObject(
    { kind: 'limitExceeded', limit: 'storage' }
  );
});

test.each(['local', 'global'])('null optional %s bindings validate their payload layout', (scope) => {
  const declaration = 'const o:?U=null;';
  const source = `const U=packed union{a:u3,b:u4};${scope === 'global' ? declaration : ''}pub fn main()void{${scope === 'local' ? declaration : ''}_=o;}`;
  expect(executeProgram('zig', source)).toMatchObject({ kind: 'compileError' });
});

test.each(['+', '-', '*', '/'])('ordinary extended float %s charges wide rational arithmetic', (operator) => {
  const source = `pub fn main()void{var x:f128=0x1p16000;var y:f128=0x1p-16000;_=&x;_=&y;for(0..10000)|_|{_=x${operator}y;}}`;
  expect(executeProgram('zig', source)).toMatchObject({ kind: 'limitExceeded', limit: 'operations' });
});

test.each([2, 3])('turtle containment visits shared types once with %s pointer fields', (count) => {
  const definitions = Array.from(
    { length: 20 },
    (_, index) =>
      `const S${index + 1}=struct{${Array.from({ length: count }, (_, field) => `p${field}:?*S${index}=null`).join(',')}};`
  ).join('');
  const locals = Array.from({ length: 20 }, (_, index) => `var s${index}:S${index + 1}=.{};_=&s${index};`).join('');
  const result = executeProgram(
    'zig',
    `const S0=struct{x:u8};${definitions}pub fn main()void{${locals}const t=Turtle.init();_=t.canMoveForward();}`
  );
  expect(result).toMatchObject({ kind: 'executed', uncaughtException: undefined });
});

test.each(['void', '[1001]void'])('virtual %s array keys hash without traversing empty element data', (child) => {
  const length = child === 'void' ? 1_000_001 : 1000;
  const source = `const std=@import("std");pub fn main(init:std.process.Init)!void{const s=try init.gpa.alloc(${child},${length});defer init.gpa.free(s);const a=s[0..${length}].*;var m=std.AutoHashMap([${length}]${child},u8).init(init.gpa);defer m.deinit();try m.put(a,1);std.debug.print("{}",.{m.count()});}`;
  expect(executeProgram('zig', source)).toMatchObject({ kind: 'executed', stderr: '1', uncaughtException: undefined });
});

test.each(['gcd', 'lcm'])('wide %s remainders share the integer work budget', (operation) => {
  let a = 1n;
  let b = 1n;
  for (let index = 0; index < 20_000; index++) [a, b] = [b, a + b];
  const source = `const std=@import("std");pub fn main()void{_=std.math.${operation}(0x${a.toString(16)},0x${b.toString(16)});}`;
  expect(executeProgram('zig', source)).toMatchObject({ kind: 'limitExceeded', limit: 'operations' });
});

test.each(['if', 'while'])(
  'retained %s optional payload pointers survive clearing and replacing the outer value',
  (capture) => {
    const source = `const std=@import("std");pub fn main()void{
    var o:??u8=@as(?u8,null);
    ${capture}(o)|*p|{
      o=null;std.debug.print("{?} {}|",.{p.*,o==null});
      p.*=1;std.debug.print("{?} {}|",.{p.*,o==null});
      o=@as(?u8,7);o=null;std.debug.print("{?} {}|",.{p.*,o==null});
      o=@as(?u8,9);p.*=3;std.debug.print("{?} {?}",.{p.*,o.?});
      ${capture === 'while' ? 'break;' : ''}
    }
  }`;
    expect(executeProgram('zig', source)).toMatchObject({
      kind: 'executed',
      stderr: 'null true|1 true|7 true|3 3',
      uncaughtException: undefined,
    });
  }
);

test.each(['a:u8,b:u16', 'a:enum{a,b},b:u1', 'a:*u8,b:usize'])(
  'absent packed payloads reject invalid fields %s while pointer bindings stay lazy',
  (fields) => {
    const definition = `const U=packed union{${fields}};`;
    expect(executeProgram('zig', `${definition}pub fn main()void{const o:?U=null;_=o;}`)).toMatchObject({
      kind: 'compileError',
    });
    expect(executeProgram('zig', `${definition}pub fn main()void{const p:?*U=null;_=p;}`)).toMatchObject({
      kind: 'executed',
      uncaughtException: undefined,
    });
  }
);

test('captured nested optional aggregate locations survive present and absent assignments', () => {
  const source = `const std=@import("std");pub fn main()void{
    var o:??[2]u8=@as(?[2]u8,.{1,2});
    if(o)|*p|{
      const e=&p.*.?[0];
      o=@as(?[2]u8,.{7,8});o=null;
      std.debug.print("{} {}|",.{e.*,o==null});
      e.*=9;std.debug.print("{} {}",.{p.*.?[0],o==null});
    }
  }`;
  expect(executeProgram('zig', source)).toMatchObject({
    kind: 'executed',
    stderr: '7 true|9 true',
    uncaughtException: undefined,
  });
});

test.each(['allocatedSlice()', 'unusedCapacitySlice()'])(
  'priority queues retain exact zero-sized %s lengths',
  (view) => {
    const source = `const std=@import("std");fn cmp(_:void,_:void,_:void)std.math.Order{return .eq;}pub fn main(init:std.process.Init)!void{var a:std.ArrayList(void)=.empty;try a.append(init.gpa,{});var q:std.PriorityQueue(void,void,cmp)=.empty;q.items=a.${view};std.debug.print("{} {}",.{q.items.len,q.count()});}`;
    const length = view === 'allocatedSlice()' ? '18446744073709551615' : '18446744073709551614';
    expect(executeProgram('zig', source)).toMatchObject({
      kind: 'executed',
      stderr: `${length} ${length}`,
      uncaughtException: undefined,
    });
  }
);

test.each(['5..3', '2..1'])('known descending for range %s fails in an untaken runtime branch', (range) => {
  expect(executeProgram('zig', `pub fn main()void{var f=false;_=&f;if(f){for(${range})|_|{}}}`)).toMatchObject({
    kind: 'compileError',
  });
});

test.each(['.b', '@enumFromInt(42)'])('known non-exhaustive enum %s selects its proper fallback', (value) => {
  const unknown = value !== '.b';
  const fallback = unknown
    ? 'else=>std.debug.print("named",.{}),_=>std.debug.print("unknown",.{})'
    : '_=>std.debug.print("unknown",.{}),else=>std.debug.print("named",.{})';
  const source = `const std=@import("std");const E=enum(u8){a,b,_};pub fn main()void{const x:E=${value};switch(x){.a=>{},${fallback}}}`;
  expect(executeProgram('zig', source)).toMatchObject({
    kind: 'executed',
    stderr: unknown ? 'unknown' : 'named',
    uncaughtException: undefined,
  });
});

test.each([false, true])('anytype preserves known type-bearing unions nested in a struct: %s', (nested) => {
  const source = `const std=@import("std");const U=union(enum){t:type};const S=struct{u:U};fn zero(v:anytype) ${nested ? 'v.u.t' : 'v.t'}{return 0;}pub fn main()void{const x=zero(${nested ? 'S{.u=U{.t=u8}}' : 'U{.t=u8}'});std.debug.print("{} {}",.{x,@TypeOf(x)});}`;
  expect(executeProgram('zig', source)).toMatchObject({
    kind: 'executed',
    stderr: '0 u8',
    uncaughtException: undefined,
  });
});

test('void sentinel types retain distinct array and slice metadata and their sentinel access', () => {
  const source = `const std=@import("std");pub fn main()void{
    const a=[1:{}]void{{}};
    const plain=[1]void{{}};
    const s:[:{}]const void=&a;
    var n:usize=1;_=&n;
    const dynamic=a[0..(n):{}];
    std.debug.print("{} {}|{} {}|{} {}|{}",.{@TypeOf(a),a[1],@TypeOf(s),s[1],@TypeOf(dynamic),dynamic[1],@TypeOf(a)==@TypeOf(plain)});
  }`;
  expect(executeProgram('zig', source)).toMatchObject({
    kind: 'executed',
    stderr: '[1:{}]void void|[:{}]const void void|[:{}]const void void|false',
    uncaughtException: undefined,
  });
});

test.each([
  'const T=[1:P{.x=0}]P;_=@typeName(T);',
  'const T=[:P{.x=0}]const P;_=@typeName(T);',
  'const T=[1:.{0}][1]u8;_=@typeName(T);',
  'const T=[1:null]?P;_=@typeName(T);',
  'var a:[2]P=.{.{.x=0},.{.x=0}};_=&a;var end:usize=1;_=&end;_=a[0..end:P{.x=0}];',
])('non-scalar sentinel declarations and slices are rejected: %s', (body) => {
  const source = `const P=struct{x:u8};pub fn main()void{${body}}`;
  expect(executeProgram('zig', source)).toMatchObject({
    kind: 'compileError',
    diagnostics: [{ message: expect.stringContaining('スカラー型') }],
  });
});

test('optional scalar sentinels retain the null sentinel', () => {
  const source = `const std=@import("std");pub fn main()void{const a=[1:null]?u8{7};std.debug.print("{any} {any}",.{a[0],a[1]});}`;
  expect(executeProgram('zig', source)).toMatchObject({
    kind: 'executed',
    stderr: '7 null',
    uncaughtException: undefined,
  });
});

test.each([
  ['u8', '&o.?'],
  ['S', '&o.?.x'],
  ['[1]u8', '&o.?[0]'],
  ['S', 'o.?.x'],
  ['[1]u8', 'o.?[0]'],
  ['??u8', '&o.?.?'],
  ['???u8', '&o.?.?.?'],
  ['?[1]u8', '&o.?.?[0]'],
  ['[1]u8', 'o.?[0..]'],
  ['[1]u8', '&o.?[0..].*'],
  ['[]u8', 'o.?[0..]'],
])('known-null optional projections reject %s through %s at compile time', (type, value) => {
  const source = `const S=struct{x:u8};pub fn main()void{var flag=false;_=&flag;if(flag){const o:?${type}=null;const x=${value};_=x;}}`;
  expect(executeProgram('zig', source)).toMatchObject({
    kind: 'compileError',
    diagnostics: [{ message: expect.stringContaining('null の optional') }],
  });
});

test.each(['f', 'method'])('calling %s through a known-null optional is a compile error', (member) => {
  const source = `const S=struct{f:*const fn()void,fn method(self:S)void{_=self;}};pub fn main()void{var flag=false;_=&flag;if(flag){const o:?S=null;o.?.${member}();}}`;
  expect(executeProgram('zig', source)).toMatchObject({
    kind: 'compileError',
    diagnostics: [{ message: expect.stringContaining('null の optional') }],
  });
});

test('a present nested optional retains its payload address', () => {
  const source = `const std=@import("std");pub fn main()void{const o:??u8=@as(?u8,7);const p=&o.?.?;std.debug.print("{}",.{p.*});}`;
  expect(executeProgram('zig', source)).toMatchObject({ kind: 'executed', stderr: '7', uncaughtException: undefined });
});

test.each(['const o:?u8=null;_=o.?;', 'var o:?u8=null;_=&o;const p=&o.?;_=p;'])(
  'by-value and unknown optional unwraps preserve runtime checks: %s',
  (body) => {
    const source = `const std=@import("std");pub fn main()void{var flag=false;_=&flag;if(flag){${body}}std.debug.print("ok",.{});}`;
    expect(executeProgram('zig', source)).toMatchObject({
      kind: 'executed',
      stderr: 'ok',
      uncaughtException: undefined,
    });
  }
);

test('large virtual void sentinel arrays retain their extra logical element', () => {
  const source = `const std=@import("std");pub fn main()void{const a:[1000001:{}]void=@splat({});std.debug.print("{} {} {}",.{a.len,@TypeOf(a),a[1000001]});}`;
  expect(executeProgram('zig', source)).toMatchObject({
    kind: 'executed',
    stderr: '1000001 [1000001:{}]void void',
    uncaughtException: undefined,
  });
});

test('format counts keep usize identity through anytype specialization', () => {
  const source = `const std=@import("std");fn identity(n:anytype)bool{return @TypeOf(n)==usize;}pub fn main()void{const n=std.fmt.count("{}",.{42});std.debug.print("{} {} {}",.{n,@TypeOf(n),identity(n)});}`;
  expect(executeProgram('zig', source)).toMatchObject({
    kind: 'executed',
    stderr: '2 usize true',
    uncaughtException: undefined,
  });
});

test.each(['a:u3,b:u4', 'a:u8,b:u16', 'a:enum{a,b},b:u1', 'a:*u8,b:usize'])(
  'destructuring validates absent packed payload fields %s',
  (fields) => {
    const definition = `const U=packed union{${fields}};`;
    expect(
      executeProgram('zig', `${definition}pub fn main()void{const o:?U,const n:u8=.{null,1};_=o;_=n;}`)
    ).toMatchObject({ kind: 'compileError' });
    expect(
      executeProgram('zig', `${definition}pub fn main()void{const o:?*U,const n:u8=.{null,1};_=o;_=n;}`)
    ).toMatchObject({ kind: 'executed', uncaughtException: undefined });
  }
);

test.each(['struct{buffer:[1000001]u8}', 'struct{buffer:[1000000]u8}', 'union(enum){buffer:[1000001]u8,empty:void}'])(
  'absent %s payload layouts do not reserve their potential storage',
  (type) => {
    const source = `const std=@import("std");const T=${type};const g:?T=null;pub fn main()void{const o:?T=null;const d:?T,const n:u8=.{null,1};std.debug.print("{} {} {} {}",.{g==null,o==null,d==null,n});}`;
    expect(executeProgram('zig', source)).toMatchObject({
      kind: 'executed',
      stderr: 'true true true 1',
      uncaughtException: undefined,
    });
  }
);

test.each([
  'splitSequence:next',
  'splitSequence:first',
  'splitSequence:peek',
  'tokenizeSequence:next',
  'tokenizeSequence:peek',
])('sequence iterator %s scans repetitive text in linear work', (variant) => {
  const [factory, method] = variant.split(':');
  const optional = method === 'first' ? '' : '.?';
  const source = `const std=@import("std");pub fn main()void{var i=std.mem.${factory}(u8,"${'a'.repeat(10_000)}","${'a'.repeat(99)}b");std.debug.print("{}",.{i.${method}()${optional}.len});}`;
  expect(executeProgram('zig', source)).toMatchObject({
    kind: 'executed',
    stderr: '10000',
    uncaughtException: undefined,
  });
});

test.each(['if', 'while'])(
  'ordinary %s optional payload pointers retain separate scalar and aggregate storage',
  (capture) => {
    const source = `const std=@import("std");pub fn main()void{
    var o:?u8=7;
    ${capture}(o)|*p|{o=null;p.*=9;std.debug.print("{} {}|",.{p.*,o==null});o=3;o=null;std.debug.print("{} {}|",.{p.*,o==null});${capture === 'while' ? 'break;' : ''}}
    var a:?[2]u8=.{1,2};
    ${capture}(a)|*p|{a=null;p.*[0]=9;std.debug.print("{} {}|",.{p.*[0],a==null});a=.{3,4};a=null;std.debug.print("{} {}",.{p.*[0],a==null});${capture === 'while' ? 'break;' : ''}}
  }`;
    expect(executeProgram('zig', source)).toMatchObject({
      kind: 'executed',
      stderr: '9 true|3 true|9 true|3 true',
      uncaughtException: undefined,
    });
  }
);

test('ordinary optional unwrap pointers preserve tags while pointer niches share their null representation', () => {
  const source = `const std=@import("std");pub fn main()void{var o:?u8=7;const p=&o.?;o=null;p.*=9;var x:u8=1;var q:?*u8=&x;const qp=&q.?;q=null;qp.*=&x;std.debug.print("{} {} {}",.{p.*,o==null,q==null});}`;
  expect(executeProgram('zig', source)).toMatchObject({
    kind: 'executed',
    stderr: '9 true false',
    uncaughtException: undefined,
  });
});

test.each(['[1:0]u8', '[0:0]u8', '[1:7]u8'])('assignments copy mutable %s sentinel elements', (type) => {
  const length = type.startsWith('[0:') ? 0 : 1;
  const source = `const std=@import("std");pub fn main()void{var a:${type}=undefined;var b:${type}=undefined;var n:usize=${length};_=&n;a[n]=9;b=a;std.debug.print("{}",.{b[n]});}`;
  expect(executeProgram('zig', source)).toMatchObject({ kind: 'executed', stderr: '9', uncaughtException: undefined });
});

test.each(['a', 'b'])('replacement searches repetitive %s input within linear work', (character) => {
  const last = character === 'a' ? 'b' : 'a';
  const source = `const std=@import("std");pub fn main()void{var out:[10000]u8=undefined;const n=std.mem.replace(u8,"${character.repeat(10_000)}","${character.repeat(99)}${last}","z",&out);std.debug.print("{} {c}",.{n,out[9999]});}`;
  expect(executeProgram('zig', source)).toMatchObject({
    kind: 'executed',
    stderr: `0 ${character}`,
    uncaughtException: undefined,
  });
});

test.each([
  ['', '0 97 97 97'],
  ['a[100]=98;a[200]=98;', '2 122 122 97'],
])('left-shifted replacement searches stay linear with %s', (setup, expected) => {
  const source = `const std=@import("std");pub fn main()void{var a:[10001]u8=@splat(97);var n:[100]u8=@splat(97);n[99]=98;${setup}const k=std.mem.replace(u8,a[1..],&n,"z",a[0..10000]);std.debug.print("{} {} {} {}",.{k,a[0],a[1],a[2]});}`;
  expect(executeProgram('zig', source)).toMatchObject({
    kind: 'executed',
    stderr: expected,
    uncaughtException: undefined,
  });
});

test('replacement scans preserve live input and pattern aliases across sequential writes', () => {
  const source = `const std=@import("std");pub fn main()void{
    var a=[_]u8{'a','b','a','d','e',0};
    const n=std.mem.replace(u8,a[0..5],"aa","Z",a[1..6]);
    var pattern=[_]u8{'a','b',0,0};
    const m=std.mem.replace(u8,"axab",pattern[0..2],"Z",&pattern);
    std.debug.print("{} {s}|{} {s}",.{n,a[1..5],m,pattern});
  }`;
  expect(executeProgram('zig', source)).toMatchObject({
    kind: 'executed',
    stderr: '1 aZde|0 axab',
    uncaughtException: undefined,
  });
});

test('nested sentinel array assignments preserve sentinel element pointers', () => {
  const source = `const std=@import("std");pub fn main()void{var a:[1][1:0]u8=.{.{1}};var b:[1][1:0]u8=.{.{2}};var n:usize=1;_=&n;const p=&b[0][n];a[0][n]=9;b=a;std.debug.print("{} {}",.{b[0][n],p.*});}`;
  expect(executeProgram('zig', source)).toMatchObject({
    kind: 'executed',
    stderr: '9 9',
    uncaughtException: undefined,
  });
});

test('nested optional projections observe replacement through every enclosing payload cell', () => {
  const source = `const std=@import("std");pub fn main()void{var o:???u8=@as(??u8,@as(?u8,1));const p=&o.?.?;o=@as(??u8,@as(?u8,7));o=null;std.debug.print("{?} {}",.{p.*,o==null});}`;
  expect(executeProgram('zig', source)).toMatchObject({
    kind: 'executed',
    stderr: '7 true',
    uncaughtException: undefined,
  });
});

test('native iterator updates preserve retained optional index payloads', () => {
  const source = `const std=@import("std");pub fn main()void{var it=std.mem.splitScalar(u8,"a,b",',');const p=&it.index.?;_=it.next();std.debug.print("{}|",.{p.*});_=it.next();p.*=9;std.debug.print("{} {}",.{p.*,it.index==null});}`;
  expect(executeProgram('zig', source)).toMatchObject({
    kind: 'executed',
    stderr: '2|9 true',
    uncaughtException: undefined,
  });
});

test.each(['a:u3,b:u4', 'a:u8,b:u16', 'a:u64,b:*u8'])(
  'discarded unionInit results validate every packed field: %s',
  (fields) => {
    const source = `const U=packed union{${fields}};pub fn main()void{_=@unionInit(U,"a",1);}`;
    expect(executeProgram('zig', source)).toMatchObject({ kind: 'compileError' });
  }
);

test.each([
  [1000, 'u8', 1000, '8000'],
  [1_000_001, 'u8', 1, '8'],
  [1000, 'u64', 1000, '8000'],
])('addressed union variants budget only touched bytes for [%s]%s', (size, child, count, expected) => {
  const source = `const std=@import("std");const U=union(enum){data:[${size}]${child},byte:u8};fn identity(u:U)U{return u;}fn next(n:u8)u8{var u:U=.{.byte=n};const p=&u.byte;p.*+=1;const copy=identity(u);return copy.byte;}pub fn main()void{var total:usize=0;for(0..${count})|_|total+=next(7);std.debug.print("{}",.{total});}`;
  expect(executeProgram('zig', source)).toMatchObject({
    kind: 'executed',
    stderr: expected,
    uncaughtException: undefined,
  });
});

test('union construction budgets only its active logical payload', () => {
  const source = `const std=@import("std");const U=union(enum){large:[1000001]u8,empty:void};pub fn main()void{const a=@unionInit(U,"empty",{});const b:U=.empty;const c=U{.empty={}};std.debug.print("{} {} {}",.{a==.empty,b==.empty,c==.empty});}`;
  expect(executeProgram('zig', source)).toMatchObject({
    kind: 'executed',
    stderr: 'true true true',
    uncaughtException: undefined,
  });
});

test.each(['struct{t:type}', 'union(enum){t:type}'])(
  'generic null optional %s descriptors retain their known specialization value',
  (type) => {
    const source = `const std=@import("std");const D=${type};fn make(o:anytype)(if(o==null) u8 else o.?.t){return 0;}pub fn main()void{const x=make(@as(?D,null));std.debug.print("{} {}",.{x,@TypeOf(x)});}`;
    expect(executeProgram('zig', source)).toMatchObject({
      kind: 'executed',
      stderr: '0 u8',
      uncaughtException: undefined,
    });
  }
);

test.each(['f32', 'f64'])('floating power %s preserves unit bases with nonfinite exponents', (type) => {
  const source = `const std=@import("std");pub fn main()void{var i=std.math.inf(${type});var n=std.math.nan(${type});_=&i;_=&n;std.debug.print("{d} {d} {d} {d} {}",.{std.math.pow(${type},-1,i),std.math.pow(${type},-1,-i),std.math.pow(${type},1,i),std.math.pow(${type},1,n),std.math.isNan(std.math.pow(${type},-1,n))});}`;
  expect(executeProgram('zig', source)).toMatchObject({
    kind: 'executed',
    stderr: '1 1 1 1 true',
    uncaughtException: undefined,
  });
});

test.each(['0..', '0..1'])('ordinary sentinel slice %s inherits its type without asserting its bytes', (range) => {
  const source = `const std=@import("std");pub fn main()void{var a=[1:0]u8{1};a[1]=9;const s=a[${range}];var n:usize=1;_=&n;std.debug.print("{}",.{s[n]});}`;
  expect(executeProgram('zig', source)).toMatchObject({ kind: 'executed', stderr: '9', uncaughtException: undefined });
  expect(executeProgram('zig', source.replace(`a[${range}]`, 'a[0..1:0]'))).toMatchObject({
    kind: 'executed',
    uncaughtException: expect.stringContaining('sentinel mismatch'),
  });
});

test.each(['.{1}', '0..1'])('nonempty inline for %s propagates guaranteed return', (operand) => {
  const source = `const std=@import("std");fn f()u8{inline for(${operand})|_|{return 3;}}pub fn main()void{std.debug.print("{}",.{f()});}`;
  expect(executeProgram('zig', source)).toMatchObject({ kind: 'executed', stderr: '3', uncaughtException: undefined });
});

test.each(['inline for(.{})|_|{return 3;}', 'inline for(0..1)|_|{break;}', 'inline for(0..1)|_|{continue;}'])(
  'inline loop fallthrough still requires a return: %s',
  (body) => {
    expect(executeProgram('zig', `fn f()u8{${body}}pub fn main()void{_=f();}`)).toMatchObject({ kind: 'compileError' });
  }
);

test.each(['0.007', '0.014'])('f32 natural-base logarithms preserve declared-base rounding for %s', (value) => {
  const source = `const std=@import("std");pub fn main()void{var e:f32=std.math.e;var x:f32=${value};_=&e;_=&x;std.debug.print("{}",.{std.math.log(f32,e,x)==@log(x)});}`;
  expect(executeProgram('zig', source)).toMatchObject({
    kind: 'executed',
    stderr: 'true',
    uncaughtException: undefined,
  });
});

test.each([10_000, 12_000])('replacement uses linear search for disjoint shared-buffer output at %s', (offset) => {
  const source = `const std=@import("std");pub fn main()void{var a:[30000]u8=@splat(97);var n:[100]u8=@splat(97);n[99]=98;const c=std.mem.replace(u8,a[0..10000],&n,"z",a[${offset}..]);std.debug.print("{} {}",.{c,a[${offset}]});}`;
  expect(executeProgram('zig', source)).toMatchObject({
    kind: 'executed',
    stderr: '0 97',
    uncaughtException: undefined,
  });
});

test.each([0, 7])('sentinel %s source assignment respects an ordinary destination extent', (sentinel) => {
  const source = `const std=@import("std");pub fn main()void{var a=[_]u8{1,2,3};const b=[1:${sentinel}]u8{9};a[0..1].*=b;std.debug.print("{any}",.{a});}`;
  expect(executeProgram('zig', source)).toMatchObject({
    kind: 'executed',
    stderr: '{ 9, 2, 3 }',
    uncaughtException: undefined,
  });
});

test.each(['[1:0]u8', '[0:0]u8', '[1:7]u8'])('byte-backed %s copies retain stored sentinel bytes', (type) => {
  const length = type.startsWith('[0:') ? 0 : 1;
  const source = `const std=@import("std");pub fn main()!void{var buf:[8]u8=undefined;var f=std.heap.FixedBufferAllocator.init(&buf);const p=try f.allocator().create(${type});var a:${type}=undefined;var n:usize=${length};_=&n;a[n]=9;p.*=a;std.debug.print("{} {}",.{p[n],buf[n]});}`;
  expect(executeProgram('zig', source)).toMatchObject({
    kind: 'executed',
    stderr: '9 9',
    uncaughtException: undefined,
  });
});

test.each(['struct{t:type}', 'union(enum){t:type}'])(
  'generic pointer to optional %s descriptor stays runtime-known',
  (type) => {
    const source = `const D=${type};fn f(o:anytype)(if(o.*==null) u8 else o.*.?.t){return 0;}pub fn main()void{const o:?D=null;_=f(&o);}`;
    expect(executeProgram('zig', source)).toMatchObject({ kind: 'compileError' });
    const local = `const D=${type};pub fn main()void{const o:?D=null;const p=&o;const T=if(p.*==null) u8 else p.*.?.t;const n:T=0;_=n;}`;
    expect(executeProgram('zig', local)).toMatchObject({ kind: 'executed', uncaughtException: undefined });
  }
);

test('narrow math preserves Zig finite rounding in printed results', () => {
  const source = `const std=@import("std");pub fn main()void{var x:f64=0.7;var y:f64=0.3;var z:f64=10;_=&x;_=&y;_=&z;std.debug.print("{d} {d} {d} {d}",.{std.math.tanh(y),std.math.tanh(x),std.math.cbrt(x),std.math.atan(z)});}`;
  expect(executeProgram('zig', source)).toMatchObject({
    kind: 'executed',
    stderr: '0.29131261245159085 0.6043677771171634 0.8879040017426006 1.4711276743037347',
    uncaughtException: undefined,
  });
});

test.each(['f80', 'f128'])('extended %s math retains finite values beyond the f64 exponent range', (type) => {
  const source = `const std=@import("std");pub fn main()void{var big:${type}=1e500;var tiny:${type}=1e-500;_=&big;_=&tiny;std.debug.print("{} {} {} {} {} {} {}",.{std.math.hypot(big,@as(${type},0))==big,std.math.hypot(tiny,@as(${type},0))==tiny,std.math.atan(tiny)==tiny,std.math.asin(tiny)==tiny,std.math.hypot(@as(${type},3),@as(${type},4))==5,std.math.isFinite(@exp(@as(${type},1000))),std.math.isFinite(@log(big))});}`;
  expect(executeProgram('zig', source)).toMatchObject({
    kind: 'executed',
    stderr: 'true true true true true true true',
    uncaughtException: undefined,
  });
});

test('f32 math and builtins keep reference rounding instead of rounding a host double result', () => {
  const source = `const std=@import("std");pub fn main()void{var x:f32=0.3;var y:f32=-1;_=&x;_=&y;std.debug.print("{d} {d} {d}",.{std.math.exp(x),@exp(x),std.math.acos(y)});}`;
  expect(executeProgram('zig', source)).toMatchObject({
    kind: 'executed',
    stderr: '1.3498588 1.3498588 3.1415925',
    uncaughtException: undefined,
  });
});

test.each(['struct{t:type}', 'union(enum){t:type}'])(
  'indexed optional %s descriptors require proven element values',
  (type) => {
    for (const helper of [
      'fn f(o:anytype)(if(o[0]==null) u8 else o[0].?.t){return 0;}',
      'fn f(o:[]const ?D)u8{_=o[0];return 0;}',
    ]) {
      const source = `const D=${type};${helper}pub fn main()void{const o=[1]?D{null};_=f(&o);}`;
      expect(executeProgram('zig', source)).toMatchObject({ kind: 'compileError' });
    }
    const local = `const D=${type};pub fn main()void{const a=[1]?D{null};const T=if(a[0]==null) u8 else a[0].?.t;const n:T=0;_=n;}`;
    expect(executeProgram('zig', local)).toMatchObject({ kind: 'executed', uncaughtException: undefined });
  }
);

test.each(['struct{t:type}', 'union(enum){t:type}'])(
  'effectful proven pointers to %s descriptors preserve their output',
  (type) => {
    for (const pointer of [
      '(blk:{std.debug.print("g",.{});break :blk &o;})',
      '(if(get()) |_| &o else |_| unreachable)',
    ]) {
      const source = `const std=@import("std");const D=${type};fn get()error{}!void{std.debug.print("g",.{});}pub fn main()void{const o:?D=null;const x=${pointer}.*;std.debug.print("{}",.{x==null});}`;
      expect(executeProgram('zig', source)).toMatchObject({
        kind: 'executed',
        stderr: 'gtrue',
        uncaughtException: undefined,
      });
    }
  }
);

test('descriptor pointers allow runtime data field reads and address-only dereferences', () => {
  const source = `const std=@import("std");const S=struct{t:type,x:u8};fn read(p:*const S)u8{return p.x;}fn address(p:*const ?S)*const ?S{return &p.*;}pub fn main()void{const s:S=.{.t=u8,.x=7};const o:?S=null;std.debug.print("{} {}",.{read(&s),address(&o)==&o});}`;
  expect(executeProgram('zig', source)).toMatchObject({
    kind: 'executed',
    stderr: '7 true',
    uncaughtException: undefined,
  });
});

test.each(['u8', 'u16'])('captured optional %s pointers share physical identity and map keys', (type) => {
  const source = `const std=@import("std");const U=extern union{a:*?${type},b:*${type}};pub fn main(init:std.process.Init)!void{var x:?${type}=7;if(x)|*p|{const u=U{.a=&x};var m=std.AutoHashMap(*${type},u8).init(init.gpa);defer m.deinit();try m.put(p,9);std.debug.print("{} {any}",.{p==u.b,m.get(u.b)});}}`;
  expect(executeProgram('zig', source)).toMatchObject({
    kind: 'executed',
    stderr: 'true 9',
    uncaughtException: undefined,
  });
});

test.each(['u8', 'u16'])('optional %s payload aliases share writes independently of the tag', (type) => {
  const source = `const std=@import("std");const U=extern union{a:*?${type},b:*${type}};pub fn main()void{var x:?${type}=7;if(x)|*p|{const u=U{.a=&x};u.b.*=8;std.debug.print("{} {}|",.{p.*,x.?});x=null;p.*=9;std.debug.print("{} {}|",.{u.b.*,x==null});u.b.*=10;std.debug.print("{} {}",.{p.*,x==null});}}`;
  expect(executeProgram('zig', source)).toMatchObject({
    kind: 'executed',
    stderr: '8 8|9 true|10 true',
    uncaughtException: undefined,
  });
});

test.each(['splitScalar', 'tokenizeScalar'])('public %s iterator indices retain slice bounds checks', (factory) => {
  for (const method of ['rest', 'next', 'peek']) {
    const source = `const std=@import("std");pub fn main()void{var i=std.mem.${factory}(u8,"abc",44);i.index=4;std.debug.print("{any}",.{i.${method}()});}`;
    expect(executeProgram('zig', source)).toMatchObject({
      kind: 'executed',
      stderr: '',
      uncaughtException: 'panic: start index 4 is larger than end index 3',
    });
  }
});

test.each(['allocatedSlice', 'unusedCapacitySlice'])(
  'replacement allocation keeps exact %s lengths and checked overflow',
  (view) => {
    const setup = `const std=@import("std");pub fn main(init:std.process.Init)!void{var a:std.ArrayList(void)=.empty;try a.append(init.gpa,{});`;
    const valid = `${setup}const s=try std.mem.replaceOwned(void,init.gpa,&[_]void{{}},&[_]void{{}},a.${view}());std.debug.print("{}",.{s.len});}`;
    expect(executeProgram('zig', valid)).toMatchObject({
      kind: 'executed',
      stderr: view === 'allocatedSlice' ? '18446744073709551615' : '18446744073709551614',
      uncaughtException: undefined,
    });
    for (const method of ['replacementSize', 'replaceOwned']) {
      const call =
        method === 'replaceOwned' ? 'try std.mem.replaceOwned(void,init.gpa,' : 'std.mem.replacementSize(void,';
      const overflow = `${setup}_=${call}&[_]void{{},{}},&[_]void{{}},a.${view}());}`;
      expect(executeProgram('zig', overflow)).toMatchObject({
        kind: 'executed',
        uncaughtException: 'panic: integer overflow',
      });
    }
  }
);

test.each(['append(init.gpa,{})', 'addOne(init.gpa)'])('single item list %s panics on length overflow', (call) => {
  const source = `const std=@import("std");pub fn main(init:std.process.Init)!void{var a:std.ArrayList(void)=.empty;try a.append(init.gpa,{});var b=std.ArrayList(void).fromOwnedSlice(a.allocatedSlice());_=b.${call} catch {std.debug.print("caught",.{});return;};}`;
  expect(executeProgram('zig', source)).toMatchObject({
    kind: 'executed',
    stderr: '',
    uncaughtException: 'panic: integer overflow',
  });
});

test.each([0, 1])('shrinkAndFree to %s follows allocator resize and free byte writes', (length) => {
  const source = `const std=@import("std");pub fn main()void{var buf:[130]u8=undefined;var f=std.heap.FixedBufferAllocator.init(&buf);const g=f.allocator();var l:std.ArrayList(u8)=.empty;l.append(g,1) catch unreachable;l.append(g,42) catch unreachable;_=g.alloc(u8,1) catch unreachable;const end=f.end_index;l.shrinkAndFree(g,${length});std.debug.print("{} {} {}",.{buf[1],l.items.len,f.end_index==end});}`;
  expect(executeProgram('zig', source)).toMatchObject({
    kind: 'executed',
    stderr: `${length === 0 ? 170 : 42} ${length} true`,
    uncaughtException: undefined,
  });
});

test.each([1, 2])('orderedRemove copies only the affected suffix at distance %s from the end', (distance) => {
  const source = `const std=@import("std");pub fn main()void{var a:[200000]u8=@splat(7);var l=std.ArrayList(u8).fromOwnedSlice(&a);for(0..3)|_|{_=l.orderedRemove(l.items.len-${distance});}std.debug.print("{} {}",.{l.items.len,l.getLast()});}`;
  expect(executeProgram('zig', source)).toMatchObject({
    kind: 'executed',
    stderr: '199997 7',
    uncaughtException: undefined,
  });
});

test.each(['AutoHashMap(u8,u8)', 'StringHashMap(u8)'])('clearing %s retains independently addressed values', (map) => {
  const key = map.startsWith('Auto') ? '1' : '"x"';
  const source = `const std=@import("std");pub fn main(init:std.process.Init)!void{var m=std.${map}.init(init.gpa);defer m.deinit();try m.put(${key},42);const p=m.getPtr(${key}).?;m.clearRetainingCapacity();std.debug.print("{} {}",.{p.*,m.count()});}`;
  expect(executeProgram('zig', source)).toMatchObject({
    kind: 'executed',
    stderr: '42 0',
    uncaughtException: undefined,
  });
});

test.each([false, true])('cleared map roots preserve independent pointers: %s', (retain) => {
  const source = `const std=@import("std");pub fn main(init:std.process.Init)!void{var m=std.AutoHashMap(u8,Turtle).init(init.gpa);defer m.deinit();try m.put(1,Turtle.init(0,1));${retain ? 'const p=m.getPtr(1).?;' : ''}m.clearRetainingCapacity();const t=Turtle.init(0,0);std.debug.print("{}",.{t.canMoveForward()});${retain ? '_=p.*;' : ''}}`;
  expect(executeProgram('zig', source)).toMatchObject({
    kind: 'executed',
    stderr: retain ? 'false' : 'true',
    uncaughtException: undefined,
  });
});

test.each([
  ['', 'null'],
  ['try m.put(7,9);', '9'],
])('numeric map and iterator roots skip a large reserved table: %s', (setup, value) => {
  const source = `const std=@import("std");pub fn main(init:std.process.Init)!void{var m=std.AutoHashMap(u8,u8).init(init.gpa);defer m.deinit();try m.ensureTotalCapacity(100000);${setup}var it=m.iterator();const t=Turtle.init();var count:usize=0;for(0..20)|_|{if(t.canMoveForward())count+=1;}const found:?u8=if(it.next())|e|e.value_ptr.* else null;std.debug.print("{} {any}",.{count,found});}`;
  expect(executeProgram('zig', source)).toMatchObject({
    kind: 'executed',
    stderr: `20 ${value}`,
    uncaughtException: undefined,
  });
});

test.each([
  ['AutoHashMap(u8,Turtle)', '', '20'],
  ['AutoHashMap(u8,Turtle)', 'try m.put(7,Turtle.init(0,1));', '0'],
  ['StringHashMap(Turtle)', '', '20'],
  ['StringHashMap(Turtle)', 'try m.put("key",Turtle.init(0,1));_=m.remove("key");', '20'],
])('turtle queries scan only occupied entries in %s: %s', (map, setup, stderr) => {
  const source = `const std=@import("std");pub fn main(init:std.process.Init)!void{var m=std.${map}.init(init.gpa);defer m.deinit();try m.ensureTotalCapacity(100000);${setup}const t=Turtle.init(0,0);var count:usize=0;for(0..20)|_|{if(t.canMoveForward())count+=1;}std.debug.print("{}",.{count});}`;
  expect(executeProgram('zig', source)).toMatchObject({ kind: 'executed', stderr, uncaughtException: undefined });
});

test.each(['[0]f32', '[0][]u8', '[2][0]f32'])('empty %s map keys do not hash an unused element type', (type) => {
  const key = type === '[2][0]f32' ? '.{.{},.{}}' : '.{}';
  const source = `const std=@import("std");pub fn main(init:std.process.Init)!void{var m=std.AutoHashMap(${type},u8).init(init.gpa);defer m.deinit();try m.put(${key},7);std.debug.print("{any}",.{m.get(${key})});}`;
  expect(executeProgram('zig', source)).toMatchObject({ kind: 'executed', stderr: '7', uncaughtException: undefined });
});

test.each(['[1][]const u8', '?[]const u8'])('wrapped %s map keys use shallow slice identity', (type) => {
  const key = type.startsWith('[1]') ? '.{a[0..]}' : 'a[0..]';
  const other = type.startsWith('[1]') ? '.{b[0..]}' : 'b[0..]';
  const source = `const std=@import("std");pub fn main(init:std.process.Init)!void{var a=[_]u8{120};var b=[_]u8{120};var m=std.AutoHashMap(${type},u8).init(init.gpa);defer m.deinit();try m.put(${key},7);std.debug.print("{any} {any}",.{m.get(${key}),m.get(${other})});}`;
  expect(executeProgram('zig', source)).toMatchObject({
    kind: 'executed',
    stderr: '7 null',
    uncaughtException: undefined,
  });
});

test.each(['powi(u65535,x,40000) catch 0', 'pow(u65535,x,40000)'])(
  'wide integer %s charges multiplication widths',
  (call) => {
    const source = `const std=@import("std");pub fn main()void{var x:u65535=2;_=&x;for(0..1200)|_|{_=std.math.${call};}}`;
    expect(executeProgram('zig', source)).toMatchObject({ kind: 'limitExceeded', limit: 'operations' });
  }
);

test.each(['struct{t:type}', 'union(enum){t:type}'])(
  'address-only %s descriptor projections preserve locations and known pointer effects',
  (type) => {
    for (const mode of ['slice', 'field']) {
      const helper =
        mode === 'slice'
          ? 'fn f(o:[]const ?D)*const ?D{return &o[0];}'
          : 'const S=struct{d:?D};fn f(o:*const S)*const ?D{return &o.d;}';
      const body =
        mode === 'slice'
          ? 'const o=[1]?D{null};std.debug.print("{}",.{f(&o)==&o[0]});'
          : 'const o:S=.{.d=null};std.debug.print("{}",.{f(&o)==&o.d});';
      expect(
        executeProgram('zig', `const std=@import("std");const D=${type};${helper}pub fn main()void{${body}}`)
      ).toMatchObject({ kind: 'executed', stderr: 'true', uncaughtException: undefined });
    }
    const field = `const std=@import("std");const D=${type};const S=struct{d:?D};pub fn main()void{const o:S=.{.d=null};const p=&(blk:{std.debug.print("g",.{});break :blk &o;}).*.d;std.debug.print("{}",.{p.*==null});}`;
    expect(executeProgram('zig', field)).toMatchObject({
      kind: 'executed',
      stderr: 'gtrue',
      uncaughtException: undefined,
    });
    const indexed = `const std=@import("std");const D=${type};pub fn main()void{const a=[1]?D{null};const p=&(blk:{std.debug.print("g",.{});break :blk @as([]const ?D,&a);})[0];std.debug.print("{}",.{p.*==null});}`;
    expect(executeProgram('zig', indexed)).toMatchObject({
      kind: 'executed',
      stderr: 'gtrue',
      uncaughtException: undefined,
    });
    const restricted = `const D=${type};fn f(o:*const [1]?D)*const ?D{return &o[0];}pub fn main()void{const a=[1]?D{null};_=f(&a);}`;
    expect(executeProgram('zig', restricted)).toMatchObject({ kind: 'compileError' });
  }
);

test.each(['a:void,b:u8', 'a:void,b:void'])(
  'enum-to-union coercion resolves lazy %s tags before matching',
  (fields) => {
    const source = `const std=@import("std");const Tag=enum{a,b};const U=union(Tag){${fields}};pub fn main()void{const t:Tag=.a;const u:U=t;std.debug.print("{}",.{u==.a});}`;
    expect(executeProgram('zig', source)).toMatchObject({
      kind: 'executed',
      stderr: 'true',
      uncaughtException: undefined,
    });
    const runtime = `const Tag=enum{a,b};const U=union(Tag){${fields}};fn f(t:Tag)U{return t;}pub fn main()void{_=f(.a);}`;
    expect(executeProgram('zig', runtime)).toMatchObject({ kind: 'compileError' });
  }
);

test.each([
  ['@mulWithOverflow(x,x)', 1200],
  ['@addWithOverflow(x,x)', 5000],
  ['@subWithOverflow(x,x)', 5000],
  ['@shlWithOverflow(x,@as(u16,32768))', 1500],
])('overflow builtin %s charges size-dependent integer work', (operation, count) => {
  const source = `const std=@import("std");pub fn main()void{var x:u65535=std.math.maxInt(u32767);_=&x;for(0..${count})|_|{_=${operation};}std.debug.print("ok",.{});}`;
  expect(executeProgram('zig', source)).toMatchObject({ kind: 'limitExceeded', limit: 'operations' });
});

test.each(['struct{t:type}', 'union(enum){t:type}'])(
  'effectful %s descriptor arguments specialize without replaying effects',
  (type) => {
    const source = `const std=@import("std");const D=${type};fn f(o:anytype)u8{return if(o==null) 1 else (if(o.?.t==u16) 16 else 8);}pub fn main()void{const a:?D=null;const b:?D=.{.t=u16};const x=f((blk:{std.debug.print("g",.{});break :blk &a;}).*);const y=f((blk:{std.debug.print("g",.{});break :blk &b;}).*);std.debug.print("{} {}",.{x,y});}`;
    expect(executeProgram('zig', source)).toMatchObject({
      kind: 'executed',
      stderr: 'gg1 16',
      uncaughtException: undefined,
    });
  }
);

test.each([
  'if(b) u8 else u16',
  'if(b) .a else .b',
  'if(b) @as(?type,null) else u8',
  'if(b) u8 else u8',
  'switch(b){true=>u8,false=>u16}',
  'blk:{if(b)break :blk u8;break :blk u16;}',
  'while(b){break u8;}else u16',
  'for(0..@intFromBool(b))|_|{break u8;}else u16',
])('runtime control cannot select comptime-only values: %s', (choice) => {
  const source = `const std=@import("std");pub fn main()void{var b=true;_=&b;const x=${choice};std.debug.print("{any}",.{x});}`;
  expect(executeProgram('zig', source)).toMatchObject({ kind: 'compileError' });
});

test.each([
  'if(b) u8 else unreachable',
  'switch(b){true=>u8,false=>unreachable}',
  'blk:{if(b)break :blk u8;unreachable;}',
  'while(b){break u8;}else unreachable',
  'for(0..@intFromBool(b))|_|{break u8;}else unreachable',
])('a single proven control result retains runtime effects: %s', (choice) => {
  const source = `const std=@import("std");pub fn main()void{var b=true;_=&b;const x=${choice};std.debug.print("{any}",.{x});}`;
  expect(executeProgram('zig', source)).toMatchObject({ kind: 'executed', stderr: 'u8', uncaughtException: undefined });
  expect(executeProgram('zig', source.replace('var b=true', 'var b=false'))).toMatchObject({
    kind: 'executed',
    stderr: '',
    uncaughtException: 'panic: reached unreachable code',
  });
});

test.each(['struct{t:type}', 'union(enum){t:type}'])(
  'ordinary %s descriptor loops enforce runtime-index load rules',
  (type) => {
    for (const helper of ['fn f(o:[]const ?D)void{for(o)|v|{_=v;}}', 'fn f(o:*const [1]?D)void{for(o)|*p|{_=p;}}']) {
      const source = `const D=${type};${helper}pub fn main()void{const a=[1]?D{null};f(&a);}`;
      expect(executeProgram('zig', source)).toMatchObject({ kind: 'compileError' });
    }
    for (const helper of ['fn f(o:[]const ?D)void{for(o)|_|{}}', 'fn f(o:[]const ?D)void{for(o)|*p|{_=p;}}']) {
      const source = `const D=${type};${helper}pub fn main()void{const a=[1]?D{null};f(&a);}`;
      expect(executeProgram('zig', source)).toMatchObject({ kind: 'executed', uncaughtException: undefined });
    }
    const local = `const D=${type};pub fn main()void{const a=[1]?D{null};for(a)|v|{_=v;}}`;
    expect(executeProgram('zig', local)).toMatchObject({ kind: 'compileError' });
    const empty = `const D=${type};fn f(o:[]const ?D)void{for(o,0..0)|v,i|{_=v;_=i;}}pub fn main()void{const a=[0]?D{};f(&a);}`;
    expect(executeProgram('zig', empty)).toMatchObject({ kind: 'executed', uncaughtException: undefined });
  }
);

test.each([
  ['u8', '2', 'u.b'],
  ['u8', '2', '(&u.b).*'],
  ['[1]u8', '.{2}', 'u.b[0]'],
  ['[1]u8', '.{2}', '(&u.b[0]).*'],
])('mutable global union %s locations check their active tag during execution: %s %s', (type, value, access) => {
  const source = `const std=@import("std");const U=union(enum){a:u8,b:${type}};var u:U=.{.a=1};pub fn main()void{u=.{.b=${value}};std.debug.print("{}",.{${access}});}`;
  expect(executeProgram('zig', source)).toMatchObject({ kind: 'executed', stderr: '2', uncaughtException: undefined });
  const inactive = source.replace(`u=.{.b=${value}};`, '');
  expect(executeProgram('zig', inactive)).toMatchObject({
    kind: 'executed',
    stderr: '',
    uncaughtException: "panic: access of union field 'b' while field 'a' is active",
  });
});

test.each([
  'x*x',
  'x+x',
  'x-x',
  'x*%x',
  'x*|x',
  'x&x',
  'x|x',
  'x^x',
  'x/@as(u65535,1)',
  'x%x',
  'x<<@as(u16,32768)',
  'x>>@as(u16,0)',
  'x<<|@as(u32,4294967295)',
  '~x',
  '-%x',
  'x==x',
  'x>x',
])('wide integer operator %s charges its actual widths', (operation) => {
  const source = `const std=@import("std");pub fn main()void{var x:u65535=std.math.maxInt(u32767);_=&x;for(0..5000)|_|{_=${operation};}std.debug.print("ok",.{});}`;
  expect(executeProgram('zig', source)).toMatchObject({ kind: 'limitExceeded', limit: 'operations' });
});

test.each(['x+=0;', 'x*%=1;', 'x<<=0;'])('wide integer compound assignment %s charges work', (operation) => {
  const source = `const std=@import("std");pub fn main()void{var x:u65535=std.math.maxInt(u32767);for(0..5000)|_|{${operation}}std.debug.print("ok",.{});}`;
  expect(executeProgram('zig', source)).toMatchObject({ kind: 'limitExceeded', limit: 'operations' });
});

test.each(['f80', 'f128'])('extended %s comparisons handle distant exponents without exponent-sized work', (type) => {
  const source = `const std=@import("std");pub fn main()void{var x:${type}=0x1p16000;var y:${type}=0x1p-16000;var z:${type}=0x1.8p16000;var n:${type}=-0x1p16000;_=&x;_=&y;_=&z;_=&n;for(0..50000)|_|{_=x>y;}std.debug.print("{} {} {} {} {} {} {}",.{x>y,x!=y,z>x,n < -y,n<0,@as(${type},-0.0)==0,@as(${type},0.0)>n});}`;
  expect(executeProgram('zig', source)).toMatchObject({
    kind: 'executed',
    stderr: 'true true true true true true true',
    uncaughtException: undefined,
  });
});

test.each(['{d:.18446744073709551616}', '{d:18446744073709551616}', '{18446744073709551616d}'])(
  'numeric format options reject usize overflow: %s',
  (format) => {
    const source = `const std=@import("std");pub fn main()void{std.debug.print("${format}",.{@as(u8,7)});}`;
    expect(executeProgram('zig', source)).toMatchObject({ kind: 'compileError' });
  }
);

test('integer precision accepts the maximum usize and ignores it as Zig does', () => {
  const source = `const std=@import("std");pub fn main()void{std.debug.print("{d:.18446744073709551615}",.{@as(u8,7)});}`;
  expect(executeProgram('zig', source)).toMatchObject({ kind: 'executed', stderr: '7', uncaughtException: undefined });
});

test.each([0, 1])('shared singleton type proofs stay bounded for arrays of length %s', (length) => {
  const definitions = Array.from({ length: 19 }, (_, i) => `const S${i + 1}=struct{a:S${i},b:S${i}};`).join('');
  const source = `const S0=struct{};${definitions}pub fn main()void{const a:[${length}]S19=undefined;_=a;}`;
  expect(executeProgram('zig', source)).toMatchObject({ kind: 'executed', uncaughtException: undefined });
});

test.each(['@as(u65535,1)', 'blk:{var x:u65535=1;_=&x;break :blk x;}'])(
  'integer sqrt rejects overflow in its reference result-width calculation: %s',
  (operand) => {
    const source = `const std=@import("std");pub fn main()void{_=std.math.sqrt(${operand});}`;
    expect(executeProgram('zig', source)).toMatchObject({ kind: 'compileError' });
  }
);

test('integer sqrt accepts the adjacent representable result-width calculation', () => {
  const source = `const std=@import("std");pub fn main()void{var x:u65534=1;_=&x;std.debug.print("{}",.{std.math.sqrt(x)});}`;
  expect(executeProgram('zig', source)).toMatchObject({ kind: 'executed', stderr: '1', uncaughtException: undefined });
});

test.each(['blk:{std.debug.print("g",.{});break :blk 9;}', 'if(get()) |_| 9 else |_| unreachable'])(
  'comptime integer sqrt preserves proven operand effects: %s',
  (operand) => {
    const source = `const std=@import("std");fn get()error{}!void{std.debug.print("g",.{});}pub fn main()void{const x=std.math.sqrt(${operand});std.debug.print("{}",.{x});}`;
    expect(executeProgram('zig', source)).toMatchObject({
      kind: 'executed',
      stderr: 'g3',
      uncaughtException: undefined,
    });
  }
);

test.each(['@rem(x,y)', '@mod(x,y)', 'std.math.rem(f128,x,y) catch 0'])(
  'extended remainder %s meters exponent alignment and divisions',
  (operation) => {
    const source = `const std=@import("std");pub fn main()void{var x:f128=0x1p16000;var y:f128=0x1.8p-15999;_=&x;_=&y;for(0..10000)|_|{_=${operation};}}`;
    expect(executeProgram('zig', source)).toMatchObject({ kind: 'limitExceeded', limit: 'operations' });
  }
);

test.each(['u8', 'void'])('unused capacity views of %s check their start before subtracting lengths', (type) => {
  const source = `const std=@import("std");pub fn main()void{var a:[1]${type}=.{${type === 'void' ? '{}' : '1'}};var l=std.ArrayList(${type}).fromOwnedSlice(&a);l.capacity=0;std.debug.print("{}|",.{l.allocatedSlice().len});_=l.unusedCapacitySlice();}`;
  expect(executeProgram('zig', source)).toMatchObject({
    kind: 'executed',
    stderr: '0|',
    uncaughtException: 'panic: start index 1 is larger than end index 0',
  });
});

test.each(['0x1.1p-16000', '0x1.1p16000'])('wide float decimal conversion %s charges size-dependent work', (value) => {
  const source = `const std=@import("std");pub fn main()void{var x:f128=${value};_=&x;for(0..3000)|_|{_=std.fmt.count("{e}",.{x});}}`;
  expect(executeProgram('zig', source)).toMatchObject({ kind: 'limitExceeded', limit: 'operations' });
});

test('ordinary decimal conversion remains within the work budget', () => {
  const source = `const std=@import("std");pub fn main()void{var x:f128=1.25;_=&x;for(0..3000)|_|{_=std.fmt.count("{e}",.{x});}}`;
  expect(executeProgram('zig', source)).toMatchObject({ kind: 'executed', uncaughtException: undefined });
});

test.each(['@sqrt(x)', 'std.math.sqrt(x)'])('extended float %s meters bounded significand root work', (operation) => {
  const source = `const std=@import("std");pub fn main()void{var x:f128=0x1p16000;_=&x;for(0..20000)|_|{_=${operation};}}`;
  expect(executeProgram('zig', source)).toMatchObject({ kind: 'limitExceeded', limit: 'operations' });
});

test('wide integer square roots meter Newton divisions', () => {
  const source = `const std=@import("std");pub fn main()void{var x:u4096=1<<4095;_=&x;for(0..5000)|_|{_=std.math.sqrt(x);}}`;
  expect(executeProgram('zig', source)).toMatchObject({ kind: 'limitExceeded', limit: 'operations' });
});

test.each([
  ['startsWithIgnoreCase', 'true'],
  ['endsWithIgnoreCase', 'true'],
  ['findIgnoreCase', '0'],
  ['eqlIgnoreCase', 'false'],
])('ASCII %s applies empty-pattern and length shortcuts before reading data', (method, expected) => {
  const source = `const std=@import("std");pub fn main()void{const a:[300000]u8=@splat(97);for(0..4)|_|{std.debug.print("{any}|",.{std.ascii.${method}(&a,"")});}}`;
  expect(executeProgram('zig', source)).toMatchObject({
    kind: 'executed',
    stderr: `${expected}|`.repeat(4),
    uncaughtException: undefined,
  });
});

test('extended remainder with an infinite divisor meters finite result rounding', () => {
  const source = `const std=@import("std");pub fn main()void{var x:f128=0x1p16000;var y:f128=std.math.inf(f128);_=&x;_=&y;for(0..10000)|_|{_=@rem(x,y);}}`;
  expect(executeProgram('zig', source)).toMatchObject({ kind: 'limitExceeded', limit: 'operations' });
});

test.each(['n==n', '-n<0', '@abs(-n)==n', '@min(-n,n) == -n'])(
  'non-growing integer operations preserve maximum supported input width: %s',
  (operation) => {
    const source = `const std=@import("std");pub fn main()void{const n=1<<999999;std.debug.print("{}",.{${operation}});}`;
    expect(executeProgram('zig', source)).toMatchObject({
      kind: 'executed',
      stderr: 'true',
      uncaughtException: undefined,
    });
  }
);

test('growing integer intermediates remain bounded before multiplication', () => {
  expect(executeProgram('zig', 'pub fn main()void{const n=1<<999999;_=n*n;}')).toMatchObject({
    kind: 'limitExceeded',
    limit: 'storage',
  });
});

test.each([
  '@divTrunc(x,3)',
  '@divFloor(x,3)',
  '@divCeil(x,3)',
  '@divExact(x,2)',
  '@mod(x,3)',
  '@rem(x,3)',
  '@shlExact(x,1)',
  '@shrExact(x,1)',
  '@abs(x)',
  '@min(x,y)',
  '@max(x,y)',
])('wide integer builtin %s shares phase work accounting', (operation) => {
  const setup = operation === '@abs(x)' ? 'var x:i65535=-(1<<32766);' : 'var x:u65535=1<<32766;';
  const source = `const std=@import("std");pub fn main()void{${setup}_=&x;${operation.includes('y') ? 'var y:u65535=(1<<32766)+1;_=&y;' : ''}for(0..5000)|_|{_=${operation};}std.debug.print("ok",.{});}`;
  expect(executeProgram('zig', source)).toMatchObject({ kind: 'limitExceeded', limit: 'operations' });
});

test.each(['@divFloor(x,3)', '@divCeil(x,-3)', '@divExact(x,2)', 'std.math.divExact(i65528,x,2) catch unreachable'])(
  'wide rounded or exact division accounts for its remainder check: %s',
  (operation) => {
    const source = `const std=@import("std");pub fn main()void{var x:i65528=-(1<<65520);_=&x;for(0..500)|_|{_=${operation};}}`;
    expect(executeProgram('zig', source)).toMatchObject({ kind: 'limitExceeded', limit: 'operations' });
  }
);

test.each([0, 1])('gcd checks proven negative values in argument position %s', (position) => {
  const args = position === 0 ? 'blk:{break :blk -1;},3' : '3,blk:{break :blk -1;}';
  expect(executeProgram('zig', `const std=@import("std");pub fn main()void{_=std.math.gcd(${args});}`)).toMatchObject({
    kind: 'compileError',
  });
  const valid = `const std=@import("std");pub fn main()void{const x=std.math.gcd(${position === 0 ? 'blk:{std.debug.print("g",.{});break :blk 3;},9' : '9,blk:{std.debug.print("g",.{});break :blk 3;}'});std.debug.print("{}",.{x});}`;
  expect(executeProgram('zig', valid)).toMatchObject({ kind: 'executed', stderr: 'g3', uncaughtException: undefined });
});

test.each(['u32', 'i32'])('weighted random %s selections meter weight reads', (type) => {
  const source = `const std=@import("std");pub fn main()void{var p=std.Random.DefaultPrng.init(1);const a:[60000]${type}=@splat(1);for(0..3)|_|{_=p.random().weightedIndex(${type},&a);}}`;
  expect(executeProgram('zig', source)).toMatchObject({ kind: 'limitExceeded', limit: 'operations' });
});

test.each(['u32760', 'i32760'])('weighted random %s selections meter wide accumulations and bounds', (type) => {
  const source = `const std=@import("std");pub fn main()void{var p=std.Random.DefaultPrng.init(1);var x:${type}=1<<32000;_=&x;const a:[400]${type}=@splat(x);for(0..20)|_|{_=p.random().weightedIndex(${type},&a);}}`;
  expect(executeProgram('zig', source)).toMatchObject({ kind: 'limitExceeded', limit: 'operations' });
});

test.each([
  ['fn f(x:anytype)@TypeOf(x){return x+1;}', '9', 'x', 'g10'],
  ['fn f(x:anytype)@TypeOf(x){return x;}', 'u8', 'x', 'gu8'],
])('dependent comptime-only generic results retain caller effects: %s', (declaration, argument, output, expected) => {
  const source = `const std=@import("std");${declaration}pub fn main()void{const x=f(blk:{std.debug.print("g",.{});break :blk ${argument};});std.debug.print("{any}",.{${output}});}`;
  expect(executeProgram('zig', source)).toMatchObject({
    kind: 'executed',
    stderr: expected,
    uncaughtException: undefined,
  });
});

test.each(['struct{t:type}', 'union(enum){t:type}'])(
  'dependent %s identity results retain argument effects',
  (type) => {
    const source = `const std=@import("std");const D=${type};fn f(o:anytype)@TypeOf(o){return o;}pub fn main()void{const o:?D=null;const x=f((blk:{std.debug.print("g",.{});break :blk &o;}).*);std.debug.print("{}",.{x==null});}`;
    expect(executeProgram('zig', source)).toMatchObject({
      kind: 'executed',
      stderr: 'gtrue',
      uncaughtException: undefined,
    });
  }
);

test.each([
  'fn f(x:anytype)type{return x;}pub fn main()void{_=f(blk:{std.debug.print("g",.{});break :blk u8;});}',
  'fn f(x:anytype)@TypeOf(x){std.debug.print("h",.{});return x+1;}pub fn main()void{_=f(blk:{std.debug.print("g",.{});break :blk 9;});}',
  'fn f(x:anytype,z:u8)@TypeOf(x){_=z;return x+1;}pub fn main()void{var z:u8=7;_=&z;_=f(blk:{std.debug.print("g",.{});break :blk 9;},z);}',
])('generic compile-time calls still reject forced effects or runtime values: %s', (body) => {
  expect(executeProgram('zig', `const std=@import("std");${body}`)).toMatchObject({ kind: 'compileError' });
});

test.each(['q', 'x', 'b64'])('formatted byte strings {%s} meter actual byte visits for counting sinks', (format) => {
  const source = `const std=@import("std");pub fn main()void{const a:[200000]u8=@splat(97);for(0..3)|_|{_=std.fmt.count("{${format}}",.{&a});}}`;
  expect(executeProgram('zig', source)).toMatchObject({ kind: 'limitExceeded', limit: 'operations' });
});

test('plain string counting uses length metadata without traversing full buffers', () => {
  const source = `const std=@import("std");pub fn main()void{const a:[200000]u8=@splat(97);for(0..3)|_|{std.debug.print("{}|",.{std.fmt.count("{s}",.{&a})});}}`;
  expect(executeProgram('zig', source)).toMatchObject({
    kind: 'executed',
    stderr: '200000|200000|200000|',
    uncaughtException: undefined,
  });
});

test.each([0, 1, 2, 3, 47, 48, 49, 63, 64, 65, 255, 256])(
  'base64 live views preserve bytes, padding and counts at length %s',
  (length) => {
    const bytes = Array.from({ length }, (_, i) => i);
    const expected = Buffer.from(bytes).toString('base64');
    const source = `const std=@import("std");pub fn main()void{const a=[_]u8{${bytes.join(',')}};std.debug.print("{b64}|{}",.{&a,std.fmt.count("{b64}",.{&a})});}`;
    expect(executeProgram('zig', source)).toMatchObject({
      kind: 'executed',
      stderr: `${expected}|${expected.length}`,
      uncaughtException: undefined,
    });
  }
);

test.each(['x*(if(get()) |_| x else |_| unreachable)', '@mulWithOverflow(x,if(get()) |_| x else |_| unreachable)'])(
  'proven arithmetic reuses its result while retaining argument effects: %s',
  (operation) => {
    const source = `const std=@import("std");fn get()error{}!void{std.debug.print("g",.{});}pub fn main()void{const x:u65535=std.math.maxInt(u32767);for(0..1200)|_|{_=${operation};}std.debug.print("ok",.{});}`;
    expect(executeProgram('zig', source)).toMatchObject({
      kind: 'executed',
      stderr: 'g'.repeat(1200) + 'ok',
      uncaughtException: undefined,
    });
  }
);

test.each([
  ['s: >70', '"x"', '1|71'],
  ['d: >70', '@as(u8,7)', '1|71'],
  ['s: <70', '"x"', '0|71'],
  ['s: ^70', '"x"', '0|71'],
  ['s: ^131', '"x"', '0|132'],
  ['s: >65', '"x"', '0|66'],
  ['s: >66', '"x"', '1|67'],
])('counting padded formats preserve writer operation boundaries: %s', (format, value, expected) => {
  const source = `const std=@import("std");const P=struct{pub fn format(_:P,w:*std.Io.Writer)std.Io.Writer.Error!void{std.debug.print("{}|",.{w.buffered().len});try w.writeAll("!");}};pub fn main()void{std.debug.print("{}",.{std.fmt.count("{${format}}{f}",.{${value},P{}})});}`;
  expect(executeProgram('zig', source)).toMatchObject({
    kind: 'executed',
    stderr: expected,
    uncaughtException: undefined,
  });
});

test('reusing a proven overflow result keeps aggregate evaluations independent', () => {
  const source = `const std=@import("std");fn get()error{}!void{std.debug.print("g",.{});}pub fn main()void{for(0..3)|_|{var pair=@addWithOverflow(@as(u8,250),if(get()) |_| @as(u8,10) else |_| unreachable);std.debug.print("{}|",.{pair[0]});pair[0]=99;}}`;
  expect(executeProgram('zig', source)).toMatchObject({
    kind: 'executed',
    stderr: 'g4|g4|g4|',
    uncaughtException: undefined,
  });
});

test.each([
  [
    'allocator duplication',
    'const data:[100000]u8=@splat(7);for(0..3)|_|{const copy=try a.dupe(u8,&data);a.free(copy);}',
  ],
  [
    'ArrayList capacity growth',
    'const data:[60000]u8=@splat(7);var list:std.ArrayList(u8)=.empty;defer list.deinit(a);try list.appendSlice(a,&data);for(0..3)|_|{try list.ensureTotalCapacityPrecise(a,list.capacity+1);}',
  ],
])('%s counts copying the source window', (_name, body) => {
  const source = `const std=@import("std");pub fn main(init:std.process.Init)!void{const a=init.gpa;${body}}`;
  expect(executeProgram('zig', source)).toMatchObject({ kind: 'limitExceeded', limit: 'operations' });
});

test.each(['_=std.sort.isSorted(u8,&data,{},std.sort.asc(u8));', 'std.sort.insertion(u8,&data,{},std.sort.asc(u8));'])(
  'sorting and sortedness checks meter the compared elements: %s',
  (operation) => {
    const source = `const std=@import("std");pub fn main()void{var data:[150000]u8=@splat(7);_=&data;${operation}}`;
    expect(executeProgram('zig', source)).toMatchObject({ kind: 'limitExceeded', limit: 'operations' });
  }
);

test.each(['allocUpperString', 'allocLowerString'])(
  'allocating ASCII %s meters source reads and destination stores',
  (method) => {
    const source = `const std=@import("std");pub fn main(init:std.process.Init)!void{const a:[150000]u8=@splat(97);for(0..4)|_|{const b=try std.ascii.${method}(init.gpa,&a);init.gpa.free(b);}std.debug.print("ok",.{});}`;
    expect(executeProgram('zig', source)).toMatchObject({ kind: 'limitExceeded', limit: 'operations' });
  }
);

test.each([
  'eqlIgnoreCase',
  'startsWithIgnoreCase',
  'endsWithIgnoreCase',
  'lessThanIgnoreCase',
  'orderIgnoreCase',
  'findIgnoreCase',
])('ASCII %s meters reads from both inputs as well as comparisons', (method) => {
  const source = `const std=@import("std");pub fn main()void{var a:[100000]u8=@splat(97);var b:[100000]u8=@splat(65);_=&a;_=&b;for(0..3)|_|{_=std.ascii.${method}(&a,&b);}}`;
  expect(executeProgram('zig', source)).toMatchObject({ kind: 'limitExceeded', limit: 'operations' });
});

test('ASCII case comparisons and searches recognize identical byte views', () => {
  const source = `const std=@import("std");pub fn main()void{var a:[400000]u8=@splat(97);_=&a;const s:[]const u8=&a;std.debug.print("{any} {} {} {} {} {t}",.{std.ascii.findIgnoreCase(&a,s),std.ascii.eqlIgnoreCase(&a,s),std.ascii.startsWithIgnoreCase(s,s[0..399999]),std.ascii.endsWithIgnoreCase(s,s[1..]),std.ascii.lessThanIgnoreCase(&a,s),std.ascii.orderIgnoreCase(&a,s)});}`;
  expect(executeProgram('zig', source)).toMatchObject({ kind: 'executed', stderr: '0 true true true false eq' });
});

test.each(['std.debug.print("x",.{});', '_=std.fmt.count("x",.{});'])(
  'temporary formatter buffers share the operation limit for %s',
  (body) => {
    const source = `const std=@import("std");pub fn main()void{for(0..20000)|_|{${body}}}`;
    expect(executeProgram('zig', source)).toMatchObject({ kind: 'limitExceeded', limit: 'operations' });
  }
);

test.each(['parseInt', 'parseUnsigned'])('wide %s arithmetic shares the digit work budget', (method) => {
  const text = '9'.repeat(10_000);
  const source = `const std=@import("std");pub fn main()void{for(0..10)|_|{_=std.fmt.${method}(u65535,"${text}",10) catch 0;}}`;
  expect(executeProgram('zig', source)).toMatchObject({ kind: 'limitExceeded', limit: 'operations' });
});

test.each([
  'uintLessThan',
  'uintLessThanBiased',
  'uintAtMost',
  'uintAtMostBiased',
  'intRangeLessThan',
  'intRangeLessThanBiased',
  'intRangeAtMost',
  'intRangeAtMostBiased',
])('wide random %s arithmetic shares the generator budget', (method) => {
  const signed = method.startsWith('int');
  const type = signed ? 'i32760' : 'u32760';
  const source = `const std=@import("std");pub fn main()void{var p=std.Random.DefaultPrng.init(1);var x:${type}=1<<32000;_=&x;for(0..46)|_|{_=p.random().${method}(${type},${signed ? '0,' : ''}x);}}`;
  expect(executeProgram('zig', source)).toMatchObject({ kind: 'limitExceeded', limit: 'operations' });
});

test.each(['hexadecimal', 'decimal'])(
  'float parsing bounds compensating %s significands before allocation',
  (radix) => {
    const text = radix === 'hexadecimal' ? `0x1${'1'.repeat(300_000)}p-1200000` : `${'1'.repeat(330_000)}e-329999`;
    for (const expression of [`std.fmt.parseFloat(f128,"${text}") catch 0`, `@as(f128,${text})`]) {
      const source = `const std=@import("std");pub fn main()void{const x=${expression};std.debug.print("{d}",.{x});}`;
      expect(executeProgram('zig', source)).toMatchObject({ kind: 'limitExceeded' });
    }
  }
);

test('bounded compensated hexadecimal parsing retains exact f128 rounding', () => {
  const text = `0x1${'1'.repeat(120_000)}p-480000`;
  const source = `const std=@import("std");pub fn main()void{const x=std.fmt.parseFloat(f128,"${text}") catch 0;std.debug.print("{}",.{x==@as(f128,0x1.1111111111111111111111111111p0)});}`;
  expect(executeProgram('zig', source)).toMatchObject({
    kind: 'executed',
    stderr: 'true',
    uncaughtException: undefined,
  });
});

test.each([
  ['[100000]u8', '@splat(1)'],
  ['struct{a:[100000]u8}', '.{.a=@splat(1)}'],
])('turtle queries skip reference-free temporary %s roots', (type, value) => {
  const source = `const std=@import("std");fn probe()u8{const t=Turtle.init();for(0..20)|_|{_=t.canMoveForward();}return 0;}fn f(_: ${type},n:u8)void{std.debug.print("{}",.{n});}pub fn main()void{f(${value},probe());}`;
  expect(executeProgram('zig', source)).toMatchObject({ kind: 'executed', stderr: '0', uncaughtException: undefined });
});

test.each(['[1]Turtle', 'struct{t:Turtle}'])(
  'typed temporary %s roots retain turtles during later arguments',
  (type) => {
    const value = type.startsWith('[') ? '.{Turtle.init(0,1)}' : '.{.t=Turtle.init(0,1)}';
    const source = `const std=@import("std");fn probe()u8{const t=Turtle.init(0,0);std.debug.print("{}",.{t.canMoveForward()});return 0;}fn f(_: ${type},_:u8)void{}pub fn main()void{f(${value},probe());}`;
    expect(executeProgram('zig', source)).toMatchObject({
      kind: 'executed',
      stderr: 'false',
      uncaughtException: undefined,
    });
  }
);

test('temporary loop roots retain the operand type rather than the captured element type', () => {
  const source = `const std=@import("std");fn make(a:std.mem.Allocator)!*Turtle{const p=try a.create(Turtle);p.*=Turtle.init(0,1);return p;}pub fn main(init:std.process.Init)!void{for([_]*Turtle{try make(init.gpa)})|_|{const t=Turtle.init(0,0);std.debug.print("{}",.{t.canMoveForward()});}}`;
  expect(executeProgram('zig', source)).toMatchObject({
    kind: 'executed',
    stderr: 'false',
    uncaughtException: undefined,
  });
});

test.each(['@abs(if(get()) |_| x else |_| unreachable)', '-(if(get()) |_| x else |_| unreachable)'])(
  'proven unary arithmetic reuses scalar results after operand effects: %s',
  (operation) => {
    const source = `const std=@import("std");fn get()error{}!void{std.debug.print("g",.{});}pub fn main()void{const x:i65535=-(1<<32766);for(0..2500)|_|{_=${operation};}std.debug.print("ok",.{});}`;
    expect(executeProgram('zig', source)).toMatchObject({
      kind: 'executed',
      stderr: 'g'.repeat(2500) + 'ok',
      uncaughtException: undefined,
    });
  }
);

test.each(['struct{t:type,a:[10000]u8}', 'struct{t:type,a:struct{b:[10000]u8}}'])(
  'folded generic %s copies share the materialization budget',
  (type) => {
    const initial = type.includes('b:') ? '.{.t=u8,.a=.{.b=@splat(1)}}' : '.{.t=u8,.a=@splat(1)}';
    const source = `const std=@import("std");const D=${type};fn f(x:anytype)@TypeOf(x){return x;}fn get()error{}!void{std.debug.print("g",.{});}pub fn main()void{const d:D=${initial};for(0..1000)|_|{_=f((if(get()) |_| &d else |_| unreachable).*);}std.debug.print("ok",.{});}`;
    expect(executeProgram('zig', source)).toMatchObject({ kind: 'limitExceeded' });
  }
);

test('folded splat results keep independent aggregate storage', () => {
  const source = `const std=@import("std");fn get()error{}!void{std.debug.print("g",.{});}pub fn main()void{for(0..3)|_|{var a:[2]u8=@splat(if(get()) |_| @as(u8,7) else |_| unreachable);std.debug.print("{}{}",.{a[0],a[1]});a[0]=99;}}`;
  expect(executeProgram('zig', source)).toMatchObject({
    kind: 'executed',
    stderr: 'g77g77g77',
    uncaughtException: undefined,
  });
});

test.each(['x', 'X'])('counted {%s} preserves individual hexadecimal digit writes', (format) => {
  const source = `const std=@import("std");const P=struct{pub fn format(_:P,w:*std.Io.Writer)std.Io.Writer.Error!void{std.debug.print("{}|",.{w.buffered().len});}};pub fn main()void{const a:[70]u8=@splat(97);std.debug.print("{}",.{std.fmt.count("{${format}}{f}",.{&a,P{}})});}`;
  expect(executeProgram('zig', source)).toMatchObject({
    kind: 'executed',
    stderr: '10|140',
    uncaughtException: undefined,
  });
});

test.each([
  ['18446744073709551615', 'x'],
  ['18446744073709551614', 'xy'],
])('counted writes reject exact end overflow at %s with %s', (end, text) => {
  const source = `const std=@import("std");const P=struct{pub fn format(_:P,w:*std.Io.Writer)std.Io.Writer.Error!void{w.end=${end};}};pub fn main()void{std.debug.print("{}",.{std.fmt.count("{f}{s}",.{P{},"${text}"})});}`;
  expect(executeProgram('zig', source)).toMatchObject({
    kind: 'executed',
    uncaughtException: 'panic: integer overflow',
  });
});

test.each(['s', 'b64'])('empty counted {%s} writes preserve exact public writer ends', (format) => {
  const source = `const std=@import("std");const P=struct{pub fn format(_:P,w:*std.Io.Writer)std.Io.Writer.Error!void{w.end=18446744073709551615;try w.writeAll("");}};const Q=struct{pub fn format(_:Q,w:*std.Io.Writer)std.Io.Writer.Error!void{std.debug.print("{}|",.{w.end});}};pub fn main()void{std.debug.print("{}",.{std.fmt.count("{f}{${format}}{f}",.{P{},"",Q{}})});}`;
  expect(executeProgram('zig', source)).toMatchObject({
    kind: 'executed',
    stderr: '18446744073709551615|18446744073709551615',
    uncaughtException: undefined,
  });
});

test.each([
  ['d', 1233],
  ['x', 1024],
  ['X', 1024],
  ['b', 4096],
  ['o', 1366],
])('format count charges conversion as well as consumed digits in radix %s', (base, digits) => {
  const source = `const std=@import("std");pub fn main()void{var x:u4096=1<<4095;_=&x;std.debug.print("{}",.{std.fmt.count("{${base}}",.{x})});}`;
  expect(executeProgram('zig', source)).toMatchObject({
    kind: 'executed',
    stderr: String(digits),
    uncaughtException: undefined,
  });
  const budget = new ExecutionBudget();
  budget.spend(LIMITS.maxOperations - Math.floor(digits * 1.5));
  expect(() => runProgram(new Runtime(undefined, budget), compileSource(source))).toThrow(
    expect.objectContaining({ limit: 'operations' })
  );
});

test.each([
  ['const a:[512]u8=@splat(97);', 800],
  [`const a="${'a'.repeat(512)}";`, 800],
  [`const a:[]const u8="${'a'.repeat(512)}";`, 800],
  ['const a:[512]u16=@splat(97);', 2500],
])('format count meters type names containing a constant sequence for %s', (constant, remaining) => {
  const source = `const std=@import("std");pub fn main()void{${constant}const t=.{a};std.debug.print("{}",.{std.fmt.count("{}",.{@TypeOf(t)})});}`;
  expect(executeProgram('zig', source)).toMatchObject({ kind: 'executed', uncaughtException: undefined });
  const budget = new ExecutionBudget();
  budget.spend(LIMITS.maxOperations - remaining);
  expect(() => runProgram(new Runtime(undefined, budget), compileSource(source))).toThrow(
    expect.objectContaining({ limit: 'operations' })
  );
});

test.each([
  ['enum', 'const E=enum{@"NAME"};var x:E=.@"NAME";_=&x;'],
  ['error', 'const E=error{@"NAME"};var x:E=error.@"NAME";_=&x;'],
  ['union', 'const U=union(enum){@"NAME":void};var x=U{.@"NAME"={}};_=&x;'],
  ['enum literal', 'const x=.@"NAME";'],
])('format count meters the encoding of a quoted %s tag', (_shape, declaration) => {
  const name = 'あ'.repeat(300);
  const source = `const std=@import("std");pub fn main()void{${declaration.replaceAll('NAME', name)}std.debug.print("{}",.{std.fmt.count("{t}",.{x})});}`;
  expect(executeProgram('zig', source)).toMatchObject({
    kind: 'executed',
    stderr: '900',
    uncaughtException: undefined,
  });
  const budget = new ExecutionBudget();
  budget.spend(LIMITS.maxOperations - 1100);
  expect(() => runProgram(new Runtime(undefined, budget), compileSource(source))).toThrow(
    expect.objectContaining({ limit: 'operations' })
  );
});

test.each(['f64', 'f128'])('parseFloat meters buffering, decoding and numeric scans for %s', (type) => {
  const source = `const std=@import("std");const input:[512]u8=@splat('0');pub fn main()!void{const n=try std.fmt.parseFloat(${type},&input);std.debug.print("{}",.{n==0});}`;
  expect(executeProgram('zig', source)).toMatchObject({
    kind: 'executed',
    stderr: 'true',
    uncaughtException: undefined,
  });
  const budget = new ExecutionBudget();
  budget.spend(LIMITS.maxOperations - 2200);
  expect(() => runProgram(new Runtime(undefined, budget), compileSource(source))).toThrow(
    expect.objectContaining({ limit: 'operations' })
  );
});

test.each(['97', '255'])('enum-name lookup meters UTF-8 decoding for byte %s', (byte) => {
  const source = `const std=@import("std");const E=enum{a,b};const input:[512]u8=@splat(${byte});pub fn main()void{std.debug.print("{} {}",.{std.meta.stringToEnum(E,&input)==null,std.meta.stringToEnum(E,"a").?==.a});}`;
  expect(executeProgram('zig', source)).toMatchObject({
    kind: 'executed',
    stderr: 'true true',
    uncaughtException: undefined,
  });
  const budget = new ExecutionBudget();
  budget.spend(LIMITS.maxOperations - 800);
  expect(() => runProgram(new Runtime(undefined, budget), compileSource(source))).toThrow(
    expect.objectContaining({ limit: 'operations' })
  );
});

test.each([
  ['', 28, 96],
  ['abc', 32, 99],
] as const)('base64 counting preserves quartet writes after prefix %s', (prefix, length, count) => {
  const source = `const std=@import("std");const P=struct{pub fn format(_:P,w:*std.Io.Writer)std.Io.Writer.Error!void{std.debug.print("{s}|{}|",.{w.buffered(),w.end});}};pub fn main()void{const a:[70]u8=@splat(97);std.debug.print("{}",.{std.fmt.count("${prefix}{b64}{f}",.{&a,P{}})});}`;
  const encoded = Buffer.alloc(70, 97).toString('base64');
  expect(executeProgram('zig', source)).toMatchObject({
    kind: 'executed',
    stderr: `${encoded.slice(-length)}|${length}|${count}`,
    uncaughtException: undefined,
  });
});

test.each([
  ['18446744073709551613', 'xy'],
  ['18446744073709551614', 'x'],
])('counted writes preserve the exact usize maximum from %s', (end, text) => {
  const source = `const std=@import("std");const P=struct{pub fn format(_:P,w:*std.Io.Writer)std.Io.Writer.Error!void{w.end=${end};}};pub fn main()void{std.debug.print("{}",.{std.fmt.count("{f}{s}",.{P{},"${text}"})});}`;
  expect(executeProgram('zig', source)).toMatchObject({
    kind: 'executed',
    stderr: '18446744073709551615',
    uncaughtException: undefined,
  });
});

test('counted totals reject overflow between discarded bytes and a modified public end', () => {
  const source = `const std=@import("std");const P=struct{pub fn format(_:P,w:*std.Io.Writer)std.Io.Writer.Error!void{w.end=18446744073709551613;}};const Q=struct{pub fn format(_:Q,w:*std.Io.Writer)std.Io.Writer.Error!void{w.end=1;}};pub fn main()void{_=std.fmt.count("{f}{s}{f}",.{P{},"xy",Q{}});}`;
  expect(executeProgram('zig', source)).toMatchObject({
    kind: 'executed',
    uncaughtException: 'panic: integer overflow',
  });
});

test.each([
  [7, 2, false],
  [5, 3, false],
  [19, 2, true],
  [12, 3, true],
] as const)(
  'hash-layout proofs reuse shared type graphs of depth %s and fanout %s (void leaf %s)',
  (depth, fanout, withVoid) => {
    const definitions = Array.from(
      { length: depth },
      (_, i) =>
        `const S${i + 1}=struct{${Array.from({ length: fanout }, (_, field) => `${String.fromCodePoint(97 + field)}:S${i}`).join(',')}};`
    ).join('');
    const source = `const std=@import("std");const S0=struct{${withVoid ? 'v:void' : ''}};${definitions}pub fn main(init:std.process.Init)!void{const a:[1]S${depth}=undefined;var m=std.AutoHashMap([1]S${depth},u8).init(init.gpa);defer m.deinit();try m.put(a,1);try m.put(a,2);std.debug.print("{}:{}",.{m.count(),m.get(a).?});}`;
    expect(executeProgram('zig', source)).toMatchObject({
      kind: 'executed',
      stderr: '1:2',
      uncaughtException: undefined,
    });
  }
);

test.each(['a[probe()]', 'p[probe()]', 's[probe()]', 'a[probe()..][0]', 's[probe()..][0]'])(
  'indexed and sliced locations retain reference-free root types: %s',
  (expression) => {
    const source = `const std=@import("std");fn probe()usize{const t=Turtle.init();for(0..20)|_|{_=t.canMoveForward();}return 0;}pub fn main()void{var a:[100000]u8=@splat(1);_=&a;${expression.startsWith('p[') ? 'const p=&a;' : expression.startsWith('s[') ? 'const s:[]u8=&a;' : ''}const x=${expression};std.debug.print("{}",.{x});}`;
    expect(executeProgram('zig', source)).toMatchObject({
      kind: 'executed',
      stderr: '1',
      uncaughtException: undefined,
    });
  }
);

test.each(['([_]Turtle{Turtle.init(0,1)})[probe()]', '(&[_]Turtle{Turtle.init(0,1)})[probe()..]'])(
  'indexed and sliced temporary turtle locations remain alive: %s',
  (expression) => {
    const source = `const std=@import("std");fn probe()usize{const t=Turtle.init(0,0);std.debug.print("{}",.{t.canMoveForward()});return 0;}pub fn main()void{const x=${expression};_=x;}`;
    expect(executeProgram('zig', source)).toMatchObject({
      kind: 'executed',
      stderr: 'false',
      uncaughtException: undefined,
    });
  }
);

test('deferred turtle queries skip primitive pending return values', () => {
  const source = `const std=@import("std");fn make()[100000]u8{defer{const t=Turtle.init();for(0..20)|_|{_=t.canMoveForward();}}return @splat(1);}pub fn main()void{const a=make();std.debug.print("{}",.{a[0]});}`;
  expect(executeProgram('zig', source)).toMatchObject({ kind: 'executed', stderr: '1', uncaughtException: undefined });
});

test('a defer reads the comptime value at whichever exit the program takes', () => {
  const source = `const std = @import("std");
fn printAtExit(stop: bool) void {
    comptime var value: u8 = 4;
    defer std.debug.print("{}", .{value});
    if (stop) return;
    value += 2;
}
pub fn main() void {
    printAtExit(true);
    printAtExit(false);
}`;
  expect(executeProgram('zig', source)).toMatchObject({ kind: 'executed', stderr: '46' });
  const conditionalStore = source.replace('std.debug.print("{}", .{value})', 'value += 1');
  expect(rows(conditionalStore)).toEqual([3]);
});

test('deferred turtle queries retain turtle-containing pending return values', () => {
  const source = `const std=@import("std");fn make()[1]Turtle{defer{const t=Turtle.init(0,0);std.debug.print("{}",.{t.canMoveForward()});}return .{Turtle.init(0,1)};}pub fn main()void{const a=make();_=a;}`;
  expect(executeProgram('zig', source)).toMatchObject({
    kind: 'executed',
    stderr: 'false',
    uncaughtException: undefined,
  });
});

test.each([
  ['const p=try g.alloc(u8,2);p[0]=7;p[1]=9;g.free(p);', '170 170 42 0'],
  ['const a=try g.alloc(u8,3);a[0]=97;a[1]=98;a[2]=0;const p=a[0..2:0];g.free(p);', '170 170 170 0'],
  ['const a=try g.alloc(u8,1);a[0]=0;const p=a[0..0:0];g.free(p);', '170 42 42 0'],
])('allocator free poisons the freed bytes and sentinel: %s', (body, expected) => {
  const source = `const std=@import("std");pub fn main()!void{var b:[16]u8=@splat(42);var f=std.heap.FixedBufferAllocator.init(&b);const g=f.allocator();${body}std.debug.print("{} {} {} {}",.{b[0],b[1],b[2],f.end_index});}`;
  expect(executeProgram('zig', source)).toMatchObject({
    kind: 'executed',
    stderr: expected,
    uncaughtException: undefined,
  });
});

test('allocator destroy retains the raw fixed-buffer free behavior', () => {
  const source = `const std=@import("std");pub fn main()!void{var b:[16]u8=undefined;var f=std.heap.FixedBufferAllocator.init(&b);const g=f.allocator();const p=try g.create(u32);p.*=0x01020304;g.destroy(p);std.debug.print("{} {} {} {} {}",.{b[0],b[1],b[2],b[3],f.end_index});}`;
  expect(executeProgram('zig', source)).toMatchObject({
    kind: 'executed',
    stderr: '4 3 2 1 0',
    uncaughtException: undefined,
  });
});

test.each([
  ['d:6', '1', '     ', '1|1'],
  ['x', '"abc"', '61626', '1|3'],
  ['any', '[_]u8{1,2,3}', '{ 1, 2, 3 }', '0|'],
])('ordinary file writers preserve formatted {%s} write boundaries', (format, value, stdout, stderr) => {
  const source = `const std=@import("std");pub fn main(init:std.process.Init)!void{var b:[4]u8=undefined;var w=std.Io.File.stdout().writer(init.io,&b);try w.interface.print("{${format}}",.{${value}});std.debug.print("{}|{s}",.{w.interface.end,w.interface.buffered()});}`;
  expect(executeProgram('zig', source)).toMatchObject({
    kind: 'executed',
    stdout,
    stderr,
    uncaughtException: undefined,
  });
});

test.each([false, true])('allocator owner references skip byte-only backing (retained %s)', (retained) => {
  const setup = retained
    ? 'const g=f.allocator();const data=try g.alloc(u8,1);data[0]=9;'
    : 'const data=try f.allocator().alloc(u8,1);data[0]=9;';
  const source = `const std=@import("std");pub fn main()!void{var bytes:[50000]u8=undefined;var f=std.heap.FixedBufferAllocator.init(&bytes);${setup}const t=Turtle.init();var n:usize=0;for(0..20)|_|{if(t.canMoveForward())n+=1;}std.debug.print("{} {}",.{n,data[0]});}`;
  expect(executeProgram('zig', source)).toMatchObject({
    kind: 'executed',
    stderr: '20 9',
    uncaughtException: undefined,
  });
});

test('writer header references skip byte-only backing during turtle queries', () => {
  const source = `const std=@import("std");pub fn main()!void{var bytes:[50000]u8=undefined;var w=std.Io.Writer.fixed(&bytes);try w.writeAll("x");const t=Turtle.init();var n:usize=0;for(0..20)|_|{if(t.canMoveForward())n+=1;}std.debug.print("{} {}",.{n,w.end});}`;
  expect(executeProgram('zig', source)).toMatchObject({
    kind: 'executed',
    stderr: '20 1',
    uncaughtException: undefined,
  });
});

test.each(['append(init.gpa,probe())', 'appendBounded(probe())'])(
  'list receivers stay typed while evaluating %s',
  (call) => {
    const mainArgs = call.includes('init.') ? 'init:std.process.Init' : '';
    const source = `const std=@import("std");fn probe()u8{const t=Turtle.init();var count:u8=0;for(0..20)|_|{if(t.canMoveForward())count+=1;}return count;}pub fn main(${mainArgs})!void{var a:[100000]u8=@splat(1);var l=std.ArrayList(u8).fromOwnedSlice(&a);l.shrinkRetainingCapacity(99999);try l.${call};std.debug.print("{} {}",.{l.items.len,l.items[99999]});}`;
    expect(executeProgram('zig', source)).toMatchObject({
      kind: 'executed',
      stderr: '100000 20',
      uncaughtException: undefined,
    });
  }
);

test.each([
  'std.math.shl(u65535,x,1)',
  'std.math.shl(u65535,x,-1)',
  'std.math.shr(u65535,x,1)',
  'std.math.shr(u65535,x,-1)',
  'std.math.rotl(u65535,x,1)',
  'std.math.rotr(u65535,x,1)',
  'std.math.isPowerOfTwo(x)',
  'std.math.order(x,y)',
  'std.math.compare(x,.lt,y)',
  'std.math.clamp(x,x,y)',
  'std.mem.order(u65535,a[0..1],a[1..2])',
  'std.mem.findMax(u65535,&a)',
])('wide integer library operation %s charges operand work', (operation) => {
  const storage = operation.startsWith('std.mem.') ? 'const a=[_]u65535{x,y};' : '';
  const source = `const std=@import("std");pub fn main()void{var x:u65535=1<<65534;var y:u65535=x+1;_=&x;_=&y;${storage}for(0..2000)|_|{_=${operation};}}`;
  expect(executeProgram('zig', source)).toMatchObject({ kind: 'limitExceeded', limit: 'operations' });
});

test('count reads the value of a one-element needle once', () => {
  const source =
    'const std=@import("std");pub fn main()void{const a:[200000]u8=@splat(97);std.debug.print("{}",.{std.mem.count(u8,&a,"a")});}';
  expect(executeProgram('zig', source)).toMatchObject({
    kind: 'executed',
    stderr: '200000',
    uncaughtException: undefined,
  });
});

test('recursive frames reserve slots for locals in untaken branches', () => {
  stopExecutionClock();
  const locals = Array.from({ length: 3000 }, (_, index) => `const a${index}:u8=0;_=a${index};`).join('');
  const source = `fn f(n:u16)void{if(n==65535){${locals}}if(n>0)f(n-1);}pub fn main()void{f(400);}`;
  expect(executeProgram('zig', source)).toMatchObject({ kind: 'limitExceeded', limit: 'storage' });
});

test.each([
  [10, 100_001],
  [500, 2001],
])('sequential calls release each frame with %i locals', (count, calls) => {
  const locals = Array.from({ length: count }, (_, index) => `const a${index}:u8=0;_=a${index};`).join('');
  const source = `const std=@import("std");fn f(n:u16)u8{if(n==65535){${locals}}return 1;}pub fn main()void{var sum:usize=0;for(0..${calls})|_|sum+=f(0);std.debug.print("{}",.{sum});}`;
  expect(executeProgram('zig', source)).toMatchObject({
    kind: 'executed',
    stderr: String(calls),
    uncaughtException: undefined,
  });
});

test.each([
  ['std.mem.count(u8,&a,"aa")', '100000'],
  ['std.mem.containsAtLeast(u8,&a,100000,"aa")', 'true'],
  ['std.mem.replacementSize(u8,&a,"aa","b")', '100000'],
])('repeated matches fit one sequence scan: %s', (expression, stderr) => {
  const source = `const std=@import("std");pub fn main()void{const a:[200000]u8=@splat(97);std.debug.print("{}",.{${expression}});}`;
  expect(executeProgram('zig', source)).toMatchObject({ kind: 'executed', stderr, uncaughtException: undefined });
});

test.each(['find(u8,&a,&a)', 'findLast(u8,&a,&a)', 'indexOfPos(u8,&a,0,&a)'])(
  'large integer search %s reuses the identical slice',
  (call) => {
    const source = `const std=@import("std");pub fn main()void{var a:[400000]u8=@splat(97);_=&a;std.debug.print("{any}",.{std.mem.${call}});}`;
    expect(executeProgram('zig', source)).toMatchObject({
      kind: 'executed',
      stderr: '0',
      uncaughtException: undefined,
    });
  }
);

test('searching a float slice for itself still checks equality', () => {
  const source = `const std=@import("std");pub fn main()void{const a=[_]f64{std.math.nan(f64)};std.debug.print("{any}",.{std.mem.find(f64,&a,&a)});}`;
  expect(executeProgram('zig', source)).toMatchObject({
    kind: 'executed',
    stderr: 'null',
    uncaughtException: undefined,
  });
});

test.each([
  ['{d:1000001}', '32'],
  ['{d:<1000001}', '49'],
  ['{d:18446744073709551615}', '32'],
  ['{d:<18446744073709551615}', '49'],
])('fixed writers fail after writing the available prefix for %s', (format, byte) => {
  const source = `const std=@import("std");pub fn main()void{var b:[1]u8=undefined;var w=std.Io.Writer.fixed(&b);w.print("${format}",.{1}) catch |err| std.debug.print("{t} {} {}",.{err,w.end,b[0]});}`;
  expect(executeProgram('zig', source)).toMatchObject({
    kind: 'executed',
    stderr: `WriteFailed 1 ${byte}`,
    uncaughtException: undefined,
  });
});

test('argument widths preserve the maximum usize through writer padding', () => {
  const source = `const std=@import("std");pub fn main()void{var b:[1]u8=undefined;var w=std.Io.Writer.fixed(&b);var width:usize=18446744073709551615;_=&width;w.print("{[value]d:[width]}",.{.value=1,.width=width}) catch |err| std.debug.print("{t} {} {}",.{err,w.end,b[0]});}`;
  expect(executeProgram('zig', source)).toMatchObject({
    kind: 'executed',
    stderr: 'WriteFailed 1 32',
    uncaughtException: undefined,
  });
});

test.each([
  ['std.debug.print("{e:.1000001}",.{@as(f64,1.5)});', '(float)'],
  ['std.debug.print("{d:.1000001}",.{@as(f64,0)});', '(float)'],
  [
    'var b:[8]u8=undefined;const printed=try std.fmt.bufPrint(&b,"{d:.1000001}",.{@as(f64,1.5)});std.debug.print("{s}",.{printed});',
    '(float)',
  ],
  [
    'var b:[1]u8=undefined;var w=std.Io.Writer.fixed(&b);w.print("{d:.1000001}",.{@as(f64,1.5)}) catch |err| std.debug.print("{t} {} {c}",.{err,w.end,b[0]});',
    'WriteFailed 1 (',
  ],
])('large decimal precision renders the reference fallback: %s', (body, stderr) => {
  const source = `const std=@import("std");pub fn main()!void{${body}}`;
  expect(executeProgram('zig', source)).toMatchObject({ kind: 'executed', stderr, uncaughtException: undefined });
});

test.each([
  'std.debug.print("{e:.18446744073709551615}",.{@as(f64,-1.5)});',
  'std.debug.print("{d:.18446744073709551615}",.{@as(f64,1.5)});',
  'var precision:usize=18446744073709551615;_=&precision;std.debug.print("{[value]e:.[precision]}",.{.value=@as(f64,1.5),.precision=precision});',
])('float rendering checks precision arithmetic before falling back: %s', (body) => {
  const source = `const std=@import("std");pub fn main()void{${body}}`;
  expect(executeProgram('zig', source)).toMatchObject({
    kind: 'executed',
    stderr: '',
    uncaughtException: 'panic: integer overflow',
  });
});

test('bufPrint reports a full buffer before charging unused padding', () => {
  const source = `const std=@import("std");pub fn main()void{var b:[1]u8=undefined;if(std.fmt.bufPrint(&b,"{d:1000001}",.{1})) |_| unreachable else |err| std.debug.print("{t} {}",.{err,b[0]});}`;
  expect(executeProgram('zig', source)).toMatchObject({
    kind: 'executed',
    stderr: 'NoSpaceLeft 32',
    uncaughtException: undefined,
  });
});

test.each([
  ['', '9 9'],
  ['-1', '9 7'],
])('list insertion moves only the suffix at len%s', (offset, last) => {
  const source = `const std=@import("std");pub fn main(init:std.process.Init)!void{var a:[200003]u8=@splat(7);var l=std.ArrayList(u8).fromOwnedSlice(&a);l.shrinkRetainingCapacity(200000);for(0..3)|_|{try l.insert(init.gpa,l.items.len${offset},9);}std.debug.print("{} {} {}",.{l.items.len,l.items[200001],l.items[200002]});}`;
  expect(executeProgram('zig', source)).toMatchObject({
    kind: 'executed',
    stderr: `200003 ${last}`,
    uncaughtException: undefined,
  });
});

test.each([
  ['u16001=1<<16000', '@as(f128,@floatFromInt(x))'],
  ['u16001=1<<16000', 'std.math.lossyCast(f128,x)'],
  ['f128=0x1p16000', '@as(u16001,@intFromFloat(x))'],
  ['f128=0x1p16000', 'std.math.lossyCast(u16001,x)'],
])('conversion from %s via %s charges wide numeric work', (initialization, operation) => {
  const source = `const std=@import("std");pub fn main()void{var x:${initialization};_=&x;for(0..5000)|_|{_=${operation};}}`;
  expect(executeProgram('zig', source)).toMatchObject({ kind: 'limitExceeded', limit: 'operations' });
});

test.each(['fixed', 'allocated'])('formatting keeps %s writer bytes separate from stream output', (writer) => {
  const length = writer === 'fixed' ? 410_000 : 150_000;
  const format = writer === 'fixed' ? `{s:${length}}` : `${'a'.repeat(length - 3)}{s}`;
  const body =
    writer === 'fixed'
      ? `var b:[${length}]u8=undefined;var w=std.Io.Writer.fixed(&b);try w.print("${format}",.{"a"});const data=w.buffered();`
      : `const data=try std.fmt.allocPrint(std.heap.page_allocator,"${format}",.{"aaa"});`;
  const source = `const std=@import("std");pub fn main()!void{${body}std.debug.print("{} {c}",.{data.len,data[data.len-1]});}`;
  expect(executeProgram('zig', source)).toMatchObject({
    kind: 'executed',
    stderr: `${length} a`,
    uncaughtException: undefined,
  });
});

test('comptime parameters build generic types, and inline loops unroll over comptime variables', () => {
  const program = `const std = @import("std");
fn List(comptime T: type) type {
    return struct {
        items: [4]T = undefined,
        len: usize = 0,
        const Self = @This();
        fn push(self: *Self, v: T) void {
            self.items[self.len] = v;
            self.len += 1;
        }
    };
}
fn rep(comptime n: usize, x: u8) [n]u8 {
    return @splat(x);
}
pub fn main() void {
    var l: List(i32) = .{};
    l.push(5);
    l.push(7);
    comptime var i = 0;
    const v = inline while (i < 5) : (i += 1) {
        if (i == 3) break i * 10;
    } else 0;
    std.debug.print("{s} {} {s} {}\\n", .{ &rep(3, 'z'), l.items[1], @typeName(List(i32)), v });
}`;
  expect(executeProgram('zig', program)).toMatchObject({ stderr: 'zzz 7 main.List(i32) 30\n' });
  const runtimeStore = `pub fn main() void {
    comptime var c = 0;
    var r: bool = true;
    _ = &r;
    if (r) {
        c += 1;
    }
}`;
  const quota = `fn fib(n: u32) u32 {
    return if (n < 2) n else fib(n - 1) + fib(n - 2);
}
pub fn main() void {
    _ = comptime fib(14);
}`;
  expect(rows(runtimeStore)).toEqual([5]);
  expect(rows(quota)).toEqual([1]);
});

test('implicit comptime type calls share their result across annotations and declarations', () => {
  const program = `const std = @import("std");
fn Box(n: usize) type { return struct { items: [n]u8 }; }
fn Array(comptime T: type, n: usize) T { return [n]u8; }
fn size() usize { return 2; }
const Pair = Box(2);
fn count(box: Box(size())) usize { return box.items.len; }
pub fn main() void {
    const pair: Pair = .{ .items = .{ 8, 9 } };
    const ArrayType = Array(type, size());
    const array: ArrayType = .{ 1, 2 };
    std.debug.print("{}|{}|{}", .{count(pair), Pair == Box(2), array.len});
}`;
  expect(executeProgram('zig', program)).toMatchObject({ kind: 'executed', stderr: '2|true|2' });
});

test('a comptime break can supply the result of an enclosing labeled block', () => {
  const program = `const std = @import("std");
pub fn main() void {
    const result = outer: {
        comptime {
            var i: i32 = 40;
            i += 2;
            break :outer i;
        }
    };
    std.debug.print("{}", .{result});
}`;
  expect(executeProgram('zig', program)).toMatchObject({ kind: 'executed', stderr: '42' });
});

test('inline while updates live locals in compile-time calls and type builders', () => {
  const source = `const std = @import("std");
  fn count() u32 {
    comptime var i: u32 = 0;
    inline while (i < 4) : (i += 1) {}
    return i;
  }
  fn Array(comptime n: u32) type {
    comptime var i: u32 = 0;
    comptime var sum: u32 = 0;
    inline while (i < n) : (i += 1) { sum += i; }
    return [sum]u8;
  }
  pub fn main() void {
    const a: Array(4) = undefined;
    std.debug.print("{d} {d}", .{comptime count(), a.len});
  }`;
  expect(executeProgram('zig', source)).toMatchObject({ kind: 'executed', stderr: '4 6' });
});

test('inline while captures optional payloads and the error that ends an error-union loop', () => {
  const program = `const std = @import("std");
pub fn main() void {
    comptime var i: u8 = 0;
    inline while (if (i < 2) @as(?u8, i + 10) else null) |value| : (i += 1) {
        std.debug.print("{}|", .{value});
    }
    i = 0;
    inline while (@as(error{Done}!u8, if (i < 2) i else error.Done)) |value| : (i += 1) {
        std.debug.print("{}|", .{value});
    } else |err| std.debug.print("{s}", .{@errorName(err)});
}`;
  expect(executeProgram('zig', program)).toMatchObject({ kind: 'executed', stderr: '10|11|0|1|Done' });
});

test('an ordinary comptime for reads calculated bounds and evaluates each branch with its capture', () => {
  const program = `const std = @import("std");
pub fn main() void {
    const total = comptime blk: {
        const numbers = [_]usize{ 2, 4, 5 };
        var n: usize = 1;
        n += 1;
        var sum: usize = 0;
        for (numbers[0..n], 2..) |value, index| {
            if (value > 2) {
                const bytes: [index]u8 = @splat(0);
                sum += value * bytes.len;
            } else {
                sum += value;
            }
        }
        break :blk sum;
    };
    std.debug.print("{}", .{total});
}`;
  expect(executeProgram('zig', program)).toMatchObject({ kind: 'executed', stderr: '14' });
});

test('an ordinary while reevaluates dependent types on each compile-time function iteration', () => {
  const program = `const std = @import("std");
fn total(end: usize) usize {
    var i: usize = 1;
    var sum: usize = 0;
    while (i < end) : (i += 1) {
        const bytes: [i]u8 = @splat(0);
        sum += bytes.len;
    }
    return sum;
}
pub fn main() void {
    const sum = comptime total(4);
    std.debug.print("{}", .{sum});
}`;
  expect(executeProgram('zig', program)).toMatchObject({ kind: 'executed', stderr: '6' });
});

test('compile-time arithmetic loops can run up to the execution budget', () => {
  const program = `const std = @import("std");
const result = blk: {
    @setEvalBranchQuota(100_000);
    var x: u32 = 40;
    var i: usize = 0;
    while (i < 50_000) : (i += 1) x = if (x % 2 == 0) x / 2 else 3 * x + 1;
    break :blk x;
};
pub fn main() void { std.debug.print("{}", .{result}); }`;
  expect(executeProgram('zig', program)).toMatchObject({ kind: 'executed', stderr: '1' });
});

test('recursive comptime specializations are bounded by the call depth limit', () => {
  const program = `fn depth(comptime n: u32) u32 {
    if (n == 0) return 0;
    return 1 + depth(n - 1);
}
pub fn main() void {
    @setEvalBranchQuota(1_000_000);
    const result = comptime depth(${LIMITS.maxCallDepth * 6});
    _ = result;
}`;
  expect(executeProgram('zig', program)).toMatchObject({
    kind: 'compileError',
    diagnostics: [{ message: expect.stringContaining(`${LIMITS.maxCallDepth} 段の深さを超えました`) }],
  });
});

test.each([
  ['output[index("place|")] += (try missing).?;', 'place|cleanup|Missing'],
  ['(try missing).? += index("rhs|");', 'cleanup|Missing'],
  ['output[index("first|")], (try missing).? = .{ index("rhs|"), 0 };', 'first|cleanup|Missing'],
  ['(try missing).?, output[index("later|")] = .{ index("rhs|"), 0 };', 'cleanup|Missing'],
])('assignment preserves effects before a guaranteed error (%s)', (assignment, stderr) => {
  const source = `const std = @import("std");
fn index(comptime label: []const u8) usize { std.debug.print("{s}", .{label}); return 0; }
fn run() error{Missing}!void {
    const missing: error{Missing}!?usize = error.Missing;
    var output = [_]usize{0};
    _ = &output;
    errdefer std.debug.print("cleanup|", .{});
    ${assignment}
}
pub fn main() void { run() catch |err| std.debug.print("{s}", .{@errorName(err)}); }`;
  expect(executeProgram('zig', source)).toMatchObject({ kind: 'executed', stderr, uncaughtException: undefined });
});

test('destructuring evaluates destinations before sequential result stores', () => {
  const source = `const std = @import("std");
fn note(comptime label: []const u8, value: usize) usize {
    std.debug.print("{s}|", .{label});
    return value;
}
pub fn main() void {
    var output = [_]usize{0, 0};
    output[note("first", 0)], output[note("second", 1)] = .{ note("init1", 4), note("init2", output[0]) };
    std.debug.print("{d} {d}", .{ output[0], output[1] });
}`;
  expect(executeProgram('zig', source)).toMatchObject({
    kind: 'executed',
    stderr: 'first|second|init1|init2|4 4',
    uncaughtException: undefined,
  });
});

test('comptime destructuring evaluates the destination before a function initializer', () => {
  const source = `const std = @import("std");
fn values(order: *u32) struct {u32, u32} {
    order.* = order.* * 10 + 2;
    return .{4, 5};
}
pub fn main() void {
    comptime var order: u32 = 0;
    comptime var output = [_]u32{0};
    comptime output[place: { order = 1; break :place 0; }], const next = values(&order);
    std.debug.print("{d}|{d}|{d}", .{order, output[0], next});
}`;
  expect(executeProgram('zig', source)).toMatchObject({
    kind: 'executed',
    stderr: '12|4|5',
    uncaughtException: undefined,
  });
});

test.each([
  ['(try receiver).method(arg());', 'cleanup|Missing'],
  ['(try callback)(arg());', 'cleanup|Missing'],
  ['@call(.always_inline, try callback, .{arg()});', 'cleanup|Missing'],
  ['@call(.compile_time, try callback, .{arg()});', 'cleanup|Missing'],
  ['@call(.always_inline, noInline, try args);', 'cleanup|Missing'],
  ['@call(.never_inline, mustInline, try args);', 'cleanup|Missing'],
  ['@call(.always_tail, try callback, .{arg()});', 'cleanup|Missing'],
  ['@call(.always_tail, noInline, .{arg(), try args});', 'arg|cleanup|Missing'],
  [
    '@call(.auto, callee: { std.debug.print("callee|", .{}); break :callee method; }, try args);',
    'callee|cleanup|Missing',
  ],
])('calls preserve reached operand effects before a guaranteed error (%s)', (call, stderr) => {
  const source = `const std = @import("std");
const Receiver = struct { fn method(_: Receiver, _: usize) void {} };
fn method(_: usize) void {}
noinline fn noInline(_: usize) void {}
inline fn mustInline(_: usize) void {}
fn arg() usize { std.debug.print("arg|", .{}); return 1; }
fn run() error{Missing}!void {
    const receiver: error{Missing}!Receiver = error.Missing;
    const callback: error{Missing}!*const fn (usize) void = error.Missing;
    const args: error{Missing}!struct {usize} = error.Missing;
    _ = .{ &receiver, &callback, &args };
    errdefer std.debug.print("cleanup|", .{});
    ${call}
}
pub fn main() void { run() catch |err| std.debug.print("{s}", .{@errorName(err)}); }`;
  expect(executeProgram('zig', source)).toMatchObject({ kind: 'executed', stderr, uncaughtException: undefined });
});

test.each(['try missing', 'absent orelse return'])(
  'sliceTo diagnoses a return while evaluating its compile-time delimiter (%s)',
  (delimiter) => {
    const source = `const std = @import("std");
fn run() error{Bad}!void {
    const missing: error{Bad}!u8 = error.Bad;
    const absent: ?u8 = null;
    _ = .{&missing, &absent};
    _ = std.mem.sliceTo("abc", ${delimiter});
}
pub fn main() void { run() catch {}; }`;
    expect(executeProgram('zig', source)).toMatchObject({
      kind: 'compileError',
      diagnostics: [{ message: expect.stringContaining('コンパイル') }],
    });
  }
);

test.each(['', 'var indirect: *const fn (u8, u8) error{Other}!void = work; _ = &indirect;'])(
  'call arguments propagate before admitting the callee error set (%s)',
  (functionPointer) => {
    const source = `const std = @import("std");
fn prefix() u8 { std.debug.print("prefix|", .{}); return 7; }
fn work(_: u8, _: u8) error{Other}!void { return error.Other; }
fn run() error{Bad}!void {
    const missing: error{Bad}!u8 = error.Bad;
    errdefer std.debug.print("cleanup|", .{});
    ${functionPointer}
    try ${functionPointer ? 'indirect' : 'work'}(prefix(), try missing);
}
pub fn main() void { run() catch |err| std.debug.print("{s}", .{@errorName(err)}); }`;
    expect(executeProgram('zig', source)).toMatchObject({
      kind: 'executed',
      stderr: 'prefix|cleanup|Bad',
      uncaughtException: undefined,
    });
  }
);

test('@call forwards compile-time and runtime tuple fields to supported library functions', () => {
  const program = `const std = @import("std");
pub fn main() void {
    var input = [_]u8{'a'};
    const same = @call(.auto, std.mem.eql, .{ u8, &input, "a" });
    const different = @call(.compile_time, std.mem.eql, .{ u8, "a", "b" });
    std.debug.print("{} {}", .{ same, different });
}`;
  expect(executeProgram('zig', program)).toMatchObject({ kind: 'executed', stderr: 'true false' });
});

test('@call compile_time keeps runtime effects of its known operands in source order', () => {
  const source = `const std = @import("std");
fn plus(n: usize) usize { var result = n; result += 1; return result; }
pub fn main() void {
    const result = @call(.compile_time, callee: {
        std.debug.print("callee|", .{});
        break :callee plus;
    }, .{arg: { std.debug.print("arg|", .{}); break :arg @as(usize, 4); }});
    std.debug.print("{d}", .{result});
}`;
  expect(executeProgram('zig', source)).toMatchObject({ kind: 'executed', stderr: 'callee|arg|5' });
});

test.each(['auto', 'always_inline', 'never_inline'])('@call .%s dispatches an effectful callee once', (mode) => {
  const source = `const std = @import("std");
fn callback(n: u8) u8 { std.debug.print("body|", .{}); return n; }
fn input() u8 { std.debug.print("arg|", .{}); return 4; }
pub fn main() void {
    const result = @call(.${mode}, callee: {
        std.debug.print("callee|", .{});
        break :callee callback;
    }, .{input()});
    std.debug.print("{d}", .{result});
}`;
  expect(executeProgram('zig', source)).toMatchObject({ kind: 'executed', stderr: 'callee|arg|body|4' });
});

test.each(['@call(.compile_time, square, .{read()})', '@call(.compile_time, getSquare(), .{@as(u8, 3)})'])(
  '@call compile_time requires known operands in runtime code (%s)',
  (call) => {
    const source = `fn square(n: u8) u8 { return n * n; }
fn getSquare() *const fn (u8) u8 { return square; }
fn read() u8 { return 3; }
pub fn main() void { _ = ${call}; }`;
    expect(executeProgram('zig', source)).toMatchObject({
      kind: 'compileError',
      diagnostics: [{ message: expect.stringContaining('.compile_time') }],
    });
  }
);

test('enum fields cannot specify alignment', () => {
  const source = `const E = enum { a align(4), b };
pub fn main() void { _ = E.a; }`;
  expect(executeProgram('zig', source)).toMatchObject({
    kind: 'compileError',
    diagnostics: [{ message: expect.stringContaining('enum') }],
  });
});

test.each(['volatile', 'allowzero'])('a pointer qualifier may only appear once (%s)', (qualifier) => {
  const source = `pub fn main() void {
    var value: u32 = 9;
    const pointer: *${qualifier} ${qualifier} u32 = &value;
    _ = pointer.*;
}`;
  expect(executeProgram('zig', source)).toMatchObject({
    kind: 'compileError',
    diagnostics: [{ message: expect.stringContaining(qualifier) }],
  });
});

test('a compile-time error return requires a caller executing at compile time', () => {
  const source = `const std = @import("std");
fn run() error{Bad}!void {
    const missing: error{Bad}!u8 = error.Bad;
    comptime { _ = try missing; }
}
pub fn main() void { run() catch |err| std.debug.print("{s}", .{@errorName(err)}); }`;
  expect(executeProgram('zig', source)).toMatchObject({
    kind: 'compileError',
    diagnostics: [{ message: expect.stringContaining('コンパイル') }],
  });
  expect(executeProgram('zig', source.replace('run() catch', '(comptime run()) catch'))).toMatchObject({
    kind: 'executed',
    stderr: 'Bad',
    uncaughtException: undefined,
  });
});

test('a terminal inline while continuation runs after a reached body continue', () => {
  const source = `const std = @import("std");
fn run() error{Done}!void {
    const done: error{Done}!void = error.Done;
    inline while (true) : (try done) {
        std.debug.print("once|", .{});
        continue;
    }
}
pub fn main() void { run() catch |err| std.debug.print("{s}", .{@errorName(err)}); }`;
  expect(executeProgram('zig', source)).toMatchObject({ kind: 'executed', stderr: 'once|Done' });
});

test('inline for checks open-range indices only as it reaches them', () => {
  const source = `const std = @import("std");
pub fn main() void {
    inline for (std.math.maxInt(usize).., [_]u8{1, 2}) |index, value| {
        std.debug.print("{d}:{d}|", .{index, value});
    }
}`;
  expect(executeProgram('zig', source)).toMatchObject({
    kind: 'compileError',
    diagnostics: [{ message: expect.stringContaining('usize') }],
  });
  expect(executeProgram('zig', source.replace('.{index, value});', '.{index, value}); break;'))).toMatchObject({
    kind: 'executed',
    stderr: '18446744073709551615:1|',
    uncaughtException: undefined,
  });
});

test('function pointers preserve alignment through dereference and address formation', () => {
  const source = `const std = @import("std");
fn aligned() align(32) void {}
fn invoke(pointer: *align(32) const fn () void) void {
    const explicit = &pointer.*;
    explicit();
    std.debug.print("{s}", .{@typeName(@TypeOf(explicit))});
}
pub fn main() void {
    const pointer = &aligned;
    const implicit: *align(32) const fn () void = pointer.*;
    const weaker: *align(16) const fn () void = implicit;
    const alias = weaker.*;
    invoke(&alias);
}
`;
  expect(executeProgram('zig', source)).toMatchObject({
    kind: 'executed',
    stderr: '*align(32) const fn () void',
    uncaughtException: undefined,
  });
});

test('nested compile-time expressions read ordinary locals from the enclosing evaluation', () => {
  const program = `const std = @import("std");
fn small(n: u8) bool { return n < 3; }
pub fn main() void {
    const result = comptime calculation: {
        var n: u8 = 1;
        n += 1;
        const value: if (small(n)) u8 else u16 = @call(.compile_time, std.math.clamp, .{n, @as(u8, 0), @as(u8, 3)});
        break :calculation .{ @typeName(@TypeOf(value)), value };
    };
    std.debug.print("{s} {d}", result);
}`;
  expect(executeProgram('zig', program)).toMatchObject({ kind: 'executed', stderr: 'u8 2' });
});

test.each([
  ['u8', 'return @floatCast(try missing);', '', 'error{Bad}!u8'],
  ['u8', 'return @as(u8, @errorCast(try missing));', '', 'error{Bad}!u8'],
  ['u8', 'return @mulAdd(f32, floatOperand(), try missing, 1);', 'float|', 'error{Bad}!u8'],
  ['u8', 'return @mulAdd(u8, 1, try missing, 1);', '', 'error{Bad}!u8'],
  ['u8', 'return floatOperand() <<| (try missing);', 'float|', 'error{Bad}!u8'],
  ['[]u8', '@memset(try missing, 0);', '', 'error{Bad}!void'],
  ['u8', '@memset(buffer(), try missing); @compileError("unreached");', 'buffer|', 'error{Bad}!void'],
  ['[:0]const u8', '_ = std.mem.span(try missing);', '', 'error{Bad}!void'],
  ['u8', 'switch (try missing) { 0 => {}, else => {} }', '', 'error{Bad}!void'],
  ['?u8', 'if (try missing) |value| { _ = value; }', '', 'error{Bad}!void'],
  ['?u8', 'while (try missing) |value| { _ = value; }', '', 'error{Bad}!void'],
  ['?u8', 'inline while (try missing) |value| { _ = value; }', '', 'error{Bad}!void'],
  ['[1]u8', 'for (start()..1, try missing) |_, _| {}', 'start|', 'error{Bad}!void'],
  ['u8', '_ = try std.fmt.bufPrint(buffer(), "{} {}", .{start(), try missing});', 'buffer|start|', 'anyerror!void'],
  ['[]u8', '_ = try std.fmt.bufPrint(try missing, "{}", .{1});', '', 'error{Bad}!void'],
  ['std.mem.Allocator', '_ = try std.fmt.allocPrint(try missing, "{}", .{1});', '', 'error{Bad}!void'],
  ['bool', 'try std.testing.expect(try missing); @compileError("unreached");', '', 'error{Bad}!void'],
  ['usize', 'try std.testing.expectEqual(start(), try missing);', 'start|', 'error{Bad}!void'],
  ['std.lang.FloatMode', '@setFloatMode(try missing);', '', 'error{Bad}!void'],
  [
    '*struct { a: u8 }',
    '@field(try missing, @compileError("unreached name")) = @compileError("unreached value");',
    '',
    'error{Bad}!void',
  ],
  ['u8', 'var x: u8 = 0; x = try missing; @compileError("unreached");', '', 'error{Bad}!void'],
  ['u8', 'var x: u8 = 0; x <<= try missing; @compileError("unreached");', '', 'error{Bad}!void'],
  ['u8', 'const x: u8 = try missing; _ = x; @compileError("unreached");', '', 'error{Bad}!void'],
  ['u8', 'var x: [2]u8 = .{0, 0}; x = .{1, try missing}; @compileError("unreached");', '', 'error{Bad}!void'],
  [
    'u8',
    'var x: struct { a: u8, b: u8 } = .{ .a = 0, .b = 0 }; x = .{ .a = try missing, .b = @compileError("unreached") };',
    '',
    'error{Bad}!void',
  ],
])(
  'a known error skips validation and execution of its enclosing operation (%s, %s)',
  (payload, body, prefix, type) => {
    const source = `const std = @import("std");
var data: [8]u8 = undefined;
fn buffer() []u8 { std.debug.print("buffer|", .{}); return &data; }
fn floatOperand() f64 { std.debug.print("float|", .{}); return 7.0; }
fn start() usize { std.debug.print("start|", .{}); return 0; }
fn run() ${type} {
    const missing: error{Bad}!${payload} = error.Bad;
    errdefer std.debug.print("cleanup|", .{});
    ${body}
}
pub fn main() void { _ = run() catch |err| { std.debug.print("{s}", .{@errorName(err)}); return; }; }`;
    expect(executeProgram('zig', source)).toMatchObject({
      kind: 'executed',
      stderr: `${prefix}cleanup|Bad`,
      uncaughtException: undefined,
    });
  }
);

test.each([
  'data[0] = value: { if (stop) break :outer 7; break :value 3; };',
  'data[index: { if (stop) break :outer 7; break :index 0; }] = 3;',
  'inline for (start: { if (stop) break :outer 7; break :start 0; }..1) |_| { comptime { data[0] = 3; } }',
  'inline for (start: { if (stop) break :outer 7; break :start 0; }..end: { data[0] = 3; break :end 0; }) |_| {}',
  'inline for (start: { if (stop) break :outer 7; break :start 0; }..1, items: { data[0] = 3; break :items .{1}; }) |_, _| {}',
])('compile-time stores require their runtime operands to reach the store', (operation) => {
  const source = `const std = @import("std");
  fn choose(stop: bool) u8 {
    comptime var data: [1]u8 = .{0};
    return outer: {
      ${operation}
      break :outer data[0];
    };
  }
  pub fn main() void { std.debug.print("{d}", .{choose(false)}); }`;
  expect(executeProgram('zig', source)).toMatchObject({
    kind: 'compileError',
    diagnostics: [{ message: expect.stringContaining('comptime var「data」への代入が、実行時に決まる条件') }],
  });
});

test.each([
  [0, '{}', { kind: 'executed', stderr: '9 7' }],
  [1, '{ break; }', { kind: 'executed', stderr: '9 7' }],
  [
    1,
    '{}',
    {
      kind: 'compileError',
      diagnostics: [{ message: expect.stringContaining('inline for の反復が、実行時に決まる条件') }],
    },
  ],
])(
  'a conditional exit from an inline for operand only prevents a reached iteration advance (%s.., %s)',
  (end, body, expected) => {
    const source = `const std = @import("std");
  fn choose(stop: bool) u8 {
    return outer: {
      inline for (start: { if (stop) break :outer 7; break :start 0; }..${end}) |_| ${body}
      break :outer 9;
    };
  }
  pub fn main() void { std.debug.print("{d} {d}", .{choose(false), choose(true)}); }`;
    expect(executeProgram('zig', source)).toMatchObject(expected);
  }
);

test.each([
  ['for (0..2) |i|', 'continue', { kind: 'executed', stderr: '1:1|0:1|1:1|' }],
  ['while (i < 2) : (i += 1)', 'break', { kind: 'executed', stderr: '0:1|1:1|' }],
  ['while (i < 2) : (i += 1)', 'continue', { kind: 'compileError' }],
])('inline for bounds respect comptime reachability across %s with %s', (loop, jump, expected) => {
  const index = loop.startsWith('while') ? 'var i: usize = 0;' : '';
  const source = `const std = @import("std");
  fn run(stop: bool) void {
    ${index}
    outer: ${loop} {
      comptime var n: u8 = 0;
      inline for (lo: { if (stop and i == 0) ${jump} :outer; break :lo 0; }..1) |_| { n += 1; }
      std.debug.print("{d}:{d}|", .{i, n});
    }
  }
  pub fn main() void { run(true); run(false); }`;
  expect(executeProgram('zig', source)).toMatchObject(expected);
});

test.each(['always_inline', 'auto'])('@call(.%s) keeps comptime pointers out of runtime tuples', (modifier) => {
  const source = `const std = @import("std");
inline fn bump(p: *u8, k: u8) u8 { p.* += 1; return p.* + k; }
pub fn main() void {
    comptime var n: u8 = 1;
    var m: u8 = 3;
    const chosen = @call(.${modifier}, bump, .{ &n, k: { m += 1; break :k VALUE; } });
    std.debug.print("{} {} {}", .{ n, m, chosen });
}`;
  expect(executeProgram('zig', source.replace('VALUE', 'm'))).toMatchObject({
    kind: 'compileError',
    diagnostics: [{ message: expect.stringContaining('comptime var を指すポインタ') }],
  });
  expect(executeProgram('zig', source.replace('VALUE', '@as(u8, 2)'))).toMatchObject({
    kind: 'executed',
    stderr: '2 4 4',
  });
});

test('an inline call can forward a comptime pointer to the caller without allowing runtime-controlled writes', () => {
  const source = `const std = @import("std");
inline fn forward(p: *u8) *u8 { return p; }
inline fn bump(p: *u8) void { p.* += 1; }
fn run(flag: bool) u8 {
    _ = &flag;
    comptime var n: u8 = 3;
    const p = forward(&n);
    bump(p);
    return n;
}
pub fn main() void { std.debug.print("{d}", .{run(true)}); }`;
  expect(executeProgram('zig', source)).toMatchObject({ kind: 'executed', stderr: '4' });
  expect(executeProgram('zig', source.replace('bump(p);', 'if (flag) bump(p);'))).toMatchObject({
    kind: 'compileError',
    diagnostics: [{ message: expect.stringContaining('実行時に決まる条件') }],
  });
  expect(executeProgram('zig', source.replace('inline fn bump', 'noinline fn bump'))).toMatchObject({
    kind: 'compileError',
    diagnostics: [{ message: expect.stringContaining('comptime var を指すポインタ') }],
  });
});

test('error propagation and function returns coexist with compile-time stores', () => {
  const source = `const std = @import("std");
  fn check(fail: bool) error{Fail}!void { if (fail) return error.Fail; }
  fn run(fail: bool, explicit: bool) !void {
    comptime var n: u8 = 0;
    n = blk: {
      if (fail and explicit) return error.Fail;
      try check(fail);
      break :blk 5;
    };
    inline for ((bound: { try check(fail); break :bound 0; })..1) |_| { n += 1; }
    std.debug.print("{d}", .{n});
  }
  pub fn main() void {
    run(true, false) catch {};
    run(true, true) catch {};
    run(false, false) catch {};
  }`;
  expect(executeProgram('zig', source)).toMatchObject({ kind: 'executed', stderr: '6' });
});

test.each([
  ['test "task" { suspend { _ = misspelled; } }', 'misspelled'],
  ['fn task() void { suspend { const unused: u8 = 7; } }', 'unused'],
  ['test "task" { const frame: anyframe->Misspelled = undefined; _ = frame; }', 'Misspelled'],
])('checks names and local uses inside dormant async syntax (%s)', (declaration, name) => {
  const source = `${declaration}\npub fn main() void {}`;
  expect(executeProgram('zig', source)).toMatchObject({
    kind: 'compileError',
    diagnostics: [{ message: expect.stringContaining(name) }],
  });
});

test('compile-time stores preserve runtime address and operand effects in order', () => {
  const source = `const std = @import("std");
  pub fn main() void {
    comptime var a: [2]u8 = .{2, 0};
    var n: u8 = 0;
    const p: [*]u8 = &a;
    (p + blk: { n = n * 10 + 1; break :blk 0; })[0] += blk: { n = n * 10 + 2; break :blk 5; };
    const past = a[blk: { n = n * 10 + 3; break :blk 0; }];
    a[0] = 9;
    const len = a[(blk: { n += 1; break :blk 0; })..2].len;
    std.debug.print("{d}/{d}/{d}/{d}", .{past, a[0], n, len});
  }`;
  expect(executeProgram('zig', source)).toMatchObject({ kind: 'executed', stderr: '7/9/124/2' });
});

test('pointers into a comptime var read its value where they stand and store as the variable does', () => {
  const program = `const std = @import("std");
const S = struct { a: i32, b: [3]u8 };
pub fn main() void {
    comptime var s: S = .{ .a = 1, .b = .{ 1, 2, 3 } };
    const p = &s;
    const x = p.a;
    p.a += 10;
    const q = &s.b;
    q[1] = 9;
    p.b[0] += 4;
    const sl = s.b[0..2];
    comptime var a: i32 = 0;
    var y: i32 = 0;
    y, a = .{ 7, 8 };
    std.debug.print("{d} {d} {d} {d} {d} {d} {d}\\n", .{ x, p.a, s.a, sl[0], sl[1], a, y });
}`;
  expect(executeProgram('zig', program)).toMatchObject({ stderr: '1 11 11 5 9 8 7\n' });
  const runtimeArgument = `fn f(p: *i32) void {
    p.* += 1;
}
pub fn main() void {
    comptime var c: i32 = 1;
    f(&c);
}`;
  const runtimeStore = `pub fn main() void {
    comptime var c: i32 = 1;
    const p = &c;
    var r: i32 = 0;
    r += 1;
    if (r > 0) p.* = 3;
}`;
  expect(rows(runtimeArgument)).toEqual([5]);
  expect(rows(runtimeStore)).toEqual([5]);
});

test.each([
  ['comptime var array: [2]u32 = .{ 4, 5 }; comptime var items: []u32 = array[0..];', { kind: 'compileError' }],
  ['comptime var items: []const u32 = &.{ 4, 5 };', { kind: 'executed', stderr: '45' }],
])('reslicing a comptime slice keeps the ownership of its backing storage (%s)', (declarations, expected) => {
  const program = `const std = @import("std");
pub fn main() void {
    ${declarations}
    items = items[0..];
    for (items) |item| std.debug.print("{d}", .{item});
}`;
  expect(executeProgram('zig', program)).toMatchObject(expected);
});

test('inline for reads each value of a mutable comptime slice when its iteration is analyzed', () => {
  const program = `const std = @import("std");
pub fn main() void {
    comptime var data: [2]u8 = .{ 4, 5 };
    comptime var view: []u8 = &data;
    view = view[0..];
    inline for (view, 0..) |value, index| {
        if (index == 0) data[1] = 9;
        std.debug.print("{}", .{value});
    }
}`;
  expect(executeProgram('zig', program)).toMatchObject({ kind: 'executed', stderr: '49' });
});

test('a nested comptime pointer cannot escape to a runtime argument', () => {
  const program = `const Box = struct { items: [1]*i32 };
noinline fn read(box: Box) i32 { return box.items[0].*; }
pub fn main() void {
    comptime var n: i32 = 1;
    const box: Box = .{ .items = .{ &n } };
    _ = read(box);
}`;
  expect(executeProgram('zig', program)).toMatchObject({
    kind: 'compileError',
    diagnostics: [{ row: 5, message: expect.stringContaining('comptime var') }],
  });
});

test('standard input and files are read through std.Io.Reader into the reader buffer', () => {
  const program = `const std = @import("std");
pub fn main(init: std.process.Init) !void {
    const io = init.io;
    var buf: [8]u8 = undefined;
    var r = std.Io.File.stdin().reader(io, &buf);
    const in = &r.interface;
    var sum: i64 = 0;
    while (in.takeDelimiter('\\n')) |line| {
        sum += try std.fmt.parseInt(i64, line orelse break, 10);
    } else |err| std.debug.print("{s} {}\\n", .{ @errorName(err), sum });
    const cwd = std.Io.Dir.cwd();
    try cwd.writeFile(io, .{ .sub_path = "sum.txt", .data = "total" });
    const file = try cwd.createFile(io, "out/sum.txt", .{});
    defer file.close(io);
}`;
  expect(executeProgram('zig', program, { stdin: '10\n20\n123456789\n' })).toMatchObject({
    stderr: 'StreamTooLong 30\n',
    uncaughtException: 'error: FileNotFound',
    finalFiles: { 'sum.txt': 'total' },
  });
});

test('Zig streaming file I/O shares a byte offset and positional I/O keeps its own', () => {
  const program = `const std = @import("std");
pub fn main(init: std.process.Init) !void {
    const io = init.io;
    const dir = std.Io.Dir.cwd();
    try dir.writeFile(io, .{ .sub_path = "records.txt", .data = "abcdef\\ntwo\\nthird\\n" });
    const file = try dir.openFile(io, "records.txt", .{ .mode = .read_write });
    defer file.close(io);
    try file.writeStreamingAll(io, "日本\\n");
    var positional_buf: [8]u8 = undefined;
    var positional = file.reader(io, &positional_buf);
    std.debug.print("{s}|", .{ (try positional.interface.takeDelimiter('\\n')).? });
    var streaming_buf: [6]u8 = undefined;
    var streaming = file.readerStreaming(io, &streaming_buf);
    std.debug.print("{s}|", .{ (try streaming.interface.takeDelimiter('\\n')).? });
    var write_buf: [8]u8 = undefined;
    var writer = file.writer(io, &write_buf);
    try writer.interface.writeAll("漢");
    try writer.interface.flush();
    try file.writeStreamingAll(io, "XY");
    std.debug.print("{s}\\n", .{ (try streaming.interface.takeDelimiter('\\n')).? });
}`;
  expect(executeProgram('zig', program)).toMatchObject({
    kind: 'executed',
    stderr: '日本|two|thd\n',
    uncaughtException: undefined,
    finalFiles: { 'records.txt': '漢本\ntwo\nthXYd\n' },
  });
});

test('repeated statFile queries reuse the virtual file byte length', () => {
  const source = `const std = @import("std");
pub fn main(init: std.process.Init) !void {
    const cwd = std.Io.Dir.cwd();
    var total: u64 = 0;
    for (0..128) |_| {
        const stat = try cwd.statFile(init.io, "input", .{});
        total += stat.size;
    }
    std.debug.print("{d}", .{total});
}`;
  expect(executeProgram('zig', source, { files: { input: 'a'.repeat(600_000) } })).toMatchObject({
    kind: 'executed',
    stderr: '76800000',
    uncaughtException: undefined,
  });
});

test('a directory reads a whole file into a buffer or an allocation', () => {
  const program = `const std = @import("std");
pub fn main(init: std.process.Init) !void {
    const io = init.io;
    const cwd = std.Io.Dir.cwd();
    var buf: [16]u8 = undefined;
    const text = try cwd.readFile(io, "in.txt", &buf);
    const all = try cwd.readFileAlloc(io, "in.txt", init.gpa, .unlimited);
    defer init.gpa.free(all);
    std.debug.print("{s}|{s}", .{ text, all });
}`;
  expect(executeProgram('zig', program, { files: { 'in.txt': 'hi\n' } })).toMatchObject({
    stderr: 'hi\n|hi\n',
    uncaughtException: undefined,
  });
});

test.each([
  ['expectEqualStrings', '"x", actual', 150_000],
  ['expectEqualSlices', '[]const u8, &.{actual}, &.{"x"}', 50_000],
])('a large std.testing.%s mismatch reaches the output limit', (method, args, inputLength) => {
  const program = `const std = @import("std");
pub fn main(init: std.process.Init) !void {
    const actual = try std.Io.Dir.cwd().readFileAlloc(init.io, "input", init.gpa, .unlimited);
    defer init.gpa.free(actual);
    try std.testing.${method}(${args});
}`;
  expect(executeProgram('zig', program, { files: { input: 'a'.repeat(inputLength) } })).toEqual({
    kind: 'limitExceeded',
    limit: 'output',
  });
});

test('std.testing checks values outside tests and reports a failure as Zig does', () => {
  const program = `const std = @import("std");
const P = struct { x: i32, y: ?u8 };
fn div(a: i32, b: i32) !i32 {
    if (b == 0) return error.DivisionByZero;
    return @divTrunc(a, b);
}
pub fn main() !void {
    try std.testing.expectEqual(P{ .x = 1, .y = 2 }, P{ .x = 1, .y = 2 });
    try std.testing.expectError(error.DivisionByZero, div(1, 0));
    std.debug.print("{any}\\n", .{std.testing.expectError(error.Overflow, div(7, 0))});
    try std.testing.expectEqualSlices(i32, &.{ 1, 2, 3 }, &.{ 1, 5 });
}`;
  expect(executeProgram('zig', program)).toMatchObject({
    stderr: [
      'expected error.Overflow, found error.DivisionByZero',
      'error.TestUnexpectedError',
      'slices differ. first difference occurs at index 1 (0x1)',
      '',
      '============ expected this output: =============  len: 3 (0x3)',
      '',
      '[0]: 1',
      '[1]: 2',
      '[2]: 3',
      '',
      '============= instead found this: ==============  len: 2 (0x2)',
      '',
      '[0]: 1',
      '[1]: 5',
      '',
      '================================================',
      '',
      '',
    ].join('\n'),
    uncaughtException: 'error: TestExpectedEqual',
  });
});

test('a failing slice comparison includes pointer addresses with the element values', () => {
  const program = `const std = @import("std");
pub fn main() !void {
    const expected = [_][]const u8{ "red", "blue" };
    const actual = [_][]const u8{ "red", "green" };
    try std.testing.expectEqualSlices([]const u8, &expected, &actual);
}`;
  const result = executeProgram('zig', program);
  expect(result).toMatchObject({
    kind: 'executed',
    stderr: expect.stringContaining('[0]u8@0: { 114, 101, 100 }\n[1]u8@0: { 98, 108, 117, 101 }'),
    uncaughtException: 'error: TestExpectedEqual',
  });
});

test('bounded views of unbounded pointers validate the effective start against backing storage', () => {
  for (const pointer of ['[*]u8', '[*c]u8']) {
    const program = `const std = @import("std");
fn show(ptr: ${pointer}, adjustment: usize, start: usize) void {
    const view = (ptr - adjustment)[start..start + 1];
    std.debug.print("{}", .{view[0]});
}
pub fn main() void {
    var data = [_]u8{ 10, 20, 30 };
    show(&data, 1, 0);
}`;
    expect(executeProgram('zig', program)).toMatchObject({
      kind: 'executed',
      stderr: '',
      uncaughtException: 'Segmentation fault',
    });
    expect(executeProgram('zig', program.replace('show(&data, 1, 0)', 'show(&data, 1, 1)'))).toMatchObject({
      kind: 'executed',
      stderr: '10',
      uncaughtException: undefined,
    });
  }
});

describe('pointers coerce between sizes as Zig 0.17.1 allows', () => {
  const sources: [name: string, declarations: string, operand: string][] = [
    ['*u8', 'var x: u8 = 65;', '&x'],
    ['*const u8', 'const x: u8 = 65;', '&x'],
    ['*[2:0]u8', 'var a = [_:0]u8{ 65, 66 };', '&a'],
    ['*[2]u8', 'var a = [_]u8{ 65, 66 };', '&a'],
    ['[*]u8', 'var a = [_]u8{ 65, 66 }; const m: [*]u8 = &a;', 'm'],
    ['[*:0]u8', 'var a = [_:0]u8{ 65, 66 }; const m: [*:0]u8 = &a;', 'm'],
    ['[]u8', 'var a = [_]u8{ 65, 66 }; const sl: []u8 = &a;', 'sl'],
    ['[:0]u8', 'var a = [_:0]u8{ 65, 66 }; const sl: [:0]u8 = &a;', 'sl'],
    ['[*c]u8', 'var a = [_]u8{ 65, 66 }; const cp: [*c]u8 = &a;', 'cp'],
    ['?*u8', 'var x: u8 = 65; const o: ?*u8 = &x;', 'o'],
    ['?*[2]u8', 'var a = [_]u8{ 65, 66 }; const o: ?*[2]u8 = &a;', 'o'],
    ['?[*]u8', 'var a = [_]u8{ 65, 66 }; const o: ?[*]u8 = &a;', 'o'],
    ['*const [0]u8', '', '&[_]u8{}'],
  ];
  const targets = [
    '*u8',
    '*const u8',
    '[*]u8',
    '[*:0]u8',
    '[]u8',
    '[:0]u8',
    '[]const u8',
    '[*c]u8',
    '*[2]u8',
    '[*c][2]u8',
    '[*]const u8',
  ];
  // Whether a source converts to each of `targets`, as `zig run` reports.
  const allowed: Record<string, string> = {
    '*u8': '11000001000',
    '*const u8': '01000000000',
    '*[2:0]u8': '00111111111',
    '*[2]u8': '00101011111',
    '[*]u8': '00100001001',
    '[*:0]u8': '00110001001',
    '[]u8': '00001010000',
    '[:0]u8': '00011111000',
    '[*c]u8': '11110001001',
    '?*u8': '00000001000',
    '?*[2]u8': '00000000010',
    '?[*]u8': '00000001000',
    '*const [0]u8': '00101011001',
  };
  test.each(
    sources.flatMap(([name, declarations, operand]) =>
      targets.map((target, index) => ({ name, declarations, operand, target, converts: allowed[name][index] === '1' }))
    )
  )('$name to $target', ({ declarations, operand, target, converts }) => {
    const program = `const std = @import("std");
pub fn main() void {
    ${declarations}
    const y: ${target} = ${operand};
    std.debug.print("{s}", .{@typeName(@TypeOf(y))});
}`;
    expect(executeProgram('zig', program)).toMatchObject(
      converts ? { kind: 'executed', stderr: target } : { kind: 'compileError' }
    );
  });
});

test.each([
  ['const a = [_]u8{1} ** 3; _ = a;', '演算子 ** はありません'],
  ['const a = [_]u8{1} ** comptime f(); _ = a;', '演算子 ** はありません'],
  ['errdefer |err| std.debug.print("{}", .{err});', 'errdefer の後には'],
])('names the syntax that Zig 0.17 removed: %s', (statement, message) => {
  const program = `const std = @import("std");\npub fn main() !void {\n    ${statement}\n}`;
  expect(executeProgram('zig', program)).toMatchObject({
    kind: 'compileError',
    diagnostics: [{ row: 2, message: expect.stringContaining(message) }],
  });
});

test('Zig reports a missing return type at the function signature', () => {
  const source = `const std = @import("std");
pub fn main() {
    std.debug.print("hi", .{});
}
`;
  for (const suffix of [
    '',
    'fn f() void { const x = ; }',
    'const limit: i32 = 5\nconst other: i32 = 3;',
    'comptime { const x = ; }',
    'test "x" { try std.testing.expect(true) }',
  ]) {
    expect(executeProgram('zig', source + suffix)).toMatchObject({
      kind: 'compileError',
      diagnostics: [{ row: 1, message: expect.stringContaining('戻り値の型') }],
    });
  }
});

test('Zig recognizes a missing method return type inside a container', () => {
  const source = `const P = struct {
    x: i32,
    fn sum(self: P) {
        return self.x;
    }
};
pub fn main() void {}`;
  expect(executeProgram('zig', source)).toMatchObject({
    kind: 'compileError',
    diagnostics: [{ row: 2, message: expect.stringContaining('戻り値の型') }],
  });
});

test.each([
  ['fn f() void {}\nif (true) {\n    _ = 1;\n}\npub fn main() void {}', 1],
  ['fn f() void {}\nwhile (true) {\n    break;\n}\nstd.debug.print("done", .{});\n}', 1],
  ['const n = 1; {\nconst P = struct { x: i32 };\npub fn main() void {}', 0],
  ['const n = 1; {\nfn f() void {}\npub fn main() void {}', 0],
  ['const P = struct {\n    x: i32, {\n    y: i32,\n};\npub fn main() void {}', 1],
] as const)('Zig points to a misplaced statement or block in a container in %s', (source, row) => {
  expect(executeProgram('zig', source)).toMatchObject({ kind: 'compileError', diagnostics: [{ row }] });
});
