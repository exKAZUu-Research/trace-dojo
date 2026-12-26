import { expect, test } from 'vitest';

import { executeProgram } from '../../src/interpreter/program';
import { stopExecutionClock } from '../helpers/executionClock';

// GHC 9.14.1 (runghc) prints the expected output: lazy lists, derived Show with negative fields and records, Map's key
// order, Integer and Int arithmetic, GHC's float formatting, printf's padding, and a derived Read.
test('a program prints what GHC prints', () => {
  const program = String.raw`import qualified Data.Map as M
import Text.Printf

data Shape = Circle Double | Rect { w :: Double, h :: Double } deriving (Show, Eq, Ord)

fibs :: [Integer]
fibs = 0 : 1 : zipWith (+) fibs (tail fibs)

main :: IO ()
main = do
  print (take 8 fibs, fibs !! 90, fst (1, undefined))
  print [Circle (-1.5), Rect { w = 2, h = 0.1 }]
  print (M.toList (M.fromListWith (+) [(c, 1 :: Int) | c <- "mississippi"]))
  print (2 ^ 64, maxBound :: Int, 7 ${'`'}div${'`'} (-2), 7 ${'`'}quot${'`'} (-2), 1.0e-2, 12345678.9 :: Double, 1 / 3 :: Float)
  printf "%5.2f|%-4d|%s\n" (3.14159 :: Double) (42 :: Int) "ok"
  print (read "[(1,\"a\")]" :: [(Int, String)])
`;
  expect(executeProgram('haskell', program)).toMatchObject({
    kind: 'executed',
    uncaughtException: undefined,
    stdout: [
      '([0,1,1,2,3,5,8,13],2880067194370816120,1)',
      '[Circle (-1.5),Rect {w = 2.0, h = 0.1}]',
      "[('i',4),('m',1),('p',2),('s',4)]",
      '(18446744073709551616,9223372036854775807,-4,-3,1.0e-2,1.23456789e7,0.33333334)',
      ' 3.14|42  |ok',
      '[(1,"a")]',
      '',
    ].join('\n'),
  });
});

// An instance's method defined without arguments keeps the slots of its `where`, `let`, and sections in a frame of its own.
test('instance methods without arguments may use where, let, and sections', () => {
  const program = `data T = T Int

instance Show T where
  show = go
    where go (T n) = "T" ++ show n

class C a where c :: a -> Int
instance C Int where c = let y = 1 in (+ y)

viaDict :: C a => a -> Int
viaDict = c

main :: IO ()
main = print (T 3, c (5 :: Int), viaDict (0 :: Int))
`;
  expect(executeProgram('haskell', program)).toMatchObject({
    kind: 'executed',
    uncaughtException: undefined,
    stdout: '(T3,6,1)\n',
  });
});

// GHC 9.14.1 writes what precedes the failing pattern match, and reports the clauses' span in the file.
test('a failed pattern match stops the program with GHC message', () => {
  const program = `classify :: Int -> String
classify 0 = "zero"
classify 1 = "one"

main :: IO ()
main = do
  putStrLn (classify 0)
  putStr "partial "
  putStrLn (classify 2)
`;
  expect(executeProgram('haskell', program)).toMatchObject({
    kind: 'executed',
    stdout: 'zero\npartial ',
    uncaughtException: 'Main.hs:(2,1)-(3,18): Non-exhaustive patterns in function classify',
  });
});

test.each([
  ['a type error', 'main = putStrLn (1 + 2)'],
  ['a name out of scope', 'main = print (foo 3)'],
  ['an ambiguous type', 'main = print (read "3")'],
  ['a missing instance', String.raw`main = print (\x -> x)`],
  ['a rigid type variable', 'f :: a -> a\nf x = x + 1\nmain = print (f 1)'],
  ['a name defined by the program and the Prelude', 'lookup x = x\nmain = print (lookup 3)'],
  ['a misplaced line', 'main = do\n    print 1\n  print 2'],
])('%s is a compile error, as in GHC', (_name, program) => {
  expect(executeProgram('haskell', program).kind).toBe('compileError');
});

test.each([
  ['a foreign function', 'foreign import ccall "sin" c_sin :: Double -> Double\nmain = print 1'],
  ['a module outside base and containers', 'import Data.Text\nmain = print 1'],
  ['a concurrent thread', 'import Control.Concurrent\nmain = print 1'],
])('%s is rejected as unsupported', (_name, program) => {
  const execution = executeProgram('haskell', program);
  expect(execution.kind).toBe('compileError');
  if (execution.kind === 'compileError')
    expect(execution.diagnostics[0].message).toContain('この採点環境では使えません');
});

test('turtles move, and the program own definitions hide the Turtle API names', () => {
  const program = `import Control.Monad

forward :: Int
forward = 2

main :: IO ()
main = do
  keep <- newTurtleAt 1 1
  forM_ [1 .. forward] $ \\_ -> 前に進む keep
  turnRight keep
  temporary <- newTurtleWithColor 4 4 "Y"
  前に進む temporary
  hPutStrLn' "not shown"
  where hPutStrLn' _ = return ()
`;
  expect(executeProgram('haskell', program)).toMatchObject({
    kind: 'executed',
    finalBoard: ['.......', '.#.....', '.#.....', '.#.....', '....Y..', '....Y..', '.......'].join('\n'),
    finalTurtles: [
      { x: 1, y: 3, color: '#', dir: 'E' },
      { x: 4, y: 5, color: 'Y', dir: 'N' },
    ],
  });
});

test('standard error is accepted but not shown', () => {
  const program = `import System.IO
main :: IO ()
main = do
  hPutStrLn stderr "warning"
  putStrLn "out"
`;
  expect(executeProgram('haskell', program)).toMatchObject({ kind: 'executed', stdout: 'out\n', stderr: 'warning\n' });
});

test('an endless loop stops at the operation limit', () => {
  stopExecutionClock();
  expect(executeProgram('haskell', 'main = print (length [1 ..])')).toEqual({
    kind: 'limitExceeded',
    limit: 'operations',
  });
});

test('Integer shifts charge the execution budget before allocating', () => {
  expect(
    executeProgram('haskell', 'import Data.Bits\nmain = print (shiftL (1 :: Integer) 9223372036854775807)')
  ).toEqual({ kind: 'limitExceeded', limit: 'operations' });
  expect(
    executeProgram(
      'haskell',
      'import Data.Bits\nmain = print (shiftL (0 :: Integer) 9223372036854775807, shiftR (-3 :: Integer) 9223372036854775807, shiftL (-3 :: Integer) 4, shift (32 :: Integer) (-3))'
    )
  ).toMatchObject({ kind: 'executed', uncaughtException: undefined, stdout: '(0,-1,-48,4)\n' });
});

test.each(['Int', 'Word', 'Integer'])('negative %s shifts report Haskell overflow', (type) => {
  for (const operation of ['shiftL', 'shiftR']) {
    expect(
      executeProgram('haskell', `import Data.Bits\nmain = print (${operation} (1 :: ${type}) (-9223372036854775807))`)
    ).toMatchObject({ kind: 'executed', uncaughtException: 'arithmetic overflow', stdout: '' });
  }
});

test.each([
  'class A a => A a where a :: a -> Int',
  'class B a => A a where a :: a -> Int\nclass A a => B a where b :: a -> Int',
  'class B a => A a where a :: a -> Int\nclass C a => B a where b :: a -> Int\nclass A a => C a where c :: a -> Int',
])('cyclic superclasses produce compile diagnostics: %s', (declarations) => {
  expect(executeProgram('haskell', `${declarations}\nmain = print 1`).kind).toBe('compileError');
});

test('integer-to-Float conversion rounds once at Float precision', () => {
  const program = `main = do
  print (map (\\n -> fromInteger n :: Float) [18014399583223807,18014399583223808,18014399583223809,-18014399583223809,18014401730707455,18014401730707456,18014401730707457,0,1,340282356779733661637539395458142568448])
  print (18014399583223809 :: Float, -18014399583223809 :: Float)
`;
  expect(executeProgram('haskell', program)).toMatchObject({
    kind: 'executed',
    uncaughtException: undefined,
    stdout:
      '[1.8014399e16,1.8014399e16,1.80144e16,-1.80144e16,1.80144e16,1.8014403e16,1.8014403e16,0.0,1.0,Infinity]\n(1.80144e16,-1.80144e16)\n',
  });
});

test.each(['%1 ->', '⊸'])('a linear argument of %s cannot be duplicated', (arrow) => {
  const program = `{-# LANGUAGE LinearTypes, UnicodeSyntax #-}
double :: Int ${arrow} Int
double n = n + n
main = print (double 3)`;
  expect(executeProgram('haskell', program)).toMatchObject({ kind: 'compileError', diagnostics: [{ row: 2 }] });
});

test('a grouped type-level number is not the linear arrow shorthand', () => {
  const source = `{-# LANGUAGE LinearTypes, DataKinds #-}
f :: Int %1 -> Int
f x = x
main = print (f 42)`;
  expect(executeProgram('haskell', source)).toMatchObject({ kind: 'executed', stdout: '42\n' });
  expect(executeProgram('haskell', source.replace('%1', '%(1)'))).toMatchObject({
    kind: 'compileError',
    diagnostics: [{ row: 1 }],
  });
});

test('promoted arrow multiplicities distinguish qualified imports from local constructors', () => {
  const program = `{-# LANGUAGE GADTs, LinearTypes, NoDataKinds #-}
import qualified GHC.Exts as Exts
data Flag = One
data Box where
  Box :: Int %'Exts.One -> Box
main = case Box 42 of Box x -> print x`;
  expect(executeProgram('haskell', program)).toMatchObject({ kind: 'executed', stdout: '42\n' });
  expect(executeProgram('haskell', program.replace("%'Exts.One", "%'One"))).toMatchObject({
    kind: 'compileError',
    diagnostics: [{ row: 4 }],
  });
});

test('Haskell preserves the location of a stray closer before a later do-block', () => {
  const source = `module Main where }
main :: IO ()
main = do
  print 1`;
  expect(executeProgram('haskell', source)).toMatchObject({ kind: 'compileError', diagnostics: { 0: { row: 0 } } });
});

test('Haskell locates a stray token before else in a multiline do-block conditional', () => {
  for (const token of ['}', ')', '=']) {
    const source = `main :: IO ()
main = do
  let s = 4
  if s > 3
    then putStrLn "big" ${token}
    else putStrLn "small"`;
    expect(executeProgram('haskell', source)).toMatchObject({ kind: 'compileError', diagnostics: { 0: { row: 4 } } });
  }
});

test('Haskell locates an unfinished do-block conditional with and without module imports', () => {
  for (const prefix of ['', 'main :: IO ()\n', 'f :: Int -> Int\nf x = x\n\n', 'import Data.List\n\nmain :: IO ()\n']) {
    for (const tail of ['', '  print x\n']) {
      const source = prefix + 'main = do\n  let x = 1\n  if x > 0 then print x\n' + tail;
      expect(executeProgram('haskell', source), source).toMatchObject({
        kind: 'compileError',
        diagnostics: [{ row: prefix.split('\n').length + 1 }],
      });
    }
  }
});

test.each([
  ['{-# LANGUAGE RecursiveDo #-}\nmain = do\n  rec\n    x <- pure 1', 4],
  ['main = do\n  let x = 1;\n  print x;', 3],
  ['main = do\n  let x = 1\n  case x of\n    1 -> print x\n    2 ->', 4],
] as const)('Haskell locates the first fault when an unfinished conditional follows %s', (prefix, row) => {
  expect(executeProgram('haskell', prefix + '\n  if x > 0 then print x\n  print x\n')).toMatchObject({
    kind: 'compileError',
    diagnostics: { 0: { row } },
  });
});

test.each([
  ['1 -> if x > 0 then print x\n    2 -> print x', 3],
  ['1 -> print x\n    2 -> if x > 0 then print x', 4],
  ['1 -> do\n      print x\n      if x > 0 then print x\n    2 -> print x', 5],
] as const)('Haskell points to the incomplete conditional inside a case arm: %s', (arms, row) => {
  const source = `main = do
  let x = 1
  case x of
    ${arms}
`;
  expect(executeProgram('haskell', source)).toMatchObject({ kind: 'compileError', diagnostics: { 0: { row } } });
});

test('Haskell finds a conditional in a case expression bound in a do block', () => {
  const program = `main = do
  let y = 1
  let g = case y of
        1 -> if y > 0 then print y
        _ -> print y
  g`;
  expect(executeProgram('haskell', program)).toMatchObject({ kind: 'compileError', diagnostics: { 0: { row: 3 } } });
});

test('Haskell do-block recovery points to the incomplete statement', () => {
  for (const statement of [
    'print y)',
    'x <- ',
    'print y +',
    'print $',
    'print y `div`',
    'print y ->',
    'print y =',
    'print y =\n  print y =',
    'print y)\n  print y +',
    'print y)\n  if y > 1 then print y',
    'print y +\n  print y)',
    'x <-\n  print y)',
    'case y\n  if y > 1 then print y',
    'case y\n  print y\n  case y of\n    1 -> if y > 0 then print y',
    '(print y\n  if y > 1 then print y',
    'x <-\n  if y > 1 then print y',
    'x <-\n  -- explanation\n  {- note -}\n  if y > 1 then print y',
    'print y +\n  if y > 1 then print y',
    'print y)\n  print y\n  if y > 1 then print y',
    'if y > 1 then putStrLn "a"',
  ]) {
    const source = `import Data.List

f :: Int -> Int
f x = x + 1

main :: IO ()
main = do
  let y = f 1
  ${statement}
  print y
`;
    expect(executeProgram('haskell', source), statement).toMatchObject({
      kind: 'compileError',
      diagnostics: [{ row: 8 }],
    });
  }
});

test('Haskell reports each unfinished expression on its own line', () => {
  const source = `main = do
  print 1 +
  print 2
  print 3 -
  print 4
`;
  expect(executeProgram('haskell', source)).toMatchObject({
    kind: 'compileError',
    diagnostics: [{ row: 1 }, { row: 3 }],
  });
});
