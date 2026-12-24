import type { Problem } from '../../../../courses/manifest';
import { generation } from '../../../java/selectors';

export const problems = {
  haskellMaybeResult: {
    title: '失敗を返そう(1)',
    program: `import Control.Monad

main :: IO ()
main = do
  t <- newTurtleAt <1-5> <0-4>
  walkHalf t <2-7>
  右を向く t
  walkHalf t 0

walkHalf :: Turtle -> Int -> IO ()
walkHalf t n = case half n of
  Nothing -> 後に戻る t
  Just k -> forM_ [1 .. k] $ \\i -> do
    前に進む t

half :: Int -> Maybe Int
half n = if n > 0 then Just (n \`div\` 2) else Nothing`,
  },
  haskellEitherResult: {
    title: '失敗を返そう(2)',
    program: `import Control.Monad

main :: IO ()
main = do
  t <- newTurtleAt <0-3> <0-3>
  move t <1-4>
  move t 9

move :: Turtle -> Int -> IO ()
move t n = case checkSteps n of
  Left message -> do
    putStrLn message
    右を向く t
  Right k -> forM_ [1 .. k] $ \\i -> do
    前に進む t

checkSteps :: Int -> Either String Int
checkSteps n = if n <= 3 then Right n else Left "too far"`,
  },
  haskellThrowCatch: {
    title: '例外を投げよう(1)',
    program: `import Control.Exception
import Control.Monad

data Blocked = Blocked deriving Show

instance Exception Blocked

main :: IO ()
main = do
  t <- newTurtleAt <0-5> <0-6>
  catch (forM_ [1 .. 7] $ \\i -> forwardOrThrow t) $ \\Blocked -> do
    右を向く t
  前に進む t

forwardOrThrow :: Turtle -> IO ()
forwardOrThrow t = do
  ok <- 前に進めるか t
  if ok
    then 前に進む t
    else throwIO Blocked`,
  },
  haskellTryResult: {
    title: '例外を投げよう(2)',
    program: `import Control.Exception

data Blocked = Blocked deriving Show

instance Exception Blocked

main :: IO ()
main = do
  t <- newTurtleAt <0-6> <4-6>
  r1 <- try (forwardOrThrow t) :: IO (Either Blocked ())
  r2 <- try (forwardOrThrow t) :: IO (Either Blocked ())
  r3 <- try (forwardOrThrow t) :: IO (Either Blocked ())
  case r3 of
    Left Blocked -> 右を向く t
    Right () -> 左を向く t
  前に進む t

forwardOrThrow :: Turtle -> IO ()
forwardOrThrow t = do
  ok <- 前に進めるか t
  if ok
    then 前に進む t
    else throwIO Blocked`,
  },
  haskellExceptionValue: {
    title: '例外を投げよう(3)',
    program: `import Control.Exception
import Control.Monad

data TooFar = TooFar Int deriving Show

instance Exception TooFar

main :: IO ()
main = do
  t <- newTurtleAt <0-7> <0-3>
  handle (\\(TooFar n) -> forM_ [1 .. n] $ \\i -> 後に戻る t) $ do
    前に進む t
    前に進む t
    throwIO (TooFar <1-3>)
    前に進む t
  前に進む t`,
  },
  haskellChallengeII7ThrowBeforeMove: {
    title: '引数を確かめて投げる例外',
    program: `import Control.Exception
import Control.Monad

data Stop = Stop deriving Show

instance Exception Stop

main :: IO ()
main = do
  t <- newTurtleAt <0-6> <0-5>
  step t 6
  catch (step t 2) $ \\Stop -> do
    右を向く t
  前に進む t

step :: Turtle -> Int -> IO ()
step t n = do
  when (n < 5) $ throwIO Stop
  前に進む t`,
    generation: generation.exceptions,
  },
  haskellChallengeII7ThrowPartway: {
    title: '繰り返しの中で投げる例外',
    program: `import Control.Exception
import Control.Monad

data Stop = Stop deriving Show

instance Exception Stop

main :: IO ()
main = do
  t <- newTurtleAt <0-7> 0
  catch (walk t <2-5>) $ \\Stop -> do
    後に戻る t

walk :: Turtle -> Int -> IO ()
walk t limit = forM_ [1 .. 6] $ \\i -> do
  when (i == limit) $ throwIO Stop
  前に進む t`,
    generation: generation.exceptions,
  },
  haskellChallengeII7RecoverInside: {
    title: '関数の中で回復する',
    program: `import Control.Exception

data Blocked = Blocked deriving Show

instance Exception Blocked

main :: IO ()
main = do
  t <- newTurtleAt <0-4> <4-7>
  safeStep t
  safeStep t
  safeStep t
  前に進む t

safeStep :: Turtle -> IO ()
safeStep t = catch (forwardOrThrow t) $ \\Blocked -> do
  右を向く t

forwardOrThrow :: Turtle -> IO ()
forwardOrThrow t = do
  ok <- 前に進めるか t
  if ok
    then 前に進む t
    else throwIO Blocked`,
    generation: generation.exceptions,
  },
  haskellChallengeII7CatchEachTime: {
    title: '各回の例外を受け止める',
    program: `import Control.Exception
import Control.Monad

data Odd = Odd deriving Show

instance Exception Odd

main :: IO ()
main = do
  t <- newTurtleAt <0-4> <3-6>
  forM_ [1 .. <2-5>] $ \\i -> do
    handle (\\Odd -> 右を向く t) $ do
      when (odd i) $ throwIO Odd
      前に進む t
    前に進む t`,
    generation: generation.exceptions,
  },
  haskellChallengeII7Rethrow: {
    title: '例外を別の種類に変える',
    program: `import Control.Exception

data Blocked = Blocked deriving Show

instance Exception Blocked

data GiveUp = GiveUp Int deriving Show

instance Exception GiveUp

main :: IO ()
main = do
  t <- newTurtleAt <2-7> <3-6>
  handle (\\(GiveUp n) -> mapM_ (\\i -> 後に戻る t) [1 .. n]) $ do
    catch (walk t) $ \\Blocked -> do
      右を向く t
      throwIO (GiveUp 2)
  右を向く t

walk :: Turtle -> IO ()
walk t = do
  ok <- 前に進めるか t
  if ok
    then do
      前に進む t
      walk t
    else throwIO Blocked`,
    generation: generation.exceptions,
  },
} satisfies Record<string, Problem>;
