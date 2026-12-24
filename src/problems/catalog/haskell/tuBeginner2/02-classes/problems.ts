import type { Problem } from '../../../../courses/manifest';
import { generation } from '../../../java/selectors';

export const problems = {
  haskellRecord: {
    title: 'データ型を作ろう(1)',
    program: `import Control.Monad

data Walker = Walker { turtle :: Turtle, steps :: Int }

main :: IO ()
main = do
  t <- newTurtleAt <0-7> 0
  let w = Walker { turtle = t, steps = <2-5> }
  walk w

walk :: Walker -> IO ()
walk w = forM_ [1 .. steps w] $ \\i -> do
  前に進む (turtle w)`,
  },
  haskellRecordTwoValues: {
    title: 'データ型を作ろう(2)',
    program: `import Control.Monad

data Walker = Walker { turtle :: Turtle, steps :: Int }

main :: IO ()
main = do
  t1 <- newTurtleAt <0-3> 0
  t2 <- newTurtleAt <4-7> 0
  let a = Walker { turtle = t1, steps = <1-4> }
  let b = Walker { turtle = t2, steps = <2-5> }
  walk a
  walk b
  walk a

walk :: Walker -> IO ()
walk w = forM_ [1 .. steps w] $ \\i -> do
  前に進む (turtle w)`,
  },
  haskellRecordUpdate: {
    title: 'データ型を作ろう(3)',
    program: `import Control.Monad

data Walker = Walker { turtle :: Turtle, steps :: Int }

main :: IO ()
main = do
  t <- newTurtleAt <0-5> 0
  let w = Walker { turtle = t, steps = <1-3> }
  let longer = w { steps = steps w + 2 }
  walk longer
  右を向く t
  walk w

walk :: Walker -> IO ()
walk w = forM_ [1 .. steps w] $ \\i -> do
  前に進む (turtle w)`,
  },
  haskellMakeValue: {
    title: '値を作る関数(1)',
    program: `import Control.Monad

data Walker = Walker { turtle :: Turtle, steps :: Int }

main :: IO ()
main = do
  w <- newWalker <0-7> 0 <2-5>
  walk w

newWalker :: Int -> Int -> Int -> IO Walker
newWalker x y n = do
  t <- newTurtleAt x y
  return (Walker { turtle = t, steps = n })

walk :: Walker -> IO ()
walk w = forM_ [1 .. steps w] $ \\i -> do
  前に進む (turtle w)`,
  },
  haskellMakeValueFacing: {
    title: '値を作る関数(2)',
    program: `import Control.Monad

data Walker = Walker Turtle Int

main :: IO ()
main = do
  w <- eastWalker 0 <0-7>
  walk w

eastWalker :: Int -> Int -> IO Walker
eastWalker x y = do
  t <- newTurtleAt x y
  右を向く t
  return (Walker t (y \`mod\` 3 + 2))

walk :: Walker -> IO ()
walk (Walker t n) = forM_ [1 .. n] $ \\i -> do
  前に進む t`,
  },
  haskellMakeValueDefault: {
    title: '値を作る関数(3)',
    program: `import Control.Monad

data Walker = Walker { turtle :: Turtle, steps :: Int }

main :: IO ()
main = do
  t <- newTurtleAt <0-3> <0-3>
  let w = defaultWalker t
  walk w
  右を向く t
  walk (w { steps = <2-4> })

defaultWalker :: Turtle -> Walker
defaultWalker t = Walker { turtle = t, steps = 1 }

walk :: Walker -> IO ()
walk w = forM_ [1 .. steps w] $ \\i -> do
  前に進む (turtle w)`,
  },
  haskellChallengeII2UseOnce: {
    title: '残り回数を使うたびに減らす',
    program: `import Control.Monad

data Walker = Walker { turtle :: Turtle, steps :: Int }

main :: IO ()
main = do
  t <- newTurtleAt <0-4> 0
  let w = Walker { turtle = t, steps = <3-6> }
  w <- useOnce w
  w <- useOnce w
  右を向く t
  forM_ [1 .. steps w] $ \\i -> do
    前に進む t

useOnce :: Walker -> IO Walker
useOnce w = do
  前に進む (turtle w)
  return (w { steps = steps w - 1 })`,
    generation: generation.objects,
  },
  haskellChallengeII2OwnCounts: {
    title: 'それぞれが持つ回数',
    program: `import Control.Monad

data Counter = Counter { turtle :: Turtle, moves :: Int }

main :: IO ()
main = do
  t1 <- newTurtleAt <0-2> <0-3>
  t2 <- newTurtleAt <4-7> <0-3>
  a <- step (Counter { turtle = t1, moves = 0 })
  b <- step (Counter { turtle = t2, moves = <0-3> })
  a <- step a
  右を向く (turtle a)
  walk a
  walk b

step :: Counter -> IO Counter
step c = do
  前に進む (turtle c)
  return (c { moves = moves c + 1 })

walk :: Counter -> IO ()
walk c = forM_ [1 .. moves c] $ \\i -> do
  前に進む (turtle c)`,
    generation: generation.objects,
  },
  haskellChallengeII2StoredTurtle: {
    title: '渡された亀をフィールドに保存',
    program: `data Walker = Walker { turtle :: Turtle }

main :: IO ()
main = do
  t <- newTurtleAt <0-5> <0-4>
  let w = Walker { turtle = t }
  前に進む (turtle w)
  右を向く t
  前に進む (turtle w)
  左を向く (turtle w)
  前に進む t`,
    generation: generation.objects,
  },
  haskellChallengeII2DoubledSteps: {
    title: '前の値を次の値に使う',
    program: `import Control.Monad

data Walker = Walker { turtle :: Turtle, steps :: Int }

main :: IO ()
main = do
  t <- newTurtleAt <0-3> 0
  let w = Walker { turtle = t, steps = <1-3> }
  let w2 = doubled w
  walk w
  右を向く t
  walk w2

doubled :: Walker -> Walker
doubled w = w { steps = steps w * 2 }

walk :: Walker -> IO ()
walk w = forM_ [1 .. steps w] $ \\i -> do
  前に進む (turtle w)`,
    generation: generation.objects,
  },
  haskellChallengeII2SwappedTurtle: {
    title: '途中で亀を取り替える',
    program: `import Control.Monad

data Walker = Walker { turtle :: Turtle, steps :: Int }

main :: IO ()
main = do
  t1 <- newTurtleAt <0-3> 0
  t2 <- newTurtleAt <4-7> 0
  let a = Walker { turtle = t1, steps = <1-3> }
  let b = Walker { turtle = t2, steps = 2 }
  walk a
  let a2 = a { turtle = turtle b }
  walk a2
  walk b

walk :: Walker -> IO ()
walk w = forM_ [1 .. steps w] $ \\i -> do
  前に進む (turtle w)`,
    generation: generation.objects,
  },
} satisfies Record<string, Problem>;
