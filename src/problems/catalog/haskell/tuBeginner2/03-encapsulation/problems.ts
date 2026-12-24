import type { Problem } from '../../../../courses/manifest';
import { generation } from '../../../java/selectors';

export const problems = {
  haskellBundledFunctions: {
    title: 'データと関数をまとめよう(1)',
    program: `import Control.Monad

data Mover = Mover { turtle :: Turtle, speed :: Int }

main :: IO ()
main = do
  t <- newTurtleAt <0-7> 0
  let m = Mover { turtle = t, speed = <1-4> }
  moveForward m
  let m2 = changeSpeed m 1
  moveForward m2

moveForward :: Mover -> IO ()
moveForward m = forM_ [1 .. speed m] $ \\i -> do
  前に進む (turtle m)

changeSpeed :: Mover -> Int -> Mover
changeSpeed m s = m { speed = s }`,
  },
  haskellBundledFunctionsRead: {
    title: 'データと関数をまとめよう(2)',
    program: `import Control.Monad

data Mover = Mover { turtle :: Turtle, speed :: Int }

main :: IO ()
main = do
  m <- newMover 0 0 <1-3>
  moveForward m
  moveForward m
  m <- newMover 4 <0-3> (speed m * 2)
  moveForward m

newMover :: Int -> Int -> Int -> IO Mover
newMover x y s = do
  t <- newTurtleAt x y
  return (Mover { turtle = t, speed = s })

moveForward :: Mover -> IO ()
moveForward m = forM_ [1 .. speed m] $ \\i -> do
  前に進む (turtle m)`,
  },
  haskellPassTurtle: {
    title: '亀を直接渡そう(1)',
    program: `import Control.Monad

main :: IO ()
main = do
  t <- newTurtleAt <0-4> <0-4>
  drawSquare t 2
  drawSquare t 3

drawSquare :: Turtle -> Int -> IO ()
drawSquare t size = forM_ [1 .. 4] $ \\i -> do
  forM_ [1 .. size - 1] $ \\j -> do
    前に進む t
  右を向く t`,
  },
  haskellPassTurtleNested: {
    title: '亀を直接渡そう(2)',
    program: `import Control.Monad

main :: IO ()
main = do
  t <- newTurtleAt <0-3> <0-3>
  drawCurve t <1-4>

drawCurve :: Turtle -> Int -> IO ()
drawCurve t n = do
  drawLine t n
  右を向く t
  drawLine t n

drawLine :: Turtle -> Int -> IO ()
drawLine t n = forM_ [1 .. n] $ \\i -> do
  前に進む t`,
  },
  haskellCheckedSpeed: {
    title: '確かめてから作ろう(1)',
    program: `import Control.Monad

data Mover = Mover { turtle :: Turtle, speed :: Int }

main :: IO ()
main = do
  t <- newTurtleAt <0-7> 4
  let m = withSpeed (Mover { turtle = t, speed = 0 }) <1-3>
  moveForward m
  let m2 = withSpeed m (-1)
  moveForward m2
  let m3 = withSpeed m2 99
  moveBackward m3

withSpeed :: Mover -> Int -> Mover
withSpeed m s
  | s < 0 = m { speed = 0 }
  | 5 < s = m { speed = 5 }
  | otherwise = m { speed = s }

moveForward :: Mover -> IO ()
moveForward m = forM_ [1 .. speed m] $ \\i -> do
  前に進む (turtle m)

moveBackward :: Mover -> IO ()
moveBackward m = forM_ [1 .. speed m] $ \\i -> do
  後に戻る (turtle m)`,
  },
  haskellCheckedDirection: {
    title: '確かめてから作ろう(2)',
    program: `import Control.Monad

data Mover = Mover { turtle :: Turtle, speed :: Int }

main :: IO ()
main = do
  t <- newTurtleAt 3 <0-3>
  let m = Mover { turtle = t, speed = <1-3> }
  moveForward m
  m <- changeSpeed m (-2)
  moveForward m
  m <- changeSpeed m 1
  moveForward m

changeSpeed :: Mover -> Int -> IO Mover
changeSpeed m s = do
  when (speed m * s < 0) $ 右を向く (turtle m)
  return (m { speed = s })

moveForward :: Mover -> IO ()
moveForward m = forM_ [1 .. abs (speed m)] $ \\i -> do
  前に進む (turtle m)`,
  },
  haskellChallengeII3RejectOutOfRange: {
    title: '範囲を確かめる関数',
    program: `import Control.Monad

data Mover = Mover { turtle :: Turtle, speed :: Int }

main :: IO ()
main = do
  t <- newTurtleAt <0-6> 0
  let m = Mover { turtle = t, speed = 1 }
  let m2 = trySpeed m <2-4>
  let m3 = trySpeed m2 7
  moveForward m3
  右を向く t
  moveForward m

trySpeed :: Mover -> Int -> Mover
trySpeed m s
  | s < 0 || 3 < s = m
  | otherwise = m { speed = s }

moveForward :: Mover -> IO ()
moveForward m = forM_ [1 .. speed m] $ \\i -> do
  前に進む (turtle m)`,
    generation: generation.modifiers,
  },
  haskellChallengeII3BoundedSteps: {
    title: '上限と下限のある増減',
    program: `import Control.Monad

data Mover = Mover { turtle :: Turtle, speed :: Int }

main :: IO ()
main = do
  t <- newTurtleAt <0-4> 0
  let m = Mover { turtle = t, speed = <2-4> }
  let m2 = faster (faster m)
  moveForward m
  右を向く t
  moveForward (slower m2)
  moveForward (slower (slower (slower m2)))

faster :: Mover -> Mover
faster m = m { speed = min 3 (speed m + 1) }

slower :: Mover -> Mover
slower m = m { speed = max 1 (speed m - 1) }

moveForward :: Mover -> IO ()
moveForward m = forM_ [1 .. speed m] $ \\i -> do
  前に進む (turtle m)`,
    generation: generation.modifiers,
  },
  haskellChallengeII3OldValueFirst: {
    title: '古い値と新しい値を返す関数',
    program: `import Control.Monad

data Mover = Mover { turtle :: Turtle, speed :: Int }

main :: IO ()
main = do
  t <- newTurtleAt <0-4> 0
  let m = Mover { turtle = t, speed = <1-3> }
  let (old, m2) = replaceSpeed m 2
  forM_ [1 .. old] $ \\i -> do
    前に進む t
  右を向く t
  moveForward m2

replaceSpeed :: Mover -> Int -> (Int, Mover)
replaceSpeed m s = (speed m, m { speed = s })

moveForward :: Mover -> IO ()
moveForward m = forM_ [1 .. speed m] $ \\i -> do
  前に進む (turtle m)`,
    generation: generation.modifiers,
  },
  haskellChallengeII3EverySecondRequest: {
    title: '前の要求を覚えるフィールド',
    program: `data Mover = Mover { turtle :: Turtle, pending :: Bool }

main :: IO ()
main = do
  t <- newTurtleAt <0-6> 0
  let m = Mover { turtle = t, pending = False }
  m <- request m
  m <- request m
  m <- request m
  右を向く t
  前に進む t

request :: Mover -> IO Mover
request m =
  if pending m
    then do
      前に進む (turtle m)
      return (m { pending = False })
    else return (m { pending = True })`,
    generation: generation.modifiers,
  },
  haskellChallengeII3ToggleMode: {
    title: 'モードを切り替える関数',
    program: `data Mover = Mover { turtle :: Turtle, backward :: Bool }

main :: IO ()
main = do
  t <- newTurtleAt <0-6> <2-5>
  let m = Mover { turtle = t, backward = False }
  step m
  let m2 = toggle m
  step m2
  step m2
  右を向く t
  step (toggle m2)

toggle :: Mover -> Mover
toggle m = m { backward = not (backward m) }

step :: Mover -> IO ()
step m =
  if backward m
    then 後に戻る (turtle m)
    else 前に進む (turtle m)`,
    generation: generation.modifiers,
  },
} satisfies Record<string, Problem>;
