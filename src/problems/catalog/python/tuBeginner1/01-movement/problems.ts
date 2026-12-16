import type { Problem } from '../../../../courses/manifest';
import { generation } from '../../../java/selectors';

export const problems = {
  pythonStraight: {
    title: '右を向いて四歩',
    program: `亀 = Turtle(<0-3>, <0-4>)
亀.右を向く()
亀.前に進む()
亀.前に進む()
亀.前に進む()
亀.前に進む()`,
  },
  pythonStraight2: {
    title: '右を向いて五歩',
    program: `亀 = Turtle(<0-2>, <0-4>)
亀.右を向く()
亀.前に進む()
亀.前に進む()
亀.前に進む()
亀.前に進む()
亀.前に進む()`,
  },
  pythonStepBack: {
    title: '進みすぎて一歩戻る',
    program: `亀 = Turtle(<0-4>, <0-4>)
亀.前に進む()
亀.前に進む()
亀.前に進む()
亀.後に戻る()`,
  },
  pythonStepBack2: {
    title: '三歩進んで二歩下がる',
    program: `亀 = Turtle(<0-4>, <0-4>)
亀.前に進む()
亀.前に進む()
亀.前に進む()
亀.後に戻る()
亀.後に戻る()`,
  },
  pythonTurnRight: {
    title: '右へ向かう道',
    program: `亀 = Turtle(<0-4>, <0-4>)
亀.右を向く()
亀.前に進む()
亀.前に進む()`,
  },
  pythonTurnRight2: {
    title: '低い位置で曲がる道',
    program: `亀 = Turtle(<0-3>, <0-3>)
亀.前に進む()
亀.右を向く()
亀.前に進む()
亀.前に進む()
亀.前に進む()
亀.前に進む()`,
  },
  pythonTurnLeftAndRight: {
    title: '二歩目で上へ',
    program: `亀 = Turtle(<0-4>, <0-4>)
亀.右を向く()
亀.前に進む()
亀.前に進む()
亀.左を向く()
亀.前に進む()`,
  },
  pythonTurnLeftAndRight2: {
    title: '二段目の曲がり角',
    program: `亀 = Turtle(<0-4>, <0-4>)
亀.前に進む()
亀.前に進む()
亀.右を向く()
亀.前に進む()
亀.左を向く()
亀.前に進む()`,
  },
  pythonTurnLeftAndRight3: {
    title: '背の高い階段',
    program: `亀 = Turtle(<0-4>, <0-4>)
亀.右を向く()
亀.前に進む()
亀.左を向く()
亀.前に進む()
亀.前に進む()
亀.右を向く()
亀.前に進む()`,
  },
  pythonTurnLeftAndRight4: {
    title: '長い横道の先',
    program: `亀 = Turtle(<0-4>, <0-4>)
亀.前に進む()
亀.右を向く()
亀.前に進む()
亀.前に進む()
亀.前に進む()
亀.左を向く()
亀.前に進む()
亀.前に進む()
亀.後に戻る()`,
  },
  pythonChallengeI1LowBranch: {
    title: '低い枝に寄り道',
    program: `亀 = Turtle(<0-4>, <0-4>)
亀.前に進む()
亀.右を向く()
亀.前に進む()
亀.前に進む()
亀.前に進む()
亀.後に戻る()
亀.後に戻る()
亀.左を向く()
亀.前に進む()
亀.前に進む()`,
    generation: generation.basics,
  },
  pythonChallengeI1BackwardStairs: {
    title: '後ろ向きに上る段差',
    program: `亀 = Turtle(<0-4>, <0-4>)
亀.前に進む()
亀.左を向く()
亀.後に戻る()
亀.右を向く()
亀.前に進む()
亀.左を向く()
亀.後に戻る()
亀.後に戻る()
亀.右を向く()
亀.前に進む()`,
    generation: generation.basics,
  },
  pythonChallengeI1TallGate: {
    title: '背の高い門をくぐる',
    program: `亀 = Turtle(<0-4>, <0-3>)
亀.前に進む()
亀.前に進む()
亀.前に進む()
亀.前に進む()
亀.右を向く()
亀.前に進む()
亀.前に進む()
亀.前に進む()
亀.右を向く()
亀.前に進む()
亀.前に進む()
亀.左を向く()
亀.後に戻る()
亀.後に戻る()
亀.右を向く()`,
    generation: generation.basics,
  },
  pythonChallengeI1SideBump: {
    title: '途中で出っぱる道',
    program: `亀 = Turtle(<0-3>, <0-6>)
亀.右を向く()
亀.前に進む()
亀.前に進む()
亀.左を向く()
亀.前に進む()
亀.右を向く()
亀.前に進む()
亀.右を向く()
亀.前に進む()
亀.左を向く()
亀.前に進む()`,
    generation: generation.basics,
  },
  pythonChallengeI1CrossSign: {
    title: '十字路を描く',
    program: `亀 = Turtle(<0-4>, <0-4>)
亀.右を向く()
亀.前に進む()
亀.前に進む()
亀.左を向く()
亀.前に進む()
亀.前に進む()
亀.前に進む()
亀.後に戻る()
亀.左を向く()
亀.前に進む()
亀.後に戻る()
亀.後に戻る()
亀.前に進む()
亀.右を向く()`,
    generation: generation.basics,
  },
  pythonChallengeI1HookTip: {
    title: '先が曲がった釣り針',
    program: `亀 = Turtle(<0-4>, <0-4>)
亀.前に進む()
亀.前に進む()
亀.右を向く()
亀.前に進む()
亀.前に進む()
亀.前に進む()
亀.左を向く()
亀.前に進む()
亀.左を向く()
亀.前に進む()
亀.右を向く()`,
    generation: generation.basics,
  },
  pythonChallengeI1StairPause: {
    title: '段の途中で引き返す',
    program: `亀 = Turtle(<0-4>, <0-5>)
亀.右を向く()
亀.前に進む()
亀.左を向く()
亀.前に進む()
亀.右を向く()
亀.前に進む()
亀.前に進む()
亀.左を向く()
亀.前に進む()
亀.後に戻る()
亀.後に戻る()`,
    generation: generation.basics,
  },
  pythonChallengeI1FoldedPath: {
    title: '折りたたまれた道',
    program: `亀 = Turtle(<0-4>, <0-5>)
亀.右を向く()
亀.前に進む()
亀.前に進む()
亀.前に進む()
亀.左を向く()
亀.前に進む()
亀.左を向く()
亀.前に進む()
亀.前に進む()
亀.右を向く()
亀.前に進む()
亀.右を向く()
亀.前に進む()
亀.左を向く()
亀.後に戻る()`,
    generation: generation.basics,
  },
  pythonChallengeI1BothSides: {
    title: '左右に伸びる枝',
    program: `亀 = Turtle(<0-4>, <0-6>)
亀.右を向く()
亀.前に進む()
亀.前に進む()
亀.左を向く()
亀.前に進む()
亀.左を向く()
亀.前に進む()
亀.後に戻る()
亀.後に戻る()
亀.前に進む()
亀.右を向く()`,
    generation: generation.basics,
  },
  pythonChallengeI1InwardBackward: {
    title: '後ろ歩きで内側へ',
    program: `亀 = Turtle(<0-5>, <0-4>)
亀.前に進む()
亀.前に進む()
亀.前に進む()
亀.左を向く()
亀.後に戻る()
亀.後に戻る()
亀.右を向く()
亀.後に戻る()
亀.後に戻る()
亀.左を向く()
亀.前に進む()
亀.右を向く()`,
    generation: generation.basics,
  },
} satisfies Record<string, Problem>;
