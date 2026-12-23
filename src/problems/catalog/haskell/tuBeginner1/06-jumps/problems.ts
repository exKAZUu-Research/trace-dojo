import type { Problem } from '../../../../courses/manifest';
import { generation } from '../../../java/selectors';

export const problems = {
  haskellStopAtWall: {
    title: '再帰を止めよう(1)',
    program: `main :: IO ()
main = do
  亀 <- newTurtleAt <0-7> <0-6>
  go 亀

go :: Turtle -> IO ()
go t = do
  ok <- 前に進めるか t
  if not ok
    then return ()
    else do
      前に進む t
      go t`,
  },
  haskellStopEitherCheck: {
    title: '再帰を止めよう(2)',
    program: `import Control.Monad

main :: IO ()
main = do
  亀 <- newTurtleAt <1-6> <1-6>
  zigzag 亀

zigzag :: Turtle -> IO ()
zigzag t = do
  ok <- 前に進めるか t
  when ok $ do
    前に進む t
    右を向く t
    ok2 <- 前に進めるか t
    when ok2 $ do
      前に進む t
      左を向く t
      zigzag t`,
  },
  haskellStopInsideForM: {
    title: '再帰を止めよう(3)',
    program: `import Control.Monad

main :: IO ()
main = do
  亀 <- newTurtleAt <1-6> <1-6>
  forM_ [1 .. <2-4>] $ \\i -> do
    toWall 亀
    左を向く 亀

toWall :: Turtle -> IO ()
toWall t = do
  ok <- 前に進めるか t
  when ok $ do
    前に進む t
    toWall t`,
  },
  haskellSkipFirst: {
    title: '次の回へ進もう(1)',
    program: `import Control.Monad

main :: IO ()
main = do
  亀 <- newTurtleAt <0-7> <0-3>
  forM_ [0 .. <2-5>] $ \\i -> do
    when (i /= 0) $ 前に進む 亀`,
  },
  haskellNextCall: {
    title: '次の回へ進もう(2)',
    program: `main :: IO ()
main = do
  亀 <- newTurtleAt <0-3> <1-4>
  walk 亀 0 <5-8>

walk :: Turtle -> Int -> Int -> IO ()
walk t i limit
  | i >= limit = return ()
  | i \`mod\` 3 == 1 = do
      右を向く t
      walk t (i + 1) limit
  | otherwise = do
      前に進む t
      walk t (i + 1) limit`,
  },
  haskellSkipInNestedForM: {
    title: '次の回へ進もう(3)',
    program: `import Control.Monad

main :: IO ()
main = do
  亀 <- newTurtleAt <0-7> <0-7>
  forM_ [0 .. <1-3>] $ \\i -> do
    forM_ [i .. 5] $ \\j -> do
      if even j
        then 右を向く 亀
        else do
          ok <- 前に進めるか 亀
          when ok $ 前に進む 亀
    左を向く 亀`,
  },
  haskellChallengeI6ThresholdStop: {
    title: '合計が届いたら終了',
    program: `import Control.Monad

main :: IO ()
main = do
  亀 <- newTurtleAt 0 <0-7>
  右を向く 亀
  addUntil 亀 1 0 <3-12>

addUntil :: Turtle -> Int -> Int -> Int -> IO ()
addUntil t i total limit = when (total < limit) $ do
  前に進む t
  addUntil t (i + 1) (total + i) limit`,
    generation: generation.jumps,
  },
  haskellChallengeI6StopBeforeAction: {
    title: '判定してから動く再帰',
    program: `import Control.Monad

main :: IO ()
main = do
  亀 <- newTurtleAt <0-6> 0
  walk 亀 0 <2-6>
  右を向く 亀
  前に進む 亀

walk :: Turtle -> Int -> Int -> IO ()
walk t i stop = when (i /= stop) $ do
  前に進む t
  walk t (i + 1) stop`,
    generation: generation.jumps,
  },
  haskellChallengeI6StopAfterAction: {
    title: '動いてから判定する再帰',
    program: `import Control.Monad

main :: IO ()
main = do
  亀 <- newTurtleAt <0-6> 0
  walk 亀 0 <1-5>
  後に戻る 亀
  右を向く 亀
  前に進む 亀

walk :: Turtle -> Int -> Int -> IO ()
walk t i stop = do
  前に進む t
  when (i /= stop) $ walk t (i + 1) stop`,
    generation: generation.jumps,
  },
  haskellChallengeI6InnerStop: {
    title: '内側だけを抜ける',
    program: `import Control.Monad

main :: IO ()
main = do
  亀 <- newTurtleAt <1-5> <2-5>
  forM_ [0 .. <1-3>] $ \\i -> do
    inner 亀 i 0
    右を向く 亀

inner :: Turtle -> Int -> Int -> IO ()
inner t i j = do
  前に進む t
  when (j < i) $ inner t i (j + 1)`,
    generation: generation.jumps,
  },
  haskellChallengeI6TwoConditions: {
    title: '二つの止め方',
    program: `import Control.Monad

main :: IO ()
main = do
  亀 <- newTurtleAt <0-6> <2-6>
  walk 亀 <2-5>
  右を向く 亀
  前に進む 亀

walk :: Turtle -> Int -> IO ()
walk t n = do
  ok <- 前に進めるか t
  when (ok && n > 0) $ do
    前に進む t
    walk t (n - 1)`,
    generation: generation.jumps,
  },
  haskellChallengeI6TurnAtWall: {
    title: '終わりの処理がある再帰',
    program: `main :: IO ()
main = do
  亀 <- newTurtleAt <0-6> <0-6>
  walk 亀
  前に進む 亀

walk :: Turtle -> IO ()
walk t = do
  ok <- 前に進めるか t
  if ok
    then do
      前に進む t
      walk t
    else 右を向く t`,
    generation: generation.jumps,
  },
} satisfies Record<string, Problem>;
