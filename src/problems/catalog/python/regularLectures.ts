import type { PythonCourseId } from './types';

export const pythonProblemIdToName: Record<string, string> = {
  pythonStraight: 'まっすぐ四歩',
  pythonStraight2: 'まっすぐ五歩',
  pythonStepBack: '進みすぎて一歩戻る',
  pythonStepBack2: '三歩進んで二歩下がる',
  pythonTurnRight: '右へ向かう道',
  pythonTurnRight2: '低い位置で曲がる道',
  pythonTurnLeftAndRight: '二歩目で上へ',
  pythonTurnLeftAndRight2: '二段目の曲がり角',
  pythonTurnLeftAndRight3: '背の高い階段',
  pythonTurnLeftAndRight4: '長い横道の先',
};

export const pythonCourseIdToLectureIndexToProblemIds: Record<PythonCourseId, string[][]> = {
  tuBeginner1: [
    [
      'pythonStraight',
      'pythonStraight2',
      'pythonStepBack',
      'pythonStepBack2',
      'pythonTurnRight',
      'pythonTurnRight2',
      'pythonTurnLeftAndRight',
      'pythonTurnLeftAndRight2',
      'pythonTurnLeftAndRight3',
      'pythonTurnLeftAndRight4',
    ],
    [],
    [],
    [],
    [],
    [],
    [],
    [],
  ],
  tuBeginner2: [[], [], [], [], [], [], [], []],
};
