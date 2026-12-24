import type { Problem } from '../../../../courses/manifest';
import { generation } from '../../../java/selectors';

export const problems = {
  haskellStraight: {
    title: '線を描こう(1)',
    program: `main :: IO ()
main = do
  亀 <- newTurtleAt <0-7> <0-5>
  前に進む 亀
  前に進む 亀`,
  },
  haskellStepBack: {
    title: '線を描こう(2)',
    program: `main :: IO ()
main = do
  亀 <- newTurtleAt <0-7> <0-6>
  前に進む 亀
  後に戻る 亀`,
  },
  haskellStepBackAndOn: {
    title: '線を描こう(3)',
    program: `main :: IO ()
main = do
  亀 <- newTurtleAt <0-7> <0-4>
  前に進む 亀
  前に進む 亀
  後に戻る 亀
  前に進む 亀
  前に進む 亀`,
  },
  haskellTurnRight: {
    title: '線を描こう(4)',
    program: `main :: IO ()
main = do
  亀 <- newTurtleAt <0-6> <0-6>
  前に進む 亀
  右を向く 亀
  前に進む 亀`,
  },
  haskellTurnLeftAndRight: {
    title: '線を描こう(5)',
    program: `main :: IO ()
main = do
  亀 <- newTurtleAt <0-6> <0-6>
  右を向く 亀
  前に進む 亀
  左を向く 亀
  前に進む 亀`,
  },
  haskellZigzag: {
    title: '線を描こう(6)',
    program: `main :: IO ()
main = do
  亀 <- newTurtleAt <0-5> <0-6>
  右を向く 亀
  前に進む 亀
  左を向く 亀
  前に進む 亀
  右を向く 亀
  前に進む 亀`,
  },
  haskellChallengeI1ForkReturn: {
    title: '道順をたどろう(1)',
    program: `main :: IO ()
main = do
  亀 <- newTurtleAt <0-5> <0-3>
  前に進む 亀
  前に進む 亀
  右を向く 亀
  前に進む 亀
  前に進む 亀
  後に戻る 亀
  後に戻る 亀
  左を向く 亀
  前に進む 亀
  前に進む 亀`,
    generation: generation.basics,
  },
  haskellChallengeI1BackwardEast: {
    title: '道順をたどろう(2)',
    program: `main :: IO ()
main = do
  亀 <- newTurtleAt <0-4> <0-3>
  前に進む 亀
  前に進む 亀
  左を向く 亀
  後に戻る 亀
  後に戻る 亀
  右を向く 亀
  前に進む 亀
  前に進む 亀
  右を向く 亀
  前に進む 亀`,
    generation: generation.basics,
  },
  haskellChallengeI1OpenArch: {
    title: '道順をたどろう(3)',
    program: `main :: IO ()
main = do
  亀 <- newTurtleAt <0-5> <0-3>
  前に進む 亀
  前に進む 亀
  前に進む 亀
  右を向く 亀
  前に進む 亀
  前に進む 亀
  右を向く 亀
  前に進む 亀
  前に進む 亀
  右を向く 亀
  前に進む 亀
  左を向く 亀
  後に戻る 亀
  後に戻る 亀
  後に戻る 亀`,
    generation: generation.basics,
  },
  haskellChallengeI1OffsetNotch: {
    title: '道順をたどろう(4)',
    program: `main :: IO ()
main = do
  亀 <- newTurtleAt <0-5> <0-4>
  前に進む 亀
  前に進む 亀
  前に進む 亀
  右を向く 亀
  前に進む 亀
  右を向く 亀
  前に進む 亀
  左を向く 亀
  前に進む 亀
  左を向く 亀
  前に進む 亀`,
    generation: generation.basics,
  },
  haskellChallengeI1CrossbarRetreat: {
    title: '道順をたどろう(5)',
    program: `main :: IO ()
main = do
  亀 <- newTurtleAt <0-4> <0-3>
  右を向く 亀
  前に進む 亀
  左を向く 亀
  前に進む 亀
  前に進む 亀
  右を向く 亀
  前に進む 亀
  前に進む 亀
  後に戻る 亀
  後に戻る 亀
  後に戻る 亀
  左を向く 亀
  前に進む 亀
  前に進む 亀`,
    generation: generation.basics,
  },
  haskellChallengeI1ReverseHook: {
    title: '道順をたどろう(6)',
    program: `main :: IO ()
main = do
  亀 <- newTurtleAt <0-4> <0-4>
  前に進む 亀
  前に進む 亀
  前に進む 亀
  右を向く 亀
  前に進む 亀
  前に進む 亀
  右を向く 亀
  前に進む 亀
  後に戻る 亀
  左を向く 亀
  前に進む 亀`,
    generation: generation.basics,
  },
} satisfies Record<string, Problem>;
