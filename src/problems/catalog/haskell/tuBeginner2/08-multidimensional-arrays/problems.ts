import type { Problem } from '../../../../courses/manifest';
import { generation } from '../../../java/selectors';

export const problems = {
  haskellGrid: {
    title: '二次元のリスト(1)',
    program: `import Control.Monad

main :: IO ()
main = do
  t <- newTurtleAt <0-3> <1-3>
  let grid = [[1, 2], [<1-3>, 1]]
  forM_ grid $ \\row -> do
    forM_ row $ \\n -> do
      進める t n
      右を向く t

進める :: Turtle -> Int -> IO ()
進める t n = forM_ [1 .. n] $ \\i -> do
  前に進む t`,
  },
  haskellGridIndex: {
    title: '二次元のリスト(2)',
    program: `import Control.Monad

main :: IO ()
main = do
  t <- newTurtleAt <0-3> <0-3>
  let grid = [[0, 1, 0], [<0-2>, 0, 2]]
  forM_ [0 .. 1] $ \\i -> do
    forM_ [0 .. 2] $ \\j -> do
      if grid !! i !! j == 0
        then 前に進む t
        else 右を向く t`,
  },
  haskellGridRowLengths: {
    title: '二次元のリスト(3)',
    program: `import Control.Monad

main :: IO ()
main = do
  t <- newTurtleAt <0-3> <0-3>
  let grid = [[1, 1, 1], replicate <1-3> 1, [2, 2]]
  forM_ grid $ \\row -> do
    forM_ [1 .. length row] $ \\i -> do
      前に進む t
    右を向く t`,
  },
  haskellCubeLayer: {
    title: '三次元のリスト(1)',
    program: `import Control.Monad

main :: IO ()
main = do
  t <- newTurtleAt <0-3> <0-3>
  let cube = [[[1, 2], [2, 1]], [[3, 1], [1, 1]]]
  let layer = cube !! <0-2>
  forM_ layer $ \\row -> do
    forM_ [1 .. head row] $ \\i -> do
      前に進む t
    右を向く t`,
  },
  haskellCubeSum: {
    title: '三次元のリスト(2)',
    program: `import Control.Monad

main :: IO ()
main = do
  t <- newTurtleAt <0-7> 0
  let cube = [[[1, 0], [0, 1]], [[<0-3>, 1], [0, 1]]]
  let total = sum (map sum (cube !! 1))
  forM_ [1 .. total] $ \\i -> do
    前に進む t`,
  },
  haskellCubeNested: {
    title: '三次元のリスト(3)',
    program: `import Control.Monad

main :: IO ()
main = do
  t <- newTurtleAt <1-4> <0-3>
  let cube = [[[1], [0]], [[<0-2>], [1]]]
  forM_ cube $ \\layer -> do
    forM_ layer $ \\row -> do
      forM_ row $ \\n -> do
        if n == 1
          then 前に進む t
          else 右を向く t
    左を向く t`,
  },
  haskellChallengeII8RowSum: {
    title: '選んだ行の合計',
    program: `import Control.Monad

main :: IO ()
main = do
  t <- newTurtleAt <0-7> 0
  let grid = [[1, 2], [<0-3>, 1], [2, 2]]
  let r = <0-2>
  forM_ [1 .. sum (grid !! r)] $ \\i -> do
    前に進む t`,
    generation: generation.exceptions,
  },
  haskellChallengeII8Column: {
    title: '列をたどる',
    program: `import Control.Monad

main :: IO ()
main = do
  t <- newTurtleAt <0-3> <0-3>
  let grid = [[1, 2], [1, <1-3>], [2, 1]]
  forM_ grid $ \\row -> do
    forM_ [1 .. row !! 1] $ \\i -> do
      前に進む t
    右を向く t
  前に進む t`,
    generation: generation.exceptions,
  },
  haskellChallengeII8Diagonal: {
    title: '対角の値を比べる',
    program: `import Control.Monad

main :: IO ()
main = do
  t <- newTurtleAt <1-5> <1-5>
  let grid = [[<0-2>, 5, 1], [0, 1, 5], [5, 0, 0]]
  forM_ [0 .. 2] $ \\i -> do
    if grid !! i !! i > 0
      then 前に進む t
      else 左を向く t`,
    generation: generation.exceptions,
  },
  haskellChallengeII8SwappedRows: {
    title: '行から作り直したリスト',
    program: `import Control.Monad

main :: IO ()
main = do
  t <- newTurtleAt <0-3> <1-4>
  let grid = [[<1-3>, 1], [2, 1]]
  let swapped = [grid !! 1, grid !! 0]
  forM_ swapped $ \\row -> do
    forM_ row $ \\n -> do
      forM_ [1 .. n] $ \\i -> do
        前に進む t
      右を向く t`,
    generation: generation.exceptions,
  },
  haskellChallengeII8AcrossLayers: {
    title: '層をまたいで足す',
    program: `import Control.Monad

main :: IO ()
main = do
  t <- newTurtleAt <0-3> <0-3>
  let cube = [[[1, 0], [1, <1-3>]], [[1, 2], [1, 0]]]
  forM_ [0 .. 1] $ \\i -> do
    let n = cube !! 0 !! i !! 1 + cube !! 1 !! i !! 1
    forM_ [1 .. n] $ \\j -> do
      前に進む t
    右を向く t`,
    generation: generation.exceptions,
  },
} satisfies Record<string, Problem>;
