import type { Problem } from '../../../../courses/manifest';
import { generation } from '../../../java/selectors';

export const problems = {
  haskellGuard: {
    title: 'ガードを使おう(1)',
    program: `import Control.Monad

main :: IO ()
main = do
  亀 <- newTurtleAt <0-4> <0-4>
  forM_ [0 .. <3-6>] $ \\i -> do
    step 亀 i

step :: Turtle -> Int -> IO ()
step t i
  | i < 2 = 前に進む t
  | i == 2 = 左を向く t
  | otherwise = 後に戻る t`,
  },
  haskellGuardMod: {
    title: 'ガードを使おう(2)',
    program: `import Control.Monad

main :: IO ()
main = do
  亀 <- newTurtleAt <0-4> <0-4>
  forM_ [0 .. <3-7>] $ \\i -> do
    step 亀 i

step :: Turtle -> Int -> IO ()
step t i
  | i \`mod\` 4 == 0 = 前に進む t
  | i \`mod\` 4 == 1 = 右を向く t
  | i \`mod\` 4 == 2 = 前に進む t
  | otherwise = 左を向く t`,
  },
  haskellGuardValue: {
    title: 'ガードを使おう(3)',
    program: `import Control.Monad

main :: IO ()
main = do
  亀 <- newTurtleAt <1-4> <1-4>
  forM_ [0 .. <4-6>] $ \\i -> do
    forM_ [1 .. size i] $ \\j -> do
      前に進む 亀
    右を向く 亀

size :: Int -> Int
size n
  | n < 2 = 1
  | n < 4 = 2
  | otherwise = 3`,
  },
  haskellCase: {
    title: 'caseを使おう(1)',
    program: `import Control.Monad

main :: IO ()
main = do
  亀 <- newTurtleAt <0-4> <0-4>
  forM_ [0 .. <3-6>] $ \\i -> do
    case i of
      0 -> 前に進む 亀
      1 -> 前に進む 亀
      2 -> 左を向く 亀
      _ -> 後に戻る 亀`,
  },
  haskellCaseMod: {
    title: 'caseを使おう(2)',
    program: `import Control.Monad

main :: IO ()
main = do
  亀 <- newTurtleAt <1-5> <0-4>
  forM_ [0 .. <3-7>] $ \\i -> do
    case i \`mod\` 4 of
      1 -> 右を向く 亀
      3 -> 左を向く 亀
      _ -> 前に進む 亀`,
  },
  haskellCaseBlock: {
    title: 'caseを使おう(3)',
    program: `import Control.Monad

main :: IO ()
main = do
  亀 <- newTurtleAt <1-5> <1-4>
  forM_ [0 .. <2-5>] $ \\i -> do
    case i \`mod\` 3 of
      0 -> do
        前に進む 亀
        左を向く 亀
      1 -> 後に戻る 亀
      _ -> do
        右を向く 亀
        前に進む 亀`,
  },
  haskellChallengeI5OverlappingRanges: {
    title: '重なる条件',
    program: `import Control.Monad

main :: IO ()
main = do
  亀 <- newTurtleAt <1-6> <1-5>
  forM_ [1 .. 4] $ \\n -> do
    step 亀 n <2-4>
  前に進む 亀

step :: Turtle -> Int -> Int -> IO ()
step t n limit
  | n < limit = 前に進む t
  | n < 4 = 右を向く t
  | otherwise = 後に戻る t`,
    generation: generation.selection,
  },
  haskellChallengeI5DescendingCategories: {
    title: '減りながら分岐',
    program: `import Control.Monad

main :: IO ()
main = do
  亀 <- newTurtleAt <0-3> <1-4>
  let k = <3-6>
  forM_ [k, k - 1 .. 1] $ \\n -> do
    move 亀 n

move :: Turtle -> Int -> IO ()
move t n
  | n > 2 = do
      前に進む t
      右を向く t
  | n == 2 = 前に進む t
  | otherwise = do
      左を向く t
      前に進む t`,
    generation: generation.selection,
  },
  haskellChallengeI5ComputedSelector: {
    title: '計算した番号で選ぶ',
    program: `import Control.Monad

main :: IO ()
main = do
  亀 <- newTurtleAt <0-4> <1-4>
  forM_ [1 .. <3-6>] $ \\i -> do
    case (i * (i + 1) \`div\` 2) \`mod\` 3 of
      1 -> 前に進む 亀
      _ -> 右を向く 亀`,
    generation: generation.selection,
  },
  haskellChallengeI5WhereSelector: {
    title: 'whereで名前を付けた値で分ける',
    program: `import Control.Monad

main :: IO ()
main = do
  亀 <- newTurtleAt <1-5> <1-5>
  forM_ [<1-4> .. 5] $ \\i -> do
    step 亀 i

step :: Turtle -> Int -> IO ()
step t n
  | r == 0 = 前に進む t
  | r == 1 = 右を向く t
  | otherwise = 左を向く t
  where
    r = n \`mod\` 3`,
    generation: generation.selection,
  },
  haskellChallengeI5NestedSelection: {
    title: 'ケースの中の判定',
    program: `import Control.Monad

main :: IO ()
main = do
  亀 <- newTurtleAt <1-5> <1-5>
  forM_ [0 .. <2-5>] $ \\i -> do
    case i \`mod\` 2 of
      0 ->
        if i == 0
          then 右を向く 亀
          else 前に進む 亀
      _ -> 後に戻る 亀`,
    generation: generation.selection,
  },
  haskellChallengeI5CaseThenCondition: {
    title: '選んだ後に判定',
    program: `import Control.Monad

main :: IO ()
main = do
  亀 <- newTurtleAt <0-3> <0-3>
  forM_ [0 .. <1-4>] $ \\i -> do
    let state = case i of
          0 -> 1
          _ -> 2
    when (state == 1) $ 右を向く 亀
    前に進む 亀`,
    generation: generation.selection,
  },
} satisfies Record<string, Problem>;
