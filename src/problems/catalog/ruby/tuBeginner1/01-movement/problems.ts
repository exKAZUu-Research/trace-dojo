import type { Problem } from '../../../../courses/manifest';
import { generation } from '../../../java/selectors';

export const problems = {
  rubyStraight: {
    title: '線を描こう(1)',
    program: `亀 = Turtle.new(<0-7>, <0-4>)
亀.前に進む
亀.前に進む
亀.前に進む`,
  },
  rubyStepBack: {
    title: '線を描こう(2)',
    program: `亀 = Turtle.new(<0-7>, <0-4>)
亀.前に進む
亀.前に進む
亀.前に進む
亀.後に戻る
亀.後に戻る`,
  },
  rubyTurnRight: {
    title: '線を描こう(3)',
    program: `亀 = Turtle.new(<0-5>, <0-7>)
亀.右を向く
亀.前に進む
亀.前に進む`,
  },
  rubyTurnAround: {
    title: '線を描こう(4)',
    program: `亀 = Turtle.new(<0-7>, <2-7>)
亀.右を向く
亀.右を向く
亀.前に進む
亀.前に進む`,
  },
  rubyBackAfterTurn: {
    title: '線を描こう(5)',
    program: `亀 = Turtle.new(<0-5>, <0-6>)
亀.前に進む
亀.左を向く
亀.後に戻る
亀.後に戻る`,
  },
  rubyStairs: {
    title: '線を描こう(6)',
    program: `亀 = Turtle.new(<0-4>, <0-5>)
亀.右を向く
亀.前に進む
亀.左を向く
亀.前に進む
亀.右を向く
亀.前に進む`,
  },
  rubyChallengeI1ForkReturn: {
    title: '道順をたどろう(1)',
    program: `亀 = Turtle.new(<0-5>, <0-3>)
亀.前に進む
亀.前に進む
亀.右を向く
亀.前に進む
亀.前に進む
亀.後に戻る
亀.後に戻る
亀.左を向く
亀.前に進む
亀.前に進む`,
    generation: generation.basics,
  },
  rubyChallengeI1BackwardStairs: {
    title: '道順をたどろう(2)',
    program: `亀 = Turtle.new(<0-5>, <2-7>)
亀.左を向く
亀.後に戻る
亀.右を向く
亀.後に戻る
亀.左を向く
亀.後に戻る
亀.右を向く
亀.後に戻る`,
    generation: generation.basics,
  },
  rubyChallengeI1Arch: {
    title: '道順をたどろう(3)',
    program: `亀 = Turtle.new(<0-5>, <0-4>)
亀.前に進む
亀.前に進む
亀.前に進む
亀.右を向く
亀.前に進む
亀.前に進む
亀.右を向く
亀.前に進む
亀.前に進む
亀.前に進む`,
    generation: generation.basics,
  },
  rubyChallengeI1CrossOwnLine: {
    title: '道順をたどろう(4)',
    program: `亀 = Turtle.new(<0-5>, <1-6>)
亀.右を向く
亀.前に進む
亀.前に進む
亀.左を向く
亀.前に進む
亀.左を向く
亀.前に進む
亀.左を向く
亀.前に進む
亀.前に進む`,
    generation: generation.basics,
  },
  rubyChallengeI1ThreeLefts: {
    title: '道順をたどろう(5)',
    program: `亀 = Turtle.new(<0-5>, <0-4>)
亀.前に進む
亀.左を向く
亀.左を向く
亀.左を向く
亀.前に進む
亀.前に進む
亀.右を向く
亀.後に戻る
亀.後に戻る`,
    generation: generation.basics,
  },
  rubyChallengeI1BackwardCorner: {
    title: '道順をたどろう(6)',
    program: `亀 = Turtle.new(<2-7>, <2-6>)
亀.後に戻る
亀.後に戻る
亀.右を向く
亀.後に戻る
亀.後に戻る
亀.左を向く
亀.前に進む`,
    generation: generation.basics,
  },
} satisfies Record<string, Problem>;
