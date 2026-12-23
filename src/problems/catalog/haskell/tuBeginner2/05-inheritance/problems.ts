import type { Problem } from '../../../../courses/manifest';
import { generation } from '../../../java/selectors';

export const problems = {
  haskellTypeClass: {
    title: '型クラスを使おう(1)',
    program: `data Walker = Walker Turtle

data Turner = Turner Turtle

class Mover a where
  move :: a -> IO ()

instance Mover Walker where
  move (Walker t) = 前に進む t

instance Mover Turner where
  move (Turner t) = do
    右を向く t
    前に進む t

main :: IO ()
main = do
  t1 <- newTurtleAt <0-3> <0-5>
  t2 <- newTurtleAt <4-6> <0-6>
  let w = Walker t1
  let r = Turner t2
  move w
  move r
  move w`,
  },
  haskellTypeClassGeneric: {
    title: '型クラスを使おう(2)',
    program: `import Control.Monad

data Walker = Walker Turtle

data Backer = Backer Turtle

class Mover a where
  move :: a -> IO ()

instance Mover Walker where
  move (Walker t) = 前に進む t

instance Mover Backer where
  move (Backer t) = 後に戻る t

main :: IO ()
main = do
  t1 <- newTurtleAt <0-3> <0-3>
  t2 <- newTurtleAt <4-7> <3-7>
  times <2-4> (Walker t1)
  times 3 (Backer t2)

times :: Mover a => Int -> a -> IO ()
times n x = forM_ [1 .. n] $ \\i -> do
  move x`,
  },
  haskellDefaultMethod: {
    title: 'デフォルト実装を上書きしよう(1)',
    program: `data Walker = Walker Turtle

data LeftWalker = LeftWalker Turtle

class Mover a where
  turtleOf :: a -> Turtle
  turn :: a -> IO ()
  turn x = 右を向く (turtleOf x)

instance Mover Walker where
  turtleOf (Walker t) = t

instance Mover LeftWalker where
  turtleOf (LeftWalker t) = t
  turn x = 左を向く (turtleOf x)

main :: IO ()
main = do
  t1 <- newTurtleAt <0-3> <0-3>
  t2 <- newTurtleAt <4-7> <3-7>
  turn (Walker t1)
  前に進む t1
  turn (LeftWalker t2)
  前に進む t2`,
  },
  haskellDefaultCallsMethod: {
    title: 'デフォルト実装を上書きしよう(2)',
    program: `data Walker = Walker Turtle

data Runner = Runner Turtle

class Mover a where
  step :: a -> IO ()
  walk :: a -> IO ()
  walk x = do
    step x
    step x

instance Mover Walker where
  step (Walker t) = 前に進む t

instance Mover Runner where
  step (Runner t) = do
    前に進む t
    前に進む t

main :: IO ()
main = do
  t1 <- newTurtleAt <0-3> <0-3>
  t2 <- newTurtleAt <4-7> <0-3>
  walk (Walker t1)
  walk (Runner t2)`,
  },
  haskellConstructorCase: {
    title: 'コンストラクタごとに分けよう(1)',
    program: `import Control.Monad

data Command = Go Int | TurnRight

main :: IO ()
main = do
  t <- newTurtleAt <0-3> <0-3>
  let cmds = [Go <1-4>, TurnRight, Go 2]
  forM_ cmds $ \\cmd -> do
    case cmd of
      Go n -> forM_ [1 .. n] $ \\i -> 前に進む t
      TurnRight -> 右を向く t`,
  },
  haskellConstructorEquations: {
    title: 'コンストラクタごとに分けよう(2)',
    program: `import Control.Monad

data Shape = Line Int | Corner Int

main :: IO ()
main = do
  t <- newTurtleAt <0-3> <0-3>
  draw t (Line <1-4>)
  draw t (Corner 2)

draw :: Turtle -> Shape -> IO ()
draw t (Line n) = forM_ [1 .. n] $ \\i -> do
  前に進む t
draw t (Corner n) = do
  右を向く t
  forM_ [1 .. n] $ \\i -> do
    前に進む t`,
  },
  haskellChallengeII5OverriddenOrder: {
    title: '移動と回転の順を上書きする',
    program: `data Walker = Walker Turtle

data Turner = Turner Turtle

class Mover a where
  turtleOf :: a -> Turtle
  act :: a -> IO ()
  act x = do
    前に進む (turtleOf x)
    右を向く (turtleOf x)

instance Mover Walker where
  turtleOf (Walker t) = t

instance Mover Turner where
  turtleOf (Turner t) = t
  act x = do
    右を向く (turtleOf x)
    前に進む (turtleOf x)

main :: IO ()
main = do
  t1 <- newTurtleAt <0-3> <0-5>
  t2 <- newTurtleAt <4-5> <0-5>
  act (Walker t1)
  act (Turner t2)
  前に進む t1
  前に進む t2`,
    generation: generation.modifiers,
  },
  haskellChallengeII5AfterDefault: {
    title: '共通の動作の後で一歩戻る',
    program: `data Walker = Walker Turtle

data Returner = Returner Turtle

class Mover a where
  move :: a -> IO ()

forwardTwice :: Turtle -> IO ()
forwardTwice t = do
  前に進む t
  前に進む t

instance Mover Walker where
  move (Walker t) = forwardTwice t

instance Mover Returner where
  move (Returner t) = do
    forwardTwice t
    後に戻る t

main :: IO ()
main = do
  t1 <- newTurtleAt <0-3> <0-3>
  t2 <- newTurtleAt <4-7> <0-3>
  move (Returner t1)
  move (Walker t2)
  move (Returner t1)`,
    generation: generation.modifiers,
  },
  haskellChallengeII5SameFunctionTwoTypes: {
    title: '同じ関数で異なる型を動かす',
    program: `import Control.Monad

data Walker = Walker Turtle

data Turner = Turner Turtle

class Mover a where
  move :: a -> IO ()

instance Mover Walker where
  move (Walker t) = 前に進む t

instance Mover Turner where
  move (Turner t) = 左を向く t

main :: IO ()
main = do
  t <- newTurtleAt <1-7> <0-4>
  repeatMove (Walker t) <1-3>
  repeatMove (Turner t) 1
  repeatMove (Walker t) 1

repeatMove :: Mover a => a -> Int -> IO ()
repeatMove x n = forM_ [1 .. n] $ \\i -> do
  move x`,
    generation: generation.modifiers,
  },
  haskellChallengeII5PickedConstructor: {
    title: 'リストから選んだ値の動作',
    program: `import Control.Monad

data Command = Go Int | TurnRight | Back

main :: IO ()
main = do
  t <- newTurtleAt <0-4> <2-5>
  let cmds = [Go 2, Back, TurnRight, Go 1]
  forM_ [<0-2>, 1, 2, 3] $ \\i -> do
    run t (cmds !! i)

run :: Turtle -> Command -> IO ()
run t (Go n) = forM_ [1 .. n] $ \\i -> do
  前に進む t
run t TurnRight = 右を向く t
run t Back = 後に戻る t`,
    generation: generation.modifiers,
  },
  haskellChallengeII5ModeChoice: {
    title: '状態によって動作を選ぶ',
    program: `import Control.Monad

data Mode = Walk | Turn

main :: IO ()
main = do
  t <- newTurtleAt <0-5> <0-5>
  forM_ [1 .. <3-6>] $ \\i -> do
    let mode = if even i then Turn else Walk
    act t mode

act :: Turtle -> Mode -> IO ()
act t mode = case mode of
  Walk -> 前に進む t
  Turn -> 右を向く t`,
    generation: generation.modifiers,
  },
} satisfies Record<string, Problem>;
