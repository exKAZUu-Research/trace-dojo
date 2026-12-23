import type { Problem } from '../../../../courses/manifest';
import { generation } from '../../../java/selectors';

export const problems = {
  haskellList: {
    title: 'リストを使おう(1)',
    program: `import Control.Monad

main :: IO ()
main = do
  亀 <- newTurtleAt <0-3> <0-3>
  let steps = [2, <1-4>, <1-3>]
  forM_ steps $ \\n -> do
    進める 亀 n
    右を向く 亀

進める :: Turtle -> Int -> IO ()
進める t n = forM_ [1 .. n] $ \\i -> do
  前に進む t`,
  },
  haskellListIndex: {
    title: 'リストを使おう(2)',
    program: `import Control.Monad

main :: IO ()
main = do
  亀 <- newTurtleAt <1-5> <0-4>
  let cmds = [0, 1, 0, 2, 0]
  forM_ [0 .. length cmds - 1] $ \\i -> do
    case cmds !! i of
      0 -> 前に進む 亀
      1 -> 右を向く 亀
      _ -> 左を向く 亀`,
  },
  haskellListZip: {
    title: 'リストを使おう(3)',
    program: `import Control.Monad

main :: IO ()
main = do
  亀 <- newTurtleAt <1-4> <0-3>
  let lengths = [<1-3>, <1-3>, 2]
  forM_ (zip [0 ..] lengths) $ \\(i, n) -> do
    進める 亀 n
    if even i
      then 右を向く 亀
      else 左を向く 亀

進める :: Turtle -> Int -> IO ()
進める t n = forM_ [1 .. n] $ \\i -> do
  前に進む t`,
  },
  haskellString: {
    title: '文字列を使おう(1)',
    program: `import Control.Monad

main :: IO ()
main = do
  亀 <- newTurtleAt <0-5> <0-5>
  forM_ "frflf" $ \\c -> do
    case c of
      'f' -> 前に進む 亀
      'r' -> 右を向く 亀
      _ -> 左を向く 亀`,
  },
  haskellStringCommands: {
    title: '文字列を使おう(2)',
    program: `import Control.Monad

main :: IO ()
main = do
  亀 <- newTurtleAt <0-4> <0-4>
  let cmds = ["ri", "aa", "fo"]
  forM_ cmds $ \\cmd -> do
    前に進む 亀
    parse 亀 cmd

parse :: Turtle -> String -> IO ()
parse t c
  | c == "fo" = 前に進む t
  | c == "ri" = 右を向く t
  | otherwise = return ()`,
  },
  haskellStringWords: {
    title: '文字列を使おう(3)',
    program: `import Control.Monad

main :: IO ()
main = do
  亀 <- newTurtleAt <0-4> <0-4>
  forM_ (words "ab c de") $ \\w -> do
    進める 亀 (length w)
    右を向く 亀

進める :: Turtle -> Int -> IO ()
進める t n = forM_ [1 .. n] $ \\i -> do
  前に進む t`,
  },
  haskellChallengeI8ReverseRead: {
    title: '後ろから読むリスト',
    program: `import Control.Monad

main :: IO ()
main = do
  亀 <- newTurtleAt <0-3> <2-4>
  let xs = [<1-3>, 2, <1-4>]
  forM_ (reverse xs) $ \\n -> do
    forM_ [1 .. n] $ \\i -> do
      前に進む 亀
    右を向く 亀`,
    generation: generation.arrays,
  },
  haskellChallengeI8NeighborCompare: {
    title: '隣の値を比べる',
    program: `import Control.Monad

main :: IO ()
main = do
  亀 <- newTurtleAt <0-4> <1-4>
  let xs = [<0-3>, 3, <1-3>, 4]
  forM_ (zip xs (drop 1 xs)) $ \\(a, b) -> do
    if a < b
      then 右を向く 亀
      else 前に進む 亀
    前に進む 亀`,
    generation: generation.arrays,
  },
  haskellChallengeI8FirstMatch: {
    title: '最初の一致を探す',
    program: `main :: IO ()
main = do
  亀 <- newTurtleAt <0-6> 0
  findAndWalk 亀 <1-4> [4, 1, 2, 3]
  前に進む 亀

findAndWalk :: Turtle -> Int -> [Int] -> IO ()
findAndWalk _ _ [] = return ()
findAndWalk t target (x : rest)
  | x == target = 右を向く t
  | otherwise = do
      前に進む t
      findAndWalk t target rest`,
    generation: generation.arrays,
  },
  haskellChallengeI8CountChars: {
    title: '文字を数える',
    program: `import Control.Monad

main :: IO ()
main = do
  亀 <- newTurtleAt <0-7> <0-3>
  let s = "fxfxf"
  let n = length (filter (== 'f') s)
  forM_ [1 .. n] $ \\i -> do
    前に進む 亀`,
    generation: generation.arrays,
  },
  haskellChallengeI8StopAtSeparator: {
    title: '区切りで止める',
    program: `import Control.Monad

main :: IO ()
main = do
  亀 <- newTurtleAt <0-5> <0-4>
  forM_ (takeWhile (/= ',') "ffr,ff") $ \\c -> do
    if c == 'f'
      then 前に進む 亀
      else 右を向く 亀
  前に進む 亀`,
    generation: generation.arrays,
  },
  haskellChallengeI8ReplacedElement: {
    title: '取り替えたリスト',
    program: `import Control.Monad

main :: IO ()
main = do
  亀 <- newTurtleAt <0-3> <2-5>
  let xs = [<1-3>, <1-3>, 3]
  let ys = take 1 xs ++ [xs !! 2 - 1] ++ drop 2 xs
  forM_ ys $ \\n -> do
    forM_ [1 .. n] $ \\i -> do
      前に進む 亀
    右を向く 亀`,
    generation: generation.arrays,
  },
} satisfies Record<string, Problem>;
