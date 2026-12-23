import type { Problem } from '../../../../courses/manifest';
import { generation } from '../../../java/selectors';

export const problems = {
  haskellFunction: {
    title: '関数を使おう(1)',
    program: `main :: IO ()
main = do
  亀 <- newTurtleAt <0-4> <0-5>
  二歩前に進める 亀
  右を向く 亀
  三歩前に進める 亀

二歩前に進める :: Turtle -> IO ()
二歩前に進める t = do
  前に進む t
  前に進む t

三歩前に進める :: Turtle -> IO ()
三歩前に進める t = do
  前に進む t
  前に進む t
  前に進む t`,
  },
  haskellFunctionArgument: {
    title: '関数を使おう(2)',
    program: `import Control.Monad

main :: IO ()
main = do
  亀 <- newTurtleAt <0-5> <0-4>
  進める 亀 <2-4>
  右を向く 亀
  進める 亀 <1-3>

進める :: Turtle -> Int -> IO ()
進める t n = forM_ [1 .. n] $ \\i -> do
  前に進む t`,
  },
  haskellFunctionCallsFunction: {
    title: '関数を使おう(3)',
    program: `main :: IO ()
main = do
  亀 <- newTurtleAt <0-3> <0-5>
  二歩前に進める 亀
  右を向く 亀
  四歩前に進める 亀

二歩前に進める :: Turtle -> IO ()
二歩前に進める t = do
  前に進む t
  前に進む t

四歩前に進める :: Turtle -> IO ()
四歩前に進める t = do
  二歩前に進める t
  二歩前に進める t`,
  },
  haskellReturnValue: {
    title: '値を返す関数を使おう(1)',
    program: `import Control.Monad

main :: IO ()
main = do
  亀 <- newTurtleAt <0-7> 0
  let x = 二倍する <1-4>
  forM_ [1 .. x] $ \\i -> do
    前に進む 亀

二倍する :: Int -> Int
二倍する a = a * 2`,
  },
  haskellReturnBool: {
    title: '値を返す関数を使おう(2)',
    program: `import Control.Monad

main :: IO ()
main = do
  亀 <- newTurtleAt <0-3> <0-4>
  forM_ [0 .. <2-4>] $ \\i -> do
    if 偶数か i
      then do
        右を向く 亀
        前に進む 亀
      else do
        前に進む 亀
        左を向く 亀

偶数か :: Int -> Bool
偶数か a = a \`mod\` 2 == 0`,
  },
  haskellReturnFromIO: {
    title: '値を返す関数を使おう(3)',
    program: `import Control.Monad

main :: IO ()
main = do
  亀 <- newTurtleAt <0-3> <0-4>
  k <- 進んで残りを返す 亀 <2-6>
  右を向く 亀
  forM_ [1 .. k] $ \\i -> do
    前に進む 亀

進んで残りを返す :: Turtle -> Int -> IO Int
進んで残りを返す t budget = do
  前に進む t
  前に進む t
  return (budget - 1)`,
  },
  haskellChallengeI7ValueSnapshot: {
    title: '引数に渡した値',
    program: `import Control.Monad

main :: IO ()
main = do
  亀 <- newTurtleAt <0-6> 0
  let n = <1-3>
  advance 亀 n
  forM_ [1 .. n] $ \\i -> do
    前に進む 亀
  右を向く 亀
  前に進む 亀

advance :: Turtle -> Int -> IO ()
advance t n = do
  let m = n + 1
  forM_ [1 .. m] $ \\j -> do
    前に進む t`,
    generation: generation.methods,
  },
  haskellChallengeI7TurtleArgument: {
    title: '渡した亀の状態',
    program: `main :: IO ()
main = do
  亀 <- newTurtleAt <0-4> <0-5>
  corner 亀
  前に進む 亀
  corner 亀
  後に戻る 亀

corner :: Turtle -> IO ()
corner t = do
  前に進む t
  右を向く t
  前に進む t
  後に戻る t`,
    generation: generation.methods,
  },
  haskellChallengeI7EarlyGuard: {
    title: '何もせずに終わる呼び出し',
    program: `main :: IO ()
main = do
  亀 <- newTurtleAt <3-6> <0-4>
  guarded 亀 0
  右を向く 亀
  guarded 亀 <1-3>
  前に進む 亀

guarded :: Turtle -> Int -> IO ()
guarded t n
  | n <= 0 = return ()
  | otherwise = do
      前に進む t
      左を向く t
      guarded t (n - 1)`,
    generation: generation.methods,
  },
  haskellChallengeI7ArgumentOrder: {
    title: '二つの引数の順番',
    program: `import Control.Monad

main :: IO ()
main = do
  亀 <- newTurtleAt <4-7> <0-3>
  let a = <1-3>
  let b = <2-4>
  moveBy 亀 b a

moveBy :: Turtle -> Int -> Int -> IO ()
moveBy t forward back = do
  forM_ [1 .. forward] $ \\i -> do
    前に進む t
  右を向く t
  forM_ [1 .. back] $ \\i -> do
    後に戻る t`,
    generation: generation.methods,
  },
  haskellChallengeI7ChainedReturn: {
    title: '戻り値を次の呼び出しへ',
    program: `import Control.Monad

main :: IO ()
main = do
  亀 <- newTurtleAt <0-7> 0
  let n = next (next <0-3>)
  forM_ [1 .. n] $ \\i -> do
    前に進む 亀

next :: Int -> Int
next x = x + 2`,
    generation: generation.methods,
  },
  haskellChallengeI7ReturnDoesNotStop: {
    title: '処理を止めないreturn',
    program: `import Control.Monad

main :: IO ()
main = do
  亀 <- newTurtleAt <0-3> <0-4>
  k <- stepAndCount 亀 <1-4>
  右を向く 亀
  forM_ [1 .. k] $ \\i -> do
    前に進む 亀

stepAndCount :: Turtle -> Int -> IO Int
stepAndCount t n = do
  return n
  前に進む t
  return (n + 1)`,
    generation: generation.methods,
  },
} satisfies Record<string, Problem>;
