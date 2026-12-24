import type { Problem } from '../../../../courses/manifest';
import { generation } from '../../../java/selectors';

export const problems = {
  haskellImportSort: {
    title: 'importを使おう(1)',
    program: `import Control.Monad
import Data.List (sort)

main :: IO ()
main = do
  t <- newTurtleAt <0-4> <2-5>
  let lengths = sort [<1-4>, 2, 1]
  forM_ lengths $ \\n -> do
    forM_ [1 .. n] $ \\i -> do
      前に進む t
    右を向く t`,
  },
  haskellImportChar: {
    title: 'importを使おう(2)',
    program: `import Control.Monad
import Data.Char (isUpper)

main :: IO ()
main = do
  t <- newTurtleAt <0-5> <0-4>
  forM_ "FrFlF" $ \\c -> do
    if isUpper c
      then 前に進む t
      else 右を向く t`,
  },
  haskellOptionalArgument: {
    title: 'Maybeで省略できる引数(1)',
    program: `import Control.Monad
import Data.Maybe (fromMaybe)

main :: IO ()
main = do
  t <- newTurtleAt <0-4> <0-2>
  walk t Nothing
  右を向く t
  walk t (Just <1-4>)

walk :: Turtle -> Maybe Int -> IO ()
walk t steps = forM_ [1 .. fromMaybe 2 steps] $ \\i -> do
  前に進む t`,
  },
  haskellOptionalMaybe: {
    title: 'Maybeで省略できる引数(2)',
    program: `import Control.Monad

main :: IO ()
main = do
  t <- newTurtleAt <1-4> <0-3>
  walk t (Just <1-3>)
  左を向く t
  walk t Nothing

walk :: Turtle -> Maybe Int -> IO ()
walk t m = do
  let n = maybe 1 (\\k -> k * 2) m
  forM_ [1 .. n] $ \\i -> do
    前に進む t`,
  },
  haskellOverloadByType: {
    title: '同じ名前の関数とデフォルト実装(1)',
    program: `import Control.Monad

class Command a where
  run :: Turtle -> a -> IO ()
  finish :: Turtle -> a -> IO ()
  finish t x = 前に進む t

instance Command Int where
  run t n = forM_ [1 .. n] $ \\i -> do
    前に進む t

instance Command Bool where
  run t right = if right then 右を向く t else 左を向く t
  finish t x = 後に戻る t

main :: IO ()
main = do
  t <- newTurtleAt <1-4> <0-3>
  run t (<1-4> :: Int)
  finish t (0 :: Int)
  run t True
  run t (2 :: Int)
  finish t True
  run t False`,
  },
  haskellOverloadAndOverride: {
    title: '同じ名前の関数とデフォルト実装(2)',
    program: `class Command a where
  run :: Turtle -> a -> IO ()
  runTwice :: Turtle -> a -> IO ()
  runTwice t x = do
    run t x
    run t x

data Step = Step

data Turn = Turn

instance Command Step where
  run t Step = 前に進む t

instance Command Turn where
  run t Turn = 右を向く t
  runTwice t x = run t x

main :: IO ()
main = do
  t <- newTurtleAt <1-5> <1-4>
  runTwice t Step
  runTwice t Turn
  runTwice t Step
  run t Turn
  runTwice t Step
  run t Step`,
  },
  haskellChallengeII6StoredDefault: {
    title: '省くと覚えた値を使う',
    program: `import Control.Monad
import Data.Maybe (fromMaybe)

data Walker = Walker { turtle :: Turtle, usual :: Int }

main :: IO ()
main = do
  t <- newTurtleAt <0-4> 0
  let w = Walker { turtle = t, usual = <1-3> }
  walk w Nothing
  右を向く t
  walk w (Just 2)

walk :: Walker -> Maybe Int -> IO ()
walk w steps = forM_ [1 .. fromMaybe (usual w) steps] $ \\i -> do
  前に進む (turtle w)`,
    generation: generation.modifiers,
  },
  haskellChallengeII6BoolAndInt: {
    title: '論理値と整数で異なる設定',
    program: `class Setting a where
  apply :: Turtle -> a -> IO ()

instance Setting Bool where
  apply t backward = if backward then 後に戻る t else 前に進む t

instance Setting Int where
  apply t turns = mapM_ (\\i -> 右を向く t) [1 .. turns]

main :: IO ()
main = do
  t <- newTurtleAt <1-5> <1-5>
  apply t False
  apply t (<1-4> :: Int)
  apply t True`,
    generation: generation.modifiers,
  },
  haskellChallengeII6OptionalTurtle: {
    title: '渡した亀か、預けた亀か',
    program: `import Data.Maybe (fromMaybe)

main :: IO ()
main = do
  saved <- newTurtleAt <0-3> <0-5>
  other <- newTurtleAt <4-7> <0-5>
  step saved Nothing
  step saved (Just other)
  右を向く saved
  step saved Nothing

step :: Turtle -> Maybe Turtle -> IO ()
step saved m = 前に進む (fromMaybe saved m)`,
    generation: generation.modifiers,
  },
  haskellChallengeII6ImportedMaximum: {
    title: 'importした関数で選ぶ',
    program: `import Control.Monad
import Data.List (sort)

main :: IO ()
main = do
  t <- newTurtleAt <0-4> 0
  let xs = [<1-4>, 3, <1-4>]
  forM_ [1 .. head (sort xs)] $ \\i -> do
    前に進む t
  右を向く t
  forM_ [1 .. last (sort xs) - 1] $ \\i -> do
    前に進む t`,
    generation: generation.modifiers,
  },
  haskellChallengeII6CaseOnMaybe: {
    title: 'あるかないかで分ける',
    program: `import Control.Monad

main :: IO ()
main = do
  t <- newTurtleAt <0-4> <0-4>
  move t (Just <1-3>)
  move t Nothing
  move t (Just 1)

move :: Turtle -> Maybe Int -> IO ()
move t m = case m of
  Nothing -> 右を向く t
  Just n -> forM_ [1 .. n] $ \\i -> do
    前に進む t`,
    generation: generation.modifiers,
  },
} satisfies Record<string, Problem>;
