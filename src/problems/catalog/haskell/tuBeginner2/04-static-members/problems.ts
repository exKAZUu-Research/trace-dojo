import type { Problem } from '../../../../courses/manifest';
import { generation } from '../../../java/selectors';

export const problems = {
  haskellTopLevelConstant: {
    title: 'トップレベルの関数(1)',
    program: `import Control.Monad

stepCount :: Int
stepCount = <2-5>

main :: IO ()
main = do
  t1 <- newTurtleAt <0-3> 0
  t2 <- newTurtleAt <4-7> 2
  walk t1
  walk t2
  右を向く t1
  walk t1

walk :: Turtle -> IO ()
walk t = forM_ [1 .. stepCount] $ \\i -> do
  前に進む t`,
  },
  haskellTopLevelChooser: {
    title: 'トップレベルの関数(2)',
    program: `import Control.Monad

data Walker = Walker { turtle :: Turtle, steps :: Int }

main :: IO ()
main = do
  t1 <- newTurtleAt <0-3> 0
  t2 <- newTurtleAt <4-7> 0
  let a = Walker { turtle = t1, steps = <1-4> }
  let b = Walker { turtle = t2, steps = 2 }
  walk (longer a b)
  右を向く t1
  前に進む t1

longer :: Walker -> Walker -> Walker
longer a b = if steps a >= steps b then a else b

walk :: Walker -> IO ()
walk w = forM_ [1 .. steps w] $ \\i -> do
  前に進む (turtle w)`,
  },
  haskellTopLevelBoth: {
    title: 'トップレベルの関数(3)',
    program: `import Control.Monad

main :: IO ()
main = do
  t1 <- newTurtleAt <0-3> <0-3>
  t2 <- newTurtleAt <4-7> <0-3>
  moveBoth t1 t2 <1-4>
  右を向く t1
  moveBoth t2 t1 1

moveBoth :: Turtle -> Turtle -> Int -> IO ()
moveBoth a b n = forM_ [1 .. n] $ \\i -> do
  前に進む a
  前に進む b`,
  },
  haskellIORefCounter: {
    title: 'IORefで共有しよう(1)',
    program: `import Control.Monad
import Data.IORef

main :: IO ()
main = do
  count <- newIORef 0
  t1 <- makeTurtle count <0-3> 0
  t2 <- makeTurtle count <4-7> <0-3>
  n <- readIORef count
  forM_ [1 .. n] $ \\i -> do
    前に進む t1
  右を向く t2

makeTurtle :: IORef Int -> Int -> Int -> IO Turtle
makeTurtle count x y = do
  modifyIORef count (+ 1)
  newTurtleAt x y`,
  },
  haskellIORefSetting: {
    title: 'IORefで共有しよう(2)',
    program: `import Control.Monad
import Data.IORef

main :: IO ()
main = do
  speed <- newIORef <1-4>
  t1 <- newTurtleAt <0-3> 0
  t2 <- newTurtleAt <4-7> 0
  walk speed t1
  writeIORef speed 2
  walk speed t2
  walk speed t1

walk :: IORef Int -> Turtle -> IO ()
walk speed t = do
  n <- readIORef speed
  forM_ [1 .. n] $ \\i -> do
    前に進む t`,
  },
  haskellIORefTotal: {
    title: 'IORefで共有しよう(3)',
    program: `import Control.Monad
import Data.IORef

data Walker = Walker { turtle :: Turtle, moves :: Int }

main :: IO ()
main = do
  total <- newIORef 0
  t1 <- newTurtleAt <0-3> <0-3>
  t2 <- newTurtleAt <5-7> <0-3>
  a <- step total (Walker { turtle = t1, moves = 0 })
  b <- step total (Walker { turtle = t2, moves = <0-2> })
  a <- step total a
  n <- readIORef total
  右を向く t1
  forM_ [1 .. n - moves b] $ \\i -> do
    前に進む t1

step :: IORef Int -> Walker -> IO Walker
step total w = do
  前に進む (turtle w)
  modifyIORef total (+ 1)
  return (w { moves = moves w + 1 })`,
  },
  haskellChallengeII4CountAfterCreation: {
    title: '作った後で共有の個数を読む',
    program: `import Control.Monad
import Data.IORef

main :: IO ()
main = do
  count <- newIORef <0-3>
  t1 <- makeTurtle count <0-3> 0
  before <- readIORef count
  t2 <- makeTurtle count <4-7> 0
  after <- readIORef count
  forM_ [1 .. before] $ \\i -> do
    前に進む t1
  forM_ [1 .. after] $ \\i -> do
    前に進む t2

makeTurtle :: IORef Int -> Int -> Int -> IO Turtle
makeTurtle count x y = do
  modifyIORef count (+ 1)
  newTurtleAt x y`,
    generation: generation.modifiers,
  },
  haskellChallengeII4ResetCounter: {
    title: '共有のカウンターを戻す',
    program: `import Control.Monad
import Data.IORef

main :: IO ()
main = do
  moves <- newIORef 0
  t <- newTurtleAt <0-4> 0
  step moves t
  step moves t
  writeIORef moves <0-2>
  step moves t
  n <- readIORef moves
  右を向く t
  forM_ [1 .. n] $ \\i -> do
    前に進む t

step :: IORef Int -> Turtle -> IO ()
step moves t = do
  前に進む t
  modifyIORef moves (+ 1)`,
    generation: generation.modifiers,
  },
  haskellChallengeII4CreationNumber: {
    title: '作った順の番号を保存',
    program: `import Control.Monad
import Data.IORef

data Walker = Walker { turtle :: Turtle, number :: Int }

main :: IO ()
main = do
  next <- newIORef <1-4>
  a <- makeWalker next 0
  b <- makeWalker next 4
  forM_ [1 .. number a] $ \\i -> do
    前に進む (turtle a)
  forM_ [1 .. number b] $ \\i -> do
    前に進む (turtle b)

makeWalker :: IORef Int -> Int -> IO Walker
makeWalker next x = do
  n <- readIORef next
  writeIORef next (n + 1)
  t <- newTurtleAt x 0
  return (Walker { turtle = t, number = n })`,
    generation: generation.modifiers,
  },
  haskellChallengeII4SavedThenUpdated: {
    title: '共有の値を保存してから更新',
    program: `import Control.Monad
import Data.IORef

main :: IO ()
main = do
  shared <- newIORef <1-3>
  t <- newTurtleAt <0-3> 0
  old <- readIORef shared
  writeIORef shared (old * 2)
  new <- readIORef shared
  forM_ [1 .. old] $ \\i -> do
    前に進む t
  右を向く t
  forM_ [1 .. new] $ \\i -> do
    前に進む t`,
    generation: generation.modifiers,
  },
  haskellChallengeII4SharedMode: {
    title: '一方が変えたモードをもう一方で使う',
    program: `import Data.IORef

main :: IO ()
main = do
  backward <- newIORef False
  t1 <- newTurtleAt <0-3> <1-5>
  t2 <- newTurtleAt <4-7> <1-5>
  step backward t1
  writeIORef backward True
  step backward t2
  step backward t1

step :: IORef Bool -> Turtle -> IO ()
step backward t = do
  b <- readIORef backward
  if b
    then 後に戻る t
    else 前に進む t`,
    generation: generation.modifiers,
  },
} satisfies Record<string, Problem>;
