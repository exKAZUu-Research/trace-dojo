import type { Problem } from '../../../../courses/manifest';
import { generation } from '../../../java/selectors';

export const problems = {
  haskellMultiTurtle: {
    title: '複数の亀を使おう(1)',
    program: `main :: IO ()
main = do
  t1 <- newTurtleAt <0-3> <0-6>
  t2 <- newTurtleAt <4-7> <0-6>
  前に進む t1
  右を向く t1
  前に進む t2
  左を向く t2`,
  },
  haskellMultiTurtleLoop: {
    title: '複数の亀を使おう(2)',
    program: `import Control.Monad

main :: IO ()
main = do
  t1 <- newTurtleAt 0 <4-7>
  t2 <- newTurtleAt 6 <0-3>
  右を向く t1
  右を向く t1
  forM_ [0 .. <2-5>] $ \\i -> do
    前に進む t1
    前に進む t2
    if even i
      then do
        左を向く t1
        左を向く t2
      else do
        右を向く t1
        右を向く t2`,
  },
  haskellTurtleList: {
    title: '複数の亀を使おう(3)',
    program: `import Control.Monad

main :: IO ()
main = do
  ts <- mapM (\\i -> newTurtleAt (<0-2> + i * 2) 0) [0 .. 2]
  forM_ [1 .. <2-4>] $ \\k -> do
    forM_ (zip [0 ..] ts) $ \\(j, t) -> do
      進める t j

進める :: Turtle -> Int -> IO () -- atomic
進める t n = forM_ [1 .. n] $ \\i -> do
  前に進む t`,
  },
  haskellGarbageCollection: {
    title: 'ガベージコレクション(1)',
    program: `main :: IO ()
main = do
  t1 <- newTurtleAt <0-3> <0-4>
  前に進む t1
  右を向く t1
  t2 <- newTurtleAt <4-7> <0-5>
  前に進む t2
  let t2 = t1
  前に進む t2`,
  },
  haskellGarbageCollectionChain: {
    title: 'ガベージコレクション(2)',
    program: `main :: IO ()
main = do
  t1 <- newTurtleAt <0-2> <0-3>
  t2 <- newTurtleAt <3-5> <0-3>
  t3 <- newTurtleAt 6 <0-3>
  前に進む t1
  前に進む t2
  前に進む t3
  let t2 = t1
  let t3 = t2
  前に進む t3
  前に進む t2
  前に進む t1`,
  },
  haskellGarbageCollectionFunction: {
    title: 'ガベージコレクション(3)',
    program: `import Control.Monad

main :: IO ()
main = do
  線を描く <0-3> 6 <2-4>
  線を描く <0-3> 0 <2-4>
  t <- newTurtleAt 3 3
  右を向く t

線を描く :: Int -> Int -> Int -> IO ()
線を描く x y len = do
  t <- newTurtleAt x y
  右を向く t
  forM_ [1 .. len - 1] $ \\i -> do
    前に進む t`,
  },
  haskellChallengeII1TwoNames: {
    title: '同じ亀を指す二つの名前',
    program: `main :: IO ()
main = do
  t1 <- newTurtleAt <0-5> <0-4>
  let t2 = t1
  前に進む t1
  右を向く t2
  前に進む t2
  左を向く t1
  前に進む t1`,
    generation: generation.arrays,
  },
  haskellChallengeII1SwappedNames: {
    title: '名前を交換した後の動き',
    program: `main :: IO ()
main = do
  a <- newTurtleAt <0-3> <0-5>
  b <- newTurtleAt <4-6> <0-5>
  前に進む a
  let saved = a
  let a = b
  let b = saved
  右を向く a
  前に進む b
  前に進む a`,
    generation: generation.arrays,
  },
  haskellChallengeII1ListAlias: {
    title: 'リストの中の亀と別名',
    program: `main :: IO ()
main = do
  t1 <- newTurtleAt <0-3> <0-5>
  t2 <- newTurtleAt <4-6> <0-5>
  let ts = [t1, t2]
  let t = ts !! <0-2>
  前に進む t
  右を向く (ts !! 1)
  前に進む t2`,
    generation: generation.arrays,
  },
  haskellChallengeII1VanishedBlocker: {
    title: '名前を付け替えた後の前に進めるか',
    program: `main :: IO ()
main = do
  let x = <0-6>
  t1 <- newTurtleAt x <1-4>
  t2 <- newTurtleAt x 5
  go t1
  右を向く t1
  前に進む t1
  後に戻る t1
  左を向く t1
  let t2 = t1
  go t1

go :: Turtle -> IO ()
go t = do
  ok <- 前に進めるか t
  if ok
    then do
      前に進む t
      go t
    else return ()`,
    generation: generation.arrays,
  },
  haskellChallengeII1KeptReference: {
    title: '元の名前を残して新しい亀へ',
    program: `main :: IO ()
main = do
  t <- newTurtleAt <0-3> <0-5>
  前に進む t
  let old = t
  t <- newTurtleAt <4-7> <0-5>
  前に進む t
  右を向く old
  前に進む old`,
    generation: generation.arrays,
  },
} satisfies Record<string, Problem>;
