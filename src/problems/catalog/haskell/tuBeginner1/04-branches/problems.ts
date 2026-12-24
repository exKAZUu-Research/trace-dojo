import type { Problem } from '../../../../courses/manifest';
import { generation } from '../../../java/selectors';

export const problems = {
  haskellNestedForM: {
    title: '入れ子のforM_を使おう(1)',
    program: `import Control.Monad

main :: IO ()
main = do
  亀 <- newTurtleAt <0-4> <0-4>
  forM_ [1 .. <2-4>] $ \\i -> do
    forM_ [1 .. <2-4>] $ \\j -> do
      前に進む 亀
    右を向く 亀`,
  },
  haskellNestedForMShrinking: {
    title: '入れ子のforM_を使おう(2)',
    program: `import Control.Monad

main :: IO ()
main = do
  亀 <- newTurtleAt <0-3> <0-3>
  let n = <3-5>
  forM_ [n, n - 1 .. 1] $ \\i -> do
    forM_ [1 .. i] $ \\j -> do
      前に進む 亀
    右を向く 亀`,
  },
  haskellNestedForMStairs: {
    title: '入れ子のforM_を使おう(3)',
    program: `import Control.Monad

main :: IO ()
main = do
  亀 <- newTurtleAt <0-4> 0
  forM_ [0 .. <1-3>] $ \\i -> do
    forM_ [<0-2> .. i] $ \\j -> do
      前に進む 亀
    右を向く 亀
    forM_ [1 .. i] $ \\k -> do
      前に進む 亀
    左を向く 亀`,
  },
  haskellWhen: {
    title: 'ifを使おう(1)',
    program: `import Control.Monad

main :: IO ()
main = do
  亀 <- newTurtleAt <0-4> <0-4>
  forM_ [0 .. <6-9>] $ \\i -> do
    前に進む 亀
    when (i \`mod\` 3 == 2) $ 右を向く 亀`,
  },
  haskellIfElse: {
    title: 'ifを使おう(2)',
    program: `import Control.Monad

main :: IO ()
main = do
  亀 <- newTurtleAt <0-4> <0-4>
  forM_ [0 .. <3-6>] $ \\i -> do
    前に進む 亀
    if i \`mod\` 2 == 0
      then 右を向く 亀
      else 左を向く 亀`,
  },
  haskellIfInNestedForM: {
    title: 'ifを使おう(3)',
    program: `import Control.Monad

main :: IO ()
main = do
  亀 <- newTurtleAt <0-1> <0-3>
  forM_ [1 .. <2-4>] $ \\i -> do
    forM_ [0 .. <1-3>] $ \\j -> do
      if j \`mod\` 2 == 0
        then 前に進む 亀
        else 右を向く 亀
    前に進む 亀
    左を向く 亀`,
  },
  haskellChallengeI4InnerCountdown: {
    title: '内側で数え直す',
    program: `import Control.Monad

main :: IO ()
main = do
  亀 <- newTurtleAt <2-7> <3-7>
  let k = <1-3>
  forM_ [1 .. 2] $ \\i -> do
    forM_ [k, k - 1 .. 1] $ \\j -> do
      後に戻る 亀
    右を向く 亀
  前に進む 亀`,
    generation: generation.branches,
  },
  haskellChallengeI4EmptyInnerPass: {
    title: '外側の番号で決まる内側の範囲',
    program: `import Control.Monad

main :: IO ()
main = do
  亀 <- newTurtleAt <2-5> <3-6>
  forM_ [0 .. <2-4>] $ \\i -> do
    forM_ [1 .. i] $ \\j -> do
      前に進む 亀
    右を向く 亀
  後に戻る 亀`,
    generation: generation.branches,
  },
  haskellChallengeI4DependentStart: {
    title: '外側から始まる番号',
    program: `import Control.Monad

main :: IO ()
main = do
  亀 <- newTurtleAt <1-4> <1-4>
  let n = <2-4>
  forM_ [1 .. n] $ \\i -> do
    forM_ [i .. n] $ \\j -> do
      前に進む 亀
    右を向く 亀
  後に戻る 亀`,
    generation: generation.branches,
  },
  haskellChallengeI4UpdatedCondition: {
    title: '計算してから判定',
    program: `import Control.Monad

main :: IO ()
main = do
  亀 <- newTurtleAt <1-4> <2-5>
  forM_ [1 .. 4] $ \\i -> do
    let n = i * 2
    if n < <3-8>
      then 右を向く 亀
      else 前に進む 亀`,
    generation: generation.branches,
  },
  haskellChallengeI4NestedConditions: {
    title: '入れ子の判定',
    program: `import Control.Monad

main :: IO ()
main = do
  亀 <- newTurtleAt <0-2> <0-6>
  forM_ [0 .. <2-4>] $ \\i -> do
    when (i > 0) $
      if i == 1
        then 右を向く 亀
        else 前に進む 亀
    前に進む 亀`,
    generation: generation.branches,
  },
  haskellChallengeI4BranchValue: {
    title: '分岐で変わる値',
    program: `import Control.Monad

main :: IO ()
main = do
  亀 <- newTurtleAt <0-4> <0-4>
  forM_ [1 .. <3-6>] $ \\i -> do
    let steps = if even i then 2 else 1
    forM_ [1 .. steps] $ \\j -> do
      前に進む 亀
    右を向く 亀`,
    generation: generation.branches,
  },
} satisfies Record<string, Problem>;
