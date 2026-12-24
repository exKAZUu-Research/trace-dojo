import type { Problem } from '../../../../courses/manifest';
import { generation } from '../../../java/selectors';

export const problems = {
  haskellSquare: {
    title: '図形を描こう(1)',
    program: `main :: IO ()
main = do
  亀 <- newTurtleAt <1-6> <1-6>
  前に進む 亀
  右を向く 亀
  前に進む 亀
  右を向く 亀
  前に進む 亀`,
  },
  haskellSquareLeft: {
    title: '図形を描こう(2)',
    program: `main :: IO ()
main = do
  亀 <- newTurtleAt <1-7> <0-6>
  前に進む 亀
  左を向く 亀
  前に進む 亀
  左を向く 亀
  前に進む 亀
  左を向く 亀
  前に進む 亀`,
  },
  haskellLet: {
    title: 'letを使おう(1)',
    program: `main :: IO ()
main = do
  let x = <1-6>
  亀 <- newTurtleAt x <0-6>
  前に進む 亀`,
  },
  haskellLetChain: {
    title: 'letを使おう(2)',
    program: `main :: IO ()
main = do
  let a = <1-4>
  let b = a + 1
  let c = b + 1
  亀 <- newTurtleAt b c
  前に進む 亀`,
  },
  haskellLetDiv: {
    title: 'letを使おう(3)',
    program: `main :: IO ()
main = do
  let x = <1-6>
  let y = (x * 2) \`div\` 3
  亀 <- newTurtleAt (x - 1) (y + 1)
  前に進む 亀`,
  },
  haskellLetMod: {
    title: 'letを使おう(4)',
    program: `main :: IO ()
main = do
  let x = <0-3>
  let y = (x * 3) + 2
  let z = (y * 2) - (x * 3)
  let a = (z \`div\` 4) \`mod\` 7
  let b = (a + y) \`mod\` 7
  亀 <- newTurtleAt a b
  後に戻る 亀`,
  },
  haskellChallengeI2ShadowedCopy: {
    title: '写してから覆い隠す名前',
    program: `main :: IO ()
main = do
  let x = <1-4>
  let y = x
  let x = y + 2
  亀 <- newTurtleAt x y
  前に進む 亀
  左を向く 亀
  前に進む 亀
  後に戻る 亀
  右を向く 亀
  前に進む 亀`,
    generation: generation.variables,
  },
  haskellChallengeI2Swap: {
    title: '名前を入れ替える',
    program: `main :: IO ()
main = do
  let x = <0-4>
  let y = <2-5>
  let saved = x
  let x = y
  let y = saved
  亀 <- newTurtleAt x y
  前に進む 亀
  左を向く 亀
  前に進む 亀
  前に進む 亀`,
    generation: generation.variables,
  },
  haskellChallengeI2QuotientRemainder: {
    title: '商と余りの座標',
    program: `main :: IO ()
main = do
  let total = <9-15>
  let x = total \`div\` 3
  let y = total \`mod\` 3
  亀 <- newTurtleAt x y
  左を向く 亀
  前に進む 亀
  右を向く 亀
  前に進む 亀
  前に進む 亀`,
    generation: generation.variables,
  },
  haskellChallengeI2LateShadow: {
    title: '作った後で覆い隠す名前',
    program: `main :: IO ()
main = do
  let x = <1-5>
  let y = <0-4>
  亀 <- newTurtleAt x y
  let x = y + 2
  前に進む 亀
  右を向く 亀
  前に進む 亀
  左を向く 亀
  前に進む 亀`,
    generation: generation.variables,
  },
  haskellChallengeI2Diamond: {
    title: '合流する計算',
    program: `main :: IO ()
main = do
  let base = <1-5>
  let left = base + 1
  let right = base * 2
  let x = right - left
  let y = right \`div\` base
  亀 <- newTurtleAt x y
  前に進む 亀
  右を向く 亀
  前に進む 亀
  後に戻る 亀`,
    generation: generation.variables,
  },
  haskellChallengeI2DivisionOrder: {
    title: '割る順番',
    program: `main :: IO ()
main = do
  let n = <3-8>
  let x = (n \`div\` 2) + 1
  let y = (n + 1) \`div\` 2
  亀 <- newTurtleAt x y
  左を向く 亀
  前に進む 亀
  右を向く 亀
  前に進む 亀
  後に戻る 亀`,
    generation: generation.variables,
  },
} satisfies Record<string, Problem>;
