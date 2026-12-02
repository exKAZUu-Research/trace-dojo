import { afterAll, beforeAll, expect, test, vi } from 'vitest';

import { LIMITS } from '../../src/interpreter/limits';
import { executeProgram, traceProgram } from '../../src/interpreter/program';

// The programs here stop at limits of their own or finish, which the real-time limit, or a test timeout shorter than
// it, would preempt on a busy machine.
const { maxMilliseconds } = LIMITS;
const RELAXED_MILLISECONDS = 60_000;
vi.setConfig({ testTimeout: RELAXED_MILLISECONDS });
beforeAll(() => {
  LIMITS.maxMilliseconds = RELAXED_MILLISECONDS;
});
afterAll(() => {
  LIMITS.maxMilliseconds = maxMilliseconds;
});

const CLONED_TURTLE = `struct Owner(Turtle);
impl Clone for Owner {
    fn clone(&self) -> Self {
        let t = Turtle::new(2, 2);
        let _free = t.can_move_forward();
        Owner(t)
    }
}`;

const rustMain = (body: string, items = ''): string => `${items ? `${items}\n` : ''}fn main() {
${body}
}
`;

test('a program that draws reports its final board and the turtles still owned', () => {
  const execution = executeProgram(
    'rust',
    rustMain(
      `    let mut keep = Turtle::new(1, 1, "G");
    draw();
    keep.右を向く();
    keep.forward();`,
      `fn draw() {
    let mut temporary = Turtle::new(4, 4, "Y");
    temporary.turn_left();
    temporary.前に進む();
}`
    )
  );
  expect(execution).toEqual({
    kind: 'executed',
    finalBoard: ['.......', '.GG....', '.......', '.......', '...YY..', '.......', '.......'].join('\n'),
    finalTurtles: [{ x: 2, y: 1, color: 'G', dir: 'E' }],
    uncaughtException: undefined,
    stdout: '',
    stderr: '',
    finalFiles: {},
  });
});

// The expected texts are what rustc 1.99.1 (edition 2024) prints for the same program.
test('values print as rustc prints them', () => {
  const program = rustMain(String.raw`    println!("[{:.2}] [{:.2}] [{:.0}] [{:.0}]", 0.125, 0.135, 2.5, 3.5);
    println!("{} {:?} {:?} {:?} {}", -0.0f64, 1e15, 1e16, 1e-5, 1e21);
    println!("{:?} {:?} {:?}", (-0.5f64).round_ties_even(), (-0.5f32).round_ties_even(), 0.5f64.round_ties_even());
    println!("{} {} {} {}", 2.0_f64.powi(i32::MIN), 0.5_f32.powi(i32::MIN), (-1.0_f64).powi(i32::MIN), (-0.0_f32).powi(i32::MIN));
    let positive = f64::NAN;
    let negative = positive.copysign(-1.0);
    let negative32 = f32::NAN.copysign(-1.0);
    println!("{} {} {} {}", positive.is_sign_positive(), negative.is_sign_negative(), 1.0_f64.copysign(negative), 1.0_f32.copysign(negative32));
    println!("{} {} {}", negative32.is_sign_negative(), negative32.copysign(1.0).is_sign_positive(), (-0.0_f64).is_sign_negative());
    let parsed = "-NaN".parse::<f64>().unwrap();
    let parsed32 = "-nAn".parse::<f32>().unwrap();
    println!("{} {} {} {}", parsed.is_sign_negative(), 1.0_f64.copysign(parsed), parsed32.is_sign_negative(), 1.0_f32.copysign(parsed32));
    println!("{:?} {} {}", 0.1f32 + 0.2f32, 0.1 + 0.2, 123456789.0f32);
    println!("[{:>6}] [{:<4}] [{:^7}] [{:05}] [{:+}] [{:#x}] [{:#010b}] [{:e}]", 42, 7, "ab", -42, 5, 255, 5, 1234.5);
    println!("{:?} {:5?} {:?}", (1, "a", 'c', Some(2.5)), Some(1), "q\"\n");
    #[derive(Debug)]
    struct P { x: i32, v: Vec<f64> }
    println!("{:#?}", P { x: 1, v: vec![1.0] });`);
  expect(executeProgram('rust', program)).toMatchObject({
    kind: 'executed',
    stdout: `[0.12] [0.14] [2] [4]
-0 1000000000000000.0 1e16 1e-5 1000000000000000000000
-0.0 -0.0 0.0
0 inf 1 inf
true true -1 -1
true true true
true -1 true -1
0.3 0.30000000000000004 123456790
[    42] [7   ] [  ab   ] [-0042] [+5] [0xff] [0b00000101] [1.2345e3]
(1, "a", 'c', Some(2.5)) Some(    1) "q\\"\\n"
P {
    x: 1,
    v: [
        1.0,
    ],
}
`,
  });
});

test.each([
  {
    name: 'integer overflow in a debug build',
    body: '    let mut x: u8 = 250;\n    for _ in 0..10 { x += 1; }',
    message: 'panicked at src/main.rs:3:22:\nattempt to add with overflow',
  },
  {
    name: "a Vec's index, reported at its bracket",
    body: '    let v = vec![1, 2, 3];\n    let i = v.len() + 1;\n    println!("{}", v[i]);',
    message: 'panicked at src/main.rs:4:21:\nindex out of bounds: the len is 3 but the index is 4',
  },
  {
    name: 'unwrap of an Err, reported at the method',
    body: '    let n: i32 = "4x".parse().unwrap();',
    message:
      'panicked at src/main.rs:2:31:\ncalled `Result::unwrap()` on an `Err` value: ParseIntError { kind: InvalidDigit }',
  },
  {
    name: 'a string sliced inside a character',
    body: '    let s = String::from("héllo");\n    let t = &s[..2];',
    message:
      "panicked at src/main.rs:3:15:\nend byte index 2 is not a char boundary; it is inside 'é' (bytes 1..3 of string)",
  },
  {
    name: 'overflow on a borrowed variable, which rustc does not propagate before running',
    body: '    let x: u8 = 255;\n    let y = x + 1;\n    println!("{} {}", x, y);',
    message: 'panicked at src/main.rs:3:13:\nattempt to add with overflow',
  },
])('panics end the program as rustc reports them: $name', ({ body, message }) => {
  const execution = executeProgram('rust', rustMain(body));
  expect(execution).toMatchObject({ kind: 'executed' });
  expect(execution.kind === 'executed' && execution.uncaughtException).toBe(
    `thread 'main' (1) ${message}\nnote: run with \`RUST_BACKTRACE=1\` environment variable to display a backtrace`
  );
});

test('panics in grouped arithmetic point to the outer parenthesis', () => {
  const program = rustMain(
    `    let n = identity(i32::MAX);
    let _ = ((n + 1));`,
    'fn identity(n: i32) -> i32 { n }'
  );
  expect(executeProgram('rust', program)).toMatchObject({
    kind: 'executed',
    uncaughtException: expect.stringContaining('src/main.rs:4:13:\nattempt to add with overflow'),
  });
});

test.each([
  ['panic!("example")', 'example'],
  ['if true { todo!() } else { unreachable!() }', 'not yet implemented'],
  ['std::process::exit(0)', undefined],
  ['return', undefined],
])('an unused binding initialized by %s keeps the diverging behavior', (initializer, message) => {
  expect(executeProgram('rust', rustMain(`    let unused = ${initializer};`))).toMatchObject({
    kind: 'executed',
    uncaughtException: message === undefined ? undefined : expect.stringContaining(`\n${message}\n`),
  });
});

test('main returning an Err reports it with Debug', () => {
  const program = `fn main() -> Result<(), String> {
    println!("start");
    Err(String::from("empty"))
}`;
  expect(executeProgram('rust', program)).toMatchObject({
    kind: 'executed',
    stdout: 'start\n',
    uncaughtException: 'Error: "empty"',
  });
});

test('main keeps error-owned turtles alive until Debug finishes', () => {
  const program = `use std::fmt;
struct E { a: Turtle, blockers: Vec<Turtle> }
impl fmt::Debug for E {
    fn fmt(&self, f: &mut fmt::Formatter) -> fmt::Result {
        write!(f, "{}", self.a.can_move_forward())
    }
}
fn main() -> Result<(), E> {
    let a = Turtle::new(0, 0);
    let b = Turtle::new(0, 1);
    println!("{}", a.can_move_forward());
    return Err(E { a, blockers: vec![b] });
}`;
  expect(executeProgram('rust', program)).toMatchObject({
    kind: 'executed',
    finalTurtles: [],
    stdout: 'false\n',
    uncaughtException: 'Error: false',
  });
});

test.each([
  'fn main() -> i32 { 0 }',
  'fn main() -> Result<i32, String> { Ok(0) }',
  'struct Error; fn main() -> Result<(), Error> { Err(Error) }',
])('Rust rejects a main return type without Termination: %s', (program) => {
  expect(executeProgram('rust', program)).toMatchObject({
    kind: 'compileError',
    diagnostics: [expect.objectContaining({ message: expect.stringContaining('Termination') })],
  });
});

test('Rust reports an error nested in a successful main Result', () => {
  const program = 'fn main() -> Result<Result<(), String>, String> { Ok(Err(String::from("nested"))) }';
  expect(executeProgram('rust', program)).toMatchObject({
    kind: 'executed',
    uncaughtException: 'Error: "nested"',
  });
});

test('programs that learners commonly write run as rustc runs them', () => {
  const program = `use std::collections::HashMap;
#[derive(Debug)]
struct User { name: String, email: String }
fn add(out: &mut Vec<i32>, x: i32) { out.push(x); }
fn twice(out: &mut Vec<i32>) { add(out, 1); add(out, 2); }
fn main() {
    let (_, b) = (1, 2);
    if let Some(_) = Some(b) { println!("some"); }
    let s = String::from("A");
    println!("{} {}", s == "A", "B" != s);
    let mut v = Vec::new();
    twice(&mut v);
    for (x, _) in v.iter_mut().zip(0..) { *x *= 10; }
    let mut m = Some(3);
    if let Some(x) = &mut m { *x += 1; }
    let u1 = User { name: String::from("a"), email: String::from("e") };
    let u2 = User { name: String::from("b"), ..u1 };
    let mut freq: HashMap<String, i32> = HashMap::new();
    for w in "x y x".split(' ') { *freq.entry(w.to_string()).or_insert(0) += 1; }
    let mut pairs: Vec<_> = freq.iter().collect();
    pairs.sort_by(|a, b| b.1.cmp(a.1));
    let mut c = "rust".chars();
    let first = c.next().unwrap().to_uppercase().collect::<String>() + c.as_str();
    println!("{:?} {:?} {} {:?} {:?} {} {:?}", v, m, u1.name, u2, pairs, first, "ab".rfind(""));
}`;
  expect(executeProgram('rust', program)).toMatchObject({
    kind: 'executed',
    stdout: `some
true true
[10, 20] Some(4) a User { name: "b", email: "e" } [("x", 2), ("y", 1)] Rust Some(2)
`,
    uncaughtException: undefined,
  });
});

test('failed patterns leave owned values available to later matches and let-else blocks', () => {
  const program = `struct Item { name: String, code: i32 }

fn take(item: Item) {
    let Item { name, code: 0 } = item else {
        println!("kept {}", item.name);
        return;
    };
    println!("matched {}", name);
}

fn main() {
    let pair = (String::from("tuple"), 1);
    match pair {
        (value, 0) => println!("first {}", value),
        (value, _) => println!("second {}", value),
    }
    let pair = (String::from("alternative"), 1);
    match pair {
        (value, 0) | (value, 1) => println!("matched {}", value),
        _ => (),
    }
    take(Item { name: String::from("struct"), code: 1 });
}`;
  expect(executeProgram('rust', program)).toMatchObject({
    kind: 'executed',
    stdout: 'second tuple\nmatched alternative\nkept struct\n',
    uncaughtException: undefined,
  });
});

test('composite collection keys preserve delimiters within strings', () => {
  const program = rustMain(
    `    let first = ("a,sb", "c");
    let second = ("a", "b,sc");
    let mut map = HashMap::new();
    map.insert(first, 1);
    map.insert(second, 2);
    println!("{} {:?}", map.len(), map.get(&first));
    println!("{:?} {:?}", map.remove(&first), map.get(&second));

    let mut set = BTreeSet::new();
    set.insert(vec!["a,sb".to_string(), "c".to_string()]);
    set.insert(vec!["a".to_string(), "b,sc".to_string()]);
    println!("{}", set.len());`,
    'use std::collections::{BTreeSet, HashMap};'
  );
  expect(executeProgram('rust', program)).toMatchObject({
    kind: 'executed',
    stdout: '2 Some(1)\nSome(1) Some(2)\n2\n',
    uncaughtException: undefined,
  });
});

test('closures, map keys, slices, and Debug builders run as rustc runs them', () => {
  const program = `use std::collections::HashMap;
use std::fmt;
struct P { x: i32 }
impl fmt::Debug for P {
    fn fmt(&self, f: &mut fmt::Formatter) -> fmt::Result {
        f.debug_struct("P").field("x", &self.x).finish()
    }
}
fn main() {
    let name = String::from("n");
    let take = move || name + "!";
    println!("{}", take());
    let mut m: HashMap<&str, i32> = HashMap::new();
    m.insert("a", 1);
    let keys: Vec<&&str> = m.keys().collect();
    println!("{}", m[*keys[0]]);
    let v = vec![1, 2, 3];
    println!("{:?} {:?} {}", v.get(1..), v.get(9), [0; 2 + 1].len());
    let total: Result<Vec<i32>, String> = vec!["1", "x", "y"].iter().map(|s| s.parse::<i32>().map_err(|e| e.to_string())).collect();
    println!("{:?} {:#?}", total, vec![P { x: 1 }]);
}`;
  expect(executeProgram('rust', program)).toMatchObject({
    kind: 'executed',
    stdout: `n!
1
Some([2, 3]) None 3
Err("invalid digit found in string") [
    P {
        x: 1,
    },
]
`,
    uncaughtException: undefined,
  });
});

test('Debug builders stream punctuation and indentation around learner callbacks', () => {
  const program = `use std::fmt;
struct V;
impl fmt::Debug for V {
    fn fmt(&self, f: &mut fmt::Formatter) -> fmt::Result {
        print!("<side>");
        f.write_str("V\\n")?;
        print!("<next>");
        f.write_str("end")
    }
}
struct X;
impl fmt::Debug for X {
    fn fmt(&self, f: &mut fmt::Formatter) -> fmt::Result {
        f.debug_struct("X").field("t", &(V,)).finish_non_exhaustive()
    }
}
fn main() {
    println!("before {:?} after", X);
    println!("pretty {:#?} end", [X]);
}`;
  expect(executeProgram('rust', program)).toMatchObject({
    kind: 'executed',
    stdout: `before X { t: (<side>V
<next>end,), .. } after
pretty [
    X {
        t: (
<side>            V
<next>            end,
        ),
        ..
    },
] end
`,
    uncaughtException: undefined,
  });
});

test('a Debug builder keeps the partial output and consumes remaining entries after a formatting error', () => {
  const program = `use std::fmt;
struct Fails;
impl fmt::Debug for Fails {
    fn fmt(&self, f: &mut fmt::Formatter) -> fmt::Result {
        f.write_str("partial")?;
        Err(fmt::Error)
    }
}
struct Recovers;
impl fmt::Debug for Recovers {
    fn fmt(&self, f: &mut fmt::Formatter) -> fmt::Result {
        let values = (0..3).map(|x| { print!("<{}>", x); Fails });
        let result = f.debug_list().entries(values).finish();
        if result.is_err() { f.write_str(" recovered")?; }
        Ok(())
    }
}
fn main() {
    println!("{:?}", Recovers);
    println!("{:#?}", Recovers);
}`;
  expect(executeProgram('rust', program)).toMatchObject({
    kind: 'executed',
    stdout: '[<0>partial<1><2> recovered\n[<0>\n    partial<1><2> recovered\n',
    uncaughtException: undefined,
  });
});

test('mutable Option helpers and Vec resizing preserve callback mutations and order', () => {
  const program = rustMain(`    let mut head = Some(Box::new(1));
    if let Some(node) = head.as_deref_mut() { *node += 1; }
    let mut values = Some(vec![1, 2]);
    if let Some(slice) = values.as_deref_mut() { slice[1] += 8; }
    println!("{:?} {:?}", head, values);
    let mut value = Some(3);
    let kept = value.take_if(|x| { *x += 2; false });
    println!("{:?} {:?}", kept, value);
    let taken = value.take_if(|x| { *x *= 2; true });
    println!("{:?} {:?}", taken, value);
    let skipped = value.take_if(|_| panic!("empty"));
    println!("{:?} {:?} {:?}", skipped, Some((1, "a")).unzip(), None::<(i32, char)>.unzip());
    let mut seq = vec![1];
    let mut count = 1;
    seq.resize_with(4, || { count += 1; count });
    seq.resize_with(2, || panic!("truncate"));
    println!("{:?} {}", seq, count);`);
  expect(executeProgram('rust', program)).toMatchObject({
    kind: 'executed',
    stdout: `Some(2) Some([1, 10])
None Some(5)
Some(10) None
None (Some(1), Some("a")) (None, None)
[1, 2] 4
`,
    uncaughtException: undefined,
  });
});

test('trim_matches tests each character only once as its two searches meet', () => {
  const program = rustMain(`    let mut examined = String::new();
    let trimmed = "xxaあxx".trim_matches(|c| { examined.push(c); c == 'x' });
    println!("{:?} {:?}", trimmed, examined);
    let mut calls = 0;
    let kept = "xxaxx".trim_matches(|c| { if c == 'a' { calls += 1; calls > 1 } else { true } });
    println!("{:?} {}", kept, calls);`);
  expect(executeProgram('rust', program)).toMatchObject({
    kind: 'executed',
    stdout: '"aあ" "xxaxxあ"\n"a" 1\n',
    uncaughtException: undefined,
  });
});

test('borrowed Option and Result iteration preserves and can update their owners', () => {
  const program = rustMain(`    let mut option = Some(String::from("a"));
    let mut borrowed = (&option).into_iter();
    println!("{:?} {:?}", borrowed.next(), borrowed);
    (&mut option).into_iter().next().unwrap().push('b');
    let mut result: Result<String, ()> = Ok(String::from("c"));
    println!("{:?}", (&result).into_iter().next());
    (&mut result).into_iter().next().unwrap().push('d');
    println!("{:?} {:?}", option, result);`);
  expect(executeProgram('rust', program)).toMatchObject({
    kind: 'executed',
    stdout: 'Some("a") Iter { inner: Item { opt: None } }\nSome("c")\nSome("ab") Ok("cd")\n',
    uncaughtException: undefined,
  });
});

test('VecDeque iterator conversions keep both ring slices and support mutable yields', () => {
  const program = rustMain(
    `    let mut deque = VecDeque::with_capacity(4);
    deque.extend([1, 2, 3, 4]);
    deque.pop_front();
    deque.push_back(5);
    let mut iter = (&deque).into_iter();
    println!("{:?} {:?}", iter.next_back(), iter);
    let mut iter = (&mut deque).into_iter();
    *iter.next().unwrap() = 20;
    println!("{:?}", iter);
    let mut owned = deque.into_iter();
    println!("{:?}", owned);
    println!("{:?} {:?}", owned.next(), owned);`,
    'use std::collections::VecDeque;'
  );
  expect(executeProgram('rust', program)).toMatchObject({
    kind: 'executed',
    stdout: `Some(5) Iter([2, 3, 4], [])
IterMut([3, 4], [5])
IntoIter([20, 3, 4, 5])
Some(20) IntoIter([3, 4, 5])
`,
    uncaughtException: undefined,
  });
});

test('iterator Debug streams wrapper syntax before an element prints', () => {
  const program = `use std::{collections::VecDeque, fmt};
struct X;
impl fmt::Debug for X {
    fn fmt(&self, f: &mut fmt::Formatter) -> fmt::Result {
        print!("<side>");
        f.write_str("X")
    }
}
fn main() {
    let a = [X];
    let d = VecDeque::from([X]);
    println!("before {:?} after", a.iter().enumerate());
    println!("before {:?} after", (&d).into_iter());
    println!("before {:#?} after", a.iter().peekable());
}`;
  expect(executeProgram('rust', program)).toMatchObject({
    kind: 'executed',
    stdout: `before Enumerate { iter: Iter([<side>X]), count: 0 } after
before Iter([<side>X], []) after
before Peekable {
    iter: Iter(
        [
<side>            X,
        ],
    ),
    peeked: None,
} after
`,
    uncaughtException: undefined,
  });
});

test('Turtle callbacks can read scalar storage from a mixed aggregate', () => {
  const program = rustMain(
    `    let array = [1; 30000];
    let state = State { observer: Turtle::new(0, 0), values: vec![2; 30000], array };
    let blocker = Turtle::new(0, 1);
    let mut iter = (0..30000).map(|i| {
        if state.observer.can_move_forward() { 0 } else { state.values[i] + state.array[i] }
    });
    let mut total = 0;
    while let Some(n) = iter.next() { total += n; }
    println!("{}", total);
    drop(blocker);`,
    'struct State { observer: Turtle, values: Vec<i32>, array: [i32; 30000] }'
  );
  expect(executeProgram('rust', program)).toMatchObject({
    kind: 'executed',
    stdout: '90000\n',
    uncaughtException: undefined,
  });
});

test('collection callbacks see turtle owners until the collection drops them', () => {
  const program = rustMain(
    `    let observer = Turtle::new(0, 0);
    let mut keys = vec![1, 2];
    keys.dedup_by_key(|n| {
        if *n == 1 { println!("{}", observer.can_move_forward()); }
        Key(if *n == 2 { Turtle::new(0, 1) } else { Turtle::new(3, 3) })
    });
    let mut vec = vec![Turtle::new(2, 2), Turtle::new(0, 1), Turtle::new(3, 3)];
    let mut index = 0;
    vec.dedup_by(|_, _| {
        index += 1;
        if index == 2 { println!("{}", observer.can_move_forward()); }
        index == 1
    });
    let mut deque = VecDeque::from([Turtle::new(2, 2), Turtle::new(0, 1), Turtle::new(3, 3)]);
    let mut index = 0;
    deque.retain_mut(|_| {
        index += 1;
        if index == 3 { println!("{}", observer.can_move_forward()); }
        index != 2
    });
    println!("{}", observer.can_move_forward());`,
    `use std::collections::VecDeque;
struct Key(Turtle);
impl PartialEq for Key { fn eq(&self, _: &Self) -> bool { false } }`
  );
  expect(executeProgram('rust', program)).toMatchObject({
    kind: 'executed',
    stdout: 'false\ntrue\nfalse\ntrue\n',
    uncaughtException: undefined,
  });
});

test('Rust UTF-8 conversions and string operations preserve U+FEFF', () => {
  const program = String.raw`fn main() {
    let strict = String::from_utf8(vec![239, 187, 191, 65]).unwrap();
    let lossy = String::from_utf8(vec![239, 187, 191, 255]).unwrap_err().into_utf8_lossy();
    let mut head = String::from("\u{feff}A");
    head.truncate(3);
    println!("{} {} {}", strict.len(), lossy.len(), head.len());
    println!("{} {}", &strict[..3] == "\u{feff}", "\u{feff},B".split(',').next().unwrap() == "\u{feff}");
}`;
  expect(executeProgram('rust', program)).toMatchObject({
    kind: 'executed',
    stdout: '4 6 3\ntrue true\n',
    uncaughtException: undefined,
  });
});

test('reverse string searches select the rightmost match and visit predicates from the right', () => {
  const program = `fn main() {
    println!("{:?} {:?}", "ababa".rsplit_once("aba"), "aaaa".rsplit_once("aaa"));
    println!("{:?}", "📚".rsplit_once(""));
    let split = "a界b".rsplit_once(|c| { print!("{}", c); c == '界' });
    println!(" {:?}", split);
    let index = "a界b".rfind(|c| { print!("{}", c); c == '界' });
    println!(" {:?}", index);
}`;
  expect(executeProgram('rust', program)).toMatchObject({
    kind: 'executed',
    stdout: 'Some(("ab", "")) Some(("a", ""))\nSome(("📚", ""))\nb界 Some(("a", "b"))\nb界 Some(1)\n',
    uncaughtException: undefined,
  });
});

test('Rust Unicode whitespace preserves U+FEFF and recognizes U+0085', () => {
  const program = String.raw`fn main() {
    let text = "\u{85}\u{feff}a\u{feff}b\u{a0}";
    println!("{} {}", '\u{85}'.is_whitespace(), '\u{feff}'.is_whitespace());
    println!("{} {}", text.trim() == "\u{feff}a\u{feff}b", text.split_whitespace().count());
    println!("{}", "a\u{85}b".split_whitespace().count());
}`;
  expect(executeProgram('rust', program)).toMatchObject({
    kind: 'executed',
    stdout: 'true false\ntrue 1\n2\n',
    uncaughtException: undefined,
  });
});

test('Rust slice indexing evaluates the container before the bounds', () => {
  const program = `fn numbers() -> Vec<i32> { println!("numbers"); vec![1, 2, 3] }
fn text() -> String { println!("text"); String::from("abc") }
fn bound() -> usize { println!("bound"); 1 }

fn main() {
    println!("{:?}", &numbers()[bound()..]);
    println!("{}", &text()[..bound()]);
}`;
  expect(executeProgram('rust', program)).toMatchObject({
    kind: 'executed',
    stdout: 'numbers\nbound\n[2, 3]\ntext\nbound\na\n',
    uncaughtException: undefined,
  });
});

test('an overloaded compound assignment evaluates the receiver before moving its argument', () => {
  const program = rustMain(
    '    let text = String::from("a"); let mut v = [Count(0), Count(0)]; v[text.len()] += text; assert_eq!(v[1].0, 1);',
    `struct Count(usize);
impl std::ops::AddAssign<String> for Count { fn add_assign(&mut self, s: String) { self.0 += s.len(); } }`
  );
  expect(executeProgram('rust', program)).toMatchObject({ kind: 'executed', uncaughtException: undefined });
});

test('chain releases the exhausted end before yielding from the other end', () => {
  const program = rustMain(
    `    let mut forward = std::iter::once(D(1)).take(0).chain(std::iter::once(D(2)));
    let a = forward.next(); println!("forward"); drop(a);
    let mut backward = std::iter::once(D(3)).chain(std::iter::once(D(4)).take(0));
    let b = backward.next_back(); println!("backward"); drop(b);`,
    'struct D(i32); impl Drop for D { fn drop(&mut self) { println!("{}", self.0); } }'
  );
  expect(executeProgram('rust', program)).toMatchObject({
    kind: 'executed',
    stdout: '1\nforward\n2\n4\nbackward\n3\n',
  });
});

test('cycle replaces the current iterator and releases its retained values', () => {
  const program = rustMain(`    let owner = std::rc::Rc::new(1);
    let mut it = std::iter::once(owner.clone()).take(0).cycle();
    assert!(it.next().is_none()); assert!(it.next().is_none());
    assert_eq!(std::rc::Rc::strong_count(&owner), 3);
    drop(it); assert_eq!(std::rc::Rc::strong_count(&owner), 1);`);
  expect(executeProgram('rust', program)).toMatchObject({ kind: 'executed', uncaughtException: undefined });
});

test('scan drops its callback captures before its state', () => {
  const program = rustMain(
    `    let captured = D("callback");
    drop((0..1).scan(D("state"), move |_: &mut D, x| { captured.touch(); Some(x) }));`,
    `struct D(&'static str); impl D { fn touch(&self) {} }
impl Drop for D { fn drop(&mut self) { println!("{}", self.0); } }`
  );
  expect(executeProgram('rust', program)).toMatchObject({ kind: 'executed', stdout: 'callback\nstate\n' });
});

test('Rust constant checks follow compound assignments', () => {
  const program = `fn main() {
    let mut divisor = 0;
    divisor += 1;
    println!("{}", 10 / divisor);

    let values = [1, 2, 3];
    let mut index = 5;
    index -= 3;
    println!("{}", values[index]);

    let mut n: u8 = 250;
    n -= 100;
    println!("{}", n + 10);
}`;
  expect(executeProgram('rust', program)).toMatchObject({
    kind: 'executed',
    stdout: '10\n3\n160\n',
    uncaughtException: undefined,
  });
});

test('assigning a Rust String replaces capacity even when its text is unchanged', () => {
  const program = `fn replace(target: &mut String) { *target = String::new(); }
fn main() {
    let mut empty = String::with_capacity(10);
    empty = String::new();
    let mut text = String::from("abc");
    text.reserve(32);
    text = String::from("abc");
    let mut values = vec![String::with_capacity(20)];
    replace(&mut values[0]);
    println!("{} {} {}", empty.capacity(), text.capacity(), values[0].capacity());
    empty = String::with_capacity(12);
    println!("{}", empty.capacity());
}`;
  expect(executeProgram('rust', program)).toMatchObject({
    kind: 'executed',
    stdout: '0 3 0\n12\n',
    uncaughtException: undefined,
  });
});

test('Rust block items and imports stop shadowing names when their block ends', () => {
  const program = `mod first { pub fn value() -> i32 { 1 } }
mod second { pub fn value() -> i32 { 2 } }
use first::value as imported;

fn number() -> i32 { 10 }
fn main() {
    {
        use second::value as imported;
        fn number() -> i32 { 20 }
        println!("{} {}", number(), imported());
    }
    println!("{} {}", number(), imported());
}`;
  expect(executeProgram('rust', program)).toMatchObject({
    kind: 'executed',
    stdout: '20 2\n10 1\n',
    uncaughtException: undefined,
  });
});

test('Rust constants use their declaration scope and initializer locals', () => {
  const program = `const BASE: i32 = 10;
mod numbers {
    const BASE: i32 = 3;
    pub const LIMIT: i32 = BASE + 1;
    pub struct Number;
    impl Number {
        const FACTOR: i32 = 2;
        pub const TOTAL: i32 = LIMIT * Self::FACTOR;
    }
}

fn main() {
    const LOCAL: i32 = { let addition = 2; BASE + addition };
    {
        const BASE: i32 = 5;
        const NESTED: i32 = BASE + LOCAL;
        println!("{} {} {}", numbers::LIMIT, numbers::Number::TOTAL, NESTED);
    }
    println!("{}", LOCAL);
}`;
  expect(executeProgram('rust', program)).toMatchObject({
    kind: 'executed',
    stdout: '4 8 17\n12\n',
    uncaughtException: undefined,
  });
});

test('Rust byte literals accept the full hexadecimal byte range', () => {
  const program = String.raw`fn main() {
    println!("{} {} {} {}", b'a', b'\n', b'\x80', b'\xFF');
    match b'\xFF' {
        b'\xFF' => println!("matched"),
        _ => (),
    }
}`;
  expect(executeProgram('rust', program)).toMatchObject({
    kind: 'executed',
    stdout: '97 10 128 255\nmatched\n',
    uncaughtException: undefined,
  });
});

test('a Rust PartialOrd implementation can leave its values unordered', () => {
  const program = `use std::cmp::Ordering;
#[derive(PartialEq)]
struct P(i32);
impl PartialOrd for P {
    fn partial_cmp(&self, _other: &Self) -> Option<Ordering> {
        print!("cmp ");
        None
    }
}

fn main() {
    println!("{} {} {} {} {:?}",
        P(1) < P(2), P(1) <= P(2), P(2) > P(1), P(2) >= P(1),
        P(1).partial_cmp(&P(2)));
}`;
  expect(executeProgram('rust', program)).toMatchObject({
    kind: 'executed',
    stdout: 'cmp cmp cmp cmp cmp false false false false None\n',
    uncaughtException: undefined,
  });
});

test('Rust while-let bindings can reborrow each element of a mutable list', () => {
  const program = `struct Node { value: i32, next: Option<Box<Node>> }

fn bump(head: &mut Option<Box<Node>>) {
    let mut cursor = head;
    while let Some(node) = cursor {
        node.value += 1;
        cursor = &mut node.next;
    }
}

fn main() {
    let mut list = Some(Box::new(Node {
        value: 1,
        next: Some(Box::new(Node { value: 2, next: None })),
    }));
    bump(&mut list);
    let node = list.unwrap();
    println!("{} {}", node.value, node.next.unwrap().value);
}`;
  expect(executeProgram('rust', program)).toMatchObject({
    kind: 'executed',
    stdout: '2 3\n',
    uncaughtException: undefined,
  });
});

test.each([
  [`fn main() { let _ = "日本é𐐀🦀́"; dbg!(1); let v = vec![0]; println!("{}", v[5]); }`, '1:31', '1:75'],
  ['fn main() {\n\tlet _ = "日本語"; let v = vec![0]; dbg!(1); println!("{}", v[5]);\n}', '2:34', '2:65'],
])('Rust uses scalar columns for dbg! and display columns for panics: %s', (program, dbg, panic) => {
  expect(executeProgram('rust', program)).toMatchObject({
    kind: 'executed',
    stderr: `[src/main.rs:${dbg}] 1 = 1\n`,
    uncaughtException: expect.stringContaining(`panicked at src/main.rs:${panic}:\n`),
  });
});

test('Rust formatting traits can be imported by alias or anonymously', () => {
  const program = `mod named {
    use std::fmt::Write as FmtWrite;
    pub fn render() -> String {
        let mut s = String::new();
        write!(&mut s, "first").unwrap();
        s
    }
}
mod anonymous {
    use std::fmt::Write as _;
    use std::fmt::Display as _;
    pub fn render() -> String {
        let mut s = String::new();
        writeln!(&mut s, "second").unwrap();
        s
    }
}
fn main() {
    println!("{} {}", named::render(), anonymous::render().trim());
}`;
  expect(executeProgram('rust', program)).toMatchObject({
    kind: 'executed',
    stdout: 'first second\n',
    uncaughtException: undefined,
  });
});

test('Rust owned sequence conversions clone borrowed items and move owned items', () => {
  const program = `fn main() {
    let source = [vec![1]];
    let mut vector = Vec::from(&source);
    let mut boxed: Box<[Vec<i32>]> = Box::from(&source[..]);
    vector[0].push(2);
    boxed[0].push(3);
    println!("{:?} {:?} {:?}", source, vector, boxed);

    struct NonClone(i32);
    let owned = Vec::from([NonClone(4)]);
    println!("{}", owned[0].0);
}`;
  expect(executeProgram('rust', program)).toMatchObject({
    kind: 'executed',
    stdout: '[[1]] [[1, 2]] [[1, 3]]\n4\n',
    uncaughtException: undefined,
  });
});

test.each([
  ['BTreeSet', '    let tree: BTreeSet<i32> = [1, 2].into();', 119, ''],
  [
    'BTreeMap',
    '    let mut tree = BTreeMap::<i32, i32>::new();\n    println!("{}", tree.range(3..1).count());\n    tree.insert(1, 2);\n    tree.remove(&1);',
    121,
    '0\n',
  ],
])('Rust %s validates reversed ranges when its tree has a root', (name, setup, line, stdout) => {
  const program = rustMain(`${setup}\n    println!("{}", tree.range(3..1).count());`, `use std::collections::${name};`);
  expect(executeProgram('rust', program)).toMatchObject({
    kind: 'executed',
    stdout,
    uncaughtException: expect.stringContaining(
      `library/alloc/src/collections/btree/search.rs:${line}:21:\nrange start is greater than range end in ${name}`
    ),
  });
});

test('Rust derives can use manually implemented supertraits with generic bounds', () => {
  const program = `#[derive(Copy)]
struct Number<T>(T);
impl<T: Clone> Clone for Number<T> {
    fn clone(&self) -> Self { Self(self.0.clone()) }
}

fn main() {
    let original = Number(3);
    let copied = original;
    println!("{} {}", original.0, copied.0);
}`;
  expect(executeProgram('rust', program)).toMatchObject({
    kind: 'executed',
    stdout: '3 3\n',
    uncaughtException: undefined,
  });
});

test('overflow in an open-ended Rust range reports the library location', () => {
  const program = rustMain(`    let mut values = (u64::MAX - 1)..;
    println!("{:?}", values.next());
    println!("{:?}", values.next());`);
  expect(executeProgram('rust', program)).toMatchObject({
    kind: 'executed',
    stdout: 'Some(18446744073709551614)\n',
    uncaughtException: expect.stringContaining('library/core/src/iter/range.rs:548:1:\nattempt to add with overflow'),
  });
});

test('Rust keeps evaluated arguments and aggregate values live while evaluating later operands', () => {
  const program = `struct Holder { turtle: Turtle }
impl Holder {
    fn report(self, clear: bool) { println!("{}", clear); }
}
fn report(turtle: Turtle, clear: bool) { println!("{}", clear); }
fn release(turtle: Turtle, observer: &mut Turtle) {
    std::mem::drop(turtle);
    println!("{}", observer.canMoveForward());
}

fn main() {
    let mut observer = Turtle::new(0, 0);
    report(Turtle::new(0, 1), observer.canMoveForward());
    println!("{}", observer.canMoveForward());
    release(Turtle::new(0, 1), &mut observer);
    Holder { turtle: Turtle::new(0, 1) }.report(observer.canMoveForward());
    let pair = (Turtle::new(0, 1), observer.canMoveForward());
    println!("{}", pair.1);
}`;
  expect(executeProgram('rust', program)).toMatchObject({
    kind: 'executed',
    stdout: 'false\ntrue\ntrue\nfalse\nfalse\n',
    uncaughtException: undefined,
  });
});

test('uses Rust comparison traits and callback order in sorting and ordered collections', () => {
  const program = `use std::cmp::Ordering;
use std::collections::{BTreeMap, BTreeSet};

#[derive(Debug, Eq, PartialEq)]
struct P(i32);
impl Clone for P {
    fn clone(&self) -> Self { print!("C{} ", self.0); P(self.0) }
}
impl Ord for P {
    fn cmp(&self, other: &Self) -> Ordering {
        print!("O{}{} ", self.0, other.0);
        self.0.cmp(&other.0)
    }
}
impl PartialOrd for P {
    fn partial_cmp(&self, other: &Self) -> Option<Ordering> {
        print!("P{}{} ", self.0, other.0);
        Some(self.0.cmp(&other.0))
    }
}

fn main() {
    let mut v = vec![P(2), P(1), P(3)];
    v.sort();
    println!("sort {:?}", v);
    println!("sorted {}", v.iter().is_sorted());
    println!("max {:?}", v.iter().max());
    let a = BTreeSet::from([P(1), P(3), P(5)]);
    println!("first {:?}", a);
    let b: BTreeSet<_> = [P(2), P(3), P(6)].into_iter().collect();
    println!("second {:?}", b);
    println!("union {:?}", &a | &b);
    println!("symmetric difference {:?}", &a ^ &b);
    let map: BTreeMap<_, _> = [(P(2), 1), (P(1), 2), (P(2), 3)].into_iter().collect();
    println!("map {:?}", map);
}`;
  expect(executeProgram('rust', program)).toMatchObject({
    kind: 'executed',
    stdout:
      'P12 P32 sort [P(1), P(2), P(3)]\nP12 P23 sorted true\nO12 O23 max Some(P(3))\nP31 P53 first {P(1), P(3), P(5)}\nP32 P63 second {P(2), P(3), P(6)}\nO12 C1 O32 C2 O33 C3 O56 C5 C6 union {P(1), P(2), P(3), P(5), P(6)}\nO12 C1 O32 C2 O33 O56 C5 C6 symmetric difference {P(1), P(2), P(5), P(6)}\nO12 O22 map {P(1): 2, P(2): 3}\n',
    uncaughtException: undefined,
  });
});

test('recognizes boolean and enum constants in exhaustive matches', () => {
  const program = `mod flags {
    const OFF: bool = false;
    pub const YES: bool = !OFF;
}
#[derive(PartialEq, Eq)]
enum Flag { Set(bool), Clear }
const SET: Flag = Flag::Set(flags::YES);
fn main() {
    match flags::YES {
        flags::YES => println!("yes"),
        false => println!("no"),
    }
    match Flag::Set(true) {
        SET => println!("set"),
        Flag::Set(false) => println!("unset"),
        Flag::Clear => println!("clear"),
    }
}`;
  expect(executeProgram('rust', program)).toMatchObject({
    kind: 'executed',
    stdout: 'yes\nset\n',
    uncaughtException: undefined,
  });
});

test('clones closure captures and adapter state independently at the iterator position', () => {
  const program = `fn main() {
    let mut n = 0;
    let mut a = (0..3).map(move |_| { n += 1; n });
    let first = a.next();
    let b = a.clone();
    println!("{:?} {:?} {:?}", first, a.collect::<Vec<_>>(), b.collect::<Vec<_>>());

    let mut m = 0;
    let make = move || { m += 1; Some(m) };
    let a = std::iter::from_fn(make);
    let b = a.clone();
    println!("{:?} {:?}", a.take(2).collect::<Vec<_>>(), b.take(2).collect::<Vec<_>>());

    let mut n = 0;
    let a = (0..3).scan(0, move |state, _| { n += 1; *state += n; Some(*state) });
    let b = a.clone();
    println!("{:?} {:?}", a.collect::<Vec<_>>(), b.collect::<Vec<_>>());
}`;
  expect(executeProgram('rust', program)).toMatchObject({
    kind: 'executed',
    stdout: 'Some(1) [2, 3] [2, 3]\n[1, 2] [1, 2]\n[1, 3, 6] [1, 3, 6]\n',
    uncaughtException: undefined,
  });
});

test('routes Rust Write trait output to the corresponding captured stream', () => {
  const program = String.raw`use std::io::{self, Write};
fn main() -> io::Result<()> {
    print!("prompt> ");
    io::stdout().flush()?;
    let stdout = io::stdout();
    let mut out = stdout.lock();
    writeln!(out, "{}", 42)?;
    out.write_all(&[0xe3, 0x81])?;
    let empty = "";
    print!("{}", empty);
    out.write_all(&[0x82])?;
    assert_eq!(out.write(&[b'!'])?, 1);
    out.write_all(&[b'\n'])?;
    let mut err = io::BufWriter::new(io::stderr());
    err.write_all(&[0xe3, 0x81])?;
    err.flush()?;
    eprint!("{}", empty);
    err.write_all(&[0x82])?;
    writeln!(&mut err, "error: {}", 1)?;
    err.flush()?;
    Ok(())
}`;
  expect(executeProgram('rust', program)).toMatchObject({
    kind: 'executed',
    stdout: 'prompt> 42\nあ!\n',
    uncaughtException: undefined,
    stderr: 'あerror: 1\n',
  });
});

test('preserves String capacity when growing vectors, deques and heaps', () => {
  const program = `use std::collections::{BinaryHeap, VecDeque};

fn main() {
    let mut values = vec![String::with_capacity(20)];
    values.push(String::with_capacity(10));
    values.insert(1, String::with_capacity(15));
    let mut different = String::with_capacity(31);
    different.push_str("text");
    values.push(different);
    println!("{} {} {} {}", values[0].capacity(), values[1].capacity(), values[2].capacity(), values[3].capacity());
    let removed = values.remove(1);
    let mut suffix = vec![String::with_capacity(50)];
    values.append(&mut suffix);
    values.resize(6, String::with_capacity(40));
    println!("{} {} {} {} {}", removed.capacity(), values[1].capacity(), values[3].capacity(), values[4].capacity(), values[5].capacity());

    let mut deque = VecDeque::new();
    deque.push_back(String::with_capacity(25));
    deque.push_front(String::with_capacity(30));
    println!("{} {}", deque[0].capacity(), deque[1].capacity());

    let mut heap = BinaryHeap::new();
    heap.push(String::with_capacity(12));
    let mut top = String::with_capacity(35);
    top.push_str("top");
    heap.push(top);
    println!("{} {}", heap.pop().unwrap().capacity(), heap.pop().unwrap().capacity());
}`;
  expect(executeProgram('rust', program)).toMatchObject({
    kind: 'executed',
    stdout: '20 15 10 31\n15 10 50 0 40\n30 25\n35 12\n',
    uncaughtException: undefined,
  });
});

test('uses partial order for range boundaries and total order for endpoint search', () => {
  const program = `use std::cmp::Ordering;
use std::collections::{BTreeMap, BTreeSet};
#[derive(PartialEq, Eq)]
struct Key(i32);
impl PartialOrd for Key {
    fn partial_cmp(&self, rhs: &Self) -> Option<Ordering> {
        print!("P{}{}", self.0, rhs.0);
        Some(self.0.cmp(&rhs.0))
    }
    fn gt(&self, rhs: &Self) -> bool {
        print!("G{}{}", self.0, rhs.0);
        self.0 > rhs.0
    }
}
impl Ord for Key {
    fn cmp(&self, rhs: &Self) -> Ordering {
        print!("O{}{}", self.0, rhs.0);
        self.0.cmp(&rhs.0)
    }
}
fn main() {
    let map = BTreeMap::from([(Key(1), 1), (Key(2), 2), (Key(3), 3)]);
    println!(" map");
    let tail = map.range(Key(2)..=Key(3)).count();
    println!(" = {}", tail);
    let set = BTreeSet::from([Key(1), Key(2), Key(3)]);
    println!(" set");
    let tail = set.range(Key(2)..Key(3)).count();
    println!(" = {}", tail);
}`;
  expect(executeProgram('rust', program)).toMatchObject({
    kind: 'executed',
    stdout: 'O21O32 map\nG23O21O22O32O33 = 2\nP21P32 set\nG23O21O22O32O33 = 1\n',
    uncaughtException: undefined,
  });
});

test('sorts cached keys with PartialOrd', () => {
  const program = `#[derive(Debug, Clone, PartialEq, Eq)]
struct P(i32, i32);
impl PartialOrd for P {
    fn partial_cmp(&self, other: &Self) -> Option<std::cmp::Ordering> {
        print!("P");
        Some(self.0.cmp(&other.0).then(self.1.cmp(&other.1)))
    }
}
impl Ord for P {
    fn cmp(&self, other: &Self) -> std::cmp::Ordering {
        print!("O");
        self.0.cmp(&other.0).then(self.1.cmp(&other.1))
    }
}
fn main() {
    let mut v = vec![P(3, 0), P(1, 1), P(2, 2), P(1, 0), P(3, 1)];
    v.sort_by_cached_key(|p| p.clone());
    println!(" cached");
    println!("{:?}", v);
}`;
  expect(executeProgram('rust', program)).toMatchObject({
    kind: 'executed',
    stdout: 'PPPPPPP cached\n[P(1, 0), P(1, 1), P(2, 2), P(3, 0), P(3, 1)]\n',
    uncaughtException: undefined,
  });
});

test('cached-key sorting uses the layout and order of an opaque trait key', () => {
  const program = rustMain(
    'run(&Source);',
    `trait Key { fn key(&self, value: i32) -> impl Ord; }
    struct Source;
    impl Key for Source { fn key(&self, value: i32) -> impl Ord { -value } }
    fn run<T: Key>(source: &T) {
        let mut values = vec![2, 1, 3];
        let mut tuples = values.clone();
        values.sort_by_cached_key(|value| source.key(*value));
        tuples.sort_by_cached_key(|value| (source.key(*value), 0u8));
        println!("{:?} {:?}", values, tuples);
    }`
  );
  expect(executeProgram('rust', program)).toMatchObject({ kind: 'executed', stdout: '[3, 2, 1] [3, 2, 1]\n' });
});

test.each([
  { type: 'u8', suffix: '', comparisons: '7:0 14:7 21:14 5:21 21:0 3:7 12:14 10:5 7:0 5:12 ' },
  { type: '[u8; 13]', suffix: '[0]', comparisons: '7:0 14:7 21:14 5:21 7:0 21:14 14:0 21:7 14:7 8:1 ' },
])('cached-key sorting preserves comparison order for a Copy key wrapping $type', ({ type, suffix, comparisons }) => {
  const wrap = (value: string): string => (suffix ? `[${value} as u8; 13]` : `${value} as u8`);
  const program = rustMain(
    'run(&Source);',
    `use std::cmp::Ordering;
    #[derive(Clone, Copy, Eq, PartialEq)]
    struct Logged(${type});
    impl Ord for Logged {
        fn cmp(&self, other: &Self) -> Ordering { self.0.cmp(&other.0) }
    }
    impl PartialOrd for Logged {
        fn partial_cmp(&self, other: &Self) -> Option<Ordering> {
            print!("{}:{} ", self.0${suffix}, other.0${suffix});
            Some(self.cmp(other))
        }
    }
    trait Key { fn key(&self, value: i32) -> impl Ord; }
    struct Source;
    impl Key for Source { fn key(&self, value: i32) -> impl Ord { Logged(${wrap('value')}) } }
    fn run<T: Key>(source: &T) {
        let mut named: Vec<i32> = (0..21).map(|i| (i * 7) % 23).collect();
        let mut opaque = named.clone();
        named.sort_by_cached_key(|value| (Logged(${wrap('*value')}), 0u8));
        println!("=> {:?}", named);
        opaque.sort_by_cached_key(|value| (source.key(*value), 0u8));
        println!("=> {:?}", opaque);
    }`
  );
  const result = executeProgram('rust', program);
  expect(result.kind).toBe('executed');
  if (result.kind !== 'executed') return;
  const [named, opaque] = result.stdout.trimEnd().split('\n');
  expect(named?.startsWith(comparisons)).toBe(true);
  expect(named).toContain('=> [0, ');
  expect(opaque).toBe(named);
});

test('evaluates computed tuple and enum constants for pattern coverage', () => {
  const program = `#[derive(PartialEq, Eq)]
enum Flag { Set(bool), Clear }
const SET: Flag = {
    let flag = if 2 > 1 { Flag::Set(true) } else { Flag::Clear };
    flag
};
const YES: (bool, bool) = if true { (true, false) } else { (false, false) };
struct S { pair: (bool, bool) }
const STRUCT_VALUE: (bool, bool) = {
    let S { pair: (first, second) } = S { pair: (false, true) };
    (first, second)
};
fn main() {
    match Flag::Set(true) {
        SET => println!("set"),
        Flag::Set(false) => println!("unset"),
        Flag::Clear => println!("clear"),
    }
    match (true, false) {
        YES => println!("yes"),
        (true, true) | (false, _) => println!("no"),
    }
    match (false, true) {
        STRUCT_VALUE => println!("struct"),
        (false, false) | (true, _) => println!("no"),
    }
}`;
  expect(executeProgram('rust', program)).toMatchObject({
    kind: 'executed',
    stdout: 'set\nyes\nstruct\n',
    uncaughtException: undefined,
  });
});

test('grows the buffer for format and Display-based String conversion as Rust does', () => {
  const program = `use std::fmt;

#[derive(Debug)]
struct Pair { left: i32, right: bool }
struct Custom;
impl fmt::Display for Custom {
    fn fmt(&self, f: &mut fmt::Formatter<'_>) -> fmt::Result {
        f.write_str("abcdefghijklmnopqrst")?;
        write!(f, "{}", 7)
    }
}
fn main() {
    let text = "x".repeat(26);
    let left = format!("{}{}", text, 1);
    let values = vec![1, 2, 3];
    let list = format!("{:?}", values);
    let pair = Pair { left: 1, right: true };
    let shape = format!("{pair:?}!");
    let float = 1.5f64.to_string();
    let own = Custom.to_string();
    let wide = format!("{:>21}", true);
    let literal = format!("こんにちは");
    let folded = format!("{}", "literal");
    let outside = format!("{} {}", "x".repeat(20), 7);
    println!("{} {} {} {} {} {} {} {} {}", left.capacity(), list.capacity(), shape.capacity(), float.capacity(), own.capacity(), wide.capacity(), literal.capacity(), folded.capacity(), outside.capacity());
    println!("{} {:?} {}", 12345.to_string().capacity(), &pair, true.to_string().capacity());
}`;
  expect(executeProgram('rust', program)).toMatchObject({
    kind: 'executed',
    stdout: '52 16 32 8 40 32 15 7 40\n10 Pair { left: 1, right: true } 4\n',
    uncaughtException: undefined,
  });
});

test('resolves formatting trait methods through a glob re-export', () => {
  const program = `mod traits { pub use std::fmt::Write as Output; }
use traits::*;
fn append<T: Output>(dest: &mut T) {
    Output::write_str(dest, "hi").unwrap();
    dest.write_char('!').unwrap();
}
fn main() {
    let mut s = String::new();
    append(&mut s);
    write!(&mut s, " {}", 7).unwrap();
    println!("{} {}", s, s.capacity());
}`;
  expect(executeProgram('rust', program)).toMatchObject({
    kind: 'executed',
    stdout: 'hi! 7 8\n',
    uncaughtException: undefined,
  });
});

test('evaluates each pattern source exactly once', () => {
  const program = `struct S { value: String }
fn make() -> S {
    println!("make");
    S { value: String::from("hi") }
}
fn main() {
    match make().value {
        text => println!("match {}", text),
    }
    if let text = make().value {
        println!("if {}", text);
    }
    while let text = make().value {
        println!("while {}", text);
        break;
    }
    let S { value: text } = make();
    println!("let {}", text);
}`;
  expect(executeProgram('rust', program)).toMatchObject({
    kind: 'executed',
    stdout: 'make\nmatch hi\nmake\nif hi\nmake\nwhile hi\nmake\nlet hi\n',
    uncaughtException: undefined,
  });
});

test('keeps unbound Turtle temporaries alive through matches and slice bounds', () => {
  const program = `fn bound(observer: &mut Turtle) -> usize {
    println!("{}", observer.canMoveForward());
    0
}
fn main() {
    let mut observer = Turtle::new(0, 0);
    match Some(Turtle::new(0, 1)) {
        Some(_) => println!("{}", observer.canMoveForward()),
        None => (),
    }
    println!("{}", observer.canMoveForward());
    {
        let slice = &vec![Turtle::new(0, 1)][bound(&mut observer)..];
        println!("{}", slice.len());
    }
    println!("{}", observer.canMoveForward());
    {
        let slice = &[Turtle::new(0, 1)][bound(&mut observer)..];
        println!("{}", slice.len());
    }
    println!("{}", observer.canMoveForward());
}`;
  expect(executeProgram('rust', program)).toMatchObject({
    kind: 'executed',
    stdout: 'false\ntrue\nfalse\n1\ntrue\nfalse\n1\ntrue\n',
    uncaughtException: undefined,
  });
});

test('trait constants resolve associated types in their declared signatures', () => {
  const program = `trait Config { type Value; const DEFAULT: Self::Value; const MAYBE: Option<Self::Value>; }
struct C;
impl Config for C { type Value = i32; const DEFAULT: i32 = 7; const MAYBE: Option<i32> = Some(9); }
fn main() { println!("{} {:?}", C::DEFAULT, C::MAYBE); }`;
  expect(executeProgram('rust', program)).toMatchObject({ kind: 'executed', stdout: '7 Some(9)\n' });
  expect(executeProgram('rust', program.replace('Option<i32> = Some(9)', 'Option<u8> = Some(9)'))).toMatchObject({
    kind: 'compileError',
    diagnostics: [expect.objectContaining({ message: expect.stringContaining('E0326') })],
  });
});

test('trait constants normalize function pointer inputs and outputs', () => {
  const program = `trait Config { type Value; const F: Option<fn(Self::Value) -> Self::Value>; }
struct C;
fn next(x: i32) -> i32 { x + 1 }
impl Config for C { type Value = i32; const F: Option<fn(i32) -> i32> = Some(next); }
fn main() { println!("{}", C::F.unwrap()(3)); }`;
  expect(executeProgram('rust', program)).toMatchObject({ kind: 'executed', stdout: '4\n' });
  expect(
    executeProgram('rust', program.replace('fn(i32) -> i32> = Some(next)', 'fn(u8) -> i32> = None'))
  ).toMatchObject({
    kind: 'compileError',
    diagnostics: [expect.objectContaining({ message: expect.stringContaining('E0326') })],
  });
});

test.each(['Keyed<Key = TYPE>', "for<'a> Fn(&'a i32) -> TYPE"])(
  'trait constants normalize associated types inside dyn %s',
  (object) => {
    const program = `trait Keyed { type Key; }
trait Config { type Value: 'static; const SOURCE: Option<Box<dyn ${object.replace('TYPE', 'Self::Value')}>>; }
struct C;
impl Config for C { type Value = i32; const SOURCE: Option<Box<dyn ${object.replace('TYPE', 'i32')}>> = None; }
fn main() { println!("{}", C::SOURCE.is_none()); }`;
    expect(executeProgram('rust', program)).toMatchObject({ kind: 'executed', stdout: 'true\n' });
    expect(executeProgram('rust', program.replace('type Value = i32;', 'type Value = u8;'))).toMatchObject({
      kind: 'compileError',
      diagnostics: [expect.objectContaining({ message: expect.stringContaining('E0326') })],
    });
  }
);

test('associated constant callbacks accept every reference lifetime promised by the trait', () => {
  const callback = "for<'a> Fn(&'a i32)";
  const program = `trait Config { const F: Option<Box<dyn ${callback}>>; }
struct C;
impl Config for C { const F: Option<Box<dyn CALLBACK>> = None; }
fn main() {}`;
  for (const written of ["for<'b> Fn(&'b i32)", 'Fn(&i32)']) {
    expect(executeProgram('rust', program.replace('CALLBACK', written)).kind).toBe('executed');
  }
  const staticOnly = "Fn(&'static i32)";
  expect(executeProgram('rust', program.replace('CALLBACK', staticOnly))).toMatchObject({
    kind: 'compileError',
    diagnostics: [expect.objectContaining({ message: expect.stringContaining('E0308') })],
  });
  expect(executeProgram('rust', program.replace(callback, staticOnly).replace('CALLBACK', callback)).kind).toBe(
    'executed'
  );
});

test.each([
  ["for<'a> fn(&'a i32) -> &'a i32", 'fn(&i32) -> &i32'],
  ["for<'a> fn(&'a i32) -> &'a i32", "for<'b> fn(&'b i32) -> &'b i32"],
  ["Box<dyn for<'a> Fn(&'a i32) -> &'a i32>", 'Box<dyn Fn(&i32) -> &i32>'],
  ["fn(for<'a> fn(&'a i32) -> &'a i32)", "fn(for<'b> fn(&'b i32) -> &'b i32)"],
])('associated constants preserve the callback borrow from input to output: %s and %s', (required, written) => {
  const program = `trait Config { const F: Option<${required}>; }
struct C;
impl Config for C { const F: Option<${written}> = None; }
fn main() {}`;
  expect(executeProgram('rust', program).kind).toBe('executed');
});

test('associated constant callbacks use the lifetime supplied to the implemented trait', () => {
  const program = `trait Config<'a> { const F: Option<Box<dyn for<'x> Fn(&'a i32, &'x i32)>>; }
struct C<'a>(&'a ());
impl<'a, 'b> Config<'b> for C<'a> { const F: Option<Box<dyn for<'y> Fn(&'b i32, &'y i32)>> = None; }
fn main() {}`;
  expect(executeProgram('rust', program).kind).toBe('executed');
  expect(executeProgram('rust', program.replace("Fn(&'b i32", "Fn(&'a i32"))).toMatchObject({ kind: 'compileError' });
});

test('instantiates associated constants with concrete impl arguments', () => {
  const program = `use std::mem::size_of;
struct Wrapper<T>(T);
impl<T> Wrapper<T> {
    const SIZE: usize = size_of::<T>();
    const NEXT: usize = Self::SIZE + 1;
    const SELF_SIZE: usize = size_of::<Self>();
}
fn sizes<T>() -> (usize, usize) {
    (Wrapper::<T>::SIZE, Wrapper::<T>::NEXT)
}
fn main() {
    println!("{:?} {:?}", sizes::<i32>(), sizes::<i64>());
    println!("{} {}", Wrapper::<i32>::SELF_SIZE, Wrapper::<i64>::SELF_SIZE);
}`;
  expect(executeProgram('rust', program)).toMatchObject({
    kind: 'executed',
    stdout: '(4, 5) (8, 9)\n4 8\n',
    uncaughtException: undefined,
  });
});

test('clones concrete captures in generic iterator constructors', () => {
  const program = `trait Counter { fn bump(&mut self) -> i32; }
impl Counter for Vec<i32> {
    fn bump(&mut self) -> i32 {
        self[0] += 1;
        self[0]
    }
}
fn check<T: Clone + Counter>(seed: T) {
    let mut x = seed.clone();
    let make = (0..2).map(move |_| x.bump());
    let other = make.clone();
    println!("{:?} {:?}", make.collect::<Vec<_>>(), other.collect::<Vec<_>>());
    let mut x = seed;
    let make = std::iter::from_fn(move || Some(x.bump()));
    let other = make.clone();
    println!("{:?} {:?}", make.take(2).collect::<Vec<_>>(), other.take(2).collect::<Vec<_>>());
}
fn main() { check(vec![1]); }`;
  expect(executeProgram('rust', program)).toMatchObject({
    kind: 'executed',
    stdout: '[2, 3] [2, 3]\n[2, 3] [2, 3]\n',
    uncaughtException: undefined,
  });
});

test('dispatches Rust ordering methods by relation and right-hand type', () => {
  const program = `use std::cmp::Ordering;
#[derive(Debug, Clone, PartialEq, Eq)]
struct Key(i32);
impl PartialOrd for Key {
    fn partial_cmp(&self, rhs: &Self) -> Option<Ordering> { print!("P"); Some(self.0.cmp(&rhs.0)) }
    fn lt(&self, rhs: &Self) -> bool { print!("L"); self.0 < rhs.0 }
    fn le(&self, rhs: &Self) -> bool { print!("E"); self.0 <= rhs.0 }
    fn gt(&self, rhs: &Self) -> bool { print!("G"); self.0 > rhs.0 }
    fn ge(&self, rhs: &Self) -> bool { print!("H"); self.0 >= rhs.0 }
}
impl Ord for Key {
    fn cmp(&self, rhs: &Self) -> Ordering { print!("O"); self.0.cmp(&rhs.0) }
}
impl PartialEq<i32> for Key {
    fn eq(&self, rhs: &i32) -> bool { self.0 == *rhs }
}
impl PartialOrd<i32> for Key {
    fn partial_cmp(&self, rhs: &i32) -> Option<Ordering> { print!("I"); self.0.partial_cmp(rhs) }
    fn lt(&self, rhs: &i32) -> bool { print!("N"); self.0 < *rhs }
}
fn check<T: PartialOrd<T>>(a: T, b: T) -> bool { a <= b }
fn check_number(a: impl PartialOrd<i32>) -> bool { a < 3 }
fn main() {
    println!(" {} {} {} {}", Key(1) < Key(2), Key(1) <= Key(2), Key(1) > Key(2), Key(1) >= Key(2));
    println!(" {} {}", (Key(1)..Key(3)).contains(&Key(2)), (Key(1)..=Key(3)).is_empty());
    println!(" {} {}", check(Key(1), Key(2)), check_number(Key(2)));
    println!(" {:?} {:?}", Key(1).partial_cmp(&2), Key(1).partial_cmp(&Key(2)));
    let mut values = [Key(2), Key(1)];
    values.sort();
    println!(" {:?}", values);
    let mut empty = 1..=1;
    println!("{:?} {} {}", empty.next(), empty.contains(&1), empty.is_empty());
}`;
  expect(executeProgram('rust', program)).toMatchObject({
    kind: 'executed',
    stdout:
      'LEGH true true false false\nELE true false\nEN true true\nIP Some(Less) Some(Less)\nL [Key(1), Key(2)]\nSome(1) false true\n',
    uncaughtException: undefined,
  });
});

test('preserves Rust tree comparisons across splits, bulk construction and deletion', () => {
  const program = `use std::cmp::Ordering;
use std::collections::{BTreeMap, BTreeSet};
#[derive(Debug, Eq)]
struct Key(i32, bool);
impl PartialEq for Key {
    fn eq(&self, rhs: &Self) -> bool { self.0 == rhs.0 }
}
impl PartialOrd for Key {
    fn partial_cmp(&self, rhs: &Key) -> Option<Ordering> { Some(self.0.cmp(&rhs.0)) }
}
impl Ord for Key {
    fn cmp(&self, rhs: &Key) -> Ordering {
        if self.1 { print!("{}>{} ", self.0, rhs.0); }
        self.0.cmp(&rhs.0)
    }
}
fn main() {
    let mut set = BTreeSet::new();
    let mut map = BTreeMap::new();
    for n in 0..12 { set.insert(Key(n, false)); map.insert(Key(n, false), n); }
    println!("insert");
    println!("set {}", set.contains(&Key(11, true)));
    println!("map {:?}", map.get(&Key(11, true)));
    println!("range {:?}", set.range(Key(4, true)..=Key(8, true)).map(|key| key.0).collect::<Vec<_>>());
    for n in [6, 2, 11] { set.remove(&Key(n, true)); }
    println!("remove {:?}", set.iter().map(|key|key.0).collect::<Vec<_>>());
    println!("look {}", set.contains(&Key(8, true)));
    let bulk: BTreeSet<_> = (0..30).map(|x| Key(x, false)).collect();
    println!("bulk {}", bulk.contains(&Key(27, true)));
    let bulk_map: BTreeMap<_, _> = (0..30).map(|x| (Key(x, false), x)).collect();
    println!("bulk map {:?}", bulk_map.get(&Key(27, true)));
}`;
  expect(executeProgram('rust', program)).toMatchObject({
    kind: 'executed',
    stdout:
      'insert\n11>6 11>7 11>8 11>9 11>10 11>11 set true\n11>6 11>7 11>8 11>9 11>10 11>11 map Some(11)\n4>6 8>6 4>0 4>1 4>2 4>3 4>4 8>7 8>8 range [4, 5, 6, 7, 8]\n6>6 2>5 2>0 2>1 2>2 11>0 11>1 11>3 11>4 11>5 11>7 11>8 11>9 11>10 11>11 remove [0, 1, 3, 4, 5, 7, 8, 9, 10]\n8>0 8>1 8>3 8>4 8>5 8>7 8>8 look true\n27>11 27>23 27>24 27>25 27>26 27>27 bulk true\n27>11 27>23 27>24 27>25 27>26 27>27 bulk map Some(27)\n',
    uncaughtException: undefined,
  });
});

test('keeps String capacity with elements through slice reordering', () => {
  const program = `fn make(text: &str, reserve: usize) -> String {
    let mut s = String::with_capacity(reserve);
    s.push_str(text);
    s
}
fn capacities(v: &[String]) {
    let mut out = Vec::new();
    for i in 0..v.len() { out.push(v[i].capacity()); }
    println!("{:?}", out);
}
fn main() {
    let mut v = vec![make("bb", 22)];
    v.push(make("cc", 33));
    v.push(make("a", 11));
    capacities(&v);
    v[..2].swap(0, 1);
    capacities(&v);
    v.reverse();
    capacities(&v);
    v.rotate_left(1);
    capacities(&v);
    v.sort_unstable();
    capacities(&v);
    v.sort_by_cached_key(|s| 9 - s.len());
    capacities(&v);
    let mut equal = vec![make("a", 10)];
    equal.push(make("a", 30));
    equal.reverse();
    capacities(&equal);
}`;
  expect(executeProgram('rust', program)).toMatchObject({
    kind: 'executed',
    stdout: '[22, 33, 11]\n[33, 22, 11]\n[11, 22, 33]\n[22, 33, 11]\n[11, 22, 33]\n[22, 33, 11]\n[30, 10]\n',
    uncaughtException: undefined,
  });
});

test.each([
  ['/', 'x - 2'],
  ['%', 'x'],
  ['<<', 'x - 128'],
  ['>>', 'x'],
])('checked compound %s reloads the left operand after its assertion', (operator, divisor) => {
  const prefix = 'let mut x: i32 = 8;';
  const print = `println!("{}", 8 / (${divisor}));`;
  expect(executeProgram('rust', rustMain(`${prefix} x ${operator}= 4; ${print}`))).toMatchObject({
    kind: 'executed',
    uncaughtException: expect.stringContaining('attempt to divide by zero'),
  });
  expect(executeProgram('rust', rustMain(`${prefix} x = x ${operator} 4; ${print}`)).kind).toBe('compileError');
});

test.each([
  ['left', '[1, 2].into()', 3, 3137],
  ['right', 'VecDeque::new()', 1, 3180],
])('VecDeque rotate_%s rejects amounts larger than its length', (direction, initial, amount, line) => {
  const program = rustMain(
    `let mut q: VecDeque<i32> = ${initial}; q.rotate_${direction}(${amount}); println!("rotated");`,
    'use std::collections::VecDeque;'
  );
  expect(executeProgram('rust', program)).toMatchObject({
    kind: 'executed',
    stdout: '',
    uncaughtException: expect.stringContaining(
      `alloc/src/collections/vec_deque/mod.rs:${line}:9:\nassertion failed: n <= self.len()`
    ),
  });
});

test.each([
  ['PartialOrd<i64>', '1', { kind: 'executed', stdout: '8\n' }],
  ['PartialOrd<String>', '1', { kind: 'compileError' }],
  ['PartialEq<String>', '1.0', { kind: 'compileError' }],
])('checks numeric literal bounds against %s', (bound, argument, expected) => {
  const program = `fn number_size<T: ${bound}>(_: T) -> usize { std::mem::size_of::<T>() }
fn main() { println!("{}", number_size(${argument})); }`;
  expect(executeProgram('rust', program)).toMatchObject(expected);
});

test('derives PartialOrd and Ord with the default right-hand type', () => {
  const program = `#[derive(Debug, Clone, PartialEq, PartialOrd)]
enum Maybe<T> { Value(T), Absent }
#[derive(Debug, PartialEq, Eq, PartialOrd, Ord)]
struct Key { value: i32 }
fn main() {
    println!("{} {}", Maybe::Value(1.0) < Maybe::Value(2.0), Maybe::Value(3) < Maybe::Absent);
    let mut keys = [Key { value: 3 }, Key { value: 2 }];
    keys.sort();
    println!("{:?}", keys);
}`;
  expect(executeProgram('rust', program)).toMatchObject({
    kind: 'executed',
    stdout: 'true true\n[Key { value: 2 }, Key { value: 3 }]\n',
    uncaughtException: undefined,
  });
});

test('copies slice fill inputs before moving the original into the final slot', () => {
  const program = `#[derive(Debug)]
struct Token(i32);
impl Clone for Token {
    fn clone(&self) -> Self {
        print!("clone ");
        Token(self.0 + 10)
    }
}
fn main() {
    let mut one = [Token(0)];
    one.fill(Token(1));
    println!("{:?}", one);
    let mut three = [Token(0), Token(0), Token(0)];
    three.fill(Token(2));
    println!("{:?}", three);
    let mut none: [Token; 0] = [];
    none.fill(Token(3));
    println!("{:?}", none);
}`;
  expect(executeProgram('rust', program)).toMatchObject({
    kind: 'executed',
    stdout: '[Token(1)]\nclone clone [Token(12), Token(12), Token(2)]\n[]\n',
    uncaughtException: undefined,
  });
});

test('preserves Unicode whitespace following Rust string continuations', () => {
  const program = String.raw`fn main() {
    println!("{:?}", "left\
         right");
    println!("{:?}", "left\

        right");
}`;
  expect(executeProgram('rust', program)).toMatchObject({
    kind: 'executed',
    stdout: '"left\\u{a0}right"\n"leftright"\n',
    uncaughtException: undefined,
  });
});

test('resolves anonymous Rust trait imports through public globs', () => {
  const program = `mod traits { pub use std::fmt::Write as _; }
mod reexports { pub use super::traits::*; }
use reexports::*;
fn main() {
    let mut s = String::new();
    write!(&mut s, "hi").unwrap();
    s.write_char('!').unwrap();
    println!("{}", s);
}`;
  expect(executeProgram('rust', program)).toMatchObject({
    kind: 'executed',
    stdout: 'hi!\n',
    uncaughtException: undefined,
  });
});

test('captures values consumed by Rust macros in FnOnce closures', () => {
  const program = `fn main() {
    let text = String::from("hi");
    let debug = || { dbg!(text); };
    debug();
    let text = String::from("vector");
    let vector = || { let values = vec![text; 1]; println!("{:?}", values); };
    vector();
    let input = Some(String::from("value"));
    let matches = || matches!(input, Some(_value));
    println!("{}", matches());
}`;
  expect(executeProgram('rust', program)).toMatchObject({
    kind: 'executed',
    stdout: '["vector"]\ntrue\n',
    uncaughtException: undefined,
    stderr: expect.stringContaining('text = "hi"'),
  });
});

test.each([
  'fn run<F: FnMut()>(callback: F) { callback(); } fn main() {}',
  'fn main() { let callback: Box<dyn FnMut()> = Box::new(|| ()); callback(); }',
  'struct H { callback: Box<dyn FnMut()> } fn main() { let h = H { callback: Box::new(|| ()) }; (h.callback)(); }',
])('requires a mutable place to call FnMut', (program) => {
  expect(executeProgram('rust', program)).toMatchObject({
    kind: 'compileError',
    diagnostics: [expect.objectContaining({ message: expect.stringContaining('mut') })],
  });
});

test('calls FnMut through an existing mutable reference', () => {
  const program = `fn run<F: FnMut()>(callback: &mut F) {
    callback();
}
fn main() {
    let mut count = 0;
    let mut f = || count += 1;
    run(&mut f);
    run(&mut f);
    println!("{}", count);
}`;
  expect(executeProgram('rust', program)).toMatchObject({
    kind: 'executed',
    stdout: '2\n',
    uncaughtException: undefined,
  });
});

test('drops bound loop values and retains unused argument parts at Rust scope boundaries', () => {
  const program = `fn wildcard(_: Turtle, observer: &Turtle) {
    println!("argument {}", observer.canMoveForward());
}
fn partial((taken, _): (Turtle, Turtle), first: &Turtle, second: &Turtle) {
    drop(taken);
    println!("partial {} {}", first.canMoveForward(), second.canMoveForward());
}
fn main() {
    let observer = Turtle::new(0, 0);
    let second_observer = Turtle::new(2, 0);
    wildcard(Turtle::new(0, 1), &observer);
    println!("returned {}", observer.canMoveForward());
    partial((Turtle::new(0, 1), Turtle::new(2, 1)), &observer, &second_observer);
    println!("returned {}", second_observer.canMoveForward());
    let values = vec![Turtle::new(0, 1), Turtle::new(4, 4)];
    for _item in values.into_iter().map(|t| { println!("next {}", observer.canMoveForward()); t }) {
        continue;
    }
    println!("done {}", observer.canMoveForward());
}`;
  expect(executeProgram('rust', program)).toMatchObject({
    kind: 'executed',
    stdout: 'argument false\nreturned true\npartial true false\nreturned true\nnext false\nnext true\ndone true\n',
    uncaughtException: undefined,
  });
});

test.each([
  [
    'for',
    `fn main() {
    let mut last = None;
    for i in 0..3 {
        last = Some(&i);
    }
    println!("{:?}", last);
}`,
  ],
  [
    'while',
    `fn main() {
    let mut option = Some(1);
    let mut last = &0;
    while let Some(value) = option {
        last = &value;
        option = None;
    }
    println!("{}", last);
}`,
  ],
  [
    'if',
    `fn main() {
    let last;
    if let Some(value) = Some(1) {
        last = &value;
    } else { return; }
    println!("{}", last);
}`,
  ],
  [
    'arm',
    `fn main() {
    let last = match Some(1) {
        Some(value) => &value,
        None => return,
    };
    println!("{}", last);
}`,
  ],
  [
    'break',
    `fn main() {
    let mut last = &0;
    for value in 0..3 { last = &value; break; }
    println!("{}", last);
  }`,
  ],
])('rejects a Rust borrow that escapes its %s pattern scope', (_scope, program) => {
  expect(executeProgram('rust', program)).toMatchObject({
    kind: 'compileError',
    diagnostics: [expect.objectContaining({ message: expect.stringMatching(/スコープの外|参照を外へ持ち出せません/) })],
  });
});

test.each([
  [
    'parameter',
    `fn receive(callback: Box<dyn Fn() -> i32>) { println!("{}", callback()); }
fn main() {
    let local = 5;
    receive(Box::new(|| local));
}`,
  ],
  [
    'return',
    `fn make<'a>(value: &'a i32) -> Box<dyn Fn() -> i32> {
    Box::new(move || *value)
}
fn main() {
    let local = 5;
    println!("{}", make(&local)());
}`,
  ],
  [
    'field',
    `struct Holder { callback: Box<dyn Fn() -> i32> }
fn main() {
    let local = 5;
    let holder = Holder { callback: Box::new(|| local) };
    println!("{}", (holder.callback)());
}`,
  ],
])('checks the default object lifetime of a Rust dyn %s type', (_context, program) => {
  expect(executeProgram('rust', program)).toMatchObject({
    kind: 'compileError',
    diagnostics: [expect.objectContaining({ message: expect.stringMatching(/スコープの外|static/) })],
  });
});

test('infers Rust object lifetimes inside a function body', () => {
  const program = `fn keep_static(value: &'static i32) -> Box<dyn Fn() -> i32> { Box::new(move || *value) }
fn call(callback: &dyn Fn() -> i32) -> i32 { callback() }
fn main() {
    let local = 5;
    let callback: Box<dyn Fn() -> i32> = Box::new(|| local);
    let borrowed = || local + 1;
    println!("{} {}", callback(), call(&borrowed));
}`;
  expect(executeProgram('rust', program)).toMatchObject({
    kind: 'executed',
    stdout: '5 6\n',
    uncaughtException: undefined,
  });
});

test('inherits private anonymous traits through descendant glob imports', () => {
  const program = `mod source { pub use std::fmt::Write as _; }
mod ancestor {
    use super::source::*;
    pub mod child {
        use super::*;
        pub fn report() {
            let mut text = String::new();
            write!(&mut text, "glob").unwrap();
            println!("{}", text);
        }
    }
}
mod direct {
    use std::fmt::Write as _;
    pub mod child {
        use super::*;
        pub fn report() {
            let mut text = String::new();
            text.write_str("direct").unwrap();
            println!("{}", text);
        }
    }
}
fn main() {
    ancestor::child::report();
    direct::child::report();
}`;
  expect(executeProgram('rust', program)).toMatchObject({
    kind: 'executed',
    stdout: 'glob\ndirect\n',
    uncaughtException: undefined,
  });
});

test('macro rules see outer documentation as an attribute and regular comments as whitespace', () => {
  const program = rustMain(
    `println!("{}", label!(/// example
       fn item() {}));
     println!("{}", label!(/** first "line"
second */ fn item() {}));
     println!("{}", label!(//// ordinary
       fn item() {}));`,
    'macro_rules! label { (#[doc = $s:literal] fn item() {}) => { $s }; (fn item() {}) => { "plain" }; }'
  );
  expect(executeProgram('rust', program)).toMatchObject({
    kind: 'executed',
    stdout: ' example\n first "line"\nsecond \nplain\n',
  });
});

test('accepts Rust doc comments alongside real attributes', () => {
  const program = `/// The point to show.
#[derive(Debug)]
struct Point {
    /// Its row.
    row: i32,
}
enum Choice {
    /// The supplied point.
    Some(Point),
}
trait Paint {
    /// The default marker.
    fn marker(&self) -> i32 { 0 }
}
impl Paint for Point {
    /// Use the position as the marker.
    fn marker(&self) -> i32 { self.row }
}
impl Point {
    /// Shows the marker.
    fn show(&self) { println!("{}", self.marker()); }
}
/** Writes the chosen point. */
fn main() {
    /// Build an example.
    let point = Point { row: 7 };
    match Choice::Some(point) {
        /// Show the point.
        Choice::Some(point) => {
            /// Show the marker and the original point.
            if true { point.show(); }
            /// Display the debug form.
            println!("{:?}", point);
        },
    }
}`;
  expect(executeProgram('rust', program)).toMatchObject({
    kind: 'executed',
    stdout: '7\nPoint { row: 7 }\n',
    uncaughtException: undefined,
  });
  expect(executeProgram('rust', program.replace('/// Use the position as the marker.', '#[inline]'))).toMatchObject({
    kind: 'executed',
    stdout: '7\nPoint { row: 7 }\n',
  });
  const attribute = program.replace('/// Use the position as the marker.', '#[frobnicate]');
  expect(executeProgram('rust', attribute)).toMatchObject({
    kind: 'compileError',
    diagnostics: [expect.objectContaining({ message: expect.stringContaining('#[frobnicate]') })],
  });
});

test('rejects Rust doc comments on operands and initializers', () => {
  for (const statement of [
    'let mut n = 1;\n/// description\n n += 1;',
    'let _ = 1 +\n/// description\n2;',
    'let _ =\n/// description\n "text".len();',
    '/// description\n "text".len() as i64;',
  ]) {
    expect(executeProgram('rust', rustMain(statement))).toMatchObject({ kind: 'compileError' });
  }
  const valid = `fn value() -> i32 {
    /// An entire tail expression may have a doc comment.
    (1 + 2)
}
fn main() { println!("{}", value()); }`;
  expect(executeProgram('rust', valid)).toMatchObject({ kind: 'executed', stdout: '3\n' });
});

test('reborrows Rust closure referents after their original bindings end', () => {
  const program = `fn main() {
    let v = vec![1];
    let saved: Box<dyn Fn() -> i32>;
    { let x = &v[0]; saved = Box::new(|| *x); }
    println!("{}", saved());
    let typed: Box<dyn Fn() -> i32>;
    { let x = &v[0]; typed = Box::new(|| { let alias: &i32 = x; *alias }); }
    println!("{}", typed());
    let mut counter = 5;
    let mut update: Box<dyn FnMut() -> i32>;
    { let m = &mut counter; update = Box::new(|| { *m += 1; *m }); }
    println!("{}", update());
    let text = String::from("hello");
    let length: Box<dyn Fn() -> usize>;
    { let x = &text; length = Box::new(|| x.len()); }
    println!("{}", length());
    let coords = (1, 2);
    let x_value: Box<dyn Fn() -> i32>;
    { let x = &coords; x_value = Box::new(|| x.0); }
    println!("{}", x_value());
    let values = [1, 2];
    let first: Box<dyn Fn() -> i32>;
    { let x = &values; first = Box::new(|| x[0]); }
    println!("{}", first());
}`;
  expect(executeProgram('rust', program)).toMatchObject({
    kind: 'executed',
    stdout: '1\n1\n6\n5\n1\n1\n',
    uncaughtException: undefined,
  });
});

test('copies only Copy projections in owned Rust closure captures', () => {
  const program = `struct Outer { inner: (String, i32) }
fn main() {
    let value = Outer { inner: (String::from("retained"), 7) };
    let reference = &value.inner.1;
    let closure = move || value.inner.1;
    println!("{} {} {} {}", closure(), value.inner.1, reference, value.inner.0);
}`;
  expect(executeProgram('rust', program)).toMatchObject({ kind: 'executed', stdout: '7 7 7 retained\n' });
});

test('uses character slices for Rust string boundary patterns', () => {
  const program = `fn main() {
    let chars = ['x', 'a', 'é', 'x'];
    let delimiters = &chars[1..3];
    let text = "aéhelloéa";
    println!("{} {} {} {:?} {:?}", text.trim_matches(delimiters), text.starts_with(delimiters),
      text.ends_with(delimiters), text.strip_prefix(delimiters), text.strip_suffix(delimiters));
    println!("{}", "xhellox".trim_matches(delimiters));
}`;
  expect(executeProgram('rust', program)).toMatchObject({
    kind: 'executed',
    stdout: 'hello true true Some("éhelloéa") Some("aéhelloé")\nxhellox\n',
  });
});

test('validates control characters in Rust literal bodies', () => {
  for (const literal of ['"a\rb"', '"a\\\rb"', "'\r'", "'\n'", "'\t'", "b'\t'"]) {
    expect(executeProgram('rust', rustMain(`let _ = ${literal};`))).toMatchObject({ kind: 'compileError' });
  }
  const valid = rustMain(`println!("{:?} {:?} {:?}", "a\r\nb", "a\\\r\nb", '\\r');`);
  expect(executeProgram('rust', valid)).toMatchObject({ kind: 'executed', stdout: '"a\\nb" "ab" \'\\r\'\n' });
});

test('dispatches native Default calls using concrete Rust impl arguments', () => {
  const program = `struct Wrapped<T>(T);
impl Default for Wrapped<i32> { fn default() -> Self { Wrapped(42) } }
impl Default for Wrapped<bool> { fn default() -> Self { Wrapped(false) } }
struct SizedValue<T>(T, usize);
impl<T> Default for SizedValue<Option<T>> {
    fn default() -> Self { SizedValue(None, std::mem::size_of::<T>()) }
}
fn main() {
    let mut value = Wrapped(true);
    println!("{} {}", std::mem::take(&mut value).0, value.0);
    println!("{}", None::<Wrapped<bool>>.unwrap_or_default().0);
    println!("{}", None::<SizedValue<Option<u16>>>.unwrap_or_default().1);
}`;
  expect(executeProgram('rust', program)).toMatchObject({ kind: 'executed', stdout: 'true false\nfalse\n2\n' });
});

test('instantiates owned Rust aggregate constants independently', () => {
  const program = `enum Counter { Count(i32) }
struct Seed { counter: Counter, numbers: [i32; 2] }
const START: Seed = Seed { counter: Counter::Count(1), numbers: [2, 3] };
fn main() {
    let mut changed = START;
    let Counter::Count(n) = &mut changed.counter;
    *n = 9;
    changed.numbers[0] = 7;
    let Counter::Count(original) = START.counter;
    println!("{} {} {} {}", n, changed.numbers[0], original, START.numbers[0]);
}`;
  expect(executeProgram('rust', program)).toMatchObject({ kind: 'executed', stdout: '9 7 1 2\n' });
});

test('a Rust function keeps its outgoing turtle on the board during destructors', () => {
  for (const result of ['Turtle::new(1, 1)', 'return Turtle::new(1, 1);']) {
    const program = `struct Check(Turtle);
impl Drop for Check { fn drop(&mut self) { println!("{}", self.0.can_move_forward()); } }
fn make() -> Turtle { let _check = Check(Turtle::new(1, 0)); ${result} }
fn main() { let _held = make(); }`;
    expect(executeProgram('rust', program)).toMatchObject({ kind: 'executed', stdout: 'false\n' });
  }
});

test('a future keeps its ready turtle rooted while releasing its captures', () => {
  const program = `use std::{future::Future, task::{Context, Waker}};
struct Check(Turtle);
impl Drop for Check { fn drop(&mut self) { println!("{}", self.0.can_move_forward()); } }
fn main() {
    let check = Check(Turtle::new(1, 0));
    let mut f = std::pin::pin!(async move { let _keep = &check; Some(Turtle::new(1, 1)) });
    let mut cx = Context::from_waker(Waker::noop());
    let _held = f.as_mut().poll(&mut cx);
}`;
  expect(executeProgram('rust', program)).toMatchObject({ kind: 'executed', stdout: 'false\n' });
});

test('earlier operands keep a returning turtle on the board while they drop', () => {
  const program = `struct Check(Turtle);
impl Drop for Check { fn drop(&mut self) { println!("{}", self.0.can_move_forward()); } }
fn make(early: bool) -> Turtle {
    let _pair = (Check(Turtle::new(1, 0)), if early { return Turtle::new(1, 1); } else { 0 });
    Turtle::new(1, 1)
}
fn main() { let _held = make(true); }`;
  expect(executeProgram('rust', program)).toMatchObject({ kind: 'executed', stdout: 'false\n' });
});

test('unwinding operands releases later turtles before earlier destructors', () => {
  const program = `struct Check(Turtle);
impl Drop for Check { fn drop(&mut self) { println!("{}", self.0.can_move_forward()); } }
struct Pair { later: Turtle, first: Check, number: i32 }
fn make(early: bool) {
    let _ = Pair { first: Check(Turtle::new(1, 0)), later: Turtle::new(1, 1), number: if early { return; } else { 0 } };
}
fn main() { make(true); }`;
  expect(executeProgram('rust', program)).toMatchObject({ kind: 'executed', stdout: 'true\n' });
});

test('a borrowed temporary keeps its turtle until statement or extended-let cleanup', () => {
  const program = `struct Owner(Turtle, i32);
impl Owner { fn value(&self) -> i32 { self.1 } }
impl Drop for Owner { fn drop(&mut self) { println!("cleanup"); } }
fn main() {
    let o = Turtle::new(1, 0);
    let pair = (Owner(Turtle::new(1, 1), 7).value(), o.can_move_forward());
    println!("{:?} {}", pair, o.can_move_forward());
    {
        let n = &Owner(Turtle::new(1, 1), 8).1;
        println!("{} {}", n, o.can_move_forward());
    }
    println!("{}", o.can_move_forward());
}`;
  expect(executeProgram('rust', program)).toMatchObject({
    kind: 'executed',
    stdout: 'cleanup\n(7, false) true\n8 false\ncleanup\ntrue\n',
  });
});

test('a borrowed temporary can acquire the first turtle on the board', () => {
  const program = `struct Owner(Option<Turtle>);
impl Owner { fn fill(&mut self) -> i32 { self.0 = Some(Turtle::new(1, 1)); 7 } }
fn main() {
    let pair = (Owner(None).fill(), Turtle::new(1, 0).can_move_forward());
    println!("{:?}", pair);
}`;
  expect(executeProgram('rust', program)).toMatchObject({ kind: 'executed', stdout: '(7, false)\n' });
});

test('mutable autoderef keeps the temporary wrapper until its statement ends', () => {
  const program = `use std::ops::{Deref, DerefMut};
struct W(String);
impl Deref for W { type Target = String; fn deref(&self) -> &String { &self.0 } }
impl DerefMut for W { fn deref_mut(&mut self) -> &mut String { &mut self.0 } }
impl Drop for W { fn drop(&mut self) { println!("{}", self.0); } }
fn main() {
    W(String::from("a")).push_str("b");
    println!("next");
}`;
  expect(executeProgram('rust', program)).toMatchObject({ kind: 'executed', stdout: 'ab\nnext\n' });
  const staticReceiver = `${program.slice(0, program.indexOf('fn main()'))}
static WRAPPER: W = W(String::new());
fn main() { println!("len={}", WRAPPER.len()); }`;
  expect(executeProgram('rust', staticReceiver)).toMatchObject({ kind: 'executed', stdout: 'len=0\n' });
});

test('callable captures stay on the board until their own destructor runs', () => {
  for (const callable of ['async move', 'move ||']) {
    const program = `struct Check(Turtle);
impl Drop for Check { fn drop(&mut self) { println!("{}", self.0.can_move_forward()); } }
fn main() {
    let check = Check(Turtle::new(1, 0));
    let blocker = Turtle::new(1, 1);
    let _owned = ${callable} { let _ = (&check, &blocker); };
}`;
    expect(executeProgram('rust', program)).toMatchObject({ kind: 'executed', stdout: 'false\n' });
  }
});

test('drops uncaptured Rust fields when a move closure outlives their owner', () => {
  const program = `struct Pair { keep: Turtle, drop: Turtle }
struct Outer { inner: Pair, other: Turtle }
fn main() {
    let observer = Turtle::new(1, 0);
    let mut later;
    {
        let mut value = Outer {
            inner: Pair { keep: Turtle::new(3, 3), drop: Turtle::new(1, 1) },
            other: Turtle::new(4, 4),
        };
        later = move || value.inner.keep.turn_left();
    }
    println!("{}", observer.canMoveForward());
    later();
}`;
  const execution = executeProgram('rust', program);
  expect(execution).toMatchObject({ kind: 'executed', stdout: 'true\n' });
  expect(execution.kind === 'executed' && execution.finalTurtles).toHaveLength(2);
});

test('orders Rust BTreeMap entries lexicographically', () => {
  const program = `use std::collections::{BTreeMap, BTreeSet};
fn main() {
    let a = BTreeMap::from([(1, 2)]);
    let b = BTreeMap::from([(1, 3)]);
    let unordered = BTreeMap::from([(1, f64::NAN)]);
    println!("{} {:?} {:?}", a < b, a.cmp(&b), unordered.partial_cmp(&unordered));
    println!("{}", BTreeSet::from([a, b]).len());
}`;
  expect(executeProgram('rust', program)).toMatchObject({
    kind: 'executed',
    stdout: 'true Less None\n2\n',
  });
});

test('reads endpoints of bulk-built Rust ordered collections', () => {
  const program = `use std::collections::{BTreeMap, BTreeSet};
fn main() {
    let set: BTreeSet<_> = (0..12).collect();
    println!("{:?} {:?}", set.first(), set.last());
    let map: BTreeMap<_, _> = (0..12).map(|i| (i, i * 2)).collect();
    println!("{:?} {:?}", map.first_key_value(), map.last_key_value());
}`;
  expect(executeProgram('rust', program)).toMatchObject({
    kind: 'executed',
    stdout: 'Some(0) Some(11)\nSome((0, 0)) Some((11, 22))\n',
  });
});

test('checks the entire Rust mutable dereference chain for writes', () => {
  for (const input of [
    'let mut x = 0; let r = &&mut x; **r = 1;',
    'let mut x = 0; let r = &&mut x; let s = &mut **r; *s = 3;',
    'let mut v = vec![0]; let r = &&mut v; r[0] = 1;',
    'let mut v = vec![0]; let r = &&mut v; (*r).push(1);',
    'use std::fmt::Write; let mut s = String::new(); write!(&s, "bad").unwrap();',
  ])
    expect(executeProgram('rust', rustMain(input))).toMatchObject({ kind: 'compileError' });

  const valid = `use std::fmt::Write;
fn write_it(target: &mut String) { writeln!(target, "hello").unwrap(); }
fn main() {
    let mut s = String::new();
    write_it(&mut s);
    print!("{}", s);
}`;
  expect(executeProgram('rust', valid)).toMatchObject({ kind: 'executed', stdout: 'hello\n' });
});

test('uses heterogeneous Rust comparisons through references, sequences and assertions', () => {
  const program = `use std::cmp::Ordering;
#[derive(Debug)]
struct A(i32);
#[derive(Debug)]
struct B(i32);
impl PartialEq<B> for A { fn eq(&self, other: &B) -> bool { self.0 == other.0 } }
impl PartialOrd<B> for A {
    fn partial_cmp(&self, other: &B) -> Option<Ordering> { self.0.partial_cmp(&other.0) }
}
fn main() {
    let a = A(1);
    let b = B(1);
    assert_eq!(&a, &b);
    assert_ne!(A(2), b);
    assert_eq!(vec![A(2)], [B(2)]);
    println!("{} {} {} {}", &&a == &&b, &a < &B(2), [A(3)] == [B(3)], &vec![A(1)][..] == &[B(1)][..]);
}`;
  expect(executeProgram('rust', program)).toMatchObject({ kind: 'executed', stdout: 'true true true true\n' });
});

test('rejects Rust float bitwise compound assignments after inference', () => {
  for (const op of ['&=', '|=', '^=']) {
    const source = rustMain(`let mut x = 1.0; x ${op} 2.0;`);
    expect(executeProgram('rust', source)).toMatchObject({ kind: 'compileError' });
  }
  const inferred = rustMain('let op = |mut x| { x ^= x; x }; println!("{}", op(2.0));');
  expect(executeProgram('rust', inferred)).toMatchObject({ kind: 'compileError' });
  const valid = rustMain('let mut x = 3; x &= 2; let mut b = true; b ^= true; println!("{} {}", x, b);');
  expect(executeProgram('rust', valid)).toMatchObject({ kind: 'executed', stdout: '2 false\n' });
});

test('requires Rust Clone only for borrowed sequence conversions', () => {
  for (const convert of ['Vec::from', 'Box::<[Item]>::from']) {
    const program = `struct Item(i32);
fn main() {
    let source = [Item(1)];
    let _ = ${convert}(&source[..]);
}`;
    expect(executeProgram('rust', program)).toMatchObject({ kind: 'compileError' });
  }
  const valid = `struct Item(i32);
impl Clone for Item {
    fn clone(&self) -> Self { print!("C"); Item(self.0 + 1) }
}
fn main() {
    let owned = Vec::from([Item(1)]);
    let a = Vec::from(&owned[..]);
    let b = Box::<[Item]>::from(&owned[..]);
    println!(" {} {} {}", owned[0].0, a[0].0, b[0].0);
}`;
  expect(executeProgram('rust', valid)).toMatchObject({ kind: 'executed', stdout: 'CC 1 2 2\n' });
});

test('keeps partial Rust stream output when formatting fails', () => {
  const program = `use std::fmt;
struct Bad;
impl fmt::Display for Bad {
    fn fmt(&self, f: &mut fmt::Formatter<'_>) -> fmt::Result {
        print!("nested ");
        write!(f, "partial")?;
        Err(fmt::Error)
    }
}
fn main() { println!("before {} after", Bad); }`;
  const out = executeProgram('rust', program);
  expect(out).toMatchObject({ kind: 'executed', stdout: 'before nested partial' });
  expect(out.kind === 'executed' && out.uncaughtException).toContain(
    'a formatting trait implementation returned an error'
  );
  const err = executeProgram('rust', program.replace('println!("before', 'eprintln!("before'));
  expect(err).toMatchObject({ kind: 'executed', stdout: 'nested ' });
  expect(err.kind === 'executed' && err.stderr).toContain('before partial');
});

test('infers numeric Rust literals through learner From implementations', () => {
  const program = `#[derive(Debug)]
struct Id(u32);
impl From<u32> for Id { fn from(n: u32) -> Self { Id(n) } }
#[derive(Debug)]
struct Scale(f32);
impl From<f32> for Scale { fn from(n: f32) -> Self { Scale(n) } }
fn show(id: Id) { println!("{:?}", id); }
fn main() {
    show(7.into());
    let scale: Scale = 1.5.into();
    println!("{:?}", scale);
}`;
  expect(executeProgram('rust', program)).toMatchObject({ kind: 'executed', stdout: 'Id(7)\nScale(1.5)\n' });
});

test('enforces Rust trait implementation overlap and orphan rules', () => {
  for (const overlap of ['impl P for W<i32> {}', 'impl<U> P for W<U> {}']) {
    const source = `trait P {}
struct W<T>(T);
impl<T> P for W<T> {}
${overlap}
fn main() {}`;
    expect(executeProgram('rust', source)).toMatchObject({ kind: 'compileError' });
  }
  const orphan = `struct Local;
impl<T> PartialEq<Local> for T { fn eq(&self, _: &Local) -> bool { true } }
fn main() {}`;
  expect(executeProgram('rust', orphan)).toMatchObject({ kind: 'compileError' });

  const valid = `trait P {}
trait Marker {}
struct W<T>(T);
impl<T: Marker> P for W<T> {}
impl P for W<i32> {}
struct Local(i64);
impl PartialEq<Local> for i64 { fn eq(&self, rhs: &Local) -> bool { *self == rhs.0 } }
fn main() {
    println!("{} {}", 2 == Local(2), 4_i64 == Local(3));
}`;
  expect(executeProgram('rust', valid)).toMatchObject({ kind: 'executed', stdout: 'true false\n' });
});

test('releases yielded Rust collection values while their iterator lives', () => {
  const program = `use std::collections::BTreeMap;
fn main() {
    let observer = Turtle::new(1, 0);
    let map = BTreeMap::from([(0, Turtle::new(1, 1)), (1, Turtle::new(2, 2))]);
    for (_, turtle) in map {
        drop(turtle);
        println!("{}", observer.canMoveForward());
    }
    let values = BTreeMap::from([(0, Turtle::new(1, 1))]);
    let mut iter = values.into_values();
    drop(iter.next().unwrap());
    println!("{}", observer.canMoveForward());
    for turtle in Some(Turtle::new(1, 1)) {
        drop(turtle);
        println!("{}", observer.canMoveForward());
    }
    for turtle in [Turtle::new(2, 2), Turtle::new(1, 1)].into_iter().rev() {
        drop(turtle);
        println!("{}", observer.canMoveForward());
    }
}`;
  expect(executeProgram('rust', program)).toMatchObject({ kind: 'executed', stdout: 'true\n'.repeat(6) });
});

test('drops both fields of a partially consumed owning Rust map projection', () => {
  const source = `use std::collections::BTreeMap;
#[derive(PartialEq, Eq, PartialOrd, Ord)]
struct Label(i32);
impl Drop for Label { fn drop(&mut self) { println!("drop {}", self.0); } }
fn main() {
    let map = BTreeMap::from([(Label(1), Label(2)), (Label(3), Label(4))]);
    let mut keys = map.into_keys();
    let key = keys.next().unwrap();
    println!("key {}", key.0);
    drop(keys);
    drop(key);
}`;
  expect(executeProgram('rust', source)).toMatchObject({
    kind: 'executed',
    stdout: 'drop 2\nkey 1\ndrop 3\ndrop 4\ndrop 1\n',
  });
});

test('accumulates Rust outcomes before pulling the next iterator item', () => {
  const sum = rustMain(`let values = [Some(127_i8), Some(1), None];
    let total: Option<i8> = values.into_iter().map(|item| { print!("x"); item }).sum();
    println!("{:?}", total);`);
  const product = rustMain(`let values = [Ok(255_u8), Ok(2), Err(1)];
    let total: Result<u8, i32> = values.into_iter().map(|item| { print!("x"); item }).product();
    println!("{:?}", total);`);
  for (const source of [sum, product]) {
    const execution = executeProgram('rust', source);
    expect(execution).toMatchObject({ kind: 'executed', stdout: 'xx' });
    expect(execution.kind === 'executed' && execution.uncaughtException).toContain('with overflow');
  }
  const early = rustMain(`let items = [Some(Some(1)), Some(None), None];
    let value: Option<Option<i32>> = items.into_iter().map(|item| { print!("x"); item }).sum();
    println!("{:?}", value);`);
  expect(executeProgram('rust', early)).toMatchObject({ kind: 'executed', stdout: 'xxSome(None)\n' });
});

test('clones Rust string iterator search positions and predicate state', () => {
  const program = `fn main() {
    let mut split = "one::two::three".split("::");
    assert_eq!(split.next(), Some("one"));
    let mut fork = split.clone();
    println!("{:?} {:?}", split.next(), fork.next());
    let mut lines = "one\ntwo\nthree".lines();
    assert_eq!(lines.next_back(), Some("three"));
    let mut fork = lines.clone();
    println!("{:?} {:?}", lines.next_back(), fork.next_back());
    let mut calls = 0;
    let mut iter = "abcdefg".split(move |_: char| { calls += 1; calls % 3 == 0 });
    let mut fork = iter.clone();
    println!("{:?} {:?}", iter.next(), fork.next());
}`;
  expect(executeProgram('rust', program)).toMatchObject({
    kind: 'executed',
    stdout: 'Some("two") Some("two")\nSome("two") Some("two")\nSome("ab") Some("ab")\n',
  });
});

test('uses in-scope Rust trait methods before resolving ambiguity', () => {
  const program = `mod first {
    pub trait Extension { fn choose(&self) -> i32; }
    impl Extension for i32 { fn choose(&self) -> i32 { 1 } }
}
mod second {
    pub trait Extension { fn choose(&self) -> i32 { 2 } }
    impl Extension for i32 {}
}
use second::Extension;
fn bounded<T: Extension>(value: T) -> i32 { value.choose() }
fn main() { println!("{} {}", 1_i32.choose(), bounded(2_i32)); }`;
  expect(executeProgram('rust', program)).toMatchObject({ kind: 'executed', stdout: '2 2\n' });
});

test('enforces Rust visibility for updates, constructors and associated constants', () => {
  const declarations = `mod data {
    pub struct Record { pub shown: i32, hidden: i32 }
    pub struct Tuple(i32);
    pub struct Public(pub i32);
    impl Record {
        const HIDDEN: i32 = 7;
        pub const SHOWN: i32 = Self::HIDDEN;
    }
    pub fn record() -> Record { Record { shown: 2, hidden: 3 } }
    pub mod nested {
        pub fn access() -> i32 {
            let tuple = super::Tuple(1);
            let updated = super::Record { shown: 4, ..super::record() };
            tuple.0 + updated.shown + super::Record::HIDDEN
        }
    }
}`;
  for (const body of [
    'let _ = data::Record { shown: 4, ..data::record() };',
    'let constructor = data::Tuple; let _ = constructor(1);',
    'let _ = data::Tuple(1);',
    'let _ = data::Record::HIDDEN;',
  ]) {
    expect(executeProgram('rust', `${declarations}\n${rustMain(body)}`)).toMatchObject({ kind: 'compileError' });
  }
  const visible = rustMain('println!("{} {} {}", data::nested::access(), data::Public(5).0, data::Record::SHOWN);');
  expect(executeProgram('rust', `${declarations}\n${visible}`)).toMatchObject({ kind: 'executed', stdout: '12 5 7\n' });
});

test('validates all bindings in Rust reference and or patterns', () => {
  for (const body of [
    'let source = (String::from("x"), 1); let &(moved, _) = &source; drop(moved);',
    'let source = Some(String::from("x")); let &Some(moved) = &source else { return }; drop(moved);',
    'match (true, 4) { (true, _) | (false, extra) => (), };',
    'let (same, same) = (String::from("a"), String::from("b"));',
    'struct Pair { x: String } let Pair { x: a, x: b } = Pair { x: String::new() };',
  ]) {
    expect(executeProgram('rust', rustMain(body))).toMatchObject({ kind: 'compileError' });
  }
  const valid = rustMain(`let value = (false, 4);
    let &(flag, _) = &value;
    let n = match value { (true, n) | (false, n) => n };
    let n = n + 1;
    println!("{} {}", flag, n);`);
  expect(executeProgram('rust', valid)).toMatchObject({ kind: 'executed', stdout: 'false 5\n' });
});

test('checks generic Rust impl methods against the trait signature', () => {
  const base = `trait Pick { fn size<T>(&self, x: T) -> usize; }
struct Selector;`;
  for (const method of [
    'fn size<T, Extra>(&self, _: T) -> usize { 0 }',
    'fn size<T: std::fmt::Display>(&self, _: T) -> usize { 0 }',
  ]) {
    const source = `${base}\nimpl Pick for Selector { ${method} }\nfn main() {}`;
    expect(executeProgram('rust', source)).toMatchObject({ kind: 'compileError' });
  }
  const valid = `trait Pick { fn size<T: std::fmt::Display>(&self, x: T) -> usize; }
struct Selector;
impl Pick for Selector {
    fn size<Value: std::fmt::Display>(&self, _: Value) -> usize { std::mem::size_of::<Value>() }
}
fn main() { println!("{}", Selector.size(1_u16)); }`;
  expect(executeProgram('rust', valid)).toMatchObject({ kind: 'executed', stdout: '2\n' });
});

test('checks concrete fields of generic Rust derives under their inferred bounds', () => {
  for (const source of [
    '#[derive(Copy, Clone)] struct Packet<T> { data: Vec<T> }',
    '#[derive(PartialEq, Eq)] struct Packet<T> { data: (f32, T) }',
  ]) {
    expect(executeProgram('rust', `${source}\nfn main() {}`)).toMatchObject({ kind: 'compileError' });
  }
  const valid = `#[derive(Copy, Clone, PartialEq, Eq)]
struct Packet<T> { data: (i32, T) }
fn main() {
    let packet = Packet { data: (1, 2) };
    let copy = packet;
    println!("{}", packet == copy);
}`;
  expect(executeProgram('rust', valid)).toMatchObject({ kind: 'executed', stdout: 'true\n' });
});

test('tracks Rust moves and reinitialization by the fields an expression touches', () => {
  const valid = `struct Record { name: String, note: String }
fn main() {
    let mut pair = (String::from("a"), (String::from("b"), String::from("c")));
    let old = pair.1.0;
    pair.1 = (String::from("d"), String::from("e"));
    let dropped = pair.1.1;
    let (keep, _) = pair.1;
    let record = Record { name: old, note: dropped };
    let name = record.name;
    let revised = Record { name: keep, ..record };
    let value = Some(String::from("f"));
    println!("{} {} {} {} {:?}", name, revised.name, revised.note, matches!(value, Some(_)), value);
}`;
  expect(executeProgram('rust', valid)).toMatchObject({
    kind: 'executed',
    stdout: 'b d e true Some("f")\n',
  });
  for (const body of [
    'let value = Some(String::from("a")); matches!(value, Some(x)); println!("{:?}", value);',
    'let mut value = ((String::from("a"),),); let moved = value.0; value.0.0 = String::from("b");',
    'let value = (String::from("a"), 1); let moved = value.0; let (bad, _) = value;',
  ]) {
    expect(executeProgram('rust', rustMain(body))).toMatchObject({ kind: 'compileError' });
  }
});

test('applies Rust blanket and parsing traits to generic helper types', () => {
  const program = `use std::collections::HashMap;
use std::hash::Hash;
use std::str::FromStr;
fn lookup<K: Hash + Eq, V: Copy>(map: &HashMap<K, V>, key: &K) -> Option<V> {
    map.get(key).copied()
}
fn roundtrip<T>(value: T) -> T { T::from(value).into() }
fn parsed<T: FromStr>(source: &str) -> Option<T> { source.parse().ok() }
fn extend<T>(target: &mut Vec<T>, items: Vec<T>) { target.extend(items); }
fn main() {
    let map = HashMap::from([(1, 2)]);
    let mut out = vec![roundtrip(String::from("old"))];
    extend(&mut out, vec![String::from("new")]);
    println!("{:?} {:?} {:?}", lookup(&map, &1), parsed::<f64>("1.5"), out);
}`;
  expect(executeProgram('rust', program)).toMatchObject({
    kind: 'executed',
    stdout: 'Some(2) Some(1.5) ["old", "new"]\n',
  });
});

test('defaults Rust literals in trait arguments before the final solve', () => {
  const program = rustMain(`let int = i64::from(3);
    let float = f64::from(2);
    let values: Vec<_> = vec![1, 2].into_iter().map(i64::from).collect();
    println!("{} {} {:?} {:?}", int, float, Some(3).map(i64::from), values);`);
  expect(executeProgram('rust', program)).toMatchObject({
    kind: 'executed',
    stdout: '3 2 Some(3) [1, 2]\n',
  });
});

test('consumes generic and boxed Rust FnOnce callees', () => {
  const generic = `fn twice<F: FnOnce()>(callback: F) { callback(); callback(); }
fn main() {}`;
  const boxed = rustMain(`let callback: Box<dyn FnOnce()> = Box::new(|| {});
    callback();
    callback();`);
  expect(executeProgram('rust', generic)).toMatchObject({ kind: 'compileError' });
  expect(executeProgram('rust', boxed)).toMatchObject({ kind: 'compileError' });
  const valid = `fn twice<F: FnOnce() + Copy>(callback: F) { callback(); callback(); }
fn main() {
    twice(|| print!("x"));
    let callback: Box<dyn FnOnce()> = Box::new(|| print!("y"));
    callback();
}`;
  expect(executeProgram('rust', valid)).toMatchObject({ kind: 'executed', stdout: 'xxy' });
});

test('uses qualified Rust constants in array types and repeat counts', () => {
  const program = `mod board {
    pub const SIZE: usize = 2;
    pub struct Grid(pub [[u8; Grid::SIZE]; SIZE]);
    impl Grid {
        pub const SIZE: usize = SIZE + 1;
        pub fn new() -> Self { Grid([[7; Self::SIZE]; SIZE]) }
    }
}
fn main() {
    let row = [4; board::Grid::SIZE];
    let width = [0; board::SIZE];
    let grid = board::Grid::new();
    println!("{:?} {} {:?}", row, width.len(), grid.0);
}`;
  expect(executeProgram('rust', program)).toMatchObject({
    kind: 'executed',
    stdout: '[4, 4, 4] 2 [[7, 7, 7], [7, 7, 7]]\n',
  });
});

test('requires Sized for inferred Rust generic arguments', () => {
  const declarations = `fn show<T: std::fmt::Display>(value: &T) { println!("{}", value); }
struct Named<'a, T> { value: &'a T }
struct Tuple<'a, T>(&'a T);`;
  for (const body of ['show("a");', 'let _ = Named { value: "a" };', 'let _ = Tuple("a");']) {
    expect(executeProgram('rust', `${declarations}\n${rustMain(body)}`)).toMatchObject({ kind: 'compileError' });
  }
  const valid = rustMain('show(&"a"); let named = Named { value: &"b" }; println!("{}", named.value);');
  expect(executeProgram('rust', `${declarations}\n${valid}`)).toMatchObject({ kind: 'executed', stdout: 'a\nb\n' });
});

test('validates Rust trait objects in declarations and through supertraits', () => {
  for (const declarations of [
    'trait Object { fn generic<T>(&self, value: T); } struct Holder { object: Box<dyn Object> }',
    'trait Base { fn clone_like(&self) -> Self; } trait Middle: Base {} trait Leaf: Middle {} fn take(_: &dyn Leaf) {}',
    'trait Object { fn compare(&self, other: &Self); } fn take(_: Box<dyn Object>) {}',
    'trait Object: Sized { fn get(&self) -> i32; } struct Holder { object: Box<dyn Object> }',
  ]) {
    expect(executeProgram('rust', `${declarations}\nfn main() {}`)).toMatchObject({ kind: 'compileError' });
  }
  const valid = `trait Object {
    fn excluded<T>(&self, value: T) where Self: Sized;
    fn count(&self) -> i32;
}
struct Holder { object: Box<dyn Object> }
struct Counter;
impl Object for Counter {
    fn excluded<T>(&self, _: T) {}
    fn count(&self) -> i32 { 7 }
}
fn main() {
    let value = Holder { object: Box::new(Counter) };
    println!("{}", value.object.count());
}`;
  expect(executeProgram('rust', valid)).toMatchObject({ kind: 'executed', stdout: '7\n' });
});

test('numbers, escapes, and error values print as rustc prints them', () => {
  const program = `use std::num::IntErrorKind;
fn main() {
    let e = "300".parse::<u8>().unwrap_err();
    println!("{} {}", *e.kind() == IntErrorKind::PosOverflow, std::mem::size_of::<(u8, u32)>());
    println!("{:x?} {:?} {} {}", [255, 16], '\\u{301}', 1.00000005960464477539062500001f32, (1u64 << 60) as f32);
    println!("{:?} {:?}", "a\\rb\\r".lines().collect::<Vec<_>>(), String::from_utf8(vec![255]));
}`;
  expect(executeProgram('rust', program)).toMatchObject({
    kind: 'executed',
    stdout: String.raw`true 8
[ff, 10] '\u{301}' 1.0000001 1152921500000000000
["a\rb\r"] Err(FromUtf8Error { bytes: [255], error: Utf8Error { valid_up_to: 0, error_len: Some(1) } })
`,
  });
});

test.each([
  ['a use after a move', '    let s1 = String::from("a");\n    let s2 = s1;\n    println!("{s1} {s2}");', 4],
  ['a move in an earlier iteration', '    let s = String::from("a");\n    for _ in 0..2 { let t = s; }', 3],
  ['an uninitialized variable', '    let x: i32;\n    if true {}\n    println!("{x}");', 4],
  ['a second assignment to an immutable variable', '    let x = 5;\n    println!("{x}");\n    x = 6;', 4],
  ['a mutable borrow of an immutable variable', '    let v = Vec::new();\n    v.push(1);', 3],
  [
    'a borrow that a later push conflicts with',
    '    let mut v = vec![1];\n    let first = &v[0];\n    v.push(2);\n    println!("{first}");',
    4,
  ],
  ['a move out of a Vec', '    let v = vec![String::new()];\n    let s = v[0];', 3],
  ['a non-exhaustive match', '    let n = 3;\n    match n { 1 => {} }', 3],
  ['arithmetic that always overflows', '    let x: u32 = 3;\n    let y = x - 5;', 3],
  ['arithmetic on an associated constant that overflows', '    let x = i32::MAX + 1;', 2],
  ['a Unicode escape in a byte literal', String.raw`    let byte = b'\u{41}';`, 2],
  ['a local Copy derive without Clone', '    #[derive(Copy)]\n    struct Number(i32);', 3],
  [
    'mutation during a live reference cast',
    '    let mut x = 1;\n    let borrowed = &x as &i32;\n    x = 2;\n    println!("{}", borrowed);',
    4,
  ],
  [
    'mutation during a live array-to-slice cast',
    '    let mut values = [1, 2];\n    let slice = &values as &[i32];\n    values[0] = 2;\n    println!("{}", slice[0]);',
    4,
  ],
  ['a non-ASCII byte literal', "    let byte = b'é';", 2],
  ['an out-of-range hex escape in a character literal', String.raw`    let char = '\xFF';`, 2],
  [
    'index made out of bounds by compound assignment',
    '    let a = [1, 2, 3];\n    let mut i = 2;\n    i += 1;\n    println!("{}", a[i]);',
    5,
  ],
  [
    'overflow in compound assignment',
    '    let mut x = u8::MAX;\n    x += 1;\n    let value = x;\n    println!("{}", value);',
    3,
  ],
  ['a literal out of its type', '    let x: u8 = 256;', 2],
  [
    'a borrow through a reference that a later push conflicts with',
    '    let mut v = vec![1];\n    let r = &mut v;\n    let first = &r[0];\n    r.push(2);\n    println!("{first}");',
    5,
  ],
  ['a method of signed integers on an unsigned one', '    let d = 3usize - 1;\n    println!("{}", d.abs());', 3],
  ['a derive whose field lacks the trait', '', 4, 'struct Id;\n#[derive(Debug)]\nstruct P {\n    id: Id,\n}'],
  [
    'a method of a trait that is not in scope',
    '    println!("{}", zoo::Dog.speak());',
    7,
    'mod zoo {\n    pub trait Speak { fn speak(&self) -> String; }\n    pub struct Dog;\n    impl Speak for Dog { fn speak(&self) -> String { "woof".into() } }\n}',
  ],
  [
    'a second call of an FnOnce closure',
    '    let v = vec![String::new()];\n    let f = move || v;\n    f();\n    f();',
    5,
  ],
  [
    'a trait method implemented with another receiver type',
    '',
    3,
    'trait State { fn finish(self: Box<Self>); }\nstruct S;\nimpl State for S { fn finish(self) {} }',
  ],
  [
    'a trait method implemented with another return type',
    '',
    6,
    'trait Shape {\n    fn area(&self) -> f64;\n}\nstruct Sq;\nimpl Shape for Sq {\n    fn area(&self) -> i32 { 1 }\n}',
  ],
  [
    'a borrow that an if-let pattern binds, used after a push',
    '    let mut v = vec![1];\n    if let Some(x) = v.first() {\n        v.push(2);\n        println!("{x}");\n    }',
    4,
  ],
  [
    'a closure that borrows a variable a later push changes',
    '    let mut v = vec![1];\n    let c = || v.len();\n    v.push(2);\n    println!("{}", c());',
    4,
  ],
  ['a slice method whose argument reads the receiver', '    let mut v = vec![1, 2];\n    v.swap(0, v.len() - 1);', 3],
  [
    'a reference to a variable that goes out of scope',
    '    let r;\n    {\n        let x = 5;\n        r = &x;\n    }\n    println!("{r}");',
    5,
  ],
  [
    'the length of an iterator that does not know it',
    '    let s = String::from("hello");\n    println!("{}", s.chars().len());',
    3,
  ],
  [
    'an iterator of another type assigned to a variable',
    '    let v = vec![1, 2, 3];\n    let mut it = v.iter();\n    it = v.iter().skip(1);\n    println!("{:?}", it.next());',
    4,
  ],
  [
    'a closure called twice that a match in it moves a capture out of',
    '    let name = Some(String::from("a"));\n    let take = || match name {\n        Some(n) => n,\n        None => String::new(),\n    };\n    take();\n    take();',
    8,
  ],
  [
    'a closure that modifies through a captured &mut but is not declared mut',
    '    let mut v = vec![1];\n    let r = &mut v;\n    let c = || r.push(2);\n    c();',
    5,
  ],
  [
    'arithmetic on a mut variable assigned once that always overflows',
    '    let mut x: u8 = 255;\n    let y = x + 1;',
    3,
  ],
  [
    'arithmetic on a variable reassigned in the same basic block that always overflows',
    '    let mut x: i32 = 0;\n    x = i32::MAX;\n    let y = x + 1;',
    4,
  ],
  ['an associated function of a trait that is not in scope', '    let n = i32::from_str("4");', 2],
  [
    'a method that two traits in scope both have',
    '    Human.fly();',
    7,
    'trait Pilot { fn fly(&self); }\ntrait Wizard { fn fly(&self); }\nstruct Human;\nimpl Pilot for Human { fn fly(&self) {} }\nimpl Wizard for Human { fn fly(&self) {} }',
  ],
  [
    'arrays of different lengths compared with ==',
    '    let a = [1, 2];\n    let b = [1, 2, 3];\n    let c = a == b;',
    4,
  ],
  [
    "a parse error that ? cannot convert to the function's error type",
    '    let _ = f("1");',
    2,
    'fn f(s: &str) -> Result<f64, std::num::ParseIntError> {\n    let x: f64 = s.parse()?;\n    Ok(x)\n}',
  ],
  [
    "an operator's result whose type a closure's parameter decides only after it is used",
    '    let add = |a, b| a + b;\n    let x: u8 = add(200, 50);',
    2,
  ],
  ['a & pattern where the default binding mode borrows (edition 2024)', '    for (a, &b) in &vec![(1, &2)] {}', 2],
  [
    'a key that borrows from the element in sort_by_key',
    '    let mut v = vec![String::from("a")];\n    v.sort_by_key(|s| s);',
    3,
  ],
  ['trim_matches with a string pattern', '    let t = "xxaxx".trim_matches("xx");', 2],
  ['mismatched types', '    let x: i32 = "a";', 2],
])('rustc rejects %s before running', (_name, body, row, items = '') => {
  const execution = executeProgram('rust', rustMain(body, items));
  expect(execution.kind).toBe('compileError');
  expect(execution.kind === 'compileError' && execution.diagnostics[0].row + 1).toBe(row);
});

test('borrows end where non-lexical lifetimes end them, as rustc ends them', () => {
  const program = `fn first<'a, 'b>(x: &'a str, _y: &'b str) -> &'a str {
    x
}
struct P {
    name: String,
    age: u32,
}
fn main() {
    let mut v = vec![1, 2, 3];
    let r = &v[0];
    if v.len() > 5 { println!("{r}"); } else { v.push(4); }
    let words = vec![" a ", "b "];
    let trimmed: Vec<&str> = words.iter().map(|w| w.trim()).collect();
    let moved = words;
    let a = String::from("a");
    let mut b = String::from("b");
    let f = first(&a, &b);
    b.push('!');
    let p = P { name: String::from("n"), age: 3 };
    let P { name, age: _ } = p;
    let opt: Option<String> = None;
    if let Some(s) = opt { println!("{s}"); } else { println!("{:?}", opt); }
    let mut x = vec![1];
    let mut y = vec![2];
    std::mem::swap(&mut x, &mut y);
    println!("{:?} {:?} {:?} {} {} {} {} {:?} {:?}", v, trimmed, moved, f, b, name, p.age, x, y);
}`;
  expect(executeProgram('rust', program)).toMatchObject({
    kind: 'executed',
    stdout: 'None\n[1, 2, 3, 4] ["a", "b"] [" a ", "b "] a b! n 3 [2] [1]\n',
    uncaughtException: undefined,
  });
});

test('iterators go backwards, clone, print, and have the types std gives them, as rustc runs them', () => {
  const program = `use std::iter::Peekable;
use std::str::Chars;
struct Lexer<'a> {
    chars: Peekable<Chars<'a>>,
}
fn main() {
    let v = vec![1, 2, 3, 4, 5];
    let a: Vec<_> = v.iter().take(2).rev().collect();
    let b: Vec<_> = (0..10).step_by(3).rev().collect();
    let c: Vec<_> = v.iter().zip(["a", "b", "c"].iter()).rev().collect();
    let mut it = v.iter();
    it.next();
    let copy = it.clone();
    it.next();
    let d: Vec<i32> = vec![[1, 2], [3, 4]].into_iter().flatten().collect();
    let mut lexer = Lexer { chars: "xy".chars().peekable() };
    let first = lexer.chars.peek().copied();
    println!("{:?} {:?} {:?} {} {} {:?} {:?}", a, b, c, copy.len(), it.len(), d, first);
    println!("{:?} {:?}", v.iter().skip(3), "hi".chars().rev());
}`;
  expect(executeProgram('rust', program)).toMatchObject({
    kind: 'executed',
    stdout: `[2, 1] [9, 6, 3, 0] [(3, "c"), (2, "b"), (1, "a")] 4 3 [1, 2, 3, 4] Some('x')
Skip { iter: Iter([1, 2, 3, 4, 5]), n: 3 } Rev { iter: Chars(['h', 'i']) }
`,
    uncaughtException: undefined,
  });
});

test('values coerce where rustc coerces them: branches, elements, arguments, and casts', () => {
  const program = `use std::fmt::Display;
fn get(s: &String) -> Result<&str, String> {
    Ok(s)
}
fn make(c: bool) -> Box<dyn Display> {
    if c { Box::new(1) } else { Box::new("two") }
}
fn main() {
    let owned = String::from("o");
    let a = if owned.is_empty() { "lit" } else { &owned };
    let b = match owned.len() {
        1 => &owned,
        _ => "other",
    };
    let c = [&owned, "x"];
    let d: Option<&str> = Some(&owned);
    let e: Option<Box<dyn Display>> = Some(Box::new(2.5));
    let f = Box::new(3) as Box<dyn Display>;
    println!("{} {} {:?} {:?} {:?} {} {} {} {}", a, b, c, d, get(&owned), e.unwrap(), f, make(true), make(false));
}`;
  expect(executeProgram('rust', program)).toMatchObject({
    kind: 'executed',
    stdout: 'o o ["o", "x"] Some("o") Ok("o") 2.5 3 1 two\n',
    uncaughtException: undefined,
  });
});

test('closures are Copy or Clone as what they capture is, and copies keep their own state', () => {
  const program = `fn twice<F: Fn() -> i32>(f: F) -> i32 {
    f() + f()
}
fn main() {
    let k = 5;
    let f = || k * 2;
    let s = String::from("ab");
    let g = move || s.len();
    let h = g.clone();
    let mut n = 0;
    let mut c = move || {
        n += 1;
        n
    };
    let mut d = c;
    println!("{} {} {} {} {} {} {} {}", twice(f), twice(f), g(), h(), c(), c(), d(), n);
}`;
  expect(executeProgram('rust', program)).toMatchObject({
    kind: 'executed',
    stdout: '20 20 2 2 1 2 1 0\n',
    uncaughtException: undefined,
  });
});

test('std traits apply as std implements them: generic iterators, blanket impls, Rhs, and the impl a number fits', () => {
  const program = `use std::collections::{HashMap, HashSet};
use std::fmt::Display;
use std::str::FromStr;
trait Describe {
    fn describe(&self) -> String;
}
impl Describe for u8 {
    fn describe(&self) -> String { format!("u8 {}", self) }
}
struct Meters(i32);
impl PartialEq<i32> for Meters {
    fn eq(&self, other: &i32) -> bool { self.0 == *other }
}
fn largest<I>(it: I) -> Option<I::Item> where I: Iterator, I::Item: Ord { it.max() }
fn total<I: IntoIterator<Item = u32>>(items: I) -> u32 { items.into_iter().sum() }
fn evens(n: u32) -> impl Iterator<Item = u32> { (0..n).filter(|x| x % 2 == 0) }
fn show<T: Display>(t: T) -> String { t.to_string() }
fn describe<T: Describe>(t: T) -> String { t.describe() }
fn main() {
    println!("{:?} {} {:?}", largest("bca".chars()), total(evens(7)), evens(5).collect::<Vec<_>>());
    println!("{} {} {}", show(4), describe(5), Meters(5) == 5);
    println!("{:?} {:?}", f64::from_str("1.5"), vec![[1, 2], [3, 4]].concat());
    let a: HashSet<i32> = [1, 2].into_iter().collect();
    let b: HashSet<i32> = [2, 3].into_iter().collect();
    let mut both: Vec<i32> = (&a & &b).into_iter().collect();
    both.sort();
    println!("{:?} {} {}", both, vec![1, 2] == [1, 2], &vec![1, 2][..] == [1, 2]);
    let mut m: HashMap<&str, i32> = HashMap::new();
    m.insert("k", 1);
    println!("{:?}", m.entry("k"));
    println!("{:?}", m.entry("z"));
}`;
  expect(executeProgram('rust', program)).toMatchObject({
    kind: 'executed',
    stdout:
      "Some('c') 12 [0, 2, 4]\n4 u8 5 true\nOk(1.5) [1, 2, 3, 4]\n[2] true true\n" +
      'Entry(OccupiedEntry { key: "k", value: 1, .. })\nEntry(VacantEntry("z"))\n',
    uncaughtException: undefined,
  });
});

test('sorts, max_by, dedup_by_key, and zip call closures in the order and number std does', () => {
  const program = `fn main() {
    let mut v: Vec<i32> = (0..40).map(|i| (i * 37) % 41).collect();
    let mut count = 0;
    v.sort_by(|a, b| { count += 1; a.cmp(b) });
    let mut w: Vec<(i32, i32)> = (0..30).map(|i| ((i * 7) % 3, i)).collect();
    w.sort_unstable_by_key(|p| p.0);
    println!("{} {:?}", count, w.iter().map(|p| p.1).collect::<Vec<_>>());
    let mut small = vec![3, 1, 2];
    small.sort_by(|a, b| { print!("{}{} ", a, b); a.cmp(b) });
    let m = [3, 1, 2].iter().max_by(|a, b| { print!("{}{} ", a, b); a.cmp(b) });
    let mut d = vec![1, 1, 2, 3, 3];
    d.dedup_by_key(|x| { print!("k{} ", x); *x / 2 });
    let z: Vec<(i32, i32)> = [1, 2, 3].iter().map(|x| { print!("a{} ", x); *x }).zip([10].iter().copied()).collect();
    println!("{:?} {:?} {:?}", m, d, z);
}`;
  expect(executeProgram('rust', program)).toMatchObject({
    kind: 'executed',
    stdout:
      '233 [0, 6, 9, 3, 12, 15, 21, 24, 18, 27, 4, 7, 1, 10, 13, 19, 22, 16, 25, 28, 5, 2, 8, 11, 14, 20, 17, 23, 26, 29]\n' +
      '13 23 21 31 32 k1 k1 k2 k1 k3 k2 k3 k2 a1 Some(3) [1, 2] [(1, 10)]\n',
    uncaughtException: undefined,
  });
});

test('capacities grow and sizes lay out as std and rustc make them', () => {
  const program = `use std::collections::HashMap;
use std::mem::size_of;
enum Message { Quit, Move { x: i32, y: i32 }, Write(String) }
fn main() {
    let mut v: Vec<i32> = Vec::new();
    for i in 0..5 { v.push(i); print!("{} ", v.capacity()); }
    let evens: Vec<i32> = (0..10).filter(|x| x % 2 == 0).collect();
    let mut s = String::with_capacity(3);
    s.push_str("abcd");
    let mut m: HashMap<i32, i32> = HashMap::new();
    m.insert(1, 1);
    println!("{} {} {}", evens.capacity(), s.capacity(), m.capacity());
    println!("{} {} {} {}", size_of::<Option<bool>>(), size_of::<Option<String>>(), size_of::<Message>(), size_of::<(u8, u32, u8)>());
}`;
  expect(executeProgram('rust', program)).toMatchObject({
    kind: 'executed',
    stdout: '4 4 4 4 8 8 8 3\n1 24 24 8\n',
    uncaughtException: undefined,
  });
});

test('closures, sums of Results, arrays, ranges, moved Strings, and zips run as rustc runs them', () => {
  const program = `fn make() -> String {
    let mut t = String::with_capacity(9);
    t.push('a');
    t
}
fn main() {
    let square = |x| x * x;
    let w: Vec<i32> = vec![1, 2, 3].iter().map(square).collect();
    let s: Result<i32, String> = vec![Ok(1), Ok(2)].into_iter().sum();
    let a = [1, 2, 3].map(|x| x * 10);
    let names = vec![make()];
    let z: Vec<(i32, i32)> = [1, 2, 3].iter().map(|&x| { print!("L{} ", x); x }).zip([7, 8].iter().map(|&x| x).take(1)).collect();
    println!("{:?} {:?} {:?} {} {} {:?}", w, s, a, (1..4).eq(vec![1, 2, 3]), names[0].capacity(), z);
}`;
  expect(executeProgram('rust', program)).toMatchObject({
    kind: 'executed',
    stdout: 'L1 [1, 4, 9] Ok(3) [10, 20, 30] true 9 [(1, 7)]\n',
    uncaughtException: undefined,
  });
});

test('iterators print the state rustc prints with {:?}, also when cloned', () => {
  const program = `use std::collections::{BTreeSet, VecDeque};
fn main() {
    let mut s = "a,b".split(',');
    s.next();
    println!("{:?}", s);
    println!("{:?}", "xxa".split("xx"));
    let mut d: VecDeque<i32> = VecDeque::with_capacity(2);
    d.push_back(1);
    d.push_front(0);
    println!("{:?}", d.iter());
    let a: BTreeSet<i32> = [1, 2].into();
    let b: BTreeSet<i32> = [2, 3].into();
    println!("{:?}", a.union(&b));
    let mut c = [1, 2].iter().cycle().skip_while(|&&x| x < 2);
    c.next();
    println!("{:?}", c.clone());
}`;
  expect(executeProgram('rust', program)).toMatchObject({
    kind: 'executed',
    stdout: `Split(SplitInternal { start: 2, end: 3, matcher: CharSearcher { haystack: "a,b", finger: 2, finger_back: 3, needle: ',', utf8_size: 1, utf8_encoded: [44, 0, 0, 0] }, allow_trailing_empty: true, finished: false })
Split(SplitInternal { start: 0, end: 3, matcher: StrSearcher { haystack: "xxa", needle: "xx", searcher: TwoWay(TwoWaySearcher { crit_pos: 0, crit_pos_back: 2, period: 1, byteset: 72057594037927936, position: 0, end: 3, memory: 0, memory_back: 2 }) }, allow_trailing_empty: true, finished: false })
Iter([0], [1])
Union(MergeIterInner(Iter([1, 2]), Iter([2, 3]), None))
SkipWhile { iter: Cycle { orig: Iter([1, 2]), iter: Iter([]) }, flag: true }
`,
    uncaughtException: undefined,
  });
});

test.each([
  ['an unavailable string method', '    let escaped = "abc".escape_debug();'],
  [
    'an unavailable slice method reached through Vec',
    '    let mut values = vec![1, 1, 2]; let _ = values.select_nth_unstable(1);',
  ],
  ['available-in-Rust deque append', 'let mut a = std::collections::VecDeque::from([1]); a.append(&mut a.clone());'],
  ['atomics (stage D)', '    let n = std::sync::atomic::AtomicUsize::new(0);'],
  [
    'a receive found while running that only a waiting thread could send to',
    `    let (tx1, rx1) = std::sync::mpsc::channel();
    let (tx2, rx2) = std::sync::mpsc::channel();
    tx1.send(0).unwrap();
    let h = std::thread::spawn(move || for v in rx1 { tx2.send(v).unwrap(); });
    rx2.recv().unwrap();
    drop(tx1);
    h.join().unwrap();`,
  ],
])('%s are unavailable', (_name, body, items = '') => {
  const execution = executeProgram('rust', rustMain(body, items));
  expect(execution.kind).toBe('compileError');
  expect(execution.kind === 'compileError' && execution.diagnostics[0].message).toMatch(
    /この採点環境では使えません(?:）)?。$/
  );
});

test.each(['(0..2_000_000).nth(1_000_000)', '(0..2_000_000).take(1).next_back()'])(
  'iterator traversal counts skipped items against the operation limit: %s',
  (expression) => {
    expect(executeProgram('rust', rustMain(`    let item = ${expression};`))).toEqual({
      kind: 'limitExceeded',
      limit: 'operations',
    });
  }
);

test('nested loops with stable ownership states compile and run within the operation budget', () => {
  const body = `${'for _ in 0..1 {'.repeat(18)}
    println!("done");
    ${'}'.repeat(18)}`;
  expect(executeProgram('rust', rustMain(body))).toMatchObject({
    kind: 'executed',
    stdout: 'done\n',
    uncaughtException: undefined,
  });
});

test.each(['println!', 'vec!'])('bounds the depth of reparsed Rust %s arguments', (macro) => {
  const expression = Array.from({ length: 9500 }, () => '1').join('+');
  const args = macro === 'println!' ? `"{}", ${expression}` : expression;
  const program = rustMain(`${macro}(${args});`);
  expect(executeProgram('rust', program)).toMatchObject({
    kind: 'compileError',
    diagnostics: [{ row: 1, message: expect.stringContaining('入れ子が深すぎます') }],
  });
});

test('loan analysis leaves the execution budget available to straight-line programs', () => {
  const statements = Array.from(
    { length: 140 },
    (_, index) => `v.push(${index}); let n${index} = v.len(); total += n${index};`
  );
  const program = rustMain(`let mut v = Vec::new(); let mut total = 0;
${statements.join('\n')}
println!("{}", total);`);
  expect(executeProgram('rust', program)).toMatchObject({ kind: 'executed', stdout: '9870\n' });
});

test('an endless loop stops at the operation limit', () => {
  expect(executeProgram('rust', rustMain('    let mut i: u64 = 0;\n    loop { i = i.wrapping_add(1); }'))).toEqual({
    kind: 'limitExceeded',
    limit: 'operations',
  });
});

test.each([
  ['a doubled String', 'let mut s = String::from("ab"); for _ in 0..40 { s = s.clone() + &s; }'],
  ['a String written to', 'let mut s = String::from("ab"); for _ in 0..40 { let t = s.clone(); s.push_str(&t); }'],
  ['a formatted String', 'let mut s = String::from("ab"); for _ in 0..40 { s = format!("{s}{s}"); }'],
  ['a wide format', 'let w = 100_000_000; let s = format!("{:>w$}", 1);'],
  ['a precise float', 'println!("{:.100000000}", 1.0);'],
  ['nested Vecs', 'let v = vec![vec![0u8; 10_000]; 10_000];'],
  ['nested arrays', 'let a = [[0u8; 10_000]; 10_000];'],
  [
    'implicit copies of aggregates',
    'let a = [0u8; 1000]; let mut copies = Vec::new(); for _ in 0..1001 { copies.push(a); }',
  ],
  ['default values for nested arrays', 'let a: [[[[i32; 32]; 32]; 32]; 32] = Default::default();'],
  [
    'elements added to a heap',
    'let _allocated = vec![0; 999_990]; let mut h = std::collections::BinaryHeap::new(); h.extend(0..20);',
  ],
  [
    'entries added to a map',
    'let _allocated = vec![0; 999_990]; let mut m = std::collections::HashMap::new(); m.extend((0..6).zip(0..6));',
  ],
  [
    'materialized borrowed collection iterators',
    'let _allocated = vec![0; 999_960]; let s: std::collections::HashSet<_> = (0..15).collect(); let a = s.iter(); let b = s.iter(); println!("{} {}", a.len(), b.len());',
  ],
  [
    'owned hash set operator results',
    'let _allocated = vec![0; 999_945]; let a: std::collections::HashSet<_> = (0..15).collect(); let b: std::collections::HashSet<_> = (15..30).collect(); let _union = &a | &b;',
  ],
  ['a trailing format literal', `let s = format!("{}{}", "a".repeat(999_000), "${'b'.repeat(1024)}");`],
  [
    'materialized UTF-8 bytes',
    'let s = "é".repeat(300_000); let t = "è".repeat(300_000); let _a = s.as_bytes(); let _b = t.as_bytes();',
  ],
  ['a concatenated Vec', 'let mut v = vec![1u8]; for _ in 0..40 { v = [v.clone(), v.clone()].concat(); }'],
  ['clones of a Vec', 'let v = vec![0u8; 900_000]; let mut w = Vec::new(); for _ in 0..100 { w.push(v.clone()); }'],
])('%s stops at the memory limit', (_name, body) => {
  const execution = executeProgram('rust', rustMain(`    ${body}`));
  expect(execution.kind === 'executed' && execution.uncaughtException).toMatch(
    /^memory allocation of \d+ bytes failed\n/
  );
});

test.each([
  ['replacements', 'let s = "ab".repeat(400_000); for _ in 0..100 { let _ = s.replace("a", "c"); }'],
  ['case mappings', 'let s = "é".repeat(900_000); for _ in 0..100 { let _ = s.to_uppercase(); }'],
  ['clones of a String', 'let s = "a".repeat(900_000); for _ in 0..1000 { let _ = s.clone(); }'],
])('%s of long strings stop at the operation limit', (_name, body) => {
  expect(executeProgram('rust', rustMain(`    ${body}`))).toEqual({ kind: 'limitExceeded', limit: 'operations' });
});

test('capacities that overflow panic as std and hashbrown do', () => {
  const vec = executeProgram(
    'rust',
    rustMain('    let s = String::with_capacity(usize::MAX);\n    println!("{}", s.len());')
  );
  expect(vec).toMatchObject({
    kind: 'executed',
    uncaughtException: `thread 'main' (1) panicked at /rustc/58cf8f9c35b355199727627d07ae34a4e2846d67/library/alloc/src/raw_vec/mod.rs:28:5:
capacity overflow
note: run with \`RUST_BACKTRACE=1\` environment variable to display a backtrace`,
  });
  const table = executeProgram(
    'rust',
    rustMain(
      '    let m: std::collections::HashMap<u8, u8> = std::collections::HashMap::with_capacity(usize::MAX);\n    println!("{}", m.len());'
    )
  );
  expect(table).toMatchObject({
    kind: 'executed',
    uncaughtException: `thread 'main' (1) panicked at /rust/deps/hashbrown-0.17.1/src/raw.rs:36:40:
Hash table capacity overflow
note: run with \`RUST_BACKTRACE=1\` environment variable to display a backtrace`,
  });
});

test('unused inherent associated type declarations report the unstable feature', () => {
  for (const declaration of [
    'struct Item; impl Item { type Output = i32; }',
    'struct Item<T>(T); impl<T> Item<T> { type Output = T; }',
  ]) {
    expect(executeProgram('rust', rustMain('', declaration))).toMatchObject({
      kind: 'compileError',
      diagnostics: [expect.objectContaining({ message: expect.stringContaining('E0658') })],
    });
  }
});

test('macro matchers reject duplicate bindings anywhere in one rule', () => {
  for (const matcher of [
    '($x:ident, $x:ident)',
    '($x:ident, ($ x:ident))',
    '($($ x:ident),*; $x:ident)',
    '($x:ident, $ r#x:ident)',
    '($é:ident, $e\u0301:ident)',
    '($x:ident, ($ /* nested /* comment */ */ r#x:ident))',
    ...['\u0085', '\u200E', '\u200F'].map((space) => `($x:ident, $${space}r#x:ident)`),
  ]) {
    expect(
      executeProgram('rust', rustMain('', `macro_rules! pick { ${matcher} => { stringify!($x) } }`))
    ).toMatchObject({
      kind: 'compileError',
      diagnostics: [expect.objectContaining({ message: expect.stringContaining('が2回束縛されています') })],
    });
  }

  const program = rustMain(
    'println!("{} {} {}", pick!(left), pick!(3), pick!(@right));',
    'macro_rules! pick { ($ /* binding */ x:ident) => { stringify!($x) }; ($x:literal) => { stringify!($ /* use */ x) }; (@$é:ident) => { stringify!($e\u0301) } }'
  );
  expect(executeProgram('rust', program)).toMatchObject({ kind: 'executed', stdout: 'left 3 right\n' });
});

test('optional macro repetitions reject a separator on either side of a rule', () => {
  for (const rule of ['($($value:literal),?) => { 0 $(+ $value)? }', '($($value:literal)?) => { 0 $(+ $value),? }']) {
    expect(executeProgram('rust', rustMain('', `macro_rules! optional { ${rule} }`))).toMatchObject({
      kind: 'compileError',
      diagnostics: [expect.objectContaining({ message: expect.stringContaining('区切り記号を書けません') })],
    });
  }

  const program = rustMain(
    'println!("{} {}", optional!(), optional!(4));',
    'macro_rules! optional { ($($value:literal)?) => { 0 $(+ $value)? } }'
  );
  expect(executeProgram('rust', program)).toMatchObject({ kind: 'executed', stdout: '0 4\n' });
  for (const space of ['\u0085', '\u200E', '\u200F']) {
    expect(executeProgram('rust', program.replaceAll(')?', `)${space}?`))).toMatchObject({
      kind: 'executed',
      stdout: '0 4\n',
    });
  }
});

test('format macros require Rust string literals without a C or byte prefix', () => {
  const forward = 'macro_rules! render { ($text:literal) => { println!($text) } }';
  for (const body of ['println!(c"hello");', 'let _ = format!(c"hello");', 'panic!(c"hello");', 'render!(c"hello");']) {
    expect(executeProgram('rust', rustMain(body, forward))).toMatchObject({
      kind: 'compileError',
      diagnostics: [expect.objectContaining({ message: expect.stringContaining('書式の文字列') })],
    });
  }
  expect(executeProgram('rust', rustMain('render!("hello");', forward))).toMatchObject({
    kind: 'executed',
    stdout: 'hello\n',
  });
});

test('explicit bindings cannot reuse the name of an in-scope constant', () => {
  const items = 'mod limits { pub const LIMIT: i32 = 3; } use limits::LIMIT;';
  for (const body of [
    'match 8 { ref LIMIT => println!("{}", LIMIT) }',
    'let ref mut LIMIT = 8;',
    'let mut LIMIT = 8;',
    'let LIMIT @ _ = 8;',
  ]) {
    expect(executeProgram('rust', rustMain(body, items))).toMatchObject({
      kind: 'compileError',
      diagnostics: [expect.objectContaining({ message: expect.stringContaining('E0530') })],
    });
  }
  const program = rustMain('match 8 { LIMIT => println!("limit"), _ => println!("other") }', items);
  expect(executeProgram('rust', program)).toMatchObject({ kind: 'executed', stdout: 'other\n' });
});

test('requires structural equality for constants used in Rust patterns', () => {
  const program = `mod cases {
    pub struct Manual(pub i32);
    impl PartialEq for Manual { fn eq(&self, other: &Self) -> bool { self.0 == other.0 } }
    pub const WRAPPED: (Manual,) = (Manual(1),);
    pub const EMPTY: Option<Manual> = None;
}
fn main() {
    match (cases::Manual(1),) { cases::WRAPPED => (), _ => () }
}`;
  expect(executeProgram('rust', program)).toMatchObject({ kind: 'compileError' });
  expect(
    executeProgram(
      'rust',
      program.replace(
        'match (cases::Manual(1),) { cases::WRAPPED => (), _ => () }',
        'match None::<cases::Manual> { cases::EMPTY => println!("empty"), _ => () }'
      )
    )
  ).toMatchObject({ kind: 'executed', stdout: 'empty\n' });
});

test('requires Rust unit enum variant names in patterns to resolve', () => {
  const program = `enum Direction { Up, Down }
fn main() {
    let d = Direction::Down;
    println!("{}", match &d { Up => 1, Direction::Down => 2, _ => 3 });
}`;
  expect(executeProgram('rust', program)).toMatchObject({ kind: 'compileError' });
  expect(executeProgram('rust', program.replace('Up =>', 'Direction::Up =>'))).toMatchObject({
    kind: 'executed',
    stdout: '2\n',
  });
});

test('drops Rust turtles moved into coerced owners', () => {
  const program = `trait Contents {}
struct Owner { turtle: Turtle }
impl Contents for Owner {}
fn main() {
    let input = Box::new(Owner { turtle: Turtle::new(1, 1) });
    {
        let erased: Box<dyn Contents> = input;
    }
    let turtles = vec![Turtle::new(2, 2)];
    {
        let zipped = (0..1).zip(turtles);
    }
}`;
  expect(executeProgram('rust', program)).toMatchObject({ kind: 'executed', finalTurtles: [] });
});

test('retains Rust turtles still owned by iterator adapters', () => {
  const program = `fn main() {
    let first = vec![Turtle::new(1, 1)];
    let second = vec![Turtle::new(2, 2)];
    let chained = first.into_iter().chain(second);
    let mut flattened = vec![vec![Turtle::new(3, 3), Turtle::new(4, 4)]].into_iter().flatten();
    { let drawn = flattened.next(); }
}`;
  const result = executeProgram('rust', program);
  expect(result.kind === 'executed' && result.finalTurtles.map(({ x }) => x).toSorted((a, b) => a - b)).toEqual([
    1, 2, 4,
  ]);
});

test('uses empty slices after a Rust inclusive range is exhausted', () => {
  const program = rustMain(`let mut range = 0usize..=1;
    range.next();
    range.next();
    println!("{:?} {:?}", &vec![10, 20, 30][range.clone()], "abc".get(range));
    let mut within_char = 0usize..=0;
    within_char.next();
    println!("{:?}", "é".get(within_char));`);
  expect(executeProgram('rust', program)).toMatchObject({ kind: 'executed', stdout: '[] Some("")\nNone\n' });
});

test('uses Rust heterogeneous equality through nested containers and generic bounds', () => {
  const program = `fn equal<T: PartialEq<U>, U>(a: &T, b: &U) -> bool { a == b }
fn main() {
    let values = vec![vec![1, 2], vec![3, 4]];
    assert_eq!(values, [[1, 2], [3, 4]]);
    println!("{}", equal(&values, &vec![[1, 2], [3, 4]]));
    println!("{}", vec![vec![String::from("a")]] == [["a"]]);
}`;
  expect(executeProgram('rust', program)).toMatchObject({ kind: 'executed', stdout: 'true\ntrue\n' });
});

test('forwards Rust callable trait bounds through captures, references, and boxes', () => {
  const program = `fn once<F: FnOnce()>(callback: F) {
    let wrapper = || callback();
    wrapper();
}
fn shared<F: Fn()>(callback: F) { callback(); }
fn by_ref<F: Fn()>(callback: &F) { shared(callback); }
fn main() {
    once(|| println!("once"));
    by_ref(&|| println!("shared"));
    let boxed: Box<dyn Fn()> = Box::new(|| println!("boxed"));
    shared(boxed);
}`;
  expect(executeProgram('rust', program)).toMatchObject({ kind: 'executed', stdout: 'once\nshared\nboxed\n' });
  const mutable = program.replace('F: FnOnce()>(callback: F)', 'F: FnMut()>(mut callback: F)');
  expect(executeProgram('rust', mutable)).toMatchObject({ kind: 'compileError' });
});

test('drops Rust turtles moved out of Box storage', () => {
  const program = rustMain(
    `let wrapped = Box::new(Owner { turtle: Turtle::new(1, 1) });
    let boxed = Box::new(Turtle::new(2, 2));
    { let first = wrapped.turtle; let second = *boxed; }`,
    'struct Owner { turtle: Turtle }'
  );
  expect(executeProgram('rust', program)).toMatchObject({ kind: 'executed', finalTurtles: [] });
});

test('validates Rust constant initializers before normal execution', () => {
  const valid = `const LENGTH: usize = "hi".len();
const EMPTY: Vec<u8> = vec![];
const VALUE: Option<u16> = Some(2);
fn main() {
    println!("{} {} {} {}", LENGTH, EMPTY.len(), VALUE.is_some(), std::mem::size_of::<u32>());
}`;
  expect(executeProgram('rust', valid)).toMatchObject({ kind: 'executed', stdout: '2 0 true 4\n' });
  for (const value of ['side_effect()', '{ println!("called"); 2 }']) {
    const invalid = `fn side_effect() -> i32 { println!("called"); 2 }
struct Record;
impl Record { const INITIAL: i32 = ${value}; }
fn main() {}`;
    expect(executeProgram('rust', invalid)).toMatchObject({ kind: 'compileError' });
  }
});

test('enforces Rust restricted visibility for paths and imports', () => {
  const program = `mod parent {
    pub mod child {
        pub(super) fn message() { println!("visible"); }
        pub(self) fn hidden() {}
    }
    pub(self) use child::message as alias;
    pub fn allowed() { alias(); }
}
fn main() { parent::allowed(); }`;
  for (const source of [program, program.replace('pub(super)', 'pub(/* scope */ in crate:: /* module */ parent)')]) {
    expect(executeProgram('rust', source)).toMatchObject({ kind: 'executed', stdout: 'visible\n' });
    for (const call of ['parent::child::message()', 'parent::child::hidden()', 'parent::alias()']) {
      expect(executeProgram('rust', source.replace('parent::allowed()', call))).toMatchObject({ kind: 'compileError' });
    }
  }
});

test('rejects ambiguous Rust glob imports and accepts two routes to one item', () => {
  const program = `mod a { pub fn show() { println!("a"); } }
mod b { pub fn show() { println!("b"); } }
use a::*;
use b::*;
fn main() { show(); }`;
  expect(executeProgram('rust', program)).toMatchObject({ kind: 'compileError' });
  const reexport = program.replace('pub fn show() { println!("b"); }', 'pub use super::a::show;');
  expect(executeProgram('rust', reexport)).toMatchObject({ kind: 'executed', stdout: 'a\n' });
});

test('resolves Rust trait calls through argument types and impl bounds', () => {
  const program = `struct Name(String);
impl From<Name> for String { fn from(n: Name) -> String { n.0 } }
impl PartialEq<Name> for i32 {
    fn eq(&self, n: &Name) -> bool { *self == n.0.len() as i32 }
}
trait Mark {}
trait Mode { fn value(&self) -> i32; }
struct Tagged;
impl Mark for Tagged {}
struct Wrapped<T>(T);
impl<T: Mark> Mode for Wrapped<T> { fn value(&self) -> i32 { 1 } }
impl Mode for Wrapped<i32> { fn value(&self) -> i32 { 2 } }
fn inspect<T: Mode>(value: T) -> i32 { value.value() }
fn main() {
    let n = Name(String::from("Ann"));
    println!("{} {} {}", 3i32.eq(&n), 3i32.eq(&3), String::from(n));
    println!("{} {}", inspect(Wrapped(42)), inspect(Wrapped(Tagged)));
}`;
  expect(executeProgram('rust', program)).toMatchObject({
    kind: 'executed',
    stdout: 'true true Ann\n2 1\n',
  });
});

test('rejects Rust trait overlap with implicit impls and ambiguity among bounds', () => {
  const conflicts = [
    '#[derive(Clone)] struct S; impl Clone for S { fn clone(&self) -> S { S } } fn main() {}',
    'struct S; impl<T> From<T> for S { fn from(_: T) -> S { S } } fn main() {}',
    `trait A { fn show(&self); }
trait B { fn show(&self); }
fn show<T: A + B>(value: &T) { value.show(); }
fn main() {}`,
    `trait A { fn show(&self); }
trait B { fn show(&self); }
fn show<T: A + B>(value: &T) { T::show(value); }
fn main() {}`,
  ];
  for (const program of conflicts) expect(executeProgram('rust', program)).toMatchObject({ kind: 'compileError' });
});

test('keeps Rust trait object captures borrowed until their owner drops', () => {
  const program = rustMain(`let mut source = 5;
    let original = &mut source;
    let saved: (Box<dyn Fn() -> i32>,) = (Box::new(|| *original),);
    println!("{}", (saved.0)());
    let next: &mut i32 = original;
    println!("{}", next);`);
  expect(executeProgram('rust', program)).toMatchObject({ kind: 'compileError' });
  const released = program.replace('let next:', 'drop(saved.0); let next:');
  expect(executeProgram('rust', released)).toMatchObject({ kind: 'executed', stdout: '5\n5\n' });
});

test('reborrows Rust references passed to associated method receivers', () => {
  const program = rustMain(`let mut values = vec![1];
    let receiver = &mut values;
    Vec::push(receiver, 2);
    Vec::push(receiver, 3);
    println!("{:?}", values);`);
  expect(executeProgram('rust', program)).toMatchObject({ kind: 'executed', stdout: '[1, 2, 3]\n' });
});

test('keeps Rust trait comparison operands borrowed until the comparison', () => {
  const program = rustMain(`let mut items = vec![1];
    let equal = items == { items.push(2); vec![1, 2] };
    println!("{}", equal);`);
  expect(executeProgram('rust', program)).toMatchObject({ kind: 'compileError' });
  const primitive = rustMain(`let mut value = 1;
    let equal = value == { value = 2; 1 };
    println!("{} {}", equal, value);`);
  expect(executeProgram('rust', primitive)).toMatchObject({ kind: 'executed', stdout: 'true 2\n' });
});

test('resolves raw Rust identifiers by their names', () => {
  const program = `mod r#scope {
    pub struct r#Record { pub r#data: i32 }
    impl Record { pub fn r#get(&self) -> i32 { self.data } }
}
use scope::r#Record as r#Name;
fn main() {
    let record = Name { r#data: 3 };
    let Name { data: r#type } = record;
    println!("{type} {}", record.get());
}`;
  expect(executeProgram('rust', program)).toMatchObject({ kind: 'executed', stdout: '3 3\n' });
});

test('Rust rejects unsupported error-level lint changes at the attribute', () => {
  for (const level of ['deny', 'forbid']) {
    const program = `#![${level}(unused_must_use)]
fn main() { std::fs::write("note", "hi"); }`;
    expect(executeProgram('rust', program)).toMatchObject({
      kind: 'compileError',
      diagnostics: [
        expect.objectContaining({ row: 0, message: expect.stringContaining('この採点環境では使えません') }),
      ],
    });
  }
  const allowed = `#![warn(unused_must_use)]
#![deny(arithmetic_overflow, clippy::pedantic, reason = "checked")]
fn main() { println!("ok"); }`;
  expect(executeProgram('rust', allowed)).toMatchObject({ kind: 'executed', stdout: 'ok\n' });
});

test('reports a Rust three-dot range as a compile error', () => {
  expect(executeProgram('rust', rustMain('for value in 0...3 { println!("{}", value); }'))).toMatchObject({
    kind: 'compileError',
  });
});

test('formats a Rust radix sign ahead of prefixes and zero padding', () => {
  const program = rustMain(`println!("{:+x} {:+#x} {:+#08x} {:+x} {:+x?}", 254, 254, 254, -15i8, 254);
    println!("{:+e} {:+?} {:+x?} {:+}", f64::NAN, 254, -15i8, -0.0);`);
  expect(executeProgram('rust', program)).toMatchObject({
    kind: 'executed',
    stdout: '+fe +0xfe +0x000fe +f1 +fe\nNaN +254 +f1 -0\n',
  });
});

test('uses computed Rust constants to check exhaustive structural patterns', () => {
  const branches = [
    'if let Some(true) = Some(true) { (true, false) } else { (false, false) }',
    "if true == true && 'a' < 'b' { (true, false) } else { (false, false) }",
    'match Some(true) { Some(value) => (value, false), None => (false, false) }',
  ];
  for (const branch of branches) {
    const program = `const CASE: (bool, bool) = ${branch};
fn main() {
    match (true, false) { CASE => println!("hit"), (false, _) => (), (true, true) => () }
}`;
    expect(executeProgram('rust', program)).toMatchObject({ kind: 'executed', stdout: 'hit\n' });
  }
});

test('CStr byte slices share their backing storage with and without the terminator', () => {
  const program = rustMain(`for text in [c"", cr"abc"] {
      let bytes = text.to_bytes();
      let terminated = text.to_bytes_with_nul();
      assert!(bytes.as_ptr() == terminated.as_ptr());
      assert!(terminated.as_ptr() == text.to_bytes_with_nul().as_ptr());
      println!("{:?} {:?} {} {} {:?}", text, terminated, text.count_bytes(), text.is_empty(), text.to_str().unwrap());
  }`);
  expect(executeProgram('rust', program)).toMatchObject({
    kind: 'executed',
    uncaughtException: undefined,
    stdout: '"" [0] 0 true ""\n"abc" [97, 98, 99, 0] 3 false "abc"\n',
  });
});

test('C string literals provide static data in constant initializers', () => {
  const program = rustMain('    assert_eq!(TEXT.to_bytes(), b"hello");', 'const TEXT: &std::ffi::CStr = c"hello";');
  expect(executeProgram('rust', program)).toMatchObject({ kind: 'executed', uncaughtException: undefined });
});

test('opaque Rust native types require their public constructors', () => {
  for (const value of [
    'std::sync::Mutex::<i32>',
    'std::sync::Arc::<i32>',
    'std::sync::mpsc::Sender::<i32>',
    'std::future::Ready::<i32>',
    'std::cell::Cell::<i32> { inner: () }',
  ]) {
    expect(executeProgram('rust', rustMain(`let _value = ${value};`))).toMatchObject({ kind: 'compileError' });
  }
  const program = rustMain(
    `let lock = Arc::new(Mutex::new(3));
     *lock.lock().unwrap() += 2;
     let (send, receive) = std::sync::mpsc::channel();
     send.send(*lock.lock().unwrap()).unwrap();
     println!("{} {:?}", receive.recv().unwrap(), std::sync::mpsc::RecvError);`,
    'use std::sync::{Arc, Mutex};'
  );
  expect(executeProgram('rust', program)).toMatchObject({ kind: 'executed', stdout: '5 RecvError\n' });
});

test('a borrowed result elides its lifetime from a pinned receiver', () => {
  const program = rustMain(
    '    let mut s = S(2); *Pin::new(&mut s).value() = 5; assert_eq!(s.0, 5);',
    `use std::pin::Pin;
struct S(i32);
impl S { fn value(self: Pin<&mut Self>) -> &mut i32 { &mut self.get_mut().0 } }`
  );
  expect(executeProgram('rust', program)).toMatchObject({ kind: 'executed', uncaughtException: undefined });
  const twoInputs = program
    .replace('Pin<&mut Self>)', 'Pin<&mut Self>, other: &mut i32)')
    .replace('.value()', '.value(&mut 0)');
  expect(executeProgram('rust', twoInputs)).toMatchObject({ kind: 'executed', uncaughtException: undefined });
  expect(executeProgram('rust', twoInputs.replace('&mut self.get_mut().0', 'other')).kind).toBe('compileError');
});

test('accepts Rust const numeric methods and rejects destruction of values in const scopes', () => {
  const program = `const VALUE: i32 = 2_i32.pow(3) + i32::abs(-3);
const EMPTY: Vec<u16> = { let result = Vec::new(); result };
const NO_DROP: () = { let _value: Option<String> = None; };
static TEXT: String = String::new();
const fn get() -> &'static String { &TEXT }
const DISCARDED: () = { _ = TEXT; _ = *get(); };
fn main() { println!("{} {}", VALUE, EMPTY.len()); }`;
  expect(executeProgram('rust', program)).toMatchObject({ kind: 'executed', stdout: '11 0\n' });
  for (const invalid of [
    'const INVALID: usize = Vec::<u16>::new().as_slice().len();',
    'const INVALID: () = { let _value = Vec::<i32>::new(); };',
    'const INVALID: () = { let _ = String::new(); };',
    'const INVALID: () = { _ = String::new(); };',
  ]) {
    expect(executeProgram('rust', invalid + '\n' + program)).toMatchObject({ kind: 'compileError' });
  }
});

test('validates Rust match ergonomics, wildcard reads, and floating constants', () => {
  const program = `#[derive(Debug)] enum Direction { Up, Down }
fn main() {
    let item = Some(Direction::Down);
    match &item { Some(Down) => println!("{:?}", Down), None => () }
    let moved = String::from("a");
    drop(moved);
    let _ = moved;
    match moved { _ => println!("discarded") }
}`;
  expect(executeProgram('rust', program)).toMatchObject({ kind: 'executed', stdout: 'Down\ndiscarded\n' });
  const nan = `const NAN: (f64, bool) = (0.0 / 0.0, true);
fn main() { match (0.0, true) { NAN => (), _ => () } }`;
  expect(executeProgram('rust', nan)).toMatchObject({ kind: 'compileError' });
});

test('requires Rust collection bounds for keyed methods while leaving construction unbounded', () => {
  const program = `use std::collections::{BTreeMap, HashSet};
use std::hash::Hash;
fn count<T: Ord>(map: &BTreeMap<T, i32>) -> usize { map.range(..).count() }
fn union<T: Eq + Hash>(set: &HashSet<T>) -> usize { set.union(set).count() }
fn main() {
    let empty = BTreeMap::<f64, i32>::new();
    println!("{} {} {}", empty.len(), count(&BTreeMap::from([(1, 2)])), union(&HashSet::from([1, 2])));
}`;
  expect(executeProgram('rust', program)).toMatchObject({ kind: 'executed', stdout: '0 1 2\n' });
  for (const bound of ['T: Ord', 'T: Eq + Hash']) {
    expect(executeProgram('rust', program.replace(bound, 'T'))).toMatchObject({ kind: 'compileError' });
  }
});

test('drops Vec elements rejected by retain before the next predicate', () => {
  for (const [constructor, method] of [
    ['vec![Turtle::new(1, 6), Turtle::new(1, 5)]', 'retain'],
    ['vec![Turtle::new(1, 6), Turtle::new(1, 5)]', 'retain_mut'],
  ]) {
    const program = rustMain(`let mut turtles = ${constructor};
    turtles.${method}(|turtle| turtle.canMoveForward());
    println!("{}", turtles.len());`);
    const execution = executeProgram('rust', program);
    expect(execution).toMatchObject({ kind: 'executed', stdout: '1\n', finalTurtles: [{ x: 1, y: 5 }] });
  }
});

test('checks Rust enum constructor bounds for inline and where declarations', () => {
  for (const declaration of ['enum Case<T: Clone> { Some(T) }', 'enum Case<T> where T: Clone { Some(T) }']) {
    const program = declaration + '\nstruct Value(i32);\nfn main() { let _ = Case::Some(Value(1)); }';
    expect(executeProgram('rust', program)).toMatchObject({ kind: 'compileError' });
    expect(executeProgram('rust', program.replace('struct Value', '#[derive(Clone)] struct Value'))).toMatchObject({
      kind: 'executed',
    });
  }
});

test('releases Rust borrows when an owning callback is replaced', () => {
  const program = rustMain(`let mut source = 5;
    let original = &mut source;
    let mut callback: Box<dyn Fn() -> i32> = Box::new(|| *original);
    println!("{}", callback());
    callback = Box::new(|| 2);
    let next: &mut i32 = original;
    println!("{}", next);`);
  expect(executeProgram('rust', program)).toMatchObject({ kind: 'executed', stdout: '5\n5\n' });
  const conditional = program.replace('callback = Box::new(|| 2);', 'if false { callback = Box::new(|| 2); }');
  expect(executeProgram('rust', conditional)).toMatchObject({ kind: 'compileError' });
});

test('keeps Rust callback borrows through nested owners and collection insertion', () => {
  for (const [owner, call] of [
    ['let values: Vec<Box<dyn Fn() -> i32>> = vec![Box::new(|| *original)];', 'values[0]()'],
    ['let mut values: Vec<Box<dyn Fn() -> i32>> = vec![]; values.push(Box::new(|| *original));', 'values[0]()'],
    ['let values: Box<Box<dyn Fn() -> i32>> = Box::new(Box::new(|| *original));', '(**values)()'],
  ]) {
    const drawing = `${owner} println!("{}", ${call});`;
    const program = rustMain(`let mut source = 5;
    let original = &mut source;
    ${drawing}
    let next: &mut i32 = original;
    println!("{}", next);`);
    expect(executeProgram('rust', program)).toMatchObject({ kind: 'compileError' });
    expect(executeProgram('rust', program.replace(drawing, `{ ${drawing} }`))).toMatchObject({
      kind: 'executed',
      stdout: '5\n5\n',
    });
  }
});

test('tracks active Rust const variants through declarations and assignment', () => {
  const program = `const FIRST: () = { let mut value: Option<String> = None; value = None; };
const SECOND: () = { let (value, n) = (None::<String>, 1); };
fn main() { println!("ok"); }`;
  expect(executeProgram('rust', program)).toMatchObject({ kind: 'executed', stdout: 'ok\n' });
  const assignedOwned = program.replace('value = None; };', 'value = Some(String::new()); };');
  expect(executeProgram('rust', assignedOwned)).toMatchObject({ kind: 'compileError' });
});

test('matches constants by path while evaluating Rust structural constants', () => {
  const program = `const ON: bool = true;
const CASE: (bool, bool) = match true { ON => (true, false), _ => (false, false) };
fn main() { match (true, false) { CASE => println!("hit"), (false, _) => (), (true, true) => () } }`;
  expect(executeProgram('rust', program)).toMatchObject({ kind: 'executed', stdout: 'hit\n' });
});

test('parses Rust loop results that start with operators and closures', () => {
  const program = rustMain(`let n = 7;
    let reference = loop { break &n; };
    let signed = loop { break -(2 - 1); };
    let callback = loop { break || 6; };
    let branch = if loop { break true; } { 3 } else { 4 };
    println!("{} {} {} {}", reference, signed, callback(), branch);`);
  expect(executeProgram('rust', program)).toMatchObject({ kind: 'executed', stdout: '7 -1 6 3\n' });
});

test('preserves reference reborrows when classifying Rust closures', () => {
  const program = rustMain(`let mut values = vec![1];
    let reference = &mut values;
    let mut append = || Vec::push(reference, 2);
    append();
    append();
    let mut text = String::new();
    let reference = &mut text;
    let mut extend = || String::push_str(reference, "x");
    extend();
    extend();
    println!("{:?} {}", values, text);`);
  expect(executeProgram('rust', program)).toMatchObject({ kind: 'executed', stdout: '[1, 2, 2] xx\n' });

  const consumesReference = rustMain(
    'let mut value = 1; let reference = &mut value; let consume = || take(reference); consume(); consume();',
    'fn take<T>(_: T) {}'
  );
  expect(executeProgram('rust', consumesReference).kind).toBe('compileError');
});

test('preserves visibility for tuple fields and resolves aliases of prelude names', () => {
  const modules = `mod parent {
      pub mod child {
        pub struct Restricted(pub(super) i32);
        pub struct Private(pub(self) i32);
        pub fn make() -> Restricted { Restricted(3) }
      }
      pub fn read() -> i32 { child::make().0 + child::Restricted(4).0 }
    }`;
  const valid = rustMain('let v: V<i32> = vec![parent::read()]; println!("{:?}", v);', `use Vec as V; ${modules}`);
  expect(executeProgram('rust', valid)).toMatchObject({ kind: 'executed', stdout: '[7]\n' });
  expect(executeProgram('rust', rustMain('let _ = parent::child::make().0;', modules)).kind).toBe('compileError');
  expect(executeProgram('rust', rustMain('let _ = parent::child::Private(1);', modules)).kind).toBe('compileError');
});

test('enforces Rust collection bounds in method signatures and generic conversions', () => {
  const imports = 'use std::collections::{HashSet, HashMap, BinaryHeap};';
  for (const body of [
    'let _: HashSet<f64> = [1.0].into_iter().collect();',
    'let _ = HashMap::from([(1.0_f64, 2)]);',
    'let _ = BinaryHeap::from(vec![1.0_f64]);',
  ]) {
    expect(executeProgram('rust', rustMain(body, imports)).kind).toBe('compileError');
  }
  const valid = rustMain('let m = HashMap::from([(1, 2)]); println!("{:?}", m.get(&1));', imports);
  expect(executeProgram('rust', valid)).toMatchObject({ kind: 'executed', stdout: 'Some(2)\n' });
});

test('finds and folds Rust iterator elements in reverse order', () => {
  const program = rustMain(`let mut values = [1, 2, 3, 4].into_iter().filter(|n| *n < 4);
    println!("{:?} {:?}", values.rfind(|n| *n % 2 == 0), values.rfind(|n| *n % 2 == 0));
    println!("{}", [1, 2, 3].into_iter().rfold(0, |acc, n| acc * 10 + n));`);
  expect(executeProgram('rust', program)).toMatchObject({ kind: 'executed', stdout: 'Some(2) None\n321\n' });
  expect(executeProgram('rust', rustMain('let _ = (0..).rfold(0, |acc, n| acc + n);')).kind).toBe('compileError');
});

test('returns borrowed Rust slice partitions and preserves mutations through them', () => {
  const program = rustMain(`let mut values = [1, 2, 3];
    let (a, b) = values.split_at(1);
    println!("{:?} {:?}", a, b);
    println!("{:?} {:?}", values.split_first(), values.split_last());
    let (a, b) = values.split_at_mut(1);
    a[0] = 4;
    b[0] = 5;
    println!("{:?}", values);`);
  expect(executeProgram('rust', program)).toMatchObject({
    kind: 'executed',
    stdout: '[1] [2, 3]\nSome((1, [2, 3])) Some((3, [1, 2]))\n[4, 5, 3]\n',
  });
});

test('rejects initializer panics in unused Rust constants before main runs', () => {
  for (const declaration of [
    'const BAD: i8 = 127_i8.pow(2);',
    'struct S; impl S { const BAD: i32 = i32::abs(i32::MIN); }',
    'const BAD: i32 = 1_i32.checked_div(0).unwrap();',
  ]) {
    expect(executeProgram('rust', rustMain('println!("main");', declaration)).kind).toBe('compileError');
  }
  const valid = rustMain('println!("{}", EMPTY.len());', 'const EMPTY: Vec<i32> = Vec::new();');
  expect(executeProgram('rust', valid)).toMatchObject({ kind: 'executed', stdout: '0\n' });
});

test('enforces Rust ADT trait bounds wherever a generic type is written', () => {
  const declaration = 'struct S<T> where T: Copy { value: T }';
  for (const usage of ['fn read(_: S<String>) {}', 'struct Holder { value: Option<S<String>> }']) {
    expect(executeProgram('rust', rustMain('', `${declaration} ${usage}`)).kind).toBe('compileError');
  }
  const valid = rustMain(
    'println!("{}", read(S { value: 4 }));',
    `${declaration} fn read<T: Copy>(s: S<T>) -> T { s.value }`
  );
  expect(executeProgram('rust', valid)).toMatchObject({ kind: 'executed', stdout: '4\n' });
});

test('selects the Rust trait bound that agrees with the call signature', () => {
  const declarations = `trait A<T> { fn get(&self) -> T; fn make(value: T) -> T; }
    trait Both: A<bool> + A<i32> {}
    struct S;
    impl A<bool> for S { fn get(&self) -> bool { true } fn make(value: bool) -> bool { value } }
    impl A<i32> for S { fn get(&self) -> i32 { 3 } fn make(value: i32) -> i32 { value } }
    impl Both for S {}`;
  const valid = rustMain(
    'println!("{:?}", run(&S));',
    `${declarations}
      fn run<X: Both>(x: &X) -> (i32, bool) {
        let number: i32 = x.get();
        let flag: bool = X::make(false);
        (number, flag)
      }`
  );
  expect(executeProgram('rust', valid)).toMatchObject({ kind: 'executed', stdout: '(3, false)\n' });
  for (const bounds of ['A<i32> + A<bool>', 'A<bool> + A<i32>', 'Both']) {
    const ambiguous = rustMain('', `${declarations} fn run<X: ${bounds}>(x: &X) { let _ = x.get(); }`);
    expect(executeProgram('rust', ambiguous).kind).toBe('compileError');
  }
});

test('validates Rust String mutation ranges before checking UTF-8 boundaries', () => {
  const invalidRanges = [
    ['drain(9..)', 'core/src/slice/index.rs:1020:55', 'range start index 9 out of range for slice of length 6'],
    ['drain(2..9)', 'core/src/slice/index.rs:1009:51', 'range end index 9 out of range for slice of length 6'],
    ['drain(3..2)', 'core/src/slice/index.rs:1020:55', 'slice index starts at 3 but ends at 2'],
    [
      'replace_range(..=usize::MAX, "a")',
      'core/src/slice/index.rs:1005:52',
      'range end index 18446744073709551615 out of range for slice of length 6',
    ],
    ['drain(..2)', 'src/main.rs:', 'assertion failed: self.is_char_boundary(end)'],
    ['replace_range(2.., "a")', 'src/main.rs:', 'start of range should be a character boundary'],
    ['replace_range(..2, "a")', 'src/main.rs:', 'end of range should be a character boundary'],
  ];
  for (const [call, location, message] of invalidRanges) {
    const result = executeProgram('rust', rustMain(`let mut s = String::from("héllo"); s.${call};`));
    expect(result).toMatchObject({ kind: 'executed', uncaughtException: expect.stringContaining(location) });
    expect(result).toMatchObject({ uncaughtException: expect.stringContaining(message) });
  }
  const program = rustMain(`let mut s = String::from("aé🐢z");
    let removed: String = s.drain(1..3).collect();
    s.replace_range(1..=4, "b");
    println!("{} {}", removed, s);`);
  expect(executeProgram('rust', program)).toMatchObject({ kind: 'executed', stdout: 'é abz\n' });
});

test('uses the Rust panic text for the slice clone implementation and deque index', () => {
  for (const [body, items, message] of [
    [
      '[0, 0].clone_from_slice(&[1]);',
      '',
      'copy_from_slice: source slice length (1) does not match destination slice length (2)',
    ],
    [
      '[String::new(), String::new()].clone_from_slice(&[String::new()]);',
      '',
      'destination and source slices have different lengths',
    ],
    [
      '[Manual, Manual].clone_from_slice(&[Manual]);',
      'struct Manual; impl Copy for Manual {} impl Clone for Manual { fn clone(&self) -> Self { *self } }',
      'destination and source slices have different lengths',
    ],
  ]) {
    expect(executeProgram('rust', rustMain(body, items))).toMatchObject({
      kind: 'executed',
      uncaughtException: expect.stringContaining(message),
    });
  }
  for (const [args, line, index] of [
    ['2, 3', 1030, 'i'],
    ['0, 2', 1031, 'j'],
  ] as const) {
    const program = rustMain(`std::collections::VecDeque::from([1, 2]).swap(${args});`);
    expect(executeProgram('rust', program)).toMatchObject({
      kind: 'executed',
      uncaughtException: expect.stringContaining(
        `alloc/src/collections/vec_deque/mod.rs:${line}:9:\nassertion failed: ${index} < self.len()`
      ),
    });
  }
});

test('formats fieldless Rust derives independently of Debug width', () => {
  const program = rustMain(
    `println!("[{:>6?}] [{:<7?}] [{:>8?}] [{:>8?}] [{:>4?}] [{:>8?}]",
       Unit, Direction::North, std::cmp::Ordering::Less, None::<i32>, (), vec![Direction::East]);`,
    '#[derive(Debug)] struct Unit; #[derive(Debug)] enum Direction { North, East }'
  );
  expect(executeProgram('rust', program)).toMatchObject({
    kind: 'executed',
    stdout: '[Unit] [North] [Less] [None] [  ()] [[East]]\n',
  });
});

test('uses evaluated Rust constants for pattern validation and coverage', () => {
  for (const [constant, value] of [
    ['const N: f32 = f32::NAN.abs();', '0.0_f32'],
    ['const N: Option<[f64; 2]> = Some([0.0, f64::NAN.copysign(-1.0)]);', 'Some([0.0; 2])'],
  ]) {
    const program = rustMain(`match ${value} { N => (), _ => () }`, constant);
    expect(executeProgram('rust', program)).toMatchObject({
      kind: 'compileError',
      diagnostics: [expect.objectContaining({ message: expect.stringContaining('NaN') })],
    });
  }
  const valid = rustMain(
    'match Some(true) { YES => println!("yes"), Some(false) | None => () }',
    'const YES: Option<bool> = Some((-1_i32).abs() == 1);'
  );
  expect(executeProgram('rust', valid)).toMatchObject({ kind: 'executed', stdout: 'yes\n' });
});

test('validates Rust associated constants at their concrete instantiations', () => {
  const declarations = `struct S<T>(T);
    impl<T> S<T> { const BAD: i8 = i8::abs(i8::MIN); const SIZE: usize = std::mem::size_of::<T>(); }
    fn bad<T>() -> i8 { S::<T>::BAD }`;
  for (const value of ['S::<i32>::BAD', 'bad::<i32>()']) {
    expect(executeProgram('rust', rustMain(`println!("before"); println!("{}", ${value});`, declarations)).kind).toBe(
      'compileError'
    );
  }
  const valid = rustMain('println!("{} {}", S::<i16>::SIZE, S::<u64>::SIZE);', declarations);
  expect(executeProgram('rust', valid)).toMatchObject({ kind: 'executed', stdout: '2 8\n' });
});

test('checks destruction of the active variant in each Rust const array element', () => {
  const valid = rustMain('println!("ok");', 'const X: () = { let unused = ([None::<String>, None],); };');
  expect(executeProgram('rust', valid)).toMatchObject({ kind: 'executed', stdout: 'ok\n' });
  const discardedString = rustMain('', 'const X: () = { let unused = [None, Some(String::new())]; };');
  expect(executeProgram('rust', discardedString).kind).toBe('compileError');
});

test('uses the comparison trait bounds of the Rust BTree keys', () => {
  const program = rustMain(
    `let set = BTreeSet::from([1]);
    let map = BTreeMap::from([(1, 2)]);
    println!("{} {} {}", same(&set, &set), precedes(&map, &map), BTreeSet::<f64>::new() == BTreeSet::new());`,
    `use std::collections::{BTreeMap, BTreeSet};
      fn same<K: PartialEq>(a: &BTreeSet<K>, b: &BTreeSet<K>) -> bool { a == b }
      fn precedes<K: PartialOrd, V: PartialOrd>(a: &BTreeMap<K, V>, b: &BTreeMap<K, V>) -> bool { a < b }`
  );
  expect(executeProgram('rust', program)).toMatchObject({ kind: 'executed', stdout: 'true false true\n' });
});

test('iterates borrowed Rust collections of boxed trait objects', () => {
  const program = rustMain(
    'let values: Vec<Box<dyn ToString>> = vec![Box::new(7)]; print_slice(&values); print_vec(&values);',
    `fn print_slice(values: &[Box<dyn ToString>]) {
        for value in values { println!("{}", value.to_string()); }
      }
      fn print_vec(values: &Vec<Box<dyn ToString>>) {
        for value in values { println!("{}", value.to_string()); }
      }`
  );
  expect(executeProgram('rust', program)).toMatchObject({ kind: 'executed', stdout: '7\n7\n' });
});

test('clones owned Rust iterator sources and peeked items with their own types', () => {
  const program = rustMain(`let mut pairs = vec![(1, "a"), (2, "b")].into_iter().enumerate().peekable();
    println!("{:?}", pairs.peek());
    let copy: Vec<_> = pairs.clone().collect();
    let original: Vec<_> = pairs.collect();
    println!("{:?} {:?}", copy, original);

    let zipped = (0..2).zip(vec!["x", "y"]);
    println!("{:?} {:?}", zipped.clone().collect::<Vec<_>>(), zipped.collect::<Vec<_>>());

    let flat = std::iter::once(vec![7]).chain(std::iter::once(vec![8])).flatten().enumerate();
    println!("{:?} {:?}", flat.clone().collect::<Vec<_>>(), flat.collect::<Vec<_>>());`);
  expect(executeProgram('rust', program)).toMatchObject({
    kind: 'executed',
    stdout:
      'Some((0, (1, "a")))\n' +
      '[(0, (1, "a")), (1, (2, "b"))] [(0, (1, "a")), (1, (2, "b"))]\n' +
      '[(0, "x"), (1, "y")] [(0, "x"), (1, "y")]\n' +
      '[(0, 7), (1, 8)] [(0, 7), (1, 8)]\n',
  });
});

test('reborrows Rust closure captures for generic and boxed callable arguments', () => {
  const wrap = `let mut value = 0;
    let reference = &mut value;
    let mut run = || callback(reference);
    run();
    run();
    println!("{}", value);`;
  for (const kind of ['Fn', 'FnMut']) {
    const header = kind === 'FnMut' ? 'mut callback' : 'callback';
    const program = rustMain('wrap(|value| *value += 1);', `fn wrap<F: ${kind}(&mut i32)>(${header}: F) { ${wrap} }`);
    expect(executeProgram('rust', program)).toMatchObject({ kind: 'executed', stdout: '2\n' });
  }
  const boxed = rustMain(`let callback: Box<dyn Fn(&mut i32)> = Box::new(|value: &mut i32| *value += 1); ${wrap}`);
  expect(executeProgram('rust', boxed)).toMatchObject({ kind: 'executed', stdout: '2\n' });
});

test('imports Rust block items and aliases through their lexical scopes', () => {
  const program = rustMain(`use String as Text;
    use Text as Label;
    struct Pair(i32);
    use Pair as Local;
    {
      use Label as Caption;
      use Local as Counter;
      let count = Counter(3);
      println!("{} {}", Caption::from("count"), count.0);
    }`);
  expect(executeProgram('rust', program)).toMatchObject({ kind: 'executed', stdout: 'count 3\n' });
  expect(executeProgram('rust', rustMain('struct Local; { pub use Local as Public; }')).kind).toBe('compileError');
  expect(executeProgram('rust', rustMain('use B as A; use A as B;')).kind).toBe('compileError');
});

test('instantiates the item type of a Rust generic opaque iterator at each call', () => {
  const program = `fn main() {
      let numbers = reversed(vec![1, 2]);
      println!("{:?}", numbers.collect::<Vec<_>>());
      for ch in iterable(vec!['a', 'b']) { println!("{}", ch); }
      let selected = if true { reversed(vec![3]) } else { reversed(vec![4]) };
      println!("{:?}", selected.collect::<Vec<_>>());
    }
    fn reversed<T>(items: Vec<T>) -> impl Iterator<Item = T> { items.into_iter().rev() }
    fn iterable<T>(items: Vec<T>) -> impl IntoIterator<Item = T> { items }`;
  expect(executeProgram('rust', program)).toMatchObject({ kind: 'executed', stdout: '[2, 1]\na\nb\n[3]\n' });
});

test('uses Rust Zip indexed formatting only when its owned elements are Copy', () => {
  const program = rustMain(`let mut pairs = vec![1, 2, 3].into_iter().zip(vec!["a", "b", "c"]);
    pairs.next();
    println!("{:?} {:?} {}", pairs, [1, 2].into_iter().zip([3, 4]), pairs.clone().count());
    println!("{:?}", vec![String::from("a")].into_iter().zip(vec![1]));
    println!("{:?}", vec![1].into_iter().map(|n| n + 1).zip([2]));`);
  expect(executeProgram('rust', program)).toMatchObject({
    kind: 'executed',
    stdout: 'Zip Zip 2\nZip { a: IntoIter(["a"]), b: IntoIter([1]) }\nZip\n',
  });
});

test('validates Rust generic constants reached through trait objects', () => {
  const declarations = `struct S<T>(T);
    impl<T> S<T> { const BAD: i8 = 127_i8.pow(2); }
    trait Read { fn read(&self) -> i8; }
    trait Sub: Read {}
    impl<T> Read for S<T> { fn read(&self) -> i8 { Self::BAD } }
    impl<T> Sub for S<T> {}
    fn bad<T>() -> i8 { S::<T>::BAD }`;
  for (const body of [
    'let object: Box<dyn Sub> = Box::new(S(1)); println!("before"); println!("{}", object.read());',
    'let value = S(1); let object: &dyn Read = &value; println!("{}", object.read());',
    'let bad = bad::<i32>; println!("{}", bad());',
  ]) {
    expect(executeProgram('rust', rustMain(body, declarations)).kind).toBe('compileError');
  }
  const unused = rustMain('let _value = S(1); let _function = bad::<i32>;', declarations);
  expect(executeProgram('rust', unused)).toMatchObject({ kind: 'executed', stdout: '' });
});

test('validates Rust constant match coverage before evaluating a referenced initializer', () => {
  const invalid = [
    'const X: i32 = match true { false => 1 };',
    'const X: i32 = match false { true => 1 }; const Y: i32 = X;',
  ];
  expect(executeProgram('rust', rustMain('println!("main");', invalid[0]))).toMatchObject({
    kind: 'compileError',
    diagnostics: [expect.objectContaining({ message: expect.stringContaining('match') })],
  });
  expect(executeProgram('rust', rustMain('match 1 { Y => (), _ => () }', invalid[1]))).toMatchObject({
    kind: 'compileError',
    diagnostics: [expect.objectContaining({ message: expect.stringContaining('match') })],
  });
  const valid = rustMain(
    'println!("{}", X);',
    'const YES: bool = 1_i32.abs() == 1; const X: i32 = match true { false => 0, YES => 2 };'
  );
  expect(executeProgram('rust', valid)).toMatchObject({ kind: 'executed', stdout: '2\n' });
});

test('reborrows Rust references through value-producing argument expressions', () => {
  for (const [argument, expected] of [
    ['{ print!("arg "); reference }', 'arg arg 2\n'],
    ['if choose { reference } else { reference }', '2\n'],
    ['match choose { true => { reference }, false => reference }', '2\n'],
  ]) {
    const program = rustMain(
      'wrap(true, |value| *value += 1);',
      `fn wrap<F: Fn(&mut i32)>(choose: bool, callback: F) {
        let mut value = 0;
        let reference = &mut value;
        let mut run = || callback(${argument});
        run();
        run();
        println!("{}", value);
      }`
    );
    expect(executeProgram('rust', program)).toMatchObject({ kind: 'executed', stdout: expected });
  }
  const moved = rustMain(
    'let mut n = 0; let reference = &mut n; take({ reference }); take(reference);',
    'fn take<T>(_: T) {}'
  );
  expect(executeProgram('rust', moved).kind).toBe('compileError');
});

test('propagates Rust repeated const elements without inventing destructors', () => {
  const valid = rustMain(
    'println!("ok");',
    'const N: Option<String> = None; const X: () = { let values = ([None::<String>; 1], [N; 2]); };'
  );
  expect(executeProgram('rust', valid)).toMatchObject({ kind: 'executed', stdout: 'ok\n' });
  const invalid = rustMain('', 'const X: () = { let values = [Some(String::new()); 1]; };');
  expect(executeProgram('rust', invalid).kind).toBe('compileError');
});

test('infers extend literals from Rust collection element types', () => {
  const program = rustMain(`let mut wide: Vec<i64> = Vec::new();
    wide.extend([1, 2]);
    wide.extend(&[3, 4]);
    let mut bytes: Vec<u8> = Vec::new();
    bytes.extend(vec![b'a', 66]);
    let mut floats: Vec<f32> = Vec::new();
    floats.extend([1.5, 2.0]);
    let mut set: std::collections::HashSet<u64> = std::collections::HashSet::new();
    set.extend(0..3);
    println!("{:?} {:?} {:?} {}", wide, bytes, floats, set.len());`);
  expect(executeProgram('rust', program)).toMatchObject({
    kind: 'executed',
    stdout: '[1, 2, 3, 4] [97, 66] [1.5, 2.0] 3\n',
  });
  const explicit = rustMain('let mut values: Vec<u8> = Vec::new(); values.extend([1_i32]);');
  expect(executeProgram('rust', explicit).kind).toBe('compileError');
});

test('coerces Rust collection elements and branch results at the correct sites', () => {
  const items = `trait Read { fn read(&self) -> i32; }
    struct A; struct B;
    impl Read for A { fn read(&self) -> i32 { 1 } }
    impl Read for B { fn read(&self) -> i32 { 2 } }`;
  const valid = rustMain(
    `let values = vec![(1, Box::new(A) as Box<dyn Read>), (2, Box::new(B))];
    let refs = [(1, &A as &dyn Read), (2, &B)];
    let choice: Option<Box<dyn Read>> = if true { Some(Box::new(A)) } else { Some(Box::new(B)) };
    println!("{} {} {}", values[1].1.read(), refs[1].1.read(), choice.unwrap().read());`,
    items
  );
  expect(executeProgram('rust', valid)).toMatchObject({ kind: 'executed', stdout: '2 2 1\n' });
  for (const body of [
    'let _ = match 1 { 0 => Some(Box::new(A) as Box<dyn Read>), _ => Some(Box::new(B)) };',
    'let _ = if true { (0, Box::new(A) as Box<dyn Read>) } else { (1, Box::new(B)) };',
  ]) {
    expect(executeProgram('rust', rustMain(body, items)).kind).toBe('compileError');
  }
});

test('keeps the capacities of equal Rust strings through aggregate construction and moves', () => {
  const declarations = `struct Pair { a: String, b: String }
    fn pair() -> (String, String) { (String::with_capacity(8), String::with_capacity(16)) }
    fn print(a: String, b: String) { println!("{} {}", a.capacity(), b.capacity()); }`;
  const program = rustMain(
    `let fields = Pair { b: String::with_capacity(9), a: String::with_capacity(4) };
    println!("{} {}", fields.a.capacity(), fields.b.capacity());
    let mut values = vec![String::new(), String::with_capacity(10)];
    values.swap(0, 1);
    println!("{} {}", values[0].capacity(), values[1].capacity());
    let (a, b) = pair();
    print(a, b);
    print(String::with_capacity(2), String::with_capacity(3));

    let mut data = String::with_capacity(12);
    data.push_str("ab");
    data.as_mut_str().make_ascii_uppercase();
    let copy = data.clone();
    println!("{} {} {} {} {:?}", data, data.capacity(), copy.capacity(), data == "AB", &data[..1]);
    let bytes = data.into_bytes();
    println!("{}", bytes.capacity());
    let restored = String::from_utf8(bytes).unwrap();
    println!("{} {}", restored, restored.capacity());`,
    declarations
  );
  expect(executeProgram('rust', program)).toMatchObject({
    kind: 'executed',
    stdout: '4 9\n10 0\n8 16\n2 3\nAB 12 2 true "A"\n12\nAB 12\n',
  });
});

test('preserves Rust Zip callback order for owned Copy sources', () => {
  const program = rustMain(`let mut zipped = (0..10).map(|n| { println!("n{}", n); n }).zip([1, 2]);
    for _ in 0..3 { println!("{:?}", zipped.next()); }`);
  expect(executeProgram('rust', program)).toMatchObject({
    kind: 'executed',
    stdout: 'n0\nSome((0, 1))\nn1\nSome((1, 2))\nn2\nNone\n',
  });
});

test('preserves Rust String capacity when splicing vectors', () => {
  const program = rustMain(`let mut a = String::with_capacity(10);
    a.push('a');
    let mut b = String::with_capacity(20);
    b.push('b');
    let mut values = vec![a, b];
    let first: Vec<_> = values.drain(..1).collect();
    println!("{} {}", first[0].capacity(), values[0].capacity());
    let mut remaining = values.split_off(0);
    let last = remaining.pop().unwrap();
    println!("{} {}", last, last.capacity());`);
  expect(executeProgram('rust', program)).toMatchObject({ kind: 'executed', stdout: '10 20\nb 20\n' });
});

test('reborrows Rust references in breaks that supply a loop argument', () => {
  const program = rustMain(
    'wrap(|value| *value += 1);',
    `fn wrap<F: Fn(&mut i32)>(callback: F) {
       let mut value = 0;
       let reference = &mut value;
       let mut run = || callback('outer: loop {
         loop { break; }
         loop { break 'outer { reference }; }
       });
       run();
       run();
       println!("{}", value);
     }`
  );
  expect(executeProgram('rust', program)).toMatchObject({ kind: 'executed', stdout: '2\n' });
});

test('checks Rust const array overwrites and zero-length drops', () => {
  for (const initializer of [
    '{ let mut values = [N; 2]; values[0] = Some(String::new()); }',
    '{ let mut values = ([N; 2],); values.0[1_i32.abs() as usize] = None; }',
    '{ let values = [Some(String::new()); 0]; }',
    '{ let values = [String::new(); 0]; }',
  ]) {
    const items = `const N: Option<String> = None; const X: () = ${initializer};`;
    const source = rustMain('', items);
    expect(executeProgram('rust', source)).toMatchObject({
      kind: 'compileError',
      diagnostics: [expect.objectContaining({ message: expect.stringContaining('破棄') })],
    });
  }
  const declarations = `const TEXT: String = String::new(); const EMPTY: [String; 0] = [TEXT; 0];
    struct S<T>(T);
    impl<T> S<T> { const BAD: i8 = 127_i8.pow(2); }`;
  const valid = rustMain('let empty = [S::<i32>::BAD; 0]; println!("{} {}", EMPTY.len(), empty.len());', declarations);
  expect(executeProgram('rust', valid)).toMatchObject({ kind: 'executed', stdout: '0 0\n' });
});

test('a panicking vec! repeat releases its seed followed by the completed clones', () => {
  const program = rustMain(
    `let _ = std::thread::spawn(|| { let _v = vec![D(0, Cell::new(0)); 4]; }).join();`,
    `use std::cell::Cell;
     struct D(usize, Cell<usize>);
     impl Clone for D {
         fn clone(&self) -> Self {
             let n = self.1.get() + 1;
             self.1.set(n);
             if n == 3 { panic!("third clone"); }
             D(n, Cell::new(0))
         }
     }
     impl Drop for D { fn drop(&mut self) { println!("drop {}", self.0); } }`
  );
  expect(executeProgram('rust', program)).toMatchObject({ kind: 'executed', stdout: 'drop 0\ndrop 1\ndrop 2\n' });
});

test('empty Rust vec! repeats release the seed before evaluating the next expression', () => {
  const program = rustMain(
    `let shared = Rc::new(1);
     let _ = (vec![shared.clone(); 0], println!("{}", Rc::strong_count(&shared)));
     let _empty = vec![const { D(7) }; 0];
     let _array: [D; 0] = [const { D(8) }; 0];
     println!("end");`,
    `use std::rc::Rc;
     #[derive(Clone)] struct D(i32);
     impl Drop for D { fn drop(&mut self) { println!("drop {}", self.0); } }`
  );
  expect(executeProgram('rust', program)).toMatchObject({ kind: 'executed', stdout: '1\ndrop 7\nend\n' });
});

test('drops an ordinary empty-array repeat operand before evaluating the next tuple element', () => {
  const program = rustMain(
    `let pair = ([make(1); 0], make(2));
     let _: [D; 0] = [const { D(3) }; 0];
     println!("end");`,
    `struct D(i32);
     impl Drop for D { fn drop(&mut self) { println!("drop {}", self.0); } }
     fn make(n: i32) -> D { println!("make {}", n); D(n) }`
  );
  expect(executeProgram('rust', program)).toMatchObject({
    kind: 'executed',
    stdout: 'make 1\ndrop 1\nmake 2\nend\ndrop 2\n',
  });
});

test('whole-array writes through mutable rest bindings replace the backing elements', () => {
  const program = rustMain(
    `let mut numbers = [1, 2, 3];
     let [_, ref mut part @ ..] = numbers;
     let saved = *part;
     part[0] = 7;
     println!("{:?} {:?}", saved, numbers);
     let mut values = [D(1), D(2), D(3)];
     let [_, ref mut tail @ ..] = values;
     *tail = [D(8), D(9)];
     println!("{} {} {}", values[0].0, values[1].0, values[2].0);
     let [head @ .., _] = &mut values;
     let old = std::mem::replace(head, [D(4), D(5)]);
     println!("{} {} / {} {}", old[0].0, old[1].0, values[0].0, values[1].0);`,
    'struct D(i32); impl Drop for D { fn drop(&mut self) { println!("drop {}", self.0); } }'
  );
  expect(executeProgram('rust', program)).toMatchObject({
    kind: 'executed',
    uncaughtException: undefined,
    stdout: '[2, 3] [1, 7, 3]\ndrop 2\ndrop 3\n1 8 9\n1 8 / 4 5\ndrop 1\ndrop 8\ndrop 4\ndrop 5\ndrop 9\n',
  });
});

test('fixed-array copies preserve nested references and detach inline elements from a rest binding', () => {
  const program = rustMain(
    `let a = [3, 4];
     let packet = Packet { data: [5, 6], link: (&a,) };
     let mut copied = packet;
     copied.data[0] = 9;
     let [rest @ ..] = [copied.link.0; 2];
     println!("{} {} {}", packet.data[0], copied.data[0], rest[1].as_ptr() == a.as_ptr());
     let mut values = [1, 2, 3];
     let [_, ref mut tail @ ..] = values;
     let saved = unsafe { (tail as *mut [i32; 2]).read() };
     tail[0] = 7;
     println!("{:?} {:?}", saved, values);`,
    "#[derive(Clone, Copy)] struct Packet<'a> { data: [i32; 2], link: (&'a [i32; 2],) }"
  );
  expect(executeProgram('rust', program)).toMatchObject({
    kind: 'executed',
    stdout: '5 9 true\n[2, 3] [1, 7, 3]\n',
    uncaughtException: undefined,
  });
});

test('reference patterns require mutable access to bind a field by mutable reference', () => {
  for (const signature of ['&ref mut n: &i32', '&(ref mut n,): &(i32,)', '&(n,): &&mut (i32,)']) {
    expect(executeProgram('rust', rustMain('', `fn inspect(${signature}) {}`))).toMatchObject({
      kind: 'compileError',
      diagnostics: [expect.objectContaining({ message: expect.stringContaining('E0596') })],
    });
  }
  const program = rustMain(
    'let mut value = (1,); bump(&mut value); println!("{}", value.0);',
    'fn bump(&mut (ref mut n,): &mut (i32,)) { *n += 1; }'
  );
  expect(executeProgram('rust', program)).toMatchObject({ kind: 'executed', stdout: '2\n' });
});

test('byte-string literal patterns cover empty and nonempty Rust byte arrays', () => {
  const program = rustMain(
    String.raw`let empty: &[u8; 0] = b"";
     let b"" = empty;
     println!("{} {}", classify(b"\0"), classify(b"A"));`,
    String.raw`fn classify(bytes: &[u8; 1]) -> i32 { match bytes { b"\0" => 0, [1..=255] => 1 } }`
  );
  expect(executeProgram('rust', program)).toMatchObject({ kind: 'executed', stdout: '0 1\n' });
  const uncovered = rustMain('let bytes: &[u8] = b""; let b"" = bytes;');
  expect(executeProgram('rust', uncovered)).toMatchObject({ kind: 'compileError' });
});

test('exhaustive array field patterns use the instantiated const argument', () => {
  const program = rustMain(
    'println!("{}", classify(Flags([true])));',
    `struct Flags<const N: usize>([bool; N]);
     fn classify(flags: Flags<1>) -> u8 { match flags { Flags([true]) => 1, Flags([false]) => 0 } }`
  );
  expect(executeProgram('rust', program)).toMatchObject({ kind: 'executed', stdout: '1\n' });
});

test('or and at patterns preserve the inherited reference binding mode', () => {
  for (const pattern of ['Some(ref value | ref value)', 'Some(whole @ ref part)', 'Some(whole @ &part)']) {
    const input = pattern.endsWith('&part)') ? '&Some(&1)' : '&Some(1)';
    const program = rustMain(`if let ${pattern} = ${input} {}`);
    expect(executeProgram('rust', program)).toMatchObject({
      kind: 'compileError',
      diagnostics: [
        expect.objectContaining({ message: expect.stringMatching(/参照(?:を分解する|に合わせた)パターン/) }),
      ],
    });
  }

  const program = rustMain(`if let Some(whole @ (part | part)) = &Some(7) {
    let _: &i32 = whole;
    let _: &i32 = part;
    println!("{} {}", whole, part);
  }`);
  expect(executeProgram('rust', program)).toMatchObject({ kind: 'executed', stdout: '7 7\n' });
});

test('fixed array patterns can move disjoint elements and rests', () => {
  const initialization = 'let items = [String::from("a"), String::from("b"), String::from("c")];';
  const program = rustMain(`${initialization}
    let [first, ..] = items;
    let [_, middle @ .., _] = items;
    let [.., last] = items;
    println!("{}{}{}", first, middle[0], last);
    ${initialization}
    let [rest @ .., _] = items;
    let [_, _, last] = items;
    println!("{}{}{}", rest[0], rest[1], last);`);
  expect(executeProgram('rust', program)).toMatchObject({ kind: 'executed', stdout: 'abc\nabc\n' });

  for (const body of [
    'let [first, ..] = items; let [span @ ..] = items;',
    'let [rest @ .., _] = items; let [_, second, _] = items;',
    'let [rest @ .., _] = items; let [_, overlap @ ..] = items;',
  ]) {
    expect(executeProgram('rust', rustMain(`${initialization} ${body}`))).toMatchObject({
      kind: 'compileError',
      diagnostics: [expect.objectContaining({ message: expect.stringContaining('ムーブ') })],
    });
  }
});

test('array constants cover the same cases as written slice patterns in Rust matches', () => {
  const program = rustMain(
    `let a = match [true] { YES => 1, [false] => 2 };
     let b = match (Some([false]),) { WRAPPED => 3, (Some([false]),) => 4, (None,) => 5 };
     println!("{} {}", a, b);`,
    `const YES: [bool; 1] = [true];
     const WRAPPED: (Option<[bool; 1]>,) = (Some(YES),);`
  );
  expect(executeProgram('rust', program)).toMatchObject({ kind: 'executed', stdout: '1 4\n' });
});

test('overloaded indexing evaluates inline constants in the selected implementation', () => {
  const panic = 'let _: () = const { panic!("index constant") };';
  const items = (read: boolean, write: boolean): string => `use std::ops::{Index, IndexMut};
    struct Item(i32);
    impl Index<usize> for Item {
        type Output = i32;
        fn index(&self, _: usize) -> &i32 { ${read ? panic : ''} &self.0 }
    }
    impl IndexMut<usize> for Item {
        fn index_mut(&mut self, _: usize) -> &mut i32 { ${write ? panic : ''} &mut self.0 }
    }
    fn show<T: Index<usize, Output = i32>>(item: &T) { println!("{}", item[0usize]); }
    fn set<T: IndexMut<usize, Output = i32>>(item: &mut T) { item[0usize] = 42; }`;
  const read = 'show(&Item(7));';
  const write = 'let mut item = Item(7); set(&mut item); println!("{}", item.0);';
  for (const [body, definitions] of [
    [read, items(true, false)],
    [write, items(false, true)],
  ]) {
    expect(executeProgram('rust', rustMain(body, definitions))).toMatchObject({
      kind: 'compileError',
      diagnostics: [expect.objectContaining({ message: expect.stringContaining('index constant') })],
    });
  }
  expect(executeProgram('rust', rustMain(read, items(false, true)))).toMatchObject({ kind: 'executed', stdout: '7\n' });
  expect(executeProgram('rust', rustMain(write, items(true, false)))).toMatchObject({
    kind: 'executed',
    stdout: '42\n',
  });
});

test('index operands keep their inferred locals when lookup follows Deref', () => {
  const program = rustMain(
    `let wrapped = Wrapped(Grid(42));
     println!("{}", wrapped[{ let i = Default::default(); i }]);
     let array = Wrapped([17]);
     println!("{} {}", array[{ let i = Default::default(); i }], array[0]);`,
    `use std::ops::{Deref, Index};
     struct Wrapped<T>(T);
     impl<T> Deref for Wrapped<T> {
         type Target = T;
         fn deref(&self) -> &T { &self.0 }
     }
     struct Grid(i32);
     impl Index<usize> for Grid {
         type Output = i32;
         fn index(&self, _: usize) -> &i32 { &self.0 }
     }`
  );
  expect(executeProgram('rust', program)).toMatchObject({ kind: 'executed', stdout: '42\n17 17\n' });
});

test('generic Deref cannot move non-Copy contents out of its borrowed target', () => {
  const negative = rustMain('', 'fn take<T: std::ops::Deref<Target = String>>(owner: T) -> String { *owner }');
  expect(executeProgram('rust', negative)).toMatchObject({
    kind: 'compileError',
    diagnostics: [expect.objectContaining({ message: expect.stringContaining('参照の先の値はムーブできません') })],
  });

  const program = rustMain(
    'let value = Box::new(String::from("held")); println!("{} {}", len(value), *Box::new(String::from("owned")));',
    'fn len<T: std::ops::Deref<Target = String>>(owner: T) -> usize { (&*owner).len() }'
  );
  expect(executeProgram('rust', program)).toMatchObject({ kind: 'executed', stdout: '4 owned\n' });
});

test('PathBuf supports derived defaults and generic path dereferencing', () => {
  const program = rustMain(
    `let mut settings = Settings::default();
     println!("[{}]", shared(&settings.output).display());
     settings.output.push("report.txt");
     println!("[{}]", mutable(&mut settings.output).display());`,
    `use std::ops::{Deref, DerefMut};
     use std::path::{Path, PathBuf};
     #[derive(Default)]
     struct Settings { output: PathBuf }
     fn shared<P: Deref<Target = Path>>(path: &P) -> &Path { Deref::deref(path) }
     fn mutable<P: DerefMut<Target = Path>>(path: &mut P) -> &mut Path { DerefMut::deref_mut(path) }`
  );
  expect(executeProgram('rust', program)).toMatchObject({ kind: 'executed', stdout: '[]\n[report.txt]\n' });
});

test('inline constants allow closures to capture bindings declared inside the constant', () => {
  const program = rustMain(
    'let f: fn() -> i32 = const { || { let n = 3; let inner = || n; inner() } }; println!("{}", f());'
  );
  expect(executeProgram('rust', program)).toMatchObject({ kind: 'executed', stdout: '3\n' });
  const outside = rustMain('let n = 3; let f = || const { || n }; let _ = f;');
  expect(executeProgram('rust', outside)).toMatchObject({
    kind: 'compileError',
    diagnostics: [expect.objectContaining({ message: expect.stringContaining('E0435') })],
  });
});

test('inline const inside a closure created by a constant receives an unsupported-feature diagnostic', () => {
  for (const [call, items] of [
    ['RUN()', 'const RUN: fn() -> i32 = || const { 7 };'],
    ['Handler::RUN()', 'struct Handler; impl Handler { const RUN: fn() -> i32 = || const { 7 }; }'],
    ['RUN()', 'const RUN: fn() -> i32 = || { let inner = || const { 7 }; inner() };'],
  ]) {
    expect(executeProgram('rust', rustMain(`println!("{}", ${call});`, items))).toMatchObject({
      kind: 'compileError',
      diagnostics: [expect.objectContaining({ message: expect.stringContaining('この採点環境では使えません') })],
    });
  }

  for (const setup of [
    'let run: fn() = const { || { let _: i32 = const { panic!("inner") }; } };',
    'let runs: [fn(); 1] = const { [(|| { let _: i32 = const { panic!("inner") }; }) as fn()] }; let run = runs[0];',
  ]) {
    expect(executeProgram('rust', rustMain(`${setup} println!("started"); run();`))).toMatchObject({
      kind: 'compileError',
      diagnostics: [expect.objectContaining({ message: expect.stringContaining('この採点環境では使えません') })],
    });
  }

  const program = rustMain(
    'let local = || const { const { 3 } }; println!("{} {} {}", RUN(), NUMBER, local());',
    'const RUN: fn() -> i32 = || 7; const NUMBER: i32 = const { 5 };'
  );
  expect(executeProgram('rust', program)).toMatchObject({ kind: 'executed', stdout: '7 5 3\n' });
});

test('constant evaluation checks closures returned by const functions', () => {
  const make = 'const fn make() -> fn() -> i32 { || const { 7 } }';
  for (const [setup, item] of [
    ['let run = const { make() };', ''],
    ['let run = RUN;', 'const RUN: fn() -> i32 = make();'],
    ['let run = RUN;', 'static RUN: fn() -> i32 = make();'],
  ]) {
    const program = rustMain(`${setup} println!("{}", run());`, `${make} ${item}`);
    expect(executeProgram('rust', program)).toMatchObject({
      kind: 'compileError',
      diagnostics: [expect.objectContaining({ message: expect.stringContaining('この採点環境では使えません') })],
    });
  }
  expect(executeProgram('rust', rustMain('println!("{}", make()());', make))).toMatchObject({
    kind: 'executed',
    stdout: '7\n',
  });
  const discarded = rustMain(
    'println!("{N}");',
    'const fn number() -> i32 { let _unused = (|| const { 7i32 }, 1); 42 } const N: i32 = number();'
  );
  expect(executeProgram('rust', discarded)).toMatchObject({ kind: 'executed', stdout: '42\n' });
});

test('named function pointers in constant values are checked before execution', () => {
  const check = 'fn check() { let _: i32 = const { panic!("inline constant failure") }; }';
  for (const [call, item] of [
    ['RUN()', 'const RUN: fn() = check;'],
    ['Handler::RUN()', 'struct Handler; impl Handler { const RUN: fn() = check; }'],
    ['RUN[0]()', 'static RUN: [fn(); 1] = [check];'],
  ]) {
    const program = rustMain(`println!("started"); ${call};`, `${check} ${item}`);
    expect(executeProgram('rust', program)).toMatchObject({
      kind: 'compileError',
      diagnostics: [expect.objectContaining({ message: expect.stringContaining('inline constant failure') })],
    });
  }

  const program = rustMain(
    'println!("{}", RUN[0]());',
    'fn answer() -> i32 { const { 7 } } const RUN: [fn() -> i32; 1] = [answer];'
  );
  expect(executeProgram('rust', program)).toMatchObject({ kind: 'executed', stdout: '7\n' });
});

test('inline constants and raw pointer constants expose their named callable values to validation', () => {
  const check = 'fn check() { let _: i32 = const { panic!("inline constant failure") }; }';
  for (const [body, items] of [
    ['let run: fn() = const { check }; run();', ''],
    ['let runs: [fn(); 1] = const { [check as fn()] }; runs[0]();', ''],
    ['unsafe { (*RUN)(); }', 'const RUN: *const fn() = &(check as fn());'],
    ['unsafe { (*RUN)[0](); }', 'const RUN: *const [fn(); 1] = &([check as fn()]);'],
  ]) {
    expect(executeProgram('rust', rustMain(`println!("started"); ${body}`, `${check} ${items}`))).toMatchObject({
      kind: 'compileError',
      diagnostics: [expect.objectContaining({ message: expect.stringContaining('inline constant failure') })],
    });
  }
});

test('inline Rust constants have their own control-flow boundaries', () => {
  for (const body of [
    'let _ = const { return; };',
    'loop { const { break }; break; }',
    "'top: loop { const { continue 'top }; break; }",
  ]) {
    expect(executeProgram('rust', rustMain(body)).kind).toBe('compileError');
  }
  const program = rustMain(
    `let n = const { loop { break 3 } };
     let f: fn() -> i32 = const { || { return 4; } };
     println!("{} {}", n, f());`
  );
  expect(executeProgram('rust', program)).toMatchObject({ kind: 'executed', stdout: '3 4\n' });
});

test('skips inline constants and their associated constant uses in empty Rust array repeats', () => {
  const program = rustMain(
    `let a: [u8; 0] = [const { panic!("skipped"); 1u8 }; 0];
     let b = [const { S::<u8>::BAD }; 0];
     println!("{} {}", a.len(), b.len());`,
    'struct S<T>(T); impl<T> S<T> { const BAD: u8 = panic!("skipped"); }'
  );
  expect(executeProgram('rust', program)).toMatchObject({ kind: 'executed', stdout: '0 0\n' });
});

test('evaluates Rust repeated constants before each owned array element is used', () => {
  const program = rustMain(
    `let mut vectors = [EMPTY; 2];
    vectors[0].push(1);
    let mut options = [OPTION; 2];
    options[0].as_mut().unwrap().push(2);
    let grid = GRID;
    println!("{:?} {:?} {} {:?}", vectors, options, GRID[1], grid);`,
    `const SIZE: usize = 3;
      const GRID: [i32; SIZE] = [0; SIZE];
      const EMPTY: Vec<i32> = Vec::new();
      const OPTION: Option<Vec<i32>> = Some(Vec::new());`
  );
  expect(executeProgram('rust', program)).toMatchObject({
    kind: 'executed',
    stdout: '[[1], []] [Some([2]), Some([])] 0 [0, 0, 0]\n',
  });
});

test('formats opaque Rust trait results using the dispatched method', () => {
  const source = rustMain(
    'show(DefaultName); show(NumberName(4));',
    `use std::fmt::{Debug, Display};
     trait Name {
       fn label(&self) -> impl Display { "default" }
       fn items(&self) -> impl Debug;
     }
     struct DefaultName;
     impl Name for DefaultName { fn items(&self) -> impl Debug { vec![1, 2] } }
     struct NumberName<T>(T);
     impl<T: Display + Debug + Copy> Name for NumberName<T> {
       fn label(&self) -> impl Display { self.0 }
       fn items(&self) -> impl Debug { [self.0] }
     }
     fn show<T: Name>(name: T) {
       println!("{} {:?} {:?}", name.label(), name.items(), Some(name.items()));
     }`
  );
  expect(executeProgram('rust', source)).toMatchObject({
    kind: 'executed',
    stdout: 'default [1, 2] Some([1, 2])\n4 [4] Some([4])\n',
  });
});

test('preserves exact Rust iterator lengths and indexes beyond the host safe integer range', () => {
  const source = rustMain(`let n = usize::MAX;
    println!("{} {}", (0usize..n).len(), (0isize..isize::MAX).len());
    println!("{} {} {}", (0usize..n).skip(n - 3).len(), (0usize..n).take(n - 1).len(), (0usize..n).step_by(2).len());
    println!("{:?}", (0usize..n).enumerate().next_back());`);
  expect(executeProgram('rust', source)).toMatchObject({
    kind: 'executed',
    stdout:
      '18446744073709551615 9223372036854775807\n3 18446744073709551614 9223372036854775808\nSome((18446744073709551614, 18446744073709551614))\n',
  });
});

test('matches Rust inclusive range endpoints and reports unbounded char overflow', () => {
  const source = rustMain(String.raw`let mut forward = 1..=1;
    let mut backward = 1..=1;
    println!("{:?} {:?} {} {}", forward.next(), forward, forward.start(), forward.end());
    println!("{:?} {:?} {} {}", backward.next_back(), backward, backward.start(), backward.end());
    let mut last = u8::MAX..=u8::MAX;
    println!("{:?} {:?}", last.next(), last);
    println!("{:?}", last.next());
    let mut first = u8::MIN..=u8::MIN;
    println!("{:?} {:?}", first.next_back(), first);
    let mut last_char = '\u{10ffff}'..='\u{10ffff}';
    println!("{:?} {:?}", last_char.next(), last_char);`);
  expect(executeProgram('rust', source)).toMatchObject({
    kind: 'executed',
    stdout:
      "Some(1) 2..=1 2 1\nSome(1) 1..=0 1 0\nSome(255) 0..=255 (exhausted)\nNone\nSome(0) 0..=255 (exhausted)\nSome('\\u{10ffff}') '\\u{10ffff}'..='\\u{10ffff}' (exhausted)\n",
  });
  const overflow = rustMain(String.raw`let mut range = '\u{10fffe}'..;
    println!("{:?}", range.next()); range.next();`);
  expect(executeProgram('rust', overflow)).toMatchObject({
    kind: 'executed',
    stdout: "Some('\\u{10fffe}')\n",
    uncaughtException: expect.stringContaining('library/core/src/iter/range.rs:118:45:\noverflow in `Step::forward`'),
  });
});

test('rounds Rust f32 division before truncating its Euclidean quotient', () => {
  const source = rustMain(`println!("{} {} {} {}", 5_f32.div_euclid(0.1), 1_f32.div_euclid(0.1),
    (-5_f32).div_euclid(0.1), 5_f64.div_euclid(0.1));`);
  expect(executeProgram('rust', source)).toMatchObject({ kind: 'executed', stdout: '50 10 -51 50\n' });
});

test('matches Rust zip callback order when extending a vector and a string', () => {
  const source = rustMain(`let mut values = Vec::new();
    values.extend((0..3).map(|n| { print!("{}", n); n }).zip(vec![String::from("a"), String::from("b")]));
    println!(" {:?}", values);
    let mut text = String::new();
    text.extend(('a'..'d').map(|c| { print!("{}", c); c })
      .zip(vec![String::from("a"), String::from("b")]).map(|pair| pair.0));
    println!(" {}", text);`);
  expect(executeProgram('rust', source)).toMatchObject({
    kind: 'executed',
    stdout: '01 [(0, "a"), (1, "b")]\nab ab\n',
  });
});

test('keeps Rust expressions before block items in statement position', () => {
  for (const expression of ['if true { 1 } else { 2 }', 'match true { true => 1, false => 2 }']) {
    const source = rustMain(`let _value = { ${expression} fn helper() {} };`);
    expect(executeProgram('rust', source)).toMatchObject({
      kind: 'compileError',
      diagnostics: [expect.objectContaining({ message: expect.stringContaining('型が合いません') })],
    });
  }
  const valid = rustMain(`let value = { if true { print!("one "); } fn helper() {} };
    println!("{:?}", value);`);
  expect(executeProgram('rust', valid)).toMatchObject({ kind: 'executed', stdout: 'one ()\n' });
});

test('rejects a duplicate or noninitial Rust receiver parameter', () => {
  for (const parameters of ['&self, &self', 'value: i32, &self']) {
    const source = rustMain('', `struct Item; impl Item { fn method(${parameters}) {} }`);
    expect(executeProgram('rust', source)).toMatchObject({ kind: 'compileError' });
  }
});

test('independently advances and formats cloned Rust leaf iterators', () => {
  const source = rustMain(`let mut chars = "éabc".char_indices();
    chars.next();
    let mut copy = chars.clone();
    copy.next(); copy.next_back();
    chars.next_back(); chars.next_back(); chars.next_back();
    println!("{:?} {:?}", chars, copy);
    let array = [1, 2, 3];
    let windows = array.windows(2);
    let mut copy = windows.clone();
    copy.next();
    println!("{:?} {:?}", windows, copy);
    let some = Some(1);
    let option = some.iter();
    let mut copy = option.clone();
    copy.next();
    println!("{:?} {:?}", option, copy);`);
  expect(executeProgram('rust', source)).toMatchObject({
    kind: 'executed',
    stdout:
      "CharIndices { front_offset: 2, iter: Chars([]) } CharIndices { front_offset: 3, iter: Chars(['b']) }\n" +
      'Windows { v: [1, 2, 3], size: 2 } Windows { v: [2, 3], size: 2 }\n' +
      'Iter { inner: Item { opt: Some(1) } } Iter { inner: Item { opt: None } }\n',
  });
});

test('clones partially consumed Rust BTreeSet operations without sharing progress', () => {
  const source = rustMain(
    `let left = BTreeSet::from([1, 2, 4, 6, 7]);
    let right = BTreeSet::from([2, 3, 4, 8]);
    let mut union = left.union(&right);
    union.next();
    let mut union_clone = union.clone();
    println!("{:?} {:?} {:?} {:?}", union.next(), union.next(), union_clone.next(), union_clone.next());
    let mut difference = left.difference(&right);
    difference.next();
    let mut difference_clone = difference.clone();
    println!("{:?} {:?}", difference.next(), difference_clone.next());
    let mut intersection = left.intersection(&right);
    intersection.next();
    let mut intersection_clone = intersection.clone();
    println!("{:?} {:?}", intersection.next(), intersection_clone.next());
    let mut symmetric = left.symmetric_difference(&right);
    symmetric.next();
    let mut symmetric_clone = symmetric.clone();
    println!("{:?} {:?}", symmetric.next(), symmetric_clone.next());`,
    'use std::collections::BTreeSet;'
  );
  expect(executeProgram('rust', source)).toMatchObject({
    kind: 'executed',
    stdout: 'Some(2) Some(3) Some(2) Some(3)\nSome(6) Some(6)\nSome(4) Some(4)\nSome(3) Some(3)\n',
  });
});

test('Rust repeat_n moves its last element and does not clone when empty or exhausted', () => {
  const source = rustMain(
    `let mut empty = std::iter::repeat_n(Item(0), 0);
    let _copy = empty.clone();
    assert!(empty.next().is_none());
    let mut values = std::iter::repeat_n(Item(7), 3);
    println!("{} {} {}", values.next_back().unwrap().0, values.next().unwrap().0, values.next_back().unwrap().0);
    let _copy = values.clone();
    assert!(values.next().is_none());
    println!("{}", std::iter::repeat_n(Item(9), 1).next().unwrap().0);`,
    `struct Item(i32);
      impl Clone for Item {
        fn clone(&self) -> Self { print!("clone "); Item(self.0) }
      }`
  );
  expect(executeProgram('rust', source)).toMatchObject({ kind: 'executed', stdout: 'clone clone 7 7 7\n9\n' });
});

test('cycles a Rust iterator whose state is cloneable and whose output is move-only', () => {
  const source = rustMain(
    `let values: Vec<_> = (0..2).map(Item).cycle().take(4).map(|value| value.0).collect();
    println!("{:?}", values);`,
    'struct Item(i32);'
  );
  expect(executeProgram('rust', source)).toMatchObject({ kind: 'executed', stdout: '[0, 1, 0, 1]\n' });
  for (const iterator of [
    '[Item(0)].into_iter()',
    'vec![Item(0)].into_iter().map(|value| value.0)',
    '(0..2).map(Item).peekable()',
    'std::iter::once(Item(0))',
  ]) {
    const invalid = rustMain(`let _values = ${iterator}.cycle();`, 'struct Item(i32);');
    expect(executeProgram('rust', invalid)).toMatchObject({ kind: 'compileError' });
  }
});

test('uses Rust blanket conversions and their correct result error types', () => {
  const source = rustMain(
    `let value: Result<f64, Infallible> = f64::try_from(3_i32);
    let number: f32 = 5_i16.try_into().unwrap();
    let record: Result<Record, Infallible> = Record::try_from(3_i32);
    let items = VecDeque::try_from(vec![1, 2]).unwrap();
    println!("{:?} {:?} {} {:?}", value, number, record.unwrap().0, items);
    println!("{:?} {:?} {:?}", bool::try_from(0_u8), bool::try_from(1_u32), bool::try_from(-1_i16));`,
    `use std::collections::VecDeque;
     use std::convert::Infallible;
     struct Record(i32);
     impl From<i32> for Record { fn from(value: i32) -> Self { Record(value + 1) } }`
  );
  expect(executeProgram('rust', source)).toMatchObject({
    kind: 'executed',
    stdout: 'Ok(3.0) 5.0 4 [1, 2]\nOk(false) Ok(true) Err(TryFromIntError(NegOverflow))\n',
  });
  const invalid = rustMain('let _: f64 = 3_u64.try_into().unwrap();');
  expect(executeProgram('rust', invalid)).toMatchObject({ kind: 'compileError' });
});

test('applies explicit type arguments to Rust trait-qualified methods and function values', () => {
  const items = `trait Maker { fn make<T: Default>(&self) -> T { T::default() } }
    struct Source;
    impl Maker for Source {}`;
  const source = rustMain(
    `let make = Maker::make::<i64>;
    println!("{} {}", Maker::make::<i64>(&Source), make(&Source));`,
    items
  );
  expect(executeProgram('rust', source)).toMatchObject({ kind: 'executed', stdout: '0 0\n' });
  const invalid = rustMain('let _made: i32 = Maker::make::<String>(&Source);', items);
  expect(executeProgram('rust', invalid)).toMatchObject({ kind: 'compileError' });
});

test('uses Rust integer cast widths in direct, named, and repeated array lengths', () => {
  const source = rustMain(
    `let empty: [i32; (256_u16 as u8) as usize] = [];
    let a: [i32; N] = [7, 8];
    let b = [1; ((-254_i16) as u8) as usize];
    println!("{} {:?} {:?}", empty.len(), a, b);`,
    'const N: usize = (258_u16 as u8) as usize;'
  );
  expect(executeProgram('rust', source)).toMatchObject({ kind: 'executed', stdout: '0 [7, 8] [1, 1]\n' });
});

test('checks supertraits and Copy fields of manual Rust trait implementations', () => {
  for (const items of [
    '#[derive(Clone)] struct Item(String); impl Copy for Item {}',
    '#[derive(Clone)] enum Item<T> { Empty, Value(T) } impl<T: Clone> Copy for Item<T> {}',
    'trait Parent<T> {} trait Child: Parent<i32> {} struct Item; impl Parent<bool> for Item {} impl Child for Item {}',
    'struct Item; impl Eq for Item {}',
  ]) {
    expect(executeProgram('rust', rustMain('', items))).toMatchObject({ kind: 'compileError' });
  }
  const valid = rustMain(
    `let previous = Item::Value(3);
    let next = previous;
    println!("{:?} {:?}", previous, next);`,
    '#[derive(Debug, Clone)] enum Item<T> { Value(T) } impl<T: Copy> Copy for Item<T> {}'
  );
  expect(executeProgram('rust', valid)).toMatchObject({ kind: 'executed', stdout: 'Value(3) Value(3)\n' });
});

test('solves Rust blanket trait implementations for generic forwarding', () => {
  const source = rustMain(
    'forward(1); forward_bounded(2);',
    `use std::fmt::Debug;
      trait Mark {}
      trait DebugMark { fn marked(&self) -> i32 { 2 } }
      impl<T> Mark for T {}
      impl<T: Debug> DebugMark for T {}
      fn take<T: Mark>(_: T) { println!("ok"); }
      fn forward<T>(value: T) { take(value); }
      fn forward_bounded<T: Debug>(value: T) { println!("{}", value.marked()); }`
  );
  expect(executeProgram('rust', source)).toMatchObject({ kind: 'executed', stdout: 'ok\n2\n' });
});

test('shows exhausted Rust ranges inside iterator Debug output', () => {
  const source = rustMain(`let mut reverse = (0_u8..=0).rev();
    reverse.next();
    println!("{:?}", reverse);
    let mut fused = (255_u8..=255).fuse();
    fused.next();
    println!("{:?}", fused);`);
  expect(executeProgram('rust', source)).toMatchObject({
    kind: 'executed',
    stdout: 'Rev { iter: 0..=255 (exhausted) }\nFuse { iter: Some(0..=255 (exhausted)) }\n',
  });
});

test('dispatches Rust trait impls by nested trait-object type arguments', () => {
  const source = rustMain(
    `let x: Box<dyn P<i32>> = Box::new(Source);
    let y: Box<dyn P<bool>> = Box::new(Source);
    println!("{} {}", later(x), later(y));`,
    `trait P<T> { fn f(&self) -> i32; }
      struct Source;
      impl P<i32> for Source { fn f(&self) -> i32 { 1 } }
      impl P<bool> for Source { fn f(&self) -> i32 { 2 } }
      trait A { fn a(&self) -> i32; }
      impl A for Box<dyn P<i32>> { fn a(&self) -> i32 { 10 } }
      impl A for Box<dyn P<bool>> { fn a(&self) -> i32 { 20 } }
      fn later<T: A>(value: T) -> i32 { value.a() }`
  );
  expect(executeProgram('rust', source)).toMatchObject({ kind: 'executed', stdout: '10 20\n' });
});

test('uses Rust tokens for matches separators and macro expression diagnostics', () => {
  const predicates = rustMain(
    `println!("{} {} {} {}",
    matches!(',', ','),
    matches!('(', '('),
    matches!(/* , */ 1, 1),
    matches!(pair::<i32, bool>(), (1, true), /* trailing comma */));`,
    'fn pair<A: From<i32>, B: From<bool>>() -> (A, B) { (A::from(1), B::from(true)) }'
  );
  expect(executeProgram('rust', predicates)).toMatchObject({ kind: 'executed', stdout: 'true true true true\n' });
  const formatted = rustMain(`dbg!("a   b"); dbg!(1/* skip */+2);
    assert!(false   || "a   b".is_empty());`);
  const result = executeProgram('rust', formatted);
  expect(result).toMatchObject({
    kind: 'executed',
    stderr: expect.stringContaining('"a   b" = "a   b"'),
    uncaughtException: expect.stringContaining('assertion failed: false || "a   b".is_empty()'),
  });
  expect(result).toMatchObject({ stderr: expect.stringContaining('1 +2 = 3') });
});

test('reports unavailable Rust standard associated items and preserves user diagnostics', () => {
  for (const call of ['String::from_utf16(&[104_u16])', 'std::collections::hash_map::Entry::Vacant']) {
    const source = rustMain(`let _value = ${call};`);
    expect(executeProgram('rust', source)).toMatchObject({
      kind: 'compileError',
      diagnostics: [expect.objectContaining({ message: expect.stringContaining('この採点環境では使えません') })],
    });
  }
  const user = rustMain('let _value = User::missing();', 'struct User;');
  expect(executeProgram('rust', user)).toMatchObject({
    kind: 'compileError',
    diagnostics: [expect.objectContaining({ message: expect.stringContaining('関連関数 missing がありません') })],
  });
});

test('formats the residual Rust window slice after a clone exhausts from either end', () => {
  const source = rustMain(`let array = [1, 2, 3];
    let windows = array.windows(2);
    let mut forward = windows.clone();
    forward.next(); forward.next();
    let mut mixed = windows.clone();
    mixed.next(); mixed.next_back();
    println!("{:?} {:?} {:?}", windows, forward, mixed);`);
  expect(executeProgram('rust', source)).toMatchObject({
    kind: 'executed',
    stdout: 'Windows { v: [1, 2, 3], size: 2 } Windows { v: [3], size: 2 } Windows { v: [2], size: 2 }\n',
  });
});

test('grows Rust String buffers with reference collection and replacement capacities', () => {
  const source = rustMain(`println!("{} {} {} {} {}",
      "hello".chars().collect::<String>().capacity(),
      "hello".replace("l", "LL").capacity(),
      "hello world".chars().rev().collect::<String>().capacity(),
      (0..5).map(|i| i.to_string()).collect::<String>().capacity(),
      ["ab","cd"].iter().map(|s| s.to_string()).collect::<String>().capacity());
    println!("{} {} {} {}", "hello".replace("l", "q").capacity(),
      "hello".replacen("l", "LL", 1).capacity(),
      "hello".chars().filter(|c| *c != 'l').collect::<String>().capacity(),
      vec!['a'; 12].iter().collect::<String>().capacity());
    println!("{:?} {:?}", "abc".replace("", "-"), "abc".replacen("", "-", 1));
    let mut initial = String::with_capacity(24);
    initial.push('é');
    let text: String = [initial, String::from("b")].into_iter().collect();
    println!("{} {} {}", text, text.len(), text.capacity());`);
  expect(executeProgram('rust', source)).toMatchObject({
    kind: 'executed',
    stdout: '8 10 16 10 8\n5 32 8 12\n"-a-b-c-" "-abc"\néb 3 24\n',
  });
});

test('appends repeatedly to a Rust String within the execution budget', () => {
  const source = rustMain(`let mut text = String::new();
    while text.len() < 60000 { text.push_str("é"); }
    println!("{} {}", text.len(), text.chars().count());`);
  expect(executeProgram('rust', source)).toMatchObject({ kind: 'executed', stdout: '60000 30000\n' });
});

test('rounds Rust fused multiply-add once at its receiver width', () => {
  const source = rustMain(`let a = 1.0000001192092896_f32 / 4096.0;
    let b = 0.9999998807907104_f32 / 4096.0;
    println!("{:?} {:?} {:?} {}", a.mul_add(b, 1.0000001192092896_f32),
      a.mul_add(b, 1.0000003576278687_f32),
      f32::MIN_POSITIVE.mul_add(0.5, 0.0),
      1e308_f64.mul_add(1e308, f64::NEG_INFINITY));`);
  expect(executeProgram('rust', source)).toMatchObject({
    kind: 'executed',
    stdout: '1.0000001 1.0000004 5.877472e-39 -inf\n',
  });
});

test('reuses destination Rust buffers and dispatches custom clone_from on slices', () => {
  const source = rustMain(
    `let mut strings = [String::from("xxxx"), String::with_capacity(12)];
    strings.clone_from_slice(&[String::from("a"), String::from("abc")]);
    println!("{} {} {} {}", strings[0], strings[0].capacity(), strings[1], strings[1].capacity());
    let mut vector = Vec::with_capacity(12);
    vector.push(String::from("old content"));
    let mut destination = [vector];
    destination.clone_from_slice(&[vec![String::from("new"), String::from("later")]]);
    println!("{} {} {:?}", destination[0].capacity(), destination[0][0].capacity(), destination[0]);
    let mut own = [Item(1)];
    own.clone_from_slice(&[Item(7)]);
    println!("{}", own[0].0);`,
    `struct Item(i32);
     impl Clone for Item {
       fn clone(&self) -> Self { print!("clone "); Item(self.0) }
       fn clone_from(&mut self, source: &Self) { print!("clone_from "); self.0 = source.0; }
     }`
  );
  expect(executeProgram('rust', source)).toMatchObject({
    kind: 'executed',
    stdout: 'a 4 abc 12\n12 11 ["new", "later"]\nclone_from 7\n',
  });
});

test('keeps Rust move predicates reachable through string iterators', () => {
  for (const [method, argumentsBeforePredicate] of [
    ['split', ''],
    ['matches', ''],
    ['splitn', '2, '],
  ]) {
    const source = rustMain(`let observer = Turtle::new(0, 0);
      let mut turtle = Turtle::new(0, 1);
      let mut pieces = "a,b".${method}(${argumentsBeforePredicate}move |c| { turtle.turn_right(); c == ',' });
      println!("{}", observer.canMoveForward());
      pieces.next();
      println!("{}", observer.canMoveForward());`);
    expect(executeProgram('rust', source)).toMatchObject({ kind: 'executed', stdout: 'false\nfalse\n' });
  }
});

test('retains exact Rust splitn counts in clones', () => {
  const source = rustMain(`let mut parts = "a,b".splitn(usize::MAX, ',');
    parts.next();
    let mut reverse = "a,b".rsplitn(9007199254740993_usize, ',');
    reverse.next();
    println!("{:?} {:?}", parts.clone(), reverse.clone());`);
  const result = executeProgram('rust', source);
  expect(result).toMatchObject({ kind: 'executed', stdout: expect.stringContaining('count: 18446744073709551614') });
  expect(result).toMatchObject({ stdout: expect.stringContaining('count: 9007199254740992') });
});

test('uses Rust layouts for function items, coerced pointers, and closure captures', () => {
  const source = rustMain(
    `let number = 30_i64;
    let moved = move || number;
    let borrowed = || number;
    let pointer = if true { first } else { second };
    println!("{} {} {} {} {} {}", layout(first), layout(Record), layout(pointer),
      layout(moved), layout(borrowed), generic_capture(1_u16));`,
    `struct Record(i32);
     fn first() {}
     fn second() {}
     fn layout<T>(_: T) -> usize { std::mem::size_of::<T>() }
     fn generic_capture<T>(value: T) -> usize { layout(move || value) }`
  );
  expect(executeProgram('rust', source)).toMatchObject({ kind: 'executed', stdout: '0 0 8 8 8 2\n' });
});

test('copies adjusted Rust by-value method receivers reached through references', () => {
  const source = rustMain(
    `let shared = Item { value: 1 };
    let mut mutable = Item { value: 2 };
    let boxed = Box::new(Item { value: 3 });
    (&shared).overwrite();
    (&mut mutable).overwrite();
    (&boxed).overwrite();
    println!("{} {} {}", shared.value, mutable.value, boxed.value);`,
    `#[derive(Clone, Copy)]
     struct Item { value: i32 }
     impl Item { fn overwrite(mut self) { self.value = 9; } }`
  );
  expect(executeProgram('rust', source)).toMatchObject({ kind: 'executed', stdout: '1 2 3\n' });
});

test('bulk-rebuilds extended Rust heaps and copies borrowed collection elements', () => {
  const source = rustMain(
    `let mut h = BinaryHeap::new();
    h.extend([1, 2, 3, 4]);
    println!("{:?}", h.into_vec());
    let mut source = [Item(1)];
    let mut h: BinaryHeap<Item> = BinaryHeap::new();
    let mut t: BTreeSet<Item> = BTreeSet::new();
    let mut s: HashSet<Item> = HashSet::new();
    h.extend(source.iter()); t.extend(source.iter()); s.extend(source.iter());
    source[0].0 = 9;
    println!("{:?} {:?} {:?}", h, t, s);`,
    `use std::collections::{BinaryHeap, BTreeSet, HashSet};
      #[derive(Clone, Copy, Debug, PartialEq, Eq, PartialOrd, Ord, Hash)]
      struct Item(i32);`
  );
  expect(executeProgram('rust', source)).toMatchObject({
    kind: 'executed',
    stdout: '[4, 2, 3, 1]\n[Item(1)] {Item(1)} {Item(1)}\n',
  });
});

test('keeps Rust comparison operands alive while evaluating the other argument', () => {
  for (const operator of ['==', '<']) {
    const source = rustMain(
      `let observer = Turtle::new(1, 1);
      let result = Holder(Turtle::new(1, 2)) ${operator} create(&observer);
      println!("{}", result);`,
      `struct Holder(Turtle);
       impl PartialEq for Holder { fn eq(&self, _: &Self) -> bool { true } }
       impl PartialOrd for Holder {
         fn partial_cmp(&self, _: &Self) -> Option<std::cmp::Ordering> { Some(std::cmp::Ordering::Less) }
       }
       fn create(observer: &Turtle) -> Holder {
         println!("{}", observer.can_move_forward());
         Holder(Turtle::new(5, 5))
       }`
    );
    expect(executeProgram('rust', source)).toMatchObject({ kind: 'executed', stdout: 'false\ntrue\n' });
  }
});

test('casts Rust scalar constants before using them as array lengths', () => {
  const source = rustMain(
    `let a: [i32; true as usize] = [7];
    let b: [i32; 1.9_f64 as usize] = [8];
    let c = [0; MARK as usize];
    let d = [0; (SCALE as u8) as usize];
    let e = [0; (-1.5_f32) as usize];
    println!("{} {} {} {} {}", a.len(), b.len(), c.len(), d.len(), e.len());`,
    "const MARK: char = 'a'; const SCALE: f32 = 1.99999999;"
  );
  expect(executeProgram('rust', source)).toMatchObject({ kind: 'executed', stdout: '1 1 97 2 0\n' });
});

test('checks Rust slice start bounds before subsequent range tests', () => {
  for (const [range, start] of [
    ['3..0', '3'],
    ['2..2', '2'],
    ['2..=2', '2'],
    ['usize::MAX..=usize::MAX', '18446744073709551615'],
  ]) {
    const source = rustMain(`let arr = [1]; let _ = &arr[${range}];`);
    expect(executeProgram('rust', source)).toMatchObject({
      kind: 'executed',
      uncaughtException: expect.stringContaining(`range start index ${start} out of range for slice of length 1`),
    });
  }
});

test('uses Rust generic iterator bounds for adapter state', () => {
  const source = rustMain(
    `println!("{:?} {:?}", cycle(0..2), backwards(0..3));`,
    `fn cycle<I: Iterator<Item = i32> + Clone>(i: I) -> Vec<i32> { i.cycle().take(4).collect() }
     fn backwards<I: DoubleEndedIterator<Item = i32>>(i: I) -> Vec<i32> { i.rev().collect() }`
  );
  expect(executeProgram('rust', source)).toMatchObject({
    kind: 'executed',
    stdout: '[0, 1, 0, 1] [2, 1, 0]\n',
  });
  for (const method of ['.rev()', '.cycle()']) {
    const invalid = rustMain('', `fn adapt<I: Iterator<Item = i32>>(i: I) { let _ = i${method}; }`);
    expect(executeProgram('rust', invalid)).toMatchObject({ kind: 'compileError' });
  }
});

test('uses both trait and method type arguments in Rust qualified paths', () => {
  const source = rustMain(
    `let c: char = std::convert::TryFrom::<u32>::try_from(0x41).unwrap();
    let n = Factory::<i32>::produce::<i64>(&Maker, 1);
    println!("{} {}", c, n);`,
    `trait Factory<T> { fn produce<U: Default>(&self, value: T) -> U { U::default() } }
     struct Maker;
     impl Factory<i32> for Maker {}`
  );
  expect(executeProgram('rust', source)).toMatchObject({ kind: 'executed', stdout: 'A 0\n' });
});

test('requires Debug on abstract Rust conversion errors before unwrapping', () => {
  for (const item of [
    'fn convert<T: TryFrom<i32>>(value: i32) -> T { T::try_from(value).unwrap() }',
    'fn convert<T: TryInto<f64>>(value: T) -> f64 { value.try_into().unwrap() }',
  ])
    expect(executeProgram('rust', rustMain('', item))).toMatchObject({ kind: 'compileError' });
  const source = rustMain(
    'println!("{}", convert::<f64>(7));',
    'fn convert<T: From<i32>>(value: i32) -> T { T::try_from(value).unwrap() }'
  );
  expect(executeProgram('rust', source)).toMatchObject({ kind: 'executed', stdout: '7\n' });
});

test('uses Rust key equality for hash candidates and retains it after deletion or cloning', () => {
  const source = rustMain(
    `let mut map = HashMap::new();
    map.insert(Key(1), 10);
    println!("{:?}", map.insert(Key(1), 20));
    let mut copy = map.clone();
    println!("{:?}", copy.remove(&Key(1)));
    println!("{:?}", copy.get(&Key(1)));
    println!("{:?}", map.get(&Key(1)));
    let mut set = HashSet::new();
    set.insert(Key(3));
    println!("{}", set.contains(&Key(3))); set.clear();
    println!("{}", set.contains(&Key(3)));`,
    `use std::collections::{HashMap, HashSet};
     #[derive(Clone, Hash, Eq)]
     struct Key(i32);
     impl PartialEq for Key {
       fn eq(&self, other: &Self) -> bool { print!("eq "); self.0 == other.0 }
     }`
  );
  expect(executeProgram('rust', source)).toMatchObject({
    kind: 'executed',
    stdout: 'eq Some(10)\neq Some(20)\nNone\neq Some(20)\neq true\nfalse\n',
  });
});

test('standard sequence indexing uses built-in indices and rejects custom sequence impls', () => {
  const preamble = 'use std::collections::VecDeque; use std::ops::Index; struct At(usize); type Queue = VecDeque<i32>;';
  const main = 'let values = Queue::from([10, 20]); println!("{}", values[1]);';
  expect(executeProgram('rust', rustMain(main, preamble))).toMatchObject({ kind: 'executed', stdout: '20\n' });
  const custom = `${preamble}
impl Index<At> for Queue {
    type Output = i32;
    fn index(&self, at: At) -> &i32 { &self[at.0] }
}`;
  expect(executeProgram('rust', rustMain(main, custom))).toMatchObject({
    kind: 'compileError',
    diagnostics: [expect.objectContaining({ message: expect.stringContaining('シーケンス型への Index') })],
  });
});

test('keeps Rust IndexMut borrows active through index and receiver argument evaluation', () => {
  const invalid = [
    'let mut v = vec![0, 1]; v[v.len() - 1] = 2;',
    'let mut v = vec![0, 1]; v[v.iter().count() - 1] += 2;',
    'let mut v = vec![0, 1]; let x = &mut v[v[1] as usize]; *x = 7;',
    'let mut v = vec![0, 1]; let r = &mut v; r[r.len() - 1] = 2;',
    'let mut g = vec![vec![1], vec![2]]; g[0].push(g[1][0]);',
    'let mut g = vec![vec![1], vec![2]]; g[0][g[0].len() - 1] = 2;',
    'let mut q = std::collections::VecDeque::from([1, 2]); q[q.len() - 1] = 3;',
  ];
  for (const statements of invalid) {
    expect(executeProgram('rust', rustMain(statements))).toMatchObject({
      kind: 'compileError',
      diagnostics: [expect.objectContaining({ message: expect.stringContaining('借りられて') })],
    });
  }
  const valid = rustMain(`let mut array = [1, 2];
    array[array.len() - 1] = 9;
    let mut v = vec![0, 1]; v[0] += v[1];
    v[0] = v[v.len() - 1];
    let mut g = vec![vec![1], vec![2]];
    let value = g[1][0]; g[0].push(value);
    println!("{:?} {:?} {:?}", array, v, g);`);
  expect(executeProgram('rust', valid)).toMatchObject({
    kind: 'executed',
    stdout: '[1, 9] [1, 1] [[1, 2], [2]]\n',
  });
});

test('reborrows mutable Rust references throughout typed value positions', () => {
  for (const value of ['{ r }', 'if true { r } else { r }', 'match true { true => r, false => r }']) {
    const source = rustMain(`let mut n = 0; let r = &mut n;
      let q: &mut i32 = ${value}; *q += 1; *r += 1; println!("{}", n);`);
    expect(executeProgram('rust', source)).toMatchObject({ kind: 'executed', stdout: '2\n' });
  }
  const source = rustMain(
    `let mut n = 0; let mut m = 0; let r = &mut n;
    let mut q = &mut m; q = r; *q += 1;
    let saved = Holder { r }; *saved.r += 1;
    let tuple: (&mut i32,) = (r,); *tuple.0 += 1;
    *r += 1; println!("{}", n);`,
    "struct Holder<'a> { r: &'a mut i32 }"
  );
  expect(executeProgram('rust', source)).toMatchObject({ kind: 'executed', stdout: '4\n' });
  for (const value of ['{ r }', 'identity(r)']) {
    const moved = rustMain(
      `let mut n = 0; let r = &mut n; let q = ${value}; *q += 1; *r += 1;`,
      'fn identity<T>(x: T) -> T { x }'
    );
    expect(executeProgram('rust', moved)).toMatchObject({ kind: 'compileError' });
  }
  const overlapping = rustMain('let mut n = 0; let r = &mut n; let q: &mut i32 = { r }; *r += 1; *q += 1;');
  expect(executeProgram('rust', overlapping)).toMatchObject({ kind: 'compileError' });
});

test('allows Rust mutable cursors to advance through a matched reference in a loop', () => {
  for (const walk of [
    'while let Some(next) = &mut cursor.next { cursor = next; }',
    'loop { match &mut cursor.next { Some(next) => cursor = next, None => break } }',
  ]) {
    const source = rustMain(
      `let mut head = Node { value: 1, next: Some(Box::new(Node { value: 2, next: None })) };
      let mut cursor = &mut head;
      ${walk}
      cursor.value += 10;
      println!("{}", head.next.unwrap().value);`,
      'struct Node { value: i32, next: Option<Box<Node>> }'
    );
    expect(executeProgram('rust', source)).toMatchObject({ kind: 'executed', stdout: '12\n' });
  }
});

test('supports Rust short-circuit iterator folds and generation', () => {
  const source = rustMain(
    `let mut it = 1..6;
    let result: Result<i32, &str> = it.try_fold(0, |sum, n| {
      if n == 3 { Err("stop") } else { Ok(sum + n) }
    });
    println!("{:?} {:?}", result, it.next());
    let option = (1..4).try_fold(0_i32, |sum, n| sum.checked_add(n));
    let flow = (0..5).try_fold(0, |sum, n| {
      if n == 2 { ControlFlow::Break(sum) } else { ControlFlow::Continue(sum + n) }
    });
    let mut n = 3;
    let ids: Vec<_> = std::iter::repeat_with(|| { n += 1; n }).take(3).collect();
    println!("{:?} {:?} {:?} {}", option, flow, ids, n);`,
    'use std::ops::ControlFlow;'
  );
  expect(executeProgram('rust', source)).toMatchObject({
    kind: 'executed',
    stdout: 'Err("stop") Some(4)\nSome(6) Break(1) [4, 5, 6] 6\n',
  });
});

test('supports Rust iterator ordering, partition searching, and comparator maxima', () => {
  const source = rustMain(`let numbers = [1, 3, 5, 7];
    let bound = numbers.partition_point(|n| *n < 5);
    let best = std::cmp::max_by("bbb", "aa", |a, b| a.len().cmp(&b.len()));
    println!("{} {} {} {} {} {:?} {:?}", bound, best, (0..3).lt(1..3),
      [0, 1].into_iter().le([0, 1]), (1..3).ge(0..3),
      (1..3).cmp(0..3), [f64::NAN].into_iter().partial_cmp([1.0_f64]));`);
  expect(executeProgram('rust', source)).toMatchObject({
    kind: 'executed',
    stdout: '2 bbb true true true Greater None\n',
  });
});

test('supports Rust slice splitting and deque subranges', () => {
  const source = rustMain(
    `let values = [0, 1, 0, 2, 0];
    let mut pieces = values.split(|n| *n == 0);
    println!("{:?} {:?} {:?}", pieces.next(), pieces.next_back(), pieces);
    println!("{:?}", pieces.clone().collect::<Vec<_>>());
    let deque = VecDeque::from([10, 20, 30, 40, 50]);
    println!("{:?}", deque.range(1..=3).rev().collect::<Vec<_>>());`,
    'use std::collections::VecDeque;'
  );
  expect(executeProgram('rust', source)).toMatchObject({
    kind: 'executed',
    stdout: 'Some([]) Some([]) Split { v: [1, 0, 2], finished: false }\n[[1], [2]]\n[40, 30, 20]\n',
  });
});

test('supports Rust float bit conversions, UTF-8 validation, and character escaping', () => {
  const source = rustMain(String.raw`let float = f64::from_bits(0x3ff8000000000000);
    let single = f32::from_bits(0x80000000);
    println!("{} {} {:?} {:?}", float, float.to_bits(), single, 0.0_f64.sin_cos());
    println!("{:?} {:?}", std::str::from_utf8(&[104, 105]), std::str::from_utf8(&[0xff]));
    let mut escaped = 'é'.escape_default();
    println!("{} {:?} {}", escaped, escaped.clone(), escaped.len());
    escaped.next();
    println!("{} {:?}", escaped, escaped);`);
  expect(executeProgram('rust', source)).toMatchObject({
    kind: 'executed',
    stdout: String.raw`1.5 4609434218613702656 -0.0 (0.0, 1.0)
Ok("hi") Err(Utf8Error { valid_up_to: 0, error_len: Some(1) })
\u{e9} EscapeDefault(EscapeIterInner('\u{e9}')) 6
u{e9} EscapeDefault(EscapeIterInner('u{e9}'))
`,
  });
});

test('replaces Rust HashSet entries and returns ownership of the previous value', () => {
  const source = rustMain(
    `let mut set = HashSet::new();
    println!("{:?} {:?} {}", set.replace(String::from("same")), set.replace(String::from("same")), set.len());`,
    'use std::collections::HashSet;'
  );
  expect(executeProgram('rust', source)).toMatchObject({ kind: 'executed', stdout: 'None Some("same") 1\n' });
});

test('keeps assertion operands alive during construction and equality', () => {
  const program = `struct Holder(Turtle, bool);
impl PartialEq for Holder {
    fn eq(&self, right: &Self) -> bool {
        let observer = Turtle::new(1, 1, "G");
        println!("{}", observer.can_move_forward());
        right.1
    }
}
impl std::fmt::Debug for Holder {
    fn fmt(&self, f: &mut std::fmt::Formatter<'_>) -> std::fmt::Result { write!(f, "Holder") }
}
fn rhs(o: &Turtle, equal: bool) -> Holder {
    println!("{}", o.can_move_forward());
    Holder(Turtle::new(4, 4, "B"), equal)
}
fn main() {
    let observer = Turtle::new(1, 1, "G");
    assert_eq!(Holder(Turtle::new(1, 2, "R"), true), rhs(&observer, true));
    assert_ne!(Holder(Turtle::new(1, 2, "R"), true), rhs(&observer, false));
    println!("{}", observer.can_move_forward());
}`;
  expect(executeProgram('rust', program)).toMatchObject({
    kind: 'executed',
    stdout: 'false\nfalse\nfalse\nfalse\ntrue\n',
    uncaughtException: undefined,
  });
});

test('sizes Rust 2024 closures by their captured fields and capture modes', () => {
  const program = `struct S { a: u8, b: u64 }
struct Wrapped<T> { inner: (T, u64), unused: u64 }
fn size<T>(_: T) -> usize { std::mem::size_of::<T>() }
fn generic<T>(value: T) -> usize {
    let x = Wrapped { inner: (value, 0), unused: 0 };
    size(move || x.inner.0)
}
fn main() {
    let s = S { a: 1, b: 2 };
    let pair = (1u8, 2u64);
    let copy = move || s.a;
    let both = || s.a as u64 + s.b;
    let boxed = Box::new(S { a: 1, b: 2 });
    println!("{} {} {} {} {}", size(copy), size(move || pair.0), size(both),
        size(move || boxed.a), generic(1u16));
}`;
  expect(executeProgram('rust', program)).toMatchObject({ kind: 'executed', stdout: '1 1 16 8 2\n' });
});

test('iterates the hidden type of a trait method called with a generic receiver', () => {
  const program = `trait Make {
    fn range(&self) -> impl Iterator<Item=u32>;
    fn vec(&self) -> impl IntoIterator<Item=i32>;
}
struct Source;
impl Make for Source {
    fn range(&self) -> impl Iterator<Item=u32> { 0..3 }
    fn vec(&self) -> impl IntoIterator<Item=i32> { vec![1, 2, 3] }
}
fn run<T: Make>(source: &T) {
    println!("{}", source.range().sum::<u32>());
    println!("{:?}", source.range().map(|x| x + 1).collect::<Vec<_>>());
    for x in source.range() { print!("{}", x); }
    println!();
    for x in source.vec() { print!("{}", x); }
    println!();
}
fn main() { run(&Source); }`;
  expect(executeProgram('rust', program)).toMatchObject({ kind: 'executed', stdout: '3\n[1, 2, 3]\n012\n123\n' });
});

test('copies the adjusted by-value receiver of a method on a Box', () => {
  const program = `#[derive(Copy, Clone)] struct S { x: i32 }
impl S { fn changed(mut self) -> i32 { self.x = 9; self.x } }
struct Holder { boxed: Box<S> }
fn main() {
    let s = Box::new(S { x: 1 });
    let h = Holder { boxed: Box::new(S { x: 2 }) };
    let f = || s.changed();
    println!("{} {} {} {} {}", f(), f(), s.x, h.boxed.changed(), h.boxed.x);
}`;
  expect(executeProgram('rust', program)).toMatchObject({ kind: 'executed', stdout: '9 9 1 9 2\n' });
});

test('follows indexed constant initializers while checking function bodies', () => {
  const program = `const A: [i32; 2] = [1, 2];
const B: [i32; 2] = [A[1], 3];
const C: [i32; 3] = [A[0]; 3];
const D: i32 = A[1] + 1;
fn main() { println!("{:?} {:?} {}", B, C, D); }`;
  expect(executeProgram('rust', program)).toMatchObject({ kind: 'executed', stdout: '[2, 3] [1, 1, 1] 3\n' });
  expect(executeProgram('rust', program.replace('A[1], 3', 'A[2], 3'))).toMatchObject({ kind: 'compileError' });
});

test('preserves untouched fields in constant arrays written through an unknown index', () => {
  const program = `struct S { x: i32, a: Option<String> }
const N: S = S { x: 1, a: None };
const P: (Option<String>, i32) = (None, 1);
const X: i32 = {
    let mut a = [N; 2];
    let mut b = [P, P];
    let i = 1_usize.wrapping_sub(1);
    a[i].x = 2;
    b[i].1 = 3;
    a[0].x + b[0].1
};
fn main() { println!("{}", X); }`;
  expect(executeProgram('rust', program)).toMatchObject({ kind: 'executed', stdout: '5\n' });
});

test('applies clone_from through standard containers according to their storage rules', () => {
  const program = `use std::collections::{BinaryHeap, VecDeque};
fn main() {
    let mut a = [[String::with_capacity(12)]];
    a.clone_from_slice(&[[String::from("abc")]]);
    let mut b = [Box::new(Vec::with_capacity(12))];
    b.clone_from_slice(&[Box::new(vec![1, 2])]);
    let mut o = Some(String::with_capacity(12));
    o.clone_from(&Some(String::from("abc")));
    let mut r: Result<String, ()> = Ok(String::with_capacity(12));
    r.clone_from(&Ok(String::from("abc")));
    let mut d = VecDeque::with_capacity(12);
    d.push_front(String::with_capacity(12));
    d.clone_from(&VecDeque::from([String::from("abc")]));
    let mut h = BinaryHeap::with_capacity(12);
    h.push(String::with_capacity(12));
    h.clone_from(&BinaryHeap::from([String::from("abc")]));
    println!("{} {} {} {} {} {} {} {}", a[0][0].capacity(), b[0].capacity(),
        o.unwrap().capacity(), r.unwrap().capacity(), d.capacity(), d[0].capacity(),
        h.capacity(), h.peek().unwrap().capacity());
}`;
  expect(executeProgram('rust', program)).toMatchObject({ kind: 'executed', stdout: '12 12 12 12 12 3 12 12\n' });
});

test('checks typed constant array lengths before and after scalar casts', () => {
  const program = `const YES: bool = 1 < 2;
fn main() {
    let a: [i32; (1 < 2) as usize] = [7];
    let b: [i32; YES as usize] = [7];
    let c: [i32; (true && false) as usize] = [];
    let d: [i32; (true || false) as usize] = [7];
    let e: [i32; f32::NAN as usize] = [];
    let f: [i32; f64::NAN as usize] = [];
    let g: [i32; f32::NEG_INFINITY as usize] = [];
    let h: [i32; f32::MAX as u8 as usize] = [0; 255];
    let i: [i32; (true || (1 / 0 == 2)) as usize] = [7];
    let j: [i32; ((-128i8 as u8) - (1 + 2u8)) as usize] = [0; 125];
    println!("{} {} {} {} {} {} {} {} {} {}", a.len(), b.len(), c.len(), d.len(),
        e.len(), f.len(), g.len(), h.len(), i.len(), j.len());
}`;
  expect(executeProgram('rust', program)).toMatchObject({ kind: 'executed', stdout: '1 1 0 1 0 0 0 255 1 125\n' });
  for (const [length, count] of [
    ['(255u8 + 1) as usize', 256],
    ['256u8 as usize', 256],
    ['(1u8 + 1u16) as usize', 2],
    ['(1u8 << 8) as usize', 0],
    ['1u8', 1],
  ] as const) {
    const invalid = rustMain(`let _: [i32; ${length}] = [0; ${count}];`);
    expect(executeProgram('rust', invalid)).toMatchObject({ kind: 'compileError' });
  }
});

test('reborrows explicitly constrained generic reference arguments', () => {
  const program = `fn id<T>(value: T) -> T { value }
fn use_it<T>(_: T) {}
fn main() {
    let mut n = 0;
    let r = &mut n;
    let q: Option<&mut i32> = Some(r);
    *q.unwrap() += 1;
    let x: &mut i32 = id(r);
    *x += 1;
    use_it::<&mut i32>(r);
    *r += 1;
    println!("{}", n);
}`;
  expect(executeProgram('rust', program)).toMatchObject({ kind: 'executed', stdout: '3\n' });
  const inferred = program.replace('q: Option<&mut i32> = Some(r)', 'q = Some(r)');
  expect(executeProgram('rust', inferred)).toMatchObject({ kind: 'compileError' });
});

test('binds written generics while inferring associated items and argument impl Traits', () => {
  const program = `trait M {
    fn first<I: Iterator>(&self, mut i: I) -> Option<I::Item> { i.next() }
    fn second<T>(&self, mut i: impl Iterator<Item=T>) -> Option<T> { i.nth(1) }
}
struct S;
impl M for S {}
fn first<I: Iterator>(mut iter: I) -> Option<I::Item> { iter.next() }
fn main() {
    let f = M::first::<std::ops::Range<i32>>;
    println!("{:?} {:?} {:?} {:?} {:?}",
        f(&S, 1..3), M::second::<i32>(&S, 1..3), S::second::<i32>(&S, 1..3),
        S.first::<std::ops::Range<i32>>(1..3), first::<std::ops::Range<i32>>(1..3));
}`;
  expect(executeProgram('rust', program)).toMatchObject({
    kind: 'executed',
    stdout: 'Some(1) Some(2) Some(2) Some(1) Some(1)\n',
  });
});

test('brings method-local where bounds into generic impl and trait bodies', () => {
  const program = `use std::fmt::Debug;
struct Pair<T> { x: T, y: T }
impl<T> Pair<T> {
    fn largest(&self) -> &T where T: PartialOrd {
        if self.x >= self.y { &self.x } else { &self.y }
    }
    fn show(&self) -> String where T: Debug { format!("{:?}", self.x) }
}
trait DisplaySelf {
    fn show(&self) -> String where Self: Debug { format!("{:?}", self) }
}
#[derive(Debug)]
struct A;
impl DisplaySelf for A {}
fn main() {
    let p = Pair { x: 3, y: 8 };
    println!("{} {} {}", p.largest(), p.show(), A.show());
}`;
  expect(executeProgram('rust', program)).toMatchObject({ kind: 'executed', stdout: '8 3 A\n' });
});

test('proves iterator capabilities through nested generic adapters', () => {
  const program = `fn f<I: DoubleEndedIterator<Item=i32> + ExactSizeIterator>(i: I) -> Vec<i32> {
    i.enumerate().take(2).rev().map(|(n, v)| n as i32 + v).rev().collect()
}
fn main() { println!("{:?}", f(3..7)); }`;
  expect(executeProgram('rust', program)).toMatchObject({ kind: 'executed', stdout: '[3, 5]\n' });
  const missing = program.replace(' + ExactSizeIterator', '');
  expect(executeProgram('rust', missing)).toMatchObject({ kind: 'compileError' });
});

test('prints the residual slice of Windows clones across both ends', () => {
  const program = rustMain(`let v = [1, 2, 3];
    let mut short = v.windows(4);
    let mut back = short.clone();
    println!("{:?} {:?}", short.next(), short);
    println!("{:?} {:?}", back.next_back(), back);
    let mut a = v.windows(2);
    let mut b = a.clone();
    println!("{:?} {:?} {:?}", a.next(), a.next_back(), a);
    println!("{:?} {:?}", a.next_back(), a);
    println!("{:?} {:?}", b.nth(8), b);`);
  expect(executeProgram('rust', program)).toMatchObject({
    kind: 'executed',
    stdout:
      'None Windows { v: [1, 2, 3], size: 4 }\nNone Windows { v: [], size: 4 }\n' +
      'Some([1, 2]) Some([2, 3]) Windows { v: [2], size: 2 }\n' +
      'None Windows { v: [], size: 2 }\nNone Windows { v: [], size: 2 }\n',
  });
});

test('checks explicit and implicit enum discriminants against isize', () => {
  const body = 'println!("{} {}", E::A as i64, E::B as i64);';
  const valid = rustMain(body, 'enum E { A = 9223372036854775806, B }');
  expect(executeProgram('rust', valid)).toMatchObject({
    kind: 'executed',
    stdout: '9223372036854775806 9223372036854775807\n',
  });
  const invalid = rustMain(body, 'enum E { A = 9223372036854775807, B }');
  expect(executeProgram('rust', invalid)).toMatchObject({ kind: 'compileError' });
  const tooWide = rustMain('println!("{}", E::A as i64);', 'enum E { A = 9223372036854775808 }');
  expect(executeProgram('rust', tooWide)).toMatchObject({ kind: 'compileError' });
});

test('checks loop bodies with facts valid after the back edge', () => {
  const loops = [
    'while x > 0 { x = x * 2; }',
    'for _ in 0..3 { x += 100; }',
    'for _ in [1, 2] { x += 100; }',
    'loop { x += 100; if x > 0 { break; } }',
  ];
  for (const loop of loops) {
    const overflow = rustMain(`println!("start"); let mut x: i8 = 100; ${loop}`);
    expect(executeProgram('rust', overflow)).toMatchObject({
      kind: 'executed',
      stdout: 'start\n',
      uncaughtException: expect.stringContaining('overflow'),
    });
  }
  const bounds = rustMain(`let mut n = 250u8;
    while n < 10 { n += 1; let z = [1, 2, 3]; let _w = z[5]; }`);
  expect(executeProgram('rust', bounds)).toMatchObject({ kind: 'compileError' });
});

test('rebuilds a partially extended BinaryHeap on iterator panic', () => {
  const program = `use std::cmp::Ordering;
use std::collections::BinaryHeap;
#[derive(Debug, Eq, PartialEq)]
struct K(i32);
impl Ord for K {
    fn cmp(&self, b: &Self) -> Ordering {
        print!("cmp {} {};", self.0, b.0);
        self.0.cmp(&b.0)
    }
}
impl PartialOrd for K {
    fn partial_cmp(&self, b: &Self) -> Option<Ordering> { Some(self.cmp(b)) }
}
fn main() {
    let mut h = BinaryHeap::from([K(1)]);
    h.extend((0..3).map(|n| {
        if n == 1 { panic!("stop"); }
        K(n + 2)
    }));
}`;
  expect(executeProgram('rust', program)).toMatchObject({ kind: 'executed', stdout: 'cmp 2 1;' });
});

test('collects dropped turtles on panic and process exit', () => {
  for (const [ending, y] of [
    ['a.turnRight(); a.turnRight(); a.forward();', -1],
    ['std::process::exit(0);', 0],
  ] as const) {
    const program = rustMain(
      `let b = Turtle::new(5, 5);
      consume(b);
      let mut a = Turtle::new(0, 0);
      ${ending}`,
      'fn consume(mut t: Turtle) { t.forward(); }'
    );
    const expected = { finalTurtles: [{ x: 0, y }] };
    expect(executeProgram('rust', program)).toMatchObject({ kind: 'executed', ...expected });
    expect(traceProgram('rust', program, program)).toMatchObject(expected);
  }
});

test('checks multiple impl Trait bounds and explicit dyn object lifetimes', () => {
  const program = `use std::fmt::{Debug, Display};
fn show(x: &(impl Display + Debug)) -> String { format!("{} {:?}", x, x) }
fn make() -> impl Display + Clone { 5 }
fn items<'a>(x: &'a [i32]) -> impl Iterator<Item = &'a i32> + 'a { x.iter() }
fn boxed<'a>(x: &'a i32) -> Box<dyn Display + 'a> { Box::new(x) }
fn prefix<'a>(x: &'a i32) -> Box<dyn 'a + Display> { boxed(x) }
fn main() {
    let n = 7;
    let values = [8, 9];
    println!("{} {} {:?} {} {}", show(&"a"), make().clone(),
        items(&values).collect::<Vec<_>>(), boxed(&n), prefix(&n));
    let singleton: (i32,) = (1,);
    println!("{}", singleton.0);
}`;
  expect(executeProgram('rust', program)).toMatchObject({
    kind: 'executed',
    stdout: 'a "a" 5 [8, 9] 7 7\n1\n',
  });
  const missing = program.replace('impl Display + Clone', 'impl Display');
  expect(executeProgram('rust', missing)).toMatchObject({ kind: 'compileError' });
  const ambiguous = program.replace('&(impl Display + Debug)', '&impl Display + Debug');
  expect(executeProgram('rust', ambiguous)).toMatchObject({ kind: 'compileError' });
});

test('uses the mode of each captured projection to lay out a closure', () => {
  const program = `struct S { a: String, b: [u8; 64] }
struct Texts { a: String, b: String }
fn size<T>(_: T) -> usize { std::mem::size_of::<T>() }
fn main() {
    let s = S { a: String::new(), b: [0; 64] };
    let t = Texts { a: String::from("a"), b: String::from("b") };
    let f = || { drop(s.a); println!("{}", s.b[0]); };
    let g = || { drop(t.a); println!("{}", t.b); };
    println!("{} {}", size(f), size(g));
}`;
  expect(executeProgram('rust', program)).toMatchObject({ kind: 'executed', stdout: '32 32\n' });
});

test('uses the outer reference contract even when its referent is inferred', () => {
  const program = `fn id<T>(x: T) -> T { x }
fn main() {
    let mut v = vec![1];
    let r = &mut v;
    let a: &mut _ = id(r);
    a.push(2);
    let b: &mut Vec<_> = id(r);
    b.push(3);
    let c: Option<&mut Vec<_>> = Some(r);
    c.unwrap().push(4);
    r.push(5);
    println!("{:?}", v);
}`;
  expect(executeProgram('rust', program)).toMatchObject({ kind: 'executed', stdout: '[1, 2, 3, 4, 5]\n' });
});

test('skips unreachable while bodies when the condition stays known after the back edge', () => {
  const source = rustMain(`while false { let a = [1, 2]; let _x = a[3]; }
    let n = 0;
    while n > 5 { let a = [1, 2]; let _x = a[3]; }
    println!("kept");`);
  expect(executeProgram('rust', source)).toMatchObject({ kind: 'executed', stdout: 'kept\n' });
});

test('uses the declared precision of mathematical constants in array lengths', () => {
  const program = `use std::f64::consts::PI;
fn main() {
    let a: [i32; std::f64::consts::PI as usize] = [0; 3];
    let b: [i32; std::f32::consts::E as usize] = [0; 2];
    let c: [i32; PI as usize] = [0; 3];
    println!("{} {} {}", a.len(), b.len(), c.len());
}`;
  expect(executeProgram('rust', program)).toMatchObject({ kind: 'executed', stdout: '3 2 3\n' });
});

test('takes constant array and UTF-8 string lengths at each array declaration site', () => {
  const program = `const NAMES: [&str; 3] = ["a", "b", "c"];
const N: usize = NAMES.len();
const SLICE: &[i32] = &[7, 8, 9, 10];
const TEXT: &str = "élan";
fn main() {
    let counts = [0; N];
    let typed: [i32; NAMES.len()] = [0; 3];
    let slice: [i32; SLICE.len()] = [0; 4];
    let text: [i32; TEXT.len()] = [0; 5];
    let literal: [i32; [1, 2].len()] = [0; 2];
    println!("{:?} {} {} {} {}", counts, typed.len(), slice.len(), text.len(), literal.len());
}`;
  expect(executeProgram('rust', program)).toMatchObject({ kind: 'executed', stdout: '[0, 0, 0] 3 4 5 2\n' });
  const mixed = rustMain('let _: [i32; [1, false].len()] = [0; 2];');
  expect(executeProgram('rust', mixed)).toMatchObject({ kind: 'compileError' });
});

test('requires sized by-value inputs, returns and bindings while allowing borrowed trait objects', () => {
  const program = `trait Shape {}
struct Square;
impl Shape for Square {}
fn draw(s: &dyn Shape) {
    let borrowed: &dyn Shape = s;
    let _: dyn Shape = *borrowed;
    println!("draw");
}
fn main() { draw(&Square); }`;
  expect(executeProgram('rust', program)).toMatchObject({ kind: 'executed', stdout: 'draw\n' });
  for (const body of ['let _x: dyn Shape = unimplemented!();', 'let s: &dyn Shape = &Square; let _x = *s;']) {
    expect(
      executeProgram('rust', rustMain(body, 'trait Shape {} struct Square; impl Shape for Square {}'))
    ).toMatchObject({ kind: 'compileError' });
  }
  for (const declaration of [
    'fn area(_s: dyn Shape) -> i32 { 1 }',
    'fn area(_s: (i32, dyn Shape)) -> i32 { 1 }',
    'fn area() -> dyn Shape { unimplemented!() }',
  ]) {
    expect(executeProgram('rust', rustMain('', `trait Shape {} ${declaration}`))).toMatchObject({
      kind: 'compileError',
    });
  }
});

test('defaults boxed strings and slices to empty values without an element bound', () => {
  const program = `struct NoDefault;
fn main() {
    let a: Box<str> = Default::default();
    let b: Box<[i64]> = Box::default();
    let c: Box<[NoDefault]> = Default::default();
    let d: Box<i32> = Box::default();
    println!("{} {} {} {}", a.is_empty(), b.len(), c.len(), *d);
}`;
  expect(executeProgram('rust', program)).toMatchObject({ kind: 'executed', stdout: 'true 0 0 0\n' });
});

test('checks typed repeated allocations before converting the count to a number', () => {
  for (const [body, location] of [
    ['let _ = vec![0u8; 9223372036854775808usize];', 'alloc/src/raw_vec/mod.rs:28:5'],
    ['let _ = vec![0u64; usize::MAX / 4];', 'alloc/src/raw_vec/mod.rs:28:5'],
    ['let mut v = vec![0u8]; v.resize(usize::MAX, 0);', 'alloc/src/raw_vec/mod.rs:28:5'],
    ['let _ = [0u8, 1].repeat(usize::MAX);', 'alloc/src/slice.rs:524:50'],
    ['let _ = "ab".repeat(usize::MAX);', 'alloc/src/slice.rs:524:50'],
  ] as const) {
    const run = executeProgram('rust', rustMain(body));
    expect(run).toMatchObject({
      kind: 'executed',
      uncaughtException: expect.stringContaining(`${location}:\ncapacity overflow`),
    });
  }
  const tooLarge = executeProgram('rust', rustMain('let _ = vec![0u8; 1usize << 50];'));
  expect(tooLarge).toMatchObject({
    kind: 'executed',
    uncaughtException: expect.stringContaining('memory allocation of 1125899906842624 bytes failed'),
  });
});

test('captures array storage before slice coercion and projects destructured closure captures', () => {
  const program = `struct S { a: String, b: [u8; 64] }
struct Nested { x: S, y: u64 }
fn size<T>(_: T) -> usize { std::mem::size_of::<T>() }
fn main() {
    let s = S { a: String::new(), b: [0; 64] };
    let mixed = || { drop(s.a); println!("{} {} {}", s.b.len(), s.b.iter().count(), s.b.is_empty()); };
    let nested = Nested { x: S { a: String::new(), b: [1; 64] }, y: 7 };
    let named = || { let Nested { x: S { a, b: _ }, y: _ } = nested; drop(a); };
    let pair = (String::new(), [2u8; 64]);
    let tuple = || { let (a, _) = pair; drop(a); };
    println!("{} {} {}", size(mixed), size(named), size(tuple));
    println!("{} {} {}", nested.x.b[0], nested.y, pair.1[0]);
}`;
  expect(executeProgram('rust', program)).toMatchObject({
    kind: 'executed',
    stdout: '32 24 24\n1 7 2\n',
  });
});

test('uses Rust relation methods for Ord extrema and forwards free extrema to Ord overrides', () => {
  const program = `use std::cmp::{self, Ordering};
#[derive(Eq, PartialEq)]
struct Job(i32);
impl PartialOrd for Job {
    fn partial_cmp(&self, other: &Self) -> Option<Ordering> {
        print!("p{}:{} ", self.0, other.0);
        Some(self.0.cmp(&other.0))
    }
}
impl Ord for Job {
    fn cmp(&self, other: &Self) -> Ordering {
        print!("c{}:{} ", self.0, other.0);
        other.0.cmp(&self.0)
    }
}
#[derive(Eq, PartialEq, PartialOrd)]
struct Override(i32);
impl Ord for Override {
    fn cmp(&self, other: &Self) -> Ordering { self.0.cmp(&other.0) }
    fn max(self, other: Self) -> Self { Self(self.0 + other.0) }
}
fn main() {
    println!("{} {}", Job(1).max(Job(5)).0, Job(1).min(Job(5)).0);
    println!("{} {}", cmp::max(Job(1), Job(5)).0, cmp::min(Job(1), Job(5)).0);
    println!("{}", Job(5).clamp(Job(1), Job(3)).0);
    println!("{}", cmp::max(Override(2), Override(4)).0);
    println!("{}", [Job(1), Job(5)].into_iter().max().unwrap().0);
}`;
  expect(executeProgram('rust', program)).toMatchObject({
    kind: 'executed',
    stdout: 'p5:1 p5:1 5 1\np5:1 p5:1 5 1\np1:3 p5:1 p5:3 3\n6\nc1:5 1\n',
  });
});

test('Option and Result map_or release owned boxed callbacks', () => {
  const program = rustMain(
    `println!("{}", None::<i32>.map_or(7, callback("none")));
    println!("{}", Err::<i32, Probe>(Probe("error")).map_or(8, callback("err")));
    println!("{}", Some(9).map_or(0, callback("some")));
    println!("{}", Ok::<i32, Probe>(10).map_or(0, callback("ok")));`,
    `struct Probe(&'static str);
    impl Drop for Probe { fn drop(&mut self) { println!("drop {}", self.0); } }
    fn callback(label: &'static str) -> Box<dyn FnOnce(i32) -> i32> {
        let probe = Probe(label);
        Box::new(move |value| { drop(probe); value + 1 })
    }`
  );
  expect(executeProgram('rust', program)).toMatchObject({
    kind: 'executed',
    stdout: 'drop none\n7\ndrop err\ndrop error\n8\ndrop some\n10\ndrop ok\n11\n',
  });
});

test('map_or drops its pending result when discarding the alternative panics', () => {
  const items = `struct Probe(bool);
    impl Drop for Probe {
        fn drop(&mut self) {
            if self.0 { panic!("discarded argument"); }
            println!("return value");
        }
    }`;
  for (const body of [
    `let fails = Probe(true);
     let callback: Box<dyn FnOnce(i32) -> Probe> = Box::new(move |_| { drop(fails); Probe(false) });
     let _value = None::<i32>.map_or(Probe(false), callback);`,
    'let _value = Some(1).map_or(Probe(true), |_| Probe(false));',
  ]) {
    expect(executeProgram('rust', rustMain(body, items))).toMatchObject({
      kind: 'executed',
      stdout: 'return value\n',
      uncaughtException: expect.stringContaining('discarded argument'),
    });
  }
});

test('Option and Result map_or_else drop the selected callback before the unused callback', () => {
  const program = rustMain(
    `println!("{}", Some(1).map_or_else(fallback("none"), mapper("some")));
     println!("{}", None.map_or_else(fallback("none"), mapper("some")));
     println!("{}", Ok(2).map_or_else(mapper("err"), mapper("ok")));
     println!("{}", Err(3).map_or_else(mapper("err"), mapper("ok")));`,
    `struct Capture(&'static str);
     impl Capture { fn name(&self) -> &'static str { self.0 } }
     impl Drop for Capture { fn drop(&mut self) { println!("drop {}", self.0); } }
     fn fallback(name: &'static str) -> Box<dyn FnOnce() -> i32> {
         let capture = Capture(name);
         Box::new(move || { println!("call {}", capture.name()); 0 })
     }
     fn mapper(name: &'static str) -> Box<dyn FnOnce(i32) -> i32> {
         let capture = Capture(name);
         Box::new(move |value| { println!("call {}", capture.name()); value })
     }`
  );
  expect(executeProgram('rust', program)).toMatchObject({
    kind: 'executed',
    stdout:
      'call some\ndrop some\ndrop none\n1\ncall none\ndrop none\ndrop some\n0\n' +
      'call ok\ndrop ok\ndrop err\n2\ncall err\ndrop err\ndrop ok\n3\n',
  });
});

test('map_or_else drops its pending value when the unused callback capture panics', () => {
  const program = rustMain(
    `let fails = Probe(true);
     let _value = Some(1).map_or_else(move || { drop(fails); Probe(false) }, |_| Probe(false));`,
    `struct Probe(bool);
     impl Drop for Probe {
         fn drop(&mut self) {
             if self.0 { panic!("unused callback"); }
             println!("return value");
         }
     }`
  );
  expect(executeProgram('rust', program)).toMatchObject({
    kind: 'executed',
    stdout: 'return value\n',
    uncaughtException: expect.stringContaining('unused callback'),
  });
});

test('outcome predicates drop skipped boxed callbacks and rejected payloads', () => {
  const program = rustMain(
    `println!("{}", None::<i32>.is_some_and(predicate("none")));
     println!("{}", None::<i32>.is_none_or(predicate("none or")));
     println!("{}", Err::<i32, _>(Probe("err payload")).is_ok_and(predicate("err predicate")));
     println!("{}", Ok::<_, i32>(Probe("ok payload")).is_err_and(predicate("ok predicate")));
     println!("{}", Some(2).is_some_and(predicate("used")));`,
    `struct Probe(&'static str);
     impl Drop for Probe { fn drop(&mut self) { println!("{}", self.0); } }
     fn predicate(name: &'static str) -> Box<dyn FnOnce(i32) -> bool> {
         let probe = Probe(name);
         Box::new(move |_| { drop(probe); true })
     }`
  );
  expect(executeProgram('rust', program)).toMatchObject({
    kind: 'executed',
    stdout:
      'none\nfalse\nnone or\ntrue\nerr predicate\nerr payload\nfalse\nok predicate\nok payload\nfalse\nused\ntrue\n',
  });
});

test('native outcome methods call boxed trait objects that borrow a mutable closure', () => {
  const program = rustMain(`let mut total = 0;
    let mut add = |value| { total += value; total };
    let boxed: Box<dyn FnMut(i32) -> i32> = Box::new(&mut add);
    println!("{} {}", Some(3).map_or(0, boxed), add(4));`);
  expect(executeProgram('rust', program)).toMatchObject({ kind: 'executed', stdout: '3 7\n' });
});

test('comparison selectors drop discarded inputs, keys, and callback captures in Rust order', () => {
  const program = rustMain(
    `let capture = Capture;
    let winner = cmp::max_by(Item(1), Item(2), move |a, b| {
        drop(capture);
        a.0.cmp(&b.0)
    });
    println!("winner {}", winner.0);
    drop(winner);
    let capture = Capture;
    let winner = cmp::min_by_key(Item(3), Item(4), move |a| { let _keep = &capture; Key(a.0) });
    println!("winner {}", winner.0);
    drop(winner);
    let winner = Item(9).clamp(Item(5), Item(7));
    println!("winner {}", winner.0);
    drop(winner);
    let _ = std::thread::spawn(|| {
        let capture = Capture;
        let _ = cmp::max_by_key(Item(1), Item(2), move |a| {
            let _keep = &capture;
            if a.0 == 1 { panic!("key"); }
            Key(a.0)
        });
    }).join();
    let _ = std::thread::spawn(|| {
        let capture = Capture;
        let _ = cmp::min_by(Item(1), Item(2), move |_, _| { let _keep = &capture; panic!("compare"); });
    }).join();`,
    `use std::cmp;
#[derive(PartialEq, Eq, PartialOrd, Ord)]
struct Item(i32);
impl Drop for Item { fn drop(&mut self) { println!("item {}", self.0); } }
#[derive(PartialEq, Eq, PartialOrd, Ord)]
struct Key(i32);
impl Drop for Key { fn drop(&mut self) { println!("key {}", self.0); } }
struct Capture;
impl Drop for Capture { fn drop(&mut self) { println!("capture"); } }`
  );
  expect(executeProgram('rust', program)).toMatchObject({
    kind: 'executed',
    stdout:
      'capture\nitem 1\nwinner 2\nitem 2\nkey 3\nkey 4\ncapture\nitem 4\nwinner 3\nitem 3\n' +
      'item 5\nitem 9\nwinner 7\nitem 7\nkey 2\ncapture\nitem 2\nitem 1\ncapture\nitem 2\nitem 1\n',
  });
});

test('reports exact written range bounds before converting them into byte or slice offsets', () => {
  for (const [body, message] of [
    [
      'let s = String::from("abc"); let _ = &s[..=s.len()];',
      'end byte index 3 is out of bounds for string of length 3',
    ],
    [
      'let s = String::from("abc"); let _ = &s[1..=usize::MAX];',
      'end byte index 18446744073709551615 is out of bounds for string of length 3',
    ],
    ['let s = String::from("abc"); let _ = &s[6..=5];', 'start byte index 6 is out of bounds for string of length 3'],
    [
      'let s = String::from("éx"); let _ = &s[..=0];',
      "end byte index 1 is not a char boundary; it is inside 'é' (bytes 0..2 of string)",
    ],
    [
      'let v = vec![1, 2, 3]; let _ = &v[1..=usize::MAX];',
      'range end index 18446744073709551615 out of range for slice of length 3',
    ],
  ] as const) {
    expect(executeProgram('rust', rustMain(body))).toMatchObject({
      kind: 'executed',
      uncaughtException: expect.stringContaining(message),
    });
  }
});

test('uses the individual Rust relation operators for heap sifts and reverses operands for Reverse', () => {
  const program = `use std::cmp::{Ordering, Reverse};
use std::collections::BinaryHeap;
#[derive(Clone, Copy, Eq, PartialEq)]
struct K(i32);
impl PartialOrd for K {
    fn partial_cmp(&self, other: &Self) -> Option<Ordering> { Some(self.0.cmp(&other.0)) }
    fn lt(&self, other: &Self) -> bool { print!("lt{}:{} ", self.0, other.0); self.0 < other.0 }
    fn le(&self, other: &Self) -> bool { print!("le{}:{} ", self.0, other.0); self.0 <= other.0 }
    fn ge(&self, other: &Self) -> bool { print!("ge{}:{} ", self.0, other.0); self.0 >= other.0 }
}
impl Ord for K {
    fn cmp(&self, other: &Self) -> Ordering {
        print!("cmp{}:{} ", self.0, other.0);
        other.0.cmp(&self.0)
    }
}
fn main() {
    let mut h = BinaryHeap::from([K(3), K(1), K(2)]);
    println!("{}", h.peek().unwrap().0);
    h.push(K(5));
    println!("{}", h.pop().unwrap().0);
    println!("{:?}", h.into_sorted_vec().into_iter().map(|k| k.0).collect::<Vec<_>>());
    println!("{}", Reverse(K(1)) < Reverse(K(2)));
    println!("{:?}", Reverse(K(1)).cmp(&Reverse(K(2))));
    let mut keys = [K(3), K(1), K(2)];
    keys.sort_by_key(|k| Reverse(*k));
    println!("{:?}", keys.map(|k| k.0));
}`;
  expect(executeProgram('rust', program)).toMatchObject({
    kind: 'executed',
    stdout:
      'le1:2 ge3:2 3\nle5:1 le5:3 le3:2 le1:3 5\nlt2:1 [1, 2, 3]\nlt2:1 false\ncmp2:1 Less\nlt3:1 lt1:2 lt3:2 [3, 2, 1]\n',
  });
});

test('lints only reachable let-condition and let-else bodies', () => {
  const program = `fn main() {
    let optional: Option<i32> = None;
    while let Some(_) = optional { let a = [1, 2]; let _x = a[3]; }
    while let Some(_) = None::<i32> { let a = [1, 2]; let _x = a[3]; }
    let n = 3;
    while let 4 = n { let a = [1, 2]; let _x = a[3]; }
    if let Some(_) = optional { let a = [1, 2]; let _x = a[3]; }
    let Some(_) = Some(3) else { let a = [1, 2]; let _x = a[3]; return; };
    println!("alive");
}`;
  expect(executeProgram('rust', program)).toMatchObject({ kind: 'executed', stdout: 'alive\n' });
  const reached = program.replace('while let 4 = n', 'while let 3 = n');
  expect(executeProgram('rust', reached)).toMatchObject({ kind: 'compileError' });
});

test('a diverging match guard leaves the paths that skip it reachable to panic lints', () => {
  const outOfBounds = 'let values = [0]; let _value = values[1];';
  for (const body of [
    `match flag { true if { return; } => {}, _ => { ${outOfBounds} } }`,
    `loop { match flag { true if { break; } => {}, _ => { ${outOfBounds} } } }`,
    `match true { true if flag && let Some(_) = Some({ return; }) => {}, _ => { ${outOfBounds} } }`,
  ]) {
    const program = rustMain('check(false);', `fn check(flag: bool) { ${body} }`);
    expect(executeProgram('rust', program)).toMatchObject({
      kind: 'compileError',
      diagnostics: [expect.objectContaining({ message: expect.stringContaining('配列の範囲外') })],
    });
  }

  for (const condition of ['{ return; }', 'let Some(_) = Some(()) && { return; }', 'let _x = 1 && { return; }']) {
    const unreachable = rustMain(
      'check();',
      `fn check() { match true { true if ${condition} => {}, _ => { ${outOfBounds} } } }`
    );
    expect(executeProgram('rust', unreachable).kind).toBe('executed');
  }

  for (const pattern of ['(_, _)', '(_x, _y)', '(..)']) {
    const program = rustMain(
      'check((1, 2));',
      `fn check(pair: (i32, i32)) {
        match true { true if let ${pattern} = pair && { return; } => {}, _ => { ${outOfBounds} } }
      }`
    );
    expect(executeProgram('rust', program).kind).toBe('executed');
    const irrefutableArm = program.replace('match true { true if let', `match pair { ${pattern} if let`);
    expect(executeProgram('rust', irrefutableArm).kind).toBe('executed');
  }
});

test('panic lints know named constants used as irrefutable arm and guard patterns', () => {
  const items = '#[derive(PartialEq, Eq)] enum Token { End } const STOP: Token = Token::End;';
  for (const pattern of ['STOP if { return; }', '_ if let STOP = value && { return; }']) {
    const program = rustMain(
      'check(Token::End);',
      `${items}
       fn check(value: Token) {
           match value { ${pattern} => {}, _ => { let a = [0]; let _n = a[1]; } }
       }`
    );
    expect(executeProgram('rust', program).kind).toBe('executed');
    expect(executeProgram('rust', program.replace('enum Token { End }', 'enum Token { End, Next }'))).toMatchObject({
      kind: 'compileError',
      diagnostics: [expect.objectContaining({ message: expect.stringContaining('配列の範囲外') })],
    });
  }
});

test('panic lints evaluate refutable named patterns when the matched value is known', () => {
  for (const pattern of ['YES if { return; }', '_ if let YES = true && { return; }']) {
    const program = rustMain(
      `match true { ${pattern} => {}, _ => { let a = [0]; let _n = a[1]; } }`,
      'const YES: bool = true;'
    );
    expect(executeProgram('rust', program).kind).toBe('executed');
    expect(executeProgram('rust', program.replace('const YES: bool = true', 'const YES: bool = false'))).toMatchObject({
      kind: 'compileError',
      diagnostics: [expect.objectContaining({ message: expect.stringContaining('配列の範囲外') })],
    });
  }
});

test('panic lints evaluate named range bounds in arms and guards', () => {
  for (const pattern of ['LOW..=2', '0..=HIGH', 'LOW..HIGH', '_ if let LOW..=HIGH = 1 &&']) {
    const guard = pattern.startsWith('_ if') ? pattern : `${pattern} if`;
    const program = rustMain(
      `match 1i32 { ${guard} { return; } => {}, _ => { let a = [0]; let _n = a[1]; } }`,
      'const LOW: i32 = 0; const HIGH: i32 = 2;'
    );
    expect(executeProgram('rust', program).kind).toBe('executed');
    expect(
      executeProgram('rust', program.replace('match 1i32', 'match 3i32').replace('= 1 &&', '= 3 &&'))
    ).toMatchObject({
      kind: 'compileError',
      diagnostics: [expect.objectContaining({ message: expect.stringContaining('配列の範囲外') })],
    });
  }
});

test('panic lints compare character and float range bounds using their checked scalar type', () => {
  for (const [input, pattern, items] of [
    ["'b'", "LOW..='z'", "const LOW: char = 'a';"],
    [String.raw`'\u{10000}'`, String.raw`'\u{e000}'..=HIGH`, String.raw`const HIGH: char = '\u{10000}';`],
    ['char::MAX', "'z'..=char::MAX", ''],
    ['TOP', "'z'..=char::MAX", 'const TOP: char = char::MAX;'],
    ['1.0f32', 'LOW..=2.0', 'const LOW: f32 = 0.0;'],
    ['0.1f32', '..=0.1', ''],
  ]) {
    const body = `match ${input} { ${pattern} if { return; } => {}, _ => { let a = [0]; let _n = a[1]; } }`;
    expect(executeProgram('rust', rustMain(body, items)).kind).toBe('executed');
  }
});

test('panic lints visit named aggregate patterns with partially known inputs', () => {
  const arm = 'VALUE => { let a = [0]; let _n = a[1]; }, _ => {}';
  const option = 'const VALUE: Option<i32> = Some(1);';
  for (const [items, input] of [
    [option, 'Some(1)'],
    ['const VALUE: [i32; 1] = [1];', '[1]'],
    ['#[derive(PartialEq, Eq)] struct Point { x: i32 } const VALUE: Point = Point { x: 1 };', '(Point { x: 1 })'],
  ]) {
    expect(executeProgram('rust', rustMain(`match ${input} { ${arm} }`, items))).toMatchObject({
      kind: 'compileError',
      diagnostics: [expect.objectContaining({ message: expect.stringContaining('配列の範囲外') })],
    });
  }
  expect(executeProgram('rust', rustMain(`match None::<i32> { ${arm} }`, option)).kind).toBe('executed');
});

test('panic lints recognize named array and record patterns whose fields are all known', () => {
  for (const [items, input, different] of [
    ['const VALUE: [i32; 1] = [1];', '[1]', '[2]'],
    ['const VALUE: [i32; 2] = [1; 2];', '[1; 2]', '[2; 2]'],
    ['const VALUE: [i32; 2] = [1; 2];', '[1, 1]', '[1, 2]'],
    [
      '#[derive(PartialEq, Eq)] struct Point { x: i32 } const VALUE: Point = Point { x: 1 };',
      '(Point { x: 1 })',
      '(Point { x: 2 })',
    ],
    [
      '#[derive(PartialEq, Eq)] struct Point { x: i32, y: i32 } const VALUE: Point = Point { x: 1, y: 2 };',
      '({ let base = Point { x: 0, y: 2 }; Point { x: 1, ..base } })',
      '({ let base = Point { x: 0, y: 3 }; Point { x: 1, ..base } })',
    ],
    [
      '#[derive(PartialEq, Eq)] enum Token { Value { x: i32 }, End } const VALUE: Token = Token::Value { x: 1 };',
      '(Token::Value { x: 1 })',
      '(Token::Value { x: 2 })',
    ],
  ]) {
    const arm = 'VALUE if { return; } => {}, _ => { let a = [0]; let _n = a[1]; }';
    expect(executeProgram('rust', rustMain(`match ${input} { ${arm} }`, items)).kind).toBe('executed');
    expect(executeProgram('rust', rustMain(`match ${different} { ${arm} }`, items))).toMatchObject({
      kind: 'compileError',
      diagnostics: [expect.objectContaining({ message: expect.stringContaining('配列の範囲外') })],
    });
  }
});

test('panic lints match rounded f32 literals in record patterns', () => {
  const program = rustMain(
    `match (Token::Value { x: 0.1 }) {
        Token::Value { x: 0.1 } => { let a = [0]; let _n = a[1]; },
        _ => {},
    }`,
    'enum Token { Value { x: f32 }, End }'
  );
  expect(executeProgram('rust', program)).toMatchObject({
    kind: 'compileError',
    diagnostics: [expect.objectContaining({ message: expect.stringContaining('配列の範囲外') })],
  });
  expect(executeProgram('rust', program.replace('x: 0.1 } =>', 'x: 0.2 } =>')).kind).toBe('executed');
});

test('a skipped match guard cannot establish a constant for the next arm', () => {
  const program = rustMain(
    'println!("{}", quotient(false));',
    `fn quotient(flag: bool) -> i32 {
         let mut n = 1;
         match flag { true if { n = 0; false } => 0, _ => 10 / n }
     }`
  );
  expect(executeProgram('rust', program)).toMatchObject({ kind: 'executed', stdout: '10\n' });
  expect(executeProgram('rust', program.replace('quotient(false)', 'quotient(true)'))).toMatchObject({
    kind: 'executed',
    uncaughtException: expect.stringContaining('divide by zero'),
  });
});

test('a successful match drops guard locals before the arm pattern bindings', () => {
  const program = rustMain(
    `match Probe("arm") {
        _arm if let Some(_first) = Some(Probe("first")) && let Some(_second) = Some(Probe("second")) => {
            println!("body");
        }
        _ => {}
    }
    match Probe("scrutinee") {
        _failed if let Some(_early) = Some(Probe("early")) && false => {}
        _kept => println!("fallback"),
    }`,
    `struct Probe(&'static str);
     impl Drop for Probe { fn drop(&mut self) { println!("{}", self.0); } }`
  );
  expect(executeProgram('rust', program)).toMatchObject({
    kind: 'executed',
    stdout: 'body\nsecond\nfirst\narm\nearly\nfallback\nscrutinee\n',
  });
});

test('dispatches PartialEq inequality independently of equality', () => {
  const program = `struct Item(i32);
impl PartialEq for Item {
    fn eq(&self, other: &Self) -> bool { print!("eq "); self.0 == other.0 }
    fn ne(&self, other: &Self) -> bool { print!("ne "); self.0 != other.0 }
}
struct DefaultNe(i32);
impl PartialEq for DefaultNe {
    fn eq(&self, other: &Self) -> bool { print!("default "); self.0 == other.0 }
}
fn different<T: PartialEq>(a: T, b: T) -> bool { a != b }
fn main() {
    println!("{}", Item(1) != Item(2));
    println!("{}", different(Item(1), Item(1)));
    println!("{}", Item(1) == Item(2));
    println!("{}", DefaultNe(1) != DefaultNe(2));
    println!("{}", Box::new(Item(1)) != Box::new(Item(2)));
}`;
  expect(executeProgram('rust', program)).toMatchObject({
    kind: 'executed',
    stdout: 'ne true\nne false\neq false\ndefault true\nne true\n',
  });
});

test('limits a temporary method receiver borrow to its statement or block tail', () => {
  const working = rustMain(`println!("{}", String::from("hello").as_str());
    println!("{:?}", vec![1, 2].as_slice());
    let owner = String::from("live");
    let borrowed = owner.as_str();
    println!("{}", borrowed);
    let extended = &String::from("extended");
    println!("{}", extended);`);
  expect(executeProgram('rust', working)).toMatchObject({
    kind: 'executed',
    stdout: 'hello\n[1, 2]\nlive\nextended\n',
  });
  for (const body of [
    'let r = String::from("hello").as_str(); println!("{}", r);',
    'let r = vec![1, 2, 3].as_slice(); println!("{:?}", r);',
    'println!("{}", { String::from("hello").as_str() });',
    'let r = || String::from("hello").as_str(); println!("{}", r());',
  ]) {
    expect(executeProgram('rust', rustMain(body))).toMatchObject({ kind: 'compileError' });
  }
});

test('rejects unsized fields in enums and before the final field of a struct', () => {
  for (const item of [
    'enum E { V(dyn Shape) }',
    'enum E { V { field: dyn Shape } }',
    'enum E { V(str) }',
    'enum E { V([dyn Shape; 2]) }',
    'struct S { first: dyn Shape, last: i32 }',
    'struct S { array: [dyn Shape; 2] }',
  ]) {
    expect(executeProgram('rust', rustMain('', `trait Shape {} ${item}`))).toMatchObject({ kind: 'compileError' });
  }
  expect(executeProgram('rust', rustMain('', 'trait Shape {} struct S { tail: dyn Shape }'))).toMatchObject({
    kind: 'executed',
  });
});

test('requires irrefutable patterns in explicit and inferred closure parameters', () => {
  for (const body of [
    'let f = |Some(x): Option<i32>| x; println!("{}", f(Some(3)));',
    'let f = |true: bool| 1; println!("{}", f(false));',
    'let f = |Some(x)| x; println!("{}", f(Some(3)));',
  ]) {
    expect(executeProgram('rust', rustMain(body))).toMatchObject({ kind: 'compileError' });
  }
  expect(executeProgram('rust', rustMain('let f = |(a, b)| a + b; println!("{}", f((1, 2)));'))).toMatchObject({
    kind: 'executed',
    stdout: '3\n',
  });
});

test('takes closure parameter types from callable object and field bounds', () => {
  const program = `use std::collections::HashMap;
struct Cacher<T: Fn(u32) -> u32> { calculation: T }
struct Named<F> where F: Fn(&str) -> usize { f: F }
struct Boxed { f: Box<dyn Fn(&str) -> usize> }
fn main() {
    let c = Cacher { calculation: |n| n.pow(2) };
    let named = Named { f: |s| s.len() };
    let boxed = Boxed { f: Box::new(|s| s.len()) };
    let f: &dyn Fn(&Vec<i32>) -> usize = &|values| values.len();
    let add: Box<dyn Fn((i32, i32)) -> i32> = Box::new(|p| p.0 + p.1);
    let mut callbacks: HashMap<&str, Box<dyn Fn(&[i32]) -> i32>> = HashMap::new();
    callbacks.insert("sum", Box::new(|values| values.iter().sum()));
    println!("{} {} {} {} {} {}", (c.calculation)(3), (named.f)("ab"), (boxed.f)("abc"),
        f(&vec![1]), add((1, 2)), callbacks["sum"](&[2, 3]));
}`;
  expect(executeProgram('rust', program)).toMatchObject({ kind: 'executed', stdout: '9 2 3 1 3 5\n' });
});

test('a transitive static lifetime bound permits passing a borrowed input to a static parameter', () => {
  const program = `fn needs_static<T: 'static>(_: T) {}
fn check<'a: 'b, 'b: 'static>(value: &'a i32) { needs_static(value); }
fn main() { check(&1); }`;
  expect(executeProgram('rust', program).kind).toBe('executed');
  expect(executeProgram('rust', program.replace("'b: 'static", "'b")).kind).toBe('compileError');
});

test('retains static callback bounds through generic parameters and trait objects', () => {
  const program = `fn named<F: Fn(i32) -> i32 + 'static>(f: F) -> Box<dyn Fn(i32) -> i32> { Box::new(f) }
fn after<F>(f: F) -> Box<dyn Fn(i32) -> i32> where F: Fn(i32) -> i32 + 'static { Box::new(f) }
fn anonymous(f: impl Fn(i32) -> i32 + 'static) -> Box<dyn Fn(i32) -> i32> { Box::new(f) }
fn main() {
    let n = 2;
    let f = named(move |x| x + n);
    let g = after(|x| x * 2);
    let h = anonymous(|x| x - 1);
    println!("{} {} {}", f(3), g(3), h(3));
}`;
  expect(executeProgram('rust', program)).toMatchObject({ kind: 'executed', stdout: '5 6 2\n' });
  expect(executeProgram('rust', program.replace('named(move |x|', 'named(|x|'))).toMatchObject({
    kind: 'compileError',
  });
  expect(executeProgram('rust', program.replace(" + 'static>(f:", '>(f:'))).toMatchObject({ kind: 'compileError' });
});

test('sizes arrays from constant aggregates regardless of scalar or aggregate element shape', () => {
  const program = rustMain(`let a: [i32; [[1, 2], [3, 4]].len()] = [0; 2];
    let b = [0; [Some(1), None].len()];
    let c: [i32; [Some(1), None].len()] = [0; 2];
    println!("{} {} {}", a.len(), b.len(), c.len());`);
  expect(executeProgram('rust', program)).toMatchObject({ kind: 'executed', stdout: '2 2 2\n' });
  const invalid = rustMain('let _: [i32; [Some(1), Some(false)].len()] = [0; 2];');
  expect(executeProgram('rust', invalid)).toMatchObject({ kind: 'compileError' });
});

test('keeps prior dbg operands live across later evaluation and formatting', () => {
  const program = `use std::fmt;
struct Holder { t: Turtle }
impl fmt::Debug for Holder {
    fn fmt(&self, f: &mut fmt::Formatter) -> fmt::Result {
        let observer = Turtle::new(0, 0);
        println!("{}", observer.can_move_forward());
        write!(f, "Holder")
    }
}
fn main() {
    let a = Holder { t: Turtle::new(0, 1) };
    let b = Turtle::new(0, 0);
    let pair = dbg!(a, b.can_move_forward());
    println!("{}", pair.1);
    let mut a = pair.0;
    a.t.forward();
}`;
  const expected = {
    stdout: 'false\nfalse\n',
    finalTurtles: [
      { x: 0, y: 2 },
      { x: 0, y: 0 },
    ],
  };
  expect(executeProgram('rust', program)).toMatchObject({ kind: 'executed', ...expected });
  expect(traceProgram('rust', program, program)).toMatchObject(expected);
});

test('rejects unresolved unary minus operands before code generation', () => {
  for (const arg of ['true', '1u32', '1i32']) {
    expect(executeProgram('rust', rustMain(`let neg = |x| -x; println!("{}", neg(${arg}));`))).toMatchObject({
      kind: 'compileError',
    });
  }
  expect(executeProgram('rust', rustMain('let neg = |x: i32| -x; println!("{} {}", neg(1), -2);'))).toMatchObject({
    kind: 'executed',
    stdout: '-1 -2\n',
  });
});

test('formats UTF-8 errors and their fields using pretty Debug', () => {
  const program = rustMain(`println!("{:#?}", std::str::from_utf8(&[255u8]));
    println!("{:#?}", String::from_utf8(vec![255u8]));`);
  expect(executeProgram('rust', program)).toMatchObject({
    kind: 'executed',
    stdout: `Err(
    Utf8Error {
        valid_up_to: 0,
        error_len: Some(
            1,
        ),
    },
)
Err(
    FromUtf8Error {
        bytes: [
            255,
        ],
        error: Utf8Error {
            valid_up_to: 0,
            error_len: Some(
                1,
            ),
        },
    },
)
`,
  });
});

test('applies capture modes separately to moved and borrowed fields', () => {
  const program = `struct Pair { a: String, b: String }
fn main() {
    let p = Pair { a: String::from("a"), b: String::from("b") };
    let f = || { drop(p.a); println!("{}", p.b); };
    f();
    println!("{}", p.b);
    let mut q = (String::from("x"), String::from("y"));
    let g = || { drop(q.0); q.1.push('!'); };
    g();
    println!("{}", q.1);
}`;
  expect(executeProgram('rust', program)).toMatchObject({ kind: 'executed', stdout: 'b\nb\ny!\n' });
  const conflicting = program.replace('    g();', "    q.1.push('?');\n    g();");
  expect(executeProgram('rust', conflicting)).toMatchObject({ kind: 'compileError' });
});

test('leaves ignored destructuring fields outside a closure environment', () => {
  const program = `struct Pair { a: String, b: String }
fn size<T>(_: &T) -> usize { std::mem::size_of::<T>() }
fn main() {
    let t = (String::from("ok"), [0u8; 64]);
    let no_tuple = move || { let (_, _) = t; };
    let p = Pair { a: String::from("still owned"), b: String::new() };
    let no_struct = move || { let Pair { a: _, b: _ } = p; };
    println!("{} {} {} {}", size(&no_tuple), size(&no_struct), t.0, p.a);
    drop(t);
    drop(p);
    no_tuple();
    no_struct();
}`;
  expect(executeProgram('rust', program)).toMatchObject({ kind: 'executed', stdout: '0 0 ok still owned\n' });
});

test('checks conditional impl bounds again when inference fills the generic arguments', () => {
  const program = `trait Marker {}
struct Wrap<T>(T);
struct NoClone;
impl<T: Clone> Marker for Wrap<T> {}
fn check<T: Marker>(_: &T) {}
fn main() {
    let mut w = Wrap(Vec::new());
    check(&w);
    w.0.push(NoClone);
}`;
  expect(executeProgram('rust', program)).toMatchObject({ kind: 'compileError' });
  expect(executeProgram('rust', program.replace('struct NoClone;', '#[derive(Clone)] struct NoClone;'))).toMatchObject({
    kind: 'executed',
  });
});

test('calls Turtle::new through a function value and a standard iterator factory', () => {
  const program = rustMain(`let create = Turtle::new;
    let mut first = create();
    first.forward();
    let mut batch = std::iter::repeat_with(Turtle::new).take(1).collect::<Vec<Turtle>>();
    batch[0].turn_right();
    batch[0].forward();`);
  expect(executeProgram('rust', program)).toMatchObject({
    kind: 'executed',
    uncaughtException: undefined,
    finalTurtles: [
      { x: 0, y: 1 },
      { x: 1, y: 0 },
    ],
  });
});

test('checks reserved words consistently across Rust identifier positions', () => {
  for (const [items, body] of [
    ['struct Stats { gen: i32 }', 'let stats = Stats { gen: 1 }; println!("{}", stats.gen);'],
    ['mod gen {}', ''],
    ['trait gen {}', ''],
    ['struct gen;', ''],
    ['struct Generic<gen>(gen);', ''],
  ] as const) {
    expect(executeProgram('rust', rustMain(body, items))).toMatchObject({
      kind: 'compileError',
      diagnostics: expect.arrayContaining([expect.objectContaining({ message: expect.stringContaining('予約語') })]),
    });
  }
  const escaped = rustMain(
    'let stats = r#gen::Stats { r#gen: 1 }; println!("{}", stats.r#gen);',
    'mod r#gen { pub struct Stats { pub r#gen: i32 } }'
  );
  expect(executeProgram('rust', escaped)).toMatchObject({ kind: 'executed', stdout: '1\n' });
});

test('permits opaque refinement only where a trait result declares it', () => {
  const program = `use std::fmt::{Display, Debug};
trait Source { fn value(&self) -> Option<impl Display>; }
struct S;
impl Source for S { fn value(&self) -> Option<impl Display + Debug> { Some(4) } }
fn read<T: Source>(s: &T) { println!("{}", s.value().unwrap()); }
fn main() { read(&S); }`;
  expect(executeProgram('rust', program)).toMatchObject({ kind: 'executed', stdout: '4\n' });
  const concrete = program.replace('Option<impl Display>;', 'Option<i32>;');
  const wrongShape = program.replace('-> Option<impl Display + Debug> { Some(4) }', '-> impl Display { 4 }');
  const missingBound = program.replace('impl Display + Debug', 'impl Debug');
  for (const source of [concrete, wrongShape, missingBound]) {
    expect(executeProgram('rust', source)).toMatchObject({ kind: 'compileError' });
  }
});

test('checks inline and where bounds of generic traits in defaults and implementations', () => {
  const program = `use std::fmt::Display;
trait Print<T: Display> { fn show(&self, value: T) { println!("{}", value); } }
trait Show<T> where T: Display { fn log(&self, value: T) { println!("{}", value); } }
struct Printer;
struct Missing;
impl Print<i32> for Printer {}
impl Show<&str> for Printer {}
fn main() { Printer.show(3); Printer.log("text"); }`;
  expect(executeProgram('rust', program)).toMatchObject({ kind: 'executed', stdout: '3\ntext\n' });
  const invalid = program.replace('fn main()', 'impl Print<Missing> for Printer {} fn main()');
  expect(executeProgram('rust', invalid)).toMatchObject({ kind: 'compileError' });
});

test('evaluates HashSet membership only as lazy set iterators are consumed or formatted', () => {
  const program = `use std::collections::HashSet;
#[derive(Clone, Debug, Eq, Hash)]
struct K(i32);
impl PartialEq for K {
    fn eq(&self, other: &Self) -> bool {
        print!("eq ");
        self.0 == other.0
    }
}
fn main() {
    let a = HashSet::from([K(1)]);
    let b = HashSet::from([K(1)]);
    let unused = a.difference(&b);
    println!("ready");
    drop(unused);
    let mut common = a.intersection(&b);
    let copy = common.clone();
    println!("{:?}", copy);
    println!("{:?}", common.next());
    println!("{:?}", common);
}`;
  expect(executeProgram('rust', program)).toMatchObject({
    kind: 'executed',
    stdout: 'ready\n[eq K(1)]\neq Some(K(1))\n[]\n',
  });
});

test('roots iterator-owned accumulations while discarding inputs that count does not retain', () => {
  const items = `let observer = Turtle::new(0, 0);
    let iter = vec![Turtle::new(0, 1), Turtle::new(2, 1)].into_iter()
        .map(|t| { println!("{}", observer.can_move_forward()); t });`;
  for (const finish of [
    'let kept: Vec<_> = iter.collect(); println!("{} {}", kept.len(), observer.can_move_forward());',
    'let kept: Option<Vec<_>> = iter.map(Some).collect(); let kept = kept.unwrap(); println!("{} {}", kept.len(), observer.can_move_forward());',
    'let (yes, no): (Vec<_>, Vec<_>) = iter.partition(|_| true); println!("{} {}", yes.len() + no.len(), observer.can_move_forward());',
    'let kept = iter.fold(Vec::new(), |mut kept, t| { kept.push(t); kept }); println!("{} {}", kept.len(), observer.can_move_forward());',
  ]) {
    expect(executeProgram('rust', rustMain(`${items}\n${finish}`))).toMatchObject({
      kind: 'executed',
      stdout: 'false\nfalse\n2 false\n',
    });
  }
  const count = rustMain(`${items}\nprintln!("{}", iter.count());`);
  expect(executeProgram('rust', count)).toMatchObject({ kind: 'executed', stdout: 'false\ntrue\n2\n' });
});

test('evaluates indexed places even when destructuring ignores their fields', () => {
  const program = rustMain(`let a = [(1, 2)];
    let b = vec![(3, 4)];
    let index = 0usize;
    let f = move || { let (_, _) = a[index]; let (_, _) = b[index]; println!("ok"); };
    f();`);
  expect(executeProgram('rust', program)).toMatchObject({ kind: 'executed', stdout: 'ok\n' });
  const outOfRange = program.replace('0usize', '1usize');
  expect(executeProgram('rust', outOfRange)).toMatchObject({
    kind: 'executed',
    uncaughtException: expect.stringContaining('the len is 1 but the index is 1'),
  });
});

test('requires a declared or static lifetime for each stored reference field', () => {
  for (const declaration of [
    'struct S { f: &str }',
    'struct S((&str, u8));',
    'enum E { A([&str; 2]) }',
    "struct S { f: &'_ str }",
    "struct S<'a> { f: &'other str }",
  ]) {
    expect(executeProgram('rust', rustMain('', declaration))).toMatchObject({ kind: 'compileError' });
  }
  const valid = rustMain(
    'println!("{}", S { f: "accepted" }.f);',
    "struct S<'a> { f: &'a str } enum E { A(&'static str) }"
  );
  expect(executeProgram('rust', valid)).toMatchObject({ kind: 'executed', stdout: 'accepted\n' });
});

test('uses known enum discriminants without propagating payloads into the panic lint', () => {
  const possiblyReached = rustMain('let o = Some(1); if let Some(2) = o { let a = [1, 2]; let _x = a[3]; }');
  expect(executeProgram('rust', possiblyReached)).toMatchObject({ kind: 'compileError' });
  const runtimePanic = rustMain('println!("run"); let o = Some(3u8); if let Some(x) = o { let _x = 255u8 + x; }');
  expect(executeProgram('rust', runtimePanic)).toMatchObject({
    kind: 'executed',
    stdout: 'run\n',
    uncaughtException: expect.stringContaining('attempt to add with overflow'),
  });
  const unreachable = rustMain('let o: Option<i32> = None; if let Some(_) = o { let a = [1, 2]; let _x = a[3]; }');
  expect(executeProgram('rust', unreachable)).toMatchObject({ kind: 'executed', uncaughtException: undefined });
});

test('pops the last Unicode scalar and preserves byte length and capacity', () => {
  const program = rustMain(`let mut s = String::with_capacity(20);
    s.push_str("aé🙂");
    println!("{:?} {} {}", s.pop(), s.len(), s.capacity());
    println!("{:?} {} {}", s.pop(), s.len(), s.capacity());
    println!("{:?} {:?} {}", s.pop(), s.pop(), s.capacity());`);
  expect(executeProgram('rust', program)).toMatchObject({
    kind: 'executed',
    stdout: "Some('🙂') 3 20\nSome('é') 1 20\nSome('a') None 20\n",
  });
});

test('sizes arrays using typed constant fields and indexed values', () => {
  const program = `const GRID: [[i32; 2]; 3] = [[1, 2], [3, 4], [5, 6]];
const WORDS: [&str; 2] = ["a", "bc"];
const SLICES: [&[i32]; 2] = [&[1], &[2, 3]];
const COUNTS: [usize; 2] = [2, 3];
const PAIR: (usize, u8) = (2, 1);
const WIDTH: usize = GRID[0].len();
fn main() {
    let row: [i32; GRID[0].len()] = [0; WIDTH];
    let a = [0; WORDS[1].len()];
    let b = [0; SLICES[1].len()];
    let c: [i32; COUNTS[1]] = [0; 3];
    let d = [0; PAIR.0];
    println!("{} {} {} {} {}", row.len(), a.len(), b.len(), c.len(), d.len());
}`;
  expect(executeProgram('rust', program)).toMatchObject({ kind: 'executed', stdout: '2 2 2 3 2\n' });
  const outOfRange = program.replace('COUNTS[1]]', 'COUNTS[2]]');
  const wrongWidth = program.replace('PAIR.0]', 'PAIR.1]');
  expect(executeProgram('rust', outOfRange)).toMatchObject({ kind: 'compileError' });
  expect(executeProgram('rust', wrongWidth)).toMatchObject({ kind: 'compileError' });
});

test('formats the input items of Map when its callable returns a different type', () => {
  const program = `fn stringify(x: i32) -> String { x.to_string() }
fn letter(_: i32) -> char { 'a' }
fn show<F: Fn(i32) -> char>(f: F) {
    println!("{:?}", [3, 4].into_iter().map(f));
}
fn main() {
    println!("{:?}", [1, 2].into_iter().map(stringify));
    show(letter);
}`;
  expect(executeProgram('rust', program)).toMatchObject({
    kind: 'executed',
    stdout: 'Map { iter: IntoIter([1, 2]) }\nMap { iter: IntoIter([3, 4]) }\n',
  });
});

test('calls element inequality for standard sequences and tuples', () => {
  const program = `use std::collections::VecDeque;
struct K(i32);
impl PartialEq for K {
    fn eq(&self, other: &Self) -> bool { print!("eq "); self.0 == other.0 }
    fn ne(&self, other: &Self) -> bool { print!("ne "); self.0 != other.0 }
}
fn main() {
    println!("vec {}", vec![K(1)] != vec![K(1)]);
    println!("array {}", [K(1)] != [K(1)]);
    println!("slice {}", [K(1)][..] != [K(1)][..]);
    println!("tuple {}", (1, K(1)) != (1, K(1)));
    println!("deque {}", VecDeque::from([K(1)]) != VecDeque::from([K(1)]));
    println!("option {}", Some(K(1)) != Some(K(1)));
}`;
  expect(executeProgram('rust', program)).toMatchObject({
    kind: 'executed',
    stdout: 'ne vec false\nne array false\nne slice false\nne tuple false\nne deque false\neq option false\n',
  });
});

test('follows Rust temporary scopes for explicit borrows and constant promotion', () => {
  const program = `fn main() {
    const DIVISOR: i32 = 2;
    let direct = &String::from("direct");
    let (wrapped,) = (&String::from("tuple"),);
    let indexed = &vec![String::from("index")][0];
    let promoted = [1 + 2, 5 % DIVISOR, 6 / -1, 1u8 as i32, [8, 9][1], (4, 5).0].iter();
    println!("{} {} {} {:?}", direct, wrapped, indexed, promoted);
}`;
  expect(executeProgram('rust', program)).toMatchObject({
    kind: 'executed',
    stdout: 'direct tuple index Iter([3, 1, -6, 1, 9, 4])\n',
  });
  for (const init of [
    '(&String::from("text")).as_str()',
    'String::from("text").as_str()',
    '(&Box::new(String::from("text"))).as_str()',
    '[6 / (1 + 1)].iter()',
    '[(3 + 4) / -1].iter()',
    '[true && false].iter()',
  ]) {
    expect(executeProgram('rust', `fn main() { let value = ${init}; println!("{:?}", value); }`)).toMatchObject({
      kind: 'compileError',
      diagnostics: [{ message: expect.stringContaining('参照を外へ持ち出せません') }],
    });
  }
});

test('ignores a wildcard place in move and borrowing Rust closures', () => {
  const program = `fn main() {
    let first = String::from("first");
    let second = String::from("second");
    let moved = move || { let _ = first; };
    let borrowed = || { let _ = second; };
    println!("{}", first);
    drop(second);
    moved();
    borrowed();
}`;
  expect(executeProgram('rust', program)).toMatchObject({ kind: 'executed', stdout: 'first\n' });
});

test('formats anonymous singleton DebugTuple output with a trailing comma', () => {
  const program = `use std::fmt;
struct Row;
impl fmt::Debug for Row {
    fn fmt(&self, f: &mut fmt::Formatter) -> fmt::Result {
        f.debug_tuple("").field(&"entry").finish()
    }
}
fn main() { println!("{:?} {:#?}", Row, Row); }`;
  expect(executeProgram('rust', program)).toMatchObject({
    kind: 'executed',
    stdout: '("entry",) (\n    "entry",\n)\n',
  });
});

test('drops Turtle collections after the last use of a borrowing iterator', () => {
  for (const collection of ['vec![Turtle::new(0, 1)]', 'std::collections::VecDeque::from([Turtle::new(0, 1)])']) {
    const program = `fn main() {
    let observer = Turtle::new(0, 0);
    let owners = ${collection};
    let mut iter = owners.iter().peekable();
    println!("{}", iter.peek().is_some());
    println!("{}", observer.can_move_forward());
    drop(owners);
    println!("{}", observer.can_move_forward());
    for _ in vec![Turtle::new(0, 1)].iter().take(1) {
        println!("{}", observer.can_move_forward());
    }
    println!("{}", observer.can_move_forward());
}`;
    expect(executeProgram('rust', program)).toMatchObject({
      kind: 'executed',
      stdout: 'true\nfalse\ntrue\nfalse\ntrue\n',
    });
  }
});

test('rejects unsized values and malformed trait bounds at declaration and call boundaries', () => {
  for (const declaration of [
    'enum Message { Quit = 0, Move(i32) }',
    'enum Message { Move { dist: i32 }, Quit = 0 }',
    'struct Text { tail: str } fn take(_: Text) {}',
    'trait Shape {} struct Tail { tail: dyn Shape } struct Outer(Tail); fn take(_: Outer) {}',
    'trait Tr<T: Clone> {} struct Plain; fn bad<X: Tr<Plain>>() {}',
    'trait Tr<T: Clone> {} struct Plain; fn bad<X>() where X: Tr<Plain> {}',
    'trait Tr<T: Clone> {} struct Plain; struct Bad<X: Tr<Plain>>(X);',
    'trait Tr<T: Clone> {} struct Plain; trait Bad: Tr<Plain> {}',
  ]) {
    expect(executeProgram('rust', `${declaration}\nfn main() {}`)).toMatchObject({ kind: 'compileError' });
  }
  const dispatch = `trait Consume { fn consume(self) -> i32; }
struct Item;
impl Consume for Item { fn consume(self) -> i32 { 7 } }
fn main() {
    let boxed: Box<dyn Consume> = Box::new(Item);
    println!("{}", boxed.consume());
}`;
  expect(executeProgram('rust', dispatch)).toMatchObject({ kind: 'compileError' });
  expect(executeProgram('rust', dispatch.replace('boxed.consume()', 'Consume::consume(*boxed)'))).toMatchObject({
    kind: 'compileError',
  });
  expect(executeProgram('rust', dispatch.replace('Box<dyn Consume>', 'Box<Item>'))).toMatchObject({
    kind: 'executed',
    stdout: '7\n',
  });
  expect(
    executeProgram(
      'rust',
      `trait Tr<T: Clone> {}
struct Text { tail: str }
fn take(_: &Text) {}
fn bounded<X: Tr<T>, T: Clone>() {}
fn main() {}`
    )
  ).toMatchObject({ kind: 'executed' });
});

test('inserts Rust hash collection entries before requesting the next element', () => {
  const program = `use std::collections::{HashMap, HashSet};
#[derive(Eq, Hash)]
struct K(i32);
impl PartialEq for K {
    fn eq(&self, other: &Self) -> bool { print!("eq "); self.0 == other.0 }
}
fn main() {
    let _: HashSet<_> = [K(1), K(1), K(2)].into_iter().map(|k| { print!("s{} ", k.0); k }).collect();
    let _: HashMap<_, _> = [K(1), K(1), K(2)].into_iter().map(|k| { print!("m{} ", k.0); (k, 0) }).collect();
    let _: Result<HashSet<_>, i32> = [Ok(K(1)), Ok(K(1)), Err(3), Ok(K(2))].into_iter()
        .map(|item| { print!("r "); item }).collect();
}`;
  expect(executeProgram('rust', program)).toMatchObject({
    kind: 'executed',
    stdout: 's1 s1 eq s2 m1 m1 eq m2 r r eq r ',
  });
});

test('clones a partially consumed Rust HashSet operation without replaying its prefix', () => {
  const program = `use std::collections::HashSet;
fn main() {
    let left: HashSet<i32> = (0..2000).collect();
    let right = HashSet::new();
    let mut iter = left.union(&right);
    let mut count = 0;
    while let Some(_) = iter.next() { let _peek = iter.clone().next(); count += 1; }
    println!("{}", count);
}`;
  expect(executeProgram('rust', program)).toMatchObject({ kind: 'executed', stdout: '2000\n' });
});

test('advances UTF-8 string iterators lazily from both ends', () => {
  const program = `fn main() {
    let text = "é🙂x".repeat(400);
    for _ in 0..600 {
        let _ = text.chars().next();
        let _ = text.char_indices().next();
        let _ = text.bytes().next();
    }
    let mut indices = "é🙂λx".char_indices();
    println!("{:?} {:?} {:?} {:?}", indices.next(), indices.next_back(), indices.clone().next_back(), indices);
    let mut bytes = "🙂é".bytes();
    println!("{:?} {:?} {} {:?}", bytes.next(), bytes.next_back(), bytes.len(), bytes.clone().rev().collect::<Vec<_>>());
}`;
  expect(executeProgram('rust', program)).toMatchObject({
    kind: 'executed',
    stdout:
      "Some((0, 'é')) Some((8, 'x')) Some((6, 'λ')) CharIndices { front_offset: 2, iter: Chars(['🙂', 'λ']) }\n" +
      'Some(240) Some(169) 4 [195, 130, 153, 159]\n',
  });
});

test('checks storage cycles in unused Rust structs and enums', () => {
  for (const declaration of [
    'struct Node { next: Node }',
    'enum List { End, Next(i32, List) }',
    'struct Left(Right); struct Right(Left);',
    'struct Node(Wrap<Node>); struct Wrap<T>(T);',
    'struct Node([Option<Node>; 0]);',
  ]) {
    expect(executeProgram('rust', `${declaration}\nfn main() {}`)).toMatchObject({
      kind: 'compileError',
      diagnostics: [{ message: expect.stringContaining('自分自身を含んでいる') }],
    });
  }
  const program = `struct Wrap<T>(T);
struct Nest(Wrap<Wrap<i32>>);
struct BoxWrap<T>(Box<T>);
struct Link(Option<BoxWrap<Link>>);
struct Children(Vec<Children>);
fn main() { println!("ok"); }`;
  expect(executeProgram('rust', program)).toMatchObject({ kind: 'executed', stdout: 'ok\n' });
});

test('checks declared lifetimes through nested Rust fields', () => {
  for (const outer of [
    'struct Outer { item: Borrowed }',
    "struct Outer { item: Box<Borrowed<'_>> }",
    "struct Outer<'a> { item: Borrowed<'b> }",
    'enum Outer { Item(Option<Borrowed>) }',
  ]) {
    const program = `struct Borrowed<'a> { text: &'a str }\n${outer}\nfn main() {}`;
    expect(executeProgram('rust', program)).toMatchObject({ kind: 'compileError' });
  }
  const program = `struct Borrowed<'a> { text: &'a str }
struct Outer<'a> { item: Box<Borrowed<'a>> }
fn main() { println!("ok"); }`;
  expect(executeProgram('rust', program)).toMatchObject({ kind: 'executed', stdout: 'ok\n' });
});

test('projects Rust constant struct fields with their declared types during item and body checking', () => {
  const program = `fn use_len(_: [i32; ARR[1].0.len() + MAIN.n]) {}
struct Tuple<T>(T);
struct Named<T> { n: T }
const ARR: [Tuple<[i32; 2]>; 2] = [Tuple([1, 2]), Tuple([3, 4])];
const MAIN: Named<usize> = Named { n: 3 };
const OTHER: Named<i32> = Named { n: 3 };
fn main() {
    let array = [0; ARR[1].0.len() + MAIN.n];
    use_len(array);
    println!("{}", array.len());
}`;
  expect(executeProgram('rust', program)).toMatchObject({ kind: 'executed', stdout: '5\n' });
  expect(executeProgram('rust', program.replace('len() + MAIN.n])', 'len() + OTHER.n])'))).toMatchObject({
    kind: 'compileError',
  });
  const cycle = `struct Node { data: [u8; VALUE.data.len()] }
const VALUE: Node = Node { data: [0] };
fn main() {}`;
  expect(executeProgram('rust', cycle)).toMatchObject({ kind: 'compileError' });
});

test('resolves Rust associated functions across visible trait candidates', () => {
  const program = `struct Item;
mod hidden {
    pub trait First { fn make() -> i32; }
    impl First for super::Item { fn make() -> i32 { 1 } }
}
trait Second { fn make() -> i32; }
impl Second for Item { fn make() -> i32 { 2 } }
fn main() { println!("{}", Item::make()); }`;
  expect(executeProgram('rust', program)).toMatchObject({ kind: 'executed', stdout: '2\n' });
  expect(executeProgram('rust', `use hidden::First as Alias;\n${program}`)).toMatchObject({
    kind: 'compileError',
    diagnostics: [{ message: expect.stringContaining('両方にあります') }],
  });
  const inherent = `use hidden::First;
${program}
impl Item { fn make() -> i32 { 3 } }`;
  expect(executeProgram('rust', inherent)).toMatchObject({ kind: 'executed', stdout: '3\n' });
});

test('drops collection owners after the last use of a mutable element place', () => {
  for (const collection of ['vec![Turtle::new(0, 1)]', '[Turtle::new(0, 1)]']) {
    const program = `fn main() {
    let observer = Turtle::new(0, 0);
    let mut owners = ${collection};
    let borrowed = (Some(&mut owners[0]),);
    println!("{}", borrowed.0.is_some());
    drop(owners);
    println!("{}", observer.can_move_forward());
    {
        let temporary = &mut vec![Turtle::new(0, 1)][0];
        println!("{}", observer.can_move_forward());
        temporary.forward();
    }
    println!("{}", observer.can_move_forward());
}`;
    expect(executeProgram('rust', program)).toMatchObject({
      kind: 'executed',
      stdout: 'true\ntrue\nfalse\ntrue\n',
      finalTurtles: [{ x: 0, y: 0, color: '#', dir: 'N' }],
    });
  }
});

test('reports owned boxed array iteration as unavailable and permits mutable iteration', () => {
  const boxed = 'let mut values = Box::new([1, 2]);';
  const borrowed = rustMain(`${boxed}
    for n in (&mut values).into_iter() { *n += 1; }
    println!("{:?}", values);`);
  expect(executeProgram('rust', borrowed)).toMatchObject({ kind: 'executed', stdout: '[2, 3]\n' });

  for (const iterable of ['values', 'values.into_iter()']) {
    const owned = rustMain(`${boxed} for n in ${iterable} { println!("{}", n); }`);
    expect(executeProgram('rust', owned)).toMatchObject({
      kind: 'compileError',
      diagnostics: [expect.objectContaining({ message: expect.stringContaining('この採点環境では使えません') })],
    });
  }
});

test('keeps boxed Rust array map results sized through autoderef', () => {
  const program = `fn main() {
    let boxed = Box::new([1, 2]);
    let shared = &boxed;
    println!("{:?} {:?}", shared.map(|x| x + 1), shared);
    let mapped = boxed.map(|x| x * 2);
    println!("{:?}", mapped);
}`;
  expect(executeProgram('rust', program)).toMatchObject({ kind: 'executed', stdout: '[2, 3] [1, 2]\n[2, 4]\n' });
});

test('runs Rust Iterator adapters through mutable and boxed trait objects', () => {
  const program = `fn next_item(it: &mut dyn Iterator<Item = i32>) -> Option<i32> { it.next() }
fn ends(it: &mut dyn DoubleEndedIterator<Item = i32>) {
    println!("{:?} {:?}", it.next(), it.next_back());
}
fn remaining(it: &mut dyn Iterator<Item = i32>) {
    let items: Vec<_> = it.collect();
    println!("{:?} {:?}", items, it.next());
}
fn main() {
    let mut concrete = (0..4).map(|x| 10 + x);
    println!("{:?} {:?}", next_item(&mut concrete), next_item(&mut concrete));
    remaining(&mut concrete);
    ends(&mut (0..4));
    let boxed: Box<dyn Iterator<Item = i32>> = Box::new([7, 8].into_iter());
    let items: Vec<_> = boxed.collect();
    println!("{:?}", items);
}`;
  expect(executeProgram('rust', program)).toMatchObject({
    kind: 'executed',
    stdout: 'Some(10) Some(11)\n[12, 13] None\nSome(0) Some(3)\n[7, 8]\n',
  });
  for (const body of ['it.by_ref();', 'let _: Vec<_> = (*it).collect();']) {
    const invalid = `fn f(it: &mut dyn Iterator<Item = i32>) { ${body} } fn main() {}`;
    expect(executeProgram('rust', invalid)).toMatchObject({ kind: 'compileError' });
  }
});

test('keeps written lifetimes in Rust iterator aliases stored in structs', () => {
  const program = `use std::iter::{Enumerate, Peekable, Rev};
use std::slice::Iter;
use std::str::Chars;
struct Lexer<'text> { chars: Peekable<Chars<'text>> }
struct Indexer<'text> { chars: Enumerate<Chars<'text>> }
struct Reversed<'slice> { items: Rev<Iter<'slice, i32>> }
impl<'text> Indexer<'text> {
    fn new(text: &'text str) -> Self { Indexer { chars: text.chars().enumerate() } }
}
fn main() {
    let text = String::from("xy");
    let mut index = Indexer::new(&text);
    let mut lexer = Lexer { chars: text.chars().peekable() };
    let items = [1, 2];
    let mut reversed = Reversed { items: items.iter().rev() };
    println!("{:?} {:?} {:?}", index.chars.next(), lexer.chars.peek(), reversed.items.next());
}`;
  expect(executeProgram('rust', program)).toMatchObject({
    kind: 'executed',
    stdout: "Some((0, 'x')) Some('x') Some(2)\n",
  });
});

test('constructs supported Rust collections through the shared FromIterator trait', () => {
  const program = `use std::collections::{BinaryHeap, BTreeMap, BTreeSet, HashMap, HashSet, VecDeque};
fn main() {
    let a: HashSet<_> = HashSet::from_iter([1, 2, 1]);
    let b: HashMap<_, _> = HashMap::from_iter([(1, 0), (1, 2)]);
    let q = VecDeque::from_iter([1, 2]);
    let s = BTreeSet::from_iter([2, 1]);
    let m = BTreeMap::from_iter([(2, 2), (1, 1)]);
    let h: BinaryHeap<_> = FromIterator::from_iter([2, 1]);
    let z = Box::<[i32]>::from_iter([3, 4]);
    println!("{} {:?} {:?} {:?} {:?} {:?} {:?}", a.len(), b.get(&1), q, s, m, h.into_vec(), z);
}`;
  expect(executeProgram('rust', program)).toMatchObject({
    kind: 'executed',
    stdout: '2 Some(2) [1, 2] {1, 2} {1: 1, 2: 2} [2, 1] [3, 4]\n',
  });
});

test.each([
  'HashMap::from([(0, D(0)), (0, D(1)), (1, D(2))])',
  'HashMap::<_, _>::from_iter(vec![(0, D(0)), (0, D(1)), (1, D(2))])',
])('drops the remaining Rust collection input when %s panics', (constructor) => {
  const program = `use std::collections::HashMap;
struct D(i32);
impl Drop for D {
    fn drop(&mut self) {
        println!("{}", self.0);
        if self.0 == 0 { panic!("stop"); }
    }
}
fn main() {
    let _map = ${constructor};
}`;
  expect(executeProgram('rust', program)).toMatchObject({ kind: 'executed', stdout: '0\n2\n1\n' });
});

test('leaves the rest of a borrowed Rust iterator with its owner after FromIterator stops early', () => {
  const program = `struct D(i32);
impl Drop for D { fn drop(&mut self) { println!("drop {}", self.0); } }
fn main() {
    let mut items = vec![Some(D(1)), None, Some(D(3))].into_iter();
    let result: Option<Vec<D>> = FromIterator::from_iter(&mut items);
    println!("{}", result.is_none());
    drop(items.next());
}`;
  expect(executeProgram('rust', program)).toMatchObject({ kind: 'executed', stdout: 'drop 1\ntrue\ndrop 3\n' });
});

test('drops temporary Rust indexing receivers at the end of the borrow', () => {
  const program = `use std::collections::HashMap;
struct D(i32);
impl Drop for D { fn drop(&mut self) { println!("drop {}", self.0); } }
fn main() {
    {
        let slice = &vec![D(1)][..];
        println!("{}", slice.len());
    }
    println!("{}", HashMap::from([(1, D(2))])[&1].0);
    println!("done");
}`;
  expect(executeProgram('rust', program)).toMatchObject({ kind: 'executed', stdout: '1\ndrop 1\n2\ndrop 2\ndone\n' });
});

test('drops unpaired Rust zip items before returning to the caller', () => {
  const program = `struct D(i32);
impl Drop for D { fn drop(&mut self) { println!("drop {}", self.0); } }
fn main() {
    let mut z = vec![D(1), D(2)].into_iter().zip(vec![D(3)]);
    let pair = z.next_back().unwrap();
    println!("{} {}", pair.0.0, pair.1.0);
    drop(pair);
    let mut z = vec![D(4)].into_iter().filter(|_| true).zip(std::iter::empty::<i32>());
    println!("{}", z.next().is_none());
}`;
  expect(executeProgram('rust', program)).toMatchObject({
    kind: 'executed',
    stdout: 'drop 2\n1 3\ndrop 1\ndrop 3\ndrop 4\ntrue\n',
  });
});

test('drops the remaining Rust partition input and both destinations when insertion panics', () => {
  const program = `use std::collections::BTreeSet;
use std::cmp::Ordering;
#[derive(Eq, PartialEq)]
struct D(i32);
impl Drop for D { fn drop(&mut self) { println!("drop {}", self.0); } }
impl PartialOrd for D { fn partial_cmp(&self, x: &Self) -> Option<Ordering> { Some(self.cmp(x)) } }
impl Ord for D { fn cmp(&self, _: &Self) -> Ordering { panic!("compare"); } }
fn main() {
    let _parts: (BTreeSet<_>, BTreeSet<_>) = [D(0), D(1), D(2), D(3)].into_iter().partition(|v| v.0 != 1);
}`;
  expect(executeProgram('rust', program)).toMatchObject({
    kind: 'executed',
    stdout: 'drop 2\ndrop 3\ndrop 1\ndrop 0\n',
  });
});

test('supports reverse terminator splitting and explicit collection range bounds', () => {
  const program = `use std::collections::{BTreeMap, VecDeque};
use std::ops::Bound::{Excluded, Included};
fn main() {
    println!("{:?}", "a,b,".rsplit_terminator(',').collect::<Vec<_>>());
    let mut deque = VecDeque::with_capacity(5);
    deque.extend([1, 2, 3, 4]);
    deque.pop_front();
    deque.pop_front();
    deque.push_back(5);
    deque.push_back(6);
    deque.push_back(7);
    let tail = deque.split_off(2);
    let range = (Excluded(0), Included(2));
    println!("{:?} {:?} {} {}", deque, tail, deque.capacity(), tail.capacity());
    let map = BTreeMap::from([(1, 10), (2, 20), (3, 30)]);
    println!("{:?} {:?} {:?}", range, tail.range(range).collect::<Vec<_>>(), map.range(range).collect::<Vec<_>>());
}`;
  expect(executeProgram('rust', program)).toMatchObject({
    kind: 'executed',
    stdout: '["b", "a"]\n[3, 4] [5, 6, 7] 5 3\n(Excluded(0), Included(2)) [6, 7] [(1, 10), (2, 20)]\n',
  });
});

test('runs Result inspect_err only on the error variant', () => {
  const program = `fn main() {
    let error: Result<i32, String> = Err(String::from("bad"));
    let value: Result<i32, String> = Ok(4);
    let error = error.inspect_err(|e| print!("{} ", e));
    let value = value.inspect_err(|_| print!("unexpected "));
    println!("{:?} {:?}", error, value);
}`;
  expect(executeProgram('rust', program)).toMatchObject({ kind: 'executed', stdout: 'bad Err("bad") Ok(4)\n' });
});

test('promotes Rust integer bounds in constant borrows', () => {
  const program = `fn main() {
    let quotient;
    { quotient = &(100 / i32::MAX); }
    let indexed;
    { indexed = &([10, 20][usize::MIN]); }
    let bits;
    { bits = &(128u32 / i32::BITS); }
    println!("{} {} {}", quotient, indexed, bits);
}`;
  expect(executeProgram('rust', program)).toMatchObject({ kind: 'executed', stdout: '0 10 4\n' });
});

test('dispatches Rust trait objects with auto traits and generic parameters', () => {
  const program = `use std::error::Error;
trait Tr<T: Clone> {}
struct S;
impl Tr<i32> for S {}
fn inspect<T>(_: &dyn Tr<T>) { println!("seen"); }
fn parsing(s: &str) -> Result<i32, Box<dyn Error + Send + Sync>> {
    if s.is_empty() { return Err("empty".into()); }
    Ok(s.parse::<i32>()?)
}
fn main() {
    inspect(&S as &dyn Tr<i32>);
    println!("{} {}", parsing("").unwrap_err(), parsing("2").unwrap());
    let f: Box<dyn Fn() -> i32 + Send> = Box::new(|| 1);
    let g: Box<dyn Fn() -> i32> = f;
    println!("{}", g());
}`;
  expect(executeProgram('rust', program)).toMatchObject({ kind: 'executed', stdout: 'seen\nempty 2\n1\n' });
  const invalid = program.replace('let g: Box<dyn Fn() -> i32> = f;', 'let g: Box<dyn Fn() -> i32 + Sync> = f;');
  expect(executeProgram('rust', invalid)).toMatchObject({ kind: 'compileError' });
});

test('sizes Rust hash collections and fallible Vec collections from their iterator bounds', () => {
  const program = `use std::collections::{HashMap, HashSet};
fn main() {
    let chain: HashSet<i32> = (0..3).chain(0..3).collect();
    let text: HashSet<char> = "aaaaaaaaaaaaaaaa".chars().collect();
    let repeat: HashSet<i32> = (0..).take(5).map(|x| x % 2).collect();
    let mut map: HashMap<char, usize> = HashMap::new();
    map.extend("abab".chars().chain("ab".chars()).map(|c| (c, 1)));
    println!("{} {} {} {}", chain.capacity(), text.capacity(), repeat.capacity(), map.capacity());
    let a: Result<Vec<i32>, ()> = vec![Ok(1), Ok(2)].into_iter().collect();
    let b: Option<Vec<i32>> = (0..3).map(Some).collect();
    println!("{} {}", a.unwrap().capacity(), b.unwrap().capacity());
}`;
  expect(executeProgram('rust', program)).toMatchObject({ kind: 'executed', stdout: '7 7 7 3\n4 4\n' });
});

test('keeps borrowed Rust iterator sources alive throughout Debug callbacks', () => {
  const program = `use std::fmt;
struct Holder(Turtle);
impl fmt::Debug for Holder {
    fn fmt(&self, f: &mut fmt::Formatter) -> fmt::Result {
        let observer = Turtle::new(0, 0);
        print!("blocked:{} ", !observer.can_move_forward());
        write!(f, "H")
    }
}
fn main() {
    println!("{:?}", vec![Holder(Turtle::new(2, 1)), Holder(Turtle::new(0, 1))].iter());
}`;
  expect(executeProgram('rust', program)).toMatchObject({
    kind: 'executed',
    stdout: 'Iter([blocked:true H, blocked:true H])\n',
  });
  expect(executeProgram('rust', program.replace('.iter()', '.iter().take(2)'))).toMatchObject({
    kind: 'executed',
    stdout: 'Take { iter: Iter([blocked:true H, blocked:true H]), n: 2 }\n',
  });
});

test('promotes named Rust constants according to the value they store', () => {
  const program = `const BASE: &[&str] = &["alpha", "beta"];
const INDEX: usize = BASE.len() - 1;
const SECONDS: u32 = 60 * 60;
const EMPTY: Option<String> = None;
fn seconds() -> &'static u32 { &SECONDS }
fn main() {
    let choices = (0..2).map(|_| &INDEX).collect::<Vec<_>>();
    let empty;
    { empty = &EMPTY; }
    println!("{} {:?} {:?}", seconds(), choices, empty);
}`;
  expect(executeProgram('rust', program)).toMatchObject({ kind: 'executed', stdout: '3600 [1, 1] None\n' });
  const owns = program.replace(
    'const EMPTY: Option<String> = None;',
    'const EMPTY: Option<String> = Some(String::new());'
  );
  expect(executeProgram('rust', owns)).toMatchObject({ kind: 'compileError' });
});

test('moves Rust ranges and generic iterators into consuming methods', () => {
  const source = `fn main() {
    let sequence = 0..4;
    let sum: i32 = sequence.sum();
    println!("{}", sum);
    for x in sequence { println!("{}", x); }
}`;
  expect(executeProgram('rust', source)).toMatchObject({
    kind: 'compileError',
    diagnostics: [{ message: expect.stringContaining('ムーブ') }],
  });
  const generic = `fn twice<I: Iterator<Item = i32>>(iter: I) -> usize {
    let sum: i32 = iter.sum();
    iter.count() + sum as usize
}
fn main() { println!("{}", twice(0..3)); }`;
  expect(executeProgram('rust', generic)).toMatchObject({ kind: 'compileError' });
});

test('mutates slices and borrowed fixed arrays while fallible owned conversions preserve their inputs', () => {
  const program = rustMain(`let mut v = vec![1, 2, 3, 4, 5];
    for c in v.chunks_mut(2) { c[0] = 0; }
    let sub: &mut [i32] = &mut v[1..3];
    let pair: &mut [i32; 2] = sub.try_into().unwrap();
    pair[1] = 8;
    let head = &v[..3];
    let copied: [i32; 3] = head.try_into().unwrap();
    let wrong: Result<&[i32; 4], _> = head.try_into();
    println!("{copied:?} {:?}", wrong.unwrap_err());
    let failed: Result<[i32; 4], _> = v.try_into();
    let moved: [i32; 5] = failed.unwrap_err().try_into().unwrap();
    println!("{moved:?}");`);
  expect(executeProgram('rust', program)).toMatchObject({
    kind: 'executed',
    stdout: '[0, 2, 8] TryFromSliceError(())\n[0, 2, 8, 4, 0]\n',
  });
});

test('extends both unzip outputs in input order and roots their elements across comparisons', () => {
  const declarations = `use std::collections::HashSet;
#[derive(Hash, Eq)]
struct K(i32);
impl PartialEq for K {
    fn eq(&self, other: &Self) -> bool {
        let observer = Turtle::new(0, 0);
        println!("{}", observer.can_move_forward());
        self.0 == other.0
    }
}`;
  for (const [pair, target, sizes] of [
    ['(K(1), t)', '(HashSet<K>, Vec<Turtle>)', '1 3'],
    ['(t, K(1))', '(Vec<Turtle>, HashSet<K>)', '3 1'],
  ]) {
    const program = rustMain(
      `let kept: ${target} = (0..3).map(|i| {
        println!("item {i}");
        let t = Turtle::new(2 * i, 1);
        ${pair}
    }).unzip();
    println!("{} {}", kept.0.len(), kept.1.len());`,
      declarations
    );
    expect(executeProgram('rust', program)).toMatchObject({
      kind: 'executed',
      stdout: `item 0\nitem 1\nfalse\nitem 2\nfalse\n${sizes}\n`,
      finalTurtles: [
        expect.objectContaining({ x: 0, y: 1 }),
        expect.objectContaining({ x: 2, y: 1 }),
        expect.objectContaining({ x: 4, y: 1 }),
      ],
    });
  }
});

test('drops slice owners after their last use and retains temporaries extended by a let binding', () => {
  const program = rustMain(`let observer = Turtle::new(0, 0);
    let owners = vec![Turtle::new(0, 1)];
    let borrowed = &owners;
    let slice = &borrowed[..];
    println!("{}", slice.len());
    drop(owners);
    println!("{}", observer.can_move_forward());
    {
        let slice = &vec![Turtle::new(0, 1)][..];
        println!("{} {}", slice.len(), observer.can_move_forward());
    }
    println!("{}", observer.can_move_forward());`);
  expect(executeProgram('rust', program)).toMatchObject({
    kind: 'executed',
    stdout: '1\ntrue\n1 false\ntrue\n',
    finalTurtles: [expect.objectContaining({ x: 0, y: 0 })],
  });
});

test('uses explicit dereference to borrow strings and mutate vector slices', () => {
  const program = rustMain(`let s = String::from("hello");
    let r = &s;
    let mut v = vec![1, 2];
    let slice = &mut *v;
    slice[1] += 3;
    println!("{} {} {:?} {}", &*s, &**r, &*v, (*v).len());`);
  expect(executeProgram('rust', program)).toMatchObject({
    kind: 'executed',
    stdout: 'hello hello [1, 5] 2\n',
  });
});

test('appends a larger heap while retaining the smaller heap buffer for reuse', () => {
  const program = rustMain(
    `let mut heap = BinaryHeap::from([3, 4, 2]);
    let mut other = BinaryHeap::from([1, 5, 6, 0]);
    heap.append(&mut other);
    println!("{:?} {} {}", heap.clone().into_vec(), heap.capacity(), other.capacity());
    other.push(9);
    println!("{:?} {}", other.peek(), other.capacity());`,
    'use std::collections::BinaryHeap;'
  );
  expect(executeProgram('rust', program)).toMatchObject({
    kind: 'executed',
    stdout: '[6, 5, 3, 0, 4, 1, 2] 8 3\nSome(9) 3\n',
  });
});

const debugTurtleItems = `use std::fmt;
struct Holder(Turtle);
impl fmt::Debug for Holder {
    fn fmt(&self, f: &mut fmt::Formatter) -> fmt::Result { write!(f, "H") }
}
fn path_clear() -> bool {
    let observer = Turtle::new(0, 0);
    observer.can_move_forward()
}`;

test('keeps temporary iterator sources alive inside formatted aggregates', () => {
  const item = 'vec![Holder(Turtle::new(0, 1))].iter()';
  for (const [operand, formatted] of [
    [`(${item},)`, '(Iter([H]),)'],
    [`Some(${item})`, 'Some(Iter([H]))'],
    [`[${item}]`, '[Iter([H])]'],
    [`Some(Box::new([${item}]))`, 'Some([Iter([H])])'],
  ]) {
    const program = rustMain(
      `println!("{:?} {}", ${operand}, path_clear());
        println!("{}", path_clear());`,
      debugTurtleItems
    );
    const stdout = `${formatted} false\ntrue\n`;
    expect(executeProgram('rust', program)).toMatchObject({ kind: 'executed', stdout, finalTurtles: [] });
    expect(traceProgram('rust', program, program)).toMatchObject({ stdout });
  }
});

test('keeps temporary iterator sources across dbg operands without delaying their output', () => {
  const program = rustMain(
    `println!("{:?}", dbg!(vec![Holder(Turtle::new(0, 1))].iter(), path_clear()));
    println!("{}", path_clear());`,
    debugTurtleItems
  );
  const stdout = '(Iter([H]), false)\ntrue\n';
  const result = executeProgram('rust', program);
  expect(result).toMatchObject({ kind: 'executed', stdout, finalTurtles: [] });
  expect(result.kind === 'executed' && result.stderr).toMatch(/vec!.* = Iter\([\s\S]*path_clear\(\) = false/);
  expect(traceProgram('rust', program, program)).toMatchObject({ stdout });
});

test('retains in-place vector capacity through successful Option and Result collection', () => {
  const program = rustMain(`let mut source = Vec::with_capacity(10);
    source.push(Some(1));
    source.push(Some(2));
    let opt: Option<Vec<i32>> = source.into_iter().collect();
    let res: Result<Vec<i64>, String> = vec![Ok(1), Ok(2), Ok(3)].into_iter().collect();
    let mapped: Option<Vec<u32>> = vec![1u32, 2, 3, 4, 5].into_iter().map(Some).collect();
    let failed: Result<Vec<_>, _> = vec![Ok(1), Err("stop"), Ok(2)].into_iter().collect();
    println!("{} {} {} {:?}", opt.unwrap().capacity(), res.unwrap().capacity(), mapped.unwrap().capacity(), failed);`);
  expect(executeProgram('rust', program)).toMatchObject({
    kind: 'executed',
    stdout: '20 9 5 Err("stop")\n',
  });
});

test('reserves for a bounded cycle even after its first pass is exhausted', () => {
  const program = rustMain(
    `let mut ints = (0..5).cycle();
    assert_eq!(ints.nth(4), Some(4));
    let set: HashSet<_> = ints.take(14).collect();
    let vec: Vec<_> = (0..5).cycle().take(14).collect();
    let text: String = "ab".chars().cycle().take(10).collect();
    let empty: Vec<i32> = std::iter::empty::<i32>().cycle().take(15).collect();
    println!("{} {} {} {} {}", set.len(), set.capacity(), vec.capacity(), text.capacity(), empty.capacity());`,
    'use std::collections::HashSet;'
  );
  expect(executeProgram('rust', program)).toMatchObject({
    kind: 'executed',
    stdout: '5 14 14 10 0\n',
  });
});

test('uses live and fixed inner lengths when reserving for flattened vectors', () => {
  const program = rustMain(`let nested = vec![vec![1, 2, 3], vec![4, 5, 6, 7, 8, 9, 10, 11, 12]];
    let borrowed: Vec<_> = nested.iter().flatten().copied().collect();
    let owned: Vec<_> = nested.into_iter().flatten().collect();
    let fixed: Vec<_> = vec![1].into_iter().flat_map(|x| [x, x]).collect();
    let variable: Vec<_> = (0..3).flat_map(|x| 0..x * 5).collect();
    println!("{} {} {} {}", borrowed.capacity(), owned.capacity(), fixed.capacity(), variable.capacity());`);
  expect(executeProgram('rust', program)).toMatchObject({ kind: 'executed', stdout: '12 12 2 15\n' });
});

test('autoborrows unsized ranges for conversions and writes through mutable string subranges', () => {
  const program = rustMain(
    `let bytes = vec![1u8, 2, 3, 4, 5, 6, 7, 8];
    let fixed: [u8; 4] = bytes[..4].try_into().unwrap();
    let copied: Vec<u8> = bytes[4..].into();
    let mut text = String::with_capacity(64);
    text.push_str("éHello world");
    text[2..7].make_ascii_uppercase();
    let part = &mut text[4..];
    lower(&mut part[..3]);
    let first: String = text[..2].into();
    let boxed: Box<str> = text[2..4].into();
    println!("{fixed:?} {copied:?} {text} {first} {boxed} {}", text.capacity());`,
    'fn lower(part: &mut str) { part.make_ascii_lowercase(); }'
  );
  expect(executeProgram('rust', program)).toMatchObject({
    kind: 'executed',
    stdout: '[1, 2, 3, 4] [5, 6, 7, 8] éHEllo world é HE 64\n',
  });
});

test('preserves NaN payloads without changing partial comparison or formatting', () => {
  const program = rustMain(`let single = f32::from_bits(0x7f800001);
    let double = f64::from_bits(0x7ff0000000000001);
    let negative = double.copysign(-0.0);
    let numbers = [double.clone(), negative, -double, negative.abs()];
    println!("{:x} {:x} {} {:?} {} {:?}", single.to_bits(), double.to_bits(), single != single,
             single.total_cmp(&f32::NAN), negative.is_sign_negative(), double.partial_cmp(&negative));
    println!("{:x?} {:?} {}", numbers.map(f64::to_bits), double, f64::from_bits(0x8000000000000000).to_bits());`);
  expect(executeProgram('rust', program)).toMatchObject({
    kind: 'executed',
    stdout:
      '7f800001 7ff0000000000001 true Less true None\n[7ff0000000000001, fff0000000000001, fff0000000000001, 7ff0000000000001] NaN 9223372036854775808\n',
  });
});

test('reads and reborrows a mutable trait object through shared dispatch', () => {
  const program = rustMain(
    `let mut square = Square(2.0);
    println!("{}", show(&mut square));
    println!("{}", twice(&mut square));
    let dynamic: &mut dyn Shape = &mut square;
    let shared: &dyn Shape = dynamic;
    println!("{}", shared.area());
    let m: &mut dyn Shape = &mut square;
    { let n = &mut *m; n.grow(); }
    println!("{}", m.area());`,
    `trait Shape { fn area(&self) -> f64; fn grow(&mut self); }
struct Square(f64);
impl Shape for Square {
    fn area(&self) -> f64 { self.0 * self.0 }
    fn grow(&mut self) { self.0 += 1.0; }
}
fn show(shape: &dyn Shape) -> f64 { shape.area() }
fn twice(shape: &mut dyn Shape) -> f64 {
    println!("{} {}", shape.area(), show(&*shape));
    shape.grow();
    show(shape)
}`
  );
  expect(executeProgram('rust', program)).toMatchObject({ kind: 'executed', stdout: '4\n4 4\n9\n9\n16\n' });
  const conflict = program.replace(
    `{ let n = &mut *m; n.grow(); }
    println!("{}", m.area());`,
    'let n = &mut *m; println!("{}", m.area()); n.grow();'
  );
  expect(executeProgram('rust', conflict)).toMatchObject({ kind: 'compileError' });
});

test('checks moves inside an index even under another projection', () => {
  for (const [values, projection] of [
    ['[[1]]', '[0]'],
    ['[Field { value: 1 }]', '.value'],
  ]) {
    const program = rustMain(
      `let values = ${values};
        let text = String::from("moved");
        println!("{}", values[{ drop(text); 0 }]${projection});
        println!("{text}");`,
      'struct Field { value: i32 }'
    );
    expect(executeProgram('rust', program)).toMatchObject({
      kind: 'compileError',
      diagnostics: [expect.objectContaining({ message: expect.stringContaining('ムーブされた') })],
    });
  }
});

test('compares heterogeneous iterator items and accepts an iterable right operand', () => {
  const program = rustMain(
    `let strings = [String::from("hi")];
    let slices = ["hi"];
    println!("{} {} {}", strings.iter().eq(slices.iter()),
        [Left(2)].into_iter().eq::<_>([Right(2)]), [Left(2)].into_iter().eq([Right(3)]));`,
    `struct Left(i32);
struct Right(i32);
impl PartialEq<Right> for Left {
    fn eq(&self, other: &Right) -> bool { self.0 == other.0 }
}`
  );
  expect(executeProgram('rust', program)).toMatchObject({ kind: 'executed', stdout: 'true true false\n' });
});

test('keeps scalar collection loops within budget alongside live turtles', () => {
  const program = rustMain(
    `let turtle = Turtle::new();
    let values = vec![1i32; 20000];
    let length = count(&values);
    let mut total = 0;
    for i in 0..length { total += *values.get(i).unwrap(); }
    println!("{length} {total}");`,
    `fn count<T>(values: &Vec<T>) -> usize {
    let mut i = 0;
    while i < values.len() { i += 1; }
    i
}`
  );
  expect(executeProgram('rust', program)).toMatchObject({
    kind: 'executed',
    stdout: '20000 20000\n',
    finalTurtles: [expect.objectContaining({ x: 0, y: 0 })],
  });
});

test('uses the reference compiler Unicode escapes in learner Debug output', () => {
  const program = rustMain(String.raw`println!("{:?} {:?} {:?} {:?} {:?} {:?}", "ｶﾞｷﾞ ﾊﾟ",
    '\u{115f}', '\u{1160}', '\u{3164}', '\u{ffa0}', "か\u{3099}");`);
  expect(executeProgram('rust', program)).toMatchObject({
    kind: 'executed',
    stdout: String.raw`"ｶﾞｷﾞ ﾊﾟ" '\u{115f}' '\u{1160}' '\u{3164}' '\u{ffa0}' "か\u{3099}"` + '\n',
  });
});

test('keeps copied and cloned range endpoints independent', () => {
  const program = rustMain(`let bound = ..3;
    let mut copied = bound;
    copied.end = 1;
    let inclusive = ..=4;
    let mut other = inclusive;
    other.end = 2;
    let owned = vec![1]..vec![2];
    let mut cloned = owned.clone();
    cloned.start.push(3);
    println!("{bound:?} {copied:?} {} {inclusive:?} {other:?}", copied.end);
    println!("{owned:?} {cloned:?}");`);
  expect(executeProgram('rust', program)).toMatchObject({
    kind: 'executed',
    stdout: '..3 ..1 1 ..=4 ..=2\n[1]..[2] [1, 3]..[2]\n',
  });
});

test('derives defaults for empty arrays without default-constructing their elements', () => {
  const program = rustMain(
    'println!("{}", Container::default().0.len());',
    'struct Element; #[derive(Default)] struct Container([Element; 0]);'
  );
  expect(executeProgram('rust', program)).toMatchObject({ kind: 'executed', stdout: '0\n' });
});

test('evaluates the second extrema key first and compares it with the first', () => {
  const program = rustMain(
    `let key = |n: &i32| { println!("{n}"); Key(*n) };
    println!("{} {}", std::cmp::max_by_key(1, 2, key), std::cmp::min_by_key(3, 4, key));`,
    `use std::cmp::Ordering;
#[derive(PartialEq, Eq)]
struct Key(i32);
impl PartialOrd for Key {
    fn partial_cmp(&self, other: &Self) -> Option<Ordering> {
        println!("compare {} {}", self.0, other.0);
        self.0.partial_cmp(&other.0)
    }
}
impl Ord for Key { fn cmp(&self, other: &Self) -> Ordering { self.0.cmp(&other.0) } }`
  );
  expect(executeProgram('rust', program)).toMatchObject({
    kind: 'executed',
    stdout: '2\n1\ncompare 2 1\n4\n3\ncompare 4 3\n2 3\n',
  });
});

test('walks long borrowed and owned scalar iterators within the Turtle budget', () => {
  for (const method of ['iter', 'into_iter']) {
    const program = rustMain(`let values = vec![1i32; 20000];
        let mut iter = values.${method}();
        let turtle = Turtle::new();
        let mut count = 0;
        while let Some(_) = iter.next() { count += 1; }
        println!("{count}");`);
    expect(executeProgram('rust', program)).toMatchObject({
      kind: 'executed',
      stdout: '20000\n',
      finalTurtles: [expect.objectContaining({ x: 0, y: 0 })],
    });
  }
});

test('keeps scalar move and coercion operands within budget alongside live turtles', () => {
  const program = rustMain(
    `let turtle = Turtle::new();
    let mut values = vec![1i32; 30000];
    let mut i = 0;
    while i < length(&values) { i += 1; }
    for _ in 0..i { values = identity(values); }
    println!("{i} {}", values.len());`,
    `fn length(values: &[i32]) -> usize { values.len() }
fn identity(values: Vec<i32>) -> Vec<i32> { values }`
  );
  expect(executeProgram('rust', program)).toMatchObject({
    kind: 'executed',
    stdout: '30000 30000\n',
    finalTurtles: [expect.objectContaining({ x: 0, y: 0 })],
  });
});

test('iterates through an unsized slice range by borrowing it', () => {
  const program = rustMain(`let values = vec![1, 2, 3, 4];
    let sum: i32 = values[..2].into_iter().sum();
    let tail: Vec<_> = values[1..].into_iter().rev().copied().collect();
    let array = [String::from("owned")].into_iter().next().unwrap();
    println!("{sum} {tail:?} {array}");`);
  expect(executeProgram('rust', program)).toMatchObject({ kind: 'executed', stdout: '3 [4, 3, 2] owned\n' });
});

test('relates fallible borrowed-array results to the original slice loan', () => {
  for (const body of [
    'let a: &[i32; 2] = values[..2].try_into().unwrap(); values[0] = 5; println!("{a:?}");',
    'let a: Result<&[i32; 2], _> = TryFrom::try_from(&values[..2]); values.push(5); println!("{a:?}");',
    'let a: &mut [i32; 2] = (&mut values[..2]).try_into().unwrap(); values[0] = 5; a[1] = 2;',
  ]) {
    expect(executeProgram('rust', rustMain(`let mut values = vec![1, 2, 3]; ${body}`))).toMatchObject({
      kind: 'compileError',
      diagnostics: [expect.objectContaining({ message: expect.stringContaining('借りられていて') })],
    });
  }
  const copied = rustMain(`let mut values = vec![1, 2, 3];
    let a: [i32; 2] = values[..2].try_into().unwrap();
    values[0] = 5;
    println!("{a:?} {values:?}");`);
  expect(executeProgram('rust', copied)).toMatchObject({ kind: 'executed', stdout: '[1, 2] [5, 2, 3]\n' });
});

test('recovers invalid String input bytes while exposing a separate UTF-8 error', () => {
  const program = rustMain(`let mut bytes = Vec::with_capacity(16);
    bytes.extend([97, 255]);
    let error: std::string::FromUtf8Error = String::from_utf8(bytes).unwrap_err();
    let detail: std::str::Utf8Error = error.utf8_error();
    println!("{:?} {} {:?} {}", error.as_bytes(), detail.valid_up_to(), detail.error_len(), error == error.clone());
    let recovered = error.into_bytes();
    println!("{recovered:?} {}", recovered.capacity());`);
  expect(executeProgram('rust', program)).toMatchObject({
    kind: 'executed',
    stdout: '[97, 255] 1 Some(1) true\n[97, 255] 16\n',
  });
});

test('writes through mutable ranges returned by slice get_mut', () => {
  const program = rustMain(`let mut values = vec![1, 2, 3];
    values.get_mut(1..).unwrap()[0] = 9;
    values.get_mut(..2).unwrap()[1] = 8;
    let tail = values.get_mut(1..=2).unwrap();
    tail[1] = 7;
    println!("{values:?} {}", values.get_mut(8..).is_none());`);
  expect(executeProgram('rust', program)).toMatchObject({ kind: 'executed', stdout: '[1, 8, 7] true\n' });
});

test('infers source literals for unique numeric From implementations without extending as casts', () => {
  const program = rustMain(`let n = 98;
    let text: String = (0..3).map(|i| char::from(97 + i)).collect();
    let delayed = 67;
    let c = delayed as char;
    let _: u8 = delayed;
    println!("{} {text} {} {c} {}", char::from(n), 65 as char, i8::from(7));`);
  expect(executeProgram('rust', program)).toMatchObject({ kind: 'executed', stdout: 'b abc A C 7\n' });
  for (const body of ['let n = 65; println!("{}", n as char);', 'for i in 0..3 { print!("{}", (97 + i) as char); }']) {
    expect(executeProgram('rust', rustMain(body))).toMatchObject({
      kind: 'compileError',
      diagnostics: [expect.objectContaining({ message: expect.stringContaining('u8 だけが変換できます') })],
    });
  }
});

test('joins and concatenates slices in order with each separator inserted between parts', () => {
  const program = rustMain(`let parts = [vec![1, 2], vec![], vec![3]];
    println!("{:?} {:?} {:?}", parts.join(&9), parts.join(&[8, 9][..]), parts.concat());`);
  expect(executeProgram('rust', program)).toMatchObject({
    kind: 'executed',
    stdout: '[1, 2, 9, 9, 3] [1, 2, 8, 9, 8, 9, 3] [1, 2, 3]\n',
  });
});

test('selects borrowed into_iter before dereferencing an array receiver', () => {
  const program = rustMain(`let a = [String::from("x"), String::from("y")];
    let r = &a;
    let v: Vec<&String> = r.into_iter().rev().collect();
    println!("{v:?} {:?}", (&&a).into_iter().cloned().collect::<Vec<_>>());
    let mut a = [1, 2, 3];
    for x in (&mut a).into_iter() { *x *= 2; }
    println!("{a:?}");`);
  expect(executeProgram('rust', program)).toMatchObject({
    kind: 'executed',
    stdout: '["y", "x"] ["x", "y"]\n[2, 4, 6]\n',
  });
});

test('prunes scalar map snapshots and retains owners hidden by projected keys', () => {
  for (const [kind, cursor] of [
    ['HashMap', 'values_mut()'],
    ['HashMap', 'into_keys()'],
    ['BTreeMap', 'range(..)'],
  ]) {
    const program = rustMain(
      `let mut values: ${kind}<_, _> = (0..20000).map(|n| (n, n)).collect();
        let mut cursor = values.${cursor};
        let observer = Turtle::new();
        let mut count = 0;
        while let Some(_) = cursor.next() { count += 1; }
        println!("{count}");`,
      `use std::collections::${kind};`
    );
    expect(executeProgram('rust', program)).toMatchObject({ kind: 'executed', stdout: '20000\n' });
  }
  const projected = rustMain(
    `let mut keys = HashMap::from([(1, Turtle::new(0, 1))]).into_keys();
    let observer = Turtle::new(0, 0);
    println!("{} {:?} {}", observer.can_move_forward(), keys.next(), observer.can_move_forward());`,
    'use std::collections::HashMap;'
  );
  expect(executeProgram('rust', projected)).toMatchObject({ kind: 'executed', stdout: 'false Some(1) true\n' });
});

test('evaluates a failing assertion message before debugging its operands', () => {
  const items = `use std::fmt;
struct Mark(i32);
impl PartialEq for Mark {
    fn eq(&self, other: &Self) -> bool { self.0 % 2 == other.0 % 2 }
}
impl fmt::Debug for Mark {
    fn fmt(&self, f: &mut fmt::Formatter) -> fmt::Result {
        println!("debug {}", self.0);
        write!(f, "Mark")
    }
}`;
  for (const [assertion, right] of [
    ['assert_eq', 2],
    ['assert_ne', 3],
  ]) {
    const program = rustMain(`${assertion}!(Mark(1), Mark(${right}), "{}", { println!("message"); 3 });`, items);
    expect(executeProgram('rust', program)).toMatchObject({
      kind: 'executed',
      stdout: `message\ndebug 1\ndebug ${right}\n`,
      uncaughtException: expect.stringContaining('failed: 3\n  left: Mark\n right: Mark'),
    });
  }
});

test('keeps typed scalar closure captures out of repeated iterator scans', () => {
  for (const capture of ['', 'move ']) {
    const program = rustMain(`let values = vec![1i32; 30000];
      let observer = Turtle::new();
      let mut cursor = (0..30000).map(${capture}|index| {
        let _ = observer.can_move_forward();
        values[index]
      });
      let mut total = 0;
      while let Some(value) = cursor.next() { total += value; }
      println!("{total}");`);
    expect(executeProgram('rust', program)).toMatchObject({ kind: 'executed', stdout: '30000\n' });
  }
});

test('recovers invalid and incomplete UTF-8 with owned lossy capacity growth', () => {
  const program = rustMain(`for bytes in [vec![97, 255], vec![240, 159], vec![255; 9]] {
        let output = String::from_utf8(bytes).unwrap_err().into_utf8_lossy();
        println!("{output:?} {}", output.capacity());
    }`);
  expect(executeProgram('rust', program)).toMatchObject({
    kind: 'executed',
    stdout: '"a�" 8\n"�" 8\n"���������" 36\n',
  });
});

test('decides closure captures and traits after inference supplies the captured type', () => {
  const consuming = rustMain(
    `    let text = Default::default();
    let give = || text;
    println!("[{}]", take(give));
    let number = Default::default();
    let read = || number;
    let total: i32 = read() + read();
    println!("{}", total);
    let items = Vec::new();
    let inner = || items;
    let outer = || inner();
    let mut owned: Vec<i32> = outer();
    owned.push(1);
    println!("{:?}", owned);`,
    'fn take<F: FnOnce() -> String>(f: F) -> String { f() }'
  );
  expect(executeProgram('rust', consuming)).toMatchObject({ kind: 'executed', stdout: '[]\n0\n[1]\n' });

  const head = '    let text = Default::default();\n    let give = || text;\n';
  expect(executeProgram('rust', rustMain(`${head}    let a: String = give();\n    let b = give();`))).toMatchObject({
    kind: 'compileError',
    diagnostics: [expect.objectContaining({ row: 4, message: expect.stringContaining('ムーブされた') })],
  });
  expect(
    executeProgram('rust', rustMain(`${head}    let copy = give;\n    let a: String = copy();\n    give();`))
  ).toMatchObject({
    kind: 'compileError',
    diagnostics: [expect.objectContaining({ row: 5, message: expect.stringContaining('ムーブされた') })],
  });
  expect(
    executeProgram('rust', rustMain(`${head}    call(give);`, 'fn call<F: Fn() -> String>(f: F) -> String { f() }'))
  ).toMatchObject({
    kind: 'compileError',
    diagnostics: [expect.objectContaining({ row: 3, message: expect.stringContaining('Fn のクロージャ') })],
  });
});

test.each([
  ['HashMap::entry().or_insert', 'HashMap', 'm.entry(1).or_insert(&s);'],
  ['BTreeMap::entry().or_insert_with', 'BTreeMap', 'm.entry(1).or_insert_with(|| &s);'],
  ['a struct with a &mut field passed by value', 'HashMap', 'put(Slot { map: &mut m }, &s);'],
  ['a struct with a lifetime behind &mut', 'HashMap', 'put_ref(Shared { map: &mut m }, &s);'],
])('keeps a reference stored through %s borrowed while the map is used', (_name, map, store) => {
  const items = `use std::collections::{BTreeMap, HashMap};
struct Slot<'a, T> { map: &'a mut HashMap<i32, T> }
fn put<T>(slot: Slot<T>, value: T) { slot.map.insert(1, value); }
struct Shared<'a, 'b> { map: &'a mut HashMap<i32, &'b String> }
fn put_ref<'a, 'b>(shared: Shared<'a, 'b>, value: &'b String) { shared.map.insert(1, value); }`;
  const body = `    let s = String::from("a");\n    let mut m = ${map}::new();\n    ${store}\n`;
  expect(executeProgram('rust', rustMain(`${body}    drop(s);\n    println!("{:?}", m);`, items))).toMatchObject({
    kind: 'compileError',
    diagnostics: [expect.objectContaining({ row: 9, message: expect.stringContaining('借りられていて') })],
  });
  expect(executeProgram('rust', rustMain(`${body}    println!("{:?}", m);\n    drop(s);`, items))).toMatchObject({
    kind: 'executed',
    stdout: '{1: "a"}\n',
  });
  expect(executeProgram('rust', rustMain(`${body}    drop(s);`, items))).toMatchObject({ kind: 'executed' });
});

test('stops an exhaustiveness check whose or-patterns multiply past the compile limit', () => {
  const size = 26;
  const program = rustMain(`    let flags = (${Array.from({ length: size }, () => 'true').join(', ')});
    match flags { (${Array.from({ length: size }, () => 'true | false').join(', ')}) => (), }`);
  LIMITS.maxMilliseconds = maxMilliseconds;
  try {
    const start = performance.now();
    expect(executeProgram('rust', program)).toMatchObject({
      kind: 'compileError',
      diagnostics: [expect.objectContaining({ message: expect.stringContaining('コンパイル処理の上限') })],
    });
    expect(performance.now() - start).toBeLessThan(5 * maxMilliseconds);
  } finally {
    LIMITS.maxMilliseconds = RELAXED_MILLISECONDS;
  }
});

test.each([
  [
    'an array built by map',
    '',
    `    let mut made = [0, 2].map(|x| {
        let t = Turtle::new(x, 0);
        let _free = t.can_move_forward();
        t
    });
    made[0].forward();
    made[1].forward();`,
    2,
  ],
  [
    'an array cloned by a Clone impl',
    CLONED_TURTLE,
    '    let copied = [Owner(Turtle::new(0, 0)), Owner(Turtle::new(1, 0))].clone();',
    2,
  ],
  [
    'a Vec cloned by to_vec',
    CLONED_TURTLE,
    '    let copied = [Owner(Turtle::new(0, 0)), Owner(Turtle::new(1, 0))].to_vec();',
    2,
  ],
  [
    'a value assigned to a place found by a function',
    'fn index() -> usize {\n    let n = 0;\n    n\n}',
    '    let mut held = [Turtle::new(0, 0)];\n    held[index()] = Turtle::new(2, 2);\n    held[0].forward();',
    1,
  ],
])('keeps turtles owned by %s while later code of the program runs', (_name, items, body, turtles) => {
  const program = rustMain(body, items);
  const execution = executeProgram('rust', program);
  expect(execution.kind === 'executed' && execution.finalTurtles).toHaveLength(turtles);
  expect(traceProgram('rust', program, program).finalTurtles).toHaveLength(turtles);
});

test('casts a char to char, and gives a Vec made through a boxed slice no spare capacity', () => {
  const program = rustMain(
    `    let r = &'z';
    println!("{:?} {:?} {:?} {:?}", 'e' as char, same('a'), *r as char, 65u8 as char);
    let mut v = Vec::with_capacity(10);
    v.push(1);
    let v = v.into_boxed_slice().into_vec();
    let empty: Vec<i32> = Vec::with_capacity(10);
    let mut wide = Vec::with_capacity(8);
    wide.push(1u8);
    let boxed: Box<[u8]> = wide.into();
    println!("{} {} {} {}", v.len(), v.capacity(), empty.into_boxed_slice().into_vec().capacity(), boxed.into_vec().capacity());`,
    'fn same(c: char) -> char { c as char }'
  );
  expect(executeProgram('rust', program)).toMatchObject({ kind: 'executed', stdout: "'e' 'a' 'z' 'A'\n1 1 0 1\n" });
});

test.each([
  ['an unstable pattern', 'matches!(v, Some(box x))', 3, 'box パターン'],
  ['a syntax error', 'matches!(v, Some(x y))', 3, '書き方に誤り'],
  [
    'a later row of the pattern',
    'matches!(\n        v,\n        Some(1)\n            | Some(box 2)\n    )',
    6,
    'box パターン',
  ],
])('reports %s in a matches! pattern on its row', (_name, call, row, message) => {
  const program = rustMain(`    let v: Option<i32> = Some(3);\n\n    let c = ${call};`);
  expect(executeProgram('rust', program)).toMatchObject({
    kind: 'compileError',
    diagnostics: [expect.objectContaining({ row, message: expect.stringContaining(message) })],
  });
});

test('checks the message of an assertion only on its failing path', () => {
  const program = rustMain(`    let s = String::from("hello");
    assert!(true, "{}", { drop(s); 1 });
    assert_eq!(1, 1, "{}", { drop(s); 1 });
    let mut v = vec![1];
    let r = &v;
    assert!(true, "{}", { v.push(2); 1 });
    println!("{} {:?}", s, r);`);
  expect(executeProgram('rust', program)).toMatchObject({ kind: 'executed', stdout: 'hello [1]\n' });

  const moved = rustMain(
    '    let s = String::from("hello");\n    assert!(!is_empty(s), "x");\n    println!("{}", s);',
    'fn is_empty(s: String) -> bool { s.is_empty() }'
  );
  expect(executeProgram('rust', moved)).toMatchObject({
    kind: 'compileError',
    diagnostics: [expect.objectContaining({ row: 4, message: expect.stringContaining('ムーブされた') })],
  });
});

test.each([
  [
    'two references to choose from',
    'fn longest(a: &str, b: &str) -> &str { if a.len() >= b.len() { a } else { b } }',
    false,
  ],
  ['no parameter to borrow from', 'fn word() -> &str { "x" }', false],
  ['two parameters that name one lifetime', "fn first<'a>(a: &'a str, b: &'a str) -> &str { a }", false],
  [
    'a struct that leaves its lifetime out',
    'struct Text<\'a> { t: &\'a str }\nfn make() -> Text { Text { t: "x" } }',
    false,
  ],
  ['an associated function of a trait', 'trait Pick { fn pick(a: &str, b: &str) -> &str; }', false],
  ['a single reference', 'fn pick(a: &str, n: i32) -> Option<&str> { if n > 0 { Some(a) } else { None } }', true],
  [
    'a method that borrows self',
    "struct Text<'a> { t: &'a str }\nimpl<'a> Text<'a> { fn get(&self, other: &str) -> &str { self.t } }",
    true,
  ],
  [
    'a written lifetime',
    "fn longest<'a>(a: &'a str, b: &'a str) -> &'a str { if a.len() >= b.len() { a } else { b } }",
    true,
  ],
])('decides a return type without a lifetime from the parameters: %s', (_name, items, accepted) => {
  const execution = executeProgram('rust', rustMain('', items));
  if (accepted) expect(execution.kind).toBe('executed');
  else {
    expect(execution).toMatchObject({
      kind: 'compileError',
      diagnostics: [expect.objectContaining({ message: expect.stringContaining('ライフタイムを書いてください') })],
    });
  }
});

test('next_if keeps an end it did not take, and is_char_boundary tells each byte offset', () => {
  const program = rustMain(`    let mut n = 0;
    let mut it = std::iter::from_fn(|| { n += 1; if n == 1 { None } else { Some(n) } }).peekable();
    println!("{:?} {:?} {:?}", it.next_if(|_| true), it.next(), it.next());
    let s = "aé😀z";
    let boundaries: Vec<bool> = (0..=s.len() + 1).map(|i| s.is_char_boundary(i)).collect();
    println!("{:?}", boundaries);`);
  expect(executeProgram('rust', program)).toMatchObject({
    kind: 'executed',
    stdout: 'None None Some(2)\n[true, true, false, true, false, false, false, true, true, false]\n',
  });
});

test.each([
  [
    'a second impl of a trait in a block',
    'trait Count { fn n(&self) -> i32; }\nstruct S;\nimpl Count for S { fn n(&self) -> i32 { 1 } }\nfn main() {\n    impl Count for S { fn n(&self) -> i32 { 2 } }\n}',
    '2回実装',
  ],
  [
    'an impl of a std trait for a std type in a block',
    'fn main() {\n    impl Default for i32 { fn default() -> Self { 7 } }\n}',
    '自分で宣言した型にだけ',
  ],
  ['two parameters of one name', 'fn add(x: i32, x: i32) -> i32 { x }\nfn main() {}', '引数の並びで x が2回'],
  [
    'a closure parameter that repeats a destructured name',
    'fn main() {\n    let add = |(a, b): (i32, i32), a: i32| a + b;\n}',
    '引数の並びで a が2回',
  ],
  [
    'String::from_utf8_lossy, whose Cow result is not available',
    'fn main() {\n    let s = String::from_utf8_lossy(&[72, 105]);\n}',
    '使えません',
  ],
])('rejects %s', (_name, program, message) => {
  expect(executeProgram('rust', program)).toMatchObject({
    kind: 'compileError',
    diagnostics: [expect.objectContaining({ message: expect.stringContaining(message) })],
  });
});

test.each([
  [
    'a match whose arms all return',
    'fn pick(x: bool) -> i32 { match x { true => return 1, false => return 2 }; }\nfn main() { println!("{}", pick(true)); }',
    '1\n',
  ],
  [
    'shifts and set operators in closures typed by their calls',
    `use std::collections::{BTreeSet, HashSet};
struct Flag;
impl std::ops::BitAnd<&Flag> for &BTreeSet<i32> {
    type Output = usize;
    fn bitand(self, _: &Flag) -> usize { self.len() }
}
fn main() {
    let left = |x| x << 1;
    let right = |x, y| x >> y;
    let a = HashSet::from([1, 2]);
    let b = HashSet::from([2, 3]);
    let union = |x, y| x | y;
    let p = BTreeSet::from([1, 2]);
    let q = BTreeSet::from([2, 3]);
    let common = |x, y| x & y;
    let flagged = |rhs| &p & &rhs;
    println!("{} {} {} {:?} {}", left(2u32), right(8i64, 1u8), union(&a, &b).len(), common(&p, &q), flagged(Flag));
}`,
    '4 4 3 {2} 2\n',
  ],
  [
    'a struct update that copies a borrowed field',
    'struct S { n: i32, s: String }\nfn main() {\n    let s = S { n: 1, s: String::new() };\n    let r = &s.n;\n    let t = S { s: String::new(), ..s };\n    println!("{} {}", r, t.n);\n}',
    '1 1\n',
  ],
  [
    'results of callees bounded by Fn(&T) -> U',
    `fn apply_all<T>(xs: &mut [T], f: impl Fn(&T) -> T) { for x in xs.iter_mut() { *x = f(x); } }
fn apply<T>(x: &mut T, f: &dyn Fn(&T) -> T) { let y = f(x); *x = y; }
fn take<T, U, F: Fn(&T) -> U>(v: &mut Vec<T>, f: F) -> U { let y = f(&v[0]); v.clear(); y }
fn main() {
    let mut a = [1, 2];
    apply_all(&mut a, |x| x * 10);
    let mut n = 1;
    apply(&mut n, &|x| x + 1);
    let mut v = vec![1];
    println!("{:?} {} {}", a, n, take(&mut v, |x| x * 10));
}`,
    '[10, 20] 2 10\n',
  ],
  [
    'values assigned on only some paths',
    'fn yes() -> bool { true }\nfn main() {\n    let x;\n    if yes() { x = 1; } else { x = 0; }\n    let y: u8;\n    if yes() { y = 1; } else { y = 200; }\n    println!("{} {}", 10 / x, y + 100);\n}',
    '10 101\n',
  ],
])('accepts %s', (_name, program, stdout) => {
  expect(executeProgram('rust', program)).toMatchObject({ kind: 'executed', stdout });
});

test.each([
  [
    'a match with an arm that completes',
    'fn pick(x: bool) -> i32 { match x { true => return 1, false => {} }; }\nfn main() {}',
    '値を返していません',
  ],
  [
    'a shift of a float found by a later call',
    'fn main() {\n    let f = |x| x << 1;\n    println!("{}", f(2.0));\n}',
    '<< で計算できません',
  ],
  [
    'a struct update that moves a borrowed field',
    'struct S { n: i32, s: String }\nfn main() {\n    let s = S { n: 1, s: String::new() };\n    let r = &s.s;\n    let t = S { n: 2, ..s };\n    println!("{} {}", r, t.n);\n}',
    '借りられていて',
  ],
  [
    'a result that elision ties to a borrowed argument',
    'fn first<T, F: Fn(&Vec<T>) -> &T>(v: &mut Vec<T>, f: F) { let y = f(v); v.clear(); let _z = y; }\nfn main() {}',
    '借りられていて',
  ],
  [
    'a panic after a return that && may skip',
    'fn cond() -> bool { false }\nfn main() {\n    let _ = cond() && { return; true };\n    let x = 1 / 0;\n}',
    '必ず panic',
  ],
  [
    'an overflow after a return that || may skip',
    'fn cond() -> bool { true }\nfn main() {\n    let _ = cond() || { return; false };\n    let x: u8 = 200 + 100;\n}',
    '必ずあふれます',
  ],
])('still rejects %s', (_name, program, message) => {
  expect(executeProgram('rust', program)).toMatchObject({
    kind: 'compileError',
    diagnostics: [expect.objectContaining({ message: expect.stringContaining(message) })],
  });
});

test.each([
  [
    'the first item of a Zip pair',
    `fn main() {
    let kept: Vec<_> = (0..1).map(|_| Turtle::new(0, 1)).zip((0..1).map(|_| {
        let observer = Turtle::new(0, 0);
        observer.can_move_forward()
    })).collect();
    println!("{}", kept[0].1);
}`,
    'false\n',
  ],
  [
    'an entry that extends a map',
    `use std::collections::HashMap;
#[derive(Hash, Eq)]
struct Key(i32);
impl PartialEq for Key {
    fn eq(&self, other: &Self) -> bool {
        let observer = Turtle::new(0, 0);
        println!("{}", observer.can_move_forward());
        self.0 == other.0
    }
}
fn main() {
    let mut m = HashMap::new();
    m.insert(Key(1), Turtle::new(2, 1));
    m.extend((0..1).map(|_| (Key(1), Turtle::new(0, 1))));
    println!("{}", m.len());
}`,
    'false\n1\n',
  ],
])('keeps a turtle owned by %s while the program yields the rest', (_name, program, stdout) => {
  expect(executeProgram('rust', program)).toMatchObject({
    kind: 'executed',
    stdout,
    finalTurtles: [expect.objectContaining({ x: 0, y: 1 })],
  });
});

test('loop bodies declare variables anew, diverging calls end the linted path, and String += borrows first', () => {
  const program = `fn main() {
    for i in 0..2 {
        let x: i32;
        x = i;
        println!("{x}");
    }
    let mut s = String::from("a");
    let t = String::from("xy");
    s += &t;
    s += &s.clone();
    let r = &mut s;
    *r += "!";
    println!("{s}");
    std::process::exit(0);
    let unreachable = 1 / 0;
}`;
  expect(executeProgram('rust', program)).toMatchObject({ kind: 'executed', stdout: '0\n1\naxyaxy!\n' });
});

test.each([
  ['a second assignment in one iteration', 'for i in 0..2 { let x: i32; x = i; x = i + 1; }', 'もう一度代入できません'],
  [
    'an assignment in a loop to a variable declared outside it',
    'let x: i32; for i in 0..2 { x = i; }',
    'もう一度代入できません',
  ],
  [
    'a panic that a conditional panic! does not always precede',
    'if cond() { panic!("a"); } let x = 1 / 0;',
    '必ず panic',
  ],
  ['a String added to itself', 'let mut s = String::from("a"); s += &s;', '借りられていて'],
  [
    'a String changed while it is being added to',
    'let mut s = String::from("a"); s += { s.push_str("b"); "c" };',
    '借りられていて',
  ],
])('still rejects %s', (_name, body, message) => {
  expect(executeProgram('rust', rustMain(`    ${body}`, 'fn cond() -> bool { true }'))).toMatchObject({
    kind: 'compileError',
    diagnostics: [expect.objectContaining({ message: expect.stringContaining(message) })],
  });
});

test('a deque shrinks around its ring, and extend reserves by the size hint', () => {
  const program = `use std::collections::VecDeque;
fn main() {
    let mut wrapped: VecDeque<i32> = VecDeque::with_capacity(30);
    wrapped.push_front(0);
    wrapped.push_front(-1);
    for value in 1..4 { wrapped.push_back(value); }
    wrapped.shrink_to_fit();
    println!("{:?} {:?} {}", wrapped.as_slices(), wrapped.iter(), wrapped.capacity());
    let mut late: VecDeque<i32> = VecDeque::with_capacity(30);
    for value in 0..20 { late.push_back(value); }
    for _ in 0..18 { late.pop_front(); }
    late.shrink_to_fit();
    let mut split: VecDeque<i32> = VecDeque::with_capacity(30);
    for value in 0..28 { split.push_back(value); }
    for _ in 0..26 { split.pop_front(); }
    for value in 28..31 { split.push_back(value); }
    split.shrink_to_fit();
    println!("{:?} {} {:?} {}", late.as_slices(), late.capacity(), split.as_slices(), split.capacity());
    let mut chars = Vec::new();
    chars.extend("abcdefghijklmnopqrst".chars());
    let mut evens = vec![1];
    evens.extend((0..10).filter(|n| n % 2 == 0));
    let mut chained: Vec<u8> = Vec::new();
    chained.extend([1u8, 2, 3].iter().copied().chain([4, 5]));
    println!("{} {} {} {} {}", chars.len(), chars.capacity(), evens.capacity(), chained.len(), chained.capacity());
}`;
  expect(executeProgram('rust', program)).toMatchObject({
    kind: 'executed',
    stdout: `([-1, 0], [1, 2, 3]) Iter([-1, 0], [1, 2, 3]) 5
([18, 19], []) 2 ([26, 27, 28, 29], [30]) 5
20 24 8 5 8
`,
  });
});

test('indexing a map needs the bounds of its lookups, and matches! reports each part of a pattern on its row', () => {
  const keyed = `use std::collections::{BTreeMap, HashMap};
use std::hash::Hash;
fn hashed<K: Eq + Hash>(m: &HashMap<K, i32>, q: &K) -> i32 { m[q] }
fn ordered<K: Ord>(m: &BTreeMap<K, i32>, q: &K) -> i32 { m[q] }
fn main() {
    let names = HashMap::from([(String::from("a"), 2)]);
    println!("{} {} {}", hashed(&HashMap::from([(1, 5)]), &1), names["a"], ordered(&BTreeMap::from([("k", 7)]), &"k"));
}`;
  expect(executeProgram('rust', keyed)).toMatchObject({ kind: 'executed', stdout: '5 2 7\n' });
  for (const [map, message] of [
    ['HashMap', 'Eq'],
    ['BTreeMap', 'Ord'],
  ]) {
    const unbounded = `use std::collections::${map};\nfn get<K>(m: &${map}<K, i32>, q: &K) -> i32 { m[q] }\nfn main() {}`;
    expect(executeProgram('rust', unbounded)).toMatchObject({
      kind: 'compileError',
      diagnostics: [expect.objectContaining({ row: 1, message: expect.stringContaining(message) })],
    });
  }
  const mismatched = rustMain('    let n = Some(3);\n    let yes = matches!(\n        n,\n        Some("bad")\n    );');
  expect(executeProgram('rust', mismatched)).toMatchObject({
    kind: 'compileError',
    diagnostics: [expect.objectContaining({ row: 4, message: expect.stringContaining('型が合いません') })],
  });
});

test('an iterator has {:?} when the iterators it writes do, and unavailable names of std::io are reported', () => {
  const shown = `#[derive(Debug)]
struct Shown(i32);
struct Hidden;
fn main() {
    let items = [Shown(1)];
    println!("{:?}", (0..3).map(|_| Hidden));
    println!("{:?}", items.iter().enumerate().map(|(_, _)| Hidden).rev());
    let numbers = vec![1, 2];
    let mut peeked = numbers.iter().map(|n| n + 1).peekable();
    peeked.peek();
    println!("{:?} {:?}", peeked, numbers.iter().chain([3].iter()).skip(1));
}`;
  expect(executeProgram('rust', shown)).toMatchObject({
    kind: 'executed',
    stdout: `Map { iter: 0..3 }
Rev { iter: Map { iter: Enumerate { iter: Iter([Shown(1)]), count: 0 } } }
Peekable { iter: Map { iter: Iter([2]) }, peeked: Some(Some(2)) } Skip { iter: Chain { a: Some(Iter([1, 2])), b: Some(Iter([3])) }, n: 1 }
`,
  });
  for (const hidden of [
    '[Hidden].into_iter().map(|_| 1)',
    '(0..2).map(|_| Hidden).peekable()',
    '[Hidden].iter().chain([Hidden].iter()).map(|_| 1)',
  ]) {
    const program = rustMain(`    println!("{:?}", ${hidden});`, 'struct Hidden;');
    expect(executeProgram('rust', program)).toMatchObject({
      kind: 'compileError',
      diagnostics: [expect.objectContaining({ message: expect.stringContaining('{:?} で表示できません') })],
    });
  }
  for (const [use, message] of [
    ['use std::io::Cursor;', 'std::io::Cursor は、この採点環境では使えません。'],
    ['use std::io::Seek;', 'std::io::Seek は、この採点環境では使えません。'],
  ]) {
    expect(executeProgram('rust', `${use}\nfn main() {}`)).toMatchObject({
      kind: 'compileError',
      diagnostics: [{ row: 0, message }],
    });
  }
});

test('standard I/O glob imports diagnose known unsupported items and keep missing-name errors for typos', () => {
  for (const [source, message] of [
    ['fn main() { let _: Cursor<Vec<u8>>; }', 'std::io::Cursor は、この採点環境では使えません。'],
    ['fn probe<T: Seek>() {} fn main() {}', 'std::io::Seek は、この採点環境では使えません。'],
    ['fn main() { let _: LineWriter<_>; }', 'std::io::LineWriter は、この採点環境では使えません。'],
    ['fn main() { let _ = sink(); }', 'std::io::sink は、この採点環境では使えません。'],
    ['fn main() { let _ = snik(); }', 'snik が見つかりません。'],
    ['fn main() { let _: Curosr<Vec<u8>>; }', 'Curosr が見つかりません。'],
  ]) {
    for (const imports of ['use std::io::*;', 'mod prelude { pub use std::io::*; } use prelude::*;']) {
      expect(executeProgram('rust', `${imports}\n${source}`)).toMatchObject({
        kind: 'compileError',
        diagnostics: [expect.objectContaining({ message })],
      });
    }
  }
});

test('qualified paths and named imports respect visibility when diagnosing unavailable I/O re-exports', () => {
  const exposed = 'mod prelude { pub use std::io::*; }';
  for (const [source, name] of [
    ['fn main() { let _ = prelude::sink(); }', 'sink'],
    ['fn main() { let _: prelude::LineWriter<std::io::Stdout>; }', 'LineWriter'],
    ['use prelude::sink as discard; fn main() {}', 'sink'],
  ]) {
    expect(executeProgram('rust', `${exposed}\n${source}`)).toMatchObject({
      kind: 'compileError',
      diagnostics: [expect.objectContaining({ message: `std::io::${name} は、この採点環境では使えません。` })],
    });
  }
  for (const [source, name] of [
    ['fn main() { let _: prelude::sink; }', 'prelude::sink'],
    ['fn main() { let _ = prelude::Seek(); }', 'prelude::Seek'],
  ]) {
    expect(executeProgram('rust', `${exposed}\n${source}`)).toMatchObject({
      kind: 'compileError',
      diagnostics: [expect.objectContaining({ message: `${name} が見つかりません。` })],
    });
  }
  const restricted = `mod outer {
    pub mod exposed { pub(super) use std::io::*; }
    pub mod caller { use crate::bridge::*; pub fn run() { let _ = sink(); } }
}
mod bridge { pub use crate::outer::exposed::*; }
fn main() { outer::caller::run(); }`;
  expect(executeProgram('rust', restricted)).toMatchObject({
    kind: 'compileError',
    diagnostics: [expect.objectContaining({ message: 'sink が見つかりません。' })],
  });
});

test('I/O prelude diagnostics name only exports in the expected namespace', () => {
  for (const [source, message] of [
    ['use std::io::prelude::*; fn check<T: Seek>() {} fn main() {}', 'std::io::Seek は、この採点環境では使えません。'],
    ['use std::io::prelude::*; fn main() { Seek(); }', 'Seek が見つかりません。'],
    ['use std::io::prelude::*; fn main() { let _: Cursor<Vec<u8>>; }', 'Cursor が見つかりません。'],
    ['fn main() { std::io::prelude::Seek(); }', 'std::io::prelude::Seek が見つかりません。'],
  ]) {
    expect(executeProgram('rust', source)).toMatchObject({
      kind: 'compileError',
      diagnostics: [expect.objectContaining({ message })],
    });
  }
});

test('shift counts typed by a later call work, and boundary checks may alternate between strings', () => {
  const program = rustMain(`    let right = |n| 8u32 >> n;
    let left = |n| 1u64 << n;
    let both = |a, b| a << b;
    let narrow = "é".repeat(20_000);
    let wide = "あ".repeat(20_000);
    let mut shared = 0;
    for i in 0..narrow.len() {
        if narrow.is_char_boundary(i) && wide.is_char_boundary(i) { shared += 1; }
    }
    println!("{} {} {} {}", right(1u8), left(3i32), both(1u8, 2u16), shared);`);
  expect(executeProgram('rust', program)).toMatchObject({ kind: 'executed', stdout: '4 8 4 6667\n' });
  expect(executeProgram('rust', rustMain('    let f = |n| 8u32 >> n;\n    println!("{}", f(1.5));'))).toMatchObject({
    kind: 'compileError',
    diagnostics: [expect.objectContaining({ message: expect.stringContaining('>> で計算できません') })],
  });
});

test.each(['assert_eq!(s, "y", "{}", { s.push_str("a"); 1 });', 'assert_ne!(s, "x", "{}", { s.clear(); 1 });'])(
  'keeps the operands of %s borrowed while its message is evaluated',
  (assertion) => {
    expect(executeProgram('rust', rustMain(`    let mut s = String::from("x");\n    ${assertion}`))).toMatchObject({
      kind: 'compileError',
      diagnostics: [expect.objectContaining({ row: 2, message: expect.stringContaining('借りられていて') })],
    });
  }
);

test.each([
  [
    'an impl Trait that yields references',
    'fn words(text: &str, sep: &str) -> impl Iterator<Item = &str> { text.split(sep) }',
    'ライフタイムを書いてください',
  ],
  [
    'a boxed trait object that yields references',
    "fn words(a: &str, b: &str) -> Box<dyn Iterator<Item = &str>> { Box::new(a.split(' ')) }",
    'ライフタイムを書いてください',
  ],
  [
    'a manual impl of Hash',
    'use std::hash::{Hash, Hasher};\nstruct Key(i32);\nimpl Hash for Key { fn hash<H: Hasher>(&self, state: &mut H) { self.0.hash(state); } }',
    'トレイト Hash の実装は、この採点環境では使えません',
  ],
  [
    'a panic after an assertion whose message diverges',
    'fn check() { assert!(true, "{}", { panic!("unexpected"); 0 }); let x = 1 / 0; }',
    '必ず panic',
  ],
  [
    'an overflow after an assert_eq! whose message exits',
    'fn check() { assert_eq!(1, 1, "{}", { std::process::exit(0); 0 }); let y: u8 = 200u8 + 100; }',
    '必ずあふれます',
  ],
  [
    '{:?} of a filter_map over items without Debug',
    'struct Hidden;\nfn show() { println!("{:?}", [Hidden].into_iter().filter_map(|_| Some(1))); }',
    '{:?} で表示できません',
  ],
  [
    '{:?} of a scan whose state has no Debug',
    'struct Hidden;\nfn show() { println!("{:?}", (0..3).scan(Hidden, |_, x| Some(x))); }',
    '{:?} で表示できません',
  ],
])('rejects %s', (_name, items, message) => {
  expect(executeProgram('rust', rustMain('', items))).toMatchObject({
    kind: 'compileError',
    diagnostics: [expect.objectContaining({ message: expect.stringContaining(message) })],
  });
});

test('adapters that keep no item of their own print without Debug of what they yield', () => {
  const program = `struct Hidden;
fn single(text: &str) -> impl Iterator<Item = &str> { text.split(' ') }
fn main() {
    println!("{:?} {:?}", (0..3).filter_map(|_| Some(Hidden)), (0..3).map_while(|_| Some(Hidden)));
    println!("{:?}", (0..3).scan(0, |sum, x| { *sum += x; Some(Hidden) }));
    println!("{}", single("a b").count());
    let n = 1;
    assert!(n == 1, "{}", 1 / 0);
}`;
  expect(executeProgram('rust', program)).toMatchObject({
    kind: 'executed',
    stdout: 'FilterMap { iter: 0..3 } MapWhile { iter: 0..3 }\nScan { iter: 0..3, state: 0 }\n2\n',
  });
});

test('a result of a callee bounded by Fn(&T) -> U borrows neither its argument nor the callee', () => {
  const program = `fn each<T, U, F: Fn(&T) -> U>(v: &mut Vec<T>, f: F) -> Vec<U> {
    let mut out = Vec::new();
    for x in v.iter() { out.push(f(x)); }
    v.truncate(0);
    out
}
fn mapped<T, U, F: Fn(&T) -> U>(v: &mut Vec<T>, f: F) -> Vec<U> {
    let out = v.iter().map(|x| f(x)).collect::<Vec<U>>();
    v.truncate(0);
    out
}
fn by_ref<T, U, F: Fn(&T) -> U>(v: &mut Vec<T>, f: F) -> Vec<U> {
    let out = v.iter().map(&f).collect::<Vec<U>>();
    v.truncate(0);
    out
}
fn head<T, U, F: Fn(Option<&T>) -> U>(v: &mut Vec<T>, f: F) -> U { let y = f(v.first()); v.clear(); y }
fn main() {
    println!("{:?} {:?}", each(&mut vec![1, 2], |x| x * 2), mapped(&mut vec![1, 2], |x| x + 1));
    println!("{:?} {}", by_ref(&mut vec![1, 2], |x| x * 3), head(&mut vec![1], |x| x.map_or(0, |n| *n + 1)));
}`;
  expect(executeProgram('rust', program)).toMatchObject({ kind: 'executed', stdout: '[2, 4] [2, 3]\n[3, 6] 2\n' });
  for (const invalid of [
    'fn first<T, F: Fn(&Vec<T>) -> &T>(v: &mut Vec<T>, f: F) { let y = f(v); v.clear(); let _z = y; }\nfn main() {}',
    'fn id<T, F: Fn(T) -> T>(x: T, f: F) -> T { f(x) }\nfn main() {\n    let r;\n    { let s = String::from("a"); r = id(&s, |x| x); }\n    println!("{}", r);\n}',
    'fn run<U, F: Fn() -> U>(f: F) -> U { f() }\nfn main() {\n    let r;\n    { let s = String::from("a"); r = run(|| s.as_str()); }\n    println!("{}", r);\n}',
  ]) {
    expect(executeProgram('rust', invalid).kind).toBe('compileError');
  }
});

test('constant lints skip what a diverging operand makes unreachable, and char searches stop where they match', () => {
  const program = `fn early() -> bool { let _ = { return true; false } && true; let x = 1 / 0; false }
fn skipped() { let _ = { return; false } || false; let y: u8 = 200u8 + 100; }
fn cond() -> bool { false }
fn consume(a: i32, b: i32) {}
fn main() {
    skipped();
    if cond() { consume({ std::process::exit(0); 0 }, 1 / 0); }
    let text = "x ".repeat(50_000);
    let mut total = 0;
    for _ in 0..100 { total += text.split(|c: char| c == ' ').next().unwrap().len(); }
    let mixed = "a😀b é😀z";
    println!("{} {} {:?} {:?}", early(), total, mixed.rsplit(|c: char| !c.is_ascii()).collect::<Vec<_>>(), mixed.rfind(|c: char| c == '😀'));
}`;
  expect(executeProgram('rust', program)).toMatchObject({
    kind: 'executed',
    stdout: 'true 100 ["z", "", "b ", "a"] Some(9)\n',
  });
});

test('set subset checks compare as std does, and library results match the reference at their edges', () => {
  const program = `use std::cmp::Ordering;
use std::collections::{BTreeSet, HashSet};
#[derive(Eq, PartialEq)]
struct Key(i32);
impl PartialOrd for Key { fn partial_cmp(&self, other: &Self) -> Option<Ordering> { Some(self.cmp(other)) } }
impl Ord for Key {
    fn cmp(&self, other: &Self) -> Ordering { println!("cmp {} {}", self.0, other.0); self.0.cmp(&other.0) }
}
fn keys(values: &[i32]) -> BTreeSet<Key> {
    let mut set = BTreeSet::new();
    for value in values { set.insert(Key(*value)); }
    set
}
fn main() {
    let pair = keys(&[1, 2]);
    let single = keys(&[1]);
    let inner = keys(&[2, 3, 5]);
    let outer = keys(&[1, 2, 3, 4, 5, 6]);
    println!("begin");
    println!("{} {}", pair.is_subset(&single), pair.is_subset(&pair));
    println!("{}", inner.is_subset(&outer));
    let few: HashSet<i32> = [1, 2].into();
    let more: HashSet<i32> = [1, 2, 3].into();
    println!("{} {} {}", few.is_subset(&more), more.is_subset(&few), more.is_superset(&few));
    println!("{} {:?}", std::cmp::min_by(4, 2, |a, b| a.cmp(b)), std::cmp::min_by((1, "a"), (1, "b"), |a, b| a.0.cmp(&b.0)));
    println!("{:?} {:?} {:?} {:?}", 0.0001f32, -0.0001f32, 0.00009f32, 1e16f32);
    let boxed: Box<str> = Box::from("x");
    let text = "é".repeat(20_000);
    let mut total = 0;
    for _ in 0..1000 { total += text.len(); }
    println!("{} {} {:?}", boxed, total, (0..2).flat_map(|n| (0..n).map(|_| Key(0))));
    let mut items = vec![1];
    items.remove(usize::MAX);
}`;
  expect(executeProgram('rust', program)).toMatchObject({
    kind: 'executed',
    stdout: `cmp 2 1
cmp 3 2
cmp 5 2
cmp 5 3
cmp 2 1
cmp 3 1
cmp 3 2
cmp 4 1
cmp 4 2
cmp 4 3
cmp 5 1
cmp 5 2
cmp 5 3
cmp 5 4
cmp 6 1
cmp 6 2
cmp 6 3
cmp 6 4
cmp 6 5
begin
cmp 1 1
cmp 2 2
false true
cmp 2 1
cmp 5 6
cmp 2 2
cmp 3 3
cmp 4 5
cmp 5 5
true
true false true
2 (1, "a")
0.0001 -0.0001 9e-5 1e16
x 40000000 FlatMap { inner: FlattenCompat { iter: Fuse { iter: Some(Map { iter: 0..2 }) }, frontiter: None, backiter: None } }
`,
    uncaughtException: expect.stringContaining('removal index (is 18446744073709551615) should be < len (is 1)'),
  });
});

test.each([
  [
    'a boxed str from a reference to a String',
    'let s = String::from("hi");\n    let b = Box::<str>::from(&s);',
    'From',
  ],
  [
    'a division by zero in the message of an assert_eq! that can fail',
    'assert_eq!(false, true, "{}", 1 / 0);',
    '必ず panic',
  ],
  [
    '{:?} of a flat_map over an inner iterator without Debug',
    'println!("{:?}", (0..2).flat_map(|_| vec![Hidden].into_iter().map(|_| 1)));',
    '{:?} で表示できません',
  ],
])('rejects %s', (_name, body, message) => {
  expect(executeProgram('rust', rustMain(`    ${body}`, 'struct Hidden;'))).toMatchObject({
    kind: 'compileError',
    diagnostics: [expect.objectContaining({ message: expect.stringContaining(message) })],
  });
});

test('only arguments of std functions become iterators implicitly', () => {
  const program = `fn count(it: impl Iterator<Item = i32>) -> usize { it.count() }
fn total<I: IntoIterator<Item = i32>>(it: I) -> i32 { it.into_iter().sum() }
fn main() {
    let mut v = vec![1];
    v.extend(vec![2, 3]);
    let pairs: Vec<(i32, char)> = v.iter().copied().zip(vec!['a', 'b']).collect();
    let joined: Vec<i32> = v.iter().copied().chain(vec![9]).collect();
    println!("{} {} {:?} {:?} {}", count(vec![1].into_iter()), total(vec![1, 2]), pairs, joined, String::from_iter(vec!['x', 'y']));
}`;
  expect(executeProgram('rust', program)).toMatchObject({
    kind: 'executed',
    stdout: "1 3 [(1, 'a'), (2, 'b')] [1, 2, 3, 9] xy\n",
  });
  for (const invalid of [
    'fn main() {\n    let mut it: std::vec::IntoIter<i32> = vec![1, 2];\n}',
    'fn take(it: std::vec::IntoIter<i32>) -> usize { it.count() }\nfn main() {\n    take(vec![1]);\n}',
    'fn take(it: impl Iterator<Item = i32>) -> usize { it.count() }\nfn main() {\n    take(vec![1]);\n}',
  ]) {
    expect(executeProgram('rust', invalid).kind).toBe('compileError');
  }
});

test('code after a failing assertion is unreachable, and a Flatten prints by the iterators it holds', () => {
  const program = `struct Hidden;
fn one() -> i32 { 1 }
fn stopped() { let ok = false; assert!(ok, "no"); let y: u8 = 200u8 + 100; }
fn main() {
    let pick = if false { one } else { || 7 };
    println!("{} {:?}", pick(), vec![(0..2).map(|_| Hidden)].into_iter().flatten());
    assert!(false);
    let x = 1 / 0;
}`;
  expect(executeProgram('rust', program)).toMatchObject({
    kind: 'executed',
    stdout:
      '7 Flatten { inner: FlattenCompat { iter: Fuse { iter: Some(IntoIter([Map { iter: 0..2 }])) }, frontiter: None, backiter: None } }\n',
    uncaughtException: expect.stringContaining('assertion failed: false'),
  });
});

test.each([
  [
    'an overflow in a closure written after a panic',
    'panic!("stop");\n    let f = || { let x: u8 = 200u8 + 100; x };',
    '必ずあふれます',
  ],
  ['a division by zero in a closure written after a return', 'return;\n    let f = || 1 / 0;', '必ず panic'],
  [
    'a function and a capturing closure as the branches of an if',
    'let x = 5;\n    let f = if false { one } else { || x };',
    '型が合いません',
  ],
  ['a division by zero in the message of an assertion that fails', 'assert!(false, "{}", 1 / 0);', '必ず panic'],
  [
    '{:?} of a Flatten over Vecs of items without Debug',
    'println!("{:?}", vec![vec![Hidden]].into_iter().flatten());',
    '{:?} で表示できません',
  ],
])('rejects %s', (_name, body, message) => {
  expect(executeProgram('rust', rustMain(`    ${body}`, 'struct Hidden;\nfn one() -> i32 { 1 }'))).toMatchObject({
    kind: 'compileError',
    diagnostics: [expect.objectContaining({ message: expect.stringContaining(message) })],
  });
});

test.each([
  ['v.swap(0, usize::MAX);', 'index out of bounds: the len is 1 but the index is 18446744073709551615'],
  ['v.split_off(usize::MAX);', '`at` split index (is 18446744073709551615) should be <= len (is 1)'],
  ['v.insert(usize::MAX, 2);', 'insertion index (is 18446744073709551615) should be <= len (is 1)'],
  ['let _ = v[usize::MAX - 1 + v.len()];', 'index out of bounds: the len is 1 but the index is 18446744073709551615'],
])('prints the whole index when %s panics', (statement, message) => {
  const execution = executeProgram('rust', rustMain(`    let mut v = vec![1];\n    ${statement}`));
  expect(execution.kind === 'executed' && execution.uncaughtException).toContain(`\n${message}\n`);
});

test('patterns bind mutable variables, and closures do not see the constants around them', () => {
  const program = `struct Point { x: i32, y: i32 }
fn main() {
    let (mut a, mut b) = (0u64, 1u64);
    for _ in 0..10 { let t = a + b; a = b; b = t; }
    let mut total = 0;
    for mut x in vec![1, 2] { x += 1; total += x; }
    if let Some(mut y) = Some(3) { y *= 2; total += y; }
    match Some(3) { Some(mut z) => { z += 1; total += z; } None => {} }
    let Point { x: mut px, y } = Point { x: 1, y: 2 };
    px += y;
    let mut stack = vec![Some(1), None, Some(3)];
    while let Some(Some(mut top)) = stack.pop() { top += 1; total += top; }
    let zero = 0;
    let divide = || 1 / zero;
    println!("{a} {b} {total} {px}");
}`;
  expect(executeProgram('rust', program)).toMatchObject({ kind: 'executed', stdout: '55 89 19 3\n' });
  expect(executeProgram('rust', rustMain('    let (a, mut b) = (0, 1);\n    a = 2;\n    b = 3;'))).toMatchObject({
    kind: 'compileError',
    diagnostics: [expect.objectContaining({ row: 2, message: expect.stringContaining('もう一度代入できません') })],
  });
});

test.each([
  ['a closure with its own constants', 'let f = || { let z = 0; 1 / z };', '必ず panic'],
  ['a closure inside a closure', 'let f = || { let g = || 255u8 + 1; g() };', '必ずあふれます'],
  [
    'a closure in the message of an assertion that holds',
    'assert!(true, "{}", { let f = || 1 / 0; 0 });',
    '必ず panic',
  ],
  [
    'a closure in an operand that a return precedes',
    'let _ = { return; false } && { let f = || 1 / 0; true };',
    '必ず panic',
  ],
  ['a closure in a branch that is never taken', 'if false { let f = || 200u8 + 100; }', '必ずあふれます'],
])('lints %s as a body of its own', (_name, body, message) => {
  expect(executeProgram('rust', rustMain(`    ${body}`))).toMatchObject({
    kind: 'compileError',
    diagnostics: [expect.objectContaining({ message: expect.stringContaining(message) })],
  });
});

test.each([
  ['let _ = "ab".split_at(usize::MAX);', 'end byte index 18446744073709551615 is out of bounds for string of length 2'],
  [
    'String::from("ab").remove(usize::MAX);',
    'start byte index 18446744073709551615 is out of bounds for string of length 2',
  ],
  [
    'String::from("ab").drain(..usize::MAX);',
    'range end index 18446744073709551615 out of range for slice of length 2',
  ],
])('prints the whole byte offset when %s panics', (statement, message) => {
  const execution = executeProgram('rust', rustMain(`    ${statement}`));
  expect(execution.kind === 'executed' && execution.uncaughtException).toContain(`\n${message}\n`);
});

test('shorthand field patterns bind mutable variables, and a typed let keeps its initializer diverging', () => {
  const program = `struct Point { x: i32, y: i32 }
enum Shape { Dot, Line { n: i32 } }
fn stop() -> i32 { let x: i32 = { return 7; }; }
fn area(w: i32) -> i32 { let h: i32 = todo!(); w * h }
fn main() {
    let Point { mut x, y } = Point { x: 1, y: 2 };
    x += y;
    match (Shape::Line { n: 1 }) { Shape::Line { mut n } => { n += 1; println!("{n}"); } Shape::Dot => {} }
    let mut iterators: Vec<std::vec::IntoIter<i32>> = Vec::new();
    iterators.push(vec![1].into_iter());
    println!("{x} {} {}", stop(), iterators.len());
}`;
  expect(executeProgram('rust', program)).toMatchObject({ kind: 'executed', stdout: '2\n3 7 1\n' });
});

test.each([
  [
    'an assignment to a field binding without mut',
    'let Point { x, mut y } = Point { x: 1, y: 2 };\n    x = 5;',
    'もう一度代入できません',
  ],
  [
    'a Vec pushed where its iterator is the element type',
    'let mut v: Vec<std::vec::IntoIter<i32>> = Vec::new();\n    v.push(vec![1]);',
    '型が合いません',
  ],
  [
    'a function whose typed let finishes without a value',
    'fn done() -> i32 { let x: i32 = 1; }\n    done();',
    '値を返していません',
  ],
])('rejects %s', (_name, body, message) => {
  expect(executeProgram('rust', rustMain(`    ${body}`, 'struct Point { x: i32, y: i32 }'))).toMatchObject({
    kind: 'compileError',
    diagnostics: [expect.objectContaining({ message: expect.stringContaining(message) })],
  });
});

const FAILING_DEBUG = `use std::fmt;
struct Bad;
impl fmt::Debug for Bad {
    fn fmt(&self, f: &mut fmt::Formatter) -> fmt::Result { write!(f, "part")?; Err(fmt::Error) }
}
impl PartialEq for Bad { fn eq(&self, _: &Self) -> bool { false } }`;

test.each([
  ['panic!("{:?}", Bad);', 'src/main.rs:8:5:\npart\n'],
  ['assert!(false, "{:?}", Bad);', 'src/main.rs:8:5:\npart\n'],
  ['assert_eq!(Bad, Bad);', 'assertion `left == right` failed\n  left: part\n'],
  ['assert_eq!(1, 2, "{:?}", Bad);', 'assertion `left == right` failed: part\n'],
  ['assert_eq!(Bad, Bad, "m");', 'assertion `left == right` failed: m\n  left: part\n'],
  [
    'dbg!(Bad);',
    'core/src/io/write.rs:411:17:\na formatting trait implementation returned an error when the underlying stream did not\n',
  ],
  ['let v: Result<i32, Bad> = Err(Bad);\n    v.expect("why");', '\nwhy: part\n'],
])('a Debug impl that fails inside %s ends the program with a panic', (statement, panic) => {
  const execution = executeProgram('rust', rustMain(`    ${statement}`, FAILING_DEBUG));
  expect(execution.kind === 'executed' && execution.uncaughtException).toContain(panic);
});

test('a diverging condition ends the linted path, and slice iterators print the widths they were given', () => {
  const program = `fn early() { if { return; false } {} let x = 1 / 0; }
fn matched() { match { return; 1 } { 1 => {}, _ => {} } let y: u8 = 200u8 + 100; }
fn main() {
    early();
    matched();
    let a = [1, 2];
    println!("{:?} {:?}", a.chunks(usize::MAX), a.windows(usize::MAX));
    let &(mut first,) = &(1,);
    first += 1;
    println!("{first}");
}`;
  expect(executeProgram('rust', program)).toMatchObject({
    kind: 'executed',
    stdout:
      'Chunks { v: [1, 2], chunk_size: 18446744073709551615 } Windows { v: [1, 2], size: 18446744073709551615 }\n2\n',
  });
  for (const borrowed of ['let (mut x,) = &(1,);', 'for (mut a, b) in vec![(1, 2)].iter() {}']) {
    expect(executeProgram('rust', rustMain(`    ${borrowed}`))).toMatchObject({
      kind: 'compileError',
      diagnostics: [expect.objectContaining({ row: 1, message: expect.stringContaining('mut') })],
    });
  }
});

test('a statement whose operand never finishes ends its function, and disjoint impls may share names', () => {
  const program = `struct Wrap<T>(T);
impl Wrap<i32> { fn get(&self) -> i32 { 1 } }
impl Wrap<String> { fn get(&self) -> i32 { 2 } }
struct A;
impl A { fn f() -> i32 { 1 } const K: i32 = 3; }
impl A { fn g() -> i32 { 5 } }
fn id(n: i32) -> i32 { n }
fn assigned() -> i32 { let mut n = 0; n = panic!("stop"); }
fn printed() -> i32 { println!("{}", panic!("stop")); }
fn passed() -> i32 { id(todo!()); }
fn main() {
    println!("{} {} {}", Wrap(1).get(), Wrap(String::new()).get(), A::f() + A::g() + A::K);
}`;
  expect(executeProgram('rust', program)).toMatchObject({ kind: 'executed', stdout: '1 2 9\n' });
});

test.each([
  ['a constant declared twice in an impl', 'struct S;\nimpl S { const X: i32 = 1; const X: i32 = 2; }', '2回'],
  [
    'a method defined in two impls of one type',
    'struct S;\nimpl S { fn f() -> i32 { 1 } }\nimpl S { fn f() -> i32 { 2 } }',
    '2回定義',
  ],
  [
    'a method of a generic impl repeated for one of its types',
    'struct W<T>(T);\nimpl<T> W<T> { fn get(&self) -> i32 { 1 } }\nimpl W<i32> { fn get(&self) -> i32 { 2 } }',
    '2回定義',
  ],
  [
    'a function that only may panic before its end',
    'fn cond() -> bool { false }\nfn stop() -> i32 { let _ = cond() && panic!("x"); }',
    '値を返していません',
  ],
])('rejects %s', (_name, items, message) => {
  expect(executeProgram('rust', rustMain('', items))).toMatchObject({
    kind: 'compileError',
    diagnostics: [expect.objectContaining({ message: expect.stringContaining(message) })],
  });
});

test('operands that never finish end a function from any required position, and bounds keep impls apart', () => {
  const program = `trait Mark {}
struct Marked;
impl Mark for Marked {}
struct Wrap<T>(T);
impl<T: Mark> Wrap<T> { const K: i32 = 1; fn make() -> i32 { 1 } fn get(&self) -> i32 { 1 } }
impl Wrap<i32> { const K: i32 = 2; fn make() -> i32 { 2 } fn get(&self) -> i32 { 2 } }
struct Point { x: i32 }
fn initialized() -> i32 { let x: () = println!("{}", panic!("stop")); }
fn built() -> i32 { Point { x: panic!("stop") }; }
fn listed() -> i32 { vec![panic!("stop")]; }
fn main() {
    println!("{} {} {} {}", Wrap::<i32>::K, Wrap::<Marked>::K, Wrap::<i32>::make(), Wrap::<Marked>::make());
    println!("{} {}", Wrap(1i32).get(), Wrap(Marked).get());
}`;
  expect(executeProgram('rust', program)).toMatchObject({ kind: 'executed', stdout: '2 1 2 1\n2 1\n' });
  const overlapping = `trait Mark {}
impl Mark for i32 {}
struct Wrap<T>(T);
impl<T: Mark> Wrap<T> { fn get(&self) -> i32 { 1 } }
impl Wrap<i32> { fn get(&self) -> i32 { 2 } }
fn main() {}`;
  expect(executeProgram('rust', overlapping)).toMatchObject({
    kind: 'compileError',
    diagnostics: [expect.objectContaining({ row: 4, message: expect.stringContaining('2回定義') })],
  });
});

test('a condition or scrutinee that never finishes ends a function that returns a value', () => {
  const program = `fn by_condition() -> i32 { if { return 7; false } {}; }
fn by_scrutinee() -> i32 { match { return 3; 1 } { _ => {} }; }
fn by_block() -> i32 { let _x = { return 5; }; }
fn by_iterable() -> i32 { for _ in { return 4; 0..1 } {}; }
fn main() {
    println!("{} {} {} {}", by_condition(), by_scrutinee(), by_block(), by_iterable());
}`;
  expect(executeProgram('rust', program)).toMatchObject({ kind: 'executed', stdout: '7 3 5 4\n' });
  for (const body of ['if cond() { return 1; };', 'while { return 9; false } {};']) {
    const program = `fn cond() -> bool { true }\nfn stop() -> i32 { ${body} }\nfn main() {}`;
    expect(executeProgram('rust', program)).toMatchObject({
      kind: 'compileError',
      diagnostics: [expect.objectContaining({ message: expect.stringContaining('値を返していません') })],
    });
  }
});

test('grouped patterns, checked char conversions, and range bounds that return behave as in Rust', () => {
  const program = `fn by_bound() -> i32 { for _x in (0..{ return 21; 3 }) {}; }
fn by_start() -> i32 { for _x in { return 22; 0 }..3 {}; }
fn main() {
    let (x) = 1;
    for (y) in 0..2 { println!("{y}"); }
    let add = |(z): i32| z + 1;
    let (single,) = (5,);
    let code: Result<u16, _> = 'A'.try_into();
    println!("{} {} {} {:?} {:?} {:?}", x, add(2), single, code, u16::try_from('あ'), u16::try_from('😀'));
    println!("{} {}", by_bound(), by_start());
}`;
  expect(executeProgram('rust', program)).toMatchObject({
    kind: 'executed',
    stdout: '0\n1\n1 3 5 Ok(65) Ok(12354) Err(TryFromCharError(()))\n21 22\n',
  });
});

test('a loop body must not have a value, and deque insertions count against the memory limit', () => {
  const valued = rustMain('    let mut i = 0;\n    loop { i += 1; if i == 2 { break; } 7 }');
  expect(executeProgram('rust', valued)).toMatchObject({
    kind: 'compileError',
    diagnostics: [expect.objectContaining({ row: 2, message: expect.stringContaining('() が必要') })],
  });
  const inserted = rustMain(`    let _held = vec![0; 999_999];
    let mut d = std::collections::VecDeque::new();
    for i in 0..10000 { d.insert(i, i); }`);
  const execution = executeProgram('rust', inserted);
  expect(execution.kind === 'executed' && execution.uncaughtException).toMatch(
    /^memory allocation of \d+ bytes failed\n/
  );
});

test('iterators of numbers compare with eq and ne, and generic items keep their own parameter names', () => {
  const program = `struct Wrap<T>(T);
impl<T> Wrap<T> { fn pass<U>(&self, x: U) -> U { x } }
fn main() {
    let a = vec![1, 2];
    let b = vec![1, 2];
    let f = vec![1.5];
    println!("{} {} {}", a.iter().eq(b.iter()), a.iter().ne(b.iter()), f.iter().eq(f.iter()));
    println!("{} {} {}", a.clone().into_iter().eq(b.clone()), Some(1).iter().eq(Some(2).iter()), Wrap(1).pass("x"));
}`;
  expect(executeProgram('rust', program)).toMatchObject({
    kind: 'executed',
    stdout: 'true false true\ntrue false x\n',
  });
});

test.each([
  ['a type parameter declared twice', 'fn twice<T, T>() {}', '型引数 T が2回'],
  [
    "a method parameter named like its impl's",
    'struct W<T>(T);\nimpl<T> W<T> { fn f<T>(&self, _x: T) {} }',
    'impl の型引数と同じ名前',
  ],
  [
    'a trait object made from a slice',
    'fn show() { let s: &[i32] = &[1, 2]; let x: &dyn std::fmt::Debug = s; }',
    '[i32]',
  ],
  ['a trait object made from a str', 'fn show() { let s: &str = "hi"; let x: &dyn std::fmt::Display = s; }', 'str'],
  [
    'a trait object made from a struct that ends in a str',
    '#[derive(Debug)]\nstruct Text { n: i32, s: str }\nfn show(t: &Text) -> &dyn std::fmt::Debug { t }',
    'Sized',
  ],
  [
    'a default method that makes a trait object of an unsized Self',
    'trait Show: std::fmt::Debug { fn erased(&self) -> &dyn std::fmt::Debug { self } }',
    'Self: Sized',
  ],
  [
    'iterators of a type without PartialEq compared',
    'struct X;\nfn same() { let a = vec![X]; a.iter().eq(a.iter()); }',
    '比べられません',
  ],
])('rejects %s', (_name, items, message) => {
  expect(executeProgram('rust', rustMain('', items))).toMatchObject({
    kind: 'compileError',
    diagnostics: [expect.objectContaining({ message: expect.stringContaining(message) })],
  });
});

test.each(['sort_by', 'sort_unstable_by'])('%s keeps every turtle of the vector it sorts', (method) => {
  const program = `struct Piece { key: i32, turtle: Turtle }
fn main() {
    let mut pieces = Vec::new();
    for i in 0..21 {
        pieces.push(Piece { key: (i * 7) % 21, turtle: Turtle::new(i % 7, i / 7) });
    }
    pieces.${method}(|a, b| {
        let _free = a.turtle.can_move_forward();
        a.key.cmp(&b.key)
    });
    println!("{} {}", pieces.len(), pieces[0].key);
}`;
  const execution = executeProgram('rust', program);
  expect(execution).toMatchObject({ kind: 'executed', stdout: '21 0\n' });
  expect(execution.kind === 'executed' && execution.finalTurtles).toHaveLength(21);
});

test('integer bitwise negation takes part in constant lints', () => {
  const program = rustMain(
    '    let mask = 0b1010u8;\n    println!("{} {} {} {}", !0u8, !5i32, !0u16 - 1, !mask & 0x0f);'
  );
  expect(executeProgram('rust', program)).toMatchObject({ kind: 'executed', stdout: '255 -6 65534 5\n' });
  for (const [body, message] of [
    ['let x = !0u8;\n    let y = x + 1;', '必ずあふれます'],
    ['let z = !(-1i32);\n    let x = 1 / z;', '必ず panic'],
  ]) {
    expect(executeProgram('rust', rustMain(`    ${body}`))).toMatchObject({
      kind: 'compileError',
      diagnostics: [expect.objectContaining({ message: expect.stringContaining(message) })],
    });
  }
});

test('a sized Self and generic values become trait objects', () => {
  const program = `use std::fmt::{Debug, Display};
trait Show: Debug { fn erased(&self) -> &dyn Debug where Self: Sized { self } }
trait Named: Debug + Sized { fn erased(&self) -> &dyn Debug { self } }
trait Base: Sized {}
trait Middle: Base {}
trait Inherited: Middle + Debug { fn erased(&self) -> &dyn Debug { self } }
trait Copied: Debug + Clone + 'static { fn boxed(&self) -> Box<dyn Debug> { Box::new(self.clone()) } }
#[derive(Debug, Clone)]
struct S;
impl Show for S {}
impl Named for S {}
impl Copied for S {}
impl Base for S {}
impl Middle for S {}
impl Inherited for S {}
fn show<T: Display>(t: &T) -> &dyn Display { t }
trait Count {
    fn count(&self) -> i32;
    fn through_object(&self) -> i32 where Self: Sized { let object: &dyn Count = self; object.count() }
}
impl Count for S { fn count(&self) -> i32 { 1 } }
fn main() {
    let boxed: Box<dyn Debug> = Box::new(vec![1]);
    let again: &dyn Debug = &*boxed;
    println!("{:?} {:?} {} {:?} {}", Show::erased(&S), Named::erased(&S), show(&5), again, S.through_object());
    println!("{:?} {:?}", Inherited::erased(&S), S.boxed());
}`;
  expect(executeProgram('rust', program)).toMatchObject({ kind: 'executed', stdout: 'S S 5 [1] 1\nS S\n' });
});

test('turtles of a default aggregate stay owned while its later parts are made', () => {
  const defaults = `struct Holder { t: Turtle }
impl Default for Holder {
    fn default() -> Self {
        let t = Turtle::new(3, 3);
        let _free = t.can_move_forward();
        Holder { t }
    }
}
#[derive(Default)]
struct Pair { a: Holder, b: Holder }
fn main() {
    let tuple: (Holder, Holder) = Default::default();
    let array: [Holder; 2] = Default::default();
    let pair = Pair::default();
    println!("done");
}`;
  const made = executeProgram('rust', defaults);
  expect(made.kind === 'executed' && made.finalTurtles).toHaveLength(6);
});

test('sorting stops at the operation limit, and strings order by code point', () => {
  const sorting = rustMain(`
    let base = "a".repeat(50000);
    let mut v = Vec::new();
    for i in 0..1000 { v.push(format!("{}{:04}", base, (i * 337) % 1009)); }
    v.sort();
    println!("{}", v.len());`);
  expect(executeProgram('rust', sorting)).toMatchObject({ kind: 'limitExceeded', limit: 'operations' });

  const cachedKeys = rustMain(`
    let mut v: Vec<i32> = (0..250000).map(|i| (i * 337) % 250007).collect();
    v.sort_by_cached_key(|x| *x);
    println!("{}", v.len());`);
  expect(executeProgram('rust', cachedKeys)).toMatchObject({ kind: 'limitExceeded', limit: 'operations' });

  const ordering = rustMain(`
    let mut v = vec!["\\u{10000}", "\\u{ffff}", "a\\u{1f601}", "a\\u{1f600}", "a", "", "\\u{e000}"];
    v.sort();
    println!("{:?}", v);`);
  expect(executeProgram('rust', ordering)).toMatchObject({
    kind: 'executed',
    stdout: '["", "a", "a😀", "a😁", "\\u{e000}", "\\u{ffff}", "𐀀"]\n',
  });
});

test('collecting into Box<str> builds the text within the string limit', () => {
  const collected = rustMain(`
    let reversed: Box<str> = "héllo".chars().rev().collect();
    let joined: Box<str> = vec![String::from("x"), String::from("y")].into_iter().collect();
    let numbers: Box<[i32]> = (1..4).collect();
    println!("{reversed} {joined} {numbers:?} {}", reversed.len());`);
  expect(executeProgram('rust', collected)).toMatchObject({ kind: 'executed', stdout: 'olléh xy [1, 2, 3] 6\n' });

  const oversized = rustMain(`
    let half = "a".repeat(600000);
    let whole: Box<str> = vec![&half[..], &half[..]].into_iter().collect();
    println!("{}", whole.len());`);
  expect(executeProgram('rust', oversized)).toMatchObject({
    kind: 'executed',
    uncaughtException: expect.stringContaining('memory allocation of 1200000 bytes failed'),
  });
});

test('borrowing a string as bytes inside a loop costs no allocation per borrow', () => {
  const program = `fn distance(a: &str, b: &str) -> usize {
    let (n, m) = (a.len(), b.len());
    let mut d = vec![vec![0usize; m + 1]; n + 1];
    for i in 0..=n { d[i][0] = i; }
    for j in 0..=m { d[0][j] = j; }
    for i in 1..=n {
        for j in 1..=m {
            let cost = if a.as_bytes()[i - 1] == b.as_bytes()[j - 1] { 0 } else { 1 };
            d[i][j] = (d[i - 1][j] + 1).min(d[i][j - 1] + 1).min(d[i - 1][j - 1] + cost);
        }
    }
    d[n][m]
}
fn main() { println!("{}", distance(&"kitten".repeat(17), &"sitting".repeat(15))); }
`;
  expect(executeProgram('rust', program)).toMatchObject({ kind: 'executed', stdout: '55\n' });
});

test.each([
  ['a type parameter', 'struct Point<T> { x: i32, y: i32 }', '型引数 T を、どのフィールドの型でも使っていません。'],
  ['an enum type parameter', 'enum Answer<T> { Yes, No }', '型引数 T を、どのフィールドの型でも使っていません。'],
  ['a lifetime', "struct Holder<'a> { x: i32 }", "ライフタイム 'a を、どのフィールドの型でも使っていません。"],
  [
    'a type parameter only its recursion passes on',
    'struct Node<T> { next: Option<Box<Node<T>>> }',
    '型引数 T を、ほかの型に型引数として渡しているだけで、値を持つフィールドの型では使っていません。',
  ],
  [
    'a lifetime only its recursion passes on',
    "struct Node<'a> { next: Option<Box<Node<'a>>> }",
    "ライフタイム 'a を、どのフィールドの型でも使っていません。",
  ],
])('a struct or enum leaving %s unused is rejected', (_name, items, message) => {
  expect(executeProgram('rust', rustMain('', items))).toMatchObject({
    kind: 'compileError',
    diagnostics: [{ message }],
  });
});

test.each([
  ['a let annotation', 'let a: Vec = vec![1, 2];'],
  ['empty angle brackets', 'let c: Vec<> = (0..3).collect();'],
  ['a turbofish', 'let c = (0..3).collect::<Vec>();'],
  ['a closure parameter', 'let f = |v: Vec| v.len();'],
])('a generic type written without its type arguments in %s is rejected', (_name, body) => {
  expect(executeProgram('rust', rustMain(body))).toMatchObject({
    kind: 'compileError',
    diagnostics: [{ message: 'Vec には型引数を 1 個書いてください（Vec<T>）。' }],
  });
});

test('expression paths of generic types infer their type arguments', () => {
  const program = rustMain(
    `
    let mut v = Vec::new();
    v.push(1);
    let p = Point { x: 1.5, y: 2.5 };
    let w = Wrap(3);
    let Wrap(inner) = w;
    println!("{v:?} {} {inner} {}", p.x + p.y, X);`,
    `struct Point<T> { x: T, y: T }
struct Wrap<T>(T);
const X: i32 = Point { x: 1, y: 2 }.y;`
  );
  expect(executeProgram('rust', program)).toMatchObject({ kind: 'executed', stdout: '[1] 4 3 2\n' });
});

test.each([
  ['a captured turtle', 'let t = Turtle::new(1, 1);', 'drop(t);', ''],
  [
    'a captured field',
    'let p = Pair { a: Turtle::new(1, 1), b: 2 };',
    'drop(p.a);',
    'struct Pair { a: Turtle, b: i32 }',
  ],
])('%s that a closure moves out disappears from the board', (_name, setup, moved, items) => {
  const program = rustMain(
    `
    let observer = Turtle::new(1, 0);
    ${setup}
    let f = move || {
        ${moved}
        println!("{}", observer.can_move_forward());
    };
    f();`,
    items
  );
  expect(executeProgram('rust', program)).toMatchObject({ kind: 'executed', stdout: 'true\n' });
});

test.each([
  ['a consuming method', 'let x = Box::new(Owner(Turtle::new(1, 1)));', 'x.consume();'],
  ['unwrap', 'let x = Box::new(Some(Turtle::new(1, 1)));', 'drop(x.unwrap());'],
])('a boxed turtle that %s takes by value disappears from the board', (_name, setup, call) => {
  const program = rustMain(
    `
    let observer = Turtle::new(1, 0);
    ${setup}
    ${call}
    println!("{}", observer.can_move_forward());`,
    'struct Owner(Turtle);\nimpl Owner { fn consume(self) { drop(self); } }'
  );
  expect(executeProgram('rust', program)).toMatchObject({ kind: 'executed', stdout: 'true\n' });
});

test.each([
  ['Option::map', 'let item = Some(Turtle::new(1, 1));', 'item.map', 'Some(true)'],
  ['Result::map', 'let item: Result<Turtle, ()> = Ok(Turtle::new(1, 1));', 'item.map', 'Ok(true)'],
  ['Result::map_err', 'let item: Result<(), Turtle> = Err(Turtle::new(1, 1));', 'item.map_err', 'Err(true)'],
  ['array map', 'let item = [Turtle::new(1, 1)];', 'item.map', '[true]'],
])('a turtle that the callback of %s drops disappears from the board', (_name, setup, method, printed) => {
  const program = rustMain(`
    let observer = Turtle::new(1, 0);
    ${setup}
    let result = ${method}(|t| {
        drop(t);
        observer.can_move_forward()
    });
    println!("{:?}", result);`);
  expect(executeProgram('rust', program)).toMatchObject({ kind: 'executed', stdout: `${printed}\n` });
});

test('a turtle in a temporary borrowed as a mutable trait object stays on the board while the borrow lives', () => {
  const program = rustMain(
    `
    let shape: &mut dyn Shape = &mut S(Turtle::new(1, 1));
    let observer = Turtle::new(1, 0);
    println!("{} {}", observer.can_move_forward(), shape.check());`,
    `trait Shape { fn check(&self) -> bool; }
struct S(Turtle);
impl Shape for S { fn check(&self) -> bool { self.0.can_move_forward() } }`
  );
  expect(executeProgram('rust', program)).toMatchObject({ kind: 'executed', stdout: 'false true\n' });
});

test('a turtle in a temporary boxed trait object stays on the board through its mutable method', () => {
  const program = rustMain(
    `
    let observer = Turtle::new(1, 0);
    println!("{}", make().check(&observer));
    println!("{}", observer.can_move_forward());`,
    `trait Shape { fn check(&mut self, o: &Turtle) -> bool; }
struct S(Turtle);
impl Shape for S { fn check(&mut self, o: &Turtle) -> bool { o.can_move_forward() } }
fn make() -> Box<dyn Shape> { Box::new(S(Turtle::new(1, 1))) }`
  );
  expect(executeProgram('rust', program)).toMatchObject({ kind: 'executed', stdout: 'false\ntrue\n' });
});

test.each([
  ['a local', 'S(Turtle::new(1, 1))', '&owner'],
  ['a vector element', 'vec![S(Turtle::new(1, 1))]', '&owner[0]'],
])(
  'a turtle in %s that a trait-object borrow refers to disappears when its owner is dropped',
  (_name, owner, borrow) => {
    const program = rustMain(
      `
    let observer = Turtle::new(1, 0);
    let owner = ${owner};
    let shape: &dyn Shape = ${borrow};
    println!("{} {}", observer.can_move_forward(), shape.check());
    drop(owner);
    println!("{}", observer.can_move_forward());`,
      `trait Shape { fn check(&self) -> bool; }
struct S(Turtle);
impl Shape for S { fn check(&self) -> bool { self.0.can_move_forward() } }`
    );
    expect(executeProgram('rust', program)).toMatchObject({ kind: 'executed', stdout: 'false true\ntrue\n' });
  }
);

test('a boxed trait object reborrowed as a mutable trait object releases its owner after the last use', () => {
  const program = rustMain(
    `
    let mut v: Vec<Box<dyn Shape>> = vec![Box::new(Sq(1.0))];
    pick(&mut v).grow();
    let first: &mut dyn Shape = v[0].as_mut();
    first.grow();
    println!("{}", v[0].area());`,
    `trait Shape { fn area(&self) -> f64; fn grow(&mut self); }
struct Sq(f64);
impl Shape for Sq { fn area(&self) -> f64 { self.0 * self.0 } fn grow(&mut self) { self.0 += 1.0; } }
fn pick(v: &mut Vec<Box<dyn Shape>>) -> &mut dyn Shape { &mut *v[0] }`
  );
  expect(executeProgram('rust', program)).toMatchObject({ kind: 'executed', stdout: '9\n' });
});

test.each([
  [
    'a trait derived twice in one attribute',
    '#[derive(Debug, Debug)] struct P { x: i32 }',
    'Debug を2回 derive しています。',
  ],
  [
    'a trait derived in two attributes',
    '#[derive(Clone)]\n#[derive(Clone)]\nenum E { A }',
    'Clone を2回 derive しています。',
  ],
  [
    'a negative pattern below the type minimum',
    'fn f(x: i8) -> bool { match x { -129 => true, _ => false } }',
    'リテラル -129 は i8 の範囲（-128〜127）を超えています。',
  ],
])('%s is rejected', (_name, items, message) => {
  expect(executeProgram('rust', rustMain('', items))).toMatchObject({
    kind: 'compileError',
    diagnostics: [{ message }],
  });
});

test('inclusive ranges have their real size, so a vector of them sorts', () => {
  const program = rustMain(`
    let mut ranges = vec![4..=5, 1..=2];
    ranges.sort_by_key(|r| *r.start());
    println!("{:?} {}", ranges, std::mem::size_of::<std::ops::RangeInclusive<i32>>());`);
  expect(executeProgram('rust', program)).toMatchObject({ kind: 'executed', stdout: '[1..=2, 4..=5] 12\n' });
});

test('a tree of calls whose bodies are only calls stops at the run limits', () => {
  const levels = Array.from(
    { length: 20 },
    (_, index) => `fn f${index + 1}(t: i32) -> i32 { f${index}(f${index}(t)) }`
  );
  const program = rustMain('    println!("{}", f20(1));', ['fn f0(t: i32) -> i32 { t }', ...levels].join('\n'));
  expect(executeProgram('rust', program)).toMatchObject({ kind: 'limitExceeded' });
});

test('a reference that extend adds to a collection keeps its owner borrowed while the collection is used', () => {
  const program = rustMain(`
    let s = String::from("hello");
    let mut v: Vec<&String> = Vec::new();
    v.extend([&s]);
    drop(s);
    println!("{:?}", v);`);
  expect(executeProgram('rust', program)).toMatchObject({
    kind: 'compileError',
    diagnostics: [{ row: 5, message: 's は 5 行目で借りられていて、その参照がまだ使われるので、ムーブできません。' }],
  });
});

test('an error that ? returns as it is may not borrow a local', () => {
  const dangling = rustMain(
    '    println!("{:?}", fail());',
    `fn fail() -> Result<(), &'static str> {
    let text = String::from("bad");
    Err(text.as_str())?;
    Ok(())
}`
  );
  expect(executeProgram('rust', dangling)).toMatchObject({
    kind: 'compileError',
    diagnostics: [
      {
        message:
          'text は 5 行目でスコープの外に出てなくなりますが、3 行目で借りた参照は、それより長く使われるもの（スレッドに渡すクロージャや関数の戻り値など）に渡されています。',
      },
    ],
  });

  const converted = rustMain(
    '    println!("{}", fail().unwrap_err());',
    `fn fail() -> Result<(), Box<dyn std::error::Error>> {
    let text = String::from("bad");
    Err(text.as_str())?;
    Ok(())
}`
  );
  expect(executeProgram('rust', converted)).toMatchObject({ kind: 'executed', stdout: 'bad\n' });
});

test.each([
  ['an iterator over', 'items.iter()'],
  ['a borrow of', '&items'],
])('extend with %s a short-lived array copies its references out', (_name, source) => {
  const program = rustMain(`
    let s = String::from("hello");
    let mut v: Vec<&str> = Vec::new();
    {
        let items = vec![s.as_str()];
        v.extend(${source});
    }
    println!("{:?}", v);`);
  expect(executeProgram('rust', program)).toMatchObject({ kind: 'executed', stdout: '["hello"]\n' });
});

test('converting a value into its own type keeps it', () => {
  const program = rustMain(
    `
    let some: Option<i32> = Some(7).into();
    let none: Option<i32> = None::<i32>.into();
    let map: HashMap<i32, i32> = HashMap::from([(1, 2)]).into();
    let set = BTreeSet::from(BTreeSet::from([2, 1]));
    println!("{:?} {:?} {:?} {:?}", some, none, map, set);`,
    'use std::collections::{BTreeSet, HashMap};'
  );
  expect(executeProgram('rust', program)).toMatchObject({ kind: 'executed', stdout: 'Some(7) None {1: 2} {1, 2}\n' });
});

test('a map extends from the borrowed pairs of another map of Copy keys and values', () => {
  const program = rustMain(
    `
    let input = BTreeMap::from([(1, 10), (2, 20)]);
    let mut merged = BTreeMap::new();
    merged.insert(3, 30);
    merged.extend(input.iter());
    merged.extend(&input);
    println!("{:?} {}", merged, input.len());`,
    'use std::collections::BTreeMap;'
  );
  expect(executeProgram('rust', program)).toMatchObject({ kind: 'executed', stdout: '{1: 10, 2: 20, 3: 30} 2\n' });
});

test('? turns an io::Error from writing to standard output into a boxed error', () => {
  const program = rustMain(
    `    writeln!(io::stdout(), "hello")?;
    Ok(())`,
    'use std::io::{self, Write};'
  ).replace('fn main() {', 'fn main() -> Result<(), Box<dyn std::error::Error>> {');
  expect(executeProgram('rust', program)).toMatchObject({ kind: 'executed', stdout: 'hello\n' });
});

test.each([
  ['an iterator over', 'input.iter()'],
  ['a borrow of', '&input'],
])('a map extends from %s a short-lived map of references to a living String', (_name, source) => {
  const program = rustMain(
    `
    let s = String::from("hello");
    let mut result: BTreeMap<i32, &str> = BTreeMap::new();
    {
        let input = BTreeMap::from([(1, s.as_str())]);
        result.extend(${source});
    }
    println!("{:?}", result);`,
    'use std::collections::BTreeMap;'
  );
  expect(executeProgram('rust', program)).toMatchObject({ kind: 'executed', stdout: '{1: "hello"}\n' });
});

test('a vector of pairs does not extend from the borrowed pairs of a map', () => {
  const program = rustMain(
    `
    let map = BTreeMap::from([(1, 10)]);
    let mut pairs: Vec<(i32, i32)> = Vec::new();
    pairs.extend(map.iter());`,
    'use std::collections::BTreeMap;'
  );
  expect(executeProgram('rust', program)).toMatchObject({ kind: 'compileError' });
});

test('an integer literal writes its base prefix in lowercase', () => {
  expect(executeProgram('rust', rustMain('    println!("{}", 0XFF);'))).toMatchObject({
    kind: 'compileError',
    diagnostics: [{ message: '整数の書き方（0XFF）に誤りがあります。' }],
  });
  expect(executeProgram('rust', rustMain('    println!("{} {}", 0xFF, 0b101);'))).toMatchObject({
    kind: 'executed',
    stdout: '255 5\n',
  });
});

test('a range with a parenthesized end is the body of a closure, return, and break', () => {
  const program = rustMain(
    `
    let n = 4;
    let ranges: Vec<i32> = (0..n).flat_map(|i| 0..(n - i)).collect();
    let r = loop { break 0..(n + 1); };
    println!("{:?} {:?} {:?}", ranges, r, up_to(2));`,
    'fn up_to(n: i32) -> std::ops::Range<i32> { return 0..(n + 1); }'
  );
  expect(executeProgram('rust', program)).toMatchObject({
    kind: 'executed',
    stdout: '[0, 1, 2, 3, 0, 1, 2, 0, 1, 0] 0..5 0..3\n',
  });
});

test('numbers do not sum mutable references to them', () => {
  const program = rustMain(`
    let mut numbers = vec![1, 2, 3];
    let total: i32 = numbers.iter_mut().sum();
    println!("{total}");`);
  expect(executeProgram('rust', program)).toMatchObject({
    kind: 'compileError',
    diagnostics: [{ message: 'i32 にトレイト Sum<&mut {integer}> が実装されていません。' }],
  });
});

test('a String is not built from mutable references to characters', () => {
  const program = rustMain(`
    let mut letters = vec!['a', 'b'];
    let text: String = letters.iter_mut().collect();
    println!("{text}");`);
  expect(executeProgram('rust', program)).toMatchObject({
    kind: 'compileError',
    diagnostics: [{ message: 'String にトレイト FromIterator<&mut char> が実装されていません。' }],
  });
});

test('String::from takes a String only by shared reference', () => {
  const program = rustMain(`
    let mut source = String::from("hi");
    let copy = String::from(&mut source);
    println!("{copy}");`);
  expect(executeProgram('rust', program)).toMatchObject({
    kind: 'compileError',
    diagnostics: [{ message: 'String にトレイト From<&mut String> が実装されていません。' }],
  });
});

test('a mutable string reference is not a search pattern', () => {
  const program = rustMain(`
    let mut part = String::from("el");
    println!("{}", "hello".contains(&mut part));`);
  expect(executeProgram('rust', program)).toMatchObject({
    kind: 'compileError',
    diagnostics: [{ message: '&mut String にトレイト Pattern が実装されていません。' }],
  });
});

test('a large hash set checks its disjointness from an empty one cheaply', () => {
  const program = rustMain(
    `
    let keys: HashSet<i32> = (0..1000).collect();
    let empty: HashSet<i32> = HashSet::new();
    let mut count = 0;
    for _ in 0..1000 {
        if keys.is_disjoint(&empty) { count += 1; }
    }
    println!("{count}");`,
    'use std::collections::HashSet;'
  );
  expect(executeProgram('rust', program)).toMatchObject({ kind: 'executed', stdout: '1000\n' });
});

test('successor queries through BTreeSet ranges read only the entries they take', () => {
  const program = rustMain(
    `
    let keys: BTreeSet<i32> = (0..2000).collect();
    let mut total = 0;
    for query in 0..2000 {
        if let Some(next) = keys.range(query..).next() { total += next; }
    }
    println!("{total}");`,
    'use std::collections::BTreeSet;'
  );
  expect(executeProgram('rust', program)).toMatchObject({ kind: 'executed', stdout: '1999000\n' });
});

test.each(['', '.clone()'])(
  'a range%s over a temporary map keeps its turtles on the board through the loop',
  (adapter) => {
    const program = rustMain(
      `
    let mut observer = Turtle::new(0, 0);
    observer.turn_right();
    for (key, _turtle) in make().range(..)${adapter} {
        println!("{} {}", key, observer.can_move_forward());
    }
    println!("{}", observer.can_move_forward());`,
      `use std::collections::BTreeMap;
fn make() -> BTreeMap<i32, Turtle> {
    let mut m = BTreeMap::new();
    m.insert(1, Turtle::new(1, 0));
    m.insert(2, Turtle::new(5, 5));
    m
}`
    );
    expect(executeProgram('rust', program)).toMatchObject({ kind: 'executed', stdout: '1 false\n2 false\ntrue\n' });
  }
);

test('borrowing a string as bytes through AsRef costs no allocation per borrow', () => {
  const program = rustMain(
    `
    let s = "a".repeat(1000);
    let mut count = 0;
    for _ in 0..1200 {
        if first(&s) == 97 { count += 1; }
    }
    println!("{count}");`,
    'fn first<T: AsRef<[u8]>>(x: &T) -> u8 { x.as_ref()[0] }'
  );
  expect(executeProgram('rust', program)).toMatchObject({ kind: 'executed', stdout: '1200\n' });
});

test('a mutable reference stays usable after a method that takes it by value', () => {
  const program = rustMain(`
    let mut v = vec![1, 2];
    let a = &mut v;
    for x in a.into_iter() { *x += 1; }
    a.push(3);
    println!("{:?}", a);`);
  expect(executeProgram('rust', program)).toMatchObject({ kind: 'executed', stdout: '[2, 3, 3]\n' });
});

test('a closure reborrowing a captured mutable reference for a by-value method can be called again', () => {
  const program = rustMain(`
    let mut v = vec![1, 2];
    let a = &mut v;
    let mut f = || { for x in a.into_iter() { *x += 1; } };
    f();
    f();
    println!("{:?}", v);`);
  expect(executeProgram('rust', program)).toMatchObject({ kind: 'executed', stdout: '[3, 4]\n' });
});

test('by-value iterator methods run on a borrowed iterator and advance it', () => {
  const program = rustMain(
    `
    let v = vec![1, 2, 3, 4];
    let mut it = v.iter();
    let head = first_two(&mut it);
    let mut letters = "ab cd".chars();
    let word = first_word(&mut letters);
    println!("{} {:?} {} {:?}", head, it.collect::<Vec<_>>(), word, letters.collect::<String>());`,
    `fn first_two(it: &mut std::slice::Iter<i32>) -> i32 { it.take(2).sum() }
fn first_word(it: &mut std::str::Chars) -> String { it.take_while(|c| *c != ' ').collect() }`
  );
  expect(executeProgram('rust', program)).toMatchObject({ kind: 'executed', stdout: '3 [3, 4] ab "cd"\n' });
});

test('an adapter of a borrowed iterator holds its mutable reborrow', () => {
  const reused = rustMain(`
    let mut it = 1..4;
    let a = &mut it;
    let mut f = || a.take(1).sum::<i32>();
    println!("{} {}", f(), f());
    println!("{:?}", a.next());`);
  expect(executeProgram('rust', reused)).toMatchObject({ kind: 'executed', stdout: '1 2\nSome(3)\n' });
  const overlapping = rustMain(`
    let mut it = 1..4;
    let a = &mut it;
    let mut b = a.take(2);
    println!("{:?}", a.next());
    println!("{:?}", b.next());`);
  expect(executeProgram('rust', overlapping)).toMatchObject({ kind: 'compileError' });
});

test('the items a reborrowed iterator yields do not keep the iterator borrowed', () => {
  const program = rustMain(`
    let v = vec![1, 3, 2];
    let mut it = v.iter();
    let r = &mut it;
    let first: Vec<&i32> = r.take(1).collect();
    let rest: Vec<&i32> = it.collect();
    let mut words = "a b c".split_whitespace();
    let w = &mut words;
    let biggest = w.max();
    println!("{:?} {:?} {:?} {:?}", first, rest, biggest, words.next());`);
  expect(executeProgram('rust', program)).toMatchObject({
    kind: 'executed',
    stdout: '[1] [3, 2] Some("c") None\n',
  });
});

// The expected text is what rustc 1.99.1 (edition 2024) prints for the same program.
test('primitive arithmetic selects the right operand from a closure call', () => {
  const source = `use std::ops::Add;
struct A;
struct B;
impl Add<A> for i32 { type Output = i32; fn add(self, _: A) -> i32 { 10 } }
impl Add<B> for i32 { type Output = i32; fn add(self, _: B) -> i32 { 20 } }
fn main() {
    let custom = |x| 1i32 + x;
    let numeric = |x| 1i32 + x;
    println!("{} {}", custom(B), numeric(2));
}`;
  expect(executeProgram('rust', source)).toMatchObject({ kind: 'executed', stdout: '20 3\n' });
});

test('operators call the impls of the operator traits, also through generic bounds', () => {
  const program = `use std::ops::{Add, AddAssign, Index, IndexMut, Mul, Neg};
#[derive(Debug, Clone, Copy)]
struct P { x: i32, y: i32 }
impl Add for P { type Output = P; fn add(self, o: P) -> P { P { x: self.x + o.x, y: self.y + o.y } } }
impl Mul<P> for i32 { type Output = P; fn mul(self, p: P) -> P { P { x: self * p.x, y: self * p.y } } }
impl Neg for P { type Output = P; fn neg(self) -> P { P { x: -self.x, y: -self.y } } }
impl AddAssign for P { fn add_assign(&mut self, o: P) { self.x += o.x; self.y += o.y; } }
struct Grid { cells: Vec<i32>, w: usize }
impl Index<(usize, usize)> for Grid { type Output = i32; fn index(&self, (r, c): (usize, usize)) -> &i32 { &self.cells[r * self.w + c] } }
impl IndexMut<(usize, usize)> for Grid { fn index_mut(&mut self, (r, c): (usize, usize)) -> &mut i32 { &mut self.cells[r * self.w + c] } }
fn total<T: Add<Output = T> + Copy>(items: &[T], zero: T) -> T { let mut acc = zero; for &i in items { acc = acc + i; } acc }
fn multiply_add<T: Mul<Output = T> + Add<Output = T>>(a: T, b: T, c: T) -> T { a + b * c }
fn plus_square<T>(a: T, b: T) -> T where T: Mul<Output=T> + Copy, for<'x> T: Add<&'x T,Output=T> { a + &(b*b) }
fn twice<T>(x: T) -> T::Output where T: Add + Copy { x + x }
fn main() {
    println!("{} {}", multiply_add(2, 3, 4), plus_square(2, 3));
    let mut a = P { x: 1, y: 2 };
    a += P { x: 1, y: 1 };
    let mut g = Grid { cells: vec![0; 4], w: 2 };
    g[(1, 0)] = 7;
    g[(1, 0)] += 1;
    println!("{:?} {:?} {:?} {} {:?}", a + a, 2 * a, -a, g[(1, 0)], g.cells);
    println!("{:?} {} {:?} {}", total(&[a, a], P { x: 0, y: 0 }), total(&[1, 2], 0), twice(a), twice(2.5));
}`;
  expect(executeProgram('rust', program)).toMatchObject({
    kind: 'executed',
    stdout:
      '14 11\nP { x: 4, y: 6 } P { x: 4, y: 6 } P { x: -2, y: -3 } 8 [0, 0, 8, 0]\nP { x: 4, y: 6 } 3 P { x: 4, y: 6 } 5\n',
  });
});

// The expected text is what rustc 1.99.1 (edition 2024) prints for the same program.
test("a program's own Iterator impl gets the adapters, for loops, and bounds of iterators", () => {
  const program = `struct Counter { count: u32 }
impl Iterator for Counter {
    type Item = u32;
    fn next(&mut self) -> Option<Self::Item> {
        if self.count < 5 { self.count += 1; Some(self.count) } else { None }
    }
}
fn first_two<I: Iterator>(mut it: I) -> (Option<I::Item>, Option<I::Item>) { (it.next(), it.next()) }
fn main() {
    let sum: u32 = Counter { count: 0 }.zip(Counter { count: 0 }.skip(1)).map(|(a, b)| a * b).filter(|x| x % 3 == 0).sum();
    let mut c = Counter { count: 0 };
    let firsts: Vec<u32> = c.by_ref().take(2).collect();
    for n in &mut c { print!("{n} "); }
    println!("{sum} {:?} {:?}", firsts, first_two(Counter { count: 3 }));
}`;
  expect(executeProgram('rust', program)).toMatchObject({
    kind: 'executed',
    stdout: '3 4 5 18 [1, 2] (Some(4), Some(5))\n',
  });
});

// The expected text is what rustc 1.99.1 (edition 2024) prints for the same program.
test('only iterable ranges can use by_ref', () => {
  const valid = rustMain('let mut range = 1..4; println!("{:?} {:?}", range.by_ref().next(), range.next());');
  expect(executeProgram('rust', valid)).toMatchObject({ kind: 'executed', stdout: 'Some(1) Some(2)\n' });

  for (const interval of ['0.0..1.0', '0.0..=1.0', '0.0..']) {
    const program = rustMain(`let mut range = ${interval}; let _ = range.by_ref();`);
    expect(executeProgram('rust', program)).toMatchObject({ kind: 'compileError' });
  }
});

test('macro_rules! macros expand to expressions, statements, and items, with repetitions and recursion', () => {
  const program = `macro_rules! square { ($x:expr) => { $x * $x }; }
macro_rules! my_vec { () => { Vec::new() }; ($($x:expr),+ $(,)?) => {{ let mut v = Vec::new(); $( v.push($x); )+ v }}; }
macro_rules! point { ($name:ident, $x:expr, $y:expr) => { let $name = ($x, $y); }; }
macro_rules! make_struct { ($name:ident { $($field:ident : $ty:ty),* }) => { #[derive(Debug)] struct $name { $($field: $ty),* } }; }
make_struct!(Person { name: String, age: u32 });
macro_rules! count { () => { 0usize }; ($head:tt $($tail:tt)*) => { 1usize + count!($($tail)*) }; }
fn main() {
    let v: Vec<i32> = my_vec![1, 2, 3,];
    point!(p, 3, 4);
    println!("{} {:?} {:?} {:?} {}", square!(1 + 2), v, p, Person { name: String::from("Ann"), age: 30 }, count!(a b c));
}`;
  expect(executeProgram('rust', program)).toMatchObject({
    kind: 'executed',
    stdout: '9 [1, 2, 3] (3, 4) Person { name: "Ann", age: 30 } 3\n',
  });
});

// The expected text is what rustc 1.99.1 (edition 2024) prints for the same program.
test("a rule's format message names the rule's variables past generic and closure commas, and panics at the invocation", () => {
  const program = `use std::collections::HashMap;
macro_rules! check {
    ($s:expr) => {{
        let n = $s;
        let add = |a: usize, b: usize| a + b;
        assert!(add(0, 0) == n || HashMap::<String, i32>::new().len() + 2 == n, "len {n}");
        println!("{}", HashMap::<String, Vec<i32>>::new().len() + n);
        assert_eq!(HashMap::<String, i32>::new().len(), n, "len {n}");
    }};
}
fn main() {
    let n = 7usize;
    check!(0usize);
    println!("{n}");
    check!(2usize);
}`;
  expect(executeProgram('rust', program)).toMatchObject({
    kind: 'executed',
    stdout: '0\n7\n2\n',
    uncaughtException: expect.stringContaining(
      'panicked at src/main.rs:15:5:\nassertion `left == right` failed: len 2\n  left: 0\n right: 2'
    ),
  });
});

test.each([
  ['show(k)', '2'],
  ['k.is_positive() && k.pow(2) == 1', '2'],
  ['{ let r = k as &i32; *r > 0 }', '2'],
  ['{ let y = k as &mut i32; *y = 5; true }', 'compileError'],
  ['{ let p = k as *mut i32; unsafe { *p = 7 }; true }', 'compileError'],
  ['{ let y: &i32 = k; *y > 0 }', '2'],
  ['{ let c = || show(k); c() }', '2'],
  ['{ let _j = id(k); true }', 'E0507'],
  ['{ let _j = k; true }', 'E0507'],
  ['{ let _j = k; return; }', 'E0507'],
  ['{ *k = 5; true }', 'compileError'],
  ['bump(k)', 'compileError'],
  ['{ let mut c = || *k = 3; c(); true }', 'compileError'],
])('a match guard reads its ref mut binding, reborrowing it as & but not moving or writing it: %s', (guard, result) => {
  const program = `fn show(x: &i32) -> bool { *x > 0 }
fn bump(x: &mut i32) -> bool { *x += 1; true }
fn id<T>(t: T) -> T { t }
fn main() { let mut o = Some(1i32); match o { Some(ref mut k) if ${guard} => { *k += 1; println!("{}", k) } _ => {} } }`;
  const execution = executeProgram('rust', program);
  if (result === 'compileError') expect(execution.kind).toBe('compileError');
  else if (result === 'E0507') {
    expect(execution).toMatchObject({
      kind: 'compileError',
      diagnostics: [expect.objectContaining({ message: expect.stringContaining(result) })],
    });
  } else expect(execution).toMatchObject({ kind: 'executed', stdout: `${result}\n` });
});

test.each([
  [
    'an input its bound leaves out changes while the result lives',
    `struct St { v: Vec<String> }
impl St { fn items(&self, _sep: &str) -> impl Iterator<Item = &String> + '_ { self.v.iter() } }
fn main() { let st = St { v: vec![String::from("a")] }; let mut sep = String::from("-"); let it = st.items(&sep); sep.push('!'); println!("{} {}", it.count(), sep); }`,
    '1 -!',
  ],
  [
    'the input its bound names changes while the result lives',
    `fn scaled<'a>(v: &'a [i32], _label: &str) -> impl Iterator<Item = i32> + 'a { v.iter().map(|x| x * 2) }
fn main() { let mut data = vec![1, 2, 3]; let it = scaled(&data, "x"); data.push(4); println!("{}", it.sum::<i32>()); }`,
    undefined,
  ],
  [
    'the input its Item names changes while the result lives',
    `fn f<'a, 'b: 'a>(v: &'a [i32], w: &'b [i32]) -> impl Iterator<Item = &'b i32> + 'a { let _ = v; w.iter() }
fn main() { let v = vec![1]; let mut w = vec![2, 3]; let it = f(&v, &w); w.push(4); for x in it { println!("{x}"); } }`,
    undefined,
  ],
  [
    'a closure parameter lifetime without a declared bound goes first',
    `fn counter<'a, 'b>(base: &'a i32, _label: &'b str) -> impl Fn(&'b str) -> usize + 'a { let n = *base as usize; move |s: &str| s.len() + n }
fn main() { let base = 3; let f; { let label = String::from("x"); f = counter(&base, &label); } println!("{}", f("abc")); }`,
    '6',
  ],
  [
    'a closure parameter lifetime declared to outlive the bound goes first',
    `fn counter<'a, 'b: 'a>(base: &'a i32, _label: &'b str) -> impl Fn(&'b str) -> usize + 'a { let n = *base as usize; move |s: &str| s.len() + n }
fn main() { let base = 3; let f; { let label = String::from("x"); f = counter(&base, &label); } println!("{}", f("abc")); }`,
    undefined,
  ],
  [
    'a closure parameter lifetime its impl declares to outlive the bound goes first',
    `struct Holder<'a, 'b: 'a> { data: &'a i32, tag: &'b str }
impl<'a, 'b: 'a> Holder<'a, 'b> { fn pick(&self) -> impl Fn(&'b str) -> usize + 'a { let d = *self.data as usize; move |t: &str| d + t.len() } }
fn main() { let v = 3; let f; { let t = String::from("x"); let h = Holder { data: &v, tag: &t }; let _ = h.tag; f = h.pick(); } println!("{}", f("ab")); }`,
    undefined,
  ],
  [
    'a closure parameter lifetime its trait declares to outlive the bound goes first',
    `trait Pick<'a, 'b: 'a> { fn data(&self) -> &'a i32; fn pick(&self, tag: &'b str) -> impl Fn(&'b str) -> usize + 'a { let d = *self.data() as usize + tag.len(); move |t: &str| d + t.len() } }
struct Holder<'a> { data: &'a i32 }
impl<'a, 'b: 'a> Pick<'a, 'b> for Holder<'a> { fn data(&self) -> &'a i32 { self.data } }
fn main() { let v = 3; let f; { let t = String::from("x"); let h = Holder { data: &v }; f = h.pick(&t); } println!("{}", f("ab")); }`,
    undefined,
  ],
  [
    "a trait default method relies on its trait's bound",
    `trait Tr<'a, 'b> where 'b: 'a { fn conv(&self, x: &'b str) -> &'a str { x } }
struct H;
impl<'a, 'b: 'a> Tr<'a, 'b> for H {}
fn main() { let s = String::from("hi"); let r = H.conv(&s); println!("{}", r); }`,
    'hi',
  ],
  [
    "an impl leaves out its trait's bound",
    `trait Tr<'a, 'b> where 'b: 'a { fn conv(&self, x: &'b str) -> &'a str { x } }
struct H;
impl<'a, 'b> Tr<'a, 'b> for H {}
fn main() { let s = String::from("hi"); let r = H.conv(&s); println!("{}", r); }`,
    undefined,
  ],
  [
    "an impl elides the lifetimes its trait's bound relates",
    `trait Tr<'a, 'b: 'a> {}
struct H;
impl Tr<'_, '_> for H {}
fn main() { println!("ok"); }`,
    undefined,
  ],
  [
    "an impl leaves out its trait's lifetimes",
    `trait Tr<'a, 'b: 'a> { fn conv(&self, x: &'b str) -> &'a str { x } }
struct H;
impl Tr for H {}
fn main() { let s = String::from("hi"); println!("{}", H.conv(&s)); }`,
    undefined,
  ],
  [
    'a dyn result whose trait names an undeclared lifetime that goes first',
    `fn f<'a, 'b>(_a: &'a i32, _w: &'b i32) -> Box<dyn Fn(&'b i32) -> i32 + 'a> { Box::new(|x: &i32| *x + 1) }
fn main() { let a = 1; let g; { let w = 2; g = f(&a, &w); } println!("{}", g(&3)); }`,
    undefined,
  ],
])('an impl Trait + lifetime result borrows from what it names: %s', (_name, program, stdout) => {
  const execution = executeProgram('rust', program);
  if (stdout === undefined) expect(execution.kind).toBe('compileError');
  else expect(execution).toMatchObject({ kind: 'executed', stdout: `${stdout}\n` });
});

test('vector growth uses overlapping union fields and keeps their niches private', () => {
  const program = rustMain(
    `let mut values = Vec::new();
     values.push(Byte { flag: true });
     let mut optional = Vec::new();
     optional.push(Some(Byte { raw: 0 }));
     println!("{} {}", values.capacity(), optional.capacity());`,
    '#[repr(C)] union Byte { flag: bool, raw: u8 }'
  );
  expect(executeProgram('rust', program)).toMatchObject({ kind: 'executed', stdout: '8 4\n' });
});

test('active Rust alignment and packing hints report unsupported layout at the declaration', () => {
  for (const attr of ['repr(align(/* cache line */ 64))', 'repr(C, packed)', 'cfg_attr(all(), repr(packed(2)))']) {
    expect(executeProgram('rust', rustMain('', `#[${attr}] struct S(u8);`))).toMatchObject({
      kind: 'compileError',
      diagnostics: [expect.objectContaining({ message: expect.stringContaining('この採点環境では使えません') })],
    });
  }
  const program = rustMain(
    'let bits = Bits { signed: -1 }; println!("{} {} {}", Kept(7).0, unsafe { bits.byte }, Tag::Two as u8);',
    `#[repr(align(16))] #[cfg(any())] struct Removed;
     #[cfg_attr(any(), repr(packed))] #[repr(transparent)] struct Kept(u8);
     #[repr(C)] union Bits { signed: i8, byte: u8 }
     #[repr(u8)] enum Tag { Two = 2 }`
  );
  expect(executeProgram('rust', program)).toMatchObject({ kind: 'executed', stdout: '7 255 2\n' });
});

test('repr accepts comments and a trailing comma but requires separators between hints', () => {
  const item = 'enum Tag { Value(u8) }';
  const body = 'let Tag::Value(n) = Tag::Value(7); println!("{n}");';
  expect(executeProgram('rust', rustMain(body, `#[repr(C, /* tag */ u8,)] ${item}`))).toMatchObject({
    kind: 'executed',
    stdout: '7\n',
  });
  for (const hints of ['C u8', 'C,, u8', ', C']) {
    expect(executeProgram('rust', rustMain(body, `#[repr(${hints})] ${item}`))).toMatchObject({
      kind: 'compileError',
      diagnostics: [expect.objectContaining({ message: expect.stringContaining('カンマで区切ってください') })],
    });
  }
  const conflicting = rustMain('', '#[repr(transparent)] #[repr(C)] struct Tag(u8);');
  expect(executeProgram('rust', conflicting)).toMatchObject({
    kind: 'compileError',
    diagnostics: [expect.objectContaining({ message: expect.stringContaining('E0692') })],
  });
});

test('while conditions require labels for jumps that leave the condition', () => {
  for (const pattern of ['', 'let Some(_) = Some(1) && ']) {
    for (const jump of ['break', 'continue']) {
      const program = rustMain(`loop { while ${pattern}{ ${jump}; } {} }`);
      expect(executeProgram('rust', program)).toMatchObject({
        kind: 'compileError',
        diagnostics: [expect.objectContaining({ message: expect.stringContaining('E0590') })],
      });
    }
  }
  const program = rustMain(`let mut attempts = 0;
    'single: while { attempts += 1; if attempts == 1 { continue 'single; } break 'single; } {}
    'chain: while let Some(n) = Some(6) && { loop { break; } print!("{n} "); break 'chain; } {}
    println!("{attempts}");`);
  expect(executeProgram('rust', program)).toMatchObject({ kind: 'executed', stdout: '6 2\n' });
});

test('continuing from a while condition releases its temporary borrow before the next attempt', () => {
  for (const pattern of ['', 'let Some(_) = Some(()) && ']) {
    const program = rustMain(
      `let cell = RefCell::new(0);
      let mut attempts = 0;
      'retry: while ${pattern}*cell.borrow() == {
          attempts += 1;
          if attempts == 1 { continue 'retry; }
          0
      } {
          *cell.borrow_mut() = 1;
          break;
      }
      println!("{} {attempts}", cell.into_inner());`,
      'use std::cell::RefCell;'
    );
    expect(executeProgram('rust', program)).toMatchObject({ kind: 'executed', stdout: '1 2\n' });
  }
});

test('comments spelled like macro fragment markers keep their ordinary Rust meaning', () => {
  const program = rustMain(
    'let n = (/*ty*/ 1); let p = /*path*/ Point { x: n }; println!("{} {}", p.x, stringify!((/*expr*/ 2)));',
    'struct Point { x: i32 }'
  );
  expect(executeProgram('rust', program)).toMatchObject({ kind: 'executed', stdout: '1 (2)\n' });
  const invalid = rustMain(
    'let _ = make!(Point);',
    'struct Point { x: i32 } macro_rules! make { ($p:path) => { $p { x: 1 } }; }'
  );
  expect(executeProgram('rust', invalid)).toMatchObject({
    kind: 'compileError',
    diagnostics: [expect.objectContaining({ message: expect.stringContaining('path 変数') })],
  });
});

test('a ty variable stands in type positions but heads no expression', () => {
  const program = `struct P { x: i32 }
impl P { fn new(x: i32) -> P { P { x } } }
macro_rules! m { ($t:ty) => { fn f(v: $t) -> Vec<$t> { vec![v] } fn h() -> $t { <$t>::new(2) } }; }
m!(P);
fn main() { let y: P = h(); println!("{} {} {}", f(P::new(1)).len(), y.x, stringify!(Vec<P>)); }`;
  expect(executeProgram('rust', program)).toMatchObject({ kind: 'executed', stdout: '1 2 Vec<P>\n' });
  for (const [item, head] of [
    ['struct Q(i32);', '$t(5)'],
    ['struct Q { x: i32 }', '$t { x: 3 }'],
  ]) {
    const call = `${item} macro_rules! k { ($t:ty) => { ${head} }; } fn main() { let _q = k!(Q); }`;
    expect(executeProgram('rust', call).kind).toBe('compileError');
  }
});

test('a locally ambiguous macro repetition reports the competing binding before a fallback', () => {
  for (const matcher of ['$($head:ident)* $tail:ident', '$($head:tt)? $tail:ident', '$($head:ident)+ $tail:tt']) {
    const input = matcher.includes('+') ? 'one two' : 'one';
    const program = rustMain(
      `let _ = choose!(${input});`,
      `macro_rules! choose { (${matcher}) => {1}; ($($t:tt)*) => {2}; }`
    );
    expect(executeProgram('rust', program)).toMatchObject({
      kind: 'compileError',
      diagnostics: [expect.objectContaining({ message: expect.stringContaining('曖昧') })],
    });
  }
  const separate = rustMain(
    'println!("{}", choose!(one two; end));',
    'macro_rules! choose { ($($i:ident)* ; $tail:ident) => {1}; ($($t:tt)*) => {2}; }'
  );
  expect(executeProgram('rust', separate)).toMatchObject({ kind: 'executed', stdout: '1\n' });
});

test('macro boundaries that need a syntax-fragment choice report the supported limit', () => {
  for (const [matcher, input] of [
    ['$($t:tt)* $e:expr', '1 + 2'],
    ['$($i:ident)* $p:path', 'Name'],
    ['$($i:ident)? $p:pat', 'x'],
  ]) {
    const program = rustMain(
      `let _ = choose!(${input});`,
      `macro_rules! choose { (${matcher}) => {1}; ($($t:tt)*) => {2}; }`
    );
    expect(executeProgram('rust', program)).toMatchObject({
      kind: 'compileError',
      diagnostics: [expect.objectContaining({ message: expect.stringContaining('この採点環境では使えません') })],
    });
  }
  const ordinary = rustMain(
    'println!("{} {}", list!(2, 3,), suffix!(a b; 4 + 1));',
    `macro_rules! list { ($($e:expr),* $(,)?) => { 0 $(+ $e)* }; }
     macro_rules! suffix { ($($i:ident)* ; $e:expr) => { $e }; }`
  );
  expect(executeProgram('rust', ordinary)).toMatchObject({ kind: 'executed', stdout: '5 5\n' });
});

test('literal fragment ambiguity is detected for direct and forwarded macro arguments', () => {
  for (const [matcher, invocation] of [
    ['$($a:literal)* $b:literal', 'choose!(7)'],
    ['$($a:literal)? 7', 'choose!(7)'],
    ['$($a:literal)* $b:tt', 'choose!(-2)'],
    ['$($a:literal)* $b:literal', 'forward!(7)'],
  ]) {
    const program = rustMain(
      `let _ = ${invocation};`,
      `macro_rules! choose { (${matcher}) => {1}; ($($t:tt)*) => {2}; }
       macro_rules! forward { ($v:literal) => { choose!($v) }; }`
    );
    expect(executeProgram('rust', program)).toMatchObject({
      kind: 'compileError',
      diagnostics: [expect.objectContaining({ message: expect.stringContaining('曖昧') })],
    });
  }
});

test('a forwarded block competes with a token tree in an optional repetition', () => {
  const program = rustMain(
    'let _ = forward!({ 1 });',
    `macro_rules! choose { ($($a:block)? $b:tt) => { 1 }; ($($fallback:tt)*) => { 2 }; }
     macro_rules! forward { ($b:block) => { choose!($b) }; }`
  );
  expect(executeProgram('rust', program)).toMatchObject({
    kind: 'compileError',
    diagnostics: [expect.objectContaining({ message: expect.stringContaining('曖昧') })],
  });
});

test('matching a forwarded Rust macro fragment preserves its captured syntax', () => {
  const program = `macro_rules! number { (3) => { 0 }; ($n:literal) => { $n }; }
macro_rules! relay { ($n:literal) => { number!($n) }; }
macro_rules! pattern { (Some(_)) => { 0 }; ($p:pat) => { 1 }; }
macro_rules! via_tt { ($whole:tt) => { pattern!($whole) }; }
macro_rules! pass { ($p:pat) => { via_tt!($p) }; }
macro_rules! named { (value) => { 4 }; ($i:ident) => { 0 }; }
macro_rules! name { ($i:ident) => { named!($i) }; }
fn main() { println!("{} {} {} {} {}", number!(3), relay!(3), pattern!(Some(_)), pass!(Some(_)), name!(value)); }`;
  expect(executeProgram('rust', program)).toMatchObject({ kind: 'executed', stdout: '0 3 0 1 4\n' });
});

test('private macro visibility stays an opaque token when forwarded and disappears on an item', () => {
  const program = `macro_rules! shape { (()) => { 0 }; (($x:tt)) => { 1 }; }
macro_rules! pair { ($x:tt $y:tt) => { 2 }; }
macro_rules! relay { ($v:vis $name:ident) => {
    $v fn $name() -> i32 { shape!(($v)) + pair!($v $v) }
}; }
relay!(private);
relay!(pub public);
fn main() { println!("{} {} {}", private(), public(), shape!((/*vis*/))); }`;
  expect(executeProgram('rust', program)).toMatchObject({ kind: 'executed', stdout: '3 3 0\n' });
});

test('a forwarded Rust fragment skips macro arms that it cannot start', () => {
  const program = `macro_rules! choose_pat { ($n:literal) => { 1 }; ($p:pat) => { 2 }; }
macro_rules! choose_lit { ($t:ty) => { 3 }; ($n:literal) => { 4 }; }
macro_rules! patterns { ($p:pat) => { choose_pat!($p) }; }
macro_rules! literals { ($n:literal) => { choose_lit!($n) }; }
fn main() { println!("{} {}", patterns!(Some(_)), literals!(3)); }`;
  expect(executeProgram('rust', program)).toMatchObject({ kind: 'executed', stdout: '2 4\n' });
});

test('reports rule-written bindings in Rust match guards as unavailable', () => {
  const program = `fn start<T>() -> usize { 1 }
macro_rules! read { () => {
    match () {
        _ if let n = for _ in start::<unsafe fn()>().. { break; } && n == () => 1,
        _ => 0,
    }
}; }
fn main() { println!("{}", read!()); }`;
  expect(executeProgram('rust', program)).toMatchObject({
    kind: 'compileError',
    diagnostics: [expect.objectContaining({ message: expect.stringContaining('この採点環境では使えません') })],
  });
});

test('matches! preserves macro binding origins in a nested match guard', () => {
  const unsupported = `macro_rules! read { () => {
    matches!((), () if match () { _ if let n = 1 => n == 1, _ => false })
}; }
fn main() { let n = 2; println!("{}", read!()); }`;
  expect(executeProgram('rust', unsupported)).toMatchObject({
    kind: 'compileError',
    diagnostics: [expect.objectContaining({ message: expect.stringContaining('この採点環境では使えません') })],
  });
  const caller = `macro_rules! read { ($p:pat, $ok:expr) => {
    matches!((), () if { match () { _ if let $p = 1 => $ok, _ => false } })
}; }
fn main() { println!("{}", read!(n, n == 1)); }`;
  expect(executeProgram('rust', caller)).toMatchObject({ kind: 'executed', stdout: 'true\n' });
});

test('matches! rejects match arms and arm attributes in the pattern argument', () => {
  for (const pattern of ['_ if true => (), 0', '#[cfg(any())] _ if true']) {
    expect(executeProgram('rust', rustMain(`println!("{}", matches!(7, ${pattern}));`))).toMatchObject({
      kind: 'compileError',
      diagnostics: [expect.objectContaining({ message: expect.stringContaining('matches! の書き方に誤り') })],
    });
  }
});

test('macro guards accept caller-written bindings, named constants and ordinary guard expressions', () => {
  const program = `const ONE: i32 = 1;
macro_rules! read { ($p:pat, $result:expr) => {
    match Some(2) {
        Some(n) if let Some($p) = Some(n) && n == 2 => $result,
        _ => 0,
    }
}; }
macro_rules! check { ($v:expr) => {
    match $v { Some(x) if let ONE = x => 4, Some(x) if x > 1 => x, _ => 0 }
}; }
fn main() { println!("{} {} {}", read!(v, v), check!(Some(1)), check!(Some(3))); }`;
  expect(executeProgram('rust', program)).toMatchObject({ kind: 'executed', stdout: '2 4 3\n' });
});

test('keeps macro closure parameters after nested generic types separate from caller variables', () => {
  const program = `macro_rules! add {
    ($value:expr) => {{
        let f = |_: Vec<Vec<i32>>, x: i32| x + $value;
        f(Vec::new(), 2)
    }};
}
fn main() { let x = 10; println!("{}", add!(x)); }`;
  expect(executeProgram('rust', program)).toMatchObject({ kind: 'executed', stdout: '12\n' });
});

test('rule-introduced raw and uppercase locals leave caller arguments and constant patterns intact', () => {
  const program = `macro_rules! add { ($e:expr) => {{ let r#type = 2; $e + r#type }}; }
macro_rules! named { ($e:expr) => {{ let r#value = 2; $e + value }}; }
macro_rules! upper { ($e:expr) => {{ let UPPER = 2; $e + UPPER }}; }
const NUMBER: i32 = 8;
macro_rules! constants { ($e:expr) => {{ match $e { Some(NUMBER) => NUMBER, None => 0, Some(x) => x } }}; }
fn main() {
    let r#type = 1;
    let value = 3;
    let UPPER = 4;
    println!("{} {} {} {} {}", add!(r#type), named!(value), upper!(UPPER), constants!(Some(7)), constants!(None));
}`;
  expect(executeProgram('rust', program)).toMatchObject({ kind: 'executed', stdout: '3 5 6 7 0\n' });
});

test('macro expression fragments keep generic commas inside qualified paths', () => {
  const program = `use std::collections::HashMap;
macro_rules! pair { ($a:expr, $b:expr) => { ($a, $b) }; }
fn main() {
    let (n, yes) = pair!(1 + <HashMap<String, i32>>::new().len(), 1 < 2);
    println!("{} {}", n, yes);
}`;
  expect(executeProgram('rust', program)).toMatchObject({ kind: 'executed', stdout: '1 true\n' });
});

test('a macro expression fragment accepts a qualified path after a labeled break', () => {
  const program = `use std::collections::HashMap;
macro_rules! take { ($e:expr) => { $e } }
fn main() { let m = 'out: { take!(break 'out <HashMap<String, i32>>::new()); }; println!("{}", m.len()); }`;
  expect(executeProgram('rust', program)).toMatchObject({ kind: 'executed', stdout: '0\n' });
});

test('a repeated statement fragment forwards consecutive block statements', () => {
  const program = rustMain(
    'run! { { println!("a"); } if true { println!("b"); } else { } match 1 { _ => println!("c") } }',
    'macro_rules! run { ($($s:stmt)*) => {{ $($s)* }}; }'
  );
  expect(executeProgram('rust', program)).toMatchObject({ kind: 'executed', stdout: 'a\nb\nc\n' });
});

test('a macro transcriber using + requires a nonempty repetition', () => {
  for (const matcher of ['$($n:literal),*', '$($n:literal)?']) {
    const items = `macro_rules! numbers { (${matcher}) => { [$($n),+] }; }`;
    const valid = rustMain('println!("{:?}", numbers!(7));', items);
    expect(executeProgram('rust', valid)).toMatchObject({ kind: 'executed', stdout: '[7]\n' });
    const empty = rustMain('let _: [i32; 0] = numbers!();', items);
    expect(executeProgram('rust', empty)).toMatchObject({
      kind: 'compileError',
      diagnostics: [expect.objectContaining({ message: expect.stringContaining('少なくとも一回必要') })],
    });
  }
});

test('a macro expression fragment can borrow a qualified constructor result mutably', () => {
  const program = `use std::collections::HashMap;
macro_rules! take { ($e:expr) => { $e } }
fn main() { let m = take!(&mut <HashMap<String, i32>>::new()); m.insert("a".into(), 4); println!("{}", m.len()); }`;
  expect(executeProgram('rust', program)).toMatchObject({ kind: 'executed', stdout: '1\n' });
});

test('concat preserves numeric literals and rejects bytes after macro expansion', () => {
  const macro = "macro_rules! byte { () => { b'A' }; }";
  for (const literal of ["b'A'", "-b'A'", 'byte!()', '-byte!()', 'b"A"']) {
    expect(executeProgram('rust', rustMain(`let _ = concat!(${literal});`, macro))).toMatchObject({
      kind: 'compileError',
    });
  }
  const numeric = rustMain(
    `println!("{}", concat!(1u8, -1u8, 1.5f32, - /* offset */ 0.25f64, - // scale
      4f64, -decimal!(), decimal!()));`,
    'macro_rules! decimal { () => { 1.250f32 }; }'
  );
  expect(executeProgram('rust', numeric)).toMatchObject({ kind: 'executed', stdout: '1-11.5-0.25-4-1.2501.250\n' });
});

test('an item fragment includes the semicolon after a braced initializer macro', () => {
  const program = rustMain(
    'println!("{}", MESSAGE);',
    'macro_rules! forward { ($i:item) => { $i }; } forward! { const MESSAGE: &str = concat! { "a", "b" }; }'
  );
  expect(executeProgram('rust', program)).toMatchObject({ kind: 'executed', stdout: 'ab\n' });
});

test('an item fragment includes const argument braces in a function signature', () => {
  const program = rustMain(
    '    let _: Count<2> = marker();',
    `struct Count<const N: usize>;
macro_rules! forward { ($item:item) => { $item }; }
forward! { fn marker() -> Count<{ 2 }> { Count::<2> } }`
  );
  expect(executeProgram('rust', program).kind).toBe('executed');
});

test('an item fragment forwards a qualified macro invocation', () => {
  const program = rustMain(
    '    let _ = S; let _ = Other;',
    `#[macro_export]
macro_rules! make { ($name:ident) => { struct $name; }; }
macro_rules! outer { ($i:item) => { $i }; }
outer! { crate::make! { S } }
outer! { self::make!(Other); }`
  );
  expect(executeProgram('rust', program).kind).toBe('executed');
});

test('cloning a Cell copies its contents without calling their custom Clone', () => {
  const program = rustMain(
    '    let c = std::cell::Cell::new(D(1)); let d = c.clone(); println!("{}", d.get().0);',
    `struct D(i32);
impl Copy for D {}
impl Clone for D { fn clone(&self) -> Self { println!("inner clone"); *self } }`
  );
  expect(executeProgram('rust', program)).toMatchObject({ kind: 'executed', stdout: '1\n' });
});

test('compares Rust typed receivers by the types their imports resolve to', () => {
  const program = `use std::sync::Arc as Rc;
trait State { fn finish(self: std::sync::Arc<Self>); }
struct S;
impl State for S { fn finish(self: Rc<Self>) { println!("finished"); } }
fn main() { Rc::new(S).finish(); }`;
  expect(executeProgram('rust', program)).toMatchObject({ kind: 'executed', stdout: 'finished\n' });
  const mismatch = program.replace('std::sync::Arc as Rc', 'std::rc::Rc');
  expect(executeProgram('rust', mismatch)).toMatchObject({ kind: 'compileError' });
});

test('trait methods accept the receiver lifetime promised to callers', () => {
  const program = `struct S;
type P = std::pin::Pin<&'static mut S>;
trait Task { fn step(self: std::pin::Pin<&mut Self>); }
impl Task for S { fn step(self: P) {} }
fn main() {}`;
  expect(executeProgram('rust', program)).toMatchObject({
    kind: 'compileError',
    diagnostics: [expect.objectContaining({ message: expect.stringContaining('E0308') })],
  });
  const named = `trait Task<'a> { fn step(&'a self); }
struct S;
impl<'b> Task<'b> for S { fn step(&'b self) {} }
fn main() { S.step(); }`;
  expect(executeProgram('rust', named)).toMatchObject({ kind: 'executed' });
});

test('trait methods compare receiver lifetime bounds after renaming method parameters', () => {
  const program = `trait T { fn f<'a>(&'a self); }
struct S; impl T for S { fn f<'b>(&'b self) where 'b: 'static {} }
fn main() {}`;
  expect(executeProgram('rust', program)).toMatchObject({
    kind: 'compileError',
    diagnostics: [expect.objectContaining({ message: expect.stringContaining('E0195') })],
  });
  const bounded = program.replace("fn f<'a>", "fn f<'a: 'static>");
  expect(executeProgram('rust', bounded)).toMatchObject({ kind: 'executed' });
  expect(executeProgram('rust', bounded.replace(" where 'b: 'static", ''))).toMatchObject({
    kind: 'compileError',
    diagnostics: [expect.objectContaining({ message: expect.stringContaining('E0195') })],
  });
});

test('trait matching expands input aliases before classifying a returned lifetime', () => {
  const program = `type Marker<'a> = ();
trait T { fn f<'a>(&self, _: Marker<'a>) -> &'a str; }
struct S;
impl T for S { fn f<'b>(&self, _: ()) -> &'b str { "ok" } }
fn main() { println!("{}", S.f(())); }`;
  expect(executeProgram('rust', program)).toMatchObject({ kind: 'executed', stdout: 'ok\n' });
});

test('trait-object outputs in method inputs constrain returned lifetimes', () => {
  for (const bound of ["Iterator<Item = &'a str>", "Fn() -> &'a str"]) {
    const signature = `fn get<'a>(&self, _: Box<dyn ${bound}>) -> &'a str`;
    const program = `trait T { ${signature}; } struct S; impl T for S { ${signature} { "ok" } } fn main() {}`;
    expect(executeProgram('rust', program)).toMatchObject({ kind: 'executed' });
    expect(
      executeProgram('rust', program.replace("impl T for S { fn get<'a>", "impl T for S { fn get<'a: 'a>"))
    ).toMatchObject({
      kind: 'compileError',
      diagnostics: [expect.objectContaining({ message: expect.stringContaining('E0195') })],
    });
  }
});

test.each(["Iterator<Item = for<'a> fn(&'a str) -> &'a str>", "for<'a> Fn(&'a str) -> &'a str"])(
  'a callback alias can name its own lifetime independently of a surrounding method: %s',
  (callback) => {
    const program = `type Iter = dyn ${callback};
trait T { fn f<'a>(&self, _: Box<Iter>) -> &'a str; }
struct S;
impl T for S { fn f<'b>(&self, _: Box<Iter>) -> &'b str { "ok" } }
fn main() {}`;
    expect(executeProgram('rust', program)).toMatchObject({ kind: 'executed' });
  }
);

test('exported macro imports respect named and textual shadowing', () => {
  const program = `mod a {
    use crate::show as alias;
    pub fn v() -> i32 {
        let before = alias!();
        macro_rules! alias { () => { 2 } }
        before + alias!() + self::alias!()
    }
}
mod b { use crate::show; pub fn v() -> i32 { show!() } }
mod c { use crate::*; pub fn v() -> i32 { show!() + self::show!() } }
mod d { use crate::other as show; use super::*; pub fn v() -> i32 { show!() } }
mod definitions {
    #[macro_export] macro_rules! show { () => { 1 } }
    #[macro_export] macro_rules! other { () => { 3 } }
}
fn main() { println!("{} {} {} {}", a::v(), b::v(), c::v(), d::v()); }`;
  expect(executeProgram('rust', program)).toMatchObject({ kind: 'executed', stdout: '4 1 2 3\n' });
});

test('destructuring assignments require the written shape without implicitly borrowing its fields', () => {
  for (const assignment of ['(a, b) = &(1, 2);', '[a, b] = &[1, 2];', '((a, b), _) = (&(1, 2), 3);']) {
    const program = rustMain(`let mut a: &i32 = &0; let mut b: &i32 = &0; ${assignment}`);
    expect(executeProgram('rust', program)).toMatchObject({
      kind: 'compileError',
      diagnostics: [expect.objectContaining({ message: expect.stringContaining('パターンの型が合いません') })],
    });
  }
  const valid = rustMain(
    'let (mut a, mut b) = (&0, &0); (a, b) = (&1, &2); let (x, y) = &(3, 4); println!("{} {} {} {}", a, b, x, y);'
  );
  expect(executeProgram('rust', valid)).toMatchObject({ kind: 'executed', stdout: '1 2 3 4\n' });
});

test('macro-generated fields keep their names in declarations and destructuring assignments', () => {
  const program = `struct Record { value: i32 }
macro_rules! labels { ($caller:expr) => {{
    let mut value = 0;
    Record { value } = Record { value: 7 };
    let mut other = 0;
    Record { value: other } = Record { value: 8 };
    struct Inner { value: i32 }
    let r = Inner { value };
    enum Kind { V { value: i32 } }
    let Kind::V { value: field } = Kind::V { value: other };
    ($caller, r.value, field)
}}; }
fn main() { let value = 3; println!("{:?}", labels!(value)); }`;
  expect(executeProgram('rust', program)).toMatchObject({ kind: 'executed', stdout: '(3, 7, 8)\n' });
});

test('Unicode macro identifiers keep token boundaries and pattern binding scopes', () => {
  const program = `macro_rules! scan { ($items:ident, $choice:ident) => {{
    for x in $items { print!("{}", x); }
    if let Some(x) = $choice { print!("{}", x); }
    while let Some(x) = $choice { print!("{}", x); break; }
}}; }
macro_rules! bind { ($v:ident) => { let $v = 7; }; }
fn main() {
    bind!(ᾱ);
    let β̄ = [1]; let γ̄ = Some(2);
    scan!(β̄, γ̄);
    println!("{}", ᾱ);
    println!("{}", stringify!(℘ (1)));
    println!("{}", stringify!(b"x" (1)));
}`;
  expect(executeProgram('rust', program)).toMatchObject({ kind: 'executed', stdout: '1227\n℘(1)\nb"x" (1)\n' });
});

test('macro lifetime fragments preserve Unicode and raw names in borrowed signatures', () => {
  const program = `macro_rules! make { ($name:ident, $lt:lifetime) => { fn $name<$lt>(x: &$lt i32) -> &$lt i32 { x } }; }
make!(a, 'α);
make!(b, 'x̄);
make!(c, 'r#loop);
fn main() { println!("{} {} {}", a(&1), b(&2), c(&3)); }`;
  expect(executeProgram('rust', program)).toMatchObject({ kind: 'executed', stdout: '1 2 3\n' });
});

test('cfg_attr in a macro maps diagnostics to rule tokens and substituted arguments', () => {
  const program = `macro_rules! make { ($d:ident) => {
    #[cfg_attr(all(), cfg_attr(all(), derive(
        $d
    )))] struct S;
}; }
make!(
    Unsupported
);
fn main() {}`;
  for (const [source, row] of [
    [program, 6],
    [program.replace('        $d', '        Unsupported'), 2],
    [program.replace('derive(\n        $d\n    )', 'unknown\n        $d').replace('Unsupported', 'Bad'), 5],
  ] as const) {
    expect(executeProgram('rust', source)).toMatchObject({
      kind: 'compileError',
      diagnostics: [expect.objectContaining({ row })],
    });
  }
});

test('an inner inline placement diagnostic points to the expanded attribute', () => {
  const program = `mod m {
    #![allow(dead_code)]
    #![cfg_attr(all(), cfg_attr(all(),
        inline
    ))]
    fn f() {}
}
fn main() {}`;
  const generated = program
    .replace('mod m', 'macro_rules! make { () => { mod m')
    .replace('fn main()', '}; } make!(); fn main()');
  for (const source of [program, generated]) {
    expect(executeProgram('rust', source)).toMatchObject({
      kind: 'compileError',
      diagnostics: [expect.objectContaining({ row: 3, message: expect.stringContaining('#[inline]') })],
    });
  }
  expect(executeProgram('rust', program.replace('mod m', 'fn m()')).kind).toBe('executed');
});

test('diagnostics inside nested cfg_attr identify the written attribute token', () => {
  const program = `fn helper() {}
#[cfg_attr(
    all(),
    cfg_attr(all(),
        derive(
            Unsupported
        )
    )
)]
struct S;
fn main() {}`;
  expect(executeProgram('rust', program)).toMatchObject({
    kind: 'compileError',
    diagnostics: [expect.objectContaining({ row: 5, message: expect.stringContaining('Unsupported') })],
  });
  expect(executeProgram('rust', program.replace('Unsupported', 'Debug')).kind).toBe('executed');
});

test('cfg macro predicates allow ordinary comments and reject doc comments', () => {
  const source = 'println!("{}", cfg!(all(debug_assertions /* explanation */)));';
  expect(executeProgram('rust', rustMain(source))).toMatchObject({
    kind: 'executed',
    stdout: 'true\n',
  });
  for (const predicate of ['debug_assertions /*!*/', 'any(true, all(debug_assertions //!/ documentation\n))']) {
    expect(executeProgram('rust', rustMain(`let _ = cfg!(${predicate});`))).toMatchObject({ kind: 'compileError' });
  }
});

test('validates complete Rust configuration predicates before selecting a branch', () => {
  const program = `#[cfg(all(debug_assertions,),)]
#[cfg_attr(debug_assertions, inline,)]
fn selected() -> bool { cfg!(any(false, not(false,),),) }
fn main() { println!("{}", selected()); }`;
  expect(executeProgram('rust', program)).toMatchObject({ kind: 'executed', stdout: 'true\n' });
  for (const [original, malformed] of [
    ['all(debug_assertions,)', 'all(debug_assertions,,)'],
    ['cfg_attr(debug_assertions,', 'cfg_attr(debug_assertions test,'],
    ['any(false, not(false,),)', 'any(debug_assertions, feature = "on" extra)'],
    ['any(false, not(false,),)', 'debug_assertions test'],
  ]) {
    expect(executeProgram('rust', program.replace(original, malformed))).toMatchObject({ kind: 'compileError' });
  }
});

test('reports a removed repeat operand but allows cfg to remove a listed array element', () => {
  const program = `fn main() {
    let a = [
        #[cfg_attr(all(), cfg(any()))] 1u8; 4
    ];
    println!("{:?}", a);
}`;
  expect(executeProgram('rust', program)).toMatchObject({
    kind: 'compileError',
    diagnostics: [expect.objectContaining({ row: 2, message: expect.stringContaining('この採点環境では使えません') })],
  });
  const required = rustMain('    let _x = 1 + (#[cfg(any())] 2);');
  expect(executeProgram('rust', required)).toMatchObject({
    kind: 'compileError',
    diagnostics: [expect.objectContaining({ row: 1, message: expect.stringContaining('この採点環境では使えません') })],
  });
  expect(executeProgram('rust', program.replace('1u8; 4', '1u8, 4'))).toMatchObject({
    kind: 'executed',
    stdout: '[4]\n',
  });
});

test('configuration attributes require parentheses and cfg macro calls accept other delimiters', () => {
  const main = 'fn main() { println!("{} {}", cfg![debug_assertions], cfg!{all()}); }';
  expect(executeProgram('rust', main)).toMatchObject({ kind: 'executed', stdout: 'true true\n' });
  for (const attribute of [
    'cfg[debug_assertions]',
    'cfg{all()}',
    'cfg_attr[all(), inline]',
    'cfg_attr{all(), inline}',
  ]) {
    expect(executeProgram('rust', `#[${attribute}] ${main}`)).toMatchObject({ kind: 'compileError' });
  }
});

test('location macros accept ordinary comments and reject argument tokens', () => {
  const program = rustMain(`println!("{} {} {} {}", line!(/* line */) > 0, column![/* column */] > 0,
    file! { /* file */ }, module_path!(/* module */));`);
  expect(executeProgram('rust', program)).toMatchObject({ kind: 'executed', stdout: 'true true src/main.rs main\n' });
  for (const call of ['line!(1)', 'column!(,)', 'file!(other)', 'module_path!(extra)', 'line!(/** docs */)']) {
    expect(executeProgram('rust', rustMain(`let _ = ${call};`))).toMatchObject({
      kind: 'compileError',
      diagnostics: [expect.objectContaining({ message: expect.stringContaining('には引数を指定できません') })],
    });
  }
});

test.each(['cfg[all()]', 'cfg_attr{all(), inline}'])('locates the written %s inside a macro expansion', (attribute) => {
  const source = `macro_rules! make { () => {
    #[cfg_attr(all(),
        ${attribute}
    )] fn selected() {}
}; }
make!();
fn main() {}`;
  expect(executeProgram('rust', source)).toMatchObject({
    kind: 'compileError',
    diagnostics: [expect.objectContaining({ row: 2, message: expect.stringContaining('丸括弧') })],
  });
});

test('cfg_attr can exclude an item before its other attributes are validated', () => {
  const program = `#[path = "release.rs"]
#[cfg_attr(debug_assertions, cfg(any()))]
mod release;
#[cfg_attr(all(), path = "missing.rs", cfg_attr(all(), cfg(any())))]
mod another;
#[cfg_attr(any(), cfg(any()))]
fn active() -> i32 { 7 }
fn main() { println!("{}", active()); }`;
  expect(executeProgram('rust', program)).toMatchObject({ kind: 'executed', stdout: '7\n' });
  const retained = program.replace('cfg_attr(debug_assertions, cfg(any()))', 'cfg_attr(any(), cfg(any()))');
  expect(executeProgram('rust', retained)).toMatchObject({
    kind: 'compileError',
    diagnostics: [expect.objectContaining({ message: expect.stringContaining('#[path]') })],
  });
});

test('imported standard string macros support aliases and preserve compile_error diagnostics', () => {
  const program = `use std::{concat as cat, compile_error as fail};
#[cfg(any())] fail!(cat!("selected", 2));
fn main() { println!("{}", cat!("a", 2)); }`;
  expect(executeProgram('rust', program)).toMatchObject({ kind: 'executed', stdout: 'a2\n' });
  expect(executeProgram('rust', program.replace('cfg(any())', 'cfg(all())'))).toMatchObject({
    kind: 'compileError',
    diagnostics: [expect.objectContaining({ row: 1, message: 'selected2' })],
  });

  const message = 'macro_rules! reason { () => { "expected a field name" } }';
  for (const [argument, expected] of [
    ['reason!()', 'expected a field name'],
    ['stringify!(unsupported mode)', 'unsupported mode'],
    ['r#"selected"#', 'selected'],
    ...['b"stop"', 'c"stop"', 'br"stop"', 'cr"stop"'].map((literal) => [
      literal,
      'compile_error! には、文字列を書いてください。',
    ]),
  ]) {
    expect(executeProgram('rust', rustMain(`compile_error!(${argument});`, message))).toMatchObject({
      kind: 'compileError',
      diagnostics: [expect.objectContaining({ message: expected })],
    });
  }
});

test('diagnoses public macro re-exports at their declarations', () => {
  const program = `mod m { pub use crate::show as alias; }
mod defs { #[macro_export] macro_rules! show { () => { 1 } } }
fn main() {}`;
  for (const source of [
    program,
    program.replace('pub use crate::show', 'pub(super) use std::concat'),
    program.replace('pub use crate::show as alias', 'pub(in crate) use crate::*'),
    program.replace('pub use crate::show as alias', 'use std::concat as cat; pub use self::cat as alias'),
    program.replace('pub use crate::show', 'macro_rules! local { () => { 1 } } pub(crate) use local'),
  ]) {
    expect(executeProgram('rust', source)).toMatchObject({
      kind: 'compileError',
      diagnostics: [expect.objectContaining({ row: 0, message: expect.stringContaining('再公開') })],
    });
  }
  expect(executeProgram('rust', program.replace('pub use', '#[cfg(any())] pub use')).kind).toBe('executed');
});

test('keeps direct local macro imports and ordinary public re-exports', () => {
  const program = `mod source { pub fn value() -> i32 { 7 } }
mod m {
    pub use crate::source::value;
    pub(self) use std::concat as cat;
    use crate::show as alias;
    pub fn run() { println!("{} {} {}", cat!("a", 2), alias!(), value()); }
}
mod defs { #[macro_export] macro_rules! show { () => { 1 } } }
fn main() { m::run(); println!("{}", m::value()); }`;
  expect(executeProgram('rust', program)).toMatchObject({ kind: 'executed', stdout: 'a2 1 7\n7\n' });
});

test('qualified macro paths distinguish standard macros and exports at the crate root', () => {
  const program = `#[macro_export]
macro_rules! println { () => { std::println!("root") }; }
mod inner {
    pub fn run() {
        macro_rules! println { () => { std::println!("local") }; }
        println!();
        super /* parent */ :: println!();
        std :: println!("standard");
    }
}
fn main() { inner::run(); }`;
  expect(executeProgram('rust', program)).toMatchObject({ kind: 'executed', stdout: 'local\nroot\nstandard\n' });
});

test('a shadowing macro can use the same string as literal data and a format string', () => {
  const program = `macro_rules! print {
    ($s:expr) => {{ std::println!("{}", $s); std::println!($s); }};
}
macro_rules! example { () => {{ let x = 7; print!("{x}"); }}; }
fn main() { example!(); }`;
  expect(executeProgram('rust', program)).toMatchObject({ kind: 'executed', stdout: '{x}\n7\n' });
});

test("a compile error in a rule's body names the body's row, and crate:: reaches only an exported macro", () => {
  const program = `macro_rules! show {
    () => {
        let x: i32 = 1;
        println!("{}", x
            + "a");
    };
}
fn main() {
    show!();
}`;
  expect(executeProgram('rust', program)).toMatchObject({
    kind: 'compileError',
    diagnostics: [{ row: 4, message: expect.stringContaining('+') }],
  });
  expect(executeProgram('rust', program.replace('show!', 'crate::show!'))).toMatchObject({
    kind: 'compileError',
    diagnostics: [{ row: 8, message: expect.stringContaining('crate::show!') }],
  });
});

test('Drop impls run when values go out of scope, are replaced, discarded, or dropped', () => {
  const program = `struct D(i32);
impl Drop for D { fn drop(&mut self) { println!("drop {}", self.0); } }
fn take(d: D) { println!("took {}", d.0); }
fn main() {
    let _a = D(1);
    { let _b = D(2); }
    take(D(3));
    D(4);
    let mut r = D(5);
    r = D(6);
    let mut v = vec![D(7), D(8)];
    v.pop();
    drop(r);
    println!("end {}", v.len());
}`;
  expect(executeProgram('rust', program)).toMatchObject({
    kind: 'executed',
    stdout: 'drop 2\ntook 3\ndrop 3\ndrop 4\ndrop 5\ndrop 8\ndrop 6\nend 1\ndrop 7\ndrop 1\n',
  });
});

// The expected text is what rustc 1.99.1 (edition 2024) prints for the same program.
test('Rc counts its owners and RefCell checks its borrows as std does', () => {
  const program = `use std::cell::{Cell, RefCell};
use std::rc::{Rc, Weak};
#[derive(Debug)]
struct Node { value: i32, parent: RefCell<Weak<Node>>, children: RefCell<Vec<Rc<Node>>> }
fn main() {
    let a = Rc::new(5);
    let b = Rc::clone(&a);
    { let _c = a.clone(); println!("{}", Rc::strong_count(&a)); }
    println!("{} {}", Rc::strong_count(&b), *a + 1);
    let leaf = Rc::new(Node { value: 3, parent: RefCell::new(Weak::new()), children: RefCell::new(vec![]) });
    let branch = Rc::new(Node { value: 5, parent: RefCell::new(Weak::new()), children: RefCell::new(vec![Rc::clone(&leaf)]) });
    *leaf.parent.borrow_mut() = Rc::downgrade(&branch);
    println!("{:?} {} {}", leaf.parent.borrow().upgrade().map(|p| p.value), Rc::strong_count(&leaf), Rc::weak_count(&branch));
    let shared = RefCell::new(vec![1, 2]);
    if shared.borrow().len() == 2 { shared.borrow_mut().push(3); }
    shared.borrow_mut()[0] = 7;
    let hits = Cell::new(1);
    hits.set(hits.get() + 1);
    println!("{:?} {:?}", shared, hits);
    let _first = shared.borrow_mut();
    let _second = shared.borrow_mut();
}`;
  expect(executeProgram('rust', program)).toMatchObject({
    kind: 'executed',
    stdout: '3\n2 6\nSome(5) 2 1\nRefCell { value: [7, 2, 3] } Cell { value: 2 }\n',
    uncaughtException: expect.stringContaining('RefCell already borrowed'),
  });
});

test('patterns borrow through DerefMut and an explicit mutable borrow through IndexMut', () => {
  const program = `use std::cell::RefCell;
use std::ops::{Index, IndexMut};
struct G(Vec<Option<i32>>);
impl Index<usize> for G { type Output = Option<i32>; fn index(&self, i: usize) -> &Option<i32> { &self.0[i] } }
impl IndexMut<usize> for G { fn index_mut(&mut self, i: usize) -> &mut Option<i32> { &mut self.0[i] } }
fn main() {
    let c = RefCell::new(Some(1));
    if let Some(v) = *c.borrow() { println!("v {v}"); }
    match *c.borrow_mut() { ref mut x => *x = Some(9) }
    let mut g = G(vec![Some(1)]);
    let slot = &mut g[0];
    if let Some(x) = slot { *x += 4; }
    println!("{:?} {:?}", c.borrow(), g.0);
}`;
  expect(executeProgram('rust', program)).toMatchObject({ kind: 'executed', stdout: 'v 1\nSome(9) [Some(5)]\n' });
});

// The expected text is what rustc 1.99.1 (edition 2024) prints for the same program.
test('an indexed mutable reference uses IndexMut to write through it', () => {
  const program = rustMain(
    `let mut n = 0;
     let mut holder = Holder(&mut n);
     *holder[0] += 1;
     let slot = &mut *holder[0];
     *slot = 42;
     println!("{}", n);`,
    `use std::ops::{Index, IndexMut};
     struct Holder<'a>(&'a mut i32);
     impl<'a> Index<usize> for Holder<'a> {
         type Output = &'a mut i32;
         fn index(&self, _: usize) -> &&'a mut i32 { println!("shared"); &self.0 }
     }
     impl<'a> IndexMut<usize> for Holder<'a> {
         fn index_mut(&mut self, _: usize) -> &mut &'a mut i32 { println!("mutable"); &mut self.0 }
     }`
  );
  expect(executeProgram('rust', program)).toMatchObject({ kind: 'executed', stdout: 'mutable\nmutable\n42\n' });
});

test('matches permits mutable patterns through builtin indexing', () => {
  const program = rustMain('let mut grid = [Some(3)]; println!("{}", matches!(grid[0], Some(ref mut _item)));');
  expect(executeProgram('rust', program)).toMatchObject({ kind: 'executed', stdout: 'true\n' });
});

test('patterns can read through learner-defined indexes and diagnose mutable borrows through them', () => {
  for (const [source, output, value] of [
    ['holder[0]', "&'a mut Option<i32>", '&mut item'],
    ['holder[0].0', "(&'a mut Option<i32>,)", '(&mut item,)'],
  ]) {
    const items = `use std::ops::{Index, IndexMut};
       struct Holder<'a>(${output});
       impl<'a> Index<usize> for Holder<'a> {
           type Output = ${output};
           fn index(&self, _: usize) -> &Self::Output { println!("shared"); &self.0 }
       }
       impl<'a> IndexMut<usize> for Holder<'a> {
           fn index_mut(&mut self, _: usize) -> &mut Self::Output { println!("mutable"); &mut self.0 }
       }`;
    const setup = `let mut item = Some(3); let mut holder = Holder(${value});`;
    const program = rustMain(
      `${setup}
       println!("{}", matches!(${source}, &mut Some(ref _item)));
       println!("{}", matches!(${source}, &mut Some(_copied)));`,
      items
    );
    expect(executeProgram('rust', program)).toMatchObject({
      kind: 'executed',
      stdout: 'shared\ntrue\nshared\ntrue\n',
    });
    for (const body of [
      `let _ = matches!(${source}, &mut Some(ref mut _item));`,
      `if let Some(_item) = ${source} {}`,
      `match *${source} { Some(ref mut _item) => {}, _ => {} }`,
    ]) {
      expect(executeProgram('rust', rustMain(`${setup} ${body}`, items))).toMatchObject({
        kind: 'compileError',
        diagnostics: [expect.objectContaining({ message: expect.stringContaining('この採点環境では使えません') })],
      });
    }
  }
});

test('patterns can borrow through a raw pointer copied by shared indexing', () => {
  const program = rustMain(
    `let mut item = Some(3);
     let mut slot = &mut item;
     let holder = Holder(&raw mut slot);
     println!("{}", unsafe { matches!(*holder[0], Some(_item)) });
     unsafe { if let Some(n) = *holder[0] { *n += 1; } }
     println!("{:?}", item);`,
    `use std::ops::Index;
     struct Holder<'a>(*mut &'a mut Option<i32>);
     impl<'a> Index<usize> for Holder<'a> {
         type Output = *mut &'a mut Option<i32>;
         fn index(&self, _: usize) -> &Self::Output { println!("shared"); &self.0 }
     }`
  );
  expect(executeProgram('rust', program)).toMatchObject({
    kind: 'executed',
    stdout: 'shared\ntrue\nshared\nSome(4)\n',
  });
});

test('ordinary comments between function qualifiers preserve their parsed meaning', () => {
  const program = rustMain(
    '    println!("{}", unsafe { answer() });',
    'const /* extern async */ unsafe fn answer() -> i32 { 42 }'
  );
  expect(executeProgram('rust', program)).toMatchObject({ kind: 'executed', stdout: '42\n' });
  expect(executeProgram('rust', program.replace('/* extern async */', '/** Documentation */')).kind).toBe(
    'compileError'
  );
  for (const qualifiers of ['const const', 'unsafe unsafe', 'async async', 'unsafe const', 'unsafe async']) {
    expect(executeProgram('rust', rustMain('', `${qualifiers} fn unused() {}`))).toMatchObject({
      kind: 'compileError',
      diagnostics: [expect.objectContaining({ message: expect.stringContaining('関数の修飾子') })],
    });
  }
});

test('inferred function pointers retain the safety of each branch', () => {
  const functions = 'unsafe fn a() -> i32 { 1 } unsafe fn b() -> i32 { 2 } fn c() -> i32 { 3 }';
  for (const choice of ['if true { a } else { b }', 'if true { c } else { b }', 'if true { a } else { c }']) {
    const program = rustMain(`    let f = ${choice}; println!("{}", f());`, functions);
    expect(executeProgram('rust', program)).toMatchObject({
      kind: 'compileError',
      diagnostics: [expect.objectContaining({ message: expect.stringContaining('E0133') })],
    });
    expect(executeProgram('rust', program.replace('f()', 'unsafe { f() }'))).toMatchObject({ kind: 'executed' });
  }
});

test('function pointer types reject declaration-only qualifiers', () => {
  const program = rustMain('    let p: fn() -> i32 = answer; println!("{}", p());', 'fn answer() -> i32 { 42 }');
  expect(executeProgram('rust', program)).toMatchObject({ kind: 'executed', stdout: '42\n' });
  for (const qualifier of ['async', 'const', 'unsafe unsafe']) {
    expect(executeProgram('rust', program.replace('p: fn', `p: ${qualifier} fn`)).kind).toBe('compileError');
  }
});

test('a safe callable bound accepts a closure wrapping an unsafe call', () => {
  const items = 'unsafe fn value() -> i32 { 7 } fn call<F: Fn() -> i32>(f: F) -> i32 { f() }';
  const run = (body: string): ReturnType<typeof executeProgram> => executeProgram('rust', rustMain(body, items));
  expect(run('call(value);').kind).toBe('compileError');
  expect(run('let ptr: unsafe fn() -> i32 = value; call(ptr);').kind).toBe('compileError');
  expect(run('let ptr: unsafe fn() -> i32 = value; assert_eq!(call(|| unsafe { ptr() }), 7);')).toMatchObject({
    kind: 'executed',
    uncaughtException: undefined,
  });
});

test('public layout queries follow inline storage and pointer offsets require a nonzero element size', () => {
  const sizes = `use std::{cell::RefCell, mem::size_of};
struct Inline<T>(T);
fn main() {
    println!("{} {}", size_of::<Inline<Box<RefCell<u8>>>>(), size_of::<Vec<RefCell<u8>>>());
    let z: *const () = std::ptr::null();
    let data = [2u8, 3];
    unsafe { println!("{} {}", z.offset(0).is_null(), *data.as_ptr().add(1)); }
}`;
  expect(executeProgram('rust', sizes)).toMatchObject({ kind: 'executed', stdout: '8 24\ntrue 3\n' });
  for (const program of [
    sizes.replace('Inline<Box<RefCell<u8>>>', 'Inline<Option<RefCell<u8>>>'),
    sizes.replace('z.offset(0)', 'z.offset(1)'),
  ]) {
    expect(executeProgram('rust', program)).toMatchObject({
      kind: 'compileError',
      diagnostics: [expect.objectContaining({ message: expect.stringContaining('は、この採点環境では使えません。') })],
    });
  }
});

test('wildcard alternatives leave nested captures available after creating a future', () => {
  const program = rustMain(
    `    let outer = Outer { inner: Inner { text: String::from("hello") } };
    let pending = async move { let (_ | _) = outer.inner.text; };
    let ignored = move || { let (_ | _) = outer.inner.text; };
    ignored();
    println!("{}", outer.inner.text.len());
    drop(pending);`,
    'struct Inner { text: String } struct Outer { inner: Inner }'
  );
  expect(executeProgram('rust', program)).toMatchObject({ kind: 'executed', stdout: '5\n' });
});

test('a guard can match an ignored capture without moving it, but the source must be initialized', () => {
  const capture = 'let choose = move |flag: bool| match text { _ | _ if flag => 1, _ => 0 };';
  const initialized = `let text = String::from("hello"); ${capture} println!("{} {}", text.len(), choose(true));`;
  expect(executeProgram('rust', rustMain(initialized))).toMatchObject({ kind: 'executed', stdout: '5 1\n' });
  const uninitialized = `let text: String; ${capture} println!("{}", choose(true));`;
  expect(executeProgram('rust', rustMain(uninitialized))).toMatchObject({
    kind: 'compileError',
    diagnostics: [expect.objectContaining({ message: expect.stringContaining('text に値が入っていない') })],
  });
});

test('macro pattern captures work and direct pattern invocations receive an unsupported diagnostic', () => {
  const item = `macro_rules! accepts { ($pattern:pat) => { matches!(7, $pattern) }; }
macro_rules! any { () => { _ }; }`;
  const ordinary = rustMain('println!("{} {}", accepts!(_), accepts!(7));', item);
  expect(executeProgram('rust', ordinary)).toMatchObject({ kind: 'executed', stdout: 'true true\n' });
  for (const body of ['let any!() = 3;', 'match 7 { any!() => () }']) {
    expect(executeProgram('rust', rustMain(body, item))).toMatchObject({
      kind: 'compileError',
      diagnostics: [
        expect.objectContaining({
          message: expect.stringContaining('パターンの位置に書かれたマクロ呼び出しは、この採点環境では使えません。'),
        }),
      ],
    });
  }
});

test('union field patterns report the unsupported form before reading storage', () => {
  const item = 'union Bits { integer: u32, float: f32 } struct Inner { bits: Bits } struct Outer { inner: Inner }';
  const body = `let outer = Outer { inner: Inner { bits: Bits { float: 1.0 } } };
    let probe = || { let Bits { integer: _ | _ } = outer.inner.bits; };
    probe();`;
  expect(executeProgram('rust', rustMain(body, item))).toMatchObject({
    kind: 'compileError',
    diagnostics: [expect.objectContaining({ message: expect.stringContaining('共用体のフィールドを使うパターン') })],
  });
});

test('unsafe code reaches raw pointers, mutable statics, unsafe functions, and unions', () => {
  const program = `static mut COUNTER: u32 = 0;
unsafe fn twice(x: i32) -> i32 { x * 2 }
union IntOrFloat { i: u32, f: f32 }
fn main() {
    let mut num = 5;
    let r1 = &raw const num;
    let r2 = &raw mut num;
    let mut values = [1, 2, 3];
    let p = values.as_mut_ptr();
    let u = IntOrFloat { f: 1.0 };
    unsafe {
        *r2 = 10;
        COUNTER += 3;
        *p.add(2) = 9;
        println!("{} {} {} {:#x}", *r1, twice(COUNTER as i32), values[2], u.i);
    }
}`;
  expect(executeProgram('rust', program)).toMatchObject({ kind: 'executed', stdout: '10 6 9 0x3f800000\n' });
  const outside = program.replace('    unsafe {\n        *r2 = 10;', '    *r2 = 10;\n    unsafe {');
  expect(executeProgram('rust', outside)).toMatchObject({
    kind: 'compileError',
    diagnostics: [expect.objectContaining({ message: expect.stringContaining('E0133') })],
  });
});

// The expected text is what rustc 1.99.1 (edition 2024) prints for the same program.
test('trait paths interpret const arguments using the declared parameter types', () => {
  const program = rustMain(
    `let _: Slot<(_)> = Slot::<2>;
    let _: Option<number_type!()> = Some(2);
    println!("{}", <A as Level<{ -1 }, ENABLED>>::level());`,
    `const ENABLED: bool = true;
const N: i32 = -1;
macro_rules! number_type { () => { i32 }; }
macro_rules! grouped { () => { ((N)) }; }
macro_rules! inferred { () => { _ }; }
struct Slot<const N: usize>;
trait Level<const N: i32, const ON: bool> { fn level() -> i32; }
struct A;
impl Level<{ -1 }, ENABLED> for A { fn level() -> i32 { -1 } }`
  );
  expect(executeProgram('rust', program)).toMatchObject({ kind: 'executed', stdout: '-1\n' });
  for (const arg of [
    '(u8,)',
    "&'static u8",
    '[u8; 1]',
    '(N)',
    '((N))',
    'grouped!()',
    'inferred!()',
    '(inferred!())',
    '((inferred!()))',
  ]) {
    const invalid = program.replace('{ -1 }', arg);
    expect(executeProgram('rust', invalid)).toMatchObject({
      kind: 'compileError',
      diagnostics: [expect.objectContaining({ message: expect.stringContaining('E0747') })],
    });
  }
});

test('generic parameters take const values, defaults, ?Sized, lifetime bounds, and self: Box<Self>', () => {
  const program = `use std::fmt::Display;
fn show<T: ?Sized + Display>(t: &T) -> String { format!("<{}>", t) }
fn longest<'a, 'b: 'a>(x: &'a str, y: &'b str) -> &'a str { if x.len() > y.len() { x } else { y } }
fn sum<const N: usize>(a: [i32; N]) -> i32 { let mut s = 0; for i in 0..N { s += a[i]; } s }
struct Buf<const N: usize> { data: [u8; N] }
impl<const N: usize> Buf<N> { fn new() -> Self { Buf { data: [0; N] } } }
struct Pt<T = i32> { x: T }
trait State { fn next(self: Box<Self>) -> Box<dyn State>; fn name(&self) -> &'static str; }
struct A;
struct B;
impl State for A { fn next(self: Box<Self>) -> Box<dyn State> { Box::new(B) } fn name(&self) -> &'static str { "A" } }
impl State for B { fn next(self: Box<Self>) -> Box<dyn State> { self } fn name(&self) -> &'static str { "B" } }
fn main() {
    let p: Pt = Pt { x: 3 };
    let s: Box<dyn State> = Box::new(A);
    println!("{} {} {} {} {} {}", show("str"), longest("ab", "abc"), sum([5; 4]), Buf::<8>::new().data.len(), p.x, s.next().name());
}`;
  expect(executeProgram('rust', program)).toMatchObject({ kind: 'executed', stdout: '<str> abc 20 8 3 B\n' });
});

test('argument-position impl Trait can opt out of Sized', () => {
  const program = rustMain(
    'show("hello"); show(&42);',
    'fn show(value: &(impl std::fmt::Display + ?Sized)) { println!("{}", value); }'
  );
  expect(executeProgram('rust', program)).toMatchObject({ kind: 'executed', stdout: 'hello\n42\n' });
  expect(executeProgram('rust', program.replace(' + ?Sized', ''))).toMatchObject({
    kind: 'compileError',
    diagnostics: [expect.objectContaining({ message: expect.stringContaining('Sized') })],
  });
});

// The expected text is what rustc 1.99.1 (edition 2024) prints for the same program and input.
test("programs read standard input and read and write files of the run's file system", () => {
  const program = `use std::fs::{self, File, OpenOptions};
use std::io::{self, BufRead, BufReader, Write};
fn main() -> Result<(), Box<dyn std::error::Error>> {
    let mut name = String::new();
    io::stdin().read_line(&mut name)?;
    let nums: Vec<i32> = io::stdin().lock().lines().map(|l| l.unwrap().trim().parse().unwrap()).collect();
    println!("Hello, {}! {:?}", name.trim(), nums);
    fs::write("poem.txt", "one\\n")?;
    let mut f = OpenOptions::new().append(true).open("poem.txt")?;
    writeln!(f, "two")?;
    for line in BufReader::new(File::open("poem.txt")?).lines() { println!("{}", line?); }
    if let Err(e) = File::open("missing.txt") { println!("{} {:?}", e, e.kind()); }
    Ok(())
}`;
  expect(executeProgram('rust', program, { stdin: 'Ferris\n3\n4\n' })).toMatchObject({
    kind: 'executed',
    stdout: 'Hello, Ferris! [3, 4]\none\ntwo\nNo such file or directory (os error 2) NotFound\n',
    finalFiles: { 'poem.txt': 'one\ntwo\n' },
  });
});

test('write macros support generic and trait-object references to modeled writers', () => {
  const program = rustMain(
    `write_line(io::stdout());
     write_line(std::fs::File::create("helper.txt").unwrap());
     write_object(&mut io::stdout());`,
    `use std::io::{self, Write};
     fn write_line<W: Write>(mut out: W) { writeln!(out, "hello").unwrap(); }
     fn write_object(out: &mut dyn Write) { writeln!(out, "object").unwrap(); }`
  );
  expect(executeProgram('rust', program)).toMatchObject({
    kind: 'executed',
    stdout: 'hello\nobject\n',
    finalFiles: { 'helper.txt': 'hello\n' },
  });
});

test('write macros diagnose destinations hidden behind impl Write', () => {
  const items = `use std::io::{self, Write};
     fn output() -> impl Write { io::stdout() }
     fn write_line<W: Write>(mut out: W) { writeln!(out, "hello").unwrap(); }`;
  for (const body of ['let mut out = output(); write!(out, "direct").unwrap();', 'write_line(&mut output());']) {
    expect(executeProgram('rust', rustMain(body, items))).toMatchObject({
      kind: 'compileError',
      diagnostics: [expect.objectContaining({ message: expect.stringContaining('この採点環境では使えません') })],
    });
  }
});

test('write macros check mutability through nested writer references', () => {
  for (const [writer, trait, output] of [
    ['Vec::<u8>::new()', 'std::io::Write', '[120]\n'],
    ['String::new()', 'std::fmt::Write', '"x"\n'],
  ]) {
    const program = rustMain(
      `let mut data = ${writer};
       let mut inner = &mut data;
       let dest = &mut inner;
       write!(dest, "x").unwrap();
       println!("{:?}", data);`,
      `use ${trait};`
    );
    expect(executeProgram('rust', program)).toMatchObject({ kind: 'executed', stdout: output });
    expect(executeProgram('rust', program.replace('&mut data', '&data'))).toMatchObject({
      kind: 'compileError',
      diagnostics: [expect.objectContaining({ message: expect.stringContaining('&mut') })],
    });
  }
});

test('write macros accept a Formatter through nested mutable references', () => {
  const program = rustMain(
    'println!("{}", Example);',
    `use std::fmt;
     struct Example;
     impl fmt::Display for Example {
         fn fmt(&self, out: &mut fmt::Formatter<'_>) -> fmt::Result {
             let mut inner = out;
             let destination = &mut inner;
             write!(destination, "ok")
         }
     }`
  );
  expect(executeProgram('rust', program)).toMatchObject({ kind: 'executed', stdout: 'ok\n' });
  expect(executeProgram('rust', program.replace('= &mut inner', '= &inner'))).toMatchObject({
    kind: 'compileError',
    diagnostics: [expect.objectContaining({ message: expect.stringContaining('&mut') })],
  });
});

test('write to a byte vector keeps the written prefix when formatting panics', () => {
  const program = rustMain(
    'let mut report = Report(Vec::new()); let _ = write!(report.0, "prefix {}", Fail);',
    `use std::{fmt, io::Write};
     struct Report(Vec<u8>);
     impl Drop for Report {
         fn drop(&mut self) { println!("{}", std::str::from_utf8(&self.0).unwrap()); }
     }
     struct Fail;
     impl fmt::Display for Fail {
         fn fmt(&self, _: &mut fmt::Formatter<'_>) -> fmt::Result { panic!("format failed"); }
     }`
  );
  expect(executeProgram('rust', program)).toMatchObject({
    kind: 'executed',
    stdout: 'prefix \n',
    uncaughtException: expect.stringContaining('format failed'),
  });
});

test('write to a guarded String preserves earlier chunks when custom formatting panics', () => {
  const program = rustMain(
    'let report = Report(RefCell::new(String::from("start "))); let _ = writeln!(report.0.borrow_mut(), "prefix {}", Fail);',
    `use std::cell::RefCell;
     use std::fmt::{self, Write};
     struct Report(RefCell<String>);
     impl Drop for Report { fn drop(&mut self) { println!("[{}]", self.0.get_mut()); } }
     struct Fail;
     impl fmt::Display for Fail {
         fn fmt(&self, out: &mut fmt::Formatter<'_>) -> fmt::Result {
             out.write_str("inside")?;
             panic!("format failed");
         }
     }`
  );
  expect(executeProgram('rust', program)).toMatchObject({
    kind: 'executed',
    stdout: '[start prefix inside]\n',
    uncaughtException: expect.stringContaining('format failed'),
  });
});

test('I/O and channel iterators work directly but cannot satisfy a Clone bound', () => {
  const program = rustMain(
    `let (send, recv) = std::sync::mpsc::channel::<i32>();
     send.send(7).unwrap();
     println!("{} {}", std::io::stdin().lines().next().unwrap().unwrap(), recv.try_iter().next().unwrap());`,
    'fn require_clone<T: Clone>(_: T) {}'
  );
  expect(executeProgram('rust', program, { stdin: 'one\n' })).toMatchObject({ kind: 'executed', stdout: 'one 7\n' });
  for (const iterator of ['std::io::stdin().lines()', 'recv.iter()', 'recv.try_iter().take(1)']) {
    const uncloneable = program.replace('send.send(7).unwrap();', `send.send(7).unwrap(); require_clone(${iterator});`);
    expect(executeProgram('rust', uncloneable)).toMatchObject({
      kind: 'compileError',
      diagnostics: [expect.objectContaining({ message: expect.stringContaining('Clone') })],
    });
  }
});

test('standard stream locks enforce their Send and Sync bounds', () => {
  const items = 'fn send<T: Send>(_: T) {} fn sync<T: Sync>(_: &T) {}';
  for (const stream of ['stdin', 'stdout', 'stderr']) {
    const handle = `std::io::${stream}()`;
    expect(executeProgram('rust', rustMain(`send(${handle}.lock());`, items))).toMatchObject({ kind: 'compileError' });
    const sync = rustMain(`sync(&${handle}.lock());`, items);
    expect(executeProgram('rust', sync)).toMatchObject({ kind: stream === 'stdin' ? 'executed' : 'compileError' });
    expect(executeProgram('rust', rustMain(`send(${handle}); sync(&${handle});`, items))).toMatchObject({
      kind: 'executed',
    });
  }
});

// The cooperative scheduler can complete the rendezvous when the caller waits on that channel.
test.each([
  ['the rendezvous channel', '', { kind: 'executed', stdout: 'sent\n7\n' }],
  ['the start channel', 'ready.recv().unwrap();', { kind: 'compileError', diagnostics: [{ row: 6 }] }],
])('a rendezvous send while the caller waits on %s', (_name, firstReceive, expected) => {
  const program = `use std::sync::mpsc;
fn main() {
    let (start, ready) = mpsc::channel();
    let (tx, rx) = mpsc::sync_channel(0);
    let worker = std::thread::spawn(move || {
        start.send(()).unwrap();
        tx.send(7).unwrap();
        println!("sent");
    });
    ${firstReceive}
    println!("{}", rx.recv().unwrap());
    worker.join().unwrap();
}`;
  expect(executeProgram('rust', program)).toMatchObject(expected);
});

test('threads run when joined, waited for on a channel, or let run by sleep, sharing data through Arc and Mutex', () => {
  const program = `use std::sync::{mpsc, Arc, Mutex};
use std::thread;
use std::time::Duration;
fn main() {
    let child = thread::spawn(|| println!("child"));
    thread::sleep(Duration::from_millis(50));
    println!("main");
    child.join().unwrap();
    let (tx, rx) = mpsc::channel();
    let tx1 = tx.clone();
    thread::spawn(move || { for v in [1, 2] { tx1.send(v).unwrap(); thread::sleep(Duration::from_millis(1)); } });
    thread::spawn(move || tx.send(3).unwrap());
    let mut got: Vec<i32> = rx.iter().collect();
    got.sort();
    let counter = Arc::new(Mutex::new(0));
    let handles: Vec<_> = (0..10).map(|_| { let c = Arc::clone(&counter); thread::spawn(move || *c.lock().unwrap() += 1) }).collect();
    for h in handles { h.join().unwrap(); }
    let total = thread::scope(|s| s.spawn(|| (1..=10).sum::<i32>()).join().unwrap());
    println!("{:?} {} {} {} {:?}", got, *counter.lock().unwrap(), Arc::strong_count(&counter), total, Duration::from_millis(1500));
}`;
  expect(executeProgram('rust', program)).toMatchObject({
    kind: 'executed',
    stdout: 'child\nmain\n[1, 2, 3] 10 1 55 1.5s\n',
  });
});

test('ordinary and scoped join handles can be shared when their thread returns a Cell', () => {
  const program = rustMain(
    `let h = std::thread::spawn(|| Cell::new(7));
     require_sync(&h);
     println!("{}", h.join().unwrap().get());
     std::thread::scope(|scope| {
         let h = scope.spawn(|| Cell::new(8));
         require_sync(&h);
         println!("{}", h.join().unwrap().get());
     });`,
    'use std::cell::Cell; fn require_sync<T: Sync>(_: &T) {}'
  );
  expect(executeProgram('rust', program)).toMatchObject({ kind: 'executed', stdout: '7\n8\n' });
});

test('a panicking unjoined thread result stops the program before unwinding its caller', () => {
  const items = `use std::thread;
     struct Bomb;
     impl Drop for Bomb { fn drop(&mut self) { panic!("result destructor"); } }
     struct Caller;
     impl Drop for Caller { fn drop(&mut self) { println!("caller drop"); } }`;
  for (const body of [
    'thread::scope(|scope| { scope.spawn(|| Bomb); });',
    'let handle = thread::spawn(|| Bomb); thread::yield_now(); drop(handle);',
  ]) {
    const program = rustMain(`let _caller = Caller; ${body} println!("returned");`, items);
    expect(executeProgram('rust', program)).toMatchObject({
      kind: 'executed',
      stdout: '',
      uncaughtException: expect.stringContaining('thread result panicked on drop'),
    });
  }
  const joined = rustMain('let _caller = Caller; drop(thread::spawn(|| Bomb).join().unwrap());', items);
  expect(executeProgram('rust', joined)).toMatchObject({
    kind: 'executed',
    stdout: 'caller drop\n',
    uncaughtException: expect.stringContaining('result destructor'),
  });
});

test('completed thread results unwind their own fields before aborting an unwinding caller', () => {
  const program = rustMain(
    `std::thread::scope(|scope| {
         let _handle = scope.spawn(|| Bomb(Field));
         std::thread::yield_now();
         panic!("parent panic");
     });`,
    `struct Field;
     impl Drop for Field { fn drop(&mut self) { println!("field"); } }
     struct Bomb(Field);
     impl Drop for Bomb { fn drop(&mut self) { panic!("result destructor"); } }`
  );
  expect(executeProgram('rust', program)).toMatchObject({
    kind: 'executed',
    stdout: 'field\n',
    uncaughtException: expect.stringMatching(
      /parent panic[\s\S]*result destructor[\s\S]*thread result panicked on drop/
    ),
  });
  const double = program.replace('println!("field")', 'panic!("field panic")');
  expect(executeProgram('rust', double)).toMatchObject({
    kind: 'executed',
    uncaughtException: expect.stringMatching(
      /parent panic[\s\S]*result destructor[\s\S]*field panic[\s\S]*non-unwinding panic/
    ),
  });
});

test('a pending scoped worker retains the panic that started scope cleanup', () => {
  const program = rustMain(
    `std::thread::scope(|scope| {
         let (_sender, receiver) = std::sync::mpsc::channel::<()>();
         scope.spawn(move || { assert!(receiver.recv().is_err()); Bomb });
         panic!("parent panic");
     });`,
    'struct Bomb; impl Drop for Bomb { fn drop(&mut self) { panic!("result destructor"); } }'
  );
  expect(executeProgram('rust', program)).toMatchObject({
    kind: 'executed',
    uncaughtException: expect.stringMatching(
      /thread 'main'.*\nparent panic[\s\S]*thread '<unnamed>'.*\nresult destructor[\s\S]*thread result panicked on drop/
    ),
  });
});

// The expected text is what rustc 1.99.1 (edition 2024) prints for the same program.
test('closures kept in collections, fields a move closure owns, and loop-body temporaries go where rustc drops them', () => {
  const program = `use std::cell::RefCell;
use std::sync::mpsc;
struct Noisy(i32);
impl Drop for Noisy { fn drop(&mut self) { println!("drop {}", self.0); } }
struct Holder { noisy: Noisy, n: i32, tx: mpsc::Sender<i32> }
fn main() {
    let mut fs = Vec::new();
    let s = String::from("hello");
    let f = move || s.len();
    fs.push(f);
    println!("{}", fs[0]());
    let (tx, rx) = mpsc::channel();
    let h = Holder { noisy: Noisy(1), n: 2, tx };
    {
        let c = move || { let _ = &h.noisy; h.tx.send(h.n).unwrap(); };
        c();
    }
    println!("{:?}", rx.iter().collect::<Vec<_>>());
    let cell = RefCell::new(Vec::new());
    for i in 0..3 {
        cell.borrow_mut().push(i);
        match cell.borrow().len() { 1 => continue, _ => {} }
        cell.borrow_mut().push(10)
    }
    for i in 2..4 { match Noisy(i) { Noisy(n) => println!("got {}", n) } }
    println!("{:?}", cell.borrow());
}`;
  expect(executeProgram('rust', program)).toMatchObject({
    kind: 'executed',
    stdout: '5\ndrop 1\n[2]\ngot 2\ndrop 2\ngot 3\ndrop 3\n[0, 1, 10, 2, 10]\n',
  });
});

// The expected text is what rustc 1.99.1 (edition 2024) prints for the same program.
test('open-start Rust range patterns reject an exclusive scalar minimum', () => {
  for (const [subject, end] of [
    ['0u8', '0'],
    ['0i8', '-128'],
    ["'a'", String.raw`'\0'`],
    ['0isize', 'isize::MIN'],
    ['0f32', 'f32::NEG_INFINITY'],
  ]) {
    expect(executeProgram('rust', rustMain(`match ${subject} { ..${end} => (), _ => () }`))).toMatchObject({
      kind: 'compileError',
      diagnostics: [expect.objectContaining({ message: expect.stringContaining('E0579') })],
    });
  }
  const valid = rustMain('println!("{} {}", matches!(0u8, ..=0), matches!(f64::NEG_INFINITY, ..f64::MIN));');
  expect(executeProgram('rust', valid)).toMatchObject({ kind: 'executed', stdout: 'true true\n' });
});

test('Rust range patterns compare float endpoints in the inferred scrutinee type', () => {
  const valid = rustMain(
    `let x = 1.0;
     let hit = match x { 1.00000002..=1.00000001 => true, _ => false };
     let _: f32 = x;
     println!("{}", hit);`
  );
  expect(executeProgram('rust', valid)).toMatchObject({ kind: 'executed', stdout: 'true\n' });
  const empty = rustMain('let x = 1.0f32; match x { 1.00000001..1.00000002 => (), _ => () }');
  expect(executeProgram('rust', empty)).toMatchObject({
    kind: 'compileError',
    diagnostics: [expect.objectContaining({ message: expect.stringContaining('E0579') })],
  });
});

test('custom comparisons can ignore a field whose standard type cannot be compared', () => {
  const program = rustMain(
    `let a = Record(1, PathBuf::new());
    let b = Record(1, PathBuf::new());
    println!("{} {}", a == b, &a == &b);`,
    `use std::path::PathBuf;
struct Record<T>(i32, T);
impl<T> PartialEq for Record<T> {
    fn eq(&self, other: &Self) -> bool { self.0 == other.0 }
}`
  );
  expect(executeProgram('rust', program)).toMatchObject({ kind: 'executed', stdout: 'true true\n' });
  const mismatch = program.replace('a == b', 'a == 1i32');
  expect(executeProgram('rust', mismatch)).toMatchObject({
    kind: 'compileError',
    diagnostics: [expect.objectContaining({ message: expect.stringContaining('型をそろえてください') })],
  });
  const derived = rustMain(
    'let a = Record(PathBuf::new()); let b = Record(PathBuf::new()); assert!(&a == &b);',
    'use std::path::PathBuf; #[derive(PartialEq)] struct Record<T>(T);'
  );
  for (const compared of [derived, derived.replace('&a == &b', 'vec![a] == [b]')]) {
    expect(executeProgram('rust', compared)).toMatchObject({
      kind: 'compileError',
      diagnostics: [expect.objectContaining({ message: expect.stringContaining('PathBuf を == で比べること') })],
    });
  }
  const pathComparison = rustMain('assert!(PathBuf::new() == PathBuf::new());', 'use std::path::PathBuf;');
  expect(executeProgram('rust', pathComparison)).toMatchObject({
    kind: 'compileError',
    diagnostics: [expect.objectContaining({ message: expect.stringContaining('PathBuf を == で比べること') })],
  });
});

test('generic operator bounds can return a named static type independently of the operand', () => {
  const program = `use std::ops::Neg;
struct Wrap<'a>(&'a str);
struct Input(String);
impl<'a> Neg for &'a Input {
    type Output = Wrap<'static>;
    fn neg(self) -> Self::Output { Wrap("fixed") }
}
fn label<'a, T>(value: &'a T) -> Wrap<'static> where &'a T: Neg<Output = Wrap<'static>> { -value }
fn main() {
    let result;
    { let input = Input(String::from("short")); result = label(&input); }
    println!("{}", result.0);
}`;
  expect(executeProgram('rust', program)).toMatchObject({ kind: 'executed', stdout: 'fixed\n' });
});

test('inherited operator bounds keep the output signature from their supertrait', () => {
  const program = `use std::ops::Add;
struct Wrap<'a>(&'a str);
struct Right<'a>(&'a str);
trait Plus<R>: Add<R, Output = Wrap<'static>> {}
impl<'a> Add<Right<'a>> for i32 {
    type Output = Wrap<'static>;
    fn add(self, _: Right<'a>) -> Self::Output { Wrap("fixed") }
}
impl<'a> Plus<Right<'a>> for i32 {}
fn label<'a, T: Plus<Right<'a>>>(x: T, y: Right<'a>) -> Wrap<'static> { x + y }
fn main() {
    let result;
    { let right = String::from("short"); result = label(1, Right(right.as_str())); }
    println!("{}", result.0);
}`;
  expect(executeProgram('rust', program)).toMatchObject({ kind: 'executed', stdout: 'fixed\n' });
  const bound = program
    .replace("Add<R, Output = Wrap<'static>>", 'Add<R>')
    .replace("T: Plus<Right<'a>>", "T: Plus<Right<'a>, Output = Wrap<'static>>");
  expect(executeProgram('rust', bound)).toMatchObject({ kind: 'executed', stdout: 'fixed\n' });
});

test('an overloaded unary operator preserves the lifetime of its returned borrow', () => {
  const program = `use std::ops::Neg;
struct Wrap(String);
impl<'a> Neg for &'a Wrap {
    type Output = &'a str;
    fn neg(self) -> Self::Output { self.0.as_str() }
}
fn label<'a, 'b>(value: &'a Wrap, _: &'b ()) -> &'a str { -value }
fn main() {
    let value = Wrap(String::from("borrowed"));
    println!("{}", label(&value, &()));
}`;
  expect(executeProgram('rust', program)).toMatchObject({ kind: 'executed', stdout: 'borrowed\n' });
  expect(executeProgram('rust', program.replace("-> &'a str { -value }", "-> &'b str { -value }"))).toMatchObject({
    kind: 'compileError',
    diagnostics: [expect.objectContaining({ message: expect.stringContaining("'a: 'b") })],
  });
});

test('an overloaded operator output borrows only from the lifetimes in its signature', () => {
  const program = `use std::ops::Add;
struct Wrap<'a>(&'a str);
impl<'a, 'b> Add<Wrap<'b>> for Wrap<'a> {
    type Output = (&'a str, Wrap<'static>);
    fn add(self, _: Wrap<'b>) -> Self::Output { (self.0, Wrap("label")) }
}
fn add<'a, 'b>(a: Wrap<'a>, b: Wrap<'b>) -> (&'a str, Wrap<'static>) { a + b }
fn main() {
    let data = String::from("short");
    let pair;
    { let other = String::from("other"); pair = add(Wrap(data.as_str()), Wrap(other.as_str())); }
    println!("{} {}", pair.0, pair.1.0);
}`;
  expect(executeProgram('rust', program)).toMatchObject({ kind: 'executed', stdout: 'short label\n' });
  const invalid = program.replace(
    "-> (&'a str, Wrap<'static>) { a + b }",
    "-> (&'static str, Wrap<'static>) { a + b }"
  );
  expect(executeProgram('rust', invalid)).toMatchObject({ kind: 'compileError' });
});

test('range patterns, #[cfg] on a tuple element, and an operator trait method run', () => {
  const program = `use std::ops::Add;
fn main() {
    match 3 { 1..=5 => println!("in"), _ => println!("out") }
    match -1 { ..0 => println!("neg"), 0..5 => println!("small"), 5.. => println!("big") }
    println!("{:?}", (#[cfg(any())] 1, 2));
    let n = 1i32;
    println!("{} {}", n.add(2), n.add(&3));
}`;
  expect(executeProgram('rust', program)).toMatchObject({ kind: 'executed', stdout: 'in\nneg\n(2,)\n3 4\n' });
});

test('a condition variable releases the mutex during a plain wait and diagnoses wait_while', () => {
  const program = `use std::sync::{Arc, Condvar, Mutex};
use std::thread;
fn main() {
    let pair = Arc::new((Mutex::new(0), Condvar::new()));
    let copy = pair.clone();
    let mut value = pair.0.lock().unwrap();
    let thread = thread::spawn(move || {
        *copy.0.lock().unwrap() = 7;
        copy.1.notify_one();
    });
    while *value == 0 { value = pair.1.wait(value).unwrap(); }
    println!("{}", *value);
    thread.join().unwrap();
}`;
  expect(executeProgram('rust', program)).toMatchObject({ kind: 'executed', stdout: '7\n' });
  expect(
    executeProgram('rust', program.replace('.wait(value)', '.wait_while(value, |value| *value == 0)'))
  ).toMatchObject({
    kind: 'compileError',
    diagnostics: [
      expect.objectContaining({ message: expect.stringContaining('wait_while は、この採点環境では使えません。') }),
    ],
  });
});

// Rust would wait forever on these; the interpreter stops them as deadlocks rather than ending them early.
test('a receive that no thread can ever answer, or a lock taken twice, stops as a deadlock', () => {
  const waiting = `use std::sync::mpsc;
fn main() {
    let (tx, rx) = mpsc::channel();
    tx.send(1).unwrap();
    for v in rx { println!("got {v}"); }
}`;
  expect(executeProgram('rust', waiting)).toMatchObject({
    kind: 'executed',
    stdout: 'got 1\n',
    uncaughtException: expect.stringContaining('デッドロック'),
  });
  const relocked = `use std::sync::Mutex;
fn main() { let m = Mutex::new(0); let _a = m.lock().unwrap(); let _b = m.lock().unwrap(); }`;
  expect(executeProgram('rust', relocked)).toMatchObject({
    uncaughtException: expect.stringContaining('デッドロック'),
  });
});

// The expected text is what rustc 1.99.1 (edition 2024) prints for the same program.
test('async functions and blocks run under an executor the program writes, with futures it implements', () => {
  const program = String.raw`use std::future::Future;
use std::pin::Pin;
use std::task::{Context, Poll, Waker};
struct Countdown(u32);
impl Future for Countdown {
    type Output = &'static str;
    fn poll(mut self: Pin<&mut Self>, cx: &mut Context) -> Poll<&'static str> {
        if self.0 == 0 { return Poll::Ready("go"); }
        self.0 -= 1;
        cx.waker().wake_by_ref();
        Poll::Pending
    }
}
async fn half(n: u32) -> Result<u32, String> {
    if n % 2 == 0 { Ok(n / 2) } else { Err(format!("{} is odd", n)) }
}
async fn quarter(n: u32) -> Result<u32, String> {
    let h = half(n).await?;
    half(h).await
}
fn block_on<F: Future>(fut: F) -> F::Output {
    let mut fut = std::pin::pin!(fut);
    let mut cx = Context::from_waker(Waker::noop());
    let mut polls = 0;
    loop {
        polls += 1;
        if let Poll::Ready(v) = fut.as_mut().poll(&mut cx) { println!("{} polls", polls); return v; }
    }
}
fn main() {
    println!("{:?} {:?}", block_on(quarter(12)), block_on(quarter(6)));
    println!("{}", block_on(Countdown(2)));
    let jobs: Vec<Pin<Box<dyn Future<Output = String>>>> = vec![Box::pin(async { String::from("a") }), Box::pin(async move { block_on(Countdown(0)).to_string() })];
    for job in jobs { println!("{}", block_on(job)); }
}`;
  expect(executeProgram('rust', program)).toMatchObject({
    kind: 'executed',
    stdout: '1 polls\n1 polls\nOk(3) Err("3 is odd")\n3 polls\ngo\n1 polls\na\n1 polls\n1 polls\ngo\n',
  });
});

function checkSendFuture(body: string): ReturnType<typeof executeProgram> {
  return executeProgram(
    'rust',
    `use std::{future::ready, rc::Rc};
fn require_send<T: Send>(_: T) { println!("accepted"); }
fn main() { require_send(async { ${body} }); }`
  );
}

test('constructs and drops the replacement when taking a borrowed Rust RefCell', () => {
  const program = `use std::cell::RefCell;
struct D(i32);
impl Default for D { fn default() -> Self { println!("default"); D(2) } }
impl Drop for D { fn drop(&mut self) { println!("drop {}", self.0); } }
fn main() {
    let cell = RefCell::new(D(1));
    let guard = cell.borrow();
    drop(cell.take());
    drop(guard);
}`;
  expect(executeProgram('rust', program)).toMatchObject({ kind: 'executed', stdout: 'default\ndrop 2\ndrop 1\n' });
});

test('RefCell holds its shared borrow while a custom Debug implementation runs', () => {
  const program = `use std::cell::RefCell;
use std::fmt;
use std::rc::{Rc, Weak};
struct Probe(Weak<RefCell<Option<Probe>>>);
impl fmt::Debug for Probe {
    fn fmt(&self, f: &mut fmt::Formatter<'_>) -> fmt::Result {
        let owner = self.0.upgrade().unwrap();
        let _read = owner.borrow();
        write!(f, "inside")
    }
}
fn main() {
    let owner = Rc::new(RefCell::new(None));
    *owner.borrow_mut() = Some(Probe(Rc::downgrade(&owner)));
    println!("{:?}", owner);
    let lock = owner.borrow_mut();
    println!("{:?}", owner);
    drop(lock);
}`;
  expect(executeProgram('rust', program)).toMatchObject({
    kind: 'executed',
    stdout: 'RefCell { value: Some(inside) }\nRefCell { value: <borrowed> }\n',
  });
  expect(
    executeProgram('rust', program.replace('let _read = owner.borrow();', 'let _write = owner.borrow_mut();'))
  ).toMatchObject({
    kind: 'executed',
    uncaughtException: expect.stringContaining('RefCell already borrowed'),
  });
});

test('holds a Rust mutex through formatting its protected value', () => {
  const program = `use std::fmt;
use std::rc::{Rc, Weak};
use std::sync::Mutex;
struct Watch(Weak<Mutex<Option<Watch>>>);
impl fmt::Debug for Watch {
    fn fmt(&self, f: &mut fmt::Formatter<'_>) -> fmt::Result {
        let owner = self.0.upgrade().unwrap();
        write!(f, "{}", owner.try_lock().is_ok())
    }
}
fn main() {
    let owner = Rc::new(Mutex::new(None));
    *owner.lock().unwrap() = Some(Watch(Rc::downgrade(&owner)));
    println!("{:?}", owner);
    println!("{}", owner.try_lock().is_ok());
}`;
  expect(executeProgram('rust', program)).toMatchObject({
    kind: 'executed',
    stdout: 'Mutex { data: Some(false), poisoned: false, .. }\ntrue\n',
  });
});

test('requires sendable, shareable, owned custom Rust I/O errors and accepts borrowed text', () => {
  for (const [declaration, errorType, value, result] of [
    ['struct E(std::rc::Rc<i32>);', 'E', 'E(std::rc::Rc::new(1))', 'compileError'],
    ["struct E<'a>(&'a str);", "E<'_>", 'E(text.as_str())', 'compileError'],
    ["struct E<'a>(&'a str);", "E<'_>", 'E("static")', 'executed'],
  ]) {
    const program = `use std::fmt;
#[derive(Debug)]
${declaration}
impl fmt::Display for ${errorType} {
    fn fmt(&self, f: &mut fmt::Formatter<'_>) -> fmt::Result { write!(f, "error") }
}
impl std::error::Error for ${errorType} {}
fn main() { let text = String::from("local"); let _error = std::io::Error::other(${value}); }`;
    expect(executeProgram('rust', program)).toMatchObject({ kind: result });
  }
  const text = 'let error = { let s = String::from("local"); std::io::Error::other(s.as_str()) }; println!("{error}");';
  expect(executeProgram('rust', rustMain(text))).toMatchObject({ kind: 'executed', stdout: 'local\n' });
});

test('replaces and drops the pointee through owned and borrowed Rust pins', () => {
  const program = `struct D(i32);
impl Drop for D { fn drop(&mut self) { println!("drop {}", self.0); } }
fn main() {
    let mut pinned = Box::pin(D(1));
    pinned.set(D(2));
    pinned.as_mut().set(D(3));
    println!("{}", pinned.0);
}`;
  expect(executeProgram('rust', program)).toMatchObject({
    kind: 'executed',
    stdout: 'drop 1\ndrop 2\n3\ndrop 3\n',
  });
});

test('diagnoses futures borrowing an async closure’s owned capture before executing it', () => {
  const program = `struct D(String);
impl D { fn len(&self) -> usize { self.0.len() } }
impl Drop for D { fn drop(&mut self) { println!("drop"); } }
fn main() {
    let d = D(String::from("item"));
    let f = async move || d.len();
    drop(f());
    println!("marker");
    drop(f());
}`;
  expect(executeProgram('rust', program)).toMatchObject({
    kind: 'compileError',
    diagnostics: [expect.objectContaining({ message: expect.stringContaining('この採点環境では使えません') })],
  });
});

test('a future is Send when its Rc temporaries end before await', () => {
  expect(checkSendFuture('Rc::new(1) == Rc::new(2) || ready(true).await')).toMatchObject({ stdout: 'accepted\n' });
  expect(checkSendFuture('let _ = (format!("{:?}", Rc::new(1)), ready(2).await);')).toMatchObject({
    stdout: 'accepted\n',
  });
  for (const body of [
    '(Rc::new(1), true && ready(true).await)',
    'match Rc::new(1) { _ => ready(true).await }',
    'println!("{:?} {}", Rc::new(1), ready(2).await);',
    'use std::{cell::RefCell, fmt::Write}; let c = RefCell::new(String::new()); write!(c.borrow_mut(), "{}", ready(2).await).unwrap();',
  ]) {
    expect(checkSendFuture(body)).toMatchObject({
      kind: 'compileError',
      diagnostics: [expect.objectContaining({ message: expect.stringContaining('Send') })],
    });
  }
});

test('async Send checks retain shadowed locals through their drop scope', () => {
  for (const body of [
    'let value = Rc::new(1); let value = 2; ready(value).await;',
    'let cell = std::cell::RefCell::new(1); let item = cell.borrow(); let item = 2; ready(item).await;',
  ]) {
    expect(checkSendFuture(body)).toMatchObject({
      kind: 'compileError',
      diagnostics: [expect.objectContaining({ message: expect.stringContaining('Send') })],
    });
  }
  for (const body of [
    'let value = Rc::new(1); drop(value); let value = 2; ready(value).await;',
    '{ let value = Rc::new(1); let value = 2; println!("{}", value); } ready(3).await;',
  ]) {
    expect(checkSendFuture(body)).toMatchObject({ kind: 'executed', stdout: 'accepted\n' });
  }
});

function pinnedReferenceAssignment(value: string, target: string): string {
  return `use std::pin::Pin;
fn main() {
    let mut v = ${value};
    let p = Pin::new(&mut v);
    let _: Pin<${target}> = p;
}`;
}

test('pinned references coerce through array and trait unsizing', () => {
  for (const target of ['&[i32]', '&mut [i32]', '&dyn std::fmt::Debug']) {
    expect(executeProgram('rust', pinnedReferenceAssignment('[1i32]', target))).toMatchObject({ kind: 'executed' });
  }
  for (const [value, target] of [
    ['vec![1i32]', '&mut [i32]'],
    ['String::new()', '&str'],
    ['1i32', '&i32'],
  ]) {
    expect(executeProgram('rust', pinnedReferenceAssignment(value, target))).toMatchObject({ kind: 'compileError' });
  }
});

test('safe pinning preserves the pointer and requires an Unpin target', () => {
  const program = rustMain(
    `    let n = 2;
    let a = Pin::new(&n);
    let b = Pin::new(Box::new(3));
    println!("{}", *Pin::into_inner(a) + *Pin::into_inner(b));`,
    'use std::pin::Pin;'
  );
  expect(executeProgram('rust', program)).toMatchObject({ kind: 'executed', stdout: '5\n' });
  expect(executeProgram('rust', program.replace('Box::new(3)', 'Box::new(async {})'))).toMatchObject({
    kind: 'compileError',
    diagnostics: [expect.objectContaining({ message: expect.stringContaining('Unpin') })],
  });
});

test('unchecked pinning requires a pointer to the future', () => {
  const program = `use std::pin::Pin;
fn main() { let f = async {}; let _p = unsafe { Pin::new_unchecked(f) }; }`;
  expect(executeProgram('rust', program)).toMatchObject({
    kind: 'compileError',
    diagnostics: [expect.objectContaining({ message: expect.stringContaining('Deref') })],
  });
});

test('a task context borrows its waker and the accessor can outlive the context', () => {
  const imports = 'use std::task::{Context, Waker};';
  const program = rustMain(
    `let waker = Waker::noop().clone();
    let recovered = { let context = Context::from_waker(&waker); context.waker() };
    recovered.wake_by_ref();
    println!("done");`,
    imports
  );
  expect(executeProgram('rust', program)).toMatchObject({ kind: 'executed', stdout: 'done\n' });
  const escaping = rustMain(
    `let context = { let waker = Waker::noop().clone(); Context::from_waker(&waker) };
    context.waker().wake_by_ref();`,
    imports
  );
  expect(executeProgram('rust', escaping)).toMatchObject({ kind: 'compileError' });
});

test('task contexts cannot satisfy Send or Sync bounds', () => {
  for (const trait of ['Send', 'Sync']) {
    const program = rustMain(
      'require(&Context::from_waker(Waker::noop()));',
      `use std::task::{Context, Waker}; fn require<T: ${trait}>(_: &T) {}`
    );
    expect(executeProgram('rust', program)).toMatchObject({
      kind: 'compileError',
      diagnostics: [expect.objectContaining({ message: expect.stringContaining(trait) })],
    });
  }
});

test('vectors of ready futures and wakers grow from empty storage', () => {
  const program = rustMain(
    `let mut futures = Vec::<Ready<i32>>::new();
    let mut wakers = Vec::<Waker>::new();
    println!("{} {}", futures.capacity(), wakers.capacity());
    futures.push(ready(7));
    wakers.push(Waker::noop().clone());
    let mut unit_futures = Vec::new();
    unit_futures.push(ready(()));
    println!("{} {} {}", futures.capacity(), wakers.capacity(), unit_futures.capacity());`,
    'use std::{future::{ready, Ready}, task::Waker};'
  );
  expect(executeProgram('rust', program)).toMatchObject({ kind: 'executed', stdout: '0 0\n4 4 8\n' });
});

test('size-dependent operations reject an inline compiler-generated future', () => {
  const items = `async fn task() -> i32 { 7 }
fn make_task() -> impl std::future::Future<Output = i32> { async { 8 } }`;
  for (const body of [
    'let tasks = vec![(Some(async { 7 }), 0)]; println!("{}", tasks.capacity());',
    'let mut tasks = Vec::with_capacity(3); tasks.push(async { 7 });',
    'let mut tasks = Vec::new(); tasks.push(async { 7 });',
    'let mut tasks = std::collections::VecDeque::new(); tasks.push_back(async { 7 });',
    'let task = || async { 7 }; let mut tasks = [task(), task()]; tasks.sort_by(|_, _| std::cmp::Ordering::Equal);',
    'let tasks = vec![task()]; println!("{}", tasks.capacity());',
    'let mut tasks = Vec::new(); tasks.push(Some(make_task()));',
  ]) {
    expect(executeProgram('rust', rustMain(body, items))).toMatchObject({
      kind: 'compileError',
      diagnostics: [
        expect.objectContaining({
          message: expect.stringContaining('Future の大きさが必要な操作は、この採点環境では使えません。'),
        }),
      ],
    });
  }
});

test('future values can be stored without an inline layout query', () => {
  const program = rustMain(
    `let tasks = vec![status()];
    let task = status();
    let mut references = Vec::new();
    references.push(&task);
    let mut boxed = Vec::new();
    boxed.push(Box::pin(status()));
    let mut ready = Vec::new();
    ready.push(ready_status(ready_status(9i32)));
    println!("{} {} {} {}", tasks.len(), references.capacity(), boxed.capacity(), ready.capacity());`,
    `async fn status() -> i32 { 7 }
fn ready_status<T>(value: T) -> impl std::future::Future<Output = T> { std::future::ready(value) }`
  );
  expect(executeProgram('rust', program)).toMatchObject({ kind: 'executed', stdout: '1 4 4 4\n' });
});

test('collection layout follows the implementation of a generic trait method', () => {
  const body = 'run(&Maker);';
  const items = `use std::future::{ready, Future};
    trait Make { fn make(&self) -> impl Future<Output = i32>; }
    struct Maker;
    fn run<T: Make>(maker: &T) {
        let list = vec![Some(maker.make())];
        let mut queue = std::collections::VecDeque::new();
        queue.push_back(maker.make());
        println!("{} {}", list.capacity(), queue.capacity());
    }`;
  const ready = rustMain(
    body,
    `${items}
    impl Make for Maker { fn make(&self) -> impl Future<Output = i32> { ready(9) } }`
  );
  expect(executeProgram('rust', ready)).toMatchObject({ kind: 'executed', stdout: '1 4\n' });

  const pending = rustMain(
    body,
    `${items}
    impl Make for Maker { fn make(&self) -> impl Future<Output = i32> { async { 9 } } }`
  );
  expect(executeProgram('rust', pending)).toMatchObject({
    kind: 'compileError',
    diagnostics: [expect.objectContaining({ message: expect.stringContaining('Future の大きさが必要な操作') })],
  });
});

test('collection layout follows consecutive calls to an opaque trait method', () => {
  const program = rustMain(
    'run(Counter(0));',
    `trait Step { fn step(self) -> impl Step; }
    struct Counter(u32);
    impl Step for Counter { fn step(self) -> impl Step { Counter(self.0 + 1) } }
    fn run<T: Step>(start: T) {
        let first = start.step();
        let second = first.step();
        let list = vec![Some(second.step())];
        println!("{} {}", list.len(), list.capacity());
    }`
  );
  expect(executeProgram('rust', program)).toMatchObject({ kind: 'executed', stdout: '1 1\n' });
});

test('owning vector iterators can consume values whose inline layouts are unmodeled', () => {
  const program = rustMain(
    `let count = vec![status(), status()].into_iter().count();
    let empty = Vec::<std::fs::Metadata>::new().into_iter().count();
    let kept: Vec<_> = vec![status()].into_iter().collect();
    println!("{} {} {}", count, empty, kept.len());`,
    'async fn status() -> i32 { 7 }'
  );
  expect(executeProgram('rust', program)).toMatchObject({ kind: 'executed', stdout: '2 0 1\n' });
});

test('ordered collection constructors accept native wrappers with unmodeled inline layouts', () => {
  const program = rustMain(
    `let map = BTreeMap::<i32, Metadata>::new();
    let default_map: BTreeMap<i32, Metadata> = Default::default();
    let set = BTreeSet::<Metadata>::new();
    let default_set: BTreeSet<Metadata> = Default::default();
    println!("{} {} {} {}", map.len(), default_map.len(), set.len(), default_set.len());`,
    'use std::{collections::{BTreeMap, BTreeSet}, fs::Metadata};'
  );
  expect(executeProgram('rust', program)).toMatchObject({ kind: 'executed', stdout: '0 0 0 0\n' });
});

test('an empty deque can be observed without knowing its element layout', () => {
  const program = rustMain(
    `let mut deque = VecDeque::<std::fs::Metadata>::new();
     let (front, back) = deque.as_slices();
     println!("{} {} {} {} {}", deque.len(), deque.is_empty(), front.len(), back.len(), deque.iter().count());
     deque.clear();
     assert!(deque.pop_front().is_none());`,
    'use std::collections::VecDeque;'
  );
  expect(executeProgram('rust', program)).toMatchObject({ kind: 'executed', stdout: '0 true 0 0 0\n' });
});

test('no-op deque mutations need no inline element layout', () => {
  const program = rustMain(
    `std::fs::write("report.txt", "data").unwrap();
     let mut deque = VecDeque::from([std::fs::metadata("report.txt").unwrap()]);
     println!("{}", deque.make_contiguous().len());
     deque.rotate_left(0);
     deque.rotate_right(1);
     println!("{} {}", deque.remove(2).is_none(), deque.len());`,
    'use std::collections::VecDeque;'
  );
  expect(executeProgram('rust', program)).toMatchObject({ kind: 'executed', stdout: '1\ntrue 1\n' });
});

test('empty and singleton sorts need no inline layout for their elements', () => {
  const program = rustMain(
    `let mut empty = Vec::<Metadata>::new();
    empty.sort_by(|_, _| unreachable!());
    let empty_entries: [(i32, Metadata); 0] = [];
    let empty_map = BTreeMap::from(empty_entries);
    let singleton = BTreeMap::from([(1, OpenOptions::new())]);
    println!("{} {} {}", empty.len(), empty_map.len(), singleton.len());`,
    'use std::{collections::BTreeMap, fs::{Metadata, OpenOptions}};'
  );
  expect(executeProgram('rust', program)).toMatchObject({ kind: 'executed', stdout: '0 0 1\n' });
});

test('opaque I/O wrappers reject collection capacity that needs their inline layout', () => {
  for (const type of ['std::fs::OpenOptions', 'std::fs::Metadata', 'std::io::Error']) {
    const program = rustMain(`println!("{}", Vec::<${type}>::new().capacity());`);
    expect(executeProgram('rust', program)).toMatchObject({
      kind: 'compileError',
      diagnostics: [expect.objectContaining({ message: expect.stringContaining('大きさが必要な操作') })],
    });
  }
});

test('stored standard types require their declared borrow lifetimes', () => {
  const imports = 'use std::{sync::MutexGuard, task::Context};';
  for (const declaration of [
    'struct Holder { context: Context }',
    'enum Holder { Locked(MutexGuard<i32>) }',
    "struct Holder { context: Context<'_> }",
  ]) {
    expect(executeProgram('rust', rustMain('', `${imports} ${declaration}`))).toMatchObject({
      kind: 'compileError',
      diagnostics: [expect.objectContaining({ message: expect.stringContaining('E0106') })],
    });
  }
  const program = rustMain(
    'println!("declared");',
    `${imports}
    struct Holder<'a> { context: Context<'a>, guard: MutexGuard<'a, i32> }
    fn borrow(_: &Context, _: MutexGuard<i32>) {}`
  );
  expect(executeProgram('rust', program)).toMatchObject({ kind: 'executed', stdout: 'declared\n' });
});

test('stored standard wrappers use their public Rust lifetime arity', () => {
  const imports = 'use std::{fmt::{DebugList, Formatter}, io::{StderrLock, StdinLock, StdoutLock}, thread::Scope};';
  const program = rustMain(
    'println!("declared");',
    `${imports}
    struct Stored<'a, 'b: 'a> {
        formatter: Formatter<'a>,
        builder: DebugList<'a, 'b>,
        input: StdinLock<'static>,
        output: StdoutLock<'static>,
        error: StderrLock<'static>,
        scope: Scope<'a, 'b>,
    }`
  );
  expect(executeProgram('rust', program)).toMatchObject({ kind: 'executed', stdout: 'declared\n' });
  for (const [declaration, code] of [
    ["struct Stored<'a> { scope: Scope<'a> }", 'E0107'],
    ['struct Stored { input: StdinLock }', 'E0106'],
    ["struct Stored<'a> { builder: DebugList<'a> }", 'E0107'],
  ]) {
    expect(executeProgram('rust', rustMain('', `${imports} ${declaration}`))).toMatchObject({
      kind: 'compileError',
      diagnostics: [expect.objectContaining({ message: expect.stringContaining(code) })],
    });
  }
});

test('written standard lifetimes participate in callback elision', () => {
  const imports = 'use std::{fmt::Formatter, io::{StderrLock, StdinLock, StdoutLock}, thread::Scope};';
  for (const [type, code] of [
    ['fn() -> StdinLock', 'E0106'],
    ['fn() -> StderrLock', 'E0106'],
    ["fn() -> Formatter<'_>", 'E0106'],
    ['Box<dyn Fn() -> StdoutLock>', 'E0106'],
    ['fn(&str, StdinLock) -> &str', 'E0106'],
    ["fn(&str) -> Scope<'static>", 'E0107'],
    ["fn(Scope<'static>)", 'E0107'],
    ["Box<dyn Fn() -> StdinLock<'static, 'static>>", 'E0107'],
  ]) {
    expect(executeProgram('rust', rustMain('', `${imports} struct Holder { callback: ${type} }`))).toMatchObject({
      kind: 'compileError',
      diagnostics: [expect.objectContaining({ message: expect.stringContaining(code) })],
    });
  }
  const program = rustMain(
    'println!("declared");',
    `${imports}
    struct Holder {
        factory: fn() -> StdinLock<'static>,
        one_input: fn(&str) -> StderrLock,
        explicit_scope: fn(Scope<'static, 'static>),
        lock_input: fn(StdoutLock) -> &str,
    }`
  );
  expect(executeProgram('rust', program)).toMatchObject({ kind: 'executed', stdout: 'declared\n' });
});

test('an existing task context keeps its waker lifetime when moved or borrowed', () => {
  const imports = `use std::task::{Context, Waker}; struct Wrapper<'a>(Context<'a>);`;
  const program = rustMain(
    'let waker = Waker::noop().clone(); keep(build(&waker)).waker().wake_by_ref();',
    `${imports}
    fn build<'a: 'b, 'b>(waker: &'a Waker) -> Context<'b> { Context::from_waker(waker) }
    fn keep<'a>(cx: Context<'a>) -> Context<'a> { cx }`
  );
  expect(executeProgram('rust', program).kind).toBe('executed');
  for (const [from, to] of [
    ["Context<'a>", "Context<'b>"],
    ["&'b Context<'a>", "&'b Context<'b>"],
    ["Wrapper<'a>", "Wrapper<'b>"],
  ]) {
    const shorten = rustMain('', `${imports} fn shorten<'a: 'b, 'b>(cx: ${from}) -> ${to} { cx }`);
    expect(executeProgram('rust', shorten).kind).toBe('compileError');
  }
});

test('an executor reborrowing a future pinned through a reference returns its output', () => {
  const program = `use std::future::Future;
use std::pin::Pin;
use std::task::{Context, Poll, Waker};
fn block_on<F: Future>(mut f: F) -> F::Output {
    let mut cx = Context::from_waker(Waker::noop());
    let mut p = unsafe { Pin::new_unchecked(&mut f) };
    let q = p.as_mut();
    if let Poll::Ready(v) = q.poll(&mut cx) { return v; }
    panic!()
}
fn main() { println!("{}", block_on(std::future::ready(3))); }`;
  expect(executeProgram('rust', program)).toMatchObject({ kind: 'executed', stdout: '3\n' });
});

test.each([
  ['a parameter without the lifetime the return type names', "fn f<'a>(x: &'a str, y: &str) -> &'a str { y }", 'E0621'],
  ['a lifetime with no bound to the returned one', "fn f<'a, 'b>(x: &'a str, y: &'b str) -> &'a str { y }", "'b: 'a"],
  [
    'a method returning another parameter than self',
    "struct S<'a> { t: &'a str }\nimpl<'a> S<'a> { fn f(&self, o: &str) -> &str { o } }",
    'ライフタイムが足りません',
  ],
  ['a declared bound', "fn f<'a, 'b: 'a>(x: &'a str, y: &'b str) -> &'a str { y }", undefined],
  [
    'a field whose lifetime the type of self implies',
    "struct S<'a> { t: &'a str }\nimpl<'a> S<'a> { fn f(&self, o: &str) -> &str { self.t } }",
    undefined,
  ],
  [
    'an elided lifetime that normalizing copies to several places',
    'fn f(it: &mut std::iter::Peekable<std::slice::Iter<i32>>) { let _x = it.peek(); }',
    undefined,
  ],
  ["a bound's reference to a type parameter without T: 'a", "fn f<'a, T>(g: impl Fn(&'a T) -> &'a T) {}", 'E0309'],
  [
    "a bound's reference to a type parameter a parameter implies",
    "fn f<'a, T>(x: &'a T, g: impl Fn(&'a T)) {}",
    undefined,
  ],
  [
    'an implied static bound outlives a named callback input',
    "fn f<'a, T>(x: &'static T, g: impl Fn(&'a T)) {}",
    undefined,
  ],
  ['a static callback input without a type bound', "fn f<T>(g: impl Fn(&'static T)) {}", 'E0310'],
])('checks the lifetimes a function body relates against its signature: %s', (_name, items, error) => {
  const execution = executeProgram('rust', rustMain('', items));
  if (error === undefined) expect(execution.kind).toBe('executed');
  else {
    expect(execution).toMatchObject({
      kind: 'compileError',
      diagnostics: [expect.objectContaining({ message: expect.stringContaining(error) })],
    });
  }
});

// The expected text is what rustc 1.99.1 (edition 2024) prints for the same program.
test('Option and Result methods drop discarded arguments and transfer the selected values', () => {
  const program = rustMain(
    `    let chosen = Some(D(1)).unwrap_or(D(2));
    println!("keep {}", chosen.0);
    let other: Result<D, D> = Err(D(3));
    let right: Result<D, D> = Ok(D(4));
    drop(other.and(right));
    drop(Some(D(5)).xor(Some(D(6))));
    drop(Some(D(7)).map_or(D(8), |v| { println!("map {}", v.0); D(9) }));`,
    'struct D(i32);\nimpl Drop for D { fn drop(&mut self) { println!("drop {}", self.0); } }'
  );
  expect(executeProgram('rust', program)).toMatchObject({
    kind: 'executed',
    stdout: 'drop 2\nkeep 1\ndrop 4\ndrop 3\ndrop 5\ndrop 6\nmap 7\ndrop 7\ndrop 8\ndrop 9\ndrop 1\n',
  });
});

test('iterating an owned Result drops its error when conversion starts', () => {
  const program = rustMain(
    `let result: Result<i32, D> = Err(D(1));
     for _ in &result {}
     println!("borrowed");
     for _ in result {}
     let items = [Err(D(2)), Ok(7)];
     println!("{:?}", items.into_iter().flatten().next());`,
    'struct D(i32); impl Drop for D { fn drop(&mut self) { println!("drop {}", self.0); } }'
  );
  expect(executeProgram('rust', program)).toMatchObject({
    kind: 'executed',
    stdout: 'borrowed\ndrop 1\ndrop 2\nSome(7)\n',
    uncaughtException: undefined,
  });
});

// The expected text is what rustc 1.99.1 (edition 2024) prints for the same program.
test('a panicking vacant entry callback drops its captures before the entry key', () => {
  const program = rustMain(
    `    let _ = std::thread::spawn(|| {
        let mut map = std::collections::BTreeMap::<Key, i32>::new();
        let probe = Probe;
        map.entry(Key(1)).or_insert_with(move || { let _keep = &probe; panic!("callback"); });
    }).join();`,
    `#[derive(PartialEq, Eq, PartialOrd, Ord)] struct Key(i32);
impl Drop for Key { fn drop(&mut self) { println!("key"); } }
struct Probe;
impl Drop for Probe { fn drop(&mut self) { println!("probe"); } }`
  );
  for (const source of [program, program.replace('or_insert_with(move ||', 'or_insert_with_key(move |_|')]) {
    expect(executeProgram('rust', source)).toMatchObject({ kind: 'executed', stdout: 'probe\nkey\n' });
  }
});

test('an occupied entry drops a boxed default without calling it', () => {
  const program = rustMain(
    `    let mut map = std::collections::BTreeMap::from([(1, 2)]);
    let probe = Probe;
    let default: Box<dyn FnOnce() -> i32> = Box::new(move || { let _keep = &probe; panic!("unexpected call"); });
    println!("{}", map.entry(1).or_insert_with(default));`,
    'struct Probe; impl Drop for Probe { fn drop(&mut self) { println!("drop"); } }'
  );
  expect(executeProgram('rust', program)).toMatchObject({ kind: 'executed', stdout: 'drop\n2\n' });
});

test('a vacant entry stays empty when its default callback destructor panics', () => {
  const program = rustMain(
    `    let map = Arc::new(Mutex::new(BTreeMap::<i32, i32>::new()));
    let copy = map.clone();
    let worker = std::thread::spawn(move || {
        let mut locked = copy.lock().unwrap();
        let probe = Probe;
        locked.entry(1).or_insert_with(move || { let _keep = &probe; 7 });
    });
    println!("{}", worker.join().is_err());
    map.clear_poison();
    println!("{}", map.lock().unwrap().contains_key(&1));`,
    `use std::{collections::BTreeMap, sync::{Arc, Mutex}};
struct Probe;
impl Drop for Probe { fn drop(&mut self) { panic!("capture"); } }`
  );
  expect(executeProgram('rust', program)).toMatchObject({ kind: 'executed', stdout: 'true\nfalse\n' });
});

test('a cell stores its update only after the callback capture has been dropped', () => {
  const program = rustMain(
    `for fail in [false, true] {
        let _ = std::thread::spawn(move || {
            let cell = Cell::new(1);
            let _observe = Observe(&cell);
            let reset = Reset(&cell, fail);
            cell.update(move |n| { let _keep = &reset; n + 1 });
        }).join();
    }`,
    `use std::cell::Cell;
struct Observe<'a>(&'a Cell<i32>);
impl Drop for Observe<'_> {
    fn drop(&mut self) { println!("cell {}", self.0.get()); }
}
struct Reset<'a>(&'a Cell<i32>, bool);
impl Drop for Reset<'_> {
    fn drop(&mut self) {
        println!("drop {}", self.0.get());
        if self.1 { panic!("reset"); }
        self.0.set(9);
    }
}`
  );
  expect(executeProgram('rust', program)).toMatchObject({
    kind: 'executed',
    stdout: 'drop 1\ncell 2\ndrop 1\ncell 1\n',
  });
});

test('option callbacks finish dropping their captures before insertion or removal', () => {
  const program = rustMain(
    `for initial in [None, Some(7)] {
        let slot = Arc::new(Mutex::new(initial));
        let shared = slot.clone();
        let worker = std::thread::spawn(move || {
            let mut value = shared.lock().unwrap();
            let probe = Probe;
            if value.is_some() {
                value.take_if(move |_| { let _keep = &probe; true });
            } else {
                value.get_or_insert_with(move || { let _keep = &probe; 7 });
            }
        });
        println!("{}", worker.join().is_err());
        slot.clear_poison();
        println!("{:?}", *slot.lock().unwrap());
    }`,
    `use std::sync::{Arc, Mutex};
struct Probe;
impl Drop for Probe { fn drop(&mut self) { panic!("capture"); } }`
  );
  expect(executeProgram('rust', program)).toMatchObject({ kind: 'executed', stdout: 'true\nNone\ntrue\nSome(7)\n' });
});

test('a folding iterator drops its accumulator once when fetching or folding panics', () => {
  const program = rustMain(
    `    let _ = std::thread::spawn(|| {
        [1, 2].into_iter().map(|n| if n == 1 { D(1) } else { panic!("next") }).reduce(|a, _| a);
    }).join();
    let _ = std::thread::spawn(|| {
        [1].into_iter().fold(D(2), |_a, _| panic!("callback"));
    }).join();`,
    'struct D(i32);\nimpl Drop for D { fn drop(&mut self) { println!("drop {}", self.0); } }'
  );
  expect(executeProgram('rust', program)).toMatchObject({ kind: 'executed', stdout: 'drop 1\ndrop 2\n' });
});

test('flatten drops exhausted owned iterators and keeps borrowed iterators alive', () => {
  const program = rustMain(
    `    let mut borrowed = I(3);
    println!("count {}", vec![I(1), I(2)].into_iter().flatten().count());
    println!("borrow {}", vec![&mut borrowed].into_iter().flatten().count());
    println!("flat {}", vec![4, 5].into_iter().flat_map(|x| I(x)).count());
    let mut nums = vec![vec![1, 2, 3]].into_iter().flatten();
    println!("{:?} {:?} {:?}", nums.next_back(), nums.next(), nums.next_back());`,
    `struct I(i32);
impl Iterator for I { type Item = i32; fn next(&mut self) -> Option<i32> { None } }
impl Drop for I { fn drop(&mut self) { println!("drop {}", self.0); } }`
  );
  expect(executeProgram('rust', program)).toMatchObject({
    kind: 'executed',
    stdout: 'drop 1\ndrop 2\ncount 0\nborrow 0\ndrop 4\ndrop 5\nflat 0\nSome(3) Some(1) Some(2)\ndrop 3\n',
  });
});

// The expected text is what rustc 1.99.1 (edition 2024) prints for the same program.
test('a panicking adapter clone drops completed fields in reverse initialization order', () => {
  const program = rustMain(
    `    let _ = std::thread::spawn(|| {
        let bad = Bad;
        let a = vec![D(1)].into_iter().map(move |_| { let _ = &bad; });
        let _ = a.clone();
    }).join();
    let _ = std::thread::spawn(|| {
        let captured = D(5);
        let a = vec![D(4)].into_iter().scan(Bad, move |_, _| { let _ = &captured; Some(0) });
        let _ = a.clone();
    }).join();`,
    `#[derive(Clone)] struct D(i32);
impl Drop for D { fn drop(&mut self) { println!("drop {}", self.0); } }
struct Bad;
impl Clone for Bad { fn clone(&self) -> Self { panic!("clone"); } }`
  );
  expect(executeProgram('rust', program)).toMatchObject({
    kind: 'executed',
    stdout: 'drop 1\ndrop 1\ndrop 5\ndrop 4\ndrop 4\ndrop 5\n',
  });
});

// The expected text is what rustc 1.99.1 (edition 2024) prints for the same program.
test('seeded iterators drop pending elements and transfer the ones they yield', () => {
  const program = rustMain(
    `    drop(std::iter::repeat(D(1)));
    let zero = std::iter::repeat_n(D(2), 0);
    println!("zero");
    drop(zero);
    let mut short = std::iter::repeat_n(D(3), 2);
    drop(short.next());
    println!("one left");
    drop(short);
    let mut full = std::iter::repeat_n(D(4), 1);
    let last = full.next();
    drop(full);
    println!("last");
    drop(last);
    let mut it = std::iter::successors(Some(D(5)), |x| Some(D(x.0 + 1)));
    let first = it.next();
    drop(it);
    println!("first");
    drop(first);`,
    '#[derive(Clone)] struct D(i32);\nimpl Drop for D { fn drop(&mut self) { println!("drop {}", self.0); } }'
  );
  expect(executeProgram('rust', program)).toMatchObject({
    kind: 'executed',
    stdout: 'drop 1\ndrop 2\nzero\ndrop 3\none left\ndrop 3\nlast\ndrop 4\ndrop 6\nfirst\ndrop 5\n',
  });
});

// The expected text is what rustc 1.99.1 (edition 2024) prints for the same program.
test('an iterator that owns its elements drops those it has not yielded when it goes', () => {
  const program = rustMain(
    `    let first = vec![D(1), D(2), D(3)].into_iter().next();
    println!("after");
    for d in vec![D(6), D(7)] { if d.0 == 6 { break; } }
    println!("end {}", first.is_some());`,
    'struct D(i32);\nimpl Drop for D { fn drop(&mut self) { println!("drop {}", self.0); } }'
  );
  expect(executeProgram('rust', program)).toMatchObject({
    kind: 'executed',
    stdout: 'drop 2\ndrop 3\nafter\ndrop 6\ndrop 7\nend true\ndrop 1\n',
  });
});

test('a retried match guard checks earlier moves and rebinds each alternative', () => {
  const program = rustMain(`let owned = String::from("ok");
    match Some((1, 2)) {
        Some((x, _) | (_, x)) if let s = owned && x == 2 => println!("{s}"),
        _ => {}
    }`);
  expect(executeProgram('rust', program)).toMatchObject({
    kind: 'compileError',
    diagnostics: [expect.objectContaining({ message: expect.stringMatching(/owned.*ムーブ/) })],
  });
  expect(executeProgram('rust', program.replace('let s = owned', 'let ref s = owned'))).toMatchObject({
    kind: 'executed',
    stdout: 'ok\n',
  });
});

test('a closure keeps a guard in its captured storage until the owner drops it', () => {
  const program = rustMain(`let mutex = std::sync::Mutex::new(1);
    let mut held = Vec::new();
    let mut save = || { held.push(mutex.lock().unwrap()); };
    save();
    println!("{}", mutex.try_lock().is_ok());
    drop(held);
    println!("{}", mutex.try_lock().is_ok());`);
  expect(executeProgram('rust', program)).toMatchObject({ kind: 'executed', stdout: 'false\ntrue\n' });
});

test('an owning iterator keeps its RefCell borrow active until it drops the guard', () => {
  const program = rustMain(`    let cell = std::cell::RefCell::new(1);
    let it = std::iter::once(cell.borrow_mut());
    drop(it);
    println!("{}", *cell.borrow());
    let it = vec![cell.borrow_mut()].into_iter();
    cell.borrow();
    drop(it);`);
  expect(executeProgram('rust', program)).toMatchObject({
    kind: 'executed',
    stdout: '1\n',
    uncaughtException: expect.stringContaining('RefCell already mutably borrowed'),
  });
});

// The expected text is what rustc 1.99.1 (edition 2024) prints for the same program.
test('a generic associated type takes its own type arguments in signatures and paths', () => {
  const program = rustMain(
    `    let v: <VecMaker as Container>::Item<u8> = VecMaker.wrap(3u8);
    println!("{:?} {:?} {:?}", make(&VecMaker), make(&OptMaker), v);`,
    `use std::fmt::Debug;
trait Container { type Item<T>: Debug where T: Debug; fn wrap<T: Debug>(&self, v: T) -> Self::Item<T>; }
struct VecMaker;
impl Container for VecMaker { type Item<T> = Vec<T> where T: Debug; fn wrap<T: Debug>(&self, v: T) -> Vec<T> { vec![v] } }
struct OptMaker;
impl Container for OptMaker { type Item<T> = Option<T> where T: Debug; fn wrap<T: Debug>(&self, v: T) -> Self::Item<T> { Some(v) } }
fn make<C: Container>(c: &C) -> C::Item<i32> { c.wrap(5) }`
  );
  expect(executeProgram('rust', program)).toMatchObject({ kind: 'executed', stdout: '[5] Some(5) [3]\n' });
});

test('a const parameter on an associated type is diagnosed at its declaration', () => {
  const program = 'trait Family {\n    type Item<const N: usize>;\n}\nfn main() {}';
  expect(executeProgram('rust', program)).toMatchObject({
    kind: 'compileError',
    diagnostics: [{ row: 1, message: '関連型自身の const 型引数は、この採点環境では使えません。' }],
  });
});

test('an empty capture list accepts owned named inputs and detects hidden input lifetimes', () => {
  const program = rustMain(
    '    println!("{:?}", len(String::from("abc")));',
    'fn len(s: String) -> impl std::fmt::Debug + use<> { s.len() }'
  );
  expect(executeProgram('rust', program)).toMatchObject({ kind: 'executed', stdout: '3\n' });
  const partial = rustMain(
    '',
    `struct Text<'a>(&'a str);
fn len(s: Text) -> impl std::fmt::Debug + use<> { s.0.len() }`
  );
  expect(executeProgram('rust', partial)).toMatchObject({
    kind: 'compileError',
    diagnostics: [expect.objectContaining({ message: expect.stringContaining('use<...>') })],
  });
});

test('precise capture lists distinguish placeholder and default trait-object lifetimes', () => {
  const program = rustMain('', "fn size(_: Box<dyn std::fmt::Debug + '_>) -> impl std::fmt::Debug + use<> { 1 }");
  expect(executeProgram('rust', program)).toMatchObject({
    kind: 'compileError',
    diagnostics: [expect.objectContaining({ message: expect.stringContaining('use<...>') })],
  });
  expect(executeProgram('rust', program.replace(" + '_", '')).kind).toBe('executed');
});

test('a trait-object alias preserves its lifetime argument in a precise capture list', () => {
  const program = rustMain(
    '',
    `type Obj<'a> = Box<dyn std::fmt::Debug + 'a>;
fn size(_: Option<Obj<'static>>) -> impl std::fmt::Debug + use<> { 1 }`
  );
  expect(executeProgram('rust', program).kind).toBe('executed');
  for (const alias of ["Obj<'_>", 'Obj']) {
    expect(executeProgram('rust', program.replace("Obj<'static>", alias))).toMatchObject({
      kind: 'compileError',
      diagnostics: [expect.objectContaining({ message: expect.stringContaining('use<...>') })],
    });
  }
});

test('retrying a generic bound preserves a type alias lifetime diagnostic', () => {
  const program = 'trait Marker<T> {} fn check<T: Marker<Bad>, U: Copy>() {} type Bad = &str; fn main() {}';
  expect(executeProgram('rust', program)).toMatchObject({
    kind: 'compileError',
    diagnostics: [expect.objectContaining({ message: expect.stringContaining('E0106') })],
  });
});

test('precise capture lists distinguish callable alias arguments from lifetimes bound by the callable', () => {
  const program = rustMain(
    '',
    `type Callback<'a> = fn(&'a i32);
fn f(_: Callback) -> impl std::fmt::Debug + use<> { 1 }`
  );
  for (const input of ['Callback', "Callback<'_>"]) {
    expect(executeProgram('rust', program.replace('_: Callback', `_: ${input}`))).toMatchObject({
      kind: 'compileError',
      diagnostics: [expect.objectContaining({ message: expect.stringContaining('use<...>') })],
    });
  }
  for (const input of ["Callback<'static>", 'fn(&i32)']) {
    expect(executeProgram('rust', program.replace('_: Callback', `_: ${input}`)).kind).toBe('executed');
  }
});

test('type alias defaults use the alias lifetime while written arguments keep the caller lifetime', () => {
  const program = `type Obj<'a, T = Box<dyn std::fmt::Debug + 'a>, U = T> = (fn(&'a ()), T, U);
fn size(_: Option<Obj<'_>>) -> impl std::fmt::Debug + use<> { 1 }
fn explicit<'a>(_: Obj<'static, Box<dyn std::fmt::Debug + 'a>>) -> impl std::fmt::Debug + use<'a> { 1 }
fn main() {}`;
  for (const alias of ["Obj<'_>", 'Obj']) {
    expect(executeProgram('rust', program.replace("Option<Obj<'_>>", `Option<${alias}>`))).toMatchObject({
      kind: 'compileError',
      diagnostics: [expect.objectContaining({ row: 1, message: expect.stringContaining('use<...>') })],
    });
  }
  expect(executeProgram('rust', program.replace("Option<Obj<'_>>", "Option<Obj<'static>>")).kind).toBe('executed');
});

test('trait methods require type-outlives bounds to follow from the declaration or signature', () => {
  const program = `trait T { fn f<'a, A: 'a, B>(&'a self); }
struct S;
impl T for S { fn f<'b, X, Y>(&'b self) where Y: 'b {} }
fn main() {}`;
  expect(executeProgram('rust', program)).toMatchObject({
    kind: 'compileError',
    diagnostics: [expect.objectContaining({ message: expect.stringContaining('E0276') })],
  });
  expect(executeProgram('rust', program.replace("where Y: 'b", "where X: 'b")).kind).toBe('executed');
  const implied = program.replace("&'a self", "&'a self, _: &'a B").replace("&'b self", "&'b self, _: &'b Y");
  expect(executeProgram('rust', implied).kind).toBe('executed');
});

test('trait method outlives predicates resolve transparent aliases and collection arguments', () => {
  const program = `type Alias<T> = T;
trait Task { fn f<'a, A, B>(&'a self) where Alias<A>: 'a; }
struct S;
impl Task for S { fn f<'b, X, Y>(&'b self) where X: 'b {} }
fn main() {}`;
  for (const wrapper of ['Alias', 'Vec']) {
    expect(executeProgram('rust', program.replace('where Alias<A>', `where ${wrapper}<A>`)).kind).toBe('executed');
    expect(executeProgram('rust', program.replace('where X:', `where ${wrapper}<Y>:`))).toMatchObject({
      kind: 'compileError',
      diagnostics: [expect.objectContaining({ message: expect.stringContaining('E0276') })],
    });
  }
});

test('trait methods compare static requirements on a parameter and the types that contain it', () => {
  const program = `type Alias<T> = (T,);
trait T { fn f<X>(&self) where Vec<X>: 'static; }
struct S;
impl T for S { fn f<Y>(&self) where Y: 'static {} }
fn main() {}`;
  expect(executeProgram('rust', program).kind).toBe('executed');
  for (const wrapper of ['Vec<Y>', '(Y,)', 'Alias<Y>']) {
    const stronger = program.replace(" where Vec<X>: 'static", '').replace('where Y:', `where ${wrapper}:`);
    expect(executeProgram('rust', stronger)).toMatchObject({
      kind: 'compileError',
      diagnostics: [expect.objectContaining({ message: expect.stringContaining('E0276') })],
    });
  }
});

test('a trait bound on a composite method parameter implies its static supertrait', () => {
  const program = `type Wrapper<T> = (T,);
trait Owned: 'static {}
impl<X: 'static> Owned for Vec<X> {}
trait T { fn f<X>(&self) where Vec<X>: Owned; }
struct S;
impl T for S { fn f<Y: 'static>(&self) {} }
fn main() {}`;
  for (const wrapper of ['Vec<X>', '(X,)', 'Wrapper<X>']) {
    const method = program.replaceAll('Vec<X>', wrapper);
    expect(executeProgram('rust', method).kind).toBe('executed');
    expect(executeProgram('rust', method.replace("trait Owned: 'static", 'trait Owned'))).toMatchObject({
      kind: 'compileError',
      diagnostics: [expect.objectContaining({ message: expect.stringContaining('E0276') })],
    });
  }
});

test('a callable alias diagnoses a lifetime substitution captured by a nested binder', () => {
  const program = `type C<'x> = dyn for<'a> Fn(&'a str) -> &'x str;
trait T { fn f<'a>(&self, _: Box<C<'a>>) -> &'a str; }
struct S;
impl T for S { fn f<'b>(&self, _: Box<C<'b>>) -> &'b str { "ok" } }
fn main() {}`;
  expect(executeProgram('rust', program)).toMatchObject({
    kind: 'compileError',
    diagnostics: [expect.objectContaining({ row: 1, message: expect.stringContaining('この採点環境では使えません') })],
  });
  const distinct = program.replace("for<'a> Fn(&'a str)", "for<'n> Fn(&'n str)");
  expect(executeProgram('rust', distinct).kind).toBe('executed');
  const outside = rustMain(
    '',
    `type Pair<'x> = (for<'a> fn(&'a str), &'x str);
fn use_pair<'a>(_: Pair<'a>) {}`
  );
  expect(executeProgram('rust', outside).kind).toBe('executed');
});

test('callable alias type arguments diagnose capture of free lifetimes only', () => {
  const explicit = `type C<R> = dyn for<'a> Fn(&'a str) -> R;
trait T { fn f<'a>(&self, _: Box<C<&'a str>>) -> &'a str; }
struct S;
impl T for S { fn f<'b>(&self, _: Box<C<&'b str>>) -> &'b str { "ok" } }
fn main() {}`;
  const defaulted = explicit
    .replace('C<R>', "C<'x, R = &'x str>")
    .replace("C<&'a str>", "C<'a>")
    .replace("C<&'b str>", "C<'b>");
  for (const program of [explicit, defaulted]) {
    expect(executeProgram('rust', program)).toMatchObject({
      kind: 'compileError',
      diagnostics: [
        expect.objectContaining({ row: 1, message: expect.stringContaining('この採点環境では使えません') }),
      ],
    });
    const distinct = program.replace("for<'a> Fn(&'a str)", "for<'n> Fn(&'n str)");
    expect(executeProgram('rust', distinct).kind).toBe('executed');
  }
  const bound = rustMain(
    '',
    `type C<R> = dyn for<'a> Fn(&'a str) -> R;
fn f(_: Box<C<for<'a> fn(&'a str)>>) {}`
  );
  expect(executeProgram('rust', bound).kind).toBe('executed');
});

function gatBoundProgram(declared: string, written: string): string {
  return `trait Family { type Item<${declared}>; }
struct F;
impl Family for F { type Item<${written}; }
fn main() {}`;
}

test('generic associated type implementations honor the parameter bounds in their trait', () => {
  for (const written of ['U: Clone> = U', 'U> = U where U: Copy']) {
    expect(executeProgram('rust', gatBoundProgram('T', written))).toMatchObject({
      kind: 'compileError',
      diagnostics: [expect.objectContaining({ message: expect.stringContaining('E0276') })],
    });
  }
  expect(executeProgram('rust', gatBoundProgram('T: Copy', 'U> = U where U: Copy + Clone')).kind).toBe('executed');
  expect(executeProgram('rust', gatBoundProgram('T: Copy', 'U> = U where U: Clone')).kind).toBe('compileError');
});

test('trait impls can use lifetime relations implied by their self type', () => {
  const items = `trait Rel<'a, 'b: 'a> {}
struct Pair<'a, 'b>(&'a &'b i32);
impl<'a, 'b> Rel<'a, 'b> for Pair<'a, 'b> {}
impl<'a, 'b> Rel<'a, 'b> for &'a &'b i32 {}`;
  expect(executeProgram('rust', rustMain('', items)).kind).toBe('executed');
  expect(
    executeProgram('rust', rustMain('', items.replace("for &'a &'b i32", "for (&'a i32, &'b i32)")))
  ).toMatchObject({
    kind: 'compileError',
    diagnostics: [expect.objectContaining({ message: expect.stringContaining('E0478') })],
  });
});

test('a raw borrow of an unprojected raw dereference preserves its pointer', () => {
  const program = rustMain(`let fixed = 5;
    let mut changed = 7;
    let shared = &raw const *(&raw const fixed);
    let unique = &raw mut *(&raw mut changed);
    let p = std::ptr::null::<i32>();
    let q = &raw const *p;
    unsafe { *unique += *shared; }
    println!("{} {}", q.is_null(), changed);`);
  expect(executeProgram('rust', program)).toMatchObject({
    kind: 'executed',
    stdout: 'true 12\n',
    uncaughtException: undefined,
  });
});

test('null pointer constructors reject pointees that require metadata', () => {
  for (const constructor of ['null', 'null_mut']) {
    for (const pointee of ['[u8]', 'str', 'std::path::Path']) {
      const program = rustMain(`let _ = std::ptr::${constructor}::<${pointee}>();`);
      expect(executeProgram('rust', program)).toMatchObject({
        kind: 'compileError',
        diagnostics: [expect.objectContaining({ message: expect.stringContaining('Sized') })],
      });
    }
  }
});

test('constant evaluation can check whether a modeled raw pointer is null', () => {
  const program = rustMain(
    'println!("{EMPTY} {MUT_EMPTY} {LOCAL}");',
    `const EMPTY: bool = std::ptr::null::<i32>().is_null();
     const MUT_EMPTY: bool = std::ptr::null_mut::<i32>().is_null();
     const LOCAL: bool = { let value = 1; (&raw const value).is_null() };`
  );
  expect(executeProgram('rust', program)).toMatchObject({ kind: 'executed', stdout: 'true true false\n' });
});

test('extending a vector stores yielded borrows and releases iterator callback borrows', () => {
  const program = rustMain(
    `    let label = String::from("label"); let mut out = Vec::new();
    { let prefix = String::from("prefix"); out.extend((0..1).map(|_| { print!("{}", prefix); D(&label) })); }
    drop(out);`,
    `struct D<'a>(&'a String); impl<'a> Drop for D<'a> { fn drop(&mut self) { println!("{}", self.0); } }`
  );
  expect(executeProgram('rust', program)).toMatchObject({
    kind: 'executed',
    stdout: 'prefixlabel\n',
    uncaughtException: undefined,
  });
  expect(executeProgram('rust', program.replace('D(&label)', 'D(&prefix)')).kind).toBe('compileError');
});

function runTraitObjectFactory(signature: string): ReturnType<typeof executeProgram> {
  return executeProgram('rust', rustMain('', `trait Label<'a> {} type Factory = ${signature};`));
}

test('callable elision counts the arguments written on type-only aliases', () => {
  const program = rustMain(
    '',
    `trait Label<'a> {} type Twice<T> = (T, T); type Callback<T> = fn(T);
type Static = &'static i32;
type F = fn(Twice<&i32>) -> Box<dyn Label>;
type G = fn(Callback<&'static i32>) -> Box<dyn Label>;`
  );
  expect(executeProgram('rust', program).kind).toBe('executed');
  for (const signature of ['fn() -> Callback<Box<dyn Label>>', 'fn(Static) -> Box<dyn Label>']) {
    expect(executeProgram('rust', program.replace('fn(Twice<&i32>) -> Box<dyn Label>', signature))).toMatchObject({
      kind: 'compileError',
      diagnostics: [expect.objectContaining({ message: expect.stringContaining('E0106') })],
    });
  }
});

test('return lifetime elision treats repeated borrows in one parameter as one named lifetime', () => {
  const statements = 'let a = 3; let b = 5; println!("{} {}", first(("hello", "world")), choose((&a, &b), true));';
  const items = `fn first<'a>(p: (&'a str, &'a str)) -> &str { p.0 }
fn choose<'a>(p: (&'a i32, &'a i32), second: bool) -> &i32 { if second { p.1 } else { p.0 } }`;
  expect(executeProgram('rust', rustMain(statements, items))).toMatchObject({ kind: 'executed', stdout: 'hello 5\n' });
  for (const signature of [
    "fn distinct<'a, 'b>(p: (&'a i32, &'b i32)) -> &i32 { p.0 }",
    'fn anonymous(p: (&i32, &i32)) -> &i32 { p.0 }',
    "fn separate<'a>(a: &'a i32, b: &'a i32) -> &i32 { a }",
  ]) {
    expect(executeProgram('rust', rustMain('', signature))).toMatchObject({
      kind: 'compileError',
      diagnostics: [expect.objectContaining({ message: expect.stringContaining('E0106') })],
    });
  }
});

test('an elided result follows the lifetimes written on a type alias', () => {
  const program = rustMain(
    `let actual = String::from("payload");
    let text = actual.as_str();
    println!("{} {} {} {}", named(("tag", text)), generic(("tag", text)), anonymous(("tag", text)), twin((text, text)));`,
    `type Tagged<'a> = (&'static str, &'a str);
type TaggedValue<T> = (&'static str, T);
type Twin<'a> = (&'a str, &'a str);
fn named<'a>(p: Tagged<'a>) -> &str { p.1 }
fn generic(p: TaggedValue<&str>) -> &str { p.1 }
fn anonymous(p: Tagged<'_>) -> &str { p.1 }
fn twin(p: Twin<'_>) -> &str { p.0 }`
  );
  expect(executeProgram('rust', program)).toMatchObject({
    kind: 'executed',
    stdout: 'payload payload payload payload\n',
  });
});

test('alias lifetime arity is checked on struct expressions and associated calls', () => {
  const program = rustMain(
    '    println!("{}", Alias::make().n + Alias { n: 2 }.n);\n    let _ = EventAlias::Done { n: 1 };\n    let _ = events::Record { n: 4 };',
    `struct Record { n: i32 }
impl Record { fn make() -> Self { Record { n: 1 } } } type Alias = Record;
enum Event { Done { n: i32 } } type EventAlias = Event;
mod events { pub struct Record { pub n: i32 } }`
  );
  expect(executeProgram('rust', program)).toMatchObject({ kind: 'executed', stdout: '3\n' });
  for (const use of ['Alias::make', 'Alias {', 'EventAlias::Done']) {
    expect(executeProgram('rust', program.replace(use, use.replace('Alias', "Alias::<'static>")))).toMatchObject({
      kind: 'compileError',
      diagnostics: [expect.objectContaining({ message: expect.stringContaining('E0107') })],
    });
  }
});

test('alias arguments written outside a callable must declare their lifetimes', () => {
  const program = rustMain(
    '',
    `type Reader<'a> = fn() -> &'a str;
type Use<T = Reader<'static>> = Option<T>;
type Callback = fn(Reader) -> &str;`
  );
  expect(executeProgram('rust', program).kind).toBe('executed');
  for (const input of ['Reader', "Reader<'_>", "Reader<'missing>"]) {
    expect(executeProgram('rust', program.replace("Reader<'static>", input)).kind).toBe('compileError');
  }
  const typeArg = program
    .replace("Reader<'a> = fn() -> &'a str", 'Reader<T> = fn() -> T')
    .replace("Reader<'static>", 'Reader<&str>');
  expect(executeProgram('rust', typeArg.replace('type Callback = fn(Reader) -> &str;', ''))).toMatchObject({
    kind: 'compileError',
    diagnostics: [expect.objectContaining({ message: expect.stringContaining('E0106') })],
  });
});

test('an alias declaration checks the lifetimes in unused callable defaults', () => {
  const program = rustMain('', 'type Alias<T = fn(&str) -> &str> = Option<T>; type Override = Alias<i32>;');
  expect(executeProgram('rust', program).kind).toBe('executed');
  for (const fn of ['fn() -> &str', 'Box<dyn Fn() -> &str>']) {
    expect(executeProgram('rust', program.replace('fn(&str) -> &str', fn))).toMatchObject({
      kind: 'compileError',
      diagnostics: [expect.objectContaining({ message: expect.stringContaining('E0106') })],
    });
  }
});

test('an outer callable supplies lifetimes written in a callable alias argument', () => {
  const program = rustMain(
    '',
    `trait Label<'a> {} type Reader<T> = fn() -> T;
type Factory = fn(&i32) -> Reader<Box<dyn Label>>;`
  );
  for (const alias of ['fn() -> T', 'Box<dyn Fn() -> T>']) {
    expect(executeProgram('rust', program.replace('fn() -> T', alias)).kind).toBe('executed');
  }
  expect(
    executeProgram('rust', program.replace('Reader<Box<dyn Label>>', 'Reader<fn() -> Box<dyn Label>>'))
  ).toMatchObject({
    kind: 'compileError',
    diagnostics: [expect.objectContaining({ message: expect.stringContaining('E0106') })],
  });
});

test('one omitted alias lifetime can supply a callable result even if its definition repeats it', () => {
  const program = rustMain(
    '',
    `trait Pair<'a, 'b> {} trait Label<'a> {}
type Both<'a> = Box<dyn Pair<'a, 'a>>;
type Factory = fn(Both) -> Box<dyn Label>;`
  );
  for (const input of ['Both', "Both<'_>", "Both<'static>"]) {
    expect(executeProgram('rust', program.replace('fn(Both)', `fn(${input})`)).kind).toBe('executed');
  }
  expect(executeProgram('rust', program.replace('fn(Both)', 'fn(Both, Both)')).kind).toBe('compileError');
});

test('callable outputs infer trait lifetime arguments from a single input', () => {
  for (const signature of [
    'fn(&i32) -> Box<dyn Label>',
    'fn(Box<dyn Label>) -> Box<dyn Label>',
    "fn((&'static i32, Box<dyn Label<'static>>)) -> Box<dyn Label>",
  ]) {
    expect(runTraitObjectFactory(signature).kind).toBe('executed');
  }
  for (const signature of [
    'fn() -> Box<dyn Label>',
    'Box<dyn Fn() -> Box<dyn Label>>',
    'Box<dyn Fn(fn() -> Box<dyn Label>)>',
    'Box<dyn Fn() -> Box<dyn Fn() -> Box<dyn Label>>>',
    "fn(&i32, &i32) -> Box<dyn Label<'_>>",
    "fn(&'static i32, &'static i32) -> Box<dyn Label>",
    'fn((&i32, &i32)) -> Box<dyn Label>',
    "fn(Box<dyn for<'x> Label<'x>>) -> Box<dyn Label>",
  ]) {
    expect(runTraitObjectFactory(signature)).toMatchObject({
      kind: 'compileError',
      diagnostics: [expect.objectContaining({ message: expect.stringContaining('E0106') })],
    });
  }
});

test('trait lifetime arguments allow callback elision and require the declared arity when written', () => {
  const program = rustMain(
    '',
    "trait Pair<'a, 'b> {} type Callback = fn(&dyn Pair); type P<'a> = Box<dyn Pair<'a, 'a>>;"
  );
  expect(executeProgram('rust', program).kind).toBe('executed');
  for (const [args, code] of [
    ["<'a>", 'E0107'],
    ["<'a, 'a, 'a>", 'E0107'],
    ['', 'E0106'],
  ]) {
    expect(executeProgram('rust', program.replace("Pair<'a, 'a>", `Pair${args}`))).toMatchObject({
      kind: 'compileError',
      diagnostics: [expect.objectContaining({ message: expect.stringContaining(code) })],
    });
  }
});

test('stored trait objects validate and substitute their explicit lifetime arguments', () => {
  const program = rustMain(
    '',
    `trait Label<'a> {}
type Object<'a> = Box<dyn Label<'a>>;
type Renamed<'b> = Object<'b>;
type Handler = Box<dyn for<'b> Fn(Box<dyn Label<'b>>)>;`
  );
  expect(executeProgram('rust', program).kind).toBe('executed');
  for (const name of ["Label<'a>>", "Label<'b>>"]) {
    expect(executeProgram('rust', program.replace(name, "Label<'missing>>"))).toMatchObject({
      kind: 'compileError',
      diagnostics: [expect.objectContaining({ message: expect.stringContaining("'missing") })],
    });
  }
});

test('stored callback types validate free and bound lifetime names', () => {
  const type = "type Handler = Box<dyn for<'a> Fn(&'a i32, &str)>;";
  expect(executeProgram('rust', rustMain('', type)).kind).toBe('executed');
  expect(executeProgram('rust', rustMain('', type.replace("&'a i32", "&'missing i32")))).toMatchObject({
    kind: 'compileError',
    diagnostics: [expect.objectContaining({ message: expect.stringContaining("'missing") })],
  });
});

test('an abstract associated type substitutes its own arguments into its result bounds', () => {
  const program = rustMain(
    '',
    `trait Accept<T> {}
trait Family { type Out<T>: Accept<T>; type Values<T>: Iterator<Item = T>; }
fn require<A: Accept<u8>>(_: A) {}
fn iterator<I: Iterator<Item = u8>>(_: I) {}
fn use_it<F: Family>(a: F::Out<u8>, b: F::Values<u8>) { require(a); iterator(b); }`
  );
  expect(executeProgram('rust', program).kind).toBe('executed');
  expect(executeProgram('rust', program.replace('Out<T>: Accept<T>', 'Out<T>: Accept<u16>')).kind).toBe('compileError');
});

test('an associated type can name an unsized result when its declaration permits one', () => {
  const program = rustMain('', 'trait Family { type Item; } struct F; impl Family for F { type Item = str; }');
  expect(executeProgram('rust', program)).toMatchObject({
    kind: 'compileError',
    diagnostics: [expect.objectContaining({ message: expect.stringContaining('Sized') })],
  });
  expect(executeProgram('rust', program.replace('type Item;', 'type Item: ?Sized;')).kind).toBe('executed');
});

test('an associated type definition enforces the bounds of a projection it names', () => {
  const program = rustMain(
    '',
    `trait Maker { type Item<T> where T: Clone; }
struct M;
struct Hidden;
impl Maker for M { type Item<T: Clone> = (); }
trait Other { type Alias; }
impl Other for M { type Alias = <M as Maker>::Item<Hidden>; }`
  );
  expect(executeProgram('rust', program)).toMatchObject({
    kind: 'compileError',
    diagnostics: [expect.objectContaining({ message: expect.stringContaining('Clone') })],
  });
});

test('an empty match covers the uninhabited Infallible', () => {
  const program = rustMain(
    '    println!("{:?}", widen(5));',
    `use std::convert::Infallible;
#[derive(Debug)]
enum Problem { Bad }
impl From<Infallible> for Problem { fn from(e: Infallible) -> Problem { match e {} } }
fn widen(x: u8) -> Result<i32, Problem> { let y: i32 = i32::try_from(x)?; Ok(y) }`
  );
  expect(executeProgram('rust', program)).toMatchObject({ kind: 'executed', stdout: 'Ok(5)\n' });
});

test('a semicolon after a block-like expression discards its value', () => {
  const program = rustMain(`
    let mut v = vec![1];
    let c = 1;
    if c > 0 { v.pop() } else { None };
    match c { 1 => 5, _ => 6 };
    loop { break 5; };
    println!("{:?}", v);`);
  expect(executeProgram('rust', program)).toMatchObject({ kind: 'executed', stdout: '[]\n' });
});

test('a match on a reference to Infallible still needs an arm', () => {
  const program = rustMain('', 'fn convert(value: &std::convert::Infallible) -> i32 { match value {} }');
  expect(executeProgram('rust', program)).toMatchObject({ kind: 'compileError' });
});

test('or-patterns compare the borrowed binding mode with an inherited reference', () => {
  const program = `enum E<'a> { Pair(&'a (i32,)), Number(i32) }
fn main() {
    let pair = (7,);
    match E::Pair(&pair) { E::Pair((x,)) | E::Number(ref x) => println!("{}", x) }
}`;
  expect(executeProgram('rust', program)).toMatchObject({ kind: 'executed', stdout: '7\n' });
  const movedRef = program.replace('Number(i32)', "Number(&'a i32)").replace('ref x', 'x');
  expect(executeProgram('rust', movedRef).kind).toBe('compileError');
});

test('retries nested or-pattern bindings when the first matching alternative fails its guard', () => {
  const program = `fn main() {
    match Some((1, 2)) {
        Some((x, _) | (_, x)) if x == 2 => println!("{x}"),
        _ => println!("missed"),
    }
}`;
  expect(executeProgram('rust', program)).toMatchObject({ kind: 'executed', stdout: '2\n' });
});

test('overwrites UTF-8 file bytes while preserving the remaining text', () => {
  const program = `use std::{fs::OpenOptions, io::Write};
fn main() {
    let mut file = OpenOptions::new().write(true).open("note.txt").unwrap();
    file.write_all(b"ab").unwrap();
}`;
  expect(executeProgram('rust', program, { files: { 'note.txt': 'éz' } })).toMatchObject({
    kind: 'executed',
    finalFiles: { 'note.txt': 'abz' },
  });
});

test('byte-oriented Rust writers can copy a UTF-8 character in separate writes', () => {
  for (const writer of ['file', 'io::BufWriter::new(file)']) {
    const program = rustMain(
      `let file = fs::File::create("out.txt").unwrap();
       let mut out = ${writer};
       let mut b = [0u8; 1];
       while io::stdin().read(&mut b).unwrap() != 0 {
           out.write_all(&b).unwrap();
           out.flush().unwrap();
       }
       println!("{}", fs::read_to_string("out.txt").unwrap());`,
      'use std::{fs, io::{self, Read, Write}};'
    );
    expect(executeProgram('rust', program, { stdin: 'é猫' })).toMatchObject({
      kind: 'executed',
      stdout: 'é猫\n',
      finalFiles: { 'out.txt': 'é猫' },
    });
  }
});

test('byte-oriented Rust overwrites can split an existing UTF-8 scalar', () => {
  const program = rustMain(
    `let mut first = OpenOptions::new().write(true).open("first.txt").unwrap();
     first.write_all(b"a").unwrap();
     println!("{} {:?}", std::fs::metadata("first.txt").unwrap().len(), std::fs::read("first.txt").unwrap());
     first.write_all(b"b").unwrap();
     let mut second = OpenOptions::new().read(true).write(true).open("second.txt").unwrap();
     let mut byte = [0];
     assert_eq!(second.read(&mut byte).unwrap(), 1);
     second.write_all(&[0xaa]).unwrap();
     println!("{}", std::fs::read_to_string("second.txt").unwrap());`,
    'use std::{fs::OpenOptions, io::{Read, Write}};'
  );
  expect(executeProgram('rust', program, { files: { 'first.txt': 'é', 'second.txt': 'é' } })).toMatchObject({
    kind: 'executed',
    stdout: '2 [97, 169]\nê\n',
    finalFiles: { 'first.txt': 'ab', 'second.txt': 'ê' },
  });
});

test('Rust file copy preserves bytes before they form Unicode text', () => {
  const program = rustMain(
    `let mut source = fs::File::create("source.txt").unwrap();
     source.write_all(&[0xc3]).unwrap();
     println!("{}", fs::copy("source.txt", "copy.txt").unwrap());
     source.write_all(&[0xa9]).unwrap();
     let mut copy = fs::OpenOptions::new().append(true).open("copy.txt").unwrap();
     copy.write_all(&[0xa9]).unwrap();`,
    'use std::{fs, io::Write};'
  );
  expect(executeProgram('rust', program)).toMatchObject({
    kind: 'executed',
    stdout: '1\n',
    finalFiles: { 'source.txt': 'é', 'copy.txt': 'é' },
  });
});

test('an unfinished Rust file write receives a diagnostic when collecting the result', () => {
  const program = rustMain(
    'let mut file = std::fs::File::create("out.txt").unwrap(); file.write_all(&[0xc3]).unwrap();',
    'use std::io::Write;'
  );
  expect(executeProgram('rust', program)).toMatchObject({
    kind: 'compileError',
    diagnostics: [expect.objectContaining({ message: expect.stringMatching(/^UTF-8 .*この採点環境では使えません/) })],
  });
});

test('Rust filesystem operations reject embedded NULs in input paths', () => {
  const program = rustMain(
    String.raw`let raw = "a\0b";
     let path = Path::new(raw);
     println!("{} {} {}", path.exists(), path.is_file(), path.is_dir());
     let error = fs::write(path, "value").unwrap_err();
     println!("{:?} {}", error.kind(), error);
     println!("{:?} {:?} {:?}", fs::exists(raw).unwrap_err().kind(), fs::create_dir_all(raw).unwrap_err().kind(), fs::rename("", raw).unwrap_err().kind());`,
    'use std::fs; use std::path::Path;'
  );
  expect(executeProgram('rust', program)).toMatchObject({
    kind: 'executed',
    uncaughtException: undefined,
    stdout:
      'false false false\nInvalidInput file name contained an unexpected NUL byte\nInvalidInput InvalidInput InvalidInput\n',
    finalFiles: {},
  });
});

test('Rust filesystem reads share the stdin position across virtual input paths', () => {
  const program = rustMain(
    `let mut file = fs::File::open("/dev/stdin").unwrap();
     let mut buf = [0u8; 1];
     file.read(&mut buf).unwrap();
     println!("{} {:?}", buf[0], fs::read("/dev/fd/0").unwrap());
     println!("{}", fs::read_to_string("/dev/stdin").unwrap().len());`,
    'use std::fs; use std::io::Read;'
  );
  expect(executeProgram('rust', program, { stdin: 'éz' })).toMatchObject({
    kind: 'executed',
    stdout: '195 [169, 122]\n0\n',
  });
  const text = rustMain('println!("{}", std::fs::read_to_string("/dev/fd/0").unwrap());');
  expect(executeProgram('rust', text, { stdin: '月' })).toMatchObject({ kind: 'executed', stdout: '月\n' });
});

test('read-only Rust directory handles report the error on direct and buffered reads', () => {
  const program = rustMain(
    `let mut file = File::open(".").unwrap();
     let mut buf = [0u8; 1];
     let direct = file.read(&mut buf).unwrap_err();
     let other = OpenOptions::new().read(true).open(".").unwrap();
     let buffered = BufReader::new(other).lines().next().unwrap().unwrap_err();
     println!("{:?} {:?}", direct.kind(), buffered.kind());`,
    'use std::fs::{File, OpenOptions}; use std::io::{Read, BufRead, BufReader};'
  );
  expect(executeProgram('rust', program)).toMatchObject({ kind: 'executed', stdout: 'IsADirectory IsADirectory\n' });
});

test('Rust filesystem queries distinguish an empty pathname from the root', () => {
  const program = rustMain(
    `let empty = Path::new("");
     println!("{} {} {} {}", fs::exists("").unwrap(), empty.exists(), empty.is_dir(), Path::new("/").is_dir());
     println!("{:?} {:?} {:?}", fs::metadata("").err().unwrap().kind(), File::open("").unwrap_err().kind(), fs::create_dir("").unwrap_err().kind());
     println!("{:?} {:?} {}", fs::copy("", "out").unwrap_err().kind(), fs::remove_dir("").unwrap_err().kind(), fs::create_dir_all("").is_ok());`,
    'use std::fs::{self, File}; use std::path::Path;'
  );
  expect(executeProgram('rust', program)).toMatchObject({
    kind: 'executed',
    stdout: 'false false false true\nNotFound NotFound NotFound\nNotFound NotFound true\n',
  });
});

test('a newly created Rust file shares its byte cursor between reads and writes', () => {
  const program = `use std::{fs::{self, File}, io::{Read, Write}};
fn main() {
    let mut file = File::create_new("note").unwrap();
    file.write_all(b"a").unwrap();
    fs::write("note", "123").unwrap();
    let mut byte = [0; 1];
    file.read(&mut byte).unwrap();
    file.write_all(b"z").unwrap();
    println!("{} {}", byte[0], File::create_new("note").is_err());
}`;
  expect(executeProgram('rust', program)).toMatchObject({
    kind: 'executed',
    stdout: '50 true\n',
    finalFiles: { note: '12z' },
  });
});

test('explicit Deref and DerefMut calls on references preserve the referenced place', () => {
  const program = `use std::ops::{Deref, DerefMut};
fn main() {
    let mut x = 4;
    let shared = &x;
    println!("{}", <&i32 as Deref>::deref(&shared));
    let mut r = &mut x;
    println!("{}", <&mut i32 as Deref>::deref(&r));
    *<&mut i32 as DerefMut>::deref_mut(&mut r) += 3;
    println!("{}", x);
}`;
  expect(executeProgram('rust', program)).toMatchObject({ kind: 'executed', stdout: '4\n4\n7\n' });
});
