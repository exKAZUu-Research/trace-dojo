import type { Problem } from '../../../../courses/manifest';
import { generation } from '../../../java/selectors';

export const problems = {
  haskellRecursion: {
    title: '再帰を使おう(1)',
    program: `import Control.Monad

main :: IO ()
main = do
  亀 <- newTurtleAt <0-7> 0
  walk 亀 <3-7>

walk :: Turtle -> Int -> IO ()
walk t n = when (n > 0) $ do
  前に進む t
  walk t (n - 1)`,
  },
  haskellRecursionCountUp: {
    title: '再帰を使おう(2)',
    program: `import Control.Monad

main :: IO ()
main = do
  亀 <- newTurtleAt <0-2> <0-2>
  walk 亀 <1-3> <4-6>

walk :: Turtle -> Int -> Int -> IO ()
walk t i limit = when (i < limit) $ do
  前に進む t
  walk t (i + 1) limit`,
  },
  haskellRecursionToWall: {
    title: '再帰を使おう(3)',
    program: `import Control.Monad

main :: IO ()
main = do
  亀 <- newTurtleAt <0-6> <0-7>
  右を向く 亀
  toWall 亀

toWall :: Turtle -> IO ()
toWall t = do
  ok <- 前に進めるか t
  when ok $ do
    前に進む t
    toWall t`,
  },
  haskellForM: {
    title: 'forM_を使おう(1)',
    program: `import Control.Monad

main :: IO ()
main = do
  亀 <- newTurtleAt <0-7> 0
  forM_ [1 .. <3-7>] $ \\i -> do
    前に進む 亀`,
  },
  haskellForMTurn: {
    title: 'forM_を使おう(2)',
    program: `import Control.Monad

main :: IO ()
main = do
  亀 <- newTurtleAt <1-5> <1-5>
  forM_ [1 .. <2-5>] $ \\i -> do
    前に進む 亀
    右を向く 亀
  後に戻る 亀`,
  },
  haskellMapM: {
    title: 'forM_を使おう(3)',
    program: `main :: IO ()
main = do
  亀 <- newTurtleAt 0 <0-7>
  右を向く 亀
  mapM_ (\\i -> 前に進む 亀) [<1-4> .. 5]`,
  },
  haskellChallengeI3CountdownRetreat: {
    title: '減っていく範囲',
    program: `import Control.Monad

main :: IO ()
main = do
  亀 <- newTurtleAt <0-6> <0-4>
  前に進む 亀
  前に進む 亀
  前に進む 亀
  let k = <1-4>
  forM_ [k, k - 1 .. 1] $ \\i -> do
    後に戻る 亀
  右を向く 亀
  前に進む 亀`,
    generation: generation.loops,
  },
  haskellChallengeI3StrideCounter: {
    title: '飛び飛びに数える範囲',
    program: `import Control.Monad

main :: IO ()
main = do
  亀 <- newTurtleAt <1-5> <1-5>
  forM_ [0, 2 .. <3-7>] $ \\i -> do
    前に進む 亀
    右を向く 亀
  後に戻る 亀`,
    generation: generation.loops,
  },
  haskellChallengeI3ConsumedBudget: {
    title: '使うと減る残り',
    program: `import Control.Monad

main :: IO ()
main = do
  亀 <- newTurtleAt <0-6> <0-3>
  spend 亀 <3-7>
  右を向く 亀
  前に進む 亀

spend :: Turtle -> Int -> IO ()
spend t budget = when (budget > 0) $ do
  前に進む t
  spend t (budget - 2)`,
    generation: generation.loops,
  },
  haskellChallengeI3MultiplicativeStop: {
    title: '掛けて増やすカウンター',
    program: `import Control.Monad

main :: IO ()
main = do
  亀 <- newTurtleAt <0-6> <0-3>
  double 亀 <1-4>
  右を向く 亀
  前に進む 亀

double :: Turtle -> Int -> IO ()
double t n = when (n < 8) $ do
  前に進む t
  double t (n * 2)`,
    generation: generation.loops,
  },
  haskellChallengeI3ShrinkingLimit: {
    title: '近づく二つの値',
    program: `import Control.Monad

main :: IO ()
main = do
  亀 <- newTurtleAt <1-7> <0-3>
  approach 亀 0 <3-8>
  左を向く 亀
  前に進む 亀

approach :: Turtle -> Int -> Int -> IO ()
approach t i limit = when (i < limit) $ do
  前に進む t
  approach t (i + 1) (limit - 1)`,
    generation: generation.loops,
  },
  haskellChallengeI3ZeroPassSection: {
    title: '範囲の始まりと終わり',
    program: `import Control.Monad

main :: IO ()
main = do
  亀 <- newTurtleAt <0-4> <0-6>
  前に進む 亀
  forM_ [3 .. 2] $ \\i -> do
    後に戻る 亀
  右を向く 亀
  forM_ [1 .. <1-3>] $ \\j -> do
    前に進む 亀
  左を向く 亀`,
    generation: generation.loops,
  },
} satisfies Record<string, Problem>;
